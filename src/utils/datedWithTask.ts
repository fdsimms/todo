import type { Task } from '../types';
import { carryClockTime } from './clockTime';
import {
  getDeadlineFromMonthDay, getDeadlineFromOffset, getEffectiveTaskDate, getReminderOffsetDate, getTaskDayStart,
} from './dateUtils';
import { getVisibleAt } from './visibilityUtils';

/**
 * The dates on a task that are measured from its own: a reminder ("1 day
 * before, 9 AM", or the moment it shows up) and a relative deadline. Both are
 * stored as instants, so every path that moves the task has to move them.
 */

/**
 * An occurrence's reminder moved onto a new due date: the same clock time on
 * the new day (or the same offset before it), or, for a reminder that tracks
 * visibility, the moment the moved row becomes visible. The rule
 * buildCompletion applies to a successor, for the two paths that re-date a row
 * outside a completion: skipping one, and a daily target's rollover.
 */
export function reminderOnto(
  effective: Task,
  due: Date,
  dayResetTime: string,
  overrides: Partial<Task> = {},
): Pick<Task, 'reminderTime' | 'reminderUtcOffsetMinutes'> {
  if (!effective.reminderTime) {
    return { reminderTime: effective.reminderTime, reminderUtcOffsetMinutes: effective.reminderUtcOffsetMinutes };
  }
  if (effective.reminderTracksVisibility) {
    const next = getVisibleAt({ ...effective, ...overrides, dueDate: due.toISOString(), deferUntil: null });
    return { reminderTime: next.toISOString(), reminderUtcOffsetMinutes: next.getTimezoneOffset() };
  }
  const original = new Date(effective.reminderTime);
  const onto = effective.reminderOffsetDays !== null ? getReminderOffsetDate(due, effective.reminderOffsetDays) : due;
  // The clock time on the new day's *logical* day (carryClockTime), not copied
  // onto its calendar date: a 1 AM reminder sits at the end of its day under a
  // 4 AM reset, and copied it landed a whole day early on every successor.
  const next = carryClockTime(onto, original, dayResetTime);
  return { reminderTime: next.toISOString(), reminderUtcOffsetMinutes: next.getTimezoneOffset() };
}

/**
 * A relative deadline recomputed against a new due date, as buildCompletion
 * does for a successor. A fixed deadline is a one-off date, so it's returned
 * unchanged here: re-dating the same row doesn't make it stop applying.
 */
export function deadlineOnto(effective: Task, due: Date): string | null {
  if (effective.deadlineOffsetDays !== null) return getDeadlineFromOffset(due, effective.deadlineOffsetDays).toISOString();
  if (effective.deadlineMonthDay !== null) return getDeadlineFromMonthDay(due, effective.deadlineMonthDay).toISOString();
  return effective.deadline;
}

/**
 * What a task's own move takes with it: `task` is the row as it was, `moved`
 * the row on its new date. Empty when neither is measured from the date, or
 * the day didn't change. `mergeTaskUpdate` calls it for every edit, so a swipe,
 * a bulk move and an agent's reschedule all agree with the editor.
 *
 * The reminder follows the day the task shows on, a snooze included, and the
 * deadline only its date: hiding a bill until Friday doesn't make it due later.
 */
export function movedWithTask(task: Task, moved: Task, dayResetTime: string): Partial<Task> {
  if (moved.completed || moved.archived) return {};
  const changesDay = (was: string | null, now: string | null): now is string =>
    now !== null && (was === null
      || +getTaskDayStart(new Date(was), dayResetTime) !== +getTaskDayStart(new Date(now), dayResetTime));
  const patch: Partial<Task> = {};
  if (moved.reminderTime && moved.reminderTracksVisibility) {
    if (task.dueDate !== moved.dueDate || task.deferUntil !== moved.deferUntil) {
      const next = getVisibleAt(moved);
      Object.assign(patch, { reminderTime: next.toISOString(), reminderUtcOffsetMinutes: next.getTimezoneOffset() });
    }
  } else if (moved.reminderTime && moved.reminderOffsetDays !== null) {
    const day = getEffectiveTaskDate(moved, dayResetTime);
    if (changesDay(getEffectiveTaskDate(task, dayResetTime), day)) Object.assign(patch, reminderOnto(moved, new Date(day), dayResetTime));
  }
  if ((moved.deadlineOffsetDays !== null || moved.deadlineMonthDay !== null) && changesDay(task.dueDate, moved.dueDate)) {
    patch.deadline = deadlineOnto(moved, new Date(moved.dueDate));
  }
  return patch;
}
