import { format } from 'date-fns/format';
import type { GroceryItem, GroceryListEntry, GroceryRecipeSource, ItemProduct, ItemSubLink, MealPlanEntry, Recipe } from '../types';
import { isKeyInRange } from './mealPlan';
import { dayKeyToDate } from './dateUtils';
import { setHours } from 'date-fns/setHours';
import { isStapleOnHand, onHandNameKeys, probablyHaveReason } from './grocerySuggest';
import { resolvePluralKey } from './groceryPlural';
import { aliasIndex } from './itemAliases';
import { describeSubstitutesOnHand, substitutesOnHand } from './itemSubs';
import { coveringVariety, describeFamilyOnHand, familyOnHand, varietyIndex } from './itemVarieties';
import {
  choiceGroupKey,
  flattenRecipeIngredients,
  reachableRecipeIds,
  type ChoiceResolution,
  entryResolution,
  optionalCounts,
} from './recipeComponents';
import { NO_STANDING_SWAPS, standingSwapMap, type StandingSwapMap } from './standingSwaps';
import {
  formatQuantityAmount,
  inflectUnit,
  isWholeAmount,
  parseQuantity,
  rationalToNumber,
  unitKey,
  MERGE_SEPARATOR,
} from './quantity';
import { normalizeScale, scaleQuantity } from './recipeScale';
import { panOilShare } from './panOil';
import { componentShares } from './componentShares';

/**
 * Everything decidable about turning a week plan into a grocery add, kept
 * store-free and node-testable — same discipline mealPlan.ts, recipeUtils.ts
 * and groceryParse.ts follow.
 *
 * This is deliberately not arithmetic on real-world quantities. `quantity` is
 * free text everywhere else in this app (RecipeIngredient, GroceryItem), and
 * nothing does arithmetic on it — this module doesn't either, beyond the one
 * narrow, provably-safe case mergeQuantities describes. It cannot convert
 * between units, understand "a bunch" or "a knob", or know that 3 cloves is a
 * fraction of one bulb.
 *
 * Three modules elsewhere *do* do arithmetic on a quantity, and none of them
 * weakens the above, because each is reached only on an explicit request and
 * each refuses rather than guesses when it can't read a line: recipeScale
 * multiplies through a factor the user picked (a halved recipe, a doubled
 * Sunday), unitConvert converts for display through a setting, and
 * groceryPrice divides to compare two stores' prices per unit — and that last
 * one refuses the whole set unless every quantity in it can be measured.
 *
 * All of them, this module included, now *read* a quantity the same way
 * (`quantity.ts`). That's a shared parse, not a shared licence: what each is
 * allowed to do with the result is still its own rule, written where it lives.
 */

/** One recipe's ingredient, as it landed on one planned meal. */
export interface PlannedIngredient {
  name: string;
  nameKey: string;
  quantity: string;
  aisle: string | null;
  /** "Tue ragù" — abbreviated weekday plus dish, the row's expandable source. */
  source: string;
  /**
   * The recipe this ingredient came from, carried through to attribute a
   * resulting GroceryItem. Optional so a hand-built fixture in a test doesn't
   * need one; both collectPlannedIngredients and plannedIngredientsForRecipe
   * always set it in real use.
   */
  recipeId?: string;
  recipeTitle?: string;
  /**
   * The either/or slot this line is one option of, as a `choiceGroupKey`, when
   * the shopper chose to decide at the shelf rather than at add time (see
   * ChoiceResolution.undecided). Null — the common case — means the line is the
   * only option that came through, either because it was never a choice or
   * because one was already picked.
   *
   * It travels as far as `GroceryItem.choiceGroup`, where it becomes an opaque
   * id and the list takes over: ticking one option at the shop takes the others
   * off. So the *label* is deliberately not carried past here — a grocery list
   * renders no heading for a group, and `GroceryItem.choiceGroup` says why.
   */
  choiceGroup?: string | null;
  /**
   * The recipe's own name for this line when a standing swap rewrote it — see
   * standingSwaps.ts. Carried this far, and no further than
   * `ClassifiedIngredient`, because it's something a row *says*, never
   * something it's filed by: the row is the substitute now, in every other
   * respect.
   */
  swappedFrom?: string | null;
  /**
   * The line names an "either one" pair this meal has not answered
   * (`MealPlanEntry.itemPicks`). Carried for nutrition only: shopping still reads
   * the line as the recipe wrote it.
   */
  undecidedItem?: true;
  /**
   * `RecipeIngredient.optional`, carried through. Absent (the common case)
   * means the line is needed; present and `true` means it's a garnish or
   * serving suggestion. Same write-only-when-true convention as `noSwap` —
   * this is a derived, in-memory row, not a stored one, but keeping the
   * convention is what lets classifyPlanned's own literal test fixtures stay
   * untouched by a field most of them have nothing to say about.
   */
  optional?: boolean;
  /**
   * `RecipeIngredient.excludeFromNutrition`, carried through so `weekNutrition`
   * (recipeNutrition.ts) can skip it the same way a single recipe's own
   * reading does. Same write-only-when-true convention as `optional` above,
   * for the same reason.
   */
  excludeFromNutrition?: boolean;
  /**
   * The fraction of the written amount that counts toward nutrition, carried
   * through from `panOilShare` so `weekNutrition` applies the same reduction a
   * single recipe's own reading does. Written only when it is below 1.
   */
  nutritionShare?: number;
  /**
   * `RecipeIngredient.prep`, carried through so `weekNutrition` weighs a line
   * exactly as the recipe's own reading does: "drained" picks the drained row
   * of a can's portion table, and "chopped" the chopped cup. Written only when
   * the line has one.
   */
  prep?: string;
  /**
   * The fraction of a used recipe's batch this meal eats (`componentShares`),
   * so the week counts "1 tbsp" of a seasoning rather than the whole jar, as
   * the recipe page does. Written only when it is not 1.
   */
  componentShare?: number;
  /**
   * The line as the recipe wrote it and the entry's scale, present only when
   * that scale isn't 1 (at 1, `quantity` already is the line as written).
   *
   * `quantity` is shopping notation, which is right for a list and lossy for
   * arithmetic: a "14 oz can" can't be written at 1.5x so it stays one can, and
   * "1 lb 2 oz" isn't scaled at all. `estimateWeekCost` and `weekNutrition`
   * measure this and multiply by `factor` instead, the order a single recipe's
   * cost and nutrition already use (#2918). Written only when scaled so the
   * common row stays the shape every literal fixture of it already is, the
   * same convention as `optional`.
   */
  unscaled?: { quantity: string; factor: number };
}

/**
 * Flattens a week's entries into one row per (recipe ingredient, entry) pair.
 *
 * Only entries with a *resolvable* recipe contribute — a free-text meal
 * ("leftovers") has no ingredient list, and a recipeId that no longer
 * resolves is resolve-or-shrug like every other cross-row pointer in this
 * app (same as titleForEntry falling back to the captured title). Neither is
 * an error; both are just meals with nothing here to add.
 *
 * `range` re-filters `entries` by date rather than trusting the caller to
 * have passed exactly the right window — useMealPlanStore's `entries` is
 * range-scoped already, but this stays correct even fed a wider set.
 *
 * A composed recipe contributes its components' ingredients too
 * (flattenRecipeIngredients), and each line is attributed to the recipe it is
 * actually written on: "Tue mash" rather than "Tue steak dinner" for a line
 * that lives on the mash. Same weekday-plus-dish format either way, and it's
 * what keeps two components that both call for butter from collapsing into one
 * indistinguishable pair of sources on the row's breakdown.
 *
 * An entry already marked cooked (`cookedAt` set) is skipped — that meal has
 * already been made, so its ingredients were either already bought or are
 * moot, and suggesting them again reads as the app not knowing what already
 * happened.
 */
export function collectPlannedIngredients(
  entries: readonly MealPlanEntry[],
  recipesById: ReadonlyMap<string, Recipe>,
  range: { startKey: string; endKey: string },
  /** The user's standing swaps — see flattenRecipeIngredients. */
  swaps: StandingSwapMap = NO_STANDING_SWAPS,
  /**
   * Ingredient nameKeys already on hand, live and never persisted — see
   * ChoiceResolution.onHand. Empty by default, which is every entry that
   * never answered resolving to its first-listed option exactly as before.
   */
  onHand: ReadonlySet<string> = new Set(),
  /**
   * Keep the lines marked as never shopped for. Only `weekNutrition` asks:
   * salt marked "not on the shopping list" is still in the food, and left out
   * the week counted no sodium for a dish whose own page did.
   */
  options: { includeNotShopped?: boolean } = {},
): PlannedIngredient[] {
  const out: PlannedIngredient[] = [];
  for (const entry of entries) {
    if (!isKeyInRange(entry.date, range.startKey, range.endKey)) continue;
    if (!entry.recipeId) continue;
    if (entry.cookedAt) continue;
    const recipe = recipesById.get(entry.recipeId);
    if (!recipe) continue;
    const weekday = format(dayKeyToDate(entry.date), 'EEE');
    // The entry's own scale, so a Sunday cooked double shops for double — and
    // one factor covers the whole tree, components included, because it's
    // applied to every flattened line rather than to the root's own.
    const scale = normalizeScale(entry.recipeScale);
    // The entry's own picks, so a week holding steak-with-mash on Tuesday and
    // steak-with-roast on Friday shops for one side each night rather than both
    // twice. An entry that never answered resolves to the defaults.
    const resolution = entryResolution(entry, { onHand });
    const shares = componentShares(recipe, recipesById, resolution);
    for (const flat of flattenRecipeIngredients(recipe, recipesById, resolution, swaps)) {
      // A staple you'd already have (RecipeIngredient.excludeFromShoppingList,
      // water at a stated amount most often) never becomes a shopping-list
      // add — it stays on the recipe, this just skips it here.
      if (flat.ingredient.excludeFromShoppingList && !options.includeNotShopped) continue;
      out.push({
        name: flat.ingredient.name,
        nameKey: flat.ingredient.nameKey,
        // Swapped first, then scaled: the swap's own ratio converts the line
        // the recipe wrote, so multiplying before it would hand the ratio an
        // amount the recipe never named.
        quantity: scaleQuantity(flat.ingredient.quantity, scale).text,
        aisle: flat.ingredient.aisle,
        source: `${weekday} ${flat.recipe.name}`,
        recipeId: flat.recipe.id,
        recipeTitle: flat.recipe.name,
        swappedFrom: flat.swappedFrom ?? null,
        ...(flat.either?.undecided ? { undecidedItem: true as const } : {}),
        // A picked optional line is an ordinary line for this meal (optionalCounts).
        ...(optionalCounts(flat.ingredient, resolution) ? {} : { optional: true }),
        ...(flat.ingredient.excludeFromNutrition ? { excludeFromNutrition: true } : {}),
        ...(panOilShare(flat.ingredient, flat.recipe.steps ?? []) < 1
          ? { nutritionShare: panOilShare(flat.ingredient, flat.recipe.steps ?? []) }
          : {}),
        ...(scale !== 1 ? { unscaled: { quantity: flat.ingredient.quantity, factor: scale } } : {}),
        ...(flat.ingredient.prep ? { prep: flat.ingredient.prep } : {}),
        ...((shares.get(flat.recipe.id) ?? 1) !== 1 ? { componentShare: shares.get(flat.recipe.id) } : {}),
      });
    }
  }
  return out;
}

/**
 * Whether any of `entries` inside `range` would give
 * `collectPlannedIngredients` something to work with — one uncooked meal that
 * still resolves to a recipe.
 *
 * The gate every "add these ingredients" affordance is shown behind: the
 * week's own pill, the cart button on a day header, and the one on a night row
 * in the week lens. It exists so none of them can disagree with the sheet they
 * open — the same three rules
 * collectPlannedIngredients skips a row on, read without flattening a single
 * recipe, since lighting up a button must not cost a walk of every planned
 * recipe's component tree.
 *
 * A meal already marked cooked is the rule worth naming: its ingredients were
 * either bought or are moot, so a day whose meals are all cooked offers
 * nothing, rather than offering a sheet that opens on "Nothing to add".
 */
export function hasShoppableMeals(
  entries: readonly MealPlanEntry[],
  recipesById: ReadonlyMap<string, Recipe>,
  range: { startKey: string; endKey: string },
): boolean {
  return entries.some(
    e =>
      isKeyInRange(e.date, range.startKey, range.endKey) &&
      !!e.recipeId &&
      !e.cookedAt &&
      recipesById.has(e.recipeId)
  );
}

/**
 * One recipe's ingredients, standing alone rather than flattened out of a
 * week — the source a single-recipe "Add ingredients to list" needs to run
 * through the same classifyPlanned pantry-awareness AddMealsToListSheet gets,
 * instead of the blind addFromPlan RecipeDetailScreen used before.
 *
 * `recipesById` is what lets a composed recipe bring its components' lines
 * along; without it (a caller that genuinely only has the one row, and the
 * older tests) the recipe stands for itself, which is exactly what an
 * uncomposed one does anyway.
 *
 * `resolution` carries the choices when there are any to carry — a meal being
 * shopped for one night passes that entry's picks, while the recipe's own "Add
 * ingredients to list" passes the picks made in the sheet, starting from the
 * defaults.
 */
export function plannedIngredientsForRecipe(
  recipe: Recipe,
  recipesById: ReadonlyMap<string, Recipe> = new Map([[recipe.id, recipe]]),
  resolution?: ChoiceResolution,
  scale = 1,
  /** The user's standing swaps — see flattenRecipeIngredients. */
  swaps: StandingSwapMap = NO_STANDING_SWAPS,
): PlannedIngredient[] {
  const factor = normalizeScale(scale);
  const undecided = new Set(resolution?.undecided ?? []);
  const rows: PlannedIngredient[] = flattenRecipeIngredients(recipe, recipesById, resolution, swaps)
    // Same skip collectPlannedIngredients makes, for the same reason — see its
    // own comment.
    .filter(flat => !flat.ingredient.excludeFromShoppingList)
    .map(flat => ({
      name: flat.ingredient.name,
      nameKey: flat.ingredient.nameKey,
      quantity: [
        // Scaled before the join, never after: prep and purpose are prose and
        // there is no amount in them to multiply.
        scaleQuantity(flat.ingredient.quantity, factor).text,
        flat.ingredient.prep,
        flat.ingredient.purpose ? `for ${flat.ingredient.purpose}` : null,
      ].filter(Boolean).join(', '),
      aisle: flat.ingredient.aisle,
      // The recipe the line is written on, so a row merged from a parent and one
      // of its parts says which parts want it — see ClassifiedIngredient.sources.
      source: flat.recipe.name,
      recipeId: flat.recipe.id,
      recipeTitle: flat.recipe.name,
      choiceGroup: groupKeyIfUndecided(flat.recipe.id, flat.ingredient.choiceGroup, undecided),
      swappedFrom: flat.swappedFrom ?? null,
      ...(flat.either?.undecided ? { undecidedItem: true as const } : {}),
      ...(optionalCounts(flat.ingredient, resolution) ? {} : { optional: true }),
    }));
  // A group left open with only one option still coming through (this meal
  // replaced the other) is no choice: sent as one, it reached the list as half
  // an either/or with nothing to say what it was an alternative to.
  const members = new Map<string, number>();
  for (const row of rows) if (row.choiceGroup) members.set(row.choiceGroup, (members.get(row.choiceGroup) ?? 0) + 1);
  return rows.map(row => (row.choiceGroup && members.get(row.choiceGroup) === 1 ? { ...row, choiceGroup: null } : row));
}

/**
 * The key an option carries onto the list, or null. Only a group the caller
 * actually left open gets one — a group already answered contributes its one
 * winner, which is an ordinary row and must not arrive on the list looking like
 * half a choice.
 */
function groupKeyIfUndecided(
  recipeId: string,
  label: string | null,
  undecided: ReadonlySet<string>,
): string | null {
  if (!label) return null;
  const key = choiceGroupKey(recipeId, label);
  return undecided.has(key) ? key : null;
}

/**
 * "2 lb" → `{ amount: 2, unit: 'lb' }`. Null for anything that isn't a bare
 * amount and unit word.
 *
 * The *shape* is as strict as it ever was — "2 14 oz cans" and "1 cup, packed"
 * still don't parse and still get listed rather than summed, which is what
 * `isWholeAmount` says. What it no longer does is read the string itself: the
 * amount notations, the units and the container shapes are `quantity.ts`'s, so
 * this is the rule mergeQuantities applies rather than a fifth parser.
 *
 * **Fractions and mixed numbers parse here**, where they used to be refused.
 * The original reasoning was that summing them means adding fractions with
 * possibly different denominators, and that this module had no business doing
 * that kind of quiet-but-fragile arithmetic. Recipe scaling changed the
 * arithmetic, not the caution: exact rationals are `quantity.ts`'s, and they're
 * what make "1/2 cup" + "1/4 cup" come out as "3/4 cup" rather than "0.75 cup"
 * or a float artefact.
 *
 * Refusing them stopped being tenable anyway the moment a scaled recipe could
 * *produce* one: halving a shopping list would have turned every merged row
 * into mergeQuantities' rule-5 list ("1 1/2 cups · 2 cups"), so the feature
 * would have quietly degraded the thing it was meant to help with.
 */
export function parseQuantityAmount(q: string): { amount: number; unit: string } | null {
  const parsed = parseQuantity(q);
  if (!isWholeAmount(parsed)) return null;
  return { amount: rationalToNumber(parsed.amount), unit: (parsed.unitWritten ?? '').toLowerCase() };
}

/**
 * Combines several sources' quantities for the same ingredient into one
 * display string — by *listing*, not by summing, because `quantity` is free
 * text and nothing does arithmetic on it elsewhere in this app either.
 *
 * Precisely, in order:
 * 1. drop blanks;
 * 2. none left → `''`;
 * 3. one left → return it verbatim;
 * 4. **every** remaining one parses (see parseQuantityAmount) with the
 *    **same** unit (empty unit counts as one) → sum the amounts and
 *    re-render ("1 lb" + "2 lb" → "3 lb");
 * 5. otherwise → `MERGE_SEPARATOR`-joined, verbatim.
 *
 * Rule 4 handles the actual common case — two recipes each wanting 2 onions —
 * and cannot be wrong, because it never crosses units. Rule 5 refuses
 * visibly rather than guess: "2 · 1 bunch · 3" is honest, "6 onions" the
 * moment one source said "a bunch" would be a lie.
 */
export function mergeQuantities(quantities: readonly string[]): string {
  const present = quantities.map(q => q.trim()).filter(Boolean);
  if (present.length === 0) return '';
  if (present.length === 1) return present[0];

  const parsed = present.map(parseQuantity);
  // Filtered rather than tested in place so the amounts narrow to non-null;
  // every one of them has to qualify, which is what the length check says.
  const whole = parsed.filter(isWholeAmount);
  if (whole.length === parsed.length) {
    const written = whole[0].unitWritten ?? '';
    // Case is only dropped where it carries no meaning: "T" stays a tablespoon.
    const unit = written === 'T' ? written : written.toLowerCase();
    // Compared as unit *identities*, so "cup" and "cups" are the same unit and
    // still sum. Scaling generates both forms itself — a halved line says
    // "1/2 cup" where the recipe said "2 cups" — so a raw string comparison
    // would list two measurements of the same thing side by side. Still never
    // across genuinely different units: "g" and "grams" collapse, "g" and "kg"
    // do not (see quantity.unitKey).
    const key = unitKey(unit);
    const sameUnit = whole.every(p => unitKey(p.unitWritten ?? '') === key);
    if (sameUnit) {
      const total = whole.reduce((sum, p) => sum + rationalToNumber(p.amount), 0);
      // Rendered the same way a scaled quantity is, so a list built from
      // fractions reads in fractions ("3/4 cup") — except when a source was
      // written in decimals, which is a notation the person chose and gets kept
      // ("1.1 lb" + "2.2 lb" → "3.3 lb", not "3 3/10 lb").
      const anyDecimal = whole.some(p => p.decimal);
      const amountText = formatQuantityAmount(total, anyDecimal);
      // Agreed with the total rather than copied off the first source, which
      // is the other half of comparing by identity: having decided "1/2 cup"
      // and "2 cups" are addable, the answer has to pick a form, and the one
      // that matches the number it's next to is the only defensible pick.
      return unit ? `${amountText} ${inflectUnit(unit, total)}` : amountText;
    }
  }
  return present.join(MERGE_SEPARATOR);
}

/**
 * The quantity chip's actual display text for a grouped row: mergeQuantities'
 * answer, or `×N` (the source count) when every source left quantity blank —
 * "salt" planned three times over has nothing to merge, and an empty pill
 * would read as a bug rather than as "no amount given, three times".
 */
export function describeQuantities(quantities: readonly string[]): string {
  const merged = mergeQuantities(quantities);
  if (merged) return merged;
  return quantities.length > 1 ? `×${quantities.length}` : '';
}

export type PlanCategory = 'needToBuy' | 'alreadyOnList' | 'inCart' | 'probablyHave' | 'staple';

export interface ClassifiedIngredient {
  nameKey: string;
  /** Display name — see classifyPlanned for the precedence. */
  name: string;
  /** A hint for a genuinely new catalog row; ignored for one that already exists. */
  aisle: string | null;
  quantity: string;
  /** Every "Tue ragù"-style source this row came from, for the row's expandable breakdown. */
  sources: string[];
  category: PlanCategory;
  /**
   * Whether a catalog row already exists under this key — i.e. whether the app
   * has ever seen this item before, as opposed to reading it off a recipe for
   * the first time.
   *
   * It only says something useful on a `needToBuy` row, and there it says the
   * one thing that separates "you buy this and you're out" from "this recipe
   * mentions a thing we know nothing about": `needToBuy` deliberately conflates
   * the two (see the table above), and `restockRows` is what splits them.
   */
  known: boolean;
  /**
   * Why this row says what it says. Two producers, and which one wrote it is
   * told by the row's own category:
   *
   * - `probablyHave` — `grocerySuggest.probablyHaveReason`'s "Bought 6
   *   times" and "Last on Jul 12", the pantry opinion that put the row in that category.
   * - `needToBuy` — `itemSubs.describeSubstitutesOnHand`'s "you have
   *   margarine": a substitute the user linked to this item is one the app
   *   thinks is in the cupboard. When no substitute has anything to say, the
   *   item's own variety family answers in the identical sentence ("you have
   *   white onion" on a red onion row — `itemVarieties.describeFamilyOnHand`),
   *   which is one phrasing on purpose: both land in the same subtitle and
   *   mean the same "worth a second look before you go".
   *
   * The second one deliberately **does not move the row**. A `probablyHave`
   * row arrives pre-unticked in both add-to-list sheets, so folding a
   * substitute into that category is how you come home without butter because
   * the app decided margarine counted. The row is offered exactly as before;
   * it just says what else is already there. (A *generic* line covered by a
   * declared variety is the one case that does move — see classifyPlanned —
   * and it moves by becoming the variety's own row, not by a caption.)
   */
  reason: string | null;
  /**
   * `PlannedIngredient.choiceGroup`, carried through — the either/or slot this
   * row is one option of, for a shopper who left the choice for the shelf.
   *
   * Rows sharing one of these are alternatives, so a sheet renders them as a
   * set and `addFromPlan` puts them on the list under one opaque
   * `GroceryItem.choiceGroup`.
   */
  choiceGroup: string | null;
  /**
   * The recipe's own name for this line when a standing swap rewrote it (see
   * standingSwaps.ts) — "oat milk", swapped from "milk".
   *
   * **Its own field rather than a third producer of `reason`.** That one has
   * exactly two, told apart by the row's category, and both answer "why does
   * this row say what it says about your kitchen". This answers a different
   * question — whose words the row's *name* is — and a swapped row can want
   * both at once.
   *
   * The first non-null among the group's contributors: two lines swapped into
   * one item ("milk" and "whole milk" both to oat milk) merge into one row, and
   * naming one origin is what the row has space to say. (`choiceGroup` used to
   * be described as following this rule; it doesn't, since one outright
   * contributor takes the row out of the choice.)
   */
  swappedFrom: string | null;
  /**
   * The single recipe behind this row, when there is one — null once a row
   * has merged ingredients from more than one recipe, since crediting either
   * one over the other would be a guess. See PlannedRow.sourceRecipeId.
   */
  sourceRecipeId: string | null;
  sourceRecipeTitle: string | null;
  /**
   * Each recipe's own amount, once the row merged more than one (which is when
   * the credit above is null). Optional so a hand-built fixture needs none.
   * See GroceryItem.recipeSources.
   */
  recipeSources?: GroceryRecipeSource[];
  /**
   * `PlannedIngredient.optional`, narrowed to *every* contributing line —
   * a row several recipes call for is only skippable by default when none of
   * them actually need it. One recipe treating "basil" as a garnish and
   * another as the point of the dish must still default to bought.
   *
   * Read only by the two add-to-list sheets, to leave a merged row unticked
   * rather than to hide it: it's still listed, still one tap from going on
   * the list, exactly like every other row here.
   */
  optional?: boolean;
}

/**
 * What `classifyPlanned` reads off the catalog as a whole rather than off the
 * lines being classified: each row by key, the set of keys a plural is resolved
 * against, and the declared varieties. None of it depends on the lines, so a
 * caller classifying a whole recipe box builds it once (#2922); rebuilt per
 * recipe, it was most of what counting a box's pantry coverage cost.
 *
 * `items` is the array it was built from, which is how `classifyPlanned`
 * tells a matching index from one built for some other catalog.
 */
export interface PlannedCatalogIndex {
  items: readonly GroceryItem[];
  byKey: ReadonlyMap<string, GroceryItem>;
  /** Another name's key → the item that lists it (`itemAliases.ts`); empty for most catalogs. */
  aliases: ReadonlyMap<string, GroceryItem>;
  keys: ReadonlySet<string>;
  varieties: ReadonlyMap<string, GroceryItem[]>;
}

/** Builds `classifyPlanned`'s catalog lookups once, for classifying many recipes against `items`. */
export function plannedCatalogIndex(items: readonly GroceryItem[]): PlannedCatalogIndex {
  const byKey = new Map<string, GroceryItem>();
  for (const item of items) byKey.set(item.nameKey, item);
  return { items, byKey, aliases: aliasIndex(items), keys: new Set(byKey.keys()), varieties: varietyIndex(items) };
}

/**
 * Groups collectPlannedIngredients' flat list back into one row per catalog
 * key, and sorts each into a section:
 *
 * | Category        | Meaning                                    |
 * |------------------|---------------------------------------------|
 * | needToBuy        | no catalog row, or known but off the list    |
 * | alreadyOnList     | on the list, unchecked                       |
 * | inCart            | on the list *and* checked                    |
 * | staple            | known, off the list, and marked isStaple —   |
 * |                   | on hand until it's marked "Out of it"        |
 * | probablyHave      | known, off the list, and grocerySuggest's    |
 * |                   | pantry guess (or an explicit onHandUntil     |
 * |                   | assertion) says it's probably still around   |
 *
 * `staple` is checked ahead of `probablyHave` — a staple is a standing fact
 * ("I always have salt"), not a guess from recent purchases, and it needs no
 * purchase history to be true. Both are checked only for a row that's known
 * but off the list — never for one already on the list or in the cart
 * (already on the list this week wins, staple or not), and never for a name
 * with no catalog row at all.
 *
 * Display name, among sources sharing a key: the live catalog row's own name
 * wins — that's what the user themselves typed, and addByName already holds
 * the line that the typed name wins over anything else. Failing that, the
 * shortest source name.
 *
 * A line naming a *generic* the user only stocks varieties of ("onion",
 * against a catalog whose white onion declares `varietyOfKey: 'onion'`) is
 * re-filed under the answering variety's own key before any of the above —
 * see the pass below and `itemVarieties.ts`. That's what stops a shortfall
 * task being written over an onion in the drawer.
 */
export function classifyPlanned(
  planned: readonly PlannedIngredient[],
  items: readonly GroceryItem[],
  now: Date,
  /**
   * The substitute links, for the "you have margarine" caption on a row you
   * still need to buy. Empty says nothing, which is what a reader with no use
   * for the caption (a cook's recap) passes.
   */
  itemSubs: readonly ItemSubLink[],
  /**
   * The trolley "already on the list" is about — the one being added to, as
   * `itemId → checked` (`trolleyStateFor` in `groceryLists.ts`).
   *
   * It has to be scoped or the classification is wrong in the direction that
   * silently drops shopping: a row sitting on your list at home would come back
   * as `alreadyOnList` while planning meals for a rental, and the sheet would
   * leave it unticked on the assumption you were already buying it.
   *
   * Null falls back to the row's own `onList`/`checked`, which answer for the
   * home list (see `GroceryItem.onList`) — what every caller meant before
   * separate lists, and what the readers that aren't adding to a list (a cook's
   * recap, a pantry-readiness percentage) still mean.
   */
  inTrolley: ReadonlyMap<string, boolean> | null,
  /**
   * The items' boxes, so a packet frozen or marked "Got it" on its own counts as
   * having it here exactly as it does in the Pantry and in `onHandNameKeys`
   * (a box only ever adds an answer; see `probablyHaveReason`). Without them a
   * row whose one claim is a box fell back to the item's lapsed purchase window
   * and read as needToBuy, so the sheet ticked it and a shortfall task asked for
   * it while the Pantry listed it in the freezer. Required for the reason
   * `probablyHaveReason`'s is: the default let a cook's consumption and the
   * recipe readiness score skip them.
   */
  products: readonly ItemProduct[],
  /**
   * The catalog-wide lookups, for a caller classifying many recipes against one
   * catalog (`countLikelyInPantryByRecipe`). Built from `items` when omitted,
   * which is every other caller, and rebuilt when it was built from a
   * different array, so a stale one costs time rather than a wrong answer.
   */
  catalog: PlannedCatalogIndex = plannedCatalogIndex(items)
): ClassifiedIngredient[] {
  const index = catalog.items === items ? catalog : plannedCatalogIndex(items);
  const { byKey, aliases, keys: catalogKeys, varieties } = index;

  const groups = new Map<string, PlannedIngredient[]>();
  for (const p of planned) {
    const key = p.nameKey || p.name.toLowerCase();
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }

  // A line that is another name of a row ("kombu" on dashima) becomes that row
  // first, with `swappedFrom` carrying the recipe's own word like a swap does.
  // An item's own name never gets here (`aliasIndex` leaves those out), and a
  // key the catalog holds as a name is left alone.
  if (aliases.size > 0) {
    for (const [key, group] of [...groups]) {
      const item = byKey.has(key) ? undefined : aliases.get(key);
      if (!item) continue;
      groups.delete(key);
      const refiled = group.map(g => ({ ...g, swappedFrom: g.swappedFrom ?? g.name }));
      const target = groups.get(item.nameKey);
      if (target) target.push(...refiled);
      else groups.set(item.nameKey, refiled);
    }
  }

  // A line one plural apart from a row that exists *becomes* that row, before
  // anything below reads a key — "serrano pepper" against Serrano peppers is
  // one shelf item, and the catalog's own find-or-insert resolves it that way
  // (`catalogItemForKey`, `groceryPlural.ts`), so a sheet that classified it
  // apart would offer to buy what is already in the trolley. Deliberately no
  // `swappedFrom`: this is the same thing spelled the other way, not a swap,
  // and "instead of serrano pepper" would be a caption about nothing. Ordered
  // ahead of the variety pass so a re-filed key gets that pass too.
  //
  // And with no catalog row to resolve against, two lines one plural apart
  // resolve to each other: "onion" in one recipe and "onions" in another are
  // one thing to buy whether or not the catalog has met it yet, and the week
  // review used to list them as two rows with two quantities. The key itself
  // is left out of what it's resolved against, since `resolvePluralKey`
  // refuses outright when the key is in the set it is given.
  for (const [key, group] of [...groups]) {
    if (byKey.has(key) || !groups.has(key)) continue;
    const resolved = resolvePluralKey(key, catalogKeys)
      ?? resolvePluralKey(key, [...groups.keys()].filter(k => k !== key && !byKey.has(k)));
    if (!resolved) continue;
    groups.delete(key);
    const target = groups.get(resolved);
    if (target) target.push(...group);
    else groups.set(resolved, group);
  }

  // A generic line covered by a declared variety *becomes* that variety's row
  // — re-filed under its key before classification, so everything downstream
  // (the category, the display name, and above all what a cook-recap answer or
  // a restock actually writes to) lands on the real catalog row rather than on
  // a name that only exists in the recipe. `swappedFrom` carries the recipe's
  // own word, same as a standing swap, so the row still says "instead of
  // onion". Only when the line's own key has nothing to say (no row on the
  // list, no staple, no pantry opinion) and a variety answers — an exact match
  // always wins outright, and a family nobody has anything of changes nothing.
  //
  // Both halves read the trolley the same way the classification below does.
  // Reading `onList` bare here would consult the *home* list while the rows are
  // being classified against a rental's, so a generic line whose own row sits
  // on the home list would refuse to re-file and then classify as needToBuy —
  // the "silently drops shopping" direction `inTrolley` exists to close.
  if (varieties.size > 0) {
    for (const [key, group] of [...groups]) {
      const match = byKey.get(key);
      const matchListed = match ? (inTrolley ? inTrolley.has(match.id) : match.onList) : false;
      if (match && (matchListed || probablyHaveReason(match, now, products) !== null)) continue;
      const covering = coveringVariety(varieties.get(key), now, inTrolley, products);
      if (!covering) continue;
      groups.delete(key);
      const refiled = group.map(g => ({ ...g, swappedFrom: g.swappedFrom ?? g.name }));
      const target = groups.get(covering.nameKey);
      if (target) target.push(...refiled);
      else groups.set(covering.nameKey, refiled);
    }
  }

  const rows: ClassifiedIngredient[] = [];
  for (const [key, group] of groups) {
    const match = byKey.get(key);
    const name = match?.name ?? shortestName(group.map(g => g.name));
    const aisle = group.find(g => g.aisle)?.aisle ?? null;
    // describeQuantities, not the bare mergeQuantities: a group where every
    // source left quantity blank ("salt" planned three times over) still
    // deserves a chip saying so rather than rendering none at all.
    const quantity = describeQuantities(group.map(g => g.quantity));
    const sources = group.map(g => g.source);
    const recipeIds = new Set(group.map(g => g.recipeId));
    const sourceRecipeId = recipeIds.size === 1 ? (group[0]!.recipeId ?? null) : null;
    const sourceRecipeTitle = sourceRecipeId ? (group[0]!.recipeTitle ?? null) : null;

    let category: PlanCategory;
    let reason: string | null = null;
    const listedHere = match ? (inTrolley ? inTrolley.has(match.id) : match.onList) : false;
    if (match && listedHere) {
      category = (inTrolley ? inTrolley.get(match.id) : match.checked) ? 'inCart' : 'alreadyOnList';
    } else if (match && isStapleOnHand(match, now)) {
      category = 'staple';
    } else if (match && (reason = probablyHaveReason(match, now, products))) {
      category = 'probablyHave';
    } else {
      category = 'needToBuy';
      // Says what's in the cupboard; does not decide anything. A name with no
      // catalog row can carry no links, so this is only ever asked of a known
      // row — and it stays ticked to buy either way, which is the whole safety
      // argument (see ClassifiedIngredient.reason). The family caption is the
      // fallback, not a third voice: a substitute the user linked by hand
      // outranks a caption the family structure merely implies.
      if (match) {
        reason = describeSubstitutesOnHand(substitutesOnHand(match.id, itemSubs, items, now, products))
          ?? describeFamilyOnHand(familyOnHand(match, byKey, varieties, now, products));
      }
    }

    // A line wanted both as an option and outright is wanted outright, so any
    // contributor with no group keeps the row out of every choice. Taking the
    // first group anybody named (which is what this used to do, despite the
    // note it carried saying otherwise) put the row on the list as half an
    // either/or, and choosing the other option at the shelf took off an item
    // another meal needed unconditionally.
    const choiceGroup = group.some(g => !g.choiceGroup) ? null : (group[0]?.choiceGroup ?? null);
    const swappedFrom = group.find(g => g.swappedFrom)?.swappedFrom ?? null;
    // Every contributor has to agree it's optional — see ClassifiedIngredient.optional.
    const optional = group.every(g => g.optional);

    // One entry per recipe, in the order they first appear, each carrying that
    // recipe's own amounts merged the way the row's chip merges them.
    let recipeSources: GroceryRecipeSource[] | undefined;
    if (recipeIds.size > 1) {
      const byRecipe = new Map<string, { title: string; quantities: string[] }>();
      for (const g of group) {
        if (!g.recipeId) continue;
        const entry = byRecipe.get(g.recipeId) ?? { title: g.recipeTitle ?? '', quantities: [] };
        entry.quantities.push(g.quantity);
        byRecipe.set(g.recipeId, entry);
      }
      if (byRecipe.size > 1) {
        recipeSources = [...byRecipe].map(([recipeId, e]) => ({
          recipeId,
          title: e.title,
          quantity: mergeQuantities(e.quantities) || null,
        }));
      }
    }
    rows.push({
      nameKey: key, name, aisle, quantity, sources, category, known: !!match, reason,
      choiceGroup, swappedFrom, sourceRecipeId, sourceRecipeTitle,
      ...(recipeSources ? { recipeSources } : {}),
      ...(optional ? { optional: true } : {}),
    });
  }
  return rows;
}

/** One run of `classifyPlanned` rows credited to the same single recipe, or — `recipeId: null` — every row a merge left uncredited. */
export interface RecipeRowGroup {
  recipeId: string | null;
  recipeTitle: string | null;
  rows: ClassifiedIngredient[];
}

/**
 * Clusters a category's rows by `sourceRecipeId`, in the order each recipe was
 * first seen, so a multi-meal shop reads as "here's what Tuesday's ragù
 * needs" rather than one undifferentiated run of ingredients.
 *
 * A row merged from more than one recipe (`sourceRecipeId: null` — see
 * `ClassifiedIngredient.sourceRecipeId`) can't honestly be credited to any one
 * of them, so those rows collect into a single trailing group instead of
 * being dropped or guessed into the wrong recipe's cluster. That group is
 * still returned even when it's the *only* one — a caller with nothing but
 * uncredited rows (a day with no shoppable recipes) gets one untitled group
 * rather than an empty list to special-case.
 */
export function groupBySourceRecipe(rows: readonly ClassifiedIngredient[]): RecipeRowGroup[] {
  const groups: RecipeRowGroup[] = [];
  const indexById = new Map<string, number>();
  const uncredited: ClassifiedIngredient[] = [];

  for (const row of rows) {
    if (!row.sourceRecipeId) { uncredited.push(row); continue; }
    let index = indexById.get(row.sourceRecipeId);
    if (index === undefined) {
      index = groups.length;
      indexById.set(row.sourceRecipeId, index);
      groups.push({ recipeId: row.sourceRecipeId, recipeTitle: row.sourceRecipeTitle, rows: [] });
    }
    groups[index]!.rows.push(row);
  }

  if (uncredited.length > 0) groups.push({ recipeId: null, recipeTitle: null, rows: uncredited });
  return groups;
}

/**
 * The lines a *restock* can honestly be offered for: known items the app
 * doesn't currently think you have.
 *
 * `needToBuy` is the wrong set to offer after cooking something, and the
 * reason is in its own definition — "no catalog row, **or** known but off the
 * list". The first half is ignorance. A recipe naming an item the app has
 * never seen tells you nothing about whether the cook needs to buy it; on a
 * dish cooked for the first time it is *every* line, which is how a restock
 * offer ends up asking for 1/4 tsp of black pepper. The second half is the
 * real signal, and it's already narrow: anything bought recently enough to
 * still be around has been taken by `probablyHave`, and a standing "always
 * have it" by `staple`, before `needToBuy` sees it.
 *
 * Same restraint as `tripMarkerFor` and `shoppingTrip.ts` — the app says
 * something only where the user's own record backs it, and stays quiet rather
 * than hedging.
 */
export function restockRows(classified: readonly ClassifiedIngredient[]): ClassifiedIngredient[] {
  return classified.filter(r => r.category === 'needToBuy' && r.known);
}

/**
 * The lines a cook can honestly be asked about *using up*: the ones the app is
 * currently claiming you have.
 *
 * This is the mirror of `restockRows`, and the rule behind it is what keeps it
 * from being a guess — **a cook can only take away a claim the app is already
 * making**. Telling someone they're out of a thing you never thought they had
 * is not a correction, it's an invention, so every other category is excluded
 * for a reason it states itself:
 *
 * - **not `known`** — ignorance, exactly as in `restockRows`. A recipe naming
 *   something with no catalog row says nothing about anyone's kitchen.
 * - **`staple`** — a standing fact ("I always have salt"), deliberately not
 *   conditioned on purchase history, and asking after every cook is how the
 *   app would talk someone out of one.
 * - **`alreadyOnList` / `inCart`** — already being restocked. There is
 *   nothing an answer here would change.
 * - **`needToBuy`** — the app doesn't think you have it, which is
 *   `restockRows`' half of the same set.
 *
 * The two halves are disjoint and together cover every known line, which is
 * the whole design: answering here moves a row from this set into that one
 * (`probablyHaveReason` stops answering for it), so the buy offer follows from
 * the consumption answer rather than being asked up front.
 *
 * Quantity deliberately plays no part. Whether one cook actually *finished* a
 * thing is a question about real-world amounts, and reading "2 lb" against
 * whatever is in the cupboard is precisely the arithmetic this module's header
 * refuses. The answer comes from the person, who knows; the app's job is to
 * have narrowed the question to a few lines worth asking about.
 */
export function consumedRows(classified: readonly ClassifiedIngredient[]): ClassifiedIngredient[] {
  return classified.filter(r => r.category === 'probablyHave');
}

// ─── What a cooking opened ───────────────────────────────────────────────

/**
 * What a just-cooked meal was made of, as far as the app can honestly claim:
 * `consumedRows` over the meal's own recipe, resolved the way its shopping
 * was. Empty for a free-text meal, which has no ingredients to say anything
 * about. Shared by the meal plan store's `setCooked` and the MCP server's
 * `set_meal_cooked`, so both open the same packets.
 *
 * Live choice resolution, not persisted, which matches `mealShortfallRows`: a
 * cook marking this meal done consumes the alternative the shopping task asked
 * them to buy (see ChoiceResolution.onHand). Swapped, because what a cook used
 * up is what they actually cooked with, so a standing "oat milk for milk" asks
 * after the oat milk.
 */
export function cookedConsumption(
  entry: Pick<MealPlanEntry, 'recipeId' | 'recipeChoices' | 'recipeOverrides' | 'itemPicks' | 'recipeScale'>,
  recipes: readonly Recipe[],
  items: readonly GroceryItem[],
  itemSubs: readonly ItemSubLink[],
  now: Date,
  // The boxes, so the choice resolves to the option on hand the way the
  // shortfall task's did, a frozen packet included.
  products: readonly ItemProduct[],
): ClassifiedIngredient[] {
  if (!entry.recipeId) return [];
  const recipe = recipes.find(r => r.id === entry.recipeId);
  if (!recipe) return [];
  const recipesById = new Map(recipes.map(r => [r.id, r]));
  return consumedRows(
    classifyPlanned(
      plannedIngredientsForRecipe(
        recipe,
        recipesById,
        entryResolution(entry, { onHand: onHandNameKeys(items, now, products) }),
        normalizeScale(entry.recipeScale),
        standingSwapMap(itemSubs, items),
      )
        // An "either one" this cooking never answered opens neither item: the
        // read would be a guess about which jar was used, and "opened" starts a
        // shelf-life clock (`itemEither.ts`).
        .filter(line => !line.undecidedItem),
      items,
      now,
      [],
      null,
      products,
    ),
  );
}

/**
 * The catalog rows a cooking opened: `cookedConsumption`'s lines resolved back
 * to ids, the way CookRecapSheet does it, skipping a row already open (its
 * `openedAt` is when it was first opened, and a second cook out of the same jar
 * doesn't restart its clock). A key with no live row is dropped rather than
 * minting one.
 */
export function cookOpenedIds(rows: readonly ClassifiedIngredient[], items: readonly GroceryItem[]): string[] {
  const byKey = new Map(items.map(i => [i.nameKey, i]));
  return rows
    .map(r => byKey.get(r.nameKey))
    .filter((i): i is GroceryItem => !!i && !i.openedAt)
    .map(i => i.id);
}

/**
 * When a cooking opened what it opened: now, or the meal's own day once that
 * day has passed.
 *
 * A Tuesday dinner is routinely ticked off on Thursday, from the plan or from
 * a "Make X" task that sat on Today for two days, and `openedAt` re-dates a
 * use-by day, so stamping the tap would hand the jar two days of shelf life it
 * hasn't got. Every other pantry assertion stamps now because every other one
 * is a statement about the present ("I'm out of it", "I have it"); this one is
 * a statement about when something happened. Noon rather than midnight, as a
 * day rather than a boundary. `todayKey` is the *logical* today, so a meal
 * ticked off at 1am with a 2am reset is still that day's cooking.
 */
export function openedAtForCook(entry: Pick<MealPlanEntry, 'date'>, todayKey: string, now: Date): Date {
  return entry.date < todayKey ? setHours(dayKeyToDate(entry.date), 12) : now;
}

// ─── What a removed meal left on the list (#2912) ──────────────────────────

/**
 * Every recipe a meal's shopping can be credited to: the meal's own recipe and
 * every recipe inside it. A composed recipe's rows are credited to the
 * component a line is written on (see RecipeToListSheet's `sourceRecipeId`),
 * so the salsa bought for Tuesday's tacos carries the salsa's id, not the
 * tacos'. Every alternative is walked, since which side got shopped for isn't
 * recorded on the row.
 */
export function mealCreditIds(
  recipeId: string,
  recipesById: ReadonlyMap<string, Recipe>
): Set<string> {
  const ids = reachableRecipeIds(recipesById, recipeId);
  ids.add(recipeId);
  return ids;
}

/** One list row a removed or replaced meal left behind: an item, in one trolley. */
export interface LeftBehindRow {
  itemId: string;
  listId: string | null;
  name: string;
}

/**
 * The rows on the grocery list that only a meal no longer planned put there,
 * and so the ones worth offering to take off when it goes (#2912).
 *
 * A row qualifies only when every one of these says the meal's shopping is
 * still all it is, because the offer is a delete-shaped action on a list the
 * person may have been working on for days:
 *
 * - **It is credited to one of the gone meal's recipes** (`sourceRecipeId`, in
 *   `goneRecipeIds`), and to none still `neededRecipeIds`. The credit is only
 *   ever one recipe: a row two recipes wanted was set to null by
 *   `mergeOnListRecipeNeed`, and a row that was on the list before the recipe
 *   add keeps whatever it had. Either way it isn't offered, and both are right:
 *   something else wants it.
 * - **It is in exactly one trolley, unticked.** The credit is the item's, not
 *   the entry's, so a row since put on a second list by hand can't say which
 *   of the two the recipe was for; and a ticked row is already in the cart.
 * - **The recipe still owns its amount** (`quantityFromRecipe`, or no amount
 *   at all). An amount typed by hand is the person taking the row over, the
 *   same ownership rule `addFromPlan` keeps for writing one.
 *
 * Pure over the three inputs; which recipes are gone and which are still
 * needed is the meal plan store's to work out (`listRowsLeftBy`).
 */
export function rowsLeftBehind(opts: {
  goneRecipeIds: ReadonlySet<string>;
  neededRecipeIds: ReadonlySet<string>;
  items: readonly GroceryItem[];
  listEntries: readonly GroceryListEntry[];
}): LeftBehindRow[] {
  const { goneRecipeIds, neededRecipeIds, items, listEntries } = opts;
  if (goneRecipeIds.size === 0) return [];
  const entriesByItem = new Map<string, GroceryListEntry[]>();
  for (const entry of listEntries) {
    const list = entriesByItem.get(entry.itemId);
    if (list) list.push(entry);
    else entriesByItem.set(entry.itemId, [entry]);
  }
  const rows: LeftBehindRow[] = [];
  for (const item of items) {
    const credit = item.sourceRecipeId;
    if (!credit || !goneRecipeIds.has(credit) || neededRecipeIds.has(credit)) continue;
    if (item.quantity && !item.quantityFromRecipe) continue;
    const entries = entriesByItem.get(item.id) ?? [];
    if (entries.length !== 1 || entries[0]!.checked) continue;
    rows.push({ itemId: item.id, listId: entries[0]!.listId, name: item.name });
  }
  return rows;
}

/**
 * "Tortillas, salsa and 3 more", for the offer's message. Names the first two
 * rather than all of them, since the offer is one sentence and a week's
 * shopping for one dish can be a dozen lines.
 */
export function describeLeftBehind(rows: readonly LeftBehindRow[]): string {
  const names = rows.map(r => r.name);
  if (names.length <= 2) return names.join(' and ');
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

function shortestName(names: readonly string[]): string {
  return names.reduce((shortest, n) => (n.length < shortest.length ? n : shortest));
}
