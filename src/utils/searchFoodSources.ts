import { subDays } from 'date-fns/subDays';
import type { FoodLogEntry } from '../types';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { askedRecipeLines } from './askedRecipeLines';
import { alcoholGramsOf, gramsFromDrinks, suggestDrinksForName, withAlcoholG } from './alcohol';
import { dayKeyOf, getCurrentDayStart, getLogicalDayKey } from './dateUtils';
import { foodLogEntryEdit, helpingNutrition, recallAmount } from './foodLog';
import { nutritionFor } from './foodNutrition';
import { UNANSWERED } from './itemEither';
import { standingSwapMap } from './standingSwaps';
import { cookedDishGrams, mealHelping, slotForHour, weighedHelping } from './mealLog';
import { perServing, recipeNutrition } from './recipeNutrition';
import { currentSavedMeal } from './savedMealFigures';
import { SEARCH_FOOD_DAYS, type SearchFoodMeasurement, type SearchFoodSources } from './searchFood';

/** What `searchFood.ts` reads, gathered from the stores the add sheet reads. */
export function searchFoodSources(now: Date = new Date()): SearchFoodSources {
  const { items, itemProducts, itemSubs } = useGroceryStore.getState();
  const recipes = useRecipeStore.getState().recipes;
  const recipesById = new Map(recipes.map(r => [r.id, r]));
  const swaps = standingSwapMap(itemSubs, items);
  const drinkGrams = useSettingsStore.getState().standardDrinkGrams;
  const start = getCurrentDayStart();
  const entries = useFoodLogStore.getState().recentEntries(dayKeyOf(subDays(start, SEARCH_FOOD_DAYS)), dayKeyOf(start));

  const withAlcohol: SearchFoodSources['withAlcohol'] = (nutrition, label) => {
    if (alcoholGramsOf(nutrition) > 0) return nutrition;
    const drinks = suggestDrinksForName(label);
    return drinks ? withAlcoholG(nutrition, gramsFromDrinks(drinks, drinkGrams)) : nutrition;
  };

  const dishFor = (entry: FoodLogEntry): SearchFoodMeasurement | null => {
    const recipe = recipes.find(r => r.id === entry.recipeId);
    if (!recipe) return null;
    if (askedRecipeLines(recipe, items, itemProducts, recipesById, swaps).length > 0) return null;
    const dish = recipeNutrition(recipe, items, itemProducts, recipesById, UNANSWERED, 1, swaps);
    if (!dish) return null;
    const figures = {
      total: dish.total,
      perServing: perServing(dish),
      servings: dish.servings,
      cookedGrams: cookedDishGrams(recipe.cookedWeightG, 1),
    };
    const last = recallAmount(foodLogEntryEdit(entry), {
      kind: 'dish', weighed: figures.cookedGrams !== null, served: figures.perServing !== null,
    });
    if (!last) return null;
    const typed = Number(last.amount);
    const helping = last.dishMeasure === 'weight' ? weighedHelping(figures, typed) : mealHelping(figures, typed);
    const nutrition = helping && helpingNutrition(helping.amounts, helping.servingText, helping.grams);
    if (!helping || !nutrition) return null;
    return {
      label: recipe.name,
      quantity: helping.servingText,
      grams: helping.grams,
      nutrition: withAlcohol(nutrition, recipe.name),
      sourcePanel: null,
      recipeId: recipe.id,
      itemId: null,
      productId: null,
    };
  };

  return {
    entries,
    meals: useSavedMealsStore.getState().meals.map(m => currentSavedMeal(m, { items, products: itemProducts, recipes, itemSubs }, now)),
    panelFor: entry => {
      const product = itemProducts.find(p => p.id === entry.productId);
      if (entry.productId) return product?.nutrition ?? null;
      return nutritionFor(items.find(i => i.id === entry.itemId));
    },
    dishFor,
    withAlcohol,
    slot: slotForHour(now.getHours()),
    todayKey: getLogicalDayKey(now),
    now,
  };
}
