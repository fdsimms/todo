import type { GroceryItem, ItemProduct, ItemSubLink, Recipe, SavedMeal, SavedMealItem } from '../types';
import { foodLogEntryEdit, remeasureDishEntry, remeasureEntry } from './foodLog';
import { nutritionFor } from './foodNutrition';
import { cookedDishGrams, type DishFigures } from './mealLog';
import { perServing, recipeNutrition } from './recipeNutrition';
import { savedMealItemAsEntry, withExtraAmounts } from './savedMealItem';
import { standingSwapMap } from './standingSwaps';

/**
 * A saved meal's figures as its foods stand now, rather than as they stood the
 * day it was saved.
 *
 * **A saved meal is a template for the next log, not a record of a past one.**
 * `FoodLogEntry.nutrition` is a snapshot because correcting a panel next month
 * must not rewrite what was logged last Tuesday. That reason does not carry
 * over to a saved meal: nothing it logged before changes when it is refreshed
 * (each entry keeps its own copy), and a panel corrected today is exactly the
 * figure its next log should use. So every food that points at something is
 * measured again at its saved amount, by the same arithmetic "Edit" runs on a
 * logged entry:
 *
 * - a catalog item or a scanned product (`itemId`, `productId`): its panel as
 *   it is now (`nutritionFor`, the box over the item), through `remeasureEntry`;
 * - a dish (`recipeId`): the recipe's figures now, through `remeasureDishEntry`,
 *   read as `log_recipe` reads one: at scale 1 with no either/or answers, so a
 *   dish whose recipe asks one is not guessed at and keeps its saved figures.
 *
 * **Anything that can't be measured keeps the figures it was saved with**, and
 * says so (`current: false`): a described estimate (nothing to measure
 * against), a food whose row was deleted, an amount the panel can no longer
 * read (a per-100 g panel replaced by one with no weight for "1 cup"). Those
 * figures are still a true record of one helping, which beats refusing to log.
 *
 * Every reader of a saved meal's figures goes through here: the sheets that
 * list or review one, `useSavedMealsStore.logMeal`, and the MCP replica. A
 * screen that showed the stored figures while the log wrote the current ones
 * would be two answers to one question.
 */

/** What the figures are measured against: the catalog, the brands, the recipes, and the standing swaps those read. */
export interface SavedMealSources {
  items: readonly GroceryItem[];
  products: readonly ItemProduct[];
  recipes: readonly Recipe[];
  itemSubs: readonly ItemSubLink[];
}

/** One food as it would log now, and whether its figures are current or the ones it was saved with. */
export interface CurrentSavedMealItem {
  item: SavedMealItem;
  current: boolean;
}

/** Lookups built once per meal (or per list of meals) rather than per food. */
interface Index {
  items: Map<string, GroceryItem>;
  products: Map<string, ItemProduct>;
  recipes: Map<string, Recipe>;
  sources: SavedMealSources;
  swaps: ReturnType<typeof standingSwapMap> | null;
}

function indexOf(sources: SavedMealSources): Index {
  return {
    items: new Map(sources.items.map(i => [i.id, i])),
    products: new Map(sources.products.map(p => [p.id, p])),
    recipes: new Map(sources.recipes.map(r => [r.id, r])),
    sources,
    swaps: null,
  };
}

/**
 * A recipe's figures as the food log reads them, as `log_recipe` reads them: at
 * scale 1, with an empty set of either/or answers, so a recipe that asks one
 * comes back null (the rollup refuses an undecided pair) rather than guessed.
 */
function dishFigures(recipe: Recipe, index: Index): DishFigures | null {
  index.swaps ??= standingSwapMap(index.sources.itemSubs, index.sources.items);
  const dish = recipeNutrition(recipe, index.sources.items, index.sources.products, index.recipes, { itemPicks: [] }, 1, index.swaps);
  return dish
    ? { total: dish.total, perServing: perServing(dish), servings: dish.servings, cookedGrams: cookedDishGrams(recipe.cookedWeightG, 1) }
    : null;
}

function currentItem(item: SavedMealItem, index: Index, now: Date): CurrentSavedMealItem {
  const kept: CurrentSavedMealItem = { item, current: false };
  const entry = savedMealItemAsEntry(item);

  if (item.recipeId) {
    const recipe = index.recipes.get(item.recipeId);
    if (!recipe) return kept;
    const result = remeasureDishEntry(entry, dishFigures(recipe, index), now);
    // A recipe that has since lost its servings count reads "1 serving" as the
    // whole dish (`mealHelping`). That is a different helping, not the same one
    // measured again, so it keeps what it was saved as.
    if (!result.ok || result.fields.quantity !== (item.nutrition.servingText ?? item.quantity)) return kept;
    return { item: { ...item, ...result.fields }, current: true };
  }

  if (!item.itemId && !item.productId) return kept;
  const catalogItem = item.itemId ? index.items.get(item.itemId) : undefined;
  const product = item.productId ? index.products.get(item.productId) : undefined;
  const panel = nutritionFor(catalogItem, product);
  if (!panel) return kept;
  // The amount the helping states, read the way the entry sheet reads it
  // ("The whole package (10 servings)" is 10 servings), not the raw text.
  const edit = foodLogEntryEdit(entry);
  if (!edit) return kept;
  const result = remeasureEntry(entry, panel, edit.amount, now);
  if (!result.ok) return kept;
  const { quantity: _typed, ...measured } = result.fields;
  // The saved wording of the amount stays ("2 cup", not a re-typed "2 cup"
  // that might read differently); only what it measures to changes. What the
  // food is made up with goes back on top, since the panel knows nothing of it.
  return {
    item: { ...item, ...measured, nutrition: withExtraAmounts(measured.nutrition, item.extra), sourcePanel: measured.sourcePanel ?? null },
    current: true,
  };
}

/** Each food in a saved meal as it would log now. */
export function currentSavedMealItems(
  items: readonly SavedMealItem[],
  sources: SavedMealSources,
  now: Date = new Date(),
): CurrentSavedMealItem[] {
  const index = indexOf(sources);
  return items.map(item => currentItem(item, index, now));
}

/** A saved meal with every food's figures as they would log now. */
export function currentSavedMeal(meal: SavedMeal, sources: SavedMealSources, now: Date = new Date()): SavedMeal {
  const items = currentSavedMealItems(meal.items, sources, now).map(c => c.item);
  return items.every((item, i) => item === meal.items[i]) ? meal : { ...meal, items };
}

/** Every saved meal as it would log now, measured against one set of lookups. */
export function currentSavedMeals(meals: readonly SavedMeal[], sources: SavedMealSources, now: Date = new Date()): SavedMeal[] {
  const index = indexOf(sources);
  return meals.map(meal => {
    const items = meal.items.map(item => currentItem(item, index, now).item);
    return items.every((item, i) => item === meal.items[i]) ? meal : { ...meal, items };
  });
}
