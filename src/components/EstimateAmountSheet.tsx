import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CardSheet, useCardSheet } from './CardSheet';
import { type FoodLogEntry, type MealSlot } from '../types';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import {
  ESTIMATE_AMOUNTS,
  COUNT_PLACES,
  MAX_ESTIMATE_MULTIPLE,
  currentEstimateCount,
  currentEstimateFactor,
  describeEstimateCount,
  estimateAmountPatch,
  estimateAmountUnchanged,
  estimateParts,
  estimatePartsPatch,
  currentPartFactors,
  estimateCount,
  wholeEstimateCount,
  estimateCountNoun,
  estimateCountQuestion,
  estimateWholeGrams,
  wholeEstimate,
  type EstimateAmountPatch,
  type EstimateCount,
} from '../utils/foodLog';
import { formatQuantityAmount } from '../utils/quantity';
import { CountStepper } from './CountStepper';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { MealPickerRow } from './MealPickerRow';
import { SheetHeaderButton } from './SheetHeaderButton';
import { TextField } from './TextField';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { BUTTON_LABEL } from '../copy/shared';

interface Props {
  visible: boolean;
  /** The estimated entry being corrected. Its label is the sheet's subject. */
  entry: FoodLogEntry | null;
  /** Writes the new amount. The host closes the sheet in the same handler. */
  onSave: (patch: EstimateAmountPatch, slot: MealSlot | null) => void;
  onClose: () => void;
  /** The confirm button's label. "Save" by default; "Log" where the amount is for a new entry. */
  saveLabel?: string;
  /**
   * Whether confirming the amount the sheet opened on does anything. Off for a
   * correction, where there is nothing to write; on when the amount is for a
   * new entry, so the same amount can be logged as it is.
   */
  allowUnchanged?: boolean;
  /**
   * The meal the new entry will be filed under. Passing it (null included, for
   * "Other") shows the "Which meal" row, opened on this value, and `onSave`
   * receives the choice. Omitted for a correction, where the entry keeps its meal.
   */
  slot?: MealSlot | null;
  /**
   * A multiple of the whole to open on in place of the amount last logged, for
   * a weight typed in the search that led here. Opens on the whole, not parts.
   */
  openAtFactor?: number | null;
}

/**
 * The closed set for an estimate with no count. `null` never matches one, which
 * is how an entry whose figures are none of them opens with nothing raised.
 */
export const ESTIMATE_AMOUNT_OPTIONS: SegmentOption<number | null>[] = ESTIMATE_AMOUNTS.map(a => ({
  value: a.value,
  label: a.label,
  accessibilityLabel: a.spoken,
}));

export type AmountMode = 'whole' | 'parts';

export const MODE_OPTIONS: SegmentOption<AmountMode>[] = [
  { value: 'whole', label: 'Whole meal', accessibilityLabel: 'Change the whole meal' },
  { value: 'parts', label: 'By part', accessibilityLabel: 'Change each part of the meal on its own' },
];

export type AmountUnit = 'grams' | 'percent';

export const UNIT_OPTIONS: SegmentOption<AmountUnit>[] = [
  { value: 'grams', label: 'g', accessibilityLabel: 'Grams' },
  { value: 'percent', label: '%', accessibilityLabel: 'Percent of the meal' },
];

/**
 * The multiple of the whole meal a typed amount means, or null when it isn't a
 * number or is outside what `estimateAmountPatch` accepts. Grams are divided by
 * the meal's own stated weight, so the unit is offered only when there is one.
 */
export function factorFromTyped(text: string, unit: AmountUnit, wholeGrams: number | null, allowZero = false): number | null {
  const n = parseFloat(text.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || (n === 0 && !allowZero)) return null;
  const factor = unit === 'grams' ? (wholeGrams ? n / wholeGrams : null) : n / 100;
  if (factor === null || factor > MAX_ESTIMATE_MULTIPLE + 1e-9) return null;
  return factor;
}

/** A multiple of the whole written in the field's unit, with no trailing dust. */
export function amountText(factor: number, unit: AmountUnit, wholeGrams: number | null): string {
  const n = unit === 'grams' && wholeGrams ? factor * wholeGrams : factor * 100;
  return String(Math.round(n * 10) / 10);
}

/** The count a typed measure means, or null when it isn't a number or is outside what the estimate can scale to. */
export function countFromTyped(text: string, counted: EstimateCount): number | null {
  const n = parseFloat(text.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > counted.count * MAX_ESTIMATE_MULTIPLE + 1e-9 ? null : n;
}

export function countRefusal(counted: EstimateCount): string {
  const max = Math.round(counted.count * MAX_ESTIMATE_MULTIPLE * 10) / 10;
  return `Enter an amount above 0, up to ${max.toLocaleString()} ${estimateCountNoun(counted, max)}.`;
}

export function amountRefusal(unit: AmountUnit, wholeGrams: number | null, allowZero = false): string {
  const max = MAX_ESTIMATE_MULTIPLE;
  const from = allowZero ? 'from 0' : 'above 0';
  return unit === 'grams' && wholeGrams
    ? `Enter an amount ${from} g, up to ${Math.round(wholeGrams * max).toLocaleString()} g.`
    : `Enter a percent ${from}, up to ${(max * 100).toLocaleString()}.`;
}

/**
 * "Change amount": how much of an estimated meal was actually eaten, less or
 * more than the model was told about.
 *
 * The one correction a described meal can take besides a rename (#2914). An
 * estimate has no panel to re-measure a new amount against, so the entry sheet
 * can't reopen on it, but "I actually ate 3 slices" needs no new figures: it
 * is the model's own figures for 2 slices, half as many again.
 * `estimateAmountPatch` is the arithmetic and says why it is the one exception
 * to "re-measured, never multiplied"; this is only the question.
 *
 * **Asked in the estimate's own unit when its words give one.** "2 slices" is
 * asked as "How many slices" on a `CountStepper` opened on the count logged
 * now, because that is the question the person is answering. Words that count
 * nothing, or count only part of the meal ("1 burger and a regular fries"), get
 * a typed amount instead (grams when the meal's own weight is stated, else a
 * percent), with the common shares as chips that fill the field. Which one is
 * `estimateCount`'s call, made on the whole as first estimated, so an entry never switches question between one change and the
 * next. Every choice is taken of that whole, so the count the model described,
 * or All, is always the way back.
 *
 * A bottom card rather than a page sheet, like the chain step sheets: one
 * question, and a scrim tap losing the choice costs one tap to make again, so
 * there is no unsaved-changes guard to need. The number pad opens for the
 * stepper's digits and the typed amount alike.
 */
export function EstimateAmountSheet({ visible, entry, onSave, onClose, saveLabel = BUTTON_LABEL.save, allowUnchanged = false, slot, openAtFactor = null }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const card = useCardSheet();
  const amountRef = useRef<TextInput>(null);

  const whole = entry ? wholeEstimate(entry) : null;
  const counted = whole ? wholeEstimateCount(whole) : null;

  /** The count asked for, when the estimate's words give one. */
  const [count, setCount] = useState(1);
  /** The chosen multiple of the whole, when they don't. */
  const [factor, setFactor] = useState<number | null>(1);
  /** What was typed in the amount field, or null while the field shows the chosen multiple. */
  const [typed, setTyped] = useState<string | null>(null);
  const [unit, setUnit] = useState<AmountUnit>('percent');
  /** What was typed for a measured count (grams, ounces), or null while the field shows `count`. */
  const [countTyped, setCountTyped] = useState<string | null>(null);

  const wholeGrams = whole ? estimateWholeGrams(whole) : null;
  /** The meal's parts, when each can be changed on its own ("By part"). */
  const parts = entry ? estimateParts(entry) : null;
  const [mode, setMode] = useState<AmountMode>('whole');
  /** The multiple of each part as it was estimated, and what was typed for it, by part. */
  const [partFactors, setPartFactors] = useState<number[]>([]);
  const [partTyped, setPartTyped] = useState<(string | null)[]>([]);
  const asksMeal = slot !== undefined;
  const [chosenSlot, setChosenSlot] = useState<MealSlot | null>(slot ?? null);

  useEffect(() => {
    if (!visible) return;
    setFactor(openAtFactor ?? (entry ? currentEstimateFactor(entry) : null));
    setTyped(null);
    setCountTyped(null);
    setChosenSlot(slot ?? null);
    setUnit(wholeGrams ? 'grams' : 'percent');
    if (counted) {
      setCount(openAtFactor !== null
        ? Math.round(counted.count * openAtFactor * 100) / 100
        : (entry && currentEstimateCount(entry)) ?? counted.count);
    }
    // A meal with detected parts opens on the parts, since each part is what
    // there is to change. An entry already changed part by part needs it
    // regardless: no one multiple of the whole says what it stands at. Only a
    // caller asking for one multiple of the whole (`openAtFactor`) opens on it.
    const now = entry && parts ? currentPartFactors(entry) : null;
    const wholeNow = entry ? currentEstimateFactor(entry) : null;
    setMode(parts && openAtFactor === null ? 'parts' : 'whole');
    setPartFactors(parts ? (openAtFactor !== null ? parts.map(() => openAtFactor) : now ?? parts.map(() => wholeNow ?? 1)) : []);
    setPartTyped(parts ? parts.map(() => null) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, entry?.id]);

  const dismiss = (after: () => void) => {
    card.close(() => {
      after();
    });
  };

  const typedFactor = typed === null ? null : factorFromTyped(typed, unit, wholeGrams);
  /** A count of things ("2 slices") is stepped; a measure ("67 g") is typed, as it is on the food log. */
  const stepped = !!counted && !counted.measure;
  const typedCount = counted && countTyped !== null ? countFromTyped(countTyped, counted) : null;
  const chosen = counted
    ? stepped ? count / counted.count : countTyped !== null ? (typedCount === null ? null : typedCount / counted.count) : count / counted.count
    : typed !== null ? typedFactor : factor;
  const fieldText = typed ?? (factor === null ? '' : amountText(factor, unit, wholeGrams));
  const pickUnit = (next: AmountUnit) => {
    // Keep the amount the person has now, restated in the new unit.
    if (chosen !== null) setFactor(chosen);
    setTyped(null);
    setUnit(next);
  };
  const pickShare = (value: number) => {
    haptics.tap();
    setFactor(value);
    setTyped(null);
  };
  const partsMode = mode === 'parts' && !!parts;
  const partUnit = (i: number): AmountUnit => (parts?.[i].grams ? 'grams' : 'percent');
  /** What part i's field shows, and the multiple it means (null when what was typed is no amount). */
  const partText = (i: number) => partTyped[i] ?? amountText(partFactors[i] ?? 1, partUnit(i), parts?.[i].grams ?? null);
  const partFactor = (i: number): number | null => partTyped[i] != null
    ? factorFromTyped(partTyped[i]!, partUnit(i), parts?.[i].grams ?? null, true)
    : partFactors[i] ?? 1;
  const partChoices = partsMode ? parts!.map((_, i) => partFactor(i)) : [];
  const allPartsZero = partChoices.length > 0 && partChoices.every(f => f === 0);
  const pickMode = (next: AmountMode) => {
    if (next === mode) return;
    if (next === 'parts' && parts) {
      // Start every part at the multiple the whole meal is at now.
      setPartFactors(parts.map(() => chosen ?? 1));
      setPartTyped(parts.map(() => null));
    } else if (partChoices.length > 0 && partChoices.every(f => f !== null && f > 0 && Math.abs(f - partChoices[0]!) < 1e-9)) {
      // Parts all at one multiple are that multiple of the whole.
      setFactor(partChoices[0]);
      setTyped(null);
    }
    setMode(next);
  };
  const patch = !entry ? null
    : partsMode ? (partChoices.every(f => f !== null) ? estimatePartsPatch(entry, partChoices as number[]) : null)
    : chosen !== null ? estimateAmountPatch(entry, chosen) : null;
  const unchanged = !patch || (!allowUnchanged && !!entry && estimateAmountUnchanged(entry, patch));

  const save = () => {
    if (!patch || unchanged) return;
    haptics.success();
    dismiss(() => { onSave(patch, chosenSlot); onClose(); });
  };

  const kcal = patch?.nutrition.amounts.calorieKcal;
  const protein = patch?.nutrition.amounts.proteinG;
  const wholeKcal = whole?.amounts.calorieKcal;
  const wholeKcalText = wholeKcal !== undefined ? `${Math.round(wholeKcal).toLocaleString()} cal` : null;
  const question = partsMode ? 'How much of each you ate' : counted ? estimateCountQuestion(counted) : 'How much you ate';

  return (
    <CardSheet
      name="EstimateAmountSheet"
      visible={visible}
      controller={card}
      onRequestClose={() => dismiss(onClose)}
      // The sheet stays mounted across opens, so a bare `autoFocus` would only
      // fire once. A stepped count has no field to focus.
      onShow={() => amountRef.current?.focus()}
    >
      <ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={() => dismiss(onClose)} minWidth={56} />
          <Text style={styles.heading} numberOfLines={2}>{entry?.label ?? ''}</Text>
          <SheetHeaderButton
            label={saveLabel}
            onPress={save}
            disabled={unchanged}
            minWidth={56}
            style={styles.headerRight}
          />
        </View>

        {asksMeal && <MealPickerRow value={chosenSlot} onChange={setChosenSlot} />}

        <Text style={styles.label}>{question}</Text>
        <View style={styles.body}>
          {!!parts && (
            <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={pickMode} label="What to change" />
          )}
          {partsMode ? (
            <View style={styles.amountBlock}>
              {parts!.map((part, i) => {
                const unit = partUnit(i);
                const text = partTyped[i];
                const bad = text != null && text.trim() !== '' && partFactor(i) === null;
                const line = patch?.nutrition.breakdown?.[i]?.amounts.calorieKcal;
                return (
                  <View key={`${i}-${part.label}`}>
                    <View style={styles.amountRow}>
                      <View style={styles.partName}>
                        <Text style={styles.countNoun}>{part.label}</Text>
                        {line !== undefined && <Text style={styles.amount}>{`${Math.round(line).toLocaleString()} cal`}</Text>}
                      </View>
                      <TextField
                        style={styles.partInput}
                        value={partText(i)}
                        onChangeText={next => setPartTyped(prev => prev.map((v, j) => (j === i ? next : v)))}
                        keyboardType="decimal-pad"
                        inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                        returnKeyType="done"
                        selectTextOnFocus
                        accessibilityLabel={`${part.label}, in ${unit === 'grams' ? 'grams' : 'percent of the part'}`}
                      />
                      <Text style={[styles.unitText, styles.partUnit]}>{unit === 'grams' ? 'g' : '%'}</Text>
                    </View>
                    {bad && <Text style={styles.error}>{amountRefusal(unit, part.grams, true)}</Text>}
                  </View>
                );
              })}
              {allPartsZero && <Text style={styles.error}>At least one part needs an amount above 0.</Text>}
            </View>
          ) : counted && stepped ? (
            <View style={styles.countRow}>
              <CountStepper
                value={count}
                onChange={next => { if (next !== null) setCount(next); }}
                min={Math.min(1, counted.count)}
                max={counted.count * MAX_ESTIMATE_MULTIPLE}
                places={COUNT_PLACES}
                format={n => formatQuantityAmount(n, counted.decimal)}
                label={question}
                describeValue={n => describeEstimateCount(counted, n ?? counted.count)}
              />
              {/* The noun agrees with the count, and whatever the count
                  is "of" follows it, so the row reads as the amount. */}
              <Text style={styles.countNoun}>
                {`${estimateCountNoun(counted, count)}${counted.rest}`}
              </Text>
            </View>
          ) : (
            <View style={styles.amountBlock}>
              <View style={styles.amountRow}>
                <TextField
                  ref={amountRef}
                  style={styles.amountInput}
                  value={counted ? (countTyped ?? formatQuantityAmount(count, counted.decimal)) : fieldText}
                  onChangeText={text => { if (counted) setCountTyped(text); else setTyped(text); }}
                  keyboardType="decimal-pad"
                  inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                  returnKeyType="done"
                  selectTextOnFocus
                  placeholder="e.g. 150"
                  placeholderTextColor={colors.textTertiary}
                  accessibilityLabel={counted ? question : `${question}, in ${unit === 'grams' ? 'grams' : 'percent of the meal'}`}
                />
                {counted ? (
                  <Text style={styles.unitText}>
                    {`${estimateCountNoun(counted, typedCount ?? count)}${counted.rest}`}
                  </Text>
                ) : wholeGrams ? (
                  <View style={styles.unitTrack}>
                    <SegmentedControl
                      options={UNIT_OPTIONS}
                      value={unit}
                      onChange={pickUnit}
                      label="Unit"
                    />
                  </View>
                ) : (
                  <Text style={styles.unitText}>% of the meal</Text>
                )}
              </View>
              {/* With a weight to type against, the shares only repeat the
                  field in fractions of a mix nobody portions that way. */}
              {!wholeGrams && !counted && <View style={styles.shareRow}>
                {ESTIMATE_AMOUNTS.map(a => {
                  const on = chosen !== null && typed === null && Math.abs(chosen - a.value) < 1e-9;
                  return (
                    <TouchableOpacity
                      key={a.label}
                      style={[styles.share, on && styles.shareOn]}
                      onPress={() => pickShare(a.value)}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityLabel={a.spoken}
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.shareText, on && styles.shareTextOn]}>{a.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>}
              {typed !== null && typedFactor === null && typed.trim() !== '' && (
                <Text style={styles.error}>{amountRefusal(unit, wholeGrams)}</Text>
              )}
              {counted && countTyped !== null && typedCount === null && countTyped.trim() !== '' && (
                <Text style={styles.error}>{countRefusal(counted)}</Text>
              )}
            </View>
          )}
          {!!patch && (
            <View style={styles.previewBlock}>
              <Text style={styles.preview}>
                {kcal !== undefined ? `${Math.round(kcal).toLocaleString()} cal` : 'No calories stated'}
                {protein !== undefined ? `, ${Math.round(protein)} g protein` : ''}
              </Text>
              {/* The parts scale with the total, so the choice can be checked
                  against what each one comes to. */}
              {!partsMode && (patch.nutrition.breakdown ?? []).map((line, index) => (
                <View key={`${index}-${line.label}`} style={styles.partRow}>
                  <Text style={[styles.amount, styles.partLabel]}>{line.label}</Text>
                  {line.amounts.calorieKcal !== undefined && (
                    <Text style={styles.amount}>{Math.round(line.amounts.calorieKcal).toLocaleString()} cal</Text>
                  )}
                </View>
              ))}
            </View>
          )}
          <Text style={styles.hint}>
            {partsMode
              ? `Each part is the estimate for that part, scaled to your choice, so nothing is re-estimated. Entering a part’s original amount puts it back.`
              : counted
              ? `The estimate was ${wholeKcalText ? `${wholeKcalText} ` : ''}for ${whole?.servingText ?? ''}. The figures change with the count, so nothing is re-estimated. ${stepped ? 'Setting it back to' : 'Entering'} ${formatQuantityAmount(counted.count, counted.decimal)}${stepped ? '' : ` ${estimateCountNoun(counted, counted.count)}`} puts them back.`
              : `The figures are the estimate for the whole meal${wholeKcalText ? ` (${wholeKcalText})` : ''}, scaled to your choice, so nothing is re-estimated. ${wholeGrams ? `Entering ${Math.round(wholeGrams * 10) / 10} g puts them back.` : 'All puts them back.'}`}
          </Text>
        </View>
      </View>
      <NumberPadAccessory />
      </ScrollView>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: {
    paddingBottom: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  heading: {
    flex: 1,
    textAlign: 'center',
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
  headerRight: { textAlign: 'right' },
  label: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  body: { paddingHorizontal: spacing.md, gap: spacing.sm },
  amountBlock: { gap: spacing.smd },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  amountInput: {
    flex: 1,
    minWidth: 96,
    color: colors.text,
    fontSize: font.lg,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.smd,
    // Height rather than lineHeight, see the TextInput note in CLAUDE.md.
    minHeight: 44,
  },
  // The track's segments are `flex: 1`, so left to size itself it claims the
  // whole row and squeezes the field to nothing. A fixed width gives it a size.
  unitTrack: { width: 112 },
  unitText: { color: colors.textSecondary, fontSize: font.md },
  shareRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm },
  share: {
    minWidth: 48,
    minHeight: 36,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareOn: { backgroundColor: colors.accent },
  shareText: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  shareTextOn: { color: colors.onAccent },
  error: { color: colors.textSecondary, fontSize: font.xs },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  countNoun: { flex: 1, color: colors.text, fontSize: font.md },
  previewBlock: { gap: spacing.xxs, marginTop: spacing.xs },
  preview: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  amount: { color: colors.textSecondary, fontSize: font.sm },
  partName: { flex: 1, gap: spacing.xxs },
  partInput: {
    width: 84,
    color: colors.text,
    fontSize: font.lg,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.smd,
    textAlign: 'right',
    minHeight: 44,
  },
  partUnit: { width: 16 },
  partRow: { flexDirection: 'row', justifyContent: 'space-between' },
  partLabel: { flex: 1, marginRight: spacing.md },
  hint: { color: colors.textSecondary, fontSize: font.xs, lineHeight: 16 },
});
