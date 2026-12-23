import { create } from 'zustand';
import { installNotificationBatch } from '../utils/storeBatch';
import type { FoodKind, FoodNutrition, GroceryGroupBy, GroceryItem, GroceryRecipeSource, GroceryList, GroceryListEntry, ItemProduct, ItemShopLink, ItemSubLink, PriceObservation, ProductRating, ReceiptStyle, Shop, StoreAlias } from '../types';
import { isPortionBox } from '../types';
import { currentSourcesOf, incomingSourcesOf, sourcesAfterMerge } from '../utils/recipeSources';
import {
  type DeletedItemSnapshot,
  listNameProblem,
  newListRow,
  newShopRow,
  preferredProductRow,
  pricedRows,
  renameRows,
  productEditRow,
  renamedShopRow,
  shopLinkRow,
  clearOtherStandingLinks,
  subLinkRows,
  chosenOptionRows,
  parkedOffList,
  mergedItemRow,
  setOtherNamesRow,
  deletedItemSnapshot,
} from '../utils/groceryItemWrite';
import {
  dbGetAllGroceryItems,
  dbInsertGroceryItem,
  dbUpdateGroceryItem,
  dbDeleteGroceryItem,
  dbRepointStoreAliases,
  dbRepointItemReferences,
  dbRestoreRepoint,
  dbFinishGroceryShopping,
  dbClearGroceryList,
  dbGetAllGroceryLists,
  dbInsertGroceryList,
  dbUpdateGroceryList,
  dbDeleteGroceryList,
  dbGetGroceryActiveList,
  dbSetGroceryActiveList,
  dbGetAllGroceryListEntries,
  dbSetGroceryListEntry,
  dbDeleteGroceryListEntry,
  dbClearGroceryListEntries,
  dbGetGroceryAisleOrder,
  dbSetGroceryAisleOrder,
  dbGetAllGroceryShops,
  dbInsertGroceryShop,
  dbUpdateGroceryShop,
  dbDeleteGroceryShop,
  dbSetShopExcludeFromSuggestions,
  dbSetShopAisles,
  dbSetShopAisleOrder,
  dbSetShopReceiptStyle,
  dbGetAllItemShopLinks,
  dbSetItemShopLink,
  dbDeleteItemShopLink,
  dbGetAllItemSubLinks,
  dbSetItemSubLink,
  dbDeleteItemSubLink,
  dbGetAllItemProducts,
  dbGetAllStoreAliases,
  dbSetStoreAlias,
  dbSetStoreAliasItemId,
  dbGetGtinLookup,
  dbSetItemProduct,
  dbSetProductGtin,
  dbDeleteItemProduct,
  dbGetLastShopId,
  dbSetLastShopId,
  dbGetTripShopId,
  dbGetTripStartedAt,
  dbGetTripBudgetMinor,
  dbSetTrip,
  dbGetGroceryAisleOverrides,
  dbSetGroceryAisleOverrides,
  dbGetGroceryHiddenAisles,
  dbSetGroceryHiddenAisles,
  dbGetGroceryNonFoodAisles,
  dbSetGroceryNonFoodAisles,
  dbGetGroceryGroupBy,
  dbSetGroceryGroupBy,
  dbTransaction,
} from '../db/database';
import { useRecipeStore } from './useRecipeStore';
import { clampSupplyReorderAt, restockedSupplyCount } from '../utils/supply';
import { useTaskStore } from './useTaskStore';
import { isStoreInternalGtin } from '../utils/gtin';
import { useSettingsStore } from './useSettingsStore';
import { useProjectStore } from './useProjectStore';
import { awayListDriver, isProjectAwayNow } from '../utils/awayDates';
import { getCurrentDayStart } from '../utils/dateUtils';
import { generateId } from '../utils/id';
import {
  HOME_LIST_NAME,
  isAwayList,
  entryFor,
  itemsOnList,
  withHomeMembership,
  nextListSortOrder,
} from '../utils/groceryLists';
import { appendPriceObservation } from '../utils/priceHistory';
import { planMergeItems } from '../utils/groceryMerge';
import { groceryNameKey, itemNameKey, parseGroceryInput, splitGroceryLines } from '../utils/groceryParse';
import { catalogItemForKey } from '../utils/groceryPlural';
import { hasUserFacts, factSignature, linkCounts } from '../utils/groceryFacts';
import { mergeQuantities } from '../utils/mealPlanGroceries';
import { defaultOnHandUntil, OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';
import { nextPurchaseIntervalDays } from '../utils/purchaseInterval';
import {
  acquiredRow,
  runningLowEntries,
  disposalRow,
  freezePortionRow,
  frozenRow,
  markedOutRow,
  onHandRow,
  openedRow,
  productFrozenRow,
  productOnHandRow,
  reviewedBoxRow,
  productOpenedRow,
  productsOutPlan,
  planAddToPantry,
  reviewedRow,
  runningLowRow,
  stapleRow,
  thawedPortionsOf,
} from '../utils/pantryWrite';
import { ensureProductFor, newItemRow, nextSortOrder, planGroceryAdd } from '../utils/groceryAdd';
import type { PantryReviewAnswer } from '../utils/pantryReview';
import { normalizeFoodKinds } from '../utils/foodKinds';
import { wantsShelfLifePrompt, type DisposalOutcome } from '../utils/itemDisposal';
import { expiresAtForOpening, expiresAtForPurchase, liveExpiresAt } from '../utils/groceryShelfLife';
import { finishedUseUpFor, useUpTaskDraft, useUpTaskDrift, wantsUseUpTask } from '../utils/groceryExpiry';
import { useUpSweepOrder } from '../utils/useUpSweep';
import { dropGeneratedTask, forfeitUseUpCoins, reconcileGeneratedTask, restoreUseUpCoins } from './generatedTaskSync';
import {
  aisleForName,
  normalizeAisleOrder,
  hiddenDefaultAisles,
  placeAisle,
  rememberAisles,
  remapRememberedAisle,
  forgetRememberedAisle,
  renameRememberedAisle,
  OTHER_AISLE,
} from '../utils/groceryAisles';
import { isTripLive, resolveActiveTrip } from '../utils/activeTrip';
import { shopAisleOrderToSave } from '../utils/groceryShops';
import { scheduleTripReminder, cancelTripReminder } from '../utils/notifications';
import { substituteQuantity } from '../utils/itemSubs';
import { productForGtin, productKeyFor, productsForItem, ratingCandidate } from '../utils/groceryProduct';
import { planBrandRename } from '../utils/brands';
import type { ScannedGtinLink } from '../utils/scanResolve';
import {
  aliasDraftsFrom,
  aliasItemIdFor,
  aliasKeyFor,
  gtinAliasText,
  type AliasDraft,
} from '../utils/storeAliases';
import { suggestGroceryAisles } from '../services/aiSuggestions';

/**
 * The grocery catalog, which is also the shopping list.
 *
 * One array of rows: `onList` decides what's on the list right now, and a row
 * that comes off the list stays in memory as catalog. Adding a name that's
 * already known flips `onList` instead of inserting — that single behaviour
 * (addByName below) is what gives autocomplete, the catalog and dedupe.
 *
 * **A row never leaves except by being asked to.** There used to be a second
 * axis, `inCatalog`, marking a first-typed name as provisional so that taking
 * it off the list deleted it; every feature that recorded a fact about an item
 * had to remember to promote the row, and one that forgot lost the fact on the
 * next unrelated removal. Removing from the list now parks, full stop. The one
 * sweep left is `clearList`, which drops rows carrying nothing anyone put there
 * — derived at the point of use by `hasUserFacts`, so a fact protects its own
 * row without anything having to be remembered.
 *
 * Same discipline as every other store here: write to SQLite first, then set().
 */

/**
 * How long a checked row stays struck-through in its own aisle before sinking
 * into "In cart". Long enough to see the tap land where your eye already is,
 * short enough not to feel stuck.
 */
const CART_HOLD_MS = 1200;

/** Shared empty set for `undoForAdds` callers where every id is newly minted. */
const EMPTY_IDS: ReadonlySet<string> = new Set<string>();

import {
  UndoableAction,
  UndoHistoryActions,
  undoHistoryActions,
} from '../utils/undoHistory';
import { keepUnchanged } from '../utils/structuralSharing';
import type { StoreLoadOptions } from '../utils/syncReloadScope';

// One shared timer, re-armed by each tap, exactly like armCompletionCollapse
// in useTaskStore — so a burst of checks sinks together instead of dribbling
// down one row at a time.
let cartHoldTimer: ReturnType<typeof setTimeout> | null = null;

const cartHoldReleaseListeners = new Set<() => void>();

/**
 * Hears the cart hold let go, immediately before the held rows sink into "In
 * cart", so the screen can animate the move (#2943). Returns the unsubscribe.
 *
 * An event rather than a state transition the screen watches for, because
 * `cartHoldIds` also empties for reasons that aren't this: an untick inside
 * the window, a re-add, a list switch or a clear. Only the timer's release is
 * a burst of rows leaving the aisle the eye is on, a second after the last
 * tap, with nothing at the call site to animate it. Every other path empties
 * it from a handler that already calls `animateLayout`, or shouldn't.
 *
 * Called before the `setState`, so a listener's `LayoutAnimation` is
 * configured ahead of the commit that moves the rows. The animation itself is
 * the screen's to run: the store can't import `react-native`, since its tests
 * run in Node, and only the screen knows whether a drag is holding the list.
 */
export function subscribeCartHoldRelease(listener: () => void): () => void {
  cartHoldReleaseListeners.add(listener);
  return () => { cartHoldReleaseListeners.delete(listener); };
}

function armCartHold(): void {
  if (cartHoldTimer) clearTimeout(cartHoldTimer);
  cartHoldTimer = setTimeout(() => {
    cartHoldTimer = null;
    if (useGroceryStore.getState().cartHoldIds.length > 0) {
      for (const listener of cartHoldReleaseListeners) listener();
      useGroceryStore.setState({ cartHoldIds: [] });
    }
  }, CART_HOLD_MS);
  // Without this, jest's node env hangs on the live handle at the end of a run.
  (cartHoldTimer as unknown as { unref?: () => void }).unref?.();
}

/**
 * Every add lands an item the offline lexicon couldn't place in Other the
 * instant it's typed — that stays true here, this only tries to do better a
 * moment later. Nothing here is load-bearing: an item added with no working
 * AI route (no key, no on-device model, or the feature switched off) just
 * keeps the aisle it already has, exactly as before this existed.
 *
 * A short debounce collects a pasted multi-line list into one batched
 * request instead of firing one per line, the same reasoning `suggestGroceryAisles`
 * itself chunks a big on-device batch for. Module-level rather than store
 * state: this is scratch work for one background sweep, not something any
 * screen reads, and putting it in Zustand would fire a re-render for a queue
 * nobody watches.
 */
const AUTO_AISLE_DEBOUNCE_MS = 400;
let pendingAutoAisleItems: { id: string; name: string }[] = [];
let autoAisleTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Queues a freshly-added item that landed in Other for a background AI
 * reclassification pass.
 *
 * Gated on having an Anthropic key, cheaply and directly — not on
 * `groceryAisleRoute()`, which is what a screen asks and would be the more
 * obviously "correct" check here. That route also answers for the on-device
 * engine, and answering means calling `isOnDeviceReady()`, which resolves the
 * native `todo-foundation-models` bridge — fine from a screen (nothing in this
 * app's test suite renders one; see CLAUDE.md's "no component or screen
 * tests"), but this is a *store* action, and stores are exactly what the
 * suite's ~11,000 tests exercise directly. `modules/todo-foundation-models`
 * imports `react-native` at module scope, which is outside this project's
 * jest `transformIgnorePatterns` — any test file that reaches this without
 * itself mocking `todo-foundation-models` (virtually all of them, since only
 * `aiSuggestions.test.ts` and `onDeviceModel.test.ts` have any reason to) hits
 * a hard CJS parse error, not a caught exception, and it doesn't stay
 * contained: it corrupted `todo-foundation-models`'s OWN virtual jest mock in
 * whichever of those two files happened to share a worker with the file that
 * triggered it, so the flakiness showed up as failures in tests this file
 * never touches. Requiring a key sidesteps the whole thing: with one
 * configured, `groceryAisleRoute()` resolves to `'claude'` without ever
 * asking about on-device (see its own "rule 2" in aiRouting.ts), so nothing
 * here ever reaches the bridge. A no-key, on-device-only install still gets
 * aisle sorting for what the lexicon missed — just from the manual "Tidy"
 * sheet, exactly as before this feature existed, not from this background
 * pass.
 */
function scheduleAutoAisleClassification(id: string, name: string): void {
  const { anthropicApiKey, aiFeatureConfig } = useSettingsStore.getState();
  if (!anthropicApiKey || !aiFeatureConfig.groceryAisles.enabled) return;
  pendingAutoAisleItems.push({ id, name });
  if (autoAisleTimer) return;
  autoAisleTimer = setTimeout(() => {
    const batch = pendingAutoAisleItems;
    pendingAutoAisleItems = [];
    autoAisleTimer = null;
    void runAutoAisleClassification(batch);
  }, AUTO_AISLE_DEBOUNCE_MS);
  // Same reasoning as armCartHold's — a scheduled-but-unfired pass shouldn't
  // hang jest's node env at the end of a run.
  (autoAisleTimer as unknown as { unref?: () => void }).unref?.();
}

/**
 * Applies whatever `suggestGroceryAisles` came back with, skipping anything
 * that isn't exactly where this pass found it.
 *
 * Deliberately not `setAisleMany`: that call is "a deliberate filing" by
 * design (see its own comment) and remembers it as a standing fact about this
 * shop. An unreviewed background guess is closer to the lexicon's own nature
 * — a guess about groceries, not a fact about this one — so it moves the row
 * and nothing else: no `aisleOverrides` entry a bad guess would otherwise
 * outrank the lexicon with forever, and no undo entry cluttering the stack
 * for a change the user didn't make.
 */
async function runAutoAisleClassification(batch: { id: string; name: string }[]): Promise<void> {
  let assigned: Record<string, string>;
  try {
    assigned = await suggestGroceryAisles(batch.map(b => b.name), [...useGroceryStore.getState().aisleOrder]);
  } catch {
    return;
  }
  const current = useGroceryStore.getState().items;
  const updates: GroceryItem[] = [];
  for (const { id, name } of batch) {
    const aisle = assigned[name];
    if (!aisle || aisle === OTHER_AISLE) continue;
    const item = current.find(i => i.id === id);
    // Renamed while the request was out: the aisle came back for the old name.
    if (!item || item.aisle !== OTHER_AISLE || item.name !== name) continue;
    updates.push({ ...item, aisle });
  }
  if (updates.length === 0) return;
  dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });
  const byId = new Map(updates.map(u => [u.id, u]));
  useGroceryStore.setState(s => ({ items: s.items.map(i => byId.get(i.id) ?? i) }));
}

/**
 * A row put back from an undo snapshot, keeping the membership columns it has
 * now. Those four mirror the list entries, which `writeMembership` keeps in
 * step in memory; the snapshot's copy is from before the action and would
 * undo a tick made since (`dbUpdateGroceryItem` leaves them alone on disk
 * for the same reason).
 */
function restoredRows(
  items: readonly GroceryItem[],
  snapshots: ReadonlyMap<string, GroceryItem>
): GroceryItem[] {
  return items.map(i => {
    const back = snapshots.get(i.id);
    if (!back) return i;
    // Off every list there's no entry for the slot to mirror, so the
    // snapshot's own value stands.
    return {
      ...back,
      onList: i.onList,
      checked: i.checked,
      sortOrder: i.onList ? i.sortOrder : back.sortOrder,
      choiceGroup: i.choiceGroup,
    };
  });
}

interface GroceryStore extends UndoHistoryActions {
  items: GroceryItem[];
  aisleOrder: string[];
  /**
   * Built-in aisles the user has deleted or renamed away. Kept because the walk
   * order is repaired against DEFAULT_AISLES at read time, which would
   * otherwise undo the delete — see normalizeAisleOrder. Derived from the saved
   * order rather than edited directly, so the two can't disagree.
   */
  hiddenAisles: string[];
  /**
   * Aisles holding things that aren't food — Household, Medicine &
   * Supplements, whatever a person has named theirs. Names are free text
   * (see aisleOrder), so this can't be inferred from a fixed list; it's the
   * flag every nutrition/food-log prompt checks before treating a catalog
   * row as something to eat. See isNonFoodAisle.
   */
  nonFoodAisles: string[];
  /**
   * The places you shop, and which items have been bought at each. They live
   * here rather than in a store of their own for the reason aisleOrder does:
   * they're grocery configuration read by the same screens, and a
   * `useGroceryShopStore` sitting next to `useGroceryStore` is a name nobody
   * would reliably pick between.
   */
  shops: Shop[];
  itemShops: ItemShopLink[];
  /**
   * "If there's no butter, use margarine" — every substitution the user has
   * recorded, in one flat list. Directional, so a both-ways swap is two rows;
   * see ItemSubLink, and utils/itemSubs.ts for the reads.
   */
  itemSubs: ItemSubLink[];
  /**
   * Every box the user has named, across every item, in one flat list — the
   * same shape `itemShops` and `itemSubs` take, and read the same way (filter
   * by `itemId`, resolve-or-shrug on a dangling pointer). See ItemProduct.
   */
  itemProducts: ItemProduct[];
  /**
   * What this app has been told a store's shorthand means. See StoreAlias.
   *
   * In the store rather than read per lookup like `gtin_lookups` is, because
   * unlike that cache these are consulted on every render of a review sheet
   * (once per line, against the whole set) and are small: bounded by the
   * phrases a person has actually confirmed, not by everything ever scanned.
   */
  storeAliases: StoreAlias[];
  /** The store the last trip was finished at, if it still exists. */
  lastShopId: string | null;
  /**
   * The trip happening right now: the store you said you're at, and when.
   *
   * Past tense above, present tense here — `lastShopId` is where the previous
   * shop *ended* and only ever preselects a picker, while these two say where
   * you are, and the list marks rows up accordingly. Never read them raw: they
   * are a stamp, not a state, and `resolveActiveTrip` is what turns them into a
   * store by checking both that it still exists and that the trip hasn't aged
   * out. `activeShop()` is that read.
   */
  tripShopId: string | null;
  tripStartedAt: string | null;
  /**
   * Rows the person has acknowledged as not at this trip's store ("Skip" in the
   * "Not at <store>" group). Session-only on purpose: it only hides a row for
   * the length of the trip, so it is cleared whenever a trip starts or ends and
   * nothing about it is written to the database or synced.
   */
  tripSkippedIds: string[];
  /**
   * What this trip was meant to cost, in minor units, or null for no ceiling.
   *
   * Optional forever. Absent means the running total still shows and is simply
   * compared to nothing — a budget is a thing you may want on one shop and not
   * the next, so its absence is an ordinary state rather than a feature
   * switched off. Belongs to the trip, so it is set when one starts and goes
   * when one ends.
   */
  tripBudgetMinor: number | null;
  /**
   * name_key → the aisle the user last filed that item under. Consulted ahead
   * of the lexicon when a row is created, so a correction sticks even after the
   * row it was made on is gone. See rememberAisles.
   */
  aisleOverrides: Record<string, string>;
  /** Checked rows still holding their place in their own aisle. */
  cartHoldIds: string[];
  /**
   * How the shopping list groups its unchecked rows — aisle (default),
   * recipe, or store. See buildGroceryRecipeSections and
   * buildGroceryStoreSections. A display setting, not a fact about any item,
   * so it lives here rather than on the rows themselves.
   */
  groceryGroupBy: GroceryGroupBy;
  setGroceryGroupBy: (groupBy: GroceryGroupBy) => void;
  /**
   * The shopping lists besides the one at home — "Airbnb", "Beach house". They
   * live here rather than in a store of their own for the reason `shops` and
   * `aisleOrder` do: grocery configuration read by the same screens.
   *
   * **The home list is not in here**, and that absence is the design — see
   * `GroceryList`. Anything rendering a picker has to put it in front by hand,
   * which `HOME_LIST_NAME` is for.
   */
  lists: GroceryList[];
  /**
   * Which lists every row is in, and its place in each — the membership itself.
   * See `GroceryListEntry`: a row can be in two trolleys at once, so this is a
   * flat table rather than a field on the item, read the same way `itemShops`
   * and `itemSubs` are (filter by `itemId`, resolve-or-shrug on a dangling id).
   *
   * **Never read `item.checked`/`item.sortOrder`/`item.choiceGroup` off `items`
   * to answer a question about a list.** Those four columns mirror the *home*
   * entry (see `GroceryItem.onList`), which is the right answer only when the
   * home list is the one you meant. `itemsOnList(items, listEntries, listId)` is
   * how you get a list's rows, and it writes that list's values over them.
   */
  listEntries: GroceryListEntry[];
  /**
   * The list the Groceries screen is showing, or null for the one at home.
   *
   * **Every add lands on this list**, wherever it comes from — the add field, a
   * recipe's ingredients, "I'm nearly out of this", the catalog's Add button.
   * That's the one rule the switcher rests on, and the alternative (asking
   * which list, per add) is a question nobody wants twelve times a trip.
   *
   * Persisted rather than session-only, because a vacation outlasts an app
   * launch. Repaired at read time against the lists that actually exist, the
   * same way `resolveActiveTrip` repairs a trip: a list deleted on another
   * device, or in a restore, falls back to home rather than showing an empty
   * trolley nobody can name.
   */
  activeListId: string | null;
  /**
   * Put the screen on the shopping list of the trip you are currently on, and
   * take it off again when you get back. See Project.awayListId.
   *
   * A `catchUpPasses` member beside `checkAwayVacation`, and the same shape:
   * it reconciles rather than fires once, it only ever switches back a list it
   * switched to, and a switch made by hand mid-trip is recorded against the
   * departure so it is not undone on the next foreground.
   */
  checkAwayGroceryList: () => void;
  setActiveList: (id: string | null) => void;
  /** Null when the name is blank or already taken. */
  addList: (name: string) => GroceryList | null;
  /** False when the name is blank or collides with another list. */
  renameList: (id: string, name: string) => boolean;
  /**
   * Deletes a list and parks whatever was in its trolley — see
   * `dbDeleteGroceryList` for why the parking isn't optional. Switches back to
   * home if this was the list being shown.
   */
  deleteList: (id: string) => void;
  reorderLists: (ids: string[]) => void;
  /**
   * The item a just-completed "Use up X" task points at — what
   * UseUpResolveSheet (mounted in AppNavigator) asks about as soon as it's
   * set, with an explicit "Used it up" / "Went bad" prompt, so completing
   * the task and correcting the pantry happen in one motion instead of the
   * task going quiet with the pantry untouched. Set by
   * useTaskStore.completeTask, cleared by uncompleteTask (same shape as
   * useMealPlanStore's cookRecap) and once the prompt is answered or
   * dismissed.
   *
   * Session-only, like the trip fields above: it's about a tap just made,
   * so there's nothing for it to mean on the next launch.
   */
  pendingUseUpItemId: string | null;
  setPendingUseUpItem: (id: string | null) => void;
  /**
   * The catch-up sweep over every use-up task, grocery and leftover together,
   * soonest use-by day first (`useUpSweepOrder`, #2924). Run by the catch-up
   * passes and on foreground, in place of the leftover-only sweep those used
   * to run.
   *
   * It exists for the shared cap. A grocery item declined a slot had no second
   * chance before: every grocery reconcile runs off a mutation of that item, so
   * once the first tasks were done the rest waited for an edit that might never
   * come. Walking both kinds in one queue by date is also what makes the
   * setting's "closest date first" hold across them, rather than leftovers
   * always claiming open slots ahead of groceries because their sweep ran first.
   */
  reconcileAllUseUpTasks: () => void;
  /**
   * The row a "how did this go" question is currently outstanding for, and
   * which of the two questions it is.
   *
   * `'ask'` is the question itself, raised by a single-row `markOutOfMany` with
   * no outcome. `'shelfLife'` is what a "went bad" answer can turn into once
   * it's happened more than once (`wantsShelfLifePrompt`) — an offer to shorten
   * what the app thinks this keeps for, which is the one action the record
   * actually supports.
   *
   * **Session-only, same as `pendingUseUpItemId` above**: it's about a tap just
   * made, so there's nothing for it to mean on the next launch, and a question
   * about a bag of spinach thrown out last Tuesday isn't one anyone can answer.
   * That's also what takes the place of a dismissal stamp — see
   * `OfferBanner`, whose callers make the same call.
   */
  disposalOffer: { itemId: string; stage: 'ask' | 'shelfLife' } | null;
  dismissDisposalOffer: () => void;
  /**
   * "How was it?" for a product the person has just finished. Raised by a
   * per-product "Out of it" and by "Used it up" (`ratingCandidate` decides
   * whether there is one product it is unambiguously about), and never by
   * "Went bad": spoiled is not disliked. Session-only for the reason
   * `disposalOffer` is. `rateOfferedProduct` writes through `updateProduct`, so
   * a rating given here is the same row write as one given in ProductSheet.
   */
  ratingOffer: { itemId: string; productId: string } | null;
  rateOfferedProduct: (rating: ProductRating) => void;
  dismissRatingOffer: () => void;
  /**
   * Ask about a product the person just ate (a food log entry made from one).
   * Does nothing when it is already rated or no longer exists.
   */
  offerProductRating: (productId: string) => void;
  initialized: boolean;

  /**
   * The most recent undoable grocery mutation — same shake-to-undo mechanism
   * useTaskStore drives, kept as a twin field here rather than folded into
   * that store because the two catalogs of undoable actions (tasks, grocery)
   * are otherwise unrelated. useShakeToUndo compares both stores' `at` and
   * offers whichever is freshest.
   */
  /** The top of `undoStack`, mirrored. See useTaskStore's own note. */
  lastAction: UndoableAction | null;
  undoStack: UndoableAction[];
  redoStack: UndoableAction[];

  /** `reload` (after a sync) keeps the open prompt and the cart hold; see `StoreLoadOptions`. */
  initialize: (opts?: StoreLoadOptions) => void;

  /**
   * Parse a typed line and put it on the list — creating the catalog row only
   * if it's new. `override` skips parseGroceryInput entirely and uses the
   * given name/quantity as-is — for GroceryAddField's per-token × button,
   * where the user has already decided which pieces of what they typed count
   * as quantity versus name and re-parsing `raw` would just reproduce the
   * split they rejected. `note` carries the pieces that are neither ("chopped",
   * "for margs") — they belong on the row, not in the name the catalog key and
   * the aisle lexicon are matched against.
   */
  addByName: (
    raw: string,
    override?: {
      name: string;
      quantity: string | null;
      note?: string | null;
      /** Files this row as one option of an either/or — see GroceryItem.choiceGroup. */
      choiceGroup?: string | null;
      /**
       * GroceryAddField's Brand/Variant chips — the one other way either field
       * is ever set besides GroceryItemSheet. Same merge rule as quantity/note:
       * applied only when this particular add actually carried one, so a bare
       * re-add can't wipe what's already on the row.
       */
      brand?: string | null;
      variant?: string | null;
      /**
       * Where a barcode source files this product, as an aisle — see
       * `aisleForProductCategory`.
       *
       * **Consulted last, after the remembered aisle and the name lexicon**, so
       * it can only place a row that would otherwise land in `Other` and can
       * never move one the other two already got right. A foreign taxonomy is a
       * weaker signal than either the user's own filing or a word the app's own
       * lexicon knows.
       */
      aisle?: string | null;
      /**
       * Whether `name` is still the barcode source's own words rather than
       * words a person chose — see `GroceryItem.nameFromScan`.
       *
       * **Only ever applied to a row this call mints.** A row the catalog
       * already had was named by whoever named it, and a scan landing on it
       * says nothing about that; overwriting the flag there would put somebody's
       * own spelling into a rename queue on the strength of an unrelated scan.
       */
      nameFromScan?: boolean;
      /** False files `brand`/`variant` without preferring it — see `GroceryAddOverride.preferBox`. */
      preferBox?: boolean;
    },
    source?: { recipeId: string; recipeTitle: string },
    /** `registerUndo: false` suppresses the per-call shake-to-undo entry — batch
     * callers (addManyFromText, addFromPlan) use this and register one
     * combined action of their own after the loop. */
    opts?: {
      registerUndo?: boolean;
      /**
       * Which list to add to. Omitted — every hand-driven caller — this is the
       * active list, which is the one rule the switcher rests on.
       *
       * The callers that name one are the two halves of the Reminders sync in
       * `remindersImportSync.ts` (the mirror's import, see `mirrorItems`, and
       * the capture drain), both pinned to the list at home: neither is a
       * person looking at the grocery screen, so the active list is whatever
       * happens to be open. Without it, a reminder imported while the Airbnb
       * list was on screen would land there, and the mirror's very next pass
       * would read the row as gone from home and delete the reminder it had
       * just come from.
       */
      listId?: string | null;
    }
  ) => GroceryItem;
  /** A pasted block, one item per line. */
  addManyFromText: (raw: string) => { added: GroceryItem[]; alreadyOnList: GroceryItem[] };
  addExisting: (id: string) => void;
  /**
   * `listId` names the list the rows join, defaulting to the active one (a tap on
   * the grocery screen). A caller that isn't looking at that screen, like a task
   * row's pantry check, passes `null` for the home list.
   */
  addExistingMany: (ids: string[], opts?: { listId?: string | null }) => void;
  /**
   * Puts each row straight into the cart: onto the list if it isn't there, and
   * ticked either way. For something that came home without ever being written
   * down (an incidental), where "add it, then find it and tick it" is two steps
   * made with a bag in each hand.
   *
   * It is `addExistingMany` followed by `setCheckedMany` and nothing of its
   * own, so the undo is the add's: it takes back the rows this put on the list
   * and leaves a row that was already there, which was never this call's to
   * remove.
   */
  addToCartMany: (ids: string[], opts?: { listId?: string | null }) => void;
  /**
   * Puts a reviewed set of planned rows — currently a recipe's ingredients —
   * onto the list in one transaction. See the implementation for why this isn't
   * just a loop over addByName at the call site.
   */
  addFromPlan: (rows: readonly PlannedRow[]) => PlanAddResult;

  toggleChecked: (id: string) => void;
  /**
   * Pins or unpins a row on the trolley being shown: "this is what I'm buying this trip".
   * Written on the (item, list) entry, so it syncs, and cleared by finishing a shop
   * on that list (`finishShopping`).
   */
  togglePinned: (id: string) => void;
  /**
   * toggleChecked's invariant (checked implies onList), applied to a whole
   * selection at once. On the trolley being shown unless `opts.listId` names
   * one — `null` for the list at home, which is what the Reminders mirror
   * means whatever list is on screen.
   */
  setCheckedMany: (ids: string[], checked: boolean, opts?: { listId?: string | null }) => void;
  setQuantity: (id: string, quantity: string | null) => void;
  setAisle: (id: string, aisle: string) => void;
  /**
   * Files each row under its aisle, and remembers each filing for the next
   * time the name is typed.
   *
   * `opts.registerUndo` files one undo for the batch, putting back both the
   * rows' aisles and the remembered filings this overwrote. Only the bulk
   * bar's Move to aisle passes it: the item sheet's picker is one row you can
   * see and re-pick, and the AI tidy is reviewed before it is applied.
   */
  setAisleMany: (assignments: Record<string, string>, opts?: { registerUndo?: boolean }) => void;
  /** False when the new name collides with another catalog row. */
  renameItem: (id: string, name: string) => boolean;
  /**
   * "cilantro" and "coriander" are one item wearing two names — this is the
   * merge renameItem's own doc comment defers to. `fromId`'s history folds
   * into `intoId` field by field (see the implementation for exactly how),
   * `fromId` is deleted, and the pair's recipes/remembered aisle re-key onto
   * `intoId` the same way a rename does. Registers shake-to-undo like almost
   * everything else in this store — the merge sheet confirms first as well,
   * the same double coverage `clearList` and `finishShopping` get, since a
   * merge folds enough state that a confirm before and an undo after both
   * earn their place. False when either id is unknown or they're the same
   * row.
   */
  mergeItems: (fromId: string, intoId: string) => boolean;
  /**
   * Writes one spelling of a brand onto every variant that carries it, under any
   * spelling. Refuses, rather than merging, when a change of brand would give an
   * item two variants with the same key. Not undoable, like a rename of an item.
   */
  renameBrand: (from: string, to: string) => { renamed: number } | { refusal: string };
  setNote: (id: string, note: string) => void;
  /**
   * Name a box under an item — "Arnold's wheat" under Bread. Returns the
   * product, which may be one that already existed: the brand/variant pair is
   * the identity (see `ensureProductFor`), so naming a box twice is one box.
   *
   * Null when neither field says anything, which is the caller's cue that
   * there was nothing to add.
   *
   * **Only the first one becomes the preference**, and that asymmetry is
   * deliberate: the first box named on an item with no opinion yet plainly is
   * the answer to "which one?", while a second is a box you're recording, not
   * a decision you've made. Promoting every new one would mean the list you
   * build to compare products silently re-decides for you each time you add
   * to it. `setPreferredProduct` is the deliberate version.
   */
  addProduct: (
    itemId: string,
    fields: { brand: string | null; variant: string | null; note?: string; rating?: ProductRating | null },
    /**
     * `promote: false` files the box without letting it answer "which one?" —
     * the product is recorded and `preferredProductId` is left exactly as it
     * was, even when the item hasn't got one.
     *
     * For the caller that is recording what it *observed* rather than what the
     * user *chose*: a barcode scan knows a box came home, which is not the same
     * statement as naming one in the product sheet. Unpacking twenty bags would
     * otherwise decide twenty items' preferences nobody asked about (#1866).
     * Every scan path passes it (the grocery scan, the pantry scan, the food
     * log scan). Defaults to promoting, which is every hand-driven caller.
     */
    opts?: { promote?: boolean }
  ) => ItemProduct | null;
  /**
   * Edit one box in place — its spelling, its note, its rating.
   *
   * Re-keys on a brand or variant change, so the identity follows the words.
   * False when the edit would collide with another product of the same item:
   * two boxes can't be the same box, and silently merging them would throw one
   * of their ratings and purchase counts away. The caller says so instead.
   */
  updateProduct: (
    id: string,
    patch: { brand?: string | null; variant?: string | null; note?: string; rating?: ProductRating | null }
  ) => boolean;
  /**
   * Which of an item's products it's asking for — the pointer that replaced
   * the old brand/variant strings. Null is "any of them will do".
   *
   * See GroceryItem.preferredProductId.
   */
  setPreferredProduct: (itemId: string, productId: string | null) => void;
  /**
   * Forget a box entirely. Every pointer at it goes with it (the preference,
   * the "last got here" observations, the per-store claims about it) — see
   * dbDeleteItemProduct, which owns that cascade.
   *
   * Deleting is genuinely rare and genuinely destructive: a product carries
   * the only record of having tried it. Marking one `avoid` is what the user
   * usually wants, and the sheet says so.
   */
  deleteProduct: (id: string) => void;
  /**
   * "Only this one" — whether the preferred product filters store availability
   * or is just shown on the row. See GroceryItem.productStrict.
   */
  setProductStrict: (id: string, strict: boolean) => void;
  /**
   * "They haven't got the one I want here", and taking it back. The only claim
   * a product rule filters on — see ItemShopLink.unavailableProductIds.
   *
   * The claim is stamped against the item's *preferred* product, because that
   * is what the user is standing in front of the shelf failing to find. On an
   * item with no preference there is nothing to claim, and this does nothing.
   *
   * Creates the link if there isn't one: the claim is about a store that stocks
   * the item, so it would be strange to require linking it first.
   */
  setProductUnavailable: (itemId: string, shopId: string, unavailable: boolean) => void;
  /**
   * The pantry, one box at a time — the four actions below are
   * `setOnHandUntil` / `markOutOfMany` / `setFrozen` / `setOpened` addressed to
   * a packet instead of to the catalog row it hangs off.
   *
   * They exist because an item can hold two packets at once and the item-level
   * columns can only describe one: two brands of vegan ground beef are the same
   * thing to a recipe and are still two separate things in the freezer. See
   * ItemProduct.onHandUntil for why there are four of these and not five, and
   * `grocerySuggest.productHaveReason` for what the pantry does with them.
   *
   * Each one mirrors its item-level twin exactly, down to the no-op guard and
   * the re-dating rules, so a box and an item can never drift on what "frozen"
   * or "opened" means. What they deliberately don't mirror is a *cascade*:
   * saying something about one packet says nothing about the item or about the
   * other packet, which is the entire point.
   */
  setProductOnHandUntil: (id: string, until: string | null) => void;
  /**
   * "Out of it" for a box — the ✕ on a Pantry row that names one. Batched like
   * `markOutOfMany` and returning how many rows actually changed, so a caller
   * can tell a real correction from a no-op.
   *
   * Deliberately without `markOutOfMany`'s disposal question: that offer hangs
   * off the item's own usedUp/spoiled counters, which stay item-level (how
   * often *this food* gets wasted is the useful record, and splitting it per
   * brand would leave both halves too thin to say anything).
   *
   * A frozen portion is deleted rather than marked: a named box is worth
   * remembering after the packet is gone (its rating, its barcode), and a
   * portion is nothing but the packet. See ItemProduct.isPortion. Undo puts
   * it back.
   */
  markProductsOutOf: (ids: readonly string[]) => number;
  /**
   * This box in or out of the freezer. Suspends its own countdown only.
   *
   * A frozen portion (`ItemProduct.isPortion`) coming out also gets a "Got it"
   * of its own, the item's usual window from now (`defaultOnHandUntil`). A
   * named box thawed with nothing said about it defers to its item, which is
   * right for a packet; a portion is nothing *but* its own claim, and without
   * one it would leave the pantry the moment it left the freezer.
   */
  setProductFrozen: (id: string, frozen: boolean) => void;
  /**
   * "Freeze some" — part of this item goes in the freezer and the rest stays
   * out, counting down, with its use-up task (#2925).
   *
   * Writes the item's one portion box (`ItemProduct.isPortion`), minting it the
   * first time and reusing it after, stamped frozen now with nothing else
   * claimed about it. **The item itself is not touched**: its `frozenAt` stays
   * clear, so its clock and its use-up task are exactly what they were, and the
   * portion answers for the frozen half on its own row in the pantry.
   *
   * A portion that is already frozen is left as it is and returned, so a
   * second tap can't restart the date it went in. Undoable like the item-level
   * freeze isn't, because this one can mint a row: undo deletes a portion it
   * made and puts back one it changed.
   *
   * Null when there's no such item.
   */
  freezePortion: (itemId: string) => ItemProduct | null;
  /** This box opened or resealed, re-dating it off the open lexicon. */
  setProductOpened: (id: string, opened: boolean) => void;
  /**
   * The pantry override — "Got it" / "Out of it" on GroceryItemSheet. A dumb
   * setter, same as setQuantity/setNote: the caller decides the value
   * (defaultOnHandUntil for "Got it", a past timestamp for "Out of it", or
   * null to clear back to grocerySuggest.probablyHaveReason's own guess).
   */
  setOnHandUntil: (id: string, until: string | null) => void;
  /**
   * "Out of it" for several rows at once — what a cook reports it used up
   * (CookRecapSheet), where the item sheet's pill says it one row at a time.
   *
   * Exactly the assertion that pill writes, batched: `OUT_OF_IT_UNTIL` on each,
   * nothing else touched. It's a separate action rather than a loop over
   * `setOnHandUntil` for the undo — a cook that reports three things is one
   * action the user took, and three entries in a queue shake-to-undo reads the
   * freshest of would let them take back one third of it.
   *
   * Rows already marked out are skipped rather than rewritten, so the count it
   * returns is what actually changed and an all-no-op call registers no undo.
   *
   * **`outcome` is for the caller that already knows how the thing left.** A
   * cook reports what it used up, so `CookRecapSheet` passes `'usedUp'` and
   * nothing is asked. Left off, a single-row call raises `disposalOffer`
   * instead, because a ✕ says only that the thing is gone. A multi-row call
   * with no outcome asks nothing at all: one question per row about a batch is
   * the same "recall five kitchens" the cook offer declines for
   * `bulkSetCooked`.
   */
  markOutOfMany: (ids: readonly string[], outcome?: DisposalOutcome) => number;
  /**
   * "Used it up" / "Went bad" for one row — the two ways out of the pantry,
   * recorded. See `GroceryItem.usedUpCount` for why these are counts and not a
   * shelf-life estimate.
   *
   * Deliberately separate from the assertion itself: the row is already marked
   * out by the time this is called, so an unanswered question leaves the pantry
   * exactly as correct as it was. The answer is the extra, and it's optional at
   * every point it's offered.
   */
  recordDisposal: (itemId: string, outcome: DisposalOutcome) => void;
  /**
   * "I have this" for something the app hasn't worked out on its own — the add
   * field on KitchenScreen. It writes exactly the assertion GroceryItemSheet's
   * "Got it" pill writes (defaultOnHandUntil, so it lapses on this item's own
   * cadence), which is the point: the pantry stays a set of catalog rows the
   * app computed and the user corrected, not a second table anyone has to keep
   * up. What it adds is a way to make that correction about an item that isn't
   * on the list and has never been bought through the app, which until now had
   * no sheet to open.
   *
   * **Never touches `onList`.** Saying you have flour is not a plan to buy
   * flour; a name already on the list stays on it, since the pantry lists those
   * rows too.
   *
   * Returns null for a name with nothing usable in it.
   *
   * `registerUndo: false` suppresses the per-call shake-to-undo entry, same as
   * `addByName`'s option and for the same reason — `addManyToPantry` uses it
   * and registers one combined action of its own after its loop.
   *
   * `onUndo`, if given, is handed the same revert closure `registerUndo`
   * would otherwise file under `lastAction` — called regardless of
   * `registerUndo`, so a caller that can't reach shake-to-undo (a sheet
   * presented as a native `Modal` sits above `UndoBar` too) can still offer
   * an immediate, local way back without reimplementing the revert itself.
   */
  addToPantry: (
    raw: string,
    opts?: {
      registerUndo?: boolean;
      onUndo?: (undo: () => void) => void;
      /**
       * Files a row this call *mints* as still wearing a barcode source's own
       * words — see `GroceryItem.nameFromScan`. Ignored for a name that
       * resolved to a row the catalog already had, exactly as `addByName`'s
       * own option is and for the same reason: that row was named by whoever
       * named it.
       */
      nameFromScan?: boolean;
    }
  ) => GroceryItem | null;
  /**
   * `addToPantry`, for a whole scan session at once — the barcode sheet's
   * "Add" button on the Pantry screen. Loops `addToPantry` with its undo
   * suppressed and registers one combined entry, the same shape
   * `addManyFromText` uses over `addByName`, and for the same reason: without
   * it, only the last barcode of a five-item scan would be undoable.
   *
   * Returns the number of names that actually produced a row — a name that
   * normalizes to nothing is skipped, same as a single `addToPantry` call.
   *
   * `frozenNames` is the scan sheet's per-row freezer toggle, matched back by
   * the same raw string a name landed under — safe because a name that
   * collides with another in this same batch already collapses onto one row
   * (`addToPantry` upserts by `nameKey`), so "frozen" collapsing with it too
   * is the existing model, not a new gap.
   *
   * `products` is the same barcode's own box — who makes it, which one it is
   * — keyed the same way `frozenNames` is. Applied through `addProduct` with
   * its default promotion rule, so the very first box a pantry item has ever
   * seen becomes what it shows, and a box it already has an opinion about
   * stays exactly what it was.
   *
   * Its `gtin` rides along for the same reason the whole map does: a row this
   * batch mints has no id until the loop below creates it, so the sheet that
   * read the barcode can't record the link itself. Linked once at the end,
   * after every box exists to be pointed at.
   *
   * Its `aisle` is the source's own category, applied only to a row this
   * batch mints (never to one it merely found) and only when the user has no
   * remembered correction for the name — the same restraint `addByName`'s own
   * `aisle` override takes, and the same guard `addStructuredIngredients`
   * checks before calling `setAisle` itself. A found row already has a filed
   * aisle of its own; a barcode's read of the source is not grounds to move it.
   *
   * `prices` is a receipt's own numbers, keyed by the same raw string for the
   * same reason again — a row this batch mints has no id to key by. Written
   * through `setItemPrice`, which is the deliberate part: this is not a trip.
   * A receipt read in the pantry says what something cost and nothing else, so
   * it records the price exactly as typing it into the item sheet would and
   * bumps no purchase count, mints no store link and makes no claim about what
   * that store stocks. `shopId` is which store's price it is, null for none;
   * an item with no link to that store still records its own price, same as an
   * unplaced trip does. Not part of the undo snapshot on this batch's *links*
   * — the item rows revert wholesale with everything else, matching how
   * `addProduct` is already treated here.
   *
   * `acquired` says every name is a packet that has just come home — a
   * receipt, or a barcode scanned off the bag — rather than a "Got it" about
   * one already in the cupboard. A row it finds then drops the three claims a
   * purchase refutes, the same three `finishShopping` clears: the old bag's
   * `frozenAt`, the old jar's `openedAt`, and `runningLowAt`. A running-low
   * row also comes off the home list, and off whichever other list
   * `setRunningLow` put it on (it adds to the active list, which can be an
   * away list): the thing it was on there to buy has just been bought. Still not
   * a trip, so no purchase count, and no use-by day for a row that had none; a
   * row that had one gets a fresh day for the new packet (`acquiredRow`), since
   * the old day was the old packet's. The use-up task follows the row, and undo puts back the rows, the
   * list entries and the tasks together. The scan sheet's own freezer toggle
   * still wins, applied after the clear, the way `finishShopping`'s
   * `frozenIds` does.
   */
  addManyToPantry: (
    names: readonly string[],
    frozenNames?: ReadonlySet<string>,
    products?: ReadonlyMap<
      string,
      {
        brand: string | null;
        variant: string | null;
        gtin?: string | null;
        aisle?: string | null;
        /** Rides through to `addToPantry`'s option of the same name. */
        nameFromScan?: boolean;
      }
    >,
    prices?: { byName: ReadonlyMap<string, number>; shopId: string | null },
    opts?: { acquired?: boolean }
  ) => number;
  /**
   * The day this should be used up by, as a `YYYY-MM-DD` key, or null for
   * "doesn't go off on a schedule worth naming".
   *
   * Unlike setOnHandUntil this isn't a dumb setter: writing the date is what
   * spawns, re-dates or drops the item's "Use up X" task, because the date is
   * the only thing that decides any of the three.
   */
  setExpiresAt: (id: string, expiresAt: string | null) => void;
  /**
   * Puts this item in the freezer, or takes it back out.
   *
   * **Freezing suspends; thawing restarts.** Going in stamps the instant and
   * touches nothing else — `expiresAt` keeps the day this purchase would have
   * been answerable to, and simply stops being read (`liveExpiresAt`). Coming
   * out re-stamps `expiresAt` from a *fresh* shelf life measured from now,
   * through the same `expiresAtForPurchase` a finished trip uses, because
   * that's what a thaw is: the food starts its clock over, and thawed chicken
   * keeping two days from today is exactly right where the stale day it went in
   * with is a fortnight past.
   *
   * An item the lexicon has never heard of, and that carries no
   * `shelfLifeDays`, thaws to no date at all — the same silence it had before
   * it was frozen, rather than a guess invented on the way out.
   */
  setFrozen: (id: string, frozen: boolean) => void;
  /**
   * Records that this has been opened, or takes that back.
   *
   * The third event that re-anchors a use-by day, and the one that needed its
   * own lexicon: `expiresAtForOpening` re-dates the row from
   * `OPEN_SHELF_LIFE_LEXICON` when the name is one opening actually starts a
   * clock for, and leaves the day exactly as it was otherwise. Un-marking is a
   * correction to a mis-tap, so it clears the stamp and leaves the date alone —
   * there is no old day to put back, and inventing one would be a third guess.
   */
  setOpened: (id: string, opened: boolean) => void;
  /**
   * "Opened" for several rows at once, dated — what a cook *used*, where
   * `markOutOfMany` beside it is what a cook *finished*.
   *
   * Exactly the stamp `setOpened(id, true)` writes, including the re-dating off
   * `OPEN_SHELF_LIFE_LEXICON`, batched for the one caller that reports a whole
   * ingredient list at once (`useMealPlanStore.setCooked` — see the note there
   * for why cooking is allowed to assert this when it is not allowed to assert
   * consumption). Rows already carrying an `openedAt` are skipped rather than
   * re-stamped, so the count it returns is what actually changed and a jar
   * opened last week keeps the day it was opened on.
   *
   * `at` is when the opening happened, defaulting to now. The cook path passes
   * the meal's own day when that day has passed: a Tuesday dinner ticked off on
   * Thursday opened its jar on Tuesday, and stamping now would hand it two
   * extra days of shelf life.
   *
   * **It registers no undo of its own**, unlike `markOutOfMany`. Nobody tapped
   * these rows — they are inferred from a tick on a meal, and that tick already
   * owns the shake (MealPlanScreen's `setCooked` registers it right after the
   * write, so an entry here would only be clobbered anyway). Resealing one is a
   * tap on the item's own sheet.
   */
  markOpenedMany: (ids: readonly string[], at?: Date) => number;
  /**
   * "I'm nearly out of this" — and, because that is the whole reason anyone
   * says it, puts the row on this week's list.
   *
   * **The one place a pantry assertion touches `onList`**, and the exception
   * that proves `addToPantry`'s rule. Saying you *have* something is not a plan
   * to buy it, which is why that path leaves the list alone; saying you're
   * nearly out is nothing but a plan to buy it, and making the user then find
   * the same item again in the add field is asking them to say it twice.
   *
   * **It reaches into `onList` in one direction only.** Marking adds; clearing
   * leaves the list exactly as it is. The column has several owners — a recipe
   * added it, the user typed it, a trip is about to buy it — and nothing on the
   * row records *which* of them put it there, so a clear that removed it would
   * be guessing with someone else's data. The add is undoable the moment it
   * happens (`setLastAction`), which is the honest answer for a mis-tap;
   * "I'm not nearly out any more" a week later is not a request to cancel the
   * shopping.
   *
   * `registerUndo: false` for a caller that isn't a person tapping the pill —
   * today that means the supply sweep (see `checkSupplyReorderTasks`), which
   * flags an item low because a task counted its last unit down. The add is
   * real either way; what must not happen is it sitting under the user's next
   * shake labelled as something they just did. Same opt-out `addToPantry`
   * takes, and the same rule the completed-task purge follows by not going
   * through `bulkDeleteTasks`.
   *
   * `listId` names the list the add joins, defaulting to the active one (a
   * tap). The supply sweep passes `null`, the home list: a supply is restocked
   * from a home trip, and joining an away list it would be flagged low, never
   * restocked there, and never offered to the home list afterwards.
   *
   * `addToList` overrides the "Running low adds to the list" setting, which is
   * what an omitted value reads. Only a caller that is itself a request to
   * reorder passes `true`.
   */
  setRunningLow: (
    id: string,
    low: boolean,
    opts?: { registerUndo?: boolean; listId?: string | null; addToList?: boolean }
  ) => void;
  /**
   * One card's answer in the pantry review deck (see
   * `src/utils/pantryReview.ts`).
   *
   * **Each answer writes exactly what its own pill already writes, and nothing
   * more.** "Still have it" is `setOnHandUntil`'s "Got it" value, "Out of it" is
   * the sentinel `markOutOfMany` writes, and "Running low" is `setRunningLow`
   * itself. The deck deliberately invents no cascade between them — a right
   * swipe does not clear a `runningLowAt`, because running low still means you
   * have it (see `probablyHaveReason`), and an "Out of it" does not either,
   * because the precedence already shadows it and a purchase clears both.
   *
   * **It raises no disposal question**, unlike a single-row `markOutOfMany`.
   * That offer asks how one thing left the pantry, and it is a good question
   * when a person has just tapped one ✕ deliberately; asked eleven times in a
   * row it is the "recall five kitchens" a batch already declines to ask (see
   * `CookRecapSheet` and `bulkSetCooked`). The bit still gets written, so the
   * pantry is correct either way and only the extra record is missed.
   *
   * **And it registers no undo**, unlike everything else in this store that
   * changes a row. A session is a run of small answers, so a queue holding
   * eleven of them would let a shake take back one eleventh of a pass the user
   * has already closed — and the deck offers its own per-card Undo, which is
   * the affordance a mis-swipe actually reaches for. `revertPantryAnswer` is
   * what that button calls.
   *
   * `opts.addToList` is whether this answer also puts the row on the home list.
   * For "running low" it overrides the "Running low adds to the list" setting;
   * for "out of it" nothing adds unless it is `true` (the deck never passes it).
   * The food log sheets pass it from their own switch.
   *
   * Returns the thawed portions an "out of it" answer deleted, the same ones
   * `markOutOfMany` deletes (see `ItemProduct.isPortion`), so the deck can
   * hand them back to `revertPantryAnswer`: the row snapshot alone can't
   * restore a box that is no longer there.
   */
  answerPantryReview: (
    itemId: string,
    answer: PantryReviewAnswer,
    opts?: {
      addToList?: boolean;
      /**
       * The box the answer is about, from a logged food that named one. "Still
       * have it" and "Bought more" then also mark that box on hand, so the
       * Pantry row can name the product. "Running low" and "Out of it" that put
       * the item on the list make it the box the list names, unless
       * `anyProduct` is set.
       */
      productId?: string | null;
      /** The list entry asks for any box of the item, not the logged one. */
      anyProduct?: boolean;
    }
  ) => ItemProduct[];
  /**
   * Write an item's own fields back, and the remembered aisle for its name (the
   * Activity screen's undo of an agent's catalog edit, `agentCatalogRevert.ts`).
   * `aisleOverride` null forgets the filing, which is what undoing a first
   * filing means.
   */
  restoreCatalogItem: (itemId: string, patch: Record<string, unknown>, nameKey: string, aisleOverride: string | null) => void;
  /**
   * Put back an item an agent deleted, with everything the delete took: its
   * boxes (and their barcodes), store links, substitutes, receipt names, list
   * entries and the remembered aisle for its name. Refuses when the id or the
   * name is back in the catalog.
   */
  restoreDeletedItem: (snapshot: DeletedItemSnapshot) => boolean;
  /**
   * Puts a row that still exists back to how `snapshot` found it: the item,
   * its products, store and substitute links, list entries and remembered
   * aisle. Rows made since are dropped. The item sheet's Cancel. False when
   * the row is gone (a merge or forget), since there is nothing to put back.
   */
  restoreItemEdits: (snapshot: DeletedItemSnapshot) => boolean;
  /**
   * Put an item's pantry state back exactly as an earlier snapshot had it (the
   * Activity screen's undo of an agent's pantry write, `agentPantryRevert.ts`).
   * `patch` is the item's pantry fields, `boxes` the item's boxes as they were
   * (upserted, which also restores a deleted portion), `removeBoxIds` boxes
   * that did not exist then, and `removeFromList` takes it back off the list at
   * home when running low had put it there. Guarded on the row still existing.
   */
  restorePantry: (itemId: string, patch: Record<string, unknown>, boxes: ItemProduct[], removeBoxIds: string[], removeFromList: boolean) => void;
  /**
   * Put one row back exactly as it was — the deck's Undo button.
   *
   * Takes the whole snapshot rather than an answer to invert, because the three
   * answers are not each other's opposites: undoing "Running low" means
   * restoring whatever `onList`/`sortOrder`/`lastAddedAt` were before it, which
   * only the row itself knows. Same shape `markOutOfMany`'s own undo closure
   * uses internally.
   *
   * A row deleted since the answer is left alone rather than resurrected.
   *
   * `entry` is that row's membership of the home list as it stood before the
   * answer, or null for "it wasn't in that trolley". It has to be passed
   * rather than derived, for the same reason the item snapshot does: "Running
   * low" puts a row on the home list, and only a snapshot taken beforehand
   * knows whether it was already there. See `GroceryListEntry`.
   *
   * `portions` is what `answerPantryReview` returned for the answer being
   * undone, put back unless they're already there.
   */
  revertPantryAnswer: (
    item: GroceryItem,
    entry: GroceryListEntry | null,
    portions?: readonly ItemProduct[],
  ) => void;
  /**
   * The remembered shelf life — a dumb setter, unlike setExpiresAt: this
   * never touches expiresAt or the use-up task on its own. See
   * GroceryItem.shelfLifeDays for when each one is the write to make.
   */
  setShelfLifeDays: (id: string, days: number | null) => void;
  /**
   * What a catalog row is made of, per 100g or per serving — the generic
   * food's panel, where `linkScannedGtins` writes the specific box's.
   *
   * Null clears it, and clearing means unknown rather than "contains
   * nothing": every reader goes through `nutritionFor`, which falls through
   * to whichever of the two rows has an answer. See FoodNutrition.
   */
  setItemNutrition: (id: string, nutrition: FoodNutrition | null) => void;
  /**
   * One box's own panel, which outranks the catalog row's — the specific pot
   * of yogurt rather than yogurt.
   *
   * Separate from `updateProduct` rather than another field on its patch,
   * because that one validates a brand/variant pair and can refuse the whole
   * write over a clash. A panel has nothing to clash with, and losing typed
   * nutrition to a duplicate-name refusal would be a confusing way to fail.
   */
  setProductNutrition: (id: string, nutrition: FoodNutrition | null) => void;
  /**
   * The per-item answer to "does this get a use-up task" — true, false, or
   * null to hand the question back to the setting. Reconciles immediately, so
   * the toggle in the item sheet is also what adds or removes the task.
   *
   * `reconcile: false` records the answer and stops there. Exactly one caller
   * wants that: undoing a task deletion, which has already put the row back
   * itself and is only clearing the opt-out that deletion wrote. Reconciling
   * there would re-decide the question against the *setting* and, with the
   * feature off, delete the task the user just asked to have back.
   */
  setUseUpTask: (id: string, value: boolean | null, options?: { reconcile?: boolean }) => void;
  setPantryCheckDeclinedAt: (id: string, value: string | null) => void;

  /**
   * Staple on/off — "always have it", GroceryItemSheet's third pantry pill.
   * Unlike setOnHandUntil this never expires, though an "Out of it" said after
   * it stands until the next purchase (`isStapleOnHand`). Turning it on takes
   * back one said before.
   */
  setStaple: (id: string, isStaple: boolean) => void;

  /**
   * Declares (or clears) the generic name this item is a variety of — the
   * "white onion is a kind of onion" write, GroceryItemSheet's Variety of
   * field. See GroceryItem.varietyOfKey for the semantics. Takes a name or a
   * key and normalises through groceryNameKey itself, refusing the item's own
   * key (a thing is not a variety of itself) and an empty result.
   */
  setVarietyOfKey: (id: string, key: string | null) => void;

  /**
   * Files what kind of food the item is, for a recipe's blanks. Null goes
   * back to the name's guess; an empty list means "offer it nowhere". See
   * GroceryItem.foodKinds.
   */
  setFoodKinds: (id: string, kinds: readonly FoodKind[] | null) => void;

  /**
   * Replaces the item's other names ("kombu" on dashima). Returns the names it
   * refused with the reason for each, so the sheet can say why one did not
   * stick. See GroceryItem.otherNames and `setOtherNamesRow`.
   */
  setOtherNames: (id: string, names: readonly string[]) => { name: string; reason: string }[];

  /**
   * Persists the Backfill screen's "don't ask again" list for one item —
   * same mechanism as `setCategoryBackfillDismissedFields`, just through the
   * generic `dbUpdateGroceryItem` rather than a dedicated column setter,
   * since items already have one.
   */
  setItemBackfillDismissedFields: (id: string, fields: string[]) => void;

  /**
   * Puts `GroceryItem.nameFromScan` back, for undoing a rename.
   *
   * **The only writer besides the insert paths, and deliberately a narrow
   * one.** `renameItem` clears the flag and nothing sets it again, which is
   * what makes it mean "still wearing the barcode's words" — but the Backfill
   * screen's undo has to restore the row it changed, flag included, or an
   * undone rename would leave the item out of the rename queue it came from.
   * Restoring is not deciding, which is why this may say `true` where nothing
   * else can.
   */
  setNameFromScan: (id: string, nameFromScan: boolean) => void;

  /**
   * Picks this row at the shelf: it stays (no longer an either/or) and every
   * other option in its group comes off the list. Registers one undo that puts
   * them all back exactly as they were, group included.
   *
   * Called by toggleChecked, so ticking a row *is* the choice — that's the
   * whole interaction, and the alternative is a loser sitting on the list
   * looking outstanding for ever, since finishShopping only clears what's
   * checked.
   */
  resolveChoice: (id: string, opts?: { listId?: string | null }) => void;
  /**
   * "These aren't alternatives after all" — unlinks the whole group, from the
   * item sheet. Takes the label off every member rather than just this row: one
   * remaining option is not a choice, so a partial unlink can't be a state.
   * `listId` as resolveChoice takes it: omitted is the list on screen.
   */
  clearChoice: (id: string, opts?: { listId?: string | null }) => void;

  removeFromList: (id: string) => void;
  /**
   * removeFromList over a whole selection at once. `opts.listId` as setCheckedMany's.
   *
   * `opts.registerUndo` files one undo for the batch, and only the bulk bar
   * and the item sheet's Remove from list pass it. Every other caller is either an undo itself (`undoForAdds`) or
   * something the app did unattended (the Reminders mirror), and neither is a
   * step the user took and might want back.
   */
  removeFromListMany: (
    ids: string[],
    opts?: { listId?: string | null; registerUndo?: boolean }
  ) => void;
  /**
   * Takes each row off the trolley it names, and registers one undo that puts
   * every one of them back as it stood: the tick, the place in the walk order,
   * the recipe's amount and its credit (#2912). Returns how many came off.
   *
   * For a caller that isn't somebody looking at the list, which is why every
   * row names its own list rather than defaulting to the active one: the meal
   * plan's "take its ingredients off the list?" offer is the first. It parks
   * exactly as `removeFromListMany` does, which it calls once per list.
   *
   * Destructive in the undo bar's sense, unlike a hand removal from the list,
   * because the rows go from a screen that isn't showing them.
   */
  takeOffLists: (refs: ReadonlyArray<{ itemId: string; listId: string | null }>, label: string) => number;
  /**
   * Builds the undo for a batch of adds, and is the only correct way to revert
   * one. **Call it immediately after the adds land**, because it snapshots the
   * rows as they then stand; the closure it returns is what goes on
   * `setLastAction`.
   *
   * `addByName` either mints a row or re-lists one that was already there, and
   * the undo differs: a minted row goes, a re-listed row goes back off-list.
   * That used to be a single `removeFromList` call for both, which worked only
   * because a first-typed row was provisional and deleted itself on the way off
   * the list. `preexisting` is the set of item ids from *before* the batch ran,
   * which is the only moment that difference is knowable.
   *
   * A minted row is spared if anything has been recorded on it *since* the add
   * — naming a brand and then shaking must not take the brand with it. That
   * needs a snapshot rather than a `hasUserFacts` call at undo time, which was
   * the bug this replaced: an add writes facts of its own (a parsed "2 gal", a
   * note, a Brand chip), so the predicate already answered true for a row that
   * had only ever been added, and "2 gal milk" became un-undoable. See
   * `factSignature`.
   */
  undoForAdds: (addedIds: readonly string[], preexisting: ReadonlySet<string>) => () => void;
  /**
   * `undoable` is for a delete a person just asked for (Forget): it snapshots
   * each row first and offers the undo bar, which puts them back through
   * `restoreDeletedItem`. The store's own deletes (an add's undo, a cleared
   * list, a pantry tidy) leave it off, since they are already an undo or are
   * undone by their own entry.
   */
  deleteItem: (id: string, opts?: { undoable?: boolean }) => void;
  deleteItems: (ids: string[], opts?: { undoable?: boolean }) => void;

  /**
   * Ends the trip: everything checked comes off the list and counts as bought.
   * Returns how many. `shopId` is optional — null records the purchase without
   * a place, exactly as every trip did before stores existed.
   *
   * `priceById` is optional in the same way and for the same reason: whatever
   * the user typed at the checkout, in minor units, and nothing for the rest.
   * An unpriced item keeps the price it had.
   *
   * `purchasedAt` defaults to now, same as always — a hand-finished trip has
   * no other answer. A scanned receipt can pass its own printed date instead,
   * so the purchase, its price and any shelf-life day it starts are dated
   * when the shop actually happened rather than when it got round to being
   * scanned (#1806).
   *
   * `frozenIds` overrides this trip's own `frozenAt: null` clear (see the
   * write below) for just those rows — the finish sheet's per-row freezer
   * toggle (#2925), which starts from the barcode scan sheet's own. Applied
   * here rather than at scan time because scanning only checks an item onto
   * the list; freezing a row this trip hasn't bought yet would be a claim
   * about food that isn't home. An id the trip
   * didn't actually purchase (marked unavailable, or substituted away) is
   * silently not among the rows this write touches, so flagging it here does
   * nothing rather than freezing the wrong row.
   */
  finishShopping: (
    shopId?: string | null,
    priceById?: Readonly<Record<string, number>>,
    purchasedAt?: string,
    frozenIds?: ReadonlySet<string>,
    /**
     * What a price was paid *for*, where a receipt said: "3.5 lb $10.47"
     * against a row listed as "2 lb". Without it the price was filed against
     * the list's quantity, a per-pound figure 75% too high. A row not named
     * here keeps the list's quantity, as before.
     */
    priceQuantityById?: Readonly<Record<string, string>>,
    /**
     * `itemIds` records exactly these rows as bought, on the home list, whether
     * or not they're in the trolley: a shop confirmed after the fact, for rows
     * the Reminders mirror took off the list when their reminders were cleared
     * (`ReminderRemovalsCard`). Anything ticked but not named is left in the
     * cart, since this is not the trip that bought it.
     */
    opts?: { itemIds?: readonly string[] }
  ) => number;
  /**
   * Records what one item cost, by hand. Writes the item's own price and — with
   * a store named — that store's, so a correction made while looking at a
   * store's price doesn't leave the two disagreeing.
   *
   * `null` clears it: a price you know to be wrong is worse than none, and the
   * pantry pills set the precedent that every automatic assertion here can be
   * taken back by hand.
   */
  setItemPrice: (id: string, minor: number | null, shopId?: string | null) => void;
  /**
   * Forgets what one store charged, and only that — the item's own price and
   * every other store's are left alone.
   *
   * Deliberately not `setItemPrice(id, null, shopId)`, which nulls the item's
   * price on the way past: "I don't know what Costco charges any more" is not
   * "I've never paid anything for this", and the second is what clearing the
   * item-level field means.
   */
  clearItemShopPrice: (itemId: string, shopId: string) => void;
  /** Abandons the trip: everything comes off the list, nothing counts as bought. */
  clearList: () => number;

  /**
   * Commit a drag on the list: each row's new rank in the walk order and the
   * aisle it was dropped into. One action rather than a reorder plus a
   * setAisleMany, because a drop decides both at once (see resolveGroceryDrop)
   * and two writes would leave a frame where the item had moved but not moved
   * aisle.
   */
  applyDrop: (placements: Array<{ id: string; sortOrder: number; aisle: string }>) => void;

  setAisleOrder: (order: string[]) => void;
  /**
   * Creates an aisle at the end of the walk order. Returns the canonical name —
   * the existing one when it's already there, so callers can select it either
   * way — or null when the name is empty.
   */
  addAisle: (name: string) => string | null;
  /**
   * Renames an aisle everywhere it's recorded: the walk order, every row filed
   * there, and every remembered filing that pointed at it. False when the name
   * is blank, taken, or the aisle can't be renamed ('Other').
   */
  renameAisle: (from: string, to: string) => boolean;
  /**
   * Deletes an aisle and files everything that was in it under 'Other'. A
   * no-op for 'Other' itself, which is the floor every unrecognised item lands
   * on and so has to exist.
   */
  deleteAisle: (aisle: string) => void;
  /**
   * Marks (or unmarks) an aisle as not food — see nonFoodAisles. A no-op for
   * 'Other', the same floor deleteAisle refuses to touch, since it's a catch-
   * all rather than a section anyone would call food or not-food.
   */
  setAisleNonFood: (aisle: string, nonFood: boolean) => void;

  /** Null when the name collides with an existing store. */
  addShop: (name: string) => Shop | null;
  renameShop: (id: string, name: string) => boolean;
  reorderShops: (ids: string[]) => void;
  deleteShop: (id: string) => void;
  /** "It has everything, but don't send me there" — pulls the store out of
   * primaryShopFor/exclusiveShopFor and the grocery-run task's store picker
   * while leaving manual linking and finishShopping untouched. */
  setShopExcludedFromSuggestions: (id: string, excluded: boolean) => void;
  /**
   * The aisles this store sells from — `null`, or an empty list, for one that
   * sells everything. See Shop.aisles.
   */
  setShopAisles: (id: string, aisles: string[] | null) => void;
  /**
   * The order this store's aisles are walked in, or `null` to walk the usual
   * order again (#2938). An order that walks the same as the usual one is
   * saved as `null` too (`shopAisleOrderToSave`). See Shop.aisleOrder.
   */
  setShopAisleOrder: (id: string, order: string[] | null) => void;
  /** What this store's receipts are worth reading. See ReceiptStyle. */
  setShopReceiptStyle: (id: string, style: ReceiptStyle) => void;
  /** Assert "this item is available here" without a purchase behind it. */
  /**
   * Records what a review sheet was applied with, so the same phrases resolve
   * without asking next time. One write per phrase; see `aliasDraftsFrom` for
   * why only a user's confirmation gets here.
   */
  rememberAliases: (drafts: readonly AliasDraft[]) => void;
  /** "What does this line mean at this store" — null when nothing has said. */
  aliasItemFor: (shopId: string | null, rawText: string) => string | null;
  /**
   * Records what a scan session was applied with, so the same barcode lands on
   * the same row next time however its name has drifted since.
   *
   * **Two links per scan, because they say different things.** The box
   * (`ItemProduct.gtin`) is what a barcode actually denotes, and it is what
   * lets a rescan restore the brand and variant rather than re-deriving them
   * from a product name the item may no longer resemble. The item (a GTIN-keyed
   * `StoreAlias`) is the fallback for the rows that have no box at all — an
   * unfound barcode the user named by hand, a record the source gave no brand
   * for — which is the case worth remembering most, since nothing else about
   * it is ever going to improve.
   *
   * A link naming a `brand`/`variant` the item has no product for writes only
   * the alias; nothing is minted here, because `addProduct` is the one path
   * that decides what a box is and whether it becomes the preference.
   */
  linkScannedGtins: (links: readonly ScannedGtinLink[]) => void;
  /**
   * The catalog row a barcode was last confirmed against, box first and item
   * second — see `linkScannedGtins`. Null when this code has never been named.
   */
  gtinItemFor: (gtin: string | null) => string | null;
  /** The box a barcode names, for restoring its brand and variant on a rescan. */
  gtinProductFor: (gtin: string | null) => ItemProduct | null;
  linkItemShop: (itemId: string, shopId: string) => void;
  /**
   * The same assertion over a set — the shopping-trip sheet's "actually, it
   * has more" correction, where the user is answering for a whole list at
   * once. One state update rather than N, and the single-item call routes
   * through it so the promotion rule can't drift between the two.
   */
  linkItemShopMany: (itemIds: string[], shopId: string) => void;
  unlinkItemShop: (itemId: string, shopId: string) => void;
  /**
   * The opposite claim: "this store doesn't have it". Written by the finish-
   * shopping sheet for whatever was left on the list after a trip, and by the
   * item sheet's own store picker.
   *
   * Takes a set for the same reason linkItemShopMany does — the trip answers
   * for a whole list at once — and leaves any purchase history on the row
   * alone: a shop that stocked it and stopped is the case, and clearing the
   * count to say so would destroy the record. See ItemShopLink.unavailableAt.
   */
  markItemsUnavailable: (itemIds: string[], shopId: string) => void;
  /**
   * "Instead of butter, margarine." Directional — `bothWays` writes the
   * reverse row as well, so the common symmetric case is one tap and the
   * asymmetric one ("milk instead of buttermilk", which doesn't run the other
   * way) stays expressible.
   *
   * Neither row needs promoting: saying what stands in for flour is a
   * statement about flour rather than about this week's list, and the link
   * itself is what keeps both rows through `clearList`'s sweep — see
   * `hasUserFacts`. This used to have to mark them by hand.
   *
   * A no-op for an item linked to itself, or for either half not existing.
   */
  linkItemSub: (
    itemId: string,
    subItemId: string,
    opts?: {
      note?: string | null;
      bothWays?: boolean;
      /**
       * "1 clove" → "1/4 tsp" — pass both or neither; one alone is dropped.
       * On `bothWays`, the reverse row gets these **swapped**
       * (`ratioTo`→`ratioFrom`, `ratioFrom`→`ratioTo`): the forward row's
       * ratio describes *this* item's own unit on the left, and the reverse
       * row's has to describe the *other* item's unit on its own left, or a
       * both-ways garlic↔garlic-powder link would have the reverse row
       * claiming a clove converts to a further clove.
       */
      ratioFrom?: string | null;
      ratioTo?: string | null;
      /**
       * "Always use this instead" — the standing swap (#1571). Never copied
       * onto the `bothWays` row, and writing it clears the bit on this item's
       * other substitutes and on the reverse link: one item has one answer to
       * "what do I always use instead", and a pair marked standing both ways
       * would swap into itself.
       */
      standing?: boolean;
      /** "Either one" (`ItemSubLink.either`): written both ways, never with `standing`. */
      either?: boolean;
    }
  ) => void;
  /**
   * The catalog row for a typed name, minting one off-list if there isn't one.
   *
   * The neutral half of `addToPantry`: same "find or add" field shape, minus
   * the on-hand assertion, because naming margarine as a substitute for butter
   * says nothing about whether you have any. Returns null for a name that
   * trims away.
   *
   * Off the list from the first moment, which `addByName` never produces:
   * naming something to record a standing fact about it is not a plan to buy
   * it this week.
   */
  ensureCatalogItem: (
    name: string,
    /** Files a row this call *mints* as still wearing a barcode source's own
     * words, exactly as `addByName`/`addToPantry`'s option of the same name
     * does. Ignored when the name resolved to a row that already existed. */
    opts?: { nameFromScan?: boolean }
  ) => GroceryItem | null;
  /** Drops one direction. The reverse row, if there is one, is left alone. */
  unlinkItemSub: (itemId: string, subItemId: string) => void;
  /** The caveat — "fine for frying, not for baking". Blank clears it. */
  setItemSubNote: (itemId: string, subItemId: string, note: string) => void;
  /**
   * Turns the standing swap on or off for one link, leaving the substitute
   * itself recorded either way — the Settings review list's one write, and the
   * whole of "turning the rule off restores everything".
   *
   * Turning it on enforces the same exclusivity `linkItemSub` does.
   */
  setItemSubStanding: (itemId: string, subItemId: string, standing: boolean) => void;
  /**
   * Turns "either one" on or off for a pair, both rows together, keeping the
   * note and ratio the link already has. On clears any "always" rule on either
   * item and any other pair either was in (`subLinkRows`); off leaves the
   * substitute recorded, like `setItemSubStanding`.
   */
  setItemSubEither: (itemId: string, subItemId: string, either: boolean) => void;
  /**
   * "Not at Safeway · or margarine", tapped: puts the substitute on the list
   * and takes the original off. The original's quantity carries over —
   * ratio-converted where the link names one, verbatim otherwise, since a
   * cooking amount is a floor and the best answer available — and its
   * ownership marker travels with it (see GroceryItem.quantityFromRecipe).
   *
   * Follows resolveChoice's own discipline rather than a lighter version of
   * it: snapshot both rows first and restore them exactly on undo.
   *
   * A no-op unless the original is actually on the list.
   */
  swapForSubstitute: (itemId: string, subItemId: string) => void;
  /**
   * Takes the claim back. An observed link keeps its purchases and simply stops
   * being marked; a link that was *only* the claim is deleted outright, because
   * clearing the stamp in place would silently turn "they don't have it" into
   * the opposite assertion ("I get it here" — purchaseCount 0, no stamp).
   */
  clearItemUnavailable: (itemId: string, shopId: string) => void;
  setLastShopId: (id: string | null) => void;

  /**
   * Say you're at a store. Explicit only — nothing in the app infers a trip,
   * because a wrong guess marks up the whole list in the one place it has to
   * stay scannable one-handed.
   *
   * `budgetMinor` omitted keeps the budget of a trip already running, which
   * is what changing store mid-shop is: the same shop moved, not a new one
   * with its ceiling silently cleared. Pass `null` to start with none.
   */
  startTrip: (shopId: string, budgetMinor?: number | null) => void;
  /** Set or clear the ceiling mid-shop. A no-op when no trip is running. */
  setTripBudget: (budgetMinor: number | null) => void;
  /**
   * End it. Called by the Clear button, by finishing a shop, and by clearing
   * the list — a trip whose list just went away is over whatever else happened.
   * Idempotent, so callers never have to check first.
   */
  endTrip: () => void;
  /** Hide an unavailable row for the rest of this trip, or bring it back. */
  skipForTrip: (id: string) => void;
  unskipForTrip: (id: string) => void;
  /**
   * The store you're at, or null. The only sanctioned read of the trip fields:
   * it drops a deleted shop and an aged-out trip, so no caller has to remember
   * to. Takes `now` so the callers that already have one don't disagree with it.
   */
  activeShop: (now?: Date) => Shop | null;
  /** Ends a trip that aged out while the app was open. Called on screen focus. */
  checkTripExpiry: () => void;

  itemByNameKey: (key: string) => GroceryItem | null;
  itemById: (id: string) => GroceryItem | null;
  /** The aisle the user has filed this name under before, if any. */
  rememberedAisleFor: (name: string) => string | null;
}

/** One reviewed line on its way to the list. `aisle` null means "no opinion". */
export interface PlannedRow {
  name: string;
  quantity: string | null;
  aisle: string | null;
  /**
   * The recipe this row came from, when unambiguous — null for a week-view
   * row that merged ingredients from more than one recipe, since there's no
   * single recipe left to credit. Applied to a row addFromPlan creates or
   * re-lists from off every list; see GroceryItem.sourceRecipeId.
   */
  sourceRecipeId?: string | null;
  sourceRecipeTitle?: string | null;
  /**
   * What each recipe asked for, on a row more than one recipe wanted. Carried
   * to `GroceryItem.recipeSources`; see there.
   */
  recipeSources?: GroceryRecipeSource[];
  /**
   * The either/or slot this row is one option of, as the recipe-side key
   * `choiceGroupKey` mints — see ClassifiedIngredient.choiceGroup. Rows sharing
   * one land on the list under a single opaque `GroceryItem.choiceGroup`, so
   * ticking one at the shelf takes the others off.
   *
   * **The key is translated, never stored.** A recipe's group label is a
   * heading over its ingredient list; a grocery row has nowhere to render one,
   * and two shops of the same recipe must not merge into one group weeks apart.
   * `addFromPlan` mints a fresh id per key per call, which is exactly the
   * lifetime of "this trolley".
   */
  choiceGroup?: string | null;
}

export interface PlanAddResult {
  /** Rows that weren't on the list and now are — new catalog rows and re-listed ones alike. */
  added: GroceryItem[];
  /**
   * Already on the list. Not necessarily untouched: see
   * `mergeOnListRecipeNeed` — a second recipe's need for the same row can
   * still fold its quantity in and clear a now-dishonest single-recipe credit,
   * even though the row isn't freshly (re)listed the way `added` rows are.
   */
  alreadyOnList: GroceryItem[];
  /**
   * The subset of `alreadyOnList` whose quantity this call changed, which is
   * what ticking an "Already on your list" row asks for. Counted apart so the
   * result can say "Updated 2 amounts" rather than "Nothing to add" after a
   * tap that did something. A merge that only dropped the recipe credit is
   * not counted: nothing the user sees on the row moved.
   */
  toppedUp: GroceryItem[];
  /**
   * Already in the trolley, and deliberately untouched. THIS IS THE WHOLE
   * REASON THIS FUNCTION EXISTS rather than a loop over addByName at the call
   * site: addByName sets `checked: false` on a row it finds, so adding a
   * recipe while standing in the shop would quietly pull things back *out* of
   * the trolley, one row at a time, with nothing on screen to say so. Checked
   * rows are reported and skipped.
   */
  skippedInCart: GroceryItem[];
}

/**
 * The alert a plan add closes with, shared by the two sheets that add a
 * recipe's or a week's ingredients. Each count is said on its own terms and
 * never added together (the discipline describeShops keeps), and a top-up
 * counts as having done something, so a deliberate one doesn't read
 * "Nothing to add / Added 0".
 */
export function describePlanAdd(result: PlanAddResult): { title: string; message: string; changed: boolean } {
  const added = result.added.length;
  const toppedUp = result.toppedUp.length;
  const untouched = result.alreadyOnList.length - toppedUp;
  const inCart = result.skippedInCart.length;
  const parts: string[] = [];
  if (added > 0) parts.push(`Added ${added}`);
  if (toppedUp > 0) parts.push(`Updated ${toppedUp} amount${toppedUp === 1 ? '' : 's'} already on your list`);
  if (untouched > 0) parts.push(`${untouched} already on your list`);
  if (inCart > 0) parts.push(`${inCart} already in your cart`);
  const changed = added > 0 || toppedUp > 0;
  return {
    title: changed ? 'On the list' : 'Nothing to add',
    message: parts.length > 0 ? parts.join(' · ') : 'Added 0',
    changed,
  };
}

/**
 * What a second recipe's need can still honestly change on a row that's
 * already on the list — returns the patched row, or null when nothing
 * qualifies, so the caller can skip writing a no-op.
 *
 * Unlike the off-list re-add in `addByName`'s existing branch, this row isn't
 * being (re)listed — it's already there for whatever reason put it there —
 * so nothing here touches `note`, `choiceGroup`, `lastAddedAt` or any of the
 * other fields that branch owns. Two things still change:
 *
 *  - **The quantity**, by listing both needs together through
 *    `mergeQuantities` — the same rule the week-plan merge and `mergeItems`
 *    already use, so "2 lb" standing + "1 lb" incoming reads "3 lbs" rather
 *    than silently staying at "2 lb" with the second recipe's need dropped.
 *    Only when the standing quantity is itself recipe-owned, though: a
 *    quantity the user typed by hand outranks every recipe, on the list or
 *    off, same rule `addFromPlan`'s own quantity write already follows.
 *  - **The attribution**, which drops to null the moment a *different*
 *    recipe's need lands on a row already credited to one. A row two recipes
 *    both want can't honestly be credited to either — the same reasoning
 *    `mealPlanGroceries` applies when a week's own ingredients overlap (see
 *    its `sourceRecipeId: null` on a multi-recipe group). A row not yet
 *    credited to anyone, or credited to this same recipe again, is untouched.
 */
function mergeOnListRecipeNeed(existing: GroceryItem, row: PlannedRow): GroceryItem | null {
  let changed = false;
  const patch = { ...existing };

  if (row.quantity && existing.quantityFromRecipe) {
    const merged = mergeQuantities([existing.quantity ?? '', row.quantity]);
    if (merged && merged !== existing.quantity) {
      patch.quantity = merged;
      changed = true;
    }
  }

  if (existing.sourceRecipeId && row.sourceRecipeId !== existing.sourceRecipeId) {
    patch.sourceRecipeId = null;
    patch.sourceRecipeTitle = null;
    changed = true;
  }

  const sources = sourcesAfterMerge(existing, row);
  if (sources) {
    patch.recipeSources = sources;
    changed = true;
  }

  return changed ? patch : null;
}

/**
 * What the undo bar says after a swap: both names, and the recipes the
 * substitute's row is now for, since the row can land among rows already there
 * and the swap would otherwise be easy to lose track of.
 */
export function swapLabel(fromName: string, toName: string, sub: GroceryItem): string {
  const titles = sub.quantityFromRecipe || sub.sourceRecipeTitle
    ? currentSourcesOf(sub).map(s => s.title).filter(Boolean)
    : [];
  const base = `Swapped ${fromName} for ${toName}`;
  return titles.length > 0 ? `${base}, for ${titles.join(' and ')}` : base;
}

/**
 * Saves a walk order and the tombstones that go with it.
 *
 * The hidden set is *derived from the order being saved* — whatever the caller
 * left out is a deletion — so there's no second thing to keep in step, and
 * re-adding a deleted built-in by name simply un-hides it.
 */
function commitAisleOrder(order: string[], used: readonly string[]) {
  const hidden = hiddenDefaultAisles(order);
  const normalized = normalizeAisleOrder(order, used, hidden);
  dbSetGroceryAisleOrder(normalized);
  dbSetGroceryHiddenAisles(hidden);
  return { aisleOrder: normalized, hiddenAisles: hidden };
}

// ─── Use-up tasks (#1106) ───────────────────────────────────────────────────
//
// The grocery item is the master and the task is the replica; these two
// helpers are every write that crosses the line. The projection rules — which
// items qualify, what the task says, which fields the item owns — are in
// utils/groceryExpiry so jest can reach them.
//
// **Reconciling runs on the transitions that change the expiry**, not on every
// grocery mutation the way a planned meal's tasks do. A meal moves nights, gets
// re-titled and re-scaled; a use-by date is stamped at the till and then left
// alone, so renaming an item or refiling its aisle has nothing to say to a
// task the user may since have dated, filed and annotated.

/**
 * Top up every supply stocked from one of the items just bought, and hand back
 * what each was on so the trip's undo can put it right.
 *
 * The closing half of the grocery bridge (see src/utils/supply.ts). A linked
 * supply doesn't get a reorder task — its item goes on the shopping list
 * instead — so the shopping trip is the *only* event that can ever put units
 * back on it. Without this the count would fall to zero and stay there, the
 * item would go back on the list on the next sweep, and buying it would change
 * nothing: an unrefusable line on the shopping list, which is the same trap
 * `projectsReviewedToday` closes one surface over.
 *
 * **`supplyRefillCount ?? max(1, reorderAt + 1 - supplyCount)` is the whole
 * subtlety.** When the user has said what a pack holds, that's exact. When they
 * haven't, the app tops the count up to one past the threshold: the least it can
 * credit that still clears it — enough that the loop above
 * can't happen, and never a number it made up about a pack it has never seen.
 * The editor's hint on the field is what steers anyone who wants it exact.
 */
function restockLinkedSupplies(boughtItemIds: ReadonlySet<string>): Map<string, number> {
  const taskStore = useTaskStore.getState();
  const before = new Map<string, number>();
  for (const task of taskStore.tasks) {
    const itemId = task.supplyGroceryItemId;
    if (!itemId || !boughtItemIds.has(itemId)) continue;
    if (task.supplyCount === null || task.completed || task.archived) continue;
    const credit = task.supplyRefillCount
      ?? Math.max(1, clampSupplyReorderAt(task.supplyReorderAt) + 1 - task.supplyCount);
    const next = restockedSupplyCount(task.supplyCount, credit);
    if (next === null || next === task.supplyCount) continue;
    before.set(task.id, task.supplyCount);
    // skipPostponeCount: this write moves no date, and the row's own schedule
    // is untouched — same reasoning reconcileGeneratedTask passes it.
    taskStore.updateTask(task.id, { supplyCount: next }, { skipPostponeCount: true });
  }
  return before;
}

/**
 * Brings this item's use-up task into line: creates it, updates it, or removes
 * it, depending on what the item now says. The create/update/delete machinery
 * is shared with every other generator (store/generatedTaskSync, #1524); what's
 * decided here is only what a grocery item wants.
 *
 * **A finished task blocks a new one only for the same use-by day** — hence
 * no `blocksOnFinished`. That flag is for a source that is one event (a
 * planned meal: mealShortfall, mealThaw, mealLogNudge), where a finished task
 * must not be followed by a second. A grocery item is a forever-row that gets
 * bought again and again: last month's ticked-off "Use up spinach" is history,
 * and the bag bought this afternoon needs its own. Reading the wider set here
 * would mean a staple got exactly one use-up task, ever. But a task finished
 * for the day the row still names is this packet's, so any edit that leaves
 * the day alone (un-marking Opened) must not hand it back: `finishedUseUpFor`,
 * the same test the foreground sweep applies.
 */
function reconcileUseUpTask(item: GroceryItem): void {
  const { groceryUseUpTasks, groceryUseUpLeadDays, groceryUseUpTaskCategory, useUpTaskCap } =
    useSettingsStore.getState();
  reconcileGeneratedTask({
    kind: 'groceryUseUp',
    sourceId: item.id,
    // No date guard here any more: wantsUseUpTask owns that precondition now,
    // and owning it in one place is what keeps the frozen case honest — this
    // used to re-check `expiresAt` because an explicit `useUpTask: true` could
    // outrank the qualifier and reach useUpTaskFields' `expiresAt!`.
    wanted: wantsUseUpTask(item, groceryUseUpTasks)
      && !finishedUseUpFor(useTaskStore.getState().tasks, item),
    drift: existing => useUpTaskDrift(existing, item, groceryUseUpLeadDays),
    draft: () => useUpTaskDraft(
      item, groceryUseUpLeadDays, groceryUseUpTaskCategory,
      useRecipeStore.getState().recipes, useGroceryStore.getState().items,
    ),
    useUpCap: useUpTaskCap,
  });
}

/**
 * Drops this item's use-up task because the item itself is going.
 *
 * Deliberately not `reconcileUseUpTask` on a cleared date: that path is a
 * correction to a row that still exists, while this one is a row that won't.
 * Completed tasks stay either way — forgetting an item must not erase the
 * Logbook, the same rule deleteGroup keeps for a stack's history.
 */
function dropUseUpTask(itemId: string): void {
  dropGeneratedTask('groceryUseUp', itemId);
}

/** (item, list) as one string, for the set/map keys below. */
function entryKey(itemId: string, listId: string | null): string {
  return `${itemId}\u0000${listId ?? ''}`;
}

/**
 * **The one write path for list membership**, and every action that puts a row
 * in a trolley or takes it out goes through it.
 *
 * One path because there are two things to keep in step on every such write and
 * both are easy to forget: the entries themselves, and the four columns on the
 * item that mirror the home entry (see `GroceryItem.onList`). `withHomeMembership`
 * does the second in memory and `dbSyncGroceryHomeColumns` does it in SQLite,
 * called from `dbSetGroceryListEntry`/`dbDeleteGroceryListEntry` — so a caller
 * here need only say which entries changed.
 *
 * Reaches the store through `useGroceryStore` rather than a captured `set`,
 * because it is declared above the store it writes to. Safe: it is only ever
 * called from inside an action, long after the module has finished evaluating.
 */
function writeMembership(changes: {
  upsert?: readonly GroceryListEntry[];
  remove?: ReadonlyArray<{ itemId: string; listId: string | null }>;
}): void {
  const upsert = changes.upsert ?? [];
  const remove = changes.remove ?? [];
  if (upsert.length === 0 && remove.length === 0) return;
  // One commit for the lot: a "Check all" over fifty rows was fifty
  // autocommits of an upsert, two reads and the mirror write each. Joins the
  // caller's transaction when there is one.
  dbTransaction(() => {
    for (const entry of upsert) dbSetGroceryListEntry(entry);
    for (const { itemId, listId } of remove) dbDeleteGroceryListEntry(itemId, listId);
  });
  useGroceryStore.setState(s => {
    const dropped = new Set(remove.map(r => entryKey(r.itemId, r.listId)));
    const replaced = new Set(upsert.map(e => entryKey(e.itemId, e.listId)));
    const listEntries = [
      ...s.listEntries.filter(e => {
        const key = entryKey(e.itemId, e.listId);
        return !dropped.has(key) && !replaced.has(key);
      }),
      ...upsert,
    ];
    const touched = new Set([...upsert.map(e => e.itemId), ...remove.map(r => r.itemId)]);
    return { listEntries, items: withHomeMembership(s.items, listEntries, touched) };
  });
}

/** Puts one row in one list's trolley, at the end of that list's walk order. */
function joinList(itemId: string, listId: string | null, at: string): void {
  const { listEntries } = useGroceryStore.getState();
  const existing = entryFor(listEntries, itemId, listId);
  if (existing) return;
  writeMembership({
    upsert: [{
      itemId,
      listId,
      checked: false,
      checkedAt: null,
      pinned: false,
      sortOrder: nextListSortOrder(listEntries, listId),
      choiceGroup: null,
      addedAt: at,
    }],
  });
}

/**
 * Holds the store's notifications for the length of one looping action, so a
 * recipe's ingredients or a pasted list tell subscribers once (see
 * `storeBatch.ts`). Installed by the creator below.
 */
let batchNotifications: <T>(fn: () => T) => T = fn => fn();

// The taps that write several rows and set more than once. Each is one commit
// and one notification: finishing a trip was five to ten commits for every
// item bought, and a tick told every selector on the screen twice.
const ONE_COMMIT_ACTIONS = [
  'finishShopping', 'clearList', 'deleteItems', 'toggleChecked', 'removeFromList', 'addByName',
] as const;

function inOneCommit(names: readonly (keyof GroceryStore)[], state: GroceryStore): GroceryStore {
  const actions = state as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of names) {
    const action = actions[name];
    actions[name] = (...args: unknown[]) => batchNotifications(() => {
      let result: unknown;
      dbTransaction(() => { result = action(...args); });
      return result;
    });
  }
  return state;
}

export const useGroceryStore = create<GroceryStore>((set, get, api) => (batchNotifications = installNotificationBatch(api), inOneCommit(ONE_COMMIT_ACTIONS, {
  items: [],
  aisleOrder: [],
  hiddenAisles: [],
  nonFoodAisles: [],
  shops: [],
  itemShops: [],
  itemSubs: [],
  itemProducts: [],
  storeAliases: [],
  lastShopId: null,
  tripShopId: null,
  tripStartedAt: null,
  tripSkippedIds: [],
  tripBudgetMinor: null,
  aisleOverrides: {},
  cartHoldIds: [],
  groceryGroupBy: 'aisle',
  lists: [],
  listEntries: [],
  activeListId: null,
  pendingUseUpItemId: null,
  disposalOffer: null,
  ratingOffer: null,
  initialized: false,
  lastAction: null,
  undoStack: [],
  redoStack: [],
  ...undoHistoryActions(set, get),

  initialize(opts) {
    const items = dbGetAllGroceryItems();
    // Repaired at read time and deliberately NOT written back: shipping a
    // bigger DEFAULT_AISLES later then needs no migration, and can't clobber
    // an order someone arranged to match their store.
    const hiddenAisles = dbGetGroceryHiddenAisles();
    const aisleOrder = normalizeAisleOrder(
      dbGetGroceryAisleOrder(),
      items.map(i => i.aisle),
      hiddenAisles
    );
    const nonFoodAisles = dbGetGroceryNonFoodAisles();
    const shops = dbGetAllGroceryShops();
    const itemShops = dbGetAllItemShopLinks();
    const itemSubs = dbGetAllItemSubLinks();
    const itemProducts = dbGetAllItemProducts();
    const storeAliases = dbGetAllStoreAliases();
    // Resolved against live shops rather than trusted: the setting outlives
    // the store it names, and a preselected shop that no longer exists would
    // record the next trip against nothing.
    const storedLast = dbGetLastShopId();
    const lastShopId = shops.some(s => s.id === storedLast) ? storedLast : null;
    // The trip is repaired the same way, against the clock as well as against
    // live shops, and — like the aisle order above — deliberately not written
    // back. A launch the morning after a shop simply has no trip: the rows are
    // still in the settings table and resolve to nothing for ever after, which
    // costs two dead keys and saves a write on every cold start.
    const storedTrip = resolveActiveTrip(
      dbGetTripShopId(),
      dbGetTripStartedAt(),
      shops,
      new Date()
    );
    const tripShopId = storedTrip?.id ?? null;
    const tripStartedAt = tripShopId ? dbGetTripStartedAt() : null;
    const tripBudgetMinor = tripShopId ? dbGetTripBudgetMinor() : null;
    // Repaired against the lists that exist, for the reason lastShopId above
    // is: the setting outlives the list it names, and a restore or a delete on
    // another device would otherwise leave the screen showing an empty trolley
    // it can't name. Not written back, like the aisle order and the trip.
    const lists = dbGetAllGroceryLists();
    const listEntries = dbGetAllGroceryListEntries();
    const storedList = dbGetGroceryActiveList();
    const activeListId = lists.some(l => l.id === storedList) ? storedList : null;
    // After a sync this is the same database under a screen that may be in
    // use, so what is session-only stays wherever its item is still here: a
    // prompt being answered, and the rows just ticked that are holding their
    // place (with the timer that lets them go). It used to close the prompt
    // and drop the hold whenever a sync brought any grocery row.
    const held = opts?.reload && get().initialized ? get() : null;
    const itemIds = held ? new Set(items.map(i => i.id)) : null;
    const stillHere = (id: string | null | undefined): boolean => !!id && !!itemIds && itemIds.has(id);
    if (!held && cartHoldTimer) {
      clearTimeout(cartHoldTimer);
      cartHoldTimer = null;
    }
    set(state => keepUnchanged(state, {
      items,
      aisleOrder,
      hiddenAisles,
      nonFoodAisles,
      aisleOverrides: dbGetGroceryAisleOverrides(),
      shops,
      itemProducts,
      itemShops,
      itemSubs,
      storeAliases,
      lastShopId,
      tripShopId,
      tripStartedAt,
      tripBudgetMinor,
      cartHoldIds: held ? held.cartHoldIds.filter(stillHere) : [],
      groceryGroupBy: dbGetGroceryGroupBy(),
      lists,
      listEntries,
      activeListId,
      pendingUseUpItemId: held && stillHere(held.pendingUseUpItemId) ? held.pendingUseUpItemId : null,
      disposalOffer: held && stillHere(held.disposalOffer?.itemId) ? held.disposalOffer : null,
      ratingOffer:
        held && stillHere(held.ratingOffer?.itemId) && itemProducts.some(p => p.id === held.ratingOffer?.productId)
          ? held.ratingOffer
          : null,
      initialized: true,
    }));
  },

  setGroceryGroupBy(groupBy) {
    dbSetGroceryGroupBy(groupBy);
    set({ groceryGroupBy: groupBy });
  },

  checkAwayGroceryList() {
    const settings = useSettingsStore.getState();
    const { activeListDrivenBy } = settings;
    const activeListId = get().activeListId;
    const projects = useProjectStore.getState().projects;
    const today = getCurrentDayStart();

    // Switched by hand since we switched it. Recorded against the departure
    // rather than the day, `awayPauseDeclinedFor`'s rule: switching back to the
    // home list on day three of a week away means "leave my lists alone for
    // this trip", and a day-scoped stamp would put you back on the trip's list
    // on the next foreground.
    if (activeListDrivenBy) {
      const owner = projects.find(p => p.id === activeListDrivenBy);
      const stillOurs = owner ? activeListId === owner.awayListId : false;
      if (!stillOurs) {
        if (owner && owner.awayStart && isProjectAwayNow(owner, today)) {
          useProjectStore.getState().updateProject(owner.id, {
            awayListDeclinedFor: owner.awayStart,
          });
        }
        settings.setActiveListDrivenBy(null);
        return;
      }
    }

    const driver = awayListDriver(projects, today);
    // A list deleted mid-trip resolves to nothing, and the nomination is left
    // alone rather than cleared: same resolve-or-shrug every cross-row pointer
    // in groceries takes, and a restore or a sync would bring the row back.
    const target = driver && get().lists.some(l => l.id === driver.awayListId)
      ? driver.awayListId
      : null;

    if (!target) {
      // Home again. Switching back matters more than switching there did: an
      // away list records nothing (see finishShopping), so a shop at home on a
      // list nobody switched off drops the purchase history, the prices, the
      // store link and the use-by days without saying so.
      if (activeListDrivenBy) {
        if (activeListId !== null) get().setActiveList(null);
        settings.setActiveListDrivenBy(null);
      }
      return;
    }

    if (activeListId !== target) {
      get().setActiveList(target);
      settings.setActiveListDrivenBy(driver!.id);
    } else if (activeListDrivenBy !== driver!.id) {
      // Already on the right list, but claimed by nobody or by a finished trip
      // — happens when the user switched there themselves before leaving.
      // Claiming it is what lets the switch home at the end still happen.
      settings.setActiveListDrivenBy(driver!.id);
    }
  },

  setActiveList(id) {
    const next = id && get().lists.some(l => l.id === id) ? id : null;
    if (next === get().activeListId) return;
    dbSetGroceryActiveList(next);
    // The trip goes with the list. A trip is "I'm standing in this store
    // shopping for this trolley", and switching trolleys makes the second half
    // false — leaving it running would keep marking rows up against a store
    // chosen for a list you're no longer looking at. Same three-terminator
    // discipline clearList follows, for the same reason.
    get().endTrip();
    // cartHoldIds are the just-ticked rows still holding their slot in the list
    // you were looking at. They mean nothing on another one, and a stale id
    // would hold a row of the new list in place.
    set({ activeListId: next, cartHoldIds: [] });
  },

  addList(name) {
    // Names are checked case-insensitively and against the home list's own
    // (`listNameProblem`).
    if (listNameProblem(name, get().lists)) return null;
    const list = newListRow(name, get().lists, generateId(), new Date().toISOString());
    dbInsertGroceryList(list);
    set(s => ({ lists: [...s.lists, list] }));
    return list;
  },

  renameList(id, name) {
    const list = get().lists.find(l => l.id === id);
    if (!list || listNameProblem(name, get().lists, id)) return false;
    const updated = { ...list, name: name.trim() };
    dbUpdateGroceryList(updated);
    set(s => ({ lists: s.lists.map(l => (l.id === id ? updated : l)) }));
    return true;
  },

  deleteList(id) {
    if (!get().lists.some(l => l.id === id)) return;
    // The rows park rather than being deleted, exactly as they do everywhere
    // else here — a list going away is a statement about the trip, not about
    // the milk. dbDeleteGroceryList owns the unlisting; see its note for why
    // leaving the rows pointed at a list that no longer exists would tip them
    // into the home trolley instead.
    const cleared = new Set(dbDeleteGroceryList(id));
    set(s => {
      // The entries are already gone in SQLite; this mirrors that and
      // recomputes each row's four mirror columns from what's left, so a row
      // still in another trolley goes on saying so.
      const listEntries = s.listEntries.filter(e => e.listId !== id);
      return {
        lists: s.lists.filter(l => l.id !== id),
        listEntries,
        items: withHomeMembership(s.items, listEntries, cleared),
        cartHoldIds: s.activeListId === id ? [] : s.cartHoldIds,
      };
    });
    if (get().activeListId === id) get().setActiveList(null);
  },

  reorderLists(ids) {
    const byId = new Map(get().lists.map(l => [l.id, l]));
    const ordered = ids.map(id => byId.get(id)).filter((l): l is GroceryList => !!l);
    // Anything the caller didn't name keeps its place at the end rather than
    // being dropped, the same tolerance reorderShops shows.
    for (const list of get().lists) if (!ids.includes(list.id)) ordered.push(list);
    const updated = ordered.map((l, i) => ({ ...l, sortOrder: i + 1 }));
    for (const l of updated) dbUpdateGroceryList(l);
    set({ lists: updated });
  },

  setPendingUseUpItem(id) {
    set({ pendingUseUpItemId: id });
  },

  reconcileAllUseUpTasks() {
    // Required lazily, as `reloadOtherStores` below does for the food log: the
    // leftover store reaches it at import, and so the Health bridge, which
    // nothing else loading this store needs.
    const { useLeftoverStore } = require('./useLeftoverStore') as typeof import('./useLeftoverStore');
    const leftoverStore = useLeftoverStore.getState();
    const order = useUpSweepOrder(
      get().items,
      leftoverStore.leftovers,
      useTaskStore.getState().tasks,
      useSettingsStore.getState().groceryUseUpTasks
    );
    for (const source of order) {
      if (source.kind === 'leftoverUseUp') {
        leftoverStore.reconcileLeftoverUseUpTask(source.id);
        continue;
      }
      // Re-read per step rather than off one snapshot: a reconcile writes only
      // tasks, but reading the row as it stands costs nothing and can't go stale.
      const item = get().items.find(i => i.id === source.id);
      if (item) reconcileUseUpTask(item);
    }
  },

  dismissDisposalOffer() {
    set({ disposalOffer: null });
  },

  rateOfferedProduct(rating) {
    const offer = get().ratingOffer;
    set({ ratingOffer: null });
    if (offer) get().updateProduct(offer.productId, { rating });
  },

  dismissRatingOffer() {
    set({ ratingOffer: null });
  },

  offerProductRating(productId) {
    const product = get().itemProducts.find(p => p.id === productId);
    if (!product) return;
    const item = get().items.find(i => i.id === product.itemId);
    const asked = ratingCandidate(get().itemProducts, product.itemId, item?.preferredProductId ?? null, productId);
    if (asked) set({ ratingOffer: { itemId: asked.itemId, productId: asked.id } });
  },

  /**
   * The whole product insight, in one function. A name we already know is put
   * back on the list; only a genuinely new one inserts a row. That's why
   * there's never a duplicate, why autocomplete has history to rank, and why
   * next week's list starts from what you actually buy.
   *
   * Registers shake-to-undo by default (`opts.registerUndo`, default true).
   * The two branches below undo differently and each says so where it is: a
   * row this call *inserted* is deleted, a row it merely re-listed is put back
   * off-list. That used to be one call to `removeFromList` for both, which
   * worked only because a first-typed row was provisional and so deleted
   * itself on the way off the list. Now that removal always parks, the branch
   * that created the row has to say so — which it is better placed to know
   * than a stored flag was. Batch callers (addManyFromText, addFromPlan) pass
   * `registerUndo: false` and register one combined action of their own
   * instead, so a ten-line paste doesn't leave only the last line undoable.
   */
  addByName(raw, override, source, opts) {
    // What this add does, decided before anything is written. The rules — the
    // singular/plural find, the three-way aisle precedence, and which fields a
    // re-add is allowed to overwrite — live in utils/groceryAdd.ts so the MCP
    // server can add to the list from Node without reaching this store. See
    // that file's header.
    //
    // `in` rather than `??` for the list, because null is a real answer — the
    // list at home — and the Reminders mirror passes exactly that.
    const plan = planGroceryAdd(
      raw,
      {
        items: get().items,
        itemProducts: get().itemProducts,
        listEntries: get().listEntries,
        aisleOverrides: get().aisleOverrides,
        aisleOrder: get().aisleOrder,
        listId: opts && 'listId' in opts ? opts.listId ?? null : get().activeListId,
        now: new Date().toISOString(),
      },
      override,
      source,
    );
    const { item, isNew, entry, product, wasOnList } = plan;

    if (product) dbSetItemProduct(product);
    if (isNew) dbInsertGroceryItem(item);
    else dbUpdateGroceryItem(item);
    set(s => ({
      items: isNew ? [...s.items, item] : s.items.map(i => (i.id === item.id ? item : i)),
      itemProducts: product ? [...s.itemProducts, product] : s.itemProducts,
      cartHoldIds: s.cartHoldIds.filter(x => x !== item.id),
    }));
    // The membership itself, after the row. Null means that list already holds
    // it, which is a no-op on purpose: the tick and the walk-order slot it
    // already had survive, so typing "milk" twice must not un-tick the milk in
    // your cart.
    if (entry) writeMembership({ upsert: [entry] });

    if (opts?.registerUndo !== false && (isNew || !wasOnList)) {
      get().setLastAction({
        label: `Added “${item.name}”`,
        // A minted row is taken back with the undo, unless something has been
        // recorded on it in the meantime; a re-listed one only parks. An empty
        // `preexisting` says "this id is new"; undoForAdds owns the split.
        undo: isNew
          ? get().undoForAdds([item.id], EMPTY_IDS)
          : () => get().removeFromList(item.id),
      });
    }
    if (isNew && item.aisle === OTHER_AISLE) scheduleAutoAisleClassification(item.id, item.name);
    return item;
  },

  addManyFromText(raw) {
    const lines = splitGroceryLines(raw);
    const added: GroceryItem[] = [];
    const alreadyOnList: GroceryItem[] = [];
    // Which ids existed before the paste, so the undo can tell a row it minted
    // from one it merely re-listed — the split addByName's own undo makes per
    // line, done once for the batch.
    const preexisting = new Set(get().items.map(i => i.id));
    // One transaction for the paste, as addFromPlan does for a recipe: each
    // line is an insert or an update and a membership write, and committed one
    // at a time a thirty-line paste was thirty-odd commits before the list drew.
    // One notification too, for the same reason addFromPlan holds its own.
    batchNotifications(() => dbTransaction(() => {
      for (const line of lines) {
        const key = itemNameKey(parseGroceryInput(line).name);
        // The same resolution addByName is about to make, or this loop counts a
        // line it merged into an existing row as a freshly minted one.
        const before = catalogItemForKey(key, get().items) ?? undefined;
        // On the list being pasted into, not on any list: milk on the home list
        // is a fresh add to the Airbnb one, and its undo has to take it off.
        const wasOnList = !!before
          && entryFor(get().listEntries, before.id, get().activeListId) !== null;
        const item = get().addByName(line, undefined, undefined, { registerUndo: false });
        if (wasOnList) alreadyOnList.push(item);
        else added.push(item);
      }
    }));
    // One combined undo for the whole paste rather than addByName's per-line
    // one, which the loop above suppresses — otherwise only the last line of
    // a ten-item paste would be undoable. undoForAdds owns the minted-vs-
    // re-listed split.
    if (added.length > 0) {
      const addedIds = added.map(i => i.id);
      get().setLastAction({
        label: `${added.length} item${added.length === 1 ? '' : 's'} added`,
        undo: get().undoForAdds(addedIds, preexisting),
      });
    }
    return { added, alreadyOnList };
  },

  addExisting(id) {
    get().addExistingMany([id]);
  },

  addExistingMany(ids, opts) {
    const wanted = new Set(ids);
    const now = new Date().toISOString();
    const listId = opts?.listId !== undefined ? opts.listId : get().activeListId;
    // Already in *this* trolley is the no-op, not already in some trolley: a
    // staple on the list at home is exactly what you want to add to the Airbnb
    // one. See GroceryListEntry.
    const updates: GroceryItem[] = [];
    const entries: GroceryListEntry[] = [];
    let order = nextListSortOrder(get().listEntries, listId);

    for (const item of get().items) {
      if (!wanted.has(item.id)) continue;
      if (entryFor(get().listEntries, item.id, listId)) continue;
      updates.push({ ...item, lastAddedAt: now });
      entries.push({
        itemId: item.id, listId, checked: false, checkedAt: null, pinned: false, sortOrder: order++,
        choiceGroup: null, addedAt: now,
      });
    }
    if (updates.length === 0) return;

    dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });
    const byId = new Map(updates.map(u => [u.id, u]));
    set(s => ({ items: s.items.map(i => byId.get(i.id) ?? i) }));
    writeMembership({ upsert: entries });

    const addedIds = updates.map(u => u.id);
    get().setLastAction({
      label: `${addedIds.length} item${addedIds.length === 1 ? '' : 's'} added`,
      // The list they went on, by name: the active one may be another list by
      // the time this runs (the pantry check adds to the home list whichever
      // one is open).
      undo: () => get().removeFromListMany(addedIds, { listId }),
    });
  },

  addToCartMany(ids, opts) {
    get().addExistingMany(ids, opts);
    get().setCheckedMany(ids, true, opts);
  },

  /**
   * The recipe → list path, and the one place a plan is allowed to write to the
   * catalog. It lives here rather than in the recipe store for the same reason
   * finishShopping does: this store owns the catalog-row rules,
   * nextSortOrder, placeAisle and the aisle-order normalisation, and a caller
   * reaching around them would get all four subtly wrong.
   *
   * Three differences from a loop over addByName, each load-bearing:
   *   1. a row already in the trolley is skipped, not un-checked (see
   *      PlanAddResult.skippedInCart);
   *   2. a quantity the user set by hand is never overwritten — only a row this
   *      call actually adds takes the plan's quantity;
   *   3. an aisle the user has filed by hand always wins over the plan's guess,
   *      the same precedence addByName gives aisleOverrides over the lexicon.
   */
  addFromPlan(rows) {
    // See addManyFromText: the undo has to tell a minted row from a re-listed
    // one, and the only moment that is knowable is before the loop runs.
    const preexisting = new Set(get().items.map(i => i.id));
    const added: GroceryItem[] = [];
    const alreadyOnList: GroceryItem[] = [];
    const toppedUp: GroceryItem[] = [];
    const skippedInCart: GroceryItem[] = [];

    // One opaque id per incoming key, minted here rather than carried from the
    // recipe — see PlannedRow.choiceGroup. A group whose options all resolve to
    // rows already on the list mints an id nothing uses, which is harmless.
    const groupIds = new Map<string, string>();
    const groupIdFor = (key: string) => {
      const existing = groupIds.get(key);
      if (existing) return existing;
      const minted = generateId();
      groupIds.set(key, minted);
      return minted;
    };

    // One transaction rather than N: a ten-ingredient recipe is ten inserts and
    // as many updates, and a half-applied recipe is a worse outcome than a
    // failed one. Same shape as applyTemplate's single dbTransaction. And one
    // notification: each row is two to four writes to this store.
    batchNotifications(() => dbTransaction(() => {
      for (const row of rows) {
        const key = itemNameKey(row.name);
        // Plural-tolerant, like addByName's own lookup below: a recipe line
        // reading "serrano pepper" must skip the Serrano peppers already in
        // the trolley rather than adding them again under a second name.
        const existing = catalogItemForKey(key, get().items) ?? undefined;
        // Asked of the list the recipe is going onto, not of the item's own
        // columns: `checked` mirrors the home list and `onList` means "on any
        // list", so with the Airbnb list open an onion ticked at home was
        // skipped as already in the cart and never reached the Airbnb list.
        const entry = existing ? entryFor(get().listEntries, existing.id, get().activeListId) : undefined;

        if (existing && entry?.checked) { skippedInCart.push(existing); continue; }
        if (existing && entry) {
          const merged = mergeOnListRecipeNeed(existing, row);
          if (merged) {
            dbUpdateGroceryItem(merged);
            set(s => ({ items: s.items.map(i => (i.id === merged.id ? merged : i)) }));
            if (merged.quantity !== existing.quantity) toppedUp.push(merged);
          }
          alreadyOnList.push(merged ?? existing);
          continue;
        }

        // Passing the bare name, not "2 lb chicken thighs": the quantity is
        // already split out on the ingredient, and re-parsing it here would
        // run the guesswork twice. The override exists only to carry the
        // either/or through; without one it stays undefined so addByName parses
        // exactly as it always has.
        const item = get().addByName(
          row.name,
          row.choiceGroup
            ? { ...parseGroceryInput(row.name), choiceGroup: groupIdFor(row.choiceGroup) }
            : undefined,
          row.sourceRecipeId ? { recipeId: row.sourceRecipeId, recipeTitle: row.sourceRecipeTitle ?? '' } : undefined,
          { registerUndo: false }
        );
        if (row.aisle && !get().rememberedAisleFor(row.name)) get().setAisle(item.id, row.aisle);
        // A cooking amount is a lower bound for one shop, not the row's
        // standing preference — see GroceryItem.quantityFromRecipe. Written
        // directly rather than through setQuantity, which always hands
        // ownership to the user; only an empty or already recipe-owned slot
        // is overwritten, so a hand-set "2 bags" outranks this week's
        // "3/4 cup" and a recipe never overwrites what the user set.
        if (row.quantity) {
          const current = get().itemById(item.id);
          if (current && (!current.quantity || current.quantityFromRecipe)) {
            const incoming = incomingSourcesOf(row);
            const withQuantity = {
              ...current,
              quantity: row.quantity,
              quantityFromRecipe: true,
              recipeSources: incoming.length >= 2 ? incoming : undefined,
            };
            dbUpdateGroceryItem(withQuantity);
            set(s => ({ items: s.items.map(i => (i.id === withQuantity.id ? withQuantity : i)) }));
          }
        }
        added.push(get().itemById(item.id) ?? item);
      }
    }));

    // One combined undo for the whole recipe, through the same undoForAdds
    // addManyFromText uses.
    if (added.length > 0) {
      const addedIds = added.map(i => i.id);
      get().setLastAction({
        label: `${added.length} item${added.length === 1 ? '' : 's'} added`,
        undo: get().undoForAdds(addedIds, preexisting),
      });
    }

    return { added, alreadyOnList, toppedUp, skippedInCart };
  },

  toggleChecked(id) {
    // The tick belongs to the trolley you're looking at, not to the row: the
    // same milk can be in the cart at the shop near the rental and still to buy
    // at home. See GroceryListEntry.
    const listId = get().activeListId;
    const entry = entryFor(get().listEntries, id, listId);
    // The checked ⇒ in-a-trolley invariant: a row not in this one has nothing
    // to check here.
    if (!entry) return;

    const checked = !entry.checked;
    writeMembership({ upsert: [{ ...entry, checked, checkedAt: checked ? new Date().toISOString() : null }] });
    set(s => ({
      cartHoldIds: checked
        ? [...s.cartHoldIds.filter(x => x !== id), id]
        // Un-checking inside the hold window just drops it — the row was
        // never going to sink, so nothing has to animate back.
        : s.cartHoldIds.filter(x => x !== id),
    }));
    if (checked) armCartHold();
    // Ticking one option of an either/or is how the choice gets made — see
    // resolveChoice. Deliberately not mirrored in setCheckedMany: a bulk tick
    // is a sweep over rows the user selected by hand, and silently deleting
    // rows they didn't select out from under it is not what that gesture says.
    if (checked && entry.choiceGroup) get().resolveChoice(id);
  },

  togglePinned(id) {
    const entry = entryFor(get().listEntries, id, get().activeListId);
    if (!entry) return;
    writeMembership({ upsert: [{ ...entry, pinned: !entry.pinned }] });
  },

  setCheckedMany(ids, checked, opts) {
    if (ids.length === 0) return;
    const wanted = new Set(ids);
    const listId = opts && 'listId' in opts ? opts.listId ?? null : get().activeListId;
    // Same invariant as toggleChecked, and the same scope: the ticks belong to
    // the trolley being shown.
    const updates = get().listEntries.filter(
      e => e.listId === listId && wanted.has(e.itemId) && e.checked !== checked
    );
    if (updates.length === 0) return;

    const tickedAt = checked ? new Date().toISOString() : null;
    writeMembership({ upsert: updates.map(e => ({ ...e, checked, checkedAt: tickedAt })) });
    const touched = new Set(updates.map(e => e.itemId));
    set(s => ({
      cartHoldIds: checked
        ? [...s.cartHoldIds.filter(x => !touched.has(x)), ...updates.map(e => e.itemId)]
        // Un-checking inside the hold window just drops it, same as toggleChecked.
        : s.cartHoldIds.filter(x => !touched.has(x)),
    }));
    if (checked) armCartHold();
  },

  setQuantity(id, quantity) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const trimmed = quantity?.trim() ?? '';
    // The user's own edit always takes ownership — see
    // GroceryItem.quantityFromRecipe — even when this clears the field: a
    // blank slot is exactly what addFromPlan treats as free to write into.
    const updated = { ...item, quantity: trimmed || null, quantityFromRecipe: false };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setAisle(id, aisle) {
    get().setAisleMany({ [id]: aisle });
  },

  setAisleMany(assignments, opts) {
    const updates: GroceryItem[] = [];
    // Each moved row's aisle before the move, for the undo.
    const previousAisle = new Map<string, string>();
    for (const item of get().items) {
      const aisle = assignments[item.id];
      if (!aisle || aisle === item.aisle) continue;
      updates.push({ ...item, aisle });
      previousAisle.set(item.id, item.aisle);
    }
    if (updates.length === 0) return;

    const overridesBefore = get().aisleOverrides;
    dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });
    // Every call here is a deliberate filing — the item sheet's picker, or a
    // reviewed-and-accepted AI tidy — so it's what gets remembered for the
    // next time this name is typed.
    const remembered = rememberAisles(overridesBefore, updates);
    if (remembered) dbSetGroceryAisleOverrides(remembered);

    const byId = new Map(updates.map(u => [u.id, u]));
    set(s => ({
      items: s.items.map(i => byId.get(i.id) ?? i),
      // A brand-new aisle (a custom one, or an AI suggestion) has to enter the
      // walk order or its section would render at the bottom, unordered.
      aisleOrder: normalizeAisleOrder(s.aisleOrder, updates.map(u => u.aisle), s.hiddenAisles),
      aisleOverrides: remembered ?? s.aisleOverrides,
    }));

    // Moving twenty rows into Frozen by mistake used to be twenty trips
    // through the item sheet to put right, and the mistake stayed remembered
    // for every future add of those names (#2942). The undo puts back both:
    // each row's aisle, and each remembered filing this overwrote (or forgets
    // it, where there was none before). Only the keys this move wrote are
    // touched, so a filing made since for some other name survives. Not marked
    // destructive: a re-filing is the grocery twin of a reschedule, which the
    // undo bar leaves to the shake.
    if (opts?.registerUndo) {
      const movedKeys = [...new Set(updates.map(u => u.nameKey.trim()).filter(Boolean))];
      const count = updates.length;
      const aisle = new Set(updates.map(u => u.aisle)).size === 1 ? updates[0].aisle : null;
      get().setLastAction({
        label: aisle
          ? `Moved ${count} ${count === 1 ? 'item' : 'items'} to ${aisle}`
          : `Moved ${count} ${count === 1 ? 'item' : 'items'}`,
        redo: () => get().setAisleMany(assignments, { registerUndo: true }),
        undo: () => {
          const restored = get().items
            .filter(i => previousAisle.has(i.id))
            .map(i => ({ ...i, aisle: previousAisle.get(i.id)! }));
          dbTransaction(() => { for (const r of restored) dbUpdateGroceryItem(r); });
          const overrides = { ...get().aisleOverrides };
          for (const key of movedKeys) {
            if (key in overridesBefore) overrides[key] = overridesBefore[key];
            else delete overrides[key];
          }
          dbSetGroceryAisleOverrides(overrides);
          const restoredById = new Map(restored.map(r => [r.id, r]));
          set(s => ({
            items: s.items.map(i => restoredById.get(i.id) ?? i),
            // The aisles coming back may have been deleted since; the order has
            // to hold them or they'd render unplaced, same as the move above.
            aisleOrder: normalizeAisleOrder(s.aisleOrder, restored.map(r => r.aisle), s.hiddenAisles),
            aisleOverrides: overrides,
          }));
        },
      });
    }
  },

  /**
   * Returns false on a key collision rather than merging. A collision means
   * two rows already claim to be the same thing, and *this* function has no
   * way to ask which one should survive — that's mergeItems, reached through
   * a deliberate merge sheet rather than a rename that happened to collide.
   */
  renameItem(id, name) {
    // The refusals, the cleared self-variety, the barcode-name flag and the
    // variety declarations that follow the old key are `renameRows`'.
    const renamed = renameRows(get().items, id, name);
    if ('refusal' in renamed) return false;
    const { item: updated, repointed, oldKey, key } = renamed;
    // The undo snapshot, as mergeItems takes one: the rows themselves, and the
    // recipes whose lines the remap below is about to rewrite. Restoring those
    // rather than renaming back is the point, since renaming back remaps every
    // line holding the new key, including ones that used it before ("Butter"
    // to "Peanut butter" and back moved real peanut butter lines to Butter).
    const before = get().items.find(i => i.id === id)!;
    const beforeRepointed = get().items.filter(i => repointed.some(r => r.id === i.id));
    const beforeOverrides = get().aisleOverrides;
    // Every key the recipes reached this row by: its own, and any other
    // spelling the plural rule resolved to it ("1 tomato" on a Tomatoes row)
    // while no row of that spelling exists. A remap of the exact key alone
    // left those lines stranded, and the next add from the recipe made a row.
    const itemsBefore = get().items;
    const recipeKeys = key === oldKey ? [] : [...new Set(
      useRecipeStore.getState().recipes.flatMap(r => r.ingredients.map(i => i.nameKey))
    )].filter(k => k === oldKey || catalogItemForKey(k, itemsBefore)?.id === id);
    const beforeRecipes = useRecipeStore.getState().recipes
      .filter(r => r.ingredients.some(i => recipeKeys.includes(i.nameKey)));
    dbUpdateGroceryItem(updated);
    const repointedVarieties = new Map<string, GroceryItem>();
    for (const next of repointed) {
      dbUpdateGroceryItem(next);
      repointedVarieties.set(next.id, next);
    }
    const item = { nameKey: oldKey };
    // The remembered aisle is keyed by name, so it has to follow the rename or
    // it stays stranded under the old spelling — which is usually a typo the
    // rename exists to fix.
    const remembered = renameRememberedAisle(get().aisleOverrides, item.nameKey, key);
    if (remembered) dbSetGroceryAisleOverrides(remembered);
    // Recipe ingredients are bridged to the catalog by name_key too, so they
    // strand on a rename exactly as the remembered aisle above does — and
    // silently, since a stranded ingredient still renders fine and only stops
    // matching. Reached through the store rather than the rows because the key
    // lives inside a JSON blob; remapIngredientKey is a no-op when nothing
    // referenced the old spelling.
    for (const from of recipeKeys) useRecipeStore.getState().remapIngredientKey(from, key);
    set(s => ({
      items: s.items.map(i => (i.id === id ? updated : repointedVarieties.get(i.id) ?? i)),
      aisleOverrides: remembered ?? s.aisleOverrides,
    }));
    if (before.name !== updated.name) {
      get().setLastAction({
        label: `Renamed “${before.name}” to “${updated.name}”`,
        redo: () => { get().renameItem(id, name); },
        undo: () => {
          // Only the fields a rename writes, onto each row as it is now: a
          // whole-row snapshot would also put back a check or a pantry answer
          // made since.
          const back = new Map<string, GroceryItem>();
          for (const was of [before, ...beforeRepointed]) {
            const now = get().items.find(i => i.id === was.id);
            if (!now) continue;
            back.set(was.id, {
              ...now,
              name: was.name,
              nameKey: was.nameKey,
              varietyOfKey: was.varietyOfKey,
              nameFromScan: was.nameFromScan,
            });
          }
          for (const row of back.values()) dbUpdateGroceryItem(row);
          if (remembered) dbSetGroceryAisleOverrides(beforeOverrides);
          useRecipeStore.getState().restoreRecipes(beforeRecipes);
          set(s => ({
            items: s.items.map(i => back.get(i.id) ?? i),
            aisleOverrides: remembered ? beforeOverrides : s.aisleOverrides,
          }));
        },
      });
    }
    return true;
  },

  mergeItems(fromId, intoId) {
    if (fromId === intoId) return false;
    const { items, itemShops, itemSubs, itemProducts, aisleOverrides, storeAliases, cartHoldIds } = get();
    const fromItem = items.find(i => i.id === fromId);
    const intoItem = items.find(i => i.id === intoId);
    if (!fromItem || !intoItem) return false;

    // The undo snapshot, taken before anything below writes. `fromItem` and
    // `intoItem` above are already exactly this for the item rows themselves
    // — the store's own objects, from before any patch touches them — so
    // only the *other* rows this merge folds need their own slice pulled out
    // ahead of time. The two-directional filter on subs is deliberate: a
    // link the loser sits on either end of is a link the cascade below takes
    // with it.
    const beforeVarietyRepoints = items.filter(
      i => i.id !== fromId && i.id !== intoId && i.varietyOfKey === fromItem.nameKey
    );
    const beforeProducts = itemProducts.filter(p => p.itemId === fromId || p.itemId === intoId);
    const beforeShopLinks = itemShops.filter(l => l.itemId === fromId || l.itemId === intoId);
    const beforeSubs = itemSubs.filter(l => l.itemId === fromId || l.subItemId === fromId);
    const beforeStoreAliases = storeAliases.filter(a => a.itemId === fromId);
    const wasFromIdCartHeld = cartHoldIds.includes(fromId);
    // Both rows' trolley entries, and the supply tasks that restock the loser.
    // The cascade below deleted the loser's entries and nothing moved them, so
    // merging took the item off whichever lists the loser was on; and a supply
    // task left naming the loser stopped being restocked by buying the item.
    const beforeListEntries = get().listEntries.filter(e => e.itemId === fromId || e.itemId === intoId);
    const supplyTaskIds = useTaskStore.getState().tasks
      .filter(t => t.supplyGroceryItemId === fromId)
      .map(t => t.id);
    // Same filter `remapIngredientKeyIn` runs internally — capturing it here,
    // before that call, is what lets undo restore these rows exactly rather
    // than remapping `intoItem.nameKey` back to `fromItem.nameKey`, which
    // would also catch recipes that already used the survivor's key before
    // the merge.
    const beforeRecipesTouched = useRecipeStore
      .getState()
      .recipes.filter(r => r.ingredients.some(i => i.nameKey === fromItem.nameKey));

    // Every row the merge writes is worked out in groceryMerge.ts, which the
    // MCP server's merge calls too; this keeps the writes, the undo and the
    // device work around it.
    const plan = planMergeItems(fromId, intoId, {
      items, itemShops, itemSubs, itemProducts, listEntries: get().listEntries,
    })!;
    const { merged, repointedVarieties, mergedProducts, mergedShopLinks, survivingSubs, finalRetargetedSubs, movedEntries } = plan;

    dbTransaction(() => {
      dbUpdateGroceryItem(merged);
      for (const other of repointedVarieties.values()) dbUpdateGroceryItem(other);
      // Before the cascade below, which deletes every product still keyed to
      // fromId — re-parenting first is what makes the survivor's copy the one
      // that survives it.
      for (const product of mergedProducts) dbSetItemProduct(product);
      // After the rows exist, and separately from them: `dbSetItemProduct`
      // leaves the column alone (see its note), so a folded row that adopted
      // the loser's barcode needs the claim made by hand. Release-then-claim
      // means the loser still holding it — the cascade below hasn't run yet —
      // is not a conflict.
      for (const product of mergedProducts) {
        if (product.gtin) dbSetProductGtin(product.id, product.gtin);
      }
      for (const link of mergedShopLinks) dbSetItemShopLink(link);
      for (const link of finalRetargetedSubs) dbSetItemSubLink(link);
      // Also before the cascade, and for the same reason the products are: a
      // receipt phrase taught for the loser is still what that store prints
      // for what is now one item, and dbDeleteGroceryItem would take it. No
      // collision to resolve — see dbRepointStoreAliases.
      dbRepointStoreAliases(fromId, intoId);
      // Cascades whatever's left still pointing at fromId — the rows worth
      // keeping were already moved onto intoId above, so this only clears
      // the old fromId-keyed copies and the item row itself.
      dbDeleteGroceryItem(fromId);
    });

    // Recipe ingredients and the remembered aisle are bridged to the catalog
    // by nameKey, exactly like a rename — see renameItem.
    const remembered = renameRememberedAisle(aisleOverrides, fromItem.nameKey, intoItem.nameKey);
    if (remembered) dbSetGroceryAisleOverrides(remembered);
    useRecipeStore.getState().remapIngredientKey(fromItem.nameKey, intoItem.nameKey);

    set(s => ({
      items: [
        merged,
        ...s.items
          .filter(i => i.id !== fromId && i.id !== intoId)
          .map(i => repointedVarieties.get(i.id) ?? i),
      ],
      itemShops: [
        ...mergedShopLinks,
        ...s.itemShops.filter(l => l.itemId !== fromId && l.itemId !== intoId),
      ],
      itemSubs: [...survivingSubs, ...finalRetargetedSubs],
      // Rebuilt rather than patched: both items' rows are replaced by the
      // folded set, and leaving the loser's behind is how the store came to
      // hold products for an item that no longer exists.
      itemProducts: [
        ...mergedProducts,
        ...s.itemProducts.filter(p => p.itemId !== fromId && p.itemId !== intoId),
      ],
      // Mirrors the re-point above rather than dropping them, which is what
      // the cascade would have done: these rows survive, pointing at the
      // survivor.
      storeAliases: s.storeAliases.map(a => (a.itemId === fromId ? { ...a, itemId: intoId } : a)),
      cartHoldIds: s.cartHoldIds.filter(x => x !== fromId),
      aisleOverrides: remembered ?? s.aisleOverrides,
    }));
    writeMembership({
      upsert: movedEntries,
      remove: beforeListEntries.filter(e => e.itemId === fromId).map(e => ({ itemId: e.itemId, listId: e.listId })),
    });
    for (const taskId of supplyTaskIds) {
      useTaskStore.getState().updateTask(taskId, { supplyGroceryItemId: intoId }, { skipPostponeCount: true });
    }
    // The rest of what named the loser lives in other stores' tables.
    const repointed = dbRepointItemReferences(fromId, intoId, plan.productIdRemap);
    // Required lazily: the food log store reaches the Health bridge at import,
    // and this only runs when one of its rows actually changed.
    const reloadOtherStores = () => {
      const { useFoodLogStore } = require('./useFoodLogStore') as typeof import('./useFoodLogStore');
      const { useSavedMealsStore } = require('./useSavedMealsStore') as typeof import('./useSavedMealsStore');
      const log = useFoodLogStore.getState();
      if (log.rangeStart && log.rangeEnd) log.loadRange(log.rangeStart, log.rangeEnd);
      useSavedMealsStore.getState().initialize();
    };
    if (repointed.rows.length > 0) reloadOtherStores();

    // After the row is gone, not before — same ordering deleteItems uses.
    // fromId's own "Use up X" task would otherwise keep pointing at a
    // catalog row that no longer exists.
    dropUseUpTask(fromId);

    const finalRetargetedSubKeys = new Set(finalRetargetedSubs.map(l => `${l.itemId}|${l.subItemId}`));
    const beforeStoreAliasesById = new Map(beforeStoreAliases.map(a => [a.id, a]));
    get().setLastAction({
      label: `Merged “${fromItem.name}” into “${intoItem.name}”`,
      destructive: true,
      redo: () => {
        get().mergeItems(fromId, intoId);
      },
      undo: () => {
        // Item rows: fromId's was deleted outright, so it needs a fresh
        // INSERT; intoId's still exists, so a plain UPDATE puts it back.
        dbInsertGroceryItem(fromItem);
        dbUpdateGroceryItem(intoItem);
        for (const row of beforeVarietyRepoints) dbUpdateGroceryItem(row);

        // Products and shop links: the whole slice for both rows, exactly as
        // it stood. Both db writers upsert by the row's own identity, which
        // both reinstates whatever the cascade deleted and puts a folded row
        // back the way it was — nothing merged here ever minted a fresh id.
        for (const product of beforeProducts) dbSetItemProduct(product);
        for (const product of beforeProducts) {
          if (product.gtin) dbSetProductGtin(product.id, product.gtin);
        }
        for (const link of beforeShopLinks) dbSetItemShopLink(link);

        // Substitutes: undo just the pair this merge actually wrote — the
        // links it retargeted onto intoId — rather than trying to reverse
        // survivingSubs/finalRetargetedSubs by hand, which would also have
        // to know which collisions were dropped rather than written.
        for (const link of finalRetargetedSubs) dbDeleteItemSubLink(link.itemId, link.subItemId);
        for (const link of beforeSubs) dbSetItemSubLink(link);

        // Store aliases: point each of fromId's own phrases back one row at
        // a time — dbRepointStoreAliases moves everything currently on an
        // id, which would also drag along whatever intoId has picked up on
        // its own since the merge.
        for (const alias of beforeStoreAliases) dbSetStoreAliasItemId(alias.id, fromId);

        if (remembered) dbSetGroceryAisleOverrides(aisleOverrides);

        const byId = new Map<string, GroceryItem>([
          [intoItem.id, intoItem],
          ...beforeVarietyRepoints.map((row): [string, GroceryItem] => [row.id, row]),
        ]);
        set(s => ({
          items: [fromItem, ...s.items.map(i => byId.get(i.id) ?? i)],
          itemProducts: [
            ...beforeProducts,
            ...s.itemProducts.filter(p => p.itemId !== fromId && p.itemId !== intoId),
          ],
          itemShops: [
            ...beforeShopLinks,
            ...s.itemShops.filter(l => l.itemId !== fromId && l.itemId !== intoId),
          ],
          itemSubs: [
            ...beforeSubs,
            ...s.itemSubs.filter(l => !finalRetargetedSubKeys.has(`${l.itemId}|${l.subItemId}`)),
          ],
          storeAliases: s.storeAliases.map(a => beforeStoreAliasesById.get(a.id) ?? a),
          cartHoldIds: wasFromIdCartHeld ? [...s.cartHoldIds, fromId] : s.cartHoldIds,
          aisleOverrides: remembered ? aisleOverrides : s.aisleOverrides,
        }));

        // Recipes and the use-up task are bridged by nameKey/sourceId rather
        // than by a row this store owns, so they go back through their own
        // stores rather than the set() above.
        useRecipeStore.getState().restoreRecipes(beforeRecipesTouched);
        reconcileUseUpTask(fromItem);

        // Each row's trolley entries exactly as they stood, the merged ones
        // taken back off the survivor.
        writeMembership({
          remove: movedEntries
            .filter(m => !beforeListEntries.some(b => b.itemId === m.itemId && b.listId === m.listId))
            .map(m => ({ itemId: m.itemId, listId: m.listId })),
          upsert: beforeListEntries,
        });
        for (const taskId of supplyTaskIds) {
          useTaskStore.getState().updateTask(taskId, { supplyGroceryItemId: fromId }, { skipPostponeCount: true });
        }
        dbRestoreRepoint(repointed);
        if (repointed.rows.length > 0) reloadOtherStores();
      },
    });

    return true;
  },

  setNote(id, note) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const updated = { ...item, note: note.trim() };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  addProduct(itemId, fields, opts) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) return null;
    const brand = fields.brand?.trim() || null;
    const variant = fields.variant?.trim() || null;
    const ensured = ensureProductFor(itemId, brand, variant, get().itemProducts, new Date().toISOString());
    if (!ensured) return null;
    const product: ItemProduct = ensured.created
      ? { ...ensured.product, note: fields.note?.trim() ?? '', rating: fields.rating ?? null }
      : ensured.product;
    if (ensured.created) dbSetItemProduct(product);
    // No promotion step: the box is itself what keeps the row through
    // clearList's sweep (see hasUserFacts), so naming one can't be undone by
    // an unrelated removal later.
    //
    // See the action's own note for why only the first product becomes the
    // preference, and the `promote` option for who declines even that.
    const preferredProductId = opts?.promote === false
      ? item.preferredProductId
      : item.preferredProductId ?? product.id;
    const updated: GroceryItem = { ...item, preferredProductId };
    dbUpdateGroceryItem(updated);
    set(s => ({
      items: s.items.map(i => (i.id === itemId ? updated : i)),
      itemProducts: ensured.created ? [...s.itemProducts, product] : s.itemProducts,
    }));
    return product;
  },

  updateProduct(id, patch) {
    const product = get().itemProducts.find(p => p.id === id);
    if (!product) return false;
    // The refusals (a portion, a box with no words, a clash with a sibling's
    // key) are `productEditRow`'s.
    const edited = productEditRow(product, get().itemProducts, patch);
    if ('refusal' in edited) return false;
    const updated = edited.row;
    dbSetItemProduct(updated);
    set(s => ({ itemProducts: s.itemProducts.map(p => (p.id === id ? updated : p)) }));
    return true;
  },

  setPreferredProduct(itemId, productId) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) return;
    // Promoted on setting one, for addProduct's reason; clearing the
    // preference promotes nothing. `preferredProductRow` keeps it to one of
    // this item's own non-portion boxes.
    const updated = preferredProductRow(item, get().itemProducts, productId);
    if (!updated) return;
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === itemId ? updated : i)) }));
  },

  deleteProduct(id) {
    const product = get().itemProducts.find(p => p.id === id);
    if (!product) return;
    dbDeleteItemProduct(id);
    // Mirrors the cascade dbDeleteItemProduct just ran in SQLite. Written out
    // rather than re-read from the db for the reason every other action here
    // patches in memory: a full reload on a single delete would drop the
    // cart hold and the trip state that only live in this store.
    set(s => ({
      itemProducts: s.itemProducts.filter(p => p.id !== id),
      items: s.items.map(i => (i.preferredProductId === id ? { ...i, preferredProductId: null } : i)),
      itemShops: s.itemShops.map(l => {
        const claimed = l.unavailableProductIds[id] !== undefined;
        if (l.productId !== id && !claimed) return l;
        const unavailableProductIds = { ...l.unavailableProductIds };
        delete unavailableProductIds[id];
        return { ...l, productId: l.productId === id ? null : l.productId, unavailableProductIds };
      }),
    }));
  },

  renameBrand(from, to) {
    const plan = planBrandRename(get().itemProducts, from, to);
    if ('refusal' in plan) return plan;
    if (plan.updates.length === 0) return { renamed: 0 };
    dbTransaction(() => {
      for (const u of plan.updates) dbSetItemProduct(u);
    });
    const byId = new Map(plan.updates.map(u => [u.id, u]));
    set(s => ({ itemProducts: s.itemProducts.map(p => byId.get(p.id) ?? p) }));
    return { renamed: plan.updates.length };
  },

  setProductStrict(id, strict) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    // Promoted like addProduct, and only when switching on: the rule is a
    // standing fact about the item, so it has to outlive this week's list.
    const updated = { ...item, productStrict: strict };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setProductOnHandUntil(id, until) {
    const product = get().itemProducts.find(p => p.id === id);
    if (!product) return;
    const updated = productOnHandRow(product, until);
    if (!updated) return;
    dbSetItemProduct(updated);
    set(s => ({ itemProducts: s.itemProducts.map(p => (p.id === id ? updated : p)) }));
  },

  markProductsOutOf(ids) {
    const wanted = new Set(ids);
    const before = get().itemProducts.filter(
      p => wanted.has(p.id) && p.onHandUntil !== OUT_OF_IT_UNTIL
    );
    if (before.length === 0) return 0;
    // A portion goes altogether rather than being marked — see
    // `productsOutPlan`, which also holds the clear mirroring markOutOfMany's.
    const { update: updates, remove: portions } = productsOutPlan(before);
    for (const u of updates) dbSetItemProduct(u);
    for (const p of portions) dbDeleteItemProduct(p.id);
    const byId = new Map(updates.map(u => [u.id, u]));
    const gone = new Set(portions.map(p => p.id));
    set(s => ({
      itemProducts: s.itemProducts.filter(p => !gone.has(p.id)).map(p => byId.get(p.id) ?? p),
    }));
    // One product and it's a real box rather than a portion: ask how it was.
    // A batch names no single product, so it gets no question.
    const asked = before.length === 1 && portions.length === 0
      ? ratingCandidate(get().itemProducts, before[0].itemId, get().items.find(i => i.id === before[0].itemId)?.preferredProductId ?? null, before[0].id)
      : null;
    if (asked) set({ ratingOffer: { itemId: asked.itemId, productId: asked.id } });
    get().setLastAction({
      label: `Out of ${before.length === 1 ? '1 thing' : `${before.length} things`}`,
      destructive: true,
      redo: () => get().markProductsOutOf(ids),
      undo: () => {
        // Every row as it was, the deleted portions included: an upsert puts a
        // deleted one back under its own id.
        for (const row of before) dbSetItemProduct(row);
        const restore = new Map(before.map(p => [p.id, p]));
        set(s => ({
          itemProducts: [
            ...s.itemProducts.map(p => restore.get(p.id) ?? p),
            ...portions.filter(p => !s.itemProducts.some(q => q.id === p.id)),
          ],
          ratingOffer: null,
        }));
      },
    });
    return before.length;
  },

  setProductFrozen(id, frozen) {
    const product = get().itemProducts.find(p => p.id === id);
    if (!product) return;
    const item = get().items.find(i => i.id === product.itemId);
    // The suspend-then-restart rule setFrozen runs on the item; see
    // `productFrozenRow` for the portion's own "Got it" on the way out.
    const updated = productFrozenRow(product, item, frozen, new Date());
    if (!updated) return;
    dbSetItemProduct(updated);
    set(s => ({ itemProducts: s.itemProducts.map(p => (p.id === id ? updated : p)) }));
  },

  freezePortion(itemId) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) return null;
    const existing = get().itemProducts.find(p => p.itemId === itemId && isPortionBox(p)) ?? null;
    const portion = freezePortionRow(itemId, existing, new Date().toISOString(), generateId);
    // Already in the freezer: the date it went in is the one fact the row
    // shows, and a second tap restarting it would be the app misremembering.
    if (!portion) return existing;
    dbSetItemProduct(portion);
    set(s => ({
      itemProducts: existing
        ? s.itemProducts.map(p => (p.id === portion.id ? portion : p))
        : [...s.itemProducts, portion],
    }));
    get().setLastAction({
      label: `Froze some ${item.name}`,
      redo: () => get().freezePortion(itemId),
      undo: () => {
        if (existing) {
          dbSetItemProduct(existing);
          set(s => ({ itemProducts: s.itemProducts.map(p => (p.id === existing.id ? existing : p)) }));
        } else {
          dbDeleteItemProduct(portion.id);
          set(s => ({ itemProducts: s.itemProducts.filter(p => p.id !== portion.id) }));
        }
      },
    });
    return portion;
  },

  setProductOpened(id, opened) {
    const product = get().itemProducts.find(p => p.id === id);
    if (!product) return;
    const item = get().items.find(i => i.id === product.itemId);
    // `productOpenedRow` records the stamp whatever the lexicon knows and
    // hands it this box's sealed day, not its item's.
    const updated = productOpenedRow(product, item, opened, new Date());
    if (!updated) return;
    dbSetItemProduct(updated);
    set(s => ({ itemProducts: s.itemProducts.map(p => (p.id === id ? updated : p)) }));
  },

  setOnHandUntil(id, until) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const updated = onHandRow(item, until);
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  markOutOfMany(ids, outcome) {
    if (ids.length === 0) return 0;
    const wanted = new Set(ids);
    // Snapshotted before the write, and restored verbatim rather than to null:
    // a row that carried an active "Got it" had an assertion before this, and
    // undo owes it that back rather than the cadence guess.
    const before = get().items.filter(
      i => wanted.has(i.id) && i.onHandUntil !== OUT_OF_IT_UNTIL
    );
    if (before.length === 0) return 0;

    // A caller that already knows how the thing left records it in the same
    // write. The stamp is only ever on the spoiled side — see
    // GroceryItem.lastSpoiledAt.
    const at = new Date().toISOString();
    const updates = before.map(i => markedOutRow(i, outcome, at));
    // A thawed portion is more of the item in the fridge again, so being out
    // of the item is being out of it too, and it goes the way a portion goes
    // (deleted, see markProductsOutOf). A frozen one is the exception this
    // whole rule makes — "out of it" about the half in the fridge says nothing
    // about the half in the freezer — and is left exactly as it is. See
    // ItemProduct.isPortion.
    const thawedPortions = thawedPortionsOf(new Set(updates.map(u => u.id)), get().itemProducts);
    dbTransaction(() => {
      for (const u of updates) dbUpdateGroceryItem(u);
      for (const p of thawedPortions) dbDeleteItemProduct(p.id);
    });
    const byId = new Map(updates.map(u => [u.id, u]));
    const gonePortions = new Set(thawedPortions.map(p => p.id));
    set(s => ({
      items: s.items.map(i => byId.get(i.id) ?? i),
      itemProducts: gonePortions.size > 0
        ? s.itemProducts.filter(p => !gonePortions.has(p.id))
        : s.itemProducts,
    }));
    // Marking a row out of it answers the same question a live "Use up X"
    // task exists to ask — without this the task survives the mark and
    // resurfaces on its own schedule, reading as a fresh nag for something
    // already resolved here.
    for (const u of updates) dropUseUpTask(u.id);
    const forfeited = outcome === 'spoiled' ? updates.flatMap(u => forfeitUseUpCoins('groceryUseUp', u.id)) : [];

    // One row, and nobody has said how it went: that's the question worth
    // asking, and the only shape it can be asked in. A batch gets no offer —
    // see the action's doc comment.
    if (!outcome && updates.length === 1) {
      set({ disposalOffer: { itemId: updates[0].id, stage: 'ask' } });
    }

    get().setLastAction({
      label: `Marked ${updates.length} ${updates.length === 1 ? 'thing' : 'things'} out`,
      destructive: true,
      redo: () => get().markOutOfMany(ids, outcome),
      undo: () => {
        restoreUseUpCoins(forfeited);
        for (const b of before) dbUpdateGroceryItem(b);
        for (const p of thawedPortions) dbSetItemProduct(p);
        const originalById = new Map(before.map(b => [b.id, b]));
        // The offer goes with it. It's a question about a row leaving the
        // pantry, and undoing that is the answer "it didn't" — leaving it up
        // would ask how something went that is, as of now, still there.
        set(s => ({
          items: restoredRows(s.items, originalById),
          itemProducts: [
            ...s.itemProducts,
            ...thawedPortions.filter(p => !s.itemProducts.some(q => q.id === p.id)),
          ],
          disposalOffer: null,
        }));
        // Restores whatever use-up task the mark just dropped, same as the
        // rest of the row's state.
        for (const b of before) reconcileUseUpTask(b);
      },
    });
    return updates.length;
  },

  recordDisposal(itemId, outcome) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) {
      set({ disposalOffer: null });
      return;
    }
    const updated = disposalRow(item, outcome, new Date().toISOString());
    dbUpdateGroceryItem(updated);
    if (outcome === 'spoiled') forfeitUseUpCoins('groceryUseUp', itemId);
    // The prompt is judged on the row as it stands *after* the answer, which is
    // what makes it a reaction rather than a banner that could go stale. An
    // answer that isn't the second waste just closes the question.
    // Finished it up (not spoiled): the one moment the person has certainly
    // tried the thing, so ask how it was if that's unambiguous.
    const asked = outcome === 'usedUp'
      ? ratingCandidate(get().itemProducts, itemId, item.preferredProductId ?? null)
      : null;
    set(s => ({
      items: s.items.map(i => (i.id === itemId ? updated : i)),
      disposalOffer:
        outcome === 'spoiled' && wantsShelfLifePrompt(updated)
          ? { itemId, stage: 'shelfLife' }
          : null,
      ratingOffer: asked ? { itemId, productId: asked.id } : s.ratingOffer,
    }));
  },

  addToPantry(raw, opts) {
    // The parse, the catalog find and the new row are `planAddToPantry`'s, so
    // the server's "I have flour" and this one cannot disagree.
    const plan = planAddToPantry(raw, {
      items: get().items,
      aisleOverrides: get().aisleOverrides,
      aisleOrder: get().aisleOrder,
      now: new Date(),
    }, { nameFromScan: opts?.nameFromScan });
    if (!plan) return null;
    const existing = plan.isNew ? null : get().items.find(i => i.id === plan.item.id)!;

    if (existing) {
      const updated = plan.item;
      dbUpdateGroceryItem(updated);
      set(s => ({ items: s.items.map(i => (i.id === existing.id ? updated : i)) }));
      const undo = () => {
        dbUpdateGroceryItem(existing);
        set(s => ({ items: s.items.map(i => (i.id === existing.id ? existing : i)) }));
      };
      if (opts?.registerUndo !== false) {
        get().setLastAction({ label: `Added “${updated.name}” to the pantry`, undo });
      }
      opts?.onUndo?.(undo);
      return updated;
    }

    const item = plan.item;
    dbInsertGroceryItem(item);
    set(s => ({ items: [...s.items, item] }));
    const undo = () => get().deleteItem(item.id);
    if (opts?.registerUndo !== false) {
      get().setLastAction({ label: `Added “${item.name}” to the pantry`, undo });
    }
    opts?.onUndo?.(undo);
    if (item.aisle === OTHER_AISLE) scheduleAutoAisleClassification(item.id, item.name);
    return item;
  },

  addManyToPantry(names, frozenNames, products, prices, opts) {
    const addedIds: string[] = [];
    const revertRows: GroceryItem[] = [];
    const gtinLinks: ScannedGtinLink[] = [];
    // What `acquired` changed beyond the row itself, so undo can put it back:
    // the home-list entries it took away, and the rows whose use-up task it
    // re-derived.
    const removedEntries: GroceryListEntry[] = [];
    const refreshedIds = new Set<string>();
    let count = 0;
    for (const raw of names) {
      const key = itemNameKey(parseGroceryInput(raw).name);
      // The resolution addToPantry itself makes, plural included — read bare,
      // a row it merely updated would look freshly minted and undo would
      // delete a catalog row the user already had.
      const before = catalogItemForKey(key, get().items) ?? undefined;
      // Read ahead of the add rather than beside the `addProduct` call below,
      // because `nameFromScan` is a fact about the row being *minted* and so
      // has to travel into the insert itself. `!before` is the same "this
      // batch created it" test the aisle write further down already makes.
      const product = products?.get(raw);
      const item = get().addToPantry(raw, {
        registerUndo: false,
        nameFromScan: !before && product?.nameFromScan === true,
      });
      if (!item) continue;
      count++;
      // The first snapshot of a row is the one undo wants. A receipt naming the
      // same thing twice (two packs of chicken) reaches this row again with
      // the first line's write already on it, and restoring that would keep
      // the "Got it" and the cleared claims undo is meant to take back.
      if (before) {
        if (!revertRows.some(r => r.id === before.id)) revertRows.push(before);
      } else addedIds.push(item.id);
      // A new packet, so the old one's claims go (see `acquired` on the
      // interface). Only a found row can carry any; one this batch minted
      // starts clean. Ahead of the freezer toggle below so a fresh "into the
      // freezer" lands on the new packet rather than being swallowed by the
      // old one's stamp, which `setFrozen` would read as nothing to do.
      const freshRow = opts?.acquired && before ? acquiredRow(item, new Date()) : null;
      if (freshRow) {
        const fresh = freshRow;
        dbUpdateGroceryItem(fresh);
        set(s => ({ items: s.items.map(i => (i.id === fresh.id ? fresh : i)) }));
        if (item.runningLowAt) {
          // The home entry, plus any other list `setRunningLow` put the row
          // on: it adds to whichever list was being looked at (an away list
          // included), and stamps that entry's `addedAt` with the same instant
          // as `runningLowAt`. An entry on another list with any other
          // `addedAt` was put there by hand and stays.
          const stale = runningLowEntries(get().listEntries, item);
          if (stale.length > 0) {
            removedEntries.push(...stale);
            writeMembership({ remove: stale.map(e => ({ itemId: e.itemId, listId: e.listId })) });
          }
        }
        // Dropped when there's no live day left, since there is nothing to
        // reconcile against; neither path writes the item's "never" (see
        // reconcileGeneratedTask).
        if (liveExpiresAt(fresh) === null) dropUseUpTask(fresh.id);
        else reconcileUseUpTask(fresh);
        refreshedIds.add(fresh.id);
      }
      // Captured before this row's own write, so undo's restore of `before`
      // (or delete of a fresh row) already reverts the freeze along with it —
      // no separate bookkeeping needed for this half of the batch.
      if (frozenNames?.has(raw)) get().setFrozen(item.id, true);
      // Same reasoning: not part of the undo snapshot, matching addProduct's
      // own callers everywhere else — a box named is never itself undoable.
      // Recorded without becoming the preference: a scan is what came home,
      // not what the user is shopping for (GroceryScreen.handleScanApply).
      if (product && (product.brand || product.variant)) {
        get().addProduct(item.id, { brand: product.brand, variant: product.variant }, { promote: false });
      }
      // Only for a row this loop just minted (`!before`) — a found row already
      // has a filed aisle, and the barcode's read of the source is not grounds
      // to move it. `rememberedAisleFor` outranks it for the same reason it
      // outranks `addToPantry`'s own lexicon guess: a user's own correction
      // beats what a scan just read off the box.
      if (!before && product?.aisle && !get().rememberedAisleFor(raw)) {
        get().setAisle(item.id, product.aisle);
      }
      // Same reasoning as the box above, and the same key: this is the only
      // point at which a name minted by this batch has an id to put a price on.
      const priceMinor = prices?.byName.get(raw);
      if (priceMinor !== undefined) get().setItemPrice(item.id, priceMinor, prices?.shopId ?? null);
      // Collected rather than written here: the link resolves a box by its key,
      // so every addProduct in this batch has to have landed first.
      if (product?.gtin) {
        gtinLinks.push({
          gtin: product.gtin,
          itemId: item.id,
          brand: product.brand,
          variant: product.variant,
        });
      }
    }
    get().linkScannedGtins(gtinLinks);
    // One combined undo for the whole scan session rather than addToPantry's
    // per-call one, which the loop above suppresses — see addManyFromText.
    if (count > 0) {
      get().setLastAction({
        label: `${count} ${count === 1 ? 'item' : 'items'} added to the pantry`,
        undo: () => {
          for (const b of revertRows) dbUpdateGroceryItem(b);
          const revertById = new Map(revertRows.map(b => [b.id, b]));
          set(s => ({ items: restoredRows(s.items, revertById) }));
          // Back on the home list with the tick and slot it had, and each task
          // re-derived against the row as it now stands again.
          writeMembership({ upsert: removedEntries });
          for (const id of refreshedIds) {
            const restored = revertById.get(id);
            if (!restored) continue;
            if (liveExpiresAt(restored) === null) dropUseUpTask(id);
            else reconcileUseUpTask(restored);
          }
          // Through deleteItems rather than a bare filter, which took the new
          // rows out of memory only: they came back on the next launch, with
          // the products and barcode links the batch attached.
          if (addedIds.length > 0) get().deleteItems(addedIds);
        },
      });
    }
    return count;
  },

  setItemPrice(id, minor, shopId = null) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    // Only an existing link is touched: a price is not an assertion that the
    // store stocks it, so this must not mint the row linkItemShop exists to
    // mint. `pricedRows` holds the quantity pairing.
    const link = shopId ? get().itemShops.find(l => l.itemId === id && l.shopId === shopId) : undefined;
    const rows = pricedRows(item, link, minor, new Date().toISOString());
    dbUpdateGroceryItem(rows.item);
    set(s => ({ items: s.items.map(i => (i.id === id ? rows.item : i)) }));
    const nextLink = rows.link;
    if (!nextLink) return;
    dbSetItemShopLink(nextLink);
    set(s => ({
      itemShops: s.itemShops.map(l =>
        l.itemId === id && l.shopId === shopId ? nextLink : l
      ),
    }));
  },

  clearItemShopPrice(itemId, shopId) {
    const link = get().itemShops.find(l => l.itemId === itemId && l.shopId === shopId);
    if (!link || link.lastPriceMinor === null) return;
    // The stamp and the quantity go with the number, never outliving it — the
    // same pairing setItemPrice keeps, and for the same reason: a date and a
    // "for 2 lb" describing a price that isn't there is furniture at best.
    const next: ItemShopLink = {
      ...link,
      lastPriceMinor: null,
      lastPricedAt: null,
      lastPriceQuantity: null,
    };
    dbSetItemShopLink(next);
    set(s => ({
      itemShops: s.itemShops.map(l =>
        l.itemId === itemId && l.shopId === shopId ? next : l
      ),
    }));
  },

  setStaple(id, isStaple) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const updated = stapleRow(item, isStaple);
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setExpiresAt(id, expiresAt) {
    const item = get().items.find(i => i.id === id);
    if (!item || item.expiresAt === expiresAt) return;
    const updated = { ...item, expiresAt };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
    reconcileUseUpTask(updated);
  },

  setFrozen(id, frozen) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    // The thaw is the only half that writes a date, and it writes today's:
    // see setFrozen's note on the interface above.
    const updated = frozenRow(item, frozen, new Date());
    if (!updated) return;
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
    // Opposite things in the two directions: freezing drops a use-up task
    // that's now about food under ice, thawing spawns the one the fresh date
    // earns. Neither direction may write the item's own "never"
    // (`useUpTask: false`): an item frozen once with a live task used to lose
    // use-up tasks for good, because the delete stamped the opt-out as if the
    // person had swiped it away. Both paths now skip it (see
    // reconcileGeneratedTask); dropping on the way in just says so outright.
    if (frozen) dropUseUpTask(id);
    else reconcileUseUpTask(updated);
  },

  setOpened(id, opened) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    // A name the open lexicon has never heard of is still recorded as opened;
    // see `openedRow`.
    const updated = openedRow(item, opened, new Date());
    if (!updated) return;
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
    // The new day may be sooner or later than the old one, so this both spawns
    // and re-dates: an opened jar that was written off weeks ago gets a real
    // task back, which is the case the lexicon pairing exists for.
    reconcileUseUpTask(updated);
  },

  markOpenedMany(ids, at) {
    if (ids.length === 0) return 0;
    const wanted = new Set(ids);
    // Already-open rows are dropped here rather than rewritten — see the
    // action's doc comment. `openedAt` is when it was first opened, and a
    // second cook out of the same jar doesn't restart its clock.
    const before = get().items.filter(i => wanted.has(i.id) && !i.openedAt);
    if (before.length === 0) return 0;

    const when = at ?? new Date();
    const stamp = when.toISOString();
    const updates = before.map((i): GroceryItem => ({ ...i, openedAt: stamp, expiresAt: expiresAtForOpening(i, when) ?? i.expiresAt }));
    dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });
    const byId = new Map(updates.map(u => [u.id, u]));
    set(s => ({ items: s.items.map(i => byId.get(i.id) ?? i) }));
    // Same both-directions reconcile a single opening does: the new day can be
    // sooner or later than the old one, so this spawns and re-dates.
    updates.forEach(reconcileUseUpTask);
    return updates.length;
  },

  setRunningLow(id, low, opts = {}) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const listId = opts.listId !== undefined ? opts.listId : get().activeListId;
    // Already in the trolley you're looking at is what makes this a no-op on
    // the list, not being in some other one — a staple you're nearly out of at
    // home is worth adding to the Airbnb list too.
    // The setting governs a mark someone makes by hand; a caller that is a
    // request to reorder (the supply sweep) says `addToList: true` itself.
    const adds = opts.addToList ?? useSettingsStore.getState().runningLowAddsToList;
    const wasOnList = entryFor(get().listEntries, id, listId) !== null;
    const now = new Date().toISOString();
    // Not adding reads as "already on the list" to the row rule, so
    // `lastAddedAt` stays as it was.
    const updated = runningLowRow(item, low, wasOnList || !adds, now);
    if (!updated) {
      // Already running low, so the row has nothing to change, but a caller that
      // asked outright for the list (the food log's switch on an item already
      // marked low) still gets it, unless it is already there.
      if (low && opts.addToList === true && !wasOnList) {
        const stamped: GroceryItem = { ...item, lastAddedAt: now };
        dbUpdateGroceryItem(stamped);
        set(s => ({ items: s.items.map(i => (i.id === id ? stamped : i)) }));
        joinList(id, listId, now);
      }
      return;
    }
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
    const joins = low && adds && !wasOnList;
    // One direction only — see the note on the interface above. Onto the list
    // you're looking at, same rule as every other add.
    if (joins) joinList(id, listId, now);
    if (joins && opts.registerUndo !== false) {
      get().setLastAction({
        label: `Added “${updated.name}” to the list`,
        undo: () => {
          dbUpdateGroceryItem(item);
          set(s => ({ items: s.items.map(i => (i.id === id ? item : i)) }));
          writeMembership({ remove: [{ itemId: id, listId }] });
        },
      });
    }
  },

  answerPantryReview(itemId, answer, opts = {}) {
    // A logged box that is about to go on the list becomes the one the list
    // names, unless the caller said any box will do. First, because the rows
    // written below start from the item as it is now. Only when the answer
    // really adds: "already on the list" leaves the row, and its box, alone.
    if (opts.productId && !opts.anyProduct) {
      const adds = answer === 'low'
        ? (opts.addToList ?? useSettingsStore.getState().runningLowAddsToList)
        : answer === 'out' && opts.addToList === true;
      const live = get().items.find(i => i.id === itemId);
      if (adds && live && !entryFor(get().listEntries, itemId, null)) {
        const row = preferredProductRow(live, get().itemProducts, opts.productId);
        // `preferredProductRow` reads an id that isn't this item's box as "clear
        // it", so only a row that names the box we were given is written.
        if (row && row.preferredProductId === opts.productId) {
          dbUpdateGroceryItem(row);
          set(s => ({ items: s.items.map(i => (i.id === itemId ? row : i)) }));
        }
      }
    }
    // 'low' is setRunningLow outright, including its one-directional reach into
    // onList — that reach is the whole reason this answer is in the deck (see
    // PantryReviewAnswer), so routing round it would leave the middle answer
    // with nothing to show for itself. It's called first and the stamp below
    // then rides on the row it wrote. Onto the list at home (`listId: null`),
    // the supply sweep's rule: the deck reviews the pantry at home, and a row
    // flagged low onto an away list (the active one, once checkAwayGroceryList
    // has switched to it) is never restocked by that trip and never offered to
    // the home list after it.
    if (answer === 'low') {
      get().setRunningLow(itemId, true, { registerUndo: false, listId: null, addToList: opts.addToList });
    }
    const item = get().items.find(i => i.id === itemId);
    if (!item) return [];
    // The other two answers are one column, which is why they share a path:
    // "still have it" is the window a fresh "Got it" asserts for, and "out of
    // it" is the sentinel. Bare `new Date()` on purpose — a pantry window is
    // measured in real elapsed days rather than logical ones, the same call
    // defaultOnHandUntil's other callers make.
    const now = new Date();
    // Deliberately no early return on the column being unchanged. Every answer
    // stamps, because the stamp is what keeps the deck from dealing this card
    // again tomorrow (see GroceryItem.pantryReviewedAt).
    const updated = reviewedRow(item, answer, now);
    // Out of the item is out of a thawed portion too, the rule markOutOfMany
    // keeps; a frozen one outlives it.
    const thawedPortions = answer === 'out'
      ? thawedPortionsOf(new Set([itemId]), get().itemProducts)
      : [];
    dbTransaction(() => {
      dbUpdateGroceryItem(updated);
      for (const p of thawedPortions) dbDeleteItemProduct(p.id);
    });
    const gone = new Set(thawedPortions.map(p => p.id));
    // The logged food's own box, when it named one of this item's: its claim
    // carries the same window the item just got.
    const box = opts.productId
      ? get().itemProducts.find(p => p.id === opts.productId && p.itemId === itemId)
      : undefined;
    const boxUpdated = box && updated.onHandUntil
      ? reviewedBoxRow(box, answer, updated.onHandUntil)
      : null;
    if (boxUpdated) dbSetItemProduct(boxUpdated);
    set(s => ({
      items: s.items.map(i => (i.id === itemId ? updated : i)),
      itemProducts: (gone.size > 0 ? s.itemProducts.filter(p => !gone.has(p.id)) : s.itemProducts)
        .map(p => (boxUpdated && p.id === boxUpdated.id ? boxUpdated : p)),
    }));
    // After the row write above, which carries the item's home-list mirror
    // columns: removing the entry first had them written straight back.
    // A new packet retires the "running low" that put the row on the list. The
    // home list only, the same scope 'low' joins it at: the deck reviews the
    // pantry at home, so an away list's entry is that trip's own.
    if (answer === 'new' && item.runningLowAt && entryFor(get().listEntries, itemId, null)) {
      writeMembership({ remove: [{ itemId, listId: null }] });
    }
    // Answering "out of it" resolves the same question a live "Use up X"
    // task was asking — leaving the task standing is what had it come back
    // the morning after it was already answered here. Still gated on the column
    // having actually changed, which the stamp above no longer is: a second
    // "out of it" on a row already out has no task left to drop.
    if (answer === 'out' && item.onHandUntil !== OUT_OF_IT_UNTIL) dropUseUpTask(itemId);
    // "Out of it, add to list": the home list, the scope "running low" joins at
    // and the pantry check's third button uses. Only when asked outright.
    if (answer === 'out' && opts.addToList === true && !entryFor(get().listEntries, itemId, null)) {
      const stamp = new Date().toISOString();
      const stamped: GroceryItem = { ...updated, lastAddedAt: stamp };
      dbUpdateGroceryItem(stamped);
      set(s => ({ items: s.items.map(i => (i.id === itemId ? stamped : i)) }));
      joinList(itemId, null, stamp);
    }
    // The new packet restarts the old one's use-by day, or drops it, so the
    // use-up task follows the row, as `acquired` does.
    if (answer === 'new') {
      if (liveExpiresAt(updated) === null) dropUseUpTask(itemId);
      else reconcileUseUpTask(updated);
    }
    return thawedPortions;
  },

  restoreCatalogItem(itemId, patch, nameKey, aisleOverride) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) return;
    const updated = { ...item, ...patch } as GroceryItem;
    dbUpdateGroceryItem(updated);
    const overrides = { ...get().aisleOverrides };
    if (aisleOverride) overrides[nameKey] = aisleOverride;
    else delete overrides[nameKey];
    dbSetGroceryAisleOverrides(overrides);
    set(s => ({ items: s.items.map(i => (i.id === itemId ? updated : i)), aisleOverrides: overrides }));
  },

  restoreDeletedItem(snapshot) {
    const { item } = snapshot;
    if (get().items.some(i => i.id === item.id || i.nameKey === item.nameKey)) return false;
    dbTransaction(() => {
      // Inserted and then updated, as mergeItems' undo does: the insert writes
      // the row and the update the columns it leaves out (price history).
      dbInsertGroceryItem(item);
      dbUpdateGroceryItem(item);
      for (const box of snapshot.boxes) {
        dbSetItemProduct(box);
        if (box.gtin) dbSetProductGtin(box.id, box.gtin);
      }
      for (const link of snapshot.shopLinks) dbSetItemShopLink(link);
      for (const link of snapshot.subLinks) dbSetItemSubLink(link);
      for (const alias of snapshot.aliases) dbSetStoreAlias(alias);
      for (const entry of snapshot.entries) dbSetGroceryListEntry(entry);
      if (snapshot.aisleOverride) {
        dbSetGroceryAisleOverrides({ ...get().aisleOverrides, [item.nameKey]: snapshot.aisleOverride });
      }
    });
    // Read back rather than patched in, since the entries' writes also rebuild
    // the item's home-list mirror columns.
    const restored = dbGetAllGroceryItems().find(i => i.id === item.id) ?? item;
    set(s => ({
      items: [...s.items, restored],
      itemProducts: [...s.itemProducts, ...snapshot.boxes],
      itemShops: [...s.itemShops, ...snapshot.shopLinks],
      itemSubs: [...s.itemSubs.filter(l => !snapshot.subLinks.some(r => r.itemId === l.itemId && r.subItemId === l.subItemId)), ...snapshot.subLinks],
      storeAliases: [...s.storeAliases, ...snapshot.aliases],
      listEntries: [...s.listEntries, ...snapshot.entries],
      aisleOverrides: snapshot.aisleOverride ? { ...s.aisleOverrides, [item.nameKey]: snapshot.aisleOverride } : s.aisleOverrides,
    }));
    return true;
  },

  restoreItemEdits(snapshot) {
    const { item } = snapshot;
    const st = get();
    if (!st.items.some(i => i.id === item.id)) return false;
    const keptBoxes = new Set(snapshot.boxes.map(b => b.id));
    const keptShops = new Set(snapshot.shopLinks.map(l => l.shopId));
    const keptSubs = new Set(snapshot.subLinks.map(l => l.subItemId));
    const keptLists = new Set(snapshot.entries.map(e => e.listId ?? ''));
    const overrides = { ...st.aisleOverrides };
    if (snapshot.aisleOverride) overrides[item.nameKey] = snapshot.aisleOverride;
    else delete overrides[item.nameKey];
    dbTransaction(() => {
      dbUpdateGroceryItem(item);
      for (const b of st.itemProducts) if (b.itemId === item.id && !keptBoxes.has(b.id)) dbDeleteItemProduct(b.id);
      for (const box of snapshot.boxes) {
        dbSetItemProduct(box);
        if (box.gtin) dbSetProductGtin(box.id, box.gtin);
      }
      for (const l of st.itemShops) if (l.itemId === item.id && !keptShops.has(l.shopId)) dbDeleteItemShopLink(l.itemId, l.shopId);
      for (const link of snapshot.shopLinks) dbSetItemShopLink(link);
      for (const l of st.itemSubs) if (l.itemId === item.id && !keptSubs.has(l.subItemId)) dbDeleteItemSubLink(l.itemId, l.subItemId);
      for (const link of snapshot.subLinks) dbSetItemSubLink(link);
      for (const e of st.listEntries) if (e.itemId === item.id && !keptLists.has(e.listId ?? '')) dbDeleteGroceryListEntry(e.itemId, e.listId);
      for (const entry of snapshot.entries) dbSetGroceryListEntry(entry);
      dbSetGroceryAisleOverrides(overrides);
    });
    const restored = dbGetAllGroceryItems().find(i => i.id === item.id) ?? item;
    set(s => ({
      items: s.items.map(i => (i.id === item.id ? restored : i)),
      itemProducts: [...s.itemProducts.filter(b => b.itemId !== item.id), ...snapshot.boxes],
      itemShops: [...s.itemShops.filter(l => l.itemId !== item.id), ...snapshot.shopLinks],
      itemSubs: [...s.itemSubs.filter(l => l.itemId !== item.id), ...snapshot.subLinks],
      listEntries: [...s.listEntries.filter(e => e.itemId !== item.id), ...snapshot.entries],
      aisleOverrides: overrides,
    }));
    return true;
  },

  restorePantry(itemId, patch, boxes, removeBoxIds, removeFromList) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) return;
    const updated = { ...item, ...patch } as GroceryItem;
    const gone = new Set(removeBoxIds);
    dbTransaction(() => {
      dbUpdateGroceryItem(updated);
      for (const b of boxes) dbSetItemProduct(b);
      for (const id of removeBoxIds) dbDeleteItemProduct(id);
    });
    const restored = new Map(boxes.map(b => [b.id, b]));
    set(s => ({
      items: s.items.map(i => (i.id === itemId ? updated : i)),
      itemProducts: [
        ...s.itemProducts.filter(p => !gone.has(p.id)).map(p => restored.get(p.id) ?? p),
        ...boxes.filter(b => !s.itemProducts.some(p => p.id === b.id)),
      ],
    }));
    if (removeFromList) get().removeFromListMany([itemId], { listId: null });
    // The restored row may want, or no longer want, a use-up task.
    reconcileUseUpTask(updated);
  },

  revertPantryAnswer(item, entry, portions = []) {
    // Guarded on the row still being there: a snapshot written back
    // unconditionally would resurrect an item deleted from another screen
    // while the deck was open.
    if (!get().items.some(i => i.id === item.id)) return;
    dbUpdateGroceryItem(item);
    const back = portions.filter(p => !get().itemProducts.some(q => q.id === p.id));
    for (const p of back) dbSetItemProduct(p);
    set(s => ({
      items: s.items.map(i => (i.id === item.id ? item : i)),
      itemProducts: back.length > 0 ? [...s.itemProducts, ...back] : s.itemProducts,
    }));
    // The snapshot can restore an "out of it" answer's dropped use-up task
    // along with everything else it undoes; reconciling off the restored
    // item is a no-op for the other two answers, which never touched it.
    reconcileUseUpTask(item);
    // "Running low" is the one answer that reaches into a list (see
    // setRunningLow), so it's the one Undo has membership to put back. The
    // entry snapshot is what says whether the row was in this trolley before
    // the card was answered — the item alone can't, now that membership is a
    // table. The home list, which is the one the answer joined, rather than
    // whichever list is active at undo time: read off the active list, an
    // undo tapped after the deck had switched trolleys left the home entry
    // standing and took the row off a list the answer never touched.
    if (entry) writeMembership({ upsert: [entry] });
    else if (entryFor(get().listEntries, item.id, null)) {
      writeMembership({ remove: [{ itemId: item.id, listId: null }] });
    }
  },

  setShelfLifeDays(id, days) {
    const item = get().items.find(i => i.id === id);
    if (!item || item.shelfLifeDays === days) return;
    const updated = { ...item, shelfLifeDays: days };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setItemNutrition(id, nutrition) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const updated = { ...item, nutrition };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setProductNutrition(id, nutrition) {
    const product = get().itemProducts.find(p => p.id === id);
    if (!product) return;
    const updated: ItemProduct = { ...product, nutrition };
    dbSetItemProduct(updated);
    set(s => ({ itemProducts: s.itemProducts.map(p => (p.id === id ? updated : p)) }));
  },

  setVarietyOfKey(id, key) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    // Normalised here so callers can hand over a name or a key alike; an
    // empty result and the item's own key both read as "clear it" rather than
    // erroring — a thing is not a variety of itself, and the field's None
    // option comes through this same path as null.
    const normalized = key === null ? null : groceryNameKey(key) || null;
    const next = normalized === item.nameKey ? null : normalized;
    if (item.varietyOfKey === next) return;
    const updated = { ...item, varietyOfKey: next };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setFoodKinds(id, kinds) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const next = kinds === null ? undefined : normalizeFoodKinds(kinds);
    if (JSON.stringify(item.foodKinds) === JSON.stringify(next)) return;
    const { foodKinds: _previous, ...rest } = item;
    const updated: GroceryItem = next === undefined ? rest : { ...rest, foodKinds: next };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setOtherNames(id, names) {
    const result = setOtherNamesRow(get().items, id, names);
    if (!result) return [];
    const { row, refused } = result;
    if (row) {
      dbUpdateGroceryItem(row);
      set(s => ({ items: s.items.map(i => (i.id === id ? row : i)) }));
    }
    return refused;
  },

  setItemBackfillDismissedFields(id, fields) {
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const updated = { ...item, backfillDismissedFields: fields };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setNameFromScan(id, nameFromScan) {
    const item = get().items.find(i => i.id === id);
    if (!item || item.nameFromScan === nameFromScan) return;
    const updated = { ...item, nameFromScan };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  setUseUpTask(id, value, options) {
    const item = get().items.find(i => i.id === id);
    if (!item || item.useUpTask === value) return;
    const updated = { ...item, useUpTask: value };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
    if (options?.reconcile !== false) reconcileUseUpTask(updated);
  },

  /**
   * Records that a pantry check for this row was turned down — the opt-out
   * `deleteTask` writes when the user swipes one away, and the null it writes
   * back on an undo. See `GroceryItem.pantryCheckDeclinedAt`.
   *
   * No reconcile: this generator's rows are decided over the whole catalog at
   * once by `checkPantryCheckTasks`, and the task this is about has just been
   * deleted by the caller anyway.
   */
  setPantryCheckDeclinedAt(id, value) {
    const item = get().items.find(i => i.id === id);
    if (!item || item.pantryCheckDeclinedAt === value) return;
    const updated = { ...item, pantryCheckDeclinedAt: value };
    dbUpdateGroceryItem(updated);
    set(s => ({ items: s.items.map(i => (i.id === id ? updated : i)) }));
  },

  /**
   * Ticking one option of an either/or takes the others off the list — "apples
   * or pears", you picked apples.
   *
   * The losers park off-list rather than being deleted. They used to be deleted
   * when provisional, which made resolving a choice a destructive act on a row
   * you'd said nothing about wanting to lose; parking says the same thing
   * ("not this one") without needing to be undone to get it back.
   */
  resolveChoice(id, opts) {
    // An either/or belongs to one trolley (see GroceryListEntry.choiceGroup),
    // so the whole of this happens inside the list being shown: the same pair
    // on another list is a separate choice, still to be made there. A caller
    // that isn't looking at the screen (the Apple Watch) names its list; null
    // is the list at home, hence `in` rather than `??`.
    const listId = opts && 'listId' in opts ? opts.listId ?? null : get().activeListId;
    const entries = get().listEntries;
    const plan = chosenOptionRows(entries, get().items, id, listId);
    if (!plan) return;
    const entry = entryFor(entries, id, listId)!;
    const item = get().items.find(i => i.id === id);
    if (!item) return;
    const losers = plan.remove;
    if (losers.length === 0) {
      // The list this was asked about, not the one on screen: a tick from the
      // Watch on the home list ended the choice on whichever list was open.
      get().clearChoice(id, { listId });
      return;
    }

    // Snapshots taken before anything is written, so undo restores the rows
    // themselves rather than reconstructing what they probably were. The
    // winner goes back *unticked*: the tick is what made the choice (this only
    // ever runs from toggleChecked), so undoing the choice has to undo the tick
    // too, or the group comes back with one option already in the trolley.
    const beforeEntries = [{ ...entry, checked: false, checkedAt: null }, ...losers];
    const loserIds = new Set(losers.map(e => e.itemId));
    const beforeItems = get().items.filter(i => loserIds.has(i.id));
    // Same park shape removeFromList uses, recipe-owned quantity included: a
    // rejected "2 cups pears" must not hand that amount back on a later manual
    // re-add. See chosenOptionRows.
    const parked = plan.parked;

    for (const u of parked) dbUpdateGroceryItem(u);
    const byId = new Map(parked.map(u => [u.id, u]));
    set(s => ({ items: s.items.map(i => byId.get(i.id) ?? i) }));
    // The winner keeps its place and stops being an option; every other option
    // leaves this trolley.
    writeMembership({
      upsert: [plan.winner],
      remove: losers.map(e => ({ itemId: e.itemId, listId })),
    });

    get().setLastAction({
      label: `Chose ${item.name}`,
      // Still bar-worthy, though nothing is deleted: one tick takes every other
      // option off the list at once, and that's the "what just happened?" a
      // shake answers.
      destructive: true,
      redo: () => get().resolveChoice(id, { listId }),
      undo: () => {
        for (const row of beforeItems) dbUpdateGroceryItem(row);
        const back = new Map(beforeItems.map(i => [i.id, i]));
        set(s => ({ items: s.items.map(i => back.get(i.id) ?? i) }));
        writeMembership({ upsert: beforeEntries });
      },
    });
  },

  clearChoice(id, opts) {
    // Scoped to this trolley, like resolveChoice above and for the same reason.
    const listId = opts && 'listId' in opts ? opts.listId ?? null : get().activeListId;
    const entry = entryFor(get().listEntries, id, listId);
    if (!entry?.choiceGroup) return;
    const group = entry.choiceGroup;
    // Every member of the group, not just this row: one remaining option is not
    // a choice, so a partial unlink can't be a state.
    const updates = get().listEntries
      .filter(e => e.listId === listId && e.choiceGroup === group)
      .map(e => ({ ...e, choiceGroup: null }));
    writeMembership({ upsert: updates });
  },

  undoForAdds(addedIds, preexisting) {
    // The list the adds went to, taken now rather than at undo time: every
    // caller adds to the active list, and a shake after switching trolleys
    // otherwise parked the rows off whichever list was open by then, leaving
    // them on the one they were added to.
    const listId = get().activeListId;
    const currentLinks = () => linkCounts({
      products: get().itemProducts,
      subs: get().itemSubs,
      shops: get().itemShops,
      aliases: get().storeAliases,
    });
    // Taken now, with the add's own writes already on the rows, so that only a
    // *later* edit can change it.
    const linkedAtAdd = currentLinks();
    const atAdd = addedIds.map(id => {
      const row = get().itemById(id);
      return {
        id,
        minted: !preexisting.has(id),
        signature: row ? factSignature(row, linkedAtAdd) : null,
      };
    });

    return () => {
      const linkedNow = currentLinks();
      const toDelete: string[] = [];
      const toPark: string[] = [];
      for (const snap of atAdd) {
        const row = get().itemById(snap.id);
        if (!row) continue;
        const untouched = snap.signature !== null
          && factSignature(row, linkedNow) === snap.signature;
        if (snap.minted && untouched) toDelete.push(snap.id);
        else toPark.push(snap.id);
      }
      if (toDelete.length > 0) get().deleteItems(toDelete);
      if (toPark.length > 0) get().removeFromListMany(toPark, { listId });
    };
  },

  removeFromList(id) {
    const item = get().items.find(i => i.id === id);
    if (!item || !item.onList) return;
    // Parks, never deletes. "Remove from list" used to delete a row that had
    // never been bought, which is how an assertion made on the item — a
    // substitute, a store, a brand — could be destroyed by an action about
    // this week's shopping. See hasUserFacts.
    //
    // Taking the row off the list ends that shop's claim just as finishing
    // does — see GroceryItem.quantityFromRecipe — and ends its either/or with
    // it. The group is *this trolley's* "apples or pears" (see
    // GroceryItem.choiceGroup, and hasUserFacts, which skips it on exactly
    // that ground): a row leaving the list has left the choice, and carrying
    // the label off-list would silently re-form the pair on a later re-add.
    // resolveChoice used to be the only path that cleared it, which was enough
    // only while the alternative was that the row got deleted.
    // The trolley you're looking at, and only it: taking milk off the Airbnb
    // list leaves the milk you still need at home exactly where it was. The
    // entry going *is* the removal, choiceGroup and slot with it, which is why
    // there is nothing here clearing either — see GroceryListEntry.
    const listId = get().activeListId;
    if (!entryFor(get().listEntries, id, listId)) return;
    // sourceRecipeTitle is the same kind of shop-scoped bookkeeping as
    // quantityFromRecipe above — see GroceryItem.sourceRecipeId — and clears
    // for the same reason: leaving the list ends the reason it was on it. Unless
    // another trolley still holds the row, whose recipe need is still live
    // there (parkedOffList, as clearList keeps it).
    const updated = parkedOffList(item, get().listEntries, listId);
    if (updated !== item) dbUpdateGroceryItem(updated);
    set(s => ({
      items: s.items.map(i => (i.id === id ? updated : i)),
      cartHoldIds: s.cartHoldIds.filter(x => x !== id),
    }));
    writeMembership({ remove: [{ itemId: id, listId }] });
  },

  removeFromListMany(ids, opts) {
    if (ids.length === 0) return;
    const wanted = new Set(ids);
    const listId = opts && 'listId' in opts ? opts.listId ?? null : get().activeListId;
    const leaving = get().listEntries.filter(e => e.listId === listId && wanted.has(e.itemId));
    if (leaving.length === 0) return;
    // Parks every row, same as removeFromList: the entry goes, the catalog row
    // stays, and a recipe-owned quantity and its credit end with the shop they
    // were for.
    const parking = leaving
      .map(e => get().items.find(i => i.id === e.itemId))
      .filter((i): i is GroceryItem => !!i);
    // Only the rows that change: one still on another trolley keeps its
    // recipe amount and credit (parkedOffList), and is left unwritten.
    const parkedRows = parking
      .map(i => ({ before: i, after: parkedOffList(i, get().listEntries, listId) }))
      .filter(p => p.after !== p.before);
    const toUpdate = parkedRows.map(p => p.after);
    // What the park is about to null, for the undo below. Only these four
    // columns: the rest of the row isn't touched here, and restoring a whole
    // snapshot would also roll back anything recorded on it since.
    const shopFields = new Map(parkedRows.map(p => p.before).map(i => [i.id, {
      quantity: i.quantity,
      quantityFromRecipe: i.quantityFromRecipe,
      sourceRecipeId: i.sourceRecipeId,
      sourceRecipeTitle: i.sourceRecipeTitle,
    }]));

    for (const u of toUpdate) dbUpdateGroceryItem(u);
    const byId = new Map(toUpdate.map(u => [u.id, u]));
    set(s => ({
      items: s.items.map(i => byId.get(i.id) ?? i),
      cartHoldIds: s.cartHoldIds.filter(x => !byId.has(x)),
    }));
    writeMembership({ remove: leaving.map(e => ({ itemId: e.itemId, listId })) });

    // The bulk bar's Remove used to be the one way to take twenty rows off the
    // list with no way back, one chip along from Check (#2942). Clear the list
    // has always had this, and this is Clear on a selection, so it undoes the
    // same way: the entries come back as they were (tick, walk-order slot and
    // either/or included, since all three live on the entry), and so does the
    // recipe's claim on each row's quantity. Marked destructive for the same
    // reason Clear is, so the undo bar offers it rather than only the shake.
    if (opts?.registerUndo) {
      const count = leaving.length;
      const only = count === 1 ? parking[0] : undefined;
      get().setLastAction({
        label: only
          ? `Removed “${only.name}” from the list`
          : `Removed ${count} ${count === 1 ? 'item' : 'items'} from the list`,
        destructive: true,
        redo: () => get().removeFromListMany(ids, { listId, registerUndo: true }),
        undo: () => {
          // A row deleted since has nothing to come back to, and an entry
          // pointing at it would be counted in the list for the session.
          const alive = new Set(get().items.map(i => i.id));
          const restored = get().items
            .filter(i => shopFields.has(i.id))
            .map(i => ({ ...i, ...shopFields.get(i.id)! }));
          for (const r of restored) dbUpdateGroceryItem(r);
          const restoredById = new Map(restored.map(r => [r.id, r]));
          set(s => ({ items: s.items.map(i => restoredById.get(i.id) ?? i) }));
          // After the rows, like clearList's undo, and as upserts: whatever
          // re-listed one of them since keeps the list to a single entry.
          writeMembership({ upsert: leaving.filter(e => alive.has(e.itemId)) });
        },
      });
    }
  },

  takeOffLists(refs, label) {
    const wanted = new Set(refs.map(r => entryKey(r.itemId, r.listId)));
    const beforeEntries = get().listEntries.filter(e => wanted.has(entryKey(e.itemId, e.listId)));
    if (beforeEntries.length === 0) return 0;
    const touched = new Set(beforeEntries.map(e => e.itemId));
    // Snapshotted before the park clears the amount and the credit, which the
    // undo has to put back for the row to be what the recipe added.
    const beforeItems = get().items.filter(i => touched.has(i.id));

    const byList = new Map<string | null, string[]>();
    for (const e of beforeEntries) byList.set(e.listId, [...(byList.get(e.listId) ?? []), e.itemId]);
    for (const [listId, ids] of byList) get().removeFromListMany(ids, { listId });

    get().setLastAction({
      label,
      destructive: true,
      redo: () => get().takeOffLists(refs, label),
      // The clearList undo's order: the rows first, then the membership that
      // points at them, which also recomputes each row's home-list mirror.
      undo: () => {
        beforeItems.forEach(dbUpdateGroceryItem);
        const byId = new Map(beforeItems.map(i => [i.id, i]));
        set(s => ({ items: s.items.map(i => byId.get(i.id) ?? i) }));
        writeMembership({ upsert: beforeEntries });
      },
    });
    return beforeEntries.length;
  },

  /**
   * The one real delete, and the only way a row with anything on it ever
   * leaves. Every caller confirms first; a Forget also passes `undoable`.
   */
  deleteItem(id, opts) {
    get().deleteItems([id], opts);
  },

  deleteItems(ids, opts) {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    // Taken before anything goes, from the same rows the cascade below drops.
    // The use-up task dropped at the end isn't in it; its generator writes a
    // fresh one for a restored row if the row still wants one.
    const snapshots = opts?.undoable
      ? ids.flatMap(id => {
          const st = get();
          const snap = deletedItemSnapshot(id, {
            items: st.items, entries: st.listEntries, boxes: st.itemProducts,
            shopLinks: st.itemShops, subLinks: st.itemSubs, aliases: st.storeAliases,
            aisleOverrides: st.aisleOverrides,
          });
          return snap ? [snap] : [];
        })
      : [];
    // dbDeleteGroceryItem cascades to the item's boxes, shop links, substitute
    // links and receipt aliases; mirror all four here so the in-memory copy
    // doesn't keep rows pointing at an item that's gone. Substitutes are
    // dropped from *both* sides, since the link is directional and the deleted
    // row can be either half of a pair. (Products and aliases used to be
    // missed, which only stayed invisible because nothing deleted a row that
    // had either until an add's undo could.)
    for (const id of ids) dbDeleteGroceryItem(id);
    set(s => ({
      items: s.items.filter(i => !gone.has(i.id)),
      // Mirrors dbDeleteGroceryItem's own cascade: every trolley loses it, or
      // a deleted row goes on being counted in a list for the rest of the
      // session.
      listEntries: s.listEntries.filter(e => !gone.has(e.itemId)),
      itemShops: s.itemShops.filter(l => !gone.has(l.itemId)),
      itemSubs: s.itemSubs.filter(l => !gone.has(l.itemId) && !gone.has(l.subItemId)),
      itemProducts: s.itemProducts.filter(p => !gone.has(p.itemId)),
      storeAliases: s.storeAliases.filter(a => !gone.has(a.itemId)),
      cartHoldIds: s.cartHoldIds.filter(x => !gone.has(x)),
    }));
    // Not part of the SQL cascade: the task is in another table that knows
    // nothing about groceries, and a live "Use up spinach" pointing at a row
    // the user has just forgotten is a chore about nothing.
    //
    // **After the rows are gone, not before.** deleteTask records an opt-out
    // on the task's item (see GroceryItem.useUpTask), which here would be an
    // answer written on a row that no longer exists; with the item already out
    // of state that write finds nothing and does nothing.
    for (const id of ids) dropUseUpTask(id);

    if (snapshots.length > 0) {
      get().setLastAction({
        label: snapshots.length === 1
          ? `Forgot “${snapshots[0].item.name}”`
          : `Forgot ${snapshots.length} items`,
        destructive: true,
        // One at a time is safe for a pair of substitutes forgotten together:
        // a link written before its other half is back is only a row, and the
        // second restore's own copy of it replaces the first in state.
        undo: () => { for (const snap of snapshots) get().restoreDeletedItem(snap); },
        redo: () => get().deleteItems(snapshots.map(snap => snap.item.id)),
      });
    }
  },

  finishShopping(shopId = null, priceById = {}, purchasedAt = new Date().toISOString(), frozenIds, priceQuantityById = {}, opts) {
    const now = new Date(purchasedAt);
    // Named rows rather than the ticked ones: see the `opts` note on the
    // interface. Always the home list, because the mirror only ever reads home.
    const onlyIds = opts?.itemIds ?? null;
    const named = onlyIds ? new Set(onlyIds) : null;
    // The list being finished, and whether it is one you're away from home for.
    // **An away trip records nothing** — see GroceryList: no purchase count, no
    // price, no store link, no use-by day, and none of the pantry claims a
    // purchase normally refutes. That's enforced in four places from here, and
    // they are four rather than one because the record is assembled in four:
    // the shop resolved below, the shelf-life days, the prices, and the
    // in-memory patch that mirrors the db. `dbFinishGroceryShopping` runs its
    // own shorter UPDATE off the same `listId`.
    const listId = named ? null : get().activeListId;
    const away = isAwayList(listId);
    // The membership rows this trip takes out of the trolley. One predicate, so
    // the snapshot, the db's DELETE and the in-memory patch can't disagree.
    const finishing = (e: GroceryListEntry) =>
      e.listId === listId && e.checked && (!named || named.has(e.itemId));
    // A shop deleted between opening the finish sheet and confirming it would
    // otherwise write links nothing can resolve. Dropped outright when away:
    // a store 400 miles from home is not where you get this, and a link saying
    // so would send you back there.
    const shop = !away && shopId ? get().shops.find(s => s.id === shopId) ?? null : null;
    // The use-by day for everything in the trolley the shelf-life lexicon
    // recognises — which is a minority of any real list, and meant to be (see
    // groceryShelfLife.ts). Every purchase re-stamps rather than keeping
    // whatever was there: a second bag of spinach is fresh spinach, and
    // inheriting the old bag's day would have the app nagging about food
    // bought this afternoon.
    //
    // Left empty for an away trip, which also leaves `soonestFirst` below empty
    // and so spawns no use-up tasks: a countdown on the milk in a rented fridge
    // is a chore about food you will not be near when it turns.
    const expiresAtById: Record<string, string> = {};
    if (!away) {
      // The trolley being finished, with its own ticks projected on — reading
      // `i.checked` off `items` would answer for the home list. See
      // GroceryListEntry.
      const bought = named
        ? get().items.filter(i => named.has(i.id))
        : itemsOnList(get().items, get().listEntries, listId).filter(i => i.checked);
      for (const i of bought) {
        const expires = expiresAtForPurchase(i, now);
        if (expires) expiresAtById[i.id] = expires;
      }
    }
    // Nothing an away trip cost is recorded, so nothing downstream has to be
    // told twice. Reassigned here rather than guarded at each of the four
    // readers below (the db call, the link patch, the item patch, the quantity
    // snapshot), which is exactly how one of them would come to be missed.
    if (away) priceById = {};
    // The quantity each price was for, captured before the trip clears the
    // trolley — a price with no quantity beside it is the ambiguity
    // GroceryItem.lastPriceQuantity exists to close. Read from state rather
    // than handed back by the db so the in-memory patch below and the row it
    // mirrors can't disagree. A quantity a recipe wrote ("3 cups") is the
    // cooking amount rather than the pack that came home, so its price is
    // recorded against nothing: recipeCost divides by this, and a gallon's
    // price filed against "3 cups" costs every later recipe wrong.
    const pricedQuantityById = new Map(
      get().items
        .filter(i => priceById[i.id] !== undefined)
        .map(i => [i.id, priceQuantityById[i.id] ?? (i.quantityFromRecipe ? null : i.quantity)])
    );
    // Snapshotted before anything is written, so undo restores the rows
    // themselves rather than reconstructing what they probably were — same
    // discipline resolveChoice/clearList already follow. Every row
    // dbFinishGroceryShopping touches still exists afterward — buying
    // something never removes its row — so there's no "revive a deleted row"
    // branch to carry over from clearList's undo.
    const beforeItems = get().items;
    const beforeItemShops = get().itemShops;
    const beforeLastShopId = get().lastShopId;
    // The membership this trip is about to empty, snapshotted whole so the undo
    // puts each row back in this trolley with the tick and the slot it had.
    // `dbFinishGroceryShopping` deletes the entries itself, so the patch below
    // mirrors that rather than writing again.
    const beforeEntries = get().listEntries.filter(finishing);
    const ids = dbFinishGroceryShopping(
      purchasedAt,
      shop?.id ?? null,
      expiresAtById,
      priceById,
      frozenIds ?? new Set(),
      listId,
      priceQuantityById,
      onlyIds
    );
    if (ids.length === 0) return 0;
    const done = new Set(ids);
    const before = beforeItems.filter(i => done.has(i.id));
    // Same snapshot for the boxes this trip credits. Keyed by product id, and
    // only the preferred ones — the set dbFinishGroceryShopping touches.
    const beforeProducts = new Map(
      get()
        .itemProducts.filter(p => {
          const item = before.find(i => i.id === p.itemId);
          return item?.preferredProductId === p.id;
        })
        .map((p): [string, ItemProduct] => [p.id, p])
    );
    // Only this shop's links are ever touched below, bumped or newly minted —
    // an untouched shop's links need no snapshot to put back.
    const beforeLinks = new Map(
      shop
        ? beforeItemShops
            .filter(l => l.shopId === shop.id && done.has(l.itemId))
            .map((l): [string, ItemShopLink] => [l.itemId, l])
        : []
    );

    set(s => {
      // Patch the links the db just upserted rather than re-reading them —
      // same discipline the items array follows two lines down.
      let itemShops = s.itemShops;
      if (shop) {
        const bumped = new Set(
          s.itemShops.filter(l => l.shopId === shop.id && done.has(l.itemId)).map(l => l.itemId)
        );
        // The price fields this trip writes on a link, or the ones already
        // there — an unpriced item leaves the store's last price standing,
        // same as dbFinishGroceryShopping does.
        const pricePatch = (id: string, existing: ItemShopLink | null) => {
          const minor = priceById[id];
          if (minor === undefined) {
            return {
              lastPriceMinor: existing?.lastPriceMinor ?? null,
              lastPricedAt: existing?.lastPricedAt ?? null,
              lastPriceQuantity: existing?.lastPriceQuantity ?? null,
              // An unpriced row records no observation, for the same reason it
              // leaves the last price standing: this trip said nothing about
              // what it costs.
              priceHistory: existing?.priceHistory ?? [],
            };
          }
          const quantity = pricedQuantityById.get(id) ?? null;
          return {
            lastPriceMinor: minor,
            lastPricedAt: purchasedAt,
            lastPriceQuantity: quantity,
            // Mirrors the append dbFinishGroceryShopping just made against the
            // same row — the patch and the write have to agree, or the window
            // shifts under the next read.
            priceHistory: appendPriceObservation(existing?.priceHistory ?? [], {
              minor, quantity, at: purchasedAt,
              // The same stamp the db writes — see PriceObservation.productId.
              // Read off the row rather than passed in, so the patch can't
              // disagree with the write about which box this price was for.
              productId: s.items.find(i => i.id === id)?.preferredProductId ?? null,
            }),
          };
        };
        // What this trip is entitled to record about which one they stock.
        // **Only for a strict item**, and that restriction is the whole
        // argument: strict means the user would not have bought a substitute,
        // so a purchase here really is evidence this store had the box they
        // want. On an item with no rule, the same purchase says nothing about
        // which one came home, and stamping it would manufacture the per-store
        // evidence this feature is supposed to be waiting for. Mirrors
        // dbFinishGroceryShopping.
        const productPatch = (id: string, existing: ItemShopLink | null) => {
          const item = s.items.find(i => i.id === id);
          if (item?.productStrict && item.preferredProductId) return { productId: item.preferredProductId };
          return { productId: existing?.productId ?? null };
        };
        itemShops = [
          ...s.itemShops.map(l =>
            l.shopId === shop.id && done.has(l.itemId)
              ? {
                  ...l,
                  purchaseCount: l.purchaseCount + 1,
                  lastPurchasedAt: purchasedAt,
                  // Mirrors dbFinishGroceryShopping: buying it here refutes any
                  // "they don't have it" outright, so the trip clears it rather
                  // than leaving the user to.
                  unavailableAt: null,
                  // Coming home with something refutes every "they haven't got
                  // this one" about this store at once, exactly as the purchase
                  // refutes the item-level negative above. Mirrors
                  // dbFinishGroceryShopping.
                  unavailableProductIds: {},
                  ...pricePatch(l.itemId, l),
                  ...productPatch(l.itemId, l),
                }
              : l
          ),
          ...ids
            .filter(id => !bumped.has(id))
            .map(id => ({
              itemId: id,
              shopId: shop.id,
              purchaseCount: 1,
              lastPurchasedAt: purchasedAt,
              unavailableAt: null,
              unavailableProductIds: {},
              ...pricePatch(id, null),
              ...productPatch(id, null),
            })),
        ];
      }

      // The box that actually came home, mirroring the UPDATE
      // dbFinishGroceryShopping just ran on it. Patched in memory rather than
      // left for the next load, which is what the purchase counters here used
      // to settle for: these four columns now decide whether a box appears in
      // the pantry at all, so a freezer claim about the *previous* packet
      // surviving in state would keep a stale row on the Pantry screen for the
      // rest of the session. Preferred-only, exactly like the db — a trip that
      // bought an item with no preference says nothing about which box it was.
      // Empty for an away trip, alongside the item-level record below it and
      // for the same reason: the packet in a rented freezer is not one of
      // yours, so nothing here should start counting it as one.
      const boughtProductIds = new Set(
        away
          ? []
          : before
              .map(i => i.preferredProductId)
              .filter((id): id is string => id !== null)
      );

      // The trolley empties by its entries going, and the four mirror columns
      // on each row are recomputed from what's left — a row still in another
      // list's trolley keeps saying so. Mirrors the DELETE
      // dbFinishGroceryShopping just ran.
      const listEntries = s.listEntries.filter(e => !finishing(e)).map(e => (!named && e.listId === listId && e.pinned ? { ...e, pinned: false } : e));
      return {
        listEntries,
        itemProducts: s.itemProducts.map(p =>
          boughtProductIds.has(p.id)
            ? {
                ...p,
                purchaseCount: p.purchaseCount + 1,
                lastPurchasedAt: purchasedAt,
                onHandUntil: null,
                expiresAt: null,
                frozenAt: null,
                openedAt: null,
              }
            : p
        ),
        items: s.items.map(i =>
          done.has(i.id)
            ? {
                ...i,
                // Mirrors the db's own UPDATE: the shop it was for has happened,
                // so neither a recipe's amount nor a typed one outlives it (a
                // "1 lb" typed once came back on every later plain add of the
                // item). Above the split below because it is the one thing an
                // away trip does write: the shop happened either way.
                quantity: null,
                quantityFromRecipe: false,
                // Same reasoning, same shop: the recipe credit was for why
                // this trip needed the row, and the trip is over. See
                // GroceryItem.sourceRecipeId.
                sourceRecipeId: null,
                sourceRecipeTitle: null,
                // Everything from here down is the *record* a purchase leaves
                // on the catalog row, and an away trip leaves none of it: see
                // GroceryList, and the shorter UPDATE dbFinishGroceryShopping
                // runs off the same flag. One spread rather than a guard per
                // field, so a column added to this patch later can't be
                // half-covered.
                ...(away ? null : {
                purchaseCount: i.purchaseCount + 1,
                lastPurchasedAt: purchasedAt,
                purchaseIntervalDays: nextPurchaseIntervalDays(i.purchaseIntervalDays, i.lastPurchasedAt, purchasedAt),
                // Cleared, not written: probablyHaveReason reads the purchase
                // itself (#1770), and the one thing a trip has to say about
                // this column is that coming home with something refutes an
                // "Out of it" sitting on it. Mirrors dbFinishGroceryShopping.
                onHandUntil: null,
                // Cleared for the same reason and in the same breath: the old
                // freezer claim was about the bag you had, and you have just
                // come home with a new one. Leaving it would suspend the fresh
                // `expiresAt` being stamped right below, so the new bag would
                // inherit "in the freezer" and never count down. `frozenIds`
                // is a *fresh* claim about this exact bag — the finish sheet's
                // toggle, made this trip — so it wins over the clear rather
                // than fighting it.
                frozenAt: frozenIds?.has(i.id) ? purchasedAt : null,
                // Same again: the jar you opened is not the jar in the bag you
                // just carried home, and a fresh one is sealed.
                openedAt: null,
                // And you are no longer nearly out of the thing you have just
                // bought — the purchase is what refutes it, exactly as it
                // refutes an "Out of it".
                runningLowAt: null,
                // Cleared where the trip names no new day: an old day was
                // about the old jar (an opened one's, usually). Mirrors
                // dbFinishGroceryShopping.
                expiresAt: expiresAtById[i.id] ?? null,
                // Only the rows the user priced. Everything else keeps the
                // price and the stamp it already had — see the db's own note.
                ...(priceById[i.id] !== undefined
                  ? {
                      lastPriceMinor: priceById[i.id],
                      lastPricedAt: purchasedAt,
                      lastPriceQuantity: pricedQuantityById.get(i.id) ?? null,
                      // Same append the db just made at the item level. An
                      // unpriced row falls through and keeps the run it had.
                      priceHistory: appendPriceObservation(i.priceHistory, {
                        minor: priceById[i.id], quantity: pricedQuantityById.get(i.id) ?? null, at: purchasedAt,
                        productId: i.preferredProductId,
                      }),
                    }
                  : null),
                }),
              }
            : i
        ),
        itemShops,
        // A named-rows record leaves the rest of the cart where it is.
        cartHoldIds: named ? s.cartHoldIds.filter(x => !done.has(x)) : [],
      };
    });
    // After the items patch, so the mirror is computed against the rows as they
    // now stand rather than as they were.
    set(s => ({ items: withHomeMembership(s.items, s.listEntries, done) }));

    if (shop) get().setLastShopId(shop.id);
    // After the set(), so each reconcile reads the row as it now stands. Only
    // the rows this trip re-dated can have anything to say — an item bought
    // with no shelf life in the lexicon keeps whatever date it had, and its
    // task with it. Soonest-expiring first, so a trip that re-dates more
    // items than the use-up cap has room for spends what's open on the ones
    // that actually go off soonest (#1675) rather than on whichever happened
    // to sort earliest in the cart.
    const soonestFirst = Object.keys(expiresAtById).sort(
      (a, b) => expiresAtById[a].localeCompare(expiresAtById[b])
    );
    for (const id of soonestFirst) {
      const item = get().items.find(i => i.id === id);
      if (item) reconcileUseUpTask(item);
    }

    // Coming home with the thing is what refills the supply it stocks. After
    // the set() for the same reason the reconciles above are: each read has to
    // see the rows as they now stand.
    //
    // Not on an away trip: a supply counts down a task done at home, and
    // "coming home with" is precisely what buying dish soap for a rental isn't.
    const supplyBefore = away ? restockLinkedSupplies(new Set()) : restockLinkedSupplies(done);

    get().setLastAction({
      label: `Bought ${ids.length} ${ids.length === 1 ? 'thing' : 'things'}`,
      destructive: true,
      redo: () => get().finishShopping(shopId, priceById, purchasedAt, frozenIds, priceQuantityById, opts),
      undo: () => {
        // Back in the trolley they were in, each with the tick and the slot it
        // had — the membership half of putting a trip back.
        writeMembership({ upsert: beforeEntries });
        for (const row of before) dbUpdateGroceryItem(row);
        const byId = new Map(before.map(i => [i.id, i]));
        // The bought boxes go back whole — counters and pantry claims alike —
        // from the snapshot taken before the trip, the same discipline the item
        // rows above follow rather than reconstructing what they probably were.
        for (const row of beforeProducts.values()) dbSetItemProduct(row);
        if (shop) {
          // A link this trip bumped goes back to its old counts; one this
          // trip minted outright never existed before it, so it's deleted
          // rather than "restored" to a row that was never there.
          for (const id of done) {
            const old = beforeLinks.get(id);
            if (old) dbSetItemShopLink(old);
            else dbDeleteItemShopLink(id, shop.id);
          }
          dbSetLastShopId(beforeLastShopId);
        }
        set(s => ({
          items: restoredRows(s.items, byId),
          itemProducts: s.itemProducts.map(p => beforeProducts.get(p.id) ?? p),
          itemShops: shop
            ? [
                ...s.itemShops.filter(l => !(l.shopId === shop.id && done.has(l.itemId))),
                ...beforeLinks.values(),
              ]
            : s.itemShops,
          lastShopId: shop ? beforeLastShopId : s.lastShopId,
        }));
        // The supplies this trip topped up go back to what they were on. The
        // decline stamp each top-up cleared is deliberately *not* re-written:
        // its only effect is to keep the app quiet, so restoring one would
        // silence an offer about a supply that is once again low. Erring
        // towards speaking up is the right way round for a stamp nobody can
        // see.
        for (const [taskId, count] of supplyBefore) {
          useTaskStore.getState().updateTask(taskId, { supplyCount: count }, { skipPostponeCount: true });
        }
        // Re-derive each use-up task against the item as it now stands — the
        // same call finishShopping itself makes above, so an undo that
        // reverts expiresAt reverts (or drops) the task spawned for it.
        for (const id of Object.keys(expiresAtById)) {
          const restored = byId.get(id);
          if (restored) reconcileUseUpTask(restored);
        }
      },
    });

    return ids.length;
  },

  clearList() {
    const before = get().items;
    const listId = get().activeListId;
    // Snapshotted before the db empties it, so the undo puts each row back in
    // this trolley with the tick and the slot it had.
    const beforeEntries = get().listEntries.filter(e => e.listId === listId);
    // The list you're looking at, and only it. "I'm not doing this trip after
    // all" is a statement about one trolley — clearing the Airbnb list must
    // leave the shopping you still need at home exactly where it was.
    const ids = dbClearGroceryList(listId);
    if (ids.length === 0) return 0;
    const cleared = new Set(ids);
    // Deliberately no purchaseCount bump: nothing was bought, and inflating
    // the ranking signal would teach autocomplete a lie.
    //
    // **The one place a row still leaves altogether**, and the only caller of
    // hasUserFacts. "I'm not doing this trip after all" is a statement about
    // the whole list at once, so a row that was never anything but a line of
    // it goes with it — but a row carrying anything the user put there stays,
    // whether or not it was ever bought. That's the half the old `inCatalog`
    // flag got wrong: a name typed to hold a substitute had no purchases, so
    // abandoning an unrelated trip destroyed it.
    const linked = linkCounts({
      products: get().itemProducts,
      subs: get().itemSubs,
      shops: get().itemShops,
      aliases: get().storeAliases,
    });
    // A row still in *another* trolley is shopping somebody is about to do, and
    // sweeping it as a bare line of an abandoned trip would take it off the
    // list at home. `hasUserFacts` can't see that — it reasons about the row,
    // and being in a second trolley is a fact about a list.
    //
    // Computed by excluding this list rather than by reading state back: the db
    // has already emptied the trolley but `listEntries` is patched below, so
    // asking `get()` here would find every cleared row still listed and sweep
    // nothing at all.
    const stillListed = new Set(
      get().listEntries.filter(e => e.listId !== listId).map(e => e.itemId)
    );
    const deleted = before.filter(
      i => cleared.has(i.id) && !stillListed.has(i.id) && !hasUserFacts(i, linked)
    );
    const deletedIds = new Set(deleted.map(i => i.id));
    // Through deleteItems rather than a dbDeleteGroceryItem loop of its own, so
    // the in-memory mirror of the cascade and the use-up cleanup can't drift
    // from the one place that owns them.
    if (deletedIds.size > 0) get().deleteItems([...deletedIds]);
    const parked = before.filter(i => cleared.has(i.id) && !deletedIds.has(i.id));
    // A kept row's recipe quantity and credit end with the shop they were for,
    // as they do in removeFromList: left behind, the next plain re-add came
    // back as "3/4 cup", still credited to a cake from a trip that never
    // happened. Not for a row still in another trolley, whose recipe need is
    // still live there.
    const uncredited = parked
      .filter(i => !stillListed.has(i.id) && (i.quantityFromRecipe || i.sourceRecipeId !== null || i.sourceRecipeTitle !== null))
      .map(i => ({
        ...i,
        quantity: i.quantityFromRecipe ? null : i.quantity,
        quantityFromRecipe: false,
        sourceRecipeId: null,
        sourceRecipeTitle: null,
      }));
    for (const u of uncredited) dbUpdateGroceryItem(u);
    const uncreditedById = new Map(uncredited.map(u => [u.id, u]));
    // The entries are already gone in SQLite; this mirrors that and recomputes
    // the four columns on each row from what's left, so a row still in another
    // trolley goes on saying so.
    set(s => {
      const listEntries = s.listEntries.filter(e => e.listId !== listId);
      return {
        listEntries,
        items: withHomeMembership(s.items.map(i => uncreditedById.get(i.id) ?? i), listEntries, cleared),
        cartHoldIds: [],
      };
    });
    // A trip whose list just went away is over. The other terminator is
    // finishing a shop, which lives in the screen's handler rather than in
    // finishShopping — that one early-returns on an empty trolley, and ending
    // the trip must not be conditional on having bought something.
    get().endTrip();
    get().setLastAction({
      label: 'Cleared the list',
      destructive: true,
      redo: () => get().clearList(),
      // No links to put back: a row this swept had none, or hasUserFacts would
      // have kept it. Re-inserting the rows is the whole restore.
      undo: () => {
        const parkedById = new Map(parked.map(item => [item.id, item]));
        deleted.forEach(item => dbInsertGroceryItem(item));
        parked.forEach(item => dbUpdateGroceryItem(item));
        set(s => ({
          items: [...s.items.map(i => parkedById.get(i.id) ?? i), ...deleted],
        }));
        // The rows have to exist again before their membership can point at
        // them, which is why this follows the insert rather than leading it.
        writeMembership({ upsert: beforeEntries });
      },
    });
    return ids.length;
  },

  applyDrop(placements) {
    // A drop decides two different things with two different scopes, and this
    // is the one place that split shows: the **aisle** is a fact about the item
    // (dragging bread to Frozen means bread is in Frozen, on every list), while
    // the **rank** is this trolley's walk order and belongs to the entry. See
    // GroceryListEntry.
    const listId = get().activeListId;
    const byId = new Map(get().items.map(i => [i.id, i]));
    const entriesById = new Map(
      get().listEntries.filter(e => e.listId === listId).map(e => [e.itemId, e])
    );
    const updates: GroceryItem[] = [];
    const entryUpdates: GroceryListEntry[] = [];
    // Only the rows that crossed a section header — a drag that merely
    // reordered within an aisle says nothing about where the item lives.
    const moved: Array<{ nameKey: string; aisle: string }> = [];
    for (const p of placements) {
      const item = byId.get(p.id);
      if (!item) continue;
      const entry = entriesById.get(p.id);
      if (entry && entry.sortOrder !== p.sortOrder) {
        entryUpdates.push({ ...entry, sortOrder: p.sortOrder });
      }
      if (item.aisle === p.aisle) continue;
      moved.push({ nameKey: item.nameKey, aisle: p.aisle });
      updates.push({ ...item, aisle: p.aisle });
    }
    if (updates.length === 0 && entryUpdates.length === 0) return;

    dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });
    writeMembership({ upsert: entryUpdates });
    // Dragging a row into another aisle is the same statement the item sheet's
    // picker makes, so it's remembered the same way.
    const remembered = rememberAisles(get().aisleOverrides, moved);
    if (remembered) dbSetGroceryAisleOverrides(remembered);

    const updated = new Map(updates.map(u => [u.id, u]));
    set(s => ({
      // Only the aisle onto the row as it is now: the copies in `updates` were
      // taken before writeMembership above moved their slots.
      items: s.items.map(i => {
        const u = updated.get(i.id);
        return u ? { ...i, aisle: u.aisle } : i;
      }),
      // Every aisle here came off a header that was already on screen, so this
      // is belt and braces — but normalizing is what setAisleMany does, and an
      // aisle missing from the order renders its section unplaced.
      aisleOrder: normalizeAisleOrder(s.aisleOrder, updates.map(u => u.aisle), s.hiddenAisles),
      aisleOverrides: remembered ?? s.aisleOverrides,
    }));
  },

  setAisleOrder(order) {
    set(commitAisleOrder(order, get().items.map(i => i.aisle)));
  },

  renameAisle(from, to) {
    const trimmed = to.trim();
    if (!trimmed || from === OTHER_AISLE || trimmed === OTHER_AISLE) return false;

    const { aisleOrder, items, aisleOverrides } = get();
    if (!aisleOrder.includes(from)) return false;
    if (trimmed === from) return true;
    // Case-insensitive, like adding one: two aisles differing only in case are
    // two sections nobody can tell apart. Re-casing the aisle itself is fine.
    if (aisleOrder.some(a => a !== from && a.toLowerCase() === trimmed.toLowerCase())) return false;

    const updates = items.filter(i => i.aisle === from).map(i => ({ ...i, aisle: trimmed }));
    dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });

    // The filings are stored by aisle *name*, so they have to move too or the
    // next time that name is typed it goes back to a section that's gone.
    const remembered = remapRememberedAisle(aisleOverrides, from, trimmed);
    if (remembered) dbSetGroceryAisleOverrides(remembered);

    const byId = new Map(updates.map(u => [u.id, u]));
    const nextItems = items.map(i => byId.get(i.id) ?? i);
    // In place, not appended: renaming an aisle doesn't move it in the walk.
    const order = aisleOrder.filter(a => a !== OTHER_AISLE).map(a => (a === from ? trimmed : a));

    // The flag is stored by aisle name too, so it has to move with the rename
    // or a "Household" a person renamed to "Medicine" quietly stops being
    // non-food.
    const { nonFoodAisles } = get();
    let nextNonFood = nonFoodAisles;
    if (nonFoodAisles.includes(from)) {
      nextNonFood = nonFoodAisles.map(a => (a === from ? trimmed : a));
      dbSetGroceryNonFoodAisles(nextNonFood);
    }

    // A store's range is stored by aisle name too — the fourth place one
    // lives — so it moves with the rename for the same reason the non-food
    // flag above does: a pharmacy scoped to "Personal Care" must not quietly
    // stop selling it the moment that aisle is renamed to "Pharmacy". A scope
    // that loses its only aisle would read as "sells nothing", so this rewrites
    // names and never drops one.
    //
    // A store's own walk is the fifth (#2938), and moves for the same reason:
    // renaming an aisle doesn't move it, at home or at any store. Rewritten in
    // place, so the aisle keeps its spot in every store's walk.
    const nextShops = get().shops.map(shop => {
      let next = shop;
      if (shop.aisles && shop.aisles.includes(from)) {
        const aisles = shop.aisles.map(a => (a === from ? trimmed : a));
        dbSetShopAisles(shop.id, aisles);
        next = { ...next, aisles };
      }
      if (shop.aisleOrder && shop.aisleOrder.includes(from)) {
        const aisleOrder = shop.aisleOrder.map(a => (a === from ? trimmed : a));
        dbSetShopAisleOrder(shop.id, aisleOrder);
        next = { ...next, aisleOrder };
      }
      return next;
    });

    set({
      items: nextItems,
      aisleOverrides: remembered ?? aisleOverrides,
      nonFoodAisles: nextNonFood,
      shops: nextShops,
      ...commitAisleOrder(order, nextItems.map(i => i.aisle)),
    });

    // The list screen's collapse state is keyed by the header's own row key
    // (`aisle:<name>`), so a rename has to carry it the way collapsedCategories
    // does for a category rename — otherwise the section reopens under its new
    // name and re-collapses if the old name is ever reused.
    const settings = useSettingsStore.getState();
    const fromKey = `aisle:${from}`;
    if (settings.collapsedGroceryGroups.includes(fromKey)) {
      settings.setCollapsedGroceryGroups(
        settings.collapsedGroceryGroups.map(k => (k === fromKey ? `aisle:${trimmed}` : k))
      );
    }
    return true;
  },

  deleteAisle(aisle) {
    // Other is the floor every unrecognised item lands on — there'd be nowhere
    // for the rows to go, and aisleForName returning null would have no answer.
    if (aisle === OTHER_AISLE) return;
    const { aisleOrder, items, aisleOverrides } = get();
    if (!aisleOrder.includes(aisle)) return;

    // Every row, not just the ones on this week's list: the aisle is on the
    // catalog row, and a row left pointing at a deleted section would drag it
    // back through normalizeAisleOrder's `used` pass the moment it resurfaced.
    const updates = items.filter(i => i.aisle === aisle).map(i => ({ ...i, aisle: OTHER_AISLE }));
    dbTransaction(() => { for (const u of updates) dbUpdateGroceryItem(u); });

    const remembered = forgetRememberedAisle(aisleOverrides, aisle);
    if (remembered) dbSetGroceryAisleOverrides(remembered);

    const byId = new Map(updates.map(u => [u.id, u]));
    const nextItems = items.map(i => byId.get(i.id) ?? i);

    const { nonFoodAisles } = get();
    let nextNonFood = nonFoodAisles;
    if (nonFoodAisles.includes(aisle)) {
      nextNonFood = nonFoodAisles.filter(a => a !== aisle);
      dbSetGroceryNonFoodAisles(nextNonFood);
    }

    // The rows move to Other, so a store scoped to this aisle has to be told:
    // left alone it would name an aisle nothing is filed under any more, which
    // reads as a store that stopped selling everything it sold. Dropping the
    // last name clears the scope rather than emptying it — a store that sells
    // nothing is not a state (see Shop.aisles), and "sells everything" is the
    // honest reading of a range whose only aisle no longer exists. Deliberately
    // not rewritten to Other, for the reason deleteAisle forgets the remembered
    // filings rather than repointing them: that would assert a range the user
    // never gave.
    //
    // A store's own walk just loses the name (#2938): there is nothing to file
    // anywhere, and the rest of the walk is still the order somebody arranged.
    // An order left naming nothing is cleared, the one state "no order of its
    // own" has. Left alone the name would be dropped at read anyway
    // (shopWalkOrder only walks aisles that exist), so this is about not
    // carrying a dead name in the row, and not about what the list shows.
    const nextShops = get().shops.map(shop => {
      let next = shop;
      if (shop.aisles && shop.aisles.includes(aisle)) {
        const rest = shop.aisles.filter(a => a !== aisle);
        const aisles = rest.length > 0 ? rest : null;
        dbSetShopAisles(shop.id, aisles);
        next = { ...next, aisles };
      }
      if (shop.aisleOrder && shop.aisleOrder.includes(aisle)) {
        const rest = shop.aisleOrder.filter(a => a !== aisle);
        const aisleOrder = rest.length > 0 ? rest : null;
        dbSetShopAisleOrder(shop.id, aisleOrder);
        next = { ...next, aisleOrder };
      }
      return next;
    });

    set({
      items: nextItems,
      aisleOverrides: remembered ?? aisleOverrides,
      nonFoodAisles: nextNonFood,
      shops: nextShops,
      ...commitAisleOrder(
        aisleOrder.filter(a => a !== aisle && a !== OTHER_AISLE),
        nextItems.map(i => i.aisle)
      ),
    });

    // The deleted aisle's header is gone, so nothing is left to fold — see
    // the rename note above on why this is keyed the same way.
    const settings = useSettingsStore.getState();
    const aisleKey = `aisle:${aisle}`;
    if (settings.collapsedGroceryGroups.includes(aisleKey)) {
      settings.setCollapsedGroceryGroups(settings.collapsedGroceryGroups.filter(k => k !== aisleKey));
    }
  },

  setAisleNonFood(aisle, nonFood) {
    if (aisle === OTHER_AISLE) return;
    const { nonFoodAisles } = get();
    const has = nonFoodAisles.includes(aisle);
    if (nonFood === has) return;
    const next = nonFood ? [...nonFoodAisles, aisle] : nonFoodAisles.filter(a => a !== aisle);
    dbSetGroceryNonFoodAisles(next);
    set({ nonFoodAisles: next });
  },

  /**
   * Unlike addShop this hands back the existing aisle on a collision instead of
   * refusing. A shop is a row with an id, so returning a different one silently
   * files a trip against the wrong place; an aisle *is* its name, so the one
   * already in the order is the same aisle the caller just asked for.
   *
   * Matching is case-insensitive because normalizeAisleOrder dedupes exactly —
   * "produce" beside "Produce" would render as two sections of one aisle.
   *
   * This is also the only path that *persists* a new aisle: setAisleMany adds
   * one to the in-memory order as a side effect of filing an item there, and
   * normalizeAisleOrder recovers it at startup only for as long as some row
   * still carries it. An aisle the user typed out is a decision about their
   * store and outlives the item it was created for.
   */
  addAisle(name) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const existing = get().aisleOrder.find(a => a.toLowerCase() === trimmed.toLowerCase());
    if (existing) return existing;
    // setAisleOrder normalizes, so passing the order with 'Other' still in it
    // is fine — it comes back forced last.
    get().setAisleOrder([...get().aisleOrder, trimmed]);
    return trimmed;
  },

  /**
   * Refuses a duplicate rather than returning the existing store, the same way
   * renameItem refuses rather than merging: the caller asked to create
   * something, and quietly handing back a different object is how you end up
   * filing a trip against the wrong place.
   */
  addShop(name) {
    const shop = newShopRow(name, get().shops, generateId(), new Date().toISOString());
    if (!shop) return null;
    dbInsertGroceryShop(shop);
    set(s => ({ shops: [...s.shops, shop] }));
    return shop;
  },

  renameShop(id, name) {
    const shop = get().shops.find(s => s.id === id);
    if (!shop) return false;
    // Renaming costs nothing downstream: every link points at the id.
    const updated = renamedShopRow(shop, name, get().shops);
    if (!updated) return false;
    dbUpdateGroceryShop(updated);
    set(s => ({ shops: s.shops.map(x => (x.id === id ? updated : x)) }));
    return true;
  },

  reorderShops(ids) {
    const byId = new Map(get().shops.map(s => [s.id, s]));
    const updated: Shop[] = [];
    let order = 1;
    for (const id of ids) {
      const shop = byId.get(id);
      if (!shop) continue;
      updated.push({ ...shop, sortOrder: order++ });
      byId.delete(id);
    }
    // Anything the caller didn't name keeps its relative place at the end,
    // rather than being dropped from the order entirely.
    for (const shop of byId.values()) updated.push({ ...shop, sortOrder: order++ });

    for (const shop of updated) dbUpdateGroceryShop(shop);
    set({ shops: updated });
  },

  /**
   * Takes the store's purchase records with it. A link to a store that doesn't
   * exist is unreadable rather than merely orphaned, so there's nothing to
   * preserve — and the confirm that fronts this says so.
   */
  deleteShop(id) {
    const wasLast = get().lastShopId === id;
    // Deleting the store you said you were in ends the trip — there's nowhere
    // left for it to be. Inlined rather than routed through endTrip() for the
    // same reason lastShopId is: the whole cleanup belongs in one set().
    const wasTrip = get().tripShopId === id;
    dbDeleteGroceryShop(id);
    if (wasLast) dbSetLastShopId(null);
    if (wasTrip) dbSetTrip(null, null, null);
    set(s => ({
      shops: s.shops.filter(x => x.id !== id),
      itemShops: s.itemShops.filter(l => l.shopId !== id),
      // dbDeleteGroceryShop deletes them too; without this the in-memory copy
      // kept matching receipt lines against a store that no longer exists.
      storeAliases: s.storeAliases.filter(a => a.shopId !== id),
      lastShopId: wasLast ? null : s.lastShopId,
      tripShopId: wasTrip ? null : s.tripShopId,
      tripStartedAt: wasTrip ? null : s.tripStartedAt,
      tripBudgetMinor: wasTrip ? null : s.tripBudgetMinor,
      tripSkippedIds: wasTrip ? [] : s.tripSkippedIds,
    }));
    if (wasTrip) cancelTripReminder();
  },

  setShopExcludedFromSuggestions(id, excluded) {
    const shop = get().shops.find(s => s.id === id);
    if (!shop) return;
    dbSetShopExcludeFromSuggestions(id, excluded);
    set(s => ({
      shops: s.shops.map(x => (x.id === id ? { ...x, excludeFromSuggestions: excluded } : x)),
    }));
  },

  setShopAisles(id, aisles) {
    const shop = get().shops.find(s => s.id === id);
    if (!shop) return;
    // One state for "sells everything", collapsed here as well as in the db
    // setter, so nothing downstream has to test for both. See Shop.aisles.
    const next = aisles && aisles.length > 0 ? aisles : null;
    dbSetShopAisles(id, next);
    set(s => ({ shops: s.shops.map(x => (x.id === id ? { ...x, aisles: next } : x)) }));
  },

  setShopAisleOrder(id, order) {
    const shop = get().shops.find(s => s.id === id);
    if (!shop) return;
    // Settled against the usual order as it stands now: an arrangement that
    // walks the same as it is no arrangement, and keeping a copy would stop
    // the store following the next change to the usual order.
    const next = order ? shopAisleOrderToSave(order, get().aisleOrder) : null;
    const same =
      next === shop.aisleOrder ||
      (next !== null && shop.aisleOrder !== null &&
        next.length === shop.aisleOrder.length && next.every((a, i) => a === shop.aisleOrder![i]));
    if (same) return;
    dbSetShopAisleOrder(id, next);
    set(s => ({ shops: s.shops.map(x => (x.id === id ? { ...x, aisleOrder: next } : x)) }));
  },

  setShopReceiptStyle(id, style) {
    dbSetShopReceiptStyle(id, style);
    set(s => ({ shops: s.shops.map(sh => (sh.id === id ? { ...sh, receiptStyle: style } : sh)) }));
  },

  rememberAliases(drafts) {
    const worth = aliasDraftsFrom(drafts);
    if (worth.length === 0) return;
    const now = new Date().toISOString();
    const existing = get().storeAliases;
    const written: StoreAlias[] = [];

    dbTransaction(() => {
      for (const draft of worth) {
        const shopId = draft.shopId ?? '';
        const rawKey = aliasKeyFor(draft.rawText);
        const prior = existing.find(a => a.shopId === shopId && a.rawKey === rawKey);
        // The row handed to the db is the one that should exist afterwards; the
        // upsert bumps the count itself, since only SQLite knows whether the
        // pair was already there. Same contract dbSetItemProduct has.
        const row: StoreAlias = {
          id: prior?.id ?? generateId(),
          shopId,
          rawKey,
          itemId: draft.itemId,
          hitCount: prior ? prior.hitCount + 1 : 1,
          createdAt: prior?.createdAt ?? now,
          lastUsedAt: now,
        };
        dbSetStoreAlias(row);
        written.push(row);
      }
    });

    set(s => ({
      storeAliases: [
        ...s.storeAliases.filter(
          a => !written.some(w => w.shopId === a.shopId && w.rawKey === a.rawKey)
        ),
        ...written,
      ],
    }));
  },

  aliasItemFor(shopId, rawText) {
    const itemId = aliasItemIdFor(get().storeAliases, shopId, rawText);
    // Resolve-or-shrug, like every cross-row pointer here. A cascade clears
    // aliases when an item is deleted, so this should not happen — but a reader
    // that leaned on that would turn a stale row into a line that resolves to
    // nothing *and* suppresses the name match that would have found the answer.
    return itemId && get().items.some(i => i.id === itemId) ? itemId : null;
  },

  linkScannedGtins(links) {
    if (links.length === 0) return;
    const { items, itemProducts } = get();
    const claimed: Array<{ productId: string; gtin: string }> = [];
    /**
     * Boxes that are about to be given the nutrition panel their own barcode
     * already fetched. See the loop below for why it is read here rather than
     * carried in on the link.
     */
    const panels: Array<{ productId: string; nutrition: FoodNutrition }> = [];
    const aliasDrafts: AliasDraft[] = [];

    for (const link of links) {
      if (!link.gtin || !items.some(i => i.id === link.itemId)) continue;
      // A deli or by-weight label names one package at one store's prices,
      // not a product: remembered, it would claim every later package
      // printing the same digits elsewhere.
      if (isStoreInternalGtin(link.gtin)) continue;
      // Found by the words the scan resolved to rather than by id, because the
      // caller knows which box it read and `addProduct` knows which one exists
      // — the same find-by-key `ensureProductFor` does one step earlier.
      const productKey = productKeyFor(link.brand, link.variant);
      const product = productKey
        ? itemProducts.find(p => p.itemId === link.itemId && p.productKey === productKey)
        : undefined;
      if (product) {
        claimed.push({ productId: product.id, gtin: link.gtin });
        /**
         * The label panel the lookup already fetched for this exact code, read
         * out of the barcode cache rather than threaded down from the scan
         * sheet.
         *
         * **This is the one point both scan paths pass through**, which is the
         * whole reason it is here: a row matched to an existing item gets its
         * box from `addProduct` and a minted row gets one from `addByName`, so
         * carrying a panel down either would mean adding a field to
         * `ScannedItem`, `ScanProductDraft` and `ReceiptAddDraft` alike and
         * writing it in two screens. The cache is keyed by the same barcode the
         * link carries and was written moments ago by the lookup that produced
         * this row, so reading it back here is the same fact by a shorter route.
         *
         * **Only ever fills a box that hasn't got one.** A panel already on the
         * row may be a figure the user typed, and a rescan silently overwriting
         * a person's own correction with a crowd-sourced one is the wrong way
         * round — see `FoodNutrition.source` on why those two are not
         * interchangeable. A code the cache has never seen leaves it null,
         * which is unknown rather than empty.
         */
        if (!product.nutrition) {
          const cached = dbGetGtinLookup(link.gtin)?.nutrition;
          if (cached) panels.push({ productId: product.id, nutrition: cached });
        }
      }
      // Written whether or not a box was found. The two are different facts and
      // the item-level one is the durable half: deleting a box should send the
      // barcode back to naming its row, not to naming nothing.
      aliasDrafts.push({ shopId: null, rawText: gtinAliasText(link.gtin), itemId: link.itemId });
    }

    if (claimed.length > 0) {
      dbTransaction(() => {
        for (const { productId, gtin } of claimed) dbSetProductGtin(productId, gtin);
        // After the barcode claims, and off the in-memory row rather than the
        // one just written: `dbSetProductGtin` touches only the gtin column, so
        // the rest of this row is unchanged and the upsert can carry it.
        for (const { productId, nutrition } of panels) {
          const product = itemProducts.find(p => p.id === productId);
          if (product) dbSetItemProduct({ ...product, nutrition });
        }
      });
      set(s => ({
        itemProducts: s.itemProducts.map(p => {
          const panel = panels.find(n => n.productId === p.id);
          const withPanel = panel ? { ...p, nutrition: panel.nutrition } : p;
          const claim = claimed.find(c => c.productId === p.id);
          if (claim) return { ...withPanel, gtin: claim.gtin };
          // Mirrors the release half of the write: a box that held one of these
          // barcodes has just lost it, and leaving the old value in memory
          // would have two rows claiming one code until the next reload.
          return withPanel.gtin && claimed.some(c => c.gtin === withPanel.gtin)
            ? { ...withPanel, gtin: null }
            : withPanel;
        }),
      }));
    }
    // Through the ordinary alias path, so the hit count, the stamps and the
    // one-write-per-phrase rule are the same ones a receipt gets.
    get().rememberAliases(aliasDrafts);
  },

  gtinItemFor(gtin) {
    if (!gtin) return null;
    // Box first: it is the more specific claim, and the only one that can also
    // say which brand and variant. The alias is what answers for a row that
    // never had a box worth naming.
    const product = productForGtin(get().itemProducts, gtin);
    if (product && get().items.some(i => i.id === product.itemId)) return product.itemId;
    return get().aliasItemFor(null, gtinAliasText(gtin));
  },

  gtinProductFor(gtin) {
    const product = productForGtin(get().itemProducts, gtin);
    // Resolve-or-shrug, same as preferredProductOf: a box whose item has gone
    // reads as no answer rather than as a pointer into nothing.
    return product && get().items.some(i => i.id === product.itemId) ? product : null;
  },

  linkItemShop(itemId, shopId) {
    get().linkItemShopMany([itemId], shopId);
  },

  linkItemShopMany(itemIds, shopId) {
    const { items, shops, itemShops } = get();
    if (!shops.some(s => s.id === shopId)) return;

    const links: ItemShopLink[] = [];
    for (const itemId of itemIds) {
      const item = items.find(i => i.id === itemId);
      if (!item) continue;
      const existing = itemShops.find(l => l.itemId === itemId && l.shopId === shopId);
      if (links.some(l => l.itemId === itemId)) continue;
      // An existing positive link already says this (null); a negative one is
      // corrected, keeping its purchases. See `shopLinkRow`.
      const link = shopLinkRow(existing, itemId, shopId);
      if (!link) continue;
      dbSetItemShopLink(link);
      links.push(link);
    }
    if (links.length === 0) return;

    // A link correcting a negative one is a replacement, not an addition — the
    // db upserted it, so appending blind would leave two rows in memory for a
    // pair the table can only hold one of.
    const written = new Map(links.map(l => [`${l.itemId}|${l.shopId}`, l]));
    set(s => ({
      itemShops: [
        ...s.itemShops.map(l => written.get(`${l.itemId}|${l.shopId}`) ?? l),
        ...links.filter(
          l => !s.itemShops.some(x => x.itemId === l.itemId && x.shopId === l.shopId)
        ),
      ],
    }));
  },

  unlinkItemShop(itemId, shopId) {
    dbDeleteItemShopLink(itemId, shopId);
    set(s => ({
      itemShops: s.itemShops.filter(l => !(l.itemId === itemId && l.shopId === shopId)),
    }));
  },

  linkItemSub(itemId, subItemId, opts = {}) {
    // An item is not a substitute for itself, and the picker can't be trusted
    // to have excluded it — the sheet is opened from a row and the catalog
    // search is over every row there is.
    if (itemId === subItemId) return;
    const { items, itemSubs } = get();
    const item = items.find(i => i.id === itemId);
    const sub = items.find(i => i.id === subItemId);
    if (!item || !sub) return;

    // The ratio, reverse row and standing rules are `subLinkRows`'.
    const rows = subLinkRows(itemId, subItemId, itemSubs, opts, new Date().toISOString());
    if (!rows) return;
    const { written, cleared } = rows;
    for (const link of written) dbSetItemSubLink(link);
    for (const link of cleared) dbSetItemSubLink(link);

    const key = (l: { itemId: string; subItemId: string }) => `${l.itemId}|${l.subItemId}`;
    const byKey = new Map([...cleared, ...written].map(l => [key(l), l]));
    set(s => ({
      itemSubs: [
        ...s.itemSubs.map(l => byKey.get(key(l)) ?? l),
        ...written.filter(l => !s.itemSubs.some(x => key(x) === key(l))),
      ],
    }));
  },

  ensureCatalogItem(raw, opts) {
    // Parsed like every other typed name, so "2 lb margarine" keys on
    // "margarine" rather than minting a row no purchase can ever match. The
    // quantity is dropped: this is a name being named, not an amount to buy.
    const { name } = parseGroceryInput(raw);
    const trimmed = name.trim();
    if (!trimmed) return null;
    // Same fallback addByName and addToPantry make for a name that normalises
    // away ("???"): the key has to stay unique or the second such row collides
    // on the index.
    const key = itemNameKey(trimmed);
    // Plural-tolerant, like addByName: naming "serrano pepper" so a standing
    // fact can hang off it means the Serrano peppers row you already have.
    const existing = catalogItemForKey(key, get().items);
    if (existing) return existing;

    const nowIso = new Date().toISOString();
    const item = newItemRow({
      name: trimmed,
      nameKey: key,
      aisle: placeAisle(get().aisleOverrides[key] ?? aisleForName(trimmed), get().aisleOrder),
      onList: false,
      sortOrder: nextSortOrder(get().items),
      createdAt: nowIso,
      nameFromScan: opts?.nameFromScan === true,
    });
    dbInsertGroceryItem(item);
    set(s => ({ items: [...s.items, item] }));
    if (item.aisle === OTHER_AISLE) scheduleAutoAisleClassification(item.id, item.name);
    return item;
  },

  unlinkItemSub(itemId, subItemId) {
    // One direction only. "Margarine instead of butter" going away is not the
    // user withdrawing "butter instead of margarine" — they're two claims, and
    // the reverse one is shown on its own item's sheet where it can be taken
    // back in its own right.
    dbDeleteItemSubLink(itemId, subItemId);
    set(s => ({
      itemSubs: s.itemSubs.filter(l => !(l.itemId === itemId && l.subItemId === subItemId)),
    }));
  },

  setItemSubStanding(itemId, subItemId, standing) {
    const { itemSubs } = get();
    const link = itemSubs.find(l => l.itemId === itemId && l.subItemId === subItemId);
    if (!link || link.standing === standing) return;
    const next: ItemSubLink = { ...link, standing, ...(standing ? { either: false } : {}) };
    dbSetItemSubLink(next);
    // An "always" answer ends any "either one" this item was half of: they are
    // different answers to the same question (`ItemSubLink.either`).
    const cleared = standing
      ? [
          ...clearOtherStandingLinks(itemSubs, itemId, subItemId),
          ...itemSubs
            .filter(l => l.either && (l.itemId === itemId || l.subItemId === itemId))
            .map(l => ({ ...l, either: false })),
        ]
      : [];
    for (const other of cleared) dbSetItemSubLink(other);

    const key = (l: { itemId: string; subItemId: string }) => `${l.itemId}|${l.subItemId}`;
    const byKey = new Map([next, ...cleared].map(l => [key(l), l]));
    set(s => ({ itemSubs: s.itemSubs.map(l => byKey.get(key(l)) ?? l) }));
  },

  setItemSubEither(itemId, subItemId, either) {
    const { itemSubs } = get();
    const link = itemSubs.find(l => l.itemId === itemId && l.subItemId === subItemId);
    if (!link) return;
    if (either) {
      get().linkItemSub(itemId, subItemId, {
        note: link.note,
        ratioFrom: link.ratioFrom,
        ratioTo: link.ratioTo,
        either: true,
      });
      return;
    }
    // Both rows go together: a pair half on would be a rule on one side only.
    const key = (l: { itemId: string; subItemId: string }) => `${l.itemId}|${l.subItemId}`;
    const off = itemSubs
      .filter(l => l.either && ((l.itemId === itemId && l.subItemId === subItemId)
        || (l.itemId === subItemId && l.subItemId === itemId)))
      .map(l => ({ ...l, either: false }));
    if (off.length === 0) return;
    for (const l of off) dbSetItemSubLink(l);
    const byKey = new Map(off.map(l => [key(l), l]));
    set(s => ({ itemSubs: s.itemSubs.map(l => byKey.get(key(l)) ?? l) }));
  },

  setItemSubNote(itemId, subItemId, note) {
    const link = get().itemSubs.find(l => l.itemId === itemId && l.subItemId === subItemId);
    if (!link) return;
    const next: ItemSubLink = { ...link, note: note.trim() || null };
    dbSetItemSubLink(next);
    set(s => ({
      itemSubs: s.itemSubs.map(l =>
        l.itemId === itemId && l.subItemId === subItemId ? next : l
      ),
    }));
  },

  swapForSubstitute(itemId, subItemId) {
    const item = get().items.find(i => i.id === itemId);
    const sub = get().items.find(i => i.id === subItemId);
    // A swap happens inside one trolley: it's offered at the shelf, on the list
    // being shopped, and it's that trolley the substitute takes a place in.
    const listId = get().activeListId;
    const swappedEntry = item ? entryFor(get().listEntries, item.id, listId) : null;
    if (!item || !sub || !swappedEntry) return;

    // Snapshots taken before anything is written, so undo restores the rows
    // themselves rather than reconstructing what they probably were — the
    // same discipline resolveChoice uses for a destructive resolution.
    const before = [{ ...item }, { ...sub }];
    const beforeEntries = get().listEntries.filter(
      e => e.listId === listId && (e.itemId === item.id || e.itemId === sub.id)
    );

    // A substitute already on this list (margarine for another recipe, maybe
    // already in the cart) keeps its own entry, its checked state and its own
    // quantity: the swap only takes the original off. Overwriting it would
    // un-tick something already in the cart and replace "1 tub" with the
    // converted amount of the row it stands in for.
    const subEntry = entryFor(get().listEntries, sub.id, listId);

    const link = get().itemSubs.find(l => l.itemId === itemId && l.subItemId === subItemId);
    let quantity = item.quantity;
    if (item.quantity && link?.ratioFrom && link?.ratioTo) {
      const converted = substituteQuantity(item.quantity, link.ratioFrom, link.ratioTo);
      if (converted.converted) quantity = converted.text;
    }

    // The recipe the original was on the list for travels with it. Amounts in
    // a per-recipe ledger are converted the same way the row's own is.
    const convertAmount = (q: string | null): string | null => {
      if (q && link?.ratioFrom && link?.ratioTo) {
        const c = substituteQuantity(q, link.ratioFrom, link.ratioTo);
        if (c.converted) return c.text;
      }
      return q;
    };
    const originalSources = item.quantityFromRecipe
      ? currentSourcesOf(item).map(s => ({ ...s, quantity: convertAmount(s.quantity) }))
      : [];

    // Already on this list: the substitute is wanted by its own recipe and now
    // by the original's too, which is exactly a second recipe wanting a row,
    // so it merges the same way (quantity added, single credit becomes a
    // ledger). Not on this list: it takes over the original's credit outright,
    // and a stale one left from an earlier shop must not survive, or the row
    // reads as being for a recipe it was never added for.
    const originalHasRecipe = !!item.sourceRecipeTitle || originalSources.length > 0;
    const updatedSub: GroceryItem = subEntry
      ? (!originalHasRecipe ? null : mergeOnListRecipeNeed(sub, {
          name: sub.name,
          quantity,
          aisle: null,
          sourceRecipeId: item.sourceRecipeId,
          sourceRecipeTitle: item.sourceRecipeTitle,
          recipeSources: originalSources.length >= 2 ? originalSources : undefined,
        })) ?? sub
      : {
          ...sub,
          quantity: quantity ?? sub.quantity,
          quantityFromRecipe: quantity ? item.quantityFromRecipe : sub.quantityFromRecipe,
          sourceRecipeId: item.sourceRecipeId,
          sourceRecipeTitle: item.sourceRecipeTitle,
          recipeSources: originalSources.length >= 2 ? originalSources : undefined,
          lastAddedAt: new Date().toISOString(),
        };
    if (updatedSub !== sub) dbUpdateGroceryItem(updatedSub);

    // The row being swapped out just comes off the list — it used to be deleted
    // when provisional, which is the case this refactor is most obviously about:
    // the item you swapped away from is the one that carries the substitute link
    // saying what to swap it *for*. A recipe-owned quantity's claim ends with
    // the row it was on, same as finishing does.
    const updatedItem: GroceryItem = {
      ...item,
      quantity: item.quantityFromRecipe ? null : item.quantity,
      quantityFromRecipe: false,
      sourceRecipeId: null,
      sourceRecipeTitle: null,
    };
    dbUpdateGroceryItem(updatedItem);

    const patched = new Map<string, GroceryItem>([
      [updatedSub.id, updatedSub],
      [updatedItem.id, updatedItem],
    ]);
    set(s => ({
      items: s.items.map(i => patched.get(i.id) ?? i),
      cartHoldIds: s.cartHoldIds.filter(x => x !== item.id && x !== sub.id),
    }));
    // The substitute takes the swapped row's own place in this trolley — its
    // slot in the walk order and, if it was one, its side of the either/or —
    // rather than being appended to the bottom of a list you are walking. The
    // row it stands in for leaves this trolley and no other.
    writeMembership({
      upsert: subEntry
        ? []
        : [{ ...swappedEntry, itemId: sub.id, checked: false, checkedAt: null, addedAt: new Date().toISOString() }],
      remove: [{ itemId: item.id, listId }],
    });

    get().setLastAction({
      label: swapLabel(item.name, sub.name, updatedSub),
      undo: () => {
        writeMembership({
          upsert: beforeEntries,
          remove: beforeEntries.some(e => e.itemId === sub.id)
            ? []
            : [{ itemId: sub.id, listId }],
        });
        for (const row of before) dbUpdateGroceryItem(row);
        const byId = new Map(before.map(i => [i.id, i]));
        set(s => ({
          items: restoredRows(s.items, byId),
          cartHoldIds: s.cartHoldIds.filter(x => x !== item.id && x !== sub.id),
        }));
      },
    });
  },

  markItemsUnavailable(itemIds, shopId) {
    const { items, shops, itemShops } = get();
    if (!shops.some(s => s.id === shopId)) return;

    const markedAt = new Date().toISOString();
    const links: ItemShopLink[] = [];
    for (const itemId of itemIds) {
      const item = items.find(i => i.id === itemId);
      if (!item) continue;
      const existing = itemShops.find(l => l.itemId === itemId && l.shopId === shopId);
      if (existing?.unavailableAt) continue;
      if (links.some(l => l.itemId === itemId)) continue;

      const link: ItemShopLink = {
        itemId,
        shopId,
        // History is history: the store did sell it to you those six times, and
        // the claim being made is about today's shelf.
        purchaseCount: existing?.purchaseCount ?? 0,
        lastPurchasedAt: existing?.lastPurchasedAt ?? null,
        unavailableAt: markedAt,
        unavailableProductIds: existing?.unavailableProductIds ?? {},
        // Same carry again. "They don't stock it" supersedes the per-product
        // claims at read time (isUnavailable is checked first), so there's no
        // need to erase them — and they come back intact if the negative is
        // undone.
        productId: existing?.productId ?? null,
        // Same carry as linkItemShopMany, and the same reasoning as the count
        // above: what it cost when they did stock it is history, and the claim
        // is about today's shelf. Every price read drops a negative link
        // anyway, so this is kept for when the claim is taken back.
        lastPriceMinor: existing?.lastPriceMinor ?? null,
        lastPricedAt: existing?.lastPricedAt ?? null,
        lastPriceQuantity: existing?.lastPriceQuantity ?? null,
        // An availability claim is not a purchase, so it records no
        // observation — it just doesn't throw away the ones already there.
        priceHistory: existing?.priceHistory ?? [],
      };
      dbSetItemShopLink(link);
      links.push(link);
    }
    if (links.length === 0) return;

    const written = new Map(links.map(l => [`${l.itemId}|${l.shopId}`, l]));
    set(s => ({
      itemShops: [
        ...s.itemShops.map(l => written.get(`${l.itemId}|${l.shopId}`) ?? l),
        ...links.filter(
          l => !s.itemShops.some(x => x.itemId === l.itemId && x.shopId === l.shopId)
        ),
      ],
    }));
  },

  clearItemUnavailable(itemId, shopId) {
    const existing = get().itemShops.find(l => l.itemId === itemId && l.shopId === shopId);
    if (!existing?.unavailableAt) return;

    // Nothing but the claim on this row, so taking the claim away leaves
    // nothing — and a bare row would read as the opposite assertion.
    if (existing.purchaseCount === 0) {
      get().unlinkItemShop(itemId, shopId);
      return;
    }

    const link: ItemShopLink = { ...existing, unavailableAt: null };
    dbSetItemShopLink(link);
    set(s => ({
      itemShops: s.itemShops.map(l =>
        l.itemId === itemId && l.shopId === shopId ? link : l
      ),
    }));
  },

  setProductUnavailable(itemId, shopId, unavailable) {
    const item = get().items.find(i => i.id === itemId);
    if (!item) return;
    if (!get().shops.some(s => s.id === shopId)) return;
    // The claim is about a specific box, and the box in question is the one
    // the row is asking for. With no preference there is nothing to be missing
    // — "they haven't got the one I want" needs a one you want.
    const productId = item.preferredProductId;
    if (!productId) return;
    if (!get().itemProducts.some(p => p.id === productId && p.itemId === itemId)) return;
    const existing = get().itemShops.find(l => l.itemId === itemId && l.shopId === shopId);
    const claimed = existing?.unavailableProductIds[productId] !== undefined;
    if (!existing && !unavailable) return;
    if (claimed === unavailable) return;

    const unavailableProductIds = { ...(existing?.unavailableProductIds ?? {}) };
    if (unavailable) unavailableProductIds[productId] = new Date().toISOString();
    else delete unavailableProductIds[productId];

    // Taking the last claim back off a row that was *only* claims leaves a bare
    // purchaseCount-0 link, which asserts "I get this here" — a different and
    // stronger statement than the one being withdrawn. Same call
    // clearItemUnavailable makes about a row that was only the negative.
    if (
      existing
      && !unavailable
      && Object.keys(unavailableProductIds).length === 0
      && existing.purchaseCount === 0
      && !existing.unavailableAt
    ) {
      get().unlinkItemShop(itemId, shopId);
      return;
    }

    const link: ItemShopLink = existing
      ? { ...existing, unavailableProductIds }
      : {
          itemId,
          shopId,
          // History is history, and there is none here — but the claim is about
          // a store that *has* the item, so this is not the item-level
          // negative and purchaseCount 0 is just "no trip has confirmed it".
          purchaseCount: 0,
          lastPurchasedAt: null,
          unavailableAt: null,
          lastPriceMinor: null,
          lastPricedAt: null,
          lastPriceQuantity: null,
          priceHistory: [],
          productId: null,
          unavailableProductIds,
        };
    dbSetItemShopLink(link);
    set(s => ({
      itemShops: existing
        ? s.itemShops.map(l => (l.itemId === itemId && l.shopId === shopId ? link : l))
        : [...s.itemShops, link],
    }));
  },

  setLastShopId(id) {
    dbSetLastShopId(id);
    set({ lastShopId: id });
  },

  startTrip(shopId, requestedBudget) {
    // Resolved against live state for the same reason finishShopping re-resolves
    // its shop: the picker that offered this id may have been open while the
    // store was deleted somewhere else.
    const shop = get().shops.find(s => s.id === shopId);
    if (!shop) return;
    const budgetMinor = requestedBudget !== undefined
      ? requestedBudget
      : get().activeShop() ? get().tripBudgetMinor : null;
    const startedAt = new Date().toISOString();
    dbSetTrip(shopId, startedAt, budgetMinor);
    set({ tripShopId: shopId, tripStartedAt: startedAt, tripBudgetMinor: budgetMinor, tripSkippedIds: [] });
    scheduleTripReminder(shop.name, startedAt);
  },

  endTrip() {
    if (!get().tripShopId && !get().tripStartedAt) return;
    dbSetTrip(null, null, null);
    set({ tripShopId: null, tripStartedAt: null, tripBudgetMinor: null, tripSkippedIds: [] });
    cancelTripReminder();
  },

  skipForTrip(id) {
    set(s => (s.tripSkippedIds.includes(id) ? s : { tripSkippedIds: [...s.tripSkippedIds, id] }));
  },

  unskipForTrip(id) {
    set(s => (s.tripSkippedIds.includes(id) ? { tripSkippedIds: s.tripSkippedIds.filter(x => x !== id) } : s));
  },

  // Guarded on a trip running, because a ceiling with nothing to be a ceiling
  // for would sit in settings until the next shop picked it up by accident.
  setTripBudget(budgetMinor) {
    const { tripShopId, tripStartedAt } = get();
    if (!tripShopId || !tripStartedAt) return;
    dbSetTrip(tripShopId, tripStartedAt, budgetMinor);
    set({ tripBudgetMinor: budgetMinor });
  },

  activeShop(now = new Date()) {
    const { tripShopId, tripStartedAt, shops } = get();
    return resolveActiveTrip(tripShopId, tripStartedAt, shops, now);
  },

  /**
   * Drops a trip that has aged out while the app was open.
   *
   * `initialize` already does this for a cold start, and `activeShop` refuses
   * to resolve a dead trip whenever it's asked — but a screen that derived the
   * banner from `tripShopId` an hour ago is holding a memo whose inputs haven't
   * changed, so nothing re-renders it away. Clearing the fields is what makes
   * the expiry visible rather than merely true, which is why this is wired to
   * the grocery screen gaining focus and to the app returning to the
   * foreground (`useTripLiveActivitySync`). Same reason `checkVacationExpiry`
   * runs on foreground: no timer is running to notice.
   */
  checkTripExpiry() {
    const { tripShopId, tripStartedAt } = get();
    if (!tripShopId) return;
    if (isTripLive(tripStartedAt, new Date())) return;
    get().endTrip();
  },

  itemByNameKey(key) {
    // The plural counts as the same key here too — see groceryPlural.ts. This
    // is the lookup a caller reaches for to ask "is this in the catalog", and
    // it has to answer the same way addByName does or the two disagree about
    // what a name means.
    return catalogItemForKey(key, get().items);
  },

  itemById(id) {
    return get().items.find(i => i.id === id) ?? null;
  },

  rememberedAisleFor(name) {
    const key = groceryNameKey(name);
    return (key && get().aisleOverrides[key]) || null;
  },
})));
