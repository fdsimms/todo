import type { BusyEvent } from './calendarBusy';
import type { Task } from '../types';
import { eventIsRuleEligible, eventOccurrenceKey, eventOccurrenceKeys, type HandledEventTasks } from './eventTasks';
import { generatedSourceOf } from './generatedTasks';
import { mergeDuplicateEvents } from './mergeCalendarEvents';
import type { SavedPlace } from './savedPlaces';
import { describeDisruptions, journeyDisruptions, type LineDisruption, type TransitSnapshot } from './transitAlerts';
import type { SubwayRoute } from './subwayRoute';

/**
 * Travel tasks — "Leave for Dentist", for a calendar event somewhere else.
 *
 * The rules module for the `travel` generator (see `generatedTasks.ts` and
 * `docs/arch/generated-tasks.md`), store-free like `eventTasks.ts`, whose
 * occurrence key, eligibility gate and handled record it reuses rather than
 * copies: orchestration lives in `useTaskStore.ts`'s `checkTravelTasks`.
 *
 * **An event with a location is the whole trigger.** The app has no home
 * address and asks for none. An event somebody bothered to put an address on
 * is one they travel to, and an event with no location is treated as one they
 * don't, which is the same "noticed, never inferred" line `eventTasks.ts`
 * holds about titles. Nothing here reads, geocodes or sends the location; it
 * only checks that one is there.
 *
 * **The travel time is the user's number unless they ask for an estimate.**
 * `travelLeadMinutes` is typed in Settings and subtracted from the event's
 * start to give the reminder. With `travelEstimates` on (off by default),
 * Apple Maps' estimate from where the phone is to the event's place replaces
 * it for any event that has one (`estimatedLeadMinutes`), and the typed number
 * stays the fallback for every event that doesn't. It is opt-in because it
 * sends the addresses of the user's appointments, and their position, to
 * Apple, and an estimate can be wrong in a way the user's own guess isn't, so
 * the row says the estimate out loud ("25 min by transit") rather than
 * moving the reminder silently.
 *
 * **The reminder is what makes it useful, and it is deterministic.** "Leave at
 * 8:10" is known the moment the event is, so it can be queued the evening
 * before and be correct whenever it fires. The MTA note
 * (`transitAlerts.ts`) is a footnote on top: it rewrites the title when the
 * app has a fresh read, and costs nothing when it doesn't.
 */

export const TRAVEL_LEAD_MINUTES_DEFAULT = 30;
export const TRAVEL_LEAD_MINUTES_MIN = 5;
export const TRAVEL_LEAD_MINUTES_MAX = 180;
export const TRAVEL_LEAD_MINUTES_STEP = 5;

/**
 * How long before leaving the "time to leave" Live Activity may start
 * (`leaveWindowMinutes`). It can only start while the app is open, so a wider
 * window makes it likelier to catch the app in front.
 */
export const LEAVE_WINDOW_MINUTES_DEFAULT = 60;
export const LEAVE_WINDOW_MINUTES_MIN = 15;
export const LEAVE_WINDOW_MINUTES_MAX = 240;
export const LEAVE_WINDOW_MINUTES_STEP = 15;

/** "45 min", "1 hr", "1 hr 30 min". */
export function describeLeaveWindow(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export function clampLeaveWindowMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return LEAVE_WINDOW_MINUTES_DEFAULT;
  return Math.min(LEAVE_WINDOW_MINUTES_MAX, Math.max(LEAVE_WINDOW_MINUTES_MIN, Math.round(value)));
}

/**
 * The `travelWalkUnderMinutes` setting: walk instead of using the Settings
 * mode when Apple Maps says the walk is this long or shorter. 0 is off, which
 * is also the default, so nothing is asked twice until someone opts in.
 */
export const TRAVEL_WALK_UNDER_MAX = 60;
export const TRAVEL_WALK_UNDER_STEP = 5;
export const TRAVEL_WALK_UNDER_SUGGESTED = 20;

/** How a trip is estimated; the `travelMode` setting. */
export type TravelMode = 'driving' | 'transit' | 'walking';
export const TRAVEL_MODES: readonly TravelMode[] = ['driving', 'transit', 'walking'];

/**
 * What one event overrides about its own trip: how it is travelled (null keeps
 * the Settings mode), how early to arrive (negative is late) and where the
 * trip starts (null keeps the Settings starting point). App-only metadata like
 * `eventPeople.ts`: EventKit has no public field for any of them, so nothing is
 * written to the calendar event.
 */
export interface TravelEventPref {
  mode: TravelMode | null;
  /**
   * Minutes to arrive before the start; negative arrives after it. 0 is on
   * time. Null follows the Settings default (`travelArriveEarlyMinutes`), which
   * is a different answer from 0: an event set to "On time" stays on time when
   * the default changes.
   */
  arriveEarlyMinutes: number | null;
  /**
   * A saved place id, `TRAVEL_ORIGIN_PHONE` for "where I am", or null to follow
   * the Settings starting point. Its own value for the phone, since null is
   * "no override" and a Settings default of a saved place has to be overridable.
   */
  originPlaceId: string | null;
  /**
   * The address a trip starts from when `originPlaceId` is `TRAVEL_ORIGIN_CUSTOM`:
   * one picked for this event alone, so it is not a saved place. Absent for every
   * other pick, and dropped by the parser unless the pick names it.
   */
  originCustom?: TravelCustomOrigin;
  /**
   * True when this event gets no "Leave for" task at all ("Don't add a leave-by
   * task" in the Getting there picker). The other three fields are kept as they
   * were, so picking a mode again picks up where the event left off.
   */
  skip: boolean;
}

/** `TravelEventPref.originPlaceId` for an event whose trip starts from the phone's position. */
export const TRAVEL_ORIGIN_PHONE = 'phone';

/** `TravelEventPref.originPlaceId` for an event whose trip starts at an address picked for it alone (`originCustom`). */
export const TRAVEL_ORIGIN_CUSTOM = 'custom';

/** An address picked as one event's starting point, with the pin Apple Maps gave it. */
export interface TravelCustomOrigin {
  /** What the picker and the "From ..." line call it. */
  name: string;
  /** The full address, for the row's subtitle. */
  text: string;
  latitude: number;
  longitude: number;
}

/** A stored custom origin, or null when it is missing or has no usable name or pin. */
export function parseCustomOrigin(raw: unknown): TravelCustomOrigin | null {
  if (!raw || typeof raw !== 'object') return null;
  const { name, text, latitude, longitude } = raw as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) return null;
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return null;
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  return { name: name.trim(), text: typeof text === 'string' ? text.trim() : '', latitude, longitude };
}

/** Overrides by calendar event id, so a repeating event keeps its choice every week. */
export type TravelEventPrefs = Readonly<Record<string, TravelEventPref>>;

/** The arrival choices the event sheet offers: early (positive), on time, late (negative). */
export const TRAVEL_ARRIVE_CHOICES: readonly number[] = [30, 15, 10, 5, 0, -5, -10, -15];

/** The Settings stepper's range; an event's own pick can go further (see below). */
export const TRAVEL_ARRIVE_EARLY_MIN = -30;
export const TRAVEL_ARRIVE_EARLY_MAX = 60;

/**
 * What one event may hold: up to 4 hours before the start, or any time later
 * the same day (20 hours after), so "arrive at 8 for a 5 PM to 10 PM event"
 * (`arriveMinutesForClock`) always resolves to a value that is stored as picked.
 */
export const TRAVEL_ARRIVE_EVENT_EARLY_MAX = 240;
export const TRAVEL_ARRIVE_EVENT_LATE_MAX = 20 * 60;

export function clampArriveEarlyMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const stepped = Math.round(value / 5) * 5;
  return Math.min(TRAVEL_ARRIVE_EVENT_EARLY_MAX, Math.max(-TRAVEL_ARRIVE_EVENT_LATE_MAX, stepped));
}

/**
 * Minutes before the start (negative is after it) for arriving at the clock
 * time `picked` shows, on the event's day. A time more than 4 hours before the
 * start is read as that time the next day, so a wheel time always means
 * something. Rounded to the 5 minutes an arrival is stored in.
 */
export function arriveMinutesForClock(start: Date, picked: Date): number {
  const at = new Date(start);
  at.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
  let minutes = Math.round((start.getTime() - at.getTime()) / 60000);
  if (minutes > TRAVEL_ARRIVE_EVENT_EARLY_MAX) minutes -= 24 * 60;
  return clampArriveEarlyMinutes(minutes);
}

/** The inverse: the clock time an arrival of `arriveEarlyMinutes` before `start` lands on. */
export function arriveClockFor(start: Date, arriveEarlyMinutes: number): Date {
  return new Date(start.getTime() - arriveEarlyMinutes * 60000);
}

/** A stored per-event arrival: a number is the event's own pick, anything else follows the default. */
function parseArriveEarlyOverride(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? clampArriveEarlyMinutes(value) : null;
}

/** `travelEventPrefs` off settings, defensively; an entry that overrides nothing is dropped. */
export function parseTravelEventPrefs(raw: unknown): TravelEventPrefs {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, TravelEventPref> = {};
  for (const [eventId, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!eventId || !entry || typeof entry !== 'object') continue;
    const { mode, arriveEarlyMinutes, originPlaceId, originCustom, skip } = entry as Record<string, unknown>;
    // A custom pick without a readable address has nothing to start from, so it follows Settings.
    const custom = originPlaceId === TRAVEL_ORIGIN_CUSTOM ? parseCustomOrigin(originCustom) : null;
    const pref: TravelEventPref = {
      mode: TRAVEL_MODES.find(m => m === mode) ?? null,
      arriveEarlyMinutes: parseArriveEarlyOverride(arriveEarlyMinutes),
      originPlaceId: originPlaceId === TRAVEL_ORIGIN_CUSTOM
        ? (custom ? TRAVEL_ORIGIN_CUSTOM : null)
        : typeof originPlaceId === 'string' && originPlaceId ? originPlaceId : null,
      ...(custom ? { originCustom: custom } : {}),
      skip: skip === true,
    };
    if (pref.mode !== null || pref.arriveEarlyMinutes !== null || pref.originPlaceId !== null || pref.skip) out[eventId] = pref;
  }
  return out;
}

/** The mode this event is travelled by: its own pick, else the Settings mode. */
export function travelModeFor(eventId: string, prefs: TravelEventPrefs, defaultMode: TravelMode): TravelMode {
  return prefs[eventId]?.mode ?? defaultMode;
}

/** `travelWalkUnderMinutes` clamped to its range, 0 for anything unusable. A typed value off the step is kept. */
export function clampTravelWalkUnder(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(TRAVEL_WALK_UNDER_MAX, Math.max(0, Math.round(value)));
}

/**
 * The walk-under threshold that applies to this event: the setting, or 0 when
 * the event has a mode of its own (a pick always wins) or the Settings mode is
 * already walking (there is nothing to switch to).
 */
export function travelWalkUnderFor(
  eventId: string,
  prefs: TravelEventPrefs,
  defaultMode: TravelMode,
  walkUnder: number,
): number {
  if (prefs[eventId]?.mode) return 0;
  return defaultMode === 'walking' ? 0 : walkUnder;
}

/** Minutes to arrive before the start, for this event: its own pick, else the Settings default. */
export function arriveEarlyFor(eventId: string, prefs: TravelEventPrefs, defaultMinutes = 0): number {
  return prefs[eventId]?.arriveEarlyMinutes ?? defaultMinutes;
}

/** "10 min early", "On time", "5 min late". */
export function describeArrival(arriveEarlyMinutes: number): string {
  if (arriveEarlyMinutes === 0) return 'On time';
  const away = Math.abs(arriveEarlyMinutes);
  const amount = away < 60 ? `${away} min` : away % 60 === 0 ? `${away / 60} hr` : `${Math.floor(away / 60)} hr ${away % 60} min`;
  return `${amount} ${arriveEarlyMinutes > 0 ? 'early' : 'late'}`;
}

/** "8:00 PM (3 hr late)" for an arrival the presets don't have, when the event's start is known; else `describeArrival`. */
export function describeArrivalWithClock(
  arriveEarlyMinutes: number,
  start: Date | null,
  /** The app's clock format (`formatTimeOfDay`), passed in because dateUtils reads the settings store, which imports this file. */
  formatTime: (date: Date) => string,
): string {
  if (!start || TRAVEL_ARRIVE_CHOICES.includes(arriveEarlyMinutes)) return describeArrival(arriveEarlyMinutes);
  return `${formatTime(arriveClockFor(start, arriveEarlyMinutes))} (${describeArrival(arriveEarlyMinutes)})`;
}

/**
 * The reminder lead for an event: the trip (typed or estimated) plus how early
 * it should arrive. An arrival later than the trip is long (arriving at 8 for a
 * 5 PM event) gives a lead below zero, which puts the reminder after the start.
 */
export function leadWithArrival(leadMinutes: number, arriveEarlyMinutes: number): number {
  return leadMinutes + arriveEarlyMinutes;
}

/**
 * Added to an estimate before it becomes a reminder: a few minutes to get out
 * the door, which no routing estimate counts.
 */
export const TRAVEL_ESTIMATE_MARGIN_MINUTES = 5;

/** How old an estimate may be before the next trigger asks again; traffic and transit move. */
export const TRAVEL_ESTIMATE_STALE_MS = 20 * 60 * 1000;

/** At most this many estimates per refresh, so a day of back-to-back meetings isn't a burst of requests. */
export const TRAVEL_ESTIMATES_PER_REFRESH = 6;

/**
 * One estimate, for one occurrence, kept with what it was asked about: the
 * location text, the mode and where the trip started. An event whose location
 * was edited, or a mode or starting point changed since, doesn't match and is
 * asked again rather than reusing a trip to the wrong place.
 */
export interface TravelEstimate {
  minutes: number;
  location: string;
  mode: TravelMode;
  /** `travelOriginKey` of where the trip started from. */
  origin: string;
  /** Epoch ms when it was read. */
  at: number;
  /**
   * The walk-under threshold (minutes) in force when it was asked, 0 or absent
   * for none. An estimate filed under a different threshold doesn't match, so
   * changing the setting asks again rather than keeping a mode chosen by the
   * old number.
   */
  walkUnder?: number;
  /**
   * Minutes by each of the other modes, asked alongside this one while
   * `travelCompareModes` is on. Absent means they were never asked (an
   * estimate read with the switch off); `{}` means they were asked and none
   * could be routed, which is not the same, or the next sweep would ask again
   * for ever.
   */
  others?: Partial<Record<TravelMode, number>>;
  /**
   * The subway route to the same place (`planSubwayRoute`), worked out when transit was one of the modes asked.
   * Absent when it wasn't, or when no route was found; it belongs to the place and the start, not to the mode in
   * use, so a switch of mode keeps it and the row shows it only while transit is the mode.
   */
  train?: SubwayRoute;
}

/** `travelOriginKey` for a trip that starts from wherever the phone is. */
export const TRAVEL_ORIGIN_CURRENT = 'current';

/** A saved place a trip starts from instead of the phone's position. */
export interface TravelOrigin {
  name: string;
  latitude: number;
  longitude: number;
}

/** The saved places a trip can start from: only those with a map pin, since an address alone has no coordinate to send. */
export function originCandidates(places: readonly SavedPlace[]): SavedPlace[] {
  return places.filter(p => p.latitude !== null && p.longitude !== null);
}

/**
 * The starting place the setting names, or null for "where I am now". A place
 * that was removed, or has no pin, reads as null too, and the settings row
 * shows its value through this same function, so what it says is what the
 * estimate uses.
 */
export function travelOriginFor(placeId: string | null, places: readonly SavedPlace[]): TravelOrigin | null {
  if (!placeId) return null;
  const place = originCandidates(places).find(p => p.id === placeId);
  if (!place || place.latitude === null || place.longitude === null) return null;
  return { name: place.name, latitude: place.latitude, longitude: place.longitude };
}

/**
 * Where this event's trip starts: its own pick, else the Settings starting
 * point. A pick of a place that was removed, or has no pin, follows Settings
 * rather than silently becoming the phone's position, the same fallback the
 * Settings row has. Null is where the phone is.
 */
export function travelOriginForEvent(
  eventId: string,
  prefs: TravelEventPrefs,
  defaultPlaceId: string | null,
  places: readonly SavedPlace[],
): TravelOrigin | null {
  const pick = prefs[eventId]?.originPlaceId ?? null;
  if (pick === TRAVEL_ORIGIN_PHONE) return null;
  const custom = pick === TRAVEL_ORIGIN_CUSTOM ? prefs[eventId]?.originCustom : undefined;
  if (custom) return { name: custom.name, latitude: custom.latitude, longitude: custom.longitude };
  return travelOriginFor(pick, places) ?? travelOriginFor(defaultPlaceId, places);
}

/** The line above the ways of getting there: "From home:", or "From current location:" when the trip starts at the phone. */
export function travelOriginLabel(origin: TravelOrigin | null): string {
  return origin ? `From ${origin.name}:` : 'From current location:';
}

/** What the "Start from" picker calls the phone's position. */
export const TRAVEL_ORIGIN_PHONE_LABEL = 'Where I am';

/**
 * The rows of the "Start from" picker, written once for the event card and for
 * a "Leave for X" row's origin line. The default row says what it resolves to.
 */
export function travelOriginPickerOptions(
  defaultPlaceId: string | null,
  places: readonly SavedPlace[],
  custom: TravelCustomOrigin | null,
): { key: string; label: string }[] {
  const settingsName = travelOriginFor(defaultPlaceId, places)?.name ?? TRAVEL_ORIGIN_PHONE_LABEL;
  return [
    { key: 'default', label: `Settings default (${settingsName})` },
    { key: TRAVEL_ORIGIN_PHONE, label: TRAVEL_ORIGIN_PHONE_LABEL },
    ...originCandidates(places).map(p => ({ key: p.id, label: p.name })),
    ...(custom ? [{ key: TRAVEL_ORIGIN_CUSTOM, label: custom.name }] : []),
  ];
}

/**
 * Which "Start from" row an event's pick lands on. A place since removed, or
 * with no pin, reads as the Settings default, the same fallback
 * `travelOriginForEvent` applies.
 */
export function travelOriginPickKey(
  pick: string | null,
  places: readonly SavedPlace[],
  custom: TravelCustomOrigin | null,
): string {
  if (pick === TRAVEL_ORIGIN_PHONE) return TRAVEL_ORIGIN_PHONE;
  if (pick === TRAVEL_ORIGIN_CUSTOM) return custom ? TRAVEL_ORIGIN_CUSTOM : 'default';
  return pick && originCandidates(places).some(p => p.id === pick) ? pick : 'default';
}

/** What an estimate is filed under: moving the starting point (or the pin) changes it, a rename doesn't. */
export function travelOriginKey(origin: TravelOrigin | null): string {
  return origin ? `at:${origin.latitude.toFixed(5)},${origin.longitude.toFixed(5)}` : TRAVEL_ORIGIN_CURRENT;
}

/** Estimates by occurrence key (`travelSourceId`). */
export type TravelEstimates = Readonly<Record<string, TravelEstimate>>;

/**
 * Whether a held estimate answers a request for `mode`. With a walk-under
 * threshold the mode isn't known until Apple Maps has answered, so either the
 * Settings mode or a walk is a match, as long as it was filed under the same
 * threshold. The store only files a walk that came in at or under it.
 */
function modeMatches(held: TravelEstimate, mode: TravelMode, walkUnder: number): boolean {
  if ((held.walkUnder ?? 0) !== walkUnder) return false;
  return held.mode === mode || (walkUnder > 0 && held.mode === 'walking');
}

/**
 * The estimate held for this event, or null when there is none or it was for a
 * different place or mode. `walkUnder` is `travelWalkUnderFor`'s answer.
 */
export function estimateFor(
  event: Pick<BusyEvent, 'id' | 'start' | 'location'>,
  estimates: TravelEstimates,
  mode: TravelMode,
  origin: string,
  walkUnder = 0,
): TravelEstimate | null {
  const held = estimates[travelSourceId(event)];
  if (!held) return null;
  if (!modeMatches(held, mode, walkUnder) || held.origin !== origin || held.location !== (event.location ?? '').trim()) return null;
  return held;
}

/**
 * The reminder lead an estimate gives: the trip plus the margin, rounded up to
 * the stepper's 5 minutes and clamped to its range, so an estimated lead is a
 * number the user could have typed.
 */
export function estimatedLeadMinutes(minutes: number): number {
  const padded = Math.max(0, minutes) + TRAVEL_ESTIMATE_MARGIN_MINUTES;
  const stepped = Math.ceil(padded / TRAVEL_LEAD_MINUTES_STEP) * TRAVEL_LEAD_MINUTES_STEP;
  return Math.min(TRAVEL_LEAD_MINUTES_MAX, Math.max(TRAVEL_LEAD_MINUTES_MIN, stepped));
}

const MODE_WORDS: Record<TravelMode, string> = { driving: 'by car', transit: 'by transit', walking: 'on foot' };

function describeMinutes(minutes: number): string {
  const rounded = Math.max(1, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/** "13m", "1h", "1h 10m": the same minutes, short enough for a segment of a three-way track. */
function describeMinutesCompact(minutes: number): string {
  const rounded = Math.max(1, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return hours === 0 ? `${rest}m` : rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** "25 min by transit", "1 hr 10 min by car": the estimate as the row says it. */
export function describeTravelEstimate(minutes: number, mode: TravelMode): string {
  return `${describeMinutes(minutes)} ${MODE_WORDS[mode]}`;
}

const CHOICE_LABELS: Record<TravelMode, string> = { driving: 'Car', transit: 'Transit', walking: 'Walk' };

/** The mode names the "Getting there" picker lists. */
export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = { driving: 'Car', transit: 'Transit', walking: 'Walking' };

/** The picker's key for "no leave-by task for this event"; the other keys are `'default'` and a `TravelMode`. */
export const TRAVEL_SKIP_KEY = 'skip';

/**
 * The rows of the "Getting there" picker, written once for the event card and
 * for a "Leave for X" row's own chip. The default row says what it resolves to,
 * including "Walk if close", since that is the answer a person is overriding.
 */
export function travelModePickerOptions(
  defaultMode: TravelMode,
  walkUnderMinutes: number,
): { key: string; label: string }[] {
  return [
    { key: 'default', label: walkUnderMinutes > 0 && defaultMode !== 'walking'
      ? `Settings default (Walk if ${walkUnderMinutes} min or less, else ${TRAVEL_MODE_LABELS[defaultMode]})`
      : `Settings default (${TRAVEL_MODE_LABELS[defaultMode]})` },
    ...TRAVEL_MODES.map(m => ({ key: m as string, label: TRAVEL_MODE_LABELS[m] })),
    { key: TRAVEL_SKIP_KEY, label: 'Don’t add a leave-by task' },
  ];
}

/**
 * The "Arrive" picker's rows: the Settings default (naming what it resolves to)
 * then each preset. Shared by the quick event sheet and a "Leave for X" row's
 * arrival line, so the two can't list different choices. Keys are `'default'`
 * or the minutes as a string.
 */
export function travelArrivePickerOptions(
  defaultMinutes: number,
  /** The event's own pick; one the presets lack gets a row of its own so it shows as picked. */
  picked: number | null,
  start: Date | null,
  formatTime: (date: Date) => string,
): { key: string; label: string }[] {
  const custom = picked !== null && !TRAVEL_ARRIVE_CHOICES.includes(picked) ? [picked] : [];
  return [
    { key: 'default', label: `Settings default (${describeArrival(defaultMinutes)})` },
    ...[...TRAVEL_ARRIVE_CHOICES, ...custom].map(m => ({ key: String(m), label: describeArrivalWithClock(m, start, formatTime) })),
  ];
}

/**
 * The "Arrive" card's note: the event's start, then (with Apple Maps estimates
 * on) the buffer the leave time carries. `estimatedLeadMinutes` pads the trip
 * and rounds it up, but a row's Arrive time counts the unpadded estimate, so
 * "On time" reads as early without this line. Each fact is its own line.
 */
export function travelArriveNote(start: Date | null, formatTime: (date: Date) => string, estimatesOn: boolean): string | undefined {
  const lines: string[] = [];
  if (start) lines.push(`Event starts at ${formatTime(start)}`);
  if (estimatesOn) lines.push(`Leave time includes a ${TRAVEL_ESTIMATE_MARGIN_MINUTES} minute buffer.`);
  return lines.length ? lines.join('\n') : undefined;
}

/** One way of getting there, as a row of them shows it. */
export interface TravelChoice {
  mode: TravelMode;
  minutes: number;
  /** The mode the reminder is based on. */
  selected: boolean;
  /** The shortest of the choices; the selected one wins a tie. Never set when there is only one. */
  fastest: boolean;
  /** "Transit 13 min". */
  label: string;
  /** "13m" or "1h 10m", for a control that shows the mode as an icon and has little width. */
  duration: string;
}

/**
 * The modes a "Leave for X" row lists side by side, always in `TRAVEL_MODES`
 * order: the row draws them as one track, and a track that reshuffles when you
 * tap a segment moves the thing you are aiming at. Empty unless at least one
 * other mode was routed, since a lone choice is what the single note already
 * says. Never decides anything: the selected mode stays the one picked, and
 * "fastest" is a label on a number, not a switch.
 */
export function travelChoices(held: TravelEstimate | null): TravelChoice[] {
  if (!held) return [];
  const all = TRAVEL_MODES
    .map(mode => ({ mode, minutes: mode === held.mode ? held.minutes : held.others?.[mode] }))
    .filter((c): c is { mode: TravelMode; minutes: number } => typeof c.minutes === 'number');
  if (all.length < 2) return [];
  const shortest = Math.min(...all.map(c => Math.round(c.minutes)));
  // The selected mode wins a tie.
  const fastestMode = all.find(c => c.mode === held.mode && Math.round(c.minutes) === shortest)?.mode
    ?? all.find(c => Math.round(c.minutes) === shortest)?.mode;
  return all.map(c => ({
    mode: c.mode,
    minutes: c.minutes,
    selected: c.mode === held.mode,
    fastest: c.mode === fastestMode,
    label: `${CHOICE_LABELS[c.mode]} ${describeMinutes(c.minutes)}`,
    duration: describeMinutesCompact(c.minutes),
  }));
}

/**
 * The held estimate after the person picks another of its modes from the row:
 * the same trip read for the new mode, with the old one moved among the
 * others. Lets the row change at once instead of blanking until Apple Maps
 * answers again; `at` is kept, so it is still refreshed when it goes stale. The
 * walk-under threshold is dropped because an event with its own mode ignores
 * it. Null when the mode wasn't one of the answers.
 */
export function switchEstimateMode(held: TravelEstimate, mode: TravelMode): TravelEstimate | null {
  if (mode === held.mode) return held;
  const minutes = held.others?.[mode];
  if (typeof minutes !== 'number') return null;
  const { walkUnder: _dropped, ...rest } = held;
  const others = { ...held.others, [held.mode]: held.minutes };
  delete others[mode];
  return { ...rest, minutes, mode, others };
}

/**
 * Whether an event wants a fresh estimate: none held for its place and mode,
 * or the one held is older than `TRAVEL_ESTIMATE_STALE_MS`.
 */
export function needsTravelEstimate(
  event: Pick<BusyEvent, 'id' | 'start' | 'location'>,
  estimates: TravelEstimates,
  mode: TravelMode,
  origin: string,
  now: Date,
  walkUnder = 0,
  wantsOthers = false,
): boolean {
  const held = estimateFor(event, estimates, mode, origin, walkUnder);
  if (!held || now.getTime() - held.at >= TRAVEL_ESTIMATE_STALE_MS) return true;
  return wantsOthers && held.others === undefined;
}

/** An event title is someone else's text and can be long; the row has one line for it. */
export const TRAVEL_EVENT_TITLE_MAX_LENGTH = 60;

/** `travelLeadMinutes` clamped to what the stepper offers, defaulting anything unusable. */
export function clampTravelLeadMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return TRAVEL_LEAD_MINUTES_DEFAULT;
  return Math.min(TRAVEL_LEAD_MINUTES_MAX, Math.max(TRAVEL_LEAD_MINUTES_MIN, Math.round(value)));
}

/**
 * A lead per calendar, by EventKit calendar id: "events on Work get 45
 * minutes". Holds overrides only; a calendar with no entry uses the default.
 *
 * The calendar is the one way to vary the lead that needs no guessing. The
 * alternative, reading a neighborhood or a distance out of the location, is
 * the inference this module refuses (see the header): a calendar is a choice
 * the user already made about where an event belongs.
 */
export type TravelLeadByCalendar = Record<string, number>;

/**
 * `travelLeadByCalendar` off settings, defensively: anything that isn't a
 * calendar id mapped to a usable number is dropped, and every value is clamped
 * to the stepper's range so a value from a peer on another build still reads.
 */
export function parseTravelLeadByCalendar(raw: unknown): TravelLeadByCalendar {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: TravelLeadByCalendar = {};
  for (const [calendarId, minutes] of Object.entries(value as Record<string, unknown>)) {
    if (!calendarId || typeof minutes !== 'number' || !Number.isFinite(minutes)) continue;
    out[calendarId] = clampTravelLeadMinutes(minutes);
  }
  return out;
}

/**
 * `travelOffCalendars` off settings, defensively: a JSON array of calendar ids,
 * with anything else dropped. Holds the calendars turned off, so a calendar the
 * user has never seen in the list is on, like a new one.
 */
export function parseTravelOffCalendars(raw: unknown): string[] {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id !== ''))];
}

/**
 * The events a calendar switch leaves in: those not on a calendar the user turned
 * "Leave for" reminders off for. Applied before everything else in a sweep, so an
 * event on a turned-off calendar is one nobody travels to: no row is written, a
 * live one is cleared as stale, and an invite copy on another calendar that is
 * still on stands for its group.
 */
export function travelCalendarEvents<T extends Pick<BusyEvent, 'calendarId'>>(
  events: readonly T[],
  offCalendars: readonly string[],
): T[] {
  return offCalendars.length === 0 ? [...events] : events.filter(event => !offCalendars.includes(event.calendarId));
}

/** The leads a sweep reads: the default, and the per-calendar overrides on top. */
export interface TravelLeads {
  defaultMinutes: number;
  /** How early to arrive where an event has no pick of its own; see `arriveEarlyFor`. */
  arriveEarlyMinutes: number;
  byCalendar: Readonly<TravelLeadByCalendar>;
}

/** An event's lead: its calendar's override if it has one, else the default. */
export function travelLeadFor(event: Pick<BusyEvent, 'calendarId'>, leads: TravelLeads): number {
  return leads.byCalendar[event.calendarId] ?? leads.defaultMinutes;
}

/**
 * The words a calendar puts in the location field for a video call, compared
 * whole and case-insensitively. A closed list rather than a pattern: these are
 * the exact strings Outlook, Zoom and Google write there, and anything looser
 * would start deciding which real places are "really" places.
 */
const VIRTUAL_LOCATION_NAMES = new Set([
  'microsoft teams meeting',
  'microsoft teams',
  'teams meeting',
  'zoom',
  'zoom meeting',
  'google meet',
  'facetime',
  'webex',
  'online',
  'virtual',
]);

/**
 * Whether a location is somewhere you could travel to.
 *
 * EventKit hands back an empty string as well as null for "no location". And
 * a lot of events have a location that isn't a place: calendar apps put the
 * video-call link there, or the name of the service. A link (anything with a
 * scheme, or starting `www.`) and the names above are refused, since a "Leave
 * for…" row in front of a Zoom call is the one mistake this feature would make
 * every day. This is noticing what the field holds, not inferring anything
 * about the event: a typed address next to a link still counts, because the
 * check is on the whole field.
 */
export function eventHasLocation(event: Pick<BusyEvent, 'location'>): boolean {
  const location = (event.location ?? '').trim();
  if (!location) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\/\S*$/i.test(location) || /^www\.\S*$/i.test(location)) return false;
  return !VIRTUAL_LOCATION_NAMES.has(location.toLowerCase());
}

/**
 * The events a travel task may be written for at all: `eventTasks.ts`'s gate
 * (not cancelled, not already started), plus a location, plus a time.
 *
 * **All-day events are refused**, which is the one place this departs from
 * `eventIsRuleEligible`. That gate keeps them because "Pack a bag" two days
 * before a conference is a good rule; "leave 30 minutes before" an event with
 * no start time has nothing to subtract from.
 *
 * **An event carrying a video-call link is refused** even with a real place in
 * its location (a booked conference room beside a Zoom link in the notes). The
 * link is the answer to "where is it": people join from wherever they are.
 */
export function eventIsTravelEligible(event: BusyEvent, now: Date, prefs: TravelEventPrefs = {}): boolean {
  return !prefs[event.id]?.skip && !event.allDay && !event.videoCall && eventHasLocation(event) && eventIsRuleEligible(event, now);
}

/**
 * The events a "Leave for" row is written for: the eligible ones, with an event
 * several calendars carry counted once (`mergeDuplicateEvents`), so one dinner
 * is one row and not one per copy. Grouped among the eligible events only, so a
 * copy with no location can't stand for the group and leave it without a row.
 * With `merge` off every copy keeps its own row. The longest copy stands for a
 * group, which is deterministic, so the same copy owns the row every sweep.
 */
export function travelEventsOnePerGroup(
  events: readonly BusyEvent[],
  now: Date,
  prefs: TravelEventPrefs,
  merge: boolean,
  offCalendars: readonly string[],
): BusyEvent[] {
  const eligible = travelCalendarEvents(events, offCalendars).filter(event => eventIsTravelEligible(event, now, prefs));
  return merge ? mergeDuplicateEvents(eligible).map(group => group.event) : eligible;
}

/** The moment to leave: the event's start, less the lead. Null for a start that doesn't parse. */
export function travelLeaveAt(event: Pick<BusyEvent, 'start'>, leadMinutes: number): Date | null {
  const start = Date.parse(event.start);
  if (!Number.isFinite(start)) return null;
  return new Date(start - leadMinutes * 60 * 1000);
}

/**
 * The source id is the occurrence key alone, with no rule id after it,
 * because there is one rule. A recurring event's every instance shares an
 * EventKit id, so the start is what tells Tuesday's standup from Wednesday's.
 */
export function travelSourceId(event: Pick<BusyEvent, 'id' | 'start' | 'externalId'>): string {
  return eventOccurrenceKey(event);
}

/**
 * The calendar event a travel task was written for, by either of its keys
 * (see `eventOccurrenceKeys`), or null when it isn't in `events`. What a row
 * uses to reach the event's local id for its map pin and its travel mode,
 * since the key itself names the event by the calendar server's id.
 */
export function travelEventOf(sourceId: string, events: readonly BusyEvent[]): BusyEvent | null {
  return events.find(event => eventOccurrenceKeys(event).includes(sourceId)) ?? null;
}

/**
 * The event a travel task's per-event preferences are filed under: the copy that
 * stands for its group, which is the one `checkTravelTasks` reads them by.
 * `travelEventOf` alone returns the first event holding the key, and a duplicate
 * on a second calendar (an invite) shares the key, so a pick written under the
 * other copy was never read and the row did not move.
 */
export function travelPrefEventOf(
  sourceId: string,
  events: readonly BusyEvent[],
  now: Date,
  prefs: TravelEventPrefs,
  merge: boolean,
  offCalendars: readonly string[],
): BusyEvent | null {
  const standing = travelEventsOnePerGroup(events, now, prefs, merge, offCalendars)
    .find(event => eventOccurrenceKeys(event).includes(sourceId));
  return standing ?? travelEventOf(sourceId, events);
}

/** The occurrence key a travel task was written for, or null for any other task. */
export function travelSourceOf(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>): string | null {
  return generatedSourceOf(task, 'travel');
}

/** One event within the horizon that a travel task is, or could be, written for. */
export interface TravelMatch {
  sourceId: string;
  event: BusyEvent;
  /** ISO. Becomes the task's `reminderTime`. */
  leaveAt: string;
  /** The estimate the lead came from, or null when it is the typed lead. */
  estimate: TravelEstimate | null;
  /** ISO, the occurrence's end, which is when its handled entry expires. */
  endsAt: string;
  /**
   * Whether a task was already written for this occurrence. A handled match
   * may update a task that is still live (its title note, its reminder) and
   * must never create one: the task being gone means the user deleted it or
   * finished it, and the handled entry is what keeps that answer.
   */
  handled: boolean;
}

/**
 * Every occurrence within the horizon a travel task belongs to.
 *
 * Pure and `now`-injected, like `matchedEventTasks`, and it departs from that
 * function in one way: handled occurrences are returned (flagged) rather than
 * skipped. An event task's title never changes after it is written, so its
 * sweep has nothing to say about a row that already exists; a travel task's
 * note follows the MTA feed and its reminder follows the lead, so the sweep
 * has to reach the rows it already wrote.
 *
 * `horizonEnd` bounds how far ahead a task is written: the caller passes the
 * end of the logical tomorrow, so a 9am meeting's reminder can be queued from
 * the evening before (the row itself is dated to the event's day, and stays
 * out of Today until then). Ordered by start so a sweep is deterministic.
 */
export function matchedTravelTasks(
  leads: TravelLeads,
  events: readonly BusyEvent[],
  now: Date,
  horizonEnd: Date,
  handled: Readonly<HandledEventTasks>,
  /** Apple Maps estimates, passed only while `travelEstimates` is on. */
  estimated?: { estimates: TravelEstimates; mode: TravelMode; originKeyFor: (eventId: string) => string; walkUnder?: number },
  /** Per-event mode and arrival overrides. */
  prefs: TravelEventPrefs = {},
): TravelMatch[] {
  const out: TravelMatch[] = [];
  const eligible = events
    .filter(event => eventIsTravelEligible(event, now, prefs) && Date.parse(event.start) < horizonEnd.getTime())
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  for (const event of eligible) {
    // The key a task was already written under wins, so a row filed under the
    // local-id key before the server id was read keeps being the one updated.
    const keys = eventOccurrenceKeys(event);
    const sourceId = keys.find(key => key in handled) ?? keys[0];
    const estimate = estimated
      ? estimateFor(
          event,
          estimated.estimates,
          travelModeFor(event.id, prefs, estimated.mode),
          estimated.originKeyFor(event.id),
          travelWalkUnderFor(event.id, prefs, estimated.mode, estimated.walkUnder ?? 0),
        )
      : null;
    const lead = estimate ? estimatedLeadMinutes(estimate.minutes) : travelLeadFor(event, leads);
    const leaveAt = travelLeaveAt(event, leadWithArrival(lead, arriveEarlyFor(event.id, prefs, leads.arriveEarlyMinutes)));
    if (!leaveAt) continue;
    out.push({
      sourceId,
      event,
      leaveAt: leaveAt.toISOString(),
      estimate,
      endsAt: event.end,
      handled: sourceId in handled,
    });
  }
  return out;
}

/**
 * The event start a travel source id was written for, in epoch ms, or null
 * for one that doesn't parse. The occurrence key ends in the start, so this
 * needs no calendar read: split on the last `|`, since the EventKit id before
 * it is a shape this app doesn't choose.
 */
export function travelSourceStart(sourceId: string): number | null {
  const i = sourceId.lastIndexOf('|');
  if (i < 0) return null;
  const start = Date.parse(sourceId.slice(i + 1));
  return Number.isFinite(start) ? start : null;
}

/**
 * The event id a travel source id was written under: everything before the
 * last `|`. That is the calendar server's id for a task written since keys
 * moved to it, so a caller that needs this device's own id resolves the event
 * with `travelEventOf` first and falls back to this.
 */
export function travelSourceEventId(sourceId: string): string | null {
  const i = sourceId.lastIndexOf('|');
  return i > 0 ? sourceId.slice(0, i) : null;
}

/**
 * Whether a live travel task should be cleared, given the calendar window.
 *
 * **Only while its event is still ahead.** Before the start, an occurrence
 * missing from the eligible set means the event was cancelled, deleted, moved
 * (a new start is a new key) or lost its location, and each of those is the
 * creation predicate turning false, which is how `staleMealShortfallTasks`
 * judges its own rows. After the start the occurrence leaves the set because
 * it is happening, which is no reason to delete anything: `checkEventTasks`
 * refuses the same reading for the same reason. A row whose moment has passed
 * is left to expiry instead, through the `windowEnd` the task carries, which
 * the user's own "remove expired tasks" setting governs.
 *
 * The horizon is deliberately not part of this: a task already written stays
 * put even if a change to the day reset moves which day "tomorrow" is.
 */
export function isTravelTaskStale(
  sourceId: string,
  events: readonly BusyEvent[],
  now: Date,
  /** An event the user turned its task off for is no longer eligible, so its row goes (quietly, via the sweep). */
  prefs: TravelEventPrefs = {},
): boolean {
  const start = travelSourceStart(sourceId);
  if (start === null) return true;
  if (start <= now.getTime()) return false;
  return !events.some(event => eventIsTravelEligible(event, now, prefs) && eventOccurrenceKeys(event).includes(sourceId));
}

/**
 * Whether this device's own calendar read shows the occurrence a travel row
 * was written for has moved or been dropped from its series, as opposed to
 * simply not being visible here.
 *
 * `matchedHere` stops a device that never matched an occurrence from clearing
 * its row, because absence alone proves nothing: the other phone's calendar
 * may differ. This is the evidence that does prove something: the read holds
 * the same calendar event (by its server id or local id) and the row's old
 * start lies inside the window that read covered, yet nothing sits at that
 * start. A row a laptop wrote and this phone never swept stayed at the old
 * time for exactly that reason when the event was dragged elsewhere.
 * Without a window there is no evidence.
 */
export function travelOccurrenceMovedAway(
  sourceId: string,
  events: readonly BusyEvent[],
  windowStart: string | null | undefined,
  windowEnd: string | null | undefined,
): boolean {
  const start = travelSourceStart(sourceId);
  const eventId = travelSourceEventId(sourceId);
  if (start === null || !eventId || !windowStart || !windowEnd) return false;
  if (start < Date.parse(windowStart) || start >= Date.parse(windowEnd)) return false;
  if (events.some(event => eventOccurrenceKeys(event).includes(sourceId))) return false;
  return events.some(event => event.externalId === eventId || event.id === eventId);
}

/**
 * Whether a "Leave for" row starts the pin cutoff's early: its leave-by time
 * of day (the phone's clock, which is what the person reads) is before
 * `pinBefore`. `null` is the setting off. The row is pinned when it is
 * written and never re-pinned by a later sweep, so unpinning one by hand
 * sticks.
 */
export function leaveIsBeforePinCutoff(leaveAt: string, pinBefore: string | null): boolean {
  if (!pinBefore || !/^\d{2}:\d{2}$/.test(pinBefore)) return false;
  const leave = new Date(leaveAt);
  if (Number.isNaN(leave.getTime())) return false;
  const [h, m] = pinBefore.split(':').map(Number);
  return leave.getHours() * 60 + leave.getMinutes() < h * 60 + m;
}

/**
 * The task's title: "Leave for <event>". The event's own words follow the verb
 * unaltered apart from length. The MTA note is not in the title (it made a long
 * event name wrap to three lines): the row shows it on its own line and the
 * reminder carries it in its body, both through `travelDisruptionNote`. The
 * travel estimate is not in the title either: the row shows it on its own line
 * (`travelRowNote`), kept current, so the title doesn't repeat it.
 */
export function travelTaskTitle(eventTitle: string): string {
  const trimmed = eventTitle.trim().replace(/\s+/g, ' ');
  const name = trimmed.length > TRAVEL_EVENT_TITLE_MAX_LENGTH
    ? `${trimmed.slice(0, TRAVEL_EVENT_TITLE_MAX_LENGTH - 1).trimEnd()}…`
    : trimmed;
  return name ? `Leave for ${name}` : 'Leave for next event';
}

/**
 * The disruptions on a "Leave for X" row's trip in a few words ("G skipping
 * stops; F delayed"), or null for none or for any other task. Worked out from
 * the task's own leave time and its source id's event start, the same
 * journey `checkTravelTasks` judges, so the row and the reminder read it at
 * the time they are drawn or scheduled rather than from a stored copy.
 */
export function travelDisruptionNote(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId' | 'reminderTime'>,
  snapshot: TransitSnapshot | null,
  lineKeys: readonly string[],
  nowMs: number,
  liveUntilMs: number,
): string | null {
  return describeDisruptions(travelDisruptions(task, snapshot, lineKeys, nowMs, liveUntilMs));
}

/**
 * The disruptions behind `travelDisruptionNote`, before they are put into
 * words, for a reader that wants the MTA's own headline too (the evening
 * heads-up, `transitHeadsUpNotice.ts`). One function decides which alerts
 * apply to a "Leave for X" trip, so the row, the reminder and the heads-up
 * can't disagree about it.
 */
export function travelDisruptions(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId' | 'reminderTime'>,
  snapshot: TransitSnapshot | null,
  lineKeys: readonly string[],
  nowMs: number,
  liveUntilMs: number,
): LineDisruption[] {
  const sourceId = travelSourceOf(task);
  if (!sourceId || !task.reminderTime) return [];
  const startMs = travelSourceStart(sourceId);
  const leaveMs = Date.parse(task.reminderTime);
  if (startMs === null || !Number.isFinite(leaveMs)) return [];
  return journeyDisruptions(snapshot, lineKeys, leaveMs, startMs, nowMs, liveUntilMs);
}

/**
 * The line a "Leave for X" row shows under its title: the held Apple Maps
 * estimate ("25 min by transit"), or null when there is none, or the one held
 * was for another place or mode. The row has no calendar event, so the match
 * is on what the task kept: its source id and its copied location.
 */
export function travelRowNote(
  sourceId: string,
  location: string,
  estimates: TravelEstimates,
  mode: TravelMode,
  walkUnder = 0,
): string | null {
  const held = travelRowEstimate(sourceId, location, estimates, mode, walkUnder);
  return held ? describeTravelEstimate(held.minutes, held.mode) : null;
}

/** The held estimate `travelRowNote` reads, by the same match, for a row that needs its minutes. */
export function travelRowEstimate(
  sourceId: string,
  location: string,
  estimates: TravelEstimates,
  mode: TravelMode,
  walkUnder = 0,
): TravelEstimate | null {
  const held = estimates[sourceId];
  if (!held || !modeMatches(held, mode, walkUnder) || held.location !== location.trim()) return null;
  return held;
}

/**
 * Whether a "Leave for X" row's leave time has passed (a full minute ago), so
 * the row should say "Leave ASAP" instead of a time that is behind the person.
 * False for a row that is not a travel task or has no readable leave time.
 * The caller passes only an open row, since a completed one has left. Takes
 * `nowMs` so the row's clock tick decides when it flips, and a test can pin it.
 */
export function travelLeaveAsap(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId' | 'reminderTime'>,
  nowMs: number,
): boolean {
  if (!travelSourceOf(task) || !task.reminderTime) return false;
  const leaveMs = Date.parse(task.reminderTime);
  return Number.isFinite(leaveMs) && nowMs - leaveMs >= 60000;
}

/**
 * The second line of a "Leave for X" row's trip: when leaving at the task's own
 * time gets you there, against when the event starts ("Arrive 2:26 PM", "Starts
 * 2:30 PM"). Null with no held estimate or no readable leave time or start.
 * Worked out from the row's leave time at the moment it is drawn, so an edited
 * reminder moves it. While the row is `open` it counts from `nowMs` once the
 * leave time has passed (the person hasn't left, so leaving now is what gets
 * them there). `late` is true when the arrival is after the start so the row
 * can say so in the warning colour, and `started` when `nowMs` is past the
 * start, so the row can say "Started" instead of "Starts". `format` turns an instant into a
 * clock time, which keeps the 12/24-hour setting out of this module.
 */
export function travelArrivalNote(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId' | 'reminderTime'>,
  minutes: number | null,
  format: (ms: number) => string,
  nowMs: number,
  open: boolean,
): { text: string; late: boolean; started: boolean; arriveAt: string; startsAt: string; lateMinutes: number } | null {
  const sourceId = travelSourceOf(task);
  if (!sourceId || minutes === null || !task.reminderTime) return null;
  const startMs = travelSourceStart(sourceId);
  const reminderMs = Date.parse(task.reminderTime);
  if (startMs === null || !Number.isFinite(reminderMs)) return null;
  const leaveMs = open ? Math.max(reminderMs, nowMs) : reminderMs;
  const arriveMs = leaveMs + Math.max(1, Math.round(minutes)) * 60000;
  const lateMinutes = Math.round((arriveMs - startMs) / 60000);
  const arriveAt = format(arriveMs);
  const startsAt = format(startMs);
  if (lateMinutes > 0) {
    return { text: `Arrive ${arriveAt}, ${lateMinutes} min after it starts at ${startsAt}`, late: true, started: nowMs >= startMs, arriveAt, startsAt, lateMinutes };
  }
  return { text: `Arrive ${arriveAt}`, late: false, started: nowMs >= startMs, arriveAt, startsAt, lateMinutes: 0 };
}
