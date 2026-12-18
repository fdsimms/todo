import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import type { Task } from '../types';
import { getDayStart, getEffectiveTaskDate, getTaskDayStart } from './dateUtils';

/**
 * How many logical days before today the task's own day is (0 = today or later).
 * One rule for the row's label and the undo bar's line, so the two can't
 * disagree about whether a row is from an earlier day. Measured on the task's
 * day (`getTaskDayStart`) against the logical today (`getDayStart`), never a
 * bare `new Date()`: between midnight and `dayResetTime` it is still the
 * previous day.
 */
export function daysOverdue(
  task: Pick<Task, 'dueDate' | 'deferUntil'>,
  dayResetTime: string,
  now: Date,
): number {
  const iso = getEffectiveTaskDate(task, dayResetTime);
  if (!iso) return 0;
  const taskDay = getTaskDayStart(new Date(iso), dayResetTime);
  return Math.max(0, differenceInCalendarDays(getDayStart(now, dayResetTime), taskDay));
}

/**
 * The line on a Today row that says it is an earlier day's occurrence, or null.
 * Without it a repeating task that is still open from yesterday reads exactly
 * like today's, so one that comes back after being missed looks like a bug.
 */
export function overdueLabel(
  task: Pick<Task, 'dueDate' | 'deferUntil' | 'completed'>,
  dayResetTime: string,
  now: Date,
): string | null {
  if (task.completed) return null;
  const days = daysOverdue(task, dayResetTime, now);
  if (days <= 0) return null;
  return days === 1 ? 'From yesterday' : `From ${days} days ago`;
}

/**
 * Whether a row this completion spawned is on today, for the undo bar: a missed
 * occurrence that was already a day late is followed by today's, which the bar
 * says rather than leaving the person to wonder where the row came from.
 */
export function landsOnToday(
  next: Pick<Task, 'dueDate'> | null,
  dayResetTime: string,
  now: Date,
): boolean {
  if (!next?.dueDate) return false;
  return differenceInCalendarDays(
    getTaskDayStart(new Date(next.dueDate), dayResetTime),
    getDayStart(now, dayResetTime),
  ) <= 0;
}
