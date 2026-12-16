import { addDays } from 'date-fns/addDays';
import type { BusyEvent } from './calendarBusy';
import { dayKeyOf } from './dateUtils';

/** How far each way the search reads. One year: past what the grid and Today ever hold. */
export const CALENDAR_SEARCH_DAYS = 365;

export type CalendarSearchScope = 'upcoming' | 'past' | 'all';

/** The span a search reads, from the day start of `now` out `CALENDAR_SEARCH_DAYS` each way. */
export function calendarSearchWindow(now: Date): { start: Date; end: Date } {
  return { start: addDays(now, -CALENDAR_SEARCH_DAYS), end: addDays(now, CALENDAR_SEARCH_DAYS) };
}

/** Every word of the query, lowercased; empty for a blank query. */
function words(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Whether every word of the query is in the event's title or location. Notes
 * are never read, so they can't be searched (`BusyEvent` doesn't carry them).
 */
export function eventMatches(event: Pick<BusyEvent, 'title' | 'location'>, query: string): boolean {
  const terms = words(query);
  if (terms.length === 0) return false;
  const haystack = `${event.title} ${event.location ?? ''}`.toLowerCase();
  return terms.every(t => haystack.includes(t));
}

/** `[start, end]` ranges of each query word in `text`, merged, for highlighting. */
export function matchRanges(text: string, query: string): [number, number][] {
  const lower = text.toLowerCase();
  const found: [number, number][] = [];
  for (const term of words(query)) {
    let from = 0;
    for (;;) {
      const at = lower.indexOf(term, from);
      if (at < 0) break;
      found.push([at, at + term.length]);
      from = at + term.length;
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

export interface CalendarSearchDay {
  /** Local day key of the events' start. */
  key: string;
  events: BusyEvent[];
}

/**
 * The matching events grouped by the day they start on. Upcoming is today
 * onward, soonest first, and an event still running counts; Past is before now,
 * most recent first; All is every match, soonest first. `isHidden` leaves out
 * what the person hid, as the grid does.
 */
export function searchCalendarEvents(
  events: readonly BusyEvent[],
  query: string,
  scope: CalendarSearchScope,
  now: Date,
  isHidden: (event: BusyEvent) => boolean,
): CalendarSearchDay[] {
  const nowMs = now.getTime();
  const picked = events.filter(e => {
    if (isHidden(e) || !eventMatches(e, query)) return false;
    const over = new Date(e.end).getTime() <= nowMs;
    return scope === 'all' || (scope === 'past' ? over : !over);
  });
  const dir = scope === 'past' ? -1 : 1;
  picked.sort((a, b) => dir * (new Date(a.start).getTime() - new Date(b.start).getTime()));
  const days: CalendarSearchDay[] = [];
  for (const e of picked) {
    const key = dayKeyOf(new Date(e.start));
    const last = days[days.length - 1];
    if (last && last.key === key) last.events.push(e);
    else days.push({ key, events: [e] });
  }
  return days;
}
