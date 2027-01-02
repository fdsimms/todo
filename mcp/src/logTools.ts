/**
 * The writes that record something rather than plan it: a recipe saved from a
 * conversation, and the three health logs (food, mood, medication).
 *
 * Each goes through the app's own builder for its row, so an entry an agent
 * logs is the same shape, with the same refusals, as one typed on the phone
 * (see the replica's `createRecipe`, `logFood`, `logMood`, `logMedication`).
 * What this file adds is the projection back, and one rule the food log
 * imposes on every estimate, which is the reason `log_food` previews:
 *
 * **The model proposes and a person confirms** (`src/utils/nutritionEstimate.ts`).
 * An agent's figures for a burrito are an estimate, and the app does not store
 * an estimate nobody looked at. So a preview of `log_food` shows the figures
 * as the app read them; the person sees them, then it is written. The
 * entry carries `source: 'estimated'` for good. It is not written to Apple
 * Health from here, since a Node process has no HealthKit: the entry is flagged
 * (`healthWritePending`) and the phone writes it on its next foreground.
 */
import { EXTERNAL_NUTRIENT_KEYS, NUTRIENT_KEYS, type FoodLogEntry, type MealSlot, type NutrientKey, type SavedMealItem } from '../../src/types';
import type { RecipeInput, RecipePatch, RecipePatchOp, Replica } from './replica';
import { getRecipe, type RecipeDetail } from './kitchenTools';
// Pure over its arguments (types, the target ranges and the unit maths), so
// safe to import for its value here; the replica loads the same module for the
// write.
import { HELD_RELEASE_WORDS } from '../../src/utils/foodHold';
import { savedMealAmounts } from '../../src/utils/foodLog';
import { ESTIMATE_FIELD_MAX_LENGTH } from '../../src/utils/nutritionEstimate';
import { describeProduct } from '../../src/utils/groceryProduct';
import { itemByIdOrName } from './groceryTools';
import { refuseHeldBackSetting } from './logSync';
import { describeWater, waterToMl, type WaterUnit } from '../../src/utils/waterLog';
import { INGREDIENT_UNITS, MAX_PANEL_INGREDIENTS, MAX_INSTRUCTIONS_LENGTH, MAX_USUAL_DOSES, PANEL_UNITS, SUPPLY_UNITS, parseInstructions } from '../../src/utils/medicationSettings';
import type { PanelIngredient } from '../../src/utils/medicationSettings';
import { MAX_SCHEDULE_INTERVAL, describeSchedule, parseSchedule, type MedicationSchedule } from '../../src/utils/medicationSchedule';
import { DOSE_UNITS, STRENGTH_UNITS } from '../../src/utils/medicationLog';
import { describeSupplementPanel } from '../../src/utils/supplementDose';

/** A bare date as noon that day (the app's anchor for a backdated entry), else the instant given; now when absent. */
export function atFrom(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const at = bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3]), 12) : new Date(value);
  if (Number.isNaN(at.getTime())) throw new Error(`"${value}" is not a date or time. Use YYYY-MM-DD or an ISO date-time.`);
  return at;
}

/**
 * `atFrom` for something that already happened (a completion, a bit of history).
 * A bare date is noon that day, which for *today* is usually hours ahead, so
 * asking for today read as "in the future" and was refused until the afternoon:
 * a bare date for today is now. Anything else later than now is refused here,
 * naming the input, rather than by a check further down that cannot say which
 * one was wrong.
 */
export function pastAtFrom(value: string, now: Date = new Date()): Date {
  const at = atFrom(value);
  if (!at) throw new Error('Give a date (YYYY-MM-DD) or an ISO date-time.');
  if (at.getTime() <= now.getTime()) return at;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim()) && at.toDateString() === now.toDateString()) return now;
  throw new Error(`"${value}" is in the future. This has to be something that already happened.`);
}

export const NUTRIENT_KEY_LIST = NUTRIENT_KEYS as readonly NutrientKey[];

/**
 * What an agent may estimate for a meal: not the vitamins and minerals, which
 * are read off a label and never guessed (`EXTERNAL_NUTRIENT_KEYS`). A figure
 * for one of those is reported back as ignored rather than silently dropped.
 */
export const ESTIMATE_KEY_LIST = EXTERNAL_NUTRIENT_KEYS;

// ---------------------------------------------------------------------------
// create_recipe
// ---------------------------------------------------------------------------

export type SaveRecipeInput = RecipeInput;

export function saveRecipe(replica: Replica, input: SaveRecipeInput): RecipeDetail & { ingredientsRead: number; ingredientsGiven: number } {
  const recipe = replica.createRecipe(input);
  const detail = getRecipe(replica, recipe.id)!;
  return {
    ...detail,
    // So a line the app could not read as an ingredient is visible rather than
    // silently missing from the recipe.
    ingredientsGiven: input.ingredients?.length ?? 0,
    ingredientsRead: recipe.ingredients.length,
  };
}

// ---------------------------------------------------------------------------
// log_food
// ---------------------------------------------------------------------------

export interface LogFoodInput {
  label: string;
  quantity?: string;
  amounts: Record<string, number>;
  /** The total split across what the description named. Optional, and each line is checked as the total is. */
  breakdown?: { label: string; amounts: Record<string, number> }[];
  slot?: MealSlot | null;
  at?: string;
  /** Hold it back from Apple Health until the person confirms it on the phone. */
  hold?: boolean;
  apply?: boolean;
}

export interface LogFoodResult {
  applied: boolean;
  label: string;
  quantity?: string;
  day?: string;
  slot?: string;
  /** The figures as the app read them. A nutrient not given is absent, not zero. */
  amounts: Partial<Record<NutrientKey, number>>;
  /** Keys that were given but are not nutrients the app records. */
  ignored?: string[];
  /** The parts as the app read them, when any survived. */
  breakdown?: { label: string; amounts: Partial<Record<NutrientKey, number>> }[];
  /** How many given parts were dropped (no name, no readable figures, or past the limit). */
  breakdownDropped?: number;
  /**
   * Present when `quantity` is not a count of one thing, so the app cannot ask
   * "how many" when the person changes the amount and offers a percent or a
   * count of servings instead. Says how to write it.
   */
  quantityAdvice?: string;
  id?: string;
  note: string;
}

/** How a quantity the app cannot count is fixed, in the words the app's own count reads. */
const QUANTITY_ADVICE =
  'The app can ask "how many" when the person changes this amount only if quantity is a number and one unit word, optionally "of" and one food: "1 piece", "3 slices", "1 bowl of pho", "2 cups". Yours reads as a description, so the phone asks about servings (or a percent for several foods). Put sizes, weights and brand words in label or in a breakdown, not in quantity, and write it that way in the call you preview.';

/**
 * The app's estimate reader keeps only the first `ESTIMATE_FIELD_MAX_LENGTH`
 * characters of a name, a quantity and a breakdown line, which is right for a
 * model's reply on the phone and wrong here: an agent saw its preview come back
 * cut and had no way to know why. Refused instead, with the limit, so the name
 * the person agreed to is the name that is saved. Only the fields the reader
 * actually cuts on each path are passed in.
 */
export function refuseLongEstimateText(fields: { label?: string; quantity?: string; breakdown?: { label: string }[] }): void {
  const tooLong = (text: string | undefined) => (text?.trim().length ?? 0) > ESTIMATE_FIELD_MAX_LENGTH;
  const problems: string[] = [];
  if (tooLong(fields.label)) problems.push(`the label is ${fields.label!.trim().length} characters`);
  if (tooLong(fields.quantity)) problems.push(`the quantity is ${fields.quantity!.trim().length} characters`);
  fields.breakdown?.forEach((line, n) => {
    if (tooLong(line.label)) problems.push(`breakdown line ${n + 1} ("${line.label.trim().slice(0, 30)}...") is ${line.label.trim().length} characters`);
  });
  if (problems.length === 0) return;
  throw new Error(`A food log name keeps ${ESTIMATE_FIELD_MAX_LENGTH} characters at most, and ${problems.join(', ')}. Shorten ${problems.length === 1 ? 'it' : 'them'} and try again: put the detail in a breakdown line, or leave it out.`);
}

export function logFood(replica: Replica, input: LogFoodInput): LogFoodResult {
  refuseLongEstimateText({ label: input.label, breakdown: input.breakdown });
  const at = atFrom(input.at);
  const read = replica.lib().nutritionEstimate.readNutritionEstimate({
    label: input.label, quantity: input.quantity ?? '', amounts: input.amounts, breakdown: input.breakdown, basis: 'typical', confidence: 'medium',
  });
  if (!read) throw new Error(`A food entry needs a name and at least one amount, keyed by ${ESTIMATE_KEY_LIST.join(', ')}.`);
  // Water is one entry a day, stepped (waterLog.ts), and an entry stating only
  // waterMl is what the app reads as that entry (isWaterEntry). Logged here it
  // would be a second water row beside the day's, so it is sent to the tool
  // that steps the right one rather than written and left for the diary to
  // show twice.
  const stated = Object.keys(read.amounts) as NutrientKey[];
  if (stated.length === 1 && stated[0] === 'waterMl') {
    throw new Error('Water is one entry a day, stepped up a glass at a time: use log_water for it rather than log_food.');
  }
  // Refused rather than trimmed: the model is the one who can fix its own
  // arithmetic, and a split that does not add up must not reach the entry.
  const given = replica.lib().nutritionEstimate.readBreakdown(input.breakdown);
  const mismatch = replica.lib().nutritionEstimate.breakdownMismatch(read.amounts, given);
  if (mismatch) throw new Error(`The breakdown has to add up to the total. ${mismatch}. Fix the parts or the total and try again.`);
  const counted = replica.lib().foodLog.estimateCount(read.quantity);
  const ignored = Object.keys(input.amounts ?? {}).filter(k => !(ESTIMATE_KEY_LIST as readonly string[]).includes(k));
  const base = {
    label: read.label,
    ...(input.quantity ? { quantity: input.quantity } : {}),
    ...(input.slot ? { slot: input.slot } : {}),
    amounts: read.amounts,
    ...(ignored.length > 0 ? { ignored } : {}),
    // One thing written as a description. Several foods are rightly left to the percent chips.
    ...(input.quantity && counted?.servings ? { quantityAdvice: QUANTITY_ADVICE } : {}),
    ...(read.breakdown.length > 0 ? { breakdown: read.breakdown } : {}),
    // Said rather than silently shortened, so a part that did not take is not
    // assumed to be on the entry.
    ...((input.breakdown?.length ?? 0) > read.breakdown.length
      ? { breakdownDropped: (input.breakdown?.length ?? 0) - read.breakdown.length }
      : {}),
  };
  // Held unless the caller says the food is already eaten (`hold: false`), as
  // the food sheet's switch starts on.
  const hold = input.hold !== false;
  if (!input.apply) {
    return {
      applied: false,
      ...base,
      note: hold
        ? `A preview. Show the person these estimated figures; once they agree, confirm_change logs it. It will be marked as estimated and held: it counts in their day, but the phone writes it to Apple Health only after they confirm it there, or after ${HELD_RELEASE_WORDS} if they do not.`
        : 'A preview. Show the person these estimated figures; once they agree, confirm_change logs it. It will be marked as estimated, and the phone will write it to Apple Health the next time the app is opened (if Health writing is on there).',
    };
  }
  const entry = replica.logFood({ label: input.label, quantity: input.quantity, amounts: input.amounts, breakdown: input.breakdown, slot: input.slot ?? null, at, hold });
  return {
    applied: true,
    ...base,
    id: entry.id,
    day: entry.dayKey,
    note: hold
      ? `Logged and held, marked as estimated. It counts in the app\'s food log now. It is not in Apple Health: the person confirms it on the phone (Confirm on the entry), or the phone writes it after ${HELD_RELEASE_WORDS}. Do not say it is in Health.`
      : 'Logged, marked as estimated. It is in the app\'s food log now. It is not in Apple Health yet: the server has no Health access, so the phone writes it the next time the app is opened, if Health writing is on there. Do not say it is in Health.',
  };
}

// ---------------------------------------------------------------------------
// mark_food_day

/** The app's "Didn't log everything", for one day of the food log. */
export function markFoodDay(replica: Replica, input: { day: string; fullyLogged: boolean }): { day: string; fullyLogged: boolean; note: string } {
  const at = atFrom(input.day);
  if (!at || !/^\d{4}-\d{2}-\d{2}$/.test(input.day)) throw new Error('Give the day as YYYY-MM-DD.');
  if (input.day > replica.todayKey()) throw new Error(`"${input.day}" is in the future. Only a day that has happened can be marked.`);
  const changed = replica.setFoodDayUnlogged(input.day, !input.fullyLogged);
  const now = input.fullyLogged
    ? 'The day counts in averages again, if it has food in at least two meals.'
    : 'The day is left out of nutrition averages. What is logged on it stays.';
  return { day: input.day, fullyLogged: input.fullyLogged, note: changed ? now : `No change: the day was already marked that way. ${now}` };
}

// log_water
// ---------------------------------------------------------------------------

export interface LogWaterInput {
  /** Millilitres drunk. Give this or flOz. */
  ml?: number;
  /** Fluid ounces drunk, converted the way the app's own stepper converts. */
  flOz?: number;
  at?: string;
}

export interface LogWaterResult {
  id: string;
  day: string;
  /** What this call added, in the person's own unit. */
  added: string;
  /** The day's water so far, every entry that states any, in the person's own unit (`waterUnit`). */
  dayTotal: string;
  dayTotalMl: number;
  note: string;
}

/**
 * A glass of water onto the day's water entry. The person's `waterUnit` is
 * display only (the row stores millilitres), so the figures come back in it
 * and the input may be given in either.
 */
export function logWater(replica: Replica, input: LogWaterInput): LogWaterResult {
  if ((input.ml === undefined) === (input.flOz === undefined)) throw new Error('Give the amount as ml or as flOz, one of the two.');
  const ml = input.ml !== undefined ? Math.round(input.ml) : waterToMl(input.flOz!, 'flOz');
  if (!Number.isFinite(ml) || ml <= 0) throw new Error('Water is logged as a positive amount.');
  const unit: WaterUnit = replica.settings().waterUnit;
  const outcome = replica.logWater({ ml, at: atFrom(input.at) });
  const notes: Record<typeof outcome.how, string> = {
    created: 'The day\'s first water, so a water entry was started for it; later glasses step the same entry up.',
    stepped: 'Added onto the day\'s water entry, as the app\'s own stepper does, rather than logged as a separate row.',
    added: 'The day\'s water entry was already written to Apple Health from the phone, which only the phone can correct, so this glass is a second entry beside it. The app sums both.',
  };
  return {
    id: outcome.entry.id,
    day: outcome.entry.dayKey,
    added: describeWater(ml, unit),
    dayTotal: describeWater(outcome.dayTotalMl, unit),
    dayTotalMl: outcome.dayTotalMl,
    note: `${notes[outcome.how]} Not in Apple Health yet: the phone writes it the next time the app is opened, if Health writing is on there.`,
  };
}

// ---------------------------------------------------------------------------
// log_mood, log_medication
// ---------------------------------------------------------------------------

export function logMood(
  replica: Replica,
  input: { mood?: number | null; change?: 'worse' | 'same' | 'better' | null; symptoms?: { name: string; severity?: number; rating?: number }[]; contextTags?: string[]; note?: string | null; at?: string },
) {
  const log = replica.logMood({ ...input, at: atFrom(input.at) });
  return {
    id: log.id,
    day: log.dayKey,
    ...(log.mood != null ? { mood: log.mood } : {}),
    ...(log.change ? { change: log.change } : {}),
    ...(log.symptoms.length > 0 ? { symptoms: log.symptoms } : {}),
    ...(log.contextTags.length > 0 ? { contextTags: log.contextTags } : {}),
    ...(log.note ? { note: log.note } : {}),
  };
}

export function logMedication(
  replica: Replica,
  input: { name: string; amount?: number | null; unit?: string | null; asNeeded?: boolean; note?: string | null; at?: string },
) {
  const log = replica.logMedication({ ...input, at: atFrom(input.at) });
  return {
    id: log.id,
    day: log.dayKey,
    takenAt: log.takenAt,
    summary: replica.medicationSummary(log),
  };
}

// ---------------------------------------------------------------------------
// Correcting and removing an entry
// ---------------------------------------------------------------------------

export function updateFoodEntry(
  replica: Replica,
  id: string,
  patch: { label?: string; quantity?: string; amounts?: Record<string, number>; breakdown?: { label: string; amounts: Record<string, number> }[]; slot?: MealSlot | null; grams?: number },
) {
  // The entry's own label and quantity are stored as given here; only the breakdown goes through the reader.
  refuseLongEstimateText({ breakdown: patch.breakdown });
  const entry = replica.updateFoodEntry(id, patch);
  // A re-measured entry says what it came to, so the preview and the person
  // can check the figure the new amount produced.
  const remeasured = entry.nutrition.source !== 'estimated' && (patch.grams !== undefined || patch.quantity !== undefined);
  return {
    id: entry.id, day: entry.dayKey, label: entry.label, quantity: entry.quantity || undefined, slot: entry.slot ?? undefined,
    ...(remeasured ? { grams: entry.grams ?? undefined, calorieKcal: entry.nutrition.amounts.calorieKcal } : {}),
  };
}

export function refreshDishEntry(replica: Replica, id: string) {
  const { before, after } = replica.refreshDishEntry(id);
  const sodium = (e: FoodLogEntry) => e.nutrition.amounts.sodiumMg;
  return {
    id: after.id, day: after.dayKey, label: after.label, quantity: after.quantity || undefined,
    before: { calorieKcal: before.nutrition.amounts.calorieKcal, sodiumMg: sodium(before) },
    after: { calorieKcal: after.nutrition.amounts.calorieKcal, sodiumMg: sodium(after) },
    note: 'Worked out again from the recipe as it is now, at the same amount. Not in Apple Health yet: the phone writes it there the next time the app is opened, if Health writing is on there.',
  };
}

export function deleteFoodEntry(replica: Replica, id: string) {
  const entry = replica.deleteFoodEntry(id);
  return { deleted: { id: entry.id, day: entry.dayKey, label: entry.label } };
}

function foodRow(e: FoodLogEntry) {
  return { id: e.id, day: e.dayKey, at: e.atISO, label: e.label, quantity: e.quantity || undefined, slot: e.slot ?? undefined };
}

const NOT_IN_HEALTH_YET = 'It is not in Apple Health yet: the phone writes it there the next time the app is opened, if Health writing is on there.';

export function moveFoodEntry(replica: Replica, id: string, at: string, slot?: MealSlot | null) {
  const when = atFrom(at)!;
  const { from, to } = replica.moveFoodEntry(id, when, slot);
  return { moved: foodRow(to), fromDay: from.dayKey, note: `It has a new id. ${NOT_IN_HEALTH_YET}` };
}

export function duplicateFoodEntry(replica: Replica, id: string, at: string | undefined, amount?: { grams?: number; quantity?: string }, slot?: MealSlot | null) {
  const entry = replica.duplicateFoodEntry(id, atFrom(at) ?? new Date(), amount?.grams !== undefined || amount?.quantity !== undefined ? amount : undefined, slot);
  const measured = amount?.grams !== undefined || amount?.quantity !== undefined;
  return {
    logged: { ...foodRow(entry), ...(measured ? { grams: entry.grams ?? undefined, calorieKcal: entry.nutrition.amounts.calorieKcal } : {}) },
    note: NOT_IN_HEALTH_YET,
  };
}

export function listSavedMeals(replica: Replica) {
  return {
    meals: replica.savedMealsNow().map(({ meal, foods }) => ({
      id: meal.id,
      name: meal.name,
      foods: foods.map(({ item, current }) => ({
        label: item.label,
        ...(item.quantity ? { quantity: item.quantity } : {}),
        ...(item.choice ? { choice: item.choice } : {}),
        amounts: item.nutrition.amounts,
        // A food with nothing to measure against (a described estimate, a
        // deleted row, an amount its panel can no longer read) logs the
        // figures it was saved with; say which those are.
        ...(current ? {} : { figures: 'as saved' }),
      })),
      // The total counts every option of an either/or, so a meal with choices
      // is not a figure to read as what one log writes.
      total: savedMealAmounts(foods.map(f => f.item)),
    })),
    note: 'A food with a choice is one option of an either/or: log_saved_meal needs which one was had, and logs only that food. Each food that points at a catalog item, product or recipe is measured again at its saved amount whenever the meal is logged, so these are the figures log_saved_meal writes. One marked figures: "as saved" has nothing current to measure against and logs the figures it was saved with.',
  };
}

/** One food for `save_meal`: a catalog item (or a recipe) at an amount, or a described food with its figures. */
export interface SaveMealFood {
  item?: string;
  boxId?: string;
  recipeId?: string;
  quantity?: string;
  label?: string;
  amounts?: Record<string, number>;
  extra?: Record<string, number>;
  /** The either/or this food is one option of ("Broth"). Foods sharing a name are alternatives. */
  choice?: string;
}

/** Nutrient figures keyed as the food log keys them, refusing a key it does not know or a negative. */
function readFigures(raw: Record<string, number> | undefined, what: string): Partial<Record<NutrientKey, number>> | null {
  if (!raw) return null;
  const out: Partial<Record<NutrientKey, number>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(NUTRIENT_KEYS as readonly string[]).includes(key)) throw new Error(`${what}: "${key}" is not a nutrient the food log keeps. Use ${ESTIMATE_KEY_LIST.join(', ')}.`);
    if (!Number.isFinite(value) || value < 0) throw new Error(`${what}: ${key} has to be a number of zero or more.`);
    out[key as NutrientKey] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** A provisional item at an amount, with no figures yet: what `measureSavedMealItems` fills in. */
function unmeasured(fields: Pick<SavedMealItem, 'label' | 'recipeId' | 'itemId' | 'productId' | 'quantity'>): SavedMealItem {
  return {
    ...fields,
    grams: null,
    nutrition: {
      basis: 'perServing', servingGrams: null, servingText: fields.quantity, amounts: {},
      source: 'manual', sourceId: null, portions: [], recordedAt: new Date().toISOString(),
    },
  };
}

function buildSavedMealItem(replica: Replica, food: SaveMealFood, n: number): SavedMealItem {
  const where = `Food ${n + 1}`;
  const extra = readFigures(food.extra, where);
  const picked = [food.item, food.recipeId].filter(Boolean).length;
  if (picked > 1) throw new Error(`${where}: name a catalog item or a recipe, not both.`);

  if (food.item || food.recipeId) {
    const quantity = food.quantity?.trim() || (food.recipeId ? '1 serving' : '');
    if (!quantity) throw new Error(`${where}: give the amount, as the food log takes it ("2 tsp", "57 g", "2 cup", "1 serving").`);
    if (food.amounts) throw new Error(`${where}: a catalog item or recipe is measured from its own figures, so leave amounts out (use extra for what it is made up with).`);
    let provisional: SavedMealItem;
    if (food.recipeId) {
      if (extra) throw new Error(`${where}: extra goes on a catalog item, not a recipe.`);
      const recipe = replica.recipes().find(r => r.id === food.recipeId);
      if (!recipe) throw new Error(`${where}: no recipe with id ${food.recipeId}.`);
      provisional = unmeasured({ label: food.label?.trim() || recipe.name, recipeId: recipe.id, itemId: null, productId: null, quantity });
    } else {
      const item = itemByIdOrName(replica, food.item!);
      const product = food.boxId ? replica.itemProducts().find(p => p.id === food.boxId && p.itemId === item.id) : undefined;
      if (food.boxId && !product) throw new Error(`${where}: "${item.name}" has no brand with id ${food.boxId} (get_grocery_item lists its boxes).`);
      const brand = product ? describeProduct(product) : null;
      provisional = unmeasured({
        label: food.label?.trim() || `${item.name}${brand ? `, ${brand}` : ''}`,
        recipeId: null,
        itemId: item.id,
        productId: product?.id ?? null,
        quantity,
      });
    }
    const [measured] = replica.measureSavedMealItems([{ ...provisional, ...(extra ? { extra } : {}) }]);
    if (!measured.current) {
      throw new Error(food.recipeId
        ? `${where}: the recipe can't give figures for ${quantity} (too few known ingredients, no servings count, or an either/or it would have to guess).`
        : `${where}: "${quantity}" can't be measured against this food's panel, or it has none. Try grams, or a portion the panel lists (get_grocery_item shows it).`);
    }
    return withChoice(measured.item, food.choice);
  }

  // A described food: its own label, amount and figures, marked as estimated.
  if (extra) throw new Error(`${where}: a described food states all its figures in amounts; extra is for a catalog item.`);
  const amounts = readFigures(food.amounts, where);
  const label = food.label?.trim();
  const quantity = food.quantity?.trim() || '1 serving';
  if (!label || !amounts) throw new Error(`${where}: name a catalog item (item), a recipe (recipeId), or describe the food with a label and amounts.`);
  try {
    refuseLongEstimateText({ label, quantity });
  } catch (e) {
    throw new Error(`${where}: ${(e as Error).message}`);
  }
  const stated = Object.keys(amounts);
  if (stated.length === 1 && stated[0] === 'waterMl') {
    throw new Error(`${where}: a food stating only water logs as the day's water entry. Put the water on the food it is mixed into as extra (extra: { waterMl: 240 }), or log it with log_water.`);
  }
  const estimate = replica.lib().nutritionEstimate;
  const read = estimate.readNutritionEstimate({ label, quantity, amounts, basis: 'typical', confidence: 'medium' });
  const nutrition = read ? estimate.estimateToPanel(read) : null;
  if (!read || !nutrition) throw new Error(`${where}: those figures could not be read.`);
  return withChoice({ label: read.label, recipeId: null, itemId: null, productId: null, quantity: read.quantity || quantity, grams: null, nutrition }, food.choice);
}

/** The item as one option of an either/or, when it is given a name for one. */
function withChoice(item: SavedMealItem, choice: string | undefined): SavedMealItem {
  const name = choice?.trim();
  return name ? { ...item, choice: name } : item;
}

/**
 * Save foods as a meal without logging them first, or (with `id`) replace a
 * saved meal's foods. Each catalog item and recipe is measured by the same
 * function that measures it when the meal is logged, so what this reports is
 * what the meal logs, and it keeps following the food's panel afterwards.
 */
export function saveMeal(replica: Replica, input: { id?: string; name?: string; foods: SaveMealFood[] }) {
  if (input.foods.length === 0) throw new Error('Name at least one food.');
  if (input.id && input.name) throw new Error('A saved meal keeps its name here; pass id to change its foods, or name (without id) to make a new one.');
  const items = input.foods.map((food, n) => buildSavedMealItem(replica, food, n));
  const { meal, created } = replica.saveMeal({ id: input.id, name: input.name, items });
  return {
    saved: {
      id: meal.id,
      name: meal.name,
      created,
      foods: meal.items.map(i => ({ label: i.label, quantity: i.quantity, ...(i.choice ? { choice: i.choice } : {}), amounts: i.nutrition.amounts })),
      total: savedMealAmounts(meal.items),
    },
  };
}

export function saveMealFromEntries(replica: Replica, name: string, entryIds: string[]) {
  const meal = replica.saveMealFromEntries(name, entryIds);
  return { saved: { id: meal.id, name: meal.name, foods: meal.items.map(i => i.label) } };
}

export function logRecipe(
  replica: Replica,
  input: { recipeId: string; grams?: number; servings?: number; slot?: MealSlot | null; at?: string },
) {
  const entry = replica.logRecipe({ recipeId: input.recipeId, grams: input.grams, servings: input.servings, slot: input.slot ?? null, at: atFrom(input.at) ?? new Date() });
  return {
    logged: { ...foodRow(entry), grams: entry.grams ?? undefined, amounts: entry.nutrition.amounts },
    note: `Marked as estimated, with the figures worked out from the recipe. ${NOT_IN_HEALTH_YET}`,
  };
}

export function logSavedMeal(
  replica: Replica,
  id: string,
  slot: MealSlot | null | undefined,
  at: string | undefined,
  picks?: Record<string, string>,
) {
  const entries = replica.logSavedMeal(id, slot ?? null, atFrom(at) ?? new Date(), picks);
  return { logged: entries.map(foodRow), note: NOT_IN_HEALTH_YET };
}

export function deleteSavedMeal(replica: Replica, id: string) {
  const meal = replica.deleteSavedMeal(id);
  return { deleted: { id: meal.id, name: meal.name } };
}

export function setNutritionTargets(replica: Replica, targets: Record<string, number | null>) {
  refuseHeldBackSetting(replica, 'the daily targets', 'under Daily targets in the app');
  return { targets: replica.setNutritionTargets(targets as Partial<Record<NutrientKey, number | null>>) };
}

export function updateMoodLog(
  replica: Replica,
  id: string,
  patch: { mood?: number | null; change?: 'worse' | 'same' | 'better' | null; symptoms?: { name: string; severity?: number; rating?: number }[]; contextTags?: string[]; note?: string | null },
) {
  const log = replica.updateMoodLog(id, patch);
  return {
    id: log.id,
    day: log.dayKey,
    ...(log.mood != null ? { mood: log.mood } : {}),
    ...(log.change ? { change: log.change } : {}),
    ...(log.symptoms.length > 0 ? { symptoms: log.symptoms } : {}),
    ...(log.contextTags.length > 0 ? { contextTags: log.contextTags } : {}),
    ...(log.note ? { note: log.note } : {}),
  };
}

export function deleteMoodLog(replica: Replica, id: string) {
  const log = replica.deleteMoodLog(id);
  return { deleted: { id: log.id, day: log.dayKey } };
}

export function updateMedicationLog(
  replica: Replica,
  id: string,
  patch: { name?: string; amount?: number | null; unit?: string | null; asNeeded?: boolean; note?: string | null },
) {
  const log = replica.updateMedicationLog(id, patch);
  return { id: log.id, day: log.dayKey, takenAt: log.takenAt, summary: replica.medicationSummary(log) };
}

export function deleteMedicationLog(replica: Replica, id: string) {
  const log = replica.deleteMedicationLog(id);
  return { deleted: { id: log.id, day: log.dayKey, summary: replica.medicationSummary(log) } };
}

// ---------------------------------------------------------------------------
// Correcting and deleting a recipe
// ---------------------------------------------------------------------------

export function updateRecipe(replica: Replica, id: string, patch: RecipePatch): RecipeDetail & { ingredientsRead?: number; ingredientsGiven?: number } {
  const recipe = replica.updateRecipe(id, patch);
  const detail = getRecipe(replica, recipe.id)!;
  return patch.ingredients
    ? { ...detail, ingredientsGiven: patch.ingredients.length, ingredientsRead: recipe.ingredients.length }
    : detail;
}

/** Small edits to one recipe, all or nothing; see `RecipePatchOp`. */
export function patchRecipe(replica: Replica, id: string, ops: RecipePatchOp[]): RecipeDetail {
  const recipe = replica.patchRecipe(id, ops);
  return getRecipe(replica, recipe.id)!;
}

export function deleteRecipe(replica: Replica, id: string) {
  const { recipe, plannedMeals } = replica.deleteRecipe(id);
  return {
    deleted: { id: recipe.id, name: recipe.name },
    ...(plannedMeals > 0
      ? { note: `${plannedMeals} planned ${plannedMeals === 1 ? 'meal' : 'meals'} made from it keep their title and no longer link to a recipe.` }
      : {}),
  };
}

/** Every medicine's limits, supply, schedule and amounts are one setting, and the lists of names two more. */
const refuseHeldBackMedicines = (replica: Replica): void =>
  refuseHeldBackSetting(replica, 'the medicines and their settings', 'on the Medications screen in the app');

/**
 * Set, replace or clear what one serving of a supplement contains.
 *
 * The figures are checked the way the app's own sheet checks them
 * (`buildSupplementPanel`): a key this build has no unit for is reported and
 * left out, a negative or non-numeric figure is refused rather than dropped,
 * and a blank is not a zero. The unit in each key's name is the unit given
 * (`vitaminDMcg` is micrograms, `magnesiumMg` milligrams).
 */
export function setSupplementNutrients(
  replica: Replica,
  input: {
    name: string;
    servingAmount?: number;
    servingUnit?: string;
    amounts?: Record<string, number>;
    otherIngredients?: Array<{ name: string; amount: number; unit: string }>;
    clear?: boolean;
  },
) {
  refuseHeldBackMedicines(replica);
  if (input.clear) {
    const medicine = replica.setSupplementPanel(input.name, null);
    return { medicine, cleared: true, note: 'Doses already recorded keep what they added.' };
  }
  const amount = input.servingAmount;
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('servingAmount is the serving the label\'s figures are for, a positive number (for "serving size 2 tablets": 2).');
  }
  if (!PANEL_UNITS.includes(input.servingUnit ?? '')) {
    throw new Error(`servingUnit is one of ${PANEL_UNITS.join(', ')}.`);
  }
  const given = input.amounts ?? {};
  const known = new Set<string>(NUTRIENT_KEYS);
  const ignored = Object.keys(given).filter(k => !known.has(k));
  const amounts: Partial<Record<NutrientKey, number>> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = given[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(`${key} is a number of zero or more, in the unit its name states. Leave a nutrient out if the label does not list it.`);
    }
    amounts[key] = value;
  }
  const others: PanelIngredient[] = [];
  for (const item of input.otherIngredients ?? []) {
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name || typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0 || !INGREDIENT_UNITS.includes(item.unit)) {
      throw new Error(`Each otherIngredients entry needs a name, an amount above 0 and a unit (${INGREDIENT_UNITS.join(', ')}), exactly as the label prints it.`);
    }
    others.push({ name, amount: item.amount, unit: item.unit });
  }
  if (others.length > MAX_PANEL_INGREDIENTS) {
    throw new Error(`otherIngredients holds at most ${MAX_PANEL_INGREDIENTS} entries.`);
  }
  if (Object.keys(amounts).length === 0 && others.length === 0) {
    throw new Error(`Give at least one nutrient in amounts, keyed by name (${NUTRIENT_KEYS.join(', ')}), or one entry in otherIngredients.`);
  }
  const panel = { servingAmount: amount, servingUnit: input.servingUnit as string, amounts, ...(others.length > 0 ? { others } : {}) };
  const medicine = replica.setSupplementPanel(input.name, panel);
  const described = describeSupplementPanel(panel);
  return {
    medicine,
    nutrients: described.heading,
    detail: described.detail,
    ...(ignored.length > 0 ? { ignored } : {}),
    note: others.length > 0
      ? 'Doses recorded from now on add the nutrients to the day\'s food log, and the phone writes them to Apple Health if that is on. The other ingredients show with each dose and are never logged. Earlier doses keep what they added.'
      : 'Doses recorded from now on add these to the day\'s food log, and the phone writes them to Apple Health if that is on. Earlier doses are unchanged.',
  };
}

/** Archive a medicine, or bring one back. See `Replica.setMedicationArchived`. */
export function setMedicationArchived(replica: Replica, name: string, archived: boolean): { medicine: string; archived: boolean } {
  refuseHeldBackMedicines(replica);
  return { medicine: replica.setMedicationArchived(name, archived), archived };
}

/** Add a medicine to the list before any dose. See `Replica.addMedication`. */
export function addMedication(replica: Replica, name: string): { medicine: string; added: boolean; note: string } {
  refuseHeldBackMedicines(replica);
  const out = replica.addMedication(name);
  return {
    medicine: out.name,
    added: out.added,
    note: out.added
      ? 'On their list with no doses. Record doses with log_medication whenever it is taken.'
      : 'Already on their list. Nothing changed.',
  };
}

/** Take a medicine with no doses off the list. See `Replica.removeMedication`. */
export function removeMedication(replica: Replica, name: string): { removed: string } {
  refuseHeldBackMedicines(replica);
  return { removed: replica.removeMedication(name) };
}

/** How a medicine is taken, on which days, and the amounts usually taken. See `Replica.setMedicationProfile`. */
export function setMedicationProfile(
  replica: Replica,
  input: {
    name: string;
    asNeeded?: boolean | null;
    usualAmounts?: { amount: number; unit: string }[];
    strength?: { amount: number; unit: string } | null;
    schedule?: { everyDays: number } | { weekdays: number[] } | null;
    instructions?: string | null;
  },
): { medicine: string; asNeeded?: boolean | null; usualAmounts?: string[]; strength?: string | null; schedule?: string | null; instructions?: string | null } {
  if (input.asNeeded === undefined && input.usualAmounts === undefined && input.strength === undefined && input.schedule === undefined && input.instructions === undefined) {
    throw new Error('Give asNeeded, usualAmounts, strength, schedule, instructions, or any of them.');
  }
  if (typeof input.instructions === 'string' && input.instructions.trim().length > MAX_INSTRUCTIONS_LENGTH) {
    throw new Error(`instructions is at most ${MAX_INSTRUCTIONS_LENGTH} characters. Shorten it, or keep the label's main line.`);
  }
  const instructions = input.instructions === undefined ? undefined : parseInstructions(input.instructions);
  let schedule: MedicationSchedule | null | undefined;
  if (input.schedule === null) schedule = null;
  else if (input.schedule !== undefined) {
    const given = input.schedule as { everyDays?: number; weekdays?: number[] };
    if ((given.everyDays === undefined) === (given.weekdays === undefined)) {
      throw new Error('schedule is either { everyDays } or { weekdays }, not both and not neither. null clears it.');
    }
    schedule = parseSchedule(given.everyDays !== undefined
      ? { kind: 'interval', everyDays: given.everyDays }
      : { kind: 'weekdays', days: given.weekdays });
    if (!schedule) {
      throw new Error(`everyDays is a whole number from 1 to ${MAX_SCHEDULE_INTERVAL} (2 is every other day). weekdays are numbers 0 to 6, 0 being Sunday, with at least one.`);
    }
  }
  if (input.strength) {
    const unit = input.strength.unit?.trim();
    if (!(Number.isFinite(input.strength.amount) && input.strength.amount > 0)) throw new Error('strength.amount must be a number greater than 0.');
    if (!unit || !STRENGTH_UNITS.includes(unit)) throw new Error(`strength.unit must be one of: ${STRENGTH_UNITS.join(', ')}.`);
    input = { ...input, strength: { amount: input.strength.amount, unit } };
  }
  let usualDoses: { amount: number; unit: string }[] | undefined;
  if (input.usualAmounts !== undefined) {
    if (input.usualAmounts.length > MAX_USUAL_DOSES) throw new Error(`At most ${MAX_USUAL_DOSES} usual amounts.`);
    usualDoses = input.usualAmounts.map(d => {
      const unit = d.unit?.trim();
      if (!(Number.isFinite(d.amount) && d.amount > 0)) throw new Error('Each usual amount must be a number greater than 0.');
      if (!unit || !DOSE_UNITS.some(u => u.value === unit)) {
        throw new Error(`Each usual amount needs a unit, one of: ${DOSE_UNITS.map(u => u.value).join(', ')}.`);
      }
      return { amount: d.amount, unit };
    });
  }
  refuseHeldBackMedicines(replica);
  const medicine = replica.setMedicationProfile(input.name, {
    ...(input.asNeeded !== undefined ? { asNeeded: input.asNeeded } : {}),
    ...(usualDoses !== undefined ? { usualDoses } : {}),
    ...(input.strength !== undefined ? { strength: input.strength } : {}),
    ...(schedule !== undefined ? { schedule } : {}),
    ...(instructions !== undefined ? { instructions } : {}),
  });
  return {
    medicine,
    ...(input.strength !== undefined ? { strength: input.strength ? `${input.strength.amount} ${input.strength.unit}` : null } : {}),
    ...(input.asNeeded !== undefined ? { asNeeded: input.asNeeded } : {}),
    ...(usualDoses !== undefined ? { usualAmounts: usualDoses.map(d => `${d.amount} ${d.unit}`) } : {}),
    ...(schedule !== undefined ? { schedule: schedule ? describeSchedule(schedule) : null } : {}),
    ...(instructions !== undefined ? { instructions } : {}),
  };
}

/** Set or clear the limit the person gave. See `Replica.setMedicationLimit`. */
export function setMedicationLimit(
  replica: Replica,
  input: {
    name: string;
    clear?: true;
    minHours?: number | null;
    maxPer24h?: number | null;
    maxAmount24h?: { amount: number; unit: string } | null;
    maxDose?: { amount: number; unit: string } | null;
  },
): { medicine: string; limit: string | null; note: string } {
  const given = input.minHours !== undefined || input.maxPer24h !== undefined
    || input.maxAmount24h !== undefined || input.maxDose !== undefined;
  if (input.clear && given) throw new Error('Give clear: true on its own, or the caps to set.');
  if (!input.clear && !given) throw new Error('Give minHours, maxPer24h, maxAmount24h or maxDose, or clear: true.');
  if (input.minHours != null && !(input.minHours > 0 && input.minHours <= 72)) throw new Error('minHours must be between 0 and 72.');
  if (input.maxPer24h != null && !(Number.isInteger(input.maxPer24h) && input.maxPer24h >= 1 && input.maxPer24h <= 99)) {
    throw new Error('maxPer24h must be a whole number from 1 to 99.');
  }
  for (const field of ['maxAmount24h', 'maxDose'] as const) {
    const cap = input[field];
    if (cap == null) continue;
    if (!(Number.isFinite(cap.amount) && cap.amount > 0)) throw new Error(`${field}.amount must be a number greater than 0.`);
    if (!DOSE_UNITS.some(u => u.value === cap.unit)) {
      throw new Error(`${field}.unit must be one of: ${DOSE_UNITS.map(u => u.value).join(', ')}.`);
    }
  }
  refuseHeldBackMedicines(replica);
  const out = replica.setMedicationLimit(input.name, input.clear ? null : {
    ...(input.minHours !== undefined ? { minHours: input.minHours } : {}),
    ...(input.maxPer24h !== undefined ? { maxPer24h: input.maxPer24h } : {}),
    ...(input.maxAmount24h !== undefined ? { maxAmount24h: input.maxAmount24h } : {}),
    ...(input.maxDose !== undefined ? { maxDose: input.maxDose } : {}),
  });
  return {
    ...out,
    note: out.limit
      ? 'This is the person\'s own limit: the phone asks before a dose that goes past it (the person can still record it), and the visit summary reports doses that did. Only doses recorded from now on are judged against it. The notification when the next dose is OK is a switch on the phone.'
      : 'No limit is set for this medicine now.',
  };
}

/** Set or clear how many the person has. See `Replica.setMedicationSupply`. */
export function setMedicationSupply(
  replica: Replica,
  input: { name: string; clear?: true; count?: number; unit?: string; refillCount?: number | null; reorderAt?: number },
): { medicine: string; left: string | null; note: string } {
  if (input.clear) {
    if (input.count !== undefined || input.unit !== undefined || input.refillCount !== undefined || input.reorderAt !== undefined) {
      throw new Error('Give clear: true on its own, or the supply to set.');
    }
  } else if (input.count === undefined) {
    throw new Error('Give count (how many they have now), or clear: true.');
  }
  if (input.count !== undefined && !(Number.isFinite(input.count) && input.count >= 0)) throw new Error('count must be a number of zero or more.');
  if (input.unit !== undefined && !SUPPLY_UNITS.includes(input.unit)) {
    throw new Error(`unit must be one of: ${SUPPLY_UNITS.join(', ')}.`);
  }
  if (input.refillCount != null && !(input.refillCount > 0)) throw new Error('refillCount must be greater than 0.');
  if (input.reorderAt !== undefined && !(Number.isInteger(input.reorderAt) && input.reorderAt >= 1)) {
    throw new Error('reorderAt must be a whole number of 1 or more.');
  }
  refuseHeldBackMedicines(replica);
  const out = replica.setMedicationSupply(input.name, input.clear ? null : {
    count: input.count!,
    ...(input.unit !== undefined ? { unit: input.unit } : {}),
    ...(input.refillCount !== undefined ? { refillCount: input.refillCount } : {}),
    ...(input.reorderAt !== undefined ? { reorderAt: input.reorderAt } : {}),
  });
  return {
    ...out,
    note: out.left
      ? 'Counted from now: what is left is this count less the doses recorded from here on, so deleting or editing a dose puts it back. Doses from a scheduled task spend that task\'s own supply instead.'
      : 'No supply is tracked for this medicine now.',
  };
}

/** Rename a medicine everywhere, or combine it into another. See `Replica.renameMedication`. */
export function renameMedication(
  replica: Replica,
  from: string,
  to: string,
  fill?: { amount?: number; unit?: string },
): { from: string; to: string; doses: number } {
  const hasAmount = fill?.amount !== undefined;
  const hasUnit = !!fill?.unit?.trim();
  if (hasAmount !== hasUnit) throw new Error('Give fillAmount and fillUnit together ("200" and "mg"), or neither.');
  if (hasAmount && !(Number.isFinite(fill!.amount) && fill!.amount! > 0)) throw new Error('fillAmount must be a number greater than 0.');
  refuseHeldBackMedicines(replica);
  const out = replica.renameMedication(from, to, hasAmount ? { amount: fill!.amount!, unit: fill!.unit!.trim() } : null);
  return { from: out.from, to: to.trim(), doses: out.doses };
}

/** Set or clear what the person says about a symptom as a whole. See `Replica.setSymptomDetail`. */
export function setSymptomDetails(
  replica: Replica,
  input: { name: string; startedOn?: string | null; seeDoctorBy?: string | null; resolvedOn?: string | null; note?: string | null }
): { name: string; details: ReturnType<Replica['setSymptomDetail']> } {
  const { name, ...patch } = input;
  if (patch.startedOn === undefined && patch.seeDoctorBy === undefined && patch.resolvedOn === undefined && patch.note === undefined) {
    throw new Error('Give at least one of startedOn, seeDoctorBy, resolvedOn or note (null clears one).');
  }
  refuseHeldBackSetting(replica, 'the symptom details', 'on the symptom\'s page in the app');
  const details = replica.setSymptomDetail(name, patch);
  // The log's own spelling when there is a record, the typed name once every field is cleared.
  return { name: details?.name ?? name, details };
}

/** Correct a mood context tag everywhere it was logged. */
export function renameMoodTag(replica: Replica, from: string, to: string): { from: string; to: string; checkIns: number } {
  return { from, to: to.trim(), checkIns: replica.renameMoodTag(from, to) };
}
