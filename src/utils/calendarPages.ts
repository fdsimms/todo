import { addDays } from 'date-fns/addDays';
import { addMonths } from 'date-fns/addMonths';
import { format } from 'date-fns/format';
import { isSameMonth } from 'date-fns/isSameMonth';
import { startOfMonth } from 'date-fns/startOfMonth';
import { dayKeyOf, dayKeyToDate } from './dateUtils';

/**
 * What the Calendar's pages hold and where they sit, kept out of the screen so
 * a page beside the one showing and the page it becomes are worked out by one
 * function each.
 */

/** What a turn of the Month view moves by: its grid's month, its folded grid's week, or the day list under it. */
export type MonthTurn = 'month' | 'week' | 'day';

/**
 * The month and the selected day a turn of the Month view lands on.
 *
 * A turn by month selects today when it lands back in today's month and the
 * 1st otherwise, so the day list is always about a day in the grid above it.
 * A turn by week or day carries the month along only when it leaves it.
 */
export function monthPageAt(
  from: { month: Date; selectedKey: string },
  turn: MonthTurn,
  direction: 1 | -1,
  today: Date,
): { month: Date; selectedKey: string } {
  if (turn === 'month') {
    const month = addMonths(from.month, direction);
    return { month, selectedKey: dayKeyOf(isSameMonth(month, today) ? today : startOfMonth(month)) };
  }
  const day = addDays(dayKeyToDate(from.selectedKey), turn === 'week' ? 7 * direction : direction);
  return { month: isSameMonth(day, from.month) ? from.month : startOfMonth(day), selectedKey: dayKeyOf(day) };
}

/** A run of days as the Calendar's title says it: "Jan 3 – 9", or "Jan 31 – Feb 6" across two months. */
export function daySpanLabel(first: Date, last: Date): string {
  return isSameMonth(first, last)
    ? `${format(first, 'MMM d')} – ${format(last, 'd')}`
    : `${format(first, 'MMM d')} – ${format(last, 'MMM d')}`;
}

/** One day as the Calendar's title says it. */
export function dayTitle(day: Date, isToday: boolean): string {
  return `${isToday ? 'Today' : format(day, 'EEE')}, ${format(day, 'MMM d')}`;
}

/** Three-letter months: beside the header's buttons "December 2026" was cut off at "December 2…". */
export function monthTitle(month: Date): string {
  return format(month, 'MMM yyyy');
}

/**
 * The longest titles each view can show, one per month, for `PeriodNav` to hold
 * room for. The widest is only known once it is drawn, so every candidate goes
 * to the layout rather than one picked here by counting letters. The numbers
 * are fixed wide ones, so the room is the same on every page.
 */
export function longestPeriodTitles(view: 'day' | 'days' | 'month'): string[] {
  return Array.from({ length: 12 }, (_, month) => {
    if (view === 'month') return monthTitle(new Date(2000, month, 1));
    if (view === 'day') return dayTitle(new Date(2000, month, 28), true);
    return daySpanLabel(new Date(2000, month, 28), new Date(2000, month + 1, 8));
  });
}

/**
 * Where a day beside the one showing should be scrolled to, so the same hour
 * is at the same height on both: each day has its own rows above the hours
 * (all-day events, meals), and they push the hours down by different amounts.
 *
 * At the very top it is the top of the neighbor too, so its rows above the
 * hours are in view rather than scrolled just out of it.
 */
export function alignedOffset(
  showing: { offset: number; hoursTop: number },
  neighbor: { hoursTop: number; contentHeight: number; viewHeight: number },
): number {
  if (showing.offset <= 0) return 0;
  const furthest = Math.max(0, neighbor.contentHeight - neighbor.viewHeight);
  return Math.max(0, Math.min(furthest, showing.offset + neighbor.hoursTop - showing.hoursTop));
}
