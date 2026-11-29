import type { FoodNutrition, NutrientKey, SavedMeal, SavedMealItem, Task } from '../types';
import { NUTRIENT_KEYS } from '../types';
import { formatQuantityAmount } from './quantity';
import { scaleQuantity } from './recipeScale';
import type { StepRange } from './stepper';

/**
 * How many times a task that logs a saved meal logs it ("2 servings" of the
 * shake), and the arithmetic that turns the meal into that many.
 *
 * **Multiplied, not re-measured.** A correction to one logged food re-measures
 * it against the food's own panel, because a stored helping's figures claim one
 * amount and scaling them would claim a measurement nobody made. This is the
 * other case: the saved meal is one helping the person already logged, and
 * "twice" is a count of that same helping, so every figure is exactly the meal's
 * times the count and no nutrient appears that the meal did not state. An
 * absent figure stays absent, never a zero.
 */

/** Half servings are common ("half the shake"), so a press moves by one. */
export const SERVINGS_STEP = 0.5;

export const SERVINGS_RANGE: StepRange = { min: SERVINGS_STEP, max: 20, step: SERVINGS_STEP, places: 1 };

/** What a task logs: its own count, or once when it has none (or a stored value that makes no sense). */
export function savedMealServings(task: Pick<Task, 'logSavedMealServings'>): number {
  const n = task.logSavedMealServings;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 1;
}

/** "1 serving", "1.5 servings". */
export function describeServings(servings: number): string {
  return `${formatQuantityAmount(servings, true)} ${servings === 1 ? 'serving' : 'servings'}`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function scaleAmounts(panel: FoodNutrition, factor: number): FoodNutrition {
  const amounts: Partial<Record<NutrientKey, number>> = {};
  for (const key of NUTRIENT_KEYS) {
    const amount = panel.amounts[key];
    if (amount !== undefined) amounts[key] = round(amount * factor);
  }
  return {
    ...panel,
    amounts,
    servingGrams: panel.servingGrams !== null ? round(panel.servingGrams * factor) : null,
    ...(panel.servingMl != null ? { servingMl: round(panel.servingMl * factor) } : {}),
  };
}

/** One saved item as `factor` helpings of itself. */
export function scaleSavedMealItem(item: SavedMealItem, factor: number): SavedMealItem {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return item;
  const scaled = scaleQuantity(item.quantity, factor);
  // An amount the arithmetic can't read ("a handful") is said as a multiple
  // rather than carried through unchanged, which would describe the old amount.
  const quantity = scaled.scaled ? scaled.text : `${formatQuantityAmount(factor, true)} x ${item.quantity}`.trim();
  return {
    ...item,
    quantity,
    grams: item.grams !== null ? round(item.grams * factor) : null,
    nutrition: scaleAmounts(item.nutrition, factor),
  };
}

/** The saved meal as `servings` helpings of itself, which is what the tick logs. */
export function scaleSavedMeal(meal: SavedMeal, servings: number): SavedMeal {
  if (!Number.isFinite(servings) || servings <= 0 || servings === 1) return meal;
  return { ...meal, items: meal.items.map(item => scaleSavedMealItem(item, servings)) };
}
