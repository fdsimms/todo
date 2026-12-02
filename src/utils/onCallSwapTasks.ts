import { isLiveEvent, type BusyEvent } from './calendarBusy';
import type { Task } from '../types';
import { generatedSourceOf } from './generatedTasks';
import {
  eventOccurrenceKey,
  eventOccurrenceKeys,
  eventTaskSourceId,
  movedFromHandled,
  parseEventTaskSourceId,
  type EventWindow,
  type HandledEventTasks,
  type OccurrenceStub,
} from './eventTasks';

/**
 * "Find someone to swap on call for <event>": a task for each event that runs into
 * an on-call stretch (`onCallConflicts` in `onCall.ts`). The rules module for the
 * `onCallSwap` generator, store-free like `eventTasks.ts` beside it; the sweep is
 * `src/store/onCallSwapSweep.ts`.
 *
 * **It shares the event-task machinery rather than copying it.** The source id is
 * an event task's (`${occurrenceKey}#onCallSwap`, the occurrence key being the
 * event id and its start, so one standing meeting is not one task for all of them),
 * and the record that keeps a deleted or ticked task from coming back is the same
 * `eventTaskHandled`, pruned on the same expiry (the event's end). A rule id that
 * can never be a real `generateId()` is what keeps the two from touching.
 *
 * **A conflict going away does not delete the task.** The user may already have
 * messaged someone, and the app never removes a row a person has likely acted on.
 * It says so on the row instead (`onCallSwapContext`), derived at render and never
 * stored, so a swap that was arranged reads as done and not as a task that vanished.
 */

/** The rule id in an on-call swap's source id. Never a `generateId()` value. */
export const ON_CALL_SWAP_RULE_ID = 'onCallSwap';

/**
 * How far ahead of an event its swap task is written. A clash weeks out is not a
 * task for today: it fills Today with things that may well change before then,
 * and a week is time enough to arrange a swap. The conflict itself is still known
 * further out (the warnings and the row's "no longer conflicts" read the whole
 * window), so a task written now does not read as stale once the event is further
 * than this.
 */
export const ON_CALL_SWAP_AHEAD_DAYS = 7;

/** The longest an event's title may run in a task title before it is cut. */
const TITLE_EVENT_MAX = 60;

export function onCallSwapSourceId(event: Pick<BusyEvent, 'id' | 'start' | 'externalId'>): string {
  return eventTaskSourceId(eventOccurrenceKey(event), ON_CALL_SWAP_RULE_ID);
}

/** The task's own words. An untitled event is real, so it gets a name here. */
export function onCallSwapTitle(event: Pick<BusyEvent, 'title'>): string {
  const name = event.title.trim() || 'an event';
  const short = name.length > TITLE_EVENT_MAX ? `${name.slice(0, TITLE_EVENT_MAX - 1).trimEnd()}…` : name;
  return `Find someone to swap on call for ${short}`;
}

/** One conflict the sweep has decided to write a task for. */
export interface OnCallSwapMatch {
  sourceId: string;
  event: BusyEvent;
  /** ISO. When the occurrence ends, which is when its handled entry expires. */
  endsAt: string;
  /**
   * The occurrence is a handled one moved to a new start. The sweep records it as
   * handled and writes nothing: the task already exists, for the old time.
   */
  carriedOver?: true;
}

/** Every event the calendar read saw, and the span it covered, for telling a move from a series. */
export interface OnCallReadContext {
  occurrences: readonly OccurrenceStub[];
  window: EventWindow;
}

/**
 * The conflicts still worth a task: not over, within `aheadDays`, and not already
 * written for or answered. A key written before the calendar server named the event is checked
 * too (`eventOccurrenceKeys`), or the same event is two tasks across the change.
 *
 * **A moved event is carried over, not matched again** (`movedFromHandled`, as for an event
 * task). A new start is a new key, so dragging an event around the calendar wrote a task for
 * every spot it landed in on a shift. With `read` the carry-over applies; without it every
 * new start is a new conflict.
 */
export function matchedOnCallSwaps(
  conflicts: readonly BusyEvent[],
  now: Date,
  handled: Readonly<HandledEventTasks>,
  aheadDays: number,
  read?: OnCallReadContext,
): OnCallSwapMatch[] {
  const out: OnCallSwapMatch[] = [];
  const horizon = now.getTime() + aheadDays * 86400000;
  for (const event of conflicts) {
    const end = Date.parse(event.end);
    const start = Date.parse(event.start);
    if (!Number.isFinite(end) || end <= now.getTime()) continue;
    if (!Number.isFinite(start)) continue;
    const alreadyHandled = eventOccurrenceKeys(event).some(
      key => eventTaskSourceId(key, ON_CALL_SWAP_RULE_ID) in handled,
    );
    if (alreadyHandled) continue;
    // Before the look-ahead check, so the new key is recorded at once and the old
    // entry expiring cannot let a task be written for the moved event.
    if (read && movedFromHandled(event, ON_CALL_SWAP_RULE_ID, handled, read.occurrences, now, read.window)) {
      out.push({ sourceId: onCallSwapSourceId(event), event, endsAt: event.end, carriedOver: true });
      continue;
    }
    // Not yet: it is written once it is within `aheadDays`, when it will be seen.
    if (start > horizon) continue;
    out.push({ sourceId: onCallSwapSourceId(event), event, endsAt: event.end });
  }
  return out;
}

/** The occurrence key and its start (ISO) in an on-call swap task, or null. */
function occurrenceOf(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>): { key: string; start: string } | null {
  const parsed = parseEventTaskSourceId(generatedSourceOf(task, 'onCallSwap'));
  if (!parsed || parsed.ruleId !== ON_CALL_SWAP_RULE_ID) return null;
  const start = parsed.occurrenceKey.slice(parsed.occurrenceKey.lastIndexOf('|') + 1);
  return Number.isFinite(Date.parse(start)) ? { key: parsed.occurrenceKey, start } : null;
}

export interface OnCallSwapContext {
  /** "Sat, Nov 21 7:00 PM", or "No longer conflicts" once it doesn't. */
  label: string;
  stale: boolean;
}

/**
 * What the row says about its event: when it is, or that it no longer clashes.
 * Null for any other task, and while the read hasn't landed (`loaded`): an unread
 * window must not be taken for "the conflict is gone".
 *
 * Stale means the event's occurrence is no longer among the conflicts and has not
 * started: it moved, was deleted or the shift was swapped. An event that has begun
 * is left alone, since it may have dropped out only by finishing.
 */
export function onCallSwapContext(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'>,
  conflicts: readonly BusyEvent[],
  loaded: boolean,
  now: Date,
  formatWhen: (event: Pick<BusyEvent, 'start' | 'allDay'> | { start: string; allDay: boolean }) => string,
  occurrences: readonly OccurrenceStub[],
): OnCallSwapContext | null {
  const occurrence = occurrenceOf(task);
  if (!occurrence || !loaded) return null;
  const event = conflicts.find(e => eventOccurrenceKeys(e).includes(occurrence.key));
  if (event) return { label: formatWhen(event), stale: false };
  if (Date.parse(occurrence.start) <= now.getTime()) return null;
  // The event was moved and still clashes: say when it is now, not that it stopped.
  const moved = movedConflict(occurrence.key, conflicts, occurrences);
  if (moved) return { label: formatWhen(moved), stale: false };
  return { label: 'No longer conflicts', stale: true };
}

/**
 * The conflict this occurrence became when its event was moved, or null. A move is
 * read as `movedFromHandled` reads one: the id has exactly one live occurrence in the
 * whole read (more is a series, and which one this was is a guess), it is not the
 * occurrence the task was written for, and it is among the conflicts.
 */
function movedConflict(
  key: string,
  conflicts: readonly BusyEvent[],
  occurrences: readonly OccurrenceStub[],
): BusyEvent | null {
  const id = key.slice(0, key.lastIndexOf('|'));
  const named = (e: Pick<BusyEvent, 'id' | 'externalId'>) => (e.externalId || e.id) === id || e.id === id;
  const same = occurrences.filter(e => isLiveEvent(e) && named(e));
  if (same.length !== 1) return null;
  return conflicts.find(c => named(c) && c.start === same[0].start) ?? null;
}
