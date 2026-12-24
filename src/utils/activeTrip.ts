import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import type { GroceryItem, GroceryListEntry, ItemProduct, ItemShopLink, ItemSubLink, Shop } from '../types';
import { logicalDayStart } from './clockTime';
import { exclusiveShopFor, isOutOfRange, isUnavailable, lacksWantedProduct, primaryShopFor } from './groceryShops';
import { describePreferredProduct, describeProduct, productsForItem } from './groceryProduct';
import { substitutesFor } from './itemSubs';
import { capitalize } from './capitalize';

/**
 * The trip you are on right now — "I'm at this store".
 *
 * `shoppingTrip.ts` is the other half and answers a different question: which
 * stores *would* cover the list, before you've gone anywhere. That one is
 * planning and holds no state. This one is the trip actually happening, and
 * it's the first piece of state this app has ever had that means "right now".
 *
 * **Stored as a shop id plus a start stamp, and everything else is derived.**
 * There is no `isActive` boolean and no timer that ends a trip. The same call
 * `timer.ts` makes about a countdown and `visibilityUtils`' `isDismissedToday`
 * makes about a dismissal: a stored flag has to be cleared by something, and
 * whatever that something is won't be running while the app is closed. A stamp
 * compared against the clock is right on the next read with nothing to run.
 *
 * That matters here more than usual, because the failure this design rules out
 * is specific and bad: a trip started on Saturday evening still marking rows up
 * on Sunday morning, telling you that you don't usually buy this at a store you
 * are not standing in.
 */

/**
 * How long a trip can stay live.
 *
 * A shop is at most a couple of hours, so six is generous enough that a slow
 * one is never cut off mid-aisle, and short enough that a trip abandoned in the
 * evening is gone by morning. It is deliberately not the logical-day rollover
 * that `isDismissedToday` uses: an 11pm shop is a real thing, and a day reset
 * would end it twenty minutes in.
 */
export const TRIP_MAX_MS = 6 * 60 * 60 * 1000;

/**
 * Is a trip that started at `startedAt` still running?
 *
 * A stamp in the future counts as live rather than expired — the clock moving
 * backwards (a timezone change, a manual set) shouldn't silently end a trip
 * someone is in the middle of, and the same clamp is what `timerElapsed` does
 * with a negative elapsed. The way out of a trip stuck live is the one the user
 * already has: Clear, or finishing the shop.
 */
export function isTripLive(startedAt: string | null, now: Date): boolean {
  if (!startedAt) return false;
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) return false;
  const elapsed = now.getTime() - started;
  if (elapsed < 0) return true;
  return elapsed < TRIP_MAX_MS;
}

/**
 * How long a trip runs before it's plausibly been left running rather than
 * actively shopped — the persistent trip bar's cue to switch from a plain
 * status ("Shopping at Costco") to a nudge ("Still at Costco?"). Well under
 * `TRIP_MAX_MS`: the bar is meant to catch a trip on reopen, before it ages
 * out on its own with nobody having seen it.
 */
export const TRIP_STALE_MS = 45 * 60 * 1000;

/**
 * Has a live trip run long enough to nudge about? Callers are expected to
 * have already checked `isTripLive` (or gone through `resolveActiveTrip`) —
 * this only answers the "how long" half, same split `isTripLive` itself
 * keeps from `resolveActiveTrip`.
 */
export function isTripStale(startedAt: string | null, now: Date): boolean {
  if (!startedAt) return false;
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) return false;
  return now.getTime() - started >= TRIP_STALE_MS;
}

/**
 * "24 min" / "1h 42m" — how long a trip has been running, for the persistent
 * trip bar. Same Xh/Ym shape `formatWindowRemaining` (dateUtils.ts) renders,
 * without its "left" suffix: that one counts down to a clock time, this
 * counts up from a start stamp.
 */
export function describeTripElapsed(startedAt: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(startedAt)) / 60000));
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins} min`;
}

/**
 * The store you're at, or null — the one read every caller should use.
 *
 * Resolve-or-shrug on both halves, and both matter: the shop can have been
 * deleted since the trip started (same reason `initialize` re-checks
 * `lastShopId` against live rows rather than trusting it), and the trip can
 * have aged out. A caller that checked only the id would mark rows up against
 * a store the user left hours ago.
 */
export function resolveActiveTrip(
  shopId: string | null,
  startedAt: string | null,
  shops: readonly Shop[],
  now: Date
): Shop | null {
  if (!shopId || !isTripLive(startedAt, now)) return null;
  return shops.find(s => s.id === shopId) ?? null;
}

/**
 * What the row has to say about this item at the store you're standing in.
 *
 * `kind` is the whole vocabulary, and every one of them is backed by something
 * the user themselves recorded:
 *
 * - `unavailable` — they marked this store as not stocking it. The hardest
 *   negative, and it outranks everything below.
 * - `withoutProduct` — the user has said this store hasn't got the product the
 *   item insists on. The store has the thing; it hasn't got *your* thing. Like
 *   every other kind here it's their own claim, never an inference from a
 *   product observed on a past purchase — a store carries several versions of a
 *   thing, so having got another one here says nothing (lacksWantedProduct).
 * - `only` — every store on record for it is one other store. Includes a
 *   hand-assertion, because "I get this at Costco" is exactly that claim.
 * - `usually` — they've *bought* it somewhere else more than anywhere else.
 *
 * `withoutProduct` is the one kind that speaks about a store the row already
 * has a link for, and it's why the early return below is no longer a bare "we
 * know this store, say nothing". A link used to mean the store covers the row;
 * with a product rule in play it can instead carry the exact refusal the
 * shopper is standing in front of.
 *
 * **Silence is the default and it is load-bearing.** A row this store has any
 * link for says nothing, and so does a row nothing is known about — the app not
 * having watched you buy tahini anywhere is ignorance, not evidence that this
 * store lacks it. Marking those up would put a grey caption on most of the list
 * on the first trip anyone ever takes, which is how the whole feature would
 * come to be read as noise. Same discipline as `shoppingTrip.ts`, where the
 * only line allowed to assert an absence is the one the user asserted first.
 */
export type TripMarkerKind = 'unavailable' | 'outOfRange' | 'withoutProduct' | 'only' | 'usually';

export interface TripMarker {
  kind: TripMarkerKind;
  /**
   * For `unavailable`, `outOfRange` and `withoutProduct` this is the store
   * you're at; otherwise the other one.
   */
  shop: Shop;
  /** `withoutProduct` only: the product the item insists on, in its own words. */
  wantedProduct?: string;
  /**
   * `withoutProduct` only: the next box worth reaching for here, in its own
   * words, when this item has one on record.
   *
   * The highest-value moment for everything the app knows about an item's
   * products is standing in front of the shelf that hasn't got the one you
   * came for — the same argument that puts a substitute on an `unavailable`
   * marker. Absent whenever there's nothing to offer, which is the ordinary
   * case for an item with a single box.
   */
  alternativeProduct?: string;
  /**
   * `unavailable` and `outOfRange`: the oldest substitute on record for this
   * item that this store can actually sell you, if any (see
   * itemSubs.substitutesFor, and substituteAt for the second half of that).
   * This is the highest-value moment for a substitute link — you're standing in
   * front of the empty shelf — so the marker rides the clause rather than the
   * row growing a fourth caption; see describeTripMarker and GroceryRow's
   * tap-to-swap.
   *
   * It rides both negatives because to somebody holding the list they mean the
   * same thing: this isn't coming home from here, so what else would do?
   */
  substitute?: GroceryItem;
  /**
   * `unavailable` and `outOfRange`: another store on record as having this item
   * (`primaryShopFor`, which already drops stores said to lack it), so the row
   * can say where to get it instead. Absent when no other store is on record;
   * the app never guesses one.
   */
  elsewhere?: Shop;
}

/**
 * The substitute to offer alongside a negative, or undefined.
 *
 * Oldest on record, which is `substitutesFor`'s own order, **minus anything
 * this store is equally unable to sell you**. Offering a swap the shop hasn't
 * got either is the same error `alternativeProductAt` already refuses one level
 * down, at the product: the app recommending here rather than listing, and a
 * recommendation it has already been told is wrong.
 *
 * `isOutOfRange` is false for every item at an unscoped store, so this changes
 * nothing for a shop nobody has given a range to — which is every shop until
 * somebody does.
 */
function substituteAt(
  item: GroceryItem,
  links: readonly ItemShopLink[],
  trip: Shop,
  subLinks: readonly ItemSubLink[],
  items: readonly GroceryItem[]
): GroceryItem | undefined {
  return substitutesFor(item.id, subLinks, items).find(
    s => !isOutOfRange(trip, s.item, links)
  )?.item;
}

/** The store to point at when this one hasn't got the item, or undefined. */
function elsewhereFor(
  item: GroceryItem,
  links: readonly ItemShopLink[],
  shops: readonly Shop[],
  trip: Shop,
): Shop | undefined {
  const other = exclusiveShopFor(item, links, shops) ?? primaryShopFor(item, links, shops);
  return other && other.id !== trip.id ? other : undefined;
}

export function tripMarkerFor(
  item: GroceryItem,
  links: readonly ItemShopLink[],
  shops: readonly Shop[],
  trip: Shop,
  subLinks: readonly ItemSubLink[] = [],
  items: readonly GroceryItem[] = [],
  products: readonly ItemProduct[] = [],
  /**
   * This item's own links, in the order `links` holds them, for a caller that
   * has them bucketed already (a list marking up every row). Everything below
   * but the substitute lookup asks only about this item, and each of those
   * questions used to be its own pass over every link there is.
   */
  own: readonly ItemShopLink[] = links.filter(l => l.itemId === item.id),
): TripMarker | null {
  const here = own.find(l => l.shopId === trip.id);
  if (here) {
    // Not stocking it at all outranks not having your product — it's the
    // stronger claim, and both are the user's own.
    if (isUnavailable(here)) {
      const substitute = substituteAt(item, links, trip, subLinks, items);
      return { kind: 'unavailable', shop: trip, substitute, elsewhere: elsewhereFor(item, own, shops, trip) };
    }
    if (lacksWantedProduct(here, item)) {
      const wantedProduct = describePreferredProduct(item, products);
      // A claim can only be in force while it names a product that resolves,
      // so this is non-null in practice — but the caption reads the words, and
      // a marker that can't say which box it means is worse than silence.
      if (wantedProduct) {
        const alternative = alternativeProductAt(item, here, products);
        return {
          kind: 'withoutProduct',
          shop: trip,
          wantedProduct,
          ...(alternative ? { alternativeProduct: alternative } : null),
        };
      }
    }
    // Otherwise this store covers the row, so say nothing. Note that this is
    // also what silences the aisle scope below: a positive link is the more
    // specific statement and outranks a range, which is `isOutOfRange`'s own
    // rule and the reason it is safe for a scope to be drawn roughly.
    return null;
  }

  // Nothing on record here, so the store's own declared range gets to speak.
  // It comes before the two clauses about *other* stores because it is about
  // this one: standing in a pharmacy, "the pharmacy doesn't sell this" is the
  // useful half and "usually Trader Joe's" is trivia. Same silence rule as the
  // rest of the module applies to everything it doesn't cover — an unscoped
  // store says nothing here, which is every store until somebody says
  // otherwise.
  if (isOutOfRange(trip, item, own)) {
    const substitute = substituteAt(item, links, trip, subLinks, items);
    return { kind: 'outOfRange', shop: trip, substitute, elsewhere: elsewhereFor(item, own, shops, trip) };
  }

  // Anything left to say has to come from a link naming
  // a *different* store — and `exclusiveShopFor` before `primaryShopFor`
  // because "only" is the stronger claim when both would answer. Both already
  // drop the stores said to lack your product, so on a strict item "Only at
  // Costco" means Costco is the one place left you can get yours.
  const only = exclusiveShopFor(item, own, shops);
  if (only && only.id !== trip.id) return { kind: 'only', shop: only };

  const usually = primaryShopFor(item, own, shops);
  if (usually && usually.id !== trip.id) return { kind: 'usually', shop: usually };

  return null;
}

/**
 * The next box worth reaching for at a store that hasn't got the one you came
 * for, in its own words — or null when there's nothing honest to offer.
 *
 * Three exclusions, and each is the difference between a useful line and a
 * misleading one:
 *
 * - **The preferred one**, which is the box the caption has just said isn't
 *   here.
 * - **Anything rated `avoid`.** Everywhere else a rating sorts and never
 *   filters, because hiding a box you disliked takes the memory away exactly
 *   when you're about to buy it again. This is the one place it filters, and
 *   the reason is that the app is *recommending* rather than listing: "try
 *   the one you told me you hated" is the app not having read its own record.
 * - **Anything this store is also on record as not having.** The claims are
 *   per product (`ItemShopLink.unavailableProductIds`), so the row already
 *   knows; offering a second box the user has stood here and failed to find
 *   is the same error as offering the first.
 *
 * Order comes from `productsForItem`, which already ranks loved above unrated,
 * so the best thing on record wins without a second ranking rule here.
 *
 * **Never a box the app merely assumes exists.** Every candidate is a product
 * the user typed themselves, which is what keeps this on the right side of the
 * line `shoppingTrip.ts` drew when it deleted `likelyItemIds`: the app may
 * rearrange what the user recorded, never invent stock it has no evidence of.
 */
function alternativeProductAt(
  item: GroceryItem,
  link: ItemShopLink,
  products: readonly ItemProduct[],
): string | null {
  const candidate = productsForItem(item.id, products, item.preferredProductId).find(
    p => p.id !== item.preferredProductId
      && p.rating !== 'avoid'
      && link.unavailableProductIds[p.id] === undefined
  );
  return candidate ? describeProduct(candidate) : null;
}

/**
 * The caption itself. One function so the row, and anything that later wants to
 * summarise the same set, can't come to word it differently — the reason
 * `describeShops` exists next door, and the reason "usually" is spelled the
 * same way here as it is there.
 */
export function describeTripMarker(marker: TripMarker): string {
  switch (marker.kind) {
    case 'unavailable':
      // Rides inside the marker that's already there rather than adding a
      // line — a fourth caption is how the row becomes unreadable while
      // walking. Only ever the one substitute TripMarker carries; naming a
      // second here would say more than tapping the caption can act on.
      //
      // Drops the shop's name once a substitute joins the clause, same
      // reasoning `withoutProduct` already runs on below: you're standing in
      // it, so naming it is the one fact on the row you don't need. "Not here"
      // names the same shop with a third the words, leaving room for the one
      // that matters: what to grab instead.
      return marker.substitute
        ? `Not here, try ${marker.substitute.name}`
        : `Not at ${marker.shop.name}`;
    // Names the product rather than the store: you're standing in the store, so
    // its name is the one fact on the row you don't need. It deliberately
    // doesn't name what this shop *does* carry — the app only knows what you
    // last got here, which on a shelf holding several versions is a fact about
    // one purchase and not about today.
    // The alternative rides inside the marker that's already there rather than
    // adding a line, exactly as a substitute does on the unavailable case
    // above: a fourth caption is how the row becomes unreadable while walking.
    // "try" and not "get" — it's the best thing on record, not an instruction.
    //
    // And it drops the wanted product's name to make room, the same trade the
    // unavailable case makes one branch up. The row is one line
    // (`numberOfLines={1}`), and naming both boxes overflows on anything but
    // the shortest pair — with the *alternative* being what gets cut, which is
    // the half that tells you what to do. You already know what you came for;
    // what you need is what to reach for instead.
    //
    // Deliberately not the "Not here" that branch uses: the store *has* this
    // item, it just hasn't got your box, and collapsing those two claims into
    // one phrase would tell the user a shop had nothing when it had the thing
    // and not their version of it.
    case 'withoutProduct':
      return marker.alternativeProduct
        ? `Yours isn’t here, try ${marker.alternativeProduct}`
        : `No ${marker.wantedProduct} here`;
    // Names the store rather than the aisle it doesn't sell. "Not at CVS"
    // answers the question the row raises; "CVS doesn't sell Frozen" answers a
    // question about the shop, which is one the aisles sheet is for. It also
    // deliberately reads the same as the `unavailable` case above, because to
    // somebody holding the list the two mean the same thing — the difference
    // between them is about where the claim came from, and that is not the
    // reader's problem at a shelf.
    case 'outOfRange':
      // Same two shapes as `unavailable` above, for the same reason and with
      // the same trade: once there's something to grab instead, the store's own
      // name is the one fact on the row you don't need, because you're standing
      // in it.
      return marker.substitute
        ? `Not here, try ${marker.substitute.name}`
        : `Not at ${marker.shop.name}`;
    case 'only':
      return `Only at ${marker.shop.name}`;
    case 'usually':
      return `Usually ${marker.shop.name}`;
  }
}

/**
 * The caption for an `unavailable` or `outOfRange` marker once its row sits in
 * the list's "Not at <store>" group instead of inline (see GroceryScreen).
 *
 * The group's header names the store you're in, so the caption leaves that out
 * and says what a row away from its aisle can't: which aisle it belongs to,
 * which other store is on record as having it, and what to grab instead
 * ("Dairy: try Costco, or get margarine"). Each part is dropped when the app has
 * nothing on record for it, so a row with none of them says nothing at all (the
 * module's silence rule).
 * Empty for every other kind of marker, and a substitute this store also can't
 * sell has already been dropped before it gets here.
 */
export function describeGroupedUnavailable(marker: TripMarker, aisle?: string): string {
  if (marker.kind !== 'unavailable' && marker.kind !== 'outOfRange') return '';
  const advice = marker.elsewhere && marker.substitute
    ? `try ${marker.elsewhere.name}, or get ${marker.substitute.name}`
    : marker.elsewhere || marker.substitute
      ? `try ${(marker.elsewhere ?? marker.substitute)!.name}`
      : '';
  // An aisle alone isn't something worth a caption.
  if (!advice) return '';
  return aisle ? `${aisle}: ${advice}` : capitalize(advice);
}

/**
 * A cart nobody is adding to any more: something is checked, and the newest
 * check is older than a trip can live (`TRIP_MAX_MS`). Null when the cart is
 * empty, when anything was checked inside that window (someone is shopping),
 * and when no checked row knows its age, because an unknown age is never read
 * as stale.
 *
 * **The newest check decides, not the oldest.** One carrot checked on Saturday
 * must not turn a shop that started ten minutes ago into "a cart from
 * Saturday"; the card is for a cart that has gone quiet. `since` is that newest
 * check, which is what the card names.
 *
 * `listId` is the trolley on screen, and the caller leaves this out while a
 * trip is live: a running trip says where you are and needs no second card.
 */
export function staleCart(
  entries: readonly GroceryListEntry[],
  listId: string | null,
  now: Date,
): { count: number; since: string } | null {
  let count = 0;
  let newest = -Infinity;
  for (const e of entries) {
    if (e.listId !== listId || !e.checked) continue;
    count++;
    if (!e.checkedAt) continue;
    const at = Date.parse(e.checkedAt);
    if (!Number.isNaN(at) && at > newest) newest = at;
  }
  if (count === 0 || newest === -Infinity) return null;
  if (now.getTime() - newest < TRIP_MAX_MS) return null;
  return { count, since: new Date(newest).toISOString() };
}

/**
 * How the stale-cart card names the day: "earlier today", "yesterday", the
 * weekday inside the last six days, then the date. A day here is the logical
 * one (`dayResetTime`), so a cart checked at 1 AM is still "yesterday"'s.
 */
export function describeCartAge(since: string, now: Date, dayResetTime: string): string {
  const then = new Date(since);
  const today = logicalDayStart(now, dayResetTime);
  const thenDay = logicalDayStart(then, dayResetTime);
  if (thenDay.getTime() >= today.getTime()) return 'earlier today';
  if (thenDay.getTime() >= addDays(today, -1).getTime()) return 'yesterday';
  if (thenDay.getTime() > addDays(today, -7).getTime()) return format(thenDay, 'EEEE');
  return format(thenDay, 'MMM d');
}
