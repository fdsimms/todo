import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { navigationRef } from '../navigation/navigationRef';
import { format } from 'date-fns/format';
import { addDays } from 'date-fns/addDays';
import { useSettingsStore } from '../store/useSettingsStore';
import { useHealthStore, SLEEP_HISTORY_DAYS } from '../store/useHealthStore';
import { useDemoStore } from '../store/useDemoStore';
import { useMoodStore } from '../store/useMoodStore';
import { useTaskStore } from '../store/useTaskStore';
import { retentionCutoff } from '../utils/retention';
import { MIN_PAIRED_DAYS, buildMoodDays, healthFindings } from '../utils/moodInsights';
import { PageColors, useCardColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, iconSize, interaction, sectionCard, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate, getLogicalDayKey } from '../utils/dateUtils';
import { navigateToSettingsEntry } from '../navigation/openSettings';
import { openHealthApp } from '../utils/healthBridge';
import {
  averageSleepStages,
  formatClockMinutes,
  formatSleepDuration,
  nightsInWindow,
  sleepReadings,
  sleepSummary,
  stagedNights,
  type SleepNight,
} from '../utils/sleepLog';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { HubPills } from '../components/HubPills';
import { CardSection } from '../components/CardSection';
import { EmptyState } from '../components/EmptyState';
import { WideScroll, WideSpan } from '../components/WideScroll';
import { SegmentedControl } from '../components/SegmentedControl';
import { PressableScale } from '../components/PressableScale';
import {
  SleepChartGhost, SleepHoursChart, SleepStageTimeline, SleepStagesBar, SleepStagesGhost, SleepTimesChart,
} from '../components/SleepChart';
import { GhostText, Skeleton } from '../components/Skeleton';
import { SleepGoalSheet } from '../components/SleepGoalSheet';
import { InlineAction } from '../components/InlineAction';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { useReadOnFocus } from '../hooks/useReadOnFocus';
import { ScrollToTopButton } from '../components/ScrollToTopButton';

/**
 * Sleep, as Apple Health recorded it: when each day's main sleep started and
 * ended, how long the day's sleep added up to, and how that sits against a
 * goal the person typed in.
 *
 * Built on the Weight screen's shape, for its reasons (`docs/arch/health-data.md`):
 * a window read from Health on focus and never stored, a range picker that
 * only re-slices what was read, and nothing to edit here because Health is the
 * record. The rules about what may be said live in `src/utils/sleepLog.ts`:
 * no score, no recommended amount, and no "last night", since a nap counts
 * toward its own day.
 */

type SleepRangeDays = 7 | 14 | 30 | 90;

const SLEEP_RANGES: { days: SleepRangeDays; label: string; spoken: string }[] = [
  { days: 7, label: '1W', spoken: 'week' },
  { days: 14, label: '2W', spoken: 'two weeks' },
  { days: 30, label: '1M', spoken: 'month' },
  { days: 90, label: '3M', spoken: 'three months' },
];

const DEFAULT_RANGE_DAYS: SleepRangeDays = 14;

const TIMES_CAPTION = 'Each bar is a day’s main stretch of sleep, from falling asleep (top) to waking (bottom). '
  + 'Blank days have nothing recorded. Touch and drag over the chart to see a day’s times.';
const HOURS_CAPTION = 'Time asleep recorded against each day, naps included.';
const FINDINGS_CAPTION = `Looks at the last ${SLEEP_HISTORY_DAYS} days. A night of sleep counts toward the day you woke up. `
  + 'A pattern here doesn’t mean one caused the other.';

export function SleepScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  // Everything this screen styles itself is on a card.
  const colors = useCardColors();
  const screenSettings = useScreenSettings('Sleep', 'Sleep settings');
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const healthReadEnabled = useSettingsStore(s => s.healthReadEnabled);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const goal = useSettingsStore(s => s.sleepGoalMinutes);
  const demoActive = useDemoStore(s => s.active);
  const allNights = useHealthStore(s => s.sleepNights);
  const loadingSleep = useHealthStore(s => s.loadingSleep);
  const refreshSleep = useHealthStore(s => s.refreshSleep);
  const moodLogs = useMoodStore(s => s.logs);
  const tasks = useTaskStore(s => s.tasks);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const completedRetentionDays = useSettingsStore(s => s.completedRetentionDays);

  const [goalOpen, setGoalOpen] = useState(false);
  const [rangeDays, setRangeDays] = useState<SleepRangeDays>(DEFAULT_RANGE_DAYS);
  // The page scroll is off while a finger is scrubbing a chart.
  const [scrubbing, setScrubbing] = useState(false);
  // The night the stage timeline shows; null means the latest one that has stages.
  const [stageDayKey, setStageDayKey] = useState<string | null>(null);
  const activeRange = SLEEP_RANGES.find(r => r.days === rangeDays) ?? SLEEP_RANGES[1];

  const readSettled = useReadOnFocus(healthReadEnabled, refreshSleep);

  const nights = allNights ?? [];
  const todayKey = getLogicalDayKey(new Date());
  const dayKeys = useMemo(() => {
    const today = dayKeyToDate(todayKey);
    return Array.from({ length: rangeDays }, (_, i) => dayKeyOf(addDays(today, i - (rangeDays - 1))));
  }, [todayKey, rangeDays]);
  const visible = useMemo(() => nightsInWindow(nights, rangeDays, todayKey), [nights, rangeDays, todayKey]);
  const summary = useMemo(() => sleepSummary(visible, goal), [visible, goal]);
  const stageAverage = useMemo(() => averageSleepStages(visible), [visible]);
  const latest: SleepNight | null = nights.length > 0 ? nights[nights.length - 1] : null;
  // Every night read, not only the zoomed range: stepping back is how a night
  // outside it is reached.
  const timelineNights = useMemo(() => stagedNights(nights), [nights]);
  const timelineIndex = useMemo(() => {
    const found = stageDayKey === null ? -1 : timelineNights.findIndex(n => n.dayKey === stageDayKey);
    return found >= 0 ? found : timelineNights.length - 1;
  }, [timelineNights, stageDayKey]);
  const timelineNight = timelineIndex >= 0 ? timelineNights[timelineIndex] : null;
  const stepTimeline = (by: -1 | 1) => {
    const next = timelineNights[timelineIndex + by];
    if (!next) return;
    haptics.tap();
    setStageDayKey(next.dayKey);
  };

  // Sleep against what you got done and how you felt, over the whole read
  // window rather than the zoomed range: the comparison needs MIN_PAIRED_DAYS
  // days with both halves, which a week can't hold. The same pairing and copy
  // the Mood screen's MOVEMENT AND SLEEP card uses (`healthInsight`), fed this
  // screen's own nights so nothing reads Health twice. A pairing short of
  // enough days drops out rather than rendering empty.
  const completionsKnownFrom = useMemo(() => {
    const cutoff = retentionCutoff(completedRetentionDays, new Date(), dayResetTime);
    return cutoff === null ? null : dayKeyOf(cutoff);
  }, [completedRetentionDays, dayResetTime]);
  const findings = useMemo(() => {
    if (nights.length === 0) return [];
    const days = buildMoodDays(moodLogs, tasks, dayResetTime, sleepReadings(nights), completionsKnownFrom);
    return healthFindings(days, ['sleepHours']);
  }, [nights, moodLogs, tasks, dayResetTime, completionsKnownFrom]);

  const openGoal = () => { haptics.tap(); setGoalOpen(true); };

  // Never read, and a read that could still bring something. Once one has come
  // back empty, a later visit keeps saying so while it looks again.
  const reading = healthReadEnabled && !demoActive && allNights === null && (loadingSleep || !readSettled);

  const header = (
    <>
      <ScreenHeader
        title="Sleep"
        subtitle={latest ? `${formatSleepDuration(latest.minutes)} ${relativeDay(latest.dayKey, todayKey)}` : undefined}
        subtitleGhost={reading ? `${formatSleepDuration(443)} today` : undefined}
        actions={withScreenSettings(!healthReadEnabled || demoActive ? [] : [
          {
            icon: 'target' as const,
            onPress: openGoal,
            active: goal !== null,
            accessibilityLabel: goal === null ? 'Set a sleep goal' : 'Edit your sleep goal',
          },
        ], screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <HubPills hub="health" active="Sleep" />
    </>
  );

  // Demo mode never reads Health, so this is checked before the switch below,
  // which can still be on inside the demo database (WeightScreen's order).
  if (demoActive) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <EmptyState
          icon="moon-outline"
          title="Not available in demo mode"
          subtitle="Demo mode doesn’t read Apple Health. Leave demo mode to see your own sleep."
          bottomOffset={tabBarHeight}
        />
        </PageColors>
      </View>
    );
  }

  if (!healthReadEnabled) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <EmptyState
          icon="moon-outline"
          title="Apple Health is off"
          subtitle="Turn on Read Apple Health in Settings to see your sleep here. Sleep already in Health shows up right away."
          actionLabel="Open Settings"
          onAction={() => { haptics.tap(); navigateToSettingsEntry(navigationRef, 'healthRead'); }}
          bottomOffset={tabBarHeight}
        />
        </PageColors>
      </View>
    );
  }

  // Both also on screen while Health is being read, so they are written once.
  const rangeRow = (
    <View style={styles.rangeRow}>
      <SegmentedControl
        options={SLEEP_RANGES.map(r => ({
          value: r.days,
          label: r.label,
          accessibilityLabel: `Show the last ${r.spoken}`,
        }))}
        value={rangeDays}
        onChange={next => setRangeDays(next)}
        label="Chart range"
        surface="page"
      />
    </View>
  );
  const healthLink = (
    <WideSpan>
      {/* Nothing here is kept, so there is nothing to edit or delete on this
          screen; correcting a night happens in Health, beside whatever
          recorded it. Same door the Weight screen opens. */}
      <CardSection>
      <TouchableOpacity
        style={styles.healthLinkRow}
        activeOpacity={interaction.activeOpacity}
        onPress={() => { haptics.tap(); void openHealthApp(); }}
        accessibilityRole="button"
        accessibilityLabel="Open the Health app"
        accessibilityHint="View or correct your sleep in Apple Health, where it is kept"
      >
        <Ionicons name="heart-outline" size={iconSize.sm} color={colors.textSecondary} />
        <Text style={styles.healthLinkText}>View or edit sleep in Health</Text>
        <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
      </TouchableOpacity>
      </CardSection>
    </WideSpan>
  );

  if (reading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <WideScroll
          cards
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: tabBarHeight + spacing.xl }}
        >
          {skeletonCards({ styles, rangeRow, dayKeys, hasGoal: goal !== null, use24Hour })}
          {healthLink}
        </WideScroll>
        </PageColors>
        <SleepGoalSheet visible={goalOpen} onClose={() => setGoalOpen(false)} />
      </View>
    );
  }

  if (nights.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <EmptyState
          icon="moon-outline"
          title="No sleep recorded"
          // A refused read and an empty one are the same answer from Health.
          // Sleep was added to the read list after steps, and the app never
          // asks again on its own, so an install that allowed steps earlier
          // gets no sleep until the access row is tapped. The button goes there.
          subtitle={`Nothing recorded in the last ${SLEEP_HISTORY_DAYS} days, or Health isn’t sharing sleep. If you allowed access before sleep was added, check Health access in Settings.`}
          actionLabel="Check Health access"
          onAction={() => { haptics.tap(); navigateToSettingsEntry(navigationRef, 'healthAccess'); }}
          bottomOffset={tabBarHeight}
        />
        </PageColors>
        <SleepGoalSheet visible={goalOpen} onClose={() => setGoalOpen(false)} />
      </View>
    );
  }

  const rangePhrase = `last ${activeRange.spoken}`;
  const extraMinutes = latest ? latest.minutes - latest.mainMinutes : 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {header}
      <PageColors>
      <WideScroll
        cards
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        refreshControl={pullSearch.refreshControl}
        style={styles.scroll}
        scrollEnabled={!scrubbing}
        contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + spacing.xl, scrollTop.clearance) }}
      >
        {latest && (
          <WideSpan>
            <CardSection title="Most recent" tone="gold">
              <View
                style={styles.block}
                accessible
                accessibilityLabel={`Most recent sleep, ended ${relativeDay(latest.dayKey, todayKey)}: ${
                  formatClockMinutes(clock(latest.asleepAt), use24Hour)} to ${
                  formatClockMinutes(clock(latest.wokeAt), use24Hour)}, ${formatSleepDuration(latest.mainMinutes)} asleep.`}
              >
                <Text style={styles.latestDay}>Ended {relativeDay(latest.dayKey, todayKey)}</Text>
                <Text style={styles.latestRange}>
                  {formatClockMinutes(clock(latest.asleepAt), use24Hour)} to {formatClockMinutes(clock(latest.wokeAt), use24Hour)}
                </Text>
                <Text style={styles.finding}>{formatSleepDuration(latest.mainMinutes)} asleep</Text>
                {/* Rounded to whole minutes before comparing, so two figures
                    that print the same never claim a difference. */}
                {Math.round(extraMinutes) >= 1 && (
                  <Text style={styles.chartCaption}>
                    Plus {formatSleepDuration(extraMinutes)} at other times that day, {formatSleepDuration(latest.minutes)} in all.
                  </Text>
                )}
                {goal !== null && (
                  <Text style={styles.chartCaption}>{describeAgainstGoal(latest.minutes, goal)}</Text>
                )}
                {latest.stages !== null && (
                  <View style={styles.stages}>
                    <SleepStagesBar stages={latest.stages} label="Most recent sleep" />
                  </View>
                )}
              </View>
            </CardSection>
          </WideSpan>
        )}

        <WideSpan>
          {rangeRow}

          <CardSection>
          <View style={styles.statRow}>
            <Stat
              styles={styles}
              value={summary.averageMinutes === null ? '—' : formatShortDuration(summary.averageMinutes)}
              label="Average asleep"
              accessibilityLabel={summary.averageMinutes === null
                ? `Average asleep, nothing recorded in the ${rangePhrase}`
                : `Average asleep over the ${rangePhrase}, ${formatSleepDuration(summary.averageMinutes)}`}
            />
            <Stat
              styles={styles}
              value={summary.averageAsleepAt === null ? '—' : formatClockMinutes(summary.averageAsleepAt, use24Hour)}
              label="Fell asleep"
              accessibilityLabel={summary.averageAsleepAt === null
                ? 'Average time you fell asleep, too varied to average'
                : `Average time you fell asleep, ${formatClockMinutes(summary.averageAsleepAt, use24Hour)}`}
            />
            <Stat
              styles={styles}
              value={summary.averageWokeAt === null ? '—' : formatClockMinutes(summary.averageWokeAt, use24Hour)}
              label="Woke up"
              accessibilityLabel={summary.averageWokeAt === null
                ? 'Average time you woke up, too varied to average'
                : `Average time you woke up, ${formatClockMinutes(summary.averageWokeAt, use24Hour)}`}
            />
          </View>
          </CardSection>
        </WideSpan>

        {visible.length === 0 && (
          <CardSection>
            <View style={styles.block}>
              <Text style={styles.finding}>Nothing recorded in this range.</Text>
            </View>
          </CardSection>
        )}

        {visible.length > 0 && (
          <CardSection title="Sleep times by day" tone="blue">
            <View style={styles.block}>
              <SleepTimesChart dayKeys={dayKeys} nights={visible} use24Hour={use24Hour} onScrubChange={setScrubbing} />
              <Text style={styles.chartCaption}>
                {TIMES_CAPTION}
              </Text>
            </View>
          </CardSection>
        )}

        {visible.length > 0 && stageAverage !== null && (
          <CardSection title="Average stages" tone="purple">
            <View style={styles.block}>
              <SleepStagesBar stages={stageAverage.stages} label="Average" />
              <Text style={styles.chartCaption}>
                Average of the main stretch, over the {stageAverage.nights}{' '}
                {stageAverage.nights === 1 ? 'day' : 'days'} in this range that recorded stages.
                Stages come from Apple Watch; sleep tracked by the iPhone alone has none.
              </Text>
            </View>
          </CardSection>
        )}

        {visible.length > 0 && timelineNight !== null && timelineNight.stages !== null && (
          <CardSection title="Stages by night" tone="teal">
            <View style={styles.block}>
              <View style={styles.stepper}>
                <PressableScale
                  style={[styles.stepButton, timelineIndex === 0 && styles.stepButtonOff]}
                  hitSlop={5}
                  onPress={() => stepTimeline(-1)}
                  disabled={timelineIndex === 0}
                  accessibilityLabel="Earlier night"
                >
                  <Ionicons name="chevron-back" size={iconSize.md} color={colors.text} />
                </PressableScale>
                <View
                  style={styles.stepperTitle}
                  accessible
                  accessibilityLabel={`Ended ${relativeDay(timelineNight.dayKey, todayKey)}, ${
                    formatClockMinutes(clock(timelineNight.asleepAt), use24Hour)} to ${
                    formatClockMinutes(clock(timelineNight.wokeAt), use24Hour)}`}
                >
                  <Text style={styles.stepperDay}>Ended {relativeDay(timelineNight.dayKey, todayKey)}</Text>
                  <Text style={styles.stepperRange}>
                    {formatClockMinutes(clock(timelineNight.asleepAt), use24Hour)} to {formatClockMinutes(clock(timelineNight.wokeAt), use24Hour)}
                  </Text>
                </View>
                <PressableScale
                  style={[styles.stepButton, timelineIndex === timelineNights.length - 1 && styles.stepButtonOff]}
                  hitSlop={5}
                  onPress={() => stepTimeline(1)}
                  disabled={timelineIndex === timelineNights.length - 1}
                  accessibilityLabel="Later night"
                >
                  <Ionicons name="chevron-forward" size={iconSize.md} color={colors.text} />
                </PressableScale>
              </View>
              <SleepStageTimeline night={timelineNight} use24Hour={use24Hour} />
              <SleepStagesBar stages={timelineNight.stages} label={`Ended ${relativeDay(timelineNight.dayKey, todayKey)}`} showBar={false} />
              <Text style={styles.chartCaption}>
                Each block is one stretch in a stage. Nights tracked by the iPhone alone have no stages, so they are skipped.
              </Text>
            </View>
          </CardSection>
        )}

        {visible.length > 0 && (
          <CardSection title="Hours asleep by day" tone="green">
            <View style={styles.block}>
              <SleepHoursChart dayKeys={dayKeys} nights={visible} goalMinutes={goal} onScrubChange={setScrubbing} />
              <Text style={styles.chartCaption}>
                {HOURS_CAPTION}
                {goal !== null && ' The dashed line is your goal.'}
              </Text>
              {goal !== null && summary.atGoal !== null ? (
                <TouchableOpacity
                  onPress={openGoal}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityHint="Edits your sleep goal"
                >
                  <Text style={[styles.finding, styles.goalLine]}>
                    {summary.atGoal} of {summary.nights} {summary.nights === 1 ? 'day' : 'days'} recorded reached{' '}
                    {formatSleepDuration(goal)}.
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.goalAction}>
                  <InlineAction label="Set a sleep goal" icon="target" onPress={openGoal} />
                </View>
              )}
            </View>
          </CardSection>
        )}

        <CardSection title="Sleep, mood and tasks" tone="coral">
          <View style={styles.block}>
            {findings.length > 0 ? (
              findings.map(f => <Text key={f.key} style={styles.finding}>{f.text}</Text>)
            ) : (
              <Text style={styles.finding}>
                Shows up once {MIN_PAIRED_DAYS} days have both sleep recorded and a mood entry or a finished task.
              </Text>
            )}
            <Text style={styles.chartCaption}>
              {FINDINGS_CAPTION}
            </Text>
          </View>
        </CardSection>

        {healthLink}
      </WideScroll>
      </PageColors>
      <SleepGoalSheet visible={goalOpen} onClose={() => setGoalOpen(false)} />
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

function clock(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** "today", "yesterday", or "Sat, Oct 3". Says which day the sleep ended in, never "last night". */
function relativeDay(dayKey: string, todayKey: string): string {
  if (dayKey === todayKey) return 'today';
  if (dayKey === dayKeyOf(addDays(dayKeyToDate(todayKey), -1))) return 'yesterday';
  return format(dayKeyToDate(dayKey), 'EEE, MMM d');
}

/** "7h 23m": the stat tile's narrow form of `formatSleepDuration`. */
function formatShortDuration(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * A day's total against the goal, as a distance. No colour and no verdict:
 * the goal is the person's own number, and this is arithmetic against it.
 */
function describeAgainstGoal(minutes: number, goal: number): string {
  const gap = Math.round(goal - minutes);
  if (gap <= 0) return `Reached your ${formatSleepDuration(goal)} goal.`;
  return `${formatSleepDuration(gap)} under your ${formatSleepDuration(goal)} goal.`;
}

interface StatProps {
  styles: ReturnType<typeof makeStyles>;
  value: string;
  label: string;
  accessibilityLabel?: string;
  /** Still being read: `value` is only as long as the real one, and a gray bar covers it. */
  ghost?: boolean;
}

function Stat({ styles, value, label, accessibilityLabel, ghost = false }: StatProps) {
  return (
    <View style={styles.statCell} accessible={!ghost} accessibilityLabel={accessibilityLabel}>
      {ghost ? <GhostText style={styles.statValue}>{value}</GhostText> : <Text style={styles.statValue}>{value}</Text>}
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

interface SkeletonProps {
  styles: ReturnType<typeof makeStyles>;
  rangeRow: React.ReactNode;
  dayKeys: readonly string[];
  hasGoal: boolean;
  use24Hour: boolean;
}

/**
 * The screen's own cards while Health is being read. A list rather than a
 * component, because `WideScroll` deals out its direct children: a component
 * holding them all would land in one column.
 */
function skeletonCards({ styles, rangeRow, dayKeys, hasGoal, use24Hour }: SkeletonProps): React.ReactElement[] {
  const bedtime = formatClockMinutes(23 * 60 + 12, use24Hour);
  const wake = formatClockMinutes(6 * 60 + 41, use24Hour);
  return [
    <WideSpan key="latest">
      <Skeleton label="Reading Health">
        <CardSection title="Most recent" tone="gold">
          <View style={styles.block}>
            <GhostText style={styles.latestDay}>Ended today</GhostText>
            <GhostText style={styles.latestRange}>{`${bedtime} to ${wake}`}</GhostText>
            <GhostText style={styles.finding}>{`${formatSleepDuration(443)} asleep`}</GhostText>
            {hasGoal && <GhostText style={styles.chartCaption}>{describeAgainstGoal(443, 480)}</GhostText>}
            <View style={styles.stages}><SleepStagesGhost /></View>
          </View>
        </CardSection>
      </Skeleton>
    </WideSpan>,
    <WideSpan key="averages">
      {rangeRow}
      <Skeleton>
        <CardSection>
          <View style={styles.statRow}>
            <Stat styles={styles} ghost value="7h 12m" label="Average asleep" />
            <Stat styles={styles} ghost value={bedtime} label="Fell asleep" />
            <Stat styles={styles} ghost value={wake} label="Woke up" />
          </View>
        </CardSection>
      </Skeleton>
    </WideSpan>,
    <Skeleton key="times">
      <CardSection title="Sleep times by day" tone="blue">
        <View style={styles.block}>
          <SleepChartGhost dayKeys={dayKeys} chart="times" />
          <Text style={styles.chartCaption}>{TIMES_CAPTION}</Text>
        </View>
      </CardSection>
    </Skeleton>,
    <Skeleton key="hours">
      <CardSection title="Hours asleep by day" tone="green">
        <View style={styles.block}>
          <SleepChartGhost dayKeys={dayKeys} chart="hours" />
          <Text style={styles.chartCaption}>{HOURS_CAPTION}</Text>
        </View>
      </CardSection>
    </Skeleton>,
    <Skeleton key="findings">
      <CardSection title="Sleep, mood and tasks" tone="coral">
        <View style={styles.block}>
          <GhostText style={styles.finding}>On days after more sleep, you finished</GhostText>
          <GhostText style={styles.finding}>about 2 more tasks.</GhostText>
          <Text style={styles.chartCaption}>{FINDINGS_CAPTION}</Text>
        </View>
      </CardSection>
    </Skeleton>,
  ];
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  scroll: { flex: 1 },
  statRow: { flexDirection: 'row' },
  statCell: {
    flex: 1,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
  },
  statValue: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
  statLabel: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs, textAlign: 'center' },
  // On the page, between two cards.
  rangeRow: { marginHorizontal: sectionCard.inset, marginTop: sectionCard.gap },
  // A section's contents, where they aren't rows.
  block: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  latestDay: { fontSize: font.sm, color: colors.textSecondary },
  latestRange: { fontSize: font.xl, fontWeight: fontWeight.bold, color: colors.text, marginTop: spacing.xxs },
  finding: { fontSize: font.md, color: colors.text, lineHeight: 22, marginTop: spacing.xxs },
  goalLine: { marginTop: spacing.smd },
  stages: { marginTop: spacing.md },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  stepButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonOff: { opacity: 0.4 },
  stepperTitle: { flex: 1, alignItems: 'center' },
  stepperDay: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
  stepperRange: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.xxs },
  goalAction: { flexDirection: 'row', marginTop: spacing.smd, justifyContent: 'flex-end' },
  chartCaption: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.sm },
  healthLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  healthLinkText: { flex: 1, fontSize: font.sm, color: colors.textSecondary },
});
