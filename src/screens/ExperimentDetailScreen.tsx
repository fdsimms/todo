import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { format } from 'date-fns/format';
import { useExperimentStore } from '../store/useExperimentStore';
import { useMilestoneStore } from '../store/useMilestoneStore';
import { useMoodStore } from '../store/useMoodStore';
import { useTaskStore } from '../store/useTaskStore';
import { useColors, useHeaderColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { rowMeta, rowTitle, sectionHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate, getCurrentDayStart, getLogicalToday } from '../utils/dateUtils';
import { BUTTON_LABEL } from '../copy/shared';
import { moodBarFraction } from '../utils/moodInsights';
import {
  canStop,
  experimentProgress,
  experimentResult,
  overlappingChanges,
  ratingAverageLine,
  severityAverageLine,
  symptomRate,
  type ExperimentSymptomRead,
} from '../utils/experiments';
import { startPlannedExperiment } from '../utils/experimentStart';
import { experimentStartedMessage } from '../utils/experimentLink';
import { WhenPicker } from '../components/WhenPicker';
import { InlineAction } from '../components/InlineAction';
import { DetailHeader } from '../components/DetailHeader';
import { EmptyState } from '../components/EmptyState';
import { ContrastBars } from '../components/ContrastBars';
import { ExperimentSheet } from '../components/ExperimentSheet';
import { ExperimentPhotos } from '../components/ExperimentPhotos';
import { tracksPhotos } from '../utils/experimentPhotos';
import { LazySheet } from '../components/LazySheet';
import { SegmentedControl } from '../components/SegmentedControl';
import { firstMoodEntries } from '../utils/moodLog';
import { HelpText } from '../components/HelpText';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { HoverTouchable } from '../components/HoverTouchable';

type RootStackParamList = {
  ExperimentDetail: { experimentId: string };
};

function days(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

function shortDay(dayKey: string): string {
  return format(dayKeyToDate(dayKey), 'MMM d');
}

/**
 * One experiment: how far along it is, and mood and symptoms during it against
 * the same number of days before it. See `docs/arch/mood-log.md`,
 * "Experiments", and `src/utils/experiments.ts` for the read and its gates.
 *
 * Symptoms come in two groups on purpose. The ones picked in advance are what
 * the experiment was set up to test; every other symptom with enough days is
 * shown under them, labeled as not what it was set up to test, because a
 * dozen compared after the fact will always turn up one that looks different
 * by chance.
 *
 * Everything that might also explain a difference (a milestone in either
 * stretch, another experiment overlapping it) is named at the bottom rather
 * than left for the reader to remember.
 */
export function ExperimentDetailScreen() {
  const navigation = useNavigation<{ goBack: () => void }>();
  const route = useRoute<RouteProp<RootStackParamList, 'ExperimentDetail'>>();
  const id = route.params.experimentId;
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const colors = useColors();
  const onField = useHeaderColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const experiments = useExperimentStore(s => s.experiments);
  const milestones = useMilestoneStore(s => s.milestones);
  const logs = useMoodStore(s => s.logs);
  const experiment = experiments.find(e => e.id === id) ?? null;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pickingStart, setPickingStart] = useState(false);
  // Read every entry, or only each day's first with a mood (firstMoodEntries).
  const [firstOfDayOnly, setFirstOfDayOnly] = useState(false);
  const allTasks = useTaskStore(s => s.tasks);
  const startTasks = useMemo(
    () => allTasks.filter(t => t.experimentId === id && !t.completed && !t.archived),
    [allTasks, id],
  );
  const stopExperiment = useExperimentStore(s => s.stopExperiment);

  const todayKey = dayKeyOf(getCurrentDayStart());
  const result = useMemo(
    () => (experiment ? experimentResult(experiment, firstOfDayOnly ? firstMoodEntries(logs) : logs, todayKey) : null),
    [experiment, logs, todayKey, firstOfDayOnly],
  );
  const changes = useMemo(
    () => (experiment ? overlappingChanges(experiment, milestones, experiments, todayKey) : []),
    [experiment, milestones, experiments, todayKey],
  );

  if (!experiment || !result) {
    // Deleted from its own sheet, or on another phone while this was open.
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <DetailHeader title="" onBack={() => navigation.goBack()} />
        <EmptyState icon="flask-outline" title="This experiment is gone" subtitle="It was deleted." />
      </View>
    );
  }

  const { span, status } = result;
  const progress = experimentProgress(experiment, todayKey);
  const comparedTo = span ? `the ${days(span.lengthDays)} before it started` : 'the days before it starts';

  const startToday = (startDate?: Date) => {
    haptics.tap();
    const started = startPlannedExperiment(experiment.id, startDate ? { startDate } : {});
    if (started) Alert.alert('Experiment started', experimentStartedMessage(started));
  };
  const stopNow = () => {
    haptics.tap();
    Alert.alert(
      'Stop this experiment?',
      'Its last day becomes today, and it is compared with the same number of days before it started.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Stop', style: 'destructive', onPress: () => stopExperiment(experiment.id, getLogicalToday()) },
      ],
    );
  };

  const statCells = !span
    ? []
    : status === 'running'
    ? [
      { value: `Day ${progress.day}`, label: progress.of === null ? 'no end set' : `of ${progress.of}` },
      { value: shortDay(span.startKey), label: 'Started' },
      { value: experiment.endDate ? shortDay(span.endKey) : 'Open', label: experiment.endDate ? 'Ends' : 'Until stopped' },
    ]
    : status === 'upcoming'
      ? [
        { value: shortDay(span.startKey), label: 'Starts' },
        { value: shortDay(span.endKey), label: 'Ends' },
        { value: String(span.lengthDays), label: span.lengthDays === 1 ? 'Day' : 'Days' },
      ]
      : [
        { value: shortDay(span.startKey), label: 'Started' },
        { value: shortDay(span.endKey), label: 'Ended' },
        { value: String(span.lengthDays), label: span.lengthDays === 1 ? 'Day' : 'Days' },
      ];

  const symptomBars = (row: ExperimentSymptomRead, i: number) => {
    if (!row.comparable) {
      const why = row.firstLoggedKey === null
        ? 'Not logged yet, so there’s nothing to compare.'
        : row.firstLoggedKey > (span?.baselineFromKey ?? '')
          ? `First logged ${shortDay(row.firstLoggedKey)}, so there aren’t enough days to compare yet.`
          : 'Not enough days logged to compare yet.';
      return (
        <View key={row.key} style={i > 0 ? styles.rowGap : undefined} accessible accessibilityLabel={`${row.name}. ${why}`}>
          <Text style={styles.rowLabel}>{row.name}</Text>
          <Text style={styles.rowDetail}>{why}</Text>
        </View>
      );
    }
    // The slider's 0 to 10 average is its own line: a different scale from the three levels, never merged with them.
    const severityLine = [severityAverageLine(row.before, row.during), ratingAverageLine(row.before, row.during)]
      .filter((line): line is string => line !== null).join('\n') || undefined;
    const beforeText = `${row.before.daysWith} of ${days(row.before.loggedDays)}`;
    const duringText = `${row.during.daysWith} of ${days(row.during.loggedDays)}`;
    return (
      <ContrastBars
        key={row.key}
        first={i === 0}
        wide
        label={row.name}
        detail={severityLine}
        withLabel="Before"
        withoutLabel="During"
        withFraction={symptomRate(row.before)}
        withoutFraction={symptomRate(row.during)}
        withText={beforeText}
        withoutText={duringText}
        accessibilityLabel={`${row.name}: logged on ${beforeText} you logged before, and ${duringText} during.${severityLine ? ` ${severityLine}.` : ''}`}
      />
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <DetailHeader
        title={experiment.label}
        onBack={() => navigation.goBack()}
        actions={
          <HoverTouchable
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setSheetOpen(true); }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Edit experiment"
          >
            <Ionicons name="create-outline" size={iconSize.md} color={onField.text} />
          </HoverTouchable>
        }
      />

      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom + spacing.xl, scrollTop.clearance) }]}
      >
        {status === 'planned' && (
          <View style={styles.card}>
            <Text style={styles.noteLabel}>Planned</Text>
            <Text style={styles.pending}>
              Nothing is compared until it starts. Once it does, your mood and symptoms during it are
              compared with {experiment.days ? `the ${days(experiment.days)}` : 'the same number of days'} before the day you start it.
            </Text>
            <View style={styles.startActions}>
              <HoverTouchable
                style={styles.startButton}
                activeOpacity={interaction.activeOpacity}
                onPress={() => startToday()}
                accessibilityRole="button"
                accessibilityLabel={`Start ${experiment.label} today`}
              >
                <Text style={styles.startButtonText}>Start today</Text>
              </HoverTouchable>
              <InlineAction label="Started earlier" icon="calendar-outline" variant="neutral" onPress={() => { haptics.tap(); setPickingStart(true); }} style={styles.startedEarlier} />
            </View>
          </View>
        )}

        {status === 'running' && canStop(experiment, todayKey) && (
          <View style={styles.stopRow}>
            <InlineAction label="Stop experiment" icon="stop-circle-outline" variant="neutral" onPress={stopNow} />
          </View>
        )}

        {statCells.length > 0 && <View style={styles.statRow}>
          {statCells.map(cell => (
            <View key={cell.label} style={styles.statCell} accessible accessibilityLabel={`${cell.label} ${cell.value}`}>
              <Text style={styles.statValue}>{cell.value}</Text>
              <Text style={styles.statLabel}>{cell.label}</Text>
            </View>
          ))}
        </View>}

        {experiment.note && (
          <View style={styles.card}>
            <Text style={styles.noteLabel}>What you expected</Text>
            <Text style={styles.note}>{experiment.note}</Text>
          </View>
        )}

        {tracksPhotos(experiment) && <ExperimentPhotos experiment={experiment} todayKey={todayKey} />}

        {status === 'planned' ? (
          <>
            <Text style={styles.sectionTitle}>Watching</Text>
            <View style={styles.card}>
              {experiment.symptoms.length === 0
                ? <Text style={styles.pending}>No symptoms picked. Your mood is always compared.</Text>
                : experiment.symptoms.map((name, i) => <Text key={name} style={[styles.rowLabel, i > 0 && styles.rowGap]}>{name}</Text>)}
            </View>
            {startTasks.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>Started by</Text>
                <View style={styles.card}>
                  {startTasks.map((t, i) => (
                    <View key={t.id} style={i > 0 ? styles.rowGap : undefined}>
                      <Text style={styles.rowLabel}>{t.title}</Text>
                      <Text style={styles.rowDetail}>Checked off when you start it from here or from the task.</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        ) : status === 'upcoming' && span ? (
          <View style={styles.card}>
            <Text style={styles.pending}>
              Starts {format(dayKeyToDate(span.startKey), 'EEEE, MMMM d')}. Once it has a few days
              logged, your mood and symptoms during it will show here against {comparedTo}.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.readFrom}>
              <SegmentedControl
                options={[
                  { value: false, label: 'All check-ins' },
                  { value: true, label: 'First of each day' },
                ]}
                value={firstOfDayOnly}
                onChange={setFirstOfDayOnly}
                label="Read from"
              />
              <HelpText style={styles.caption}>
                {firstOfDayOnly
                  ? 'Each day is read from its earliest entry with a mood, so mornings are compared with mornings. Entries without a mood are left out.'
                  : 'Every entry counts, and a day’s symptoms are read at the worst they got.'}
              </HelpText>
            </View>

            <Text style={styles.sectionTitle}>Mood</Text>
            <View style={styles.card}>
              {result.mood ? (
                <>
                  <ContrastBars
                    first
                    label="Average mood"
                    withLabel="Before"
                    withoutLabel="During"
                    withFraction={moodBarFraction(result.mood.moodBefore)}
                    withoutFraction={moodBarFraction(result.mood.moodDuring)}
                    withText={result.mood.moodBefore.toFixed(1)}
                    withoutText={result.mood.moodDuring.toFixed(1)}
                    accessibilityLabel={`Average mood ${result.mood.moodBefore.toFixed(1)} over ${days(result.mood.beforeDays)} before, ${result.mood.moodDuring.toFixed(1)} over ${days(result.mood.duringDays)} during`}
                  />
                  <HelpText style={styles.caption}>
                    Your average mood on the {days(result.mood.beforeDays)} you logged one in {comparedTo},
                    and the {days(result.mood.duringDays)} {status === 'running' ? 'so far' : 'during it'}.
                  </HelpText>
                </>
              ) : (
                <Text style={styles.pending}>
                  Not enough days with a mood logged to compare yet. So far: {days(result.loggedDaysBefore)} logged
                  before it started, {days(result.loggedDaysDuring)} during.
                </Text>
              )}
            </View>

            <Text style={styles.sectionTitle}>Symptoms</Text>
            <View style={styles.card}>
              {result.picked.length === 0 ? (
                <Text style={styles.pending}>No symptoms picked to watch. Edit the experiment to pick some.</Text>
              ) : (
                result.picked.map(symptomBars)
              )}
              {result.picked.some(r => r.comparable) && (
                <Text style={styles.caption}>
                  How many of the days you logged had each symptom, and its average severity on those days.
                  This compares two stretches of time and can’t show what caused a difference.
                </Text>
              )}
            </View>

            {result.others.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>Other symptoms</Text>
                <View style={styles.card}>
                  {result.others.map(symptomBars)}
                  <Text style={styles.caption}>
                    You didn’t pick these as what this experiment was meant to change. With several
                    symptoms compared, one can look different by chance.
                  </Text>
                </View>
              </>
            )}
          </>
        )}

        {changes.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Also changed in this stretch</Text>
            <View style={styles.changes}>
              {changes.map((change, i) => (
                <View
                  key={`${change.kind}:${change.id}`}
                  style={[styles.changeRow, i > 0 && styles.changeRule]}
                  accessible
                  accessibilityLabel={`${change.kind === 'milestone' ? 'Milestone' : 'Experiment'}: ${change.label}, ${format(dayKeyToDate(change.dayKey), 'MMMM d')}`}
                >
                  <Text style={styles.changeName}>{change.label}</Text>
                  <Text style={styles.changeMeta}>
                    {change.kind === 'milestone' ? 'Milestone' : 'Experiment starting'} {shortDay(change.dayKey)}
                  </Text>
                </View>
              ))}
              <Text style={styles.caption}>
                Dated inside this experiment or the days it’s compared with, so it may account for
                some of a difference.
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      <WhenPicker
        visible={pickingStart}
        value={getLogicalToday()}
        title="First day"
        showTimeOfDay={false}
        showSuggest={false}
        onConfirm={picked => { setPickingStart(false); if (picked) startToday(picked); }}
        onCancel={() => setPickingStart(false)}
      />
      <LazySheet open={sheetOpen}>
        <ExperimentSheet
          visible={sheetOpen}
          experiment={experiment}
          onClose={() => setSheetOpen(false)}
        />
      </LazySheet>
      <ScrollToTopButton {...scrollTop.buttonProps} />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  statRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg },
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
  sectionTitle: { ...sectionHead(colors), marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  startActions: { marginTop: spacing.md, gap: spacing.sm, alignItems: 'stretch' },
  startedEarlier: { alignSelf: 'flex-end', marginTop: spacing.xs },
  startButton: {
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
    paddingVertical: spacing.smd,
    alignItems: 'center',
  },
  startButtonText: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.onAccent },
  stopRow: { alignItems: 'flex-end', marginBottom: spacing.md },
  noteLabel: { fontSize: font.xs, color: colors.textSecondary, marginBottom: spacing.xs },
  note: { fontSize: font.md, color: colors.text, lineHeight: 20 },
  pending: { fontSize: font.sm, color: colors.textSecondary, lineHeight: 20 },
  caption: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.sm },
  rowGap: { marginTop: spacing.md },
  changes: { marginBottom: spacing.lg },
  changeRow: { paddingVertical: spacing.smd },
  changeRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  changeName: { ...rowTitle(colors) },
  changeMeta: { ...rowMeta(colors) },
  readFrom: { marginBottom: spacing.md },
  rowLabel: { fontSize: font.sm, color: colors.text },
  rowDetail: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs },
});
