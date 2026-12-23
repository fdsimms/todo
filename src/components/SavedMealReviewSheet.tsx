// The sheet a saved meal opens in before it is logged. One component of ~1,000
// lines, so `grep -n '// ===='` is its table of contents:
//   state            what is staged: lines, drafts, picks, the open pickers
//   staging amounts  typing an amount or an estimate into a line, and settling it
//   pantry, names    "Out of it", "Add to list" and renames
//   what is logged   the either/or groups among the kept foods, picks and calories
//   actions          Log, Update saved meal, Cancel, picking a food, adding an option
// The render follows: one card per food (an either/or's options fold to their
// names until picked), then "This log" and "Saved meal". The rules are in
// `savedMealReview.ts` and `savedMealChoice.ts`.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { InlineAction } from './InlineAction';
import { HoldFromHealthRow } from './HoldFromHealthRow';
import { HelpText } from './HelpText';
import { LazySheet } from './LazySheet';
import { FoodLogEntrySheet } from './FoodLogEntrySheet';
import { TextField } from './TextField';
import { NameSheet, type NameRequest } from './NameSheet';
import { SegmentedControl } from './SegmentedControl';
import { MealPickerRow } from './MealPickerRow';
import { UNIT_OPTIONS, amountRefusal, amountText, countFromTyped, countRefusal, factorFromTyped, type AmountUnit } from './EstimateAmountSheet';
import { UnitMenuChip, OTHER_UNIT_KEY } from './UnitMenuChip';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { useAmountOperators } from '../hooks/useAmountOperators';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { useGroceryStore } from '../store/useGroceryStore';
import { nutritionFor } from '../utils/foodNutrition';
import { haptics } from '../utils/haptics';
import { entryFor } from '../utils/groceryLists';
import {
  ESTIMATE_CHOICES,
  addOptionLine,
  appendLine,
  clearLineChoice,
  itemAmountEdit,
  itemAtAmount,
  itemAtEstimateFactor,
  withoutMultipleLead,
  replaceLine,
  reviewChanged,
  reviewedItems,
  reviewLinesFor,
  reviewStockState,
  toggleRemoved,
  type ReviewLine,
} from '../utils/savedMealReview';
import { confirmDiscard } from '../utils/confirmDiscard';
import { NO_OPTION, choiceGroups, choiceKey, renameChoice, resolveChoices, type ChoiceGroup, type ChoicePicks } from '../utils/savedMealChoice';
import { savedMealCalories } from '../utils/foodLog';
import { describeServings, scaleSavedMeal } from '../utils/savedMealScale';
import {
  amountExample,
  composeFoodAmount,
  convertAmountNumber,
  currentEstimateCount,
  currentEstimateFactor,
  wholeEstimateCount,
  estimateCountNoun,
  estimateWholeGrams,
  foodUnitOptionsFor,
  largeAmountWarning,
  parseFoodAmount,
  wholeEstimate,
} from '../utils/foodLog';
import { formatQuantityAmount } from '../utils/quantity';
import { confirmLargeAmount } from '../utils/confirmLargeAmount';
import { netWeight, plainGramsReading } from '../utils/cookware';
import { useWeighIn } from '../hooks/useWeighIn';
import { CookwareWeighIn } from './CookwareWeighIn';
import { type FoodNutrition, type MealSlot, type SavedMeal, type SavedMealItem } from '../types';
import { BUTTON_LABEL } from '../copy/shared';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';

/** What a catalog list reads as before the sheet has ever been opened (see `useGroceryWhileOpen`). */
const NO_ROWS: never[] = [];

interface Props {
  visible: boolean;
  meal: SavedMeal;
  /** The meal slot and logical day the log lands on, for the picker's own defaults. */
  slot: MealSlot | null;
  at: Date;
  /**
   * How many times the meal is logged, when a task with a servings count raised
   * this sheet. The host applies it at the log; the sheet only says so and
   * counts the calories that way, so the number is never dropped silently.
   */
  servings?: number;
  /** Logs the reviewed items. The caller writes them and closes what it opened. */
  /**
   * The foods as reviewed, the meal slot picked in this sheet (starts as `slot`),
   * and its "Hold from Apple Health" switch.
   */
  onLog: (items: SavedMealItem[], slot: MealSlot | null, hold: boolean) => void;
  /** Makes the reviewed items the saved meal's items. Returns whether it was saved. */
  onSaveChanges: (items: SavedMealItem[]) => boolean;
  /** Renames the saved meal at once, as "Rename meal" is confirmed. Nothing is staged for it. */
  onRenameMeal: (name: string) => void;
  onClose: () => void;
}

/** What `picks` holds for a group answered with none of its options (`NO_OPTION`). */
const NO_PICK = '__none';

type PickTarget =
  | { kind: 'replace'; key: string }
  | { kind: 'add' }
  /** A food added beside a line's as another option of the same either/or. */
  | { kind: 'option'; key: string; label: string };

/**
 * What an estimated item's amount field asks in: the count its own words give
 * ("2 slices"), else grams when the meal states a weight, else a percent. The
 * same question `EstimateAmountSheet` asks of a logged estimate.
 */
function estimateAsk(item: SavedMealItem) {
  const whole = wholeEstimate(item);
  return {
    counted: whole ? wholeEstimateCount(whole) : null,
    wholeGrams: whole ? estimateWholeGrams(whole) : null,
  };
}

/** The multiple of the whole a typed estimate amount means, or why it isn't one. */
function typedEstimateFactor(item: SavedMealItem, text: string, unit: AmountUnit): { factor: number } | { reason: string } {
  const { counted, wholeGrams } = estimateAsk(item);
  if (counted) {
    const n = countFromTyped(text, counted);
    return n === null ? { reason: countRefusal(counted) } : { factor: n / counted.count };
  }
  const factor = factorFromTyped(text, unit, wholeGrams);
  return factor === null ? { reason: amountRefusal(unit, wholeGrams) } : { factor };
}

/**
 * A saved meal opened for changes before it is logged: an amount, a food
 * dropped, a food swapped for another, a food added.
 *
 * **Nothing is written until Log.** Every edit stages in `lines` and the saved
 * meal is untouched unless "Save changes to this meal" is chosen, so a swap
 * made once for tonight does not rewrite the shortcut. That makes this a
 * `pageSheet` holding uncommitted state, hence `handleCancel` wired to both
 * `onRequestClose` and Cancel (the rule in CLAUDE.md).
 *
 * The rules (which amounts can change, and how) are in `savedMealReview.ts`;
 * this owns layout and the staged state. The food picker is
 * `FoodLogEntrySheet` in its `onPickFood` mode, rendered **inside** this sheet's
 * Modal so it presents from this sheet rather than from the root, which is
 * already presenting it (the sibling Modal rule).
 */
/**
 * One line's cookware picker. `useWeighIn` holds a single selection, so each
 * line needs its own copy of the hook; this reports the picked weight up and the
 * sheet does the subtraction (`applyAmount`). It is mounted only while the
 * line's field holds a gram weight, so leaving grams drops the pick (the cleanup
 * reports 0), the same shape as `ScanPortionSheet`'s.
 */
function LinePlateWeighIn({ scaleText, onTareChange }: { scaleText: string; onTareChange: (g: number) => void }) {
  const weighIn = useWeighIn('plate');
  const tare = weighIn.picked.reduce((sum, c) => sum + c.weightG, 0);
  useEffect(() => {
    onTareChange(tare);
    return () => onTareChange(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tare]);
  return <CookwareWeighIn weighIn={weighIn} scaleText={scaleText} surface="card" noun="plate" />;
}

export function SavedMealReviewSheet({ visible, meal, slot, at, servings = 1, onLog, onSaveChanges, onRenameMeal, onClose }: Props) {
  // ==== state ====
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  const amountOperators = useAmountOperators();
  const groceryItems = useGroceryWhileOpen(visible, s => s.items, NO_ROWS);
  const itemProducts = useGroceryWhileOpen(visible, s => s.itemProducts, NO_ROWS);
  const listEntries = useGroceryWhileOpen(visible, s => s.listEntries, NO_ROWS);
  const markOutOfMany = useGroceryStore(s => s.markOutOfMany);
  const dismissDisposalOffer = useGroceryStore(s => s.dismissDisposalOffer);
  const addExistingMany = useGroceryStore(s => s.addExistingMany);

  const [lines, setLines] = useState<ReviewLine[]>(() => reviewLinesFor(meal));
  /** Amount text typed but not yet applied, by line key. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Cookware picked per line, in grams. A line's typed gram amount is then the scale's reading. */
  const [tares, setTares] = useState<Record<string, number>>({});
  /**
   * The unit and number a line's amount is split into, by line key. Kept apart
   * from `drafts` (the composed text) so a unit picked before a number is typed,
   * or "Something else", survives re-renders instead of being re-parsed away.
   */
  const [units, setUnits] = useState<Record<string, string>>({});
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  /** What was typed for an estimated line's amount, by line key, and the unit it is in. */
  const [estimateTyped, setEstimateTyped] = useState<Record<string, string>>({});
  const [estimateUnits, setEstimateUnits] = useState<Record<string, AmountUnit>>({});
  const [pickTarget, setPickTarget] = useState<PickTarget | null>(null);
  /**
   * The option chosen in each either/or, by group name to line key. Per log:
   * never saved to the meal, and never defaulted, so a meal with a question in
   * it opens with Log off until each one is answered.
   */
  const [picks, setPicks] = useState<Record<string, string>>({});
  /** The open rename card, for a food or for the meal itself. */
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const nextKey = useRef(0);
  /** Which meal this log lands in. Starts as the host's slot; picking one here never counts as an edit to the meal. */
  const [chosenSlot, setChosenSlot] = useState<MealSlot | null>(slot);
  /** "Hold from Apple Health", on for every log. Per log, so never an edit to the meal. */
  const [holdFromHealth, setHoldFromHealth] = useState(true);
  /**
   * The foods the saved meal holds as far as this sheet knows: what it opened
   * with, then what "Save changes" wrote. Changes are measured against this,
   * not against the `meal` prop, because the prop is the live copy
   * (`useCurrentSavedMeals` re-measures each food against the catalog), so right
   * after a save it can still differ from the items just written. Compared
   * against that, the sheet kept offering to save and warned about discarding
   * changes that were already saved.
   */
  const [baseline, setBaseline] = useState<SavedMealItem[]>(meal.items);
  /** Whether the last "Save changes" has not been followed by another edit, so the sheet can say it worked. */
  const [justSaved, setJustSaved] = useState(false);

  // Seeded each time the sheet opens, or when it is opened on another meal.
  useEffect(() => {
    if (!visible) return;
    setLines(reviewLinesFor(meal));
    setBaseline(meal.items);
    setJustSaved(false);
    setDrafts({});
    setErrors({});
    setUnits({});
    setNumbers({});
    setEstimateTyped({});
    setEstimateUnits({});
    setPickTarget(null);
    setPicks({});
    setHoldFromHealth(true);
    setNaming(null);
    setChosenSlot(slot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, meal.id]);

  // ==== staging amounts ====
  const panelFor = (item: SavedMealItem): FoodNutrition | null => {
    const product = item.productId ? itemProducts.find(p => p.id === item.productId) : null;
    const row = item.itemId ? groceryItems.find(i => i.id === item.itemId) : null;
    return nutritionFor(row, product);
  };

  const setItem = (key: string, item: SavedMealItem) => {
    setLines(prev => prev.map(l => (l.key === key ? { ...l, item } : l)));
  };

  const clearDraft = (key: string) => {
    setDrafts(prev => { const { [key]: _gone, ...rest } = prev; return rest; });
    setErrors(prev => { const { [key]: _gone, ...rest } = prev; return rest; });
    setEstimateTyped(prev => { const { [key]: _gone, ...rest } = prev; return rest; });
    setEstimateUnits(prev => { const { [key]: _gone, ...rest } = prev; return rest; });
  };

  /**
   * Applies an estimated line's typed amount as it is typed. A refused one
   * leaves the line as it was and says why under the field; `settleDrafts`
   * then refuses to log it, so the field and the log can't disagree.
   */
  const changeEstimate = (line: ReviewLine, text: string, unit: AmountUnit) => {
    setEstimateTyped(prev => ({ ...prev, [line.key]: text }));
    const typed = typedEstimateFactor(line.item, text, unit);
    if ('reason' in typed) {
      if (text.trim()) setErrors(prev => ({ ...prev, [line.key]: typed.reason }));
      return;
    }
    const result = itemAtEstimateFactor(line.item, typed.factor);
    if (!result.ok) { setErrors(prev => ({ ...prev, [line.key]: result.reason })); return; }
    setItem(line.key, result.item);
    setErrors(prev => { const { [line.key]: _gone, ...rest } = prev; return rest; });
  };

  /**
   * `itemAtAmount` with the line's cookware taken off a gram reading. A typed
   * amount that isn't a plain gram weight is measured as typed (a pot comes off
   * a weight and nothing else); a reading at or under the cookware is refused
   * with the reason rather than logged as a tiny helping.
   */
  const applyAmount = (line: ReviewLine, text: string, tare: number = tares[line.key] ?? 0) => {
    const reading = tare > 0 ? plainGramsReading(text) : null;
    if (reading === null) return itemAtAmount(line.item, text, panelFor);
    const net = netWeight(Number(reading.replace(',', '.')), [tare], 'plate');
    if (!net.ok) return { ok: false as const, reason: net.reason };
    return itemAtAmount(line.item, `${net.grams} g`, panelFor);
  };

  /** Applies one line's typed amount. Returns whether the line is now settled. */
  const applyDraft = (line: ReviewLine, text: string, tare?: number): boolean => {
    const typed = text.trim();
    if (!typed) {
      setErrors(prev => ({ ...prev, [line.key]: 'Enter an amount, such as 170 g or 2 servings.' }));
      return false;
    }
    const result = applyAmount(line, typed, tare);
    if (!result.ok) {
      setErrors(prev => ({ ...prev, [line.key]: result.reason }));
      return false;
    }
    setItem(line.key, result.item);
    // With cookware picked the field keeps the reading it was typed as: the line
    // now holds the net, and reopening the field on that would take the pot off twice.
    if ((tare ?? tares[line.key] ?? 0) > 0) {
      setDrafts(prev => ({ ...prev, [line.key]: text }));
      setErrors(prev => { const { [line.key]: _gone, ...rest } = prev; return rest; });
    } else {
      clearDraft(line.key);
    }
    return true;
  };

  /**
   * Applies every amount still sitting in a field. Needed because a tap on Log
   * can land before the field has reported its end of editing, and an amount
   * that was typed must not be logged as the old one.
   */
  const settleDrafts = (): ReviewLine[] | null => {
    let current = lines;
    let ok = true;
    for (const line of lines) {
      const estimateText = estimateTyped[line.key];
      if (estimateText !== undefined && !line.removed) {
        // Applied as it was typed, so only a refused amount is left to catch.
        const typed = typedEstimateFactor(line.item, estimateText, estimateUnits[line.key] ?? (estimateAsk(line.item).wholeGrams ? 'grams' : 'percent'));
        if ('reason' in typed) {
          ok = false;
          setErrors(prev => ({ ...prev, [line.key]: typed.reason }));
        }
        continue;
      }
      const text = drafts[line.key];
      if (text === undefined || line.removed) continue;
      const typed = text.trim();
      const result = typed ? applyAmount(line, typed) : null;
      if (result && result.ok) {
        const item = result.item;
        current = current.map(l => (l.key === line.key ? { ...l, item } : l));
      } else {
        ok = false;
        const reason = result && !result.ok ? result.reason : 'Enter an amount, such as 170 g or 2 servings.';
        setErrors(prev => ({ ...prev, [line.key]: reason }));
      }
    }
    if (!ok) { haptics.error(); return null; }
    setLines(current);
    setDrafts({});
    setErrors({});
    return current;
  };

  // ==== pantry, names ====
  /**
   * "Out of it" and "Add to list" write at once, not on Log: they are a fact
   * about the pantry, not an edit to what is eaten, so Cancel doesn't take them
   * back (the pill's check is the confirmation). A single-row `markOutOfMany`
   * raises a "how did it go?" question that only Kitchen and the item sheet
   * show, and nobody has said how it went, so it is dismissed rather than left
   * to surface later. The list is named, since this isn't the grocery screen.
   */
  const markOut = (itemId: string) => {
    haptics.tap();
    markOutOfMany([itemId]);
    dismissDisposalOffer();
  };
  const addToList = (itemId: string) => {
    haptics.tap();
    addExistingMany([itemId], { listId: null });
  };

  /**
   * A food's name, changed for this log. It stages like an amount: Log writes
   * the entry under the new name and "Save changes to this meal" keeps it.
   */
  const renameLine = (line: ReviewLine) => {
    setNaming({
      title: 'Rename food',
      initial: line.item.label,
      placeholder: 'Food name',
      refusal: () => null,
      onSave: typed => setItem(line.key, { ...line.item, label: typed }),
    });
  };

  /** The saved meal's name. Written at once, since the sheet has no staged state for it. */
  const renameMeal = () => {
    setNaming({
      title: 'Rename meal',
      initial: meal.name,
      placeholder: 'Meal name',
      refusal: () => null,
      onSave: onRenameMeal,
    });
  };

  // ==== what is logged ====
  const kept = lines.filter(l => !l.removed);
  // The either/or groups among the foods that stay, and which option of each
  // is picked, as indexes into `kept` (what `resolveChoices` reads).
  const groups = choiceGroups(kept.map(l => l.item));
  const groupOfLine: Record<string, { group: ChoiceGroup; first: boolean; last: boolean }> = {};
  const pickIndexes: ChoicePicks = {};
  for (const group of groups) {
    if (picks[group.key] === NO_PICK) pickIndexes[group.key] = NO_OPTION;
    group.indexes.forEach((i, n) => {
      groupOfLine[kept[i].key] = { group, first: n === 0, last: n === group.indexes.length - 1 };
      if (picks[group.key] === kept[i].key) pickIndexes[group.key] = i;
    });
  }
  const resolved = resolveChoices(kept.map(l => l.item), pickIndexes);
  const unanswered = resolved.ok ? [] : resolved.unanswered;
  const calories = resolved.ok ? savedMealCalories(scaleSavedMeal({ ...meal, items: resolved.items }, servings).items) : null;
  const hasPending = Object.keys(drafts).length > 0;
  const changed = reviewChanged({ ...meal, items: baseline }, lines) || hasPending;

  /**
   * The first amount the person changed in this sheet that reads like a weight
   * in the wrong unit. A meal's own saved amounts aren't asked about again on
   * every log: only a line edited here, or added here, can be a slip.
   */
  const firstLargeAmount = (settled: ReviewLine[]) => {
    for (const line of settled) {
      if (line.removed) continue;
      const original = line.fromMeal ? baseline[Number(line.key.slice('item-'.length))] : undefined;
      if (original && original.quantity === line.item.quantity) continue;
      const panel = panelFor(line.item);
      const warning = panel ? largeAmountWarning(panel, line.item.quantity, line.item.label) : null;
      if (warning) return warning;
    }
    return null;
  };

  // ==== actions ====
  const handleLog = () => {
    const settled = settleDrafts();
    if (!settled) return;
    const items = reviewedItems(settled);
    if (items.length === 0) return;
    // Only the picked option of each either/or is logged. Settling an amount
    // doesn't move or drop a line, so the picks still line up.
    const answered = resolveChoices(items, pickIndexes);
    if (!answered.ok || answered.items.length === 0) { haptics.error(); return; }
    const log = () => { haptics.success(); onLog(answered.items, chosenSlot, holdFromHealth); };
    const large = firstLargeAmount(settled);
    if (large) confirmLargeAmount(large, log); else log();
  };

  const handleSaveChanges = () => {
    const settled = settleDrafts();
    if (!settled) return;
    const items = reviewedItems(settled);
    if (items.length === 0) return;
    const save = () => {
      if (onSaveChanges(items)) {
        haptics.success();
        setBaseline(items);
        setLines(reviewLinesFor({ ...meal, items }));
        // The saved lines are renumbered by position, so a pick follows its line.
        const savedKeys = settled.filter(l => !l.removed).map(l => l.key);
        setPicks(prev => Object.fromEntries(
          Object.entries(prev).flatMap(([g, k]) => (
            k === NO_PICK ? [[g, k]] : savedKeys.includes(k) ? [[g, `item-${savedKeys.indexOf(k)}`]] : []
          )),
        ));
        setJustSaved(true);
      }
    };
    const large = firstLargeAmount(settled);
    if (large) confirmLargeAmount(large, save); else save();
  };

  const handleCancel = () => {
    if (!changed) { onClose(); return; }
    confirmDiscard(onClose);
  };

  const handlePicked = (item: SavedMealItem) => {
    const key = `new-${nextKey.current++}`;
    if (pickTarget?.kind === 'replace') {
      const replacing = pickTarget.key;
      clearDraft(replacing);
      setLines(prev => replaceLine(prev, replacing, item, key));
      // A swapped option keeps its place as the pick.
      setPicks(prev => Object.fromEntries(Object.entries(prev).map(([g, k]) => [g, k === replacing ? key : k])));
    } else if (pickTarget?.kind === 'option') {
      const beside = pickTarget.key;
      const name = pickTarget.label;
      setLines(prev => addOptionLine(prev, beside, item, key, name));
      // The food the group started from is the pick until another is chosen,
      // so adding an option never leaves the log blocked on a question the
      // person has just answered by having it.
      setPicks(prev => (prev[choiceKey(name)] ? prev : { ...prev, [choiceKey(name)]: beside }));
    } else {
      setLines(prev => appendLine(prev, item, key));
    }
    setPickTarget(null);
  };

  /** A choice's name, changed on every option under it. The pick moves with it. */
  const renameGroup = (group: ChoiceGroup) => {
    setNaming({
      title: 'Rename choice',
      initial: group.label,
      placeholder: 'e.g. Broth',
      refusal: typed => (
        groups.some(g => g.key !== group.key && g.key === choiceKey(typed))
          ? 'Another choice in this meal has that name.'
          : null
      ),
      onSave: typed => {
        setLines(prev => prev.map(l => ({ ...l, item: renameChoice([l.item], group.key, typed)[0] })));
        setPicks(prev => {
          const { [group.key]: moved, ...rest } = prev;
          return moved === undefined ? prev : { ...rest, [choiceKey(typed)]: moved };
        });
      },
    });
  };

  /** "Add an option" on a food: asks for the either/or's name once, then the food. */
  const addOption = (line: ReviewLine) => {
    const existing = line.item.choice?.trim();
    if (existing) { setPickTarget({ kind: 'option', key: line.key, label: existing }); return; }
    setNaming({
      title: 'Name this choice',
      initial: '',
      placeholder: 'e.g. Broth',
      refusal: () => null,
      onSave: typed => setPickTarget({ kind: 'option', key: line.key, label: typed }),
    });
  };

  const removeLine = (key: string) => {
    haptics.tap();
    clearDraft(key);
    setLines(prev => toggleRemoved(prev, key));
  };

  return (
    <SheetModal
      name="Review saved meal"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleCancel}
    >
      <View style={styles.root}>
        <SheetHeader
          title={meal.name}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
          right={<SheetHeaderButton label="Log" onPress={handleLog} disabled={kept.length === 0 || unanswered.length > 0 || (resolved.ok && resolved.items.length === 0)} minWidth={64} />}
        />

        <ScrollView
          ref={keyboardScroll.ref}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          {/* First, so the meal this log lands in is not missed below the foods. */}
          <MealPickerRow value={chosenSlot} onChange={setChosenSlot} />

          <Text style={styles.hint}>
            Changes here apply to this log only, unless you save them to the meal.
          </Text>
          {servings !== 1 && (
            <Text style={styles.hint}>{`This logs ${describeServings(servings)} of the meal.`}</Text>
          )}

          {lines.map(line => {
            const edit = itemAmountEdit(line.item);
            const draft = drafts[line.key];
            const error = errors[line.key];
            const grouping = groupOfLine[line.key];
            const picked = !!grouping && picks[grouping.group.key] === line.key;
            const choose = () => {
              if (!grouping) return;
              haptics.tap();
              setPicks(prev => ({ ...prev, [grouping.group.key]: line.key }));
            };
            const groupHeader = grouping?.first ? (
              <View style={styles.groupHeader}>
                <View style={styles.groupTitleRow}>
                  <Text style={styles.groupLabel}>{grouping.group.label.toUpperCase()}</Text>
                  <InlineAction
                    label="Rename"
                    icon="pencil-outline"
                    variant="neutral"
                    onPress={() => { haptics.tap(); renameGroup(grouping.group); }}
                    accessibilityLabel={`Rename the choice ${grouping.group.label}`}
                  />
                </View>
                <Text style={styles.groupHint}>Pick one</Text>
              </View>
            ) : null;
            // The way to answer a choice with nothing: no broth today.
            const noneRow = grouping?.last ? (
              <TouchableOpacity
                style={styles.card}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setPicks(prev => ({ ...prev, [grouping.group.key]: NO_PICK })); }}
                accessibilityRole="radio"
                accessibilityState={{ checked: picks[grouping.group.key] === NO_PICK }}
                accessibilityLabel={`None of these for ${grouping.group.label}`}
              >
                <View style={styles.optionRow}>
                  <Ionicons
                    name={picks[grouping.group.key] === NO_PICK ? 'radio-button-on' : 'radio-button-off'}
                    size={iconSize.lg}
                    color={picks[grouping.group.key] === NO_PICK ? colors.accent : colors.controlBorder}
                  />
                  <Text style={[styles.name, styles.optionText]}>None of these</Text>
                </View>
              </TouchableOpacity>
            ) : null;
            // An option not picked folds to its name, so the one that is
            // picked is the only card with an amount to edit.
            if (grouping && !picked) {
              return (
                <React.Fragment key={line.key}>
                  {groupHeader}
                  <TouchableOpacity
                    style={styles.card}
                    activeOpacity={interaction.activeOpacity}
                    onPress={choose}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: false }}
                    accessibilityLabel={`${line.item.label}, option of ${grouping.group.label}`}
                  >
                    <View style={styles.optionRow}>
                      <Ionicons name="radio-button-off" size={iconSize.lg} color={colors.controlBorder} />
                      <View style={styles.optionText}>
                        <Text style={styles.name}>{line.item.label}</Text>
                        <Text style={styles.meta}>{line.item.quantity}</Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                  {noneRow}
                </React.Fragment>
              );
            }
            return (
              <React.Fragment key={line.key}>
              {groupHeader}
              <View style={[styles.card, line.removed && styles.cardRemoved]}>
                {grouping ? (
                  <View style={styles.optionRow} accessibilityRole="radio" accessibilityState={{ checked: true }}>
                    <Ionicons name="radio-button-on" size={iconSize.lg} color={colors.accent} />
                    <Text style={[styles.name, styles.optionText]}>{line.item.label}</Text>
                  </View>
                ) : (
                  <Text style={[styles.name, line.removed && styles.nameRemoved]}>{line.item.label}</Text>
                )}

                {line.removed ? (
                  <Text style={styles.meta}>Left out of this log</Text>
                ) : edit.kind === 'measure' ? (
                  <View>
                    <Text style={styles.fieldLabel}>AMOUNT</Text>
                    {(() => {
                      // The food's own panel decides which units are offered, so
                      // an amount it can't measure isn't one to type. A food with
                      // no panel to read units from keeps the free-text field.
                      const panel = panelFor(line.item);
                      const unitOptions = panel ? foodUnitOptionsFor(panel) : [];
                      const text = draft ?? edit.amount;
                      const parsed = unitOptions.length > 0 ? parseFoodAmount(text, unitOptions) : null;
                      // An amount the units can't reconstruct (a fraction, a
                      // weighed one-off) opens on "Something else" with its text
                      // intact, rather than a blank number.
                      const unitKey = units[line.key] ?? parsed?.unitKey ?? OTHER_UNIT_KEY;
                      const usingPills = unitOptions.length > 0 && unitKey !== OTHER_UNIT_KEY;
                      const unit = unitOptions.find(o => o.key === unitKey);
                      const clearError = () => setErrors(prev => { const { [line.key]: _gone, ...rest } = prev; return rest; });
                      const change = (typed: string) => {
                        if (usingPills) {
                          setNumbers(prev => ({ ...prev, [line.key]: typed }));
                          // Clearing the number leaves no text to read the unit
                          // from, which would drop the row to "Other" and the
                          // text keyboard mid-edit. Pin the unit it is on.
                          setUnits(prev => (prev[line.key] === unitKey ? prev : { ...prev, [line.key]: unitKey }));
                        }
                        setDrafts(prev => ({ ...prev, [line.key]: usingPills ? composeFoodAmount(typed, unit) : typed }));
                        clearError();
                      };
                      return (
                        <View style={styles.inputRow}>
                          <TextField
                            style={styles.inputInRow}
                            value={usingPills ? (numbers[line.key] ?? parsed?.number ?? '') : text}
                            onChangeText={change}
                            {...(usingPills ? amountOperators.fieldProps(line.key, () => numbers[line.key] ?? parsed?.number ?? '', change) : {})}
                            onEndEditing={e => {
                              if (drafts[line.key] === undefined) return;
                              applyDraft(line, usingPills ? composeFoodAmount(e.nativeEvent.text, unit) : e.nativeEvent.text);
                            }}
                            returnKeyType="done"
                            autoCorrect={false}
                            keyboardType={usingPills ? 'decimal-pad' : 'default'}
                            inputAccessoryViewID={usingPills ? NUMBER_PAD_ACCESSORY_ID : undefined}
                            placeholder={usingPills ? 'e.g. 1.5' : `e.g. ${panel ? amountExample(panel) : '1 cup'}`}
                            placeholderTextColor={colors.textTertiary}
                            accessibilityLabel={`Amount of ${line.item.label}`}
                            selectTextOnFocus
                          />
                          {unitOptions.length > 0 && (
                            <UnitMenuChip
                              name="SavedMealReviewSheet unit menu"
                              options={unitOptions}
                              selectedKey={unitKey}
                              chipBackground={colors.bgSecondary}
                              onSelect={key => {
                                setUnits(prev => ({ ...prev, [line.key]: key }));
                                if (key === OTHER_UNIT_KEY) return;
                                const option = unitOptions.find(o => o.key === key);
                                const typedNumber = numbers[line.key] ?? parsed?.number ?? '';
                                // Keeps the amount the same amount (57 g is 1.8
                                // servings), and keeps the typed number where the
                                // two units can't be weighed against each other.
                                const number = (panel && convertAmountNumber(panel, typedNumber, unit, option)) ?? typedNumber;
                                setNumbers(prev => ({ ...prev, [line.key]: number }));
                                const composed = composeFoodAmount(number, option);
                                if (!composed) return;
                                setDrafts(prev => ({ ...prev, [line.key]: composed }));
                                applyDraft(line, composed);
                              }}
                            />
                          )}
                        </View>
                      );
                    })()}
                    {(() => {
                      // Hidden until the field holds a plain gram weight: a pot
                      // comes off a weight and off nothing else ("2 servings").
                      const fieldText = draft ?? edit.amount;
                      const reading = plainGramsReading(fieldText);
                      if (reading === null && !(tares[line.key] > 0)) return null;
                      return (
                        <View style={styles.weighInWrap}>
                          <LinePlateWeighIn
                            scaleText={reading ?? ''}
                            onTareChange={g => {
                              setTares(prev => (prev[line.key] ?? 0) === g ? prev : { ...prev, [line.key]: g });
                              // Picking or dropping a pot re-measures the number already typed.
                              if (draft !== undefined || g > 0) applyDraft(line, fieldText, g);
                            }}
                          />
                        </View>
                      );
                    })()}
                    {!!error && <Text style={styles.error}>{error}</Text>}
                  </View>
                ) : edit.kind === 'estimate' ? (
                  <View>
                    <Text style={styles.meta}>
                      {estimateAsk(line.item).wholeGrams ? withoutMultipleLead(line.item.quantity) : line.item.quantity}
                    </Text>
                    {(() => {
                      const { counted, wholeGrams } = estimateAsk(line.item);
                      const unit: AmountUnit = estimateUnits[line.key] ?? (wholeGrams ? 'grams' : 'percent');
                      const factorNow = currentEstimateFactor(line.item);
                      const countNow = counted ? (currentEstimateCount(line.item) ?? counted.count) : null;
                      const text = estimateTyped[line.key]
                        ?? (counted
                          ? formatQuantityAmount(countNow ?? counted.count, counted.decimal)
                          : factorNow === null ? '' : amountText(factorNow, unit, wholeGrams));
                      const typed = typedEstimateFactor(line.item, text, unit);
                      const pickUnit = (next: AmountUnit) => {
                        // Keeps the amount the same amount, restated in the new unit.
                        const factor = 'factor' in typed ? typed.factor : factorNow;
                        setEstimateUnits(prev => ({ ...prev, [line.key]: next }));
                        setEstimateTyped(prev => {
                          if (factor === null) { const { [line.key]: _gone, ...rest } = prev; return rest; }
                          return { ...prev, [line.key]: amountText(factor, next, wholeGrams) };
                        });
                      };
                      return (
                        <View>
                          <Text style={styles.fieldLabel}>{counted ? 'HOW MUCH' : wholeGrams ? 'AMOUNT' : 'HOW MUCH OF IT'}</Text>
                          <View style={styles.inputRow}>
                            <TextField
                              style={styles.inputInRow}
                              value={text}
                              onChangeText={t => changeEstimate(line, t, unit)}
                              keyboardType="decimal-pad"
                              inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                              returnKeyType="done"
                              selectTextOnFocus
                              placeholder="e.g. 150"
                              placeholderTextColor={colors.textTertiary}
                              accessibilityLabel={`Amount of ${line.item.label}${counted ? '' : unit === 'grams' ? ', in grams' : ', in percent of the meal'}`}
                            />
                            {counted ? (
                              <Text style={styles.unitText}>
                                {`${estimateCountNoun(counted, countFromTyped(text, counted) ?? counted.count)}${counted.rest}`}
                              </Text>
                            ) : wholeGrams ? (
                              <View style={styles.unitTrack}>
                                <SegmentedControl options={UNIT_OPTIONS} value={unit} onChange={pickUnit} label="Unit" />
                              </View>
                            ) : (
                              <Text style={styles.unitText}>% of the meal</Text>
                            )}
                          </View>
                          {!!error && <Text style={styles.error}>{error}</Text>}
                          {/* With a weight or a count to type against, the shares
                              only repeat the field in fractions. */}
                          {!counted && !wholeGrams && (
                            <View style={[styles.choices, styles.choicesBelow]}>
                              {ESTIMATE_CHOICES.map(choice => (
                                <TouchableOpacity
                                  key={choice.label}
                                  style={styles.choice}
                                  activeOpacity={interaction.activeOpacity}
                                  onPress={() => {
                                    haptics.tap();
                                    const result = itemAtEstimateFactor(line.item, choice.value);
                                    if (result.ok) { setItem(line.key, result.item); clearDraft(line.key); }
                                  }}
                                  accessibilityRole="button"
                                  accessibilityLabel={`${choice.spoken} of ${line.item.label}`}
                                >
                                  <Text style={styles.choiceText}>{choice.label}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                      );
                    })()}
                  </View>
                ) : (
                  <View>
                    <Text style={styles.meta}>{line.item.quantity}</Text>
                    <Text style={styles.reason}>{edit.reason}</Text>
                  </View>
                )}

                <View style={styles.actions}>
                  {!line.removed && (
                    <InlineAction
                      label="Replace"
                      icon="swap-horizontal-outline"
                      variant="neutral"
                      onPress={() => { haptics.tap(); setPickTarget({ kind: 'replace', key: line.key }); }}
                    />
                  )}
                  {!line.removed && (
                    <InlineAction
                      label="Rename"
                      icon="pencil-outline"
                      variant="neutral"
                      onPress={() => { haptics.tap(); renameLine(line); }}
                      accessibilityLabel={`Rename ${line.item.label}`}
                    />
                  )}
                  {/* An option of an either/or can't be left out of one log: that is
                      what picking another option is. It is taken out of the meal. */}
                  {!grouping && (
                    <InlineAction
                      label={line.removed ? 'Put back' : line.fromMeal ? 'Leave out' : 'Remove'}
                      icon={line.removed ? 'arrow-undo-outline' : 'close-outline'}
                      variant="neutral"
                      onPress={() => removeLine(line.key)}
                    />
                  )}
                  {!line.removed && (
                    <InlineAction
                      label="Add an option"
                      icon="git-branch-outline"
                      variant="neutral"
                      onPress={() => { haptics.tap(); addOption(line); }}
                      accessibilityLabel={`Add another option beside ${line.item.label}`}
                    />
                  )}
                  {grouping && (
                    <>
                      <InlineAction
                        label="Not a choice"
                        icon="remove-outline"
                        variant="neutral"
                        onPress={() => { haptics.tap(); setLines(prev => clearLineChoice(prev, line.key)); }}
                        accessibilityLabel={`${line.item.label} is not an option of ${grouping.group.label}`}
                      />
                      <InlineAction
                        label="Remove"
                        icon="close-outline"
                        variant="neutral"
                        onPress={() => {
                          haptics.tap();
                          clearDraft(line.key);
                          setLines(prev => prev.filter(l => l.key !== line.key));
                        }}
                        accessibilityLabel={`Remove ${line.item.label} from ${grouping.group.label}`}
                      />
                    </>
                  )}
                  {(() => {
                    const itemId = line.item.itemId;
                    const stock = reviewStockState(
                      line,
                      itemId ? groceryItems.find(i => i.id === itemId) : null,
                      !!itemId && !!entryFor(listEntries, itemId, null)
                    );
                    if (!stock || !itemId) return null;
                    return (
                      <>
                        <InlineAction
                          label={stock.out ? 'Marked out' : 'Out of it'}
                          icon={stock.out ? 'checkmark' : 'remove-circle-outline'}
                          variant="neutral"
                          disabled={stock.out}
                          onPress={() => markOut(itemId)}
                          accessibilityLabel={stock.out ? `${line.item.label} is marked as not on hand` : `Out of ${line.item.label}, mark as not on hand`}
                        />
                        <InlineAction
                          label={stock.listed ? 'On your list' : 'Add to list'}
                          icon={stock.listed ? 'checkmark' : 'cart-outline'}
                          variant="neutral"
                          disabled={stock.listed}
                          onPress={() => addToList(itemId)}
                          accessibilityLabel={stock.listed ? `${line.item.label} is on your grocery list` : `Add ${line.item.label} to your grocery list`}
                        />
                      </>
                    );
                  })()}
                </View>
              </View>
              {noneRow}
              </React.Fragment>
            );
          })}

          <View style={styles.addRow}>
            <InlineAction
              label="Add a food"
              icon="add"
              onPress={() => { haptics.tap(); setPickTarget({ kind: 'add' }); }}
            />
          </View>

          <Text style={styles.sectionLabel}>THIS LOG</Text>
          <View style={styles.factsCard}>
            {resolved.ok && (
              <View style={styles.factRow}>
                <Text style={styles.factLabel}>Foods</Text>
                <Text style={styles.factValue}>{resolved.items.length}</Text>
              </View>
            )}
            {unanswered.map(g => (
              <View key={g.key} style={styles.factRow}>
                <Text style={styles.factLabel}>Still to pick</Text>
                <Text style={styles.factValue}>{g.label}</Text>
              </View>
            ))}
            {calories !== null && (
              <View style={styles.factRow}>
                <Text style={styles.factLabel}>Calories</Text>
                <Text style={styles.factValue}>{calories} cal</Text>
              </View>
            )}
          </View>
          <HoldFromHealthRow card value={holdFromHealth} onChange={setHoldFromHealth} style={styles.holdRow} />

          <Text style={styles.sectionLabel}>SAVED MEAL</Text>
          <View style={styles.mealCard}>
            <Text style={styles.mealName}>{meal.name}</Text>
            <View style={styles.mealActions}>
              <InlineAction
                label="Rename"
                icon="pencil-outline"
                variant="neutral"
                onPress={() => { haptics.tap(); renameMeal(); }}
                accessibilityLabel={`Rename ${meal.name}`}
              />
              {changed && kept.length > 0 && (
                <InlineAction
                  label="Update saved meal"
                  onPress={handleSaveChanges}
                  accessibilityLabel={`Update ${meal.name} with the foods and amounts above`}
                />
              )}
            </View>
            {changed && kept.length > 0 && (
              <HelpText style={styles.mealHint}>
                Replaces the foods and amounts in this saved meal with the ones above. Nothing is logged.
              </HelpText>
            )}
            {!changed && justSaved && (
              <View accessible accessibilityLiveRegion="polite">
                <View style={styles.savedRow}>
                  <Ionicons name="checkmark" size={iconSize.sm} color={colors.greenText} />
                  <Text style={styles.savedText}>Saved to this meal</Text>
                </View>
                <HelpText style={styles.mealHint}>Next time you log it, these foods and amounts are used.</HelpText>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Inside this sheet's Modal, not beside it: see the note on `overlays` in FoodLogEntrySheet. */}
        <LazySheet open={pickTarget !== null}>
          <FoodLogEntrySheet
            visible={pickTarget !== null}
            slot={chosenSlot}
            at={at}
            onPickFood={handlePicked}
            onClose={() => setPickTarget(null)}
          />
        </LazySheet>
        <NameSheet request={naming} onClose={() => setNaming(null)} />
        <NumberPadAccessory onOperator={amountOperators.onOperator} />
      </View>
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    body: { padding: spacing.md, paddingBottom: spacing.xl },
    hint: { color: colors.textSecondary, fontSize: font.sm, marginBottom: spacing.md },
    card: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.smd,
    },
    cardRemoved: { opacity: 0.6 },
    groupHeader: { marginTop: spacing.xs, marginBottom: spacing.sm },
    groupTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    groupLabel: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
    },
    groupHint: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
    optionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.smd },
    optionText: { flex: 1 },
    name: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    nameRemoved: { textDecorationLine: 'line-through' },
    meta: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xs },
    reason: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xs },
    fieldLabel: {
      color: colors.textSecondary,
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
      marginTop: spacing.md,
      marginBottom: spacing.sm,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
    },
    inputInRow: {
      flex: 1,
      paddingVertical: spacing.smd,
      color: colors.text,
      fontSize: font.md,
    },
    weighInWrap: { marginTop: spacing.sm },
    unitTrack: { width: 112 },
    unitText: { color: colors.textSecondary, fontSize: font.md },
    choicesBelow: { marginTop: spacing.sm },
    error: { color: colors.redText, fontSize: font.sm, marginTop: spacing.xs },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm },
    choice: {
      minWidth: 44,
      alignItems: 'center',
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.smd,
      paddingVertical: spacing.xsm,
    },
    choiceText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.smd },
    addRow: { flexDirection: 'row', marginTop: spacing.smd, marginBottom: spacing.lg },
    sectionLabel: {
      color: colors.textSecondary,
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
      marginBottom: spacing.sm,
    },
    factsCard: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginBottom: spacing.lg,
    },
    // Up against the card above, which it belongs with: that one keeps a
    // section's gap under it for when this isn't there.
    holdRow: { marginTop: -spacing.smd, marginBottom: spacing.lg },
    factRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.xs },
    factLabel: { color: colors.textSecondary, fontSize: font.md },
    factValue: { color: colors.text, fontSize: font.md },
    mealCard: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.md,
    },
    mealName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    mealActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.smd },
    mealHint: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.sm },
    savedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, marginTop: spacing.smd },
    savedText: { color: colors.greenText, fontSize: font.md, fontWeight: fontWeight.semibold },
  });
}
