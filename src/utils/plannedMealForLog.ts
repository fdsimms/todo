import type { MealSlot } from '../types';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { getLogicalDayKey } from './dateUtils';
import { matchMealPlanEntry } from './foodLog';

/**
 * The planned meal something being logged by hand belongs to, or null: the day's
 * plan and log read from the stores and put to `matchMealPlanEntry`, which owns
 * the rule.
 *
 * One function because three doors ask it (the log sheet's own save, its estimate,
 * and a saved meal), and a door that didn't left the dish on Today as if nobody had
 * eaten it. `names` is every name the food goes by at that moment: what it is
 * filed as, and what was typed to find it.
 */
export function plannedMealForLog(
  at: Date,
  logged: { slot: MealSlot | null; recipeId: string | null; names: readonly string[] },
): string | null {
  const dayKey = getLogicalDayKey(at);
  const dayPlan = useMealPlanStore.getState().entriesForDayLive(dayKey);
  if (dayPlan.length === 0) return null;
  const alreadyLinked = new Set(
    useFoodLogStore.getState().recentEntries(dayKey, dayKey)
      .map(e => e.mealPlanEntryId)
      .filter((id): id is string => id != null),
  );
  return matchMealPlanEntry(dayPlan, alreadyLinked, logged)?.id ?? null;
}
