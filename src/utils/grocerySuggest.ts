import { format } from 'date-fns/format';
import type { GroceryItem, ItemProduct } from '../types';
import { FROZEN_REASON, RUNNING_LOW_REASON, THAWED_PORTION_REASON, isPortionBox } from '../types';
import { groceryNameKey } from './groceryParse';
import { OTHER_AISLE } from './groceryAisles';
import { hasUserFacts } from './groceryFacts';
import { aliasIndex } from './itemAliases';

/**
 * Ranking and sectioning — the part that makes the catalog feel like it knows
 * you. Pure, so it's all pinned by grocerySuggest.test.ts.
 */

export interface GrocerySuggestion {
  item: GroceryItem;
  /** Already on the list. The row still adds (it's a no-op-plus-refresh), but it says so. */
  onList: boolean;
  /**
   * What the ranking actually scored — `matchWeight` × familiarity.
   *
   * Exposed for the one caller that has to know whether the ranking *decided*
   * anything: `ingredientCatalogMatch`'s ranked tier turns its top result into
   * a "did you mean" correction, and two candidates on an identical score mean
   * the sort fell through to name length and then the alphabet. Offering one of
   * those is the coin flip `uniqueSimilarItem` already refuses. Nothing renders
   * it, and the autocomplete itself ignores it — a picker showing every match
   * is right to take an arbitrary order.
   */
  score: number;
  /**
   * The other name the query matched, when that (and not the item's own name)
   * is why it was offered: "kombu" on the dashima row. Null for a match on the
   * name itself, so a row only says it when the typed word is not the one shown.
   */
  matchedName: string | null;
}

export interface GrocerySection {
  aisle: string;
  data: GroceryItem[];
}

export interface GroceryRecipeSection {
  /** Null for the catch-all bucket — see NO_RECIPE_LABEL. */
  recipeId: string | null;
  recipeTitle: string;
  data: GroceryItem[];
}

/**
 * Where a hand-typed item, or one classifyPlanned merged from more than one
 * recipe in a week (GroceryItem.sourceRecipeId null in both cases), lands in
 * buildGroceryRecipeSections — always last, same convention OTHER_AISLE uses.
 */
export const NO_RECIPE_LABEL = 'No recipe';

/**
 * A match on another name scores a hair under the same match on the item's own
 * name, so "ginger" still finds ginger root before the item that lists it as
 * another name. Small enough that it never reorders a 3/2/1 rung.
 */
const OTHER_NAME_FACTOR = 0.9;

const DAY_MS = 86_400_000;
/** Score halves every this many days since last purchase. */
const RECENCY_HALF_LIFE_DAYS = 30;

function daysBetween(later: Date, earlierIso: string | null): number {
  if (!earlierIso) return Infinity;
  const then = new Date(earlierIso).getTime();
  if (Number.isNaN(then)) return Infinity;
  return Math.max(0, (later.getTime() - then) / DAY_MS);
}

/**
 * How well a stored name matches what's been typed so far. 3/2/1 rather than
 * a fuzzy score because a grocery query is two or three characters and the
 * ranking below (frequency × recency) is what actually needs to decide — an
 * elaborate match score would drown it.
 */
export function matchWeight(nameKey: string, queryKey: string): number {
  if (!queryKey) return 0;
  if (nameKey.startsWith(queryKey)) return 3;
  // Word-start: "goat cheese" for a "ch" query.
  if (nameKey.includes(` ${queryKey}`)) return 2;
  if (nameKey.includes(queryKey)) return 1;
  // Plural tolerance lives HERE and not in groceryNameKey, where merging two
  // shelf items would be permanent. Typing "banana" should still find
  // "bananas"; getting it wrong here costs one keystroke.
  // The length guard is load-bearing: a bare "s" has an empty stem, and
  // `startsWith('')` is true of every name in the catalog — so typing the first
  // letter of "spinach" offered bread, eggs and everything else at weight 2,
  // ranked purely by familiarity. A one-character query has no plural to be
  // tolerant of.
  //
  // The stem has to end a word of the name. As a bare prefix, "peas" found
  // Peanut butter and Pears, "eggs" Eggplant and "nuts" Nutmeg, and this
  // weight also feeds ingredientCatalogMatch's "did you mean" offer, where
  // that's a recipe line rewritten rather than a keystroke.
  if (queryKey.length > 1 && queryKey.endsWith('s')) {
    const stem = queryKey.slice(0, -1);
    if (nameKey === stem || nameKey.startsWith(`${stem} `)) return 2;
  }
  if (nameKey.startsWith(`${queryKey}s`)) return 3;
  // Last, and under every rung above it: the query's words found on the name in
  // some other order, which is what lets "butter peanut" reach "Peanut butter".
  // A run of characters the user actually typed is the stronger signal, so this
  // can only ever decide between names that nothing above matched at all —
  // which is also why the weight is flat rather than another ladder. The file's
  // own reasoning applies unchanged: with a two- or three-character query it is
  // frequency × recency that has to decide, and a finer score here would drown
  // it. Every word is put through the rungs above on its own, so a word matches
  // on exactly the terms a one-word query would (one word cannot split again,
  // so the recursion is one deep). The plural rung is anchored to the start of
  // the name, which is unchanged here: it answers for a word only where it
  // would have answered for the whole query.
  const words = queryKey.split(' ');
  if (words.length > 1 && words.every(word => matchWeight(nameKey, word) > 0)) return 0.5;
  return 0;
}

function recencyScore(item: GroceryItem, now: Date): number {
  const days = daysBetween(now, item.lastPurchasedAt ?? item.lastAddedAt);
  if (days === Infinity) return 0.5; // never bought and never re-added
  return 0.5 ** (days / RECENCY_HALF_LIFE_DAYS);
}

function familiarity(item: GroceryItem, now: Date): number {
  const frequency = 1 + Math.log1p(item.purchaseCount);
  return frequency * recencyScore(item, now);
}

/**
 * Autocomplete. Frequency × recency, halving monthly — what puts milk above
 * the mustard you bought once in March.
 *
 * Items already on the list rank normally rather than being filtered out:
 * seeing "Milk — On list" is the answer to "did I already add that?", and
 * hiding it just makes you type the whole word to find out.
 */
export function rankGrocerySuggestions(
  query: string,
  items: readonly GroceryItem[],
  now: Date,
  limit = 5,
  /**
   * The trolley the `onList` flag is about — see `onListIn`. Last, and
   * optional, because two of the four callers rank the catalog without ever
   * reading the flag (`CatalogLinkPicker`, `ingredientCatalogMatch`), and "in
   * some trolley" is the honest answer for them rather than a list they'd have
   * to invent. `trolleyStateFor` (`groceryLists.ts`) builds one.
   */
  inTrolley?: ReadonlySet<string> | ReadonlyMap<string, unknown>
): GrocerySuggestion[] {
  const queryKey = groceryNameKey(query);
  if (!queryKey) return [];

  // Only names that resolve to one item count (`aliasIndex` leaves out a name
  // that is some item's own, or that two items both claim), so a row is never
  // offered for a word the rest of the app would not resolve to it.
  const otherKeys = new Map<string, string[]>();
  for (const [key, owner] of aliasIndex(items)) {
    const keys = otherKeys.get(owner.id);
    if (keys) keys.push(key); else otherKeys.set(owner.id, [key]);
  }

  return items
    .map(item => {
      let weight = matchWeight(item.nameKey, queryKey);
      let matchedKey: string | null = null;
      for (const key of otherKeys.get(item.id) ?? []) {
        const viaOther = matchWeight(key, queryKey) * OTHER_NAME_FACTOR;
        if (viaOther > weight) { weight = viaOther; matchedKey = key; }
      }
      return { item, weight, matchedKey };
    })
    .filter(x => x.weight > 0)
    .map(x => ({ ...x, score: x.weight * familiarity(x.item, now) }))
    .sort((a, b) =>
      b.score - a.score ||
      a.item.name.length - b.item.name.length ||
      a.item.name.localeCompare(b.item.name)
    )
    .slice(0, limit)
    .map(x => ({
      item: x.item,
      onList: onListIn(x.item, inTrolley),
      score: x.score,
      matchedName: x.matchedKey === null
        ? null
        : (x.item.otherNames ?? []).find(name => groceryNameKey(name) === x.matchedKey) ?? null,
    }));
}

/**
 * Whether a row is in the trolley the caller means.
 *
 * `undefined` is "any list at all", which is the right reading for a caller
 * with no list in mind — and it falls back to `item.onList`, which since
 * separate lists is the *home* list rather than all of them (see
 * `GroceryItem.onList`). That is the honest answer here: the two callers that
 * pass nothing never read the flag.
 */
function onListIn(
  item: GroceryItem,
  inTrolley: ReadonlySet<string> | ReadonlyMap<string, unknown> | undefined
): boolean {
  if (inTrolley === undefined) return item.onList;
  return inTrolley.has(item.id);
}

/**
 * The "you buy this every week" shelf. Only things not currently on the list —
 * offering to add what's already there is the one thing this sheet must not do.
 *
 * `inTrolley` says which list "already there" is about, and passing it matters
 * more here than in the ranker above: a staple sitting on your list at home is
 * exactly what you want offered while you're stocking a rental kitchen, and
 * reading `onList` bare would hide it. Omitted, this stays the home list.
 */
/**
 * What the add field offers before anything is typed: the things bought most
 * and most lately that aren't on the list now, the "buy again" a person would
 * otherwise type from memory. Only items bought at least once, so a catalog
 * row that was only ever looked at doesn't pass for a habit.
 */
export function buyAgainItems(
  items: readonly GroceryItem[],
  now: Date,
  limit = 5,
  inTrolley?: ReadonlySet<string> | ReadonlyMap<string, unknown>,
): GroceryItem[] {
  return rankedCatalogItems(items.filter(i => i.purchaseCount > 0), now, limit, inTrolley);
}

export function rankedCatalogItems(
  items: readonly GroceryItem[],
  now: Date,
  limit = 40,
  inTrolley?: ReadonlySet<string> | ReadonlyMap<string, unknown>
): GroceryItem[] {
  return items
    .filter(i => !onListIn(i, inTrolley))
    .map(item => ({ item, score: familiarity(item, now) }))
    .sort((a, b) =>
      b.score - a.score ||
      a.item.name.localeCompare(b.item.name)
    )
    .slice(0, limit)
    .map(x => x.item);
}

/**
 * Buckets already keyed by aisle, emitted in walk order — the shopping list's
 * rule, shared with `kitchenInventory.buildKitchenSections` so the two can't
 * come to disagree about where an unplaced aisle goes.
 */
export function sectionsInAisleOrder<T>(
  byAisle: Map<string, T[]>,
  aisleOrder: readonly string[],
  compare: (a: T, b: T) => number
): { aisle: string; data: T[] }[] {
  const remaining = new Map(byAisle);
  const sections: { aisle: string; data: T[] }[] = [];
  for (const aisle of aisleOrder) {
    const data = remaining.get(aisle);
    if (!data || data.length === 0) continue;
    sections.push({ aisle, data: [...data].sort(compare) });
    remaining.delete(aisle);
  }
  // An aisle the order has never heard of still has to render — dropping it
  // would make its items invisible rather than merely misplaced.
  for (const [aisle, data] of remaining) {
    sections.push({ aisle, data: [...data].sort(compare) });
  }
  return sections;
}

/**
 * The shopping list, cut into aisles in walk order.
 *
 * `cartHoldIds` is where the in-cart hold resolves: a just-checked row stays
 * struck-through in its own aisle for the length of the hold, so the tap is
 * visibly acknowledged where your eye already is, and only then sinks into the
 * "In cart" section. Same reasoning as completionHoldIds on Today — a row that
 * vanishes the instant you tap it reads as "did that work?".
 */
export function buildGrocerySections(
  items: readonly GroceryItem[],
  aisleOrder: readonly string[],
  cartHoldIds: readonly string[] = []
): { sections: GrocerySection[]; inCart: GroceryItem[]; remaining: number } {
  const held = new Set(cartHoldIds);
  const onList = items.filter(i => i.onList);

  const byAisle = new Map<string, GroceryItem[]>();
  const inCart: GroceryItem[] = [];

  for (const item of onList) {
    if (item.checked && !held.has(item.id)) {
      inCart.push(item);
      continue;
    }
    const aisle = item.aisle || OTHER_AISLE;
    const bucket = byAisle.get(aisle);
    if (bucket) bucket.push(item);
    else byAisle.set(aisle, [item]);
  }

  const bySortOrder = (a: GroceryItem, b: GroceryItem) =>
    a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

  const sections = sectionsInAisleOrder(byAisle, aisleOrder, bySortOrder);

  inCart.sort(bySortOrder);

  return {
    sections,
    inCart,
    remaining: onList.filter(i => !i.checked).length,
  };
}

/**
 * The other lens on the same list: cut into recipes instead of aisles, off
 * GroceryItem.sourceRecipeId/sourceRecipeTitle — a snapshot stamped once at
 * creation (see useGroceryStore.newItemRow), not a live lookup, so a section
 * still names its recipe correctly even after that recipe is renamed or
 * deleted. Sections are sorted by title, with the no-recipe bucket always
 * last; within a section, still the list's own sortOrder walk.
 *
 * The third lens, by store, is `buildGroceryStoreSections` in groceryShops.ts
 * rather than here: it reads the store links through `primaryShopFor`, and
 * groceryShops already imports this file (through groceryProduct), so the
 * other way round would be a require cycle.
 */
export function buildGroceryRecipeSections(
  items: readonly GroceryItem[],
  cartHoldIds: readonly string[] = []
): { sections: GroceryRecipeSection[]; inCart: GroceryItem[]; remaining: number } {
  const held = new Set(cartHoldIds);
  const onList = items.filter(i => i.onList);

  const byRecipe = new Map<string, { title: string; data: GroceryItem[] }>();
  const inCart: GroceryItem[] = [];

  for (const item of onList) {
    if (item.checked && !held.has(item.id)) {
      inCart.push(item);
      continue;
    }
    const key = item.sourceRecipeId ?? '';
    const title = item.sourceRecipeId ? item.sourceRecipeTitle || NO_RECIPE_LABEL : NO_RECIPE_LABEL;
    const bucket = byRecipe.get(key);
    if (bucket) bucket.data.push(item);
    else byRecipe.set(key, { title, data: [item] });
  }

  const bySortOrder = (a: GroceryItem, b: GroceryItem) =>
    a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

  const sections: GroceryRecipeSection[] = Array.from(byRecipe.entries())
    .map(([recipeId, { title, data }]) => ({
      recipeId: recipeId || null,
      recipeTitle: title,
      data: [...data].sort(bySortOrder),
    }))
    .sort((a, b) => {
      if (a.recipeId === null) return b.recipeId === null ? 0 : 1;
      if (b.recipeId === null) return -1;
      return a.recipeTitle.localeCompare(b.recipeTitle);
    });

  inCart.sort(bySortOrder);

  return {
    sections,
    inCart,
    remaining: onList.filter(i => !i.checked).length,
  };
}

/**
 * Catalog rows that look like typos or one-offs: carrying nothing anyone put
 * there, off the list, and untouched for a while.
 *
 * Surfaced as an *offer* inside the catalog, never swept automatically. The task
 * side gets away with an automatic purge because shake-to-undo exists;
 * groceries have no undo at all, so an automatic delete here is unrecoverable.
 *
 * **`hasUserFacts`, not `purchaseCount === 0`** (#1998). "Never bought" was
 * always too weak a test for an unrecoverable delete — it can't see a brand, a
 * store link or a substitute, and a row minted to hold one of those has no
 * purchases by definition. It went unnoticed while such rows were rare; they
 * are ordinary now that every row is a catalog row, so this uses the same
 * predicate `clearList` does.
 */
export function catalogPruneCandidates(
  items: readonly GroceryItem[],
  linked: ReadonlyMap<string, number>,
  now: Date,
  staleDays = 60,
  /**
   * The ids in *any* trolley (`listedAnywhere` in `groceryLists.ts`) — what the
   * real caller passes, because this is an unrecoverable delete and a row you
   * are about to buy for the rental is not an unused catalog row.
   *
   * Null falls back to `item.onList`, which since separate lists answers for
   * the home list alone (see `GroceryItem.onList`). That is the narrower
   * reading and so the wrong default in principle — but it is exactly what this
   * did before lists existed, and the alternative default (an empty set) would
   * silently offer to prune the whole list at home.
   */
  listed: ReadonlySet<string> | null = null
): GroceryItem[] {
  return items
    .filter(i =>
      !(listed ? listed.has(i.id) : i.onList) &&
      !hasUserFacts(i, linked) &&
      daysBetween(now, i.lastAddedAt ?? i.createdAt) >= staleDays
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ─── The pantry ─────────────────────────────────────────────────────────────
//
// "Probably have" — an item off the list that purchase history says is still
// around the kitchen. This is recencyScore turned around: instead of a smooth
// decay that ranks suggestions, it asks a binary question — has the time
// since the last purchase already passed how often *this specific item*
// usually gets bought again? A per-item cadence rather than one global window
// is the whole trick, and it's the one behaviour here that genuinely needs
// purchase history: milk and soy sauce can't share a number.

/**
 * Bought at least this many times before the item's *own* cadence is trusted
 * over the flat default below. One purchase on a year-old row divides out to a
 * 365-day cadence, which is not a number to assert anything from.
 */
const MIN_PURCHASES_FOR_CADENCE = 3;
/** The window for an item with no cadence worth trusting yet. */
const DEFAULT_ON_HAND_DAYS = 14;

/**
 * "Out of it" — any definitively-past timestamp suppresses probablyHaveReason's
 * guess below, so the exact value doesn't matter; a named constant beats a
 * bare `new Date(0)` re-typed at each call site and says why it's there.
 */
export const OUT_OF_IT_UNTIL = new Date(0).toISOString();

/**
 * How many days apart this item's purchases have averaged, or null when
 * there isn't enough to go on.
 *
 * The measured gap between purchases (`purchaseIntervalDays`, see
 * purchaseInterval.ts) whenever a trip has recorded one. Rows bought only
 * before that column existed fall back to `(now - createdAt) / purchaseCount`,
 * the old estimate, which overstates the gap for a row made long before its
 * first purchase and grows while nothing is bought. The next home trip that
 * buys the item replaces it with a measured gap.
 */
export function estimatedPurchaseCadenceDays(item: GroceryItem, now: Date): number | null {
  if (item.purchaseCount < 1) return null;
  if (item.purchaseIntervalDays != null && item.purchaseIntervalDays > 0) return item.purchaseIntervalDays;
  const ageDays = daysBetween(now, item.createdAt);
  if (ageDays <= 0) return null;
  return ageDays / item.purchaseCount;
}

/**
 * What `onHandUntil` currently asserts: `true` for an active "Got it", `false`
 * for "Out of it", `null` when there's no usable assertion and the cadence
 * guess gets to decide. One reading of the column, so `probablyHaveReason`
 * and the pantry list below can't drift on what a past or unparseable
 * timestamp means.
 */
export function onHandAssertion(item: Pick<GroceryItem, 'onHandUntil'>, now: Date): boolean | null {
  if (!item.onHandUntil) return null;
  const until = new Date(item.onHandUntil).getTime();
  if (Number.isNaN(until)) return null;
  if (until >= now.getTime()) return true;
  // A past stamp is only an answer when it's the "Out of it" sentinel. A
  // *lapsed* "Got it" is an assertion that has run out, not a claim to be out
  // of something — so it hands the question back to the purchase reading below
  // rather than suppressing it. Reading every past stamp as a negative is what
  // made a row whose window quietly expired show the "Out of it" pill lit, and
  // it's why GroceryItemSheet's "always OUT_OF_IT_UNTIL in practice" note had
  // stopped being true.
  return item.onHandUntil === OUT_OF_IT_UNTIL ? false : null;
}

/**
 * "Always have it", and not used up since: the standing fact, until the person
 * says "Out of it". Then it waits for the next purchase, which clears that mark
 * as it does for any item. Read this rather than the bare `isStaple` wherever
 * the question is "is there any here"; the bare flag still answers "is this
 * something they keep in", which is what a cost or a nutrition figure asks.
 */
export function isStapleOnHand(item: GroceryItem, now: Date): boolean {
  return item.isStaple && onHandAssertion(item, now) !== false;
}

/**
 * How long one purchase of this item is worth believing in — its own cadence
 * once there's enough history to trust one, a flat two weeks before that.
 *
 * The single window behind both halves of the pantry: how long a "Got it"
 * lasts (`defaultOnHandUntil`, measured from the tap) and how long a purchase
 * reads as on hand (`probablyHaveReason`, measured from the till). Two
 * anchors, deliberately — a tap and a purchase are different moments — but one
 * length, because "how long does this last" is one question, and answering it
 * in two places is how the two came to disagree: the guess wanted three
 * purchases before trusting a cadence and the assertion was happy with one.
 */
function onHandWindowDays(item: GroceryItem, now: Date): number {
  if (item.purchaseCount < MIN_PURCHASES_FOR_CADENCE) return DEFAULT_ON_HAND_DAYS;
  const cadence = estimatedPurchaseCadenceDays(item, now);
  return cadence !== null && cadence >= 1 ? cadence : DEFAULT_ON_HAND_DAYS;
}

/**
 * How much of the purchase window has gone by since the last purchase, as a
 * fraction (0 = bought just now, 1 = the window has run out). Infinity when
 * there is no purchase on record.
 *
 * Lives beside `onHandWindowDays` for the same reason `pantryGuessLapsedDays`
 * does: the window arithmetic has one owner. The pantry review deck reads it to
 * leave a purchase from a few hours ago alone.
 */
export function pantryGuessElapsedFraction(item: GroceryItem, now: Date): number {
  return daysBetween(now, item.lastPurchasedAt) / onHandWindowDays(item, now);
}

/**
 * How many days ago this item's *purchase reading* ran out — null when there
 * never was one to run out, or it hasn't yet.
 *
 * The event `pantryCheckTasks.ts` fires on. `probablyHaveReason` below stops
 * vouching for a purchase the moment `onHandWindowDays` is up, and it stops
 * *silently*: nothing is written, no row changes, the item simply drops out of
 * the pantry on the next read. That silence is right for the pantry (a guess
 * expiring is not news) and is exactly what a person can't see, which is why
 * the check offers to ask.
 *
 * It lives here rather than in the generator so the window arithmetic has one
 * owner. A second copy in the rules module would be free to disagree with the
 * reading it's meant to be shadowing — which is the bug `onHandWindowDays`
 * itself was written to end.
 *
 * **`MIN_PURCHASES_FOR_CADENCE` gates it, not just the window length.** Below
 * three purchases the window is a flat fortnight standing in for a cadence
 * nobody knows, and asking "still got this?" off the back of a number the app
 * has already admitted it made up is how a generator earns its way into being
 * switched off. Something bought three times has a rhythm worth asking about.
 */
export function pantryGuessLapsedDays(item: GroceryItem, now: Date): number | null {
  if (item.purchaseCount < MIN_PURCHASES_FOR_CADENCE || !item.lastPurchasedAt) return null;
  const lapsed = daysBetween(now, item.lastPurchasedAt) - onHandWindowDays(item, now);
  return lapsed >= 0 ? lapsed : null;
}

/**
 * How long "Running low" is believed: the item's own purchase window, capped at
 * the flat fortnight. Nearly out is the state closest to being out, so it
 * should resolve sooner than a whole purchase cycle, never later. A weekly item
 * lapses after a week, and something bought every two months still lapses after
 * two weeks.
 */
function runningLowWindowDays(item: GroceryItem, now: Date): number {
  return Math.min(onHandWindowDays(item, now), DEFAULT_ON_HAND_DAYS);
}

/**
 * How many days ago this item's "Running low" mark ran out, or null when it was
 * never set or is still believed.
 *
 * The mark used to stay true until a purchase cleared it, which holds only when
 * every purchase goes through the app. One bought off the books, or the last of
 * it finished, left the row saying "some left" for good, and since running low
 * counts as on hand that also hid the item from a week plan's shortfalls. Like a
 * lapsed "Got it", a lapsed mark is no longer an answer, and the pantry check
 * (`pantryCheckLapse`) is what asks about it.
 */
export function runningLowLapsedDays(item: GroceryItem, now: Date): number | null {
  if (!item.runningLowAt) return null;
  const lapsed = daysBetween(now, item.runningLowAt) - runningLowWindowDays(item, now);
  return lapsed >= 0 ? lapsed : null;
}

/** Whether the item is marked "Running low" and the mark hasn't lapsed. */
export function isRunningLow(item: GroceryItem, now: Date): boolean {
  return !!item.runningLowAt && runningLowLapsedDays(item, now) === null;
}

/**
 * "Bought 6 times" and "Last on Jul 12" — why an item off the list is treated as
 * probably still in the kitchen, or null when there's no such reason.
 *
 * `item.onHandUntil` is an explicit assertion and is checked first, because
 * it's a fact the user handed over rather than a guess: a future value wins
 * regardless of what the purchase reading below would say, and `markOutOfIt`
 * *suppresses* it rather than letting stale purchase history overrule "I just
 * told you I'm out." Only when there's no live assertion does the purchase
 * reading run: bought at least once, and the time since still inside this
 * item's own window.
 *
 * **The purchase reading is why nothing stamps `onHandUntil` on a purchase.**
 * It used to: `finishShopping` wrote a computed window onto every row it
 * bought, which meant this function's assertion branch was taken for anything
 * ever bought and the purchase branch below could not be reached at all (see
 * #1770). The timing was right and everything else about it was wrong — the
 * evidence never rendered, and the app told people they had marked something
 * on hand when a till had. A purchase is evidence to read, not a claim to
 * store; the only thing a trip writes here now is a `null`, clearing an "Out
 * of it" the purchase refutes.
 */
export function probablyHaveReason(
  item: GroceryItem,
  now: Date,
  /**
   * The catalog's boxes (any item's; this one's are picked out). Required:
   * left optional, about ten readers skipped it, and each then disagreed with
   * the Pantry screen about anything only a box vouched for, one of them in a
   * task it wrote unasked ("Check if you still have chicken" beside a frozen
   * packet of it). A caller that means to ignore boxes passes `[]` and says
   * why at the call site.
   *
   * A box only ever *adds* an answer, never removes one: it's consulted below
   * the item's own claims and above the purchase guess, so a packet the user
   * has frozen or marked "Got it" keeps answering for the item after the item's
   * own two-week window has run out. It cannot resurrect an item-level "Out of
   * it", which still returns null before this is read — see the note there —
   * with the one exception of a frozen portion, which that statement was never
   * about.
   */
  products: readonly ItemProduct[]
): string | null {
  // A staple outranks everything below: it's a standing fact ("I always have
  // salt"), not a guess, and it doesn't need purchase history or an
  // onHandUntil assertion to be true. This is also why KitchenScreen — every
  // name this function answers for — reads a staple as on hand with no
  // purchases ever recorded.
  //
  // All but an explicit "Out of it", which used to lose here: "Used it up" on a
  // staple recorded the answer and changed nothing anyone could see, so the
  // salt that had just run out stayed off every shopping list.
  if (isStapleOnHand(item, now)) return 'always have it';

  const asserted = onHandAssertion(item, now);

  // An explicit "Out of it" beats everything below, the freezer included. It
  // has to be the ✕ on a Pantry row: that button writes exactly this bit, so if
  // the freezer outranked it, tapping ✕ on a frozen row would leave the row
  // sitting there and read as a dead control. "I'm out of it" is also simply a
  // later and better-informed statement than "I put some in the freezer".
  //
  // Except for a frozen portion (`ItemProduct.isPortion`, #2925). That box is
  // the half of a pack that went in the freezer while the rest stayed out, so
  // "Out of it" said about the rest — the ✕ on the item's own row, a cook
  // marking the chicken used up — is not said about it. The freezer is exactly
  // what it survives, so the answer is the freezer's.
  if (asserted === false) {
    return products.some(p => p.itemId === item.id && outlivesItemOutOfIt(p, now))
      ? FROZEN_REASON
      : null;
  }

  // Nearly out, and so on this week's list — but still *had*, which is the
  // whole distinction from "Out of it" above and the reason this reads as a
  // pantry entry at all rather than as an absence. Above the freezer because a
  // frozen thing you're nearly out of is a thing to buy, and that's the more
  // actionable half; below "Out of it" because being out beats being low.
  if (isRunningLow(item, now)) return RUNNING_LOW_REASON;

  // The freezer then outranks the purchase reading below, for the reason the
  // staple line above does: it's a fact the user handed over, not a guess. It
  // has to, or the feature would defeat itself — the whole point of a freezer
  // is that food outlives the window this function reasons in, so a bag of
  // chicken frozen in July would drop out of the pantry in August while sitting
  // in the freezer, and the app would offer to add it to the list.
  //
  // A standing fact with no date, exactly like the staple line: *when* it was
  // frozen is a clock question, and the clock is `freshness`'s to describe —
  // see `describeFrozenSince`, which the kitchen row pairs with this.
  if (item.frozenAt) return FROZEN_REASON;

  if (asserted === true) return MARKED_ON_HAND_REASON;

  // A box's own claim, above the purchase guess below for the reason every
  // hand-made statement in this ladder outranks it: the user said this about a
  // packet they were holding, and the guess is arithmetic on a purchase date.
  // The wording is the box's own and doesn't name it — a caller with the
  // product in hand can say which one, and this answer is read by the callers
  // asking the plain question "is there any of this in the kitchen".
  //
  // A frozen portion is held back to the very end instead (see below).
  for (const product of boxesOf(item.id, products)) {
    if (isPortionBox(product)) continue;
    const reason = productHaveReason(product, now);
    if (reason) return reason;
  }

  const bought = purchaseReason(item, now);
  if (bought) return bought;

  // A portion answers last, below the purchase reading rather than above it
  // with the other boxes (#2925). A named box is a packet the user spoke about
  // against a guess, so it wins; a portion is *some* of the item, split off
  // the rest on purpose, so while the rest is still on hand the rest is the
  // answer. Ranked above, a pack bought yesterday with half frozen would read
  // as "in the freezer", and a meal planned from the half left out would be
  // told to thaw the other half (`mealThawTasks`).
  for (const product of boxesOf(item.id, products)) {
    if (!isPortionBox(product)) continue;
    const reason = productHaveReason(product, now);
    if (reason) return reason;
  }
  return null;
}

/**
 * The catalog's boxes grouped by item, built once per boxes array. Every
 * pantry read asks this per item across the whole catalog, and scanning every
 * box for each item made the Pantry screen's pass items × boxes. Keyed on the
 * array the store hands out (replaced, never mutated, on every write), and on
 * its length as a guard against a caller that does push into one.
 */
const boxesByItem = new WeakMap<readonly ItemProduct[], { length: number; byItem: Map<string, ItemProduct[]> }>();
const NO_BOXES: readonly ItemProduct[] = [];

function boxesOf(itemId: string, products: readonly ItemProduct[]): readonly ItemProduct[] {
  if (products.length === 0) return NO_BOXES;
  let cached = boxesByItem.get(products);
  if (!cached || cached.length !== products.length) {
    const byItem = new Map<string, ItemProduct[]>();
    for (const p of products) {
      const list = byItem.get(p.itemId);
      if (list) list.push(p);
      else byItem.set(p.itemId, [p]);
    }
    cached = { length: products.length, byItem };
    boxesByItem.set(products, cached);
  }
  return cached.byItem.get(itemId) ?? NO_BOXES;
}

/** The purchase reading's own words, or null when there's no purchase inside this item's window. */
function purchaseReason(item: GroceryItem, now: Date): string | null {
  if (item.purchaseCount < 1 || !item.lastPurchasedAt) return null;
  if (daysBetween(now, item.lastPurchasedAt) >= onHandWindowDays(item, now)) return null;

  // The day alone: it is what makes "you have this" believable, and how many
  // times it was bought was a second fact on the same line.
  return `last bought ${format(new Date(item.lastPurchasedAt), 'MMM d')}`;
}

/**
 * The catalog's own nameKeys that are on hand right now — `probablyHaveReason`
 * (the single owner of the "have it" opinion) run across every item and
 * flattened to the join key recipe ingredients use, so a caller building a
 * `ChoiceResolution.onHand` set for recipeComponents.ts doesn't need a second
 * rule for "do I have this". Deliberately does not treat "already on the
 * list" or "in the trolley" as on hand — those describe what's about to be
 * bought, not a reason to prefer this recipe alternative over another one
 * that's actually in the kitchen.
 */
export function onHandNameKeys(
  items: readonly GroceryItem[],
  now: Date,
  products: readonly ItemProduct[]
): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const item of items) {
    if (probablyHaveReason(item, now, products) !== null) keys.add(item.nameKey);
  }
  return keys;
}

/**
 * Why one *box* is in the pantry, or null when nothing has been said about it —
 * `probablyHaveReason` addressed to a packet rather than to the catalog row it
 * hangs off.
 *
 * **It reads assertions and nothing else**, which is the restraint the whole
 * per-box pantry rests on. There is deliberately no per-box equivalent of the
 * purchase reading below it, for two reasons that point the same way:
 *
 * - **The counter is biased.** `ItemProduct.purchaseCount` only bumps for
 *   whichever box was *preferred* at the till (`dbFinishGroceryShopping`), so a
 *   guess built on it would vouch for the brand you'd set as your preference
 *   and stay silent about the one you actually alternate with — the exact case
 *   boxes exist to describe.
 * - **It would inflate the pantry.** Guessing would put a row on the Pantry
 *   screen for every box anyone had ever named, three loaves of bread included,
 *   which is the maintained inventory `docs/arch/groceries.md` rules out three
 *   times over. A box earns its row by being spoken about, and the item's own
 *   purchase reading goes on answering "do I have any of this".
 *
 * The ladder is the assertion half of `probablyHaveReason`'s, in the same
 * order and for the same reasons — an explicit "Out of it" outranks the
 * freezer so the Pantry row's ✕ can't read as a dead control, and a live
 * freezer outranks a lapsed "Got it" because a freezer outlives every window
 * the rest of the pantry reasons in.
 */
export function productHaveReason(product: ItemProduct, now: Date): string | null {
  const asserted = onHandAssertion(product, now);
  if (asserted === false) return null;
  if (product.frozenAt) return FROZEN_REASON;
  // A thawed portion answers through the same assertion an ordinary box's "Got
  // it" does — the thaw stamps one (`setProductFrozen`), so it lapses like any
  // other claim rather than sitting in the pantry for ever — but in its own
  // words, since nobody marked it on hand. They took it out of the freezer.
  if (asserted === true) return isPortionBox(product) ? THAWED_PORTION_REASON : MARKED_ON_HAND_REASON;
  return null;
}

/**
 * Whether this box still answers for its item after the item itself has been
 * marked "Out of it" — true for a frozen portion and nothing else.
 *
 * The one exception to "an item-level Out of it outranks every box" (see
 * `pantryEntries`), and deliberately that narrow. A named box is a brand, and
 * being out of vegan ground beef is being out of the Beyond one too. A portion
 * is not a brand: it's the half of a pack that went in the freezer, and "I've
 * used up the chicken" said about the half in the fridge says nothing about
 * it. Only while frozen, though: a thawed portion is more of the item in the
 * fridge again, and "Out of it" takes it with the rest.
 */
export function outlivesItemOutOfIt(product: ItemProduct, now: Date): boolean {
  return isPortionBox(product) && !!product.frozenAt && onHandAssertion(product, now) !== false;
}

/**
 * The `probablyHaveReason` worth offering a correction for when the item is put
 * on the shopping list, or null when there's nothing to ask about.
 *
 * Putting something on the list is evidence the pantry is wrong about it, but
 * only evidence — stocking up before you run out is ordinary, which is why
 * `addByName` writes none of these columns and this is an *offer* rather than a
 * rule. See "Rows on the list are deliberately in it" in docs/arch/groceries.md
 * for the other half of that: an item can be both recently bought and back on
 * the list, and neither claim gets to delete the other.
 *
 * Three of `probablyHaveReason`'s rungs are excluded, and the line is whether
 * adding to the list actually contradicts the claim — deliberately *not*
 * whether the user or the app made it, since two of the three excluded ones are
 * hand-typed:
 *
 * - **A staple** is true *because* it gets restocked, so putting salt on the
 *   list is the staple working rather than a contradiction of it. It doubles as
 *   the opt-out: marking something a staple silences this for good, and means
 *   the right thing while doing it.
 * - **Running low** is the answer already given, and `setRunningLow` is the
 *   most likely reason the row is on the list at all.
 * - **The freezer** isn't emptied by buying more, and a bag bought monthly sits
 *   there for months by design.
 *
 * That leaves the two rungs that say "you have this" and nothing else — a live
 * "Got it" and the purchase reading — which share one wording and one offer,
 * because the user can't be assumed to have said either.
 *
 * Reads the columns rather than matching on the returned string: the reasons
 * are prose (and one of them carries a date), so a string comparison would be a
 * second copy of the ladder waiting to drift from the first.
 */
export function correctableHaveReason(item: GroceryItem, now: Date): string | null {
  if (item.isStaple || isRunningLow(item, now) || item.frozenAt) return null;
  // The item's own claim only: what this offers to correct is the item-level
  // answer, and a box vouching for the item isn't something "Out of it" on
  // the item would take back.
  return probablyHaveReason(item, now, []);
}

/**
 * How far out a fresh "Got it" should assert on-hand, measured from the tap:
 * `onHandWindowDays`, the same length a purchase reads as on hand for.
 *
 * Deliberately *not* called by `finishShopping` any more — a purchase is read,
 * not asserted (see `probablyHaveReason`). Its callers are the three places
 * someone says "I have this" by hand: GroceryItemSheet's "Got it" pill,
 * RecipeToListSheet's equivalent, and KitchenScreen's add field via
 * `addToPantry`.
 */
export function defaultOnHandUntil(item: GroceryItem, now: Date): string {
  return new Date(now.getTime() + onHandWindowDays(item, now) * DAY_MS).toISOString();
}

/**
 * What `probablyHaveReason` says for a row the person marked on hand. Exported
 * so the Pantry, whose "Have it" pill already says exactly this, can leave it
 * off the row instead of comparing against a copy of the string.
 */
export const MARKED_ON_HAND_REASON = 'marked as on hand';

export interface PantryEntry {
  item: GroceryItem;
  /**
   * `probablyHaveReason`'s own words. That function owns this wording — it's
   * the same line the item sheet and a week plan already show, and a second
   * phrasing here would be a second thing to keep true.
   */
  reason: string;
  /**
   * An explicit live `onHandUntil` rather than the purchase reading. Genuinely
   * discriminating again since #1770 — while a trip stamped an assertion onto
   * everything it bought, this was true of every entry there could be.
   */
  asserted: boolean;
  /**
   * The box this entry is about, or null when it's about the item as a whole —
   * which is every entry on an item nobody has said anything box-specific
   * about, and so the overwhelming majority of them.
   */
  product: ItemProduct | null;
}

/**
 * Everything the app currently treats as "have it", which is exactly the set
 * `probablyHaveReason` answers for — nothing is computed here that a week plan
 * wasn't already computing one item at a time.
 *
 * Rows on the list are deliberately included. An item can be both bought
 * recently and back on the list, and dropping it would mean an item marked
 * "Got it" disappeared from the pantry the moment it was added to a list —
 * which reads as the assertion having been forgotten. The caller says so on
 * the row instead.
 *
 * **A box's row joins the item's rather than replacing it**, and the reason is
 * that the two answer different questions. The item row answers "do I have any
 * vegan ground beef", off a purchase the user never had to record; a box row
 * answers "where is the Beyond one". Replacing was tried first and hides data:
 * freezing one packet would drop the item row, and with it the *other* packet,
 * which is covered by nothing but the item's own purchase reading. An item
 * silently leaving the pantry because you said something about one of its boxes
 * is a worse failure than the mild redundancy of naming it twice.
 *
 * So an item with nothing said about its packets is exactly one row, as it has
 * always been, and each packet spoken about adds one. Nothing is ever removed
 * by adding a box.
 *
 * An "Out of it" on the item still empties the pantry of it, boxes and all.
 * That's the blunter and later statement — "I'm out of vegan ground beef" is
 * about all of them — and keeping it in front is what stops the ✕ on an item
 * row reading as a dead control. The one box it doesn't reach is a frozen
 * portion (`outlivesItemOutOfIt`): the rest of a pack running out says nothing
 * about the half in the freezer, so that row stays and the item's own goes.
 */
export function pantryEntries(
  items: readonly GroceryItem[],
  now: Date,
  products: readonly ItemProduct[]
): PantryEntry[] {
  const entries: PantryEntry[] = [];
  for (const item of items) {
    const reason = probablyHaveReason(item, now, products);
    if (!reason) continue;
    // The item's own row, unchanged and always first — except when the only
    // thing answering for the item *is* a box, in which case the item row would
    // be that box's claim wearing the item's name, and the box row below says
    // it better. That's the one case `probablyHaveReason`'s box rung produces,
    // and it's exactly "the packet in the freezer is the only one I have".
    const itemReason = probablyHaveReason(item, now, []);
    if (itemReason) {
      entries.push({ item, reason: itemReason, asserted: onHandAssertion(item, now) === true, product: null });
    }
    // The gate above let an item marked "Out of it" through only because a
    // frozen portion outlives that — so that portion is the only box it
    // brings, a staple's included.
    const outOfIt = onHandAssertion(item, now) === false;
    for (const product of boxesOf(item.id, products)) {
      if (outOfIt && !outlivesItemOutOfIt(product, now)) continue;
      const boxReason = productHaveReason(product, now);
      if (!boxReason) continue;
      entries.push({
        item,
        reason: boxReason,
        asserted: onHandAssertion(product, now) === true,
        product,
      });
    }
  }
  // Name first, then the box's own key, so an item's packets sort together
  // under it rather than scattering through the alphabet. The key rather than
  // `describeProduct`'s words because that helper lives in groceryProduct.ts,
  // which reads *down* into this module — and it's a normalised form of the
  // same two words, so it orders them the same way.
  return entries.sort(
    (a, b) =>
      a.item.name.localeCompare(b.item.name) ||
      (a.product?.productKey ?? '').localeCompare(b.product?.productKey ?? '')
  );
}

