import type { BusyEvent } from './calendarBusy';
import { isLiveEvent } from './calendarBusy';
import type { EventTaskRule, Task } from '../types';
import { generatedSourceOf } from './generatedTasks';
import { pluralKeyVariants } from './groceryPlural';
import { derivedId, spawnSeed } from './syncIds';
import { parseRuleEstimate } from './ruleEstimate';
import { parseRuleCategory } from './ruleCategory';
import { parseRuleLog } from './ruleLog';
import { MIN_SIMILAR_LENGTH, isSingleTransposition, withinOneEdit } from './textSimilar';

/**
 * Event rules — "when something on the calendar says *flight*, add a task to
 * pack, three days before".
 *
 * The rules module for the `eventTask` generator (see `generatedTasks.ts` and
 * `docs/arch/generated-tasks.md`), store-free like `weatherTasks.ts` and
 * `calendarReviewTasks.ts` beside it: orchestration — reading settings,
 * reading the calendar window, calling `reconcileGeneratedTask` — lives in
 * `useTaskStore.ts`'s `checkEventTasks`. What's here is the storage
 * round-trip for the rule list, the matching predicate, and the handled
 * record's own pruning.
 *
 * **This is the first generator whose cue is text, and the boundary it works
 * inside is already written down.** `docs/arch/people.md`'s "Where the two
 * lines actually fall" settles that event *titles* are readable and attendees
 * are not, and that the app may not decide something is true off a title. This
 * does not decide: the user supplies both the word and the task, so the app is
 * only noticing that the word is present. That is exactly where `weatherTasks`
 * and `screenTimeRules` already sit, and it is the reason this may write a row
 * where `calendarHistory.ts` — which infers a meaning the user never stated —
 * may only offer one.
 *
 * **What it deliberately does not do is parse.** No date, no duration, no
 * category and no priority is read out of an event title, and `parseTaskInput`
 * is not reached for. That parser is built for text typed into this app behind
 * a sigil ("#home", "!high", "tmrw 5p"), and `calendarHistory.ts` already
 * states the asymmetry this side of it: a deliberate sigil earns a low bar, a
 * title somebody wrote for another purpose entirely gets the higher one. An
 * event also already carries a real date from EventKit, so the one field a
 * parse could plausibly contribute is the one field that needs it least.
 */

/** A rule can't be an empty task title — nothing to show on Today. */
export const EVENT_RULE_TITLE_MAX_LENGTH = 80;

/** Nor an empty cue, and the same ceiling keeps a stored phrase sane. */
export const EVENT_MATCH_MAX_LENGTH = 60;

/**
 * The shortest cue a rule may match on.
 *
 * `MIN_CALENDAR_NAME_LENGTH`'s reasoning, arrived at for names and true of any
 * word: a two-character cue is inside far too much. "PT" sits in nothing
 * useful and "Dr" is in "Drinks"; three is the floor rather than a cleverer
 * rule because the alternative is scoring a match, and a rule the user has to
 * *predict* is worse than one that occasionally misses.
 */
export const EVENT_MATCH_MIN_LENGTH = 3;

/**
 * The most keywords a single rule may carry.
 *
 * Each one is its own whole-word test, and `ruleMatchesTitle` runs every one
 * of them against every eligible event — a ceiling here is what keeps that
 * bounded, the same reasoning `DEFAULT_PILL_LIMIT` applies to an open-ended
 * pill grid. Six is generous for "flight / plane / layover / airport" and
 * still small enough to read as one rule rather than a list.
 */
export const EVENT_RULE_MAX_MATCHES = 6;

/**
 * The longest lead a rule may carry, and it is a mechanical ceiling rather
 * than a product one.
 *
 * `useCalendarStore` reads a 14-day forward window, so an event further out
 * than that is not visible to this generator at all. A rule with a 20-day lead
 * would therefore be asked to write its task on a day when the event it is
 * about cannot yet be seen — it would simply never fire, silently, which is
 * the worst way for a setting to be wrong. Kept in step with
 * `CALENDAR_WINDOW_DAYS` by the test that pins them together.
 */
export const EVENT_LEAD_DAYS_MAX = 14;

/**
 * How long after an event ends a follow-up rule (`afterEvent`) may still write
 * its task for it.
 *
 * It bounds two things at once. A rule switched on today does not reach back
 * through the whole calendar for appointments finished months ago, and the
 * handled record's entry for a follow-up outlives its event by exactly this
 * long (see `followUpHandledUntil`), which is what stops a task the user swept
 * away from being written again on the next foreground.
 */
export const FOLLOW_UP_LOOKBACK_DAYS = 7;

/**
 * How far ahead the follow-up read looks for another event that matches
 * (`skipIfUpcoming`). A follow-up booked three months out is still a follow-up
 * that is booked, so this is wider than the fortnight Today reads.
 */
export const FOLLOW_UP_AHEAD_DAYS = 180;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The two rules the feature ships with, pre-filled the way
 * `defaultWeatherRules` is: the app knows the shape of the answer, and typing
 * one from scratch is the trip a shipped default saves. Both still carry their
 * own `enabled`, and the generator's settings toggle (`eventTasks`) ships off
 * — see `GENERATED_KIND_SPECS.eventTask` — so nobody sees a task from these
 * until they turn the feature on.
 *
 * The ids are fixed rather than `generateId()`: these rules live only in
 * memory until somebody saves the list, and a generated task's id is derived
 * from its rule's (`spawnSeed.generated`). Minted fresh, two devices (or two
 * launches of one) named the same default rule differently and each wrote its
 * own copy of the task, which sync then delivered to both.
 */
export function defaultEventRules(): EventTaskRule[] {
  return [
    { id: 'default-event-flight', matches: ['flight'], title: 'Pack a bag', leadDays: 2, enabled: true },
    { id: 'default-event-dentist', matches: ['dentist'], title: 'Bring insurance card', leadDays: 0, enabled: true },
  ];
}

/**
 * `eventRules` off `dbGetSetting`, defensively — same shape as
 * `parseWeatherRules`: a malformed or missing stored value reads as "nothing
 * saved yet" rather than throwing, and a bad entry is dropped rather than
 * discarding the whole list.
 *
 * **Reads a legacy single `match` string as a one-entry `matches` array.**
 * An install that saved rules before multi-keyword support shipped has
 * `match: 'flight'` on disk, not `matches`; the array field wins when both
 * are present (nothing writes both), so this is read-compatibility only —
 * `setEventRules` always writes the new shape.
 */
export function parseEventRules(raw: string | null | undefined): EventTaskRule[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const out: EventTaskRule[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Partial<EventTaskRule> & { match?: unknown };
    const title = typeof r.title === 'string' ? r.title.trim().slice(0, EVENT_RULE_TITLE_MAX_LENGTH) : '';
    const rawMatches = Array.isArray(r.matches)
      ? r.matches
      : typeof r.match === 'string' ? [r.match] : [];
    const matches: string[] = [];
    for (const m of rawMatches) {
      if (typeof m !== 'string') continue;
      const cue = m.trim().slice(0, EVENT_MATCH_MAX_LENGTH);
      if (cue && !matches.some(existing => existing.toLowerCase() === cue.toLowerCase())) matches.push(cue);
      if (matches.length >= EVENT_RULE_MAX_MATCHES) break;
    }
    // Both halves are required: a rule with no cue matches everything and a
    // rule with no title has nothing to write. Dropped rather than repaired,
    // the call parseWeatherRules makes about a titleless entry.
    if (!title || matches.length === 0) continue;
    const afterEvent = r.afterEvent === true;
    // A follow-up has no lead: it lands the day the event ends, so a stored
    // lead would only be a number nothing reads and the editor hides.
    const beforeLeaving = !afterEvent && r.beforeLeaving === true;
    const leadDays = !afterEvent && !beforeLeaving && typeof r.leadDays === 'number' && Number.isFinite(r.leadDays)
      ? Math.min(EVENT_LEAD_DAYS_MAX, Math.max(0, Math.round(r.leadDays)))
      : 0;
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : derivedId(spawnSeed.ruleWithoutId('event', `${title}|${matches.join('|')}`)),
      matches,
      title,
      leadDays,
      enabled: r.enabled !== false,
      // Written only when set, so a rule saved before these existed round-trips
      // byte for byte and sync doesn't see every rule as edited.
      ...(afterEvent ? { afterEvent: true } : {}),
      ...(afterEvent && r.skipIfUpcoming === true ? { skipIfUpcoming: true } : {}),
      ...(beforeLeaving ? { beforeLeaving: true } : {}),
      ...parseRuleEstimate(r),
      ...parseRuleCategory(r),
      ...parseRuleLog(r),
    });
  }
  return out;
}

/** Same escape `calendarHistory.ts` uses, for the same whole-word test below. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A cue as it is compared against a title: trimmed, lowercased, and with runs
 * of whitespace flattened.
 *
 * The flattening matters because `ruleMatchesTitle` already flattens the
 * *haystack*, so without the matching call here a cue typed with a double
 * space between its words ("parent  evening") could never match anything.
 */
function normalizeCue(cue: string): string {
  return cue.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * A rule's keywords, normalized and with the unusable ones dropped.
 *
 * Below `EVENT_MATCH_MIN_LENGTH` a keyword is not a cue, and a rule part-way
 * through being typed holds one of those rather than a mistake — which is why
 * this returns a list to be counted rather than a boolean, and why an empty
 * result reads as "nothing to say yet" everywhere it is consulted.
 */
function ruleCues(rule: Pick<EventTaskRule, 'matches'>): string[] {
  return rule.matches
    .map(normalizeCue)
    .filter(cue => cue.length >= EVENT_MATCH_MIN_LENGTH);
}

/**
 * Every spelling of a cue that should count as the same cue — the cue itself,
 * plus the singular or plural of its last word.
 *
 * `pluralKeyVariants` is reused rather than reimplemented: it already knows
 * about sibilants (box/boxes), -ies (berry/berries), -ves (knife/knives) and
 * -oes (potato/potatoes), it varies the **last** word only so "parent evening"
 * pluralizes correctly, and it refuses to stem below three characters, which
 * is `EVENT_MATCH_MIN_LENGTH` by coincidence of both being the length below
 * which a word fragment stops meaning anything. It lives in a grocery-named
 * module and is domain-free; `foodSearchMatch.ts` already reaches for it from
 * outside groceries for the same reason.
 *
 * This is deliberately *not* a general fuzzy match. A plural is the one
 * difference between what somebody writes in a rule and what they write in a
 * calendar that is reliably not a different word, so it is the one widening
 * that costs nothing in predictability. Everything looser than this is
 * reported by `summarizeRuleAgainstEvents` as a near miss instead, where the
 * user decides rather than the app.
 */
function cueSpellings(cue: string): string[] {
  return [cue, ...pluralKeyVariants(cue)];
}

/** Whether one already-normalized cue appears as a whole word in a haystack. */
function cueInHaystack(cue: string, haystack: string): boolean {
  return cueSpellings(cue).some(spelling =>
    new RegExp(`(?<![a-z0-9])${escapeRegExp(spelling)}(?![a-z0-9])`).test(haystack));
}

/**
 * Whether **any** of `rule`'s keywords appears in an event title.
 *
 * Whole-word and case-insensitive, the identical test `peopleNamedInTitle`
 * applies (`(?<![a-z0-9]) … (?![a-z0-9])`), so "gym" does not fire on
 * "Gymnastics recital" and "PT" would not fire on "Optometrist" even if the
 * length floor let it through. A multi-word cue ("parent evening") works the
 * same way, with runs of whitespace in the title flattened first so a wrapped
 * or double-spaced title still matches. A rule with several keywords is an
 * OR: "flight" or "layover" or "airport" each independently fire it.
 *
 * **Singular and plural count as the same keyword** (see `cueSpellings`), in
 * both directions: a rule written "dentist" fires on "Dentists on Tuesday",
 * and a rule written "dentists" fires on "Dentist". That one tolerance was the
 * difference between a keyword working and a keyword silently doing nothing,
 * and unlike a scored match it cannot surprise you — no word gains a meaning
 * it did not have. It applies per keyword, so it composes with the OR above
 * rather than interacting with it.
 */
export function ruleMatchesTitle(rule: Pick<EventTaskRule, 'matches'>, title: string): boolean {
  const haystack = normalizeCue(title);
  if (!haystack) return false;
  return ruleCues(rule).some(cue => cueInHaystack(cue, haystack));
}

/**
 * The secondary line under a rule's title in `EventRulesSheet` — what it
 * matches, and when it fires relative to the event.
 *
 * Lives here rather than inline in the sheet for the reason
 * `weatherConditionLabel` does: it is the rule read back as a sentence, which
 * is a property of the rule rather than of the row drawing it, and it is
 * testable without a renderer.
 */
export function describeEventRule(rule: EventTaskRule): string {
  const cues = rule.matches.map(m => m.trim()).filter(Boolean);
  const words = cues.length > 0 ? cues.map(c => `“${c}”`) : ['“anything”'];
  const cue = words.length === 1
    ? words[0]
    : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
  if (rule.afterEvent) {
    return `${cue} · after it ends${rule.skipIfUpcoming ? ', unless another is booked' : ''}`;
  }
  if (rule.beforeLeaving) return `${cue} · before leaving`;
  if (rule.leadDays === 0) return `${cue} · same day`;
  if (rule.leadDays === 1) return `${cue} · 1 day before`;
  return `${cue} · ${rule.leadDays} days before`;
}

/**
 * The events a rule may be applied to at all.
 *
 * Three refusals, each of which is something that is not an appointment you
 * can prepare for:
 *
 * - **Nothing cancelled** (`isLiveEvent`) — the same call every other reader
 *   of this data makes.
 * - **Nothing already started.** A lead time is time *before* something, so a
 *   meeting that is under way has no preparation left to ask for. This is what
 *   stops a rule turned on this afternoon writing tasks for this morning.
 * - **All-day events are kept.** They are the one place `calendarBusy`'s own
 *   exclusion does not carry over: an all-day event is not *minutes*, which is
 *   what `occupiesTime` is about, but "Dad's birthday" and "Conference" are
 *   exactly the kind of entry a lead-time rule is for.
 */
export function eventIsRuleEligible(event: BusyEvent, now: Date): boolean {
  if (!isLiveEvent(event)) return false;
  const start = Date.parse(event.start);
  if (!Number.isFinite(start)) return false;
  return start > now.getTime();
}

/**
 * One occurrence's identity, and the reason it is not the event id alone.
 *
 * EventKit hands back every instance of a recurring event under the same
 * `calendarItemIdentifier`, so a standing "Flight home" would be one id and
 * twelve occurrences. `EventReminder` and `HiddenEvent` are both keyed this
 * way already and for this reason; this is the third.
 */
export function eventOccurrenceKey(event: Pick<BusyEvent, 'id' | 'start' | 'externalId'>): string {
  return `${event.externalId || event.id}|${event.start}`;
}

/**
 * The events a generator may write a task for now: those the calendar server
 * has named (`externalId`), so the task's key is the same on every device.
 *
 * An event without one is keyed by this device's own EventKit id, so two
 * phones each wrote their own copy of its task. It is usually an event made
 * moments ago that iCloud hasn't uploaded yet, and it is named on a later read,
 * so it waits for that. When no event in the read has a server id, this build
 * or calendar can't name any, and every event is returned keyed as before:
 * waiting would never end.
 */
export function eventsWithSharedKeys<E extends Pick<BusyEvent, 'externalId'>>(events: readonly E[]): readonly E[] {
  if (!events.some(e => !!e.externalId)) return events;
  return events.filter(e => !!e.externalId);
}

/**
 * Every key this occurrence may already be filed under: the one above, then
 * the local-id key it was given before the calendar server's id was read.
 *
 * The server id is what makes the key the same on two devices (the local id
 * is one device's alone, so each phone wrote its own copy of every task). A
 * task or handled entry written before that change, or before the server had
 * named a new event, is keyed by the local id, so anything deciding whether an
 * occurrence was already dealt with asks about both.
 */
export function eventOccurrenceKeys(event: Pick<BusyEvent, 'id' | 'start' | 'externalId'>): string[] {
  const key = eventOccurrenceKey(event);
  const local = `${event.id}|${event.start}`;
  return key === local ? [key] : [key, local];
}

/** `${eventId}|${eventStart}#${ruleId}` — one occurrence and the rule that named it. */
export function eventTaskSourceId(occurrenceKey: string, ruleId: string): string {
  return `${occurrenceKey}#${ruleId}`;
}

/**
 * The reverse of `eventTaskSourceId`, or null for anything that isn't one.
 *
 * Split on the **last** `#` rather than the first: an occurrence key is built
 * from an EventKit identifier this app does not get to choose the shape of,
 * where a rule id is always `generateId()`'s own alphabet. Splitting the other
 * way would mis-parse the day an identifier happened to contain a `#`.
 */
export function parseEventTaskSourceId(
  sourceId: string | null,
): { occurrenceKey: string; ruleId: string } | null {
  if (!sourceId) return null;
  const i = sourceId.lastIndexOf('#');
  if (i < 0) return null;
  const occurrenceKey = sourceId.slice(0, i);
  const ruleId = sourceId.slice(i + 1);
  if (!occurrenceKey || !ruleId) return null;
  return { occurrenceKey, ruleId };
}

/** The rule id an event task was generated from, or null for any other task. */
export function eventTaskRuleIdOf(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>): string | null {
  return parseEventTaskSourceId(generatedSourceOf(task, 'eventTask'))?.ruleId ?? null;
}

/**
 * The start instant out of an occurrence key, or null when it doesn't carry one.
 * Split on the last `|` for `parseEventTaskSourceId`'s reason: the id half is
 * EventKit's to shape and the start half is always an ISO string.
 */
function occurrenceStartOf(occurrenceKey: string): string | null {
  const i = occurrenceKey.lastIndexOf('|');
  if (i < 0) return null;
  const start = occurrenceKey.slice(i + 1);
  return Number.isFinite(Date.parse(start)) ? start : null;
}

/**
 * When the event a rule-written task was made for starts (ISO), read off the
 * source id alone so it works after the event has left the calendar window.
 * Null for any task that isn't an event task.
 */
export function eventTaskStartOf(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>): string | null {
  const parsed = parseEventTaskSourceId(generatedSourceOf(task, 'eventTask'));
  return parsed ? occurrenceStartOf(parsed.occurrenceKey) : null;
}

/**
 * The calendar event a rule-written task was made for, or null when the task
 * isn't one or the event is no longer in `events`. The widget uses this alone,
 * since it ships the title and leaves the words about when to Swift.
 */
export function eventTaskEventOf(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'>,
  events: readonly BusyEvent[],
): BusyEvent | null {
  const parsed = parseEventTaskSourceId(generatedSourceOf(task, 'eventTask'));
  if (!parsed) return null;
  return events.find(e => eventOccurrenceKeys(e).includes(parsed.occurrenceKey)) ?? null;
}

/**
 * The line a rule-written task shows so it reads as being about something:
 * "Interview with Acme · Tomorrow 3:00 PM" under "Prep for interview".
 *
 * **Derived at render and never stored on the task**, the call `projectQuietDays`
 * and the shortfall's missing-count chip make, and for their reason: the title is
 * whatever the calendar says right now, so a renamed event reads true and nothing
 * has to chase it. The cost is that the title is answerable only while the event
 * is in `useCalendarStore`'s window. Once it has left (it happened, or it was
 * deleted), the line falls back to the day the occurrence key still names, since
 * a row that says nothing about its event is the confusion this exists to fix,
 * and a row naming the wrong one would be worse. `formatDay` and `formatTime` are
 * passed in so this stays free of the device clock and the 12/24-hour setting.
 *
 * Null for any task that isn't one of these, so a caller can gate on the result.
 */
export function eventTaskContextLabel(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'>,
  events: readonly BusyEvent[],
  formatDay: (iso: string) => string,
  formatTime: (iso: string) => string,
): string | null {
  const parsed = parseEventTaskSourceId(generatedSourceOf(task, 'eventTask'));
  if (!parsed) return null;
  const event = events.find(e => eventOccurrenceKeys(e).includes(parsed.occurrenceKey));
  const start = event?.start ?? occurrenceStartOf(parsed.occurrenceKey);
  if (!start) return event?.title || null;
  // Day only once the event is gone: an all-day event starts at midnight, and
  // with no event left to say it was all-day, a time would read "12:00 AM".
  if (!event) return `Event on ${formatDay(start)}`;
  const when = event.allDay ? formatDay(start) : `${formatDay(start)} ${formatTime(start)}`;
  return `${event.title || 'Event'} · ${when}`;
}

/**
 * What the app has already written a task for, or considered and answered.
 *
 * Keyed by `eventTaskSourceId`, valued by the event occurrence's own end
 * instant (ISO) so the record can prune itself without going back to the
 * calendar. This is `remindersImportHandled`'s shape, not the generic
 * `(kind, sourceId)` suppression record `generatedTasks.ts` rules out — the
 * objection there is that a generic one grows without bound because nothing
 * general can say when an entry stops mattering. Here something can: an
 * occurrence that is over is never coming back, which is the same expiry
 * `pruneStaleReminders` and `pruneStaleHiddenEvents` already run on.
 *
 * It is what stands between a swiped-away task and the next foreground sweep,
 * the job `WeatherRule.lastFiredDayKey` does one shelf over. A rule there can
 * carry its own mark because it asks one question a day; a rule here is asked
 * about every event in a fourteen-day window at once, so the mark has to name
 * the occurrence rather than the day.
 */
export type HandledEventTasks = Record<string, string>;

/**
 * Whether this device's own calendar matched this occurrence, so its reading
 * that the occurrence has gone (cancelled, moved) is evidence about it.
 *
 * The handled record is device-local and written when this device writes a
 * row for an occurrence it matched. Calendars differ between devices (an
 * account on one phone only, an event keyed by one phone's EventKit id), and
 * a device that never matched an occurrence reads it as missing whatever
 * happened to it: the travel and wake-up passes deleted the other phone's
 * "Leave for" and wake-up rows, and the phone that set the alarm then took
 * its alarm away. A stale row is cleared only by a device that matched it.
 */
export function matchedHere(sourceId: string, handled: Readonly<HandledEventTasks>): boolean {
  return Object.prototype.hasOwnProperty.call(handled, sourceId);
}

/**
 * `eventTaskHandled` off `dbGetSetting`, defensively — same shape as
 * `parseEventRules`: an unreadable value reads as "nothing handled yet", and a
 * single bad entry is dropped rather than discarding the record. Erring toward
 * dropping is right here and is the opposite of the call `remindersImport`'s
 * name index makes: a lost entry costs one duplicate task the user can delete,
 * where a bogus one suppresses a rule for ever with nothing to point at.
 */
export function parseHandledEventTasks(raw: string | null | undefined): HandledEventTasks {
  if (!raw) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: HandledEventTasks = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!key || typeof value !== 'string') continue;
    if (!Number.isFinite(Date.parse(value))) continue;
    out[key] = value;
  }
  return out;
}

/** Drops every entry whose occurrence has finished. */
export function pruneHandledEventTasks(
  handled: Readonly<HandledEventTasks>,
  now: Date,
): HandledEventTasks {
  const kept: HandledEventTasks = {};
  for (const [key, endsAt] of Object.entries(handled)) {
    const end = Date.parse(endsAt);
    // An unparseable value has no expiry to judge and would otherwise be
    // immortal, so it is dropped rather than kept — the cost is one task
    // possibly written twice, against a record that never empties.
    if (Number.isFinite(end) && end > now.getTime()) kept[key] = endsAt;
  }
  return kept;
}

/** One rule/event pairing the sweep has decided to act on. */
export interface EventTaskMatch {
  sourceId: string;
  rule: EventTaskRule;
  event: BusyEvent;
  /** ISO — when this occurrence ends, which is when its handled entry expires. */
  endsAt: string;
  /**
   * The occurrence is this rule's event moved to a new start, whose old
   * occurrence was already handled. The sweep records it as handled and writes
   * nothing: the task already exists, at the old time.
   */
  carriedOver?: true;
}

/** The span of the calendar read that `events` came from. */
export interface EventWindow {
  start: Date;
  end: Date;
}

/**
 * Whether this occurrence is a handled one moved to a new start.
 *
 * A new start is a new occurrence key, so a moved event looked unhandled and
 * the rule wrote a second task. Read conservatively, as `movedLinkedEvents`
 * does, since an id names a whole series:
 *
 * - **A handled entry for this rule and this event id has a different start**
 *   that is still ahead.
 * - **That old occurrence is gone** from the window, and its start was inside
 *   the window, so its absence means something.
 * - **Exactly one live occurrence of the id is in the window.** Two or more is
 *   a series, and which of them the old one became is a guess. Refused.
 *
 * Wrong in the rare case (one occurrence of a series cancelled with another
 * still in range), and then the cost is one task not written.
 */
export type OccurrenceStub = Pick<BusyEvent, 'id' | 'externalId' | 'start' | 'status'>;

export function movedFromHandled(
  event: Pick<BusyEvent, 'id' | 'externalId' | 'start'>,
  ruleId: string,
  handled: Readonly<HandledEventTasks>,
  events: readonly OccurrenceStub[],
  now: Date,
  window: EventWindow,
): boolean {
  const ids = new Set([event.externalId || event.id, event.id]);
  const nowMs = now.getTime();
  const sameEvent = (e: OccurrenceStub) => isLiveEvent(e) && (ids.has(e.externalId || e.id) || ids.has(e.id));
  let sawOld = false;
  for (const key of Object.keys(handled)) {
    const parsed = parseEventTaskSourceId(key);
    if (!parsed || parsed.ruleId !== ruleId) continue;
    const i = parsed.occurrenceKey.lastIndexOf('|');
    if (i <= 0 || !ids.has(parsed.occurrenceKey.slice(0, i))) continue;
    const oldStart = Date.parse(parsed.occurrenceKey.slice(i + 1));
    if (!Number.isFinite(oldStart) || oldStart <= nowMs) continue;
    if (oldStart < window.start.getTime() || oldStart > window.end.getTime()) continue;
    if (eventOccurrenceKeys(event).includes(parsed.occurrenceKey)) continue;
    const oldStillThere = events.some(e => sameEvent(e) && eventOccurrenceKeys(e).includes(parsed.occurrenceKey));
    if (oldStillThere) continue;
    sawOld = true;
    break;
  }
  if (!sawOld) return false;
  return events.filter(sameEvent).length === 1;
}

/**
 * Every task the rules want written, given the calendar window as it stands.
 *
 * Pure, and `now`-injected rather than reading the clock, so the whole
 * decision is testable without a device. Ordering is by event start and then
 * by the rule's position in the list, so a sweep is deterministic and two
 * devices reconciling the same window agree.
 *
 * **A rule is only applied once its lead time has been reached.** A two-day
 * rule against a flight next Friday matches the flight today, but the task
 * belongs on Wednesday, and writing it now would put a row on Today that is
 * not about today — the thing `mealPlanNudge` gets to do deliberately and this
 * has no case for. So the match is held until the day it is due, which is also
 * what makes the fourteen-day window enough: by the time a task is wanted, its
 * event is at most `leadDays` away.
 */
/** Whether `handled` holds this occurrence and rule under either of its keys. */
function wasHandled(event: BusyEvent, ruleId: string, handled: Readonly<HandledEventTasks>): boolean {
  return eventOccurrenceKeys(event).some(key => eventTaskSourceId(key, ruleId) in handled);
}

export function matchedEventTasks(
  rules: readonly EventTaskRule[],
  events: readonly BusyEvent[],
  now: Date,
  handled: Readonly<HandledEventTasks>,
  window?: EventWindow,
): EventTaskMatch[] {
  const out: EventTaskMatch[] = [];
  const eligible = events
    .filter(event => eventIsRuleEligible(event, now))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  for (const event of eligible) {
    for (const rule of rules) {
      if (!rule.enabled) continue;
      // A follow-up is judged once its event is over, by `matchedFollowUpTasks`
      // below; this loop only ever sees events still ahead.
      if (rule.afterEvent) continue;
      if (!ruleMatchesTitle(rule, event.title)) continue;
      if (wasHandled(event, rule.id, handled)) continue;
      const sourceId = eventTaskSourceId(eventOccurrenceKey(event), rule.id);
      // Before the lead check, so the new key is recorded at once and the old
      // entry expiring cannot let the task be written for the moved event.
      if (window && movedFromHandled(event, rule.id, handled, events, now, window)) {
        out.push({ sourceId, rule, event, endsAt: event.end, carriedOver: true });
        continue;
      }
      if (!leadTimeReached(event, rule, now)) continue;
      out.push({ sourceId, rule, event, endsAt: event.end });
    }
  }
  return out;
}

/**
 * Whether the follow-up window is worth reading: the generator is on and at
 * least one enabled rule fires after its event. Anybody with none pays for no
 * extra read.
 */
export function needsFollowUpWindow(eventTasksOn: boolean, rules: readonly EventTaskRule[]): boolean {
  return eventTasksOn && rules.some(rule => rule.enabled && rule.afterEvent === true);
}

/**
 * The handled record's expiry for a follow-up's occurrence: its end plus the
 * lookback. `pruneHandledEventTasks` drops an entry once its value has passed,
 * and a follow-up is written *after* the event ends, so an entry expiring at
 * the end itself would be pruned the moment it was made and the task written
 * again on the next sweep.
 */
export function followUpHandledUntil(event: Pick<BusyEvent, 'end'>): string {
  return new Date(Date.parse(event.end) + FOLLOW_UP_LOOKBACK_DAYS * DAY_MS).toISOString();
}

/**
 * Every follow-up task the `afterEvent` rules want written: an event that
 * matched has ended, within `FOLLOW_UP_LOOKBACK_DAYS`, and nothing says to
 * hold it back.
 *
 * `events` must reach both ways: back far enough to see an event that ended
 * days ago, and ahead far enough to see the next one (the fortnight Today reads
 * does neither). The caller passes the dedicated follow-up window.
 *
 * **`skipIfUpcoming` is judged on the whole list, not per occurrence.** Another
 * event this rule matches that has not started yet means the follow-up is
 * already booked, so nothing is written for any finished one. Such a skip is
 * deliberately not recorded as handled: if the booked event is cancelled
 * within the lookback, the task is still wanted, and the next sweep writes it.
 * When several have finished and none is ahead, only the latest is asked
 * about, so one visit never produces two identical tasks.
 *
 * An event still under way is neither finished nor upcoming, so it neither
 * fires nor blocks. Pure and `now`-injected like `matchedEventTasks`.
 */
export function matchedFollowUpTasks(
  rules: readonly EventTaskRule[],
  events: readonly BusyEvent[],
  now: Date,
  handled: Readonly<HandledEventTasks>,
): EventTaskMatch[] {
  const nowMs = now.getTime();
  const floorMs = nowMs - FOLLOW_UP_LOOKBACK_DAYS * DAY_MS;
  const out: EventTaskMatch[] = [];

  for (const rule of rules) {
    if (!rule.enabled || !rule.afterEvent) continue;
    const matching = events.filter(e => isLiveEvent(e) && ruleMatchesTitle(rule, e.title));
    if (rule.skipIfUpcoming && matching.some(e => Date.parse(e.start) > nowMs)) continue;

    let finished = matching
      .filter(e => {
        const end = Date.parse(e.end);
        return Number.isFinite(end) && end <= nowMs && end > floorMs;
      })
      .sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
    if (rule.skipIfUpcoming) finished = finished.slice(-1);

    for (const event of finished) {
      if (wasHandled(event, rule.id, handled)) continue;
      const sourceId = eventTaskSourceId(eventOccurrenceKey(event), rule.id);
      out.push({ sourceId, rule, event, endsAt: followUpHandledUntil(event) });
    }
  }
  return out;
}

/**
 * Whether the day a rule's task belongs on has arrived.
 *
 * Compared on whole local days rather than on a 48-hour subtraction, so a
 * two-day rule against a Friday evening flight lands on Wednesday whatever
 * hour the sweep happens to run at. Deliberately not `dayResetTime`-aware:
 * `today` is the calendar date of `now`, on purpose. Read as the logical day,
 * a same-day rule for an event between midnight and the reset (a 02:00 flight
 * under a 04:00 reset) would never fire, since the event has started by the
 * time the logical day reaches its date. Firing a few hours early instead is
 * harmless: the day the task is written on is decided by `dueDate` below, so
 * it waits in Later until its day begins.
 */
export function leadTimeReached(event: BusyEvent, rule: EventTaskRule, now: Date): boolean {
  const start = new Date(event.start);
  const firesOn = new Date(start.getFullYear(), start.getMonth(), start.getDate() - rule.leadDays);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return firesOn.getTime() <= today.getTime();
}

/**
 * What a rule currently finds in the calendar window, and what it nearly
 * found.
 *
 * **This is a feedback surface, not a second matcher.** Nothing here writes a
 * task, widens `ruleMatchesTitle`, or feeds `matchedEventTasks`. It exists
 * because a rule that matches nothing and a rule that has nothing to match are
 * indistinguishable from the outside — both produce silence — and that
 * ambiguity is the whole reason a mistyped cue can sit in Settings for months.
 * Showing the count resolves it at the moment somebody is choosing the word.
 *
 * It sits on the "offer, never decide" side of the line `calendarHistory.ts`
 * draws: a near miss is shown to a person who then edits their own rule or
 * their own event, exactly as a history suggestion is shown rather than
 * accepted on their behalf.
 *
 * Pure and `now`-injected like everything else in this file, so it is testable
 * without a device.
 */
export interface EventNearMiss {
  event: BusyEvent;
  /** The word in the title that came close, as the title spells it. */
  word: string;
}

export interface RuleMatchSummary {
  /**
   * The rule's usable keywords, normalized — empty when it has none long
   * enough to be a cue.
   *
   * Empty is load-bearing rather than tidiness: a rule the user is halfway
   * through typing, and the blank rule the "New rule" button creates, both
   * have no usable keyword and an empty `matched` — identical to a finished
   * rule that finds nothing. Without this field the sheet would greet every
   * new rule with a warning about matching nothing, before it has been
   * written.
   */
  cues: string[];
  /** Upcoming events this rule matches, earliest first. */
  matched: BusyEvent[];
  /**
   * Upcoming events holding a word close to the cue but not close enough to
   * fire. Only ever populated for events that did *not* match.
   */
  nearMisses: EventNearMiss[];
}

/**
 * Whether `word` is close enough to `cue` to be worth pointing at, given that
 * it is already known not to match.
 *
 * Two tests, with different floors on purpose:
 *
 * - **Within one edit, or one adjacent transposition**, floored at
 *   `MIN_SIMILAR_LENGTH` (4). Below that a single edit is most of the word,
 *   and "ham"/"jam" are both real — the reasoning that floor was written for,
 *   unchanged here. The transposition arm is what `withinOneEdit` refuses for
 *   groceries and this wants: "dentsit" is a slip, not another word, and the
 *   cost of naming it here is one line of text rather than a written row.
 * - **One is a prefix of the other**, floored at `EVENT_MATCH_MIN_LENGTH` (3).
 *   A shared prefix is far stronger evidence than a shared edit, so it earns
 *   the lower floor, and it is what catches the case the whole-word rule
 *   deliberately refuses: "gym" against "Gymnastics recital". That refusal
 *   stays correct, and this is how somebody finds out about it rather than
 *   wondering.
 */
function isNearMiss(word: string, cue: string): boolean {
  if (word === cue) return false;
  const shortest = Math.min(word.length, cue.length);
  if (shortest >= MIN_SIMILAR_LENGTH
    && (withinOneEdit(word, cue) || isSingleTransposition(word, cue))) return true;
  return shortest >= EVENT_MATCH_MIN_LENGTH
    && (word.startsWith(cue) || cue.startsWith(word));
}

/**
 * The runs of `wordCount` consecutive words in a title, so a multi-word cue is
 * compared against the same shape it is. A one-word cue reduces to the plain
 * list of words.
 */
function wordRuns(title: string, wordCount: number): string[] {
  const words = normalizeCue(title).split(' ').filter(Boolean);
  if (wordCount < 1 || words.length < wordCount) return [];
  const runs: string[] = [];
  for (let i = 0; i + wordCount <= words.length; i++) {
    runs.push(words.slice(i, i + wordCount).join(' '));
  }
  return runs;
}

/**
 * Every eligible upcoming event a rule matches, plus the ones it nearly
 * matched.
 *
 * Eligibility is `eventIsRuleEligible`, the same gate `matchedEventTasks`
 * applies, so the count reports on exactly the events the rule could ever fire
 * on. A rule is summarized as a whole rather than per keyword, matching how it
 * fires: the keywords are an OR, so one of them finding something is the rule
 * finding something. It deliberately ignores `leadDays` and the handled
 * record: this answers "does this rule find anything", not "is a task due
 * today", and subtracting
 * already-written tasks from the count would make a working rule read as a
 * broken one the day after it fired.
 *
 * A disabled rule is summarized the same as an enabled one. What the cue finds
 * is a property of the cue, and somebody switching a rule back on wants to
 * know that before they do it, not after.
 */
export function summarizeRuleAgainstEvents(
  rule: EventTaskRule,
  events: readonly BusyEvent[],
  now: Date,
): RuleMatchSummary {
  const cues = ruleCues(rule);
  const summary: RuleMatchSummary = { cues, matched: [], nearMisses: [] };
  if (cues.length === 0) return summary;

  const eligible = events
    .filter(event => eventIsRuleEligible(event, now))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  for (const event of eligible) {
    if (ruleMatchesTitle(rule, event.title)) {
      summary.matched.push(event);
      continue;
    }
    // Every keyword gets its own pass, against runs of its own word count, so
    // a two-word keyword is compared with two-word runs and a one-word one
    // with single words. Each is measured against all of its spellings too, so
    // a rule written "dentists" still reports "Dentistry" as a near miss
    // rather than only measuring from the plural the user happened to type.
    // First hit wins; the line only has room to name one event anyway.
    const near = cues
      .flatMap(cue => wordRuns(event.title, cue.split(' ').length)
        .filter(run => cueSpellings(cue).some(spelling => isNearMiss(run, spelling))))
      .find(Boolean);
    if (near) summary.nearMisses.push({ event, word: near });
  }
  return summary;
}

/**
 * The summary read back as the line shown under a rule in `EventRulesSheet`,
 * or null when there is nothing honest to say.
 *
 * Null rather than "no matches" in two cases, and the distinction is the same
 * one `loaded` draws throughout `useCalendarStore`: a window that has not been
 * read is not an empty window. A rule with no keyword long enough to match
 * anything is the other, since that is what a half-typed rule looks like and
 * it is not a mistake yet.
 */
export function describeRuleMatches(summary: RuleMatchSummary): string | null {
  const { cues, matched, nearMisses } = summary;
  if (cues.length === 0) return null;
  if (matched.length === 1) return '1 upcoming event matches';
  if (matched.length > 1) return `${matched.length} upcoming events match`;
  if (nearMisses.length > 0) {
    return `No upcoming events match. Closest: “${nearMisses[0].event.title}”`;
  }
  return 'No upcoming events match';
}
