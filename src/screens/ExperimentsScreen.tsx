// Experiments (a stretch of days compared with the same number before it) and milestones (one
// day, compared before and after), the two "I changed something" markers on the mood log.
// A Health hub pill, split out of MoodScreen so that screen stays short; each experiment's
// read is its own page (ExperimentDetailScreen). See docs/arch/mood-log.md, "Experiments".
import { useMemo, useState } from 'react';
import { Alert, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { format } from 'date-fns/format';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Milestone } from '../types';
import { useMoodStore } from '../store/useMoodStore';
import { useMilestoneStore } from '../store/useMilestoneStore';
import { useExperimentStore } from '../store/useExperimentStore';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, iconSize, interaction, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate, getCurrentDayStart } from '../utils/dateUtils';
import { buildMoodDays, milestoneMoodContrast, moodBarFraction } from '../utils/moodInsights';
import {
  describeLength, describeProgress, experimentProgress, experimentResult, experimentSpan,
  experimentStatus, experimentSummary, sortExperimentsForList,
} from '../utils/experiments';
import { startPlannedExperiment } from '../utils/experimentStart';
import { experimentStartedMessage } from '../utils/experimentLink';
import { ScreenHeader } from '../components/ScreenHeader';
import { SectionHeading } from '../components/SectionHeading';
import { ProgressBar } from '../components/ProgressBar';
import { FactLines } from '../components/FactLines';
import { HubPills } from '../components/HubPills';
import { InlineAction } from '../components/InlineAction';
import { ContrastBars } from '../components/ContrastBars';
import { SegmentedControl } from '../components/SegmentedControl';
import { firstMoodEntries } from '../utils/moodLog';
import { LazySheet } from '../components/LazySheet';
import { MilestoneSheet } from '../components/MilestoneSheet';
import { ExperimentSheet } from '../components/ExperimentSheet';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';

/** The status groups an experiment's row is filed under, in the order they read. */
const EXPERIMENT_GROUPS = [
  { title: 'Running', statuses: ['running'] },
  { title: 'Planned', statuses: ['upcoming', 'planned'] },
  { title: 'Finished', statuses: ['finished'] },
] as const;

/**
 * Experiments grouped by where they are (running, planned, finished), then milestones.
 *
 * Every experiment is listed whatever its data says, and its read lives on its own page. A
 * finished one says how it came out in its row, so the list answers "did it help" without a tap.
 * Milestones are the same idea with no end date: each names one split point, so every row is
 * computed independently rather than sliced from one ranked list.
 */
export function ExperimentsScreen() {
  const pullSearch = usePullToSearch();
  const navigation = useNavigation<{ navigate: (screen: string, params?: object) => void }>();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();

  const logs = useMoodStore(s => s.logs);
  const milestones = useMilestoneStore(s => s.milestones);
  const experiments = useExperimentStore(s => s.experiments);
  const tasks = useTaskStore(s => s.tasks);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const todayKey = dayKeyOf(getCurrentDayStart());

  const [milestoneSheetOpen, setMilestoneSheetOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<Milestone | null>(null);
  const [experimentSheetOpen, setExperimentSheetOpen] = useState(false);
  // Milestones read every entry, or only each day's first with a mood (firstMoodEntries).
  const [firstOfDayOnly, setFirstOfDayOnly] = useState(false);

  // Mood only: a milestone's contrast reads the mood on each side of its date.
  const days = useMemo(
    () => buildMoodDays(firstOfDayOnly ? firstMoodEntries(logs) : logs, tasks, dayResetTime, [], null, []),
    [logs, tasks, dayResetTime, firstOfDayOnly],
  );
  const milestoneRows = useMemo(
    () => milestones.map(milestone => ({
      milestone,
      contrast: milestoneMoodContrast(days, dayKeyOf(new Date(milestone.date))),
    })),
    [days, milestones],
  );
  const compared = milestoneRows.flatMap(({ milestone, contrast }) => (contrast ? [{ milestone, contrast }] : []));
  const notCompared = milestoneRows.filter(row => !row.contrast);
  const experimentRows = useMemo(
    () => sortExperimentsForList(experiments, todayKey).map(experiment => {
      const status = experimentStatus(experiment, todayKey);
      const span = experimentSpan(experiment, todayKey);
      const progress = experimentProgress(experiment, todayKey);
      // A line each.
      const meta = !span
        ? [experiment.days ? describeLength(experiment.days) : 'Until you stop it', 'Not started']
        : status === 'running'
          ? [`Day ${describeProgress(progress)}`, experiment.endDate ? `Ends ${format(dayKeyToDate(span.endKey), 'MMM d')}` : 'Until you stop it']
          : status === 'upcoming'
            ? [`Starts ${format(dayKeyToDate(span.startKey), 'MMM d')}`, describeLength(span.lengthDays)]
            : [`Finished ${format(dayKeyToDate(span.endKey), 'MMM d')}`, describeLength(span.lengthDays)];
      const summary = status === 'finished'
        ? experimentSummary(experimentResult(experiment, logs, todayKey)) ?? 'Not enough days logged to compare.'
        : null;
      return { experiment, status, progress, meta, summary };
    }),
    [experiments, logs, todayKey],
  );

  const openNewExperiment = () => { haptics.tap(); setExperimentSheetOpen(true); };
  const openNewMilestone = () => { haptics.tap(); setEditingMilestone(null); setMilestoneSheetOpen(true); };
  const openEditMilestone = (milestone: Milestone) => {
    haptics.tap();
    setEditingMilestone(milestone);
    setMilestoneSheetOpen(true);
  };
  const closeMilestoneSheet = () => { setMilestoneSheetOpen(false); setEditingMilestone(null); };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Experiments"
        actions={[{
          icon: 'add-circle-outline' as const,
          onPress: openNewExperiment,
          accessibilityLabel: 'New experiment',
        }]}
      />
      <HubPills hub="health" active="Experiments" />

      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        refreshControl={pullSearch.refreshControl}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(tabBarHeight + spacing.xl, scrollTop.clearance) }]}
      >
        {experimentRows.length === 0 ? (
          <>
            <SectionHeading title="Experiments" />
            <View style={styles.block}>
              <Text style={styles.meta}>
                Try a change for a set number of days (cutting out caffeine, an earlier
                bedtime) and compare your mood and symptoms during it with the same number
                of days before it.
              </Text>
              <InlineAction label="New experiment" onPress={openNewExperiment} surface="page" style={styles.add} />
            </View>
          </>
        ) : (
          EXPERIMENT_GROUPS.map(group => {
            const rows = experimentRows.filter(row => (group.statuses as readonly string[]).includes(row.status));
            if (rows.length === 0) return null;
            return (
              <View key={group.title}>
                <SectionHeading title={group.title} />
                {rows.map(({ experiment, status, progress, meta, summary }, i) => (
                  <TouchableOpacity
                    key={experiment.id}
                    style={[styles.row, i > 0 && styles.rule]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); navigation.navigate('ExperimentDetail', { experimentId: experiment.id }); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${experiment.label}, ${meta.join(', ')}${summary ? `. ${summary}` : ''}`}
                  >
                    <View style={styles.rowText}>
                      <Text style={styles.name} numberOfLines={2}>{experiment.label}</Text>
                      <FactLines style={styles.meta} facts={meta} />
                      {status === 'planned' && experiment.symptoms.length > 0 && (
                        <Text style={styles.meta}>Watching {experiment.symptoms.join(', ')}</Text>
                      )}
                      {summary && <Text style={styles.summary}>{summary}</Text>}
                      {status === 'running' && progress.of !== null && (
                        <ProgressBar progress={progress.day / progress.of} height={4} decorative trackColor={colors.separator} style={styles.progress} />
                      )}
                      {status === 'planned' && (
                        <InlineAction
                          label="Start today"
                          surface="page"
                          style={styles.add}
                          onPress={() => {
                            haptics.tap();
                            const started = startPlannedExperiment(experiment.id);
                            if (started) Alert.alert('Experiment started', experimentStartedMessage(started));
                          }}
                          accessibilityLabel={`Start ${experiment.label} today`}
                        />
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            );
          })
        )}

        <SectionHeading title="Milestones" />
        {milestoneRows.length === 0 && (
          <Text style={[styles.meta, styles.block]}>
            Mark the day something changed (starting a medicine, a new
            job) and compare your mood before and after it.
          </Text>
        )}
        {compared.length > 0 && (
          <View style={styles.card}>
            <SegmentedControl
              options={[
                { value: false, label: 'All check-ins' },
                { value: true, label: 'First of each day' },
              ]}
              value={firstOfDayOnly}
              onChange={setFirstOfDayOnly}
              label="Read from"
            />
            <View style={styles.contrasts}>
              {compared.map(({ milestone, contrast }, i) => (
                <ContrastBars
                  key={milestone.id}
                  first={i === 0}
                  label={milestone.label}
                  withLabel="Before"
                  withoutLabel="After"
                  withFraction={moodBarFraction(contrast.moodBefore)}
                  withoutFraction={moodBarFraction(contrast.moodAfter)}
                  withText={contrast.moodBefore.toFixed(1)}
                  withoutText={contrast.moodAfter.toFixed(1)}
                  onPress={() => openEditMilestone(milestone)}
                  accessibilityLabel={`${milestone.label}, average mood ${contrast.moodBefore.toFixed(1)} before ${format(new Date(milestone.date), 'MMMM d')}, ${contrast.moodAfter.toFixed(1)} on and after`}
                />
              ))}
            </View>
            <Text style={styles.chartCaption}>
              Average mood before a milestone’s date, against on and after it.
              {firstOfDayOnly ? ' Each day is read from its earliest entry with a mood.' : ''}
            </Text>
          </View>
        )}
        {notCompared.map(({ milestone }, i) => (
          <TouchableOpacity
            key={milestone.id}
            style={[styles.row, i > 0 && styles.rule]}
            activeOpacity={interaction.activeOpacity}
            onPress={() => openEditMilestone(milestone)}
            accessibilityRole="button"
            accessibilityLabel={`${milestone.label}, ${format(new Date(milestone.date), 'MMMM d, yyyy')}, not enough days logged yet to compare`}
          >
            <View style={styles.rowText}>
              <Text style={styles.name} numberOfLines={1}>{milestone.label}</Text>
              <Text style={styles.meta}>{format(new Date(milestone.date), 'MMM d, yyyy')}</Text>
              <Text style={styles.meta}>Not enough days yet</Text>
            </View>
            <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
          </TouchableOpacity>
        ))}
        <View style={styles.block}>
          <InlineAction
            label="Add milestone"
            onPress={openNewMilestone}
            variant={milestoneRows.length > 0 ? 'neutral' : 'accent'}
            surface="page"
            style={styles.add}
          />
        </View>
      </ScrollView>

      <LazySheet open={milestoneSheetOpen}>
        <MilestoneSheet
          visible={milestoneSheetOpen}
          milestone={editingMilestone}
          onClose={closeMilestoneSheet}
        />
      </LazySheet>
      <LazySheet open={experimentSheetOpen}>
        <ExperimentSheet
          visible={experimentSheetOpen}
          experiment={null}
          onClose={() => setExperimentSheetOpen(false)}
        />
      </LazySheet>
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  scrollContent: {},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  rowText: { flex: 1, minWidth: 0 },
  name: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
  // A finished experiment's result.
  summary: { ...rowMeta(colors), color: colors.text, marginTop: spacing.xs },
  progress: { marginTop: spacing.sm },
  // What a section says or offers in place of a row.
  block: { paddingHorizontal: spacing.md },
  add: { alignSelf: 'flex-start', marginTop: spacing.smd },
  // The milestones with enough days on each side to compare: one figure, so a card.
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs,
  },
  contrasts: { marginTop: spacing.md },
  chartCaption: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.sm },
});
