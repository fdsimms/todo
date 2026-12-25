// "What can I use instead?" for one grocery item: the substitutes on record,
// a search or add for another, AI suggestions, and the link's ratio, note and
// direction. Nothing is saved until Add (see the note above the component).
// One component of ~350 lines of logic and a long render, so grep a landmark:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSheetOpening } from '../hooks/useSheetOpening';
import {
  FlatList,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { useGroceryStore } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { groceryNameKey } from '../utils/groceryParse';
import { catalogItemForKey } from '../utils/groceryPlural';
import { describeSubstituteLink, substituteQuantity, substitutesFor } from '../utils/itemSubs';
import { parseQuantity } from '../utils/quantity';
import { describeUnitFamily } from '../utils/unitConvert';
import { scaleQuantity } from '../utils/recipeScale';
import { probablyHaveReason } from '../utils/grocerySuggest';
import type { SuggestedSubstitute } from '../utils/substituteSuggestions';
import { suggestSubstitutes, describeAIError } from '../services/aiSuggestions';
import { GROCERY_NAME_MAX_LENGTH } from '../types';
import { haptics } from '../utils/haptics';
import { confirmDiscard } from '../utils/confirmDiscard';
import { changedList } from '../utils/editorChangeSummary';
import { EmptyState } from './EmptyState';
import { InlineAction } from './InlineAction';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { useFilterField } from '../hooks/useFilterField';
import { FieldClearButton } from './FieldClearButton';
import { GhostText, Skeleton } from './Skeleton';
import { TextField } from './TextField';
import { HelpText } from './HelpText';
import { BUTTON_LABEL } from '../copy/shared';
import { AmountUnitField } from './AmountUnitField';
import { ingredientAmountGroups } from '../utils/amountUnit';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';
import { HoverTouchable } from './HoverTouchable';
import { FactLines } from './FactLines';

/** What a catalog list reads as before the sheet has ever been opened (see `useGroceryWhileOpen`). */
const NO_ROWS: never[] = [];

/** The ratio's unit menu, the same one an ingredient's amount uses. */
const RATIO_GROUPS = ingredientAmountGroups();

/** Lengths for the gray rows while Claude thinks of swaps. Nobody sees the words. */
const GHOST_SWAPS = [
  { name: 'Greek yogurt', ratio: '1 cup for 1 cup' },
  { name: 'Coconut cream', ratio: '3/4 cup for 1 cup' },
  { name: 'Evaporated milk', ratio: '1 cup for 1 cup' },
  { name: 'Silken tofu', ratio: '1 cup for 1 cup' },
];

interface Props {
  visible: boolean;
  /** The item being stood in for — "instead of *this*". */
  itemId: string | null;
  /**
   * The substitute already recorded, when this is opened to review one. Null
   * opens the picker instead.
   */
  editingSubItemId?: string | null;
  /**
   * Apply a recorded substitute to the shopping list — the row becomes the
   * margarine, quantity converted through the link's ratio. Passed only where
   * the item is actually *on* a list (the grocery row's swap glyph); without
   * it the recorded rows are review-only, which is what the item sheet and the
   * two recipe sheets want.
   */
  onSwap?: (subItemId: string) => void;
  onClose: () => void;
}

/**
 * "What can I use instead?" — where a substitution is written and reviewed.
 *
 * The picker half is the authoring funnel the whole feature turns on. A
 * substitute is surfaced only where there's a reason to believe it would help
 * (see utils/itemSubs.ts), so links are hand-authored — and nobody
 * hand-authors data for a caption they've never seen. Asking at the moment you
 * care is what fills the table; the item sheet's field is where you *review*
 * what you already answered.
 *
 * The offline half (#1578) is a search over your own catalog that also adds —
 * always there, key or none. **Suggested** sits on top of it, behind an
 * explicit "Suggest alternatives", and is additive by construction: no key or
 * the `substitutes` AI feature off, and the section is simply absent — the app
 * can't require a key, so what remains has to be a working answer to "what
 * instead?", just not a proposed one. It used to fire on open, on the grounds
 * that opening this sheet *was* the ask; the grocery row's swap glyph landing
 * here is what ended that, since half the opens are now someone reaching for
 * an answer they already recorded.
 * Picking a suggestion mints or finds its catalog row the same way typing one
 * in does, and seeds the ratio fields when the model offered one. The two
 * lists never repeat each other — a name already in Suggested is filtered out
 * of the catalog search below it.
 *
 * **Nothing is written until Add**, the shape `GroceryAISheet` and
 * `RecipeExtractSheet` already use.
 *
 * **Already recorded** sits above both, and is why the grocery row's swap
 * glyph opens this rather than the item sheet: the glyph asks "what can I use
 * instead?", and the item sheet answered it with a 900-line editor scrolled to
 * one collapsed field. Tapping a recorded row reviews the link (the same
 * screen a host passing `editingSubItemId` lands on directly); its **Use
 * instead** applies the swap to the list, and exists only where a host passed
 * `onSwap`. Those are two readings of "tap a substitute" and they get two
 * targets — the item sheet's field, which can only mean review, keeps its
 * whole-row tap.
 */
export function SubstituteSheet({ visible, itemId: liveItemId, editingSubItemId = null, onSwap, onClose }: Props) {
  // ==== the held item, keyboard scroll and theme ====
  // Held past the host clearing it, so the `return null` below can't tear the
  // presented sheet out of the tree while it is still closing: every host
  // clears the id in the same commit that lowers `visible`. That unmount is
  // the freeze CLAUDE.md's SheetModal notes describe, and this sheet holds
  // three text fields.
  const itemId = useSheetSubject(liveItemId);
  // The add/review form holds three text fields above a preview and Remove,
  // and was a plain View: at any real text size the lower half sat under the
  // keyboard with no way to scroll to it. `ownsSheet` because this component
  // renders its own SheetModal (see the hook's doc comment).
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  // The picker's results sit under its find field, so without this the
  // keyboard covers the last of them with no room to scroll them clear (the
  // hook's `fieldAbove` note, and the same list in MergeItemSheet).
  const pickerScroll = useKeyboardInsetScroll<FlatList>({ ownsSheet: true, fieldAbove: true });
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // ==== store reads ====
  const items = useGroceryWhileOpen(visible, s => s.items, NO_ROWS);
  const itemSubs = useGroceryWhileOpen(visible, s => s.itemSubs, NO_ROWS);
  const itemProducts = useGroceryWhileOpen(visible, s => s.itemProducts, NO_ROWS);
  const linkItemSub = useGroceryStore(s => s.linkItemSub);
  const unlinkItemSub = useGroceryStore(s => s.unlinkItemSub);
  const ensureCatalogItem = useGroceryStore(s => s.ensureCatalogItem);
  const apiKey = useSettingsStore(s => s.anthropicApiKey);
  const substitutesFeature = useSettingsStore(s => s.aiFeatureConfig.substitutes);
  const hideHelpText = useSettingsStore(s => s.hideHelpText);

  const item = items.find(i => i.id === itemId) ?? null;

  // ==== form state ====
  /**
   * The recorded substitute being reviewed because it was tapped *here*, as
   * opposed to `editingSubItemId`, which is a host opening this sheet straight
   * onto one. Same screen either way — the difference is only whether the left
   * header button goes back to the list or closes the sheet.
   */
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const activeSubId = reviewingId ?? editingSubItemId;
  const editing = activeSubId !== null;

  const { query, clear: clearQuery, props: filterField } = useFilterField();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [bothWays, setBothWays] = useState(false);
  const [standing, setStanding] = useState(false);
  const [either, setEither] = useState(false);
  const [ratioFrom, setRatioFrom] = useState('');
  const [ratioTo, setRatioTo] = useState('');
  const [suggested, setSuggested] = useState<SuggestedSubstitute[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestAsked, setSuggestAsked] = useState(false);

  const existing = useMemo(
    () => (itemId ? substitutesFor(itemId, itemSubs, items) : []),
    [itemId, itemSubs, items]
  );
  const editingSub = editing ? existing.find(s => s.item.id === activeSubId) ?? null : null;

  // ==== the dirty baseline and seeding ====
  // What every field above got seeded to, so the dirty check in handleCancel
  // can tell real typing apart from the form simply being (re)seeded under it.
  const baselineRef = useRef({
    pickedId: null as string | null,
    note: '',
    bothWays: false,
    standing: false,
    either: false,
    ratioFrom: '',
    ratioTo: '',
  });

  // Cleared as the sheet goes away rather than as it opens, so the seeding
  // effect below sees a settled value on open instead of running twice.
  useEffect(() => {
    if (!visible) setReviewingId(null);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    clearQuery();
    setPickedId(activeSubId);
    // Seeded from the link being reviewed, so the fields say what's recorded
    // rather than presenting a blank form over an answer that already exists.
    const seededNote = editingSub?.link.note ?? '';
    const seededBothWays = editingSub?.isMutual ?? false;
    const seededStanding = editingSub?.link.standing ?? false;
    const seededEither = editingSub?.link.either ?? false;
    const seededRatioFrom = editingSub?.link.ratioFrom ?? '';
    const seededRatioTo = editingSub?.link.ratioTo ?? '';
    setNote(seededNote);
    setBothWays(seededBothWays);
    setStanding(seededStanding);
    setEither(seededEither);
    setRatioFrom(seededRatioFrom);
    setRatioTo(seededRatioTo);
    baselineRef.current = {
      pickedId: activeSubId,
      note: seededNote,
      bothWays: seededBothWays,
      standing: seededStanding,
      either: seededEither,
      ratioFrom: seededRatioFrom,
      ratioTo: seededRatioTo,
    };
    // Seeding is a one-shot on open: re-running it as the store changes would
    // wipe what's being typed the moment the write lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, editingSubItemId, reviewingId]);

  // Cleared whenever the sheet opens or the item changes, so a previous item's
  // proposals can't be read as this one's.
  useEffect(() => {
    setSuggested([]);
    setSuggestError(null);
    setSuggestLoading(false);
    setSuggestAsked(false);
  }, [visible, itemId]);
  // ==== AI suggestions ====
  // The same, for a proposal still on its way when that reset ran: it landed
  // after the clear, so butter's substitutes were offered under margarine, or
  // under a sheet that had been closed. Read after the await and compared
  // with the item the request was for.
  // Which opening (and item) a suggestion request belongs to. Open on the same
  // item was the old check, which a close and reopen passed: a proposal nobody
  // asked for this time appeared.
  const openings = useSheetOpening(visible, itemId);

  // Asked for, never fired on open. This sheet is now the grocery row's swap
  // glyph as well as the authoring funnel, so opening it stopped meaning "I
  // want a proposal" — half the opens are someone reaching for the substitute
  // they recorded months ago, and every one of those was spending a request.
  // The key and the feature switch still gate it; the button is simply absent
  // without them, so "no key, no traffic" needs no second reading here.
  const handleSuggest = () => {
    if (!item) return;
    haptics.tap();
    setSuggestError(null);
    setSuggestAsked(true);
    setSuggestLoading(true);
    const excluded = [item.name, ...existing.map(s => s.item.name)];
    const opening = openings.begin();
    const stillHere = () => openings.isCurrent(opening);
    suggestSubstitutes(item.name, excluded)
      .then(result => { if (stillHere()) setSuggested(result); })
      .catch(e => { if (stillHere()) setSuggestError(describeAIError(e)); })
      .finally(() => { if (stillHere()) setSuggestLoading(false); });
  };

  // ==== searching for a substitute ====
  const picked = items.find(i => i.id === pickedId) ?? null;
  // The substitute already set to "always use this instead", when it isn't
  // the one being written now.
  const replacingStanding = picked
    ? existing.find(sub => sub.link.standing && sub.item.id !== picked.id) ?? null
    : null;

  const typed = query.trim();
  const typedKey = groceryNameKey(typed) || typed.toLowerCase();

  // What Suggested is already offering, so From your items doesn't repeat it
  // — the same two items in both sections read as a bug, not a coincidence.
  const suggestedKeys = useMemo(
    () => new Set(suggested.map(s => groceryNameKey(s.name) || s.name.toLowerCase())),
    [suggested]
  );

  // Everything already linked is out, and so is the item itself — offering
  // butter as a substitute for butter, or margarine a second time, reads as
  // the app not knowing what it already holds.
  const taken = useMemo(
    () => new Set([itemId, ...existing.map(s => s.item.id)].filter(Boolean) as string[]),
    [itemId, existing]
  );

  const results = useMemo(() => {
    if (!itemId) return [];
    const pool = items.filter(i => !taken.has(i.id) && !suggestedKeys.has(i.nameKey));
    const matches = typed
      ? pool.filter(i => i.nameKey.includes(typedKey) || i.name.toLowerCase().includes(typed.toLowerCase()))
      : pool;
    return matches.slice().sort((a, b) => a.name.localeCompare(b.name));
  }, [items, itemId, taken, typed, typedKey, suggestedKeys]);

  // The field both filters and adds, the way `KitchenScreen`'s and `PillGroup`'s
  // do: what the search can't find is exactly what you're offered the chance
  // to add, and "what about ghee" is the moment you find out ghee has no row.
  // Through the catalog's own resolution, so typing the singular of a row you
  // already have offers that row (it is in `results` above) rather than an add
  // that would quietly resolve to it anyway. See groceryPlural.ts.
  const canAdd = !!typed && !catalogItemForKey(typedKey, items);

  // ==== adding a typed or suggested one ====
  const handleAddTyped = () => {
    const created = ensureCatalogItem(typed);
    if (!created) {
      haptics.error();
      return;
    }
    haptics.success();
    setPickedId(created.id);
    clearQuery();
  };

  // Picking a suggestion mints or finds its catalog row exactly like typing
  // it in would, then seeds the ratio fields if the model offered one — a
  // suggested ratio is a starting point, not applied until Add, same as
  // everything else on this sheet.
  const handlePickSuggested = (s: SuggestedSubstitute) => {
    const created = ensureCatalogItem(s.name);
    if (!created) {
      haptics.error();
      return;
    }
    haptics.success();
    setPickedId(created.id);
    if (s.ratioFrom && s.ratioTo) {
      setRatioFrom(s.ratioFrom);
      setRatioTo(s.ratioTo);
    }
  };

  // ==== the ratio and its preview ====
  // The unit the ratio actually constrains on — named back at the user so the
  // "only applies to a recipe line measured in X" hint states the constraint
  // it's *actually* enforcing rather than a canned sentence. Null while the
  // left field hasn't produced a usable amount+unit yet.
  const fromQuantity = parseQuantity(ratioFrom);
  const fromUnit = fromQuantity.rest || null;

  // ...and the *family* where there is one, because the constraint is wider
  // than the word typed: a ratio per tsp reaches a line in tbsp or cups too
  // (see itemSubs.substituteQuantity). Only for a bare `amount unit`, since a
  // ratio carrying prose ("1 tsp, packed") is matched whole and converts from
  // nothing — which is exactly when the narrower sentence is the true one.
  const fromFamily = fromUnit && !fromQuantity.trailing.trim()
    ? describeUnitFamily(fromUnit)
    : null;

  // Assembled here rather than inline: four sentences across two independent
  // conditions is a ternary nobody can read in JSX.
  const ratioHint = !fromUnit
    ? 'Optional. Use it when the substitute needs a different amount.'
    // With the swap applied for you, a line the ratio can't be read against
    // isn't renamed either — see standingSwaps.ts for why a swapped name over
    // an unconverted amount is the one outcome worse than leaving the line
    // alone.
    : `Only applies to a recipe line measured ${fromFamily ? `by ${fromFamily}` : `in ${fromUnit}`}. ${
        standing ? 'A line measured any other way isn’t swapped.' : 'Anything else is left as written.'
      }`;

  // Doubling the typed `ratioFrom` demonstrates the arithmetic without
  // asserting a specific recipe line exists — a fixed second example ("a
  // pinch of butter") used to fill that role, but a made-up quantity read as
  // the app claiming that's a real amount, for whatever item the user
  // happened to be naming a ratio for. The refusal case (a line measured a
  // different way) is already stated in the hint above, so it doesn't need a
  // demonstration line of its own.
  const previewRows = useMemo(() => {
    if (!item || !picked || !ratioFrom.trim() || !ratioTo.trim()) return null;
    const doubled = scaleQuantity(ratioFrom, 2);
    if (!doubled.scaled) return null;

    const build = (quantity: string, label: string) => {
      const result = substituteQuantity(quantity, ratioFrom, ratioTo);
      return {
        quantity: label,
        outcome: result.converted ? `≈${result.text} ${picked.name.toLowerCase()}` : 'left as written',
        converted: result.converted,
      };
    };

    return [build(doubled.text, `${doubled.text} ${item.name.toLowerCase()}`)];
  }, [item, picked, ratioFrom, ratioTo]);

  // ==== confirm, cancel and back ====
  const handleConfirm = () => {
    if (!item || !picked) return;
    linkItemSub(item.id, picked.id, { note, bothWays: bothWays || either, ratioFrom, ratioTo, standing, either });
    // The reverse row is written by `bothWays` and taken back here, rather than
    // left standing: unticking it in this sheet has to mean the same thing as
    // never ticking it, or reviewing a link is a way to add one you can't undo.
    if (!bothWays && !either && editingSub?.isMutual) unlinkItemSub(picked.id, item.id);
    haptics.success();
    Keyboard.dismiss();
    onClose();
  };

  // Nothing here is written until Add/Save, so a swipe-down mid-pick or
  // mid-edit would otherwise drop it with no dialog. Compared against the
  // baseline the seeding effect stamped, so reseeding on open/reviewingId
  // change doesn't itself falsely read as user work about to be lost.
  const changedFields = () => {
    const baseline = baselineRef.current;
    return changedList([
      ['substitute', pickedId !== baseline.pickedId],
      ['note', note !== baseline.note],
      ['both ways', bothWays !== baseline.bothWays],
      ['standing swap', standing !== baseline.standing],
      ['either', either !== baseline.either],
      ['ratio', ratioFrom !== baseline.ratioFrom || ratioTo !== baseline.ratioTo],
    ]);
  };
  const handleCancel = () => {
    const changed = changedFields();
    if (!changed) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); }, { changed });
  };

  // Back out of a substitute opened from the list above, rather than out of
  // the sheet. `pickedId` is cleared alongside because it's what chooses the
  // detail branch over the picker; the seeding effect clears it too, and doing
  // it here as well is what stops a frame of the detail form on the way out.
  //
  // It asks first when something was changed, the same question Cancel and a
  // swipe-down ask: Back used to drop an edited ratio or note without a word.
  const handleBack = () => {
    haptics.tap();
    const back = () => {
      setReviewingId(null);
      setPickedId(null);
    };
    const changed = changedFields();
    if (!changed) { back(); return; }
    confirmDiscard(back, { changed });
  };

  // ==== swap and remove ====
  // "Use instead", on a substitute already recorded: the answer to the
  // question the swap glyph asks mid-shop, so the sheet has nothing left to
  // do once it's applied.
  const handleSwap = (subItemId: string) => {
    onSwap?.(subItemId);
    Keyboard.dismiss();
    onClose();
  };

  const handleRemove = () => {
    if (!item || !picked) return;
    unlinkItemSub(item.id, picked.id);
    haptics.tap();
    Keyboard.dismiss();
    onClose();
  };

  // Nothing to be instead *of*: before the first open, or the item was
  // deleted out from under it. Not the closing case any more, which the held
  // `itemId` above covers.
  if (!item) return null;

  const renderRow = ({ item: row }: { item: typeof items[number] }) => (
    <TouchableOpacity
      style={styles.row}
      activeOpacity={interaction.activeOpacity}
      onPress={() => {
        haptics.tap();
        setPickedId(row.id);
      }}
      accessibilityRole="button"
      accessibilityLabel={`Use ${row.name} instead of ${item.name}`}
    >
      <Text style={styles.rowName} numberOfLines={1}>{row.name}</Text>
      <Text style={styles.rowMeta} numberOfLines={1}>{row.aisle}</Text>
    </TouchableOpacity>
  );

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title={`Instead of ${item.name}`}
          left={
            <SheetHeaderButton
              label={reviewingId ? 'Back' : BUTTON_LABEL.cancel}
              role="cancel"
              onPress={reviewingId ? handleBack : handleCancel}
              minWidth={64}
            />
          }
          right={
            <SheetHeaderButton
              label={editing ? BUTTON_LABEL.save : 'Add'}
              onPress={handleConfirm}
              disabled={!picked}
              minWidth={64}
            />
          }
        />

        {picked ? (
          <ScrollView
            ref={keyboardScroll.ref}
            {...keyboardScroll.props}
            style={styles.bodyScroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.pickedRow}>
              <View style={styles.pickedBody}>
                <Text style={styles.pickedName} numberOfLines={1}>{picked.name}</Text>
                <Text style={styles.pickedMeta}>
                  Use this when there’s no {item.name.toLowerCase()}.
                </Text>
              </View>
              {/* Only while picking: in review mode the substitute is what the
                  sheet is about, and changing which item a recorded link names
                  is a different link, not an edit of this one. */}
              {!editing && (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => {
                    haptics.tap();
                    setPickedId(null);
                    // A suggestion seeds the ratio fields (handlePickSuggested),
                    // so un-picking it takes that ratio back too. Left in, it
                    // rode onto whatever was picked next.
                    setRatioFrom(baselineRef.current.ratioFrom);
                    setRatioTo(baselineRef.current.ratioTo);
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Pick a different item"
                >
                  <Ionicons name="close-circle" size={iconSize.md} color={colors.textTertiary} />
                </HoverTouchable>
              )}
            </View>

            <Text style={styles.label}>How much</Text>
            <View style={styles.ratioLabelRow}>
              <Text style={styles.ratioFieldLabel} numberOfLines={1}>{item.name}</Text>
              <View style={styles.ratioArrowSpacer} />
              <Text style={styles.ratioFieldLabel} numberOfLines={1}>{picked.name}</Text>
            </View>
            <View style={styles.ratioRow}>
              {/* Number and unit from the menu: a ratio whose two units don't
                  read, or don't match the recipe line, quietly doesn't convert. */}
              <AmountUnitField
                name="SubstituteSheet from unit"
                style={styles.ratioField}
                value={ratioFrom}
                onChangeText={setRatioFrom}
                groups={RATIO_GROUPS}
                placeholder="e.g. 1"
                maxLength={GROCERY_NAME_MAX_LENGTH}
                accessibilityLabel={`Amount of ${item.name} this ratio is written for`}
              />
              <Ionicons name="arrow-forward" size={iconSize.sm} color={colors.textTertiary} />
              <AmountUnitField
                name="SubstituteSheet to unit"
                style={styles.ratioField}
                value={ratioTo}
                onChangeText={setRatioTo}
                groups={RATIO_GROUPS}
                placeholder="e.g. 1"
                maxLength={GROCERY_NAME_MAX_LENGTH}
                accessibilityLabel={`Equivalent amount of ${picked.name}`}
              />
            </View>
            <Text style={styles.hint}>{ratioHint}</Text>

            <Text style={styles.label}>Note</Text>
            <TextField
              style={styles.input}
              value={note}
              onChangeText={setNote}
              placeholder="e.g. Fine for frying, not for baking"
              placeholderTextColor={colors.textTertiary}
              maxLength={GROCERY_NAME_MAX_LENGTH}
              accessibilityLabel="Note about this substitute"
            />
            <HelpText style={styles.hint}>
              Say when a swap only works sometimes, for example fine for frying but not for
              baking.
            </HelpText>

            <TouchableOpacity
              style={styles.toggleRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                setBothWays(v => !v);
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: bothWays }}
              accessibilityLabel="Both ways"
            >
              <Ionicons
                name={bothWays ? 'checkbox' : 'square-outline'}
                size={iconSize.md}
                color={bothWays ? colors.accent : colors.textSecondary}
              />
              <View style={styles.toggleBody}>
                <Text style={styles.toggleLabel}>Both ways</Text>
                <Text style={styles.toggleHint}>
                  Also use {item.name.toLowerCase()} when there’s no {picked.name.toLowerCase()}.
                </Text>
              </View>
            </TouchableOpacity>

            {/* The standing swap (#1571) — the one substitute setting that
                changes what lands in the trolley. Below Both ways rather than
                above it: that one is about which directions are recorded, this
                one is about what the app does with the direction you're
                writing. */}
            <TouchableOpacity
              style={styles.toggleRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                // "Always" and "either one" are different answers to one question.
                if (!standing) setEither(false);
                setStanding(v => !v);
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: standing }}
              accessibilityLabel="Always use this instead"
            >
              <Ionicons
                name={standing ? 'checkbox' : 'square-outline'}
                size={iconSize.md}
                color={standing ? colors.accent : colors.textSecondary}
              />
              <View style={styles.toggleBody}>
                <Text style={styles.toggleLabel}>Always use this instead</Text>
                <Text style={styles.toggleHint}>
                  Recipes calling for {item.name.toLowerCase()} show and shop for{' '}
                  {picked.name.toLowerCase()}. Swapped lines say what the recipe wrote, and
                  no recipe is changed.
                  {/* Only one substitute can be the standing one, and ticking
                      a second quietly switches the first off
                      (clearOtherStandingLinks). Said here, before Save. */}
                  {standing && replacingStanding
                    ? ` This replaces ${replacingStanding.item.name.toLowerCase()} as what you use for ${item.name.toLowerCase()}.`
                    : ''}
                </Text>
              </View>
            </TouchableOpacity>

            {/* "Either one": the pair is interchangeable and each cooking says
                which was used. Exclusive with the standing swap above, and
                always both directions, since the relation is symmetric. */}
            <TouchableOpacity
              style={styles.toggleRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                if (!either) setStanding(false);
                setEither(v => !v);
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: either }}
              accessibilityLabel="Either one"
            >
              <Ionicons
                name={either ? 'checkbox' : 'square-outline'}
                size={iconSize.md}
                color={either ? colors.accent : colors.textSecondary}
              />
              <View style={styles.toggleBody}>
                <Text style={styles.toggleLabel}>Either one</Text>
                <HelpText style={styles.toggleHint}>
                  Recipes calling for either {item.name.toLowerCase()} or {picked.name.toLowerCase()} ask
                  which one you used. Each keeps its own nutrition and shopping.
                </HelpText>
              </View>
            </TouchableOpacity>

            {/* An outcome, not a rule — showing what "3 cloves" turns into is
                what should stop "the ratio doesn't work on my bulb" being
                filed as a bug, rather than stating the arithmetic as a
                sentence someone has to read and remember. */}
            {!!previewRows && (
              <View style={styles.previewCard}>
                <Text style={[styles.label, styles.previewLabel]}>Preview</Text>
                {previewRows.map((row, i) => (
                  <View key={i} style={styles.previewRow}>
                    <Text style={styles.previewQuantity} numberOfLines={1}>{row.quantity}</Text>
                    <Text
                      style={[styles.previewOutcome, !row.converted && styles.previewOutcomeMuted]}
                      numberOfLines={1}
                    >
                      {row.outcome}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {editing && (
              <TouchableOpacity
                style={styles.actionRow}
                activeOpacity={interaction.activeOpacity}
                onPress={handleRemove}
                accessibilityRole="button"
                accessibilityLabel="Remove this substitute"
              >
                <Ionicons name="trash-outline" size={iconSize.md} color={colors.red} />
                <View style={styles.toggleBody}>
                  <Text style={[styles.toggleLabel, { color: colors.redText }]}>Remove</Text>
                  <Text style={styles.toggleHint}>
                    Removes this swap. Neither item is deleted.
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          </ScrollView>
        ) : (
          <>
            {/* The one place the item-level model is explained, said at the
                moment it makes sense — you're about to answer for butter, and
                the answer is going to turn up in every recipe calling for it. */}
            {!hideHelpText && (
              <Text style={styles.caption}>
                Pick what you’d use instead. It’s saved on {item.name.toLowerCase()}, so every
                recipe calling for it can use your answer.
              </Text>
            )}

            {/* What's already recorded, before anything is proposed: the
                answer you wrote yourself outranks a suggestion, and mid-shop
                it's usually the only section that matters. Rows, not pills,
                for the reason the item sheet's field is rows — a substitute
                carries a note and a direction, and a pill can only express
                membership. */}
            {existing.length > 0 && (
              <View style={styles.recordedSection}>
                <Text style={styles.label}>Already recorded</Text>
                {existing.map(sub => {
                  const meta = describeSubstituteLink(sub, probablyHaveReason(sub.item, new Date(), itemProducts));
                  return (
                    <View key={sub.item.id} style={styles.recordedRow}>
                      <TouchableOpacity
                        style={styles.recordedBody}
                        activeOpacity={interaction.activeOpacity}
                        onPress={() => {
                          haptics.tap();
                          setReviewingId(sub.item.id);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${[sub.item.name, ...meta].join(', ')}`}
                        accessibilityHint="Opens this substitute, where you can edit or remove it"
                      >
                        <Text style={styles.rowName} numberOfLines={1}>{sub.item.name}</Text>
                        {/* Wraps rather than clipping: the note is where a
                            caveat like "not for baking" lives, and one line
                            beside the Use instead pill cut it off at exactly
                            the moment it mattered. */}
                        <FactLines style={styles.rowMeta} numberOfLines={3} facts={meta} />
                      </TouchableOpacity>
                      {/* Only where the item is on a list to be swapped — see
                          the `onSwap` prop. The tap target for reviewing the
                          link is the row body above it, so the two readings
                          of "tap a substitute" don't share one target. Under
                          the name rather than beside it: the pill claimed its
                          width first and the name got what was left. */}
                      {!!onSwap && (
                        <View style={styles.recordedActions}>
                          <InlineAction
                            label="Use instead"
                            icon="swap-horizontal"
                            onPress={() => handleSwap(sub.item.id)}
                            accessibilityLabel={`Put ${sub.item.name} on the list instead of ${item.name}`}
                          />
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* AI is additive, never required: absent with no key or the
                feature off, and never the only way to answer even when it's
                there. Behind a tap rather than fired on open, because this
                sheet is the swap glyph's destination now — see handleSuggest. */}
            {!!apiKey && !!substitutesFeature?.enabled && (
              <View style={styles.suggestedSection}>
                {suggestLoading ? (
                  <>
                    <Text style={styles.label}>Suggested</Text>
                    <Skeleton label={`Finding what to use instead of ${item.name}`}>
                      {GHOST_SWAPS.map(({ name, ratio }) => (
                        <View key={name} style={styles.row}>
                          <GhostText style={styles.rowName}>{name}</GhostText>
                          <GhostText style={styles.rowMeta}>{ratio}</GhostText>
                        </View>
                      ))}
                    </Skeleton>
                  </>
                ) : suggested.length > 0 ? (
                  <>
                    <Text style={styles.label}>Suggested</Text>
                    {suggested.map(s => {
                      const resolvedKey = groceryNameKey(s.name) || s.name.toLowerCase();
                      const resolved = items.find(it => it.nameKey === resolvedKey);
                      const onHand = resolved ? probablyHaveReason(resolved, new Date(), itemProducts) : null;
                      return (
                        <TouchableOpacity
                          key={s.name}
                          style={styles.row}
                          activeOpacity={interaction.activeOpacity}
                          onPress={() => handlePickSuggested(s)}
                          accessibilityRole="button"
                          accessibilityLabel={`Use ${s.name} instead of ${item.name}`}
                        >
                          <Text style={styles.rowName} numberOfLines={1}>{s.name}</Text>
                          {!!s.ratioFrom && !!s.ratioTo && (
                            <Text style={styles.rowMeta} numberOfLines={1}>
                              {s.ratioFrom} → {s.ratioTo}
                            </Text>
                          )}
                          {!!onHand && (
                            <Text style={styles.rowMeta} numberOfLines={1}>
                              {onHand}
                            </Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </>
                ) : (
                  <View style={styles.suggestAsk}>
                    {!!suggestError && <Text style={styles.suggestError}>{suggestError}</Text>}
                    {/* An answered ask that came back empty says so, rather than
                        leaving a button that looks like it did nothing. */}
                    {suggestAsked && !suggestError && (
                      <Text style={styles.suggestError}>
                        Nothing to suggest for {item.name.toLowerCase()}.
                      </Text>
                    )}
                    <InlineAction
                      style={styles.suggestButton}
                      label="Suggest alternatives"
                      icon="sparkles-outline"
                      tint={colors.purpleText}
                      onPress={handleSuggest}
                      accessibilityLabel={`Suggest what to use instead of ${item.name}`}
                    />
                  </View>
                )}
              </View>
            )}

            <View style={styles.searchWrap}>
              <Ionicons name="search" size={iconSize.sm} color={colors.textTertiary} />
              <TextField
                style={styles.search}
                {...filterField}
                placeholder="Find or add an item…"
                placeholderTextColor={colors.textTertiary}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType={canAdd ? 'done' : 'search'}
                onSubmitEditing={canAdd ? handleAddTyped : undefined}
                accessibilityLabel="Find an item, or type a name to add it"
              />
              <FieldClearButton query={query} onClear={clearQuery} />
            </View>

            {canAdd && (
              <View style={styles.addWrap}>
                <InlineAction
                  label={`Add “${typed}”`}
                  icon="add"
                  onPress={handleAddTyped}
                  accessibilityLabel={`Add ${typed} to your items`}
                />
              </View>
            )}

            <FlatList
              {...pickerScroll.props}
              ref={pickerScroll.ref}
              data={results}
              keyExtractor={row => row.id}
              renderItem={renderRow}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={results.length === 0 ? styles.emptyContainer : styles.list}
              ListEmptyComponent={
                <EmptyState
                  icon="swap-horizontal-outline"
                  title={typed ? 'Nothing matches' : 'Nothing to pick from yet'}
                  subtitle={
                    typed
                      ? 'Nothing in your items goes by that name. Add it above.'
                      : 'Type a name above to add something you’d use instead.'
                  }
                />
              }
            />

            {/* The refusal, stated where someone will actually wonder about it:
                "buttermilk → milk + lemon juice" is two items both required,
                which is a recipe rather than a swap. */}
            <Text style={styles.footnote}>
              Swaps that need a second ingredient aren’t offered, since those are
              recipes.
            </Text>
          </>
        )}
      </View>
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    caption: {
      color: colors.textSecondary,
      fontSize: font.sm,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
    },
    // No lineHeight on a TextInput — RN maps it onto the iOS paragraph style
    // with no compensating baseline offset, so the glyphs sit low in the field
    // while the caret stays centered.
    search: { flex: 1, fontSize: font.md, color: colors.text, paddingVertical: spacing.sm + 2 },
    addWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.md, alignItems: 'flex-start' },
    list: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.lg },
    emptyContainer: { flexGrow: 1, paddingHorizontal: spacing.md },
    row: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      marginBottom: spacing.sm,
    },
    rowName: { color: colors.text, fontSize: font.md },
    rowMeta: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.xxs },
    recordedSection: { paddingHorizontal: spacing.md },
    recordedRow: {
      gap: spacing.sm,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      marginBottom: spacing.sm,
    },
    recordedBody: {},
    recordedActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end', marginTop: spacing.xs },
    suggestedSection: { paddingHorizontal: spacing.md },
    // The label carries the top margin when there are results; without one
    // this block is the first thing under the section above and needs its own.
    suggestAsk: { marginTop: spacing.lg, alignItems: 'flex-start' },
    suggestButton: { alignSelf: 'flex-end' },
    suggestError: { color: colors.textTertiary, fontSize: font.sm, marginBottom: spacing.sm },
    footnote: {
      color: colors.textTertiary,
      fontSize: font.xs,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.lg,
    },
    bodyScroll: { flex: 1 },
    body: { padding: spacing.md },
    pickedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    pickedBody: { flex: 1 },
    pickedName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    pickedMeta: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.xxs },
    label: {
    ...fieldLabel(colors),
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
    input: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      minHeight: 44,
      fontSize: font.md,
      color: colors.text,
    },
    hint: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.sm },
    // Mirrors ratioRow's layout exactly (same flex/gap/spacer width) so each
    // label sits directly above the box it names, rather than a floating
    // caption — the arrow icon has no label of its own, hence the spacer.
    ratioLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
    ratioFieldLabel: { flex: 1, color: colors.textTertiary, fontSize: font.xs },
    ratioArrowSpacer: { width: iconSize.sm },
    ratioRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    // bgTertiary rather than the note field's bgSecondary — a step down, to
    // read as a pair of small numeric fields rather than a paragraph field.
    ratioField: { flex: 1 },
    previewCard: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      padding: spacing.md,
      marginTop: spacing.lg,
    },
    // `label`'s own marginTop separates it from whatever sits above it in the
    // flow — inside this card that's the card's top padding, so the two
    // would otherwise stack and read as too much space above "PREVIEW".
    previewLabel: { marginTop: 0 },
    previewRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    previewQuantity: { flex: 1, color: colors.text, fontSize: font.sm },
    // Accent, not textTertiary — a working conversion is the answer someone
    // opened this sheet for, so it should read at the same weight as the
    // quantity naming it.
    previewOutcome: { flexShrink: 1, color: colors.accent, fontSize: font.sm, textAlign: 'right' },
    // Refused lines recede so the working case reads first, the same call the
    // issue's own preview mock makes.
    previewOutcomeMuted: { color: colors.textTertiary },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.lg,
    },
    toggleBody: { flex: 1 },
    toggleLabel: { color: colors.text, fontSize: font.md },
    toggleHint: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.xxs },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.lg,
    },
  });
}
