import type { GroceryItem, ItemProduct, ItemSubLink } from '../types';
import { parseQuantity, rationalToNumber, unitKey } from './quantity';
import { scaleQuantity } from './recipeScale';
import { unitFactor } from './unitConvert';
import { probablyHaveReason } from './grocerySuggest';
import { factLines } from './factLines';

/**
 * Substitutes — the read side of the item-to-item links.
 *
 * Pure, so itemSubs.test.ts pins it and the wording rules live in one
 * place. The two rules that matter, restated from ItemSubLink:
 *
 * - **Directional.** A link says "instead of `itemId`, use `subItemId`", and
 *   nothing here reads one backwards. The both-ways case is two rows, which is
 *   what `isMutual` reports rather than inferring.
 * - **Resolve-or-shrug.** A link whose other half is gone is dropped, exactly
 *   as `shopsForItem` drops a link to a missing store. The delete cascade
 *   already takes those rows, so this is belt-and-braces for a restored backup
 *   or a half-applied sync payload — not the mechanism.
 *
 * Nothing here decides *whether* a substitute should be shown. That rule lives
 * with the callers, and it is deliberately strict: a substitute is surfaced
 * only where there's a reason to believe it would help — the user asked, the
 * store was marked as not stocking the original, or the original is marked
 * "out of it" and the substitute is on hand. `probablyHaveReason` returning
 * null is the default state of nearly every item, so reading that as "you
 * haven't got this" would caption the whole app on nothing.
 */

/** A resolved substitute: the link, plus the item it names. */
export interface Substitute {
  link: ItemSubLink;
  item: GroceryItem;
  /**
   * True when the reverse link exists too — the user ticked "both ways", or
   * wrote each direction by hand. Reported rather than stored: two rows is the
   * representation, and a flag would be a second thing to keep in step.
   */
  isMutual: boolean;
}

/**
 * What you'd use instead of this item, oldest first.
 *
 * Creation order rather than a ranking: there is nothing to rank by — no counts
 * and no observations, since nothing infers a link — and re-sorting a list the
 * user authored by hand is how it stops being the list they wrote.
 */
export function substitutesFor(
  itemId: string,
  links: readonly ItemSubLink[],
  items: readonly GroceryItem[]
): Substitute[] {
  const byId = new Map(items.map(i => [i.id, i]));
  const has = (a: string, b: string) =>
    links.some(l => l.itemId === a && l.subItemId === b);

  return links
    .filter(l => l.itemId === itemId && byId.has(l.subItemId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(l => ({
      link: l,
      item: byId.get(l.subItemId)!,
      isMutual: has(l.subItemId, l.itemId),
    }));
}

/**
 * The items this one stands in *for* — the reverse read.
 *
 * Same shape, and it exists because the link is directional: recording
 * "instead of butter, margarine" has to be visible from margarine too, or the
 * only way to find out what a row is doing in the table is to open every other
 * row in the catalog.
 */
export function substituteForItems(
  subItemId: string,
  links: readonly ItemSubLink[],
  items: readonly GroceryItem[]
): Substitute[] {
  const byId = new Map(items.map(i => [i.id, i]));
  const has = (a: string, b: string) =>
    links.some(l => l.itemId === a && l.subItemId === b);

  return links
    .filter(l => l.subItemId === subItemId && byId.has(l.itemId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(l => ({
      link: l,
      item: byId.get(l.itemId)!,
      isMutual: has(l.subItemId, l.itemId),
    }));
}

/**
 * How many substitutes a collapsed row can name before it has to count them
 * instead. Two is what fits: "Garlic powder, garlic paste" nearly fills the
 * row at 390pt, and `disclosureValue` renders `numberOfLines={1}`, so a third
 * name truncates mid-word.
 */
const NAME_LIMIT = 2;

/**
 * The sub-line under one substitute, wherever it's listed with room for a
 * qualification — the item sheet's Substitutes field, and the substitutes
 * sheet's "already recorded" rows.
 *
 * Order is what would change a decision first. `onHand` (the caller's
 * `probablyHaveReason`) leads where it's passed, because whether you've got
 * the thing is what settles "use it instead" at the shelf; then the standing
 * swap, stated as what it does rather than as the setting's name, since it's
 * the one part here that changes what a recipe shops for. The caveats follow.
 *
 * Empty when there's nothing to qualify — a bare link with no note, ratio,
 * reverse row or standing flag is fully described by the name above it.
 */
export function describeSubstituteLink(
  sub: Substitute,
  onHand: string | null = null
): string[] {
  const ratio = sub.link.ratioFrom && sub.link.ratioTo
    ? `${sub.link.ratioFrom} → ${sub.link.ratioTo}`
    : null;
  return [
    ...factLines([
      onHand,
      sub.link.standing && 'always used instead',
      sub.link.either && 'either one',
      ratio,
    ]),
    // The note keeps the case it was typed in.
    ...(sub.link.note ? [sub.link.note] : []),
    // Either one is both ways by construction, so saying so twice is noise.
    ...(sub.isMutual && !sub.link.either ? ['Both ways'] : []),
  ];
}

/**
 * "Margarine", "Margarine, ghee" or "3 substitutes".
 *
 * One helper because more than one surface has to name a substitute in a
 * sentence, and a second phrasing is a second thing to keep true. Same call
 * `describeComponents` makes about falling back to a count.
 */
export function describeSubstitutes(subs: readonly Substitute[]): string | null {
  if (subs.length === 0) return null;
  if (subs.length <= NAME_LIMIT) return subs.map(s => s.item.name).join(', ');
  return `${subs.length} substitutes`;
}

/**
 * A recipe line's quantity, converted through a ratio — `substituteQuantity`
 * for `"3 cloves"` through `1 clove → 1/4 tsp` is `"3/4 tsp"`.
 *
 * The refuse-and-flag shape every other quantity computation in this app
 * uses (`ScaledQuantity`, `mergeQuantities`): `converted` is false whenever
 * `text` is the *line's own* quantity, untouched.
 */
export interface SubstitutedQuantity {
  /** What to render. The line's own quantity, verbatim, whenever `converted` is false. */
  text: string;
  converted: boolean;
}

/**
 * Applies a ratio to a recipe line's quantity — composing `recipeScale`'s
 * existing machinery rather than reimplementing exact-rational arithmetic: a
 * ratio is nothing but a scale factor (how many multiples of `ratioFrom` the
 * line names), and applying that factor to `ratioTo` is exactly what
 * `scaleQuantity` already does — exact-rational multiply, unit inflection,
 * the container refusals, all of it.
 *
 * Two refusals, both verbatim-and-flagged like every other quantity refusal
 * in this app:
 *
 * - **The line's amount doesn't parse** ("a pinch of garlic") — `scaleQuantity`
 *   rule 3, restated: nothing here guesses at what "a pinch" means.
 * - **The units don't match**, compared through `unitKey` so inflections land
 *   on one entry. A ratio written *per clove* applies to "3 cloves" and
 *   **not** to "1 bulb" — this is the load-bearing refusal. Silently
 *   rendering ¼ tsp for a whole bulb is the failure that would make the
 *   feature untrustworthy. Both sides must actually carry a unit: two bare
 *   counts matching on "" would apply a per-clove ratio to a line that never
 *   named a unit at all.
 *
 * **Matching is not the same question as being written in the same word**,
 * which is what that second refusal used to test and the reason a ratio
 * written per tsp sat out every line a recipe wrote in tbsp. A tablespoon is
 * three teaspoons — not approximately, exactly — so a line measured in one
 * sibling of the ratio's own unit is measured in the ratio's unit, and
 * refusing it was refusing arithmetic the app is certain of. `unitFactor`
 * draws that line: same dimension, same system, so the whole conversion stays
 * exact and the clove-versus-bulb refusal is untouched, since a count word is
 * on nobody's table and converts to nothing (see unitConvert for why crossing
 * to ml is a different question and still refused).
 */
export function substituteQuantity(
  lineQuantity: string,
  ratioFrom: string,
  ratioTo: string
): SubstitutedQuantity {
  const text = lineQuantity.trim();
  const unchanged: SubstitutedQuantity = { text, converted: false };
  if (!text) return unchanged;

  const line = parseQuantity(text);
  const from = parseQuantity(ratioFrom);
  if (line.amount === null || from.amount === null) return unchanged;
  // A range ("1 to 2 tbsp") on either side names two amounts; applying the
  // ratio to the low end alone would silently drop the high end.
  if (line.rangeMax || from.rangeMax) return unchanged;
  const fromValue = rationalToNumber(from.amount);
  if (fromValue === 0) return unchanged;
  if (!line.rest || !from.rest) return unchanged;

  // Compared on the *whole* tail rather than the unit word alone: a ratio has
  // to agree with the entire measurement it was written against, so
  // "3 cloves, minced" doesn't quietly take a per-clove ratio.
  //
  // Failing that, the same measurement said in a sibling unit — "1 tbsp"
  // against a ratio written per "1/4 tsp", which is three of them. Only when
  // both sides are a bare `amount unit` with nothing after them: `trailing` is
  // where the prose goes, so requiring it empty is how the whole-tail rule
  // above survives the second chance. It's also what keeps a container out —
  // "14 oz can" trails " can", so the size of a tin is never read as a weight
  // to convert.
  const bareUnits = !line.trailing.trim() && !from.trailing.trim();
  const perRatioUnit = unitKey(line.rest) === unitKey(from.rest)
    ? 1
    : bareUnits ? unitFactor(line.rest, from.rest) : null;
  if (perRatioUnit === null) return unchanged;

  const factor = (rationalToNumber(line.amount) * perRatioUnit) / fromValue;

  // scaleQuantity treats an exact 1× as a no-op and reports it unscaled —
  // right for its own callers (nothing to do), wrong here: an exact 1× means
  // the line names precisely one `ratioFrom`, so the converted amount is
  // `ratioTo` itself, verbatim — and that *is* a real conversion, not a
  // refusal. (Every other factor is safe to hand to scaleQuantity as-is: its
  // own denominator search absorbs the float noise from the division above,
  // the same tolerance mergeQuantities already leans on.)
  if (factor === 1) {
    if (parseQuantity(ratioTo).amount === null) return unchanged;
    return { text: ratioTo.trim(), converted: true };
  }

  // scaleQuantity's own `text` on refusal is `ratioTo` verbatim — right for
  // its own callers (the thing they asked to scale), wrong for this one: on
  // refusal this function's contract is to hand back the *line's* quantity
  // untouched, not the unusable ratio.
  const scaled = scaleQuantity(ratioTo, factor);
  return scaled.scaled ? { text: scaled.text, converted: true } : unchanged;
}

/**
 * The substitutes for an item that the app currently thinks you have.
 *
 * **Both halves have to be known**, which is what keeps this quiet: a link
 * whose substitute the app has no pantry opinion about says nothing, the same
 * silence rule `tripMarkerFor` runs on. `probablyHaveReason` is the single
 * source of the "have it" opinion — an explicit assertion, a staple, or the
 * cadence guess — and this deliberately adds no second rule of its own. In
 * particular it doesn't drop a substitute that's on the shopping list: an item
 * can be both recently bought and back on the list, and `KitchenScreen` already
 * treats that as on hand.
 */
export function substitutesOnHand(
  itemId: string,
  links: readonly ItemSubLink[],
  items: readonly GroceryItem[],
  now: Date,
  products: readonly ItemProduct[]
): Substitute[] {
  return substitutesFor(itemId, links, items).filter(
    s => probablyHaveReason(s.item, now, products) !== null
  );
}

/**
 * "you have margarine" — why a row you still need to buy is worth a second
 * look before you go.
 *
 * One function owning the phrasing, the way `describeShops` does, because the
 * same sentence is wanted at the shelf and on a recipe row. Plain and literal:
 * what's in the cupboard, not a rescue.
 *
 * Lower-cased and joined with "or" up to the same two-name limit the collapsed
 * summary uses, then a count — this lands in a row subtitle, which is one line.
 */
export function describeSubstitutesOnHand(subs: readonly Substitute[]): string | null {
  if (subs.length === 0) return null;
  if (subs.length <= NAME_LIMIT) {
    return `you have ${subs.map(s => s.item.name.toLowerCase()).join(' or ')}`;
  }
  return `you have ${subs.length} substitutes`;
}

/**
 * What the finish-shopping sheet's "got something else instead?" follow-up is
 * allowed to write — a rule restated here so it's covered by a test rather
 * than trusted to the sheet.
 *
 * `substituteFor` maps an item id to what the trip answered for it, and
 * `rememberedIds` names the rows whose answer the person chose to keep. What
 * came home on one trip is not a standing substitute (they didn't have tofu, so
 * seitan came home), so an answer is written as a link only when it was ticked
 * to be remembered. A row survives only if it is **all** of: ticked
 * unavailable, answered, and remembered. An unticked row's answer (stale from
 * before it was un-ticked) is dropped, and so is a row with no answer or no
 * tick to remember it: skipping the follow-up is silent, the same rule the
 * unavailable ticks themselves follow.
 */
export function resolveShoppingSubstitutes(
  unavailableIds: readonly string[],
  substituteFor: Readonly<Record<string, string>>,
  rememberedIds: readonly string[]
): Array<{ itemId: string; subItemId: string }> {
  const unavailable = new Set(unavailableIds);
  const remembered = new Set(rememberedIds);
  return Object.entries(substituteFor)
    .filter(([itemId, subItemId]) => unavailable.has(itemId) && remembered.has(itemId) && !!subItemId)
    .map(([itemId, subItemId]) => ({ itemId, subItemId }));
}
