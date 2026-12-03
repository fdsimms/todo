import { useMemo } from 'react';
import type { SavedMeal } from '../types';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { currentSavedMeals } from '../utils/savedMealFigures';

/**
 * Saved meals with every food's figures as they would log now, for a screen that
 * shows a meal's calories, lists its foods, or hands it to `logMeal`.
 *
 * `useSavedMealsStore.logMeal` measures each food against the catalog and the
 * recipes at the moment it logs (`currentSavedMeal`), so a sheet reading the
 * stored figures would show one number and log another. This is the same
 * function over the same stores, so the two can't disagree. The caller passes
 * the meals it already selects, keeping its own subscription (`useShallow`,
 * `useStoreWhileOpen`) as it was.
 */
export function useCurrentSavedMeals(meals: SavedMeal[]): SavedMeal[] {
  const items = useGroceryStore(s => s.items);
  const products = useGroceryStore(s => s.itemProducts);
  const itemSubs = useGroceryStore(s => s.itemSubs);
  const recipes = useRecipeStore(s => s.recipes);
  return useMemo(
    () => (meals.length === 0 ? meals : currentSavedMeals(meals, { items, products, itemSubs, recipes })),
    [meals, items, products, itemSubs, recipes],
  );
}
