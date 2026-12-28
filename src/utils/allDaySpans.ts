import type { BusyEvent } from './calendarBusy';

/**
 * The all-day strip of a multi-day view, with an event that runs several days
 * drawn once across them rather than as a clipped copy in every column.
 *
 * Two copies are one event when they share an id and a start (`eventsIn` hands
 * the same event to each day it touches). A run of neighbouring days is one bar;
 * a gap in the days makes two. Only `maxRows` rows are drawn, longest bars
 * first, and whatever doesn't fit is counted per day in `hidden`, which is
 * what each day's "+N more" reads.
 */

export interface AllDayBar {
  /** The first day's copy of the event. */
  event: BusyEvent;
  startColumn: number;
  /** How many days it covers. */
  span: number;
}

export interface AllDayLayout {
  rows: AllDayBar[][];
  /** Per day, how many events didn't fit in `rows`. */
  hidden: number[];
}

export function layoutAllDay(days: readonly (readonly BusyEvent[])[], maxRows: number): AllDayLayout {
  const firstSeen = new Map<string, { event: BusyEvent; columns: number[]; order: number }>();
  days.forEach((events, column) => {
    for (const event of events) {
      const key = `${event.id}:${event.start}`;
      const seen = firstSeen.get(key);
      if (seen) seen.columns.push(column);
      else firstSeen.set(key, { event, columns: [column], order: firstSeen.size });
    }
  });

  const bars: (AllDayBar & { order: number })[] = [];
  for (const { event, columns, order } of firstSeen.values()) {
    let runStart = columns[0];
    columns.forEach((column, i) => {
      if (i + 1 < columns.length && columns[i + 1] === column + 1) return;
      bars.push({ event, startColumn: runStart, span: column - runStart + 1, order });
      runStart = columns[i + 1];
    });
  }
  bars.sort((a, b) => b.span - a.span || a.startColumn - b.startColumn || a.order - b.order);

  const rows: AllDayBar[][] = [];
  const taken: boolean[][] = [];
  const hidden = days.map(() => 0);
  for (const bar of bars) {
    const end = bar.startColumn + bar.span;
    let placed = false;
    for (let r = 0; r < maxRows && !placed; r += 1) {
      taken[r] ??= days.map(() => false);
      let free = true;
      for (let c = bar.startColumn; c < end; c += 1) if (taken[r][c]) free = false;
      if (!free) continue;
      for (let c = bar.startColumn; c < end; c += 1) taken[r][c] = true;
      (rows[r] ??= []).push({ event: bar.event, startColumn: bar.startColumn, span: bar.span });
      placed = true;
    }
    if (!placed) for (let c = bar.startColumn; c < end; c += 1) hidden[c] += 1;
  }
  rows.forEach(row => row.sort((a, b) => a.startColumn - b.startColumn));
  return { rows, hidden };
}

/**
 * The most rows the folded all-day strip takes. A page with fewer events takes
 * fewer, down to none.
 */
export const FOLDED_ALL_DAY_SLOTS = 2;

/**
 * The all-day strip fitted into at most `slots` rows. When every bar fits, all
 * of them are drawn. When they don't, the last slot is kept for the days'
 * "+N more" and `hidden` says how many each day has left out. `needed` is how
 * many rows would show everything, which is what unfolding asks for.
 */
export function fitAllDay(days: readonly (readonly BusyEvent[])[], slots: number): AllDayLayout & { needed: number } {
  const all = layoutAllDay(days, Number.MAX_SAFE_INTEGER);
  const needed = all.rows.length;
  if (needed <= slots) return { ...all, needed };
  return { ...layoutAllDay(days, Math.max(1, slots - 1)), needed };
}

/**
 * How many rows a page's header has under its day names: the all-day rows it
 * needs (at most `slots`), and one for the untimed counts where any day has
 * one. The owner's choice, 28 December 2026: the header fits its own page, so
 * the hours move when a turn lands on a page with more or fewer rows. Turned
 * down: the same height on every page, which left empty rows.
 */
export function headerRowCount(
  days: readonly (readonly BusyEvent[])[],
  untimed: readonly number[],
  slots: number,
): number {
  const allDayRows = slots === 0 ? 0 : Math.min(fitAllDay(days, slots).needed, slots);
  return allDayRows + (untimed.some(count => count > 0) ? 1 : 0);
}
