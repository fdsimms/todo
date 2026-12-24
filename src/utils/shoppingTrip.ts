import type { GroceryItem, ItemShopLink, Shop } from '../types';
import { describeShopAisles, isOutOfRange, lacksWantedProduct } from './groceryShops';

/**
 * Which store to shop the list you're actually holding.
 *
 * `groceryShops.ts` answers "where do I get this item"; this answers the
 * question one level up — "given these twelve things, where do I go" — which
 * is the only question the grocery-run task button was ever really asking. It
 * used to ask it as a bare alphabetical list of every store, so the answer was
 * the user's to work out from memory each time.
 *
 * Pure, and pinned by shoppingTrip.test.ts.
 *
 * **The counts here are a floor, never a verdict.** This is the one thing to
 * hold on to, because everything in the module is shaped by it. A link records
 * where you *bought* something, so an item with no link to a store is an item
 * the app has never seen there — which is not the same as an item the store
 * doesn't stock, and the difference is most of what a grocery shop is. Read
 * the absence as evidence and the sheet starts asserting that Trader Joe's has
 * no bread because you always buy bread elsewhere, and a store you've recorded
 * twice ranks below one you've recorded four hundred times for reasons that
 * have nothing to do with either shop. Hence:
 *
 * - Nothing here ever *infers* anything about a store's stock, in either
 *   direction. The buckets are *seen here* and *no idea* — the second is named
 *   for the app's ignorance rather than the store's shelves, and every string
 *   in `describe*` is worded as a fact about the record.
 * - The rank is by what's *known*, because a lower bound is still the best
 *   estimate available — but it's reported as a lower bound ("2 of 5 seen
 *   here"), and a store the app knows little about says so rather than
 *   reading as empty.
 *
 * **There used to be a third bucket, and it's gone on purpose.** A store with
 * a couple of items on record from an aisle got credited with everything else
 * on the list from that aisle — "likely", rendered as its own faded half of
 * every count, bar and sentence. It was unfalsifiable (nothing the user does
 * confirms or denies an aisle guess, so it never got better or went away), it
 * doubled the width of every string in this module, and the number it produced
 * couldn't be acted on: knowing a store "probably" has 2 more of your list
 * tells you nothing you'd change a trip over. Ranking on what's actually been
 * bought or asserted is the whole feature. Don't reintroduce it — if a store's
 * count looks low, the fix is the correction flow ("Mark more items it carries"),
 * which turns a guess into a fact the user owns.
 *
 * **The one exception is a claim the user made themselves.** A link carrying
 * `unavailableAt` is the user saying they looked and it wasn't there
 * (`ItemShopLink.unavailableAt`), and that is the only thing in this module
 * allowed to assert an absence — because it isn't the app asserting it. So a
 * marked item is dropped from `itemIds` and lands in its own
 * `unavailableItemIds` / `TripSummary.missing` so the sheet can say plainly
 * that the second stop is the one that closes it. It stays out of
 * `recordedItems` too: knowing a shop *lacks* three things is not knowing its
 * range, so it must never read as the app having learned something about the
 * store.
 *
 * Two rules carried over from ItemShopLink, because they decide the numbers:
 *
 * - **An assertion counts.** A link with `purchaseCount: 0` is the user having
 *   tapped a store in the item sheet to say "I can get this here", and
 *   availability is exactly what a trip plan is about. That's the same call
 *   `exclusiveShopFor` makes and the opposite of `primaryShopFor`'s, which is
 *   about habit rather than stock.
 * - **Never sum links to get a total.** The counts here are all "how many of
 *   the items on the list", never "how many purchases" — the per-store
 *   purchase counts are partial by construction, and `observedPurchases` below
 *   is a tiebreak, never a number anything renders.
 *
 * A store flagged `excludeFromSuggestions` is dropped before any of it, same
 * as everywhere else: "it has everything" is precisely the store that would
 * win a coverage ranking and precisely the one the user said not to send them
 * to.
 */

/**
 * Nobody plans a five-stop grocery run. The greedy fill stops here even when
 * more stores would each pick up another item, because past three the honest
 * answer is "you can't get everything this week", not a longer itinerary.
 */
export const MAX_TRIP_STOPS = 3;

export interface ShopCoverage {
  shop: Shop;
  /** On-list items seen at this store — bought or asserted — in list order. */
  itemIds: string[];
  /**
   * On-list items the user has said this store doesn't stock, in list order.
   * One of the module's two hard negatives.
   */
  unavailableItemIds: string[];
  /**
   * On-list items the user has said this store hasn't got their product of,
   * when the item insists on one (GroceryItem.productStrict). In list order.
   *
   * Its own bucket rather than folded into `unavailableItemIds`, for the same
   * reason `missing` is split from `gap` below: the copy differs in kind. This
   * store has the item and hasn't got the one you want, which is not the same
   * claim as not stocking it, and saying the latter would be false.
   */
  withoutProductItemIds: string[];
  /**
   * On-list items outside the aisles this store has been said to sell, in list
   * order. The module's third hard negative, and the only one that needs no
   * link to exist: see `groceryShops.isOutOfRange`.
   *
   * Its own bucket rather than folded into `unavailableItemIds` because the two
   * are different claims and only one of them is about this item. "You looked
   * and it wasn't there" names a date and a shelf; this names a range the store
   * was given. Disjoint from the other two by construction — a stamped claim is
   * the more specific statement, so an item carrying one is counted there.
   */
  outOfRangeItemIds: string[];
  /** How many of `itemIds` are hand-assertions rather than observed purchases. */
  assertedCount: number;
  /** Total purchases behind the observed ones — a tiebreak, never rendered. */
  observedPurchases: number;
  /**
   * Distinct catalog items on record here, the whole catalog over — how much
   * the app knows about this store, as opposed to what the store sells. At
   * zero the sheet says so, because an empty record is a fact about the app
   * and rendering it as coverage would be a slur on the shop.
   */
  recordedItems: number;
}

export interface TripPlan {
  /** Every item on the list right now, in list order. */
  itemIds: string[];
  /** Every suggestable store, best coverage first. Includes stores with none. */
  coverage: ShopCoverage[];
}

export interface TripSummary {
  /** On-list items the selected stores are known to carry. */
  covered: string[];
  /**
   * On-list items a selected store is known *not* to carry, because the user
   * said so — and that no selected store covers or probably covers. Split out
   * of `gap` because the copy differs in kind: a gap is "you've never got this
   * here", which the store may well disprove, and this is "it isn't there".
   *
   * The claim behind one of these comes from either of the user's two
   * negatives: a stamped `unavailableAt` on this item, or the store's own
   * declared range not including this item's aisle. They land in one bucket
   * because the consequence for the trip is identical — this shop won't close
   * the row — and because both are the user's own statement rather than
   * anything the app worked out.
   */
  missing: string[];
  /**
   * On-list items a selected store has been said not to have the right product
   * of, and that no selected store covers. The product-level twin of `missing`:
   * the trip won't come back with these either, but the shelf isn't empty —
   * what's on it isn't what was asked for, so the sheet says so in its own
   * words.
   */
  withoutProduct: string[];
  /** On-list items some *other* store is known to carry — a second stop closes them. */
  gap: string[];
  /**
   * On-list items nothing is known about at any store. Named for the app's
   * ignorance, not the shops': any of them might be at every store on the list.
   */
  unknown: string[];
  /**
   * The stores to add, greedily, to close as much of `missing` and `gap` as
   * three stops allow. Empty when the selection already covers everything the
   * app has anything to say about.
   */
  suggestion: ShopCoverage[];
}

/**
 * A store's coverage of the list, ranked.
 *
 * Checked rows still count: something in the trolley is still on the list, and
 * this is planning a trip that hasn't happened yet — the alternative would
 * quietly re-rank the stores as you tick things off mid-shop.
 *
 * `items` is the whole catalog rather than just the list, because
 * `recordedItems` counts everything ever recorded at a store, not the twelve
 * things you happen to need today.
 */
export function planTrip(
  items: readonly GroceryItem[],
  links: readonly ItemShopLink[],
  shops: readonly Shop[]
): TripPlan {
  const itemIdsInCatalog = new Set(items.map(i => i.id));
  // The product rule is a fact about the item, so a link can't be judged without
  // it — see groceryShops.lacksWantedProduct.
  const itemsById = new Map(items.map(i => [i.id, i]));
  const onList = items.filter(i => i.onList);
  const rank = new Map(onList.map((item, i) => [item.id, i]));

  const byShop = new Map<string, ShopCoverage>(
    shops
      .filter(s => !s.excludeFromSuggestions)
      .map(shop => [
        shop.id,
        {
          shop,
          itemIds: [],
          unavailableItemIds: [],
          withoutProductItemIds: [],
          outOfRangeItemIds: [],
          assertedCount: 0,
          observedPurchases: 0,
          recordedItems: 0,
        },
      ])
  );

  for (const link of links) {
    const entry = byShop.get(link.shopId);
    // Resolve-or-shrug, like every cross-row pointer here: a link naming a
    // deleted (or excluded) store is skipped rather than counted blind.
    if (!entry) continue;
    if (!itemIdsInCatalog.has(link.itemId)) continue;

    if (link.unavailableAt !== null) {
      if (rank.has(link.itemId)) entry.unavailableItemIds.push(link.itemId);
      // No recordedItems, no coverage: a store that lacks something is not
      // thereby a store the app knows the range of.
      continue;
    }

    // The store has the item, so it stays a store the app knows something
    // about — recordedItems is a measure of the record, not of this list. What
    // it doesn't get is coverage of *this* row, because the user has said this
    // store hasn't got the product the row asks for.
    const item = itemsById.get(link.itemId);
    if (item && lacksWantedProduct(link, item)) {
      entry.recordedItems++;
      if (rank.has(link.itemId)) entry.withoutProductItemIds.push(link.itemId);
      continue;
    }

    entry.recordedItems++;

    if (!rank.has(link.itemId)) continue;
    entry.itemIds.push(link.itemId);
    if (link.purchaseCount > 0) entry.observedPurchases += link.purchaseCount;
    else entry.assertedCount += 1;
  }

  // The range pass is separate from the link loop above because it is the one
  // negative here that needs no link to exist — that is the whole point of it,
  // and why it walks the list rather than the records. It runs after, so the
  // stamped claims are already filed and an item can be kept out of a second
  // bucket: a claim naming this item is the more specific statement and the
  // sheet must never count one row twice.
  for (const entry of byShop.values()) {
    if (entry.shop.aisles === null) continue;
    const claimed = new Set([...entry.unavailableItemIds, ...entry.withoutProductItemIds]);
    for (const item of onList) {
      if (claimed.has(item.id)) continue;
      if (isOutOfRange(entry.shop, item, links)) entry.outOfRangeItemIds.push(item.id);
    }
  }

  for (const entry of byShop.values()) {
    entry.itemIds.sort((a, b) => rank.get(a)! - rank.get(b)!);
    entry.unavailableItemIds.sort((a, b) => rank.get(a)! - rank.get(b)!);
    entry.withoutProductItemIds.sort((a, b) => rank.get(a)! - rank.get(b)!);
    entry.outOfRangeItemIds.sort((a, b) => rank.get(a)! - rank.get(b)!);
  }

  const coverage = [...byShop.values()];
  coverage.sort((a, b) => {
    if (b.itemIds.length !== a.itemIds.length) return b.itemIds.length - a.itemIds.length;
    if (b.observedPurchases !== a.observedPurchases) return b.observedPurchases - a.observedPurchases;
    return a.shop.sortOrder - b.shop.sortOrder;
  });

  return { itemIds: onList.map(i => i.id), coverage };
}

/**
 * What a given set of stores covers, and what to add next.
 *
 * Called with an empty selection this *is* the recommendation — the greedy
 * walk starts from nothing and returns the best store followed by whatever
 * closes the gap behind it. So the sheet has one code path for "what should I
 * suggest" and "what's still missing now that you've picked".
 */
export function summarizeTrip(selectedShopIds: readonly string[], plan: TripPlan): TripSummary {
  const selected = new Set(selectedShopIds);
  const covered = new Set<string>();
  const absentHere = new Set<string>();
  const withoutProductHere = new Set<string>();
  const knownSomewhere = new Set<string>();

  for (const entry of plan.coverage) {
    const isSelected = selected.has(entry.shop.id);
    for (const id of entry.itemIds) {
      knownSomewhere.add(id);
      if (isSelected) covered.add(id);
    }
    // Only the selected stores' negatives matter: "Safeway doesn't have it" is
    // no reason to change a trip to Costco, and it's already why Safeway isn't
    // being credited with it above.
    if (isSelected) {
      for (const id of entry.unavailableItemIds) absentHere.add(id);
      // A range the user gave the store says the same thing about this trip as
      // a stamped claim does: it isn't coming home from here. See
      // TripSummary.missing.
      for (const id of entry.outOfRangeItemIds) absentHere.add(id);
      for (const id of entry.withoutProductItemIds) withoutProductHere.add(id);
    }
  }

  const rest = plan.itemIds.filter(id => !covered.has(id));
  const missing = rest.filter(id => absentHere.has(id));
  // An outright "they don't stock it" outranks "they haven't got your one" when
  // two selected stores disagree — it's the stronger claim about the trip, and
  // an item must land in exactly one bucket or the sheet counts it twice.
  const withoutProduct = rest.filter(id => !absentHere.has(id) && withoutProductHere.has(id));
  const open = rest.filter(id => !absentHere.has(id) && !withoutProductHere.has(id));
  const gap = open.filter(id => knownSomewhere.has(id));
  const unknown = open.filter(id => !knownSomewhere.has(id));

  const suggestion: ShopCoverage[] = [];
  // A missing item is the strongest possible reason for a second stop — it's
  // the one thing on the list the trip definitely won't come back with — so it
  // joins the greedy walk's target set alongside the gap.
  const openSet = new Set([...missing, ...withoutProduct, ...gap]);
  const taken = new Set(selected);
  while (openSet.size > 0 && selected.size + suggestion.length < MAX_TRIP_STOPS) {
    let best: ShopCoverage | null = null;
    let bestKnown = 0;
    for (const entry of plan.coverage) {
      if (taken.has(entry.shop.id)) continue;
      // Strictly greater, so a tie falls to the better-ranked store — the
      // coverage list is already sorted, so the walk inherits that order.
      const known = countIn(entry.itemIds, openSet);
      if (known > bestKnown) {
        best = entry;
        bestKnown = known;
      }
    }
    if (!best) break;
    suggestion.push(best);
    taken.add(best.shop.id);
    for (const id of best.itemIds) openSet.delete(id);
  }

  return {
    covered: plan.itemIds.filter(id => covered.has(id)),
    missing,
    withoutProduct,
    gap,
    unknown,
    suggestion,
  };
}

function countIn(ids: readonly string[], within: ReadonlySet<string>): number {
  let n = 0;
  for (const id of ids) if (within.has(id)) n++;
  return n;
}

/**
 * The coverage under a store's name, one fact per line. Null when there's nothing on the
 * list to cover — a row reading "0 of 0 items" is noise, not information.
 *
 * Every phrasing here is about the record rather than the shop: "none seen
 * here" is a true statement that leaves the store its dignity, where "nothing
 * on your list" would be the app announcing a stock check it never ran.
 *
 * The exception, again, is the user's own claim: "2 they don't have" is the one
 * fact here that states an absence, and it can say so flatly because it's
 * quoting the person reading it. It comes after the count and stays on its own line —
 * two counts of two different kinds.
 */
export function describeShopCoverage(entry: ShopCoverage, total: number): string | null {
  if (total === 0) return null;
  const known = entry.itemIds.length;
  const absent = entry.unavailableItemIds.length;

  const head =
    known === 0
      ? entry.recordedItems === 0
        ? absent > 0
          ? 'Nothing on record here to go on'
          : 'Nothing on record here yet'
        : 'Nothing on your list has been bought here'
      : known === total
        ? `All ${total} seen here`
        : `${known} of ${total} seen here`;

  const parts = [head];
  if (absent > 0) parts.push(`${absent} they don’t have`);
  // The range gets its own line rather than swelling the count in front of
  // it, for the reason the absent count already has one: it is a different
  // kind of fact. A count is about your list, and this is about the shop, so
  // it says what the store sells rather than how much of today it misses.
  const range = describeShopAisles(entry.shop);
  if (range) parts.push(`Only ${range}`);
  return parts.join('\n');
}

/**
 * "bagels", "bagels and cilantro", "bagels, cilantro and tofu",
 * "bagels, cilantro, tofu and 2 more".
 *
 * Naming the items is most of the point of the gap line — "3 items aren't at
 * Trader Joe's" is a fact you can't act on, and the whole reason to name them
 * is that seeing "just cilantro" is what makes you skip the second stop.
 */
export function joinNames(names: readonly string[], max = 3): string {
  if (names.length === 0) return '';
  if (names.length <= max) {
    if (names.length === 1) return names[0];
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}
