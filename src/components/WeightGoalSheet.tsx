import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { fieldLabel, sheetHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate, getCurrentDayStart, getLogicalToday } from '../utils/dateUtils';
import {
  formatWeight,
  kgToUnit,
  parseWeightInput,
  unitToKg,
  type WeightUnit,
} from '../utils/weightLog';
import {
  RATE_RANGE,
  goalDirection,
  type WeightGoal,
  type WeightGoalDirection,
} from '../utils/weightGoal';
import {
  ACTIVITY_LABEL,
  ACTIVITY_LEVELS,
  EMPTY_BODY_PROFILE,
  MACRO_PRESETS,
  CUSTOM_MACRO_ID,
  customSplit,
  type MacroSplit,
  MAX_HEIGHT_CM,
  MIN_BIRTH_YEAR,
  MIN_HEIGHT_CM,
  budgetFromMaintenance,
  calorieBudget,
  cmToFeetInches,
  feetInchesToCm,
  isProfileComplete,
  macroGrams,
  DIGESTION_SHARE,
  measuredMaintenanceKcal,
  type ActivityLevel,
  type BodyProfile,
  type BodySex,
} from '../utils/energyBudget';
import { describeLeftOut, describeLogBasis as describeLogWorking } from '../utils/adaptiveExpenditure';
import { format } from 'date-fns/format';
import { readMeasuredExpenditure } from '../utils/adaptiveExpenditureRead';
import {
  snapToBaselineStep,
  typicalActiveEnergyKcal,
  TYPICAL_ACTIVE_ENERGY_WINDOW_DAYS,
} from '../utils/activeEnergyBoost';
import { useHealthStore } from '../store/useHealthStore';
import { EditorSheet } from './EditorSheet';
import { SegmentedControl } from './SegmentedControl';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { CountStepper } from './CountStepper';
import { InlineAction } from './InlineAction';
import { TextField } from './TextField';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { HelpText } from './HelpText';
import { Toggle } from './Toggle';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';

// The feet stepper's bounds, derived from the same cm bounds the kg stepper
// uses — so the two units can't drift into disagreeing about the range.
const MIN_HEIGHT_FEET = cmToFeetInches(MIN_HEIGHT_CM).feet;
const MAX_HEIGHT_FEET = cmToFeetInches(MAX_HEIGHT_CM).feet;

// Where + lands the first time a stepper is turned on from empty, for the
// two fields whose `min` is an absurdity floor rather than a plausible
// value — 50cm and 1900 are there to catch nonsense, not to be landed on.
// The midpoint of the field's own valid range is a starting point that
// doesn't presume anything about who's using it, just splits the bound the
// app already draws. Height's cm and feet starts are the same point in two
// units, so switching `weightUnit` can't make the field seem to jump.
const HEIGHT_START_CM = Math.round((MIN_HEIGHT_CM + MAX_HEIGHT_CM) / 2);
const HEIGHT_START_FEET = cmToFeetInches(HEIGHT_START_CM).feet;

/**
 * Setting a weight goal, and the calorie figure it implies.
 *
 * **The goal itself is entirely typed in** — no suggested target, no
 * recommended rate, nothing filled in from a body. The calorie figure is
 * arithmetic over the fields above it, printed with its own working shown.
 * `energyBudget.ts` gives the long version of why that matters.
 *
 * **The plain calorie figure is the one asked-for exception to "stays a
 * suggestion until applied."** Saving this sheet writes it straight to
 * `nutritionTargets.calorieKcal`, and `useSettingsStore.syncWeightGoalCalorieTarget`
 * keeps it in step afterward too, on a body-profile edit or a fresh weigh-in,
 * so the food log target doesn't quietly go stale the moment the goal isn't
 * being looked at. See `autoCalorieTargetKcal` in `weightGoal.ts` for the
 * reasoning and the scope of the exception — it stops at the plain figure:
 * macros stay opt-in via the button below, same as before.
 *

 * **An `EditorSheet` (full screen) rather than a page sheet**, so the staged
 * form has no swipe-down to lose it — the same answer `LogWeightSheet` takes,
 * and the reason there is no `handleCancel` confirm here.
 *
 * **The starting weight is captured once, when the goal is saved.** Progress is
 * measured from it, so re-reading it later would move the line somebody is
 * measuring against and quietly rewrite their history. Editing an existing goal
 * keeps the original start rather than restamping it, which is why `start` is
 * seeded from the stored goal where there is one.
 */

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The most recent weigh-in, for seeding the starting weight of a new goal. */
  currentKg: number | null;
  /**
   * Opens the weigh-in sheet, for the dead end below. Omit where there's
   * nowhere else to send someone (there isn't one on every screen that opens
   * this sheet) and the plain explanation is all there is to show.
   */
  onLogWeight?: () => void;
}

export function WeightGoalSheet({ visible, onClose, currentKg, onLogWeight }: Props) {
  // ==== stores and form state ====
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const unit = useSettingsStore(s => s.weightUnit);
  const storedGoal = useSettingsStore(useShallow(s => s.weightGoal));
  const storedProfile = useSettingsStore(useShallow(s => s.bodyProfile));
  const storedTargets = useSettingsStore(useShallow(s => s.nutritionTargets));
  const setWeightGoal = useSettingsStore(s => s.setWeightGoal);
  const setBodyProfile = useSettingsStore(s => s.setBodyProfile);
  const setNutritionTarget = useSettingsStore(s => s.setNutritionTarget);

  const currentYear = getLogicalToday().getFullYear();
  // Same reasoning as HEIGHT_START_CM above: the midpoint of the stepper's
  // own range, not a guess about how old anyone actually is. Computed here
  // rather than as a module constant because it moves with the day.
  const birthYearStart = Math.round((MIN_BIRTH_YEAR + currentYear) / 2);

  const [direction, setDirection] = useState<WeightGoalDirection>('lose');
  const [targetText, setTargetText] = useState('');
  // In the *display* unit. Converted on save, so switching kg/lb while the
  // sheet is shut can't leave a half-converted number in the field.
  const [rate, setRate] = useState<number | null>(RATE_RANGE[unit].default);
  // Canonical when weighing in kg; the ft/in pair when weighing in lb. Only
  // one of the two is live at a time (`unit`), the other stays at its seed.
  const [heightCmVal, setHeightCmVal] = useState<number | null>(null);
  const [heightFeet, setHeightFeet] = useState<number | null>(null);
  const [heightInches, setHeightInches] = useState(0);
  const [birthYear, setBirthYear] = useState<number | null>(null);
  const [sex, setSex] = useState<BodySex | null>(null);
  const [activity, setActivity] = useState<ActivityLevel>('sedentary');
  /**
   * Which way the maintenance figure is worked out: the multiplier over the
   * activity level above, or Apple Health's own measurement of a recent
   * typical day.
   *
   * **Defaults to the multiplier even when a measurement exists**, for the same
   * reason `macroPresetId` preselects nothing: the app is offering ways to
   * arrive at a number rather than ranking them, and `measuredMaintenanceKcal`
   * says at length why none is simply right. Opening on the measured figure
   * would be the app deciding that somebody's watch knows them better than
   * they do. Picking a measured one is the opt-in, and it is stored on the goal
   * (the target follows it), so a reopened sheet opens on what was saved.
   */
  const [basis, setBasis] = useState<'activity' | 'health' | 'log'>('activity');
  // The weight a Maintain goal holds, as typed (display unit). Null until
  // edited, when the field shows `defaultHoldKg`.
  const [holdText, setHoldText] = useState<string | null>(null);
  const measuredBasis = basis === 'health';
  /**
   * Whether the Apple Health figure adds the energy spent digesting food. On by
   * default, since that is how it has always read; off gives the measured burn
   * alone. Stored on the goal (as `false` only) when that basis is saved, and
   * otherwise reset on each open.
   */
  const [countDigestion, setCountDigestion] = useState(true);
  /**
   * A typical recent day's active energy, or null once looked up and not
   * answerable. Read while the sheet is open and kept nowhere, exactly as
   * `NutritionTargetsSheet` reads the same figure for the same reason.
   */
  const [typicalActiveKcal, setTypicalActiveKcal] = useState<number | null>(null);
  const healthReadEnabled = useSettingsStore(s => s.healthReadEnabled);
  const activeEnergyBoost = useSettingsStore(useShallow(s => s.activeEnergyBoost));
  const setActiveEnergyBoost = useSettingsStore(s => s.setActiveEnergyBoost);
  const [raiseBusyDays, setRaiseBusyDays] = useState(false);
  // Nothing preselected, and not persisted: a split is a one-off choice made
  // when applying targets, not a setting. See MACRO_PRESETS on why the app has
  // no opinion about which one.
  const [macroPresetId, setMacroPresetId] = useState<string | null>(null);
  // The two shares behind the Custom option; fat is the remainder. Seeded from
  // the preset that was lit when Custom is picked, so it is adjusted from
  // somewhere rather than started blank.
  const [customProteinPct, setCustomProteinPct] = useState(30);
  const [customCarbsPct, setCustomCarbsPct] = useState(40);

  // ==== seeding and the Health read ====

  // What a recent typical day of this person's actually recorded, fetched while
  // the sheet is open and stored nowhere. Cleared rather than kept when the
  // read cannot be made, so a revoked Health permission takes the measured
  // option away with it instead of leaving the last figure on screen.
  useEffect(() => {
    if (!visible || !healthReadEnabled) {
      setTypicalActiveKcal(null);
      return;
    }
    let live = true;
    void useHealthStore
      .getState()
      .readRecentActiveEnergy(TYPICAL_ACTIVE_ENERGY_WINDOW_DAYS)
      .then(days => {
        if (live) setTypicalActiveKcal(days === null ? null : typicalActiveEnergyKcal(days));
      });
    return () => { live = false; };
  }, [visible, healthReadEnabled]);

  // Seeded on each open rather than on mount: the sheet stays mounted across
  // visibility toggles, and a form still holding last time's numbers would
  // silently save them over a goal edited elsewhere.
  useEffect(() => {
    if (!visible) return;
    const profile = storedProfile ?? EMPTY_BODY_PROFILE;
    if (profile.heightCm === null) {
      setHeightCmVal(null);
      setHeightFeet(null);
      setHeightInches(0);
    } else if (unit === 'kg') {
      setHeightCmVal(Math.round(profile.heightCm));
    } else {
      const { feet, inches } = cmToFeetInches(profile.heightCm);
      setHeightFeet(feet);
      setHeightInches(inches);
    }
    setBirthYear(profile.birthYear);
    setSex(profile.sex);
    setActivity(profile.activity);
    setMacroPresetId(null);
    // Opens on the basis stored on the goal, because the automatic target
    // follows it: the activity level unless a measured one was saved. Without
    // a goal there is nothing saved, so it opens on the activity level.
    setBasis(storedGoal?.maintenanceBasis === 'log' || storedGoal?.maintenanceBasis === 'health'
      ? storedGoal.maintenanceBasis
      : 'activity');
    setCountDigestion(storedGoal?.countDigestion !== false);
    setHoldText(null);
    setRaiseBusyDays(activeEnergyBoost !== null);

    if (storedGoal) {
      setDirection(goalDirection(storedGoal));
      setTargetText(kgToUnit(storedGoal.targetKg, unit).toFixed(1));
      setRate(round(kgToUnit(storedGoal.rateKgPerWeek, unit), RATE_RANGE[unit].step));
    } else {
      setDirection('lose');
      setTargetText('');
      setRate(RATE_RANGE[unit].default);
    }
    // Deliberately keyed on `visible` alone: this is a seed, and re-running it
    // when the stored values change under an open sheet would throw away what
    // is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // ==== the goal and the calorie figure it implies ====

  const maintaining = direction === 'maintain';

  /**
   * The weight progress is measured from.
   *
   * An existing goal keeps the weight it was set at, so editing the rate does
   * not rewrite the history somebody is being measured against. **Maintain is
   * the exception and has to be**: a maintain goal is "hold where I am now",
   * and the direction is derived from the target against the start
   * (`goalDirection`), so anchoring it to a start from eight weeks and four
   * kilograms ago would both aim at the wrong number and read back as a losing
   * goal. Switching to Maintain therefore begins a new phase from today's
   * weight, which is also the only reading of the word that means anything.
   *
   * **A Maintain goal that is already saved keeps its own weight**, though.
   * Re-anchoring on every open made a later save (to change anything else)
   * quietly move what was being held to whatever the latest weigh-in was.
   * The weight is a field, seeded with the held weight (or the latest
   * weigh-in when there is no Maintain goal yet), so moving it is typing.
   */
  const storedHold = storedGoal !== null && goalDirection(storedGoal) === 'maintain'
    ? storedGoal.startKg
    : null;
  const defaultHoldKg = storedHold ?? currentKg ?? storedGoal?.startKg ?? null;
  const typedHoldKg = holdText === null ? defaultHoldKg : parseWeightInput(holdText, unit);
  // Typing back the weight already held (to the precision shown) is no change,
  // so unit rounding can't restart the goal's day.
  const holdKg = typedHoldKg !== null && storedHold !== null
    && formatWeight(typedHoldKg, unit) === formatWeight(storedHold, unit)
    ? storedHold
    : typedHoldKg;
  const keepsStoredHold = maintaining && storedHold !== null && holdKg === storedHold;
  const startKg = maintaining
    ? holdKg
    : (storedGoal?.startKg ?? currentKg);
  const targetKg = maintaining ? startKg : parseWeightInput(targetText, unit);
  // Non-null whenever there is any weight to anchor to, even while the Maintain
  // field is blank, so the form doesn't swap to the "record a weight" notice.
  const baseKg = startKg ?? defaultHoldKg;
  const rateKg = rate === null ? null : unitToKg(rate, unit);
  // A start that isn't the stored one is a new phase, so the pace line restarts
  // from today rather than from whenever the previous goal began.
  const restarting = storedGoal === null || startKg !== storedGoal.startKg;

  const profile: BodyProfile = {
    heightCm:
      unit === 'kg' ? heightCmVal : heightFeet === null ? null : feetInchesToCm(heightFeet, heightInches),
    birthYear,
    sex,
    activity,
  };

  const canSave =
    startKg !== null &&
    targetKg !== null &&
    (maintaining || (rateKg !== null && rateKg > 0)) &&
    // A target on the wrong side of the start is a direction that disagrees
    // with itself. Refusing to save says so before the goal exists, which
    // beats saving one whose own `goalDirection` contradicts what was picked.
    (maintaining || (direction === 'lose' ? targetKg < startKg : targetKg > startKg));

  // The budget is worked out against the weight *now* rather than the goal's
  // start: what to eat today depends on today's body, and a figure anchored to
  // a weight from eight weeks ago gets steadily wronger as the goal succeeds.
  const budgetWeightKg = currentKg ?? startKg;
  const signedRateKg =
    maintaining || rateKg === null ? 0 : direction === 'lose' ? -rateKg : rateKg;
  const multiplierBudget =
    budgetWeightKg === null
      ? null
      : calorieBudget(profile, budgetWeightKg, signedRateKg, getLogicalToday());
  const measuredBudget =
    budgetWeightKg === null
      ? null
      : budgetFromMaintenance(
        measuredMaintenanceKcal(
          profile, budgetWeightKg, getLogicalToday(), typicalActiveKcal, countDigestion,
        ),
        sex,
        signedRateKg,
      );
  // Offered only when there is a real measurement behind it. A control with one
  // working option is a control that lies about having a choice, so the picker
  // below renders only while this holds.
  const canUseMeasured = measuredBudget !== null;
  // What the food log and the scale say (adaptiveExpenditure.ts), worked out
  // only once "Your log" is picked, since picking it is the opt-in. Reads the
  // weight series the Weight screen already holds; nothing is fetched or kept.
  const weightSeries = useHealthStore(s => s.weightSeries);
  const logResult = useMemo(
    () => (visible && basis === 'log' ? readMeasuredExpenditure(weightSeries ?? []) : null),
    [visible, basis, weightSeries],
  );
  const logBudget = logResult?.kind === 'measured'
    ? budgetFromMaintenance(logResult.kcal, sex, signedRateKg)
    : null;
  // Until the log has a figure the activity level stands, which is also what
  // the automatic target does (autoCalorieTargetKcal), so the two agree.
  const budget = measuredBasis && measuredBudget !== null
    ? measuredBudget
    : basis === 'log' && logBudget !== null
      ? logBudget
      : multiplierBudget;
  // Whether the activity level is what the figure on screen is built from.
  const usesMultiplier = budget === multiplierBudget;

  // The "busy days" switch is the Daily targets setting, shown here because the
  // figure above already includes a typical day. It starts the baseline at that
  // typical day, so it can only be offered once there is one to start from (or
  // while the setting is already on, so it can be turned off).
  const showBoostToggle = typicalActiveKcal !== null || activeEnergyBoost !== null;
  const boostBaselineKcal = activeEnergyBoost !== null
    ? activeEnergyBoost.baselineKcal
    : typicalActiveKcal !== null ? snapToBaselineStep(typicalActiveKcal) : null;

  // ==== saving, clearing, applying targets ====

  // The header's Save and the Daily calories button are the same write: the
  // goal (with the basis on screen) and the target together. The button used to
  // write only the target, so "Your log" looked chosen but wasn't stored, and
  // the next weigh-in put the activity-level figure back.
  const commit = (): boolean => {
    if (!canSave || startKg === null || targetKg === null) return false;
    haptics.success();
    setBodyProfile(profile);
    setWeightGoal({
      startKg,
      // An existing goal keeps the day it was set on, so editing the rate
      // doesn't restart the pace line somebody is already measured against.
      // A goal re-anchored to a new starting weight is a new phase and does.
      startDayKey: restarting || !storedGoal
        ? dayKeyOf(getCurrentDayStart())
        : storedGoal.startDayKey,
      targetKg,
      rateKgPerWeek: maintaining ? 0 : (rateKg ?? 0),
      ...(basis === 'log' || basis === 'health' ? { maintenanceBasis: basis } : {}),
      ...(basis === 'health' && !countDigestion ? { countDigestion: false as const } : {}),
    });
    // Keeps the food log's calorie target in step with the goal automatically
    // — see autoCalorieTargetKcal's doc comment. Whichever basis is on screen
    // right now is the one that gets written; a later weigh-in or profile edit
    // re-syncs on the multiplier basis, or on the log basis when that is the
    // one saved on the goal, via useSettingsStore.syncWeightGoalCalorieTarget.
    if (budget !== null) setNutritionTarget('calorieKcal', budget.proposedKcal);
    // An existing baseline is left alone; only a switch that changed writes.
    if (raiseBusyDays && activeEnergyBoost === null && boostBaselineKcal !== null) {
      setActiveEnergyBoost({ baselineKcal: boostBaselineKcal });
    } else if (!raiseBusyDays && activeEnergyBoost !== null) {
      setActiveEnergyBoost(null);
    }
    return true;
  };

  const save = () => {
    if (commit()) onClose();
  };

  const clear = () => {
    Alert.alert('Remove this goal?', 'Your weigh-ins stay in Apple Health.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          haptics.warning();
          setWeightGoal(null);
          onClose();
        },
      },
    ]);
  };

  const macroSplit: MacroSplit | null = macroPresetId === CUSTOM_MACRO_ID
    ? customSplit(customProteinPct, customCarbsPct)
    : MACRO_PRESETS.find(p => p.id === macroPresetId)?.split ?? null;
  const macros = budget === null || macroSplit === null
    ? null
    : macroGrams(budget.proposedKcal, macroSplit);

  const pickMacroSplit = (next: string | null) => {
    if (next === CUSTOM_MACRO_ID && macroSplit !== null) {
      setCustomProteinPct(macroSplit.proteinPct);
      setCustomCarbsPct(macroSplit.carbsPct);
    }
    setMacroPresetId(next);
  };

  // Writes the calorie target alongside the three macros, because a macro
  // target that doesn't add up to the calorie figure it was split out of is
  // three numbers with nothing holding them together.
  const applyMacroTargets = () => {
    if (!budget || !macros) return;
    haptics.success();
    setBodyProfile(profile);
    setNutritionTarget('calorieKcal', budget.proposedKcal);
    setNutritionTarget('proteinG', macros.proteinG);
    setNutritionTarget('carbsG', macros.carbsG);
    setNutritionTarget('fatG', macros.fatG);
  };

  // ==== render ====
  // THE GOAL, FOR THE CALORIE ESTIMATE (the body fields), DAILY CALORIES (the
  // current target beside the one this goal works out to, then the sum) and
  // MACROS, in that order, each a card under a sectionTitle.

  const existingCalorieTarget = storedTargets.calorieKcal;
  const alreadyApplied = budget !== null && existingCalorieTarget === budget.proposedKcal;
  // The target can match while the basis on screen isn't the saved one (Your
  // log picked, goal still saved on the activity level), and that still needs
  // saving, so a matching target alone doesn't retire the button.
  const savedBasis = storedGoal?.maintenanceBasis === 'log' || storedGoal?.maintenanceBasis === 'health'
    ? storedGoal.maintenanceBasis
    : 'activity';
  const basisUnsaved = storedGoal === null
    || savedBasis !== basis
    || (basis === 'health' && (storedGoal.countDigestion !== false) !== countDigestion)
    || raiseBusyDays !== (activeEnergyBoost !== null);
  const showApplyButton = budget !== null && canSave && (!alreadyApplied || basisUnsaved);
  const applyLabel = budget === null
    ? ''
    : basis === 'log' && logBudget !== null
      ? `Use my log, set target to ${budget.proposedKcal.toLocaleString()}`
      : measuredBasis && measuredBudget !== null
        ? `Use Apple Health, set target to ${budget.proposedKcal.toLocaleString()}`
        : `Set target to ${budget.proposedKcal.toLocaleString()}`;
  const rateRange = RATE_RANGE[unit];

  return (
    <EditorSheet
      visible={visible}
      onRequestClose={onClose}
      rootStyle={styles.root}
      headerStyle={styles.header}
      scrollStyle={styles.scroll}
      scrollContentStyle={styles.scrollContent}
      header={
        <SheetHeader
          bare
          title="Weight goal"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={onClose} minWidth={64} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.save} onPress={save} disabled={!canSave} minWidth={64} />}
        />
      }
    >
      {baseKg === null ? (
        <>
          <Text style={styles.footnote}>
            Record a weight first. A goal is measured from your
            starting weight.
          </Text>
          {onLogWeight && (
            <InlineAction
              style={styles.cardEnd}
              icon="add-circle-outline"
              label="Record a weight"
              onPress={() => { haptics.tap(); onClose(); onLogWeight(); }}
            />
          )}
        </>
      ) : (
        <>
          <Text style={styles.sectionTitle}>The goal</Text>
          <View style={styles.card}>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Aim to</Text>
              <SegmentedControl
                options={[
                  { value: 'lose' as WeightGoalDirection, label: 'Lose' },
                  { value: 'maintain' as WeightGoalDirection, label: 'Maintain' },
                  { value: 'gain' as WeightGoalDirection, label: 'Gain' },
                ]}
                value={direction}
                onChange={next => setDirection(next)}
                label="Aim to"
              />
            </View>

            {!maintaining && (
              <>
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Target weight</Text>
                  <View style={styles.inputRow}>
                    <TextField
                      style={styles.input}
                      value={targetText}
                      onChangeText={setTargetText}
                      keyboardType="decimal-pad"
                      inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                      placeholder={`e.g. ${suggestPlaceholder(baseKg, direction, unit)}`}
                      placeholderTextColor={colors.textTertiary}
                      accessibilityLabel={`Target weight in ${unit === 'kg' ? 'kilograms' : 'pounds'}`}
                      selectTextOnFocus
                    />
                    <Text style={styles.unit}>{unit}</Text>
                  </View>
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Rate</Text>
                  <View style={styles.stepperRow}>
                    <Text style={styles.stepperCaption}>{unit} per week</Text>
                    <CountStepper
                      value={rate}
                      onChange={setRate}
                      min={rateRange.min}
                      max={rateRange.max}
                      step={rateRange.step}
                      format={n => n.toFixed(unit === 'kg' ? 1 : 2)}
                      label="Rate"
                      describeValue={n =>
                        n === null ? 'not set' : `${n} ${unit} per week`}
                    />
                  </View>
                </View>
              </>
            )}

            {maintaining && (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Weight to maintain</Text>
                <View style={styles.inputRow}>
                  <TextField
                    style={styles.input}
                    value={holdText ?? (defaultHoldKg === null ? '' : kgToUnit(defaultHoldKg, unit).toFixed(1))}
                    onChangeText={setHoldText}
                    keyboardType="decimal-pad"
                    inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                    placeholder={`e.g. ${kgToUnit(baseKg, unit).toFixed(0)}`}
                    placeholderTextColor={colors.textTertiary}
                    accessibilityLabel={`Weight to maintain in ${unit === 'kg' ? 'kilograms' : 'pounds'}`}
                    selectTextOnFocus
                  />
                  <Text style={styles.unit}>{unit}</Text>
                </View>
              </View>
            )}
            <Text style={styles.help}>
              {maintaining
                ? keepsStoredHold && storedGoal
                  ? `Holding since ${format(dayKeyToDate(storedGoal.startDayKey), 'MMM d')}.`
                  : 'Holding starts today at this weight.'
                : `Measured from ${formatWeight(baseKg, unit)}${restarting ? ', your latest weigh-in.' : ', where this goal started.'}`}
            </Text>
            {maintaining && currentKg !== null && formatWeight(currentKg, unit) !== formatWeight(holdKg ?? currentKg, unit) && (
              <View style={styles.field}>
                <InlineAction
                  style={styles.cardEnd}
                  variant="neutral"
                  surface="card"
                  icon="locate-outline"
                  label={`Use latest weigh-in, ${formatWeight(currentKg, unit)}`}
                  onPress={() => { haptics.tap(); setHoldText(kgToUnit(currentKg, unit).toFixed(1)); }}
                />
              </View>
            )}
          </View>

          {!canSave && !maintaining && targetKg !== null && (
            <Text style={styles.warning}>
              A target to {direction} has to be {direction === 'lose' ? 'below' : 'above'}{' '}
              {formatWeight(baseKg, unit)}.
            </Text>
          )}

          <Text style={styles.sectionTitle}>For the calorie estimate</Text>
          <View style={styles.card}>
            <HelpText style={styles.help}>
              Used only to calculate the figure below. They are never sent anywhere or
              written to Apple Health.
            </HelpText>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Height</Text>
              {unit === 'kg' ? (
                <CountStepper
                  value={heightCmVal}
                  onChange={setHeightCmVal}
                  min={MIN_HEIGHT_CM}
                  max={MAX_HEIGHT_CM}
                  allowNull
                  start={HEIGHT_START_CM}
                  format={n => `${n} cm`}
                  label="Height"
                />
              ) : (
                <View style={styles.inputRow}>
                  <CountStepper
                    value={heightFeet}
                    onChange={next => {
                      setHeightFeet(next);
                      if (next === null) setHeightInches(0);
                    }}
                    min={MIN_HEIGHT_FEET}
                    max={MAX_HEIGHT_FEET}
                    allowNull
                    start={HEIGHT_START_FEET}
                    format={n => `${n}′`}
                    label="Height, feet"
                  />
                  <CountStepper
                    value={heightInches}
                    onChange={next => setHeightInches(next ?? 0)}
                    min={0}
                    max={11}
                    format={n => `${n}″`}
                    label="Height, inches"
                  />
                </View>
              )}
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Year of birth</Text>
              <CountStepper
                value={birthYear}
                onChange={setBirthYear}
                min={MIN_BIRTH_YEAR}
                max={currentYear}
                allowNull
                start={birthYearStart}
                label="Year of birth"
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Sex</Text>
              {/* The value is deliberately nullable and starts null, so neither
                  segment is raised until one is picked. Defaulting the control
                  to Female would show a choice nobody made — and would then
                  disagree with the estimate below, which correctly reports the
                  field as missing. Nothing here fills a field in. */}
              <SegmentedControl
                options={[
                  { value: 'female' as BodySex | null, label: 'Female' },
                  { value: 'male' as BodySex | null, label: 'Male' },
                ]}
                value={sex}
                onChange={next => setSex(next)}
                onDeselect={() => { haptics.tap(); setSex(null); }}
                label="Sex"
              />
              <HelpText style={styles.help}>
                Picks which of the calorie equation’s two forms to
                use. It isn’t used for anything else.
              </HelpText>
            </View>

          </View>

          <Text style={styles.sectionTitle}>Daily calories</Text>
          <View style={styles.card}>
            {budget === null ? (
              <Text style={styles.help}>
                {isProfileComplete(profile)
                  ? 'Record a weight to work this out.'
                  : 'Fill in height, year of birth and sex above to see a figure here.'}
              </Text>
            ) : (
              <>
                {/* The two figures people mix up: the target the food log is
                    using right now, and the one this goal works out to. The
                    estimate used to be the only large number here, so it read
                    as the current target when it was only what saving would
                    set. */}
                {alreadyApplied ? (
                  <View
                    style={[styles.tile, styles.tileNew, styles.tileWide]}
                    accessible
                    accessibilityLabel={`Your calorie target, ${budget.proposedKcal.toLocaleString()} calories a day. Matches your goal.`}
                  >
                    <Text style={[styles.tileKey, styles.tileKeyNew]}>Your calorie target</Text>
                    <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
                      {budget.proposedKcal.toLocaleString()}
                      <Text style={styles.tileUnitInline}> cal a day</Text>
                    </Text>
                  </View>
                ) : (
                  <View style={styles.tiles}>
                    <View
                      style={[styles.tile, styles.tileOld]}
                      accessible
                      accessibilityLabel={
                        existingCalorieTarget === undefined
                          ? 'Your target now, not set'
                          : `Your target now, ${existingCalorieTarget.toLocaleString()} calories a day`
                      }
                    >
                      <Text style={styles.tileKey}>Your target now</Text>
                      <Text
                        style={[styles.tileValue, styles.tileValueOld]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        {existingCalorieTarget === undefined ? 'Not set' : existingCalorieTarget.toLocaleString()}
                      </Text>
                      <Text style={styles.tileUnit}>
                        {existingCalorieTarget === undefined ? ' ' : 'cal a day'}
                      </Text>
                    </View>
                    <Ionicons name="arrow-forward" size={iconSize.md} color={colors.textTertiary} />
                    <View
                      style={[styles.tile, styles.tileNew]}
                      accessible
                      accessibilityLabel={`After saving, ${budget.proposedKcal.toLocaleString()} calories a day`}
                    >
                      <Text style={[styles.tileKey, styles.tileKeyNew]}>After saving</Text>
                      <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
                        {budget.proposedKcal.toLocaleString()}
                      </Text>
                      <Text style={styles.tileUnit}>cal a day</Text>
                    </View>
                  </View>
                )}
                {/* Directly under the figures it applies, and a solid button: it
                    sat below four paragraphs as a tinted pill and read as part
                    of them. It saves the goal with the basis on screen, so the
                    label says so when that basis is the log. */}
                {showApplyButton ? (
                  <>
                    <HoverTouchable
                      style={styles.applyButton}
                      activeOpacity={interaction.activeOpacity}
                      onPress={commit}
                      accessibilityRole="button"
                      accessibilityLabel={applyLabel}
                    >
                      <Text style={styles.applyButtonText}>{applyLabel}</Text>
                    </HoverTouchable>
                    <HelpText style={[styles.help, styles.applyHelp]}>
                      {basis === 'log'
                        ? logBudget === null
                          ? 'Saved with your goal. The target uses your activity level until your log has enough days.'
                          : 'Saved with your goal. The target keeps following your log.'
                        : basis === 'health'
                          ? measuredBudget === null
                            ? 'Saved with your goal. The target uses your activity level until Apple Health has a week of activity.'
                            : 'Saved with your goal. The target keeps following your Apple Health activity.'
                          : 'Saved with your goal. The target updates on each new weigh-in.'}
                    </HelpText>
                  </>
                ) : alreadyApplied ? (
                  <View style={styles.matchRow}>
                    <Ionicons name="checkmark" size={iconSize.sm} color={colors.greenText} />
                    <Text style={styles.matchText}>Matches your goal</Text>
                  </View>
                ) : null}

                <Text style={[styles.fieldLabel, styles.workedOutLabel]}>Based on</Text>
                {/* Only once there is a real measurement to offer. The two
                    are presented as two ways of arriving at the same figure,
                    in the order that puts the one somebody typed first, and
                    `measuredMaintenanceKcal` explains why neither is ranked
                    above the other. */}
                <SegmentedControl
                  options={[
                    { value: 'activity' as const, label: 'Activity level' },
                    // Kept while it is the saved basis even if the read comes
                    // back empty, so the control never sits on no segment.
                    ...(canUseMeasured || savedBasis === 'health' || basis === 'health'
                      ? [{ value: 'health' as const, label: 'Apple Health' }]
                      : []),
                    { value: 'log' as const, label: 'Your log' },
                  ]}
                  value={basis}
                  onChange={next => setBasis(next)}
                  label="How the figure is worked out"
                />
                {/* One bold line says what the chosen basis is; the working
                    that used to be two paragraphs follows as figures. */}
                <Text style={styles.basisCaption}>
                  {measuredBasis && measuredBudget === null
                    ? <><Text style={styles.basisCaptionLead}>Apple Health has no activity to read yet.</Text>{' Your activity level is used until it has a week of it.'}</>
                    : measuredBasis
                    ? <><Text style={styles.basisCaptionLead}>What Apple Health measured.</Text>{` Your resting rate, plus ${(typicalActiveKcal ?? 0).toLocaleString()} cal of activity on a typical recent day${countDigestion ? `, plus about ${Math.round(budget.maintenanceKcal * DIGESTION_SHARE).toLocaleString()} cal for digesting food` : ''}.`}</>
                    : basis === 'log'
                      ? <><Text style={styles.basisCaptionLead}>What you actually ate and weighed.</Text>{' Needs no guess about how active you are.'}</>
                      : <><Text style={styles.basisCaptionLead}>The activity level you pick here</Text>{', times your resting rate.'}</>}
                </Text>
                {/* Only while the figure actually uses it. Under a measured
                    basis the level changes nothing, so a picker there is a
                    control that does nothing; it comes back whenever the
                    multiplier is what is on screen, including as the fallback
                    before a measurement exists. */}
                {usesMultiplier && (
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Activity</Text>
                    <SegmentedControl
                      options={ACTIVITY_LEVELS.map(level => ({
                        value: level,
                        label: ACTIVITY_LABEL[level].label,
                      }))}
                      value={activity}
                      onChange={next => setActivity(next)}
                      columns={2}
                      label="Activity"
                    />
                    <Text style={styles.help}>{ACTIVITY_LABEL[activity].hint}</Text>
                  </View>
                )}
                {basis === 'log' && logResult && logResult.kind !== 'measured' && (
                  <Text style={styles.help}>
                    {describeLogWorking(logResult, kg => `${kgToUnit(kg, unit).toFixed(1)} ${unit}`, key => format(dayKeyToDate(key), 'MMM d'))}
                  </Text>
                )}
                {basis === 'log' && logResult?.kind === 'measured' && (
                  <>
                    <View style={styles.facts}>
                      <View style={styles.fact}>
                        <Text style={styles.factKey}>Ate, on average</Text>
                        <Text style={styles.factValue}>{`${logResult.averageIntakeKcal.toLocaleString()} cal`}</Text>
                      </View>
                      <View style={styles.fact}>
                        <Text style={styles.factKey}>Weight trend</Text>
                        <Text style={styles.factValue}>
                          {`${kgToUnit(logResult.trendStartKg, unit).toFixed(1)} → ${kgToUnit(logResult.trendEndKg, unit).toFixed(1)} ${unit}`}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.help}>
                      {`${logResult.days} logged days, ${logResult.weighIns} weigh-ins, ${format(dayKeyToDate(logResult.firstDayKey), 'MMM d')} to ${format(dayKeyToDate(logResult.lastDayKey), 'MMM d')}`}
                    </Text>
                    {logResult.leftOut.length > 0 && (
                      <Text style={styles.help}>
                        {describeLeftOut(logResult.leftOut, kg => `${kgToUnit(kg, unit).toFixed(1)} ${unit}`, key => format(dayKeyToDate(key), 'MMM d'))}
                      </Text>
                    )}
                  </>
                )}
                {canUseMeasured && measuredBasis && (
                  <TouchableOpacity
                    style={styles.toggleRow}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => setCountDigestion(on => !on)}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: countDigestion }}
                    accessibilityLabel="Count digestion calories"
                  >
                    <Text style={styles.toggleLabel}>Count digestion calories</Text>
                    <Toggle value={countDigestion} />
                  </TouchableOpacity>
                )}
                <View style={[styles.workingRow, styles.workingFirst]}>
                  <Text style={styles.workingLabel}>To hold your weight</Text>
                  <Text style={styles.workingValue}>
                    {budget.maintenanceKcal.toLocaleString()}
                  </Text>
                </View>
                {!maintaining && (
                  <View style={styles.workingRow}>
                    <Text style={styles.workingLabel}>
                      {`To ${direction} ${formatRate(rate, unit)} a week`}
                    </Text>
                    <Text style={styles.workingValue}>
                      {budget.adjustmentKcal > 0 ? '+' : budget.adjustmentKcal < 0 ? '−' : ''}
                      {Math.abs(budget.adjustmentKcal).toLocaleString()}
                    </Text>
                  </View>
                )}
                {(!maintaining || budget.raisedToFloor) && (
                  <>
                    <View style={styles.totalRule} />
                    <View style={styles.workingRow}>
                      <Text style={styles.totalLabel}>Daily target</Text>
                      <Text style={styles.totalValue}>{budget.proposedKcal.toLocaleString()}</Text>
                    </View>
                  </>
                )}

                {/* Every basis already covers a typical day of movement, so
                    switching this on starts the baseline at the person's own
                    typical day and only activity beyond it is added. That is
                    why there is no stepper here: a baseline of zero would
                    count the same walks twice (it stays settable under Daily
                    targets). Staged with the goal and written by `commit`. */}
                {showBoostToggle && (
                  <>
                    <TouchableOpacity
                      style={styles.toggleRow}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => { haptics.tap(); setRaiseBusyDays(on => !on); }}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: raiseBusyDays }}
                      accessibilityLabel="Add extra calories on active days"
                    >
                      <Text style={styles.toggleLabel}>Add extra calories on active days</Text>
                      <Toggle value={raiseBusyDays} />
                    </TouchableOpacity>
                    <HelpText style={styles.help}>
                      {raiseBusyDays && boostBaselineKcal !== null
                        ? `Adds the active calories Apple Health records beyond ${boostBaselineKcal.toLocaleString()} cal, a typical day for you.`
                        : 'Adds the active calories Apple Health records beyond a typical day. Off, the target stays the same every day.'}
                    </HelpText>
                  </>
                )}

                {budget.raisedToFloor && (
                  <Text style={styles.warning}>
                    The arithmetic came to {budget.arithmeticKcal.toLocaleString()} cal.
                    Suggestions don’t go below {budget.floorKcal.toLocaleString()},
                    so that is the figure shown.
                  </Text>
                )}

                <HelpText style={styles.help}>
                  {measuredBasis
                    ? `Still an estimate. The resting rate comes from a population formula (Mifflin-St Jeor), ${countDigestion ? 'digestion is a rule of thumb, and ' : ''}only the activity is measured. Adjust it based on what the scale shows.`
                    : basis === 'log' && logBudget !== null
                      ? 'Days with one meal logged are left out, so under-logging reads low.'
                      : 'An estimate from a population formula (Mifflin-St Jeor). Adjust it based on what the scale shows.'}
                </HelpText>
              </>
            )}
          </View>

          {budget !== null && (
            <>
              <Text style={styles.sectionTitle}>Macros</Text>
              <View style={styles.card}>
                <HelpText style={styles.help}>
                  Optional. These are common ways to divide a day’s calories,
                  and none is recommended. Pick one to
                  see the amounts, or choose Custom to set your own split.
                </HelpText>

                <SegmentedControl
                  options={[
                    ...MACRO_PRESETS.map(preset => ({
                      value: preset.id as string | null,
                      label: preset.label,
                    })),
                    { value: CUSTOM_MACRO_ID as string | null, label: 'Custom' },
                  ]}
                  value={macroPresetId}
                  onChange={pickMacroSplit}
                  onDeselect={() => { haptics.tap(); setMacroPresetId(null); }}
                  columns={2}
                  label="Macro split"
                />

                {macroPresetId === CUSTOM_MACRO_ID && (
                  <>
                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>Protein share</Text>
                      <CountStepper
                        value={customProteinPct}
                        onChange={next => setCustomProteinPct(next ?? 0)}
                        min={0}
                        max={100 - customCarbsPct}
                        format={n => `${n}%`}
                        label="Protein share of calories"
                      />
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>Carbs share</Text>
                      <CountStepper
                        value={customCarbsPct}
                        onChange={next => setCustomCarbsPct(next ?? 0)}
                        min={0}
                        max={100 - customProteinPct}
                        format={n => `${n}%`}
                        label="Carbs share of calories"
                      />
                    </View>
                    <HelpText style={styles.help}>Fat is whatever is left, so the three add up to 100%.</HelpText>
                  </>
                )}

                {macroSplit !== null && macros !== null && (
                  <>
                    <View style={styles.macroRow}>
                      <MacroCell styles={styles} label="Protein" grams={macros.proteinG}
                        percent={macroSplit.proteinPct} />
                      <MacroCell styles={styles} label="Carbs" grams={macros.carbsG}
                        percent={macroSplit.carbsPct} />
                      <MacroCell styles={styles} label="Fat" grams={macros.fatG}
                        percent={macroSplit.fatPct} />
                    </View>
                    {budgetWeightKg !== null && (
                      <Text style={styles.help}>
                        Protein works out to {(macros.proteinG / kgToUnit(budgetWeightKg, unit)).toFixed(1)} g
                        per {unit} of your latest weight.
                      </Text>
                    )}
                    <InlineAction
                      style={styles.targetsAction}
                      icon="target"
                      label="Use these as my targets"
                      onPress={applyMacroTargets}
                    />
                    <HelpText style={styles.help}>
                      Also sets calories, so the four numbers agree.
                    </HelpText>
                  </>
                )}
              </View>
            </>
          )}

          {storedGoal && (
            <InlineAction
              style={styles.cardEnd}
              icon="trash-outline"
              label="Remove this goal"
              variant="neutral"
              onPress={clear}
            />
          )}
        </>
      )}
      <NumberPadAccessory />
    </EditorSheet>
  );
}

interface MacroCellProps {
  styles: ReturnType<typeof makeStyles>;
  label: string;
  grams: number;
  percent: number;
}

function MacroCell({ styles, label, grams, percent }: MacroCellProps) {
  return (
    <View style={styles.macroCell} accessible accessibilityLabel={`${label}, ${grams} grams, ${percent} percent`}>
      <Text style={styles.macroGrams}>{grams}g</Text>
      <Text style={styles.macroLabel}>{label}</Text>
      <Text style={styles.macroPercent}>{percent}%</Text>
    </View>
  );
}

/**
 * A placeholder target: a round number a short way the chosen direction from
 * where they are. An **example**, prefixed "e.g." at the call site, and never a
 * recommendation — see CLAUDE.md on placeholders that look like saved values.
 */
function suggestPlaceholder(startKg: number, direction: WeightGoalDirection, unit: WeightUnit): string {
  const shown = kgToUnit(startKg, unit);
  const step = unit === 'kg' ? 5 : 10;
  return (direction === 'lose' ? shown - step : shown + step).toFixed(0);
}

function formatRate(rate: number | null, unit: WeightUnit): string {
  if (rate === null) return `0 ${unit}`;
  return `${rate.toFixed(unit === 'kg' ? 1 : 2)} ${unit}`;
}

/** Snaps a converted rate back onto the display unit's own step grid. */
function round(value: number, step: number): number {
  return Math.round(value / step) * step;
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  targetsAction: { alignSelf: 'flex-end', marginTop: spacing.sm },
  cardEnd: { alignSelf: 'flex-end' },
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: spacing.md, paddingBottom: spacing.xl },
  sectionTitle: { ...sheetHead(colors), marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.lg,
  },
  field: { paddingVertical: spacing.sm },
  fieldLabel: { ...fieldLabel(colors), marginBottom: spacing.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // No lineHeight on an input — see LogWeightSheet's note and CLAUDE.md.
  input: { flex: 1, minHeight: 44, fontSize: font.xl, fontWeight: fontWeight.bold, color: colors.text },
  unit: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.textSecondary },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepperCaption: { fontSize: font.md, color: colors.text },
  help: {
    fontSize: font.xs,
    color: colors.textTertiary,
    lineHeight: 17,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  warning: {
    fontSize: font.xs,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  tiles: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  tile: {
    flex: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.smd,
    backgroundColor: colors.bgTertiary,
  },
  tileOld: {},
  // A border as well as the tint, so the figure that will be the target reads
  // as the answer in either theme rather than as one more grey tile.
  tileNew: { backgroundColor: colors.accentSubtle, borderWidth: 1.5, borderColor: colors.accent },
  tileWide: { flex: 0, alignSelf: 'stretch', marginTop: spacing.sm },
  tileKey: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
  },
  tileKeyNew: { color: colors.accentText },
  tileValue: {
    fontSize: font.xxl,
    fontWeight: fontWeight.bold,
    color: colors.text,
    marginTop: spacing.xxs,
  },
  tileValueOld: { color: colors.textSecondary },
  tileUnit: { fontSize: font.xs, color: colors.textTertiary },
  tileUnitInline: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.textSecondary },
  applyButton: {
    marginTop: spacing.smd,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.accentFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  applyButtonText: {
    fontSize: font.md,
    fontWeight: fontWeight.bold,
    color: colors.onAccent,
    textAlign: 'center',
  },
  applyHelp: { textAlign: 'center', marginTop: spacing.xs },
  basisCaption: {
    fontSize: font.sm,
    color: colors.textSecondary,
    lineHeight: 19,
    marginTop: spacing.sm,
  },
  basisCaptionLead: { color: colors.text, fontWeight: fontWeight.semibold },
  facts: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  fact: {
    flex: 1,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.smd,
  },
  factKey: { fontSize: font.xxs, color: colors.textTertiary },
  factValue: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text, marginTop: spacing.xxs },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, marginTop: spacing.sm },
  matchText: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.greenText },
  workedOutLabel: { marginTop: spacing.md },
  workingFirst: { marginTop: spacing.xs },
  totalRule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.controlBorder,
    marginTop: spacing.xsm,
    marginBottom: spacing.xs,
  },
  totalLabel: { flex: 1, fontSize: font.md, fontWeight: fontWeight.bold, color: colors.text },
  totalValue: { fontSize: font.md, fontWeight: fontWeight.bold, color: colors.text },
  workingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xxs,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 44,
  },
  toggleLabel: { flex: 1, fontSize: font.sm, color: colors.text },
  workingLabel: { flex: 1, fontSize: font.sm, color: colors.textSecondary },
  workingValue: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.text },
  macroRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  macroCell: {
    flex: 1,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  macroGrams: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
  macroLabel: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs },
  macroPercent: { fontSize: font.xs, color: colors.textTertiary },
  footnote: { fontSize: font.sm, color: colors.textSecondary, lineHeight: 20, marginBottom: spacing.md },
});
