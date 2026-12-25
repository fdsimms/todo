import React, { useMemo, useState, useCallback, useDeferredValue, forwardRef, useImperativeHandle } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import {
  spacing,
  font,
  fontWeight,
  radius,
  border,
  iconSize,
  interaction,
  type Colors,
} from '../theme';
import { sheetHead } from '../theme/textStyles';
import { entryFor, trolleyStateFor } from '../utils/groceryLists';
import { reAddNotice } from '../utils/groceryAdd';
import { useGroceryStore } from '../store/useGroceryStore';
import { buyAgainItems, correctableHaveReason, rankGrocerySuggestions } from '../utils/grocerySuggest';
import { InlineAction } from './InlineAction';
import { nameHintFor } from '../utils/catalogNameHint';
import { resolveGroceryTokens, splitAlternativeNames } from '../utils/groceryParse';
import { haptics } from '../utils/haptics';
import { featureShown } from '../utils/simpleMode';
import { useSettingsStore } from '../store/useSettingsStore';
import { animateLayout } from '../utils/layoutAnimation';
import {
  GROCERY_NAME_MAX_LENGTH,
  GROCERY_BRAND_MAX_LENGTH,
  GROCERY_VARIANT_MAX_LENGTH,
  type GroceryItem,
} from '../types';
import { describePreferredProduct } from '../utils/groceryProduct';
import { generateId } from '../utils/id';
import { useFilterField } from '../hooks/useFilterField';
import { useTextScale } from '../hooks/useTextScale';
import { TextField } from './TextField';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  /**
   * Fired after anything is added, with the rows it put on the list in the
   * order they were typed — the screen places them when the sheet was opened
   * by dropping the add button somewhere.
   *
   * `newCount` is how many of them weren't already on this list, which is the
   * number the sheet's header counts. A name typed again while it is already
   * on the list is still handed over, so a drop seam places it as it always
   * has, but it is not an add: counting it put "Added 1 item" over a line
   * that changed nothing (#2945).
   */
  onAdded?: (items: GroceryItem[], newCount: number) => void;
}

/**
 * The field's own height, fixed rather than sized by its content: the results
 * block below is positioned off it, and the whole point of that block being out
 * of flow is that neither piece moves as you type.
 */
const INPUT_HEIGHT = 48;
/** The field's height at the system text size (`useTextScale`), border included. */
const fieldHeightAt = (scale: number) => Math.round(INPUT_HEIGHT * scale) + border.sm * 2;

/**
 * The attribute toolbar (Brand/Variant) and its inline edit panel, sized the
 * same explicit way fieldHeightAt is — `results` is positioned off the sum of
 * all three, and unlike the field these two are tap-driven rather than
 * typing-driven, so they live in flow above `results` instead of inside its
 * out-of-flow block. TOOLBAR_HEIGHT matches the chip row's own minHeight;
 * ATTRIBUTE_PANEL_HEIGHT is given to the panel row directly rather than left
 * to its content, for the same reason fieldHeightAt is.
 */
const TOOLBAR_HEIGHT = interaction.pillHeight;
const ATTRIBUTE_PANEL_HEIGHT = 40;
const panelHeightAt = (scale: number) => Math.round(ATTRIBUTE_PANEL_HEIGHT * scale);

/** Lets the sheet focus the field once its entrance animation has settled. */
export interface GroceryAddFieldHandle {
  focus: () => void;
  /** Commits whatever's currently typed, same as pressing return — so tapping "Done" doesn't silently drop it. */
  commitPending: () => void;
  /**
   * Clears whatever's typed without adding it. The sheet keeps this field
   * mounted across opens (a `Modal` hides rather than unmounts), so a line
   * left in progress when the sheet was cancelled would otherwise still be
   * sitting there — half-typed and stale — the next time it opens.
   */
  discardPending: () => void;
}

/**
 * The "what do you need" field, shown inside `GroceryAddSheet` behind the FAB.
 *
 * A grocery list is entered in bursts of ten, which is why this is a field and
 * not a name sheet that closes on every add: submit adds and *keeps focus*
 * (blurOnSubmit={false}), so ten items is ten keystrokes-and-return inside one
 * presentation rather than ten. That's the behaviour the pinned-at-the-top
 * version existed to protect, and it survives the move to the FAB intact — the
 * sheet stays open until you dismiss it.
 *
 * Behaviour is otherwise the chain-step input from QuickAddModal, verbatim.
 */

// Map of this file (one component holding most of it; `grep -n '// ===='` is
// the table of contents):
//   state          the typed line, the status, the two offers, Brand/Variant
//   typing         the parsed-token preview, the matches, the either/or split
//   adding         the either/or add, one name, and the two offers it can make
//   submit/paste   return and Done, the imperative handle, a pasted block
//   render         the field, the toolbar, and the out-of-flow results block
// Below the component: styles.
export const GroceryAddField = forwardRef<GroceryAddFieldHandle, Props>(function GroceryAddField(
  { onAdded },
  ref
) {
  // ==== state ====
  const colors = useColors();
  // Both heights are pinned (see fieldHeightAt), so they grow with the system
  // text size by hand or a large setting clips the text inside them.
  const textScaleFactor = useTextScale();
  const styles = useMemo(() => makeStyles(colors, textScaleFactor), [colors, textScaleFactor]);

  const items = useGroceryStore(s => s.items);
  const listEntries = useGroceryStore(s => s.listEntries);
  const activeListId = useGroceryStore(s => s.activeListId);
  const inTrolley = useMemo(
    () => trolleyStateFor(listEntries, activeListId),
    [listEntries, activeListId]
  );
  const itemProducts = useGroceryStore(s => s.itemProducts);
  const addByName = useGroceryStore(s => s.addByName);
  const addManyFromText = useGroceryStore(s => s.addManyFromText);
  const setLastAction = useGroceryStore(s => s.setLastAction);
  const undoForAdds = useGroceryStore(s => s.undoForAdds);
  const markOutOfMany = useGroceryStore(s => s.markOutOfMany);
  const setRunningLow = useGroceryStore(s => s.setRunningLow);
  const setCheckedMany = useGroceryStore(s => s.setCheckedMany);

  const addFilter = useFilterField();
  const text = addFilter.query;
  const [focused, setFocused] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  /**
   * The item just added that the pantry still claims you have, and the claim's
   * own words — see `correctableHaveReason`. Held rather than derived because
   * it's about the add that just happened, not about what's currently typed:
   * the field is empty the moment it appears.
   *
   * Cleared by the next keystroke, exactly as `status` is. That's what keeps it
   * out of the way of a burst of ten items: the sheet stays up across the whole
   * burst, so an offer that survived typing would stack up behind the next
   * line. It only lives through a pause, which is the only time anyone would
   * act on it anyway.
   */
  const [pantryOffer, setPantryOffer] = useState<
    { id: string; name: string; reason: string } | null
  >(null);
  /**
   * The name just typed was already checked off into the cart, and this is
   * the offer to take it back out (see `reAddNotice`). Held and cleared on the
   * same terms as `pantryOffer`, and never shown beside it: one question at a
   * time under a field that is mid-burst.
   */
  const [cartOffer, setCartOffer] = useState<
    { id: string; name: string; listId: string | null } | null
  >(null);
  // Named by the exact parsed text they dismissed, not a plain on/off flag —
  // see resolveGroceryTokens for why that's what makes a rejection survive
  // continued typing without needing an effect to reconcile it.
  const [rejectedQuantity, setRejectedQuantity] = useState<string | null>(null);
  const [rejectedPrep, setRejectedPrep] = useState<string | null>(null);
  const [rejectedPurpose, setRejectedPurpose] = useState<string | null>(null);
  // The name whose catalog hint was waved off, kept as the exact typed name for
  // the same reason as the rejections above.
  const [dismissedHint, setDismissedHint] = useState<string | null>(null);

  // Optional, set explicitly rather than parsed — see newItemRow's own note on
  // why nothing pulls a brand out of typed text. Mirrors QuickAddModal's
  // attribute toolbar: a chip per field, one inline panel open at a time.
  const [brand, setBrand] = useState('');
  const [variant, setVariant] = useState('');
  const [activePanel, setActivePanel] = useState<'brand' | 'variant' | null>(null);
  // Simplified mode takes the Brand/Variant chips away, the gate
  // GroceryItemSheet's own Products row already has. A value typed before the
  // switch was flipped keeps them on show, since it will still be saved.
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const attributesShown = featureShown('productVariants', simpleMode, !!brand || !!variant);

  const resetAttributes = useCallback(() => {
    setBrand('');
    setVariant('');
    setActivePanel(null);
  }, []);

  const togglePanel = useCallback((panel: 'brand' | 'variant') => {
    haptics.tap();
    animateLayout();
    setActivePanel(prev => (prev === panel ? null : panel));
  }, []);

  // ==== typing: tokens, matches, either/or ====

  // What committing `text` right now would actually save — the whole point is
  // showing this *before* the tap, not after, so the split is a visible
  // decision rather than something the parser did behind your back.
  const tokens = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    return resolveGroceryTokens(trimmed, {
      quantity: rejectedQuantity,
      prep: rejectedPrep,
      purpose: rejectedPurpose,
    });
  }, [text, rejectedQuantity, rejectedPrep, rejectedPurpose]);

  // A brand typed as the name, or a name that is an existing row in other words
  // (see nameHintFor). Offered, never applied: it only shows while the name
  // would make a new row, and "Keep this name" is always one tap.
  //
  // Both this and the suggestions below go over the whole catalog, and both
  // follow the name a beat behind the typing (`useDeferredValue`) rather than
  // holding each keystroke's render for a pass over it. A fast run of letters
  // works out the last of them, not every one on the way.
  const typedName = useDeferredValue(tokens?.name?.trim() ?? '');
  const nameHint = useMemo(() => {
    const name = typedName;
    if (!focused || !name || name.length < 3 || dismissedHint === name) return null;
    return nameHintFor(name, items, itemProducts);
  }, [focused, typedName, dismissedHint, items, itemProducts]);

  const suggestFor = useDeferredValue(tokens?.name || text);

  const suggestions = useMemo(
    // The "On list" pill each suggestion may carry is about the list being
    // added to, so a thing on your list at home reads as addable here.
    //
    // Ranked on the name the add would save, quantity split off, rather than
    // on the raw text: "2 milk" or "12 eggs" matched nothing and autocomplete
    // went quiet for anybody who types the amount first.
    () => (focused ? rankGrocerySuggestions(suggestFor, items, new Date(), 5, inTrolley) : []),
    [focused, suggestFor, items, inTrolley]
  );

  // With nothing typed, what you usually buy and haven't put on yet, so the
  // common add is a tap rather than a name typed from memory.
  const buyAgain = useMemo(
    () => (focused && !text.trim() ? buyAgainItems(items, new Date(), 5, inTrolley) : []),
    [focused, text, items, inTrolley]
  );

  // "pepper or thyme" wants to be two rows on the list, not one catalog entry
  // nothing can ever match — see splitAlternativeNames. They go on as an
  // either/or (GroceryItem.choiceGroup), so ticking one at the shelf takes the
  // other off: "apples or pears, decide at the shop" is exactly what someone
  // typing this line means, and adding both plain left the loser sitting there
  // looking outstanding. Offered, never applied on its own, for the same reason
  // the recipe sheet holds off — the split is verbatim.
  const alternatives = useMemo(
    () => (tokens ? splitAlternativeNames(tokens.name) : null),
    [tokens]
  );

  // ==== adding: either/or, one name, the two offers ====

  const acceptAlternatives = useCallback(() => {
    if (!alternatives) return;
    animateLayout();
    // Which ids existed before, so the undo below can tell a row this minted
    // from one it re-listed — the snapshot undoForAdds needs, taken at the only
    // moment it is knowable.
    const preexisting = new Set(useGroceryStore.getState().items.map(i => i.id));
    // And which were already in this trolley, so the sheet counts only the
    // options this put there — see Props.onAdded.
    const { listEntries: entriesBefore, activeListId: listBefore } = useGroceryStore.getState();
    // An opaque id, not the typed line — see GroceryItem.choiceGroup for why
    // this half of the feature doesn't want a label.
    const group = generateId();
    const addedItems = alternatives.map(part =>
      addByName(
        part,
        {
          name: part,
          quantity: tokens?.quantityAccepted ? tokens.quantity : null,
          // "limes or lemons for margs" is one purpose over two rows.
          note: tokens?.note ?? null,
          choiceGroup: group,
        },
        undefined,
        { registerUndo: false },
      )
    );
    haptics.success();
    addFilter.clear();
    setStatus(null);
    // Two rows, so there's no single item the offer could be about — same call
    // the paste path makes, and for the same reason.
    setPantryOffer(null);
    setCartOffer(null);
    setRejectedQuantity(null);
    setRejectedPrep(null);
    setRejectedPurpose(null);
    resetAttributes();
    // One combined undo, same reason addManyFromText combines its per-line
    // ones — otherwise only the last of the two rows would be undoable. Through
    // undoForAdds, which deletes the rows this add minted and merely un-lists
    // ones it re-listed; removeFromListMany parks everything, so undoing
    // "limes or lemons" used to leave two rows the user had just taken back.
    // Built here, not at undo time — it snapshots the rows as this add left
    // them, note and quantity included. See undoForAdds.
    const addedIds = addedItems.map(i => i.id);
    setLastAction({
      label: `${addedItems.length} either/or items added`,
      undo: undoForAdds(addedIds, preexisting),
    });
    const newCount = addedItems.filter(i => !entryFor(entriesBefore, i.id, listBefore)).length;
    onAdded?.(addedItems, newCount);
  }, [alternatives, addByName, tokens, setLastAction, undoForAdds, onAdded, resetAttributes]);

  const commit = useCallback(
    (
      raw: string,
      override?: {
        name: string;
        quantity: string | null;
        note?: string | null;
        brand?: string | null;
        variant?: string | null;
      },
      /**
       * False on the "Done" path, which commits and then dismisses the sheet:
       * an offer would appear for the length of the fade-out and go with it,
       * which is a flash of something you were never given the chance to
       * answer. It needs the field to still be there afterwards.
       */
      offer = true
    ) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      animateLayout();
      // What this list held before the add, since afterwards the row has an
      // entry either way — see reAddNotice. A snapshot rather than a second
      // copy of addByName's own find, which is how the two would drift.
      const { listEntries: entriesBefore, activeListId: listBefore, items: itemsBefore } =
        useGroceryStore.getState();
      const item = addByName(trimmed, override);
      const priorEntry = entryFor(entriesBefore, item.id, listBefore);
      const notice = reAddNotice(
        priorEntry,
        itemsBefore.find(i => i.id === item.id)?.quantity ?? null,
        item,
      );
      haptics.tap();
      addFilter.clear();
      setStatus(notice?.text ?? null);
      setRejectedQuantity(null);
      setRejectedPrep(null);
      setRejectedPurpose(null);
      resetAttributes();
      const inCart = offer && !!notice?.inCart;
      setCartOffer(inCart ? { id: item.id, name: item.name, listId: listBefore } : null);
      // Read off the row addByName just returned, which is safe because it
      // writes none of the columns the claim is built from — it only ever sets
      // `onList`, and `probablyHaveReason` has never consulted that. Not beside
      // the cart offer: one question at a time.
      const reason = offer && !inCart ? correctableHaveReason(item, new Date()) : null;
      setPantryOffer(reason ? { id: item.id, name: item.name, reason } : null);
      onAdded?.([item], priorEntry ? 0 : 1);
    },
    [addByName, onAdded, resetAttributes]
  );

  /**
   * Takes a name typed while already in the cart back out of it, so it reads
   * as still to buy. On the trolley the add went to, named rather than read
   * off whatever is active now; the other lists' ticks are theirs. Through
   * setCheckedMany rather than toggleChecked because this must only ever
   * uncheck, whatever happened to the row since.
   */
  const uncheckCartItem = useCallback(() => {
    if (!cartOffer) return;
    haptics.tap();
    animateLayout();
    setCheckedMany([cartOffer.id], false, { listId: cartOffer.listId });
    setStatus(`“${cartOffer.name}” unchecked`);
    setCartOffer(null);
  }, [cartOffer, setCheckedMany]);

  /**
   * The two corrections the offer above puts within reach, both of them the
   * write the item sheet's own Pantry pills already make. Nothing new is
   * recorded here — what was missing was the moment, not the mechanism: the
   * ✕ on a Pantry row could always say this, but only if you went looking for
   * the row, which nobody does straight after adding milk.
   */
  const resolvePantry = useCallback(
    (answer: 'out' | 'low') => {
      if (!pantryOffer) return;
      haptics.tap();
      animateLayout();
      // markOutOfMany, as the item sheet's pill does, not a bare
      // setOnHandUntil: that left the "Use up" task and a thawed portion
      // behind, registered no undo and never asked how the thing went.
      if (answer === 'out') markOutOfMany([pantryOffer.id]);
      // Its own `onList` write is a no-op here (the row was just added), which
      // is why this doesn't register an undo of its own — see setRunningLow.
      else setRunningLow(pantryOffer.id, true);
      // Swapped for a line in the same slot rather than simply dropped: an
      // offer that vanishes on tap reads the same as one you dismissed, and
      // there's no lit pill here to show the state the way the item sheet does.
      // "marked not on hand" / "marked nearly out", not a bare "marked out of
      // it" — that idiom reads as disoriented rather than as the pantry state,
      // and GroceryItemSheet's own accessibility copy already avoids it the
      // same way ("Out of it" is a pill label; the sentence says "mark as not
      // on hand").
      setStatus(`“${pantryOffer.name}” marked ${answer === 'out' ? 'not on hand' : 'nearly out'}`);
      setPantryOffer(null);
    },
    [pantryOffer, markOutOfMany, setRunningLow]
  );

  // ==== submit, discard, paste ====

  const submitWith = useCallback(
    (offerPantry: boolean) => {
      if (!tokens) return;
      commit(
        text,
        {
          name: tokens.name,
          quantity: tokens.quantity,
          note: tokens.note,
          // Only the field this add actually typed a value into — an empty chip
          // must not overwrite an existing item's brand/variant on re-add, same
          // rule addByName already applies to quantity and note.
          brand: brand.trim() || null,
          variant: variant.trim() || null,
        },
        offerPantry
      );
    },
    [tokens, text, commit, brand, variant]
  );

  // Arg-less on purpose: it's `onSubmitEditing`'s handler, which would
  // otherwise hand its own event object over as the first parameter.
  const submit = useCallback(() => submitWith(true), [submitWith]);

  const swapToGenericName = useCallback((generic: string, maker: string) => {
    animateLayout();
    addFilter.setQuery(generic);
    // The brand becomes the field's own Brand chip, so the add keeps it as a
    // variant of the generic row instead of losing it.
    setBrand(maker);
    setDismissedHint(null);
  }, []);

  const addAsOtherName = useCallback(
    (itemId: string, typed: string) => {
      const target = useGroceryStore.getState().items.find(i => i.id === itemId);
      if (!target) return;
      const refused = useGroceryStore.getState().setOtherNames(itemId, [...(target.otherNames ?? []), typed]);
      // A name another row already claims is refused; leave the field as typed
      // and let the person pick "Add separately" or change it.
      if (refused.length > 0) return;
      submit();
    },
    [submit]
  );

  const discardPending = useCallback(() => {
    addFilter.clear();
    setStatus(null);
    setPantryOffer(null);
    setCartOffer(null);
    setRejectedQuantity(null);
    setRejectedPrep(null);
    setRejectedPurpose(null);
  }, []);

  useImperativeHandle(ref, () => ({
    focus: () => addFilter.inputRef.current?.focus(),
    // Without the offer — see `commit`'s own note on why the closing sheet
    // isn't somewhere to put a question.
    commitPending: () => submitWith(false),
    discardPending,
  }), [submitWith, discardPending]);

  /**
   * Multi-line paste, without making this a multiline input.
   *
   * `multiline` would break onSubmitEditing — the return key would insert a
   * newline instead of adding the item, which is the whole interaction. So a
   * paste is detected here instead: anything arriving with a newline in it is
   * a block, not typing, and goes straight through splitGroceryLines.
   */
  const handleChange = useCallback(
    (next: string) => {
      if (!next.includes('\n')) {
        addFilter.setQuery(next);
        if (status) setStatus(null);
        // Unconditional: React bails out when it's already null, so this needs
        // no dependency of its own the way `status` above does.
        setPantryOffer(null);
        setCartOffer(null);
        return;
      }

      animateLayout();
      // A pasted block is many rows, each parsed on its own — there's no one
      // item left for a Brand/Variant chip typed a moment ago to apply to, so
      // it doesn't silently carry over onto whatever's typed next either.
      resetAttributes();
      // And no one item for a pantry offer to be about, for the same reason.
      // A paste of ten lines is not the pause the offer is built for, and
      // captioning it with whichever line happened to be last would be worse
      // than saying nothing.
      setPantryOffer(null);
      setCartOffer(null);
      const { added, alreadyOnList } = addManyFromText(next);
      const total = added.length + alreadyOnList.length;
      if (total === 0) {
        addFilter.clear();
        return;
      }

      haptics.success();
      addFilter.clear();
      // Only the part the caller can't already see. The sheet header counts
      // what was added; what it can't say is that some of the paste was
      // already on the list, which is why those lines didn't become rows.
      setStatus(
        alreadyOnList.length > 0
          ? `${alreadyOnList.length} already on the list`
          : null
      );
      onAdded?.(added, added.length);
    },
    [addManyFromText, onAdded, status, resetAttributes]
  );

  // ==== render ====

  // Everything the field can grow — the parsed-token chips, the either/or
  // offer, the paste status, the matches — or nothing at all.
  const hasTokenChips =
    !!tokens && (tokens.quantityAccepted || tokens.prepAccepted || tokens.purposeAccepted);
  // A brand hint needs the Brand chip, which simplified mode takes away.
  const shownNameHint =
    nameHint && !alternatives && (nameHint.kind !== 'brand' || attributesShown) ? nameHint : null;
  const hasResults =
    hasTokenChips || !!alternatives || !!status || !!pantryOffer || !!cartOffer || !!shownNameHint
    || suggestions.length > 0 || buyAgain.length > 0;

  // `results` is pinned off the bottom of everything static above it — see
  // fieldHeightAt's own note. The toolbar is there unless simplified mode took
  // it away; the panel only adds to this when a chip is open.
  const resultsTop =
    fieldHeightAt(textScaleFactor) + spacing.sm +
    (attributesShown ? TOOLBAR_HEIGHT + spacing.sm : 0) +
    (attributesShown && activePanel ? panelHeightAt(textScaleFactor) + spacing.sm : 0);

  return (
    <View style={styles.wrap}>
      <View style={[styles.field, focused && styles.fieldFocused]}>
        <Ionicons name="add" size={iconSize.md} color={colors.textTertiary} />
        <TextField
          {...addFilter.props}
          style={styles.input}
          // After the spread on purpose: this field parses a paste before it
          // mirrors anything, so it owns the change event rather than the hook.
          onChangeText={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Add an item"
          placeholderTextColor={colors.textTertiary}
          returnKeyType="done"
          onSubmitEditing={submit}
          // The whole point: focus survives the submit, so ten items is ten
          // keystrokes-and-return rather than ten taps into a sheet.
          blurOnSubmit={false}
          // iOS inline prediction draws over the field and fights the
          // suggestion list underneath it. Spell check is a different signal
          // (a squiggle, not a rewrite) and stays on: these are real item
          // names, not an opaque value, so a caught typo is worth showing.
          autoCorrect={false}
          autoCapitalize="none"
          maxLength={GROCERY_NAME_MAX_LENGTH}
          accessibilityLabel="Add a grocery item"
        />
        {!!text && (
          <HoverTouchable
            onPress={() => {
              addFilter.clear();
              setRejectedQuantity(null);
              setRejectedPrep(null);
              setRejectedPurpose(null);
              resetAttributes();
            }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityLabel="Clear input"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close-circle" size={iconSize.md} color={colors.textTertiary} />
          </HoverTouchable>
        )}
      </View>

      {/* Optional, in flow like the field above it rather than out of flow
          like `results` below — these are tap-driven, not typing-driven, so
          nothing here reflows on every keystroke the way `results` would if
          it lived out here. Mirrors QuickAddModal's attribute toolbar: a chip
          per field, current value shown once set, one inline panel open at a
          time. */}
      {attributesShown && (
      <View style={styles.toolbar}>
        <HoverTouchable
          style={[
            styles.toolChip,
            activePanel === 'brand' && styles.toolChipActive,
            !!brand && styles.toolChipSet,
          ]}
          onPress={() => togglePanel('brand')}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Brand${brand ? `: ${brand}` : ''}`}
        >
          <Ionicons
            name="pricetag-outline"
            size={iconSize.sm}
            color={brand ? colors.accent : colors.textSecondary}
          />
          <Text
            style={[styles.toolChipText, !!brand && styles.toolChipTextSet]}
            numberOfLines={1}
          >
            {brand || 'Brand'}
          </Text>
        </HoverTouchable>
        <HoverTouchable
          style={[
            styles.toolChip,
            activePanel === 'variant' && styles.toolChipActive,
            !!variant && styles.toolChipSet,
          ]}
          onPress={() => togglePanel('variant')}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Variant${variant ? `: ${variant}` : ''}`}
        >
          <Ionicons
            name="layers-outline"
            size={iconSize.sm}
            color={variant ? colors.accent : colors.textSecondary}
          />
          <Text
            style={[styles.toolChipText, !!variant && styles.toolChipTextSet]}
            numberOfLines={1}
          >
            {variant || 'Variant'}
          </Text>
        </HoverTouchable>
      </View>
      )}

      {attributesShown && activePanel !== null && (
        <View style={styles.attributePanel}>
          <Ionicons
            name={activePanel === 'brand' ? 'pricetag-outline' : 'layers-outline'}
            size={16}
            color={colors.textSecondary}
          />
          <TextField
            style={styles.attributeInput}
            value={activePanel === 'brand' ? brand : variant}
            onChangeText={activePanel === 'brand' ? setBrand : setVariant}
            placeholder={activePanel === 'brand' ? 'e.g. Good Culture' : 'e.g. low fat, 4%, crunchy'}
            placeholderTextColor={colors.textTertiary}
            // One field serving two panels, so the correction rule switches with
            // it like every other prop here: a variant ("low fat", "crunchy") is
            // ordinary prose worth correcting, a brand is a proper noun the
            // dictionary doesn't know and will happily rewrite into something
            // else. Same split ProductSheet's two separate fields make.
            autoCorrect={activePanel !== 'brand'}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => setActivePanel(null)}
            maxLength={activePanel === 'brand' ? GROCERY_BRAND_MAX_LENGTH : GROCERY_VARIANT_MAX_LENGTH}
            accessibilityLabel={activePanel === 'brand' ? 'Brand' : 'Variant'}
            autoFocus
          />
          {!!(activePanel === 'brand' ? brand : variant) && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={() => (activePanel === 'brand' ? setBrand('') : setVariant(''))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Clear ${activePanel}`}
            >
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </HoverTouchable>
          )}
        </View>
      )}

      {/* Out of flow, and that's the fix rather than a layout preference. The
          sheet holding this field centres its card, so anything that grows
          *under* the field pushes the field itself up — half the growth goes
          each way. Typing "s" put three matches on screen and moved the field
          out from under the cursor mid-word; a token chip appearing at the
          fourth character did it again by a smaller amount. Absolute here, the
          field is nailed to the top of the card and everything the typing
          reveals opens downwards over the backdrop. It carries its own surface
          because it is no longer inside the card's rounded rect. */}
      {hasResults && (
      <View style={[styles.results, { top: resultsTop }]}>
      {/* Live preview of the split commit would produce, so it's a visible
          decision rather than something the parser did silently. Each token
          it pulled out of the text gets its own chip; tapping × keeps that
          exact piece in the name instead — see resolveGroceryTokens. */}
      {hasTokenChips && (
        <View style={styles.tokenRow}>
          <View style={styles.tokenChips}>
            {tokens.quantityAccepted && (
              <View style={styles.tokenChip}>
                <Text style={styles.tokenChipText}>{tokens.quantity}</Text>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setRejectedQuantity(tokens.quantity); }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Keep “${tokens.quantity}” in the name instead of the quantity`}
                >
                  <Ionicons name="close" size={11} color={colors.textTertiary} />
                </HoverTouchable>
              </View>
            )}
            {tokens.prepAccepted && (
              <View style={styles.tokenChip}>
                <Text style={styles.tokenChipText}>{tokens.prep}</Text>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setRejectedPrep(tokens.prep); }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Keep “${tokens.prep}” in the name instead of splitting it out`}
                >
                  <Ionicons name="close" size={11} color={colors.textTertiary} />
                </HoverTouchable>
              </View>
            )}
            {tokens.purposeAccepted && (
              <View style={styles.tokenChip}>
                <Text style={styles.tokenChipText}>for {tokens.purpose}</Text>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setRejectedPurpose(tokens.purpose); }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Keep “for ${tokens.purpose}” in the name instead of making it a note`}
                >
                  <Ionicons name="close" size={11} color={colors.textTertiary} />
                </HoverTouchable>
              </View>
            )}
          </View>
          <Text style={styles.tokenPreview} numberOfLines={1}>
            Adding “{tokens.name}”
          </Text>
        </View>
      )}

      {/* A new name that is really a brand, or really a row you already have
          under other words. One question at a time, so it yields to the either/or
          offer below. */}
      {!!shownNameHint && (
        <View style={styles.nameHint}>
          <Text style={styles.nameHintTitle}>
            {shownNameHint.kind === 'brand'
              ? `${shownNameHint.brand} is a brand`
              : `You have “${shownNameHint.item.name}”`}
          </Text>
          <Text style={styles.nameHintDetail}>
            {shownNameHint.kind === 'brand'
              ? shownNameHint.generic
                ? `Add “${shownNameHint.generic}” and keep ${shownNameHint.brand} as its brand?`
                : 'Type what it is, like “protein bar”, and the brand stays on it.'
              : `Same thing? “${tokens?.name}” can be another name for it.`}
          </Text>
          <View style={styles.nameHintActions}>
            {shownNameHint.kind === 'brand' && !!shownNameHint.generic && (
              <InlineAction
                label={`Use “${shownNameHint.generic}”`}
                onPress={() => swapToGenericName(shownNameHint.generic!, shownNameHint.brand)}
              />
            )}
            {shownNameHint.kind === 'same_thing' && (
              <InlineAction
                label="Add as another name"
                onPress={() => addAsOtherName(shownNameHint.item.id, tokens?.name ?? text)}
              />
            )}
            <InlineAction
              label={shownNameHint.kind === 'same_thing' ? 'Add separately' : 'Keep this name'}
              variant="neutral"
              onPress={() => setDismissedHint(tokens?.name?.trim() ?? null)}
            />
          </View>
        </View>
      )}

      {/* "pepper or thyme" wants to be two rows, not one catalog entry nothing
          can ever match — see splitAlternativeNames. Offered rather than
          applied on its own, since the split is verbatim. */}
      {!!alternatives && (
        <TouchableOpacity
          style={styles.altSuggestion}
          activeOpacity={interaction.activeOpacity}
          onPress={acceptAlternatives}
          accessibilityRole="button"
          accessibilityLabel={
            `Add as an either/or: ${alternatives.join(' or ')}. ` +
            'Each goes on the list. Checking one off takes the others off.'
          }
        >
          <Text style={styles.altSuggestionText}>
            Add as either/or: {alternatives.join(' or ')}?
          </Text>
          <Text style={styles.altSuggestionHint}>
            Check one off at the store and the rest come off.
          </Text>
        </TouchableOpacity>
      )}

      {!!status && (
        <View style={styles.statusRow}>
          <Ionicons name="information-circle" size={iconSize.md} color={colors.accent} />
          <Text style={styles.status}>{status}</Text>
        </View>
      )}

      {/* The name just typed was already checked off. Stated by the status
          line above; this is only the way back, since wanting a second one is
          the likeliest reason to type something you've already picked up. A
          single action, so accent: there's no pair here to rank. */}
      {!!cartOffer && (
        <View style={styles.cartOffer}>
          <InlineAction
            label="Uncheck"
            onPress={uncheckCartItem}
            accessibilityLabel={`Uncheck ${cartOffer.name} so it is still to buy`}
          />
        </View>
      )}

      {/* The pantry still says you have the thing you just put on the list.
          Stated, not asked: silence is a real answer here (stocking up early is
          ordinary), so there's no "yes" pill and ignoring this costs nothing.
          Both actions are accent because they're two coequal answers rather
          than a primary and its quieter sibling — and a neutral one would sit
          directly under the grey Aisle/Brand/Note chips above and read as a
          fourth one. */}
      {!!pantryOffer && (
        <View style={styles.pantryOffer}>
          <Text style={styles.pantryOfferLine} numberOfLines={1}>
            “{pantryOffer.name}” is in your pantry
          </Text>
          {/* probablyHaveReason's own words, verbatim — the same line the
              pantry row and the item sheet already draw. A second phrasing
              here would be a second thing to keep true, and it's also what
              makes one wording cover both a hand-typed "Got it" and the
              purchase reading. */}
          <Text style={styles.pantryOfferWhy} numberOfLines={1}>
            {pantryOffer.reason}
          </Text>
          <View style={styles.pantryOfferActions}>
            <InlineAction
              label="Out of it"
              onPress={() => resolvePantry('out')}
              accessibilityLabel={`Out of ${pantryOffer.name}, mark as not on hand`}
            />
            <InlineAction
              label="Running low"
              onPress={() => resolvePantry('low')}
              accessibilityLabel={`Running low on ${pantryOffer.name}, mark as nearly out`}
            />
          </View>
        </View>
      )}

      {buyAgain.length > 0 && (
        <View style={styles.matches}>
          <Text style={styles.buyAgainLabel}>Buy again</Text>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={styles.matchesScroll}>
            {buyAgain.map(item => (
              <TouchableOpacity
                key={item.id}
                style={styles.suggestion}
                activeOpacity={interaction.activeOpacity}
                onPress={() => commit(item.name, {
                  name: item.name,
                  quantity: null,
                  note: null,
                  brand: brand.trim() || null,
                  variant: variant.trim() || null,
                })}
                accessibilityRole="button"
                accessibilityLabel={[`Add ${item.name}`, item.aisle].filter(Boolean).join(', ')}
              >
                <View style={styles.suggestionBody}>
                  <Text style={styles.suggestionName} numberOfLines={1}>{item.name}</Text>
                </View>
                <Text style={styles.suggestionAisle} numberOfLines={1}>{item.aisle}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {suggestions.length > 0 && (
        <View style={styles.matches}>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={styles.matchesScroll}>
            {suggestions.map(({ item, onList, matchedName }) => {
              // Which one to reach for, on the row that offers it. The catalog
              // has carried a brand and a variant for a while and this — the
              // one screen where you pick an item by name — was still showing
              // the bare name, so "Oatly oat milk" and plain oat milk looked
              // like the same row until it was already on the list.
              const product = describePreferredProduct(item, itemProducts);
              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.suggestion}
                  activeOpacity={interaction.activeOpacity}
                  // The amount, note and Brand/Variant chips typed around the
                  // name go with the suggestion, as they would with Return:
                  // tapping one used to drop all of them.
                  onPress={() => commit(item.name, {
                    name: item.name,
                    quantity: tokens?.quantityAccepted ? tokens.quantity : null,
                    note: tokens?.note ?? null,
                    brand: brand.trim() || null,
                    variant: variant.trim() || null,
                  })}
                  accessibilityRole="button"
                  accessibilityLabel={
                    [`Add ${item.name}`, matchedName && `also called ${matchedName}`, product, item.aisle, onList ? 'already on the list' : null]
                      .filter(Boolean).join(', ')
                  }
                >
                  <View style={styles.suggestionBody}>
                    <Text style={styles.suggestionName} numberOfLines={1}>{item.name}</Text>
                    {!!matchedName && (
                      <Text style={styles.suggestionProduct} numberOfLines={1}>{`also called ${matchedName}`}</Text>
                    )}
                    {!!product && (
                      <Text style={styles.suggestionProduct} numberOfLines={1}>{product}</Text>
                    )}
                  </View>
                  <Text style={styles.suggestionAisle} numberOfLines={1}>{item.aisle}</Text>
                  {onList && (
                    <View style={styles.onListPill}>
                      <Text style={styles.onListText}>On list</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}
      </View>
      )}
    </View>
  );
});

function makeStyles(colors: Colors, textScaleFactor = 1) {
  return StyleSheet.create({
    wrap: {
      // No gap: the field, toolbar and attribute panel space themselves with
      // their own margins, and `results` hangs off all three at a computed
      // offset rather than sitting in flow after them.
      position: 'relative',
    },
    // Pinned under everything static above it rather than stacked after it —
    // see the note at the call site. `top` is passed in per-render as
    // `resultsTop`, since it now also depends on whether the attribute panel
    // is open; the constants it's built from stay in step with what's
    // actually rendered above for the same reason fieldHeightAt does.
    results: {
      position: 'absolute',
      left: 0,
      right: 0,
      gap: spacing.xs,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      padding: spacing.sm,
      overflow: 'hidden',
    },
    toolbar: {
      flexDirection: 'row',
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    toolChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xsm,
      paddingHorizontal: spacing.md,
      minHeight: interaction.pillHeight,
      borderRadius: radius.full,
      backgroundColor: colors.bgTertiary,
    },
    toolChipActive: {
      backgroundColor: colors.bgQuaternary,
    },
    toolChipSet: {
      backgroundColor: colors.accentSubtle,
    },
    toolChipText: {
      color: colors.textSecondary,
      fontSize: font.sm,
      fontWeight: fontWeight.medium,
      maxWidth: 130,
    },
    toolChipTextSet: {
      color: colors.accent,
    },
    attributePanel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: panelHeightAt(textScaleFactor),
      marginTop: spacing.sm,
      paddingHorizontal: spacing.xs,
    },
    attributeInput: {
      flex: 1,
      color: colors.text,
      fontSize: font.sm,
      borderBottomWidth: border.sm,
      borderBottomColor: colors.accent,
      paddingVertical: 4,
    },
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: fieldHeightAt(textScaleFactor),
      // Tertiary, not secondary: the sheet card behind it is already secondary,
      // and a field the same colour as its card is a field you can't see.
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      borderWidth: border.sm,
      borderColor: 'transparent',
      paddingHorizontal: spacing.md,
    },
    fieldFocused: {
      borderColor: colors.accent,
    },
    input: {
      flex: 1,
      fontSize: font.lg,
      color: colors.text,
      // Never lineHeight on a TextInput: RN maps it onto the iOS paragraph
      // style with no baseline compensation, so the glyphs sit low in the box
      // while the caret stays centred. A fixed height is the way to pin the
      // row height instead.
      height: Math.round(INPUT_HEIGHT * textScaleFactor),
      padding: 0,
    },
    altSuggestion: {
      backgroundColor: colors.accentSubtle,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginLeft: spacing.xs,
    },
    altSuggestionText: {
      fontSize: font.sm,
      fontWeight: fontWeight.medium,
      color: colors.accent,
    },
    // What the offer actually does, in one line. Without it "either/or" is a
    // word the user has to take on trust before tapping something that writes
    // two rows.
    altSuggestionHint: {
      fontSize: font.xs,
      color: colors.textTertiary,
      marginTop: spacing.xxs,
    },
    nameHint: {
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginLeft: spacing.xs,
    },
    nameHintTitle: {
      fontSize: font.sm,
      fontWeight: fontWeight.medium,
      color: colors.text,
    },
    nameHintDetail: {
      fontSize: font.xs,
      color: colors.textSecondary,
      marginTop: spacing.xxs,
    },
    nameHintActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    // The one line that says why nothing new landed, so it reads as a
    // notice (icon, full-strength text) rather than a caption, and has room
    // above the match list it sits over.
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xs,
      paddingTop: spacing.xs,
      paddingBottom: spacing.sm,
    },
    status: {
      flex: 1,
      fontSize: font.md,
      fontWeight: fontWeight.medium,
      color: colors.text,
    },
    // Under the status line that says why, aligned with it; the block's own
    // gap is the space between them.
    cartOffer: {
      flexDirection: 'row',
      marginLeft: spacing.xs,
      justifyContent: 'flex-end',
      marginTop: spacing.xs,
    },
    pantryOffer: {
      // Aligned with `status` above, which is the other plain text in this
      // block. The top margin is its own: the toolbar it hangs under stays put
      // rather than being replaced by this, so the two need a real gap between
      // them and neither has one of its own.
      marginLeft: spacing.xs,
      marginTop: spacing.md,
    },
    pantryOfferLine: {
      fontSize: font.sm,
      color: colors.textSecondary,
    },
    // A step quieter than the claim it explains, the same way the either/or
    // offer's hint sits under its title.
    pantryOfferWhy: {
      fontSize: font.xs,
      color: colors.textTertiary,
      marginTop: spacing.xxs,
    },
    pantryOfferActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.smd,
      justifyContent: 'flex-end',
    },
    tokenRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginLeft: spacing.xs,
    },
    tokenChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    tokenChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.accentSubtle,
      borderRadius: radius.full,
      paddingLeft: spacing.sm,
      paddingRight: spacing.xsm,
      paddingVertical: 3,
    },
    tokenChipText: {
      fontSize: font.xs,
      fontWeight: fontWeight.medium,
      color: colors.accent,
    },
    tokenPreview: {
      flex: 1,
      fontSize: font.xs,
      color: colors.textTertiary,
    },
    // Runs edge to edge of `results` (negative margins cancel its padding) so
    // the list is as wide as the field above it rather than a narrower card
    // inset inside another card. `results` clips the corners.
    matches: {
      backgroundColor: colors.bgTertiary,
      marginHorizontal: -spacing.sm,
      marginBottom: -spacing.sm,
    },
    matchesScroll: {
      // Four rows before it scrolls. Sized against the smallest screen the app
      // runs on rather than the roomiest: the block hangs off a card 64pt from
      // the top and opens downward, so on an SE with the keyboard up this is
      // what keeps the last match above it. Five matches is the cap
      // rankGrocerySuggestions applies anyway, so the fifth is one short scroll.
      maxHeight: 176,
    },
    suggestion: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.smd,
      paddingHorizontal: spacing.md,
      borderBottomWidth: border.thin,
      borderBottomColor: colors.separator,
    },
    suggestionBody: {
      flex: 1,
      gap: 1,
    },
    buyAgainLabel: {
    ...sheetHead(colors),
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
    suggestionName: {
      fontSize: font.md,
      fontWeight: fontWeight.medium,
      color: colors.text,
    },
    // The same clause GroceryRow puts under a name on the list, in the same
    // words — describeProduct owns the wording so the two can't drift.
    suggestionProduct: {
      fontSize: font.xs,
      color: colors.textSecondary,
    },
    suggestionAisle: {
      fontSize: font.xs,
      color: colors.textTertiary,
    },
    onListPill: {
      backgroundColor: colors.accentSubtle,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xxs,
    },
    onListText: {
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      color: colors.accent,
    },
  });
}
