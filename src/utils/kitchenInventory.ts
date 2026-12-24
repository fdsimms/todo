import type { GroceryItem, ItemProduct, Leftover, LeftoverFreshness, SectionColor } from '../types';
import { factLines } from './factLines';
import { FROZEN_REASON, isPortionBox } from '../types';
import { OTHER_AISLE } from './groceryAisles';
import { groceryNameKey } from './groceryParse';
import { MARKED_ON_HAND_REASON, matchWeight, pantryEntries, sectionsInAisleOrder } from './grocerySuggest';
import { describeProduct } from './groceryProduct';
import { daysUntilDay, describeFrozenSince, describeOpenedOn, describeUseBy, freshnessFor, isUseUpSoon, liveUseBy } from './freshness';
import { liveExpiresAt } from './groceryShelfLife';
import { describeAge, isLiveLeftover, liveKeepUntil } from './leftovers';
import { aisleColorOf } from './sectionColor';

/**
 * What's in the kitchen, and what's about to be wasted — one read over the
 * four mechanisms that used to answer it separately (#1670).
 *
 * A person has one mental model here. A bag of spinach going off Thursday and
 * a container of chilli going off Thursday are the same fact to the cook, and
 * until this they lived in two different modals, with two different freshness
 * vocabularies, behind two separately-configured "Use up X" settings rows.
 * None of the four underlying decisions is reopened — `onHandUntil` is still a
 * self-expiring assertion, `probablyHaveReason` still a purchase-cadence
 * guess, `expiresAt` and `Leftover.keepUntil` still days rather than
 * `perishable` flags, and a `Leftover` still isn't a `GroceryItem`. What's new
 * is a level above them.
 *
 * **A view model, computed per render, never stored** — the `ContextRow`
 * pattern, and for its reason: a `KitchenEntry` carries only what a row draws,
 * so no reader is tempted to treat it as the source. The catalog row and the
 * container in the fridge stay canonical, and every correction still goes back
 * to them (`GroceryItemSheet`'s pantry pills, `LeftoverSheet`'s outcome
 * buttons). Nothing here writes anything.
 *
 * **The vocabulary, settled once so it can't drift.** The *kitchen* is
 * everything below: the *pantry* is the grocery half ("do I have it",
 * `probablyHaveReason`'s set), the *fridge* is the leftovers half, the
 * *freezer* cuts across both (either kind can be in it, and nothing in it is
 * counting down), and a *use-by* day is what anything not frozen counts down
 * to. `KitchenScreen` renders the
 * kitchen; `LeftoversCard` renders the fridge alone, because that card's rows
 * drag onto a night of the week and a bag of spinach is not a dinner.
 *
 * **Two things it deliberately doesn't grow**, both already ruled out by
 * `KitchenScreen`'s own note: quantities, per-row expiry editing and a check-in
 * gesture (that's the maintained inventory that dies in week three), and any
 * reading of `probablyHaveReason` returning null as *absence*. Null there is
 * ignorance — it's the default state of nearly every item in a catalog — so
 * what it means is that the row simply isn't in this list, never that the
 * kitchen is out of it.
 */

/**
 * `product` is a *box* of a catalog row rather than the row itself — the
 * Beyond packet as opposed to "vegan ground beef". It's a third kind rather
 * than a flag on `grocery` because everything downstream switches on this: the
 * ✕ writes a different column, the drop resolves to a different action, and
 * the sheet it opens is a different sheet. See `ItemProduct.onHandUntil`.
 */
export type KitchenKind = 'grocery' | 'leftover' | 'product';

/**
 * The stable id one row of the kitchen goes by — what `KitchenEntry.id` is
 * built from, and what a kitchen link's `item` query param carries. Kind-
 * prefixed because a grocery item and a leftover both draw their raw id from
 * the same `generateId()`, so the kind is what a collision (however
 * unlikely) can't confuse into opening the wrong sheet.
 */
export function kitchenEntryId(kind: KitchenKind, sourceId: string): string {
  return `${kind}-${sourceId}`;
}

/**
 * `kitchenEntryId` read back the other way, or null for anything that isn't one
 * of these.
 *
 * What it's for: a link naming a row that *isn't in the list*. Every entry id
 * in a live `KitchenEntry` can be matched by identity, so the screen's focus
 * effect looks the id up in `entries` first — but a pantry check
 * (`pantryCheckTasks.ts`) is by definition about an item the pantry has stopped
 * vouching for, so its own link never matches one. The id still names a real
 * catalog row, and the sheet the screen would have opened is the right place to
 * land, so it opens that instead.
 *
 * Split on the *first* hyphen and validated against the two kinds, because a
 * `generateId()` may itself contain one — the prefix is the only part with a
 * known shape.
 */
export function parseKitchenEntryId(
  entryId: string
): { kind: KitchenKind; sourceId: string } | null {
  const cut = entryId.indexOf('-');
  if (cut <= 0) return null;
  const kind = entryId.slice(0, cut);
  const sourceId = entryId.slice(cut + 1);
  if (!sourceId) return null;
  if (kind !== 'grocery' && kind !== 'leftover' && kind !== 'product') return null;
  return { kind, sourceId };
}

/**
 * Where the bare `dundundun://kitchen` link lands — the grocery and leftover
 * use-up generators' own link (groceryExpiry.ts, leftoverTasks.ts) when built
 * through `kitchenLinkUrl` below, so a "Use up X" task opens into KitchenScreen
 * rather than the bare grocery list a "Grocery run" task's
 * `dundundun://groceries` link opens.
 */
export const KITCHEN_LINK_URL = 'dundundun://kitchen';

/**
 * The use-up generators' actual link: the bare kitchen link when `entryId` is
 * omitted, or `dundundun://kitchen?item=…` when it names one row — which
 * KitchenScreen opens straight to, rather than leaving the user to find "Use
 * up spinach"'s spinach among everything else in the pantry.
 */
export function kitchenLinkUrl(entryId?: string | null): string {
  return entryId ? `${KITCHEN_LINK_URL}?item=${encodeURIComponent(entryId)}` : KITCHEN_LINK_URL;
}

/**
 * The heading a container files under, where a catalog row files under its
 * aisle.
 *
 * A place, not a rank: it leads the sections whatever state its containers are
 * in, because an aisle order is the user's walk round a shop and a fridge has
 * no position in one.
 */
export const FRIDGE_SECTION = 'In the fridge';

/**
 * Where anything frozen files, from either half of the kitchen — a bag of peas
 * and a container of chilli sit under one heading, because in the kitchen they
 * sit in one drawer.
 *
 * A place like the fridge, so it leads the aisles for the same reason (an aisle
 * order is a walk round a shop and a freezer has no position in one), and it
 * follows the fridge because the fridge is what's counting down. Everything
 * here has a suspended clock, which `compareKitchenEntries` would sort last
 * anyway.
 *
 * **This is the freezer's whole visible surface, and that's deliberate.** The
 * feature could have been one flag that quietly stopped a task, but the thing
 * that actually gets lost is the food, not the notification — a section is how
 * you find the chicken you froze in July. It's also why a frozen *grocery* row
 * leaves its aisle: nothing in the freezer is filed by which aisle it came from.
 */
export const FREEZER_SECTION = 'In the freezer';

/**
 * A section of Pantry: the aisle's own color, so an aisle looks the same there and on
 * Groceries, with teal for the fridge (as Leftovers is on Meal plan) and blue for the
 * freezer. Null for Other, which is drawn gray.
 */
export function pantrySectionColorOf(section: string): SectionColor | null {
  if (section === FRIDGE_SECTION) return 'teal';
  if (section === FREEZER_SECTION) return 'blue';
  return aisleColorOf(section);
}

/**
 * What a frozen-portion row is called where a box's row would name its brand
 * (`KitchenEntry.productName`). Plain on purpose: the item's name is the line
 * above it and the freezer is the heading it sits under, so the one thing left
 * to say is that this is part of the item rather than all of it.
 */
export const PORTION_LABEL = 'Portion';

/** One thing in the kitchen, in the shape a row draws it. */
export interface KitchenEntry {
  /**
   * Stable across renders and prefixed by kind, because it's the list key: a
   * catalog row and a container can share a list, and an id collision is how a
   * row ends up rendering someone else's content.
   */
  id: string;
  /**
   * The row this was built from — a `GroceryItem.id`, a `Leftover.id`, or an
   * `ItemProduct.id` for a box. Its own field rather than `id` with the prefix
   * peeled off at the call site, for `ContextRow.sourceId`'s reason: a screen
   * re-deriving a store key by string surgery is how the two quietly stop
   * matching.
   */
  sourceId: string;
  kind: KitchenKind;
  title: string;
  /**
   * Which box this row is about — "Beyond", "Arnold's whole wheat" — or null
   * for every row that's about a whole item or a container, which is most of
   * them.
   *
   * Its own field rather than folded into `title` because the two rows an item
   * splits into are still rows about that food: the pantry reads as a list of
   * things you have, with the packet named underneath, not as a list of brands.
   * It leads the caption for the same reason `describeOpenedOn`'s clause sits
   * there — it's the detail that tells two otherwise identical rows apart.
   */
  productName: string | null;
  /**
   * The catalog row a box hangs off, for a `product` entry — what the ✕ and the
   * drop need to reach the item's aisle and shelf life. Null for the other two
   * kinds, where `sourceId` already is the item.
   */
  itemId: string | null;
  /**
   * Which heading it files under — `FREEZER_SECTION` for anything frozen, else
   * `FRIDGE_SECTION` for a container and the item's aisle for a catalog row.
   *
   * The freezer is checked first for both kinds, which is why this no longer
   * follows from `kind`: a place beats a filing, and a bag of peas in the
   * freezer is not in the Frozen aisle of a shop, it's in the freezer.
   */
  section: string;
  /**
   * The `YYYY-MM-DD` day it's answerable to, or null when nothing is counting
   * down. Null is the ordinary case for the pantry half: the shelf-life
   * lexicon is a whitelist of things that actually go off, so most of a
   * catalog carries no date and says nothing about one.
   */
  useBy: string | null;
  /** Where that day puts it on the one ladder. Null exactly when `useBy` is. */
  freshness: LeftoverFreshness | null;
  /** Calendar days until `useBy`; negative is past. Null when there's no clock. */
  daysLeft: number | null;
  /**
   * Why it's in the kitchen at all, one fact each — `probablyHaveReason`'s own
   * words for a catalog row ("last bought Jul 12") and when it was opened, the
   * container's age for a leftover ("2 days in the fridge"). Those functions
   * own the wording; a second phrasing here would be a second thing to keep
   * true. Empty when the row has nothing to say. `kitchenRowFacts` is what a
   * row draws.
   */
  reasons: string[];
  /** "Use by today", "2 days past" — empty when nothing is counting down. */
  useByCaption: string;
  /** Everything the row says in one spoken line: the product, the reasons, then the use-by clause. */
  caption: string;
  /**
   * Also on this week's shopping list. Always false for a leftover, which has
   * no list to be on.
   *
   * Rows on the list are deliberately still in the inventory — an item can be
   * both recently bought and back on the list, and dropping it would make
   * something marked "Got it" vanish the moment it was added to a list, which
   * reads as the assertion having been forgotten.
   */
  onList: boolean;
  /** What a search matches against — the catalog's own name key, or the title's. */
  matchKey: string;
}

export interface KitchenSection {
  section: string;
  data: KitchenEntry[];
}

/**
 * Reading order for the kitchen: what's on a clock first, soonest day first,
 * then a container ahead of a catalog row, then by name.
 *
 * **The ladder's own order falls out of the day** — `over` before `due` before
 * `soon` before `fresh` — which is why this sorts on `useBy` directly rather
 * than on `freshnessRank` and then the day: they'd agree, and one key is one
 * thing to keep right. `sortLeftovers` has always ordered the fridge card this
 * way.
 *
 * The two tie-breaks are the ones a single-line consumer needs (#1670): three
 * things all due today have to be *ranked*, not merely labelled, and between a
 * container and a bag of spinach the container goes first, because a cooked
 * portion spoils harder. Name last so the order is stable rather than
 * depending on insertion.
 *
 * Anything with no use-by day sorts after everything that has one. That's the
 * ignorance rule again: a rice with no date isn't fresher than a spinach with
 * one, it's simply not in the conversation.
 */
export function compareKitchenEntries(a: KitchenEntry, b: KitchenEntry): number {
  if ((a.useBy === null) !== (b.useBy === null)) return a.useBy === null ? 1 : -1;
  if (a.useBy !== null && b.useBy !== null && a.useBy !== b.useBy) {
    return a.useBy.localeCompare(b.useBy);
  }
  // Leftover against everything else, not kind against kind: with a third
  // kind ('product') this answered 1 both ways round for a catalog row against
  // a packet row, so their order depended on the input's.
  if ((a.kind === 'leftover') !== (b.kind === 'leftover')) return a.kind === 'leftover' ? -1 : 1;
  return a.title.localeCompare(b.title);
}

/**
 * Everything the app currently thinks is in the kitchen, most urgent first.
 *
 * The two halves, and exactly why each row is here:
 *
 * - **The fridge is every live `Leftover`** — one that hasn't been closed out.
 *   Each always has a `keepUntil`, so each is always on the ladder.
 * - **The pantry is `pantryEntries`**, which is exactly the set
 *   `probablyHaveReason` answers for. Deliberately not "everything carrying an
 *   `expiresAt`": that column outlives the food (nothing clears it when the
 *   bag is finished), so reading it as membership would keep a bag of spinach
 *   in the kitchen for ever, months past a "Out of it" the user has already
 *   typed. `probablyHaveReason` stays the single owner of "do I have this",
 *   and the use-by day is only ever read off a row it has already vouched for.
 */
export function kitchenInventory(
  items: readonly GroceryItem[],
  leftovers: readonly Leftover[],
  now: Date = new Date(),
  /**
   * Every box in the catalog. Empty — the default — is exactly the behaviour
   * this had before boxes could carry pantry state, one row per item, which is
   * also what every item with nothing said about its packets still gets.
   */
  products: readonly ItemProduct[] = [],
  /**
   * The ids in *any* trolley (`listedAnywhere` in `groceryLists.ts`), for the
   * row's "on the list" clause.
   *
   * The broad reading rather than `item.onList`, which since separate lists
   * answers for the home list alone (see `GroceryItem.onList`): a row is on a
   * list, and a pantry row saying so has no business caring which. Empty — the
   * default — falls back to the item's own flag, which is what every caller did
   * before lists existed.
   */
  listed: ReadonlySet<string> | null = null
): KitchenEntry[] {
  const entries: KitchenEntry[] = [];

  for (const leftover of leftovers) {
    if (!isLiveLeftover(leftover)) continue;
    // Through liveKeepUntil, so a frozen container reads exactly like an
    // undated catalog row: no day, no ladder, no rank. `leftoverFacts` owns
    // the caption either way, which is what keeps this row and the fridge
    // card's row saying the same thing.
    const useBy = liveKeepUntil(leftover);
    // A frozen container answers both halves differently: the reason it's here
    // is the freezer rather than its age (describeAge counts from `storedAt`,
    // and a portion frozen on day two spent only one of those days in the
    // fridge), and the clock clause is the freeze date rather than a countdown.
    const reason = leftover.frozenAt ? FROZEN_REASON : describeAge(leftover, now);
    const useByCaption = leftover.frozenAt
      ? describeFrozenSince(leftover.frozenAt, now)
      : describeUseBy(leftover.keepUntil, now);
    entries.push({
      id: kitchenEntryId('leftover', leftover.id),
      sourceId: leftover.id,
      kind: 'leftover',
      title: leftover.title,
      productName: null,
      itemId: null,
      section: leftover.frozenAt ? FREEZER_SECTION : FRIDGE_SECTION,
      useBy,
      freshness: useBy ? freshnessFor(useBy, now) : null,
      daysLeft: useBy ? daysUntilDay(useBy, now) : null,
      reasons: [reason],
      useByCaption,
      caption: `${reason}, ${useByCaption}`,
      onList: false,
      matchKey: groceryNameKey(leftover.title),
    });
  }

  for (const { item, reason, product } of pantryEntries(items, now, products)) {
    // A box answers all four of these for itself, falling back to its item only
    // for the use-by day — which it does because a shelf life is a fact about
    // the food rather than about the brand (see `GroceryItem.shelfLifeDays`),
    // so an unopened packet is answerable to the day the purchase set until
    // something is said about that packet in particular.
    const frozenAt = product ? product.frozenAt : item.frozenAt;
    const openedAt = product ? product.openedAt : item.openedAt;
    // Same suspension as above, off the catalog's own pair of fields. The
    // stored `expiresAt` is deliberately still there and deliberately not read:
    // it's the day this purchase *would* be answerable to, waiting for a thaw
    // to make it a countdown again.
    // A box that falls back to its item's day takes the item's suspension
    // with it: that day is paused while the item row is frozen, and reading it
    // under the box's own (unfrozen) state would count it down anyway.
    const useBy = !product
      ? liveExpiresAt(item)
      : product.expiresAt !== null || product.frozenAt
        ? liveUseBy(product.expiresAt, product.frozenAt)
        : liveExpiresAt(item);
    // `reason` is already FROZEN_REASON for a frozen row — probablyHaveReason
    // and productHaveReason both return it — so this only supplies the clock.
    const useByCaption = frozenAt
      ? describeFrozenSince(frozenAt, now)
      : useBy ? describeUseBy(useBy, now) : '';
    // The box's name is deliberately *not* folded into `reason`. On an item
    // that has split into two rows it is the only thing telling them apart, so
    // the row draws it in its own weight ahead of the caption rather than as
    // more caption — a mock of it at 390pt in both themes is the whole argument.
    // `caption` below still joins the two, because that's the accessible line.
    //
    // A frozen portion has no brand to name, and it still needs the label
    // more than any box does: it's the row that sits beside its own item's,
    // under the same name, with the rest of the pack counting down in the
    // aisle. See ItemProduct.isPortion.
    const productName = product
      ? isPortionBox(product) ? PORTION_LABEL : describeProduct(product)
      : null;
    // Opening joins the reason half rather than the clock half — it's evidence
    // about the jar, not a state of the countdown — so it follows "last bought
    // Aug 19" and comes before "Use by tomorrow". Dropped for a frozen row, which has already replaced the reason with the freezer.
    //
    // "marked as on hand" is left off: the row's "Have it" pill says the same
    // thing, so a caption repeating it only crowded out the product's name.
    // Every other reason (a purchase guess, the freezer, a thawed portion)
    // says something the pill can't and stays.
    const reasons = [
      reason === MARKED_ON_HAND_REASON ? '' : reason,
      openedAt && !frozenAt ? describeOpenedOn(openedAt, now) : '',
    ].filter(Boolean);
    entries.push({
      id: product ? kitchenEntryId('product', product.id) : kitchenEntryId('grocery', item.id),
      sourceId: product ? product.id : item.id,
      kind: product ? 'product' : 'grocery',
      title: item.name,
      productName,
      itemId: product ? item.id : null,
      // A box files by its own freezer claim and by its *item's* aisle: an
      // aisle is where the food lives in a shop, and two brands of one thing
      // are not in two different aisles.
      section: frozenAt ? FREEZER_SECTION : item.aisle || OTHER_AISLE,
      useBy,
      freshness: useBy ? freshnessFor(useBy, now) : null,
      daysLeft: useBy ? daysUntilDay(useBy, now) : null,
      reasons,
      useByCaption,
      caption: [productName, ...reasons, useByCaption].filter(Boolean).join(', '),
      onList: listed ? listed.has(item.id) : item.onList,
      matchKey: item.nameKey,
    });
  }

  return mergeItemRows(entries).sort(compareKitchenEntries);
}

/**
 * One row per item. An item the person has said something box-specific about
 * (`ItemProduct`'s own pantry claims) comes out of `pantryEntries` as its own
 * row plus a row per box, which on screen read as the same food listed twice.
 * Those fold back into one row carrying the item's name, with the box names on
 * it: the Pantry is a list of things you have, with the product named where
 * the app has a record of it.
 *
 * - **A lone box with no item row of its own stays a `product` row.** It is
 *   already one row, and its actions (frozen, opened, out) are about that one
 *   packet.
 * - **A folded row is an item row** (`kind: 'grocery'`, `sourceId` the item), so
 *   its actions are the item's, the blunt statements about all of it.
 * - **A frozen portion is not folded.** It is stock in another place rather
 *   than a product, so it keeps its own row in the freezer. Two named boxes
 *   list both names, in the order the rows already sorted them.
 * - **The earliest use-by day wins**, so folding two packets never hides the
 *   one about to go off. The reasons of every folded row are kept, so a frozen
 *   or opened box still says so; the section is the item row's, or the first
 *   box's when no item row exists.
 */
function mergeItemRows(entries: KitchenEntry[]): KitchenEntry[] {
  const groups = new Map<string, KitchenEntry[]>();
  const out: KitchenEntry[] = [];
  for (const entry of entries) {
    // A frozen portion is stock in another place, not a product of the item
    // ("Freeze some" put it in the freezer on purpose), so it keeps its row.
    if (entry.kind === 'leftover' || entry.productName === PORTION_LABEL) { out.push(entry); continue; }
    const itemId = entry.kind === 'product' ? entry.itemId! : entry.sourceId;
    const group = groups.get(itemId);
    if (group) group.push(entry);
    else groups.set(itemId, [entry]);
  }
  for (const [itemId, group] of groups) {
    if (group.length === 1) { out.push(group[0]); continue; }
    const base = group.find(e => e.kind === 'grocery') ?? group[0];
    const names = group
      .filter(e => e.kind === 'product' && e.productName)
      .map(e => e.productName as string);
    const dated = group.filter(e => e.useBy);
    const soonest = dated.length > 0
      ? dated.reduce((a, b) => (b.useBy! < a.useBy! ? b : a))
      : base;
    const productName = names.length > 0 ? names.join(', ') : null;
    // Every distinct thing the folded rows said, base first: a frozen or opened
    // box still reads as such on the one row, even though its own row is gone.
    const reasons = [...new Set([base, ...group].flatMap(e => e.reasons))];
    const useByCaption = soonest.useByCaption;
    out.push({
      ...base,
      id: kitchenEntryId('grocery', itemId),
      sourceId: itemId,
      kind: 'grocery',
      itemId: null,
      productName,
      useBy: soonest.useBy,
      freshness: soonest.freshness,
      daysLeft: soonest.daysLeft,
      reasons,
      useByCaption,
      caption: [productName, ...reasons, useByCaption].filter(Boolean).join(', '),
      onList: group.some(e => e.onList),
    });
  }
  return out;
}

/**
 * What's about to be wasted — down to its last day, or already past it — in
 * the same rank order.
 *
 * The one "what's dying" read both halves of the kitchen share, where the
 * fridge card and the catalog each had their own. It's a read for *surfaces*:
 * the two use-up generators keep their own triggers, because a grocery's is a
 * lead time back from the expiry (its task is meant to arrive days early) and
 * a leftover's is this line exactly — see `freshness.isUseUpSoon`, which both
 * now draw it through.
 *
 * **Empty is a first-class answer.** A screen can render an empty section, but
 * a single row on Today has to render nothing at all rather than an empty row,
 * so this returns `[]` and so does `kitchenFacts` — the same
 * silence-by-default discipline `tripMarkerFor` runs on.
 */
export function useUpEntries(entries: readonly KitchenEntry[]): KitchenEntry[] {
  return entries.filter(e => isUseUpSoon(e.freshness));
}

/**
 * What a row draws under its name, before the use-by day in its own tint: the
 * reasons, then whether it's on the list. The freezer is left out: the row is
 * under the Freezer heading and its use-by line reads "Frozen Jul 12".
 */
export function kitchenRowFacts(entry: Pick<KitchenEntry, 'reasons' | 'onList'>): string[] {
  return factLines([
    ...entry.reasons.filter(reason => reason !== FROZEN_REASON),
    entry.onList && 'on the list',
  ]);
}

/**
 * The kitchen's counts, a line each: "6 things in the pantry" and "2 to use
 * up", or just the first. "Pantry" because that's the screen's display
 * name (see `HubPills`' doc comment); the function itself keeps the
 * `Kitchen` name this whole module uses for the merged pantry-plus-fridge
 * concept.
 *
 * Shaped like `fridgeFacts`, which says the same thing about half of it.
 * Empty for an empty kitchen, so a caller renders no line rather than "0
 * things".
 */
export function kitchenFacts(entries: readonly KitchenEntry[]): string[] {
  if (entries.length === 0) return [];
  const base = `${entries.length} ${entries.length === 1 ? 'thing' : 'things'} in the pantry`;
  const urgent = useUpEntries(entries).length;
  return urgent > 0 ? [base, `${urgent} to use up`] : [base];
}

/**
 * The kitchen cut into headings: the fridge first, then the pantry in the same
 * walk order the shopping list uses.
 *
 * A kitchen isn't laid out like a shop, but the aisle is the filing the user
 * has already done, and a flat A–Z list of forty things answers nothing. The
 * fridge leads because it's a place rather than an aisle — see
 * `FRIDGE_SECTION`.
 *
 * Within a heading the rows are in `compareKitchenEntries` order, so a spinach
 * going off today sits above the flour that never will. That's the change the
 * merge is for: the pantry alone had nothing to be urgent *about*, so it sorted
 * by name.
 *
 * `query` filters by name with autocomplete's own matcher, so "do I have
 * flour" is one field away rather than a scroll.
 */
export function buildKitchenSections(
  entries: readonly KitchenEntry[],
  aisleOrder: readonly string[],
  query = ''
): KitchenSection[] {
  const queryKey = groceryNameKey(query);
  const matched = entries.filter(e => !queryKey || matchWeight(e.matchKey, queryKey) > 0);

  const fridge: KitchenEntry[] = [];
  const freezer: KitchenEntry[] = [];
  const byAisle = new Map<string, KitchenEntry[]>();
  for (const entry of matched) {
    // Both places are read off `section` now rather than off `kind`, which is
    // the change the freezer forces: a frozen bag of peas is a grocery row that
    // belongs under a place, so "which kind is it" stopped being the same
    // question as "which heading does it file under".
    if (entry.section === FREEZER_SECTION) {
      freezer.push(entry);
      continue;
    }
    if (entry.kind === 'leftover') {
      fridge.push(entry);
      continue;
    }
    const bucket = byAisle.get(entry.section);
    if (bucket) bucket.push(entry);
    else byAisle.set(entry.section, [entry]);
  }

  const sections: KitchenSection[] = [];
  if (fridge.length > 0) {
    sections.push({ section: FRIDGE_SECTION, data: fridge.sort(compareKitchenEntries) });
  }
  if (freezer.length > 0) {
    sections.push({ section: FREEZER_SECTION, data: freezer.sort(compareKitchenEntries) });
  }
  for (const { aisle, data } of sectionsInAisleOrder(byAisle, aisleOrder, compareKitchenEntries)) {
    sections.push({ section: aisle, data });
  }
  return sections;
}
