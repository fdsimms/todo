import { startOfMonth } from 'date-fns/startOfMonth';
import { endOfMonth } from 'date-fns/endOfMonth';
import { startOfWeek } from 'date-fns/startOfWeek';
import { endOfWeek } from 'date-fns/endOfWeek';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import type { WeekStart } from '../store/useSettingsStore';

const SUNDAY_FIRST_HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * The seven single-letter column headers above a month grid, rotated to match
 * `weekStartsOn`. Shared by the three calendars (CalendarPicker, WhenPicker,
 * RemindMePicker), which each used to hold their own Sunday-first copy — and
 * a rotated grid over unrotated headers is off by a day in silence, so this is
 * worth having in one tested place.
 */
export function weekdayHeaders(weekStartsOn: WeekStart = 0): string[] {
  return [
    ...SUNDAY_FIRST_HEADERS.slice(weekStartsOn),
    ...SUNDAY_FIRST_HEADERS.slice(0, weekStartsOn),
  ];
}

/**
 * The seven days of the week `date` falls in, rotated to match `weekStartsOn`.
 *
 * Same parameter-with-a-default shape as buildCalendarGrid, and for the same
 * reason: it stays a pure function its tests can drive without a store.
 *
 * `weekdayHeaders` is deliberately *not* its companion here the way it is for
 * the month grid — the meal plan renders seven vertical day sections rather
 * than seven columns, so there is nothing to label. (At 390pt a 7-column strip
 * gives each day ~52pt, which cannot hold "Sausage & fennel ragù". A strip is a
 * date-*picker* affordance; every cell of a week plan carries content.)
 */
export function buildWeekDays(date: Date, weekStartsOn: WeekStart = 0): Date[] {
  const start = startOfWeek(date, { weekStartsOn });
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/**
 * The days to render for a month grid: the whole month, padded out to complete
 * weeks at both ends, then padded further so the grid is always 42 cells /
 * 6 rows. The fixed height is what keeps the calendar from resizing as you
 * page between months — a month that fits in 5 rows still gets 6.
 *
 * `weekStartsOn` is a parameter with a literal default rather than a store
 * read, so this stays a pure function its tests can drive directly. Callers
 * pass the setting; see weekdayHeaders for the labels that go above it.
 */
export function buildCalendarGrid(displayMonth: Date, weekStartsOn: WeekStart = 0): Date[] {
  const monthStart = startOfMonth(displayMonth);
  const monthEnd = endOfMonth(displayMonth);
  const gridStart = startOfWeek(monthStart, { weekStartsOn });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn });
  const days: Date[] = [];
  let cur = gridStart;
  while (cur <= gridEnd) {
    days.push(cur);
    cur = addDays(cur, 1);
  }
  // Ensure we always have 42 cells (6 weeks)
  while (days.length < 42) {
    days.push(addDays(days[days.length - 1], 1));
  }
  return days;
}

/**
 * Whether a date picker may offer `day` at all, and where it may page back to
 * — the three functions a picker needs to refuse days before `earliest`.
 *
 * `earliest` is nullable throughout and null means "no floor", so an
 * unrestricted picker passes null rather than each call site branching. It is
 * always a *day*: a floor of "today" means today is pickable and yesterday
 * isn't, never "later than this moment". Picking a day is choosing a square on
 * a grid, and half of today being unavailable is not something a month grid
 * can show.
 *
 * The floor itself has to be a `dayResetTime`-aware "today"
 * (`getLogicalToday`) — see CLAUDE.md on the grace window. These stay pure and
 * take whatever they're given.
 */

/** True when `day` falls on an earlier calendar day than `earliest`. */
export function isDayBefore(day: Date, earliest: Date): boolean {
  return differenceInCalendarDays(day, earliest) < 0;
}

/**
 * The month a picker should display, pulled forward to `earliest`'s month when
 * the date it wanted to open on is behind the floor.
 *
 * Without this, a picker holding an old value opens on a month whose every
 * cell is refused, with the back chevron disabled — which reads as a broken
 * calendar rather than as a floor.
 */
export function clampMonthToEarliest(month: Date, earliest: Date | null): Date {
  const start = startOfMonth(month);
  if (!earliest) return start;
  const floor = startOfMonth(earliest);
  return start < floor ? floor : start;
}

/** Whether the back chevron has anywhere to go. */
export function canPageToPreviousMonth(displayMonth: Date, earliest: Date | null): boolean {
  if (!earliest) return true;
  return startOfMonth(displayMonth) > startOfMonth(earliest);
}

/**
 * The ceiling half of the three above, mirrored exactly.
 *
 * Written as its own trio rather than generalising the floor into a range: the
 * two are used independently (every existing caller has a floor and no ceiling,
 * the mood log has a ceiling and no floor), and a single `clampMonthToRange`
 * would have both callers passing a null they don't care about.
 */

/** True when `day` falls on a later calendar day than `latest`. */
export function isDayAfter(day: Date, latest: Date): boolean {
  return differenceInCalendarDays(day, latest) > 0;
}

/**
 * The month a picker should display, pulled back to `latest`'s month when the
 * date it wanted to open on is past the ceiling — the mirror of
 * `clampMonthToEarliest`, and for the same reason: a month whose every cell is
 * refused reads as a broken calendar rather than as a ceiling.
 */
export function clampMonthToLatest(month: Date, latest: Date | null): Date {
  const start = startOfMonth(month);
  if (!latest) return start;
  const ceiling = startOfMonth(latest);
  return start > ceiling ? ceiling : start;
}

/** Whether the forward chevron has anywhere to go. */
export function canPageToNextMonth(displayMonth: Date, latest: Date | null): boolean {
  if (!latest) return true;
  return startOfMonth(displayMonth) < startOfMonth(latest);
}

/**
 * The days a picker offers as one-tap shortcuts: today, tomorrow, then the next
 * Saturday and Sunday after that, oldest first. `today` is the logical today
 * (`getLogicalToday`), never `new Date()`, so a day that starts at 2 AM offers
 * the right "Today" at 1:30 AM. A weekend day already covered by Today or
 * Tomorrow is not repeated: from a Friday the chips are Today, Tomorrow (Sat),
 * Sun and the Saturday after.
 */
export function dayShortcutDays(today: Date): Date[] {
  const tomorrow = addDays(today, 1);
  const nextAfterTomorrow = (weekday: number) =>
    addDays(tomorrow, ((weekday - tomorrow.getDay() + 7) % 7) || 7);
  const weekend = [nextAfterTomorrow(6), nextAfterTomorrow(0)].sort((a, b) => +a - +b);
  return [today, tomorrow, ...weekend];
}

/** "Today", "Tomorrow", "Sun", or "Sat 31" once it is more than a week out. */
export function dayShortcutLabel(day: Date, today: Date): string {
  const away = differenceInCalendarDays(day, today);
  if (away === 0) return 'Today';
  if (away === 1) return 'Tomorrow';
  const weekday = day.toLocaleDateString(undefined, { weekday: 'short' });
  return away <= 6 ? weekday : `${weekday} ${day.getDate()}`;
}

/** A row of the month never gets shorter than this; past it the grid grows instead. */
const MIN_GRID_ROW = 28;

/**
 * How tall to draw a month's rows so the grid is the same height whatever trips
 * it holds. The bands under the rows (`tripBandLanes`) used to add their height
 * to the grid, so everything below it moved on the way into and out of a month
 * with a trip. Instead the rows give up the room the bands take.
 *
 * `height` is what the grid takes on every page: the rows at their full height,
 * and `reservedLanes` bands besides (the single week a folded grid shows has no
 * other rows to take the room from).
 */
export function fitGridRows({ rowCount, rowHeight, lanes, laneHeight, reservedLanes = 0 }: {
  rowCount: number;
  rowHeight: number;
  /** Bands on the page, over all its rows. */
  lanes: number;
  laneHeight: number;
  reservedLanes?: number;
}): { height: number; rowHeight: number } {
  const height = rowCount * rowHeight + reservedLanes * laneHeight;
  const room = (height - lanes * laneHeight) / Math.max(1, rowCount);
  return { height, rowHeight: Math.min(rowHeight, Math.max(MIN_GRID_ROW, room)) };
}
