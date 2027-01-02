import {
  CONTAINER_UNITS,
  formatQuantityAmount,
  formatRational,
  inflectUnit,
  multiplyRational,
  parseQuantity,
  rationalFromNumber,
  rationalToNumber,
  type Quantity,
  type Rational,
} from './quantity';

/**
 * Halving and doubling a recipe — the one place in this app that does
 * arithmetic on a `quantity`.
 *
 * Everything else deliberately refuses to (see the header of
 * mealPlanGroceries.ts, and RecipeIngredient.quantity), because `quantity` is
 * free text and a wrong guess about what the words mean silently changes what
 * the user buys. That refusal still stands as the *default*: this module is
 * narrow on purpose and is only ever reached through an explicit scale factor
 * the user picked.
 *
 * What makes it safe is the same discipline groceryParse's LEADING_QTY uses —
 * a whitelist and a closed shape, never an interpretation of the words:
 *
 * 1. Only the **leading amount** is ever touched. Everything after it (unit,
 *    size clause, container word) is carried through verbatim, apart from
 *    pluralising a unit off a closed table.
 * 2. **No unit conversion, ever.** "500 g" doubled is "1000 g", not "1 kg".
 *    Converting means knowing that g and kg measure the same thing, which is
 *    exactly the knowledge this app doesn't claim to have — and "1000 g" is
 *    never *wrong*, only unidiomatic.
 * 3. A quantity whose amount doesn't parse is returned **verbatim and flagged**
 *    (`scaled: false`), never guessed at. "a pinch" doubled is "a pinch"; the
 *    UI says so rather than inventing "2 pinches", and the cook decides.
 * 4. Arithmetic is **exact rational**, not floating point, so a third of a cup
 *    halved is "1/6 cup" rather than "0.17 cup" — and 1/3 tripled is exactly
 *    "1", which a decimal round-trip would render as "0.99".
 *
 * Rule 3 is the important one. A scaler that covers 95% of lines and admits
 * the other 5% is useful; one that covers 100% by guessing at "a knob of
 * butter" is a liability.
 *
 * Rules 1, 3 and 4 are all `quantity.ts`'s now — the leading amount, the
 * refusals and the rationals are one value type shared with every other reader
 * of a quantity string. What's left here is the multiplication and the shapes
 * it renders back, which is all this module ever really was.
 */

// ---------------------------------------------------------------------------
// Scaling
// ---------------------------------------------------------------------------

export interface ScaledQuantity {
  /** What to render. Equal to the input, trimmed, whenever `scaled` is false. */
  text: string;
  /**
   * False when the quantity was carried through untouched because its amount
   * couldn't be parsed — the signal the UI needs to tell the cook which lines
   * it didn't do the arithmetic for. See describeUnscaled.
   */
  scaled: boolean;
  /**
   * The same line with its amount written as an exact fraction ("1/8 cup")
   * wherever `text` had to round it to a decimal or a near fraction ("0.13
   * cup"). Absent when `text` is already exact. For a reader that does further
   * arithmetic on the string (unit conversion), because multiplying a rounded
   * "0.13 cup" by 16 reports 2.08 tbsp for what is exactly 2. Display always
   * uses `text`.
   */
  exact?: string;
}

/**
 * `quantity` multiplied by `factor` — "2 cups" doubled is "4 cups", halved is
 * "1 cup".
 *
 * The cases, in the order they're tried:
 *
 * - **`x2`** — parseGroceryInput's trailing-count notation, scaled as the
 *   count it is. It's the one shape whose amount `parseQuantity` deliberately
 *   leaves null (see `Quantity.countNotation`), because scaling is the only
 *   reader with a use for it.
 * - **A sized container with no count** ("14 oz can", from "14-ounce can
 *   broth") — the leading number is the can's *size*, not how many cans, so
 *   scaling it would turn two cans of broth into one 28 oz can. Doubling emits
 *   a count instead ("2 14 oz cans"); a fractional factor can't be expressed
 *   this way at all and refuses.
 * - **A counted sized container** ("2 14 oz cans") — the count scales, the size
 *   never does.
 * - **A second measure after the first** ("2 cups plus 2 tbsp", "1 lb 2 oz",
 *   "200 g/7 oz") — verbatim, flagged, like anything else this can't read.
 *   Only the leading amount is ever parsed, so scaling one of these doubled
 *   the cups and left the tablespoons ("4 cups plus 2 tbsp"), or doubled the
 *   grams and left the ounces beside them disagreeing. Refusing is what the
 *   rest of this module does with a shape it can't scale whole.
 * - **A range** ("1 to 2 tbsp", "1-2 tbsp") — both ends scale by the same
 *   factor and the unit agrees with the scaled high end, so "1 to 2 tbsp"
 *   halved is "1/2 to 1 tbsp", not the low end alone with the high end
 *   carried through unchanged.
 * - **Anything opening with an amount** — the amount scales and the first
 *   following word, if it's a known unit, agrees with the result.
 * - **Anything else** ("a pinch", "to taste", "dozen") — verbatim, flagged.
 *
 * A factor of exactly 1 is a no-op that reports `scaled: false`, so an
 * unscaled read is indistinguishable from one that never asked to be scaled —
 * which is what lets every caller pass a factor unconditionally.
 */
/**
 * Drops a trailing parenthetical aside — "(from about 2 limes)", "(1 medium
 * onion)" — from a scaled quantity's `trailing` text.
 *
 * `extractRecipe` now asks the model to append a source count like this after
 * the amount (see aiSuggestions.ts), and it's carried in `Quantity.trailing`
 * like any other text after the unit. Left in place, doubling "3 oz (from
 * about 2 limes)" would render "6 oz (from about 2 limes)" — the amount
 * scaled, the limes it takes to get there didn't, and the parenthetical would
 * be lying about how much fruit the doubled recipe actually needs. Dropping
 * it is safer than leaving stale information in a scaled ingredient list.
 */
/**
 * A second amount straight after the first measure: joined by "plus", "+",
 * "and" or a slash, or simply the next number and its unit ("1 lb 2 oz").
 * A number followed by "%" is a product ("1 cup 2% milk"), not a measure.
 */
const SECOND_MEASURE = /^\s*[,;]?\s*(?:(?:plus|and)\s+|\+\s*|\/\s*)?\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?\s*[a-z]/i;

function stripSourceCountAside(trailing: string): string {
  return trailing.replace(/\s*\([^()]*\)\s*$/, '');
}

// With no unit, `trailing` is the trimmed rest, so it needs its space back
// before a word or a parenthesised size ("2 (14 oz) cans") — but not before
// the punctuation of a size clause ("1, medium"), or the hyphen of a compound
// ("1-inch piece" doubled is "2-inch piece", not "2 -inch piece").
function joinTrailing(amount: string, trailing: string): string {
  if (!trailing || /^[\s,;.:)]|^-(?=\S)/.test(trailing)) return `${amount}${trailing}`;
  return `${amount} ${trailing}`;
}

// Grams and millilitres are never written as fractions, so a scaled one that
// lands off a whole number reads "33 g", not "33 1/3 g". Under ten the
// decimals stay ("0.25 g"), where rounding to a whole would change the amount.
function formatMetricSmall(value: number): string {
  return String(value >= 10 ? Math.round(value) : Math.round(value * 100) / 100);
}

// By unitKey, which keeps "g" and "grams" apart and leaves the spelled-out
// millilitre forms uncollapsed, so each spelling is its own entry. Checking
// "g" and "ml" alone turned "150 grams" at a quarter into "37 1/2 grams".
const WHOLE_METRIC_UNITS = new Set(['g', 'gram', 'ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres']);

function formatScaledAmount(q: Quantity, scaled: Rational): string {
  if (scaled.den !== 1 && q.unit !== null && WHOLE_METRIC_UNITS.has(q.unit)) {
    return formatMetricSmall(rationalToNumber(scaled));
  }
  return formatRational(scaled, q.decimal);
}

// A parenthesised size before a container word ("(14 oz) can") leaves the word
// outside the unit, so it needs to agree with the scaled count by hand.
const SIZED_CONTAINER_TAIL = /^(\s*\([^()]*\)\s+)([a-z]+)\b/i;

function inflectContainerTail(trailing: string, amount: number): string {
  const m = SIZED_CONTAINER_TAIL.exec(trailing);
  if (!m || !CONTAINER_UNITS.has(m[2].toLowerCase())) return trailing;
  return `${m[1]}${inflectUnit(m[2], amount)}${trailing.slice(m[0].length)}`;
}

/** A rational as an exact fraction in any denominator: "1/8", "2 1/8", "4". */
function exactFraction(value: Rational): string {
  if (value.den === 1) return String(value.num);
  const whole = Math.floor(value.num / value.den);
  const num = value.num - whole * value.den;
  return whole ? `${whole} ${num}/${value.den}` : `${num}/${value.den}`;
}

/** `{ exact }` only when writing the amount exactly changes what was rendered. */
function exactVariant(rendered: string, scaled: Rational, exactText: string): { exact?: string } {
  const exactAmount = exactFraction(scaled);
  return exactAmount === rendered ? {} : { exact: exactText === rendered ? exactAmount : exactText };
}

export function scaleQuantity(quantity: string, factor: number): ScaledQuantity {
  const q = parseQuantity(quantity);
  const unchanged: ScaledQuantity = { text: q.raw, scaled: false };
  if (!q.raw) return unchanged;
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return unchanged;

  const multiplier = rationalFromNumber(factor);

  if (q.countNotation) {
    const scaled = multiplyRational(q.countNotation, multiplier);
    return { text: `x${formatRational(scaled, false)}`, scaled: true };
  }

  if (q.amount === null) return unchanged;

  if (q.container) {
    const { count, sizeText, sizeUnit, word, parenthesized } = q.container;
    const size = parenthesized ? `(${sizeText} ${sizeUnit})` : `${sizeText} ${sizeUnit}`;
    if (count) {
      const scaled = multiplyRational(count, multiplier);
      const container = inflectUnit(word, rationalToNumber(scaled));
      return {
        text: `${formatRational(scaled, q.decimal)} ${size} ${container}`,
        scaled: true,
      };
    }
    // The factor *is* the new count: one 14 oz can, doubled, is two of them.
    if (!Number.isInteger(factor)) return unchanged;
    return {
      text: `${factor} ${size} ${inflectUnit(word, factor)}`,
      scaled: true,
    };
  }

  if (SECOND_MEASURE.test(q.trailing)) return unchanged;

  if (q.rangeMax) {
    const scaledMin = multiplyRational(q.amount, multiplier);
    const scaledMax = multiplyRational(q.rangeMax, multiplier);
    const renderedMin = formatScaledAmount(q, scaledMin);
    const renderedMax = formatScaledAmount(q, scaledMax);
    const joined =
      q.rangeSeparator === '-' ? `${renderedMin}-${renderedMax}` : `${renderedMin} to ${renderedMax}`;
    const trailing = stripSourceCountAside(q.trailing);
    if (!q.unitWritten) return { text: joinTrailing(joined, trailing), scaled: true };
    const inflected = inflectUnit(q.unitWritten, rationalToNumber(scaledMax));
    return { text: `${joined} ${inflected}${trailing}`, scaled: true };
  }

  const scaled = multiplyRational(q.amount, multiplier);
  const rendered = formatScaledAmount(q, scaled);
  if (!q.rest) return { text: rendered, scaled: true, ...exactVariant(rendered, scaled, rendered) };

  const trailing = stripSourceCountAside(q.trailing);
  // A size clause rather than a unit — parseGroceryInput emits "1, medium",
  // and splitting that on spaces would produce "2 , medium".
  if (!q.unitWritten) {
    const agreed = inflectContainerTail(trailing, rationalToNumber(scaled));
    return { text: joinTrailing(rendered, agreed), scaled: true };
  }

  const inflected = inflectUnit(q.unitWritten, rationalToNumber(scaled));
  const text = `${rendered} ${inflected}${trailing}`;
  return {
    text,
    scaled: true,
    ...exactVariant(rendered, scaled, `${exactFraction(scaled)} ${inflected}${trailing}`),
  };
}

// ---------------------------------------------------------------------------
// The factors themselves
// ---------------------------------------------------------------------------

/**
 * The factors the pickers offer. Quarters, halves and small whole multiples,
 * which is what a cook actually reaches for — and deliberately not derived from a
 * target servings count, because `Recipe.servings` is nullable and plenty of
 * recipes never had one, so a "cook for 6" stepper would be unavailable
 * exactly where a factor still makes perfect sense. Scaled servings are shown
 * *alongside* the factor when the recipe happens to know them (see
 * scaleServings).
 */
export const RECIPE_SCALE_FACTORS = [0.25, 0.5, 1, 1.5, 2, 3] as const;

/** True for the do-nothing factor, including the `null`/legacy absence of one. */
export function isUnscaled(factor: number | null | undefined): boolean {
  return factor == null || factor === 1;
}

/**
 * A stored factor clamped to something usable — 1 for anything absent, zero,
 * negative or not a number, so a hand-edited database row or a restored backup
 * can't make a recipe render with no quantities.
 */
export function normalizeScale(factor: number | null | undefined): number {
  if (factor == null || !Number.isFinite(factor) || factor <= 0) return 1;
  return factor;
}

/**
 * "½×", "1½×", "2×" — the chip label and the badge on a scaled meal.
 *
 * Built on `formatQuantityAmount` rather than its own rounding, because a
 * factor typed as a target servings count ("makes 8, I need 3") is rarely one
 * of the presets — 3/8 is a real factor this app now produces, not just
 * 0.5/1.5/2/3 — and it deserves the same exact-fraction treatment a quantity
 * gets rather than degrading to "0.38×". The ½ and ¼ glyphs are special cases
 * purely to match the chip glyphs the presets already render.
 */
export function formatScale(factor: number): string {
  const normalized = normalizeScale(factor);
  if (Number.isInteger(normalized)) return `${normalized}×`;
  const rendered = formatQuantityAmount(normalized);
  const half = /^(\d*)\s*1\/2$/.exec(rendered);
  if (half) return `${half[1]}½×`;
  if (rendered === '1/4') return '¼×';
  return `${rendered}×`;
}

/**
 * A recipe's servings under a scale factor, rounded to whole people — nobody
 * cooks for 7.5. Returns nulls untouched, so a recipe that never said how many
 * it serves still doesn't claim to know.
 */
export function scaleServings(
  servings: number | null,
  servingsMax: number | null,
  factor: number,
): { servings: number | null; servingsMax: number | null } {
  const normalized = normalizeScale(factor);
  if (servings == null) return { servings: null, servingsMax: null };
  const scale = (value: number) => Math.max(1, Math.round(value * normalized));
  return {
    servings: scale(servings),
    servingsMax: servingsMax == null ? null : scale(servingsMax),
  };
}

/**
 * The other direction: "this recipe makes `baseServings`, I need `target`" as
 * a scale factor — what the servings stepper in RecipeScaleChips computes on
 * every keystroke, so typing 3 against an 8-serving recipe drives the exact
 * same `recipeScale`/`quantity` machinery a chip tap does. `baseServings` of
 * zero or less has no ratio to compute; it returns 1 (as-written) rather than
 * dividing by it, though the stepper never renders without a positive one.
 */
export function factorForServings(target: number, baseServings: number): number {
  if (!Number.isFinite(target) || target <= 0) return 1;
  if (!Number.isFinite(baseServings) || baseServings <= 0) return 1;
  return target / baseServings;
}

/** The most people "Usually cooking for" takes — the cap Recipe.servings has too. */
export const MAX_HOUSEHOLD_SERVINGS = 99;

/**
 * The factor a newly planned recipe starts at when the person has said how many
 * they usually cook for (`householdServings`, #2910) — so a household of four
 * planning five recipes that serve two gets five 2× nights rather than five
 * trips into the meal's sheet to fix each one.
 *
 * As written (1) whenever there is no head count to go on, which is the same
 * refusal `rescaleForRecipe` makes:
 * - **No household size** (0, the default). A plan is allowed not to have
 *   answered how much you're making, and that stays the default.
 * - **The recipe states no servings.** Nothing to divide by, and a guess is the
 *   thing this module never makes.
 * - **The recipe already covers it.** "Serves 4-6" for a household of five is
 *   the recipe as written, not 1¼× of it.
 *
 * Otherwise it is `factorForServings` against the recipe's own count (the low
 * end of a range), which is the number the servings stepper on the meal's
 * sheet then shows and edits, so the default is one tap from changing.
 */
export function householdScale(
  householdServings: number | null | undefined,
  servings: number | null | undefined,
  servingsMax?: number | null,
): number {
  if (householdServings == null || !Number.isFinite(householdServings) || householdServings <= 0) return 1;
  if (servings == null || !(servings > 0)) return 1;
  const top = servingsMax != null && servingsMax > servings ? servingsMax : servings;
  if (householdServings >= servings && householdServings <= top) return 1;
  return factorForServings(householdServings, servings);
}

/**
 * The servings a live factor currently implies, for seeding the stepper —
 * after a chip tap as much as after typing a number. Delegates to
 * `scaleServings` rather than re-deriving the round-to-a-whole-person-and-
 * floor-at-one rule a second time.
 */
export function targetServingsFor(baseServings: number, factor: number): number {
  return scaleServings(baseServings, null, factor).servings ?? Math.max(1, Math.round(baseServings));
}

/**
 * The factor that keeps a planned meal feeding the same number of people when
 * a different recipe takes its place — what `bulkReplaceItem` stores.
 *
 * A factor means different servings for different recipes: 2× a pasta that
 * serves 2 is four servings, and carried over unchanged onto a soup that serves
 * 4 it was eight. So the head count the old recipe implied is what survives the
 * swap, converted back through the new recipe's own count (and rounded to whole
 * people on the way, exactly as the servings stepper does).
 *
 * The factor is kept as it was whenever there is no head count to carry:
 * - **Either recipe states no servings.** Nothing to convert through, and a
 *   guess is the thing `recipeScale` never makes.
 * - **The meal was never scaled.** As-written is "make the recipe", not a
 *   number of people — a plan is allowed not to have answered how much
 *   (see `planMeal`) — so converting it would invent a head count from the
 *   old recipe's yield and quietly halve or double the new one.
 */
export function rescaleForRecipe(
  factor: number | null | undefined,
  fromServings: number | null | undefined,
  toServings: number | null | undefined,
): number {
  const scale = normalizeScale(factor);
  if (isUnscaled(scale)) return scale;
  if (fromServings == null || !(fromServings > 0)) return scale;
  if (toServings == null || !(toServings > 0)) return scale;
  return factorForServings(targetServingsFor(fromServings, scale), toServings);
}

/**
 * "2 lines couldn't be scaled — check them" — the footnote a scaled ingredient
 * list needs, since rule 3 means some lines are passing through untouched and
 * a cook reading "a pinch" on a doubled recipe deserves to be told the app
 * didn't do that arithmetic rather than left it deliberately.
 *
 * Null at a factor of 1 (nothing was scaled, so nothing is unscaled) and when
 * every line scaled cleanly.
 */
export function describeUnscaled(count: number, factor: number): string | null {
  if (isUnscaled(factor) || count <= 0) return null;
  const lines = count === 1 ? '1 ingredient' : `${count} ingredients`;
  return `${lines} couldn’t be scaled automatically. Adjust by eye`;
}
