/**
 * What the device calendar says about a day — how much of it is already spoken
 * for, and what's left.
 *
 * Pure on purpose, exactly like `dailyAgenda.ts`: everything here takes events
 * and a range and returns numbers or intervals, so the rules about what counts
 * as busy can be tested without a device. The EventKit half — permission, which
 * calendars, fetching — is `utils/calendarSync.ts`, and it does no filtering of
 * its own beyond marshalling: **the rules live here so they're the tested
 * half**, and so every reader asks the same question rather than re-deciding.
 *
 * A "Google Calendar integration" is this. A Google account added under iOS
 * Settings › Calendar › Accounts surfaces its calendars to EventKit as ordinary
 * CalDAV-backed calendars, so nothing in the app needs to know Google exists —
 * see #1495 for why that's the whole design and not a shortcut.
 */

/**
 * An event, flattened to the fields any read here needs.
 *
 * Deliberately not `expo-calendar`'s `Event`: that type carries thirty-odd
 * fields, half of them platform-conditional, and importing it would drag a
 * native module's types into a module the test suite loads. `status` and
 * `availability` stay plain strings for the same reason — the enums are
 * expo-calendar's, the values are stable strings, and the rules below are what
 * matter.
 */
export interface BusyEvent {
  id: string;
  title: string;
  /** ISO. */
  start: string;
  /** ISO. */
  end: string;
  allDay: boolean;
  calendarId: string;
  /** Event location, verbatim from EventKit. Empty string or null when unset. */
  location: string | null;
  /** EventKit's `EventStatus` — 'confirmed' | 'tentative' | 'canceled' | 'none'. */
  status: string;
  /** EventKit's `Availability` — 'busy' | 'free' | 'tentative' | 'unavailable' | 'notSupported'. */
  availability: string;
  /**
   * Whether the event's notes or URL hold a video-call link (see
   * `hasVideoCallLink`). Worked out at read time so the notes themselves are
   * never kept. Optional: absent reads as false.
   */
  videoCall?: boolean;
  /**
   * The calendar server's id for the event (`calendarItemExternalIdentifier`),
   * the same on every device signed in to the calendar account, where `id` is
   * this device's alone. Attached after the read (`withExternalEventIds`) and
   * absent when the server hasn't named the event yet or the bridge can't ask.
   * Read by the occurrence key, so a task written for an event names it the
   * same way on two devices.
   */
  externalId?: string | null;
}

/**
 * Hosts whose links are a video call. A closed list for the same reason as
 * `VIRTUAL_LOCATION_NAMES` in `travelTasks.ts`: a link to a host not named
 * here is left alone rather than guessed at.
 */
const VIDEO_CALL_LINK = /https?:\/\/[^\s/]*\b(?:zoom\.us|zoomgov\.com|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|facetime\.apple\.com|whereby\.com|gotomeeting\.com|bluejeans\.com)\b/i;

/** Whether any of these fields holds a link to a video call. */
export function hasVideoCallLink(...fields: readonly (string | null | undefined)[]): boolean {
  return fields.some(field => !!field && VIDEO_CALL_LINK.test(field));
}

/** A link written into free text, up to the first space or closing bracket. */
const LINK_IN_TEXT = /https?:\/\/[^\s<>"')\]]+/gi;

/**
 * The first video-call link in these fields, whole, for a Join button: the
 * same hosts `hasVideoCallLink` recognises, read out of the notes or the URL
 * the moment it's wanted, since the notes themselves are never kept. Trailing
 * punctuation a sentence put after the link is dropped. Null when there is none.
 */
export function videoCallLink(...fields: readonly (string | null | undefined)[]): string | null {
  for (const field of fields) {
    if (!field) continue;
    for (const link of field.match(LINK_IN_TEXT) ?? []) {
      if (VIDEO_CALL_LINK.test(link)) return link.replace(/[.,;:!?]+$/, '');
    }
  }
  return null;
}

/** Half-open [start, end) in epoch milliseconds. */
export interface BusyInterval {
  start: number;
  end: number;
}

/**
 * An event that still exists as far as the calendar is concerned.
 *
 * A cancelled event is history the account hasn't finished tidying up, and it
 * shows in no calendar UI — counting one would mean the app says the day has
 * three things on it while every other app on the phone says two.
 */
export function isLiveEvent(event: Pick<BusyEvent, 'status'>): boolean {
  return event.status !== 'canceled';
}

/**
 * An event that takes time out of the day.
 *
 * Two exclusions, and both are the difference between a number worth showing
 * and one that's noise:
 *
 * - **All-day events are not time.** A birthday, a public holiday, a
 *   "Sarah out of office" marker — every one of those would otherwise book the
 *   entire day solid, and a calendar with any of them in it would report every
 *   day as full. They're still real events (`eventsIn` returns them, and a
 *   caption can say so); they just aren't minutes.
 * - **An event marked Free is the user saying it isn't busy.** Google Calendar
 *   and iOS both expose that switch, people use it for exactly this, and
 *   overriding it means the app is arguing with an answer it was given.
 *
 * Tentative counts as busy: a meeting you haven't declined is one you may have
 * to attend, and a schedule suggestion that assumes otherwise is optimistic in
 * the direction that hurts.
 */
export function occupiesTime(event: BusyEvent): boolean {
  return isLiveEvent(event) && !event.allDay && event.availability !== 'free';
}

/** Epoch ms, or null for anything unparseable — a bad date is not a busy day. */
function ms(iso: string): number | null {
  const value = new Date(iso).getTime();
  return Number.isFinite(value) ? value : null;
}

/**
 * An all-day event's [start, end) as local-midnight instants, or null for an
 * unparseable date.
 *
 * EventKit stores an all-day event's `startDate`/`endDate` as UTC midnight of
 * the calendar date it names, regardless of the device's own timezone — it's
 * the date the event is *on*, not a moment in the day. Comparing that instant
 * directly against a local day's [start, end) the way a timed event's instant
 * is compared (`ms` above) reads the wrong day in any zone behind UTC: UTC
 * midnight on the 13th is 5pm local on the 12th at UTC-7, which falls inside
 * the *12th's* local range, not the 13th's (#1725). Reading the UTC calendar
 * date back off the instant and rebuilding it as local midnight is what makes
 * the comparison ask about the calendar date rather than the instant.
 */
/**
 * The local days a range is asking about, as a [start, end) pair of midnight
 * instants — what an all-day event's own dates get compared against.
 *
 * A range here is a *logical* day: both callers anchor it with `getDayStart`,
 * so a `dayResetTime` of 04:00 makes "today" 04:00 to 04:00 rather than
 * midnight to midnight. Comparing an all-day event's instants against that
 * window directly puts *tomorrow's* all-day event on today, all day long
 * (#2019) — [Aug 24 04:00, Aug 25 04:00) genuinely overlaps the first four
 * hours of an event named Aug 25, so the overlap is real and the answer is
 * still wrong. An all-day event has no clock time to be inside a window with,
 * only a date to be *on*, so the question is widened to whole local days: the
 * day the range starts on, plus one for each further day it covers.
 */
function allDayWindowMs(rangeStart: Date, rangeEnd: Date): { start: number; end: number } {
  const first = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate());
  // Rounded, not floored: a day that lost or gained an hour to DST is still
  // one day, and a range shorter than a day still asks about the day it sits in.
  const days = Math.max(1, Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86400000));
  return {
    start: first.getTime(),
    end: new Date(first.getFullYear(), first.getMonth(), first.getDate() + days).getTime(),
  };
}

/**
 * A timed event that lasts a day or longer (an on-call week, or 12 AM to 12 AM).
 * It has no hours to place on a day's axis, so the calendar draws it in the
 * all-day strip, and it belongs to the dates it names, like an all-day event.
 */
export function runsAFullDay(event: BusyEvent): boolean {
  return new Date(event.end).getTime() - new Date(event.start).getTime() >= 24 * 60 * 60 * 1000;
}

/**
 * The local days a day-long timed event is on, as midnight instants. The end
 * date is exclusive: an event ending exactly at midnight is not on that day,
 * so 12 AM to 12 AM is one day rather than two.
 */
function fullDayRangeMs(event: BusyEvent): { start: number; end: number } | null {
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null;
  const atMidnight = end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0 && end.getMilliseconds() === 0;
  return {
    start: new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime(),
    end: new Date(end.getFullYear(), end.getMonth(), end.getDate() + (atMidnight ? 0 : 1)).getTime(),
  };
}

export function allDayRangeMs(event: BusyEvent): { start: number; end: number } | null {
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null;
  return {
    start: new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()).getTime(),
    end: new Date(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()).getTime(),
  };
}

/**
 * The intervals of [rangeStart, rangeEnd) that are already spoken for, clipped
 * to the range and **merged**.
 *
 * Merging rather than summing is the whole reason this returns intervals
 * instead of a number. Two overlapping hour-long meetings are one hour of busy,
 * not two — and double-booking is normal enough that summing durations
 * overstates a working week badly, in a way that only ever shows up as the app
 * refusing to suggest a day that's actually fine.
 *
 * Clipping matters for the same reason in the other direction: an event running
 * from 22:00 to 01:00 gives two hours to one day and one to the next, never
 * three to both.
 */
export function busyIntervalsIn(
  events: readonly BusyEvent[],
  rangeStart: Date,
  rangeEnd: Date
): BusyInterval[] {
  const from = rangeStart.getTime();
  const to = rangeEnd.getTime();
  if (!(to > from)) return [];

  const clipped: BusyInterval[] = [];
  for (const event of events) {
    if (!occupiesTime(event)) continue;
    const start = ms(event.start);
    const end = ms(event.end);
    if (start === null || end === null) continue;
    const lo = Math.max(start, from);
    const hi = Math.min(end, to);
    // Covers three cases at once: an event outside the range, one that ends
    // before it starts, and a zero-length one. None of them is time.
    if (hi <= lo) continue;
    clipped.push({ start: lo, end: hi });
  }

  clipped.sort((a, b) => a.start - b.start);

  const merged: BusyInterval[] = [];
  for (const interval of clipped) {
    const last = merged[merged.length - 1];
    // `<=` so two meetings that abut become one block rather than two with a
    // zero-length gap between them — `freeGapsIn` would otherwise offer that
    // gap as somewhere to put a task.
    if (last && interval.start <= last.end) {
      if (interval.end > last.end) last.end = interval.end;
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/** How many minutes of [rangeStart, rangeEnd) are already spoken for. */
export function busyMinutesIn(
  events: readonly BusyEvent[],
  rangeStart: Date,
  rangeEnd: Date
): number {
  const total = busyIntervalsIn(events, rangeStart, rangeEnd)
    .reduce((sum, i) => sum + (i.end - i.start), 0);
  return Math.round(total / 60000);
}

/**
 * What's left of [rangeStart, rangeEnd) once the busy intervals are taken out.
 *
 * `minMinutes` drops the slivers: a four-minute gap between two meetings is
 * arithmetically free and is not somewhere anything goes, so a caller asking
 * "where could this 30-minute task go" passes 30 and gets answers it can use.
 */
export function freeGapsIn(
  events: readonly BusyEvent[],
  rangeStart: Date,
  rangeEnd: Date,
  minMinutes = 0
): BusyInterval[] {
  const from = rangeStart.getTime();
  const to = rangeEnd.getTime();
  if (!(to > from)) return [];

  const gaps: BusyInterval[] = [];
  let cursor = from;
  for (const busy of busyIntervalsIn(events, rangeStart, rangeEnd)) {
    if (busy.start > cursor) gaps.push({ start: cursor, end: busy.start });
    cursor = Math.max(cursor, busy.end);
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });

  const floor = minMinutes * 60000;
  return gaps.filter(gap => gap.end - gap.start >= floor);
}

/** How many minutes of [rangeStart, rangeEnd) nothing has claimed. */
export function freeMinutesIn(
  events: readonly BusyEvent[],
  rangeStart: Date,
  rangeEnd: Date
): number {
  const span = Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 60000);
  if (span <= 0) return 0;
  return Math.max(0, span - busyMinutesIn(events, rangeStart, rangeEnd));
}

/**
 * Every live event overlapping the range, in start order — all-day ones
 * included, since "what's on today" is a different question from "how much of
 * today is gone".
 */
export function eventsIn(
  events: readonly BusyEvent[],
  rangeStart: Date,
  rangeEnd: Date
): BusyEvent[] {
  const from = rangeStart.getTime();
  const to = rangeEnd.getTime();
  const allDayWindow = allDayWindowMs(rangeStart, rangeEnd);
  return events
    .filter(event => {
      if (!isLiveEvent(event)) return false;
      // An all-day event is on a date rather than at a time, so both sides of
      // this comparison are dates: `allDayRangeMs` for the days the event
      // names (not its raw UTC-midnight instant, #1725) and `allDayWindowMs`
      // for the days the range covers (not its reset-time bounds, #2019).
      // `end > start` keeps a day that finished at the window's own start out
      // of it.
      if (event.allDay) {
        const range = allDayRangeMs(event);
        return range !== null
          && range.start < allDayWindow.end
          && range.end > allDayWindow.start;
      }
      const start = ms(event.start);
      const end = ms(event.end);
      if (start === null || end === null) return false;
      // A day-long timed event is on dates, not hours. Against a logical day
      // (04:00 to 04:00) a 12 AM to 12 AM event overlaps two of them, and the
      // all-day strip joined the two copies into a two-day bar.
      if (runsAFullDay(event)) {
        const range = fullDayRangeMs(event);
        return range !== null
          && range.start < allDayWindow.end
          && range.end > allDayWindow.start;
      }
      return start < to && end > from;
    })
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

/**
 * An all-day event the user marked as taking the day: busy or out of office.
 *
 * The one all-day event that counts against a day. `occupiesTime` leaves every
 * all-day event out, because most of them are dates rather than time (a
 * birthday, a holiday) and booking them solid would make every day read full.
 * But Calendar apps create all-day events as Free by default, so one left Busy
 * (a conference, "out of office") is the user having said the day is taken.
 * Tentative is left out here, unlike for a timed event: a tentative all-day
 * marker is a maybe about a whole day, too weak to call the day full.
 */
export function blocksWholeDay(event: BusyEvent): boolean {
  return isLiveEvent(event)
    && event.allDay
    && (event.availability === 'busy' || event.availability === 'unavailable');
}

/** Whether a range holds a `blocksWholeDay` event, by the dates the event names. */
export function hasWholeDayBlockIn(
  events: readonly BusyEvent[],
  rangeStart: Date,
  rangeEnd: Date
): boolean {
  return eventsIn(events.filter(blocksWholeDay), rangeStart, rangeEnd).length > 0;
}

/**
 * The next thing with a time on it at or after `from`, within the range.
 *
 * All-day events are skipped: this answers "what's next", and something with
 * no time can't be next. Anything already under way is skipped too — an event
 * you're sitting in is not the one you're being told about.
 */
export function nextEventAfter(
  events: readonly BusyEvent[],
  from: Date,
  rangeEnd: Date
): BusyEvent | null {
  const at = from.getTime();
  const to = rangeEnd.getTime();
  let best: BusyEvent | null = null;
  let bestStart = Infinity;
  for (const event of events) {
    if (!isLiveEvent(event) || event.allDay) continue;
    const start = ms(event.start);
    if (start === null || start < at || start >= to) continue;
    if (start < bestStart) {
      best = event;
      bestStart = start;
    }
  }
  return best;
}

/**
 * The link that opens Apple's Calendar app on the day of an event. iOS has no
 * link to one event, and none to the Google or Outlook app an account's events
 * came from, so this is as close as a link gets. `calshow:` takes seconds since
 * 2001-01-01 UTC.
 */
export function calendarAppUrl(start: string): string {
  const seconds = Math.floor((Date.parse(start) - Date.UTC(2001, 0, 1)) / 1000);
  return `calshow:${seconds}`;
}
