import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { format } from 'date-fns/format';
import type { MedicationLog } from '../types';
import { factLines } from '../utils/factLines';
import { FactLines } from '../components/FactLines';
import { useMedicationStore } from '../store/useMedicationStore';
import { useCheckInStore } from '../store/useCheckInStore';
import { describeCheckIn } from '../utils/checkIns';
import { useTaskStore } from '../store/useTaskStore';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, interaction, type Colors } from '../theme';
import { rowMeta, sectionHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyOf, getCurrentDayStart } from '../utils/dateUtils';
import {
  dosesOnDay,
  frequencyTrend,
  describeDose,
  formatDose,
  isCountedUnit,
  medicationKey,
  hasScheduledTask,
  medicationStats,
  taskSupplyFor,
} from '../utils/medicationLog';
import {
  MAX_INSTRUCTIONS_LENGTH,
  MAX_USUAL_DOSES,
  SUPPLY_UNITS,
  describeLimit,
  formatCapAmount,
  type AmountCap,
  describeSupplyLeft,
  limitStatus,
  prefsFor,
  supplyRemaining,
} from '../utils/medicationSettings';
import { timeOfDayOf } from '../utils/medicationSummary';
import { describeSupply } from '../utils/supply';
import { allowOkAgainNotification, syncOkAgainNotification } from '../utils/doseRecording';
import { DetailHeader } from '../components/DetailHeader';
import { EmptyState } from '../components/EmptyState';
import { CountStepper } from '../components/CountStepper';
import { WeekdaySelector } from '../components/WeekdaySelector';
import { MAX_SCHEDULE_INTERVAL, describeSchedule, describeScheduleStatus, scheduleStatus } from '../utils/medicationSchedule';
import { HelpText } from '../components/HelpText';
import { Toggle } from '../components/Toggle';
import { SegmentedControl } from '../components/SegmentedControl';
import { DoseAmountField } from '../components/DoseAmountField';
import { TextField } from '../components/TextField';
import { InlineAction } from '../components/InlineAction';
import { MedicationLogSheet } from '../components/MedicationLogSheet';
import { SheetUndoBar } from '../components/SheetUndoBar';
import { useDeletedDoseUndo } from '../hooks/useDeletedDoseUndo';
import { MedicationRenameSheet } from '../components/MedicationRenameSheet';
import { SupplementPanelSheet } from '../components/SupplementPanelSheet';
import { describeIngredients, describeSupplementPanel, doseIngredients } from '../utils/supplementDose';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { useLingering } from '../hooks/useLingering';
import { ChartGuides, BAR_GUIDE_GAP, useGuideGutter } from '../components/ChartGuides';
import { countStripScale } from '../utils/stripScale';
import { BUTTON_LABEL } from '../copy/shared';
import { resetToTask } from '../navigation/navigationRef';
import { useClockTimeToken } from '../hooks/useClockTimeToken';
import { HoverTouchable } from '../components/HoverTouchable';

type RootStackParamList = {
  MedicationDetail: {
    /** The match key (see `medicationKey`), not the display name. */
    medicationKey: string;
  };
};

/** How many days the dose strip covers. A fortnight, like the mood chart. */
const CHART_DAYS = 14;
const BAR_HEIGHT = 60;
/** Width of the count column at the default text size; scaled with the text. */
const GUIDE_LABEL_WIDTH = 22;

/** Doses the History card shows before "Show more". */
const HISTORY_PAGE = 10;

/**
 * One medication: its last fortnight, when in the day you take it, the limit
 * and supply you set for it, and every dose recorded.
 *
 * Counting only, the same as the Medications screen above it and for the
 * same reason (see `src/utils/medicationLog.ts`): nothing here compares this
 * medicine against how you felt. The limit and supply are what you typed; see
 * `src/utils/medicationSettings.ts` for why the supply is counted from your
 * doses rather than stored as a number that goes down.
 *
 * The logic half is split by `// ====` banners: the medicine and its doses, the
 * amounts being typed, how it is taken and its limit, its supply, and removing it.
 * The JSX runs down the page in order, a `styles.sectionTitle` over each block: the
 * two charts, How you take it, Instructions, Limit, Supply, Nutrients, History.
 */
export function MedicationDetailScreen() {
  const timeToken = useClockTimeToken();
  const navigation = useNavigation<{ goBack: () => void; setParams: (params: { medicationKey: string }) => void }>();
  const route = useRoute<RouteProp<RootStackParamList, 'MedicationDetail'>>();
  const key = route.params.medicationKey;
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const guideGutter = useGuideGutter(GUIDE_LABEL_WIDTH);

  const logs = useMedicationStore(s => s.logs);
  const refills = useMedicationStore(s => s.refills);
  const archived = useMedicationStore(s => s.archived);
  const registered = useMedicationStore(s => s.registered);
  const removeMedication = useMedicationStore(s => s.removeMedication);
  const settings = useMedicationStore(s => s.settings);
  const setLimit = useMedicationStore(s => s.setLimit);
  const setSupply = useMedicationStore(s => s.setSupply);
  const setSupplementPanel = useMedicationStore(s => s.setSupplementPanel);
  const setAsNeeded = useMedicationStore(s => s.setAsNeeded);
  const setInstructions = useMedicationStore(s => s.setInstructions);
  const setSchedule = useMedicationStore(s => s.setSchedule);
  const setUsualDoses = useMedicationStore(s => s.setUsualDoses);
  const setStrength = useMedicationStore(s => s.setStrength);
  const refillSupply = useMedicationStore(s => s.refillSupply);
  const archiveMedication = useMedicationStore(s => s.archiveMedication);
  const unarchiveMedication = useMedicationStore(s => s.unarchiveMedication);
  // A scheduled medicine whose task already counts a supply: that count is
  // the one to show, and offering a second one here would spend each pill twice.
  const supplyTask = useTaskStore(s => taskSupplyFor(s.tasks, key));
  const scheduled = useTaskStore(s => hasScheduledTask(s.tasks, key));
  const addTask = useTaskStore(s => s.addTask);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [editing, setEditing] = useState<MedicationLog | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const deletedDose = useDeletedDoseUndo();
  // Held on screen while the bar drops away after it clears (useLingering).
  const deletedShown = useLingering(deletedDose.deleted);

  // ==== the medicine and its doses ====
  const stat = useMemo(() => medicationStats(logs, registered, settings).find(s => s.key === key) ?? null, [logs, registered, settings, key]);
  const entries = useMemo(() => logs.filter(l => medicationKey(l.name) === key), [logs, key]);
  // The history can run to hundreds of doses, so it opens on the latest and grows a page at a time.
  const [historyShown, setHistoryShown] = useState(HISTORY_PAGE);
  const shownEntries = entries.slice(0, historyShown);
  const hiddenEntries = entries.length - shownEntries.length;
  const checkIns = useCheckInStore(st => st.checkIns);
  const checkInByDose = useMemo(
    () => new Map(checkIns.filter(c => c.sourceKind === 'medication').map(c => [c.sourceId, c] as const)),
    [checkIns],
  );

  const strip = useMemo(() => {
    const out: { key: string; label: string; a11y: string; count: number }[] = [];
    const cursor = getCurrentDayStart();
    for (let i = CHART_DAYS - 1; i >= 0; i--) {
      const date = new Date(cursor);
      date.setDate(date.getDate() - i);
      const dayKey = dayKeyOf(date);
      const count = dosesOnDay(logs, dayKey, key);
      out.push({
        key: dayKey,
        label: format(date, 'EEEEE'),
        a11y: `${format(date, 'EEEE, MMMM d')}: ${count === 0 ? 'none recorded' : `${count} ${count === 1 ? 'dose' : 'doses'}`}`,
        count,
      });
    }
    return out;
  }, [logs, key]);
  const scale = useMemo(() => countStripScale(Math.max(0, ...strip.map(d => d.count))), [strip]);
  const timeOfDay = useMemo(() => timeOfDayOf(entries), [entries]);
  // Only for something taken as needed. For a scheduled medicine "how often did I
  // take it" is a question about adherence, which its task answers with a streak, and
  // a fall here would read as a finding about the medicine rather than two weeks of
  // forgetting. One fixed window, so there is nothing to shop around until it says something.
  const trend = stat?.asNeeded && !archived.includes(key)
    ? frequencyTrend(logs, key, dayKeyOf(getCurrentDayStart()), CHART_DAYS)
    : null;

  // Hooks sit above the early return, where the page may have no medication.
  const medName = stat?.name ?? key;
  const howValue = prefsFor(settings, medName).asNeeded === true ? 'asNeeded'
    : prefsFor(settings, medName).asNeeded === false ? 'scheduled' : 'auto';
  const storedUsuals = prefsFor(settings, medName).usualDoses ?? [];
  const addDailyTask = () => {
    haptics.success();
    const created = addTask({
      title: medName,
      recurrenceType: 'daily',
      dueDate: getCurrentDayStart().toISOString(),
      medicationName: medName,
      // No amount of its own: a task with none records the usual amount when
      // it is completed, so changing the usual amount later changes the task.
      medicationAmount: null,
      medicationUnit: null,
    });
    Alert.alert(
      'Daily task added',
      `${medName} is now on Today every day. Checking it off records the dose. Edit the task to change the time or schedule.`,
      [
        { text: BUTTON_LABEL.done, style: 'cancel' },
        // Straight to its editor, rather than leaving the way there to the reader.
        { text: 'Edit task', onPress: () => resetToTask(created.id) },
      ],
    );
  };

  // ==== the amounts being typed (usual, strength, most in a day, most at once) ====
  const storedCap = prefsFor(settings, medName).limit?.maxAmount24h ?? null;
  // An amount and its unit are typed separately, so the half-typed state lives
  // here. The usual amount is added with a button once both make a dose; the
  // amount cap is written as soon as both do (or the amount is cleared).
  const [usualAmount, setUsualAmount] = useState('');
  const [usualUnit, setUsualUnit] = useState<string | null>(null);
  const storedStrength = prefsFor(settings, medName).strength ?? null;
  // Kept as typed and saved on every change: the stored text is trimmed, which would eat a trailing space mid-sentence.
  const [instructionsText, setInstructionsText] = useState(prefsFor(settings, medName).instructions ?? '');
  const [strengthAmount, setStrengthAmount] = useState(storedStrength ? String(storedStrength.amount) : '');
  const [strengthUnit, setStrengthUnit] = useState<string | null>(storedStrength?.unit ?? null);
  const [capAmount, setCapAmount] = useState(storedCap ? String(storedCap.amount) : '');
  const [capUnit, setCapUnit] = useState<string | null>(storedCap?.unit ?? null);
  const storedDoseCap = prefsFor(settings, medName).limit?.maxDose ?? null;
  const [doseCapAmount, setDoseCapAmount] = useState(storedDoseCap ? String(storedDoseCap.amount) : '');
  const [doseCapUnit, setDoseCapUnit] = useState<string | null>(storedDoseCap?.unit ?? null);
  useEffect(() => {
    setInstructionsText(prefsFor(settings, medName).instructions ?? '');
    setUsualAmount('');
    setUsualUnit(null);
    setStrengthAmount(storedStrength ? String(storedStrength.amount) : '');
    setStrengthUnit(storedStrength?.unit ?? null);
    setCapAmount(storedCap ? String(storedCap.amount) : '');
    setCapUnit(storedCap?.unit ?? null);
    setDoseCapAmount(storedDoseCap ? String(storedDoseCap.amount) : '');
    setDoseCapUnit(storedDoseCap?.unit ?? null);
    // Only when the page switches medication (a rename re-keys it); typing must not reset itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const usualParsed = Number(usualAmount.trim());
  const canAddUsual = usualAmount.trim() !== '' && Number.isFinite(usualParsed) && usualParsed > 0 && !!usualUnit
    && storedUsuals.length < MAX_USUAL_DOSES
    && !storedUsuals.some(d => d.amount === usualParsed && d.unit === usualUnit);
  const addUsual = () => {
    if (!canAddUsual || !usualUnit) return;
    haptics.success();
    setUsualDoses(medName, [...storedUsuals, { amount: usualParsed, unit: usualUnit }]);
    setUsualAmount('');
    setUsualUnit(null);
  };
  const editUsual = (index: number) => {
    haptics.tap();
    const dose = storedUsuals[index];
    const label = formatDose(dose) ?? '';
    Alert.alert(label, undefined, [
      ...(index > 0 ? [{
        text: 'Make default',
        onPress: () => setUsualDoses(medName, [dose, ...storedUsuals.filter((_, i) => i !== index)]),
      }] : []),
      {
        text: 'Remove',
        style: 'destructive' as const,
        onPress: () => setUsualDoses(medName, storedUsuals.filter((_, i) => i !== index)),
      },
      { text: BUTTON_LABEL.cancel, style: 'cancel' as const },
    ]);
  };

  if (!stat) {
    // Taken off the list while this page was open (see `removeMedication`).
    // Deleting its last dose does not get here: a listed medication stays.
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <DetailHeader title="" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="medkit-outline"
          title="This medication is gone"
          subtitle="It was removed from your list."
        />
      </View>
    );
  }

  const name = stat.name;
  const isArchived = archived.includes(key);
  // ==== how it is taken, and its limit ====
  const { limit, supply, nutrition: supplementPanel = null, schedule = null } = prefsFor(settings, name);
  const dayKeyNow = dayKeyOf(getCurrentDayStart());
  const scheduleLine = schedule && howValue !== 'asNeeded'
    ? describeScheduleStatus(scheduleStatus(schedule, entries.map(l => l.dayKey), dayKeyNow), dayKeyNow)
    : null;
  const daysMode = !schedule ? 'none' : schedule.kind;
  const changeDaysMode = (mode: string) => {
    if (mode === 'none') setSchedule(name, null);
    else if (mode === 'interval') setSchedule(name, { kind: 'interval', everyDays: schedule?.kind === 'interval' ? schedule.everyDays : 2 });
    else setSchedule(name, { kind: 'weekdays', days: schedule?.kind === 'weekdays' ? schedule.days : [getCurrentDayStart().getDay()] });
  };
  const panelSummary = supplementPanel ? describeSupplementPanel(supplementPanel) : null;
  const status = limitStatus(logs, name, limit, new Date());
  const remaining = supplyRemaining(logs, refills, name, supply);

  const updateLimit = (patch: Partial<{ minHours: number | null; maxPer24h: number | null; maxAmount24h: AmountCap | null; maxDose: AmountCap | null; notify: boolean }>) => {
    const next = {
      minHours: limit?.minHours ?? null,
      maxPer24h: limit?.maxPer24h ?? null,
      maxAmount24h: limit?.maxAmount24h ?? null,
      maxDose: limit?.maxDose ?? null,
      notify: limit?.notify ?? false,
      ...patch,
    };
    setLimit(name, next.minHours === null && next.maxPer24h === null && next.maxAmount24h === null && next.maxDose === null ? null : next);
    syncOkAgainNotification(name);
  };

  const saveDoseCap = (amountText: string, unit: string | null) => {
    const parsed = Number(amountText.trim());
    if (amountText.trim() === '') { updateLimit({ maxDose: null }); return; }
    if (Number.isFinite(parsed) && parsed > 0 && unit) updateLimit({ maxDose: { amount: parsed, unit } });
  };

  const saveCap = (amountText: string, unit: string | null) => {
    const parsed = Number(amountText.trim());
    if (amountText.trim() === '') { updateLimit({ maxAmount24h: null }); return; }
    if (Number.isFinite(parsed) && parsed > 0 && unit) updateLimit({ maxAmount24h: { amount: parsed, unit } });
  };
  // Written as soon as both halves make a strength, or when the amount is
  // cleared, the same rule the amount cap above follows.
  const saveStrength = (amountText: string, unit: string | null) => {
    const parsed = Number(amountText.trim());
    if (amountText.trim() === '') { setStrength(name, null); return; }
    if (Number.isFinite(parsed) && parsed > 0 && unit) setStrength(name, { amount: parsed, unit });
  };
  const changeStrengthAmount = (next: string) => { setStrengthAmount(next); saveStrength(next, strengthUnit); };
  const changeStrengthUnit = (next: string | null) => { setStrengthUnit(next); saveStrength(strengthAmount, next); };
  const changeCapAmount = (next: string) => { setCapAmount(next); saveCap(next, capUnit); };
  const changeCapUnit = (next: string | null) => { setCapUnit(next); saveCap(capAmount, next); };
  const changeDoseCapAmount = (next: string) => { setDoseCapAmount(next); saveDoseCap(next, doseCapUnit); };
  const changeDoseCapUnit = (next: string | null) => { setDoseCapUnit(next); saveDoseCap(doseCapAmount, next); };

  // ==== its supply ====
  const updateSupply = (patch: Partial<{ count: number | null; unit: string; refillCount: number | null; reorderAt: number }>) => {
    const next = {
      count: remaining,
      unit: supply?.unit ?? 'tablet',
      refillCount: supply?.refillCount ?? null,
      reorderAt: supply?.reorderAt ?? 5,
      ...patch,
    };
    if (next.count === null) { setSupply(name, null); return; }
    setSupply(name, { ...next, count: next.count });
  };

  const hasSupply = !!supply && remaining !== null;

  const promptRefill = () => {
    haptics.tap();
    Alert.prompt(
      'Refilled',
      'How many did you get? They are added to what is left.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Add',
          onPress: (value?: string) => {
            const added = Number((value ?? '').trim());
            if (!Number.isFinite(added) || added <= 0) return;
            haptics.success();
            refillSupply(name, added);
          },
        },
      ],
      'plain-text',
      supply?.refillCount ? String(supply.refillCount) : '',
      'number-pad',
    );
  };

  // ==== archiving, removing, and opening a dose ====
  const toggleArchived = () => {
    haptics.tap();
    if (isArchived) { unarchiveMedication(name); return; }
    Alert.alert(
      `Archive ${name}?`,
      'It moves out of What you take and the suggestions. Its doses stay in your log and export, and recording another dose brings it back.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Archive', onPress: () => archiveMedication(name) },
      ],
    );
  };

  // Only offered while there are no doses: the doses are the record, and each
  // is deleted on its own. Removing also clears the limit and supply it held.
  const confirmRemove = () => {
    haptics.tap();
    Alert.alert(
      `Remove ${name}?`,
      'It comes off your list, along with any limit or supply you set for it.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => { removeMedication(name); navigation.goBack(); } },
      ],
    );
  };

  const openNew = () => { haptics.tap(); setEditing(null); setSheetOpen(true); };
  const openEdit = (log: MedicationLog) => { haptics.tap(); setEditing(log); setSheetOpen(true); };

  const todayKey = dayKeyOf(getCurrentDayStart());
  const lastKey = entries[0]?.dayKey ?? todayKey;
  const lastLabel = entries.length === 0
    ? 'None yet'
    : lastKey === todayKey ? 'Today' : format(new Date(`${lastKey}T12:00:00`), 'MMM d');

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <DetailHeader title={name} onBack={() => navigation.goBack()} />

      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: scrollTop.clearance }]}
      >
        <View style={styles.statRow}>
          <View style={styles.statCell} accessible accessibilityLabel={`${stat.doses} ${stat.doses === 1 ? 'dose' : 'doses'} recorded`}>
            <Text style={styles.statValue}>{stat.doses}</Text>
            <Text style={styles.statLabel}>{stat.doses === 1 ? 'Dose' : 'Doses'}</Text>
          </View>
          <View style={styles.statCell} accessible accessibilityLabel={`On ${stat.days} ${stat.days === 1 ? 'day' : 'days'}`}>
            <Text style={styles.statValue}>{stat.days}</Text>
            <Text style={styles.statLabel}>{stat.days === 1 ? 'Day' : 'Days'}</Text>
          </View>
          <View style={styles.statCell} accessible accessibilityLabel={`Last recorded ${lastLabel}`}>
            <Text style={styles.statValue}>{lastLabel}</Text>
            <Text style={styles.statLabel}>Last recorded</Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <InlineAction label="Record a dose" icon="add" onPress={openNew} surface="page" />
          {stat.doses === 0 && (
            <InlineAction
              label="Remove"
              icon="trash-outline"
              variant="neutral"
              onPress={confirmRemove}
              surface="page"
            />
          )}
          {!scheduled && !isArchived && (
            <InlineAction
              label="Add daily task"
              icon="repeat-outline"
              variant="neutral"
              onPress={addDailyTask}
              surface="page"
            />
          )}
          <InlineAction
            label="Rename"
            icon="create-outline"
            variant="neutral"
            onPress={() => { haptics.tap(); setRenameOpen(true); }}
            surface="page"
          />
        </View>

        <Text style={styles.sectionTitle}>Doses in the last two weeks</Text>
        <View style={styles.card}>
          <View>
            {/* Drawn before the bars so each bar sits on top of its line. */}
            <ChartGuides
              height={BAR_HEIGHT}
              gutter={guideGutter}
              guides={scale.levels.map(level => ({ fraction: level / scale.top, label: String(level) }))}
            />
            <View style={[styles.stripInner, { paddingLeft: guideGutter }]}>
              {strip.map(day => (
                <View key={day.key} style={styles.stripCol} accessible accessibilityLabel={day.a11y}>
                  <View style={styles.barTrack}>
                    {day.count > 0 && (
                      <View
                        style={[
                          styles.bar,
                          { height: Math.max((day.count / scale.top) * BAR_HEIGHT - BAR_GUIDE_GAP, 1) },
                        ]}
                      />
                    )}
                  </View>
                  <Text style={styles.barLabel}>{day.label}</Text>
                </View>
              ))}
            </View>
          </View>
          {trend && (
            <Text style={styles.trend}>
              {trend.recent} {trend.recent === 1 ? 'dose' : 'doses'} in these {trend.days} days, {trend.previous} in the {trend.days} before.
            </Text>
          )}
        </View>

        {timeOfDay.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Time of day</Text>
            <View style={styles.card}>
              {timeOfDay.map(slot => (
                <View key={slot.label} style={styles.countRow}>
                  <Text style={styles.countLabel}>{slot.label}</Text>
                  <Text style={styles.countValue}>{slot.count}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>How you take it</Text>
        <View style={[styles.card, styles.formCard]}>
          <View style={styles.segments}>
            <SegmentedControl
              options={[
                { value: 'auto', label: 'Automatic' },
                { value: 'asNeeded', label: 'As needed' },
                { value: 'scheduled', label: 'Scheduled' },
              ]}
              value={howValue}
              columns={3}
              label="How you take it"
              onChange={value => {
                setAsNeeded(name, value === 'asNeeded' ? true : value === 'scheduled' ? false : null);
              }}
            />
          </View>
          <Text style={styles.fieldHint}>
            As needed shows a button on the Medications screen that records another dose, and compares how often you take it. It is not on Today until you take it; add a daily task to have it listed there every day. Automatic marks it as needed once a dose is recorded as needed.
          </Text>
          {howValue !== 'asNeeded' && (
            <>
              <Text style={[styles.fieldLabel, styles.panelHeading]}>Days</Text>
              <View style={styles.segments}>
                <SegmentedControl
                  options={[
                    { value: 'none', label: 'No set days' },
                    { value: 'interval', label: 'Every N days' },
                    { value: 'weekdays', label: 'Certain days' },
                  ]}
                  value={daysMode}
                  columns={3}
                  label="Days you take it"
                  onChange={changeDaysMode}
                />
              </View>
              {schedule?.kind === 'interval' && (
                <CountStepper
                  value={schedule.everyDays}
                  onChange={n => { if (n !== null) setSchedule(name, { kind: 'interval', everyDays: n }); }}
                  min={1}
                  max={MAX_SCHEDULE_INTERVAL}
                  format={n => describeSchedule({ kind: 'interval', everyDays: n })}
                  label="days between doses"
                />
              )}
              {schedule?.kind === 'weekdays' && (
                <WeekdaySelector
                  value={schedule.days}
                  // At least one day stays picked: none at all is "No set days", which has its own button.
                  onChange={days => { if (days.length > 0) setSchedule(name, { kind: 'weekdays', days }); }}
                />
              )}
              {scheduleLine && <Text style={styles.fieldLabel}>{scheduleLine}</Text>}
              <HelpText style={styles.fieldHint}>
                {schedule?.kind === 'interval'
                  ? 'Counted from your last dose, so a late dose moves the next one. This doesn’t add a task or a reminder.'
                  : 'Shows whether a dose is due. It doesn’t add a task or a reminder.'}
              </HelpText>
            </>
          )}
          <Text style={[styles.fieldLabel, styles.panelHeading]}>Usual amounts</Text>
          {storedUsuals.length > 0 && (
            <View style={styles.usualChips}>
              {storedUsuals.map((dose, index) => (
                <HoverTouchable
                  key={`${dose.amount}-${dose.unit}`}
                  style={styles.usualChip}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => editUsual(index)}
                  accessibilityRole="button"
                  accessibilityLabel={`${formatDose(dose)}${index === 0 ? ', default' : ''}. Double tap for options`}
                >
                  <Text style={styles.usualChipText}>
                    {formatDose({ ...dose, strength: isCountedUnit(dose.unit) ? storedStrength : null })}{index === 0 && storedUsuals.length > 1 ? ' (default)' : ''}
                  </Text>
                </HoverTouchable>
              ))}
            </View>
          )}
          <DoseAmountField
            name="MedicationDetail usual dose unit menu"
            amount={usualAmount}
            onChangeAmount={setUsualAmount}
            unit={usualUnit}
            onChangeUnit={setUsualUnit}
            style={styles.amountField}
          />
          <View style={[styles.panelActions, styles.amountActions]}>
            <InlineAction label="Add amount" icon="add" onPress={addUsual} disabled={!canAddUsual} />
          </View>
          <Text style={styles.fieldHint}>
            {`Quick picks when you record a dose. The first is the default: a new dose starts from it, the round button records it before you have recorded one, and a task that logs this medication with no amount of its own records it. Up to ${MAX_USUAL_DOSES}.`}
          </Text>
          <Text style={[styles.fieldLabel, styles.panelHeading]}>Each capsule or tablet contains</Text>
          <DoseAmountField
            name="MedicationDetail strength unit menu"
            amount={strengthAmount}
            onChangeAmount={changeStrengthAmount}
            unit={strengthUnit}
            onChangeUnit={changeStrengthUnit}
            units="measured"
            style={styles.amountField}
          />
          <Text style={styles.fieldHint}>
            {'What one capsule, tablet, puff or drop holds, such as 125 mcg. A dose recorded as "1 capsule" is then saved with it and reads "1 capsule (125 mcg)", and counts toward a limit in mcg. Doses you recorded before setting it, and ones you record in mg or mcg directly, are not changed.'}
          </Text>
        </View>

        <Text style={styles.sectionTitle}>Instructions</Text>
        <View style={[styles.card, styles.formCard]}>
          <TextField
            style={styles.instructionsInput}
            value={instructionsText}
            onChangeText={text => {
              setInstructionsText(text);
              setInstructions(name, text);
            }}
            placeholder="e.g. Take 1 tablet by mouth as needed for headache"
            placeholderTextColor={colors.textTertiary}
            maxLength={MAX_INSTRUCTIONS_LENGTH}
            multiline
            textAlignVertical="top"
            autoCapitalize="sentences"
            accessibilityLabel="Instructions"
          />
          <Text style={styles.instructionsHint}>From the label or your doctor. Also shown when you record a dose.</Text>
        </View>

        <Text style={styles.sectionTitle}>Limit</Text>
        <View style={[styles.card, styles.formCard]}>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Hours apart</Text>
            <CountStepper
              value={limit?.minHours ?? null}
              onChange={n => updateLimit({ minHours: n })}
              min={1}
              max={48}
              start={6}
              allowNull
              emptyLabel="Off"
              label="Hours apart"
              describeValue={n => (n === null ? 'off' : `${n} hours`)}
            />
          </View>
          <Text style={styles.fieldHint}>The fewest hours between two doses.</Text>
          <Text style={[styles.fieldLabel, styles.panelHeading]}>Most in one dose</Text>
          <DoseAmountField
            name="MedicationDetail dose cap unit menu"
            amount={doseCapAmount}
            onChangeAmount={changeDoseCapAmount}
            unit={doseCapUnit}
            onChangeUnit={changeDoseCapUnit}
            style={styles.amountField}
          />
          <Text style={styles.fieldHint}>
            The most in a single dose, such as 2 tablets. You’re asked before recording more, and you can still record it.
          </Text>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Most in 24 hours</Text>
            <CountStepper
              value={limit?.maxPer24h ?? null}
              onChange={n => updateLimit({ maxPer24h: n })}
              min={1}
              max={24}
              start={4}
              allowNull
              emptyLabel="Off"
              label="Most in 24 hours"
              describeValue={n => (n === null ? 'off' : `${n} doses`)}
            />
          </View>
          <Text style={styles.fieldHint}>Counted over any 24-hour period, not by calendar day.</Text>
          <Text style={[styles.fieldLabel, styles.panelHeading]}>Most amount in 24 hours</Text>
          <DoseAmountField
            name="MedicationDetail amount cap unit menu"
            amount={capAmount}
            onChangeAmount={changeCapAmount}
            unit={capUnit}
            onChangeUnit={changeCapUnit}
            style={styles.amountField}
          />
          <Text style={styles.fieldHint}>
            A total, such as 1,200 mg, for a label that limits the amount rather than the number of doses. Only doses recorded in the same unit are added up. A dose in capsules or tablets counts when it has a strength (set above). A dose with no amount, or in another unit, is not counted.
          </Text>
          {status.maxAmount24h && status.amountInLast24h !== null && (
            <Text style={styles.fieldHint}>
              {`${status.amountInLast24h.toLocaleString('en-US', { maximumFractionDigits: 2 })} of ${formatCapAmount(status.maxAmount24h)} in the last 24 hours`}
              {status.unmeasuredInLast24h > 0
                ? `, not counting ${status.unmeasuredInLast24h} ${status.unmeasuredInLast24h === 1 ? 'dose' : 'doses'} with no ${status.maxAmount24h.unit} amount.`
                : '.'}
            </Text>
          )}
          <TouchableOpacity
            style={styles.fieldRow}
            activeOpacity={interaction.activeOpacity}
            disabled={!limit}
            onPress={async () => {
              haptics.tap();
              const next = !(limit?.notify ?? false);
              if (next && !(await allowOkAgainNotification())) return;
              updateLimit({ notify: next });
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: limit?.notify ?? false, disabled: !limit }}
            accessibilityLabel="Notify me when another dose is within the limit"
          >
            <Text style={styles.fieldLabel}>Notify me when it’s OK</Text>
            <Toggle value={limit?.notify ?? false} style={!limit && styles.toggleDisabled} />
          </TouchableOpacity>
          <Text style={styles.fieldHint}>
            {!limit
              ? 'Set hours apart or a cap above to turn this on.'
              : status.nextOkAt
                ? `Within your limit again at ${format(status.nextOkAt, timeToken)}.`
                : `${describeLimit(limit)}. ${status.inLast24h} in the last 24 hours.`}
          </Text>
          <Text style={styles.fieldNote}>
            Warns you before a dose you record in the app goes past this limit. A dose logged from Siri or a widget isn’t checked. Copy the limit from the label or what your doctor told you.
          </Text>
        </View>

        <Text style={styles.sectionTitle}>Supply</Text>
        <View style={[styles.card, styles.formCard]}>
          {supplyTask ? (
            <Text style={styles.fieldNote}>
              {describeSupply(supplyTask)}. Counted on the task “{supplyTask.title}”: checking it off or recording a dose here uses one. Change the count in that task’s editor.
            </Text>
          ) : (
            <>
              <View style={styles.fieldRow}>
                <Text style={styles.fieldLabel}>Left</Text>
                <CountStepper
                  value={remaining}
                  onChange={n => updateSupply({ count: n })}
                  min={0}
                  max={999}
                  start={30}
                  allowNull
                  emptyLabel="Off"
                  label="How many are left"
                  describeValue={n => (n === null ? 'off' : `${n} left`)}
                />
              </View>
              <Text style={styles.fieldHint}>
                Goes down with each dose you record here. Doses from a scheduled task count against that task instead.
              </Text>
              {/* Shown from the start so they can be found; they act on a count, so
                  they stay dimmed until one is set. */}
              <View
                style={!hasSupply && styles.dimmed}
                pointerEvents={hasSupply ? 'auto' : 'none'}
              >
                <View style={styles.unitRow}>
                  <SegmentedControl
                    options={SUPPLY_UNITS.map(u => ({ value: u, label: u === 'dose' ? 'doses' : u }))}
                    value={supply?.unit ?? 'dose'}
                    columns={3}
                    label="What the supply counts"
                    onChange={value => { updateSupply({ unit: value }); }}
                  />
                </View>
                <Text style={styles.fieldHint}>
                  A dose recorded in this unit uses that many. Any other dose uses one.
                </Text>
                <View style={styles.fieldRow}>
                  <Text style={styles.fieldLabel}>Refill size</Text>
                  <CountStepper
                    value={supply?.refillCount ?? null}
                    onChange={n => updateSupply({ refillCount: n })}
                    min={1}
                    max={999}
                    allowNull
                    emptyLabel="Not set"
                    label="Refill size"
                    describeValue={n => (n === null ? 'not set' : `${n} per refill`)}
                  />
                </View>
                <View style={styles.fieldRow}>
                  <Text style={styles.fieldLabel}>Offer a refill at</Text>
                  <CountStepper
                    value={supply?.reorderAt ?? 5}
                    onChange={n => updateSupply({ reorderAt: Math.max(1, n ?? 1) })}
                    min={1}
                    max={99}
                    label="Offer a refill at"
                  />
                </View>
                <Text style={styles.fieldHint}>
                  Offers to add a refill task once a dose takes the count this low.
                </Text>
              </View>
              {hasSupply && supply && remaining !== null ? (
                <View style={styles.supplyFooter}>
                  <Text style={styles.supplyLeft}>{describeSupplyLeft(remaining, supply.unit)}</Text>
                  <InlineAction label="Refilled" icon="refresh" onPress={promptRefill} />
                </View>
              ) : (
                <Text style={styles.fieldHint}>Set how many are left to use the options above.</Text>
              )}
            </>
          )}
        </View>

        <Text style={styles.sectionTitle}>Nutrients</Text>
        <View style={[styles.card, styles.formCard]}>
          {panelSummary ? (
            <>
              <Text style={[styles.fieldLabel, styles.panelHeading]}>{panelSummary.heading}</Text>
              <Text style={styles.fieldHint}>{panelSummary.detail}</Text>
            </>
          ) : (
            <Text style={styles.fieldHint}>
              No nutrients entered. Enter what one serving contains from the label, such as a multivitamin’s vitamins and minerals, or herbs like ashwagandha.
            </Text>
          )}
          <Text style={styles.fieldNote}>
            Each dose you record adds the nutrients to the day’s totals in the food log, and to Apple Health if you write nutrients there. Past doses keep what they added. Other ingredients show with each dose and aren’t logged.
          </Text>
          <View style={styles.panelActions}>
            <InlineAction
              label={supplementPanel ? 'Edit nutrients' : 'Add nutrients'}
              icon={supplementPanel ? 'create-outline' : 'add'}
              onPress={() => { haptics.tap(); setPanelOpen(true); }}
            />
          </View>
        </View>

        <Text style={styles.sectionTitle}>History</Text>
        <View style={[styles.card, styles.listCard]}>
          {shownEntries.map((log, index) => (
            <TouchableOpacity
              key={log.id}
              style={[styles.doseRow, index === 0 && styles.firstRow]}
              activeOpacity={interaction.activeOpacity}
              onPress={() => openEdit(log)}
              accessibilityRole="button"
              accessibilityLabel={`Edit the dose on ${format(new Date(log.takenAt), 'MMM d')}`}
            >
              <Text style={styles.doseWhen} numberOfLines={1}>
                {format(new Date(log.takenAt), `EEE, MMM d 'at' ${timeToken}`)}
              </Text>
              <FactLines
                style={styles.doseMeta}
                facts={[
                  ...factLines([
                    describeDose(log) ?? 'On schedule',
                    checkInByDose.get(log.id) ? describeCheckIn(checkInByDose.get(log.id)!) : null,
                  ]),
                  ...(log.note ? [log.note] : []),
                ]}
              />
              {doseIngredients(supplementPanel, log).length > 0 && (
                <Text style={styles.doseMeta}>{describeIngredients(doseIngredients(supplementPanel, log))}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {hiddenEntries > 0 && (
          <View style={[styles.actionsRow, styles.showMoreRow]}>
            <InlineAction
              label={`Show ${Math.min(HISTORY_PAGE, hiddenEntries)} more`}
              icon="chevron-down"
              variant="neutral"
              surface="page"
              onPress={() => { haptics.tap(); setHistoryShown(n => n + HISTORY_PAGE); }}
            />
          </View>
        )}

        <View style={styles.actionsRow}>
          <InlineAction
            label={isArchived ? 'Restore' : 'Archive'}
            icon={isArchived ? 'arrow-undo-outline' : 'archive-outline'}
            variant="neutral"
            surface="page"
            onPress={toggleArchived}
          />
        </View>
      </ScrollView>
      {deletedShown.value && (
        <SheetUndoBar
          label={`Deleted ${[deletedShown.value.name, formatDose(deletedShown.value)].filter(Boolean).join(' ')}`}
          onUndo={deletedDose.undo}
          onDismiss={deletedDose.dismiss}
          bottom={insets.bottom + spacing.md}
          leaving={deletedShown.leaving}
          onLeft={deletedShown.onLeft}
        />
      )}
      <SupplementPanelSheet
        visible={panelOpen}
        name={name}
        panel={supplementPanel}
        onClose={() => setPanelOpen(false)}
        onSave={panel => setSupplementPanel(name, panel)}
      />
      <MedicationLogSheet
        visible={sheetOpen}
        log={editing}
        initialName={name}
        onClose={() => { setSheetOpen(false); setEditing(null); }}
        onDeleted={deletedDose.remember}
      />
      <MedicationRenameSheet
        visible={renameOpen}
        name={name}
        onClose={() => setRenameOpen(false)}
        // This page is keyed by the old name, which no longer has any doses.
        onRenamed={newName => navigation.setParams({ medicationKey: medicationKey(newName) })}
      />
      <ScrollToTopButton {...scrollTop.buttonProps} />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  dimmed: { opacity: 0.45 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  trend: { ...rowMeta(colors), marginTop: spacing.smd },
  statRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  statCell: {
    flex: 1,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
  },
  statValue: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
  statLabel: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs, textAlign: 'center' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginBottom: spacing.lg },
  showMoreRow: { justifyContent: 'flex-start' },
  panelHeading: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xsm },
  // The card has no horizontal padding (rows carry their own), so the field needs its own inset.
  amountField: { marginHorizontal: spacing.md },
  // No lineHeight on a TextInput; a taller minimum is what makes it read as a text area.
  instructionsInput: {
    marginHorizontal: spacing.md, marginTop: spacing.sm, minHeight: 88,
    paddingHorizontal: spacing.smd, paddingVertical: spacing.smd,
    backgroundColor: colors.bgTertiary, borderRadius: radius.sm, color: colors.text, fontSize: font.md,
  },
  instructionsHint: {
    color: colors.textSecondary, fontSize: font.sm,
    paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.sm,
  },
  usualChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  usualChip: { backgroundColor: colors.bgTertiary, borderRadius: radius.sm, paddingHorizontal: spacing.smd, paddingVertical: spacing.xsm },
  usualChipText: { color: colors.text, fontSize: font.sm },
  panelActions: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xs, marginTop: spacing.xs },
  amountActions: { justifyContent: 'flex-start' },
  sectionTitle: { ...sectionHead(colors), marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  formCard: { paddingHorizontal: 0, paddingVertical: spacing.sm },
  listCard: { paddingVertical: 0 },
  stripInner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  stripCol: { flex: 1, alignItems: 'center' },
  barTrack: { width: 12, height: BAR_HEIGHT, justifyContent: 'flex-end' },
  bar: { width: 12, borderRadius: 4, backgroundColor: colors.accent },
  barLabel: { marginTop: 4, color: colors.textTertiary, fontSize: font.xxs, fontWeight: fontWeight.medium },
  countRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs },
  countLabel: { flex: 1, fontSize: font.sm, color: colors.text },
  countValue: { fontSize: font.sm, color: colors.textSecondary, fontWeight: fontWeight.medium },
  fieldRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingTop: spacing.sm,
  },
  fieldLabel: { color: colors.text, fontSize: font.md, flexShrink: 1 },
  toggleDisabled: { opacity: 0.4 },
  fieldHint: {
    color: colors.textSecondary, fontSize: font.sm,
    paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.sm,
  },
  fieldNote: {
    color: colors.textSecondary, fontSize: font.sm, lineHeight: 19,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  segments: { paddingHorizontal: spacing.md },
  unitRow: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  supplyFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  supplyLeft: { flex: 1, fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
  firstRow: { borderTopWidth: 0 },
  doseRow: {
    paddingVertical: spacing.smd,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  doseWhen: { fontSize: font.md, color: colors.text },
  doseMeta: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.xxs },
});
