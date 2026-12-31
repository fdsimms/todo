import { format } from 'date-fns/format';
import { subDays } from 'date-fns/subDays';
import type { FoodLogEntry, FoodNutrition, MealSlot, SavedMeal } from '../types';
import {
  composeFoodAmount,
  foodLogEntryEdit,
  foodUnitOptionsFor,
  largeAmountWarning,
  recallAmount,
  savedMealAmounts,
  savedMealsMatching,
  scalePanelToAmount,
  type RecalledAmount,
} from './foodLog';
import { helpingAgain, usualSavedMeals, USUAL_FOR_SLOT_DAYS } from './foodLogRecents';
import { helpingAtTypedWeight } from './foodRecall';
import { groceryNameKey } from './groceryParse';
import { isNutrientOnlyEntry } from './nutrientLog';
import { hasChoices } from './savedMealChoice';
import { PIECE_LABEL } from './pieceWeight';
import { isWaterEntry } from './waterLog';

/**
 * Logging a food from the search field: "banana", "2 eggs", "150g yogurt",
 * "usual breakfast", and the usual foods an empty search offers.
 *
 * **Only what has been logged before, plus saved meals.** The figures a row
 * logs are ones already in the log, so search never looks a food up and never
 * guesses a number. Whatever can't be logged exactly (an amount the food can't
 * be measured in, a saved meal with a choice to make) opens the add sheet.
 */

/** The most food rows one query, or one empty search, offers. */
export const FOOD_ROW_LIMIT = 2;

/** A bare name this short would put a food row over every search starting with it. */
const BARE_NAME_MIN_LENGTH = 3;

/** How far back a food can have been logged and still be offered. */
export const SEARCH_FOOD_DAYS = 90;

/** What one tap writes, short of the meal and the moment. */
export interface SearchFoodMeasurement {
  label: string;
  quantity: string;
  grams: number | null;
  nutrition: FoodNutrition;
  sourcePanel: FoodNutrition | null;
  recipeId: string | null;
  itemId: string | null;
  productId: string | null;
}

export interface FoodAction {
  kind: 'food';
  key: string;
  explicit: boolean;
  name: string;
  slot: MealSlot;
  /** The food a tap logs, or null for a saved meal and for a row that only opens the sheet. */
  measurement: SearchFoodMeasurement | null;
  /** The saved meal a tap logs, `servings` times over. */
  meal: SavedMeal | null;
  servings: number;
  /** Offered as this meal's usual, with nothing typed. */
  usual: boolean;
  /** What the add sheet opens searching for. */
  sheetQuery: string;
  /** Set by a tap on the row itself, which opens the sheet rather than logging. */
  open?: boolean;
}

export interface SearchFoodSources {
  /** The last `SEARCH_FOOD_DAYS` days of the log. */
  entries: readonly FoodLogEntry[];
  /** Saved meals as they stand now (`currentSavedMeal`). */
  meals: readonly SavedMeal[];
  /** The panel a catalog food's entry is measured against now, or null when it has gone. */
  panelFor: (entry: FoodLogEntry) => FoodNutrition | null;
  /** A recipe at the amount it was last logged in, or null when the sheet has to ask. */
  dishFor: (entry: FoodLogEntry) => SearchFoodMeasurement | null;
  /** A rebuilt helping's figures with the alcohol the add sheet would state. */
  withAlcohol: (nutrition: FoodNutrition, label: string) => FoodNutrition;
  slot: MealSlot;
  todayKey: string;
  now: Date;
}

interface Food {
  /** The row this is, or its words and provenance where it has none. */
  identity: string;
  latest: FoodLogEntry;
  entries: FoodLogEntry[];
}

function identityOf(entry: FoodLogEntry): string | null {
  if (isWaterEntry(entry) || isNutrientOnlyEntry(entry)) return null;
  if (entry.productId) return `p:${entry.productId}`;
  if (entry.itemId) return `i:${entry.itemId}`;
  if (entry.recipeId) return `r:${entry.recipeId}`;
  const key = groceryNameKey(entry.label);
  return key ? `${key}|${entry.nutrition.source}` : null;
}

/** Every food in the log, the most logged first, then the most recent. */
function foodsIn(entries: readonly FoodLogEntry[]): Food[] {
  const foods = new Map<string, Food>();
  for (const entry of entries) {
    const identity = identityOf(entry);
    if (!identity) continue;
    const food = foods.get(identity);
    if (!food) foods.set(identity, { identity, latest: entry, entries: [entry] });
    else {
      food.entries.push(entry);
      if (entry.atISO > food.latest.atISO) food.latest = entry;
    }
  }
  return [...foods.values()].sort(
    (a, b) => b.entries.length - a.entries.length || b.latest.atISO.localeCompare(a.latest.atISO),
  );
}

/** An amount stated before the name: a weight in grams, or a count. */
interface TypedAmount {
  number: string;
  grams: boolean;
  /** "7 pieces of …": the food's saved piece, whatever it was last logged in. */
  pieces: boolean;
}

const VERB_RE = /^(?:i\s+)?(?:ate|eat|had|log)\s+/i;
const AMOUNT_RE = /^(\d+(?:\.\d+)?)(\s*(?:g|grams?))?\s+(?:(pieces?)\s+)?(?:of\s+)?(\S.*)$/i;
const USUAL_RE = /^(?:my\s+|the\s+)?usual\s+(breakfast|lunch|dinner|snack)$/i;

/** Units that measure rather than count, so "2 yogurt" never means two of one. */
const MEASURE_UNIT_RE = /^(?:g|kg|oz|lb|ml|l|fl oz|cups?|tbsp|tsp)\b/i;

/** Whether what was typed starts the name or one of its words. */
function nameStartsAt(label: string, key: string): boolean {
  const words = ` ${groceryNameKey(label).replace(/[^\p{L}\p{N}]+/gu, ' ')}`;
  return words.includes(` ${key}`);
}

function catalogMeasurement(
  food: Food,
  typed: TypedAmount | null,
  sources: SearchFoodSources,
): SearchFoodMeasurement | null {
  const entry = food.latest;
  const panel = sources.panelFor(entry);
  if (!panel) return null;
  const last: RecalledAmount | null = recallAmount(foodLogEntryEdit(entry), { kind: 'food', panel, name: entry.label });
  let amount: string | null = last?.amount ?? null;
  if (typed?.grams) amount = `${typed.number}g`;
  else if (typed) {
    // A count is in the unit it was last logged in when that unit counts
    // ("egg"), and otherwise, or when "pieces" was typed, in the saved piece.
    const options = foodUnitOptionsFor(panel);
    const lastUnit = options.find(o => o.key === last?.unitKey && !MEASURE_UNIT_RE.test(o.key));
    const piece = options.find(o => o.key === PIECE_LABEL);
    const unit = typed.pieces ? piece : lastUnit ?? piece;
    amount = unit ? composeFoodAmount(typed.number, unit) : null;
  }
  if (!amount) return null;
  const scaled = scalePanelToAmount(panel, amount, null, undefined, entry.label);
  // An amount that would be asked about is asked about on the sheet.
  if (!scaled || (typed && largeAmountWarning(panel, amount, entry.label))) return null;
  return {
    label: entry.label,
    quantity: amount,
    grams: scaled.grams,
    nutrition: sources.withAlcohol(scaled.nutrition, entry.label),
    sourcePanel: null,
    recipeId: null,
    itemId: entry.itemId,
    productId: entry.productId,
  };
}

function measurementFor(
  food: Food,
  typed: TypedAmount | null,
  query: string,
  sources: SearchFoodSources,
): SearchFoodMeasurement | null {
  const entry = food.latest;
  if (entry.recipeId) return typed ? null : sources.dishFor(entry);
  if (entry.itemId || entry.productId) return catalogMeasurement(food, typed, sources);
  const unlinked = { recipeId: null, itemId: null, productId: null };
  if (!typed) return { ...helpingAgain(entry), ...unlinked };
  // A count needs a unit saved on a catalog row, which this has none of.
  if (!typed.grams) return null;
  const helping = helpingAtTypedWeight(entry, query, sources.now);
  return helping
    ? {
        label: entry.label,
        quantity: helping.quantity,
        grams: helping.grams,
        nutrition: helping.nutrition,
        sourcePanel: helping.sourcePanel ?? null,
        ...unlinked,
      }
    : null;
}

function mealAction(
  meal: SavedMeal,
  servings: number | null,
  sources: SearchFoodSources,
  extra: { explicit: boolean; usual: boolean },
): FoodAction {
  return {
    kind: 'food',
    key: `food:meal:${meal.id}`,
    name: meal.name,
    slot: sources.slot,
    measurement: null,
    // A choice to make, or a weight typed for a whole meal, is the sheet's question.
    meal: servings === null || hasChoices(meal) ? null : meal,
    servings: servings ?? 1,
    sheetQuery: meal.name,
    ...extra,
  };
}

/** Whether a tap logs; otherwise the row can only open the add sheet. */
export function logsFood(action: FoodAction): boolean {
  return action.measurement !== null || action.meal !== null;
}

const SLOT_WORD: Record<MealSlot, string> = {
  breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack',
};

function caloriesText(kcal: number | undefined): string | null {
  return kcal === undefined ? null : `${Math.round(kcal)} cal`;
}

/** What a food row says. */
export function describeFoodAction(action: FoodAction): { title: string; meta: string[]; warn: boolean; icon: string } {
  const { meal, measurement, servings } = action;
  const kcal = meal
    ? savedMealAmounts(meal.items).calorieKcal
    : measurement?.nutrition.amounts.calorieKcal;
  const meta = logsFood(action)
    ? [
        meal ? (servings === 1 ? 'Saved meal' : `Saved meal, ${servings} times`) : measurement!.quantity,
        caloriesText(kcal === undefined ? undefined : kcal * (meal ? servings : 1)),
        SLOT_WORD[action.slot],
      ]
    : ['Opens the add sheet'];
  return {
    title: action.usual ? action.name : `Log ${action.name}`,
    meta: meta.filter((part): part is string => !!part),
    warn: false,
    icon: 'restaurant-outline',
  };
}

/** The food rows a query offers. */
export function searchFoodActions(query: string, sources: SearchFoodSources, limit = FOOD_ROW_LIMIT): FoodAction[] {
  const verb = VERB_RE.exec(query);
  const rest = verb ? query.slice(verb[0].length) : query;

  const usual = USUAL_RE.exec(rest);
  if (usual) {
    const slot = usual[1].toLowerCase() as MealSlot;
    return usualSavedMeals(sources.entries, sources.meals, slot, sources.now, limit)
      .map(meal => mealAction(meal, 1, { ...sources, slot }, { explicit: true, usual: false }));
  }

  const amount = AMOUNT_RE.exec(rest);
  const typed: TypedAmount | null = amount ? { number: amount[1], grams: !!amount[2], pieces: !!amount[3] } : null;
  const words = amount ? amount[4] : rest;
  const key = groceryNameKey(words);
  if (!key || (!verb && !typed && key.length < BARE_NAME_MIN_LENGTH)) return [];

  const explicit = !!verb;
  const servings = !typed ? 1 : typed.grams ? null : Number(typed.number);
  const meals = savedMealsMatching(sources.meals, words)
    .filter(m => nameStartsAt(m.name, key))
    .map(m => mealAction(m, servings, sources, { explicit, usual: false }));
  const foods = foodsIn(sources.entries)
    .filter(f => nameStartsAt(f.latest.label, key))
    .slice(0, Math.max(0, limit - meals.length))
    .map((food): FoodAction => ({
      kind: 'food',
      key: `food:${food.identity}`,
      explicit,
      name: food.latest.label,
      slot: sources.slot,
      measurement: measurementFor(food, typed, rest, sources),
      meal: null,
      servings: 1,
      usual: false,
      // The sheet reads a typed weight out of its search; a count would only narrow it to nothing.
      sheetQuery: typed?.grams ? rest : food.latest.label,
    }));
  return [...meals, ...foods].slice(0, limit);
}

/**
 * What an empty search offers: this meal's usual saved meals and foods, by the
 * add sheet's own rule (twice at this meal within `USUAL_FOR_SLOT_DAYS`).
 * Only what one tap can log, and nothing already logged at this meal today, so
 * the row is never an invitation to log breakfast twice.
 */
export function usualFoodActions(sources: SearchFoodSources, limit = FOOD_ROW_LIMIT): FoodAction[] {
  const { slot, todayKey, now, entries } = sources;
  // Day keys are compared as text, which their fixed shape allows.
  const since = format(subDays(now, USUAL_FOR_SLOT_DAYS), 'yyyy-MM-dd');
  const eaten = entries.filter(e => e.slot === slot && e.dayKey === todayKey);
  const eatenFoods = new Set(eaten.map(identityOf));
  const eatenMeals = new Set(eaten.map(e => e.savedMealId));

  const meals = usualSavedMeals(entries, sources.meals, slot, now, limit)
    .filter(m => !eatenMeals.has(m.id))
    .map(m => mealAction(m, 1, sources, { explicit: false, usual: true }))
    .filter(a => a.meal);
  const habits = foodsIn(entries.filter(e => e.slot === slot && e.dayKey >= since && !e.savedMealId))
    .filter(f => f.entries.length >= 2 && !eatenFoods.has(f.identity));
  const foods: FoodAction[] = [];
  for (const habit of habits) {
    if (meals.length + foods.length >= limit) break;
    // Measured off the last time it was eaten at any meal, like a typed row.
    const food = { ...habit, latest: foodsIn(entries).find(f => f.identity === habit.identity)!.latest };
    const measurement = measurementFor(food, null, '', sources);
    if (!measurement) continue;
    foods.push({
      kind: 'food',
      key: `food:${food.identity}`,
      explicit: false,
      name: food.latest.label,
      slot,
      measurement,
      meal: null,
      servings: 1,
      usual: true,
      sheetQuery: food.latest.label,
    });
  }
  return [...meals, ...foods].slice(0, limit);
}
