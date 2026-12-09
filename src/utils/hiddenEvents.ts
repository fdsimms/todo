import type { BusyEvent } from './calendarBusy';

/**
 * A calendar event the user has asked never to be shown on Today again — not a
 * `Task`, and not a write to the event itself (the calendar stays read-only,
 * see `calendarSync.ts`). Small and standalone for the same reason
 * `EventReminder` is: an event comes and goes as the 14-day `useCalendarStore`
 * window slides and has no completion state of its own.
 *
 * **Keyed by `(id, start)`, not `id` alone** — same reason as `EventReminder`:
 * EventKit shares one `id` across every instance of a recurring series, so
 * hiding today's 9am standup must not silently also hide tomorrow's.
 */
export interface HiddenEvent {
  key: string;
  eventId: string;
  /** ISO — the occurrence this hide applies to, not the series. */
  eventStart: string;
  /** ISO — when this occurrence is over, and so when the hide stops mattering. */
  eventEnd: string;
  /**
   * True for a hide of every event in a repeating series (`hiddenSeriesKey`),
   * which has no occurrence: `eventStart` and `eventEnd` are empty and it
   * lasts until the user shows the series again.
   */
  series?: boolean;
}

/** The key of a hide that covers a whole series, which `hiddenEventKey` can never produce (no start is `*`). */
export function hiddenSeriesKey(eventId: string): string {
  return `${eventId}|*`;
}

export function hiddenSeriesFromEvent(event: Pick<BusyEvent, 'id'>): HiddenEvent {
  return { key: hiddenSeriesKey(event.id), eventId: event.id, eventStart: '', eventEnd: '', series: true };
}

/**
 * Whether an event is hidden, by its own occurrence or by a hide of its
 * series. Every screen that leaves hidden events out asks this, never
 * `hiddenEventKey(...) in map` on its own, which misses a series hide.
 */
export function isEventHidden(
  hiddenByKey: Readonly<Record<string, HiddenEvent>>,
  event: Pick<BusyEvent, 'id' | 'start'>,
): boolean {
  return hiddenEventKey(event) in hiddenByKey || hiddenSeriesKey(event.id) in hiddenByKey;
}

/**
 * The hidden (id, start) pairs the widget leaves out. It reads the calendar
 * itself and matches an occurrence at a time, so a series hide is spelled out
 * as the occurrences of that series among `events` (the ones the app has read).
 */
export function hiddenOccurrences(
  hiddenByKey: Readonly<Record<string, HiddenEvent>>,
  events: readonly Pick<BusyEvent, 'id' | 'start'>[],
): { id: string; start: string }[] {
  const out = Object.values(hiddenByKey)
    .filter(h => !h.series)
    .map(h => ({ id: h.eventId, start: h.eventStart }));
  const seen = new Set(out.map(o => `${o.id}|${o.start}`));
  for (const e of events) {
    const k = `${e.id}|${e.start}`;
    if (!seen.has(k) && hiddenSeriesKey(e.id) in hiddenByKey) {
      seen.add(k);
      out.push({ id: e.id, start: e.start });
    }
  }
  return out;
}

export function hiddenEventKey(event: Pick<BusyEvent, 'id' | 'start'>): string {
  return `${event.id}|${event.start}`;
}

export function hiddenEventFromEvent(event: BusyEvent): HiddenEvent {
  return {
    key: hiddenEventKey(event),
    eventId: event.id,
    eventStart: event.start,
    eventEnd: event.end,
  };
}

/**
 * An event whose occurrence is over has nothing left to hide — the same call
 * `eventContextRows` makes about dropping a finished event from Today. Pruning
 * on the end, not the start, is the one difference from `isReminderStale`: a
 * hide is meant to last the whole event, not just until it begins.
 */
export function isHiddenEventStale(hidden: HiddenEvent, now: Date): boolean {
  if (hidden.series) return false;
  return Date.parse(hidden.eventEnd) <= now.getTime();
}

export function pruneStaleHiddenEvents(
  hiddenByKey: Readonly<Record<string, HiddenEvent>>,
  now: Date
): Record<string, HiddenEvent> {
  const kept: Record<string, HiddenEvent> = {};
  for (const [key, hidden] of Object.entries(hiddenByKey)) {
    if (!isHiddenEventStale(hidden, now)) kept[key] = hidden;
  }
  return kept;
}
