import React, { useMemo, useRef, useState } from 'react';
import { Animated, Platform, View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ThumbIcon } from './ThumbIcon';
import { PinIcon } from './PinIcon';
import { useColors } from '../theme/ThemeContext';
import {
  spacing,
  font,
  fontWeight,
  radius,
  border,
  iconSize,
  interaction,
  checkboxRadius,
  flattenOverlay,
  type Colors,
} from '../theme';
import { useGroceryStore } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { GROCERY_NAME_MAX_LENGTH, type GroceryItem, type ItemProduct } from '../types';
import { InlineAction } from './InlineAction';
import { SwipeableRow } from './SwipeableRow';
import { SelectionDot } from './SelectionDot';
import { SwipeActionButtons } from './SwipeActionButtons';
import { usePaintSelectionRow } from './PaintSelection';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { convertQuantity, showContainerCount } from '../utils/unitConvert';
import { describeProduct, RATING_LABELS } from '../utils/groceryProduct';
import { formatPrice, formatPriceInput, parsePriceInput, priceToInput } from '../utils/groceryPrice';
import { groceryNameKey } from '../utils/groceryParse';
import { renameClash } from '../utils/groceryItemWrite';
import { recipeLedgerFor } from '../utils/recipeSources';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { TextField } from './TextField';
import { CheckPop } from './CheckPop';
import { PointerView, pointerMenuItem, type PointerMenuItem } from './PointerView';
import { runningOnMac } from '../utils/runningOnMac';
import { menuTitleCase } from '../utils/macMenu';
import { HoverTouchable } from './HoverTouchable';

// Matches GroceryItemSheet's own price field — "10000.00" is the longest a
// price this app allows (GROCERY_PRICE_MINOR_MAX) ever renders as.
const PRICE_INPUT_MAX_LENGTH = 8;

const CHECKBOX_SIZE = 24;
// Generous beyond the visual box, matching TaskItem's checkbox hitSlop —
// checking things off quickly while shopping must not get harder now that
// the checkbox is a smaller target than the whole row used to be.
const CHECKBOX_HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

interface Props {
  item: GroceryItem;
  /**
   * The one of this item's products the row is asking for, if any — see
   * GroceryItem.preferredProductId. Undefined is the common "no opinion" case.
   */
  product?: ItemProduct;
  onToggle: (id: string) => void;
  onEdit: (id: string) => void;
  /** Long-press starts a drag when given (see GroceryScreen); tap still toggles. */
  drag?: () => void;
  /** True on the copy rendered inside the floating drag card. */
  isActive?: boolean;
  /** While true, a tap selects instead of toggling, and neither drag nor edit fires. */
  selectionMode?: boolean;
  selected?: boolean;
  /** Its item sheet is the one open in the pane beside the list. Outlined, not tinted: an outline stays opaque in a swipe row. */
  paneActive?: boolean;
  onSelect?: (id: string) => void;
  /**
   * Swipe left to enter bulk selection with this row pre-selected — the same
   * entry point tasks use (#1378). No `whenAction`: rescheduling has no
   * meaning for a shopping-list line.
   */
  onSwipeSelect?: (id: string) => void;
  /**
   * Opens this item straight into its Substitutes field ("what can I use
   * instead?", #1578). A recipe ingredient row reaches the same field by
   * tapping the row at all, so it earns no glyph of its own — this row's tap
   * renames inline instead, which buys nothing, so the glyph is what makes
   * the field reachable without going through the ellipsis first.
   */
  onOpenSubstitutes?: (id: string) => void;
  /** Pinned for this trip. Drawn as a thumbtack beside the swap icon; absent `onTogglePin` hides the button. */
  pinned?: boolean;
  onTogglePin?: (id: string) => void;
  /**
   * "or pears" — this row's live either/or siblings, computed by the screen
   * (only it has the whole list) and absent for an ordinary row. Its own line
   * rather than folded into the note: at the shelf it's the difference between
   * buying one of these and buying all of them.
   *
   * Suppressed when `choicePosition` is set — the stitched card and its "OR"
   * divider already say this, and a row can't afford to say it twice.
   */
  alternatives?: string;
  /**
   * Set when this row sits directly next to its live either/or partner(s) —
   * computed by the screen, which is the only thing that knows what's
   * adjacent on screen (see `ListRow.choicePosition` in GroceryScreen). Draws
   * this row as one segment of a single stitched card — shared background,
   * only the outer corners of the run rounded, an "OR" divider after every
   * segment but the last — instead of a standalone card with its own
   * "or yellow cake mix" caption.
   */
  choicePosition?: 'first' | 'middle' | 'last';
  /**
   * "For “Change the water filter”" — the task whose supply this row is kept
   * stocked for, computed by the screen (only it can reach the task list) and
   * absent for every ordinary row.
   *
   * Provenance, and it shares the recipe caption's slot and suppression rules
   * rather than taking a sixth line: they answer the same question, and a row
   * carrying both would be spending two lines on where it came from at a shelf
   * where neither is what you're there to read.
   */
  stockedFor?: string;
  /**
   * "Usually Trader Joe's" — what this row has to say about the store you're
   * standing in, computed by the screen (only it knows the trip) and absent
   * both when no trip is running and on the rows the store already covers.
   * See utils/activeTrip.ts for why silence is the common case.
   */
  storeMarker?: string;
  /**
   * The substitute named in `storeMarker`'s "· or margarine" clause, present
   * only when `storeMarker` is an `unavailable` marker carrying one (see
   * TripMarker.substitute). Its presence is what makes the caption itself
   * tappable — every other marker stays inert text.
   */
  swapSubstituteId?: string;
  /** Tap the "· or margarine" clause: swap this item for that substitute. */
  onSwapForSubstitute?: (itemId: string, subItemId: string) => void;
  /**
   * Set only on the row a swap just landed on, and cleared by the screen a
   * moment later. A new value tints the row and fades the tint out, so the
   * swapped-in row can be found when it lands among rows already on the list.
   * Undefined on every other row, which is what keeps their memo intact.
   */
  flashStamp?: number;
  /**
   * The pill on a row in the trip's "Not at <store>" group ("Skip") or in its
   * "Skipped" group ("Put back"). Both are handed down as a label and one
   * stable handler rather than a closure per row, because this row is memoised.
   * The checkbox stays either way: the store may have it after all.
   */
  tripActionLabel?: string;
  onTripAction?: (itemId: string) => void;
  /**
   * What this item costs at the active trip's store, computed by the screen
   * (only it knows the trip and the item→shop links) — same hand-down as
   * `storeMarker`, and for the same reason: this row is memoised, and reading
   * itemShops here would re-render every row on any store write. Present
   * (possibly `null`, meaning no price known yet) only while a trip is
   * running; absent otherwise, which is what hides the chip below entirely.
   *
   * Only ever this store's own price or one typed during this trip, never a
   * price from another store (see `tripPriceFor`): it is what the field opens
   * holding, and an unlabelled Costco number in a field at Aldi reads as
   * Aldi's (#2936).
   */
  tripPriceMinor?: number | null;
  /**
   * Whether `tripPriceMinor` was actually set during *this* trip, as opposed
   * to being carried over from an earlier one — see `pricedSince`. Decides
   * whether the chip reads as an already-recorded value or an unconfirmed
   * guess worth checking.
   */
  tripPriceRecorded?: boolean;
  /**
   * Commits a price typed into the trip chip. `null` clears whatever price
   * was there — the screen resolves that to `setItemPrice`/`clearItemShopPrice`
   * against the trip's shop, since only it knows which one that is.
   */
  onSetTripPrice?: (id: string, minor: number | null) => void;
}

/**
 * One line of the shopping list.
 *
 * Built for a hand holding a trolley: the type is a size up from a task row,
 * and the box is 24pt rather than TaskItem's 20, since the box is the only
 * thing that ticks the row off. A tap on the name renames it in place, on
 * purpose: the row is not one big checkbox.
 * Long-press drags the row to another spot or another aisle; everything else is
 * behind the item sheet, reached by the trailing ellipsis, because a mis-swipe
 * in a supermarket aisle is a worse failure than an extra tap.
 *
 * Long-press used to open that sheet. It now drags, which is why the ellipsis
 * is not optional decoration — it is the only way in to editing, and the reason
 * moving the gesture cost nothing.
 *
 * Deliberately TouchableOpacity rather than PressableScale: this is a
 * full-width list row, and scaling one of those looks wrong (same rule
 * TaskItem follows). SwipeableRow now wraps it with only a select action
 * (#1378) — no `whenAction`, since there's nothing time-shaped to reschedule
 * on a shopping-list line, and the panel this component used to worry about
 * revealing as a no-op is simply never rendered when `whenAction` is omitted.
 */
// Map of this file (one component holding most of it; `grep -n '// ===='` is
// the table of contents):
//   bindings       theme, stores, the displayed quantity and where it sits
//   rename state   the inline rename's draft and its refusal message
//   trip price     the price field's draft, opening it, committing it
//   label          the accessibility label, in the captions' order
//   rename         opening, editing and committing the inline rename
//   render         the checkbox; the tap zone (name, captions, a quantity
//                  moved under the name, the trip price line, a quantity
//                  beside the name, the price icon); the trailing icons; then
//                  the card and its OR seam
// Below the component: styles.
/** How long the swapped-in row's tint takes to fade. The screen clears the stamp after this. */
export const SWAP_FLASH_MS = 1600;

export const GroceryRow = React.memo(function GroceryRow({
  item,
  product: preferredProduct,
  onToggle,
  onEdit,
  drag,
  isActive = false,
  selectionMode = false,
  selected = false,
  paneActive = false,
  onSelect,
  onSwipeSelect,
  onOpenSubstitutes,
  pinned = false,
  onTogglePin,
  alternatives,
  choicePosition,
  stockedFor,
  storeMarker,
  swapSubstituteId,
  onSwapForSubstitute,
  flashStamp,
  tripActionLabel,
  onTripAction,
  tripPriceMinor,
  tripPriceRecorded = false,
  onSetTripPrice,
}: Props) {
  // ==== bindings: theme, stores, the displayed quantity and where it sits ====
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const renameItem = useGroceryStore(s => s.renameItem);
  // Registers the card with the screen's PaintSelectionProvider, so a drag
  // down the column of selection dots picks up this row (#2944). Not the
  // floating drag copy, which would claim this row's id and evict it on
  // unmount. A no-op on a screen with no provider.
  const paintRowRef = usePaintSelectionRow(isActive ? null : item.id);
  // The landing tint after a swap. A native-driven opacity over a solid
  // colour, behind the content, so the row's own opaque card shows through
  // as it fades and nothing bleeds through a swipe panel.
  const flash = useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    if (flashStamp === undefined) return;
    flash.setValue(1);
    Animated.timing(flash, {
      toValue: 0,
      duration: SWAP_FLASH_MS,
      useNativeDriver: true,
    }).start();
  }, [flashStamp, flash]);
  const unitSystem = useSettingsStore(s => s.unitSystem);
  const currencySymbol = useSettingsStore(s => s.currencySymbol);
  const hideRecipeNames = useSettingsStore(s => s.hideGroceryRecipeNames);

  // The row is read-only text, so it shows the amount in the reader's units.
  // The item sheet's field deliberately doesn't — that one is editable, and an
  // editable field has to show what's stored.
  //
  // A row two recipes want says which amount is whose (`recipeLedgerFor`):
  // amounts that don't add up are drawn one per recipe under the name instead of
  // as one joined string, so the merged pill is left out for them.
  const recipeLedger = recipeLedgerFor(item);
  const ledgerLines =
    recipeLedger?.kind === 'ledger'
      ? recipeLedger.lines.map(l => ({ title: l.title, quantity: showContainerCount(convertQuantity(l.quantity ?? '', unitSystem).text) }))
      : null;
  const shownQuantity = ledgerLines ? '' : showContainerCount(convertQuantity(item.quantity ?? '', unitSystem).text);
  // The quantity pill follows the name on its line and drops to a line of its
  // own under it when the two don't fit together ("2 x 14 oz cans, drained",
  // or "Fire-roasted diced tomatoes" beside "2 x 400 ml" during a trip, #2946).
  // The row's own wrap decides, which is the real layout rather than the
  // character-count estimate this used to make, and it is the same answer
  // whatever else is on the row (a trip's price icon, selection mode), so
  // nothing moves under the finger. While the name is being renamed there is
  // no name line to wrap, so the pill goes under the field.
  const quantityPill = (extra?: object) =>
    !!shownQuantity && (
      <View
        style={[
          styles.qtyPill,
          styles.qtyPillInline,
          extra,
          item.checked && styles.qtyPillChecked,
          item.checked && styles.qtyPillUnderChecked,
        ]}
      >
        <Text
          style={[styles.qtyText, styles.qtyTextUnder, item.checked && styles.qtyTextChecked]}
          numberOfLines={2}
        >
          {shownQuantity}
        </Text>
      </View>
    );

  // ==== rename state ====
  // Tapping the name/quantity/star area used to toggle checked, same as the
  // rest of the row. Issue #1222: that's the only way in, so it now swaps the
  // name into an inline TextInput instead — the checkbox (its own zone below)
  // is what toggles checked now.
  // The box flips on the tap and the write follows a frame later, as a
  // subtask's does on a task row: the write re-renders the whole list, and the
  // tick used to wait for that. `checkWritesPending` counts taps whose write
  // hasn't run, so a double tap doesn't drop back to the stored value between.
  const [checkOverride, setCheckOverride] = useState<boolean | null>(null);
  const checkWritesPending = useRef(0);
  const boxChecked = checkOverride ?? item.checked;
  const toggleFromBox = () => {
    setCheckOverride(!boxChecked);
    checkWritesPending.current += 1;
    requestAnimationFrame(() => {
      onToggle(item.id);
      checkWritesPending.current -= 1;
      if (checkWritesPending.current === 0) setCheckOverride(null);
    });
  };
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(item.name);
  // A refused rename used to be an error haptic and nothing else, which on a
  // silent phone is no answer at all. The row keeps the typed name and says
  // why instead, the way GroceryItemSheet's own name field does — it has no
  // room for that field's "Merge with it instead" button, so it names the item
  // that's in the way and points at the sheet, which offers the merge.
  //
  // Blanking the field is the way back out of a refusal, same as it always was
  // for "changed my mind" — an empty or unchanged name reverts and closes.
  const [nameError, setNameError] = useState<string | null>(null);
  // The row the refused name matches, so the error can offer to merge into it.
  const [nameClash, setNameClash] = useState<{ id: string; name: string } | null>(null);
  // onSubmitEditing is followed by onBlur, so a refusal that stays in edit
  // mode would be told twice. Remember what was already refused and say
  // nothing more until the text changes.
  const refusedName = useRef<string | null>(null);

  // ==== trip price: state, opening and committing the field ====
  // The trip price chip's own inline edit, same shape as renaming above:
  // tapping the chip swaps it for a TextInput, blurring or submitting
  // commits. Kept in this row rather than lifted to the screen because it's
  // purely a transient "am I mid-edit" flag with no bearing on any other row.
  const [pricingActive, setPricingActive] = useState(false);
  const [draftPrice, setDraftPrice] = useState('');

  // The trip price chip is on this row at all, and whether it has a price of
  // this trip's to show — which decides where on the row it sits (#2946).
  const tripPriceShown = !!onSetTripPrice && !selectionMode;
  const priceRecorded = tripPriceRecorded && tripPriceMinor != null;

  const startPricing = () => {
    setDraftPrice(tripPriceMinor != null ? priceToInput(tripPriceMinor) : '');
    setPricingActive(true);
  };

  const commitPrice = () => {
    // Mirrors GroceryItemSheet's own commitPrice: blank clears an existing
    // price, an unparseable typo is left alone rather than treated as a
    // clear, and a price unchanged from what's already there writes nothing.
    if (!pricingActive) return;
    setPricingActive(false);
    const trimmed = draftPrice.trim();
    if (!trimmed) {
      if (tripPriceMinor != null) onSetTripPrice?.(item.id, null);
      return;
    }
    const parsed = parsePriceInput(trimmed);
    if (parsed !== null && parsed !== tripPriceMinor) onSetTripPrice?.(item.id, parsed);
  };

  // ==== label: what the row announces ====
  // Brand and variant name one product, so they compose into one caption line
  // rather than taking one each — a fifth treatment on a row that can already
  // be four captions tall is past what's readable while walking. See
  // describeProduct for the wording rules.
  //
  // Resolved by the screen and handed down rather than looked up here: this
  // row is memoised, and reading the products array in it would re-render
  // every row on the list whenever any item's products changed.
  const product = describeProduct(preferredProduct);

  const label = [
    item.name,
    // Before the quantity, matching the caption order on screen — and read out
    // at all, since a row whose whole point is "this brand" would otherwise
    // announce identically to one with no preference set.
    product ? `, ${product}` : '',
    // Right behind the product it rates — see the icon on the same line below.
    preferredProduct?.rating ? `, ${RATING_LABELS[preferredProduct.rating].toLowerCase()}` : '',
    shownQuantity ? `, ${shownQuantity}` : '',
    ledgerLines ? ledgerLines.map(l => `, ${l.quantity ? `${l.quantity} ` : ''}for ${l.title}`).join('') : '',
    recipeLedger?.kind === 'count' ? `, for ${recipeLedger.count} recipes` : '',
    item.checked ? ', in cart' : '',
  ].join('');

  // ==== rename: open, edit, commit ====
  const startRename = () => {
    if (selectionMode) {
      onSelect?.(item.id);
      return;
    }
    setDraftName(item.name);
    setNameError(null);
    setNameClash(null);
    refusedName.current = null;
    setRenaming(true);
  };

  const editDraftName = (text: string) => {
    setDraftName(text);
    // The message is about the name that was refused, so any edit retires it
    // and re-arms the check for whatever is typed next.
    if (nameError) setNameError(null);
    setNameClash(null);
    refusedName.current = null;
  };

  const commitRename = () => {
    // onSubmitEditing fires onBlur right behind it (submitting blurs the
    // field), and unmounting the TextInput on the way out fires onBlur again
    // — guard so a single edit only ever writes once.
    if (!renaming) return;
    const trimmed = draftName.trim();
    // Empty or unchanged is a no-op, not a rename — nothing to write, and
    // reverting silently is friendlier than an error for "changed my mind".
    if (!trimmed || trimmed === item.name) {
      setRenaming(false);
      setNameError(null);
      return;
    }
    if (trimmed === refusedName.current) return;
    // The same name another row already has is the same thing twice, not a
    // choice between two things, so fold this row into that one (the merge
    // files its own undo). A plural match ("Apples" beside "Apple") may be a
    // typo, so that one is refused and offers the merge as a button below.
    const exact = renameClash(useGroceryStore.getState().items, item.id, trimmed);
    if (exact && exact.nameKey === groceryNameKey(trimmed)) {
      animateLayout();
      if (useGroceryStore.getState().mergeItems(item.id, exact.id)) {
        haptics.success();
        return;
      }
    }
    if (!renameItem(item.id, trimmed)) {
      // Stay in edit mode holding what was typed: the name is refused because
      // some other row already claims it, and reverting the field would take
      // away the text the user needs to correct. Read non-reactively —
      // subscribing this memoised row to the items array would re-render every
      // row on the list whenever any item changed.
      // The store's own check, so the row names the item the store refused on
      // (plural-aware: "Apples" beside an "Apple" row).
      const collision = renameClash(useGroceryStore.getState().items, item.id, trimmed);
      setNameClash(collision ? { id: collision.id, name: collision.name } : null);
      // A merge is offered right under the message (`mergeIntoClash`), so the
      // text states the situation and does not send the person elsewhere.
      setNameError(
        !collision
          ? 'Another item already has that name.'
          : groceryNameKey(collision.name) === groceryNameKey(trimmed)
            ? `You already have ${collision.name} in your catalog.`
            : `That’s the same as ${collision.name}, which you already have.`,
      );
      refusedName.current = trimmed;
      haptics.error();
      return;
    }
    setRenaming(false);
    setNameError(null);
  };

  // Folds this row into the one its new name matches. The merge files its own
  // undo, so it needs no confirm. The row unmounts when its item is deleted.
  const mergeIntoClash = () => {
    if (!nameClash) return;
    animateLayout();
    if (useGroceryStore.getState().mergeItems(item.id, nameClash.id)) haptics.success();
    else haptics.error();
  };

  // ==== render. Everything below is JSX ====
  // Shared by the swipe and the iPhone Mirroring button, so the two can't
  // disagree about what selecting this row does.
  const swipeSelect = onSwipeSelect ? {
    onSelect: () => onSwipeSelect(item.id),
    accessibilityLabel: `Select ${item.name}`,
  } : undefined;

  // ==== the right-click menu (Mac) ====
  // What the row already offers, under the condition that shows it: the
  // checkbox, a tap on the name, the trip's price and skip, the substitutes
  // and ellipsis buttons, and the select swipe. None while selecting.
  const contextMenuItems: PointerMenuItem[] | undefined = !runningOnMac() || selectionMode ? undefined : [
    item.checked
      ? pointerMenuItem('toggle', 'Uncheck', 'circle')
      : pointerMenuItem('toggle', 'Check Off', 'checkmark.circle'),
    pointerMenuItem('rename', 'Rename', 'character.cursor.ibeam'),
    pointerMenuItem('edit', 'Edit…', 'pencil'),
    ...(onOpenSubstitutes ? [pointerMenuItem('substitutes', 'What Can I Use Instead?', 'arrow.left.arrow.right')] : []),
    ...(tripPriceShown ? [pointerMenuItem('price', priceRecorded ? 'Change Price' : 'Add a Price', 'tag')] : []),
    ...(tripActionLabel && onTripAction ? [pointerMenuItem('trip', menuTitleCase(tripActionLabel), '')] : []),
    ...(swipeSelect ? [pointerMenuItem('select', 'Select', 'checklist')] : []),
  ];
  const handleContextMenu = (id: string) => {
    switch (id) {
      case 'toggle': onToggle(item.id); return;
      case 'rename': startRename(); return;
      case 'edit': onEdit(item.id); return;
      case 'substitutes': onOpenSubstitutes?.(item.id); return;
      case 'price': startPricing(); return;
      case 'trip': onTripAction?.(item.id); return;
      case 'select': swipeSelect?.onSelect(); return;
    }
  };

  const rowBody = (
    <PointerView
      style={[
        styles.row,
        selectionMode && selected && styles.rowSelected,
      ]}
      menuItems={contextMenuItems}
      onMenuSelect={handleContextMenu}
    >
      {flashStamp !== undefined && (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.swapFlash, { opacity: flash }]}
        />
      )}
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={() => (selectionMode ? onSelect?.(item.id) : toggleFromBox())}
        onLongPress={selectionMode ? undefined : drag ?? (() => onEdit(item.id))}
        delayLongPress={interaction.delayLongPress}
        hitSlop={CHECKBOX_HIT_SLOP}
        style={selectionMode ? styles.checkboxSelecting : undefined}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selectionMode ? selected : boxChecked }}
        accessibilityLabel={label}
        accessibilityHint={
          selectionMode
            ? undefined
            : drag ? 'Long press to move to another aisle' : 'Long press to edit'
        }
      >
        {/* Cart state, always, selecting or not. This used to fill accent
            with a tick for a *selected* row, which read as checked off (and
            hid the green of the rows really in the cart for as long as
            selection lasted). Selection is the SelectionDot at the other end
            of the row, the same split every other selectable list makes
            (#2944). The touch target still selects while selecting, and its
            accessibility state follows: the dot is not its own element. */}
        <CheckPop
          checked={boxChecked}
          style={styles.checkbox}
          checkedStyle={styles.checkboxChecked}
          markStyle={styles.checkmarkInCart}
        >
          <Ionicons name="checkmark" size={iconSize.sm} color={colors.onDone} />
        </CheckPop>
      </HoverTouchable>

      <TouchableOpacity
        style={styles.tapZone}
        activeOpacity={interaction.activeOpacity}
        onPress={startRename}
        onLongPress={selectionMode ? undefined : drag ?? (() => onEdit(item.id))}
        delayLongPress={interaction.delayLongPress}
        accessibilityRole={selectionMode ? 'checkbox' : 'button'}
        accessibilityState={selectionMode ? { checked: selected } : undefined}
        accessibilityLabel={selectionMode ? label : `Rename ${item.name}`}
      >
        <View style={styles.body}>
          {renaming ? (
            <TextField
              style={styles.nameInput}
              value={draftName}
              onChangeText={editDraftName}
              onBlur={commitRename}
              onSubmitEditing={commitRename}
              autoFocus
              selectTextOnFocus
              // Off for the same reason GroceryAddField's own name input has
              // them off: a grocery name is a shelf word, not prose, and iOS
              // applies a pending autocorrection when the field resigns first
              // responder — which is the very blur that commits the rename.
              // "skyr" went in and "Skier" came back out, so commitRename saw
              // the name it already had and correctly did nothing, which reads
              // as a rename that silently refuses to happen.
              autoCorrect={false}
              spellCheck={false}
              maxLength={GROCERY_NAME_MAX_LENGTH}
              returnKeyType="done"
              accessibilityLabel="Item name"
            />
          ) : (
            <View style={styles.nameLine}>
              <Text
                style={[styles.name, styles.nameInLine, item.checked && styles.nameChecked]}
                numberOfLines={2}
              >
                {item.name}
              </Text>
              {quantityPill()}
            </View>
          )}
          {renaming && !!nameError && <Text style={styles.nameError}>{nameError}</Text>}
          {renaming && !!nameClash && (
            <InlineAction
              label={`Merge into ${nameClash.name}`}
              icon="git-merge-outline"
              onPress={mergeIntoClash}
              haptic
              style={styles.mergeAction}
            />
          )}
          {/* First and never suppressed, because it is the one caption that
              changes which box leaves the shelf. Deliberately its own line
              rather than trailing the name: the name is numberOfLines={1} and
              flexes against the quantity pill, so on anything longer than
              "cottage cheese" an inline brand is the first thing truncated
              away — losing exactly the word the row was captioned for. The
              variant rides on this same line for the same reason it can't
              afford its own: a branded, varianted, noted row with a store
              marker would be six lines tall. */}
          {!!product && (
            <View style={styles.brandRow}>
              {/* The rating rides on the same line as the box it rates,
                  rather than a caption of its own — a row is already up to
                  four lines tall, and this is a mark on the product's name,
                  not a new fact. "Loved" and "avoid" both get one: an avoid
                  box stays on the list on purpose (see productsForItem), so
                  the whole point is seeing it here, right before you'd pick
                  the same one up again. */}
              {preferredProduct?.rating === 'loved' && (
                <ThumbIcon size={iconSize.xs} color={colors.orangeText} />
              )}
              {preferredProduct?.rating === 'avoid' && (
                <ThumbIcon down size={iconSize.xs} color={colors.red} />
              )}
              <Text style={styles.brand} numberOfLines={1}>
                {product}
              </Text>
            </View>
          )}
          {/* While the name is a field it has no line to share, so the pill
              goes under it. Otherwise the pill is on the name's own line
              (`nameLine`), where the row's wrap puts it after the name or,
              when the two don't fit together, under it (#2946). Inside the
              tap zone, so tapping it renames and holding it drags. */}
          {renaming && quantityPill(styles.qtyPillUnder)}
          {/* One amount per recipe, each with its recipe under it. Same pill
              as the quantity above, so it reads as the same field; the pairs
              sit `spacing.xs` apart and the title hugs its amount, or the
              list reads as four unrelated captions. */}
          {ledgerLines?.map((line, i) => (
            <View key={`${i}-${line.title}`} style={styles.ledgerEntry}>
              {!!line.quantity && (
                <View
                  style={[
                    styles.qtyPill,
                    styles.qtyPillUnder,
                    styles.ledgerPill,
                    item.checked && styles.qtyPillChecked,
                    item.checked && styles.qtyPillUnderChecked,
                  ]}
                >
                  <Text
                    style={[styles.qtyText, styles.qtyTextUnder, item.checked && styles.qtyTextChecked]}
                    numberOfLines={2}
                  >
                    {line.quantity}
                  </Text>
                </View>
              )}
              <Text style={styles.note} numberOfLines={2}>{line.title}</Text>
            </View>
          ))}
          {!!item.note && (
            <Text style={styles.note} numberOfLines={1}>
              {item.note}
            </Text>
          )}
          {/* A note the user wrote themselves outranks this — it's their own
              word on the row, and the two together would be one caption too
              many. The recipe stays reachable by opening the row itself,
              which is where the source recipe is now shown as a link.

              The store marker outranks it too, and only it: where this came
              from is provenance, which is the least useful thing to know at a
              shelf, while "not at Safeway" is the one line that can send you
              somewhere else. A note is never suppressed — "the blue cap one"
              is shelf information, which is exactly what you're here for. */}
          {!hideRecipeNames && !item.note && !storeMarker && !!item.sourceRecipeTitle && (
            <Text style={styles.note} numberOfLines={2}>
              For “{item.sourceRecipeTitle}”
            </Text>
          )}
          {/* Amounts that already add up to one quantity leave only how many
              recipes asked. Same slot and suppressions as the single recipe's
              line: the names are in the item sheet. */}
          {!hideRecipeNames && recipeLedger?.kind === 'count' && !item.note && !storeMarker && (
            <Text style={styles.note} numberOfLines={1}>
              For {recipeLedger.count} recipes
            </Text>
          )}
          {/* Same slot, same two suppressions, and behind the recipe stamp when
              a row somehow carries both: that stamp is about *this* add, where
              a supply is a standing arrangement that will still be true next
              week. Without this line a row put on the list by a supply is the
              only automatic add in the app that arrives with no account of
              itself, and its cause is on a different screen. */}
          {!item.note && !storeMarker && !item.sourceRecipeTitle && !!stockedFor && (
            <Text style={styles.note} numberOfLines={1}>
              {stockedFor}
            </Text>
          )}
          {/* Tappable only when the marker is carrying a substitute — every
              other marker (withoutBrand/only/usually, or unavailable with
              nothing to swap to) is inert text, same as before. Not while
              selecting: a tap there has to select the row like the rest of
              it does, not swap an item out from under the selection. */}
          {!!storeMarker && !!swapSubstituteId && !selectionMode ? (
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              onPress={() => onSwapForSubstitute?.(item.id, swapSubstituteId)}
              hitSlop={{ top: 6, bottom: 6, left: 0, right: 40 }}
              accessibilityRole="button"
              accessibilityLabel={`${storeMarker}. Double tap to put it on the list instead.`}
            >
              <Text style={styles.storeMarker} numberOfLines={1}>{storeMarker}</Text>
            </TouchableOpacity>
          ) : (
            !!storeMarker && (
              <Text style={styles.storeMarker} numberOfLines={1}>{storeMarker}</Text>
            )
          )}
          {!!alternatives && !choicePosition && (
            <Text style={styles.alternatives} numberOfLines={1}>{alternatives}</Text>
          )}
          {/* The trip price once there's one to show, or while it's being
              typed: its own line under the name rather than beside it (#2946).
              Present only while a trip is running (see onSetTripPrice) and
              not while selecting. Two of the chip's three states, same shape
              as the inline rename above: recorded (a pill, tap to correct it)
              and mid-edit (a TextInput swapped in for it). The idle state is
              the icon at the end of the row, below, since a line per row for
              an empty price would make every row taller for the whole trip.
              The recorded pill is the one state worth a word: it's the only
              thing on the row a trip asked the user to do. */}
          {tripPriceShown && (pricingActive || priceRecorded) && (
            <View style={styles.tripPriceLine}>
              {pricingActive ? (
                <View style={styles.priceField}>
                  <Text style={styles.priceSymbol}>{currencySymbol}</Text>
                  <TextField
                    style={styles.priceInput}
                    value={draftPrice}
                    onChangeText={text => setDraftPrice(formatPriceInput(text))}
                    onBlur={commitPrice}
                    onSubmitEditing={commitPrice}
                    autoFocus
                    keyboardType="number-pad"
                    returnKeyType="done"
                    inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                    // Names the field rather than showing a formatted number.
                    // Placeholder text is textTertiary, the same grey a hint uses,
                    // so "0.00" sitting in a price box reads as a price already
                    // saved rather than as an empty field.
                    placeholder="Price"
                    placeholderTextColor={colors.textTertiary}
                    maxLength={PRICE_INPUT_MAX_LENGTH}
                    accessibilityLabel={`Price for ${item.name}`}
                    selectTextOnFocus
                  />
                  {/* Mounted by the row rather than by the grocery screen, because
                      the field it belongs to is the row's own: pricingActive is
                      this row's transient mid-edit flag, and only one row is ever
                      in it (committing on blur is what ends the last one). The
                      screen would have to be told which row is editing to do the
                      same job. Several mounted copies are safe anyway — see
                      NumberPadAccessory. */}
                  <NumberPadAccessory />
                </View>
              ) : (
                <TouchableOpacity
                  activeOpacity={interaction.activeOpacity}
                  onPress={startPricing}
                  hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Price ${formatPrice(tripPriceMinor!, currencySymbol)}. Double tap to change it.`}
                >
                  <View style={styles.pricedPill}>
                    <Text style={styles.pricedPillText} numberOfLines={1}>
                      {formatPrice(tripPriceMinor!, currencySymbol)}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* The trip price's idle state, and the only one left beside the name:
            a bare icon on a fixed, narrow box, the short fixed kind of thing
            that may share a row with a name. Its recorded pill and the field
            that edits it live on their own line under the name (see
            `tripPriceLine` above), because a price is a label that grows, and
            beside a long quantity it left the name 40pt of a 390pt row
            (#2946). Hidden while selecting, same as the trailing icons below:
            a tap here has to select the row, not open an edit.

            The bare icon is deliberately not an InlineAction. It sits on
            every row while a trip is live, not just the ones already in the
            cart, so a labeled pill beside every item would be the row-level
            noise this was built to avoid. */}
        {tripPriceShown && !pricingActive && !priceRecorded && (
          <HoverTouchable
            activeOpacity={interaction.activeOpacity}
            style={styles.priceIconButton}
            onPress={startPricing}
            // Out to a 40x44 target around the narrow box, a little less on
            // the right where the swap icon's own slop begins.
            hitSlop={{ top: 6, bottom: 6, left: 12, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Add a price for ${item.name}`}
          >
            <Ionicons name="pricetag-outline" size={iconSize.md} color={colors.textTertiary} />
          </HoverTouchable>
        )}
      </TouchableOpacity>

      {!selectionMode && !!tripActionLabel && !!onTripAction && (
        <InlineAction
          label={tripActionLabel}
          onPress={() => onTripAction(item.id)}
          haptic
          accessibilityLabel={`${tripActionLabel} ${item.name}`}
        />
      )}

      {/* Tertiary grey, like the ellipsis beside it, and left of it: the
          ellipsis opens the whole item sheet, this one asks the single
          question — what can I use instead — in a sheet of its own. It used to
          open that same item sheet at its Substitutes field, which is a long
          editor in answer to a one-line question. */}
      {!selectionMode && !!onTogglePin && (
        <HoverTouchable
          onPress={() => onTogglePin(item.id)}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityState={{ selected: pinned }}
          accessibilityLabel={pinned ? `Unpin ${item.name}` : `Pin ${item.name}`}
        >
          <PinIcon filled={pinned} size={iconSize.sm} color={pinned ? colors.orangeText : colors.textTertiary} />
        </HoverTouchable>
      )}
      {!selectionMode && !!onOpenSubstitutes && (
        <HoverTouchable
          onPress={() => onOpenSubstitutes(item.id)}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`What can I use instead of ${item.name}?`}
        >
          <Ionicons name="swap-horizontal-outline" size={iconSize.sm} color={colors.textTertiary} />
        </HoverTouchable>
      )}

      {/* Long-press still opens the same sheet, but nothing on screen says so
          — and quantity and a wrong aisle are things people genuinely fix. A
          quiet trailing target is what makes that reachable without teaching
          a gesture. Hidden while selecting: editing isn't on offer there. */}
      {!selectionMode && (
        <HoverTouchable
          onPress={() => onEdit(item.id)}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item.name}`}
        >
          <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textTertiary} />
        </HoverTouchable>
      )}
      <SwipeActionButtons enabled={!isActive && !selectionMode} selectAction={swipeSelect} />

      {/* In the slot the swap and ellipsis icons give up while selecting, so
          nothing moves aside for it. On every row, picked or not: the empty
          rings are what say selection is on before anything is picked. */}
      {selectionMode && (
        <SelectionDot selected={selected} onPress={() => onSelect?.(item.id)} />
      )}
    </PointerView>
  );

  return (
    <View
      ref={paintRowRef}
      style={[
        styles.itemWrapper,
        item.checked && styles.itemWrapperChecked,
        isActive && styles.itemWrapperActive,
        paneActive && !selectionMode && styles.itemWrapperPaneActive,
        choicePosition === 'first' && styles.itemWrapperChoiceFirst,
        choicePosition === 'middle' && styles.itemWrapperChoiceMiddle,
        choicePosition === 'last' && styles.itemWrapperChoiceLast,
      ]}
    >
      {/* SwipeableRow stays mounted through the selectionMode toggle rather
          than swapping for a bare rowBody — swapping it unmounts the panel
          mid-close-animation (the very moment its own select action just
          fired), which is what read as the swipe panel freezing instead of
          sliding shut. `enabled` turns the gesture off without disturbing
          the mount, same as every other list's row. */}
      <SwipeableRow
        enabled={!isActive && !selectionMode}
        selectAction={swipeSelect}
      >
        {rowBody}
      </SwipeableRow>
      {/* The seam between two stitched segments — everything but the last one
          gets it. Decorative only: VoiceOver already gets nothing from the
          "or …" caption this replaces (the row's own accessibilityLabel wins
          over its child Text nodes), so this stays silent too rather than
          being the first thing on the row to speak up. */}
      {(choicePosition === 'first' || choicePosition === 'middle') && (
        <View style={styles.choiceDivider} accessible={false} importantForAccessibility="no">
          <View style={styles.choiceDividerLine} />
          <Text style={styles.choiceDividerLabel}>OR</Text>
          <View style={styles.choiceDividerLine} />
        </View>
      )}
    </View>
  );
});

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    // The card: margin, radius and resting background. Split from `row`
    // (below) the same way TaskItem splits itemWrapper from its row — a
    // SwipeableRow's child must render flush, with no radius or margin of its
    // own, or the swipe panel it reveals shows through the gaps around a
    // rounded, inset child instead of filling the card. No separate clip
    // layer is needed here the way TaskItem needs one: this row carries no
    // shadow, so putting overflow:hidden directly on this same wrapper (below)
    // costs nothing.
    itemWrapper: {
      backgroundColor: colors.bgSecondary,
      marginHorizontal: spacing.md,
      marginVertical: spacing.xxs,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    // An outline, drawn inside the card, so the row is no taller than its neighbors.
    itemWrapperPaneActive: {
      outlineWidth: 2,
      outlineColor: colors.accent,
      outlineOffset: -2,
    },
    itemWrapperActive: {
      // The lifted card, one surface brighter — the same "picked up" treatment
      // a dragged aisle gets in GroceryAislesSheet.
      backgroundColor: colors.bgTertiary,
    },
    itemWrapperChecked: {
      // The card keeps its full surface and only its *contents* mute. An
      // opacity on the whole row reads fine in dark (#1C1C1E over #000) but
      // dissolves in light, where a white card at 55% just fades into the
      // #F2F2F7 page and the row stops looking like a row.
      backgroundColor: colors.bgSunken,
    },
    // A stitched either/or run: same background carried across every segment
    // (itemWrapper's own bgSecondary already does that, unchanged), zero gap
    // between segments, and only the run's own outer corners rounded — the
    // rest read as one continuous card, which is the whole point.
    itemWrapperChoiceFirst: {
      marginBottom: 0,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    },
    itemWrapperChoiceMiddle: {
      marginTop: 0,
      marginBottom: 0,
      borderRadius: 0,
    },
    itemWrapperChoiceLast: {
      marginTop: 0,
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
    },
    choiceDivider: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
    },
    choiceDividerLine: {
      flex: 1,
      height: border.hairline,
      backgroundColor: colors.separator,
    },
    // Same accentSubtle-fill/accentText-foreground pairing InlineAction uses
    // for its own pill — this is a badge, not a link, so it isn't bare accent
    // text.
    choiceDividerLabel: {
      fontSize: font.xs,
      fontWeight: fontWeight.bold,
      letterSpacing: 0.5,
      color: colors.accentText,
      backgroundColor: colors.accentSubtle,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xxs,
      borderRadius: radius.full,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 14,
      paddingHorizontal: spacing.md,
      gap: spacing.md,
      minHeight: 52,
    },
    // Takes precedence over the checked background — a selected row reads as
    // selected even inside the cart section. Applied on the inner row (not
    // itemWrapper) since it has to win over itemWrapperChecked in the same
    // array position SwipeableRow's child renders at.
    //
    // Opaque, not a translucent tint directly: this can be applied the
    // instant a swipe-select commits, while SwipeableRow's own panel is
    // still open behind this row mid-close-animation. A translucent
    // background there lets the panel's solid color bleed through for the
    // whole close, then vanish abruptly when the panel finally snaps shut —
    // reading as a transparency glitch rather than the row settling into its
    // selected tint. Flattening it against the row's own resting background
    // keeps the same look in the normal (non-swiping) selected state.
    rowSelected: {
      backgroundColor: flattenOverlay(colors.accent + '1A', colors.bgSecondary),
    },
    // 20%, where the selected tint is 10%: this one fades away, so it starts
    // stronger to be seen at all in Light.
    swapFlash: {
      backgroundColor: flattenOverlay(colors.accent + '33', colors.bgSecondary),
    },
    checkbox: {
      width: CHECKBOX_SIZE,
      height: CHECKBOX_SIZE,
      borderRadius: checkboxRadius(CHECKBOX_SIZE),
      borderWidth: border.md,
      borderColor: colors.controlBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // While selecting, a tap here picks the row instead of putting it in the
    // cart, so the box recedes the way TaskItem's circle does.
    checkboxSelecting: {
      opacity: 0.35,
    },
    checkboxChecked: {
      backgroundColor: colors.done,
      borderColor: colors.done,
      opacity: 0.7,
    },
    // The tick sits beside the box rather than in it (see CheckPop), so it
    // takes the box's dimming separately.
    checkmarkInCart: {
      opacity: 0.7,
    },
    tapZone: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    body: {
      flex: 1,
    },
    name: {
      fontSize: font.lg,
      fontWeight: fontWeight.medium,
      color: colors.text,
    },
    // The name and its quantity pill: one line when both fit, and the wrap
    // puts the pill under the name when they don't. `alignItems: 'center'`
    // keeps the pill level with a one-line name.
    nameLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: spacing.sm,
      rowGap: spacing.xs,
    },
    // Lets a name longer than the line wrap in its own box instead of
    // overflowing the row.
    nameInLine: {
      flexShrink: 1,
    },
    nameChecked: {
      textDecorationLine: 'line-through',
      color: colors.textSecondary,
    },
    nameInput: {
      fontSize: font.lg,
      fontWeight: fontWeight.medium,
      color: colors.text,
      padding: 0,
      // Matches the Text row's box so swapping in the input doesn't nudge
      // the row's height — see the "never lineHeight on TextInput" rule.
      minHeight: font.lg + 6,
    },
    // The one caption on this row that is a warning, so it's the one that gets
    // a colour — it appears only while a rename is being refused, and it goes
    // away as soon as the text changes.
    mergeAction: {
      alignSelf: 'flex-start',
      marginTop: spacing.xsm,
    },
    nameError: {
      fontSize: font.sm,
      color: colors.redText,
      marginTop: spacing.xxs,
    },
    // The fourth caption treatment, and the loudest of them — semibold on
    // textSecondary, where `alternatives` is medium on the same colour and both
    // greys below are tertiary. The ranking is by how much the line changes
    // what you pick up: the brand and variant together decide which tub, an
    // either/or decides which of two items, the store marker sends you
    // elsewhere, a note qualifies.
    //
    // Semibold at font.sm is not new here — it's what qtyText already uses on
    // this row, so this reads as the row's existing emphasis weight rather than
    // a fifth thing. No accent tint: a coloured caption on every branded row
    // would make a list of preferences look like a list of warnings.
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      marginTop: 1,
    },
    brand: {
      fontSize: font.sm,
      fontWeight: fontWeight.semibold,
      color: colors.textSecondary,
      flexShrink: 1,
    },
    // Upright and a step brighter than the note above it, same treatment the
    // recipe screen gives an either/or ingredient — this is a fact about what
    // to buy, not a remark about the row.
    alternatives: {
      fontSize: font.sm,
      fontWeight: fontWeight.medium,
      color: colors.textSecondary,
      marginTop: 1,
    },
    // Deliberately its own third treatment, between `note` and `alternatives`
    // — it borrows the weight of one and the colour of the other. A row can
    // carry all three at once (a noted either/or item on record elsewhere),
    // and at identical styling the captions run together into one block you
    // can't read at a glance while walking: weight separates it from the note,
    // tone from the alternatives.
    //
    // No colour of its own beyond that. "Not at Safeway" and "Usually Trader
    // Joe's" are told apart by their words, and a warning tint on a row you're
    // walking past would make the quiet version of this feature the loud one.
    storeMarker: {
      fontSize: font.sm,
      fontWeight: fontWeight.medium,
      color: colors.textTertiary,
      marginTop: 1,
    },
    note: {
      fontSize: font.sm,
      color: colors.textTertiary,
      marginTop: spacing.xxs,
    },
    qtyPill: {
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      maxWidth: 90,
    },
    ledgerEntry: {
      marginTop: spacing.xs,
    },
    // The entry carries the gap, so the pill drops the margin qtyPillUnder
    // would add on top of it.
    ledgerPill: {
      marginTop: 0,
    },
    qtyPillChecked: {
      backgroundColor: 'transparent',
    },
    // A quantity's own line under the name (#2946), for one too long for the
    // side pill or beside a name too long to share the row: qtyPill above,
    // sized to its text and left-aligned under the name, and as wide as the
    // text column rather than the side pill's 90pt. A step below the line
    // above it, the same gap the trip price line takes.
    qtyPillUnder: {
      alignSelf: 'flex-start',
      maxWidth: '100%',
      marginTop: spacing.xs,
    },
    // The pill on the name's line: the whole text column to grow into, since
    // the wrap moves it under the name before it would need to shrink.
    qtyPillInline: {
      maxWidth: '100%',
    },
    // In the cart the pill loses its fill (qtyPillChecked), and with no fill
    // its padding would leave the text indented from the name above it.
    qtyPillUnderChecked: {
      paddingHorizontal: 0,
    },
    // Left, where the side pill centres its two lines: under the name the
    // text lines up with the name's own left edge.
    qtyTextUnder: {
      textAlign: 'left',
    },
    // Centred for the two-line case: the pill takes the width of its longest
    // line, so this only moves the shorter one and is a no-op on the
    // single-line pills, which size to their own text.
    qtyText: {
      fontSize: font.sm,
      fontWeight: fontWeight.bold,
      color: colors.text,
      textAlign: 'center',
    },
    qtyTextChecked: {
      textDecorationLine: 'line-through',
      color: colors.textTertiary,
    },
    // The recorded state of the trip price chip — same geometry as qtyPill so
    // the two read as siblings, tinted with the accent the same way a set
    // value would be (this is the one thing on the row that a trip actually
    // asked the user to do, unlike the quantity beside it).
    pricedPill: {
      backgroundColor: colors.accentSubtle,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      // The quantity pill's own cap. On its own line now, so this is a
      // backstop for a long currency symbol rather than what saves the name.
      maxWidth: 90,
    },
    pricedPillText: {
      fontSize: font.sm,
      fontWeight: fontWeight.semibold,
      color: colors.accentText,
    },
    // The chip's own mid-edit state — small and inline rather than the item
    // sheet's full-width field, since this is a number typed in passing while
    // holding a trolley, not a form. No lineHeight (see the app-wide rule on
    // TextInput) — height instead, matching nameInput's own fix for the same
    // reason.
    priceField: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
    },
    priceSymbol: {
      fontSize: font.sm,
      fontWeight: fontWeight.semibold,
      color: colors.textSecondary,
    },
    priceInput: {
      fontSize: font.sm,
      fontWeight: fontWeight.semibold,
      color: colors.text,
      padding: 0,
      minHeight: font.sm + 6,
      minWidth: 44,
    },
    // The idle state, before anything is typed — bare, no fill and no label,
    // since this now sits on every unchecked row for the duration of a trip
    // rather than only the ones already checked off. A pill here would be
    // exactly the per-row noise a trip-wide affordance has to avoid.
    //
    // The box is the glyph's own width, not a 32pt square: every point of it
    // comes out of the name beside it, and hitSlop gives the touch back.
    priceIconButton: {
      width: iconSize.md,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // The line under the name that holds a recorded trip price or its field.
    // Left-aligned with the name, a step below the captions above it.
    tripPriceLine: {
      flexDirection: 'row',
      marginTop: spacing.xs,
    },
  });
}
