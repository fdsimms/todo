// The Stats screen: a read-only look back over completions, rhythms, habits,
// focus sessions, projects, cooking and eating, workouts and time with people,
// each section shown only when it has data and its feature is on. One component
// of ~1,250 lines, so grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
import React, { useCallback, useMemo, useRef, useState, useEffect, useLayoutEffect } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { FactLines } from '../components/FactLines';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
} from 'react-native';
import type { NutrientKey, TimeOfDay } from '../types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import { subDays } from 'date-fns/subDays';
import { startOfWeek } from 'date-fns/startOfWeek';
import { redoRestoringRows, useTaskStore } from '../store/useTaskStore';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { HubPills } from '../components/HubPills';
import { EmptyState } from '../components/EmptyState';
import { WideScroll, WideSpan } from '../components/WideScroll';
import { SegmentedControl, type SegmentOption } from '../components/SegmentedControl';
import { PillGroup, type PillGroupOption } from '../components/PillGroup';
import { NutrientDayChart } from '../components/NutrientDayChart';
import { bestStreakOf, isStreakAtRecord } from '../utils/streakRecord';
import { rankStreaks } from '../utils/streakLeaderboard';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, animation, interaction, type Colors } from '../theme';
import { useTextScale } from '../hooks/useTextScale';
import { ChartGuides, BAR_GUIDE_GAP, useGuideGutter } from '../components/ChartGuides';
import { countStripScale } from '../utils/stripScale';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { useReduceMotion } from '../utils/useReduceMotion';
import { getRepeatedInstances, normalizeTitle, taskForTitleKey } from '../utils/taskInstances';
import { TaskEditor } from '../components/TaskEditor';
import { LazySheet } from '../components/LazySheet';
import type { Task } from '../types';
import { onTimeSummary } from '../utils/stats';
import { calibrationFrom, describeCalibration } from '../utils/estimateCalibration';
import { useShallow } from 'zustand/react/shallow';
import { projectStats } from '../utils/projectStats';
import { useProjectStore } from '../store/useProjectStore';
import { isRealCompletion, mostMissed } from '../utils/missed';
import { formatDuration } from '../utils/effort';
import { useSettingsStore } from '../store/useSettingsStore';
import { useFocusStore } from '../store/useFocusStore';
import {
  breakUse,
  focusAccuracy,
  focusMinutesByDay,
  focusRecordsSince,
  focusSummary,
} from '../utils/focusStats';
import {
  buildRhythmProfile,
  findSegmentMismatches,
  describeRhythm,
  formatHour,
  segmentOf,
  type SegmentMismatch,
} from '../utils/rhythms';
import { rhythmOptionsFromSettings } from '../utils/rhythmsSettings';
import { PressableScale } from '../components/PressableScale';
import { animateLayout } from '../utils/layoutAnimation';
import { haptics } from '../utils/haptics';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { fridgeHistoryFacts, outcomeCounts } from '../utils/leftovers';
import { dayKeyOf, getDayStart, getLogicalDayKey, getLogicalToday, getTaskDayStart, liveStreakCount } from '../utils/dateUtils';
import {
  describeTimeTogether,
  taskYearRange,
  timeTogetherInRange,
} from '../utils/peopleStats';
import {
  cookingWindow,
  hasCookingData,
  lastDaysOf,
  leftoversFinishedIn,
  mostCookedRecipes,
  type CookingWindow,
} from '../utils/cookingStats';
import {
  hasNutritionData,
  mostLoggedFoods,
  nutrientAverages,
  nutrientDailySeries,
  daysWithinLimits,
  nutritionCounts,
  produceAverage,
  sourceMix,
} from '../utils/nutritionStats';
import {
  DAILY_PRODUCE_SERVINGS,
  dailyProduceProgress,
  formatServings,
} from '../utils/produceServings';
import { recipeProduceResolver } from '../utils/recipeProduce';
import { describeProcessingCoverage, formatShare, processingMix } from '../utils/processingStats';
import { standingSwapMap } from '../utils/standingSwaps';
import { NUTRIENT_LABEL } from '../utils/foodNutrition';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { capitalize } from '../utils/capitalize';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { ProgressBar } from '../components/ProgressBar';
import { AnimatedBarFill } from '../components/AnimatedBarFill';
import { WorkoutMusclesCard, WorkoutRecordsCard, WorkoutWeeksCard } from '../components/WorkoutStatsCards';
import { FrankiStudyCard } from '../components/FrankiStudyCard';
import { useFrankiStore } from '../store/useFrankiStore';
import { frankiWeek } from '../utils/frankiStudy';
import { WORKOUT_STATS_WEEKS, useWorkoutStats } from '../hooks/useWorkoutStats';

const BAR_HEIGHT = 96;
// The window the focus summary rows describe. Matches HABIT_DAYS below rather
// than the 7 days the chart draws: a fortnight of sessions is too few to say
// anything about how long a stretch really runs, and the chart is answering a
// different question (what did this week look like) from the rows (what is
// normal for me).
const FOCUS_DAYS = 30;
// Shallower than the 7-day chart: 24 bars is a wide, low shape, and a tall one
// would push the headline under it off the first screen.
const HOUR_BAR_HEIGHT = 64;
// Width of the count column beside the hour chart, at the default text size.
const HOUR_GUIDE_LABEL_WIDTH = 22;
// Every sixth hour is marked on the hour chart's axis — 24 labels would not fit.
const HOUR_LABEL_EVERY = 6;
const HABIT_DAYS = 30;
// The same month HABIT_DAYS uses, and well inside MEAL_PLAN_RETENTION_DAYS (180)
// and LEFTOVER_RETENTION_DAYS (60), so neither purge can quietly clip the window.
const COOKING_DAYS = 30;
// How long after the pre-paint read a focus effect counts as the same arrival.
const FIRST_READ_COVERS_MS = 1000;
const MOST_COOKED_LIMIT = 5;
// The eating read shares the cooking window rather than picking its own. They
// are the same question asked from two sides, and two headings a month apart on
// one screen would read as a disagreement about what "lately" means.
//
// Unless somebody asks for the week (#2916): a person checking their eating
// week by week has no use for a month, and a heading they just chose to change
// is not the two sections disagreeing. So the month stays the default and the
// week is one tap away on the Eating card, narrowing the month already loaded
// (`lastDaysOf`) rather than reading a second window.
const MOST_LOGGED_LIMIT = 5;
const EATING_RANGES: SegmentOption<number>[] = [
  { value: 7, label: '7 days', accessibilityLabel: 'Show the last 7 days' },
  { value: COOKING_DAYS, label: `${COOKING_DAYS} days`, accessibilityLabel: `Show the last ${COOKING_DAYS} days` },
];

// Sections cascade in on mount: each fades and rises with a small delay.
function StaggerIn({ index, children }: { index: number; children: React.ReactNode }) {
  const reduceMotion = useReduceMotion();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // Reduce Motion: show sections at rest, no cascade.
    if (reduceMotion) {
      anim.setValue(1);
      return;
    }
    Animated.timing(anim, {
      toValue: 1,
      duration: animation.duration.normal,
      delay: index * 60,
      useNativeDriver: true,
    }).start();
  }, [anim, index, reduceMotion]);
  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function expectedCount(recurrenceType: string, interval: number): number {
  switch (recurrenceType) {
    case 'daily':   return Math.max(1, Math.floor(HABIT_DAYS / interval));
    case 'weekly':  return Math.max(1, Math.floor(HABIT_DAYS / (7 * interval)));
    case 'monthly': return Math.max(1, Math.floor(HABIT_DAYS / (30 * interval)));
    default:        return 1;
  }
}

export function StatsScreen() {
  // ==== screen chrome, navigation and the task editor ====
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  const tasks = useWithoutLockedTasks(useTaskStore(s => s.tasks));
  const colors = useColors();
  const navigation = useNavigation<any>();
  // A row opens what it describes: a task in the editor here, a project or a
  // recipe on its page. Rows that summarize one title's history open its live
  // occurrence, else its latest (`taskForTitleKey`).
  const [openTask, setOpenTask] = useState<Task | null>(null);
  // The page scroll is off while a finger is scrubbing a chart.
  const [chartScrubbing, setChartScrubbing] = useState(false);
  const closeTask = useCallback(() => setOpenTask(null), []);
  const openTaskByKey = (key: string) => {
    const task = taskForTitleKey(useTaskStore.getState().tasks, key);
    if (!task) return;
    haptics.tap();
    setOpenTask(task);
  };
  const openProject = (projectId: string) => {
    haptics.tap();
    navigation.navigate({ name: 'ProjectDetail', params: { projectId } });
  };
  const openRecipe = (recipeId: string) => {
    haptics.tap();
    navigation.navigate({ name: 'RecipeDetail', params: { recipeId } });
  };
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Stats', 'Stats settings');
  const textScaleFactor = useTextScale();
  const styles = useMemo(() => makeStyles(colors, textScaleFactor), [colors, textScaleFactor]);

  // ==== the logical day, completions and the seven-day chart ====
  const reduceMotion = useReduceMotion();
  const now = useMemo(() => new Date(), []);
  // The day counts below bucket by the *logical* day, as Today, the widget and
  // focusMinutesByDay further down do: a completion at 1 AM under a 4 AM reset
  // belongs to the day before, and bucketing by calendar day counted it as
  // "today" here and "yesterday" everywhere else.
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const today = useMemo(() => getLogicalToday(dayResetTime), [dayResetTime]);
  const todayKey = dayKeyOf(today);

  // Every count on this screen hangs off `done`, and every one of them is a
  // claim about what the user achieved — so misses are excluded here once
  // rather than at each read below. See Task.missedAt.
  const done = useMemo(
    () => tasks.filter(t => !t.parentId && isRealCompletion(t) && t.completedAt),
    [tasks],
  );

  // Completions per logical day over the chart's seven days, today last. Only
  // a completion at or after the first day's start can land on one of them
  // (a logical day never starts later than a later moment's does), so the day
  // key, which is the expensive part, is worked out for the last week's rows
  // rather than for every completion there has ever been. One pass, where the
  // chart used to filter the whole history once per bar.
  const chartDays = useMemo(() => Array.from({ length: 7 }, (_, i) => subDays(today, 6 - i)), [today]);
  const recentCounts = useMemo(() => {
    const windowStart = getTaskDayStart(chartDays[0], dayResetTime).getTime();
    const counts = new Map<string, number>();
    for (const t of done) {
      const at = Date.parse(t.completedAt!);
      if (at < windowStart) continue;
      const key = getLogicalDayKey(new Date(at), dayResetTime);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [done, chartDays, dayResetTime]);

  const todayCount = recentCounts.get(todayKey) ?? 0;

  // Was hardcoded to Monday while the calendar grid and the Later labels ran
  // Sunday-first, so a Sunday completion counted in a different week depending
  // on which screen you asked.
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const weekCount = useMemo(() => {
    // The week's first logical day start, so the small hours before the reset
    // on the week's first date still count toward the week before.
    const weekStart = getDayStart(startOfWeek(today, { weekStartsOn }), dayResetTime).getTime();
    return done.filter(t => Date.parse(t.completedAt!) >= weekStart).length;
  }, [done, today, weekStartsOn, dayResetTime]);

  const chartBars = useMemo(() =>
    chartDays.map(day => {
      const dayKey = dayKeyOf(day);
      return {
        key: dayKey,
        label: format(day, 'EEE'),
        count: recentCounts.get(dayKey) ?? 0,
        today: dayKey === todayKey,
      };
    }),
    [chartDays, recentCounts, todayKey],
  );

  const barMax = useMemo(() => Math.max(1, ...chartBars.map(b => b.count)), [chartBars]);

  // ==== rhythms and the bars growing in ====
  // When the user actually finishes things, and where that disagrees with the
  // time of day their tasks claim. Both read the same completion history the
  // sections above do — see utils/rhythms.
  const use24HourTime = useSettingsStore(s => s.use24HourTime);
  const morningStart = useSettingsStore(s => s.morningStart);
  const afternoonStart = useSettingsStore(s => s.afternoonStart);
  const eveningStart = useSettingsStore(s => s.eveningStart);
  const nightStart = useSettingsStore(s => s.nightStart);

  // Subscribed to individually above so the memo re-runs when a boundary
  // moves; rhythmOptionsFromSettings reads the same values back off the store.
  const rhythmOptions = useMemo(
    () => rhythmOptionsFromSettings(),
    [morningStart, afternoonStart, eveningStart, nightStart, dayResetTime],
  );

  const rhythm = useMemo(
    () => buildRhythmProfile(tasks, rhythmOptions),
    [tasks, rhythmOptions],
  );

  const hourScale = useMemo(() => countStripScale(Math.max(0, ...rhythm.byHour)), [rhythm]);
  const hourGutter = useGuideGutter(HOUR_GUIDE_LABEL_WIDTH);

  const hourBars = useMemo(
    () => rhythm.byHour.map((count, hour) => ({
      hour,
      count,
      // A representative moment inside the hour, so each bar takes the colour
      // of the segment it belongs to under the user's own boundaries.
      segment: segmentOf(new Date(2026, 0, 1, hour, 30), rhythmOptions.boundaries),
    })),
    [rhythm, rhythmOptions],
  );

  const mismatches = useMemo(
    () => findSegmentMismatches(tasks, rhythmOptions).slice(0, 5),
    [tasks, rhythmOptions],
  );

  const rhythmHeadline = useMemo(
    () => describeRhythm(rhythm, use24HourTime),
    [rhythm, use24HourTime],
  );

  const updateTask = useTaskStore(s => s.updateTask);
  const segmentColors: Record<TimeOfDay, string> = {
    morning: colors.timeMorning,
    afternoon: colors.timeAfternoon,
    evening: colors.timeEvening,
    night: colors.timeNight,
  };

  // Re-files every live row still carrying the label that isn't sticking.
  // Default scope, so the change follows the task forward: timeSegments is a
  // CONTENT_FIELD, so a series fans it out to its later dates and a recurring
  // task carries it onto the next occurrence it spawns.
  //
  // Time of day is a visibility gate, so the rows can leave Today right here,
  // and the tap has no confirmation of its own: the undo bar is the way back.
  const applyMismatch = (m: SegmentMismatch) => {
    const snapshots = useTaskStore.getState().tasks
      .filter(t => m.taskIds.includes(t.id))
      .map(t => ({ ...t }));
    haptics.success();
    animateLayout();
    m.taskIds.forEach(id => updateTask(id, { timeSegments: [m.observed] }));
    useTaskStore.getState().setLastAction({
      label: `Moved “${m.title}” to ${m.observed}`,
      undo: () => snapshots.forEach(snapshot => useTaskStore.getState().updateTask(snapshot.id, snapshot)),
      redo: redoRestoringRows(snapshots.map(t => t.id)),
      announce: true,
    });
  };

  // Bars grow up from the baseline once on mount (height isn't supported by
  // the native driver, so this one runs on the JS thread).
  const chartProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // Reduce Motion: render bars at full height immediately.
    if (reduceMotion) {
      chartProgress.setValue(1);
      return;
    }
    Animated.timing(chartProgress, {
      toValue: 1,
      duration: animation.duration.slow,
      delay: 150,
      useNativeDriver: false,
    }).start();
  }, [chartProgress, reduceMotion]);

  // ==== habits (streaks, rates, repeats, misses, on time) ====
  const streaks = useMemo(() => rankStreaks(tasks), [tasks]);

  const habits = useMemo(() => {
    const cutoff = subDays(now, HABIT_DAYS);
    const recent = done.filter(
      t => t.recurrenceType !== 'none' && new Date(t.completedAt!) >= cutoff,
    );
    // Keyed on normalizeTitle so renaming a recurring task mid-stream doesn't
    // fork its history into two habits.
    const map = new Map<string, { title: string; count: number; recurrenceType: string; interval: number }>();
    recent.forEach(t => {
      const key = normalizeTitle(t.title);
      const e = map.get(key);
      if (e) e.count++;
      else map.set(key, { title: t.title, count: 1, recurrenceType: t.recurrenceType, interval: t.recurrenceInterval });
    });
    return Array.from(map.entries())
      .map(([key, { title, count, recurrenceType, interval }]) => {
        const expected = expectedCount(recurrenceType, interval);
        return { key, title, count, expected, rate: Math.min(1, count / expected) };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [done, now]);

  // Non-recurring tasks completed more than once — the "instances" of a task
  // that isn't formally recurring (e.g. re-adding one via title autosuggest).
  const repeated = useMemo(() => getRepeatedInstances(tasks).slice(0, 10), [tasks]);

  const missed = useMemo(() => mostMissed(tasks).slice(0, 10), [tasks]);

  const onTime = useMemo(() => onTimeSummary(tasks), [tasks]);
  const calibrationLine = useMemo(
    () => describeCalibration(calibrationFrom(tasks)),
    [tasks],
  );

  // ==== focus sessions ====
  // The one area here whose history is not the task list: a session's cost is
  // recorded as each stretch is retired (see utils/focusStats). The chart reads
  // a week and the rows read a month, deliberately — see FOCUS_DAYS.
  const focusHistory = useFocusStore(useShallow(s => s.history));
  const focusDays = useMemo(
    () => focusMinutesByDay(focusHistory, 7, now, dayResetTime),
    [focusHistory, now, dayResetTime],
  );
  const focusBarMax = useMemo(() => Math.max(1, ...focusDays.map(d => d.minutes)), [focusDays]);
  const focusRecent = useMemo(
    () => focusRecordsSince(focusHistory, subDays(now, FOCUS_DAYS)),
    [focusHistory, now],
  );
  const focusTotals = useMemo(() => focusSummary(focusRecent), [focusRecent]);
  const focusRatio = useMemo(() => focusAccuracy(focusRecent), [focusRecent]);
  const focusBreaks = useMemo(() => breakUse(focusRecent), [focusRecent]);

  // ==== projects ====
  // Retrospective, like everything else here. "Which project has gone quiet" is
  // a real question and deliberately not this one's: it arrives as a task you
  // can defer (see projectReviewTasks.ts), and repeating it as a statistic
  // would be the banner that feature deleted, wearing a chart.
  const projects = useProjectStore(useShallow(s => s.projects));
  const projectSummary = useMemo(() => projectStats(projects, tasks), [projects, tasks]);

  // ==== cooking, the fridge and time together ====
  // Three sets, read three different ways. Recipes and leftovers are both held
  // wholesale in memory, so those are plain memos; the meal plan is a window
  // MealPlanScreen owns and this screen must not touch, so its half is the
  // store's own snapshot read — see refreshCookingCounts.
  const recipes = useRecipeStore(s => s.recipes);
  const leftovers = useLeftoverStore(s => s.leftovers);
  const storedCookingCounts = useMealPlanStore(s => s.cookingCounts);
  const refreshCookingCounts = useMealPlanStore(s => s.refreshCookingCounts);
  const [cookWindow, setCookWindow] = useState<CookingWindow | null>(
    () => cookingWindow(getLogicalToday(), COOKING_DAYS),
  );

  // Gated at the point of use rather than by writing anything off, like
  // `mealsOnToday` in TodayScreen: someone who has put the kitchen away
  // shouldn't be shown what they cooked, and turning it back on restores the
  // section exactly as it was.
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const cookingCounts = kitchenEnabled ? storedCookingCounts : null;

  // The layout effect below reads both windows before the first frame, and
  // the focus effects run straight after it: on arriving at this tab, and on
  // every return to it (a tab coming back from frozen runs its effects again).
  // That was each window read from the database twice in a row. The focus
  // effect that follows a first read within a moment skips its own.
  const firstReadAt = useRef({ cooking: 0, food: 0 });
  const takeFirstRead = useCallback((which: 'cooking' | 'food') => {
    const fresh = Date.now() - firstReadAt.current[which] < FIRST_READ_COVERS_MS;
    firstReadAt.current[which] = 0;
    return fresh;
  }, []);

  // Rebuilt on focus rather than once on mount. `enableScreens(false)` keeps a
  // blurred tab mounted for the life of the session (see CLAUDE.md), so a
  // window computed at mount would still end on the day the app was opened —
  // the same reason `now` above going stale is a known wart on this screen.
  useFocusEffect(
    useCallback(() => {
      if (!kitchenEnabled) return;
      const next = cookingWindow(getLogicalToday(), COOKING_DAYS);
      setCookWindow(prev =>
        prev && prev.startKey === next.startKey && prev.endKey === next.endKey ? prev : next,
      );
      if (!takeFirstRead('cooking')) refreshCookingCounts(next);
    }, [kitchenEnabled, refreshCookingCounts, takeFirstRead]),
  );

  // The food log's own window, kept apart from the day view's — see
  // `loadWindow`. Refetched on focus for the same reason the cooking window is:
  // a blurred tab stays mounted for the life of the session, so a window
  // computed at mount would still end on the day the app was opened.
  const foodEntries = useFoodLogStore(s => s.windowEntries);
  const groceryItems = useGroceryStore(s => s.items);
  const itemProducts = useGroceryStore(s => s.itemProducts);
  const itemSubs = useGroceryStore(s => s.itemSubs);
  const loadFoodWindow = useFoodLogStore(s => s.loadWindow);
  useFocusEffect(
    useCallback(() => {
      if (!kitchenEnabled) return;
      const next = cookingWindow(getLogicalToday(), COOKING_DAYS);
      if (!takeFirstRead('food')) loadFoodWindow(next.startKey, next.endKey);
    }, [kitchenEnabled, loadFoodWindow, takeFirstRead]),
  );

  // The first read happens before the first frame is drawn. The focus effects
  // above run after paint, so on a first visit the cooking and eating sections
  // arrived a frame late (and someone whose history is all kitchen saw "No
  // data yet" first). Same fix MealPlanScreen and FoodLogScreen use for their
  // windows. The focus effects still run, which keeps a return visit current.
  useLayoutEffect(() => {
    if (!kitchenEnabled) return;
    const first = cookingWindow(getLogicalToday(), COOKING_DAYS);
    refreshCookingCounts(first);
    loadFoodWindow(first.startKey, first.endKey);
    firstReadAt.current = { cooking: Date.now(), food: Date.now() };
    // Mount only: everything after this is the focus effects' job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Off `tasks` rather than `done`: onTimeSummary above makes the same call,
  // doing its own isRealCompletion/parentId check rather than assuming a
  // pre-filtered list, so the function stands on its own if anything else
  // ever wants it.
  const timeTogetherCount = useMemo(() => {
    const { startIso, endIso } = taskYearRange(now);
    return timeTogetherInRange(tasks, startIso, endIso);
  }, [tasks, now]);
  const timeTogetherText = describeTimeTogether(timeTogetherCount);

  const fridge = useMemo(
    () => (kitchenEnabled && cookWindow ? leftoversFinishedIn(leftovers, cookWindow) : []),
    [kitchenEnabled, leftovers, cookWindow],
  );
  const fridgeLines = useMemo(() => fridgeHistoryFacts(fridge), [fridge]);
  const mostCooked = useMemo(
    () => (kitchenEnabled ? mostCookedRecipes(recipes, MOST_COOKED_LIMIT) : []),
    [kitchenEnabled, recipes],
  );
  const hasCooking = hasCookingData(cookingCounts, outcomeCounts(fridge), mostCooked);

  // ==== eating (the nutrition read, nutrients by day) ====
  // Gated at the point of use like the cooking read above: the food log lives
  // behind the kitchen switch, so somebody who has put the kitchen away
  // shouldn't be shown what they ate, and turning it back on restores this
  // exactly as it was.
  const [eatingDays, setEatingDays] = useState(COOKING_DAYS);
  const nutritionTargets = useSettingsStore(useShallow(s => s.nutritionTargets));
  const nutritionLimits = useSettingsStore(useShallow(s => s.nutritionLimits));
  const eating = useMemo(() => {
    if (!kitchenEnabled || !cookWindow) return null;
    const span = lastDaysOf(cookWindow, eatingDays);
    return {
      counts: nutritionCounts(foodEntries, span),
      averages: nutrientAverages(foodEntries, span),
      // Only for a target marked Stay under; see daysWithinLimits.
      limitDays: new Map(
        daysWithinLimits(foodEntries, span, nutritionTargets, nutritionLimits).map(row => [row.key, row]),
      ),
      produce: produceAverage(
        foodEntries,
        span,
        recipeProduceResolver(recipes, groceryItems, itemProducts, standingSwapMap(itemSubs, groceryItems)),
      ),
      // Only entries carrying a NOVA group count toward the share; see processingStats.ts.
      processing: processingMix(foodEntries, span),
      mix: sourceMix(foodEntries, span),
      // A food is named by the catalog row or recipe it is, as it is called
      // now, rather than by whichever box of it was logged last.
      foods: mostLoggedFoods(foodEntries, span, MOST_LOGGED_LIMIT, {
        items: new Map(groceryItems.map(item => [item.id, item.name])),
        recipes: new Map(recipes.map(recipe => [recipe.id, recipe.name])),
      }),
    };
  }, [kitchenEnabled, foodEntries, cookWindow, eatingDays, groceryItems, itemProducts, itemSubs, recipes, nutritionTargets, nutritionLimits]);
  // Which nutrient the by-day chart draws. A choice the span can't honor (no
  // day in a week stated it) falls back to the first nutrient with an average
  // rather than an empty chart.
  const [chartNutrient, setChartNutrient] = useState<NutrientKey>('calorieKcal');
  const chartKey = eating?.averages.some(r => r.key === chartNutrient)
    ? chartNutrient
    : eating?.averages[0]?.key ?? null;
  const nutrientChartDays = useMemo(
    () => (chartKey && cookWindow
      ? nutrientDailySeries(foodEntries, lastDaysOf(cookWindow, eatingDays), chartKey)
      : []),
    [chartKey, foodEntries, cookWindow, eatingDays],
  );
  const chartOptions = useMemo<PillGroupOption[]>(
    () => (eating?.averages ?? []).map(row => ({
      key: row.key,
      label: NUTRIENT_LABEL[row.key].label,
      selected: row.key === chartKey,
      onPress: () => { haptics.tap(); setChartNutrient(row.key); },
    })),
    [eating, chartKey],
  );
  // Asked of the whole month whichever span is showing, so a week with nothing
  // logged in it keeps the section, and with it the control that switches back.
  const hasEating = useMemo(
    () => hasNutritionData(kitchenEnabled && cookWindow ? nutritionCounts(foodEntries, cookWindow) : null),
    [kitchenEnabled, foodEntries, cookWindow],
  );

  // ==== which sections show, and their stagger order ====
  // The screen used to be gated on completions alone, so someone whose history
  // is in the kitchen rather than the task list was told there was no data.
  const hasTaskData = done.length > 0;
  const showCookingCard =
    cookingCounts !== null &&
    (cookingCounts.planned > 0 || cookingCounts.daysCooked > 0 || fridgeLines.length > 0);
  // The cascade counts from wherever the screen actually starts: for someone
  // whose history is all kitchen, every task section above is gone, and a fixed
  // index 9 would hold the whole screen blank for half a second.
  // Its own gate, the same argument the cooking and project ones make: someone
  // who focuses but completes nothing outside a session has history here, and
  // an empty screen would be the bug those notes describe.
  const hasFocusData = focusHistory.length > 0;
  // The Workouts section: off with the Workouts switch (the log is kept and
  // comes back with it), and absent until a workout has been finished.
  const workoutsEnabled = useSettingsStore(s => s.workoutsEnabled);
  const workoutUnit = useSettingsStore(s => s.workoutUnit);
  const workoutStats = useWorkoutStats(workoutsEnabled, todayKey);
  const hasWorkoutData = workoutStats !== null;
  // FLASHCARDS: the last read of the person's Franki server, while its
  // automation is on. Nothing is stored, so it is absent until a read lands.
  const frankiTasks = useSettingsStore(s => s.frankiTasks);
  const frankiCountReading = useSettingsStore(s => s.frankiCountReading);
  const frankiSnapshot = useFrankiStore(s => s.snapshot);
  const frankiStudy = useMemo(
    () => (frankiTasks && frankiSnapshot ? frankiWeek(frankiSnapshot.studyDays, new Date(), frankiCountReading) : null),
    [frankiTasks, frankiSnapshot, frankiCountReading],
  );
  const hasFrankiData = frankiStudy !== null;
  const focusStagger = hasTaskData ? 9 : 0;
  const cookingStagger = focusStagger + (hasFocusData ? 2 : 0);
  // The same argument the cooking gate above already makes, one area further
  // out: someone tracking a project with nothing completed in it yet has data
  // here, and telling them the screen is empty is the bug that note describes.
  const hasProjectData = projectSummary.active > 0 || projectSummary.finished > 0;
  // Two blocks when there is eating to describe, so everything below it keeps
  // its place in the cascade rather than every index being rewritten.
  const workoutStagger = cookingStagger + 2 + (hasEating ? 2 : 0);
  const frankiStagger = workoutStagger + (hasWorkoutData ? 3 : 0);
  const peopleStagger = frankiStagger + (hasFrankiData ? 1 : 0);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Stats" subtitle={hasTaskData ? `${done.length} completed` : undefined} actions={withScreenSettings(undefined, screenSettings.action)} />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <HubPills hub="history" active="Stats" />

      {!hasTaskData && !hasCooking && !hasEating && !hasProjectData && !hasFocusData && !hasWorkoutData && !hasFrankiData ? (
        <EmptyState
          icon="bar-chart-outline"
          title="No data yet"
          subtitle="Complete tasks, run a focus session, start a project or cook a meal to see your stats here"
          bottomOffset={tabBarHeight}
        />
      ) : (
        <WideScroll
          ref={scrollTop.ref}
          {...scrollTop.listProps}
          refreshControl={pullSearch.refreshControl}
          scrollEnabled={!chartScrubbing}
          contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom + 100, scrollTop.clearance) }]}
          showsVerticalScrollIndicator={false}
        >

          {/* Summary cards */}
          {hasTaskData && (
          <WideSpan>
            <StaggerIn index={0}>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { color: colors.accent }]}>{todayCount}</Text>
                <Text style={styles.summaryLabel}>Today</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { color: colors.accent }]}>{weekCount}</Text>
                <Text style={styles.summaryLabel}>This week</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { color: colors.orangeText }]}>{streaks.length}</Text>
                <Text style={styles.summaryLabel}>Active streaks</Text>
              </View>
            </View>
            </StaggerIn>
          </WideSpan>
          )}

          {/* Completed per day — last 7 days */}
          {hasTaskData && (
          <StaggerIn index={1}>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>COMPLETED PER DAY</Text>
            <View style={styles.card}>
              <View style={styles.chartInner}>
                {chartBars.map(({ key, label, count, today }) => (
                  <View key={key} style={styles.chartCol}>
                    <Text style={styles.barCount}>{count > 0 ? count : ' '}</Text>
                    <View style={styles.barTrack}>
                      <Animated.View
                        style={[
                          styles.bar,
                          {
                            height: chartProgress.interpolate({
                              inputRange: [0, 1],
                              outputRange: ['0%', `${Math.max(3, Math.round((count / barMax) * 100))}%`],
                            }),
                            backgroundColor: today ? colors.accent : colors.bgQuaternary,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.barLabel, today && { color: colors.accent, fontWeight: fontWeight.semibold }]}>
                      {label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
          </StaggerIn>
          )}

          {/* When completions actually land, by clock hour */}
          {rhythm.sampleCount > 0 && (
            <StaggerIn index={2}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>TASKS COMPLETED BY HOUR</Text>
              <View style={styles.card}>
                <View style={styles.hourPlot}>
                  {/* One line per count, drawn before the bars so they sit on top. */}
                  <ChartGuides
                    height={HOUR_BAR_HEIGHT}
                    gutter={hourGutter}
                    guides={hourScale.levels.map(level => ({
                      fraction: level / hourScale.top,
                      label: String(level),
                    }))}
                  />
                  <View style={[styles.hourChartInner, { paddingLeft: hourGutter }]}>
                    {hourBars.map(({ hour, count, segment }) => (
                      <View key={hour} style={styles.hourCol}>
                        <View style={styles.hourTrack}>
                          <Animated.View
                            style={[
                              styles.hourBar,
                              {
                                height: chartProgress.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [
                                    0,
                                    Math.max(2, (count / hourScale.top) * HOUR_BAR_HEIGHT - (count > 0 ? BAR_GUIDE_GAP : 0)),
                                  ],
                                }),
                                backgroundColor: count > 0 ? segmentColors[segment] : colors.bgQuaternary,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
                <View style={[styles.hourLabelRow, { paddingLeft: spacing.sm + hourGutter }]}>
                  {hourBars
                    .filter(({ hour }) => hour % HOUR_LABEL_EVERY === 0)
                    .map(({ hour }) => (
                      <View key={hour} style={styles.hourLabelCell}>
                        <Text style={styles.hourLabel} numberOfLines={1}>
                          {formatHour(hour, use24HourTime)}
                        </Text>
                      </View>
                    ))}
                </View>
                {rhythmHeadline && (
                  <View style={[styles.row, styles.rowTopBorder]}>
                    <Text style={styles.rowText}>{rhythmHeadline}</Text>
                  </View>
                )}
              </View>
            </View>
            </StaggerIn>
          )}

          {/* Declared time of day vs. the one the history shows */}
          {mismatches.length > 0 && (
            <StaggerIn index={3}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>MARKED ONE TIME, DONE ANOTHER</Text>
              <View style={styles.card}>
                {/* Title over the pill rather than beside it: the pill
                    claimed its width first and the title got what was left. */}
                {mismatches.map((m, i) => (
                  <View key={m.key} style={[styles.mismatchRow, i < mismatches.length - 1 && styles.rowBorder]}>
                    <View style={styles.mismatchMain}>
                      <Text style={styles.instanceTitle} numberOfLines={1}>{m.title}</Text>
                      <Text style={styles.instanceMeta}>{m.reason}</Text>
                    </View>
                    <PressableScale
                      style={[styles.segmentFix, { backgroundColor: segmentColors[m.observed] + '33' }]}
                      onPress={() => applyMismatch(m)}
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${m.title} to ${m.observed}`}
                      accessibilityHint={`Currently marked ${m.declared}`}
                    >
                      <Ionicons name="arrow-forward" size={12} color={segmentColors[m.observed]} />
                      <Text style={[styles.segmentFixText, { color: segmentColors[m.observed] }]}>
                        {capitalize(m.observed)}
                      </Text>
                    </PressableScale>
                  </View>
                ))}
              </View>
            </View>
            </StaggerIn>
          )}

          {/* On-time completion, for tasks that had a deadline */}
          {onTime.total > 0 && (
            <StaggerIn index={4}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>ON TIME</Text>
              <View style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.rowText}>
                    {onTime.onTime}/{onTime.total} completed by their deadline
                  </Text>
                  <Text style={[styles.badgeText, { color: onTime.rate >= 0.8 ? colors.greenText : onTime.rate >= 0.5 ? colors.orangeText : colors.redText }]}>
                    {Math.round(onTime.rate * 100)}%
                  </Text>
                </View>
              </View>
            </View>
            </StaggerIn>
          )}

          {/* How estimates compare to the clock. Deliberately no colour verdict,
              unlike ON TIME above: this is a pace, not a pass mark, and the
              number it moves is only the gap where no estimate was given. */}
          {calibrationLine !== null && (
            <StaggerIn index={4}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>ESTIMATES AGAINST THE CLOCK</Text>
              <View style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.rowText}>{calibrationLine}</Text>
                </View>
              </View>
            </View>
            </StaggerIn>
          )}

          {/* Streak leaderboard */}
          {streaks.length > 0 && (
            <StaggerIn index={5}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>STREAK LEADERBOARD</Text>
              <View style={styles.card}>
                {streaks.map((t, i) => (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.row, i < streaks.length - 1 && styles.rowBorder]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); setOpenTask(t); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${t.title}, streak ${liveStreakCount(t, tasks)}. Open task`}
                  >
                    <Text style={styles.rank}>#{i + 1}</Text>
                    <Text style={styles.rowText} numberOfLines={1}>{t.title}</Text>
                    {/* Only where there is a longer run to compare against.
                        A task whose current streak is its best says nothing
                        extra, since "best 12" beside "12" is the same fact
                        twice — the flame's own state already carries that. */}
                    {bestStreakOf(t) > liveStreakCount(t, tasks) && (
                      <Text style={styles.streakBest}>best {bestStreakOf(t)}</Text>
                    )}
                    <View style={styles.badge}>
                      <Ionicons
                        name="flame"
                        size={13}
                        color={isStreakAtRecord({ ...t, streakCount: liveStreakCount(t, tasks) }) ? colors.red : colors.orangeText}
                      />
                      <Text style={[styles.badgeText, { color: isStreakAtRecord({ ...t, streakCount: liveStreakCount(t, tasks) }) ? colors.redText : colors.orangeText }]}>
                        {liveStreakCount(t, tasks)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            </StaggerIn>
          )}

          {/* Habit completion rates */}
          {habits.length > 0 && (
            <StaggerIn index={6}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>HABIT COMPLETION (LAST 30 DAYS)</Text>
              <View style={styles.card}>
                {habits.map(({ key, title, count, expected, rate }, i) => (
                  <TouchableOpacity
                    key={key}
                    style={[styles.habitRow, i < habits.length - 1 && styles.rowBorder]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => openTaskByKey(key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${title}, ${count} of ${expected}. Open task`}
                  >
                    <View style={styles.habitTop}>
                      <Text style={styles.rowText} numberOfLines={1}>{title}</Text>
                      <Text style={styles.habitCount}>{count}/{expected}</Text>
                      <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                    </View>
                    <View style={styles.track}>
                      <AnimatedBarFill
                        percent={Math.round(rate * 100)}
                        style={[
                          styles.fill,
                          {
                            backgroundColor:
                              rate >= 0.8 ? colors.green :
                              rate >= 0.5 ? colors.orange : colors.red,
                          },
                        ]}
                      />
                    </View>
                    <Text style={styles.pct}>{Math.round(rate * 100)}%</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            </StaggerIn>
          )}

          {/* Repeated non-recurring tasks — "instances" of the same task */}
          {repeated.length > 0 && (
            <StaggerIn index={7}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>REPEATED TASKS</Text>
              <View style={styles.card}>
                {repeated.map((g, i) => (
                  <TouchableOpacity
                    key={g.key}
                    style={[styles.row, i < repeated.length - 1 && styles.rowBorder]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => openTaskByKey(g.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${g.title}, done ${g.count} times. Open task`}
                  >
                    <View style={styles.instanceMain}>
                      <Text style={styles.instanceTitle} numberOfLines={1}>{g.title}</Text>
                      <Text style={styles.instanceMeta}>
                        Last done {format(new Date(g.lastCompletedAt), 'MMM d')}
                      </Text>
                    </View>
                    <View style={styles.badge}>
                      <Ionicons name="repeat" size={13} color={colors.accent} />
                      <Text style={[styles.badgeText, { color: colors.accent }]}>{g.count}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            </StaggerIn>
          )}

          {/* Recurring tasks most often marked missed rather than done */}
          {missed.length > 0 && (
            <StaggerIn index={8}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>MOST MISSED</Text>
              <View style={styles.card}>
                {missed.map((g, i) => (
                  <TouchableOpacity
                    key={g.key}
                    style={[styles.row, i < missed.length - 1 && styles.rowBorder]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => openTaskByKey(g.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${g.title}, missed ${g.count} times. Open task`}
                  >
                    <View style={styles.instanceMain}>
                      <Text style={styles.instanceTitle} numberOfLines={1}>{g.title}</Text>
                      <Text style={styles.instanceMeta}>
                        Last missed {format(new Date(g.lastMissedAt), 'MMM d')}
                      </Text>
                    </View>
                    <View style={styles.badge}>
                      <Ionicons name="close-circle" size={13} color={colors.red} />
                      <Text style={[styles.badgeText, { color: colors.redText }]}>{g.count}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            </StaggerIn>
          )}

          {/* Focused minutes per day — last 7 days, the same shape as the
              completions chart above so the two read as one pair. */}
          {hasFocusData && (
            <StaggerIn index={focusStagger}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>FOCUS TIME PER DAY</Text>
              <View style={styles.card}>
                <View style={styles.chartInner}>
                  {focusDays.map(({ dayKey, minutes }, i) => (
                    <View key={dayKey} style={styles.chartCol}>
                      <Text style={styles.barCount}>{minutes > 0 ? minutes : ' '}</Text>
                      <View style={styles.barTrack}>
                        <Animated.View
                          style={[
                            styles.bar,
                            {
                              height: chartProgress.interpolate({
                                inputRange: [0, 1],
                                outputRange: ['0%', `${Math.max(3, Math.round((minutes / focusBarMax) * 100))}%`],
                              }),
                              // The last column is the current logical day by
                              // construction, so this needs no isToday check —
                              // focusMinutesByDay ends the run on it.
                              backgroundColor: i === focusDays.length - 1 ? colors.accent : colors.bgQuaternary,
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.barLabel,
                          i === focusDays.length - 1 && { color: colors.accent, fontWeight: fontWeight.semibold },
                        ]}
                      >
                        {format(new Date(`${dayKey}T12:00:00`), 'EEE')}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
            </StaggerIn>
          )}

          {/*
            What a session is actually like, over a month. Counts and one ratio,
            no red/green verdict — the same call the cooking section below makes
            and for the same reason: a stretch that ended early is very often a
            task finished sooner than planned, so grading it would be grading
            someone for a good afternoon.
          */}
          {hasFocusData && focusTotals.sessions > 0 && (
            <StaggerIn index={focusStagger + 1}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>FOCUS SESSIONS (LAST 30 DAYS)</Text>
              <View style={styles.card}>
                <View style={[styles.row, styles.rowBorder]}>
                  <Text style={styles.rowText}>
                    {focusTotals.sessions === 1 ? '1 session' : `${focusTotals.sessions} sessions`}
                  </Text>
                  <Text style={[styles.badgeText, { color: colors.accent }]}>
                    {formatDuration(focusTotals.workedMinutes)}
                  </Text>
                </View>
                <View style={[styles.row, styles.rowBorder]}>
                  <Text style={styles.rowText}>Average session</Text>
                  <Text style={styles.badgeText}>{formatDuration(focusTotals.averageSessionMinutes)}</Text>
                </View>
                <View style={[styles.row, focusRatio !== null && styles.rowBorder]}>
                  <Text style={styles.rowText}>Longest session</Text>
                  <Text style={styles.badgeText}>{formatDuration(focusTotals.longestSessionMinutes)}</Text>
                </View>
                {focusRatio !== null && (
                  <View style={[styles.row, focusBreaks.total > 0 && styles.rowBorder]}>
                    <Text style={styles.rowText}>
                      Work stretches run {Math.round(focusRatio.ratio * 100)}% of their planned length
                    </Text>
                  </View>
                )}
                {focusBreaks.total > 0 && (
                  <View style={styles.row}>
                    <Text style={styles.rowText}>Breaks taken</Text>
                    <Text style={styles.badgeText}>
                      {focusBreaks.taken}/{focusBreaks.total}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            </StaggerIn>
          )}

          {/*
            Cooking (#1367). Counts, never a score — no percentage and no
            red/green verdict, unlike ON TIME above. A planned meal that went
            uncooked is very often the app working rather than failing (the
            leftovers got eaten, or you went out), so grading it would be
            grading someone for a good week. Same rule fridgeHistoryFacts
            states for the fridge, whose wording this reuses verbatim.
          */}
          {showCookingCard && cookingCounts !== null && (
            <StaggerIn index={cookingStagger}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>COOKING (LAST {COOKING_DAYS} DAYS)</Text>
              <View style={styles.card}>
                {cookingCounts.planned > 0 && (
                  <View style={[styles.row, (cookingCounts.daysCooked > 0 || fridgeLines.length > 0) && styles.rowBorder]}>
                    <Text style={styles.rowText}>Planned meals cooked</Text>
                    <Text style={styles.cookValue}>
                      {cookingCounts.plannedCooked} of {cookingCounts.planned}
                    </Text>
                  </View>
                )}
                {cookingCounts.daysCooked > 0 && (
                  <View style={[styles.row, fridgeLines.length > 0 && styles.rowBorder]}>
                    <Text style={styles.rowText}>Days you cooked</Text>
                    <Text style={styles.cookValue}>
                      {cookingCounts.daysCooked} of {cookingCounts.days}
                    </Text>
                  </View>
                )}
                {fridgeLines.length > 0 && (
                  <View style={styles.row}>
                    <Text style={styles.rowText}>Leftovers</Text>
                    <View style={styles.cookValues}>
                      <FactLines style={styles.cookValue} facts={fridgeLines} />
                    </View>
                  </View>
                )}
              </View>
            </View>
            </StaggerIn>
          )}

          {/*
            All time, and it has to be: Recipe.cookCount is a standalone counter
            that outlives the 180-day entry purge, so there is no way to window
            it — hence the heading saying so rather than letting it sit under
            the 30 days above.
          */}
          {mostCooked.length > 0 && (
            <StaggerIn index={cookingStagger + 1}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>MOST COOKED (ALL TIME)</Text>
              <View style={styles.card}>
                {mostCooked.map((r, i) => {
                  const meta = [
                    r.lastCookedAt ? `Last cooked ${format(new Date(r.lastCookedAt), 'MMM d')}` : null,
                    r.avgMinutes !== null ? `avg ${formatDuration(r.avgMinutes)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <TouchableOpacity
                      key={r.id}
                      style={[styles.row, i < mostCooked.length - 1 && styles.rowBorder]}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => openRecipe(r.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`${r.name}, cooked ${r.count} times. Open recipe`}
                    >
                      <Text style={styles.rank}>#{i + 1}</Text>
                      <View style={styles.instanceMain}>
                        <Text style={styles.instanceTitle} numberOfLines={1}>{r.name}</Text>
                        {meta !== '' && <Text style={styles.instanceMeta}>{meta}</Text>}
                      </View>
                      <View style={styles.badge}>
                        <Ionicons name="restaurant" size={13} color={colors.accent} />
                        <Text style={[styles.badgeText, { color: colors.accent }]}>{r.count}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            </StaggerIn>
          )}

          {/*
            Counts, never a score. This is the surface where a task app turns
            into something that makes people feel bad about eating, so there is
            no percentage of a goal here, no colour that means anything, no
            streak and no encouragement — see nutritionStats.ts. A daily target
            is a number somebody typed and belongs beside the day it was set
            against; a month of days measured against it is a report card.

            Every average says how many days it covers, for the same reason the
            day view's totals carry a coverage clause: an average built from
            four days of fibre is not the month's fibre.
          */}
          {hasEating && eating !== null && (
            <StaggerIn index={cookingStagger + 2}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>EATING (LAST {eatingDays} DAYS)</Text>
              {/* Governs this card and MOST LOGGED below, which read the same
                  entries. See EATING_RANGES. */}
              <View style={styles.rangeRow}>
                <SegmentedControl
                  options={EATING_RANGES}
                  value={eatingDays}
                  onChange={next => setEatingDays(next)}
                  label="Eating range"
                />
              </View>
              <View style={styles.card}>
                <View
                  style={[
                    styles.row,
                    (eating.counts.daysComplete < eating.counts.daysLogged || eating.averages.length > 0)
                      && styles.rowBorder,
                  ]}
                >
                  <Text style={styles.rowText}>Days you logged</Text>
                  <Text style={styles.cookValue}>
                    {eating.counts.daysLogged} of {eating.counts.days}
                  </Text>
                </View>
                {/* Named rather than quietly filtered out of the averages: this
                    is how the card says what its figures are built on. */}
                {eating.counts.daysComplete < eating.counts.daysLogged && (
                  <View style={[styles.row, eating.averages.length > 0 && styles.rowBorder]}>
                    <Text style={styles.rowText}>Logged past one meal</Text>
                    <Text style={styles.cookValue}>
                      {eating.counts.daysComplete} of {eating.counts.daysLogged}
                    </Text>
                  </View>
                )}
                {eating.averages.map((row, i) => (
                  <View
                    key={row.key}
                    style={[styles.row, (i < eating.averages.length - 1 || eating.processing !== null || eating.produce !== null) && styles.rowBorder]}
                  >
                    <View style={styles.instanceMain}>
                      <Text style={styles.rowText}>{NUTRIENT_LABEL[row.key].label} a day</Text>
                      {/* Against the days the averages are drawn from,
                          which stop at yesterday, not every complete day. */}
                      {row.days < eating.counts.daysAveraged && (
                        <Text style={styles.instanceMeta}>
                          across {row.days} {row.days === 1 ? 'day' : 'days'} that stated it
                        </Text>
                      )}
                      {eating.limitDays.has(row.key) && (
                        <Text style={styles.instanceMeta}>
                          {`Within the ${nutritionTargets[row.key]!.toLocaleString()}${NUTRIENT_LABEL[row.key].unit === 'cal' ? ' cal' : NUTRIENT_LABEL[row.key].unit} limit on ${eating.limitDays.get(row.key)!.within} of ${eating.limitDays.get(row.key)!.days} ${eating.limitDays.get(row.key)!.days === 1 ? 'day' : 'days'}`}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.cookValue}>
                      {Math.round(row.average).toLocaleString()}
                      {NUTRIENT_LABEL[row.key].unit === 'cal' ? ' cal' : NUTRIENT_LABEL[row.key].unit}
                    </Text>
                  </View>
                ))}
                {/* A share of the classified calories, with what it was built
                    on beside it: a share without its coverage says too much. */}
                {eating.processing !== null && (
                  <View style={[styles.row, eating.produce !== null && styles.rowBorder]}>
                    <View style={styles.instanceMain}>
                      <Text style={styles.rowText}>Ultra-processed calories</Text>
                      <Text style={styles.instanceMeta}>
                        {`NOVA group 4. ${describeProcessingCoverage(eating.processing)}`}
                      </Text>
                    </View>
                    <Text style={styles.cookValue}>{formatShare(eating.processing.ultraProcessedShare)}</Text>
                  </View>
                )}
                {/* Counts, never a score, and an estimate from food names and
                    weights (`produceServings.ts`), so the rows say so. */}
                {eating.produce !== null && (
                  <>
                    <View style={[styles.row, styles.rowBorder]}>
                      <View style={styles.instanceMain}>
                        <Text style={styles.rowText}>Vegetables a day</Text>
                        <Text style={styles.instanceMeta}>
                          {`Servings of 80 g, across ${eating.produce.days} ${eating.produce.days === 1 ? 'day' : 'days'}`
                            + (eating.produce.daysLeftOut > 0
                              ? `. ${eating.produce.daysLeftOut} ${eating.produce.daysLeftOut === 1 ? 'day was' : 'days were'} left out because some entries could not be measured.`
                              : '')}
                        </Text>
                      </View>
                      <Text style={styles.cookValue}>{`about ${formatServings(eating.produce.vegetable)}`}</Text>
                    </View>
                    <View style={[styles.row, styles.rowBorder]}>
                      <Text style={styles.rowText}>Fruit a day</Text>
                      <Text style={styles.cookValue}>{`about ${formatServings(eating.produce.fruit)}`}</Text>
                    </View>
                    {/* The same neutral bar as the Food log's: the average
                        day against the fixed 5 a day, no status colour. */}
                    <View style={[styles.row, { flexDirection: 'column', alignItems: 'stretch', gap: spacing.xs }]}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={styles.rowText}>{`${DAILY_PRODUCE_SERVINGS} a day`}</Text>
                        <Text style={styles.cookValue}>
                          {`about ${formatServings(eating.produce.vegetable + eating.produce.fruit)} of ${DAILY_PRODUCE_SERVINGS}`}
                        </Text>
                      </View>
                      <ProgressBar
                        progress={dailyProduceProgress(eating.produce.vegetable, eating.produce.fruit)}
                        height={4}
                        trackColor={colors.separator}
                        accessibilityLabel={`Vegetables and fruit on an average day, about ${formatServings(eating.produce.vegetable + eating.produce.fruit)} of ${DAILY_PRODUCE_SERVINGS} servings`}
                      />
                    </View>
                  </>
                )}
              </View>
              {/* One nutrient a day, beside the averages above it. Days that
                  can't speak for it are gaps; see NutrientDayChart. */}
              {chartKey !== null && (
                <View style={[styles.card, { marginTop: spacing.md, padding: spacing.md, gap: spacing.md }]}>
                  <Text style={styles.rowText}>{`${NUTRIENT_LABEL[chartKey].label} by day`}</Text>
                  <PillGroup options={chartOptions} noun="nutrient" surface="card" />
                  <NutrientDayChart
                    days={nutrientChartDays}
                    label={NUTRIENT_LABEL[chartKey].label}
                    unit={NUTRIENT_LABEL[chartKey].unit}
                    onScrubChange={setChartScrubbing}
                  />
                </View>
              )}
            </View>
            </StaggerIn>
          )}

          {/*
            Where the figures came from — the one statistic here nobody else's
            food logger has, because it says how much of the record to trust.
            Four different claims kept apart, and none of them better than
            another: a panel typed off a jar in your hand is a perfectly good
            record, and an estimate is the honest answer for a bowl of soup.
          */}
          {hasEating && eating !== null && eating.foods.length > 0 && (
            <StaggerIn index={cookingStagger + 3}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>MOST LOGGED (LAST {eatingDays} DAYS)</Text>
              <View style={styles.card}>
                {eating.foods.map((food, i) => (
                  <View key={food.key} style={[styles.row, styles.rowBorder]}>
                    <Text style={styles.rank}>#{i + 1}</Text>
                    <View style={styles.instanceMain}>
                      <Text style={styles.instanceTitle} numberOfLines={1}>{food.label}</Text>
                    </View>
                    <View style={styles.badge}>
                      <Ionicons name="restaurant-outline" size={13} color={colors.accent} />
                      <Text style={[styles.badgeText, { color: colors.accent }]}>{food.count}</Text>
                    </View>
                  </View>
                ))}
                {/* The sources under the label rather than beside it: three
                    or four of them can't share a 390pt row with it, and the
                    label was being crushed to a sliver. */}
                <View style={styles.row}>
                  <View style={styles.instanceMain}>
                    <Text style={styles.rowText}>Where the figures came from</Text>
                    <Text style={styles.mixLine}>
                      {[
                        eating.mix.label > 0 ? `${eating.mix.label} label` : null,
                        eating.mix.database > 0 ? `${eating.mix.database} database` : null,
                        eating.mix.manual > 0 ? `${eating.mix.manual} typed` : null,
                        eating.mix.estimated > 0 ? `${eating.mix.estimated} estimated` : null,
                      ].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
            </StaggerIn>
          )}

          {/*
            Workouts: counts of what was logged, never a verdict on how much
            anybody trained. Bars per week, sets per muscle this week, and the
            newest records (see utils/workoutRecords.ts for what a record is).
          */}
          {workoutStats && (
            <StaggerIn index={workoutStagger}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>WORKOUTS (LAST {WORKOUT_STATS_WEEKS} WEEKS)</Text>
              <WorkoutWeeksCard weeks={workoutStats.weeks} />
            </View>
            </StaggerIn>
          )}
          {workoutStats && workoutStats.muscles.length > 0 && (
            <StaggerIn index={workoutStagger + 1}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>SETS PER MUSCLE THIS WEEK</Text>
              <WorkoutMusclesCard muscles={workoutStats.muscles} allMuscles={workoutStats.allMuscles} />
            </View>
            </StaggerIn>
          )}
          {workoutStats && workoutStats.records.length > 0 && (
            <StaggerIn index={workoutStagger + 2}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>RECENT PERSONAL RECORDS</Text>
              <WorkoutRecordsCard records={workoutStats.records} unit={workoutUnit} />
            </View>
            </StaggerIn>
          )}

          {frankiStudy !== null && (
            <StaggerIn index={frankiStagger}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>FLASHCARDS, LAST 7 DAYS</Text>
              <FrankiStudyCard week={frankiStudy} />
            </View>
            </StaggerIn>
          )}

          {/*
            A warm year in review — see docs/arch/people.md.

            No per-person breakdown anywhere near this, including as
            intermediate state — see the note on peopleStats.ts.
          */}
          {!!timeTogetherText && (
            <StaggerIn index={peopleStagger}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>PEOPLE THIS YEAR</Text>
              <View style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.rowText}>{timeTogetherText}</Text>
                </View>
              </View>
            </View>
            </StaggerIn>
          )}

          {/*
            The one area of the app with a progress bar was the one the stats
            screen couldn't describe at all — every input existed, nothing read
            them. Gated on there being any project: a board of none should show
            nothing rather than a card of zeroes.
          */}
          {hasProjectData && (
            <StaggerIn index={peopleStagger + 1}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>PROJECTS</Text>
              <View style={styles.card}>
                {projectSummary.activeTotal > 0 && (
                  <View style={[styles.row, styles.rowBorder]}>
                    <Text style={styles.rowText}>
                      {projectSummary.activeDone}/{projectSummary.activeTotal} tasks done across{' '}
                      {projectSummary.activeTracked} active {projectSummary.activeTracked === 1 ? 'project' : 'projects'}
                    </Text>
                  </View>
                )}
                {projectSummary.finished > 0 && (
                  <View style={[styles.row, projectSummary.typicalDays !== null && styles.rowBorder]}>
                    <Text style={styles.rowText}>
                      {projectSummary.finished} finished{projectSummary.finishedThisYear > 0
                        ? `, ${projectSummary.finishedThisYear} of them this year`
                        : ''}
                    </Text>
                  </View>
                )}
                {projectSummary.typicalDays !== null && (
                  <View style={styles.row}>
                    <Text style={styles.rowText}>
                      Half take under {projectSummary.typicalDays}{' '}
                      {projectSummary.typicalDays === 1 ? 'day' : 'days'} from start to finish
                    </Text>
                  </View>
                )}
              </View>
            </View>
            </StaggerIn>
          )}

          {projectSummary.recentlyFinished.length > 0 && (
            <StaggerIn index={peopleStagger + 2}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>RECENTLY FINISHED</Text>
              <View style={styles.card}>
                {projectSummary.recentlyFinished.map((f, i) => (
                  <TouchableOpacity
                    key={f.project.id}
                    style={[styles.row, i < projectSummary.recentlyFinished.length - 1 && styles.rowBorder]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => openProject(f.project.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${f.project.title}. Open project`}
                  >
                    <Text style={styles.rowText} numberOfLines={1}>{f.project.title}</Text>
                    <Text style={styles.badgeText}>
                      {f.days === 0 ? 'same day' : `${f.days} ${f.days === 1 ? 'day' : 'days'}`}
                    </Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            </StaggerIn>
          )}

        </WideScroll>
      )}
      <ScrollToTopButton {...scrollTop.buttonProps} />
      <LazySheet open={openTask !== null} warm>
        <TaskEditor visible={openTask !== null} task={openTask} onClose={closeTask} />
      </LazySheet>
      {pullSearch.sheet}
    </View>
  );
}

const makeStyles = (colors: Colors, textScaleFactor = 1) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: 40 },
    summaryRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.lg,
    },
    summaryCard: {
      flex: 1,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      padding: spacing.md,
      alignItems: 'center',
      gap: 4,
    },
    summaryValue: { fontSize: font.xxl, fontWeight: '700', letterSpacing: -0.5 },
    summaryLabel: {
      color: colors.textTertiary,
      fontSize: font.xs,
      fontWeight: '500',
      textAlign: 'center',
    },
    section: { marginBottom: spacing.lg },
    rangeRow: { marginBottom: spacing.sm },
    sectionTitle: {
      color: colors.textSecondary,
      fontSize: font.xs,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: spacing.sm,
    },
    card: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    chartInner: {
      flexDirection: 'row',
      paddingHorizontal: spacing.sm,
      paddingTop: spacing.sm,
      paddingBottom: spacing.sm,
    },
    chartCol: {
      flex: 1,
      alignItems: 'center',
    },
    barCount: {
      minHeight: 16,
      color: colors.textTertiary,
      fontSize: font.xs,
      textAlign: 'center',
    },
    barTrack: {
      width: 20,
      height: BAR_HEIGHT,
      justifyContent: 'flex-end',
    },
    bar: {
      width: 20,
      borderRadius: 4,
    },
    barLabel: {
      marginTop: 4,
      color: colors.textTertiary,
      fontSize: font.xxs,
      fontWeight: '500',
      textAlign: 'center',
    },
    // 24 columns rather than 7, so the bars are thin and the labels can't sit
    // under every one — every sixth hour is marked instead.
    // The plot's padding sits outside the relative box the guides are placed in,
    // since an absolute child measures from the box's edge and not its padding.
    hourPlot: {
      paddingHorizontal: spacing.sm,
      paddingTop: spacing.md,
    },
    hourChartInner: {
      flexDirection: 'row',
    },
    hourCol: {
      flex: 1,
      alignItems: 'center',
    },
    hourTrack: {
      width: '100%',
      height: HOUR_BAR_HEIGHT,
      justifyContent: 'flex-end',
      alignItems: 'center',
    },
    hourBar: {
      width: '62%',
      borderRadius: 2,
    },
    hourLabelRow: {
      flexDirection: 'row',
      paddingHorizontal: spacing.sm,
      paddingTop: 4,
      paddingBottom: spacing.sm,
    },
    // One cell per marked hour, each as wide as the HOUR_LABEL_EVERY columns it
    // spans, rather than one cell per column: a single 24th of the card is ~14pt,
    // which truncated every label to its first character and an ellipsis. The
    // label sits at the left edge of its cell, which is the left edge of the hour
    // it marks.
    hourLabelCell: {
      flex: HOUR_LABEL_EVERY,
      alignItems: 'flex-start',
    },
    hourLabel: {
      color: colors.textTertiary,
      fontSize: font.xxs,
      fontWeight: '500',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: spacing.sm,
    },
    rowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.separator,
    },
    rowTopBorder: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.separator,
    },
    // Tinted like a tag chip (colour + '33'), which is the app's established
    // way of tinting a pill to a data-driven colour rather than the accent.
    mismatchRow: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: spacing.xs,
      alignItems: 'flex-start',
    },
    mismatchMain: {
      alignSelf: 'stretch',
      gap: spacing.xxs,
    },
    segmentFix: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
      borderRadius: radius.full,
      flexShrink: 0,
    },
    segmentFixText: {
      fontSize: font.sm,
      fontWeight: '600',
    },
    rank: {
      width: Math.round(28 * textScaleFactor),
      color: colors.textTertiary,
      fontSize: font.sm,
      fontWeight: '600',
    },
    rowText: {
      flex: 1,
      color: colors.text,
      fontSize: font.md,
    },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.bgTertiary,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radius.full,
    },
    badgeText: { fontSize: font.sm, fontWeight: '700', color: colors.text },
    // Sits between the title and the badge, quiet enough to read as context
    // for the number rather than as a second number competing with it.
    streakBest: {
      color: colors.textSecondary,
      fontSize: font.xs,
      fontWeight: fontWeight.medium,
    },
    // A value, not a verdict — textSecondary rather than the green/orange/red
    // the rate rows above use, for the reason the cooking section's own comment
    // gives.
    cookValues: { alignItems: 'flex-end', flexShrink: 0 },
    cookValue: {
      color: colors.textSecondary,
      fontSize: font.md,
      fontWeight: '600',
      flexShrink: 0,
    },
    instanceMain: {
      flex: 1,
      gap: spacing.xxs,
    },
    instanceTitle: {
      color: colors.text,
      fontSize: font.md,
    },
    instanceMeta: {
      color: colors.textTertiary,
      fontSize: font.xs,
      fontWeight: '500',
    },
    // The source mix is information rather than a dim aside, so it reads in
    // textSecondary, the grey the rest of this card uses for its figures.
    mixLine: {
      color: colors.textSecondary,
      fontSize: font.sm,
      marginTop: 2,
    },
    habitRow: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm + 2,
      paddingBottom: spacing.sm,
      gap: spacing.xs,
    },
    habitTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginBottom: 4,
    },
    habitCount: {
      color: colors.textTertiary,
      fontSize: font.xs,
      fontWeight: '500',
      flexShrink: 0,
    },
    track: {
      height: 6,
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.full,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: radius.full,
    },
    pct: {
      color: colors.textTertiary,
      fontSize: font.xs,
      fontWeight: '500',
      textAlign: 'right',
      marginTop: spacing.xxs,
    },
  });
