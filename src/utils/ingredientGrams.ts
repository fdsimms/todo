import type { FoodNutrition, FoodPortion } from '../types';
import { addCustomPortion, volumeInText } from './foodNutrition';
import {
  formatRational,
  inflectUnit,
  parseQuantity,
  rationalToNumber,
  unitKey,
  type Quantity,
} from './quantity';
import { measureParsedQuantity, unitBase, type MeasuredQuantity } from './unitConvert';

/**
 * How much a recipe line actually weighs, or nothing at all.
 *
 * **The piece everything downstream is only as honest as.** Nutrient figures
 * are per 100 grams; a recipe line is written in whatever the recipe felt like.
 * Relating the two is the whole problem, and getting it wrong is not a rounding
 * error — a cup of flour read as a cup of honey is off by nearly a factor of
 * three, and the resulting calorie count looks entirely ordinary. So this
 * module answers grams or it answers null, and null is the common case rather
 * than a failure.
 *
 * **Every weight comes from the food's own portion table.** There is no global
 * density constant here and there must never be one: "most things are about
 * 1 g/ml" is wrong at both ends of the shelf while being plausible in the
 * middle, which is the worst way for this to be wrong. What a cup of a given
 * food weighs is a fact about that food, and `FoodPortion` is where FoodData
 * Central's answer to it is kept.
 *
 * **A refusal is reported, never silently zero**, the same call `costLine`
 * makes in `recipeCost.ts` — the module this one is shaped after, and worth
 * reading first. The rollup above has to be able to say "from 6 of 9
 * ingredients", which it can only do if each line comes back either related or
 * explicitly not.
 */

/** How far two of a food's own portions may disagree on density and still be treated as agreeing. */
const DENSITY_AGREEMENT = 1.05;

/**
 * A portion label reduced to comparable words.
 *
 * The parenthetical goes because FoodData Central writes dimensions into it —
 * `medium (2-1/2" dia)` — which describe the portion rather than name it, and
 * commas become spaces because `cup, chopped` and `tbsp chopped` are the same
 * shape written two ways in the same table.
 *
 * Every word is keyed through `unitKey`, so a line saying "cloves" meets a
 * label saying "clove".
 */
function labelWords(label: string): string[] {
  return label
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[,;]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(unitKey);
}

/** What one of a portion's stated units weighs — its `amount` is not always 1 ("10 rings = 60g"). */
function gramsPerUnit(portion: FoodPortion): number {
  return portion.grams / portion.amount;
}

/**
 * A portion's density in grams per millilitre, or null when it doesn't name a
 * volume.
 *
 * **This is a density derived from the food's own table, which is the only kind
 * allowed here.** Onion's "1 cup, chopped = 160g" says a chopped cup of *onion*
 * is 0.68 g/ml, and it is what lets a line written in tablespoons be answered
 * when the table only lists cups. FoodData Central's own numbers agree across
 * those rows (a tablespoon of chopped onion is 10g, which is the cup's 160
 * over sixteen), so this is reading the table rather than extrapolating past
 * it.
 */
function densityOf(portion: FoodPortion): number | null {
  const words = labelWords(portion.label);
  if (words.length === 0) return null;
  // A two-word unit ("fl oz") has to be tried whole before falling back to
  // its first word alone, which names nothing on its own ("fl" isn't a unit;
  // only "fl oz" is) — a custom portion weighed and saved under that exact
  // label otherwise came back with no density at all.
  const unit = unitBase(words.join(' ')) ?? unitBase(words[0]);
  if (!unit || unit.dimension !== 'volume' || unit.base <= 0) return null;
  return gramsPerUnit(portion) / unit.base;
}

/**
 * The one portion `words` names, or null when the table can't say which.
 *
 * Three passes, narrowing only when it has to. An exact label match wins
 * outright, which is what keeps "2 medium onions" off the `slice, medium` row
 * sitting beside plain `medium` in the same table. Failing that, a single
 * label containing the word answers. Failing *that*, the line's own prep
 * clause is the tie-breaker, because `cup, chopped` and `cup, sliced` are a
 * real 45g apart for onion and the recipe already said which one it meant.
 *
 * Anything still ambiguous is refused. Substituting a medium onion for the
 * large one the recipe asked for is exactly the silent wrongness this whole
 * module is arranged to avoid.
 */
function pickPortion(
  candidates: readonly FoodPortion[],
  token: string,
  prep: string | null,
): FoodPortion | null {
  if (candidates.length === 0) return null;

  const exact = candidates.filter(p => {
    const words = labelWords(p.label);
    return words.length === 1 && words[0] === token;
  });
  if (exact.length === 1) return exact[0];

  const containing = exact.length > 1 ? exact : candidates;
  if (containing.length === 1) return containing[0];

  const prepWords = prep ? labelWords(prep) : [];
  if (prepWords.length === 0) return null;
  const matched = containing.filter(p => {
    const words = labelWords(p.label);
    return prepWords.every(w => words.includes(w));
  });
  return matched.length === 1 ? matched[0] : null;
}

/**
 * Grams for a line written as a volume, using the food's own density.
 *
 * When several of the food's portions name a volume and they agree on density,
 * any of them answers — a table listing cups and tablespoons of the same
 * chopped onion is one fact written twice. When they *disagree*, they are
 * describing different preparations and the prep clause has to say which,
 * because a sliced cup and a chopped cup of the same onion are not the same
 * weight.
 */
function agreedDensity(
  candidates: readonly { portion: FoodPortion; density: number }[],
): number | null {
  if (candidates.length === 0) return null;
  const densities = candidates.map(c => c.density);
  const low = Math.min(...densities);
  const high = Math.max(...densities);
  if (low <= 0 || high / low > DENSITY_AGREEMENT) return null;
  return densities[0];
}

/**
 * The one density a food's own portions agree on, in grams per millilitre, or
 * null when none of them name a volume or they disagree with nothing to
 * settle it.
 *
 * Shared by `gramsFromVolume` and `volumeFromMass` below — the same fact read
 * in either direction, once for a recipe line and once for a per-100ml food
 * that's had a volume weighed onto its own table.
 */
function densityForPortions(
  portions: readonly FoodPortion[],
  prep: string | null,
): number | null {
  const withDensity = portions
    .map(p => ({ portion: p, density: densityOf(p) }))
    .filter((p): p is { portion: FoodPortion; density: number } => p.density !== null);

  // Agreement is asked for before the prep clause is, because a table listing
  // cups *and* tablespoons of one chopped onion is one fact written twice —
  // and asking for a single matching row would refuse that, which is a
  // refusal with nothing behind it.
  const agreed = agreedDensity(withDensity);
  if (agreed !== null) return agreed;

  const prepWords = prep ? labelWords(prep) : [];
  if (prepWords.length === 0) return null;
  const matched = withDensity.filter(p => {
    const words = labelWords(p.portion.label);
    return prepWords.every(w => words.includes(w));
  });
  return agreedDensity(matched);
}

function gramsFromVolume(
  millilitres: number,
  portions: readonly FoodPortion[],
  prep: string | null,
): number | null {
  const density = densityForPortions(portions, prep);
  return density === null ? null : millilitres * density;
}

/**
 * The food's portion table, plus the serving its own panel states when that
 * serving is a volume with a weight ("3 Tbsp (46g)").
 *
 * A packaged product's table is empty (`FoodPortion`), but its serving is a
 * weighed volume of that very food, which is the same fact a "1 cup = 240g" row
 * states, so a line in cups or tablespoons can be answered from it. It is added
 * only when the table names no volume itself, so a stated portion is never
 * second-guessed by a serving that disagrees with it. The text is read for its
 * leading amount and unit only; anything that isn't a plain volume ("2
 * pastries") adds nothing.
 */
export function portionsWithServing(nutrition: FoodNutrition): readonly FoodPortion[] {
  const { portions, servingText, servingGrams } = nutrition;
  if (!servingText || servingGrams === null || !(servingGrams > 0)) return portions;
  if (portions.some(p => densityOf(p) !== null)) return portions;
  const parsed = parseQuantity(servingText);
  if (parsed.amount === null || parsed.rangeMax || parsed.container || !parsed.unit) return portions;
  if (measureParsedQuantity(parsed)?.dimension !== 'volume') return portions;
  const amount = rationalToNumber(parsed.amount);
  if (!(amount > 0)) return portions;
  return [...portions, { amount, label: parsed.unit, grams: servingGrams }];
}

/**
 * A per-100ml food's own density, run the other way: how many millilitres a
 * weighed amount comes to, so a mass line can reach the same per-100ml panel
 * a volume line already could.
 *
 * **Still never a global density** — the module header's rule holds exactly
 * as it does for `gramsFromVolume`. This only has anything to answer once a
 * volume has actually been weighed onto the food's own portion table
 * (`weighableLine`'s per-100ml branch is what writes one), which is what
 * keeps it from inventing a density for a food nobody has measured.
 */
export function volumeFromMass(
  grams: number,
  portions: readonly FoodPortion[],
  prep: string | null,
): number | null {
  const density = densityForPortions(portions, prep);
  return density === null || density <= 0 ? null : grams / density;
}

/**
 * Whether a food's own portions carry enough to answer a weight at all —
 * what `foodUnitOptionsFor` checks before offering a "g" pill on a per-100ml
 * food, so the pill only appears once a density actually resolves rather
 * than promising a measurement `volumeFromMass` would go on to refuse.
 */
export function hasKnownDensity(portions: readonly FoodPortion[]): boolean {
  return densityForPortions(portions, null) !== null;
}

/**
 * How much a line calls for, `measureParsedQuantity` plus the one shape it
 * refuses that still states an amount: a counted sized container.
 *
 * "2 14 oz cans" says both how many tins and how much is in one, so it is
 * twenty-eight ounces. `measureParsedQuantity` refuses it for a reason that
 * holds where it lives: its leading number is the count, and measuring that as
 * the size would read two tins as two ounces. Multiplying the size by the
 * count is not that mistake, and refusing it here cost more than the line: a
 * recipe's own "14 oz can" doubled *becomes* "2 14 oz cans", so a can that
 * counted at 1x dropped out of a dish's figures at 2x, and the sheet then asked
 * for "how much one holds" off a line that says so (#2918).
 *
 * Deliberately not a change to `measureParsedQuantity`: that one also prices
 * a line per unit (`groceryPrice.ts`), where a recorded price against a counted
 * container is its own question. Exported for the one other reader that
 * relates a line's whole amount rather than ranking a price per unit:
 * `recipeCost.ts`, which relates a recipe's "2 14 oz cans" to a price recorded
 * by the pound for the same reason this relates it to a panel per 100 g.
 */
export function measureLineAmount(quantity: Quantity): MeasuredQuantity | null {
  const container = quantity.container;
  if (!container?.count) return measureParsedQuantity(quantity);
  const count = rationalToNumber(container.count);
  if (!(count > 0)) return null;
  const one = measureParsedQuantity({
    ...quantity,
    amount: container.size,
    container: { ...container, count: null },
  });
  return one ? { ...one, base: one.base * count } : null;
}

/**
 * What a "drained" sized container weighs once the liquid is gone, or null when
 * the food's own table doesn't say.
 *
 * "2 14 oz cans black beans, drained" is two tins' net weight to
 * `measureLineAmount`, liquid included, while a bean panel is for the beans:
 * the dish read about 60% heavier than it was. How much a can drains to is a
 * fact about the food (beans, tomatoes, corn and tuna all differ), so it comes
 * off the food's own table and never from a global fraction. The portion has
 * to name the whole container as the recipe writes it, size and word and
 * "drained" ("14 oz can, drained"), so a 28 oz can never borrows a 14 oz one's
 * weight. No match returns null, and the line weighs what it always did.
 */
function drainedContainerGrams(
  quantity: Quantity,
  prep: string | null,
  portions: readonly FoodPortion[],
): number | null {
  const container = quantity.container;
  if (!container || !prep || !/\bdrain/i.test(prep)) return null;
  const count = container.count ? rationalToNumber(container.count) : 1;
  if (!(count > 0)) return null;
  const wanted = [container.sizeText, container.sizeUnit, container.word, 'drained'].map(unitKey);
  const named = portions.filter(p => {
    const words = labelWords(p.label);
    return wanted.every(word => words.includes(word));
  });
  // Two rows that fit is a table that can't say which, the refusal every other
  // lookup in this module makes.
  return named.length === 1 ? count * gramsPerUnit(named[0]) : null;
}

/**
 * What one recipe line weighs in grams, or null when it can't be said honestly.
 *
 * `quantity` is already parsed rather than raw text, deliberately: this is not
 * meant to become another reader of quantity strings, and the refusals
 * `parseQuantity` already makes (the `x2` notation, a percentage, "a pinch")
 * arrive here as `amount: null` rather than being re-derived.
 *
 * The rules, in the order they apply:
 *
 * 1. **A range takes its low end.** `parseQuantity` keeps the low end in
 *    `amount` already, so this only has to stop `measureParsedQuantity`
 *    refusing the line outright. The low end matches what `stepTimers` decided
 *    for durations and is the conservative direction for a calorie count.
 * 2. **Mass is free**, and needs no portion table: a line already written in
 *    grams or pounds is a weight, and so is a counted sized container ("2 14
 *    oz cans" is two tins' worth, see `measureLineAmount`).
 * 3. **Volume needs a portion naming a volume**, and refuses without one.
 * 4. **A count needs a portion naming that same word**, size included, and
 *    refuses without one.
 * 5. **Everything else refuses** — a bare count with no size word among sized
 *    portions, a container whose size didn't settle it, an unparseable amount.
 */
export function gramsForLine(
  quantity: Quantity,
  prep: string | null,
  portions: readonly FoodPortion[],
): number | null {
  if (quantity.amount === null) return null;
  const value = rationalToNumber(quantity.amount);
  if (value <= 0) return null;

  // The low end of a range is a real amount, where `measureParsedQuantity`
  // refuses the pair outright — it is measuring how much a line calls for,
  // and this is choosing which end to believe.
  const single: Quantity = quantity.rangeMax ? { ...quantity, rangeMax: null } : quantity;

  const drained = drainedContainerGrams(single, prep, portions);
  if (drained !== null) return drained;

  const measured = measureLineAmount(single);
  if (measured?.dimension === 'mass') return measured.base;
  if (portions.length === 0) return null;
  if (measured?.dimension === 'volume') return gramsFromVolume(measured.base, portions, prep);

  // A sized container, bare or counted, is answered by its size above or not
  // at all: "oz cans" is not a portion label, and hunting for it in the table
  // would weigh the line as some other row.
  if (single.container) return null;

  // Neither a mass nor a volume, so the line is a count and the word beside
  // the number is what has to be found in the table.
  if (single.unit) {
    const token = unitKey(single.unit);
    const named = portions.filter(p => labelWords(p.label).includes(token));
    const portion = pickPortion(named, token, prep);
    return portion ? value * gramsPerUnit(portion) : null;
  }

  /**
   * A bare count — "1 lemon", "2 chicken breasts" — which names no size at
   * all. A third of the recipe lines in the demo seed are this shape, so
   * refusing them outright costs more coverage than every other rule here
   * combined.
   *
   * **It is answerable exactly when the food describes one whole item and no
   * others.** A table holding only "1 fruit = 58g" is not being substituted
   * for anything: the recipe named no size and the food offers no choice, so
   * there is nothing to get wrong. A table holding small, medium and large is
   * the opposite case and is refused, which is the same call rule 4 makes
   * about "2 large onions" against a medium-only table.
   *
   * Volume and mass rows are out of the running because a bare count is a
   * measure of neither: "1 onion" is not one cup of onion, and a can is not
   * one ounce of what's in it.
   */
  const wholeItem = portions.filter(p => !namesMeasure(p));
  return wholeItem.length === 1 ? value * gramsPerUnit(wholeItem[0]) : null;
}

/** Whether a portion row is a measure ("1 cup", "1 oz") rather than one whole item. */
function namesMeasure(portion: FoodPortion): boolean {
  const words = labelWords(portion.label);
  if (words.length === 0) return false;
  return (unitBase(words.join(' ')) ?? unitBase(words[0])) !== null;
}

/**
 * How many hundred units of a food's panel one line amounts to, or null.
 *
 * **Here rather than in `recipeNutrition.ts`, where it started.** Two callers
 * need it now, the recipe rollup and the food log, and a helping scaled by one
 * rule in one and another rule in the other is two different calorie counts for
 * one plate of food. It also has to live somewhere that reaches no store: this
 * module and the two it imports are pure, where `recipeNutrition` pulls in the
 * meal plan and through it the settings store and SQLite, which is not
 * something a figure-scaling helper should drag behind it.
 *
 * **The line is measured in the panel's own unit, never converted into it —
 * unless the food's own table has already supplied the density that
 * conversion needs.** A per-100g panel wants grams, a per-100ml panel wants
 * millilitres, and turning one into the other ordinarily needs a density
 * this app does not have. So a volume line against a per-100g food goes
 * through the food's own portion table (`gramsForLine`), and a per-100ml
 * food written in mass is refused *until* a volume has been weighed onto its
 * table (`weighableLine`'s per-100ml branch, which is the only thing that
 * writes one) — from then on `volumeFromMass` reads the same density
 * `gramsFromVolume` would, off the same row, and a mass line resolves too.
 * Anything else still refuses, which is the whole posture: no density is
 * ever assumed, only ever read back off a weighing the food itself carries.
 *
 * A per-serving panel needs a serving to weigh something, since otherwise
 * "how many servings is 300g" has no answer.
 *
 * **A line written in servings is the one exception to "goes through the
 * portion table"**, because it doesn't need to: the panel's own `amounts` or
 * `servingGrams` already say what a serving is, so "1.5 servings" is answered
 * directly rather than hunted for as a portion labeled "serving" — which a
 * packaged product's table never has (see `FoodPortion`).
 */
export function panelMultiplier(
  quantity: string,
  prep: string | null,
  nutrition: FoodNutrition,
): number | null {
  const parsed = parseQuantity(quantity);

  // A serving count needs nothing from the portion table: a `perServing`
  // panel's `amounts` already are one serving, and `servingGrams` is what any
  // other basis' serving weighs. Same two facts `packageHelping` scales a
  // tapped serving count by — a packaged product states a serving, not a set
  // of culinary measures, so the portion table below can never answer this.
  if (parsed.unit === 'serving' && parsed.amount !== null) {
    const servings = rationalToNumber(parsed.amount);
    if (!(servings > 0)) return null;
    if (nutrition.basis === 'perServing') return servings;
    // A per-100ml panel whose serving the label gave as a volume: figures per
    // 100 ml times the serving's own millilitres, exact and density-free.
    // The volume may be only in the serving's own words ("1 bottle (414 ml)")
    // on a panel saved with a serving weight beside it.
    const servingMl = nutrition.servingMl && nutrition.servingMl > 0 ? nutrition.servingMl : volumeInText(nutrition.servingText);
    if (nutrition.basis === 'per100ml' && servingMl && servingMl > 0) {
      return (servings * servingMl) / 100;
    }
    if (nutrition.servingGrams !== null && nutrition.servingGrams > 0) {
      if (nutrition.basis === 'per100g') return (servings * nutrition.servingGrams) / 100;
      // `servingGrams` is a mass, and a per-100ml panel counts millilitres:
      // read as millilitres, a 40 g serving was 40 ml. Only a weighed volume
      // in the food's own portion table can relate the two.
      const millilitres = volumeFromMass(servings * nutrition.servingGrams, portionsWithServing(nutrition), prep);
      return millilitres === null ? null : millilitres / 100;
    }
    return null;
  }

  if (nutrition.basis === 'per100ml') {
    const single = parsed.rangeMax ? { ...parsed, rangeMax: null } : parsed;
    const measured = measureLineAmount(single);
    if (!measured) return null;
    if (measured.dimension === 'volume') return measured.base / 100;
    if (measured.dimension !== 'mass') return null;
    const millilitres = volumeFromMass(measured.base, portionsWithServing(nutrition), prep);
    return millilitres === null ? null : millilitres / 100;
  }

  // A per-serving panel whose serving is a stated volume answers a volume line
  // straight off it ("8 fl oz" of a 12 fl oz serving), which the weight route
  // below cannot do for a drink with no serving weight.
  if (nutrition.basis === 'perServing' && !(nutrition.servingGrams && nutrition.servingGrams > 0)
    && nutrition.servingMl && nutrition.servingMl > 0) {
    const single = parsed.rangeMax ? { ...parsed, rangeMax: null } : parsed;
    const measured = measureLineAmount(single);
    if (measured?.dimension === 'volume') return measured.base / nutrition.servingMl;
  }

  const grams = gramsForLine(parsed, prep, portionsWithServing(nutrition));
  if (grams === null) return null;
  if (nutrition.basis === 'per100g') return grams / 100;
  // perServing
  return nutrition.servingGrams ? grams / nutrition.servingGrams : null;
}

/**
 * A reason `panelMultiplier` refuses that is never about the food, so no
 * amount of correcting a panel or weighing a portion could ever answer it.
 *
 * Every *other* reason it says no — a missing portion, a per-100ml panel
 * with no density, a per-serving panel with no serving weight — is answered
 * by the food's own side: "Edit these figures" fixes the panel, and
 * `weighableLine` offers a scale for the portion table. This one isn't
 * that. The line itself is what needs rewriting, on the recipe, not on the
 * food:
 *
 * - `'noAmount'` — no number at all, the same refusal `parseQuantity` makes
 *   for "several cloves" or "to taste". With nothing to multiply, no figure
 *   the food could carry would relate the line to a weight.
 *
 * There used to be a second, `'countedContainer'`, for "2 14 oz cans", on the
 * reading that it names how many tins but not how much is in one. It names
 * both, and it is measured now (`measureLineAmount`), so the sheet no longer
 * asks for "how much one holds" off a line that already says (#2918).
 */
export type UnfixableQuantity = 'noAmount';

/** The food-independent refusal `quantity` hits, or null if it doesn't. */
export function unfixableQuantityReason(quantity: string): UnfixableQuantity | null {
  const parsed = parseQuantity(quantity);
  if (parsed.amount === null) return 'noAmount';
  return null;
}

/** What one line of a refused amount could be weighed as, to make it answerable. */
export interface LineWeighing {
  /** The portion row to record it against — the unit the line names, or the food itself. */
  label: string;
  /** How many of them to put on the scale, which is the amount the line already calls for. */
  amount: number;
  /**
   * The same pair as a person would say it — "2 cups", not "2 cup".
   *
   * `label` is the singular `parseQuantity` keys every unit to, which is right
   * for the stored row and wrong to read back out: `labelWords` keys a stored
   * label again at match time, so the row matches either way and only the
   * sentence asking someone to go and weigh it has to agree with itself.
   */
  text: string;
}

/**
 * Two weights far enough apart that no density can look agreeable against both.
 *
 * See `weighableLine`. A hundredfold is well past `DENSITY_AGREEMENT`'s 5%, so a
 * probe that passes at both ends passed on the *shape* of the portion table
 * rather than on a number that happened to sit near an existing row's density.
 */
const PROBE_GRAMS = [10, 1000];

/**
 * The portion somebody could weigh to bring a refused line into the count, or
 * null when weighing wouldn't help.
 *
 * **It refuses far more often than it offers, and that is the point.** Three of
 * the ways `panelMultiplier` says no have nothing to do with the portion table:
 * a per-100ml panel against a line written by weight needs a density nobody
 * has, a per-serving panel with no serving weight needs the serving weighed
 * rather than the ingredient, and a table already listing small, medium and
 * large is refusing a bare count because the *recipe* didn't say which — one
 * more row makes that worse, not better. Offering to weigh something in any of
 * those cases spends somebody's time on a kitchen scale and leaves the line
 * exactly as uncounted as it was.
 *
 * **So the offer is verified rather than reasoned about**, by adding the row it
 * would write and asking `panelMultiplier` again. That is the same function
 * that refused, so a pass is the real answer and not an argument about what
 * the rules ought to do. It probes twice, at weights a hundredfold apart, and
 * requires both: a single probe can pass by landing near enough an existing
 * volume row's density to satisfy `agreedDensity`, which would be an offer
 * that only works for a weight the person hasn't measured yet. Passing at both
 * ends means the row resolves the line whatever it turns out to weigh, which
 * is the only thing worth promising before they go and find the scale.
 *
 * The label for a bare count is the food's own name — "1 onion", the row
 * `gramsForLine`'s last rule looks for. A food already carrying one whole-item
 * row is refused by the probe rather than by a rule here, since a second one
 * is what makes that rule ambiguous.
 *
 * **One line resolves without ever answering a weight, and that's the one
 * exception to "a resolved line has nothing to weigh."** A per-100ml panel's
 * own volume math answers a volume line's nutrients directly — no portion
 * table involved — so `panelMultiplier` can already say yes while `grams`
 * for that same line is still null. That's still a gap worth a scale: it's
 * the only way such a food's weight is ever going to get onto the row.
 */
export function weighableLine(
  quantity: string,
  prep: string | null,
  nutrition: FoodNutrition,
  foodName: string,
): LineWeighing | null {
  const parsed = parseQuantity(quantity);
  if (parsed.amount === null) return null;

  // A line that already resolves has no gap to close in the ordinary case —
  // asked here rather than left to the caller, so the answer is about the
  // line and the panel rather than about who happened to ask. The per-100ml
  // volume case handled just below is the one time a resolved line still has
  // a gap: its weight, not its nutrients.
  if (panelMultiplier(quantity, prep, nutrition) !== null) {
    if (nutrition.basis !== 'per100ml') return null;
    if (gramsForLine(parsed, prep, portionsWithServing(nutrition)) !== null) return null;
    const single = parsed.rangeMax ? { ...parsed, rangeMax: null } : parsed;
    const measured = measureParsedQuantity(single);
    if (!measured || measured.dimension !== 'volume') return null;
    const amount = rationalToNumber(parsed.amount);
    if (amount <= 0) return null;
    const label = (parsed.unit ?? foodName).trim();
    if (!label) return null;
    const written = formatRational(parsed.amount, parsed.decimal);
    return { label, amount, text: `${written} ${inflectUnit(label, amount)}` };
  }

  const amount = rationalToNumber(parsed.amount);
  if (amount <= 0) return null;
  // A sized container is answered by its size or not at all — the same line
  // `gramsForLine` draws, and weighing "2 cans" would record the tin.
  if (parsed.container) return null;

  const label = (parsed.unit ?? foodName).trim();
  if (!label) return null;

  const resolves = PROBE_GRAMS.every(grams => {
    const probe = addCustomPortion(nutrition, label, amount, grams);
    return probe !== null && panelMultiplier(quantity, prep, probe) !== null;
  });
  if (!resolves) return null;
  // Written back in the notation the line was written in, so the sentence
  // asking for a weight quotes the recipe rather than restating it.
  const written = formatRational(parsed.amount, parsed.decimal);
  return { label, amount, text: `${written} ${inflectUnit(label, amount)}` };
}
