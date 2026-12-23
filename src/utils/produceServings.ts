import type { FoodLogEntry } from '../types';
import { estimatePartWeights, estimateWholeGrams } from './foodLog';
import { isNutrientOnlyEntry } from './nutrientLog';

/**
 * How many servings of vegetables and fruit a day of food log entries holds.
 *
 * **Derived at read time and never stored.** A name in a lexicon decides what
 * counts, so fixing the lexicon fixes every past day too, which is right for a
 * classification and wrong for a nutrient figure (those are snapshotted at log
 * time, see `FoodLogEntry.nutrition`). Nothing is written and nothing leaves the
 * device.
 *
 * **The unit is a weight, not a cup.** One serving is 80 g, the "5 a day" portion
 * (WHO's 400 g a day over five). Entries already carry `grams`, and a volume
 * would need a density per food. The two special cases are the NHS's own:
 * dried fruit counts at 30 g a serving (the same fruit with the water taken out),
 * and beans and pulses count as a vegetable but never for more than one serving a
 * day, however much is eaten.
 *
 * **What does not count is named, not an oversight.** White potato (a starch, so
 * the "5 a day" rule leaves it out; sweet potato counts), juice, jam, sauce and
 * chips (processed), and herbs, garlic and ginger (seasoning). An onion is not on
 * that list: it counts by what it weighs, so a handful in a stew is a fraction of
 * a serving rather than a refusal.
 *
 * **A food not named as produce counts as none, and that is the main limit.**
 * "Chicken" is silently zero, though a plate can hold anything. The one thing
 * that widens what a name can say is the database category an entry kept when
 * it logged a food from the food database (`FoodNutrition.foodCategory`, read
 * from `entry.sourcePanel`). It covers only that case: an entry linked to a
 * catalog row, or typed by hand, has no category and goes by its name. What the reader
 * *can* say is when it knows it is missing something, which is `unmeasured`: a
 * produce food with no weight, a mixed dish ("salad", "stir fry") with no recipe
 * behind it, a recipe whose ingredients could not be weighed. A caller shows that
 * count beside the figure so a low number reads as "could not tell" rather than
 * "ate little". A described meal is read part by part off its own breakdown, so
 * one can be both: the broccoli it weighed is counted, and the side salad beside
 * it still makes the entry unmeasured. The same posture `nutritionStats.ts` takes on a day nobody
 * logged.
 *
 * **Counts, never a score.** `nutritionStats.ts` states why. Nothing here
 * judges a day against a target. The one exception is the Food log's bar
 * toward the fixed 5 a day (`dailyProduceProgress`): neutral accent, no status
 * colour, nothing that changes when it fills.
 *
 * Store-free and node-testable. The recipe half (which needs the catalog and the
 * recipe walk) is `recipeProduce.ts`, so this file reaches no store.
 */

/** One 5-a-day portion, in grams. */
export const PORTION_GRAMS = 80;
/** Dried fruit has the water taken out, so the same serving weighs less. */
export const DRIED_PORTION_GRAMS = 30;
/** Beans and pulses count once a day, however many are eaten. */
export const LEGUME_DAILY_CAP = 1;

export type ProduceKind = 'vegetable' | 'fruit' | 'dried' | 'legume';

/** Grams eaten of each kind, before any serving size or cap is applied. */
export type ProduceGrams = Record<ProduceKind, number>;

export function emptyProduceGrams(): ProduceGrams {
  return { vegetable: 0, fruit: 0, dried: 0, legume: 0 };
}

export interface ProduceServings {
  vegetable: number;
  fruit: number;
}

/** What one day came to, and how much of it the reader could not weigh. */
export interface DayProduce extends ProduceServings {
  /** Entries that named produce, or a dish that holds some, and could not be weighed, or not all of it. */
  unmeasured: number;
}

/**
 * Lowercase word stems. Plurals are folded by `stem`, and the lists below go
 * through it too, so "tomatoes" and "tomato" are one entry whichever is written.
 */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('oes')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
  return word;
}

export function stems(words: string): Set<string> {
  return new Set(words.split(/\s+/).filter(Boolean).map(stem));
}

export function tokensOf(name: string): string[] {
  return name.toLowerCase().replace(/[^a-z]+/g, ' ').split(' ').filter(Boolean).map(stem);
}

/** A processed form of produce, which the 5-a-day rule leaves out. */
const PROCESSED = stems(
  'juice jam jelly jelli sauce paste ketchup chip fry crisp candy cake pie bread muffin cookie '
  + 'syrup oil powder flavored flavoured soda cordial puree preserve marmalade gummy snack leather '
  + 'bar cereal yogurt yoghurt',
);

/** Names that stand for a dish with produce somewhere in it, in an amount the name does not say. */
const MIXED = stems(
  'salad soup stew stir curry smoothie bowl wrap sandwich burrito taco pizza pasta casserole '
  + 'chili chilli stirfry ratatouille slaw coleslaw',
);

/** Seasoning: counted nowhere, by the user's rule, whatever the weight. */
const SEASONING = stems(
  'garlic ginger basil parsley cilantro coriander mint chive dill thyme rosemary oregano sage '
  + 'tarragon herb',
);

const DRIED_MARKERS = stems('dried dehydrated raisin prune sultana medjool');

export const LEGUMES = stems('lentil chickpea garbanzo edamame');

/** A bean that is a vegetable, or is not food at all, rather than a pulse. */
export const NON_PULSE_BEAN = stems('green string runner french snap jelly coffee vanilla cocoa');

export const VEGETABLES = stems(
  'broccoli carrot spinach kale lettuce cabbage cauliflower zucchini courgette cucumber tomato '
  + 'celery asparagus mushroom eggplant aubergine beet beetroot radish turnip squash pumpkin '
  + 'corn pea parsnip leek fennel artichoke arugula rocket chard bok choy sprout kohlrabi okra '
  + 'watercress collard onion scallion shallot yam rutabaga swede jicama cress endive radicchio '
  + 'veg veggie vegetable jalapeno poblano serrano',
);

export const FRUITS = stems(
  'apple banana orange grape strawberry blueberry raspberry blackberry berry pear peach plum '
  + 'nectarine apricot cherry mango pineapple melon watermelon cantaloupe kiwi grapefruit '
  + 'tangerine clementine mandarin pomegranate fig papaya guava avocado cranberry persimmon '
  + 'lychee fruit',
);

/**
 * What a name is, for counting.
 *
 * Null is "not produce, or not a kind this counts", and `'mixed'` is "a dish
 * whose produce this cannot weigh from the name". Order matters and is the whole
 * rule: a processed form beats the produce word in it ("tomato sauce"), and a
 * dish word beats the produce word too ("vegetable soup") because the split
 * between its parts is not in the name.
 *
 * `category` is the food database's own category, when the entry kept one
 * (`FoodNutrition.foodCategory`). It is a **fallback for a name the lexicon does
 * not know** ("Pomelo, raw"), never an override: the exclusions above and the
 * potato rule below run first, so a "Vegetables and Vegetable Products" potato
 * or a juice filed under "Fruits and Fruit Juices" is still not counted.
 */
export function produceKindOf(name: string, category?: string | null): ProduceKind | 'mixed' | null {
  const tokens = tokensOf(name);
  if (tokens.length === 0) return null;
  const has = (set: Set<string>) => tokens.some(token => set.has(token));

  // "Stir fry" is a dish; its "fry" must not read as the processed "fries".
  if (tokens.includes('stir')) return 'mixed';
  if (has(PROCESSED)) return null;
  if (has(MIXED)) return 'mixed';
  if (has(SEASONING)) return null;
  if (tokens.includes('potato') && !tokens.includes('sweet')) return null;

  return kindFromName(tokens, has) ?? kindFromCategory(tokens, category);
}

function kindFromName(tokens: string[], has: (set: Set<string>) => boolean): ProduceKind | null {
  const hasFruit = has(FRUITS);
  if (has(DRIED_MARKERS) && (hasFruit || tokens.some(t => t === 'raisin' || t === 'prune' || t === 'sultana' || t === 'date'))) {
    return 'dried';
  }

  if (tokens.includes('potato')) return 'vegetable';
  if (tokens.includes('bean') && !has(NON_PULSE_BEAN)) return 'legume';
  if (has(LEGUMES)) return 'legume';
  if (tokens.includes('split') && tokens.includes('pea')) return 'legume';

  // Bare "pepper" is the spice; a bell or chile pepper is the vegetable.
  if (tokens.includes('pepper') && !tokens.some(t => ['bell', 'sweet', 'jalapeno', 'poblano', 'serrano', 'chile', 'chili'].includes(t))) {
    return null;
  }

  if (has(VEGETABLES) || tokens.includes('pepper') || tokens.includes('bean')) return 'vegetable';
  if (hasFruit) return 'fruit';
  return null;
}

/** FoodData Central's own groupings, matched whole so "Fruit juices" does not read as a fruit. */
function kindFromCategory(tokens: string[], category: string | null | undefined): ProduceKind | null {
  if (!category) return null;
  const text = category.toLowerCase();
  if (text.includes('legume')) return 'legume';
  if (text.includes('vegetable')) return 'vegetable';
  if (text.includes('fruit')) {
    // A dried fruit's category is the same as the fresh one's, so only its name says.
    return tokens.some(t => DRIED_MARKERS.has(t)) ? 'dried' : 'fruit';
  }
  return null;
}

/** Adds one entry's grams into a running total. Beans are a vegetable only at the day's end. */
export function addProduceGrams(into: ProduceGrams, from: Partial<ProduceGrams>): void {
  into.vegetable += from.vegetable ?? 0;
  into.fruit += from.fruit ?? 0;
  into.dried += from.dried ?? 0;
  into.legume += from.legume ?? 0;
}

/**
 * Servings from a day's summed grams, with the dried-fruit serving and the daily
 * bean cap applied. The cap is on the day, not the entry, which is why grams are
 * summed first and only then turned into servings.
 */
export function servingsFromGrams(grams: ProduceGrams): ProduceServings {
  const beans = Math.min(LEGUME_DAILY_CAP, grams.legume / PORTION_GRAMS);
  return {
    vegetable: grams.vegetable / PORTION_GRAMS + beans,
    fruit: grams.fruit / PORTION_GRAMS + grams.dried / DRIED_PORTION_GRAMS,
  };
}

/**
 * A recipe entry's grams of each kind, or null when they could not be worked out.
 * Supplied by the caller (`recipeProduce.ts`) because it needs the catalog.
 */
export type RecipeProduceResolver = (entry: FoodLogEntry) => ProduceGrams | null;

/** What one entry puts toward produce, and whether that is all of it. */
interface EntryProduce {
  grams: ProduceGrams;
  /** False when it holds produce (or a dish that might) the reader could not weigh. */
  complete: boolean;
}

/**
 * What one entry puts toward produce, or null when it is not produce at all.
 * The one rule `dayProduce` and
 * `produceContributions` both read, so the list behind a total cannot disagree
 * with the total.
 */
function entryProduce(
  entry: FoodLogEntry,
  recipeGrams?: RecipeProduceResolver,
): EntryProduce | null {
  if (isNutrientOnlyEntry(entry)) return null;

  if (entry.recipeId !== null) {
    const grams = recipeGrams ? recipeGrams(entry) : null;
    return { grams: grams ?? emptyProduceGrams(), complete: grams !== null };
  }

  // A described meal's name is one line for several foods ("Chicken, rice and
  // broccoli"), which would count the whole plate as broccoli or nothing. Its
  // breakdown names each part, so the parts are what is read when there is one.
  const parts = estimatePartWeights(entry);
  if (parts) return partsProduce(parts.map(part => ({ kind: produceKindOf(part.label), grams: part.grams })));

  // An estimate keeps its weight in its words ("150 g steamed broccoli").
  const weight = entry.grams ?? (entry.nutrition.source === 'estimated' ? estimateWholeGrams(entry.nutrition) : null);
  return partsProduce([{ kind: produceKindOf(entry.label, entry.sourcePanel?.foodCategory), grams: weight }]);
}

function partsProduce(
  parts: readonly { kind: ProduceKind | 'mixed' | null; grams: number | null }[],
): EntryProduce | null {
  const produce = parts.filter(part => part.kind !== null);
  if (produce.length === 0) return null;
  const grams = emptyProduceGrams();
  let complete = true;
  for (const { kind, grams: weight } of produce) {
    if (kind === null || kind === 'mixed' || weight === null || weight <= 0) complete = false;
    else grams[kind] += weight;
  }
  return { grams, complete };
}

/**
 * Servings of vegetables and fruit in one day's entries.
 *
 * Nutrient-only entries (water, a logged sodium figure) are skipped, since they
 * are not food. A recipe entry is answered by `recipeGrams`, and one the
 * resolver cannot answer is `unmeasured` rather than counted as none.
 */
export function dayProduce(
  entries: readonly FoodLogEntry[],
  recipeGrams?: RecipeProduceResolver,
): DayProduce {
  const grams = emptyProduceGrams();
  let unmeasured = 0;

  for (const entry of entries) {
    const result = entryProduce(entry, recipeGrams);
    if (result === null) continue;
    if (!result.complete) unmeasured += 1;
    addProduceGrams(grams, result.grams);
  }

  return { ...servingsFromGrams(grams), unmeasured };
}

/** One entry's share of a day's produce servings. */
export interface ProduceContribution {
  entry: FoodLogEntry;
  /** Servings toward the vegetable figure, with the daily bean cap already applied. */
  vegetable: number;
  /** Servings toward the fruit figure. */
  fruit: number;
  /** Set when some of the entry's produce could not be weighed, so it may hold more than this. */
  partly: boolean;
}

export interface ProduceContributions {
  /** Entries that counted toward either figure, largest first. */
  counted: ProduceContribution[];
  /** Entries left out because nothing in them could be weighed, in log order. */
  unmeasured: FoodLogEntry[];
}

/**
 * The entries behind both of `dayProduce`'s figures. Beans count toward
 * vegetables once a day in total, so when the day's beans exceed that cap each
 * bean entry is scaled down by the same factor and the rows still add up to the
 * figures. The entries `dayProduce` calls unmeasured are the ones listed apart plus
 * the ones counted `partly`, so a low figure can be traced to what was left out.
 */
export function produceContributions(
  entries: readonly FoodLogEntry[],
  recipeGrams?: RecipeProduceResolver,
): ProduceContributions {
  const measured: Array<{ entry: FoodLogEntry } & EntryProduce> = [];
  const unmeasured: FoodLogEntry[] = [];
  let legumeServings = 0;

  for (const entry of entries) {
    const result = entryProduce(entry, recipeGrams);
    if (result === null) continue;
    if (!result.complete && Object.values(result.grams).every(g => g === 0)) {
      unmeasured.push(entry);
      continue;
    }
    measured.push({ entry, ...result });
    legumeServings += result.grams.legume / PORTION_GRAMS;
  }

  const beanScale = legumeServings > LEGUME_DAILY_CAP ? LEGUME_DAILY_CAP / legumeServings : 1;
  const counted: ProduceContribution[] = [];
  for (const { entry, grams, complete } of measured) {
    const vegetable = grams.vegetable / PORTION_GRAMS + (grams.legume / PORTION_GRAMS) * beanScale;
    const fruit = grams.fruit / PORTION_GRAMS + grams.dried / DRIED_PORTION_GRAMS;
    if (vegetable + fruit > 0) counted.push({ entry, vegetable, fruit, partly: !complete });
  }
  counted.sort((x, y) => y.vegetable + y.fruit - (x.vegetable + x.fruit));
  return { counted, unmeasured };
}

/** Rounds to the nearest half, which is as fine as a name-based estimate can honestly claim. */
export function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/** The "5 a day" figure: vegetable and fruit servings together. */
export const DAILY_PRODUCE_SERVINGS = 5;

/** How far a day's vegetable and fruit servings are toward 5 a day, 0..1. */
export function dailyProduceProgress(vegetable: number, fruit: number): number {
  return Math.min(1, Math.max(0, (vegetable + fruit) / DAILY_PRODUCE_SERVINGS));
}

/** "2.5", "1", "0": a half-serving figure without a trailing ".0". */
export function formatServings(value: number): string {
  const rounded = roundToHalf(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
