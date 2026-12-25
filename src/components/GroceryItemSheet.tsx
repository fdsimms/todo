// The grocery item sheet: name, quantity, aisle, shops, price, substitutes,
// either/or. One component of ~910 lines, so grep a landmark rather than
// reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// The open-ended pill grids here go through PillGroup, which caps itself past
// eight; see docs/arch/groceries.md for what aisles, shops and substitutes mean.
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { LazySheet } from './LazySheet';
import {
  format } from 'date-fns/format';
import {
  Keyboard,
  type TextInput,
  Platform,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  type LayoutChangeEvent,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { useTaskStore } from '../store/useTaskStore';
import { describeSupplyStock, suppliesStockedFrom } from '../utils/supply';
import { recipeLedgerFor } from '../utils/recipeSources';
import { useColors } from '../theme/ThemeContext';
import {
  spacing,
  radius,
  font,
  fontWeight,
  border,
  iconSize,
  interaction,
  type Colors,
} from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { recipesUsingIngredient } from '../utils/recipeComponents';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { SheetHeader } from './SheetHeader';
import { deletedItemSnapshot, type DeletedItemSnapshot } from '../utils/groceryItemWrite';
import { SheetHeaderButton } from './SheetHeaderButton';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { ItemDisposalOffer } from './ItemDisposalOffer';
import { ProductRatingOffer } from './ProductRatingOffer';
import { describeDisposalHistory } from '../utils/itemDisposal';
import { SearchField } from './SearchField';
import { CollapsibleField } from './CollapsibleField';
import { NutritionPanelSheet } from './NutritionPanelSheet';
import { NutritionSearchSheet } from './NutritionSearchSheet';
import { describeFoodPanel, describePanelFigures } from '../utils/foodNutrition';
import { activeLimits } from '../utils/nutritionTargets';
import { InlineAction } from './InlineAction';
import { HelpText } from './HelpText';
import { PillGroup, type PillGroupOption } from './PillGroup';
import { Toggle } from './Toggle';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { editorSearchTerms, matchesEditorQuery, filterEditorRows, type EditorSearchable } from '../utils/editorSearch';
import { describeShops, shopsForItem, unavailableShopsFor, linksForItem } from '../utils/groceryShops';
import { describeSubstituteLink, describeSubstitutes, substitutesFor } from '../utils/itemSubs';
import { describeForgetLoss } from '../utils/groceryFacts';
import { genericNameSuggestions } from '../utils/itemVarieties';
import { groceryNameKey } from '../utils/groceryParse';
import { describeFoodKinds, FOOD_KINDS, FOOD_KIND_LABELS, foodKindsOf } from '../utils/foodKinds';
import { SHOP_NAME_TAKEN, renameClash } from '../utils/groceryItemWrite';
import { entryFor } from '../utils/groceryLists';
import { SubstituteSheet } from './SubstituteSheet';
import { featureHidden, groceryRowShown } from '../utils/simpleMode';
import { ProductSheet } from './ProductSheet';
import {
  RATING_LABELS,
  describeProduct,
  describeProductPurchases,
  preferredProductOf,
  productsForItem,
} from '../utils/groceryProduct';
import { MergeItemSheet } from './MergeItemSheet';
import {
  cheapestShopFor,
  describePriceContext,
  describePriceStanding,
  describeShopPrices,
  formatPriceInput,
  lastPriceFor,
  parsePriceInput,
  priceStandingFor,
  priceToInput,
  shopPricesFor,
} from '../utils/groceryPrice';
import {
  defaultOnHandUntil,
  isRunningLow,
  OUT_OF_IT_UNTIL,
  probablyHaveReason,
  productHaveReason,
} from '../utils/grocerySuggest';
import { describeExpiry, expiryDaysFromNow, expiryKeyFor, liveExpiresAt } from '../utils/groceryShelfLife';
import { wantsUseUpTask } from '../utils/groceryExpiry';
import { dayKeyToDate } from '../utils/dateUtils';
import { useSettingsStore } from '../store/useSettingsStore';
import { CountStepper } from './CountStepper';
import { useFilterField } from '../hooks/useFilterField';
import {
  GROCERY_EXPIRY_DAYS_MAX,
  GROCERY_BRAND_MAX_LENGTH,
  GROCERY_VARIANT_MAX_LENGTH,
  GROCERY_NAME_MAX_LENGTH,
  GROCERY_QUANTITY_MAX_LENGTH,
  RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH,
  isPortionBox,
} from '../types';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';
import { FactLines, FactRow } from './FactLines';

/** "10000.00" — the widest thing GROCERY_PRICE_MINOR_MAX allows. */
const PRICE_INPUT_MAX_LENGTH = 8;

/**
 * The price field edits one target at a time — the item's own price, or one
 * store's. This keys the first; a store keys itself by id.
 */
const ITEM_PRICE_KEY = 'item';

/**
 * The Pantry field's collapsed summary with a frozen portion said after the
 * item's own state ("Marked on hand, some frozen"), or alone when the item
 * has nothing of its own to say. Undefined in, undefined out, so an item with
 * neither still reads "Automatic".
 */
function withFrozenPortion(summary: string | undefined, portionFrozen: boolean): string | undefined {
  if (!portionFrozen) return summary;
  return summary ? `${summary}, some frozen` : 'Some in the freezer';
}

/** The collapsible fields in the "More" card, in the order they render. */
export type CollapsibleFieldKey = 'products' | 'aisle' | 'stores' | 'pantry' | 'useBy' | 'substitutes' | 'otherNames' | 'varietyOf' | 'foodKinds' | 'usedIn' | 'nutrition';

interface Props {
  visible: boolean;
  itemId: string | null;
  onClose: () => void;
  /** Closes the sheet and opens the recipe this item came from. */
  onOpenRecipe?: (recipeId: string) => void;
  /**
   * Closes the sheet and opens the Settings row that fixes a nutrition
   * search error — see the note on `NutritionSearchSheet`'s own
   * `onOpenSettings`. Required, since this sheet always has a food-search
   * error to hand off once its own `NutritionSearchSheet` hits one.
   */
  onOpenSettings: (entryId: string) => void;
  /**
   * Whether that recipe is still there. The pointer is a snapshot and doesn't
   * cascade, so a row can outlive it — in which case the line stays as the
   * plain caption it always was rather than becoming a button to nowhere.
   */
  recipeExists?: (recipeId: string) => boolean;
  /**
   * Which picker is already open when the sheet appears. Only for callers whose
   * whole reason for opening the sheet is that field — KitchenScreen, where the
   * row you tapped is a pantry row and "Out of it" is what you came to say.
   * Left closed by default: a long-press from the list has no such subject, and
   * a sheet that opens with a section unfolded for no reason is the progressive
   * disclosure these editors exist to avoid.
   */
  initialField?: CollapsibleFieldKey;
  /** Drawn in place as the second pane beside the list (`TwoPane`), not as a sheet over it. */
  inline?: boolean;
}

/**
 * Everything about one item that isn't "do I need it". Reached by long-press,
 * which is also where the single destructive action lives — there is no undo
 * anywhere in groceries, so deleting a catalog row is behind a confirm rather
 * than on a swipe.
 */
// Memoized: a screen keeps it mounted once opened (LazySheet), and without this
// every render of the grocery list, each check-off among them, re-rendered the
// closed sheet and its fifty-odd store reads.
export const GroceryItemSheet = React.memo(GroceryItemSheetBody);

function GroceryItemSheetBody({
  visible, itemId, onClose, onOpenRecipe, onOpenSettings, recipeExists, initialField, inline = false,
}: Props) {
  // ==== store bindings ====
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: !inline });

  const liveItem = useGroceryStore(s => (itemId ? s.items.find(i => i.id === itemId) ?? null : null));
  // Held through the dismissal (useSheetSubject), as ProductSheet and
  // MergeItemSheet hold theirs. The caller clears the id in the same commit
  // that closes the sheet, and a merge deletes this row before closing it:
  // read live, the sheet swapped its whole body (the nested Product,
  // Substitute, Merge and Nutrition sheets included) for an empty one while
  // they were still presented, which is the freeze SheetModal's ordering is
  // there to prevent, and slid down blank on every close.
  const item = useSheetSubject(liveItem);
  // On the list being viewed, which is the one "Remove from list" acts on.
  // `item.onList` is "in any trolley", so milk on the home list offered a
  // Remove on the Airbnb list that closed the sheet and changed nothing.
  const onViewedList = useGroceryStore(s => (
    itemId ? entryFor(s.listEntries, itemId, s.activeListId) !== null : false
  ));
  const clearChoice = useGroceryStore(s => s.clearChoice);
  const setItemNutrition = useGroceryStore(s => s.setItemNutrition);
  const nutritionTargets = useSettingsStore(useShallow(s => s.nutritionTargets));
  const nutritionLimits = useSettingsStore(useShallow(s => s.nutritionLimits));
  const limitFigures = describePanelFigures(item?.nutrition ?? null, activeLimits(nutritionTargets, nutritionLimits));
  // Named siblings, live ones only — the same read GroceryScreen does for the
  // row caption. Shown as chips below the hint rather than joined into it, so
  // the actual alternatives are visible rather than described.
  const alternativeNames = useGroceryStore(useShallow(s => {
    if (!item?.choiceGroup) return [];
    return s.items
      .filter(i => i.id !== item.id && i.choiceGroup === item.choiceGroup && i.onList)
      .map(i => i.name);
  }));
  // The reverse of sourceRecipeTitle below: not where this row was first
  // created from, but every recipe that calls for it right now. See
  // recipesUsingIngredient.
  const recipes = useRecipeStore(useShallow(s => s.recipes));
  const usedInRecipes = useMemo(
    () => (item ? recipesUsingIngredient(item.nameKey, recipes) : []),
    [item, recipes]
  );
  const aisleOrder = useGroceryStore(useShallow(s => s.aisleOrder));
  const renameItem = useGroceryStore(s => s.renameItem);
  const setQuantity = useGroceryStore(s => s.setQuantity);
  const setNote = useGroceryStore(s => s.setNote);
  const setProductStrict = useGroceryStore(s => s.setProductStrict);
  const setProductUnavailable = useGroceryStore(s => s.setProductUnavailable);
  const setPreferredProduct = useGroceryStore(s => s.setPreferredProduct);
  const setAisle = useGroceryStore(s => s.setAisle);
  const addAisle = useGroceryStore(s => s.addAisle);
  const setOnHandUntil = useGroceryStore(s => s.setOnHandUntil);
  const markOutOfMany = useGroceryStore(s => s.markOutOfMany);
  const addExistingMany = useGroceryStore(s => s.addExistingMany);
  const setStaple = useGroceryStore(s => s.setStaple);
  const setFrozen = useGroceryStore(s => s.setFrozen);
  const freezePortion = useGroceryStore(s => s.freezePortion);
  const setProductFrozen = useGroceryStore(s => s.setProductFrozen);
  const markProductsOutOf = useGroceryStore(s => s.markProductsOutOf);
  const addManyToPantry = useGroceryStore(s => s.addManyToPantry);
  const setOpened = useGroceryStore(s => s.setOpened);
  const setRunningLow = useGroceryStore(s => s.setRunningLow);
  const setExpiresAt = useGroceryStore(s => s.setExpiresAt);
  const setShelfLifeDays = useGroceryStore(s => s.setShelfLifeDays);
  const setVarietyOfKey = useGroceryStore(s => s.setVarietyOfKey);
  const setFoodKinds = useGroceryStore(s => s.setFoodKinds);
  const setOtherNames = useGroceryStore(s => s.setOtherNames);
  const setUseUpTask = useGroceryStore(s => s.setUseUpTask);
  const setItemPrice = useGroceryStore(s => s.setItemPrice);
  const clearItemShopPrice = useGroceryStore(s => s.clearItemShopPrice);
  const useUpTasksEnabled = useSettingsStore(s => s.groceryUseUpTasks);
  const currencySymbol = useSettingsStore(s => s.currencySymbol);
  const runningLowAddsToListSetting = useSettingsStore(s => s.runningLowAddsToList);
  // Chosen here for this item; undefined follows the setting.
  const [lowAddsToListChoice, setLowAddsToListChoice] = useState<boolean | undefined>(undefined);
  // "Out of it" has no setting behind it: the switch starts off and only lasts
  // while the sheet is open.
  const [outAddsToList, setOutAddsToList] = useState(false);
  const runningLowAddsToList = lowAddsToListChoice ?? runningLowAddsToListSetting;
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const removeFromListMany = useGroceryStore(s => s.removeFromListMany);
  const addExisting = useGroceryStore(s => s.addExisting);
  // The list "Add to list" puts it on: the one being viewed, as Remove's is.
  // Named when it isn't the home list, since this sheet also opens from the
  // Pantry, where nothing on screen says which list is open.
  const viewedListName = useGroceryStore(s => (
    s.activeListId === null ? null : s.lists.find(l => l.id === s.activeListId)?.name ?? null
  ));
  const deleteItem = useGroceryStore(s => s.deleteItem);
  const shops = useGroceryStore(useShallow(s => s.shops));
  const itemShops = useGroceryStore(useShallow(s => s.itemShops));
  const linkItemShop = useGroceryStore(s => s.linkItemShop);
  const unlinkItemShop = useGroceryStore(s => s.unlinkItemShop);
  const markItemsUnavailable = useGroceryStore(s => s.markItemsUnavailable);
  const clearItemUnavailable = useGroceryStore(s => s.clearItemUnavailable);
  const addShop = useGroceryStore(s => s.addShop);
  const items = useGroceryStore(useShallow(s => s.items));
  // The tasks this row keeps stocked, for the provenance line under the name.
  // Read through a selector rather than off the whole task list so the sheet
  // doesn't re-render on every unrelated task write — the sheet is mounted for
  // as long as it's open, and Today writes constantly.
  const stockedFor = useTaskStore(
    useShallow(s => (item ? suppliesStockedFrom(item.id, s.tasks) : []))
  );
  const itemSubs = useGroceryStore(useShallow(s => s.itemSubs));
  const itemProducts = useGroceryStore(useShallow(s => s.itemProducts));

  const [name, setName] = useState('');
  const [quantity, setQuantityText] = useState('');
  // ==== local state (the draft fields, and which section is open) ====
  const [note, setNoteText] = useState('');
  // Which price the field is editing: null is the item's own ("any store"),
  // else the store's id. The stores are the item's linked ones — see
  // priceTargetOptions.
  const [priceTarget, setPriceTarget] = useState<string | null>(null);
  // What's been typed, per target, buffered until Save. A map rather than one
  // string because switching stores mid-edit must neither commit what was
  // typed (Cancel has to mean cancel) nor throw it away. A key absent means
  // untouched and the stored price shows through; '' means the user emptied
  // it, which is how a price is taken back.
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({});
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameCollisionId, setNameCollisionId] = useState<string | null>(null);
  // Which substitute sheet is up, if any: 'add' opens the picker, an item id
  // opens that link for review. Null closes it.
  const [subSheet, setSubSheet] = useState<'add' | string | null>(null);
  // Same shape as subSheet above: 'add' opens a blank product, an id opens
  // that one for review. Null closes it.
  const [productSheet, setProductSheet] = useState<'add' | string | null>(null);
  const [mergeSheetOpen, setMergeSheetOpen] = useState(false);
  // One picker open at a time, like every other editor in the app — see the
  // progressive-disclosure note in CLAUDE.md.
  const [openField, setOpenField] = useState<CollapsibleFieldKey | null>(null);
  const [nutritionSearchOpen, setNutritionSearchOpen] = useState(false);
  const [nutritionPanelOpen, setNutritionPanelOpen] = useState(false);

  // Field search — TaskEditor's magnifier, ported: sixteen fields is a lot to
  // scan for "where's expiry" when the sheet calls it Use by. Off by default
  // and behind the header icon, so an item nobody is searching looks exactly
  // as it did.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchFilter = useFilterField();
  const searchQuery = searchFilter.query;
  const searchTerms = useMemo(
    () => (searchOpen ? editorSearchTerms(searchQuery) : []),
    [searchOpen, searchQuery]
  );
  const searching = searchTerms.length > 0;
  const toggleSearch = () => {
    haptics.tap();
    animateLayout();
    setSearchOpen(open => !open);
    searchFilter.clear();
  };
  // Where `initialField`'s section actually lands once it's laid out — the
  // card and the field within it each report their own y through onLayout,
  // and the field the caller asked for isn't visible on a card this long
  // (Aisle/Stores/Pantry/Use by/Substitutes stacked below Name/Brand/
  // Variant/Quantity/Price/Note) without scrolling to it ourselves.
  // null, not 0: a child's onLayout isn't guaranteed to fire after its
  // parent's, so 0 would read as "the card starts at the top" and scroll to
  // the wrong offset if the field's own callback lands first.
  const openingSnapshotRef = useRef<DeletedItemSnapshot | null>(null);
  const cardYRef = useRef<number | null>(null);
  const fieldYRefs = useRef<Partial<Record<CollapsibleFieldKey, number>>>({});
  const pendingScrollField = useRef<CollapsibleFieldKey | null>(null);

  const maybeScrollToInitialField = () => {
    const field = pendingScrollField.current;
    if (!field || cardYRef.current === null) return;
    const fieldY = fieldYRefs.current[field];
    if (fieldY === undefined) return;
    const y = Math.max(0, cardYRef.current + fieldY - spacing.md);
    keyboardScroll.ref.current?.scrollTo?.({ y, animated: false });
    pendingScrollField.current = null;
  };

  useEffect(() => {
    if (visible && item) {
      // What Cancel puts back. Every field here saves as it is edited, so the
      // way to undo a visit is to remember how the row looked on arrival.
      const st = useGroceryStore.getState();
      openingSnapshotRef.current = deletedItemSnapshot(item.id, {
        items: st.items, entries: st.listEntries, boxes: st.itemProducts,
        shopLinks: st.itemShops, subLinks: st.itemSubs, aliases: st.storeAliases,
        aisleOverrides: st.aisleOverrides,
      });
      setName(item.name);
      setQuantityText(item.quantity ?? '');
      setNoteText(item.note);
      setPriceTarget(null);
      setPriceEdits({});
      setNameError(null);
      setOpenField(initialField ?? null);
      setSubSheet(null);
      cardYRef.current = null;
      fieldYRefs.current = {};
      pendingScrollField.current = initialField ?? null;
    }
  }, [visible, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ==== derived values and suggestions ====
  // Every box named under this item, preferred one first — the list the
  // Products field renders. Brand/variant suggestions are deliberately *not*
  // computed here any more: they were drawn from the whole catalog, which is
  // how "Siggi's" ended up offered under a loaf of bread. They now live in
  // ProductSheet, scoped to this item's own products, which is the only scope
  // a brand actually repeats in.
  const products = useMemo(
    () => (item ? productsForItem(item.id, itemProducts, item.preferredProductId) : []),
    [item, itemProducts]
  );
  const preferred = useMemo(
    () => (item ? preferredProductOf(item, itemProducts) : null),
    [item, itemProducts]
  );

  const toggleField = (field: CollapsibleFieldKey) =>
    setOpenField(current => (current === field ? null : field));
  const closeField = () => {
    animateLayout();
    setOpenField(null);
  };

  // Declared above the early return below: a hook after it runs only once an
  // item exists, so the sheet opening on a just-added item rendered more
  // hooks than the empty render before it.
  const quantityInputRef = useRef<TextInput>(null);
  const noteInputRef = useRef<TextInput>(null);

  if (!item) {
    // Only before the first item has arrived. Themed even though there's
    // nothing to show: an unstyled Modal defaults to a native white
    // background (#1618).
    return (
      <ItemSheetModal inline={inline} visible={visible} onRequestClose={onClose}>
        <View style={styles.root} />
      </ItemSheetModal>
    );
  }

  // This item's own store links. Every read of them below asks about this item
  // alone, and each was handed every link in the catalog to find them in: about
  // ten passes over all of them on each keystroke in one of this sheet's fields.
  const ownLinks = linksForItem(itemShops, item.id);
  const linkFor = (shopId: string) =>
    ownLinks.find(l => l.itemId === item.id && l.shopId === shopId) ?? null;

  // Every field below commits on its own, the moment it stops being edited —
  // matching the CollapsibleField pills further down, which have always
  // applied on tap. There is no longer a Save to defer to and nothing to
  // discard, so the header is a bare Done (see GroceryAislesSheet's own).
  //
  // renameItem refuses a collision rather than merging two catalog rows —
  // merging means choosing whose purchase history survives — so a rejected
  // rename leaves nameError showing and the item's stored name untouched;
  // the field itself keeps whatever was typed until it's corrected.
  // Return moves through the fields in the order they're drawn, so a run of
  // corrections is typed without reaching for the next field each time.
  const focusNext = (...refs: React.RefObject<TextInput | null>[]) => {
    const next = refs.find(r => r.current);
    if (next) next.current!.focus();
    else Keyboard.dismiss();
  };
  /** False when the name was refused, so Return stays on the field to fix it. */
  const commitName = (): boolean => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === item.name) { setNameError(null); setNameCollisionId(null); return true; }
    if (!renameItem(item.id, trimmed)) {
      const collision = renameClash(items, item.id, trimmed);
      setNameError(
        collision ? `That’s the same as ${collision.name} in your catalog.` : 'Another item already has that name.',
      );
      setNameCollisionId(collision?.id ?? null);
      haptics.error();
      return false;
    }
    setNameError(null);
    setNameCollisionId(null);
    setName(trimmed);
    return true;
  };
  // The store trims each of these, so the field shows the trimmed text.
  const commitQuantity = () => {
    if (quantity !== (item.quantity ?? '')) setQuantity(item.id, quantity);
    setQuantityText(quantity.trim());
  };
  const commitNote = () => {
    if (note !== item.note) setNote(item.id, note);
    setNoteText(note.trim());
  };
  // Scoped to one target rather than looping every buffered edit: unlike the
  // old Save, there's no longer a single moment that flushes the whole
  // priceEdits map, so each target has to commit for itself — on its own
  // field blurring, and (below) right before the picker switches which
  // target the one physical field is bound to. Anything that doesn't parse
  // ("4.9.9", a typo mid-correction) is left alone rather than cleared.
  const commitPrice = (key: string) => {
    const raw = priceEdits[key];
    if (raw === undefined) return;
    const shopId = key === ITEM_PRICE_KEY ? null : key;
    const link = shopId ? linkFor(shopId) : null;
    // A store unlinked in this same sheet since the price was typed has
    // nowhere to put it, and it isn't an item-level price either — the user
    // said which store it was.
    if (shopId && !link) return;
    const stored = shopId ? link!.lastPriceMinor : item.lastPriceMinor;
    const trimmed = raw.trim();
    const parsed = parsePriceInput(trimmed);
    if (!trimmed) {
      if (stored === null) return;
      // Clearing one store's number says nothing about the item — that's the
      // whole reason clearItemShopPrice exists next to setItemPrice.
      if (shopId) clearItemShopPrice(item.id, shopId);
      else setItemPrice(item.id, null);
      return;
    }
    if (parsed !== null && parsed !== stored) {
      setItemPrice(item.id, parsed, shopId);
    }
  };

  /**
   * Creating an aisle here always files this item into it: you're standing in
   * the item's aisle picker, so "Baby" with the item left in Other would be a
   * step that looks like it did nothing. addAisle hands back the existing name
   * on a collision, so typing one that's already there just selects it.
   */
  const handleCreateAisle = (aisleName: string) => {
    const created = addAisle(aisleName);
    if (!created) return 'That isn’t a usable aisle name.';
    setAisle(item.id, created);
    haptics.success();
    // Collapses like any other single-choice pick — the field's summary is
    // already showing the new aisle, which is the confirmation.
    closeField();
  };

  /**
   * Same reasoning as handleCreateAisle: you're here to say where this item can
   * be bought, so a store created from this sheet is linked to the item on the
   * spot rather than left to be found again from the Stores tab. addShop,
   * unlike addAisle, hands back null on a name collision rather than the
   * existing store — a store's identity is its id, not its name, so there's no
   * "you meant this one" to fall back to and the name has to be rejected.
   */
  const handleCreateShop = (shopName: string) => {
    const created = addShop(shopName);
    if (!created) return SHOP_NAME_TAKEN;
    linkItemShop(item.id, created.id);
    haptics.success();
    // No closeField: stores are multi-select, so you're probably not done.
  };

  const linkedShops = shopsForItem(item, ownLinks, shops);
  const linkedCounts = new Map(linkedShops.map(s => [s.shop.id, s.purchaseCount]));
  // Stores the user has said don't stock this — the third pill state, and the
  // only place in the app those claims can be seen and taken back.
  const notStocked = new Set(unavailableShopsFor(item.id, ownLinks, shops).map(s => s.id));
  const summary = describeShops(item, ownLinks, shops);
  const substitutes = substitutesFor(item.id, itemSubs, items);
  const substitutesSummary = describeSubstitutes(substitutes);

  // Prices: two lines, never more. What the stored number was for, and the
  // store-by-store list with the one comparison that's safe to state tagged
  // inside it. cheapestShopFor refuses on a single priced store, a tie, or
  // prices recorded for different quantities — in which case the list is shown
  // untagged, which is the honest answer and shows the reader why.
  const now = new Date();
  const priceContext = describePriceContext(item, now);
  const shopPrices = shopPricesFor(item.id, ownLinks, shops);
  const cheapest = cheapestShopFor(item.id, ownLinks, shops);
  const shopPriceLines = describeShopPrices(shopPrices, currencySymbol, cheapest?.shop.id ?? null);

  /**
   * Which stores the price field can be pointed at: the ones this item is
   * linked to, and no others. setItemPrice writes onto an *existing* link and
   * deliberately won't mint one — a price is not a claim that the shop stocks
   * it — so an unlinked store here would be a pill that silently did nothing.
   * Linking is one section down, which is where that claim belongs.
   *
   * A store marked as not stocking this is already dropped by shopsForItem, and
   * so is every price read: pricing a shelf you've said is empty has no answer
   * to show.
   */
  const activeTarget =
    priceTarget && linkedShops.some(s => s.shop.id === priceTarget) ? priceTarget : null;
  const priceKey = activeTarget ?? ITEM_PRICE_KEY;
  const targetShopName = linkedShops.find(s => s.shop.id === activeTarget)?.shop.name ?? null;
  // The target's *own* price, never a fallback: a field about to be written has
  // to show what's actually stored for what it's about to write (the same call
  // the unit-conversion note makes about editable fields). What it cost
  // elsewhere is the placeholder instead — a starting point that asserts
  // nothing until it's typed over, exactly as FinishShoppingSheet seeds its rows.
  const storedPrice = activeTarget ? linkFor(activeTarget)?.lastPriceMinor ?? null : item.lastPriceMinor;
  const price = priceEdits[priceKey] ?? (storedPrice === null ? '' : priceToInput(storedPrice));
  const priceHint = lastPriceFor(item, activeTarget, ownLinks);
  // The verdict on what's stored, judged against the run kept for whichever
  // target (item or store) the field is currently pointed at — never against
  // what's mid-edit in the field, which isn't a price yet.
  const priceStandingText = describePriceStanding(priceStandingFor(item, activeTarget, ownLinks));

  // Every field above commits on blur, but tapping Done (or the sheet being
  // dismissed some other way) doesn't guarantee a focused field has blurred
  // first — same race TaskEditor's save() guards against with
  // commitPendingChainItem/resolveLinkUrl. Flush every field explicitly
  // rather than trust that blur already ran.
  const handleDone = () => {
    // The held item can outlive its row (a merge deleted it); there is
    // nothing left to commit to.
    if (liveItem) {
      commitName();
      commitQuantity();
      commitNote();
      commitPrice(priceKey);
    }
    Keyboard.dismiss();
    onClose();
  };

  const handleCancel = () => {
    if (liveItem && openingSnapshotRef.current) {
      useGroceryStore.getState().restoreItemEdits(openingSnapshotRef.current);
    }
    Keyboard.dismiss();
    onClose();
  };

  const priceTargetOptions: PillGroupOption[] = [
    {
      key: ITEM_PRICE_KEY,
      label: 'Any store',
      // Never buried behind "N more" — it's the option meaning "I'm not saying
      // where", and the one the field defaults to.
      pinned: true,
      selected: activeTarget === null,
      accessibilityLabel: 'Last price at any store',
      onPress: () => {
        haptics.tap();
        commitPrice(priceKey);
        setPriceTarget(null);
      },
    },
    ...linkedShops.map(({ shop }) => ({
      key: shop.id,
      label: shop.name,
      selected: activeTarget === shop.id,
      accessibilityLabel: `Last price at ${shop.name}`,
      onPress: () => {
        haptics.tap();
        commitPrice(priceKey);
        setPriceTarget(shop.id);
      },
    })),
  ];

  // A future onHandUntil is an active "Got it"; OUT_OF_IT_UNTIL is an active
  // "Out of it"; anything else leaves the purchase reading deciding — see
  // GroceryItem.onHandUntil and grocerySuggest.probablyHaveReason.
  //
  // "Out of it" tests the sentinel rather than merely "in the past", which
  // this used to and which its own note claimed was the same thing (#1770).
  // It stopped being the same thing when trips started stamping windows that
  // lapse: a row bought last spring came to sit here with the negative pill
  // lit, reporting a claim nobody had made. Trips no longer write the column
  // at all, but rows stamped before that still carry the shape.
  const onHandFuture = !!item.onHandUntil && new Date(item.onHandUntil).getTime() >= Date.now();
  const onHandPast = item.onHandUntil === OUT_OF_IT_UNTIL;
  const frozen = !!item.frozenAt;
  const opened = !!item.openedAt;
  // A lapsed mark isn't an answer any more, so the pill reads unlit and a tap
  // marks it again (see `isRunningLow`).
  const runningLow = isRunningLow(item, new Date());
  const markGotIt = () => {
    haptics.tap();
    setOnHandUntil(item.id, defaultOnHandUntil(item, new Date()));
  };
  // Through markOutOfMany rather than the bare setter, so this pill and the
  // pantry list's ✕ are one action: both leave the same undo entry, and both
  // raise the same "how did it go?" question. A signal this rare shouldn't
  // depend on where the tap landed, which is the call CookRecap makes
  // about its own two entry points.
  const markOutOfIt = () => {
    haptics.tap();
    // The add goes first so the out answer (and its disposal question) is the
    // last action registered, the one a shake undoes. The home list, the scope
    // "Running low" and the pantry answer sheets join at.
    if (outAddsToList) addExistingMany([item.id], { listId: null });
    markOutOfMany([item.id]);
  };
  const clearOnHand = () => {
    haptics.tap();
    setOnHandUntil(item.id, null);
  };
  // ==== actions: saving fields back to the item ====
  const toggleStaple = () => {
    haptics.tap();
    setStaple(item.id, !item.isStaple);
  };
  const toggleFrozen = () => {
    haptics.tap();
    setFrozen(item.id, !item.frozenAt);
  };
  const toggleOpened = () => {
    haptics.tap();
    setOpened(item.id, !item.openedAt);
  };
  const toggleRunningLow = () => {
    haptics.tap();
    setRunningLow(item.id, !runningLow, { addToList: runningLowAddsToList });
  };

  // "Freeze some" (#2925): part of a pack in the freezer while the rest stays
  // out on its own clock, written as the item's one portion box rather than
  // the item's own freezer bit — see ItemProduct.isPortion. Three states for
  // the line under the pills: in the freezer, back out of it, or not yet.
  // The offer needs the item to be on hand in its own right (a portion is
  // *some* of something) and not frozen whole, which already says more.
  const portion = itemProducts.find(p => p.itemId === item.id && isPortionBox(p)) ?? null;
  const portionFrozen = !!portion?.frozenAt && productHaveReason(portion, new Date()) !== null;
  const portionThawed = !!portion && !portion.frozenAt && productHaveReason(portion, new Date()) !== null;
  const canFreezeSome = !frozen && !portionFrozen && !portionThawed
    && probablyHaveReason(item, new Date(), itemProducts) !== null;
  const freezeSome = () => {
    haptics.tap();
    freezePortion(item.id);
  };
  // A new packet, through the receipt's own path: the old packet's opened,
  // frozen and running low marks go, along with the list entry running low made.
  const boughtMore = () => {
    haptics.success();
    addManyToPantry([item.name], undefined, undefined, undefined, { acquired: true });
  };
  const takePortionOut = () => {
    if (!portion) return;
    haptics.tap();
    setProductFrozen(portion.id, false);
  };
  const portionUsedUp = () => {
    if (!portion) return;
    haptics.tap();
    markProductsOutOf([portion.id]);
  };

  // The stepper talks in days from today and the row stores a day; a date
  // survives the app being closed for a week, where "5 days" would quietly
  // mean five days from whenever you next looked. Same conversion
  // keepUntilKeyFor/keepDaysBetween do for a leftover.
  //
  // While the item is on hand this is a real countdown (expiresAt); while
  // it isn't, there's nothing to count down from yet, so the stepper reads
  // and writes the remembered shelf life instead — see
  // GroceryItem.shelfLifeDays for why a purchase is what activates it.
  //
  // "On hand" is probablyHaveReason, the same test the Pantry screen draws its
  // rows from, not a live "Got it" alone. A trip stamps expiresAt without
  // touching onHandUntil, so reading the mark alone left a bag of spinach
  // bought yesterday editing its shelf life rather than its date. And the
  // column outlives the purchase (docs/arch/groceries.md, "Membership is
  // pantryEntries"), so the date is only ever shown off a row this vouches
  // for: shown on an item you've since used up, last month's "Mar 4 · 12 days
  // past" read as a deadline for something you don't have (#1718).
  //
  // Frozen counts as "nothing to count down from", which is the whole point of
  // the freezer: the stepper would otherwise write a date that liveExpiresAt
  // immediately suspends, so the number on screen would be one the app has
  // undertaken to ignore. Editing the shelf life is the useful thing to be
  // doing here anyway — that's the window setFrozen hands back on the thaw.
  const countingDown = !frozen && probablyHaveReason(item, new Date(), itemProducts) !== null;
  const expiryDays = countingDown
    // On hand with no date yet, the summary reads "Keeps N days" off the
    // remembered shelf life, so the stepper opens on that same N rather than
    // on None.
    ? (item.expiresAt ? expiryDaysFromNow(item.expiresAt, new Date()) : item.shelfLifeDays)
    : item.shelfLifeDays;
  const pickExpiryDays = (days: number | null) => {
    haptics.tap();
    setShelfLifeDays(item.id, days);
    if (countingDown) {
      setExpiresAt(item.id, days === null ? null : expiryKeyFor(new Date(), days));
    }
  };
  // Whether this item gets a task, as the store will decide it — not whether
  // one exists right now. A task completed this morning shouldn't make the row
  // read as though the item had been opted out of.
  const hasUseUpTask = wantsUseUpTask(item, useUpTasksEnabled);

  /**
   * One pill, three states, cycled by tapping: nothing → *you get it here* →
   * *they don't have it* → nothing.
   *
   * A cycle rather than two controls because the states are answers to one
   * question, and the field's hint spells the order out — the alternative was a
   * second grid of the same stores, which is the exact thing PillGroup exists
   * to stop (~30 pills pushing the name and quantity off the sheet).
   *
   * The one branch that isn't a plain step is a store with real purchases:
   * dropping those destroys a record, and groceries have no undo, so it asks —
   * and the ask is where "they've stopped stocking it" lives, since that's the
   * case where the history is worth keeping and the shelf is still empty.
   */
  const toggleShop = (shopId: string) => {
    const shopName = shops.find(s => s.id === shopId)?.name ?? 'this store';

    // Third state → back to nothing. clearItemUnavailable keeps any purchases
    // and drops a row that was only ever the claim.
    if (notStocked.has(shopId)) {
      haptics.tap();
      clearItemUnavailable(item.id, shopId);
      return;
    }

    const count = linkedCounts.get(shopId);
    if (count === undefined) {
      haptics.tap();
      linkItemShop(item.id, shopId);
      return;
    }
    if (count === 0) {
      haptics.tap();
      markItemsUnavailable([item.id], shopId);
      return;
    }
    Alert.alert(
      `${shopName} and ${item.name}`,
      `${count} ${count === 1 ? 'purchase' : 'purchases'} recorded here. Forgetting them can’t be undone, and the item and its overall count stay.`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          // The common case by far, and it keeps everything: the shop did sell
          // it to you, and has stopped.
          text: 'They don’t have it now',
          onPress: () => {
            markItemsUnavailable([item.id], shopId);
            haptics.tap();
          },
        },
        {
          text: 'Forget purchases',
          style: 'destructive',
          onPress: () => {
            unlinkItemShop(item.id, shopId);
            haptics.warning();
          },
        },
      ]
    );
  };

  const handleForgetItem = () => {
    // What else goes with the row, named from the data: a standing swap here
    // changes how every recipe shops, and a supply stocked from it stops
    // putting it on the list. See describeForgetLoss.
    const loss = describeForgetLoss(
      [item.id],
      { products: itemProducts, subs: itemSubs, aliases: useGroceryStore.getState().storeAliases },
      items,
      stockedFor.map(t => t.title),
    );
    confirmDelete({
      title: `Forget ${item.name}?`,
      message: `This removes it and its history from your catalog. You can undo it right after.${loss ? `\n\n${loss}` : ''}\n\nTo take it off this week’s list instead, use “Remove from list”.`,
      confirmLabel: 'Forget',
      // The undo puts it back; only a loss line (what else forgetting it
      // touches) is worth stopping to read first.
      undoable: !loss,
      onConfirm: () => {
        animateLayout();
        deleteItem(item.id, { undoable: true });
        haptics.warning();
        Keyboard.dismiss();
        onClose();
      },
    });
  };

  const aisleOptions: PillGroupOption[] = aisleOrder.map(aisle => ({
    key: aisle,
    label: aisle,
    selected: aisle === item.aisle,
    onPress: () => {
      haptics.tap();
      setAisle(item.id, aisle);
      closeField();
    },
  }));

  // "White onion is a kind of onion" — see GroceryItem.varietyOfKey. Options
  // are the item's own trailing words plus every generic already declared
  // (genericNameSuggestions), and the clearing pill is pinned so it's never
  // buried behind the cap.
  const varietySummary = item.varietyOfKey
    ? items.find(i => i.nameKey === item.varietyOfKey)?.name ?? item.varietyOfKey
    : undefined;
  const varietyOptions: PillGroupOption[] = [
    {
      key: '__not-a-variety__',
      label: 'Just itself',
      selected: !item.varietyOfKey,
      pinned: true,
      onPress: () => {
        haptics.tap();
        setVarietyOfKey(item.id, null);
        closeField();
      },
    },
    ...genericNameSuggestions(item, items).map(({ key, label }) => ({
      key,
      label,
      selected: key === item.varietyOfKey,
      onPress: () => {
        haptics.tap();
        setVarietyOfKey(item.id, key);
        closeField();
      },
    })),
  ];
  // Which of a recipe's blanks this can fill — see GroceryItem.foodKinds. A
  // tap files the whole list as the person's own, so a guess they half agree
  // with becomes an answer; "Go by the name" hands it back to the guess.
  const currentFoodKinds = foodKindsOf(item);
  const foodKindLabel = describeFoodKinds(currentFoodKinds);
  const foodKindSummary = foodKindLabel && item.foodKinds === undefined ? `${foodKindLabel} (guessed)` : foodKindLabel ?? undefined;
  const foodKindOptions: PillGroupOption[] = [
    {
      key: '__by-name__',
      label: 'Go by the name',
      selected: item.foodKinds === undefined,
      pinned: true,
      onPress: () => {
        haptics.tap();
        setFoodKinds(item.id, null);
      },
    },
    ...FOOD_KINDS.map(kind => {
      const on = currentFoodKinds.includes(kind);
      return {
        key: kind,
        label: FOOD_KIND_LABELS[kind],
        selected: on,
        onPress: () => {
          haptics.tap();
          setFoodKinds(item.id, on ? currentFoodKinds.filter(k => k !== kind) : [...currentFoodKinds, kind]);
        },
      };
    }),
  ];
  const handleCreateVariety = (name: string) => {
    const key = groceryNameKey(name);
    if (!key) return 'That isn’t a usable name.';
    if (key === item.nameKey) return 'An item can’t be a variety of itself.';
    haptics.success();
    setVarietyOfKey(item.id, key);
    closeField();
  };

  // "Kombu is another name for dashima" — see GroceryItem.otherNames. Each
  // existing name is a selected pill that removes itself when pressed; a new
  // one is typed into the field, and a refusal (the name is already another
  // item's) comes back as the field's message.
  const otherNames = item.otherNames ?? [];
  const otherNameOptions: PillGroupOption[] = otherNames.map(name => ({
    key: name,
    label: name,
    selected: true,
    onPress: () => {
      haptics.tap();
      setOtherNames(item.id, otherNames.filter(n => n !== name));
    },
  }));
  const handleAddOtherName = (name: string) => {
    const refused = setOtherNames(item.id, [...otherNames, name]);
    const mine = refused.find(r => r.name === name);
    if (mine) return mine.reason;
    haptics.success();
    return null;
  };

  const shopOptions: PillGroupOption[] = shops.map(shop => {
    const count = linkedCounts.get(shop.id);
    const active = count !== undefined;
    const absent = notStocked.has(shop.id);
    return {
      key: shop.id,
      label: shop.name,
      // Only an observed link shows a number. A count of 0 on a hand-marked
      // store reads as "never bought here", the opposite of what the tap meant.
      suffix: count ? ` ${count}` : undefined,
      selected: active,
      negative: absent,
      accessibilityLabel: absent
        ? `${shop.name}, marked as not stocking this. Tap to clear.`
        : active
          ? count === 0
            ? `${shop.name}, marked by you. Tap to say they don’t have it.`
            : `${shop.name}, bought here ${count} ${count === 1 ? 'time' : 'times'}. Tap for options.`
          : `${shop.name}. Tap to mark that you can get this here.`,
      onPress: () => toggleShop(shop.id),
    };
  });

  // The preferred product's own words, for the labels below. Null only when
  // there's no preference, in which case none of this renders.
  const wantedProduct = describeProduct(preferred);

  const productStrictOptions: PillGroupOption[] = [
    {
      key: 'strict',
      label: 'Only this one',
      selected: item.productStrict,
      accessibilityLabel: item.productStrict
        ? `Only ${wantedProduct}, on. Stores carrying a different one don’t count as having this. Tap to turn off.`
        : `Only ${wantedProduct}, off. Counts only stores recorded as carrying it. Tap to turn on.`,
      onPress: () => {
        haptics.tap();
        setProductStrict(item.id, !item.productStrict);
      },
    },
  ];

  /**
   * "Which stores haven't got it" — the claim, one pill per store, multi-select.
   *
   * Every store is offered, not just the linked ones: finding out a shop hasn't
   * got the one you want is a thing that happens at a shop you've never
   * recorded this item at. The ones already marked as not stocking the item at
   * all are left out, since that claim outranks this one and saying both is
   * contradictory.
   *
   * Deliberately a claim rather than a "which one do they carry" field. The app
   * can only ever know the product you last *got* somewhere, and a shelf holds
   * several at once, so a recorded product can never stand in for this — see
   * groceryShops.lacksWantedProduct.
   *
   * The claim is about the *preferred* product specifically, which is why these
   * pills only appear while there is one and why switching the preference
   * changes what they're marking. A claim made about Arnold's stays filed
   * against Arnold's rather than silently transferring to whatever you switch
   * to — see ItemShopLink.unavailableProductIds.
   */
  const productNegativeOptions: PillGroupOption[] = shops
    .filter(s => !notStocked.has(s.id))
    .map(shop => {
      const marked = preferred
        ? linkFor(shop.id)?.unavailableProductIds[preferred.id] !== undefined
        : false;
      return {
        key: shop.id,
        label: shop.name,
        selected: marked,
        negative: marked,
        accessibilityLabel: marked
          ? `${shop.name}, marked as not having ${wantedProduct}. Tap to clear.`
          : `${shop.name}. Tap to say they don’t have ${wantedProduct}.`,
        onPress: () => {
          haptics.tap();
          setProductUnavailable(item.id, shop.id, !marked);
        },
      };
    });

  const pantryOptions: PillGroupOption[] = [
    {
      key: 'staple',
      label: 'Always have it',
      selected: item.isStaple,
      accessibilityLabel: item.isStaple
        ? 'Always have it, marked as a staple. Tap to clear.'
        : 'Always have it, mark as a staple',
      onPress: toggleStaple,
    },
    {
      key: 'got',
      label: 'Got it',
      selected: onHandFuture,
      accessibilityLabel: onHandFuture
        ? 'Got it, marked on hand. Tap to clear.'
        : 'Got it, mark as on hand',
      onPress: onHandFuture ? clearOnHand : markGotIt,
    },
    // Between its two neighbours because that is literally what it means, and
    // the order of this row is the scale it sits on.
    {
      key: 'low',
      label: 'Running low',
      selected: runningLow,
      accessibilityLabel: runningLow
        ? 'Running low. Tap to clear.'
        : runningLowAddsToList
          ? 'Running low, mark as nearly out and add it to the list'
          : 'Running low, mark as nearly out',
      onPress: toggleRunningLow,
    },
    {
      key: 'out',
      label: 'Out of it',
      selected: onHandPast,
      accessibilityLabel: onHandPast
        ? 'Out of it, marked not on hand. Tap to clear.'
        : 'Out of it, mark as not on hand',
      onPress: onHandPast ? clearOnHand : markOutOfIt,
    },
    // In the Pantry field rather than beside Use by, where the clock it stops
    // lives: this is the field that answers "do I have it, and in what state",
    // it's the one the kitchen row opens straight into (`initialField`), and
    // these pills are independently toggled rather than a single-select — a
    // frozen thing is one you definitely have, not a fourth alternative to
    // "Got it".
    {
      key: 'frozen',
      label: 'In the freezer',
      selected: frozen,
      accessibilityLabel: frozen
        ? 'In the freezer. Tap to take it out and restart its shelf life.'
        : 'In the freezer, mark as frozen. Pauses the use-by date.',
      onPress: toggleFrozen,
    },
    {
      key: 'opened',
      label: 'Opened',
      selected: opened,
      accessibilityLabel: opened
        ? `Opened${item.openedAt ? ` ${format(new Date(item.openedAt), 'MMM d')}` : ''}. Tap to clear.`
        : 'Opened, mark as opened',
      onPress: toggleOpened,
    },
  ];

  const linkedNames = shops.filter(s => linkedCounts.has(s.id)).map(s => s.name);
  const notStockedNames = shops.filter(s => notStocked.has(s.id)).map(s => s.name);
  // Names, not a bare count: which shops is the fact, and the first one plus
  // "+3" fits the one line a collapsed field gets. Counting *stores* rather
  // than purchases, so this can't be read as a trip total — see describeShops.
  const plusMore = (names: string[]) =>
    names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;
  // A collapsed field shows one value, so the positives win the line when there
  // are any — where you *can* get it is the more useful half. An item with only
  // negatives would otherwise summarise as "Any", which is the one thing the
  // user has said it isn't.
  const storesSummary = linkedNames.length
    ? plusMore(linkedNames)
    : notStockedNames.length
      ? `Not ${plusMore(notStockedNames)}`
      : undefined;
  const usedInSummary = usedInRecipes.length ? plusMore(usedInRecipes.map(r => r.name)) : undefined;

  // Search visibility for the fields that render directly (not inside the
  // collapsible card below) — same shape as TaskEditor's titleVisible/
  // notesVisible: a row that isn't shown for this item at all (no expiry, not
  // on the list) stays hidden search or not, so it never inflates the count.
  const nameVisible = !searching
    || matchesEditorQuery({ key: 'name', label: 'Name', keywords: ['title', 'rename', 'what', 'called'] }, searchTerms);
  const brandVisible = !searching
    || matchesEditorQuery({ key: 'brand', label: 'Brand', keywords: ['manufacturer', 'strict', 'only this brand', 'maker'] }, searchTerms);
  const variantVisible = !searching
    || matchesEditorQuery({ key: 'variant', label: 'Variant', keywords: ['type', 'style', 'kind', 'flavor'] }, searchTerms);
  // A quantity is how much to buy this trip, not a fact about the food: it is
  // cleared when the row comes off the list, so a catalog item that isn't on
  // the viewed list has nothing to hold and the field would only look like a
  // standing amount.
  const quantityVisible = onViewedList && (!searching
    || matchesEditorQuery({ key: 'quantity', label: 'Quantity', keywords: ['amount', 'size', 'how much'] }, searchTerms));
  const priceVisible = !searching
    || matchesEditorQuery({ key: 'price', label: 'Last price', keywords: ['cost', 'spend', 'money', 'store price'] }, searchTerms);
  const noteVisible = !searching
    || matchesEditorQuery({ key: 'note', label: 'Note', keywords: ['comment', 'details', 'memo'] }, searchTerms);
  // Through liveExpiresAt, so the row goes away while the item is frozen: it
  // toggles whether this item gets a use-up task, and a frozen item can't have
  // one whichever way the switch is set (see wantsUseUpTask). A live control
  // over a suspended mechanism is worse than no control.
  // Out of it is hidden for the same reason (wantsUseUpTask refuses it too).
  const useUpTaskVisible = liveExpiresAt(item) !== null && !onHandPast && (!searching
    || matchesEditorQuery({ key: 'useUpTask', label: 'Use-up task', keywords: ['reminder', 'notification', 'task'] }, searchTerms));
  const removeFromListVisible = onViewedList && (!searching
    || matchesEditorQuery({ key: 'removeFromList', label: 'Remove from list', keywords: ['take off', 'delete'] }, searchTerms));
  const addToListVisible = !!item && !onViewedList && (!searching
    || matchesEditorQuery({ key: 'addToList', label: 'Add to list', keywords: ['buy', 'shopping', 'restock', 'need'] }, searchTerms));
  const mergeVisible = !searching
    || matchesEditorQuery({ key: 'merge', label: 'Merge with another item', keywords: ['duplicate', 'combine', 'same thing'] }, searchTerms);
  const forgetVisible = !searching
    || matchesEditorQuery({ key: 'forget', label: 'Forget this item', keywords: ['delete', 'remove', 'trash'] }, searchTerms);

  // The seven collapsible fields, as one filterable list — same convention as
  // EditorGroup's rows: each carries its own label and keywords, so there's
  // no separate index to keep in step with the JSX below.
  const collapsibleRows: (EditorSearchable & { node: React.ReactNode })[] = [
    {
      key: 'products',
      label: 'Products',
      keywords: ['brand', 'variant', 'which one', 'kind', 'type', 'flavor', 'rating', 'rate', 'loved', 'never again', 'avoid', 'only this one', 'strict'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.products = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          {/* First of the collapsible fields, because it qualifies the name
              directly above it: this is the half of "what am I buying" that
              deliberately stays out of the name, so the name keeps matching
              recipes and purchase history.

              Rows rather than a PillGroup, the call Substitutes already makes
              one field down and for the same reason: a pill can only express
              membership, and a product also carries a rating, a note and a
              purchase count. It replaced two free-text fields (Brand and
              Variant) whose suggestion chips were drawn from the whole
              catalog — see ProductSheet for why that scope was wrong. */}
          <CollapsibleField
            label="Products"
            summary={wantedProduct ?? undefined}
            emptySummary="Any"
            hint={`The specific ones you buy. Pick the one you want, and rate them so you remember which ${item.name.toLowerCase()} was which.`}
            expanded={openField === 'products'}
            onToggle={() => toggleField('products')}
          >
            {products.map((product, i) => {
              const isPreferred = product.id === item.preferredProductId;
              const bought = describeProductPurchases(product);
              // The rating first, then the note, then the count: one line of
              // qualifications under the name, in the order they'd change a
              // decision. Two lines of tertiary grey under every row reads as
              // a paragraph — the same call describeSubstituteLink makes.
              const meta = [
                product.rating ? RATING_LABELS[product.rating] : null,
                product.note || null,
                bought,
              ].filter((fact): fact is string => !!fact);
              return (
                <View
                  key={product.id}
                  style={[styles.subRow, i > 0 && styles.subRowDivided]}
                >
                  {/* The preference is marked on the row rather than shown by
                      reordering alone ("first" is not a thing anyone reads as
                      "chosen"), and it is set from here: choosing a product
                      used to take opening its sheet. Tapping the chosen one
                      again clears it, same as "No preference" below. */}
                  <HoverTouchable
                    style={styles.productRadio}
                    activeOpacity={interaction.activeOpacity}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 4 }}
                    onPress={() => {
                      haptics.tap();
                      setPreferredProduct(item.id, isPreferred ? null : product.id);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isPreferred }}
                    accessibilityLabel={`${describeProduct(product)}, the one you want`}
                  >
                    <Ionicons
                      name={isPreferred ? 'radio-button-on' : 'radio-button-off'}
                      size={22}
                      color={isPreferred ? colors.accent : colors.controlBorder}
                    />
                  </HoverTouchable>
                  <TouchableOpacity
                    style={styles.productBody}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => {
                      haptics.tap();
                      setProductSheet(product.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${[describeProduct(product), ...meta].join('. ')}`}
                    accessibilityHint="Opens this product to rate, edit or remove it"
                  >
                    <View style={styles.subBody}>
                      <Text style={styles.subName} numberOfLines={1}>{describeProduct(product)}</Text>
                      {!!meta && <Text style={styles.subMeta} numberOfLines={1}>{meta}</Text>}
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              );
            })}
            {/* One row, not two stacked pills: they're a pair of controls
                under the list, and full-width-looking pills on their own lines
                read as the stack of links InlineAction exists to undo. Both
                neutral, matching the Add substitute pill one field down —
                the sheet having two ranks of add button is the drift. */}
            <View style={styles.productActions}>
              <InlineAction
                label="Add product"
                icon="pricetag-outline"
                variant="neutral"
                onPress={() => {
                  haptics.tap();
                  setProductSheet('add');
                }}
                accessibilityLabel={`Add a product for ${item.name}`}
              />
              {/* Only once there's more than one box to choose between, and
                  only while one is chosen. With a single product the
                  preference is already unambiguous, and clearing it would be a
                  control whose whole effect is to make the row say less. */}
              {products.length > 1 && !!preferred && (
                <InlineAction
                  label="No preference"
                  icon="close-circle-outline"
                  variant="neutral"
                  onPress={() => {
                    haptics.tap();
                    setPreferredProduct(item.id, null);
                  }}
                  accessibilityLabel="Clear the one you want"
                />
              )}
            </View>
            {/* Off by default and only offered once there's a product to be
                strict about — see GroceryItem.productStrict. It's a pill
                rather than a switch for the same reason "Always have it" is
                one: it's a one-word state on the item, and the pantry field
                below already spells that idiom in this sheet. */}
            {!!preferred && (
              <>
                <View style={styles.brandStrictRow}>
                  <PillGroup options={productStrictOptions} noun="option" />
                </View>
                <Text style={styles.hint}>
                  {item.productStrict
                    ? 'Stores you’ve marked as not having it won’t count as having this. Mark them under Stores.'
                    : 'Off, so every store that stocks this counts, whichever one it has.'}
                </Text>
              </>
            )}
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'nutrition',
      label: 'Nutrition',
      keywords: ['calories', 'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sodium', 'macros', 'food data', 'usda', 'label', 'nutrition facts'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.nutrition = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          <CollapsibleField
            label="Nutrition"
            summary={describeFoodPanel(item.nutrition) ?? undefined}
            hint="Calories and nutrients for this food, used for recipe nutrition and the food log."
            expanded={openField === 'nutrition'}
            onToggle={() => toggleField('nutrition')}
          >
            <View style={styles.nutritionField}>
              {/* The Stay under nutrients on their own line, so a packet
                  can be read against a limit without opening the form. */}
              {limitFigures !== null && <FactLines style={styles.limitFigures} facts={limitFigures} />}
              {item.nutrition ? (
                item.nutrition.portions.length > 0 ? (
                  // Shows the food's actual stated portions, the same way
                  // FoodLogEntrySheet's portionChip row does, rather than a
                  // sentence describing that portions exist in the abstract.
                  <View style={styles.infoChipRow}>
                    {item.nutrition.portions.map((portion, index) => {
                      const count = Number.isInteger(portion.amount)
                        ? String(portion.amount)
                        : portion.amount.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
                      return (
                        <View key={`${portion.label}-${index}`} style={styles.infoChip}>
                          <Text style={styles.infoChipText}>
                            {count} {portion.label} ({Math.round(portion.grams)}g)
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.nutritionDetail}>
                    No stated portions. Only a weight, like grams or ounces, can be used in a recipe.
                  </Text>
                )
              ) : (
                <Text style={styles.nutritionDetail}>
                  Nothing recorded, so recipes can’t count this ingredient’s nutrition.
                  Search a food database, or copy the figures
                  off the package.
                </Text>
              )}
              <View style={styles.nutritionActions}>
                <InlineAction
                  label={item.nutrition ? 'Find a different food' : 'Find this food'}
                  icon="search"
                  onPress={() => { haptics.tap(); setNutritionSearchOpen(true); }}
                />
                {/*
                  The fallback for the food no database has, and the correction
                  path for the one a database got wrong. Neutral beside the
                  search, which is the answer most foods have.
                */}
                <InlineAction
                  label={item.nutrition ? 'Edit these figures' : 'Add nutrition info'}
                  variant="neutral"
                  onPress={() => { haptics.tap(); setNutritionPanelOpen(true); }}
                />
                {!!item.nutrition && (
                  <InlineAction
                    label="Clear"
                    variant="neutral"
                    onPress={() => { haptics.tap(); setItemNutrition(item.id, null); }}
                  />
                )}
              </View>
            </View>
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'aisle',
      label: 'Aisle',
      keywords: ['section', 'shelf', 'location', 'walk'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.aisle = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          <CollapsibleField
            label="Aisle"
            summary={item.aisle}
            hint="Groups this item on your list, in the order you walk the store."
            expanded={openField === 'aisle'}
            onToggle={() => toggleField('aisle')}
          >
            <PillGroup
              options={aisleOptions}
              noun="aisle"
              onCreate={handleCreateAisle}
              filterPlaceholder="Find or add an aisle…"
            />
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'stores',
      label: 'Stores',
      keywords: ['where', 'buy', 'shop', 'find', 'sell', 'carries', 'not stocked', 'unavailable', 'out of stock'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.stores = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          <CollapsibleField
            label="Stores"
            summary={storesSummary}
            emptySummary="Any"
            hint="Tap a store once if it carries this, twice if it doesn’t. Finishing a shopping trip marks them."
            expanded={openField === 'stores'}
            onToggle={() => toggleField('stores')}
          >
            <PillGroup options={shopOptions} noun="store" onCreate={handleCreateShop} />
            {/* Only while a product rule is actually in force. Without one
                these claims would be recording evidence nothing reads, and
                the sheet is already dense — the pills above are what a person
                comes to Stores for. */}
            {item.productStrict && !!wantedProduct && (
              <View style={styles.brandAtBlock}>
                <Text style={styles.label}>
                  {`Doesn’t have ${wantedProduct}`}
                </Text>
                <PillGroup options={productNegativeOptions} noun="store" />
                {/* The rule that makes the whole feature safe, said where
                    someone is about to rely on it. */}
                <Text style={styles.hint}>
                  Only stores you mark here are left out.
                  Buying a different version somewhere
                  doesn’t mean a store lacks yours.
                </Text>
              </View>
            )}
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'pantry',
      label: 'Pantry',
      keywords: ['staple', 'always have it', 'have it', 'on hand', 'got it', 'out of it', 'freezer', 'frozen', 'freeze', 'freeze some', 'portion', 'half', 'split', 'thaw', 'defrost', 'opened', 'open', 'running low', 'low', 'nearly out', 'almost out'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.pantry = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          <CollapsibleField
            label="Pantry"
            summary={
              // The freezer leads, matching probablyHaveReason's own order: it's
              // the state that changes what the app does, so a frozen staple
              // should summarise as frozen rather than as a staple.
              // Same order probablyHaveReason resolves in, so this summary and
              // the Pantry row can't say different things about one item. A
              // frozen portion is said after it, because it's a second thing
              // rather than another state of this one.
              withFrozenPortion(
                onHandPast
                  ? 'Out of it'
                  : runningLow
                    ? 'Running low'
                    : frozen
                      ? 'In the freezer'
                      : item.isStaple
                        ? 'Always have it'
                        // Not "Got it until <date>": the date is when the app
                        // stops taking your word for it, not when you'll run
                        // out, and in the summary it read as the second. The
                        // hint says what the date is.
                        : onHandFuture
                          ? 'Marked on hand'
                          : undefined,
                portionFrozen
              )
            }
            emptySummary="Automatic"
            hint={
              runningLow
                ? `Nearly out${runningLowAddsToList ? ', and added to this week’s list' : ''}. Still counts as on hand, because there’s some left.`
                : frozen
                  ? 'In the freezer, so the use-by date is paused and there’s no use-up task. Taking it out restarts the shelf life.'
                  : onHandPast
                    ? portionFrozen
                      ? 'Marked out of it, apart from the portion in the freezer.'
                      : item.isStaple
                        ? 'Marked out of it. It won’t appear under Always have until you buy it again.'
                        : 'Marked out of it. It won’t appear under Probably have until you buy it again.'
                    : item.isStaple
                      ? 'Always counts as on hand. When a recipe adds ingredients, this goes under Always have instead of the shopping list.'
                      : onHandFuture
                        ? `You said you have this, so it counts as on hand until ${format(new Date(item.onHandUntil!), 'MMM d')}, based on how often you buy it (two weeks without enough history). After that, purchase history decides.`
                        : 'Decided automatically from purchase history when this comes up in a week plan.'
            }
            expanded={openField === 'pantry'}
            onToggle={() => toggleField('pantry')}
          >
            <PillGroup options={pantryOptions} noun="state" />
            {/* What the lit pill is going to do, said before it is tapped: the
                hint above only describes the state once it is already set. */}
            <TouchableOpacity
              style={styles.lowSwitchRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); setLowAddsToListChoice(!runningLowAddsToList); }}
              accessibilityRole="switch"
              accessibilityState={{ checked: runningLowAddsToList }}
              accessibilityLabel="Add to grocery list when running low"
            >
              <Text style={styles.lowSwitchLabel}>Add to grocery list when running low</Text>
              <Toggle value={runningLowAddsToList} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.lowSwitchRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); setOutAddsToList(!outAddsToList); }}
              accessibilityRole="switch"
              accessibilityState={{ checked: outAddsToList }}
              accessibilityLabel="Add to grocery list when out of it"
            >
              <Text style={styles.lowSwitchLabel}>Add to grocery list when out of it</Text>
              <Toggle value={outAddsToList} />
            </TouchableOpacity>
            <Text style={styles.portionHint}>The running low mark lapses after up to two weeks.</Text>
            {/* The frozen half of a split pack, under the pills rather than
                as a seventh one: the pills describe the item, and this is a
                second thing in the kitchen with its own row in the pantry.
                The sentence gets its own line and the actions wrap under it,
                so neither can squeeze the other. */}
            {portionFrozen && (
              <View style={styles.portionBlock}>
                <Text style={styles.portionText}>
                  {/* "The rest" only while there is one: once the rest is
                      marked out of it, the frozen portion is all there is. */}
                  {`Some in the freezer since ${format(new Date(portion!.frozenAt!), 'MMM d')}.${
                    onHandPast ? '' : ' The rest keeps its own use-by date.'
                  }`}
                </Text>
                <View style={styles.productActions}>
                  <InlineAction
                    label="Take it out"
                    icon="exit-outline"
                    variant="neutral"
                    onPress={takePortionOut}
                    accessibilityLabel={`Take the frozen ${item.name} out of the freezer`}
                  />
                  <InlineAction
                    label="Used it up"
                    icon="checkmark-circle-outline"
                    variant="neutral"
                    onPress={portionUsedUp}
                    accessibilityLabel={`Mark the frozen ${item.name} used up`}
                  />
                </View>
              </View>
            )}
            {portionThawed && (
              <View style={styles.portionBlock}>
                <Text style={styles.portionText}>
                  {portion!.expiresAt
                    ? `Some out of the freezer. ${describeExpiry(portion!.expiresAt, new Date())}.`
                    : 'Some out of the freezer.'}
                </Text>
                <View style={styles.productActions}>
                  <InlineAction
                    label="Used it up"
                    icon="checkmark-circle-outline"
                    variant="neutral"
                    onPress={portionUsedUp}
                    accessibilityLabel={`Mark the thawed ${item.name} used up`}
                  />
                </View>
              </View>
            )}
            <View style={styles.portionBlock}>
              <View style={styles.productActions}>
                <InlineAction
                  label="Bought more"
                  icon="add-circle-outline"
                  variant="neutral"
                  onPress={boughtMore}
                  accessibilityLabel={`Bought more ${item.name}`}
                />
              </View>
              <HelpText style={styles.portionHint}>
                A new packet. Clears Running low, Opened and In the freezer, and takes it off the list if running low put it there.
              </HelpText>
            </View>
            {canFreezeSome && (
              <View style={styles.portionBlock}>
                <View style={styles.productActions}>
                  <InlineAction
                    label="Freeze some"
                    icon="snow-outline"
                    variant="neutral"
                    onPress={freezeSome}
                    accessibilityLabel={`Put some of the ${item.name} in the freezer and keep the rest out`}
                  />
                </View>
                <Text style={styles.portionHint}>
                  Keeps part of it in the freezer. The rest keeps its use-by date and use-up task.
                </Text>
              </View>
            )}
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'useBy',
      label: 'Use by',
      keywords: ['expiry', 'expire', 'expires', 'goes off', 'best before', 'spoil', 'shelf life', 'freezer', 'frozen', 'thaw', 'opened'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.useBy = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          <CollapsibleField
            label="Use by"
            summary={
              // A frozen row never shows its stored expiresAt, which is the one
              // place a suspended date could still read as a live countdown —
              // "Aug 17 (4 days past)" on something in the freezer is the app
              // reporting a deadline it has itself stopped honouring.
              frozen
                ? item.shelfLifeDays !== null
                  ? `Paused (keeps ${item.shelfLifeDays} ${item.shelfLifeDays === 1 ? 'day' : 'days'} once out)`
                  : 'Paused'
                : countingDown && item.expiresAt
                  ? `${format(dayKeyToDate(item.expiresAt), 'MMM d')} (${describeExpiry(item.expiresAt)})`
                  : item.shelfLifeDays !== null
                    ? `Keeps ${item.shelfLifeDays} ${item.shelfLifeDays === 1 ? 'day' : 'days'}`
                    : undefined
            }
            emptySummary="None"
            // The record goes on the end of whichever hint applies, rather
            // than in a line of its own: it isn't a separate thing to read,
            // it's the reason this field is worth changing. Empty for a row
            // that has never gone bad, so a clean record says nothing at all —
            // see describeDisposalHistory.
            hint={[
              frozen
                ? "How long this keeps once it comes out of the freezer. Nothing counts down while it’s frozen."
                : opened
                  ? 'The day this should be used up by, counted from when you opened it.'
                  : countingDown && item.expiresAt
                  ? "The day to use this up by. Finishing a shopping trip fills it in for things that go bad and dates the use-up task."
                  : "How long this keeps once bought. Finishing a shopping trip starts the countdown and adds the use-up task.",
              describeDisposalHistory(item),
            ].filter(Boolean).join(' ')}
            expanded={openField === 'useBy'}
            onToggle={() => toggleField('useBy')}
          >
            <View style={styles.stepperRow}>
              <Text style={styles.stepperHint}>
                {countingDown ? 'Days from today' : frozen ? 'Days once out' : 'Days once bought'}
              </Text>
              <CountStepper
                value={expiryDays}
                onChange={pickExpiryDays}
                min={0}
                max={GROCERY_EXPIRY_DAYS_MAX}
                allowNull
                emptyLabel="None"
                format={n => (countingDown && n === 0 ? 'Today' : `${n}d`)}
                label="Use by"
                describeValue={n => {
                  if (n === null) return countingDown ? 'No use-by date' : 'No shelf life recorded';
                  if (countingDown) return n === 0 ? 'Use by today' : `${n} ${n === 1 ? 'day' : 'days'} from today`;
                  if (frozen) return `Keeps ${n} ${n === 1 ? 'day' : 'days'} once out of the freezer`;
                  return `Keeps ${n} ${n === 1 ? 'day' : 'days'} once bought`;
                }}
              />
            </View>
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'substitutes',
      label: 'Substitutes',
      keywords: ['swap', 'instead of', 'replace', 'alternative', 'out of stock', 'sold out'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.substitutes = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          {/* Rows rather than a PillGroup, unlike the three fields above. A
              pill can only express membership, and a substitute also carries
              a note and a direction — with pills you'd have to tap each lit
              one to find out whether it says anything at all. A grid was
              mocked alongside this and dropped. */}
          <CollapsibleField
            label="Substitutes"
            summary={substitutesSummary ?? undefined}
            emptySummary="None"
            hint={`If there’s no ${item.name.toLowerCase()}, what you’d use instead. Every recipe that calls for it can use it.`}
            expanded={openField === 'substitutes'}
            onToggle={() => toggleField('substitutes')}
          >
            {substitutes.map((sub, i) => (
              <TouchableOpacity
                key={sub.item.id}
                style={[styles.subRow, i > 0 && styles.subRowDivided]}
                activeOpacity={interaction.activeOpacity}
                onPress={() => {
                  haptics.tap();
                  setSubSheet(sub.item.id);
                }}
                accessibilityRole="button"
                accessibilityLabel={`${sub.item.name}${sub.link.note ? `, ${sub.link.note}` : ''}`}
                accessibilityHint="Opens this substitute to edit or remove it"
              >
                <View style={styles.subBody}>
                  <Text style={styles.subName} numberOfLines={1}>{sub.item.name}</Text>
                  {/* The note and the direction sit side by side: they're both
                      qualifications of the name above, and a line of tertiary
                      grey for each under every row reads as a paragraph. */}
                  <FactRow style={styles.subMeta} facts={describeSubstituteLink(sub)} />
                </View>
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
              </TouchableOpacity>
            ))}
            <InlineAction
              label="Add substitute"
              icon="swap-horizontal"
              variant="neutral"
              onPress={() => {
                haptics.tap();
                setSubSheet('add');
              }}
              style={styles.subAdd}
              accessibilityLabel={`Add a substitute for ${item.name}`}
            />
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'otherNames',
      label: 'Also called',
      keywords: ['alias', 'aka', 'synonym', 'also known as', 'other name', 'same as'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.otherNames = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          <CollapsibleField
            label="Also called"
            summary={otherNames.length > 0 ? otherNames.join(', ') : undefined}
            emptySummary="No other names"
            hint={`Other names for ${item.name.toLowerCase()}. A recipe line using one of them counts as this item. Tap a name to remove it.`}
            expanded={openField === 'otherNames'}
            onToggle={() => toggleField('otherNames')}
          >
            <PillGroup
              options={otherNameOptions}
              noun="name"
              onCreate={handleAddOtherName}
              createMaxLength={GROCERY_NAME_MAX_LENGTH}
              filterPlaceholder="Add another name…"
            />
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'varietyOf',
      label: 'Counts as',
      keywords: ['kind', 'type', 'generic', 'general', 'variety of'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.varietyOf = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          {/* The one vertical relation in the catalog — a substitute is a
              different thing you'd tolerate, this says the item *is* the
              thing, more precisely named. See GroceryItem.varietyOfKey. */}
          <CollapsibleField
            label="Counts as"
            summary={varietySummary}
            emptySummary="Just itself"
            hint={`The general ingredient this item counts as, like white onion for onion. A recipe line naming the general ingredient accepts ${item.name.toLowerCase()}.`}
            expanded={openField === 'varietyOf'}
            onToggle={() => toggleField('varietyOf')}
          >
            <PillGroup
              options={varietyOptions}
              noun="name"
              onCreate={handleCreateVariety}
              createMaxLength={GROCERY_NAME_MAX_LENGTH}
              filterPlaceholder="Find or type a general name…"
            />
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'foodKinds',
      label: 'Food type',
      keywords: ['grain', 'protein', 'vegetable', 'blank', 'fill from your kitchen', 'bowl'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.foodKinds = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          {/* Which of a recipe's blanks this can fill (RecipeBlank). A guess
              from the name until a pill is tapped; see GroceryItem.foodKinds. */}
          <CollapsibleField
            label="Food type"
            summary={foodKindSummary}
            emptySummary="None"
            hint="Which wild cards in a recipe this can fill, like a grain or a protein. Guessed from the name until you pick."
            expanded={openField === 'foodKinds'}
            onToggle={() => toggleField('foodKinds')}
          >
            <PillGroup options={foodKindOptions} noun="food type" limit={FOOD_KINDS.length + 1} />
          </CollapsibleField>
        </View>
      ),
    },
    {
      key: 'usedIn',
      label: 'Used in',
      keywords: ['recipes', 'recipe', 'meal'],
      node: (
        <View onLayout={(e: LayoutChangeEvent) => {
          fieldYRefs.current.usedIn = e.nativeEvent.layout.y;
          maybeScrollToInitialField();
        }}>
          {/* The reverse of the sourceRecipeTitle link above: not where
              this row was first created from, but every recipe that calls
              for it right now, via recipesUsingIngredient. Read-only — a
              recipe's ingredients are edited on the recipe itself. */}
          <CollapsibleField
            label="Used in"
            summary={usedInSummary}
            emptySummary="No recipes yet"
            hint="Recipes that call for this item. Edit the ingredient in the recipe."
            expanded={openField === 'usedIn'}
            onToggle={() => toggleField('usedIn')}
          >
            {usedInRecipes.map((r, i) => (
              onOpenRecipe ? (
                <TouchableOpacity
                  key={r.id}
                  style={[styles.subRow, i > 0 && styles.subRowDivided]}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => onOpenRecipe(r.id)}
                  accessibilityRole="button"
                  accessibilityLabel={r.name}
                  accessibilityHint="Closes this and opens the recipe"
                >
                  <View style={styles.subBody}>
                    <Text style={styles.subName} numberOfLines={1}>{r.name}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                </TouchableOpacity>
              ) : (
                <View key={r.id} style={[styles.subRow, i > 0 && styles.subRowDivided]}>
                  <View style={styles.subBody}>
                    <Text style={styles.subName} numberOfLines={1}>{r.name}</Text>
                  </View>
                </View>
              )
            ))}
          </CollapsibleField>
        </View>
      ),
    },
  ];
  // Simplified mode's share of this sheet (`simpleMode.ts`). Each row says
  // whether the item already uses it, so an item that tracks three brands or
  // sits in the freezer keeps the field that says so — the mode stops you
  // reaching for a capability, it never hides one you're already using.
  const simpleRowSet: Record<string, boolean> = {
    products: products.length > 0,
    pantry: item.isStaple || onHandFuture || frozen || opened || runningLow || portionFrozen || portionThawed,
    useBy: !!item.expiresAt || frozen,
    substitutes: substitutes.length > 0,
    varietyOf: !!item.varietyOfKey,
    foodKinds: item.foodKinds !== undefined,
  };
  const shownRows = simpleMode
    ? collapsibleRows.filter(r => groceryRowShown(r.key, true, !!simpleRowSet[r.key]))
    : collapsibleRows;
  const visibleCollapsibleRows = filterEditorRows(shownRows, searchTerms);

  const totalMatches = searching
    ? [nameVisible, brandVisible, variantVisible, quantityVisible, priceVisible, noteVisible,
        useUpTaskVisible, removeFromListVisible, addToListVisible, mergeVisible, forgetVisible].filter(Boolean).length
      + visibleCollapsibleRows.length
    : 0;

  // ==== render. Everything below is JSX ====
  return (
    <ItemSheetModal inline={inline} visible={visible} onRequestClose={handleDone} onDismiss={handleDone}>
      <View style={styles.root}>
        <SheetHeader
          title="Item"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
          right={
            <View style={styles.headerRight}>
            <HoverTouchable
              onPress={toggleSearch}
              hitSlop={8}
              style={styles.headerSearchButton}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={searchOpen ? 'Close field search' : 'Find a field'}
              accessibilityState={{ expanded: searchOpen }}
            >
              <Ionicons
                name={searchOpen ? 'close' : 'search'}
                size={iconSize.sm}
                color={searchOpen ? colors.accent : colors.textSecondary}
              />
            </HoverTouchable>
              <SheetHeaderButton label={BUTTON_LABEL.done} onPress={handleDone} minWidth={64} />
            </View>
          }
        />

        {/* Scoped to the row on screen: the pantry list mounts the same
            component unscoped, and an offer raised there is that screen's to
            show, not this sheet's. */}
        <ItemDisposalOffer itemId={item.id} onOpenShelfLife={() => setOpenField('useBy')} />
        <ProductRatingOffer itemId={item.id} />

        <ScrollView
          ref={keyboardScroll.ref}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          {searchOpen && (
            <SearchField
              style={styles.fieldSearch}
              placeholder="Find a field"
              field={searchFilter}
              autoFocus
              accessibilityLabel="Find a field"
            />
          )}
          {searching && totalMatches === 0 && (
            <Text style={styles.searchEmpty}>No fields match “{searchQuery.trim()}”.</Text>
          )}

          {nameVisible && (
          <>
          <Text style={styles.label}>Name</Text>
          <TextField
            style={[styles.input, !!nameError && styles.inputError]}
            value={name}
            onChangeText={t => {
              setName(t);
              if (nameError) { setNameError(null); setNameCollisionId(null); }
            }}
            onBlur={commitName}
            onSubmitEditing={() => { if (commitName()) focusNext(quantityInputRef, noteInputRef); }}
            returnKeyType="next"
            blurOnSubmit={false}
            placeholder="Item name"
            placeholderTextColor={colors.textTertiary}
            // See the note on GroceryRow's inline rename field: an
            // autocorrection is applied on blur, and blur is what commits this
            // field, so a corrected-away name commits as no change at all.
            autoCorrect={false}
            spellCheck={false}
            maxLength={GROCERY_NAME_MAX_LENGTH}
            accessibilityLabel="Item name"
          />
          {!!nameError && <Text style={styles.error}>{nameError}</Text>}
          {!!nameCollisionId && (
            <InlineAction
              label="Merge with it instead"
              icon="git-merge-outline"
              onPress={() => setMergeSheetOpen(true)}
              accessibilityLabel="Merge with the existing item"
              style={styles.mergeSuggestion}
            />
          )}
          {/* A snapshot, not editable here — see GroceryItem.sourceRecipeTitle.
              Renaming the item doesn't touch it, and there's nothing to
              reassign; it just says why this row exists. */}
          {!!item.sourceRecipeTitle && (
            item.sourceRecipeId && onOpenRecipe && recipeExists?.(item.sourceRecipeId) ? (
              <TouchableOpacity
                style={styles.recipeLink}
                activeOpacity={interaction.activeOpacity}
                onPress={() => onOpenRecipe(item.sourceRecipeId!)}
                accessibilityRole="button"
                accessibilityLabel={`Open the recipe ${item.sourceRecipeTitle}`}
                accessibilityHint="Closes this and opens the recipe"
              >
                <Ionicons name="restaurant-outline" size={iconSize.sm} color={colors.accent} />
                <Text style={styles.recipeLinkText} numberOfLines={1}>
                  For the recipe “{item.sourceRecipeTitle}”
                </Text>
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : (
              <Text style={styles.hint}>For the recipe “{item.sourceRecipeTitle}”</Text>
            )
          )}
          {/* The same line for a row more than one recipe wants (the credit
              above is null then): one per recipe, with its own amount, linked
              the same way. Only while the recipes still own the quantity. */}
          {recipeLedgerFor(item) !== null && item.recipeSources?.map((src, i) => {
            const label = src.quantity ? `${src.quantity} for “${src.title}”` : `For “${src.title}”`;
            return src.recipeId && onOpenRecipe && recipeExists?.(src.recipeId) ? (
              <TouchableOpacity
                key={`${i}-${src.recipeId}`}
                style={styles.recipeLink}
                activeOpacity={interaction.activeOpacity}
                onPress={() => onOpenRecipe(src.recipeId!)}
                accessibilityRole="button"
                accessibilityLabel={`Open the recipe ${src.title}`}
                accessibilityHint="Closes this and opens the recipe"
              >
                <Ionicons name="restaurant-outline" size={iconSize.sm} color={colors.accent} />
                <Text style={styles.recipeLinkText} numberOfLines={2}>{label}</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : (
              <Text key={`${i}-${src.title}`} style={styles.hint}>{label}</Text>
            );
          })}
          {/* The third entry in this strip, and the same job as the recipe line
              above it: an account of why this row exists. A supply is the one
              cause whose reason lives on a different screen entirely, so
              without this a row that appeared on the list unasked has nothing
              at all to say for itself.

              Named, not linked, unlike the recipe: there is no route in the app
              that opens a task by id, and adding one to serve a caption would
              be a navigation surface built for a sentence. It doubles as the
              warning before the Remove action further down this same sheet —
              deleting the row leaves the task pointing at nothing (a deliberate
              resolve-or-shrug, see suppliesWantingList), and this is where
              someone can see that first. */}
          {!!describeSupplyStock(stockedFor) && (
            <Text style={styles.hint}>{describeSupplyStock(stockedFor)}</Text>
          )}
          {/* The either/or this row is one option of, and the way out of it.
              Unlinking is offered here rather than on the row because it's a
              correction, not a shopping decision — at the shelf you resolve the
              choice by ticking one (see resolveChoice), and that needs no
              second control. */}
          {alternativeNames.length > 0 && !featureHidden('itemChoices', simpleMode) && (
            <View style={styles.choiceBlock}>
              <Text style={styles.hint}>
                Either/or: check one off at the store and the rest come off the list.
              </Text>
              <View style={styles.infoChipRow}>
                {alternativeNames.map(name => (
                  <View key={name} style={styles.infoChip}>
                    <Text style={styles.infoChipText}>{name}</Text>
                  </View>
                ))}
              </View>
              <InlineAction
                style={styles.choiceClear}
                label="Not an either/or"
                icon="unlink-outline"
                variant="neutral"
                surface="page"
                onPress={() => {
                  haptics.tap();
                  clearChoice(item.id);
                }}
              />
            </View>
          )}
          </>
          )}

          {/* First, under the name and what the row says about itself: a row added
              by mistake is the commonest reason to open this sheet, and Remove was
              the last thing in a sheet of a dozen fields, so the quick way to be
              rid of it was checking it off, which records it as bought. It stays
              after the captions above it, since the supply one is the warning
              that comes before it. */}
          {removeFromListVisible && (
            <TouchableOpacity
              style={styles.actionRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                // Through the bulk action for its undo: one row off the list is
                // the same step as twenty, and the bulk bar's has always had one.
                animateLayout();
                removeFromListMany([item.id], { registerUndo: true });
                haptics.tap();
                Keyboard.dismiss();
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel="Remove from list"
            >
              <Ionicons name="remove-circle-outline" size={iconSize.md} color={colors.textSecondary} />
              <View style={styles.actionBody}>
                <Text style={styles.actionLabel}>Remove from list</Text>
                {/* One outcome now, so one sentence: this never deletes. The
                    hint used to have to say which of two things it would do,
                    because a never-bought row was removed outright. */}
                <Text style={styles.actionHint}>Keeps it in your catalog.</Text>
              </View>
            </TouchableOpacity>
          )}

          {quantityVisible && (
          <>
          <Text style={styles.label}>Quantity</Text>
          <TextField
            ref={quantityInputRef}
            style={styles.input}
            value={quantity}
            onChangeText={setQuantityText}
            onBlur={commitQuantity}
            onSubmitEditing={() => { commitQuantity(); focusNext(noteInputRef); }}
            returnKeyType="next"
            blurOnSubmit={false}
            placeholder="e.g. 2 lb, x3, a bunch"
            placeholderTextColor={colors.textTertiary}
            autoCorrect={false}
            spellCheck={false}
            // A quantity a recipe wrote ("1, cut into ½-inch cubes") can already
            // sit at the grocery cap, which left the field full and untypeable.
            maxLength={item.quantityFromRecipe ? RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH : GROCERY_QUANTITY_MAX_LENGTH}
            accessibilityLabel="Quantity"
          />
          </>
          )}

          {priceVisible && (
          <>
          {/* The pills qualify the label and sit above the field, so the field
              always reads as the price of whatever is selected. Below it they'd
              be indistinguishable from the Stores grid further down, which
              *links* a store rather than pointing this field at one — and a
              third grey caption under the field is what the note below is
              already guarding against. With no linked stores there's nothing to
              choose between, so the row doesn't render at all. */}
          <Text style={styles.label}>{linkedShops.length > 0 ? 'Last price at' : 'Last price'}</Text>
          {linkedShops.length > 0 && (
            <View style={styles.priceTargets}>
              <PillGroup options={priceTargetOptions} noun="store" surface="page" />
            </View>
          )}
          <View style={styles.priceField}>
            <Text style={styles.priceSymbol}>{currencySymbol}</Text>
            <TextField
              style={styles.priceInput}
              value={price}
              onChangeText={text =>
                setPriceEdits(prev => ({ ...prev, [priceKey]: formatPriceInput(text) }))
              }
              onBlur={() => commitPrice(priceKey)}
              onSubmitEditing={() => commitPrice(priceKey)}
              placeholder={priceHint === null ? 'Price' : `e.g. ${priceToInput(priceHint)}`}
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              // The iOS number pad has no return key, so onSubmitEditing above
              // never fires and blur is the only thing that commits. The
              // accessory bar is what makes that reachable without having to
              // guess that tapping some other part of the sheet saves.
              inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
              maxLength={PRICE_INPUT_MAX_LENGTH}
              accessibilityLabel={targetShopName ? `Last price at ${targetShopName}` : 'Last price'}
              selectTextOnFocus
            />
            {/* Same clear affordance as SearchField's — emptying the field is
                already how a price gets removed on Save (see handleSave), this
                just saves reaching for backspace on a long mistyped number. */}
            {price.length > 0 && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => {
                  haptics.tap();
                  setPriceEdits(prev => ({ ...prev, [priceKey]: '' }));
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={
                  targetShopName ? `Clear price at ${targetShopName}` : 'Clear price'
                }
              >
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </HoverTouchable>
            )}
          </View>
          {/* What the number is *for* and how old it is — never the number
              itself, which the field above is already showing.

              Item-level, so it's dropped while the field is pointed at a store:
              sitting under a field reading Costco's $3.19, "Last paid for 2 L"
              reads as describing that, when it's the last paid anywhere. The
              store line below already names the selected store and its price,
              which is the context that belongs there — and rewording this one
              per target would be a second phrasing of the same fact to keep
              true. */}
          {!!priceContext && activeTarget === null && (
            <Text style={styles.hint}>{priceContext}</Text>
          )}
          {/* The one arithmetic verdict on the stored price: the lowest ever
              paid, close to usual, or a real step from it. Judged against the
              same run priceContext is already reporting the age of, so it
              tracks the field the same way — dropped for the same reason
              whenever it has nothing to say. */}
          {!!priceStandingText && <Text style={styles.hint}>{priceStandingText}</Text>}
          <FactLines style={styles.hint} numberOfLines={2} facts={shopPriceLines} />
          </>
          )}

          {noteVisible && (
          <>
          <Text style={styles.label}>Note</Text>
          <TextField
            ref={noteInputRef}
            style={styles.input}
            value={note}
            onChangeText={setNoteText}
            onBlur={commitNote}
            onSubmitEditing={commitNote}
            returnKeyType="done"
            placeholder="e.g. the blue cap one"
            placeholderTextColor={colors.textTertiary}
            maxLength={GROCERY_NAME_MAX_LENGTH}
            accessibilityLabel="Note"
          />
          </>
          )}

          {/* Collapsed by default, like every other editor in the app. These
              three grids used to render in full — sixteen aisles and one pill
              per store — which pushed the name/quantity/note fields this sheet
              exists to edit off the first screen.

              Filtered by field search the same way EditorGroup's rows are:
              each of the six carries its own label and keywords, and a query
              with no hit among them collapses the whole card rather than
              leaving it standing empty. */}
          {visibleCollapsibleRows.length > 0 && (
            <View
              style={styles.card}
              onLayout={(e: LayoutChangeEvent) => {
                cardYRef.current = e.nativeEvent.layout.y;
                maybeScrollToInitialField();
              }}
            >
              {visibleCollapsibleRows.map((row, i) => (
                <React.Fragment key={row.key}>
                  {i > 0 && <View style={styles.separator} />}
                  {row.node}
                </React.Fragment>
              ))}
            </View>
          )}

          {/* The per-item half of the setting, and the only place it can be
              said. Shown whenever there's a date to hang a task off, with the
              feature off as well as on: opting one item in is what makes a
              default-off setting workable, and deleting the task the other way
              records the same answer inverted (see GroceryItem.useUpTask). */}
          {useUpTaskVisible && (
            <TouchableOpacity
              style={styles.actionRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                setUseUpTask(item.id, !hasUseUpTask);
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: hasUseUpTask }}
              accessibilityLabel="Use-up task"
              accessibilityHint={
                hasUseUpTask
                  ? 'Removes the task to use this up'
                  : 'Adds a task to use this up before its use-by date'
              }
            >
              <Ionicons
                name={hasUseUpTask ? 'checkbox' : 'square-outline'}
                size={iconSize.md}
                color={hasUseUpTask ? colors.accent : colors.textSecondary}
              />
              <View style={styles.actionBody}>
                <Text style={styles.actionLabel}>Use-up task</Text>
                <Text style={styles.actionHint}>
                  {/* Two different "no"s, and they need different words: an
                      item turned off here stays off whatever the setting
                      says, while an item nobody chose for just follows the
                      setting, which is off. Told the first when it was the
                      second, somebody reads it as already opted out. */}
                  {hasUseUpTask
                    ? 'A task to use this up appears before the use-by date.'
                    : item.useUpTask === false
                      ? 'No task for this item, whatever the setting says.'
                      : 'Use-up tasks are off in Automations. Tap to get one for this item anyway.'}
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {/* The mirror of Remove from list, for a row that isn't on it: the
              quick way to restock something from the Pantry. */}
          {addToListVisible && (
            <TouchableOpacity
              style={styles.actionRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                addExisting(item.id);
                haptics.tap();
                Keyboard.dismiss();
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel={viewedListName ? `Add to ${viewedListName}` : 'Add to list'}
            >
              <Ionicons name="add-circle-outline" size={iconSize.md} color={colors.textSecondary} />
              <View style={styles.actionBody}>
                <Text style={styles.actionLabel}>Add to list</Text>
                <Text style={styles.actionHint}>
                  {viewedListName ? `Puts it on ${viewedListName}.` : 'Puts it on your shopping list.'}
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {mergeVisible && (
            <TouchableOpacity
              style={styles.actionRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); setMergeSheetOpen(true); }}
              accessibilityRole="button"
              accessibilityLabel="Merge with another item"
            >
              <Ionicons name="git-merge-outline" size={iconSize.md} color={colors.textSecondary} />
              <View style={styles.actionBody}>
                <Text style={styles.actionLabel}>Merge with another item</Text>
                <Text style={styles.actionHint}>
                  For a duplicate under a different name. Combines the two into one.
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {forgetVisible && (
            <TouchableOpacity
              style={styles.actionRow}
              activeOpacity={interaction.activeOpacity}
              onPress={handleForgetItem}
              accessibilityRole="button"
              accessibilityLabel="Forget this item"
            >
              <Ionicons name="trash-outline" size={iconSize.md} color={colors.red} />
              <View style={styles.actionBody}>
                <Text style={[styles.actionLabel, { color: colors.redText }]}>Forget this item</Text>
                <Text style={styles.actionHint}>
                  Deletes it and its history.
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {/* describeShops owns the wording because it also owns the rule that
              the item's count is the total and the per-store ones are partial —
              a trip finished without naming a store bumps one and not the
              other, so nothing here may reconcile them. */}
          <FactLines style={styles.footnote} numberOfLines={2} facts={summary} />
        </ScrollView>
      </View>

      {/* Rendered inside this Modal rather than beside it, for the reason
          GroceryCatalogSheet nests this sheet: a Modal presents from the view
          controller its React parent belongs to, so a sibling would be asking
          the screen's controller to present a second sheet while this one is
          already up. Each mounts the first time it opens (LazySheet): most
          opens of this sheet use none of them, and two of them sort the whole
          catalog. */}
      <LazySheet open={productSheet !== null}>
        <ProductSheet
          visible={productSheet !== null}
          itemId={item.id}
          editingProductId={productSheet === 'add' ? null : productSheet}
          onClose={() => setProductSheet(null)}
        />
      </LazySheet>
      <LazySheet open={subSheet !== null}>
        <SubstituteSheet
          visible={subSheet !== null}
          itemId={item.id}
          editingSubItemId={subSheet === 'add' ? null : subSheet}
          onClose={() => setSubSheet(null)}
        />
      </LazySheet>
      <LazySheet open={mergeSheetOpen}>
        <MergeItemSheet
          visible={mergeSheetOpen}
          itemId={item.id}
          initialPickedId={nameCollisionId}
          onClose={() => { setMergeSheetOpen(false); setNameCollisionId(null); }}
          onMerged={survivorId => {
            setMergeSheetOpen(false);
            setNameCollisionId(null);
            // The row this sheet is open for lost the merge — nothing left to
            // show, so the whole sheet closes rather than rendering over a
            // deleted item.
            if (survivorId !== item.id) onClose();
          }}
        />
      </LazySheet>
      <LazySheet open={nutritionSearchOpen}>
        <NutritionSearchSheet
          visible={nutritionSearchOpen}
          itemName={item.name}
          onClose={() => setNutritionSearchOpen(false)}
          onPick={nutrition => setItemNutrition(item.id, nutrition)}
          onOpenSettings={entryId => {
            setNutritionSearchOpen(false);
            onClose();
            onOpenSettings(entryId);
          }}
        />
      </LazySheet>
      <LazySheet open={nutritionPanelOpen}>
        <NutritionPanelSheet
          visible={nutritionPanelOpen}
          foodName={item.name}
          nutrition={item.nutrition}
          onClose={() => setNutritionPanelOpen(false)}
          onSave={nutrition => setItemNutrition(item.id, nutrition)}
        />
      </LazySheet>
      <NumberPadAccessory />
    </ItemSheetModal>
  );
}

/**
 * The item sheet's frame: a page sheet over the screen, or, inline, just its
 * content where it is placed (the second pane beside the list, see `TwoPane`),
 * nothing while it isn't visible. Every field here commits as it is edited, so
 * there is no unsaved state for the missing swipe-down to lose.
 */
function ItemSheetModal({
  inline, visible, onRequestClose, onDismiss, children,
}: {
  inline: boolean;
  visible: boolean;
  onRequestClose: () => void;
  onDismiss?: () => void;
  children: React.ReactNode;
}) {
  if (inline) return visible ? <>{children}</> : null;
  return (
    <SheetModal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onRequestClose}
      onDismiss={onDismiss}
    >
      {children}
    </SheetModal>
  );
}

/**
 * The row's sub-line: the ratio, then the caveat, then the direction. All
 * three are qualifications of the name above them — "both ways" is worth
 * saying because the link is directional, without it there's no way to tell a
 * pair the user ticked from one they didn't, short of opening the other item.
 */
function makeStyles(colors: Colors) {
  return StyleSheet.create({
    nutritionField: { gap: spacing.sm },
    limitFigures: { color: colors.text, fontSize: font.sm },
    nutritionDetail: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18 },
    infoChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    infoChip: {
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    infoChipText: { color: colors.textSecondary, fontSize: font.xs },
    nutritionActions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: spacing.xs },
    root: { flex: 1, backgroundColor: colors.bg },
    // Same 64 width the plain spacer held, now the field-search toggle — still
    // matches Done's own minWidth, so the title stays centered the way
    // GroceryAislesSheet's single-button header does.
    headerRight: { flexDirection: 'row', alignItems: 'center' },
    headerSearchButton: { width: 40, alignItems: 'center', justifyContent: 'center' },
    subRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm + 2,
    },
    // Between rows only, so the first one sits flush under the field's hint
    // the way the pill grids in the fields above do.
    subRowDivided: { borderTopWidth: border.hairline, borderTopColor: colors.separator },
    subBody: { flex: 1 },
    subName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    // The tick sits beside the name rather than at the row's trailing edge,
    // where the chevron already is — two glyphs at the same end read as one
    // control with a decoration on it.
    productRadio: { justifyContent: 'center' },
    productBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    subMeta: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.xxs },
    // Clears the last row, and gives the field's own bottom padding something
    // to sit under rather than jamming the pill against the separator below.
    subAdd: { marginTop: spacing.sm, alignSelf: 'flex-start' },
    productActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.xs,
      marginTop: spacing.smd,
      justifyContent: 'flex-end',
    },
    // The frozen portion's line under the Pantry pills. Its own top margin to
    // clear the pills, and a bottom one so the field's edge doesn't sit on the
    // last pill or the hint.
    portionBlock: { marginTop: spacing.smd, marginBottom: spacing.xs },
    // textSecondary rather than the hint grey: it states where some of the
    // food is, which is information rather than an aside.
    portionText: { fontSize: font.sm, color: colors.textSecondary },
    lowSwitchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.smd, marginTop: spacing.smd },
    lowSwitchLabel: { fontSize: font.sm, color: colors.text, flexShrink: 1 },
    portionHint: { fontSize: font.sm, color: colors.textTertiary, marginTop: spacing.xs },
    body: { padding: spacing.md, paddingBottom: spacing.xl },
    // No marginHorizontal on either — `body`'s own padding already insets them.
    fieldSearch: { marginBottom: spacing.md },
    searchEmpty: { color: colors.textTertiary, fontSize: font.sm, marginBottom: spacing.md },
    label: {
    ...fieldLabel(colors),
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
    input: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      borderWidth: border.sm,
      borderColor: 'transparent',
      paddingHorizontal: spacing.md,
      fontSize: font.md,
      color: colors.text,
      // No lineHeight on a TextInput — RN maps it onto the iOS paragraph style
      // with no baseline compensation, so the glyphs sit low in the box.
      minHeight: 44,
    },
    inputError: { borderColor: colors.red },
    // The same box as `input`, with the currency symbol living inside it so the
    // field reads as money before anything is typed into it.
    priceField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      minHeight: 44,
    },
    priceTargets: { marginBottom: spacing.sm },
    // Margin on both sides it needs, not just the one that happened to matter:
    // the hint below has no top margin of its own.
    brandStrictRow: { marginTop: spacing.sm, marginBottom: spacing.sm },
    brandAtBlock: { marginTop: spacing.sm },
    brandAtRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginBottom: spacing.sm,
    },
    // Fixed share of the row so the fields line up into a column rather than
    // stepping in and out with the length of each store's name.
    brandAtName: { flex: 1, fontSize: font.md, color: colors.text },
    brandAtInput: {
      flex: 1.4,
      // bgTertiary, not the bgSecondary the top-level `input` uses: these rows
      // sit *inside* the Stores card, which is itself bgSecondary, so the field
      // would be invisible against it in both themes. Same step up the row's
      // quantity pill takes over its own card.
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      fontSize: font.md,
      color: colors.text,
      // Same rule as `input` above — never lineHeight on a TextInput.
      minHeight: 40,
    },
    priceSymbol: { color: colors.textSecondary, fontSize: font.md },
    // No lineHeight, same as `input` — see the note there.
    priceInput: { flex: 1, fontSize: font.md, color: colors.text, padding: 0 },
    error: { fontSize: font.sm, color: colors.redText, marginTop: spacing.xs },
    mergeSuggestion: { alignSelf: 'flex-end', marginTop: spacing.smd },
    hint: { fontSize: font.sm, color: colors.textTertiary, marginBottom: spacing.sm },
    choiceBlock: { alignItems: 'flex-start', marginBottom: spacing.sm },
    choiceClear: { alignSelf: 'flex-end', marginTop: spacing.xs },
    // A row rather than bare accent text: this leaves the sheet for another
    // screen, and the chevron is what says so (same shape EditorRow uses).
    recipeLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      marginBottom: spacing.xs,
    },
    recipeLinkText: { flex: 1, fontSize: font.sm, color: colors.accent },
    // The three pickers share one card, so they read as a list of settings
    // rather than three floating grids — matching the editors' CollapsibleField
    // cards, whose dividers run full-width for want of an icon column.
    card: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      marginTop: spacing.md,
      overflow: 'hidden',
    },
    separator: { height: border.hairline, backgroundColor: colors.separator },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      padding: spacing.md,
      marginTop: spacing.md,
    },
    stepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    stepperHint: { flex: 1, fontSize: font.sm, color: colors.textTertiary },
    actionBody: { flex: 1 },
    actionLabel: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
    actionHint: { fontSize: font.sm, color: colors.textTertiary, marginTop: spacing.xxs },
    footnote: {
      fontSize: font.sm,
      color: colors.textTertiary,
      textAlign: 'center',
      marginTop: spacing.lg,
    },
  });
}
