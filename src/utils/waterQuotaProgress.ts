import type { Task } from '../types';
import { isQuotaTask, quotaRidesOutTheDay } from './visibilityUtils';

/**
 * How a change to today's water in the food log moves a daily water target.
 *
 * **The task's count is the shared record; the food log is not.** The food log
 * is a health table and never travels over iCloud (`HEALTH_SYNC_TABLES`), and
 * over the sync server only where Include health logs is on, while the task
 * row goes everywhere. So each device's log holds only the water written on
 * that device. The pass used to set the count to whatever this device's log
 * added up to, which on a second device holding none of the day's water wrote
 * the count back to 0 the next time it opened, and sync carried the zero to
 * the phone that had logged seven cups (the same reset hit a single device
 * with Log to Health off, whose taps put nothing in the log).
 *
 * So the log moves the count only **by what a write on this device changed**:
 * the cups that crossed a whole-unit line between the day's total before the
 * write and after it. A pass with no change behind it (a launch, a sync, the
 * exercise reading arriving) never moves the count. Water that arrives by sync
 * moves nothing either, because the device that wrote it already moved the
 * task row that came with it.
 */
export interface WaterChange {
  /** Millilitres today's water went up (positive) or down (negative) by. */
  ml: number;
  /**
   * The task whose own tap wrote this water, which has already counted its
   * unit (`logQuotaUnit`, `unlogQuotaUnit`), so the change skips it. `null`
   * for water a person logged directly (the stepper, a bottle, the MCP).
   */
  byTaskId: string | null;
}

/** Whether a food log change to today's water moves this task's count at all. */
export function isLogMovedWaterQuota(task: Task): boolean {
  return (
    isQuotaTask(task) &&
    !task.completed &&
    !task.archived &&
    task.logHealthMetric === 'waterMl' &&
    !!task.logHealthAmount &&
    task.logHealthAmount > 0 &&
    task.quotaPeriod === 'day' &&
    !quotaRidesOutTheDay(task)
  );
}

/**
 * Whole units a change crossed: today's total after it, against the total
 * before it, each counted in the task's own unit. Signed, so a step down that
 * crosses a line takes one back. Counted on the totals rather than on the
 * change alone so a stepper step smaller than a unit still lands one when the
 * day's water passes the next line.
 */
export function waterUnitsMoved(totalMl: number, changeMl: number, unitMl: number): number {
  if (!(unitMl > 0) || changeMl === 0) return 0;
  const before = Math.max(0, totalMl - changeMl);
  return Math.floor(totalMl / unitMl) - Math.floor(before / unitMl);
}

/** The count a change leaves, never below 0 and never past the target. */
export function progressAfterWaterChange(task: Task, totalMl: number, change: WaterChange | null): number {
  const current = task.progressCount;
  if (!change || change.byTaskId === task.id || !task.logHealthAmount) return current;
  const moved = waterUnitsMoved(totalMl, change.ml, task.logHealthAmount);
  return Math.max(0, Math.min(task.targetCount ?? current, current + moved));
}
