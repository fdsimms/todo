// The shopping list itself, grouped by aisle. One component of ~840 lines, so
// grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   AddGroceryFabWithDropLabel, makeStyles   the FAB and styles
//
// Aisles, shops, the active trip and the kitchen are all in
// docs/arch/groceries.md; this file is the screen over them.
import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  type GestureResponderEvent,
} from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import { ScreenHeader, type ScreenHeaderAction } from '../components/ScreenHeader';
import { PIN_ICON } from '../components/PinIcon';
import { GroceryGroupMenu } from '../components/GroceryGroupMenu';
import type { CardAnchor } from '../components/CardSheet';
import { HubPills } from '../components/HubPills';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings } from '../hooks/useScreenSettings';
import { useStableCallback } from '../hooks/useStableCallback';
import { TipHost } from '../components/TipHost';
import { EmptyState } from '../components/EmptyState';
import { GroceryAddSheet } from '../components/GroceryAddSheet';
import { FabMenu, FAB_SIZE, type FabDragHandlers, type FabMenuItem, useFabBottom } from '../components/Fab';
import {
  FabDropZone,
  FabDropZoneProvider,
  useFabIntentChannel,
  useFabIntentSelector,
  type FabDropZonesHandle,
  type FabIntentChannel,
} from '../components/FabDropZones';
import {
  categoriesByIndex,
  type DragScroller,
  type DropZone,
  type FabDropIntent,
} from '../utils/fabDrop';
import { GroceryRow, SWAP_FLASH_MS } from '../components/GroceryRow';
import { GroceryCatalogSheet } from '../components/GroceryCatalogSheet';
import { SubstituteSheet } from '../components/SubstituteSheet';
import { navigateToTab } from '../navigation/navigationRef';
import { GroceryItemSheet } from '../components/GroceryItemSheet';
import { navigateToFoodSearchSettings } from '../components/NutritionSearchSheet';
import { GroceryAislesSheet } from '../components/GroceryAislesSheet';
import { TidyCatalogSheet } from '../components/TidyCatalogSheet';
import { FinishShoppingSheet } from '../components/FinishShoppingSheet';
import { GroceryListSheet } from '../components/GroceryListSheet';
import { ReceiptImportSheet, type ReceiptAddDraft } from '../components/ReceiptImportSheet';
import { BarcodeScanSheet, type ScanProductDraft } from '../components/BarcodeScanSheet';
import { ScanLookupSheet } from '../components/ScanLookupSheet';
import type { ScannedGtinLink } from '../utils/scanResolve';
import { ShoppingTripSheet } from '../components/ShoppingTripSheet';
import { StartTripPrompt } from '../components/StartTripPrompt';
import { ReminderRemovalsCard } from '../components/ReminderRemovalsCard';
import { featureHidden } from '../utils/simpleMode';
import { ActiveTripBanner } from '../components/ActiveTripBanner';
import {
  describeCartAge,
  describeGroupedUnavailable,
  describeTripMarker,
  resolveActiveTrip,
  staleCart,
  tripMarkerFor,
} from '../utils/activeTrip';
import { InlineAction } from '../components/InlineAction';
import { ListBulkBar } from '../components/ListBulkBar';
import { ReorderableList, type RowScroller } from '../components/ReorderableList';
import { useScrollToTopOnTabPress } from '../hooks/useScrollToTopOnTabPress';
import { useRowSelection } from '../hooks/useRowSelection';
import { PaintSelectionProvider } from '../components/PaintSelection';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import { GroceryAISheet, type GroceryAIMode } from '../components/GroceryAISheet';
import { RecipeSourceSheet } from '../components/RecipeSourceSheet';
import { RecipeToListSheet } from '../components/RecipeToListSheet';
import { useSettingsStore } from '../store/useSettingsStore';
import { useAiRoute } from '../hooks/useOnDeviceAi';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { OTHER_AISLE } from '../utils/groceryAisles';
import { describeListEstimate, estimateListTotal, priceToInput, tripPriceFor } from '../utils/groceryPrice';
import { buildGroceryListShareText, buildGroceryListText } from '../utils/shareText';
import { subscribeCartHoldRelease, useGroceryStore } from '../store/useGroceryStore';
import { useTaskStore } from '../store/useTaskStore';
import { tripTasksToComplete } from '../utils/groceryTripTasks';
import { isTaskVisible } from '../utils/visibilityUtils';
import { describeSupplyStockCaption, suppliesStockedFrom } from '../utils/supply';
import { useRecipeStore } from '../store/useRecipeStore';
import { alternativeCaptions } from '../utils/recipeComponents';
import { buildGrocerySections, buildGroceryRecipeSections } from '../utils/grocerySuggest';
import { buildGroceryStoreSections, linksForItem, shopWalkOrder } from '../utils/groceryShops';
import { resolveGroceryDrop, groceryDragRange, placeNewGroceryItems } from '../utils/groceryReorder';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, iconSize, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { generateId } from '../utils/id';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { groceriesLinkUrl, groceriesUrlShop, isGroceriesUrl } from '../utils/deepLinks';
import type { GroceryItem, ItemProduct, Recipe, Shop } from '../types';
import { describeProduct, preferredProductOf } from '../utils/groceryProduct';
import { entryFor, itemsOnList, listNameFor, isAwayList, HOME_LIST_NAME } from '../utils/groceryLists';
import { shareContent } from '../utils/shareContent';
import { LazySheet } from '../components/LazySheet';
import { SheetFlow } from '../components/SheetFlow';
import { TwoPane } from '../components/TwoPane';
import { useTwoPane } from '../hooks/useTwoPane';
import { BUTTON_LABEL } from '../copy/shared';
import { RotatingChevron } from '../components/RotatingChevron';
import { AnimatedNumber } from '../components/AnimatedNumber';

/** The collapse and scroll key of one store's section in the store lens. */
const storeSectionKey = (shopId: string | null) => `store:${shopId ?? 'none'}`;

/** The one "Not at <store>" group, after the last section; its fold is remembered under this key. */
const NOT_HERE_KEY = 'unavailable';
/** The "Skipped" group under it; session-only, like the trip it belongs to. */
const SKIPPED_KEY = 'skipped';

/**
 * A flat stream of tagged rows rather than a SectionList — the same shape
 * TodayScreen uses for its headers and stacks. It keeps one scroll view, it
 * makes the in-cart collapse a matter of which rows are in the array rather
 * than a second animation system, and it is what lets one drag both reorder an
 * item and move it to another aisle: the row lands where it's dropped and takes
 * the aisle of the nearest header above (see resolveGroceryDrop).
 *
 * `unavailableHeader` is the one group of everything this trip's store doesn't
 * have, after the last section and before the cart. It only ever appears while
 * a trip is running and only when something is missing — see the `rows` memo
 * below.
 *
 * `recipeHeader` is the other lens on the same rows (#1717) — aisle and
 * recipe are mutually exclusive groupings of one list, never both at once, so
 * it's a sibling of `aisle` rather than something layered on top of it. It
 * carries no `category` a dropped add button could seed (see `zoneByKey`):
 * unlike an aisle, "which recipe" isn't something placement can assign, so
 * every FAB drop zone stands down to `rest` while grouped this way, and row
 * drag is disabled for the same reason (see the `drag` prop below).
 *
 * `storeHeader` is the third lens (#2938), and takes both of those rules for
 * the same reason: which store a row is usually bought at is a fact the record
 * holds, not something dropping a row under a heading could assign. Its key is
 * `storeSectionKey`, which is also what a stop's own task link scrolls to.
 *
 * `aisle`, `recipeHeader` and `storeHeader` are collapsible, same mechanism as `cartHeader`
 * below: collapsing one is just not pushing its item rows (and any `unavailableHeader`
 * run under it) into the array, with `count` carrying the total so the header can still
 * say how much it's hiding. Unlike the cart, which is session-only, which groups are
 * folded is remembered in `collapsedGroceryGroups` (`useSettingsStore`), keyed by
 * this row's own `key` — the same `collapsedCategories` reasoning Today's category
 * headers use. The header itself stays a `header` drop zone either way (see
 * `zoneByKey`), so dropping the add button on a collapsed aisle still files into it.
 */
type ListRow =
  | { type: 'aisle'; key: string; aisle: string; count: number }
  | { type: 'recipeHeader'; key: string; label: string; count: number }
  | { type: 'storeHeader'; key: string; label: string; count: number }
  | { type: 'unavailableHeader'; key: string; count: number; shopName: string }
  | { type: 'skippedHeader'; key: string; count: number }
  | { type: 'cartHeader'; key: string; count: number }
  | {
      type: 'item';
      key: string;
      item: GroceryItem;
      inCart: boolean;
      unavailableHere: boolean;
      /** In the "Skipped" group: acknowledged as not at this store for the rest of the trip. */
      skipped?: boolean;
      /**
       * Set when this row sits directly next to its live either/or partner(s)
       * — same `choiceGroup`, nothing between them — so GroceryRow can draw
       * the run as one stitched card instead of two lookalike ones (see the
       * pass that sets this, below). Undefined for every ordinary row, and
       * for a choice pair that isn't adjacent right now (a manual reorder
       * split them, say), which falls back to the plain "or …" caption it
       * always had.
       */
      choicePosition?: 'first' | 'middle' | 'last';
    };

// The add button, naming what a release right now would do.
function AddGroceryFabWithDropLabel({
  channel,
  ...props
}: {
  channel: FabIntentChannel;
} & Omit<React.ComponentProps<typeof FabMenu>, 'dragLabel'>) {
  const label = useFabIntentSelector(channel, intent => {
    if (intent?.kind === 'cancel') return BUTTON_LABEL.cancel;
    if (intent?.kind !== 'insert') return null;
    return intent.category ? `New item in ${intent.category}` : 'New item here';
  });
  return <FabMenu {...props} dragLabel={label} />;
}

export function GroceryScreen() {
  const insets = useSafeAreaInsets();
  // On a window with room for two panes (`twoPaneFor`) the item sheet opens
  // beside the list, drawn in place, instead of as a sheet over it.
  const twoPane = useTwoPane();
  const fabBottom = useFabBottom();
  const tabBarHeight = useBottomTabBarHeight();
  const colors = useColors();
  const pullSearch = usePullToSearch();
  // The list's own settings, from an action at the foot of the list. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Groceries', 'Grocery settings');
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const items = useGroceryStore(useShallow(s => s.items));
  const lists = useGroceryStore(useShallow(s => s.lists));
  const listEntries = useGroceryStore(useShallow(s => s.listEntries));
  const activeListId = useGroceryStore(s => s.activeListId);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const [clockStamp, setClockStamp] = useState(() => Date.now());
  /**
   * The trolley this screen is showing — the rows of the active list, and only
   * those. `items` beside it stays the whole catalog, which is what the sheets
   * this screen opens want (an item sheet, the catalog browser, the add field's
   * autocomplete all reason about every row you have ever bought, whatever list
   * it is or isn't on today).
   *
   * Everything below that means "the list" reads this instead. That split is
   * the one thing to keep right when adding to this screen: a count, a section,
   * a share, an estimate and a bulk action are all about the trolley in front
   * of you, and reading `items` for one of them is how the milk you need at
   * home turns up on the Airbnb list.
   */
  const listRows = useMemo(
    () => itemsOnList(items, listEntries, activeListId),
    [items, listEntries, activeListId]
  );
  const activeListName = useMemo(() => listNameFor(activeListId, lists), [activeListId, lists]);
  // Pins for this trip, and the filter that narrows the list to them. The filter is
  // screen state only: a pin is what's saved, and finishing a shop clears them.
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const pinnedIds = useMemo(
    () => new Set(listEntries.filter(e => e.listId === activeListId && e.pinned).map(e => e.itemId)),
    [listEntries, activeListId]
  );
  const togglePinned = useGroceryStore(s => s.togglePinned);
  const filterOn = pinnedOnly && pinnedIds.size > 0;
  const shownRows = useMemo(
    () => (filterOn ? listRows.filter(i => pinnedIds.has(i.id)) : listRows),
    [filterOn, listRows, pinnedIds]
  );
  const hiddenByPin = listRows.length - shownRows.length;
  /**
   * Whether this is a list you're away from home for. Everything it changes on
   * this screen is about *not recording* the shop — see `GroceryList`. The
   * store enforces that in `finishShopping`; what the screen owes is saying so,
   * and not asking questions whose answers would be thrown away.
   */
  const away = isAwayList(activeListId);
  const aisleOrder = useGroceryStore(useShallow(s => s.aisleOrder));
  const groupBy = useGroceryStore(s => s.groceryGroupBy);
  const setGroceryGroupBy = useGroceryStore(s => s.setGroceryGroupBy);
  const cartHoldIds = useGroceryStore(useShallow(s => s.cartHoldIds));
  const itemSubs = useGroceryStore(useShallow(s => s.itemSubs));
  const itemProducts = useGroceryStore(useShallow(s => s.itemProducts));
  const toggleChecked = useGroceryStore(s => s.toggleChecked);
  const setCheckedMany = useGroceryStore(s => s.setCheckedMany);
  const setAisleMany = useGroceryStore(s => s.setAisleMany);
  const addAisle = useGroceryStore(s => s.addAisle);
  const removeFromListMany = useGroceryStore(s => s.removeFromListMany);
  const finishShopping = useGroceryStore(s => s.finishShopping);
  const addExisting = useGroceryStore(s => s.addExisting);
  const addByName = useGroceryStore(s => s.addByName);
  const addProduct = useGroceryStore(s => s.addProduct);
  const linkScannedGtins = useGroceryStore(s => s.linkScannedGtins);
  const markItemsUnavailable = useGroceryStore(s => s.markItemsUnavailable);
  const linkItemSub = useGroceryStore(s => s.linkItemSub);
  const swapForSubstitute = useGroceryStore(s => s.swapForSubstitute);
  const setItemPrice = useGroceryStore(s => s.setItemPrice);
  const clearItemShopPrice = useGroceryStore(s => s.clearItemShopPrice);
  const clearList = useGroceryStore(s => s.clearList);
  const applyDrop = useGroceryStore(s => s.applyDrop);
  const shops = useGroceryStore(useShallow(s => s.shops));
  const itemShops = useGroceryStore(useShallow(s => s.itemShops));
  const tripShopId = useGroceryStore(s => s.tripShopId);
  const tripStartedAt = useGroceryStore(s => s.tripStartedAt);
  const tripSkippedIds = useGroceryStore(useShallow(s => s.tripSkippedIds));
  const skipForTrip = useGroceryStore(s => s.skipForTrip);
  const unskipForTrip = useGroceryStore(s => s.unskipForTrip);
  const [skippedOpen, setSkippedOpen] = useState(false);
  const startTrip = useGroceryStore(s => s.startTrip);
  const endTrip = useGroceryStore(s => s.endTrip);
  const checkTripExpiry = useGroceryStore(s => s.checkTripExpiry);
  const addTask = useTaskStore(s => s.addTask);

  // Which aisle/recipe groups are folded shut. Set here (as `collapsedCategories`
  // is on Today) rather than read fresh each place: the three call sites below
  // all ask "is this one collapsed", and a plain useState(new Set()) would give
  // each of them a fresh Set identity every render.
  const storedCollapsedGroups = useSettingsStore(useShallow(s => s.collapsedGroceryGroups));
  const setStoredCollapsedGroups = useSettingsStore(s => s.setCollapsedGroceryGroups);
  const collapsedGroups = useMemo(() => new Set(storedCollapsedGroups), [storedCollapsedGroups]);
  const toggleGroupCollapsed = useCallback(
    (key: string) => {
      haptics.tap();
      animateLayout();
      const next = new Set(storedCollapsedGroups);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      setStoredCollapsedGroups([...next]);
    },
    [storedCollapsedGroups, setStoredCollapsedGroups]
  );

  // ==== local state (the sheets this screen opens, selection, editing) ====
  const [cartOpen, setCartOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [aislesOpen, setAislesOpen] = useState(false);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [groupMenuAnchor, setGroupMenuAnchor] = useState<CardAnchor | null>(null);
  const [tidyOpen, setTidyOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [listSheetOpen, setListSheetOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  /**
   * Which of the two ways in raised the receipt sheet, and so where it has to
   * render.
   *
   * Opened from the finish sheet it sits *over* one that stays visible, and a
   * Modal beside another presented from the same view controller is refused by
   * iOS with nothing shown — so that one has to be a child of the finish
   * sheet's own Modal (its `overlays`). Opened from the list there is no
   * finish sheet up to be a child of, and a hidden Modal's children are
   * unmounted, so that one has to render at screen level.
   *
   * Held past the close (`useSheetSubject`) rather than cleared with
   * `receiptOpen`: moving the sheet between the two slots is an unmount, and
   * unmounting one while it is still on screen is the other half of this same
   * bug. It stays where it was opened until the next opening moves it.
   */
  const [receiptHost, setReceiptHost] = useState<'list' | 'finish' | null>(null);
  const shownReceiptHost = useSheetSubject(receiptHost);
  const openReceipt = (host: 'list' | 'finish') => {
    setReceiptHost(host);
    setReceiptOpen(true);
  };
  const [scanOpen, setScanOpen] = useState(false);
  // Look up a barcode: reads a product, writes nothing to the list or the trip.
  const [lookupOpen, setLookupOpen] = useState(false);
  // The scan sheet's per-row freezer toggle, held here rather than written
  // immediately: a scan only checks an item onto the list, and the item isn't
  // bought yet — see finishShopping's own doc comment on frozenIds. It seeds
  // the finish sheet's own freezer toggle, whose answer is what the trip
  // writes (#2925), and is cleared when the trip finishes; cleared without
  // applying if the trip is abandoned instead.
  const [scanFrozenIds, setScanFrozenIds] = useState<ReadonlySet<string>>(new Set());
  // What a scanned receipt read, held between the two sheets. Undefined rather
  // than null when there's no receipt in play: the finish sheet tells the two
  // apart, since a receipt naming no store is a real answer and not an absent
  // one. A barcode session seeds prices only (the shelf labels it read), so it
  // leaves `shopId` and `purchasedAt` undefined and the finish sheet defaults
  // both exactly as it does for a hand-finished trip.
  const [receiptSeed, setReceiptSeed] = useState<
    {
      shopId?: string | null;
      priceText: Record<string, string>;
      purchasedAt?: string;
      /**
       * Distinguishes one reading from the next, for the finish sheet's sake —
       * see its `seedStamp` prop. A receipt read while that sheet is open has
       * no opening to arrive on, and two receipts can name the same store and
       * the same prices.
       */
      stamp: string;
      /**
       * The amount each receipt price was for ("3.5 lb"), by item. Used at
       * finish only while the row's price is still the one the receipt read:
       * a price typed over it is the person's, about what the list says.
       */
      quantityById?: Record<string, string>;
    } | null
  >(null);
  const [tripOpen, setTripOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // The item whose substitutes are being looked at, from the row's swap glyph.
  const [substitutesForId, setSubstitutesForId] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<GroceryAIMode | null>(null);
  const [recipeSourceOpen, setRecipeSourceOpen] = useState(false);
  const [recipeToAdd, setRecipeToAdd] = useState<Recipe | null>(null);
  const [bulkBarHeight, setBulkBarHeight] = useState(0);

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // sourceRecipeId is a snapshot pointer and doesn't cascade, so a row can
  // outlive the recipe that put it there. The set is what decides whether the
  // item sheet's recipe link is tappable — see GroceryItemSheet.recipeExists.
  const recipeIds = useMemo(() => new Set(recipes.map(r => r.id)), [recipes]);
  // "or pears", per row. Only what's still on the list counts as a live option
  // — an off-list catalog row that once shared the group is history — and
  // alternativeCaptions drops a group that's down to one, so a resolved pair
  // stops captioning itself with no extra bookkeeping. Shared with the recipe
  // screen's either/or ingredients: it's the same rule, and writing it twice is
  // how the two would drift.
  const alternativeCaptionById = useMemo(
    () => alternativeCaptions(listRows.filter(i => i.choiceGroup)),
    [listRows]
  );
  // "For “Change the water filter”", per row — which task's supply keeps this
  // one stocked. Only the screen can reach the task list, the same reason the
  // either/or captions and the store markers are computed here rather than in
  // the row.
  //
  // Built for the rows *on the list*, since that's where the question ("why is
  // this here?") is asked; an off-list catalog row is being browsed, not
  // explained. Selecting only the supply-carrying tasks keeps this off Today's
  // write path — the list of tasks changes constantly and almost none of them
  // have a supply.
  const supplyTasks = useTaskStore(
    useShallow(s => s.tasks.filter(t => t.supplyGroceryItemId !== null))
  );
  const stockedForById = useMemo(() => {
    const out = new Map<string, string>();
    for (const item of listRows) {
      const caption = describeSupplyStockCaption(suppliesStockedFrom(item.id, supplyTasks));
      if (caption) out.set(item.id, caption);
    }
    return out;
  }, [listRows, supplyTasks]);
  const openRecipe = useCallback(
    (recipeId: string) => {
      haptics.tap();
      navigation.navigate('RecipeDetail', { recipeId });
    },
    [navigation]
  );

  const {
    selectionMode,
    selectedIds,
    enterSelectionMode,
    toggleSelection,
    exitSelection,
    selectAll,
    deselectAll,
    painting,
    paintProps,
  } = useRowSelection();

  // Every AI affordance is gated on its route, so a user who can't run it
  // never sees an entry point — the offline lexicon carries the feature on
  // its own.
  //
  // Aisle sorting can be answered by the on-device language model, and
  // receipt scanning can be *read* by Vision even though naming what was read
  // still wants a key. Recipe import has no on-device engine, so its route is
  // the key plus its own switch in Settings: it used to read the bare key, and
  // a key holder who turned Recipe import off was still offered a sheet that
  // could only say so.
  const recipeImportRoute = useAiRoute('recipeExtraction');
  const canImportRecipe = recipeImportRoute !== 'unavailable';
  const aisleSortRoute = useAiRoute('groceryAisles');
  const receiptRoute = useAiRoute('receiptImport');
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const currencySymbol = useSettingsStore(s => s.currencySymbol);
  const unitSystem = useSettingsStore(s => s.unitSystem);

  // ==== the list: items grouped into sections (aisle, recipe or store) ====
  // The store you're standing in, if you've said. Everything the trip changes
  // on this screen hangs off this one value being non-null.
  const activeTripShop = useMemo(
    () => resolveActiveTrip(tripShopId, tripStartedAt, shops, new Date()),
    [tripShopId, tripStartedAt, shops]
  );

  // The store lens reads the record of where you shop, and every store on
  // record is one near home: on an away list its sections would name the
  // wrong buildings, the reason StartTripPrompt offers no stores there either.
  // So an away list stays grouped by aisle whatever is picked, and the
  // picker's hint says so. The setting itself is left alone.
  const lens = groupBy === 'store' && away ? 'aisle' : groupBy;
  const activeTripShopId = activeTripShop?.id ?? null;
  // The walk the aisle lens follows: the store you're standing in, where it
  // has an order of its own, else the usual one (#2938). Only a trip
  // resolveActiveTrip still honors, so an abandoned one can't keep the list in
  // another store's order. The store lens works its walks out per section.
  const walkOrder = useMemo(
    () => shopWalkOrder(activeTripShop?.aisleOrder ?? null, aisleOrder),
    [activeTripShop, aisleOrder]
  );
  const groupRows = useCallback((rowsToGroup: readonly GroceryItem[]) => {
    if (lens === 'recipe') {
      const r = buildGroceryRecipeSections(rowsToGroup, cartHoldIds);
      return { kind: 'recipe' as const, sections: r.sections, inCart: r.inCart };
    }
    if (lens === 'store') {
      // The running trip's store leads, and only a trip resolveActiveTrip
      // still honors: an aged-out one mustn't keep reordering the list.
      const r = buildGroceryStoreSections(rowsToGroup, itemShops, shops, aisleOrder, cartHoldIds, activeTripShopId);
      return { kind: 'store' as const, sections: r.sections, inCart: r.inCart };
    }
    const r = buildGrocerySections(rowsToGroup, walkOrder, cartHoldIds);
    return { kind: 'aisle' as const, sections: r.sections, inCart: r.inCart };
  }, [aisleOrder, walkOrder, cartHoldIds, lens, itemShops, shops, activeTripShopId]);
  const grouped = useMemo(() => groupRows(shownRows), [groupRows, shownRows]);
  const { inCart } = grouped;
  // The same walk over every row, for finishing the trip: the pin filter is a
  // way of looking at the list, and a trip finished through it still buys what
  // was checked and leaves behind what wasn't.
  const groupedWhole = useMemo(
    () => (filterOn ? groupRows(listRows) : grouped),
    [filterOn, groupRows, listRows, grouped]
  );
  const remaining = useMemo(() => listRows.filter(i => !i.checked).length, [listRows]);

  // A store flagged "don't suggest" (Amazon: "it has everything") stays out of
  // every trip-starting surface — the header action and StartTripPrompt below.
  // It's still fully linkable by hand elsewhere, just never the thing either
  // of these offer.
  const suggestableShops = useMemo(
    () => shops.filter(shop => !shop.excludeFromSuggestions),
    [shops]
  );
  // A trip can outlive the moment it was last rendered, and the memo above
  // can't notice on its own — its inputs haven't changed. Clearing the store
  // fields is what makes an expired trip disappear rather than merely stop
  // resolving. Focus rather than mount: this screen stays mounted behind a tab.
  // ==== effects ====
  useFocusEffect(
    useCallback(() => {
      checkTripExpiry();
      // Whether the cart has gone quiet depends on the clock, which no memo's
      // inputs would notice moving: re-read it whenever the screen is returned to.
      setClockStamp(Date.now());
    }, [checkTripExpiry])
  );

  // Computed here rather than in the row for the reason `alternatives` is:
  // only the screen has the links, and a row that subscribed to them would
  // re-render every one of them on any purchase. Empty whenever no trip is
  // running, so the rows go back to exactly what they rendered before.
  //
  // `substituteId` rides alongside the caption only on an `unavailable`
  // marker with a substitute on record — that's the tap-to-swap target
  // (#1567), and its absence is what keeps every other marker's caption
  // inert. `unavailable` is what the `rows` memo below reads to route a row
  // into its aisle's own "Not here" group instead of leaving it in place —
  // and once it's there, the caption switches to `describeGroupedUnavailable`
  // rather than `describeTripMarker`: the group's header already says "not
  // here" once for every row beneath it, so restating it per row would be
  // exactly the over-stuffed caption #1567 was shortened to avoid.
  // The preferred product per row, resolved once for the whole list rather
  // than in each row. Same call `storeMarkers` above makes: `GroceryRow` is
  // memoised, so handing every row the products array would re-render all of
  // them whenever any one item's products changed.
  const productsById = useMemo(() => new Map(itemProducts.map(p => [p.id, p])), [itemProducts]);
  const preferredProductById = useMemo(() => {
    const out = new Map<string, ItemProduct>();
    for (const item of items) {
      if (!item.preferredProductId) continue;
      // The one product the item names, handed to the same rule: found by id
      // here, where the rule would search every product for it, for every
      // item, each time the catalog changed (a check-off at home is one).
      const named = productsById.get(item.preferredProductId);
      const product = named ? preferredProductOf(item, [named]) : null;
      if (product) out.set(item.id, product);
    }
    return out;
  }, [items, productsById]);

  // Grouped by store, the store each row sits under. Only read to keep a row's
  // "Usually Costco" off it while it sits under a "Costco" heading, where the
  // caption would restate the heading word for word.
  const sectionShopByItem = useMemo(() => {
    const out = new Map<string, string>();
    if (grouped.kind !== 'store') return out;
    for (const section of grouped.sections) {
      if (!section.shopId) continue;
      for (const item of section.data) out.set(item.id, section.shopId);
    }
    return out;
  }, [grouped]);

  const storeMarkers = useMemo(() => {
    const out = new Map<string, { text: string; substituteId?: string; unavailable: boolean }>();
    if (!activeTripShop) return out;
    for (const item of listRows) {
      // The whole catalog is still what a substitute is looked up in — only the
      // rows being marked up are the list's.
      const marker = tripMarkerFor(item, itemShops, shops, activeTripShop, itemSubs, items, itemProducts, linksForItem(itemShops, item.id));
      if (!marker) continue;
      // The store lens's heading already says it. `only` stays, since "Only at
      // CVS" says something a "CVS" heading doesn't: that no other store on
      // record has it. The negatives are about the store you're in, not the
      // heading, so they're never dropped.
      if (marker.kind === 'usually' && sectionShopByItem.get(item.id) === marker.shop.id) continue;
      // Both of the user's negatives route a row into the section's "Not here"
      // group, because to somebody holding the list they say the same thing:
      // this isn't coming home from here. Which of them it was — a stamped
      // claim about this item, or a range given to the store — is a fact about
      // where the claim came from, and not one the reader needs at a shelf.
      const unavailable = marker.kind === 'unavailable' || marker.kind === 'outOfRange';
      out.set(item.id, {
        text: unavailable
          ? describeGroupedUnavailable(marker, item.aisle === OTHER_AISLE ? undefined : item.aisle)
          : describeTripMarker(marker),
        substituteId: marker.substitute?.id,
        unavailable,
      });
    }
    return out;
  }, [activeTripShop, listRows, items, itemShops, shops, itemSubs, itemProducts, sectionShopByItem]);

  // What each checked row costs at the trip's own store, and whether that
  // number was actually typed during *this* trip — see GroceryRow's
  // tripPriceMinor/tripPriceRecorded doc comments for why the row needs both
  // rather than just the price. Runs over every row while a trip is live —
  // not just checked ones — so the price CTA is reachable before an item
  // disappears into the collapsed "in cart" section, not just after.
  const tripPriceById = useMemo(() => {
    const out = new Map<string, { minor: number | null; recorded: boolean }>();
    if (!activeTripShop || !tripStartedAt) return out;
    for (const item of listRows) {
      // The trip store's own price, or one typed this trip, and never another
      // store's: see tripPriceFor (#2936).
      out.set(item.id, tripPriceFor(item, activeTripShop.id, linksForItem(itemShops, item.id), tripStartedAt));
    }
    return out;
  }, [activeTripShop, tripStartedAt, listRows, itemShops]);

  // Resolves to setItemPrice/clearItemShopPrice against the trip's own store
  // — the row itself only knows the item id and a number, not which of the
  // two writes that implies or which shop it's for.
  const handleSetTripPrice = useCallback(
    (id: string, minor: number | null) => {
      if (!activeTripShop) return;
      if (minor === null) clearItemShopPrice(id, activeTripShop.id);
      else setItemPrice(id, minor, activeTripShop.id);
    },
    [activeTripShop, setItemPrice, clearItemShopPrice]
  );

  const checkedCount = useMemo(() => listRows.filter(i => i.checked).length, [listRows]);

  // A cart left over from an earlier shop. Not while a trip is running, which
  // already says where you are, and never an inference about the store.
  const stale = useMemo(() => {
    if (activeTripShop) return null;
    const found = staleCart(listEntries, activeListId, new Date(clockStamp));
    return found
      ? { count: found.count, ageLabel: describeCartAge(found.since, new Date(clockStamp), dayResetTime) }
      : null;
  }, [activeTripShop, listEntries, activeListId, clockStamp, dayResetTime]);

  // Unchecks the whole cart, one undo for all of it. The undo re-checks them,
  // which stamps the cart as just checked: it is back in the cart, not back in time.
  const handlePutBackCart = useCallback(() => {
    const ids = listRows.filter(i => i.checked).map(i => i.id);
    if (ids.length === 0) return;
    const store = useGroceryStore.getState();
    store.setCheckedMany(ids, false);
    store.setLastAction({
      label: `${ids.length} ${ids.length === 1 ? 'item' : 'items'} put back on the list`,
      undo: () => useGroceryStore.getState().setCheckedMany(ids, true),
    });
  }, [listRows]);

  /**
   * "Finish the shop" asked for from somewhere that hasn't got the sheet — the
   * trip Live Activity's Finish button (`dundundun://groceries?finish=1`) and
   * the trip banner on Recipes/Meal plan/Pantry, both of which route through
   * `resetToGroceries(true)`.
   *
   * Stamped-param handoff, the same one MealPlanScreen's `focusStamp` uses:
   * compared against the last value handled, so asking twice in a row still
   * fires twice. Gated on the cart having something in it, which is the same
   * thing both cards above the list say by only growing a Finish button once
   * there's a tick — a request that arrives with an empty cart lands on the
   * list and stops there, because there is nothing for the sheet to finish.
   * The stamp is marked handled either way: a request that found nothing to do
   * is answered, not left pending against the next tick.
   */
  const openFinishStamp: number | undefined = route.params?.openFinish;
  const [handledFinishStamp, setHandledFinishStamp] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (openFinishStamp === undefined || openFinishStamp === handledFinishStamp) return;
    setHandledFinishStamp(openFinishStamp);
    if (checkedCount > 0) setFinishOpen(true);
  }, [openFinishStamp, handledFinishStamp, checkedCount]);
  // Empty for nothing left to buy, which is what the header action's disabled
  // state gates on — see buildGroceryListShareText. Sent the way the rows read:
  // the amount in this screen's units, the preferred product's caption and the
  // note, under the list's own name when it isn't the home one.
  //
  // Built when Share or Copy is pressed, not kept: as memos on the rows, both
  // texts were written out again on every item checked off, for two buttons
  // nobody was pressing. Whether there is anything to send is all the header
  // needs between presses.
  const hasRowsToSend = useMemo(() => listRows.some(i => i.onList && !i.checked), [listRows]);
  const buildShareText = useCallback(() => {
    const productCaptions = new Map<string, string>();
    for (const [id, product] of preferredProductById) {
      const caption = describeProduct(product);
      if (caption) productCaptions.set(id, caption);
    }
    return buildGroceryListShareText(listRows, {
      unitSystem,
      productCaptions,
      listName: away ? activeListName : null,
    });
  }, [listRows, unitSystem, preferredProductById, away, activeListName]);
  // The same rows without the title line or the bullets, for pasting into
  // another shopping app rather than sending to a person — see shareText.ts.
  const buildCopyText = useCallback(() => buildGroceryListText(listRows), [listRows]);
  const { copied, copy } = useCopyToClipboard();
  // ==== actions: share, estimate, bulk selection, adding ====
  const handleShare = useCallback(() => {
    const message = buildShareText();
    if (!message) return;
    haptics.tap();
    void shareContent({ message });
  }, [buildShareText]);
  // What the trip is about to leave behind, in the walk order the list is in —
  // the finish sheet asks about these, and only these. Ids and names only: the
  // sheet has no business holding rows it can't edit.
  const leftover = useMemo(
    () =>
      groupedWhole.sections.flatMap(section =>
        section.data.filter(i => !i.checked).map(i => ({ id: i.id, name: i.name }))
      ),
    [groupedWhole]
  );
  // The other half of the same read: what the trip is taking home, in the same
  // walk order, for the finish sheet's price fields. Carries quantity because a
  // price is only meaningful next to what it bought. Most of it is in
  // `inCart`: a checked row leaves its aisle once its cart hold runs out, so
  // the sections alone hold only what was checked in the last second or so.
  const purchased = useMemo(
    () =>
      [
        ...groupedWhole.sections.flatMap(section => section.data.filter(i => i.checked)),
        ...groupedWhole.inCart,
      ].map(i => ({ id: i.id, name: i.name, quantity: i.quantity })),
    [groupedWhole]
  );
  // "≈ $47.30 · 9 of 14 priced", or null while nothing on the list has a price.
  // describeListEstimate owns the wording, including the rule that a partial
  // total may never be rendered without saying how partial it is.
  const estimate = useMemo(
    () => describeListEstimate(estimateListTotal(listRows), currencySymbol),
    [listRows, currencySymbol]
  );
  const listCount = remaining + checkedCount;
  const catalogCount = items.length;
  // Only worth offering when the lexicon actually left a gap.
  const unsortedCount = useMemo(
    () => listRows.filter(i => i.aisle === OTHER_AISLE).length,
    [listRows]
  );

  const rows = useMemo<ListRow[]>(() => {
    const out: ListRow[] = [];
    // Held back rather than pushed in place: whatever this trip's store leaves
    // out of every section is gathered into one "Not here" group after the last
    // section, so a quick look at the bottom of the list shows everything to
    // skip. Order within it is each section's own sortOrder walk, in section
    // order. A folded section still contributes its rows: what the store lacks
    // doesn't depend on which aisles are open. Shared between all three
    // groupings, which differ only in the header row they push.
    const notHere: GroceryItem[] = [];
    const skippedSet = new Set(tripSkippedIds);
    const skipped: GroceryItem[] = [];
    const isNotHere = (item: GroceryItem) => !!storeMarkers.get(item.id)?.unavailable;
    const pushSection = (header: ListRow, groupKey: string, data: GroceryItem[]) => {
      out.push(header);
      for (const item of data) {
        if (isNotHere(item)) {
          (skippedSet.has(item.id) ? skipped : notHere).push(item);
          continue;
        }
        if (collapsedGroups.has(groupKey)) continue;
        out.push({ type: 'item', key: item.id, item, inCart: false, unavailableHere: false });
      }
    };
    // A header's count is what it hides when folded, which leaves out the rows
    // that live in the "Not here" group instead.
    const countOf = (data: GroceryItem[]) => data.filter(item => !isNotHere(item)).length;
    if (grouped.kind === 'recipe') {
      for (const section of grouped.sections) {
        const key = `recipe:${section.recipeId ?? 'none'}`;
        pushSection(
          { type: 'recipeHeader', key, label: section.recipeTitle, count: countOf(section.data) },
          key,
          section.data
        );
      }
    } else if (grouped.kind === 'store') {
      for (const section of grouped.sections) {
        const key = storeSectionKey(section.shopId);
        pushSection(
          { type: 'storeHeader', key, label: section.shopName, count: countOf(section.data) },
          key,
          section.data
        );
      }
    } else {
      for (const section of grouped.sections) {
        const key = `aisle:${section.aisle}`;
        pushSection(
          { type: 'aisle', key, aisle: section.aisle, count: countOf(section.data) },
          key,
          section.data
        );
      }
    }
    if (notHere.length > 0) {
      out.push({
        type: 'unavailableHeader',
        key: NOT_HERE_KEY,
        count: notHere.length,
        shopName: activeTripShop?.name ?? '',
      });
      if (!collapsedGroups.has(NOT_HERE_KEY)) {
        for (const item of notHere) {
          out.push({ type: 'item', key: item.id, item, inCart: false, unavailableHere: true });
        }
      }
    }
    if (skipped.length > 0) {
      out.push({ type: 'skippedHeader', key: SKIPPED_KEY, count: skipped.length });
      if (skippedOpen) {
        for (const item of skipped) {
          out.push({ type: 'item', key: item.id, item, inCart: false, unavailableHere: true, skipped: true });
        }
      }
    }
    if (inCart.length > 0) {
      out.push({ type: 'cartHeader', key: 'cartHeader', count: inCart.length });
      if (cartOpen) {
        for (const item of inCart) {
          out.push({ type: 'item', key: item.id, item, inCart: true, unavailableHere: false });
        }
      }
    }
    // Stitch adjacent either/or options into one run — see `choicePosition`.
    // A header always separates rows from different aisles/recipes/cart
    // buckets, so "adjacent in `out`" already means "adjacent on screen,
    // same section" with no extra bookkeeping.
    for (let i = 0; i < out.length; i++) {
      const row = out[i];
      if (row.type !== 'item' || !row.item.choiceGroup) continue;
      const prev = out[i - 1];
      const prevPaired = prev?.type === 'item' && prev.item.choiceGroup === row.item.choiceGroup;
      const next = out[i + 1];
      const nextPaired = next?.type === 'item' && next.item.choiceGroup === row.item.choiceGroup;
      if (!prevPaired && !nextPaired) continue;
      row.choicePosition = prevPaired ? (nextPaired ? 'middle' : 'last') : 'first';
    }
    return out;
  }, [grouped, inCart, cartOpen, storeMarkers, collapsedGroups, tripSkippedIds, skippedOpen, activeTripShop]);

  // What's actually selectable right now — the cart's rows only join this
  // when the cart is expanded, same as what's tappable on screen.
  const selectableItemIds = useMemo(
    () => rows.filter((r): r is Extract<ListRow, { type: 'item' }> => r.type === 'item').map(r => r.item.id),
    [rows]
  );
  // Off the list being shown, not the catalog: an item's own `checked` is its
  // tick on the list at home, so on an away list the bulk bar read the wrong
  // ticks, offered the wrong verb, and its Check did nothing.
  const selectedItems = useMemo(
    () => listRows.filter(i => selectedIds.has(i.id)),
    [listRows, selectedIds]
  );
  const allSelectedChecked = selectedItems.length > 0 && selectedItems.every(i => i.checked);

  // Extra bottom padding so the last rows aren't hidden behind the floating
  // bulk bar, same as the other bulk-selecting screens.
  const selectionListPadding = tabBarHeight + spacing.sm + bulkBarHeight + spacing.sm;

  // ——— Dragging the add button into the list ———————————————————————————
  //
  // The same gesture Today and Projects have, over the shape this list has: a
  // drop names an aisle and a spot in it, and the item typed into the sheet
  // that opens lands exactly there. The button reports raw pointer positions,
  // FabDropZoneProvider turns those into an intent, and everything below is
  // what each intent means here.

  const dropZonesRef = useRef<FabDropZonesHandle>(null);

  // ——— The cart hold letting go ————————————————————————————————————
  //
  // Checked rows hold their slot for a moment and then sink into "In cart"
  // together (armCartHold). That move lands on a timer, a second after the
  // last tap, with no handler of ours around it to animate it, so the list
  // jumped under a thumb already reaching for the next row (#2943). The store
  // says when it is about to let go, and this animates that one commit, the
  // way handleToggle animates the tap itself.
  //
  // Not during a drag of either kind. A row drag drives its own animations and
  // a LayoutAnimation in the same commit fights them (see layoutAnimation.ts);
  // the add button's drop zones are measured off rows that mustn't be moving.
  // The rows still sink then, just without the animation.
  const rowDraggingRef = useRef(false);
  const fabDraggingRef = useRef(false);
  const markRowDragging = useCallback(() => { rowDraggingRef.current = true; }, []);
  const clearRowDragging = useCallback(() => { rowDraggingRef.current = false; }, []);
  useEffect(
    () => subscribeCartHoldRelease(() => {
      if (rowDraggingRef.current || fabDraggingRef.current) return;
      animateLayout();
    }),
    []
  );
  // Lets the drag scroll the list once it reaches either end of the screen.
  const scrollControl = useRef<DragScroller | null>(null);
  // Separate from the drag scroller above: this one backs the tab-press
  // gesture, not autoscroll.
  const rowScroller = useRef<RowScroller | null>(null);
  useScrollToTopOnTabPress(rowScroller);

  /**
   * One stop of a planned trip, opened from its own task
   * (`dundundun://groceries?shop=<id>`, #2938): grouped by store, land with
   * that store's section open and scrolled into view.
   *
   * Grouped any other way the link just opens the list, and the lens is left
   * as it is: which grouping the list uses is the user's setting, and a task
   * tap is not a request to change it. A store with nothing on the list, or one
   * deleted since the task was written, is the same shrug. **It never starts a
   * trip**, since tapping a task named for a store is planning to go there,
   * and nothing infers a trip (docs/arch/groceries.md).
   *
   * Stamped like `openFinish` above, so the same stop tapped twice still
   * scrolls twice. The header's own position doesn't move when its section
   * opens (only rows below it are added), so the scroll can go in the same
   * pass as the expand; a header not laid out yet is waited for by
   * `scrollToKey` itself.
   */
  const focusShopId: string | undefined = route.params?.focusShop;
  const focusShopStamp: number | undefined = route.params?.focusShopStamp;
  const [handledShopStamp, setHandledShopStamp] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (focusShopStamp === undefined || focusShopStamp === handledShopStamp) return;
    setHandledShopStamp(focusShopStamp);
    if (grouped.kind !== 'store' || !focusShopId) return;
    if (!grouped.sections.some(section => section.shopId === focusShopId)) return;
    const key = storeSectionKey(focusShopId);
    if (collapsedGroups.has(key)) {
      setStoredCollapsedGroups(storedCollapsedGroups.filter(k => k !== key));
    }
    rowScroller.current?.scrollToKey(key);
  }, [
    focusShopStamp,
    handledShopStamp,
    focusShopId,
    grouped,
    collapsedGroups,
    storedCollapsedGroups,
    setStoredCollapsedGroups,
  ]);

  /**
   * One catalog item's sheet, opened from a search result (`openElsewhereResult`).
   * The same sheet a row's tap opens, and it takes an item that isn't on the
   * list too, which is most of what a catalog search turns up. Stamped like the
   * two above, so the same result tapped twice opens it twice; an item deleted
   * since the search ran is a shrug.
   */
  const openItemId: string | undefined = route.params?.openItem;
  const openItemStamp: number | undefined = route.params?.openItemStamp;
  const [handledItemStamp, setHandledItemStamp] = useState<number | undefined>(undefined);
  // The tab Backfill opened this from, handed back to when the sheet closes.
  // Consumed by the first close, and dropped when the sheet goes some other way
  // (to a recipe, to settings), so a sheet opened by hand never navigates.
  const itemReturnToRef = useRef<string | null>(null);
  useEffect(() => {
    if (editingId === null) itemReturnToRef.current = null;
  }, [editingId]);
  // Stable, so the item sheet (memoized, and kept mounted once opened) isn't
  // re-rendered by every render of the list behind it.
  const closeItemSheet = useStableCallback(() => {
    setEditingId(null);
    const returnTo = itemReturnToRef.current;
    itemReturnToRef.current = null;
    if (returnTo) navigateToTab(returnTo);
  });
  const openRecipeFromItemSheet = useStableCallback((recipeId: string) => {
    setEditingId(null);
    openRecipe(recipeId);
  });
  const openSettingsFromItemSheet = useStableCallback((entryId: string) => {
    setEditingId(null);
    navigateToFoodSearchSettings(navigation, entryId);
  });
  // A plain useCallback, not a stable one: the sheet calls it while rendering, so
  // it has to change when the recipes do.
  const recipeExists = useCallback((recipeId: string) => recipeIds.has(recipeId), [recipeIds]);
  useEffect(() => {
    if (openItemStamp === undefined || openItemStamp === handledItemStamp) return;
    setHandledItemStamp(openItemStamp);
    itemReturnToRef.current = route.params?.openItemReturnTo ?? null;
    if (openItemId && items.some(i => i.id === openItemId)) setEditingId(openItemId);
  }, [openItemStamp, handledItemStamp, openItemId, items]);

  // What the drag is aimed at goes through a channel rather than state: it
  // changes as the finger crosses each row, and re-rendering this screen
  // re-runs every row's renderItem. Only the button's label reads it.
  const fabIntentChannel = useFabIntentChannel();
  const [addSeedAisle, setAddSeedAisle] = useState<string | null>(null);
  // The add sheet opened from "Add to cart": what it adds is ticked as it goes,
  // for something that came home without ever being on the list.
  const [addIntoCart, setAddIntoCart] = useState(false);
  // The drop the add sheet was opened by, re-anchored after each item so a
  // burst of ten arrives in the order it was typed rather than inside out.
  const pendingDropRef = useRef<Extract<FabDropIntent, { kind: 'insert' }> | null>(null);

  /**
   * Close the add sheet and forget the placement it was opened with. Missing
   * this leaves the placement armed and the next plain tap on the button
   * inherits it — items filed into an aisle because of a drag ten minutes ago.
   */
  const closeAdd = useCallback(() => {
    setAddOpen(false);
    setAddSeedAisle(null);
    setAddIntoCart(false);
    pendingDropRef.current = null;
  }, []);

  const zoneByKey = useMemo(() => {
    const map = new Map<string, DropZone>();
    // Grouped by recipe or by store, every row stands down to `rest`: "which
    // recipe" and "which store" aren't placements the add button can seed the
    // way an aisle is (see the ListRow doc comment above `recipeHeader`), so a
    // drop here always resolves to a plain add rather than an insert with a
    // category nobody asked for.
    if (grouped.kind !== 'aisle') {
      for (const row of rows) map.set(row.key, { kind: 'rest', key: row.key });
      return map;
    }
    const aislesFor = categoriesByIndex(rows.map(r => (r.type === 'aisle' ? r.aisle : null)));
    rows.forEach((row, i) => {
      if (row.type === 'aisle') {
        map.set(row.key, { kind: 'header', key: row.key, category: row.aisle });
      } else if (row.type === 'cartHeader' || row.type === 'unavailableHeader' || row.type === 'skippedHeader' || row.type === 'recipeHeader' || row.type === 'storeHeader' || row.inCart || row.unavailableHere) {
        // Registered, but with nothing to say about placement: the cart is a
        // record of the trolley rather than a place to file something, which is
        // the same bound groceryDragRange puts on a row drag. Leaving these out
        // entirely would let a drop over them reach back up to the last aisle
        // row instead of resolving to "nowhere in particular". A "Not here" row
        // gets the same treatment for the same reason — it's a record of what
        // this store lacks, not a place to file a new item that presumably
        // isn't unavailable here at all.
        map.set(row.key, { kind: 'rest', key: row.key });
      } else {
        map.set(row.key, { kind: 'task', key: row.key, category: aislesFor[i] ?? null });
      }
    });
    return map;
  }, [rows, grouped.kind]);

  /**
   * Give the freshly added items the position the button was dropped at, then
   * re-anchor onto the last of them so the next add in the same burst lands
   * after it rather than back on the original seam.
   */
  const handleItemsAdded = useCallback(
    (created: GroceryItem[]) => {
      const drop = pendingDropRef.current;
      if (!drop || created.length === 0) return;
      // `rows` is this render's list, from before the add — which is exactly
      // what placeNewGroceryItems wants, since it splices the new rows in
      // itself (and drops them from their old spot if they were already there).
      // Projected onto this list's entries, read fresh because this render's
      // are from before the add: a row's slot is its entry's sortOrder, and
      // the item's own is only the home list's mirror.
      const { listEntries: entriesNow, activeListId: listNow } = useGroceryStore.getState();
      const projected = created.map(item => {
        const entry = entryFor(entriesNow, item.id, listNow);
        return entry ? { ...item, sortOrder: entry.sortOrder } : item;
      });
      const placements = placeNewGroceryItems(rows, drop.anchorKey, drop.before, projected);
      if (placements) applyDrop(placements);
      const last = created[created.length - 1];
      pendingDropRef.current = { ...drop, anchorKey: last.id, before: false };
    },
    [rows, applyDrop]
  );

  // "Add to cart": the rows the field just put on the list are ticked in the
  // same breath. Not placed anywhere, since a ticked row sits in the cart rather
  // than in an aisle (see `zoneByKey`).
  const handleAddedToCart = useCallback((created: GroceryItem[]) => {
    if (created.length === 0) return;
    useGroceryStore.getState().setCheckedMany(created.map(i => i.id), true);
  }, []);

  const openAddForDrop = useCallback((intent: FabDropIntent) => {
    // Dropped back on the button: the drag is the whole of what happened, so no
    // sheet, and nothing left armed for the next tap (see closeAdd).
    if (intent.kind === 'cancel') {
      pendingDropRef.current = null;
      haptics.tap();
      return;
    }
    // 'insert' and 'plain' are the only two this screen can produce — there are
    // no stacks to join and nothing is pinnable here.
    if (intent.kind === 'insert') {
      pendingDropRef.current = intent;
      setAddSeedAisle(intent.category);
    } else {
      pendingDropRef.current = null;
      setAddSeedAisle(null);
    }
    setAddOpen(true);
  }, []);

  // Rebuilt each render so it closes over fresh state; the button reads it
  // through a ref, and its responder is built once regardless.
  const fabDrag: FabDragHandlers = {
    onStart: () => {
      fabDraggingRef.current = true;
      dropZonesRef.current?.begin();
    },
    onMove: (pageY, home) => dropZonesRef.current?.moveTo(pageY, home),
    onEnd: (pageY, home) => {
      fabDraggingRef.current = false;
      // end()/cancel() publish a null intent themselves, which is what clears
      // the label.
      openAddForDrop(dropZonesRef.current?.end(pageY, home) ?? { kind: 'plain' });
    },
    onCancel: () => {
      fabDraggingRef.current = false;
      dropZonesRef.current?.cancel();
    },
  };

  const handleToggle = useCallback(
    (id: string) => {
      haptics.impactLight();
      animateLayout();
      toggleChecked(id);
    },
    [toggleChecked]
  );

  const handleEdit = useCallback((id: string) => {
    haptics.tap();
    setEditingId(id);
  }, []);

  // Straight to the substitutes sheet, not to the item sheet scrolled at its
  // Substitutes field: the glyph asks one question, and the editor around that
  // field is not the answer to it.
  const handleOpenSubstitutes = useCallback((id: string) => {
    haptics.tap();
    setSubstitutesForId(id);
  }, []);

  // "Not at Safeway · or margarine", tapped — see storeMarkers above and
  // GroceryRow's tap-to-swap.
  const handleSwapForSubstitute = useCallback(
    (id: string, subId: string) => {
      haptics.tap();
      animateLayout();
      swapForSubstitute(id, subId);
      setSwapFlash({ id: subId, stamp: Date.now() });
    },
    [swapForSubstitute]
  );

  // The swapped-in row can land among rows already on the list, or off screen
  // when it was on the list for another recipe. Bring it into view (no scroll
  // at all when it already is) and tint it while the stamp is set; the tint
  // fades on its own and the stamp is cleared once it has.
  const [swapFlash, setSwapFlash] = useState<{ id: string; stamp: number } | null>(null);
  useEffect(() => {
    if (!swapFlash) return;
    rowScroller.current?.keepKeyInView(swapFlash.id);
    const timer = setTimeout(() => setSwapFlash(null), SWAP_FLASH_MS + 200);
    return () => clearTimeout(timer);
  }, [swapFlash]);

  // "Check"/"Uncheck" flips direction based on the selection itself, the same
  // way SimpleBulkBar's Logbook incomplete action always means the opposite of what's
  // there — a selection that's already all in the cart has nothing left to
  // check off.
  const handleBulkCheck = useCallback(() => {
    const next = !allSelectedChecked;
    animateLayout();
    setCheckedMany(Array.from(selectedIds), next);
    haptics[next ? 'success' : 'tap']();
    exitSelection();
  }, [allSelectedChecked, selectedIds, setCheckedMany, exitSelection]);

  const handleBulkSetAisle = useCallback(
    (aisle: string | null) => {
      if (!aisle) return;
      animateLayout();
      const ids = Array.from(selectedIds);
      // With an undo, as Remove has: see setAisleMany's registerUndo (#2942).
      setAisleMany(Object.fromEntries(ids.map(id => [id, aisle])), { registerUndo: true });
      exitSelection();
    },
    [selectedIds, setAisleMany, exitSelection]
  );

  // No confirm, unlike Clear the list: Remove parks rows rather than deleting
  // any, and one undo puts the whole batch back (#2942). Clear confirms
  // because it can delete a row outright.
  const handleBulkRemove = useCallback(() => {
    animateLayout();
    removeFromListMany(Array.from(selectedIds), { registerUndo: true });
    exitSelection();
  }, [selectedIds, removeFromListMany, exitSelection]);

  // There is deliberately no bulk Delete here. It sat one chip along from
  // Remove, did something Remove doesn't — took the rows out of the catalog
  // with their purchase history, unrecoverably — and the two are a swipe apart
  // in a bar you enter by swiping a row. A confirm isn't enough of a guard for
  // that, because the confirm is the same "are you sure" every destructive
  // action shows and the difference between the two chips is a sentence inside
  // it. Deleting from the catalog is a catalog job and has two homes on the
  // catalog surfaces: "Forget" on a single item's sheet, and "Forget" over a
  // selection in the catalog. This screen is the shopping list, where the answer
  // to "I don't want this here" is Remove.

  // The confirm is a sheet rather than an Alert because it now carries a store
  // picker, and an Alert can't hold one. It's still a confirm: nothing is
  // recorded until Finish.
  const handleFinished = useCallback(
    (
      shopId: string | null,
      unavailableIds: string[],
      priceById: Record<string, number>,
      substitutes: Array<{ itemId: string; subItemId: string }>,
      purchasedAt: string | undefined,
      frozenIds: ReadonlySet<string>
    ) => {
      setFinishOpen(false);
      const priceQuantityById: Record<string, string> = {};
      for (const [id, quantity] of Object.entries(receiptSeed?.quantityById ?? {})) {
        const minor = priceById[id];
        if (minor !== undefined && receiptSeed?.priceText[id] === priceToInput(minor)) priceQuantityById[id] = quantity;
      }
      // The receipt was for the trip that just ended. Leaving it set would
      // pre-fill the next shop with this one's prices.
      setReceiptSeed(null);
      animateLayout();
      // Three writes rather than one, and they can't collide: finishShopping
      // only touches what was ticked into the trolley, and these are precisely
      // what wasn't. The claims go first so they're recorded even if the trip
      // itself finds nothing left to record. A substitute answer is only ever
      // about a row that was just marked unavailable, so it follows that claim
      // rather than racing it.
      if (shopId && unavailableIds.length > 0) markItemsUnavailable(unavailableIds, shopId);
      // Only a pair that isn't already recorded. `linkItemSub` writes the row
      // whole rather than patching it (see its own note), which is right for
      // the sheet that edits a link and wrong here: this caller knows only the
      // two ids, so re-linking a pair the user has already written would erase
      // its caveat, its ratio and its standing-swap bit for nothing. There is
      // nothing to record about a swap that's already on file.
      for (const { itemId, subItemId } of substitutes) {
        if (itemSubs.some(l => l.itemId === itemId && l.subItemId === subItemId)) continue;
        linkItemSub(itemId, subItemId);
      }
      // The prices ride with the trip rather than being a fourth write: they're
      // about what it bought, so they have to land on the same rows in the same
      // pass that takes them off the list. The freezer flags ride along the
      // same way, for the same reason — see finishShopping's own doc comment.
      // They are the finish sheet's answer, which started from scanFrozenIds
      // and may have turned some of them off, so the scan's set isn't passed
      // again here.
      // A whole trip closing out is more than one more item ticked off, same
      // distinction chainFinish already draws for a task chain's last step.
      const bought = finishShopping(shopId, priceById, purchasedAt, frozenIds, priceQuantityById);
      if (bought > 0) {
        haptics.chainFinish();
        // The errand is done, so its "Get groceries at X" task is too (#3699):
        // matched by the store its link names, never by title, and only one
        // on Today now (see tripTasksToComplete). A finish with nothing bought
        // is a trip abandoned rather than an errand run, so it leaves them.
        // Each completion is an ordinary one, so the undo bar takes it back.
        const { tasks, completeTask } = useTaskStore.getState();
        for (const task of tripTasksToComplete(tasks, shopId, isTaskVisible, { isGroceriesUrl, groceriesUrlShop })) completeTask(task.id);
      }
      // Consumed either way: an id finishShopping didn't end up touching
      // (marked unavailable, substituted away) was never going to be applied
      // on some later trip either.
      setScanFrozenIds(new Set());
      // Unconditional, and deliberately not inside finishShopping: that
      // early-returns on an empty trolley, and finishing a shop you bought
      // nothing at still ends the trip you were on.
      endTrip();
      setCartOpen(false);
    },
    [finishShopping, markItemsUnavailable, linkItemSub, endTrip, itemSubs, receiptSeed]
  );

  /**
   * A scanned receipt, confirmed. Ticks the rows it named, mints or promotes
   * whatever the user chose to add as bought, and hands the store, the prices
   * and the purchase date to the finish sheet, which is where the trip
   * actually ends.
   *
   * Deliberately not a call to `finishShopping`. The receipt answers what came
   * home and what it cost; it can't answer which of the leftovers the store
   * didn't have, and that question is the finish sheet's whole second half. So
   * this fills that sheet in and opens it rather than going around it.
   *
   * `toAdd` is where the writing for #1805's "Add as bought" actually happens
   * — `ReceiptImportSheet` only ever hands back a draft (see its own doc
   * comment on why). Existing rows are promoted with `addExisting`; a line
   * with no catalog match mints one with `addByName`, passing the printed
   * label as the raw text a quick-add would have parsed and the line's own
   * shopper-normalized name as the override, so the row is named the way the
   * catalog already asks for it to be.
   */
  const handleReceiptApply = useCallback(
    (
      shopId: string | null,
      itemIds: string[],
      priceById: Record<string, number>,
      purchasedAt: string,
      toAdd: ReceiptAddDraft[],
      _frozenItemIds: ReadonlySet<string>,
      quantityById: Record<string, string>
    ) => {
      animateLayout();
      const allIds = [...itemIds];
      const allPriceById = { ...priceById };
      const allQuantityById = { ...quantityById };
      for (const draft of toAdd) {
        let id: string;
        if (draft.existingItemId) {
          addExisting(draft.existingItemId);
          id = draft.existingItemId;
        } else {
          id = addByName(draft.label, { name: draft.name, quantity: draft.quantity || null }).id;
        }
        allIds.push(id);
        if (draft.priceMinor !== null) allPriceById[id] = draft.priceMinor;
        if (draft.priceMinor !== null && draft.quantity) allQuantityById[id] = draft.quantity;
      }
      if (allIds.length > 0) setCheckedMany(allIds, true);
      setReceiptSeed({
        shopId,
        priceText: Object.fromEntries(
          Object.entries(allPriceById).map(([id, minor]) => [id, priceToInput(minor)])
        ),
        purchasedAt,
        stamp: generateId(),
        quantityById: allQuantityById,
      });
      setReceiptOpen(false);
      // Already true when the scan was started from the finish sheet, which is
      // the point of that entry: it stays mounted underneath, so the ticks and
      // substitutes given before reaching for the camera are still there when
      // the receipt's own answers land on top of them.
      setFinishOpen(true);
    },
    [setCheckedMany, addExisting, addByName]
  );

  /**
   * A scan session, confirmed. Same two writes the receipt path makes, minus
   * everything a barcode can't know.
   *
   * A receipt names a store, a date and a price per line; a barcode names
   * neither of the first two, so the finish sheet defaults both as it always
   * does. What a scan can carry is the shelf price printed beside the code
   * (`ScanRow.priceMinor`), and that seeds the price field for its row, the
   * way a receipt's line does (#2934): it used to be shown on the scan row and
   * then dropped here. Replacing `receiptSeed` rather than merging into it is
   * the load-bearing half: a receipt read earlier in the session would
   * otherwise attach its store and its prices to a trip these scans are what's
   * actually finishing.
   *
   * It still routes through the finish sheet rather than calling
   * `finishShopping` — see the sheet's own doc comment. Unpacking is the end of
   * a shop, and the finish sheet is where a shop ends *and* where the one
   * question no scan can answer gets asked.
   *
   * The scan sheet's freezer toggle is captured into `scanFrozenIds` rather
   * than written here, for the same reason: nothing is bought yet. It seeds
   * the finish sheet's own freezer toggle, and what that sheet hands back
   * goes to `finishShopping` in `handleFinished`, once it is.
   *
   * **What a barcode knows and a receipt doesn't is the box**: who makes it,
   * and which one of the item it is. A row this session mints takes its brand
   * through `addByName`'s own override — the same one GroceryAddField's Brand
   * chip uses — so it files as that row's first `ItemProduct`. Deliberately not
   * a follow-up `addProduct` call: one add should leave one row in one shape.
   *
   * A row that matched an item the catalog already had travels in `products`
   * instead, through `addProduct`.
   *
   * **Neither path makes the box the preference** (`preferBox: false`,
   * `promote: false`). A scan says which box came home, not which one you're
   * shopping for, and a preference shows on the list row under every later
   * re-add of the plain item. Filling in "the ones nobody's answered yet" was
   * the earlier rule (#1866) and it still decided for the user: nearly every
   * branded item answered "which one?" with whatever was scanned first.
   */
  const handleScanApply = useCallback(
    (
      itemIds: string[],
      toAdd: ReceiptAddDraft[],
      frozenItemIds: ReadonlySet<string>,
      products: ScanProductDraft[],
      gtinLinks: ScannedGtinLink[],
      priceById: Readonly<Record<string, number>>
    ) => {
      animateLayout();
      const allIds = [...itemIds];
      const allPriceById: Record<string, number> = { ...priceById };
      const frozenIds = new Set(itemIds.filter(id => frozenItemIds.has(id)));
      // A row this loop mints, with the barcode it came from. The sheet linked
      // everything whose id it already knew; these are the ones that had no id
      // until a moment ago. See BarcodeScanSheet's `onApply`.
      const mintedLinks: ScannedGtinLink[] = [];
      for (const draft of toAdd) {
        let id: string;
        if (draft.existingItemId) {
          addExisting(draft.existingItemId);
          id = draft.existingItemId;
        } else {
          id = addByName(draft.label, {
            name: draft.name,
            quantity: draft.quantity || null,
            brand: draft.brand,
            variant: draft.variant ?? null,
            preferBox: false,
            aisle: draft.aisle,
            // Only true when the sheet's proposed name went through untouched
            // — see `nameFromScanFor`. It puts the row in the Backfill
            // screen's rename queue instead of leaving a product database's
            // phrasing in the catalog for good.
            nameFromScan: draft.nameFromScan === true,
          }).id;
          // Matching what addByName just filed: a variant only when the name was
          // shortened, since an untouched name already holds every word.
          if (draft.gtin) {
            mintedLinks.push({ gtin: draft.gtin, itemId: id, brand: draft.brand, variant: draft.variant ?? null });
          }
        }
        allIds.push(id);
        if (draft.frozen) frozenIds.add(id);
        if (draft.priceMinor !== null) allPriceById[id] = draft.priceMinor;
      }
      // After the loop, so a row this session minted is already there to hang a
      // box off. Recorded, never preferred: see this handler's doc comment.
      for (const product of products) {
        addProduct(product.itemId, { brand: product.brand, variant: product.variant }, { promote: false });
      }
      // Last, because a link finds its box by the brand and variant the writes
      // above just filed. Running it earlier would land every scan on the
      // item-level fallback and never on the box it actually read.
      linkScannedGtins([...gtinLinks, ...mintedLinks]);
      if (allIds.length > 0) setCheckedMany(allIds, true);
      // Merged rather than replaced: a second scan session before the trip
      // finishes shouldn't forget what the first one flagged.
      if (frozenIds.size > 0) {
        setScanFrozenIds(prev => new Set([...prev, ...frozenIds]));
      }
      // Prices only: no store and no date, so the finish sheet defaults both
      // (see receiptSeed). Null when no row read a price, which is the old
      // "seed nothing" exactly.
      const pricedIds = Object.keys(allPriceById);
      setReceiptSeed(
        pricedIds.length > 0
          ? {
              priceText: Object.fromEntries(
                pricedIds.map(id => [id, priceToInput(allPriceById[id])])
              ),
              stamp: generateId(),
            }
          : null
      );
      setScanOpen(false);
      setFinishOpen(true);
    },
    [setCheckedMany, addExisting, addByName, addProduct, linkScannedGtins]
  );

  const handleClearTrip = useCallback(() => {
    animateLayout();
    endTrip();
    // The trip these were flagged for is the one being abandoned.
    setScanFrozenIds(new Set());
  }, [endTrip]);

  // Starting a trip and planning one are different verbs on the same sheet:
  // the confirm below makes a task for later, this says you're there now. Only
  // ever one store — you can only stand in one — so the sheet offers it for a
  // single selection and the planner keeps the multi-stop case.
  const handleStartTrip = useCallback(
    (shop: Shop) => {
      animateLayout();
      startTrip(shop.id);
      haptics.success();
      setTripOpen(false);
    },
    [startTrip]
  );

  const confirmClear = useCallback(() => {
    confirmDelete({
      title: 'Clear the list?',
      message: 'Everything comes off the list without being marked as bought. Items you’ve bought before or added details to stay in your grocery catalog. Names you only typed for this list are removed.',
      confirmLabel: 'Clear',
      // clearList files an undo that puts every row back. It also ends a
      // running trip, which the undo doesn't restart, so mid-shop it asks.
      undoable: activeTripShop === null,
      onConfirm: () => {
        animateLayout();
        clearList();
        haptics.warning();
        setCartOpen(false);
      },
    });
  }, [clearList, activeTripShop]);

  // "Get groceries at X" — a real Task, so it can carry its own reminder and
  // show up on Today, with linkUrl set to the same dundundun://groceries
  // scheme a recurring "Grocery run" task already uses. One task per store:
  // two stops are two errands, separately schedulable and separately
  // completable, which one title can't be. Each stop's link names its store
  // (#2938), so grouped by store the task opens on that stop's own section;
  // the plain "Get groceries" names none and opens the list as it always has.
  const createGroceryTasks = useCallback(
    (chosen: Shop[]) => {
      if (chosen.length === 0) {
        addTask({ title: 'Get groceries', linkUrl: groceriesLinkUrl() });
      } else {
        for (const shop of chosen) {
          addTask({ title: `Get groceries at ${shop.name}`, linkUrl: groceriesLinkUrl(shop.id) });
        }
      }
      haptics.success();
      setTripOpen(false);
    },
    [addTask]
  );

  const actions = useMemo<ScreenHeaderAction[]>(() => {
    // Clear list is deliberately NOT here. It's destructive-looking, rarely
    // used, and the header is where you're tapping one-handed while walking —
    // it lives at the foot of the list instead, which is where you look when
    // you're done rather than mid-shop.
    const list: ScreenHeaderAction[] = [];
    // How the list is grouped. Hidden on an empty list, where there is nothing
    // to group, and lit while it isn't the default so a changed lens shows
    // without opening the menu.
    if (listCount > 0) {
      list.push({
        icon: PIN_ICON,
        onPress: () => setPinnedOnly(v => !v),
        active: filterOn,
        tint: 'orange',
        badge: pinnedIds.size,
        badgeColor: colors.orangeFill,
        disabled: selectionMode || (pinnedIds.size === 0 && !pinnedOnly),
        accessibilityLabel: filterOn
          ? `Showing ${pinnedIds.size} pinned. Show the whole list`
          : pinnedIds.size > 0 ? `Show only the ${pinnedIds.size} pinned` : 'Pin items to show only them',
      });
      list.push({
        icon: 'layers-outline',
        onPress: (e: GestureResponderEvent) => {
          setGroupMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
          setGroupMenuOpen(true);
        },
        active: lens !== 'aisle',
        disabled: selectionMode,
        accessibilityLabel: `Group the list. Now grouped by ${lens}`,
      });
    }
    list.push({
      icon: 'basket-outline',
      onPress: () => setCatalogOpen(true),
      disabled: selectionMode,
      accessibilityLabel: 'Browse your grocery catalog',
    });
    list.push({
      icon: copied ? 'checkmark' : 'copy-outline',
      onPress: () => copy(buildCopyText()),
      disabled: selectionMode || !hasRowsToSend,
      accessibilityLabel: 'Copy the list as plain text',
    });
    list.push({
      icon: 'share-outline',
      onPress: handleShare,
      disabled: selectionMode || !hasRowsToSend,
      accessibilityLabel: 'Share the list',
    });
    // Finishing the shop is deliberately not here. It was the sixth icon in
    // this row, badged with the cart count, and it's the one action every shop
    // ends in — a small target behind a non-obvious glyph is the wrong home
    // for that. It lives on whichever card is above the list instead:
    // `ActiveTripBanner` during a trip, `StartTripPrompt` when rows have been
    // ticked without one. Both put it where the cart count already is.
    return list;
  }, [selectionMode, handleShare, hasRowsToSend, copied, copy, buildCopyText, listCount, lens, filterOn, pinnedOnly, pinnedIds, colors.orangeFill]);

  // Bottom-up: "Add an item" ends up closest to the button. The recipe entry
  // no longer needs a key by itself — a saved recipe imports nothing over the
  // network — so it's gated on having *either* a saved recipe or a key to
  // import a new one with; a user with neither gets a two-item menu.
  const shopping = !!activeTripShop || checkedCount > 0;
  const addMenuItems = useMemo<FabMenuItem[]>(() => {
    const list: FabMenuItem[] = [];
    if (recipes.length > 0 || canImportRecipe) {
      list.push({ key: 'recipe', label: 'From a recipe', icon: 'restaurant-outline' });
    }
    // In the add menu rather than the header. The header is already five
    // actions wide, and this is an add: it's the one entry point that has to
    // work with an empty list, since unpacking a shop you never wrote down is
    // exactly the case it's for. Gone in simplified mode, which takes the
    // scanner with it.
    if (!featureHidden('barcodeScanning', simpleMode)) {
      list.push({ key: 'scan', label: 'Scan what you bought', icon: 'barcode-outline' });
      // Not an add: it only reads a product. Here because the header is full and
      // this is the menu the scanner is already in.
      list.push({ key: 'lookup', label: 'Look up a barcode', icon: 'search-outline' });
    }
    list.push({ key: 'item', label: 'Add an item', icon: 'add-circle-outline' });
    // Closest to the button while shopping, since that is when it is wanted:
    // only offered once a trip is running or something is already in the cart,
    // so it never sits beside "Add an item" on a list nobody is shopping from.
    if (shopping) {
      list.push({ key: 'cart', label: 'Add to cart', icon: 'cart-outline' });
    }
    return list;
  }, [recipes.length, canImportRecipe, simpleMode, shopping]);

  const handleAddMenuSelect = useCallback((key: string) => {
    if (key === 'recipe') {
      // Only one way in skips the chooser and goes straight there — there'd
      // be nothing left to choose between.
      if (recipes.length === 0 && canImportRecipe) setAiMode('recipe');
      else if (recipes.length === 1 && !canImportRecipe) setRecipeToAdd(recipes[0]);
      else setRecipeSourceOpen(true);
    }
    else if (key === 'scan') setScanOpen(true);
    else if (key === 'lookup') setLookupOpen(true);
    else {
      setAddIntoCart(key === 'cart');
      setAddOpen(true);
    }
  }, [recipes, canImportRecipe]);

  const renderRow = useCallback(
    ({ item: row, drag, isActive }: { item: ListRow; drag?: () => void; isActive?: boolean }) => {
      // Every row doubles as a target for the add button being dragged in. The
      // wrapper only measures — no styling, no touches claimed — so a row
      // behaves exactly as it did without one, and the dragged row's floating
      // copy registers nothing (a null zone) rather than claiming the real
      // row's slot under the same key.
      const withZone = (content: React.ReactNode) => (
        <FabDropZone zone={isActive ? null : zoneByKey.get(row.key) ?? null}>{content}</FabDropZone>
      );
      // The three lenses' headers read the same way, as every section header
      // in this app does; which lens is on is the user's own setting, and a
      // store's name says what kind of section it is by itself.
      if (row.type === 'aisle' || row.type === 'recipeHeader' || row.type === 'storeHeader') {
        const label = row.type === 'aisle' ? row.aisle : row.label;
        const collapsed = collapsedGroups.has(row.key);
        return withZone(
          <TouchableOpacity
            style={styles.groupSectionHeader}
            activeOpacity={interaction.activeOpacity}
            onPress={() => toggleGroupCollapsed(row.key)}
            accessibilityRole="button"
            accessibilityState={{ expanded: !collapsed }}
            accessibilityLabel={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
          >
            <View style={styles.groupSectionHeaderLeft}>
              <Text style={styles.sectionTitle}>
                {label}
                {collapsed ? ` (${row.count})` : ''}
              </Text>
              <RotatingChevron open={!collapsed} size={iconSize.sm} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>
        );
      }
      if (row.type === 'unavailableHeader') {
        // Same treatment as the aisle header above it, not a dimmer one —
        // every section header in this app reads the same way (see
        // CLAUDE.md's design-system note). It names the store, since "here"
        // doesn't say which one, and it folds like an aisle, remembered under
        // its own key.
        const collapsed = collapsedGroups.has(row.key);
        const label = `Not at ${row.shopName}`;
        return withZone(
          <TouchableOpacity
            style={styles.groupSectionHeader}
            activeOpacity={interaction.activeOpacity}
            onPress={() => toggleGroupCollapsed(row.key)}
            accessibilityRole="button"
            accessibilityState={{ expanded: !collapsed }}
            accessibilityLabel={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
          >
            <View style={styles.groupSectionHeaderLeft}>
              <Text style={styles.sectionTitle}>{label} ({row.count})</Text>
              <RotatingChevron open={!collapsed} size={iconSize.sm} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>
        );
      }
      if (row.type === 'skippedHeader') {
        // Rows acknowledged as not here, kept one tap away rather than gone: the
        // store may still turn out to have one, and it is still on the list.
        return withZone(
          <TouchableOpacity
            style={styles.cartHeader}
            activeOpacity={interaction.activeOpacity}
            onPress={() => {
              haptics.tap();
              animateLayout();
              setSkippedOpen(o => !o);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: skippedOpen }}
            accessibilityLabel={`Skipped, ${row.count} ${row.count === 1 ? 'item' : 'items'}`}
          >
            <AnimatedNumber text={`Skipped (${row.count})`} value={row.count} style={styles.sectionTitle} />
            <RotatingChevron open={skippedOpen} size={iconSize.sm} color={colors.textTertiary} />
          </TouchableOpacity>
        );
      }
      if (row.type === 'cartHeader') {
        return withZone(
          <TouchableOpacity
            style={styles.cartHeader}
            activeOpacity={interaction.activeOpacity}
            onPress={() => {
              haptics.tap();
              animateLayout();
              setCartOpen(o => !o);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: cartOpen }}
            accessibilityLabel={`In cart, ${row.count} ${row.count === 1 ? 'item' : 'items'}`}
          >
            <AnimatedNumber text={`In cart (${row.count})`} value={row.count} style={styles.sectionTitle} />
            <RotatingChevron open={cartOpen} size={iconSize.sm} color={colors.textTertiary} />
          </TouchableOpacity>
        );
      }
      return withZone(
        <GroceryRow
          item={row.item}
          onToggle={handleToggle}
          onEdit={handleEdit}
          onOpenSubstitutes={handleOpenSubstitutes}
          pinned={pinnedIds.has(row.item.id)}
          onTogglePin={togglePinned}
          // Nothing in the cart is draggable: that section is a record of the
          // trolley, not a place to file something (see groceryDragRange). A
          // "Not here" row is the same call for the same reason — its
          // position is a fact about this trip, not something to manually
          // rearrange. Reordering is off while selecting too — the long
          // press that would start a drag is how a mis-tapped row gets
          // selected instead. And off while grouped by recipe or store: a
          // drag reorders within an aisle or moves a row to another one (see
          // resolveGroceryDrop), neither of which those groupings have a
          // section to receive.
          drag={
            selectionMode ||
            row.inCart ||
            row.unavailableHere ||
            grouped.kind !== 'aisle'
              ? undefined
              : drag
          }
          isActive={isActive}
          selectionMode={selectionMode}
          selected={selectedIds.has(row.item.id)}
          paneActive={twoPane && editingId === row.item.id}
          onSelect={toggleSelection}
          onSwipeSelect={enterSelectionMode}
          alternatives={alternativeCaptionById.get(row.item.id)}
          choicePosition={row.choicePosition}
          stockedFor={stockedForById.get(row.item.id)}
          product={preferredProductById.get(row.item.id)}
          storeMarker={storeMarkers.get(row.item.id)?.text}
          swapSubstituteId={storeMarkers.get(row.item.id)?.substituteId}
          onSwapForSubstitute={handleSwapForSubstitute}
          flashStamp={swapFlash && swapFlash.id === row.item.id ? swapFlash.stamp : undefined}
          tripActionLabel={row.unavailableHere ? (row.skipped ? 'Put back' : 'Skip') : undefined}
          onTripAction={row.skipped ? unskipForTrip : skipForTrip}
          tripPriceMinor={tripPriceById.get(row.item.id)?.minor}
          tripPriceRecorded={tripPriceById.get(row.item.id)?.recorded}
          onSetTripPrice={tripPriceById.has(row.item.id) ? handleSetTripPrice : undefined}
        />
      );
    },
    [styles, colors, cartOpen, skippedOpen, skipForTrip, unskipForTrip, collapsedGroups, toggleGroupCollapsed, handleToggle, handleEdit, handleOpenSubstitutes, handleSwapForSubstitute, swapFlash, zoneByKey, grouped.kind, selectionMode, selectedIds, toggleSelection, enterSelectionMode, alternativeCaptionById, stockedForById, storeMarkers, tripPriceById, handleSetTripPrice]
  );

  // The "Start shopping" card, a sibling above the grouping control. Hidden
  // while selecting and while a trip is running, the same two conditions every
  // header action and the trip banner already answer to.
  const startCard =
    selectionMode || activeTripShop || featureHidden('shoppingTrips', simpleMode) ? null : (
      <StartTripPrompt
        // No stores offered on an away list, which leaves the card as the
        // Finish button alone — the shape it already takes for anyone with no
        // stores on file. Every store you have on record is one near home, so
        // "Start shopping at Safeway" in a rental kitchen names the wrong
        // building, and a trip's whole output (which store stocks what, and the
        // row captions saying so) is a record an away trip doesn't keep.
        suggestable={away ? [] : suggestableShops}
        onOpenSheet={() => setTripOpen(true)}
        checkedCount={checkedCount}
        onFinish={() => setFinishOpen(true)}
        stale={stale}
        onPutBack={handlePutBackCart}
      />
    );

  // One element, rendered in whichever slot `shownReceiptHost` names — never
  // both, so there is only ever one of it in the tree.
  const receiptSheet = (
    <ReceiptImportSheet
      visible={receiptOpen}
      context="shopping"
      onClose={() => setReceiptOpen(false)}
      onApply={handleReceiptApply}
    />
  );

  // The item sheet, over the list or (inline) beside it. One definition so the
  // two can't drift apart.
  const itemSheet = (inline: boolean) => (
    <GroceryItemSheet
      inline={inline}
      visible={editingId !== null}
      itemId={editingId}
      onClose={closeItemSheet}
      onOpenRecipe={openRecipeFromItemSheet}
      onOpenSettings={openSettingsFromItemSheet}
      recipeExists={recipeExists}
    />
  );

  // ==== render. Everything below is JSX ====
  const screenBody = (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        // The title *is* the list you're looking at, which is why it opens the
        // picker rather than a header icon doing it: with one list it reads
        // exactly as it always did ("Groceries"), and with two it is the one
        // place on screen that answers "which list am I adding to".
        title={activeListName}
        onTitlePress={() => { haptics.tap(); setListSheetOpen(true); }}
        // List names are the user's own ("Thanksgiving"), and five buttons
        // beside the title left it about 140pt.
        actionsBelow
        titleAccessibilityLabel={`${activeListName}. Switch shopping list`}
        // The mode label goes in the overline rather than the subtitle, and
        // that placement is load-bearing rather than taste: the subtitle is one
        // reserved line, and "Away list. Purchases aren't recorded." wraps to
        // two at 390pt — which makes the header a line taller on an away list
        // than at home and shunts the hub pills down with it, the exact
        // inconsistency ScreenHeader reserves both lines to prevent. The
        // overline is already reserved and unused here, so this costs no
        // height at all, and it keeps the counts on their own line.
        //
        // What being on one *means* is said where there's room to say it: the
        // switcher's hint, and the finish sheet's intro at the moment it
        // actually matters.
        // On a home list the price estimate takes the overline, so the counts
        // keep one line; on an away list the label has it, and the estimate
        // stays with the counts.
        overline={away ? 'Away list' : estimate ?? undefined}
        subtitle={
          listCount > 0
            ? [
                `${remaining} left`,
                checkedCount > 0 ? `${checkedCount} in cart` : null,
                // Absent until something on the list has ever been priced, so
                // the header reads exactly as it did for anyone not using this.
                away ? estimate : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        // Changes on every check-off, so the counts roll rather than jump.
        subtitleRolls
        actions={[...actions, {
          icon: 'settings-outline',
          onPress: (e: GestureResponderEvent) =>
            screenSettings.open({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }),
          active: screenSettings.sheet.visible,
          disabled: selectionMode,
          accessibilityLabel: 'Grocery settings',
        }]}
      />
      <HubPills hub="kitchen" active="Groceries" />
      <TipHost screen="groceries" />
      {/* Starting a shop is the first decision on the screen. The card stays
          put rather than scrolling with the rows, which also keeps the Finish
          button (which it grows once something is ticked) from being scrolled
          out of reach. How the list is grouped is the header's layers button. */}
      {startCard}
      {/* A sibling of the list, not its header: the one thing on screen saying
          why rows have started naming other stores has to still be there when
          you're looking at such a row, and a way out of a mode shouldn't have
          to be scrolled back to. Hidden while selecting, like the card below
          and every header action. */}
      {/* A trip can outlive the switch being flipped, so a running one keeps its
          banner (and the way to finish it) however simple the mode is — the
          same call the focus-session header action makes. Only starting one
          goes, with `startCard` above. */}
      {!selectionMode && !!activeTripShop && (
        <ActiveTripBanner
          shopName={activeTripShop.name}
          onChange={() => setTripOpen(true)}
          onFinish={() => setFinishOpen(true)}
          onClear={handleClearTrip}
        />
      )}
      {/* Rows the Reminders mirror took off the list, asking which were
          bought. Home list only, because the mirror only ever reads home, and
          hidden while selecting like the cards above. Renders nothing when
          there's nothing to ask. */}
      {!selectionMode && !away && <ReminderRemovalsCard />}
      {/* A drag down the column of selection dots picks up a run of rows
          (#2944), as on every other selectable list. Outside the drop zones,
          the way ProjectsScreen nests the same two. */}
      <PaintSelectionProvider {...paintProps}>
      <FabDropZoneProvider
        ref={dropZonesRef}
        onIntentChange={fabIntentChannel.publish}
        scroller={scrollControl}
      >
      <ReorderableList
        data={rows}
        refreshControl={pullSearch.refreshControl}
        keyExtractor={row => row.key}
        renderItem={renderRow}
        // The user can't scroll during an add-button drag (the button's
        // responder has the touch); the drag scrolls it instead, through the
        // control below. Same while a paint gesture owns the touch: iOS has
        // to be told directly (see PaintSelectionProvider).
        scrollEnabled={!painting}
        scrollControlRef={scrollControl}
        rowScrollerRef={rowScroller}
        scrollToTop={{ bottom: fabBottom }}
        // dragTick, not tap: a fast drag crosses several rows between frames
        // and unthrottled ticks run together into one long buzz. The lift
        // itself is fired by ReorderableList.
        onDragBegin={markRowDragging}
        onDragEnd={clearRowDragging}
        dragRange={groceryDragRange}
        placeholderStyle={styles.dropSlot}
        onReorder={reordered => applyDrop(resolveGroceryDrop(reordered))}
        contentContainerStyle={rows.length === 0 ? styles.emptyContainer : styles.list}
        // Nothing in the footer applies to an empty list, and the tab-bar
        // spacer would take its height off the box the empty state centres in
        // (the empty state clears the tab bar itself, via bottomOffset).
        ListFooterComponent={
          rows.length === 0 ? null : selectionMode ? (
            <View style={{ height: selectionListPadding }} />
          ) : (
          <View>
            {filterOn && hiddenByPin > 0 && (
              <View style={styles.clearWrap}>
                <InlineAction
                  label={`Show ${hiddenByPin} not pinned`}
                  onPress={() => setPinnedOnly(false)}
                />
              </View>
            )}
            {aisleSortRoute !== 'unavailable' && unsortedCount > 0 && (
              <View style={styles.clearWrap}>
                <InlineAction
                  label={`Sort ${unsortedCount} into aisles`}
                  icon="sparkles-outline"
                  tint={colors.purpleText}
                  onPress={() => setAiMode('tidy')}
                />
              </View>
            )}
            {/* At the foot of the list for the same reason Clear is: you
                reach for it when you're done, not mid-shop. Gated on there
                being *some* read available: with an API key the model reads the
                paper, and without one Vision still reads it on device. With
                neither, the button would open a sheet that can only
                apologise. */}
            {receiptRoute !== 'unavailable' && listCount > 0 && !featureHidden('receiptImport', simpleMode) && (
              <View style={styles.clearWrap}>
                <InlineAction
                  label="Scan a receipt"
                  icon="receipt-outline"
                  onPress={() => openReceipt('list')}
                />
              </View>
            )}
            {listCount > 0 && (
              <View style={styles.clearWrap}>
                <InlineAction
                  label="Clear the list"
                  icon="trash-outline"
                  variant="neutral"
                  onPress={confirmClear}
                  style={styles.clearButton}
                />
              </View>
            )}
            <View style={{ height: tabBarHeight + FAB_SIZE + spacing.xl }} />
          </View>
          )
        }
        ListEmptyComponent={
          <EmptyState
            icon="cart-outline"
            title="Nothing on the list"
            subtitle={
              catalogCount > 0
                ? 'Browse your catalog, or start typing to find an item.'
                : 'Tap + to add an item, or hold it for more ways to add. Paste a list to add one item per line.'
            }
            actionLabel={catalogCount > 0 ? 'Browse catalog' : 'Add an item'}
            onAction={catalogCount > 0 ? () => setCatalogOpen(true) : () => setAddOpen(true)}
            bottomOffset={tabBarHeight}
          />
        }
      />
      </FabDropZoneProvider>
      </PaintSelectionProvider>

      {/* The bulk bar sits where the button does, and adding an item isn't
          something you're doing mid-selection anyway. */}
      {!selectionMode && (
        <AddGroceryFabWithDropLabel
          channel={fabIntentChannel}
          items={addMenuItems}
          onSelect={handleAddMenuSelect}
          // A tap always puts the item on the list, unticked. "Add to cart" is a
          // hold away: `shopping` is true for any ticked row, so a cart left over
          // from days ago used to turn every tap into "already bought".
          tapKey="item"
          accessibilityLabel="Add groceries"
          drag={fabDrag}
          dragHint="Drop on the list to add an item there. Drop on the button to cancel."
        />
      )}

      {selectionMode && (
        <ListBulkBar
          selectedCount={selectedIds.size}
          totalCount={selectableItemIds.length}
          category={{
            title: 'Move to aisle',
            noun: 'an aisle',
            options: aisleOrder,
            onSet: handleBulkSetAisle,
            onCreate: name => addAisle(name),
            allowNone: false,
          }}
          actions={[
            {
              key: 'check',
              icon: allSelectedChecked ? 'ellipse-outline' : 'checkmark-circle',
              label: allSelectedChecked ? 'Uncheck' : 'Check',
              onPress: handleBulkCheck,
            },
            { key: 'remove', icon: 'remove-circle', label: 'Remove', onPress: handleBulkRemove },
          ]}
          onSelectAll={() => selectAll(selectableItemIds)}
          onDeselectAll={deselectAll}
          onCancel={exitSelection}
          bottomInset={tabBarHeight}
          onHeightChange={setBulkBarHeight}
        />
      )}

      <LazySheet open={addOpen}>
        <GroceryAddSheet
          visible={addOpen}
          onClose={closeAdd}
          seedAisle={addSeedAisle}
          intoCart={addIntoCart}
          onAdded={addIntoCart ? handleAddedToCart : handleItemsAdded}
        />
      </LazySheet>
      <LazySheet open={catalogOpen}>
        <GroceryCatalogSheet visible={catalogOpen} onClose={() => setCatalogOpen(false)} />
      </LazySheet>
      <LazySheet open={groupMenuOpen}>
        <GroceryGroupMenu
          visible={groupMenuOpen}
          onClose={() => setGroupMenuOpen(false)}
          value={lens}
          onChange={setGroceryGroupBy}
          storeDisabled={away}
          anchor={groupMenuAnchor}
        />
      </LazySheet>
      <LazySheet open={aislesOpen}>
        <GroceryAislesSheet visible={aislesOpen} onClose={() => setAislesOpen(false)} />
      </LazySheet>
      <LazySheet open={tidyOpen}>
        <TidyCatalogSheet visible={tidyOpen} onClose={() => setTidyOpen(false)} />
      </LazySheet>
      <ScreenSettingsSheet
        {...screenSettings.sheet}
        extraRows={[
          {
            id: 'aisles',
            label: 'Aisles, stores and sorting',
            onPress: () => setAislesOpen(true),
          },
          {
            id: 'tidy',
            label: 'Tidy catalog',
            hint: 'Brand names, package labels and repeats',
            onPress: () => setTidyOpen(true),
          },
        ]}
      />
      <LazySheet open={listSheetOpen}>
        <GroceryListSheet visible={listSheetOpen} onClose={() => setListSheetOpen(false)} />
      </LazySheet>

      {/* Scanning or photographing a receipt, then finishing the trip: one sheet
          that crossfades between them, not each sliding down before the next
          slides up. See `SheetFlow`. A receipt raised from the finish sheet
          is not a stage: it sits over a finish sheet that stays up, so it
          renders in that sheet's `overlays` instead (see `receiptHost`). */}
      <LazySheet open={scanOpen || finishOpen || (receiptOpen && receiptHost === 'list')}>
        <SheetFlow
          name="Finish shopping"
          visible={scanOpen || finishOpen || (receiptOpen && receiptHost === 'list')}
        >
          <FinishShoppingSheet
            visible={finishOpen}
            checkedCount={checkedCount}
            leftover={leftover}
            purchased={purchased}
            away={away}
            seedShopId={receiptSeed?.shopId}
            seedPriceText={receiptSeed?.priceText}
            seedPurchasedAt={receiptSeed?.purchasedAt}
            seedStamp={receiptSeed?.stamp}
            seedFrozenIds={scanFrozenIds}
            // Gated for the reason the list's own button is: with neither a key
            // nor an on-device read, the action opens a sheet that can only
            // apologise.
            onScanReceipt={receiptRoute !== 'unavailable' && !featureHidden('receiptImport', simpleMode)
              ? () => openReceipt('finish')
              : undefined}
            onClose={() => {
              setFinishOpen(false);
              setReceiptSeed(null);
            }}
            onFinished={handleFinished}
            overlays={shownReceiptHost === 'finish' ? receiptSheet : null}
          />
          <BarcodeScanSheet
            visible={scanOpen}
            context="shopping"
            onClose={() => setScanOpen(false)}
            onApply={handleScanApply}
          />
          {shownReceiptHost === 'list' && receiptSheet}
        </SheetFlow>
      </LazySheet>
      <LazySheet open={lookupOpen}>
        <ScanLookupSheet visible={lookupOpen} onClose={() => setLookupOpen(false)} />
      </LazySheet>
      <LazySheet open={tripOpen}>
        <ShoppingTripSheet
          visible={tripOpen}
          onClose={() => setTripOpen(false)}
          onCreate={createGroceryTasks}
          onStart={handleStartTrip}
          intent="start"
        />
      </LazySheet>
      <LazySheet open={substitutesForId !== null}>
        <SubstituteSheet
          visible={substitutesForId !== null}
          itemId={substitutesForId}
          onSwap={subId => {
            if (substitutesForId) handleSwapForSubstitute(substitutesForId, subId);
          }}
          onClose={() => setSubstitutesForId(null)}
        />
      </LazySheet>
      {/* A sheet over the list, unless there is room for it beside it (below). */}
      {!twoPane && (
        <LazySheet open={editingId !== null}>
          {itemSheet(false)}
        </LazySheet>
      )}
      {/* Choosing a recipe, then adding it to the list or importing it with AI:
          one sheet that crossfades. `GroceryAISheet` is also opened on its own
          for the tidy-up, which is simply a flow of one. */}
      <LazySheet open={aiMode !== null || recipeSourceOpen || recipeToAdd !== null}>
        <SheetFlow
          name="Add a recipe"
          visible={aiMode !== null || recipeSourceOpen || recipeToAdd !== null}
        >
          <RecipeSourceSheet
            visible={recipeSourceOpen}
            allowAIImport={canImportRecipe}
            onPickSaved={recipe => {
              setRecipeSourceOpen(false);
              setRecipeToAdd(recipe);
            }}
            onImportWithAI={() => {
              setRecipeSourceOpen(false);
              setAiMode('recipe');
            }}
            onClose={() => setRecipeSourceOpen(false)}
          />
          <RecipeToListSheet
            visible={recipeToAdd !== null}
            recipe={recipeToAdd}
            onClose={() => setRecipeToAdd(null)}
          />
          <GroceryAISheet
            visible={aiMode !== null}
            mode={aiMode ?? 'tidy'}
            onClose={() => setAiMode(null)}
          />
        </SheetFlow>
      </LazySheet>
      {pullSearch.sheet}
    </View>
  );

  return (
    <TwoPane
      list={screenBody}
      detail={(
        <>
          {editingId === null && (
            <EmptyState
              icon="cart-outline"
              title="Pick an item"
              subtitle="Tap the ellipsis on an item to edit it here."
            />
          )}
          {twoPane && itemSheet(true)}
        </>
      )}
    />
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    list: {
      flexGrow: 1,
      paddingTop: spacing.xs,
    },
    // Full height, and none of the list's padding, so the empty state's
    // `flex: 1` centres on the same line it does everywhere else.
    emptyContainer: { flexGrow: 1 },
    dropSlot: {
      // Matches GroceryRow's own card geometry, so the gap that opens is
      // exactly the shape of the row about to land in it.
      marginHorizontal: spacing.md,
      marginVertical: spacing.xxs,
      borderRadius: radius.md,
      backgroundColor: colors.bgSecondary,
      opacity: 0.55,
    },
    sectionHeader: {
      paddingHorizontal: spacing.md + spacing.xs,
      paddingTop: spacing.md,
      paddingBottom: spacing.xs,
    },
    groupSectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md + spacing.xs,
      paddingTop: spacing.md,
      paddingBottom: spacing.xs,
    },
    groupSectionHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xsm,
    },
    cartHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md + spacing.xs,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xs,
    },
    clearWrap: {
      alignItems: 'center',
      marginTop: spacing.lg,
    },
    // Same fix as FinishShoppingSheet's "New store" pill: this sits directly
    // on the screen's root colors.bg rather than a card, where the default
    // neutral tint (bgTertiary) is nearly indistinguishable from it.
    clearButton: { backgroundColor: colors.bgSecondary },
    sectionTitle: {
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      color: colors.textSecondary,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
    },
  });
}
