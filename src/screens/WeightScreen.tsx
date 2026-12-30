import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRoute } from '@react-navigation/native';
import { navigateToTab, navigationRef } from '../navigation/navigationRef';
import { format } from 'date-fns/format';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '../store/useSettingsStore';
import { useHealthStore, WEIGHT_HISTORY_DAYS } from '../store/useHealthStore';
import { useDemoStore } from '../store/useDemoStore';
import { PageColors, useCardColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, sectionCard, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate, getCurrentDayStart, getLogicalToday } from '../utils/dateUtils';
import { navigateToSettingsEntry } from '../navigation/openSettings';
import { openHealthApp } from '../utils/healthBridge';
import {
  formatWeight,
  kgToUnit,
  latestWeight,
  weightChange,
  weightReadings,
  weightTrendPoints,
  type WeightUnit,
} from '../utils/weightLog';
import {
  daysToTarget,
  goalDirection,
  goalPace,
  goalProgress,
  MAINTAIN_BAND_KG,
  pacePlotPoints,
  weightSinceGoalStart,
} from '../utils/weightGoal';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { useRouteArrival } from '../hooks/useRouteArrival';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { HubPills } from '../components/HubPills';
import { CardSection } from '../components/CardSection';
import { HoverTouchable } from '../components/HoverTouchable';
import { EmptyState } from '../components/EmptyState';
import { WeightChart, WeightChartGhost } from '../components/WeightChart';
import { GhostBlock, GhostText, Skeleton } from '../components/Skeleton';
import { LogWeightSheet } from '../components/LogWeightSheet';
import { WeightGoalSheet } from '../components/WeightGoalSheet';
import { SegmentedControl } from '../components/SegmentedControl';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { useReadOnFocus } from '../hooks/useReadOnFocus';
import { Fab, useFabClearance } from '../components/Fab';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { ProgressBar } from '../components/ProgressBar';

/**
 * How much of the fetched window the chart actually draws.
 *
 * `WEIGHT_HISTORY_DAYS` (`useHealthStore.ts`) is the fetch ceiling — one
 * Health query, taken once — and this is purely a display zoom over the
 * points already in memory, so switching ranges costs nothing. A closed set of
 * five is `SegmentedControl`'s job per CLAUDE.md's picker table, not a
 * `PillGroup`: there is no open-ended vocabulary here, just one of five fixed
 * spans.
 *
 * `days: null` is year to date, the one span with no fixed length: it runs from
 * January 1 of the logical year, so it is measured when drawn
 * (`daysSinceYearStart`). In January it is only a few points, and by December it
 * is nearly the same as 1Y; that is what it means, not something to pad.
 */
type WeightChartRangeId = '1W' | '1M' | '6M' | 'YTD' | '1Y';

const WEIGHT_CHART_RANGES: readonly {
  id: WeightChartRangeId;
  days: number | null;
  label: string;
  sectionTitle: string;
  spoken: string;
}[] = [
  { id: '1W', days: 7, label: '1W', sectionTitle: 'The last week', spoken: 'Show the last week' },
  { id: '1M', days: 30, label: '1M', sectionTitle: 'The last month', spoken: 'Show the last month' },
  { id: '6M', days: 180, label: '6M', sectionTitle: 'The last 6 months', spoken: 'Show the last 6 months' },
  { id: 'YTD', days: null, label: 'YTD', sectionTitle: 'The year so far', spoken: 'Show the year so far' },
  { id: '1Y', days: 365, label: '1Y', sectionTitle: 'The last year', spoken: 'Show the last year' },
];

/**
 * Six months by default — a middle ground wide enough to show real movement
 * and narrow enough that a year's worth of daily dots isn't the first thing
 * anybody sees.
 */
const DEFAULT_RANGE_ID: WeightChartRangeId = '6M';

/** Days from January 1 of `today`'s year through `today`, inclusive. */
function daysSinceYearStart(today: Date): number {
  return differenceInCalendarDays(today, new Date(today.getFullYear(), 0, 1)) + 1;
}

// The goal bar's fill never drops below this share of the track. At the start
// of a goal the true fraction is 0, and an empty track reads as a broken
// element rather than a bar. Display only: the accessibility label still
// reports the real percentage.
const GOAL_BAR_MIN_FILL = 0.05;
const GOAL_BAR_HEIGHT = 8;

const GOAL_CAPTION = 'Based on your weigh-ins in Apple Health.';

/**
 * Body weight over a selectable window, read from Apple Health.
 *
 * **This screen owns no data.** Everything on it is a read of HealthKit,
 * re-taken on mount and after a weigh-in is recorded, and nothing is stored —
 * the rule `docs/arch/health-data.md` sets out for every health reading, which
 * matters most for the one number here. The practical consequence worth
 * knowing: a weight recorded in this app and a weight recorded by a smart scale
 * are the same kind of thing once they are in Health, and this screen cannot
 * tell them apart. That is the feature, not a limitation — somebody moving off
 * another tracker sees their existing history the moment they turn the read on.
 *
 * **What it deliberately does not do.** No goal weight, no BMI, no healthy
 * range, no "you're trending up", no task fired off a reading. That restraint
 * is the whole reason weight was allowed across the line the arch doc's
 * "deliberately not built yet" list draws: the app records and draws a number
 * somebody measured, and forms no opinion about the body it came from. The
 * change figure is the gap between the range's first and last readings, in the
 * voice `MoodScreen` uses for every comparison it makes.
 */

export function WeightScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  // Everything this screen styles itself is on a card.
  const colors = useCardColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Weight', 'Weight settings');
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const unit = useSettingsStore(s => s.weightUnit);
  const healthReadEnabled = useSettingsStore(s => s.healthReadEnabled);
  const demoActive = useDemoStore(s => s.active);
  const weightSeries = useHealthStore(s => s.weightSeries);
  const loadingWeight = useHealthStore(s => s.loadingWeight);
  const refreshWeight = useHealthStore(s => s.refreshWeight);

  const [logOpen, setLogOpen] = useState(false);
  // The page scroll is off while a finger is scrubbing the chart.
  const [scrubbing, setScrubbing] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [rangeId, setRangeId] = useState<WeightChartRangeId>(DEFAULT_RANGE_ID);
  const activeRange = WEIGHT_CHART_RANGES.find(r => r.id === rangeId) ?? WEIGHT_CHART_RANGES[2];
  // "6M" reads as ambiguous shorthand in a stat label with no other context
  // around it; the section title above the chart already spells the same
  // range out ("THE LAST 6 MONTHS"), so reuse that instead of inventing a
  // second, abbreviated phrasing for the same thing.
  const activeRangePhrase = activeRange.sectionTitle.replace(/^THE /, '').toLowerCase();

  // `dundundun://weight?log=1` — the weigh-in request's link button. Stamped
  // with the arrival time rather than a boolean, and tracked against what has
  // already been handled, so tapping the same row twice opens the sheet twice:
  // the same shape `MoodScreen`'s own `openLog` uses, for the same reason.
  const route = useRoute<{
    key: string;
    name: string;
    params?: { openLog?: number; returnTo?: string; openGoal?: number };
  }>();
  // Where to hand the user back once the sheet this opens closes — the tab
  // they tapped the weigh-in request from, carried by `resetToWeight`'s
  // `returnTo` param. Cleared whenever the sheet is opened by hand (the "+"
  // button, the empty state) so a manual visit never inherits a stale value
  // left over from an earlier link tap.
  const [returnTo, setReturnTo] = useState<string | undefined>(undefined);
  useRouteArrival(route.params?.openLog, () => {
    setReturnTo(route.params?.returnTo);
    setLogOpen(true);
  });

  // The same stamped-param handshake for the goal sheet, which the Settings row
  // for a weight goal lands on. No `returnTo`: see `resetToWeightGoal`.
  useRouteArrival(route.params?.openGoal, () => setGoalOpen(true));

  const readSettled = useReadOnFocus(healthReadEnabled, refreshWeight);

  const points = weightSeries ?? [];
  // Whether Health has anything at all, over the full fetch window — this is
  // what decides between the empty state and the chart, independent of which
  // range is currently zoomed to. "Latest" reads the same way: the most recent
  // weigh-in is the most recent one full stop, not "the most recent one inside
  // whatever span happens to be selected".
  const readings = useMemo(() => weightReadings(points), [points]);
  const latest = useMemo(() => latestWeight(points), [points]);
  // Same reasoning as `latest`: the trailing average as of the most recent
  // reading, not re-centred on whatever range the chart happens to be zoomed to.
  const trend = useMemo(() => {
    const trendPoints = weightTrendPoints(points);
    return trendPoints.length > 0 ? trendPoints[trendPoints.length - 1] : null;
  }, [points]);

  // The selected range is purely a slice of what's already in memory — no
  // second Health query. `slice`'s negative-safe `Math.max` handles a range
  // wider than the data actually fetched.
  const rangeDays = activeRange.days ?? daysSinceYearStart(getLogicalToday());
  const visiblePoints = useMemo(
    () => points.slice(Math.max(0, points.length - rangeDays)),
    [points, rangeDays],
  );
  const visibleReadings = useMemo(() => weightReadings(visiblePoints), [visiblePoints]);
  const change = useMemo(() => weightChange(visiblePoints), [visiblePoints]);

  // The goal reads the *whole* series rather than the chart's range: progress
  // is measured from the day the goal was set, which may well be further back
  // than the range currently shown, and a card that changed its mind about how
  // far along you are when you tapped "1M" would be reporting the control
  // rather than the goal.
  const goal = useSettingsStore(useShallow(s => s.weightGoal));
  const goalReading = useMemo(
    () => (goal === null ? null : weightSinceGoalStart(goal, points)),
    [goal, points],
  );
  const goalWeightKg = goalReading?.kilograms ?? null;
  // Pace and the forecast are measured from the day the weight was taken, not
  // from today: an old reading that sat on the pace line would otherwise read
  // as behind by however long ago it was (see weightSinceGoalStart).
  const readingDay = goalReading !== null ? dayKeyToDate(goalReading.dayKey) : null;
  // Null while the reading is today's, which is when "now" is still true.
  const readingDateLabel = readingDay === null || goalReading?.dayKey === dayKeyOf(getCurrentDayStart())
    ? null
    : format(readingDay, readingDay.getFullYear() === getLogicalToday().getFullYear() ? 'MMM d' : 'MMM d, yyyy');
  const progress = goal !== null && goalWeightKg !== null ? goalProgress(goal, goalWeightKg) : null;
  const pace = goal !== null && goalWeightKg !== null && readingDay !== null
    ? goalPace(goal, goalWeightKg, readingDay)
    : null;
  const remainingDays = goal !== null && goalWeightKg !== null
    ? daysToTarget(goal, goalWeightKg)
    : null;
  const etaDate = remainingDays !== null && readingDay !== null ? addDays(readingDay, remainingDays) : null;

  // Against the *visible* slice, since its vertices are indexed into whatever
  // the chart was handed. The goal card above reads the whole series instead,
  // for the reason given there.
  const pacePoints = useMemo(
    () => (goal === null ? [] : pacePlotPoints(goal, visiblePoints)),
    [goal, visiblePoints],
  );

  // `weightSeries` is null until the first read of the session lands, and
  // `loadingWeight` only turns on in the focus effect after the first commit, so
  // null has to read as loading until a read settles, or the first frame claims
  // there are no weigh-ins.
  const reading = healthReadEnabled && !demoActive && readings.length === 0
    && (loadingWeight || (weightSeries === null && !readSettled));

  const openGoal = () => {
    haptics.tap();
    setGoalOpen(true);
  };

  const openLog = () => { setReturnTo(undefined); setLogOpen(true); };
  const closeLog = () => {
    setLogOpen(false);
    if (returnTo) {
      navigateToTab(returnTo);
      setReturnTo(undefined);
    }
  };

  const changeValue = change === null
    ? '—'
    : `${change.deltaKg > 0 ? '+' : ''}${kgToUnit(change.deltaKg, unit).toFixed(1)}`;

  // The goal and the add button each open a sheet, and neither sheet is mounted
  // in the Health-off branch below — nor could usefully be, since a weight can
  // only be recorded by writing it to Health and a goal has nothing to measure
  // against. So both come off rather than sitting there doing nothing when
  // tapped, which is what "Record a weight" did before this. The empty state is
  // what points at Settings. The demo branch drops them for the same reason.
  const header = (
    <>
      <ScreenHeader
        title="Weight"
        subtitle={latest ? formatWeight(latest.kilograms, unit) : undefined}
        subtitleGhost={reading ? `180.0 ${unit}` : undefined}
        actions={withScreenSettings(!healthReadEnabled || demoActive ? [] : [
          {
            icon: 'target' as const,
            onPress: openGoal,
            // Tinted while a goal is set, the same way the Daily targets row
            // in Settings marks itself once something is set there.
            active: goal !== null,
            accessibilityLabel: goal === null ? 'Set a weight goal' : 'Edit your weight goal',
          },
        ], screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <HubPills hub="health" active="Weight" />
    </>
  );

  const addButton = <Fab onPress={openLog} accessibilityLabel="Record a weight" />;

  // Demo mode never reads or writes Health (healthBridge() refuses), so the
  // Health-off copy below would send someone to a switch that cannot take
  // effect here, and "No weigh-ins yet" would blame Health for our refusal.
  // Checked first because the read switch can still be flipped on inside the
  // demo database. No action: there is nothing to turn on.
  if (demoActive) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <EmptyState
          icon="scale-outline"
          title="Not available in demo mode"
          subtitle="Demo mode doesn’t read or write Apple Health. Leave demo mode to see your own weigh-ins."
          bottomOffset={tabBarHeight}
        />
        </PageColors>
      </View>
    );
  }

  // Reading is off, so there is nothing to draw. The switch itself stays in
  // Settings — this screen must not flip it, and a sweep is never allowed to
  // raise the permission sheet behind it — but naming a row without going to
  // it left the reader to find it by name, so the button opens that row and
  // lets them make the same deliberate tap there.
  if (!healthReadEnabled) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <EmptyState
          icon="scale-outline"
          title="Apple Health is off"
          subtitle="Turn on Read Apple Health in Settings to see your weight here. Weigh-ins already in Health show up right away."
          actionLabel="Open Settings"
          onAction={() => { haptics.tap(); navigateToSettingsEntry(navigationRef, 'healthRead'); }}
          bottomOffset={tabBarHeight}
        />
        </PageColors>
      </View>
    );
  }

  // All three also on screen while Health is being read, so they are written once.
  const rangeRow = (
    <View style={styles.rangeRow}>
      <SegmentedControl
        options={WEIGHT_CHART_RANGES.map(r => ({
          value: r.id,
          label: r.label,
          // A spoken label, so a screen reader doesn't read "1M" or "YTD" as letters.
          accessibilityLabel: r.spoken,
        }))}
        value={rangeId}
        onChange={next => setRangeId(next)}
        label="Chart range"
        surface="page"
      />
    </View>
  );
  // This screen keeps no copy of a weigh-in, so there is nothing here to edit or
  // delete (see docs/arch/health-data.md). Correcting or removing one happens in
  // the Health app itself, alongside whatever else recorded it (a smart scale,
  // another tracker) — this just opens the door to it, same as the
  // Health-permission rows do.
  const healthLink = (
    <CardSection>
    <TouchableOpacity
      style={styles.healthLinkRow}
      activeOpacity={interaction.activeOpacity}
      onPress={() => { haptics.tap(); void openHealthApp(); }}
      accessibilityRole="button"
      accessibilityLabel="Open the Health app"
      accessibilityHint="View or correct a past weigh-in in Apple Health, where your weight history is kept"
    >
      <Ionicons name="heart-outline" size={iconSize.sm} color={colors.textSecondary} />
      <Text style={styles.healthLinkText}>View or edit past weigh-ins in Health</Text>
      <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
    </TouchableOpacity>
    </CardSection>
  );
  const chartCaption = (
    <Text style={styles.chartCaption}>
      Each dot is a day you weighed in. The line breaks where more than
      two weeks passed without one. The fainter line is a 7-day average.
      {goal !== null && ' The dashed lines are your target and the pace you set.'}
      {' '}Touch and drag along the line to see a day’s exact reading. Pinch to zoom in on a stretch, and double-tap to zoom back out.
    </Text>
  );

  if (readings.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        {reading ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{ paddingBottom: tabBarHeight + fabClearance }}
          >
            <WeightSkeleton
              styles={styles}
              unit={unit}
              range={activeRange}
              rangePhrase={activeRangePhrase}
              goalKg={goal?.targetKg ?? null}
              rangeRow={rangeRow}
              chartCaption={chartCaption}
            />
            {healthLink}
          </ScrollView>
        ) : (
          <EmptyState
            icon="scale-outline"
            title="No weigh-ins yet"
            // "Nothing recorded" and "Health did not share it" are the same
            // answer from HealthKit and there is no way to tell them apart, so
            // the copy has to cover both without claiming either.
            subtitle={`Nothing recorded in the last ${WEIGHT_HISTORY_DAYS} days, or Health isn’t sharing weight. Record one and it’s saved to Health.`}
            actionLabel="Record a weight"
            onAction={() => { haptics.tap(); openLog(); }}
            bottomOffset={tabBarHeight}
          />
        )}
        </PageColors>
        {addButton}
        <LogWeightSheet visible={logOpen} onClose={closeLog} />
        {/* Mounted here as well as in the main branch: the header (and so its
            goal action) is shared by every branch, and a button whose sheet
            isn't mounted does nothing at all. The sheet's own first line says
            a goal needs a weigh-in to measure from, and `onLogWeight` is what
            lets someone actually record one without first backing out to this
            screen's own empty state. */}
        <WeightGoalSheet
          visible={goalOpen}
          onClose={() => setGoalOpen(false)}
          currentKg={latest?.kilograms ?? null}
          onLogWeight={openLog}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {header}
      <PageColors>
      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        refreshControl={pullSearch.refreshControl}
        style={styles.scroll}
        scrollEnabled={!scrubbing}
        contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + fabClearance, scrollTop.clearance) }}
      >
        <CardSection>
        <View style={styles.statRow}>
          <Stat
            styles={styles}
            value={latest ? kgToUnit(latest.kilograms, unit).toFixed(1) : '—'}
            label={`Latest (${unit})`}
            accessibilityLabel={latest
              ? `Latest weight, ${formatWeight(latest.kilograms, unit)}`
              : 'Latest weight, nothing recorded'}
          />
          <Stat
            styles={styles}
            value={trend ? kgToUnit(trend.kilograms, unit).toFixed(1) : '—'}
            label={`7-day avg (${unit})`}
            accessibilityLabel={trend
              ? `7-day trailing average, ${formatWeight(trend.kilograms, unit)}`
              : '7-day trailing average, nothing recorded'}
          />
          <Stat
            styles={styles}
            value={changeValue}
            label={`Change (${unit}), ${activeRangePhrase}`}
            accessibilityLabel={change === null
              ? `Change, not enough readings in the ${activeRangePhrase}`
              : `Change over the ${activeRangePhrase}, ${kgToUnit(change.deltaKg, unit).toFixed(1)} ${unit} across ${change.readings} readings`}
          />
          <Stat
            styles={styles}
            value={String(visibleReadings.length)}
            label={`Weigh-ins, ${activeRangePhrase}`}
            accessibilityLabel={`${visibleReadings.length} weigh-ins in the ${activeRangePhrase}`}
          />
        </View>
        </CardSection>

        {/* Right under the stats it changes, rather than below the goal card
            and the chart — those four numbers above are the only thing on
            this screen a range switch visibly changes before you scroll
            further, so the control has to sit next to them or the two read
            as unrelated. */}
        {rangeRow}

        {goal !== null && (
          <CardSection
            title="Your goal"
            tone="purple"
            right={(
              <HoverTouchable
                onPress={openGoal}
                hitSlop={8}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel="Edit your weight goal"
              >
                <Text style={[styles.headingAction, { color: colors.sections.purple.ink }]}>Edit</Text>
              </HoverTouchable>
            )}
          >
            {/* The whole card opens the goal sheet. Not one VoiceOver element, so the
                bar and the tiles are still read; Edit above is its button there. */}
            <TouchableOpacity
              style={styles.block}
              onPress={openGoal}
              activeOpacity={interaction.activeOpacity}
              accessible={false}
            >
              {progress === null ? (
                <Text style={styles.finding}>
                  Nothing recorded since you set this goal. Record a weight to see
                  your progress.
                </Text>
              ) : (
                <>
                  <Text style={styles.finding}>
                    {formatWeight(goalWeightKg!, unit)} {readingDateLabel === null ? 'now' : `on ${readingDateLabel}`}, aiming for{' '}
                    {formatWeight(goal.targetKg, unit)}.
                  </Text>

                  {/* One bar, one colour, no end state that reads as a failure —
                      the same call targetProgress makes about its own. */}
                  <ProgressBar
                    progress={Math.max(progress.fraction, GOAL_BAR_MIN_FILL)}
                    height={GOAL_BAR_HEIGHT}
                    style={styles.goalTrack}
                    accessibilityLabel={goalDirection(goal) === 'maintain'
                      ? `Holding at ${formatWeight(goal.targetKg, unit)}`
                      : `${Math.round(progress.fraction * 100)} percent of the way from ${formatWeight(goal.startKg, unit)} to ${formatWeight(goal.targetKg, unit)}`}
                  />

                  {progress.reached ? (
                    <Text style={styles.goalLine}>
                      {goalDirection(goal) === 'maintain'
                        ? `Within ${formatWeight(MAINTAIN_BAND_KG, unit)} of your goal.`
                        : `Reached, from ${formatWeight(goal.startKg, unit)}.`}
                    </Text>
                  ) : (
                    <View style={styles.goalStatRow}>
                      <Stat
                        styles={styles}
                        variant="tile"
                        value={formatWeight(Math.abs(progress.remainingKg), unit)}
                        label="To go"
                        accessibilityLabel={`${formatWeight(Math.abs(progress.remainingKg), unit)} to go, from ${formatWeight(goal.startKg, unit)}`}
                      />

                      {/* Ahead and behind are said about the rate the user
                          picked, never about them: no colour, no arrow, no
                          advice. See the note at the top of weightGoal.ts.
                          Withheld on the day the goal was set — with zero
                          days elapsed the pace line always matches the
                          starting weight, so it has nothing to report yet. */}
                      {pace !== null && pace.daysElapsed > 0 && goalDirection(goal) !== 'maintain' && (() => {
                        const tile = paceTile(pace.aheadKg, unit);
                        return (
                          <Stat
                            styles={styles}
                            variant="tile"
                            value={tile.value}
                            label={tile.label}
                            accessibilityLabel={`${describePace(pace.aheadKg, unit)} Your pace would have put you at ${formatWeight(pace.paceKg, unit)} by ${readingDateLabel ?? 'now'}.`}
                          />
                        );
                      })()}

                      {etaDate !== null && (
                        <Stat
                          styles={styles}
                          variant="tile"
                          value={format(
                            etaDate,
                            etaDate.getFullYear() === getLogicalToday().getFullYear() ? 'MMM d' : 'MMM d, yyyy',
                          )}
                          label="At this rate"
                          accessibilityLabel={`At this rate, ${format(etaDate, 'MMMM d, yyyy')}.`}
                        />
                      )}
                    </View>
                  )}

                  <Text style={styles.chartCaption}>{GOAL_CAPTION}</Text>
                </>
              )}
            </TouchableOpacity>
          </CardSection>
        )}

        <CardSection title={activeRange.sectionTitle} tone="blue">
        <View style={styles.block}>
          {visibleReadings.length === 0 ? (
            <Text style={styles.finding}>Nothing recorded in this range.</Text>
          ) : (
            <>
              <WeightChart
        points={visiblePoints}
        unit={unit}
        targetKg={goal?.targetKg ?? null}
        pacePoints={pacePoints}
        onScrubChange={setScrubbing}
      />
              {chartCaption}
            </>
          )}
        </View>
        </CardSection>

        {healthLink}
      </ScrollView>
      </PageColors>
      <LogWeightSheet visible={logOpen} onClose={closeLog} />
      <WeightGoalSheet
        visible={goalOpen}
        onClose={() => setGoalOpen(false)}
        currentKg={latest?.kilograms ?? null}
        onLogWeight={openLog}
      />
      {addButton}
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

/**
 * The gap against the user's own chosen pace, in words.
 *
 * **A fact, not a verdict.** It names the distance and which side of the pace
 * line it falls, with no colour, no arrow and nothing about whether that is
 * good — the standard `weightChange` and every contrast on the Mood screen
 * already hold themselves to. "On pace" gets its own phrasing because a gap of
 * 20 grams rendered as "0.0 kg ahead" reads as a rounding bug.
 */
function describePace(aheadKg: number, unit: WeightUnit): string {
  if (Math.abs(aheadKg) < ON_PACE_BAND_KG) return 'On your pace.';
  const distance = formatWeight(Math.abs(aheadKg), unit);
  return aheadKg > 0 ? `${distance} ahead of your pace.` : `${distance} behind your pace.`;
}

/**
 * The same fact as {@link describePace}, split into a stat tile's value and
 * label instead of a sentence — the number goes where every other tile on
 * this screen puts its number, and the label carries which side of the pace
 * line it's on rather than the word "pace" itself twice.
 */
function paceTile(aheadKg: number, unit: WeightUnit): { value: string; label: string } {
  if (Math.abs(aheadKg) < ON_PACE_BAND_KG) return { value: 'On pace', label: 'Vs. your rate' };
  return {
    value: formatWeight(Math.abs(aheadKg), unit),
    label: aheadKg > 0 ? 'Ahead of pace' : 'Behind pace',
  };
}

/**
 * How close to the pace line counts as on it, in kilograms.
 *
 * A tenth of a kilogram, which is the precision a weight is displayed to: a gap
 * smaller than the shown number can express has nothing to report.
 */
const ON_PACE_BAND_KG = 0.1;

interface StatProps {
  styles: ReturnType<typeof makeStyles>;
  value: string;
  label: string;
  accessibilityLabel?: string;
  /** Still being read: `value` is only as long as the real one, and a gray bar covers it. */
  ghost?: boolean;
  /** The label is gray too, where which one it is depends on the answer (ahead or behind). */
  ghostLabel?: boolean;
  /** 'tile' is raised off the card, for figures that share it with a sentence. */
  variant?: 'plain' | 'tile';
}

function Stat({ styles, value, label, accessibilityLabel, ghost = false, ghostLabel = false, variant = 'plain' }: StatProps) {
  const valueStyle = variant === 'tile' ? styles.goalStatValue : styles.statValue;
  return (
    <View
      style={variant === 'tile' ? styles.goalStatCell : styles.statCell}
      accessible={!ghost}
      accessibilityLabel={accessibilityLabel}
    >
      {ghost ? <GhostText style={valueStyle}>{value}</GhostText> : <Text style={valueStyle}>{value}</Text>}
      {ghostLabel ? <GhostText style={styles.statLabel}>{label}</GhostText> : <Text style={styles.statLabel}>{label}</Text>}
    </View>
  );
}

interface SkeletonProps {
  styles: ReturnType<typeof makeStyles>;
  unit: WeightUnit;
  range: { sectionTitle: string };
  rangePhrase: string;
  /** The goal's target, which is known before Health answers, or null with no goal set. */
  goalKg: number | null;
  rangeRow: React.ReactNode;
  chartCaption: React.ReactNode;
}

/** The screen's own cards while Health is being read. */
function WeightSkeleton({ styles, unit, range, rangePhrase, goalKg, rangeRow, chartCaption }: SkeletonProps) {
  return (
    <>
      <Skeleton label="Reading Health">
        <CardSection>
          <View style={styles.statRow}>
            <Stat styles={styles} ghost value="180.0" label={`Latest (${unit})`} />
            <Stat styles={styles} ghost value="180.0" label={`7-day avg (${unit})`} />
            <Stat styles={styles} ghost value="-1.0" label={`Change (${unit}), ${rangePhrase}`} />
            <Stat styles={styles} ghost value="24" label={`Weigh-ins, ${rangePhrase}`} />
          </View>
        </CardSection>
      </Skeleton>
      {rangeRow}
      {goalKg !== null && (
        <Skeleton>
          <CardSection title="Your goal" tone="purple">
            <View style={styles.block}>
              <GhostText style={styles.finding}>{`180.0 ${unit} now, aiming for ${formatWeight(goalKg, unit)}.`}</GhostText>
              <GhostBlock style={[styles.goalTrack, styles.goalTrackGhost]} />
              <View style={styles.goalStatRow}>
                <Stat styles={styles} ghost variant="tile" value={`10.0 ${unit}`} label="To go" />
                <Stat styles={styles} ghost variant="tile" value={`1.0 ${unit}`} label="Behind pace" ghostLabel />
                <Stat styles={styles} ghost variant="tile" value="Mar 24" label="At this rate" />
              </View>
              <Text style={styles.chartCaption}>{GOAL_CAPTION}</Text>
            </View>
          </CardSection>
        </Skeleton>
      )}
      <Skeleton>
        <CardSection title={range.sectionTitle} tone="blue">
          <View style={styles.block}>
            <WeightChartGhost unit={unit} />
            {chartCaption}
          </View>
        </CardSection>
      </Skeleton>
    </>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  scroll: { flex: 1 },
  statRow: { flexDirection: 'row' },
  statCell: {
    flex: 1,
    paddingVertical: spacing.smd,
    alignItems: 'center',
  },
  statValue: { fontSize: font.xl, fontWeight: fontWeight.bold, color: colors.text },
  statLabel: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs, textAlign: 'center' },
  // On the page, between two cards.
  rangeRow: { marginHorizontal: sectionCard.inset, marginTop: sectionCard.gap },
  // A section's contents, where they aren't rows.
  block: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  chartCaption: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.sm },
  // One colour and one direction. The bar is an aid to the numbers beside it,
  // which stay the record — the rule ContrastBars states for its own pair.
  goalTrack: { marginTop: spacing.md, marginBottom: spacing.sm },
  goalTrackGhost: { height: GOAL_BAR_HEIGHT, borderRadius: GOAL_BAR_HEIGHT / 2 },
  // Level with the heading it is beside.
  headingAction: { fontSize: font.md, fontWeight: fontWeight.semibold, paddingTop: 3 },
  goalLine: { fontSize: font.sm, color: colors.textSecondary, lineHeight: 20 },
  goalStatRow: { flexDirection: 'row', gap: spacing.sm },
  goalStatCell: {
    flex: 1,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
  },
  goalStatValue: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text, textAlign: 'center' },
  finding: { fontSize: font.md, color: colors.text, lineHeight: 22 },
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
