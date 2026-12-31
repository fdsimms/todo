import type { CoinEntry, Task } from '../types';
import { isBlockOfferTask } from './blockOfferTasks';
import { dayKeyOf, getDayStart } from './dateUtils';
import { coinsForSlip, missStreakBefore, slipStreakBefore, taskEarnsCoins } from './rewards';
import { derivedId, spawnSeed } from './syncIds';
import { isMissableMealPlanTask, isRecurrenceNotYetDue, isTaskDeferred } from './visibilityUtils';

/**
 * "Didn\u2019t do it, keep it": coins are taken and the task stays open (the
 * owner's choice, 31 December 2026: a charge the person chooses, not one taken
 * automatically at day's end). At most once per task per logical day, costing
 * what a miss does and rising for days in a row (turned down: a flat price, and
 * charging only the first time).
 */

/** The ledger id of one day's charge, so a second one, on any device, is the same row. */
export function keptChargeId(taskId: string, moment: Date, dayResetTime: string): string {
  return derivedId(spawnSeed.coinKept(taskId, dayKeyOf(getDayStart(moment, dayResetTime))));
}

/** Whether this task already paid to stay open on the day `moment` falls in. */
export function hasKeptCharge(
  entries: readonly Pick<CoinEntry, 'id'>[],
  taskId: string,
  moment: Date,
  dayResetTime: string,
): boolean {
  const id = keptChargeId(taskId, moment, dayResetTime);
  return entries.some(e => e.id === id);
}

/**
 * What keeping this task would cost for the day `moment` falls in, or null when
 * it isn't offered. The buttons, the store and the MCP all ask here. Whether
 * rewards are on is the caller's to check.
 */
export function keptChargeCoins(
  task: Task,
  entries: readonly CoinEntry[],
  taskById: (id: string) => Task | null | undefined,
  moment: Date,
  dayResetTime: string,
  isListItem: boolean,
): number | null {
  if (!taskEarnsCoins(task, isListItem)) return null;
  // Nothing is owed on a task whose day hasn't come.
  if (isRecurrenceNotYetDue(task) || isTaskDeferred(task)) return null;
  if (task.generatedKind === 'mealSlot' && !isMissableMealPlanTask(task)) return null;
  if (task.completed || task.archived || task.polarity === 'negative' || isBlockOfferTask(task)) return null;
  if (hasKeptCharge(entries, task.id, moment, dayResetTime)) return null;
  const daysBefore = slipStreakBefore(entries, task.id, getDayStart(moment, dayResetTime), at => getDayStart(new Date(at), dayResetTime));
  const coins = coinsForSlip(task, missStreakBefore(task, taskById) + daysBefore);
  return coins > 0 ? coins : null;
}
