import type { FoodNutrition } from '../types';
import { volumeInText } from './foodNutrition';
import { parseQuantity } from './quantity';
import { measureParsedQuantity } from './unitConvert';

/**
 * How much of a scanned package was eaten.
 *
 * **The one genuinely new question a logging scan asks.** Shopping and pantry
 * scans are done once a barcode resolves: the thing is on a list or in a
 * cupboard. Logging needs an amount, and a label panel gives exactly two
 * answers worth offering without typing: one serving, and the whole package.
 * `servingText` and `servingGrams` are the inputs for the first, which is why
 * the nutrient record insists on storing both.
 *
 * **The whole-package option is offered only when it can be worked out**, and
 * withheld otherwise rather than guessed. It needs the pack size to parse as a
 * mass or a volume *and* a serving weight to divide by; a packet whose size
 * the source never stated has no number of servings, and inventing one would
 * multiply a real per-serving figure by a made-up count. That is the same
 * refusal `scalePanelToAmount` makes about an amount it cannot measure.
 *
 * Everything here is pure and reaches no store, so the arithmetic that decides
 * what somebody's calorie count is can be exercised without a database.
 */

/** One offered amount, and what it multiplies the panel's own serving by. */
export interface PackageChoice {
  key: 'serving' | 'package' | 'half' | 'third' | 'quarter';
  /** What the button says — "1 serving (45g)", "The whole package (11 servings)". */
  label: string;
  /** How many of the panel's servings this is. */
  servings: number;
}

/**
 * How many servings a package holds, or null when that cannot be worked out.
 *
 * Both halves are required and neither is guessable: the pack size as the
 * source printed it ("500 g", "1 L"), and what one serving weighs. A per-100g
 * panel with no serving weight has no serving to count, and a pack size in
 * pieces ("6 bars") is not a mass this can divide. The pack size is the
 * panel's own `packageGrams` when the person typed one, else the source's string.
 *
 * Refuses a package that works out to less than one serving as well. That is
 * either a pack size the source got wrong or a unit mismatch, and either way
 * the honest answer is to let the person type the amount.
 */
export function servingsPerPackage(
  nutrition: FoodNutrition,
  packSize: string | null,
): number | null {
  // A per-100ml drink's serving is a volume when the label stated one, and a
  // volume pack divides by it directly: no weight, so no density, is involved.
  const ml = nutrition.servingMl;
  if (nutrition.basis === 'per100ml' && ml && ml > 0 && packSize?.trim()) {
    const pack = measureParsedQuantity(parseQuantity(packSize));
    if (pack?.dimension === 'volume') return servingsIn(pack.base, ml);
  }

  const grams = nutrition.servingGrams;
  if (grams === null || !(grams > 0)) return null;

  // A weight the person typed onto the panel outranks the source's string: they
  // read it off the packet in their hand, and it is stored as a mass, so it
  // needs no unit check beyond the panel's own basis.
  const typed = nutrition.packageGrams;
  if (typed && typed > 0) {
    return nutrition.basis === 'per100ml' ? null : servingsIn(typed, grams);
  }

  if (!packSize?.trim()) return null;
  const measured = measureParsedQuantity(parseQuantity(packSize));
  // A volume is accepted against a per-100ml panel only, for the reason
  // `panelMultiplier` gives: turning millilitres into grams needs a density
  // this app deliberately has not got.
  if (!measured) return null;
  if (measured.dimension === 'mass' && nutrition.basis === 'per100ml') return null;
  if (measured.dimension === 'volume' && nutrition.basis !== 'per100ml') return null;

  return servingsIn(measured.base, grams);
}

/**
 * A serving line's volume ("12 fl oz (355 mL)", "1 can (330ml)", "250 ml") as
 * millilitres, or null when it states none. A parenthesized amount is read
 * first, since that is where a packet puts the metric figure beside a count or
 * a US measure, then the whole line. A mass or a count ("2 cookies (30g)") is
 * not a volume and gives null: this never converts one to the other.
 */
export function servingMillilitres(servingText: string | null | undefined): number | null {
  const text = servingText?.trim();
  if (!text) return null;
  const inText = volumeInText(text);
  if (inText !== null) return inText;
  const candidates = [...text.matchAll(/\(([^)]*)\)/g)].map(m => m[1]);
  candidates.push(text);
  for (const candidate of candidates) {
    const measured = measureParsedQuantity(parseQuantity(candidate));
    if (measured?.dimension === 'volume' && Number.isFinite(measured.base) && measured.base > 0) {
      return Math.round(measured.base * 100) / 100;
    }
  }
  return null;
}

/**
 * A source's pack size ("227 g", "8 oz") as grams, or null when it is not a
 * plain mass ("500 ml", "6 bars", nothing). The panel sheet uses it to fill
 * Package weight from a scanned barcode, so a volume or a count is left for the
 * person rather than guessed at.
 */
export function packSizeGrams(packSize: string | null): number | null {
  if (!packSize?.trim()) return null;
  const measured = measureParsedQuantity(parseQuantity(packSize));
  if (!measured || measured.dimension !== 'mass') return null;
  return Number.isFinite(measured.base) && measured.base > 0 ? Math.round(measured.base * 100) / 100 : null;
}

/**
 * How many servings a package weighing `packageGrams` holds, to a tenth, or
 * null when it works out to less than one. The sheet that types the package
 * weight calls this too, so the line it shows is the number the scan offers.
 */
export function servingsIn(packageGrams: number, servingGrams: number): number | null {
  if (!(packageGrams > 0) || !(servingGrams > 0)) return null;
  const servings = packageGrams / servingGrams;
  if (!Number.isFinite(servings) || servings < 1) return null;
  return Math.round(servings * 10) / 10;
}

/**
 * The amounts worth offering as a tap, for a scanned package.
 *
 * Empty when the panel states no serving at all, which is a real case: a
 * per-100g panel with no serving weight can still be logged, but only by
 * typing an amount, and offering "1 serving" for it would be inventing the
 * serving.
 */
export function packageChoices(
  nutrition: FoodNutrition,
  packSize: string | null,
): PackageChoice[] {
  const out: PackageChoice[] = [];
  const grams = nutrition.servingGrams;
  const servingLabel = nutrition.servingText?.trim();

  if (nutrition.basis === 'perServing' || grams !== null || hasServingMl(nutrition)) {
    out.push({
      key: 'serving',
      // The packet's own words when it gave any, since that is what the person
      // is holding and can check against. "1 serving" only as the fallback —
      // and only as a prefix, not a repeat: some sources (Open Food Facts'
      // `serving_size`, notably) already write the word themselves, "1 serving
      // (80 g)", so prepending it again reads as "1 serving (1 serving (80
      // g))". A label that already says "serving" is shown as the source wrote
      // it; only one that's bare size/count words ("45g", "2 biscuits") gets
      // "1 serving" put in front of it.
      label: servingLabel
        ? (/serving/i.test(servingLabel) ? servingLabel : `1 serving (${servingLabel})`)
        : '1 serving',
      servings: 1,
    });
  }

  const perPack = servingsPerPackage(nutrition, packSize);
  if (perPack !== null && perPack > 1) {
    out.push({
      key: 'package',
      label: `The whole package (${trim(perPack)} servings)`,
      servings: perPack,
    });
  }
  return out;
}

/**
 * Shortcuts for part of a whole package: half, a third, a quarter. Derived from
 * the whole-package choice, so they exist exactly when it does (the pack size
 * and a serving weight are both stated). A part under one serving is left off,
 * since typing "0.5 serving" is as quick and the shortcut would be noise.
 */
export function packageFractions(whole: PackageChoice): PackageChoice[] {
  const parts: Array<{ key: PackageChoice['key']; word: string; of: number }> = [
    { key: 'half', word: 'Half', of: 2 },
    { key: 'third', word: 'A third', of: 3 },
    { key: 'quarter', word: 'A quarter', of: 4 },
  ];
  const out: PackageChoice[] = [];
  for (const part of parts) {
    const servings = Math.round((whole.servings / part.of) * 10) / 10;
    if (servings < 1) continue;
    out.push({ key: part.key, label: `${part.word} (${trim(servings)} servings)`, servings });
  }
  return out;
}

/**
 * What one serving of this panel is, in the packet's own words, for the line
 * that sits beside a "serving" unit. Null when there is no serving to describe.
 *
 * The scan sheet used to offer "1 serving (2 pastries with icing)" as a button
 * of its own, beside an amount field whose units included "serving" too: two
 * controls answering one question. The field is the control now, and this is
 * what the button was still for, which is saying how big a serving is.
 */
export function servingDescription(nutrition: FoodNutrition): string | null {
  const text = nutrition.servingText?.trim();
  // A source that already wrote the word ("1 serving (80 g)") is shown as it
  // wrote it, the same rule `packageChoices` applies to its label.
  if (text) return /serving/i.test(text) ? text : `1 serving is ${text}`;
  if (nutrition.servingGrams !== null && nutrition.servingGrams > 0) {
    return `1 serving is ${trim(nutrition.servingGrams)}g`;
  }
  if (hasServingMl(nutrition)) return `1 serving is ${trim(nutrition.servingMl!)}ml`;
  return null;
}

/** Whether the panel states its serving as a volume. */
export function hasServingMl(nutrition: FoodNutrition): boolean {
  return !!nutrition.servingMl && nutrition.servingMl > 0;
}

/**
 * What `servings` of a package works out to, as a panel of its own.
 *
 * The basis becomes `perServing` and the figures are the amounts actually
 * eaten, matching what `scalePanelToAmount` produces for a catalog food: an
 * entry records one helping rather than a food, so the scaling has happened by
 * the time anything reads it back.
 *
 * **The source is carried through unchanged**, because who declared the
 * underlying figures is exactly as true of the helping as of the packet. A
 * manufacturer's label scaled to two servings is still a manufacturer's label.
 */
export function packageHelping(
  nutrition: FoodNutrition,
  servings: number,
  label: string,
  now: Date = new Date(),
): FoodNutrition | null {
  if (!(servings > 0)) return null;
  // A per-100g panel is scaled through its own serving weight, so a helping
  // means the same thing whichever basis the source used.
  const perServing = nutrition.basis === 'perServing'
    ? 1
    : nutrition.servingGrams !== null && nutrition.servingGrams > 0
      ? nutrition.servingGrams / 100
      : nutrition.basis === 'per100ml' && hasServingMl(nutrition)
        ? nutrition.servingMl! / 100
        : null;
  if (perServing === null) return null;

  const amounts: FoodNutrition['amounts'] = {};
  for (const [key, amount] of Object.entries(nutrition.amounts)) {
    if (amount === undefined) continue;
    amounts[key as keyof typeof amounts] = round(amount * perServing * servings);
  }
  if (Object.keys(amounts).length === 0) return null;

  return {
    basis: 'perServing',
    servingGrams: nutrition.servingGrams === null ? null : round(nutrition.servingGrams * servings),
    ...(hasServingMl(nutrition) ? { servingMl: round(nutrition.servingMl! * servings) } : {}),
    servingText: label,
    amounts,
    source: nutrition.source,
    sourceId: nutrition.sourceId,
    // Dropped for `scalePanelToAmount`'s reason: a portion table describes the
    // food, and this describes a helping already measured out of it.
    portions: [],
    recordedAt: now.toISOString(),
  };
}

function round(amount: number): number {
  return Math.round(amount * 10) / 10;
}

function trim(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}

/**
 * Whether a scanned card's amount is one the person gave, so leaving the sheet
 * would lose it.
 *
 * `answer` is what was typed or picked, undefined for an untouched card, and
 * `opensOn` is the amount the card filled in for itself. A field cleared, or
 * typed back to what it opened on, holds nothing to lose.
 */
export function amountGiven(answer: string | undefined, opensOn: string | undefined): boolean {
  const typed = answer?.trim() ?? '';
  return typed !== '' && typed !== (opensOn?.trim() ?? '');
}
