import type { GroceryItem, ItemProduct, Recipe } from '../types';
import { UNANSWERED } from './itemEither';
import { recipeNutritionLines, type NutritionLine } from './recipeNutrition';
import type { StandingSwapMap } from './standingSwaps';
import { unfixableQuantityReason, weighableLine } from './ingredientGrams';
/**
 * The lines of a recipe that logging it has to ask about. A recipe with any is
 * never logged in one tap.
 */
export function askedRecipeLines(
  recipe: Recipe,
  items: readonly GroceryItem[],
  itemProducts: readonly ItemProduct[],
  recipesById: ReadonlyMap<string, Recipe>,
  swaps: StandingSwapMap,
): NutritionLine[] {
  // The same map and swaps the dish's own rollup below measures with, so the
  // lines asked about here are lines of the dish being logged.
  // Optional lines included (a serving suggestion is the commonest of these):
  // an amount typed here is what picks one, and a blank adds nothing.
  return recipeNutritionLines(recipe, items, itemProducts, recipesById, { withOptional: true, ...UNANSWERED }, 1, swaps).filter(line => {
    // A food with no figures yet is asked about too when the recipe gives it
    // no amount: it has nothing to count and nothing to be re-measured by,
    // so the figures are the only thing missing, and this is where it shows.
    if ((line.state === 'noPanel' || line.state === 'unmatched') && unfixableQuantityReason(line.quantity) === 'noAmount') return true;
    if (line.state !== 'unmeasured' || !line.nutrition || !line.item) return false;
    return weighableLine(line.quantity, line.prep, line.nutrition, line.item.name) === null;
  });
}
