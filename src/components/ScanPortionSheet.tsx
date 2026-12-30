import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SheetModal } from './SheetModal';
import { LimitImpactLines } from './LimitImpactLines';
import { useLimitImpact } from '../hooks/useLimitImpact';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, radius, spacing, type Colors } from '../theme';
import { type FoodNutrition, type MealSlot, type NutrientKey, type ProductRating } from '../types';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useAmountOperators } from '../hooks/useAmountOperators';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { amountGiven, packageChoices, servingDescription } from '../utils/scanPortion';
import {
  amountExample,
  amountHint,
  composeFoodAmount,
  convertAmountNumber,
  foodUnitOptionsFor,
  largeAmountWarning,
  recallAmount,
  scalePanelToAmount,
} from '../utils/foodLog';
import { addCustomPortion } from '../utils/foodNutrition';
import { weighableLine, type LineWeighing } from '../utils/ingredientGrams';
import { netWeight, parseWeightText } from '../utils/cookware';
import { useWeighIn } from '../hooks/useWeighIn';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { CookwareWeighIn } from './CookwareWeighIn';
import { haptics } from '../utils/haptics';
import type { PantryReviewAnswer } from '../utils/pantryReview';
import { confirmDiscard } from '../utils/confirmDiscard';
import { confirmLargeAmount } from '../utils/confirmLargeAmount';
import { PantryAnswerField } from './PantryAnswerField';
import { ProductRatingField } from './ProductRatingField';
import { PanelCheckNote } from './PanelCheckNote';
import { HoldFromHealthRow } from './HoldFromHealthRow';
import { holdOnLog } from '../utils/foodHold';
import { NutritionPanelSheet } from './NutritionPanelSheet';
import { InlineAction } from './InlineAction';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { MealPickerRow } from './MealPickerRow';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { TextField } from './TextField';
import { OTHER_UNIT_KEY, UnitMenuChip } from './UnitMenuChip';
import { BUTTON_LABEL } from '../copy/shared';
import { subDays } from 'date-fns/subDays';
import { dayKeyOf, getCurrentDayStart } from '../utils/dateUtils';
import { foodLastAmounts } from '../utils/foodLogRecents';

/** "1.5" not "1.5000000000000002", and "2" not "2.0". */
function formatServings(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/**
 * One card's plate picker. The pick lives in `useWeighIn`, which holds a single
 * selection, so each card needs its own copy of the hook; this reports the
 * picked weight up and the sheet does the subtraction. It is only mounted while
 * the card's unit is grams, so leaving grams drops the plate (the cleanup
 * reports 0) the same way `FoodLogEntrySheet` does.
 */
function CardPlateWeighIn({ scaleText, onTareChange }: { scaleText: string; onTareChange: (g: number) => void }) {
  const weighIn = useWeighIn('cookware');
  const tare = weighIn.picked.reduce((sum, c) => sum + c.weightG, 0);
  useEffect(() => {
    onTareChange(tare);
    return () => onTareChange(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tare]);
  return <CookwareWeighIn weighIn={weighIn} scaleText={scaleText} surface="card" noun="cookware" />;
}

/**
 * How much of each scanned package was eaten.
 *
 * **A barcode says what something is; it never says how much of it you ate.**
 * The scan session resolves the food and its label panel, and that is as far as
 * a code can go — this is the one question left, asked once per scanned box
 * rather than assumed to be one serving. Assuming would be a wrong calorie
 * count with nothing on screen to say so, which is the refusal the whole
 * nutrition tree is arranged around.
 *
 * **One amount field, with the food's units under it.** Every answer is a
 * number and a unit, measured against the food's own portion table by
 * `scalePanelToAmount`, which refuses an amount it cannot resolve rather than
 * approximating it. "Serving" is one of those units, opened on by default, and
 * what a serving is sits under the title (`servingDescription`). It used to be
 * a "1 serving" button of its own beside the field's "serving" unit, which was
 * two controls for one question. The whole package is still a tap, because its
 * serving count is worked out rather than known, and the tap only fills the
 * field in. `packageChoices` withholds it when the source never stated a pack
 * size, since a made-up serving count multiplied by a real per-serving figure is
 * exactly the invented number this must not produce.
 *
 * **A row nobody answered is not logged.** Scanning several boxes and logging
 * one of them is an ordinary thing to do, so an untouched card is skipped
 * silently rather than defaulted to a serving.
 *
 * Nothing is written until Log, so the swipe-down is guarded: what it would
 * lose is a set of picked amounts.
 */

/** One scanned box, resolved as far as a barcode can take it. */
export interface ScannedFood {
  key: string;
  /** What the entry gets called — the catalog row's name, plus its box. */
  label: string;
  /** The label panel, already on the box by the time this opens. */
  panel: FoodNutrition;
  /** Pack size as the source printed it, or null when it stated none. */
  packSize: string | null;
  itemId: string | null;
  productId: string | null;
}

interface Props {
  visible: boolean;
  foods: readonly ScannedFood[];
  /** Which meal these land in, defaulting to whatever the screen was showing. */
  slot: MealSlot | null;
  /** The logical day being logged, so a backdated scan lands where it is shown. */
  at: Date;
  /**
   * The planned meal these entries are logging, carried onto each one — the
   * same link `FoodLogEntrySheet` writes for the caller that has one. Omitted
   * by every caller scanning a food on its own, which is why the store's own
   * field defaults to null rather than this prop defaulting to it.
   */
  mealPlanEntryId?: string | null;
  onClose: () => void;
  /**
   * Fired right before `onClose` on a successful Log, and only then, with the
   * label of each food that was logged. A separate prop from `onClose` rather
   * than one more thing `onClose` means: a caller keeping its own "what did
   * you eat?" sheet open underneath closes that sheet (or, with "Add another"
   * on, keeps it for the next food) only on a log, never on a cancel.
   */
  onLogged?: (labels: string[]) => void;
}

export function ScanPortionSheet({ visible, foods, slot, at, mealPlanEntryId, onClose, onLogged }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const addEntry = useFoodLogStore(s => s.addEntry);
  const recentEntries = useFoodLogStore(s => s.recentEntries);
  // What each food was last logged as, read once per opening the way the add
  // sheet reads its own (90 days): the 150 g of yogurt someone has every day
  // starts at 150 g rather than one serving to retype.
  const [lastAmounts, setLastAmounts] = useState(() => foodLastAmounts([]));
  const setItemNutrition = useGroceryStore(s => s.setItemNutrition);
  const setProductNutrition = useGroceryStore(s => s.setProductNutrition);
  const answerPantryReview = useGroceryStore(s => s.answerPantryReview);
  const updateProduct = useGroceryStore(s => s.updateProduct);
  // Lifts the focused amount field clear of the keyboard instead of leaving
  // it to a plain ScrollView, which only scrolls when the person does it
  // manually — same mechanism as every other keyboard-heavy sheet (see the
  // hook's own doc comment for why this beats a KeyboardAvoidingView here).
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  const amountOperators = useAmountOperators();

  // What each card's amount currently reads as text ("0.5 serving"). Missing
  // is the untouched state.
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [chosenSlot, setChosenSlot] = useState<MealSlot | null>(slot);
  // "Hold from Apple Health", for everything this Log writes. On for every scan.
  const [holdFromHealth, setHoldFromHealth] = useState(true);
  const healthWriteEnabled = useSettingsStore(s => s.healthWriteEnabled);
  // What was said about each card's pantry stock. Missing is "No change". Only
  // applied to a card that is actually logged, the same as its amount.
  const [pantryAnswers, setPantryAnswers] = useState<Record<string, PantryReviewAnswer | null>>({});
  // Per card, whether "Running low" also lists it; missing follows the setting.
  const [pantryAddToList, setPantryAddToList] = useState<Record<string, boolean>>({});
  const [pantryAnyProduct, setPantryAnyProduct] = useState<Record<string, boolean>>({});
  // A verdict picked per card, written to its product on Log. Missing is "no
  // change", same as the pantry answer.
  const [ratings, setRatings] = useState<Record<string, ProductRating | null>>({});
  // The reason typed beside a pick. Missing is untouched, so the product's own
  // note stands; it is written only alongside a rating picked in this sheet.
  const [ratingNotes, setRatingNotes] = useState<Record<string, string>>({});
  // Which unit's pill is selected per card, and the bare number typed against
  // it — split the same way `FoodLogEntrySheet`'s amount field is, and reset
  // together with the answers below. 'other' means the free-text field, same
  // meaning as there.
  const [amountUnits, setAmountUnits] = useState<Record<string, string>>({});
  const [amountNumbers, setAmountNumbers] = useState<Record<string, string>>({});
  // A card's panel once this sheet has saved a new one: a "weigh it" answer, or
  // corrected nutrition facts. See `panelFor` below. Starts empty; `food.panel`
  // is what's shown until then.
  const [savedPanels, setSavedPanels] = useState<Record<string, FoodNutrition>>({});
  // The card whose nutrition facts are open to correct. The name outlives the
  // close, for the commit the sheet spends going away.
  const [factsKey, setFactsKey] = useState<string | null>(null);
  const [weighGrams, setWeighGrams] = useState<Record<string, string>>({});
  // Per card, the weight of the plate a grams amount was weighed on. The typed
  // number is what the scale read; `answers` always holds the food alone.
  const [plateTare, setPlateTare] = useState<Record<string, number>>({});
  const appliedTare = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!visible) return;
    setPlateTare({});
    appliedTare.current = {};
    setAnswers({});
    setAmountUnits({});
    setAmountNumbers({});
    setSavedPanels({});
    setFactsKey(null);
    setWeighGrams({});
    setPantryAnswers({});
    setPantryAddToList({});
    setPantryAnyProduct({});
    setRatings({});
    setRatingNotes({});
    setHoldFromHealth(true);
    setChosenSlot(slot);
    const today = getCurrentDayStart();
    setLastAmounts(foodLastAmounts(recentEntries(dayKeyOf(subDays(today, 90)), dayKeyOf(today))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, slot]);

  /** The panel a card actually reads from — the one saved here, if there is one. */
  const panelFor = (food: ScannedFood): FoodNutrition => savedPanels[food.key] ?? food.panel;

  /**
   * What an untouched card reads as: one serving, for a panel that has one.
   * Derived rather than seeded into `answers`, so it follows `foods` and a
   * weighed panel without a reset. A card the person has touched (even to
   * clear it) has an `answers` entry and never falls back to this.
   */
  const defaultAmountFor = (food: ScannedFood): { number: string; answer: string } | null => {
    const recalled = recalledFor(food);
    if (recalled) return { number: recalled.number, answer: recalled.amount };
    const serving = foodUnitOptionsFor(panelFor(food)).find(o => o.key === 'serving');
    return serving ? { number: '1', answer: composeFoodAmount('1', serving) } : null;
  };

  /**
   * The amount this food was last logged as, re-measured against this panel
   * (`recallAmount`), or null. Keyed on the row the scan names (its product,
   * else its item), never on the item behind a box. An amount that no longer
   * measures falls back to one serving.
   */
  const recalledFor = (food: ScannedFood) => {
    const key = food.productId ? `p:${food.productId}` : food.itemId ? `i:${food.itemId}` : null;
    if (!key) return null;
    return recallAmount(lastAmounts.get(key), { kind: 'food', panel: panelFor(food), name: food.label });
  };

  /** The unit a card is on: the one picked, else the last amount's, else serving, else the panel's first. */
  const unitKeyFor = (food: ScannedFood): string | null => {
    const options = foodUnitOptionsFor(panelFor(food));
    return amountUnits[food.key]
      ?? recalledFor(food)?.unitKey
      ?? (options.some(o => o.key === 'serving') ? 'serving' : options.length > 0 ? options[0].key : null);
  };

  /**
   * What a card's answer becomes for a typed number and unit. In grams with a
   * plate picked the number is the scale's reading and the plate comes off; a
   * reading that comes to nothing leaves the answer blank, and the weigh-in
   * row under the field says why.
   */
  const composeAnswer = (
    food: ScannedFood,
    numberText: string,
    unit: ReturnType<typeof foodUnitOptionsFor>[number] | undefined,
    tare: number = plateTare[food.key] ?? 0,
  ): string => {
    if (unit?.key === 'g' && tare > 0) {
      const typed = parseWeightText(numberText);
      if (typed === null || typed <= 0) return '';
      const net = netWeight(typed, [tare], 'cookware');
      return net.ok ? composeFoodAmount(String(net.grams), unit) : '';
    }
    return composeFoodAmount(numberText, unit);
  };

  // Picking or dropping a plate re-measures the number already typed.
  useEffect(() => {
    for (const food of foods) {
      const tare = plateTare[food.key] ?? 0;
      if ((appliedTare.current[food.key] ?? 0) === tare) continue;
      appliedTare.current[food.key] = tare;
      if (unitKeyFor(food) !== 'g') continue;
      const unit = foodUnitOptionsFor(panelFor(food)).find(o => o.key === 'g');
      setAnswers(a => ({ ...a, [food.key]: composeAnswer(food, amountNumbers[food.key] ?? '', unit, tare) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plateTare]);

  /**
   * What each answered card actually works out to. A typed amount that doesn't
   * resolve lands here as null, which is what greys its own card's figure out
   * rather than failing at Log — the person is looking at the field they typed.
   */
  const resolved = useMemo(() => {
    const out = new Map<
      string,
      { nutrition: FoodNutrition; grams: number | null; quantity: string; approximate: boolean } | null
    >();
    for (const food of foods) {
      const answer = answers[food.key] ?? defaultAmountFor(food)?.answer;
      // A field typed into and then cleared is untouched again, not a refusal.
      // Left as an answer it rendered "That amount can't be measured against
      // this label." under an empty box, which reads as the label being at
      // fault rather than the field being blank.
      if (!answer?.trim()) continue;
      const scaled = scalePanelToAmount(panelFor(food), answer, null, at, food.label);
      out.set(food.key, scaled ? { ...scaled, quantity: answer.trim() } : null);
    }
    return out;
  }, [foods, answers, at, savedPanels]);

  const loggable = foods.filter(f => resolved.get(f.key));

  // Everything Log would add, summed, for one "puts you at" line per limit:
  // the cards land together, so their effect on a limit is the batch's.
  const batchAmounts = useMemo(() => {
    const sum: Partial<Record<NutrientKey, number>> = {};
    let any = false;
    for (const food of foods) {
      const outcome = resolved.get(food.key);
      if (!outcome) continue;
      any = true;
      for (const [key, value] of Object.entries(outcome.nutrition.amounts) as [NutrientKey, number][]) {
        sum[key] = (sum[key] ?? 0) + value;
      }
    }
    return any ? sum : null;
  }, [foods, resolved]);
  const limitImpacts = useLimitImpact(batchAmounts, at);

  /**
   * Writes a card's panel to the row it came from: the box's own product if this
   * scan resolved one, otherwise the catalog item. False when it has neither.
   */
  const savePanel = (food: ScannedFood, panel: FoodNutrition): boolean => {
    if (food.productId) setProductNutrition(food.productId, panel);
    else if (food.itemId) setItemNutrition(food.itemId, panel);
    else return false;
    setSavedPanels(p => ({ ...p, [food.key]: panel }));
    return true;
  };

  const factsFood = foods.find(f => f.key === factsKey) ?? null;
  const shownFactsFood = useSheetSubject(factsFood);

  const handleSaveFacts = (panel: FoodNutrition | null) => {
    // Clearing every figure would leave nothing to measure an amount against.
    if (!factsFood || !panel) return;
    savePanel(factsFood, panel);
  };

  /**
   * Records a self-weighed portion for one card, the same move
   * `FoodLogEntrySheet`'s own weigh-it offer makes — see `weighableLine` for
   * when this is even offered. Written to the food's own row (`savePanel`), so
   * it's there the next time this food is scanned or logged.
   */
  const handleSaveWeighedPortion = (food: ScannedFood, weighing: LineWeighing) => {
    const grams = Number((weighGrams[food.key] ?? '').trim().replace(',', '.'));
    if (!Number.isFinite(grams) || grams <= 0) { haptics.error(); return; }
    const updated = addCustomPortion(panelFor(food), weighing.label, weighing.amount, grams);
    if (!updated) { haptics.error(); return; }
    if (!savePanel(food, updated)) { haptics.error(); return; }
    setWeighGrams(g => ({ ...g, [food.key]: '' }));
    haptics.success();
  };

  const handleCancel = () => {
    // Only what the person gave. Every card opens with an amount filled in, so
    // measuring what resolved asked about a scan nobody had touched.
    const dirty = chosenSlot !== slot || foods.some(food =>
      amountGiven(answers[food.key], defaultAmountFor(food)?.answer)
      || !!pantryAnswers[food.key]
      || !!ratings[food.key]
      || !!weighGrams[food.key]?.trim());
    if (!dirty) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); });
  };

  /**
   * The first card whose answer reads like a weight in the wrong unit. Only an
   * answer the person gave is asked about: a recalled amount nobody touched is
   * what they logged last time, and the whole-package tap is a deliberate
   * count the pack size produced.
   */
  const firstLargeAmount = () => {
    for (const food of loggable) {
      const answer = answers[food.key];
      if (answer === undefined) continue;
      const panel = panelFor(food);
      const whole = packageChoices(panel, food.packSize).find(c => c.key === 'package');
      const serving = foodUnitOptionsFor(panel).find(o => o.key === 'serving');
      if (whole && answer.trim() === composeFoodAmount(formatServings(whole.servings), serving)) continue;
      const warning = largeAmountWarning(panel, answer, food.label);
      if (warning) return warning;
    }
    return null;
  };

  const handleLog = () => {
    const large = firstLargeAmount();
    if (large) { confirmLargeAmount(large, logAll); return; }
    logAll();
  };

  const logAll = () => {
    const logged: string[] = [];
    for (const food of loggable) {
      const answer = resolved.get(food.key);
      if (!answer) continue;
      logged.push(food.label);
      // `addEntry` refuses a draft with no label or no figures; neither can
      // happen for a resolved card, and a silent skip is still the right
      // answer for the row rather than abandoning the rest of the batch.
      addEntry({
        label: food.label,
        quantity: answer.quantity,
        grams: answer.grams,
        nutrition: answer.nutrition,
        slot: chosenSlot,
        itemId: food.itemId,
        productId: food.productId,
        mealPlanEntryId: mealPlanEntryId ?? null,
        at,
        ...holdOnLog(holdFromHealth, healthWriteEnabled),
      });
      const pantry = pantryAnswers[food.key];
      if (pantry && food.itemId) answerPantryReview(food.itemId, pantry, { addToList: pantryAddToList[food.key], productId: food.productId, anyProduct: pantryAnyProduct[food.key] });
      const rating = ratings[food.key];
      if (rating && food.productId) {
        const note = ratingNotes[food.key];
        updateProduct(food.productId, note === undefined ? { rating } : { rating, note: note.trim() });
      }
    }
    haptics.success();
    Keyboard.dismiss();
    onLogged?.(logged);
    onClose();
  };

  return (
    <SheetModal name="How much did you have?" visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title="How much?"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
          right={
            <SheetHeaderButton
              label="Log"
              onPress={handleLog}
              disabled={loggable.length === 0}
              minWidth={64}
            />
          }
        />

        <ScrollView
          ref={keyboardScroll.ref}
          style={styles.body}
          contentContainerStyle={styles.bodyContent}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          <MealPickerRow value={chosenSlot} onChange={setChosenSlot} />

          {foods.map((food, foodIndex) => {
            const panel = panelFor(food);
            const defaultAmount = defaultAmountFor(food);
            const answer = answers[food.key] ?? defaultAmount?.answer ?? '';
            // Only the whole package is still a tap: the panel's own serving is
            // the "serving" unit below, which is the default for any panel that
            // has one, so a "1 serving" button beside it was a second control
            // for the same answer.
            const wholePackage = packageChoices(panel, food.packSize).find(c => c.key === 'package') ?? null;
            const outcome = resolved.get(food.key);
            const unitOptions = foodUnitOptionsFor(panel);
            const hasServingUnit = unitOptions.some(o => o.key === 'serving');
            const selectedUnitKey = unitKeyFor(food);
            const usingPills = unitOptions.length > 0 && selectedUnitKey !== 'other';
            const selectedUnit = unitOptions.find(o => o.key === selectedUnitKey);
            const servingSize = hasServingUnit ? servingDescription(panel) : null;
            // Offered once a typed amount resolves for nutrients but still has
            // no weight — a per-100ml panel's own volume math can do the
            // first without ever answering the second (see `weighableLine`).
            const weighable = answer.trim() && (!outcome || outcome.grams === null || (panel.basis === 'per100ml' && outcome.approximate))
              ? weighableLine(answer, null, panel, food.label)
              : null;
            // The field itself is shown as soon as the unit is known — before
            // an amount is even typed — so the option is never hidden behind
            // typing something first. Only `weighable` (which needs a typed,
            // unresolved amount) decides whether Save can actually be pressed.
            const weighUnitLabel = usingPills && panel.basis === 'per100ml' ? selectedUnit?.label ?? null : null;
            // Also while the weight is only water's estimate, so a real one can still be entered.
            const showWeighField = !!weighUnitLabel && (!outcome || outcome.grams === null || outcome.approximate);
            const amountNumber = amountNumbers[food.key] ?? (answers[food.key] === undefined ? defaultAmount?.number : undefined) ?? '';
            const changeAmount = (text: string) => {
              if (usingPills) {
                setAmountNumbers(n => ({ ...n, [food.key]: text }));
                setAnswers(a => ({ ...a, [food.key]: composeAnswer(food, text, selectedUnit) }));
              } else {
                setAnswers(a => ({ ...a, [food.key]: text }));
              }
            };
            return (
              <View key={food.key} style={styles.card}>
                <View>
                  <Text style={styles.cardTitle}>{food.label}</Text>
                  {servingSize && <Text style={styles.servingSize}>{servingSize}</Text>}
                </View>
                <PanelCheckNote
                  panel={panel}
                  foodName={food.label}
                  onEdit={food.productId || food.itemId ? () => { Keyboard.dismiss(); setFactsKey(food.key); } : undefined}
                  onSave={food.productId || food.itemId ? next => { savePanel(food, next); } : undefined}
                />
                <View style={styles.inputRow}>
                  <TextField
                    style={styles.inputInRow}
                    value={usingPills
                      ? (amountNumbers[food.key] ?? (answers[food.key] === undefined ? defaultAmount?.number : undefined) ?? '')
                      : answer}
                    onChangeText={changeAmount}
                    {...(usingPills ? amountOperators.fieldProps(food.key, () => amountNumber, changeAmount) : {})}
                    placeholder={usingPills ? 'Amount' : `e.g. ${amountExample(panel)}`}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType={usingPills ? 'decimal-pad' : 'default'}
                    // The number pad has no return key, so without this there is
                    // no way off it, same accessory `FoodLogEntrySheet` wires up.
                    inputAccessoryViewID={usingPills ? NUMBER_PAD_ACCESSORY_ID : undefined}
                    accessibilityLabel={`Amount of ${food.label}`}
                    autoFocus={foodIndex === 0}
                    selectTextOnFocus
                  />
                  {/* The unit lives in the chip rather than a row of pills:
                      nearly every amount is a serving or grams, and the rest
                      (volumes, nutrient amounts, "Something else") are one tap
                      away in its menu. It stays beside the number once one is
                      typed, which is when a "servings" vs. "g" mix-up matters. */}
                  {unitOptions.length > 0 && (
                    <UnitMenuChip
                      name="ScanPortionSheet unit menu"
                      options={unitOptions}
                      selectedKey={selectedUnitKey}
                      onSelect={key => {
                        if (key === OTHER_UNIT_KEY) {
                          // The escape hatch for a unit this food's own panel
                          // doesn't cover: swaps the number-only field back to
                          // free text, the same offer `FoodLogEntrySheet` makes.
                          setAmountUnits(u => ({ ...u, [food.key]: OTHER_UNIT_KEY }));
                          setAnswers(a => ({ ...a, [food.key]: '' }));
                          return;
                        }
                        const option = unitOptions.find(o => o.key === key);
                        // The number on screen, which may be a recalled one nobody
                        // typed. A different unit keeps the amount the same amount
                        // (57 g is 1.8 servings) where the two can be weighed
                        // against each other, and the typed number where not.
                        const shown = amountNumbers[food.key]
                          ?? (answers[food.key] === undefined ? defaultAmount?.number : undefined)
                          ?? '';
                        const typed = convertAmountNumber(panel, shown, selectedUnit, option) ?? shown;
                        // Picking "serving" with nothing typed means one serving.
                        const number = key === 'serving' && !typed.trim() ? '1' : typed;
                        setAmountUnits(u => ({ ...u, [food.key]: key }));
                        setAmountNumbers(n => ({ ...n, [food.key]: number }));
                        setAnswers(a => ({ ...a, [food.key]: composeAnswer(food, number, option) }));
                      }}
                    />
                  )}
                </View>
                {/* Weighed on a plate: the field holds what the scale read and
                    the plate comes off. Only for grams, where it means something. */}
                {usingPills && selectedUnitKey === 'g' && (
                  <CardPlateWeighIn
                    scaleText={amountNumbers[food.key] ?? ''}
                    onTareChange={g => setPlateTare(t => (t[food.key] === g ? t : { ...t, [food.key]: g }))}
                  />
                )}
                {/* What will actually resolve, said before it's typed rather
                    than only after a refusal. Only for the free-text field:
                    with a unit chosen there is nothing left to explain. */}
                {!usingPills && <Text style={styles.hint}>{amountHint(panel)}</Text>}
                {/* A shortcut that fills the field in rather than a second
                    answer beside it, so the field always shows what will be
                    logged. Only the whole package: its serving count is worked
                    out from the pack size rather than known, which is why it's
                    worth a tap where typing 3.5 is not. */}
                {wholePackage && (
                  <InlineAction
                    variant="neutral"
                    label={`Use the whole package (${formatServings(wholePackage.servings)} servings)`}
                    style={styles.packageAction}
                    onPress={() => {
                      const serving = unitOptions.find(o => o.key === 'serving');
                      const count = formatServings(wholePackage.servings);
                      setAmountUnits(u => ({ ...u, [food.key]: 'serving' }));
                      setAmountNumbers(n => ({ ...n, [food.key]: count }));
                      setAnswers(a => ({ ...a, [food.key]: composeFoodAmount(count, serving) }));
                    }}
                  />
                )}
                {/* What the answer works out to, or why it doesn't. An amount
                    the food's own portion table can't measure is refused here
                    rather than at Log, since the field is what needs changing. */}
                {resolved.has(food.key) && (
                  <Text style={[styles.outcome, !outcome && styles.outcomeRefused]}>
                    {outcome
                      ? outcome.nutrition.amounts.calorieKcal !== undefined
                        ? `${Math.round(outcome.nutrition.amounts.calorieKcal)} cal${
                            outcome.nutrition.amounts.proteinG !== undefined
                              ? `, ${Math.round(outcome.nutrition.amounts.proteinG)} g protein`
                              : ''
                          }`
                        : 'Measured'
                      : 'That amount can’t be measured against this label. See the note above.'}
                  </Text>
                )}
                {/* Said per card, once it is being logged, and only for a food
                    that is a catalog row (a pantry entry to update). */}
                {!!outcome && !!food.itemId && (
                  <PantryAnswerField
                    itemId={food.itemId}
                    value={pantryAnswers[food.key] ?? null}
                    onChange={v => setPantryAnswers(a => ({ ...a, [food.key]: v }))}
                    addToList={pantryAddToList[food.key]}
                    onAddToListChange={on => setPantryAddToList(a => ({ ...a, [food.key]: on }))}
                    productId={food.productId}
                    anyProduct={pantryAnyProduct[food.key]}
                    onAnyProductChange={any => setPantryAnyProduct(a => ({ ...a, [food.key]: any }))}
                    label={`Pantry stock of ${food.label}`}
                    style={styles.pantryField}
                  />
                )}
                {/* A box with a product row can be rated while it's in hand. */}
                {!!outcome && !!food.productId && (
                  <ProductRatingField
                    productId={food.productId}
                    value={ratings[food.key] ?? null}
                    onChange={v => setRatings(r => ({ ...r, [food.key]: v }))}
                    note={ratingNotes[food.key] ?? null}
                    onNoteChange={text => setRatingNotes(n => ({ ...n, [food.key]: text }))}
                    onNoteFocus={e => {
                      if (typeof e.nativeEvent.target === 'number') keyboardScroll.focusInput(e.nativeEvent.target);
                    }}
                    label={`Rating of ${food.label}`}
                    style={styles.pantryField}
                  />
                )}
                {/* This label states no density of its own, so the weight
                    behind a volume amount is approximated from water's —
                    right for most drinks, off for anything syrupy or
                    creamy. See `scalePanelToAmount`'s beverage fallback. */}
                {!!outcome?.approximate && (
                  <Text style={styles.approximateNote}>
                    Approximate. No manufacturer serving data.
                  </Text>
                )}
                {/* A label stating only per-100ml figures answers calories
                    for a volume amount without ever naming a weight — this
                    is the one way such a box's weight gets recorded. Shown
                    as soon as the unit is known, not gated behind typing an
                    amount first, so the option is never hidden. */}
                {showWeighField && (
                  <View style={styles.weighForm}>
                    <View style={styles.weighHeader}>
                      <Ionicons name="scale-outline" size={14} color={colors.textSecondary} />
                      <Text style={styles.weighHeaderLabel}>{`Weight (${weighUnitLabel})`}</Text>
                    </View>
                    <View style={styles.weighRow}>
                      <TextField
                        style={styles.weighInput}
                        value={weighGrams[food.key] ?? ''}
                        onChangeText={text => setWeighGrams(g => ({ ...g, [food.key]: text }))}
                        placeholder="e.g. 240"
                        placeholderTextColor={colors.textTertiary}
                        keyboardType="decimal-pad"
                        inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                        // This field can be focused while the amount field's
                        // keyboard is already up, which is the one case
                        // `automaticallyAdjustKeyboardInsets` can't cover —
                        // see `useScrollFieldIntoView`'s doc comment. Without
                        // this the row can render entirely behind the
                        // keyboard with no way to reach it.
                        onFocus={e => {
                          if (typeof e.nativeEvent.target === 'number') {
                            keyboardScroll.focusInput(e.nativeEvent.target);
                          }
                        }}
                        accessibilityLabel={`Weight in grams, ${weighUnitLabel}`}
                      />
                      <Text style={styles.weighUnit}>g</Text>
                      <InlineAction
                        label={BUTTON_LABEL.save}
                        onPress={() => weighable && handleSaveWeighedPortion(food, weighable)}
                        disabled={!weighable || !(weighGrams[food.key] ?? '').trim()}
                        haptic
                      />
                    </View>
                    <Text style={styles.weighHint}>
                      Weigh it and enter the total weight. It’s saved for this food.
                    </Text>
                  </View>
                )}
              </View>
            );
          })}

          <HoldFromHealthRow card value={holdFromHealth} onChange={setHoldFromHealth} />
          <Text style={styles.footnote}>
            Anything left blank isn’t logged.
          </Text>
          <LimitImpactLines impacts={limitImpacts} style={styles.limitImpacts} />
        </ScrollView>
      </View>
      <NumberPadAccessory onOperator={amountOperators.onOperator} />
      {/* Inside this Modal: the amounts typed here are held by this sheet. */}
      <NutritionPanelSheet
        visible={factsFood !== null}
        foodName={shownFactsFood?.label ?? ''}
        nutrition={shownFactsFood ? panelFor(shownFactsFood) : null}
        onClose={() => setFactsKey(null)}
        onSave={handleSaveFacts}
      />
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    body: { flex: 1 },
    bodyContent: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
    card: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    pantryField: { marginTop: spacing.smd },
    cardTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    servingSize: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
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
      paddingVertical: spacing.sm,
      color: colors.text,
      fontSize: font.md,
    },
    packageAction: { alignSelf: 'flex-start' },
    hint: { color: colors.textTertiary, fontSize: font.sm },
    outcome: { color: colors.textSecondary, fontSize: font.sm },
    limitImpacts: { marginTop: spacing.md },
    outcomeRefused: { color: colors.textTertiary },
    approximateNote: { color: colors.textTertiary, fontSize: font.xs },
    weighForm: {
      padding: spacing.sm,
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      gap: spacing.xs,
    },
    weighHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    weighHeaderLabel: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    weighRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    weighInput: {
      flex: 1,
      color: colors.text,
      fontSize: font.md,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    weighUnit: { color: colors.textSecondary, fontSize: font.sm },
    weighHint: { color: colors.textTertiary, fontSize: font.xs, lineHeight: 14 },
    footnote: { color: colors.textSecondary, fontSize: font.sm },
  });
}
