import type { FoodLogEntry, FoodNutrition, NutrientKey, SavedMealItem } from '../types';
import { NUTRIENT_KEYS } from '../types';

/**
 * Small reads of one saved-meal food, shared by the review sheet's rules
 * (`savedMealReview.ts`) and the measuring (`savedMealFigures.ts`). Kept apart
 * from both so the review rules don't pull in the recipe rollup the measuring
 * needs.
 */

/** An item read as the entry logging it would write, for the rules that take an entry. */
export function savedMealItemAsEntry(item: SavedMealItem): FoodLogEntry {
  return {
    id: 'review',
    dayKey: '',
    atISO: '',
    slot: null,
    label: item.label,
    recipeId: item.recipeId,
    itemId: item.itemId,
    productId: item.productId,
    mealPlanEntryId: null,
    quantity: item.quantity,
    grams: item.grams,
    nutrition: item.nutrition,
    sourcePanel: item.sourcePanel ?? null,
    healthSampleIds: [],
    sortOrder: 0,
    createdAt: '',
  };
}

/**
 * A food's own figures with what it is made up with added on top
 * (`SavedMealItem.extra`): the cup of water a spoonful of broth base is stirred
 * into. Key by key, a key on either side counted, and the helping's weight and
 * provenance left as the food's own, since the extra is not part of what was
 * measured. No extra hands the figures back unchanged.
 */
export function withExtraAmounts(
  nutrition: FoodNutrition,
  extra: Partial<Record<NutrientKey, number>> | null | undefined,
): FoodNutrition {
  if (!extra) return nutrition;
  const amounts: Partial<Record<NutrientKey, number>> = { ...nutrition.amounts };
  let added = false;
  for (const key of NUTRIENT_KEYS) {
    const more = extra[key];
    if (more === undefined || !Number.isFinite(more)) continue;
    amounts[key] = Math.round(((amounts[key] ?? 0) + more) * 100) / 100;
    added = true;
  }
  return added ? { ...nutrition, amounts } : nutrition;
}
