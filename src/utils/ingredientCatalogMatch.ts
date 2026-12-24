import type { GroceryItem } from '../types';
import { AISLE_LEXICON } from './groceryAisles';
import { groceryNameKey, suggestShorterCatalogName } from './groceryParse';
import { pluralKeyVariants, resolvePluralKey } from './groceryPlural';
import { rankGrocerySuggestions } from './grocerySuggest';
import { itemKeyIndex } from './itemAliases';
import { varietyIndex } from './itemVarieties';
import { MIN_SIMILAR_LENGTH, withinOneEdit } from './textSimilar';

/**
 * What a recipe ingredient line resolves to in the grocery catalog, and — when
 * it resolves to nothing — what it probably meant.
 *
 * `RecipeIngredient.nameKey` has always been the bridge to the catalog, but it
 * is an *exact* key match and nothing else (see "the join is nameKey and
 * nothing else" in docs/arch/groceries.md). That is the right rule for the
 * join itself: it's a stored pointer every reader trusts, and widening it
 * would silently merge two shelf items for good. The cost is that a line one
 * character or one leading word away from something you already buy reads as a
 * brand-new ingredient, with nothing on screen saying otherwise — which is how
 * "skyr" looked like it was about to be created from scratch when it had been
 * in the catalog all along (#2061).
 *
 * So this module is deliberately the *other* half: everything the exact join
 * can't say, computed at read time, offered as a suggestion, and never written
 * anywhere on its own. Same division `matchWeight` already makes by keeping
 * plural tolerance in the suggestion layer rather than in `groceryNameKey`,
 * "where merging two shelf items would be permanent", and the same
 * surface-it-rather-than-solve-it call `splitAlternativeNames` and
 * `suggestShorterCatalogName` both make: the parse offers, a person confirms.
 *
 * **Nothing here writes.** Every caller resolves a suggestion the one way the
 * app already resolves them — by renaming the line to the catalog item's own
 * name (`commit(item.name)`, see `CatalogLinkPicker`), letting the existing
 * `nameKey` derivation take it from there. There is no second key field and
 * there must not be one.
 */

/**
 * Why a suggestion was offered. Carried for tests and for a caller that wants
 * to rank one kind above another; the UI copy is deliberately the same
 * sentence for all four, since "did you mean this" is the only question being
 * asked and naming the mechanism would explain the parser rather than the
 * ingredient.
 */
export type IngredientMatchReason =
  /** A leading word dropped, confirmed against the catalog — "cloves garlic" → "garlic". */
  | 'shorter'
  /** A catalog name is the opening words of this line — "greek yogurt plain" → "Greek yogurt". */
  | 'prefix'
  /** The autocomplete's own ranking, which is also where plural tolerance lives. */
  | 'ranked'
  /** One character out — "skir" → "Skyr". The only tier that tolerates a misspelling. */
  | 'similar'
  /**
   * The line is the singular or plural of a row you already have — "serrano
   * pepper" against Serrano peppers. Rides on `linked` rather than
   * `suggested`, the same call `variety` makes below and for the same reason:
   * the catalog itself resolves the pair to one row now (`catalogItemForKey`,
   * `groceryPlural.ts`), so there is nothing left to offer. Suggesting it was
   * the old behaviour and it was noise — a "did you mean" whose only answer
   * was a letter s, on every recipe line naming one of something.
   */
  | 'plural'
  /**
   * The line names a generic the catalog holds declared varieties of — "onion"
   * against a white onion carrying `varietyOfKey: 'onion'`. The one reason
   * that rides on `linked` rather than `suggested`: the line has crossed the
   * bridge (every shopping read resolves it through `itemVarieties.ts`), so
   * there is nothing to offer and nothing to rename — renaming it to the
   * variety is exactly the over-specifying this relation exists to avoid.
   */
  | 'variety'
  /**
   * The line is another name the catalog row lists for itself — "kombu"
   * against dashima's other names (`itemAliases.ts`). On `linked` for the
   * reason `plural` and `variety` are: the catalog resolves it, so there is
   * nothing to offer and nothing to rename.
   */
  | 'alias';

export type IngredientMatchKind =
  /** Exact `nameKey` hit, its singular/plural (`reason: 'plural'`), or a generic covered by its declared varieties (`reason: 'variety'`). */
  | 'linked'
  /** No exact hit, but something close enough to offer. */
  | 'suggested'
  /** Nothing in the catalog resembles it. The honest answer for most one-off ingredients. */
  | 'unknown';

export interface IngredientCatalogMatch {
  kind: IngredientMatchKind;
  /** The catalog row — the one it resolves to (`linked`) or the one being offered (`suggested`). */
  item: GroceryItem | null;
  /**
   * What to rename the line to in order to take the suggestion. The catalog
   * item's own name for every tier except `shorter`, which offers the trimmed
   * line — those two agree in practice (the trim is confirmed *against* a
   * catalog key) but the item's name carries the user's own capitalisation.
   */
  suggestedName: string | null;
  reason: IngredientMatchReason | null;
}

const NO_MATCH: IngredientCatalogMatch = {
  kind: 'unknown',
  item: null,
  suggestedName: null,
  reason: null,
};

/**
 * The longest catalog name that is the *opening words* of this line.
 *
 * "greek yogurt plain" → "greek yogurt", but "gree" → nothing: the boundary has
 * to fall on a space, or a catalog row called "egg" would claim "eggplant". The
 * word-boundary test is the whole safety of this tier, and it's the reason this
 * is a separate pass rather than a `startsWith` inside the ranked one — the
 * autocomplete matches the other direction (catalog name *starts with* the
 * query), which is right for something typed a letter at a time and wrong for a
 * whole ingredient line that has already been typed in full.
 *
 * Longest wins, so a catalog holding both "yogurt" and "greek yogurt" offers the
 * more specific one.
 */
function longestPrefixItem(
  key: string,
  items: readonly GroceryItem[]
): GroceryItem | null {
  let best: GroceryItem | null = null;
  for (const item of items) {
    if (!item.nameKey || item.nameKey.length >= key.length) continue;
    if (!key.startsWith(`${item.nameKey} `)) continue;
    if (!best || item.nameKey.length > best.nameKey.length) best = item;
  }
  return best;
}

/**
 * True when `itemKey` is `key` (or its singular/plural, per `pluralKeyVariants`
 * — "avocados" reaching "avocado oil") plus one or more trailing words. The
 * ranked/similar tiers below exist to catch a line spelled a little
 * differently from the *same* product ("bananas" for "banana", "skir" for
 * "Skyr"), not to guess a more specific, different product from a shorter
 * one: a recipe calling for whole avocados isn't asking for avocado oil, and
 * an "onion" line isn't asking for onion powder. Same word-boundary
 * discipline `longestPrefixItem` already applies in the opposite direction,
 * where the catalog name is the shorter one.
 */
function isWordExtension(key: string, itemKey: string): boolean {
  if (itemKey.startsWith(`${key} `)) return true;
  return pluralKeyVariants(key).some(variant => itemKey.startsWith(`${variant} `));
}

/**
 * Whether a catalog row is a different food that merely ends in the line's
 * words ("peanut butter" for the line "butter", "coconut milk" for "milk").
 * Offering it would let accepting declare Butter covers peanut butter, a
 * lasting claim. The test is the aisle lexicon: a compound filed in another
 * aisle than the bare word is another food, while "greek yogurt" beside
 * "yogurt" shares one and stays a variety. A line the lexicon doesn't know
 * can't be told apart this way, so it is left alone.
 */
function isOtherFoodEndingInLine(key: string, itemKey: string): boolean {
  if (!itemKey.includes(' ')) return false;
  const itemAisle = AISLE_LEXICON[itemKey];
  if (itemAisle === undefined) return false;
  const spellings = [key, ...pluralKeyVariants(key)];
  if (!spellings.some(variant => itemKey.endsWith(` ${variant}`))) return false;
  const lineAisle = spellings.map(variant => AISLE_LEXICON[variant]).find(aisle => aisle !== undefined);
  return lineAisle !== undefined && lineAisle !== itemAisle;
}

/**
 * The one catalog row within a single edit, or null when there is none — or
 * when there are several.
 *
 * Ambiguity is refused rather than ranked. A tie means the evidence points two
 * ways at once ("lime" against a catalog holding both "line" and "limes"), and
 * a suggestion that picks one is a coin flip presented as a correction. The
 * ranked tier above already ran, so anything genuinely familiar has had its
 * chance to win on frequency first.
 */
function uniqueSimilarItem(
  key: string,
  items: readonly GroceryItem[]
): GroceryItem | null {
  if (key.length < MIN_SIMILAR_LENGTH) return null;
  let found: GroceryItem | null = null;
  for (const item of items) {
    if (item.nameKey.length < MIN_SIMILAR_LENGTH) continue;
    if (!withinOneEdit(key, item.nameKey)) continue;
    if (found) return null;
    found = item;
  }
  return found;
}

/**
 * One line against the catalog.
 *
 * The tiers are tried strongest-evidence first, and each one is something the
 * app already trusts somewhere else: an exact key (the join itself), its own
 * singular or plural (`groceryPlural.ts`, which is what the catalog's
 * find-or-insert resolves through), a confirmed leading-word trim
 * (`suggestShorterCatalogName`), a whole-word
 * prefix, the autocomplete's own ranking (`rankGrocerySuggestions`, which
 * carries plural tolerance), and finally a single character's difference.
 *
 * `byKey` is passed in rather than derived so the batch call below builds it
 * once for a recipe's worth of lines.
 */
function matchOne(
  name: string,
  items: readonly GroceryItem[],
  byKey: ReadonlyMap<string, GroceryItem>,
  varieties: ReadonlyMap<string, GroceryItem[]>,
  now: Date
): IngredientCatalogMatch {
  const key = groceryNameKey(name);
  if (!key) return NO_MATCH;

  const exact = byKey.get(key);
  if (exact) {
    return { kind: 'linked', item: exact, suggestedName: null, reason: exact.nameKey === key ? null : 'alias' };
  }

  // One plural apart is the same shelf item, and the catalog now agrees —
  // adding this line resolves to that row rather than minting a near-duplicate
  // (`catalogItemForKey`). So the line has crossed the bridge: no badge, and
  // nothing to rename. Ambiguity is refused inside `resolvePluralKey`, which
  // drops the line through to the suggestion tiers below rather than guessing.
  const pluralKey = resolvePluralKey(key, byKey.keys());
  const plural = pluralKey ? byKey.get(pluralKey) : undefined;
  if (plural) return { kind: 'linked', item: plural, suggestedName: null, reason: 'plural' };

  // Identity, not pantry state: whether any variety is actually on hand is the
  // shopping reads' question, asked at shop time. Here a declaration alone
  // means the line resolves, so the badge and the "did you mean" both stand
  // down. First declared variety in catalog order, the same first-wins rule
  // `indexByKey` uses.
  const covered = varieties.get(key)?.[0];
  if (covered) return { kind: 'linked', item: covered, suggestedName: null, reason: 'variety' };

  const suggest = (item: GroceryItem, reason: IngredientMatchReason): IngredientCatalogMatch => ({
    kind: 'suggested',
    item,
    suggestedName: item.name,
    reason,
  });

  // A compound the aisle lexicon knows as a food in its own right ("peanut
  // butter", "coconut milk", "garlic powder") is not a longer way of writing a
  // shorter catalog name, so the two tiers that trim words off it stand down:
  // they offered Butter, Milk and Garlic, and accepting rewrote the line.
  const ownCompound = key.includes(' ') && AISLE_LEXICON[key] !== undefined;

  const shorter = ownCompound ? null : suggestShorterCatalogName(name, new Set(byKey.keys()));
  if (shorter) {
    const item = byKey.get(groceryNameKey(shorter));
    if (item) return suggest(item, 'shorter');
  }

  const prefix = ownCompound ? null : longestPrefixItem(key, items);
  if (prefix) return suggest(prefix, 'prefix');

  // Two, so a tie can be *seen*. The autocomplete's sort falls through to name
  // length and then the alphabet once the scores agree, which is a fine order
  // for a picker showing every match and no basis at all for a correction
  // offered as the answer: a catalog holding White onion and Red onion scores
  // both identically for "onion" and would badge one of them, silently, with
  // nothing saying the other exists. Same refusal `uniqueSimilarItem` makes one
  // tier down, for the same reason — and the tiers below still get their turn,
  // which is the point of refusing rather than returning NO_MATCH here.
  const candidates = items.filter(
    item => !isWordExtension(key, item.nameKey) && !isOtherFoodEndingInLine(key, item.nameKey)
  );

  const ranked = rankGrocerySuggestions(name, candidates, now, 2);
  const decisive = ranked.length > 0 && (ranked.length === 1 || ranked[0].score > ranked[1].score);
  if (decisive) return suggest(ranked[0].item, 'ranked');

  const similar = uniqueSimilarItem(key, candidates);
  if (similar) return suggest(similar, 'similar');

  return NO_MATCH;
}

/** One ingredient line against the catalog. See `matchOne`. */
export function matchIngredientToCatalog(
  name: string,
  items: readonly GroceryItem[],
  now: Date
): IngredientCatalogMatch {
  return matchOne(name, items, indexByKey(items), varietyIndex(items), now);
}

function indexByKey(items: readonly GroceryItem[]): Map<string, GroceryItem> {
  // Primary names first, then each item's other names (`itemKeyIndex`), so a
  // catalog that somehow holds two rows with one key resolves the way
  // `catalogItem`'s own `.find` always has.
  return itemKeyIndex(items);
}

/**
 * A recipe's worth of lines in one pass, in the order given.
 *
 * The key index is built once here rather than per line — a recipe of thirty
 * ingredients against a catalog of several hundred rows is a screenful of
 * badges, computed on every render of the ingredient list.
 */
export function matchIngredientsToCatalog(
  names: readonly string[],
  items: readonly GroceryItem[],
  now: Date
): IngredientCatalogMatch[] {
  const byKey = indexByKey(items);
  const varieties = varietyIndex(items);
  return names.map(name => matchOne(name, items, byKey, varieties, now));
}

export interface CatalogMatchSummary {
  total: number;
  linked: number;
  suggested: number;
  unknown: number;
}

/**
 * The counts a header line reads out ("12 ingredients", "9 in your grocery catalog").
 *
 * Separate from the matches themselves because the summary is what makes the
 * bridge visible *without* a glyph on every row: the per-line badge is reserved
 * for lines with something to act on, so the count is the only place a recipe
 * that is entirely, healthily matched says so.
 */
export function catalogMatchSummary(
  matches: readonly IngredientCatalogMatch[]
): CatalogMatchSummary {
  let linked = 0;
  let suggested = 0;
  for (const match of matches) {
    if (match.kind === 'linked') linked++;
    else if (match.kind === 'suggested') suggested++;
  }
  return {
    total: matches.length,
    linked,
    suggested,
    unknown: matches.length - linked - suggested,
  };
}
