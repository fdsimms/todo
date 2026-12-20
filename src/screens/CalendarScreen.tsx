import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import { useStableCallback } from '../hooks/useStableCallback';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDays } from 'date-fns/addDays';
import { addMonths } from 'date-fns/addMonths';
import { format } from 'date-fns/format';
import { isSameMonth } from 'date-fns/isSameMonth';
import { startOfMonth } from 'date-fns/startOfMonth';
import { startOfWeek } from 'date-fns/startOfWeek';
import { MEAL_SLOT_LABELS, type MealPlanEntry, type Task } from '../types';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { TaskEditor, type TaskDraft } from '../components/TaskEditor';
import { PeriodNav } from '../components/PeriodNav';
import { CalendarSearchPanel } from '../components/CalendarSearchPanel';
import { PagerTrack, usePagePager } from '../components/PagePager';
import { QuickAddModal } from '../components/QuickAddModal';
import { TodayEventsSheet } from '../components/TodayEventsSheet';
import { EventPeekSheet } from '../components/EventPeekSheet';
import { TaskPeekSheet } from '../components/TaskPeekSheet';
import { CalendarAgenda, UntimedRow, type UntimedLink } from '../components/CalendarAgenda';
import { EmptyNote } from '../components/EmptyNote';
import { useColors } from '../theme/ThemeContext';
import { border, spacing, font, fontWeight, radius, interaction, iconSize, type Colors, textScale } from '../theme';
import { useTextScale } from '../hooks/useTextScale';
import { monthCellSizeFor } from '../utils/frameWidth';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { RotatingChevron } from '../components/RotatingChevron';
import { resetToLocateTask, resetToMealPlan, showTodayViewMode } from '../navigation/navigationRef';
import { openSettingsEntryById } from '../navigation/openScreen';
import { buildCalendarGrid, weekdayHeaders } from '../utils/calendarGrid';
import { dateToHHMM, dayKeyOf, dayKeyToDate, formatTimeOfDay, getDayStart, getLogicalToday, hhmmToDate } from '../utils/dateUtils';
import { buildDayBuckets, dayDetail, dayRows } from '../utils/calendarMonth';
import {
  buildDayAgenda,
  dayEventColors,
  describeUntimed,
  scheduleBlocks,
  SCHEDULE_DAYS,
  summarizeAgenda,
  untimedTargetFor,
  type DayAgenda,
} from '../utils/calendarAgenda';
import { completionTapFor } from '../utils/completionTap';
import { useCalendarStore } from '../store/useCalendarStore';
import { useHiddenEventsStore } from '../store/useHiddenEventsStore';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { alertFailedWithSettings } from '../utils/permissionAlert';
import { isEventHidden } from '../utils/hiddenEvents';
import { sameMealPlanEntries, useMealPlanStore } from '../store/useMealPlanStore';
import { useFocusRefreshedRead } from '../hooks/useFocusRefreshedRead';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { DayTimeline, DAY_HOUR_HEIGHT } from '../components/DayTimeline';
import { MultiDayHeader, MultiDayTimeline, MULTI_DAY_HOUR_HEIGHT, headerNeeds, mergeHeaderReserve, NO_HEADER_RESERVE, type HeaderReserve, type MultiDayColumn, } from '../components/MultiDayTimeline';
import { useCalendarFabDrag } from '../hooks/useCalendarFabDrag';
import type { TimelineFabHandle } from '../hooks/useTimelineFabAim';
import { showsOnCalendar } from '../utils/generatedTasks';
import { buildDayTimeline, openingMinute, PLACEHOLDER_MINUTES } from '../utils/dayTimeline';
import { useTimelineOpenScroll } from '../hooks/useTimelineOpenScroll';
import { otherCopiesOf } from '../utils/mergeCalendarEvents';
import { sunLocationOn } from '../utils/visibilityUtils';
import { eventsIn, type BusyEvent } from '../utils/calendarBusy';
import { isDemoModeActive } from '../utils/demoState';
import { QuickEventSheet, type QuickEventSeed } from '../components/QuickEventSheet';
import { TimeSlotMenu } from '../components/TimeSlotMenu';
import type { CardAnchor } from '../components/CardSheet';
import { useProjectStore } from '../store/useProjectStore';
import { useShallow } from 'zustand/react/shallow';
import { usePersonStore } from '../store/usePersonStore';
import {
  buildDayExtras,
  calendarTrips,
  hasDayNotes,
  tripBandLanes,
  type DayExtras,
} from '../utils/calendarExtras';
import { LazySheet } from '../components/LazySheet';
import { useAnswerFirstCompletion } from '../hooks/useAnswerFirstCompletion';
import { DeliverablePromptQueue } from '../components/DeliverablePromptQueue';
import { ReadOnlyEventBar } from '../components/ReadOnlyEventBar';
import { FabMenu, FAB_SIZE, type FabMenuItem } from '../components/Fab';
import { PressableScale } from '../components/PressableScale';
import { SegmentedControl } from '../components/SegmentedControl';
import { useWidePrefs } from '../hooks/useWidePrefs';

// A cell is a seventh of the column, read from the window as it is now: a Mac
// window or an iPad in Split View is resized after launch, so this can't be a
// module-level constant. Shorter than it is wide (#1746), with just enough
// room under the date's circle for a row of event dots.
const cellHeightFor = (cellSize: number) => cellSize - 4;
// One dot per event, up to three: enough to tell a quiet day from a full one
// without turning a cell into a legend.
const EVENT_DOT = 5;
const MAX_EVENT_DOTS = 3;

const NO_MEALS: MealPlanEntry[] = [];
const NO_DOTS: readonly string[] = [];
const NOOP = () => {};
type DotsByDay = Map<string, { colors: readonly string[]; count: number }>;
// A trip band's height, and the gap above it. One lane per overlapping trip.
const TRIP_BAND_HEIGHT = 16;
const TRIP_BAND_GAP = 2;

type CalendarViewMode = 'day' | 'threeDay' | 'week' | 'month' | 'schedule';
const VIEW_MODES: { value: CalendarViewMode; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'threeDay', label: '3 Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'schedule', label: 'Schedule' },
];
/** What the add button offers. Both land on the selected day. */
const FAB_ITEMS: FabMenuItem[] = [
  { key: 'event', label: 'Event', icon: 'calendar-outline' },
  { key: 'task', label: 'Task', icon: 'checkbox-outline' },
];
/** How many days the 3 Day view draws side by side, from the selected one. */
const MULTI_DAY_COLUMNS = 3;

/** Every day from `from` to `to`, both included. */
function daysBetween(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const last = dayKeyOf(to);
  for (let day = from; dayKeyOf(day) <= last; day = addDays(day, 1)) out.push(day);
  return out;
}

/** What the screen knows about one day's events. See `eventsForDay`. */
interface DayEvents {
  start: Date;
  /** The day's calendar was read, so an empty list means an empty day. */
  known: boolean;
  /** Only the multi-day read reaches this day. */
  tripOnly: boolean;
  /** Everything read for the day, hidden events included (the event sheet unhides them). */
  events: BusyEvent[];
  /** What the grid and the agenda draw: `events` less the hidden ones. */
  shown: BusyEvent[];
}

/** How long after the focus read the mount effect counts as the same arrival. */
const GRID_READ_COVERS_MS = 250;
/**
 * How far past the days on screen the events read reaches, each side. The read
 * is async, so a page turned to just outside it showed empty days until the
 * new read came back. Six weeks covers the next or previous page of every view
 * (a month's grid is at most six weeks), so the days a swipe lands on are
 * already read, and the read that follows slides the window along.
 */
const GRID_READ_MARGIN_DAYS = 42;
/**
 * How far the tasks are bucketed past the days on screen, each side, for the
 * pages drawn beside the one showing: a week covers the next Day, 3 Day or
 * Week page, and six weeks the next month's grid.
 */
const PAGE_MARGIN_DAYS = 7;
const PAGE_MARGIN_MONTH_DAYS = 42;

/**
 * The person's calendar: a day, three days, a month, or the two weeks ahead.
 *
 * **A view of calendar events first.** The grid marks a day with its events'
 * colors, and a day's list is an agenda: its events and the tasks that have a
 * clock time, in start order (`calendarAgenda.ts`). Every other task on the
 * day is one line saying how many there are, leading to the list that owns
 * them: Today for today or a day gone by, Later (scrolled to the day) for one
 * still to come. Task rows used to fill the day's list, which made the
 * calendar read as one more task list rather than as the calendar.
 *
 * Its own route rather than a fifth Today lens; see the Navigation note in
 * CLAUDE.md for why a segmented control shouldn't navigate.
 *
 * Tasks are still bucketed once over the days read (`rangeDays`: the month's
 * grid and a little past it), since each cell filtering the task list is
 * O(days × tasks) a render, and only to find each day's rows, from which the
 * agenda keeps the timed ones. Events come from three reads: the store's two
 * weeks, the grid read over the same days, and the multi-day read 90 days out
 * (`eventsForDay`).
 *
 * Five ways to read it, switched by the pill row: one day on a clock (where
 * an event can be made, moved or stretched by dragging), three days side by
 * side on one clock, the selected day's week on one clock, the month grid
 * over the selected day's agenda, and Schedule, the two weeks from today as
 * one list. All five read the same buckets and events.
 *
 * The component is one function; `grep -n '// ===='` is its table of contents:
 * stores and screen state, the month (grid, buckets, events, the selected
 * day's agenda), the Day view's drags, 3 Day and Week, Schedule, moving between days
 * and months, tasks and the
 * editor, then the JSX. The add button (a FabMenu) opens the quick-add event
 * card (`QuickEventSheet`) or quick add for a task, on the selected day.
 */
export function CalendarScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const colors = useColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Calendar', 'Calendar settings');
  const textScaleFactor = useTextScale();
  const { width: windowWidth } = useWindowDimensions();
  const widePrefs = useWidePrefs();
  const cellSize = monthCellSizeFor(windowWidth, spacing.md, widePrefs);
  const styles = useMemo(
    () => makeStyles(colors, textScaleFactor, cellSize),
    [colors, textScaleFactor, cellSize],
  );

  // ==== stores and screen state ====
  const workModeTasks = useWorkModeTasks(useWithoutLockedTasks(useTaskStore(s => s.tasks)));
  const allTasks = useMemo(() => workModeTasks.filter(showsOnCalendar), [workModeTasks]);
  const completeTask = useTaskStore(s => s.completeTask);
  const uncompleteTask = useTaskStore(s => s.uncompleteTask);
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const sunLocation = useSettingsStore(s => s.sunLocation);
  const calendarReadEnabled = useSettingsStore(s => s.calendarReadEnabled);
  const mergeDuplicateEvents = useSettingsStore(s => s.mergeDuplicateEvents);
  const calendarIds = useSettingsStore(s => s.calendarIds);
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const people = usePersonStore(s => s.people);
  const navigation = useNavigation<any>();
  // Same rule as Today's: which calendar an event came from is only worth a
  // tag in the event sheet once more than one is being read.
  const calendarsById = useCalendarStore(s => s.calendarsById);
  const gridCalendarsById = useCalendarStore(s => s.gridCalendarsById);
  const eventCalendarTags = calendarIds.length > 1 ? calendarsById : undefined;
  // Tapping an event opens the same sheet Today's event row does, for its
  // day: who it's with, a reminder, a task from it, hiding it.
  const [eventsSheetVisible, setEventsSheetVisible] = useState(false);
  const [newEventVisible, setNewEventVisible] = useState(false);
  const calendarEvents = useCalendarStore(s => s.events);
  const calendarLoaded = useCalendarStore(s => s.loaded);
  const calendarWindowStart = useCalendarStore(s => s.windowStart);
  const calendarWindowEnd = useCalendarStore(s => s.windowEnd);
  const gridEvents = useCalendarStore(s => s.gridEvents);
  const gridLoaded = useCalendarStore(s => s.gridLoaded);
  const gridStart = useCalendarStore(s => s.gridStart);
  const gridEnd = useCalendarStore(s => s.gridEnd);
  // The trip read: events spanning days, ninety days out, so a far day can
  // still show the trip it falls in and the event sheet can offer to make it
  // one. Read on focus, the way PersonDetail reads its past window.
  const aheadEvents = useCalendarStore(s => s.aheadEvents);
  const aheadLoaded = useCalendarStore(s => s.aheadLoaded);
  const aheadWindowEnd = useCalendarStore(s => s.aheadWindowEnd);
  useFocusEffect(useCallback(() => {
    if (useSettingsStore.getState().calendarReadEnabled) void useCalendarStore.getState().refreshAhead();
  }, []));
  // Read raw rather than through `isHidden`, which closes over the store and
  // wouldn't re-render this screen when an event is hidden from its sheet.
  const hiddenByKey = useHiddenEventsStore(s => s.hiddenByKey);

  const [displayMonth, setDisplayMonth] = useState(() => startOfMonth(getLogicalToday()));
  const [selectedKey, setSelectedKey] = useState(() => dayKeyOf(getLogicalToday()));
  // A link naming a day (the Calendar widget's taps, `resetToCalendar`) lands
  // on it. Stamped rather than watched for change, the same idiom Meal Plan's
  // `focusDay` uses: the day is the payload and the stamp is the event.
  const route = useRoute<any>();
  const focusDay: string | undefined = route.params?.focusDay;
  const focusStamp: number | undefined = route.params?.focusStamp;
  const [handledFocus, setHandledFocus] = useState<number | null>(null);
  useEffect(() => {
    if (focusStamp === undefined || focusStamp === handledFocus || !focusDay) return;
    setHandledFocus(focusStamp);
    const day = dayKeyToDate(focusDay);
    setDisplayMonth(startOfMonth(day));
    setSelectedKey(focusDay);
  }, [focusDay, focusStamp, handledFocus]);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  // Week, month or one day on a clock (opens on week). Session-only: which way you are reading
  // this month is not a preference about the app.
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  // Month view only: the grid shrinks to the selected week so the day's list
  // gets the room. Session-only for the same reason `viewMode` is.
  const [gridCollapsed, setGridCollapsed] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorInitialDraft, setEditorInitialDraft] = useState<Partial<TaskDraft> | null>(null);
  // Stable, so the memoized editor isn't re-rendered by every render here.
  const closeEditor = useCallback(() => {
    setEditorVisible(false);
    setEditorInitialDraft(null);
  }, []);
  const [quickAddVisible, setQuickAddVisible] = useState(false);
  // A completion that asks a question asks it here, as the task's own row would.
  const { enqueue, queueProps } = useAnswerFirstCompletion();
  // Subscribed only so a meal edited in the loaded window redraws; the grid's
  // own meals come through entriesInRangeLive.
  const mealEntries = useMealPlanStore(useShallow(s => s.entries));
  const entriesInRangeLive = useMealPlanStore(s => s.entriesInRangeLive);
  const projects = useProjectStore(useShallow(s => s.projects));

  // ==== the month: grid, buckets, events and the selected day's agenda ====
  const days = useMemo(() => buildCalendarGrid(displayMonth, weekStartsOn), [displayMonth, weekStartsOn]);
  /**
   * Every live away span, so a month holding a trip says so.
   *
   * All of them rather than the nearest one, since the grid pages through
   * months and can reach past whichever trip is next. A span already over is
   * kept: a month view of last month is entitled to say you were away.
   */
  const trips = useMemo(() => calendarTrips(projects, dayResetTime), [projects, dayResetTime]);
  const dayHeaders = useMemo(() => weekdayHeaders(weekStartsOn), [weekStartsOn]);

  // Keyed rather than a Date, so the memo below only rebuilds when the day turns.
  const logicalTodayKey = dayKeyOf(getLogicalToday());
  /**
   * The days tasks and events are read over: the month's grid, two days past
   * its last cell (the 3 Day view starting there has the rest of its columns),
   * and in Schedule the two weeks from today. Schedule always opens on today's
   * month (`switchViewMode`), so the range only stretches by the days the
   * month's grid stops short of.
   */
  const scheduleDays = useMemo(
    () => Array.from({ length: SCHEDULE_DAYS }, (_, i) => addDays(dayKeyToDate(logicalTodayKey), i)),
    [logicalTodayKey],
  );
  const rangeDays = useMemo(() => {
    // Reaches one page past the days on screen each way, so the pages a swipe
    // shows beside this one have their tasks (see `usePagePager`): a month's
    // grid reaches a whole month, anything else a week.
    const margin = viewMode === 'schedule' ? 0 : viewMode === 'month' && !gridCollapsed ? PAGE_MARGIN_MONTH_DAYS : PAGE_MARGIN_DAYS;
    let from = addDays(days[0], -margin);
    let to = addDays(days[days.length - 1], MULTI_DAY_COLUMNS - 1 + margin);
    if (viewMode === 'schedule') {
      if (scheduleDays[0] < from) from = scheduleDays[0];
      const last = scheduleDays[scheduleDays.length - 1];
      if (last > to) to = last;
    }
    return daysBetween(from, to);
  }, [days, viewMode, gridCollapsed, scheduleDays]);
  // Only to find each day's task rows; the agenda keeps the ones with a time.
  // Never projected: a repeat that has no row yet has no time to place it by.
  const buckets = useMemo(
    () => buildDayBuckets(allTasks, {
      from: rangeDays[0],
      to: rangeDays[rangeDays.length - 1],
      dayResetTime,
      projecting: false,
      projectFrom: dayKeyToDate(logicalTodayKey),
    }),
    [allTasks, rangeDays, dayResetTime, logicalTodayKey],
  );

  const taskById = useMemo(() => new Map(allTasks.map(t => [t.id, t])), [allTasks]);

  /**
   * Everything else the app knows about the grid's days: trips, meals,
   * birthdays and project deadlines (`calendarExtras.ts`).
   *
   * Built one day wider on each side than the days read, so the grid's first
   * and last rows can tell whether a trip band carries on past them. The meals come
   * through the range read, never the loaded window alone, which is only the
   * week Meal Plan last opened.
   */
  const wideDays = useMemo(
    () => [addDays(rangeDays[0], -1), ...rangeDays, addDays(rangeDays[rangeDays.length - 1], 1)],
    [rangeDays],
  );
  // A read that goes past a store to SQLite, so it is taken again on each
  // focus, after another screen may have written; it stays the same array
  // while it finds the same rows, so the extras below aren't rebuilt over
  // every task for meals that didn't change (see useFocusRefreshedRead).
  // `mealEntries` isn't read: it is what tells the read to run again when a
  // meal in the meal plan's loaded week is edited.
  const gridMeals = useFocusRefreshedRead(
    () => (kitchenEnabled
      ? entriesInRangeLive(dayKeyOf(wideDays[0]), dayKeyOf(wideDays[wideDays.length - 1]))
      : NO_MEALS),
    [wideDays, kitchenEnabled, entriesInRangeLive, mealEntries],
    sameMealPlanEntries,
  );
  const extras = useMemo(
    () => buildDayExtras(wideDays, { trips, meals: gridMeals, people, projects, dayResetTime }),
    [wideDays, gridMeals, trips, people, projects, dayResetTime],
  );
  const selectedExtras = extras.get(selectedKey);

  /**
   * The grid read: every event over the days read (`rangeDays`), so a day
   * past the store's two weeks still has its meetings. Taken again on focus, when the
   * month changes, and whenever the fortnight read changes, which is the
   * store's own signal that the calendar database moved.
   */
  const dayStartOf = useCallback((key: string) => {
    // Noon-anchored, never the key's midnight: under a non-midnight reset the
    // day's start is the reset time on that date, and anchoring from midnight
    // lands on the day before. Same derivation buildDayLoads makes.
    const noon = dayKeyToDate(key);
    noon.setHours(12, 0, 0, 0);
    return getDayStart(noon, dayResetTime);
  }, [dayResetTime]);
  const gridRangeKey = `${dayKeyOf(rangeDays[0])}:${dayKeyOf(rangeDays[rangeDays.length - 1])}`;
  const readGrid = useCallback(() => {
    if (!useSettingsStore.getState().calendarReadEnabled) return;
    const [firstKey, lastKey] = gridRangeKey.split(':');
    void useCalendarStore.getState().refreshGrid(
      addDays(dayStartOf(firstKey), -GRID_READ_MARGIN_DAYS),
      addDays(dayStartOf(lastKey), 1 + GRID_READ_MARGIN_DAYS),
    );
  }, [gridRangeKey, dayStartOf]);
  // Arriving on the screen runs both of these (and so does every return to
  // the tab, since a tab coming back from frozen runs its effects again), which
  // was the grid read twice in a row. The effect stands down when the focus
  // read has just gone out; on its own inputs changing it reads as before.
  const focusReadAt = useRef(0);
  useFocusEffect(useCallback(() => {
    focusReadAt.current = Date.now();
    readGrid();
  }, [readGrid]));
  useEffect(() => {
    if (Date.now() - focusReadAt.current < GRID_READ_COVERS_MS) return;
    readGrid();
  }, [readGrid, calendarEvents, calendarIds, calendarReadEnabled]);

  /**
   * One day's calendar events, and how much is known about it. Shared by
   * every view.
   *
   * - `known`: "couldn't read" and "nothing on" are different answers. The
   *   fortnight read answers first, then the grid read; a day neither covers
   *   is unknown rather than confidently empty.
   * - `tripOnly`: past both, only the trip read reaches, multi-day events,
   *   and the day still reads as not known for anything else, since one long
   *   event says nothing about the meetings around it.
   */
  const eventsForDay = useCallback((key: string): DayEvents => {
    const start = dayStartOf(key);
    const end = addDays(start, 1);
    const reading = calendarReadEnabled && !isDemoModeActive();
    const inWindow = (from: string | null, to: string | null) =>
      !!from && !!to && start >= new Date(from) && end <= new Date(to);
    const inFortnight = reading && calendarLoaded && inWindow(calendarWindowStart, calendarWindowEnd);
    const inGrid = !inFortnight && reading && gridLoaded && inWindow(gridStart, gridEnd);
    const known = inFortnight || inGrid;
    const tripOnly = !known && reading && aheadLoaded && aheadWindowEnd !== null && end <= new Date(aheadWindowEnd);
    const events = inFortnight
      ? eventsIn(calendarEvents, start, end)
      : inGrid ? eventsIn(gridEvents, start, end)
        : tripOnly ? eventsIn(aheadEvents, start, end) : [];
    const shown = events.filter(e => !isEventHidden(hiddenByKey, e));
    return { start, known, tripOnly, events, shown };
  }, [dayStartOf, calendarReadEnabled, calendarLoaded, calendarWindowStart, calendarWindowEnd, gridLoaded,
      gridStart, gridEnd, aheadLoaded, aheadWindowEnd, calendarEvents, gridEvents, aheadEvents, hiddenByKey]);

  // A calendar's color from whichever read last named it. EventKit can hand
  // back an empty string, which counts as none.
  const colorFor = useCallback(
    (calendarId: string) => calendarsById[calendarId]?.color || gridCalendarsById[calendarId]?.color || undefined,
    [calendarsById, gridCalendarsById],
  );

  // Each cell's dots, built once per change to the events rather than per
  // cell per render, so `DayCell`'s memo holds across a selection tap.
  const dotsFor = useCallback((gridDays: readonly Date[]): DotsByDay => {
    const map: DotsByDay = new Map();
    for (const day of gridDays) {
      const key = dayKeyOf(day);
      const { shown } = eventsForDay(key);
      if (shown.length === 0) continue;
      map.set(key, { colors: dayEventColors(shown, colorFor, MAX_EVENT_DOTS), count: shown.length });
    }
    return map;
  }, [eventsForDay, colorFor]);
  const dotsByDay = useMemo(() => dotsFor(days), [days, dotsFor]);

  // The logical day, so the cell ringed as "today" is the day the rest of the
  // app is showing. Before a 02:00 day reset the calendar has already rolled
  // over and Today has not.
  const todayKey = logicalTodayKey;

  /** A day's agenda: its events and timed tasks, and the tasks with no time. */
  const agendaFor = useCallback((key: string, dayEvents: DayEvents): DayAgenda => {
    const tasks = dayRows(dayDetail(buckets.get(key), taskById));
    return buildDayAgenda({
      dayStart: dayEvents.start,
      tasks,
      events: dayEvents.shown,
      // The day's own sun: a trip's destination on a day it covers, else home.
      sunLocation: sunLocationOn(dayEvents.start),
      mergeDuplicates: mergeDuplicateEvents,
      now: key === todayKey ? new Date() : null,
    });
    // `sunLocation` and `projects` are deps because sunLocationOn reads both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buckets, taskById, todayKey, sunLocation, projects, mergeDuplicateEvents]);

  const selectedDay = useMemo(() => eventsForDay(selectedKey), [eventsForDay, selectedKey]);
  const selectedDayStart = selectedDay.start;
  const selectedAgenda = useMemo(() => agendaFor(selectedKey, selectedDay), [agendaFor, selectedKey, selectedDay]);

  /**
   * An event the Day or 3 Day view just moved, drawn where it was put until
   * the calendar read comes back with it there. Without it the block jumps
   * back to its old time for the moment the write and the re-read take.
   * Cleared by the next read (the effect below), or on a failed write.
   */
  const [pendingMove, setPendingMove] = useState<{ event: BusyEvent; start: string; end: string } | null>(null);
  useEffect(() => { setPendingMove(null); }, [calendarEvents, gridEvents]);
  /**
   * A day's events with the pending move applied: the occurrence taken out
   * (matched on its start too, since every occurrence of a repeating event
   * shares an id), and put back on whichever day it now starts on.
   */
  const withPendingMove = useCallback((shown: BusyEvent[], dayStart: Date): BusyEvent[] => {
    if (!pendingMove) return shown;
    const { event } = pendingMove;
    const rest = shown.filter(e => !(e.id === event.id && e.start === event.start));
    const startsAt = Date.parse(pendingMove.start);
    const lands = startsAt >= dayStart.getTime() && startsAt < addDays(dayStart, 1).getTime();
    return lands ? [...rest, { ...event, start: pendingMove.start, end: pendingMove.end }] : rest;
  }, [pendingMove]);
  const timelineEvents = useMemo(
    () => withPendingMove(selectedDay.shown, selectedDayStart),
    [selectedDay, selectedDayStart, withPendingMove],
  );
  const dayTimeline = useMemo(
    () => buildDayTimeline({
      dayStart: selectedDayStart,
      tasks: dayRows(dayDetail(buckets.get(selectedKey), taskById)),
      events: timelineEvents,
      sunLocation: sunLocationOn(selectedDayStart),
      mergeDuplicates: mergeDuplicateEvents,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buckets, taskById, selectedKey, selectedDayStart, timelineEvents, sunLocation, projects, mergeDuplicateEvents],
  );

  // ==== the Day and 3 Day views' drags: making, moving and stretching events ====
  // True while a drag on the timeline holds the finger; the scroll view is off
  // for that long (see DayTimeline's onDragStateChange).
  const [timelineDragging, setTimelineDragging] = useState(false);
  const timelineEventColor = useCallback((eventId: string) => {
    const event = selectedDay.shown.find(e => e.id === eventId);
    return event ? colorFor(event.calendarId) : undefined;
  }, [selectedDay, colorFor]);
  // Only an event wholly on its day: a block the day clipped is part of an
  // event, and dragging the part would move or shorten the whole.
  const readOnlyCalendarOf = useCallback((dayKey: string, eventId: string) => {
    const event = eventsForDay(dayKey).shown.find(e => e.id === eventId);
    const info = event ? calendarsById[event.calendarId] ?? gridCalendarsById[event.calendarId] : undefined;
    return info?.readOnly ? info : null;
  }, [eventsForDay, calendarsById, gridCalendarsById]);
  const canMoveEventOn = useCallback((dayKey: string, eventId: string) => {
    if (isDemoModeActive()) return false;
    const event = eventsForDay(dayKey).shown.find(e => e.id === eventId);
    if (!event || event.allDay) return false;
    if (readOnlyCalendarOf(dayKey, eventId)) return false;
    const dayStart = dayStartOf(dayKey);
    return Date.parse(event.start) >= dayStart.getTime() && Date.parse(event.end) <= addDays(dayStart, 1).getTime();
  }, [eventsForDay, dayStartOf, readOnlyCalendarOf]);
  // Holding an event in a read-only calendar says so up front, where the drop
  // used to be the first place anyone found out ("Couldn't move the event").
  const [readOnlyNotice, setReadOnlyNotice] = useState<{ text: string } | null>(null);
  const clearReadOnlyNotice = useCallback(() => setReadOnlyNotice(null), []);
  const holdLockedEventOn = useCallback((dayKey: string, eventId: string) => {
    const info = readOnlyCalendarOf(dayKey, eventId);
    if (!info) return;
    haptics.impactMedium();
    setReadOnlyNotice({
      text: info.title
        ? `${info.title} is a read-only calendar, so its events can’t be moved.`
        : 'This is a read-only calendar, so its events can’t be moved.',
    });
  }, [readOnlyCalendarOf]);
  const holdLockedTimelineEvent = useCallback(
    (eventId: string) => holdLockedEventOn(selectedKey, eventId),
    [holdLockedEventOn, selectedKey],
  );
  const canMoveTimelineEvent = useCallback(
    (eventId: string) => canMoveEventOn(selectedKey, eventId),
    [canMoveEventOn, selectedKey],
  );
  const atMinutesOn = (dayKey: string, minutes: number) => new Date(dayStartOf(dayKey).getTime() + minutes * 60000);
  const handleCreateRangeOn = (dayKey: string, startMinutes: number, endMinutes: number) => {
    setNewEventSeed({ start: atMinutesOn(dayKey, startMinutes), end: atMinutesOn(dayKey, endMinutes) });
    setNewEventVisible(true);
  };
  const handleCreateRange = (startMinutes: number, endMinutes: number) =>
    handleCreateRangeOn(selectedKey, startMinutes, endMinutes);
  /**
   * Writes a dragged event's new times. Minutes count from the start of the
   * day it was dropped on, which in 3 Day can be another day than its own.
   */
  const handleRescheduleEventOn = async (
    eventId: string, fromKey: string, toKey: string, startMinutes: number, endMinutes: number,
  ) => {
    const event = eventsForDay(fromKey).shown.find(e => e.id === eventId);
    if (!event) return;
    const start = atMinutesOn(toKey, startMinutes);
    const end = atMinutesOn(toKey, endMinutes);
    setPendingMove({ event, start: start.toISOString(), end: end.toISOString() });
    const id = await useEventPeopleStore.getState().moveEvent(event, start, end);
    if (!id) {
      setPendingMove(null);
      alertFailedWithSettings(
        'Couldn’t move the event',
        'Check that calendar access is on in Settings and that this calendar can be changed, then try again.',
      );
      return;
    }
    readGrid();
  };
  const handleRescheduleEvent = (eventId: string, startMinutes: number, endMinutes: number) =>
    handleRescheduleEventOn(eventId, selectedKey, selectedKey, startMinutes, endMinutes);
  const dayMeals = selectedExtras?.meals ?? NO_MEALS;

  // Only drawn on the day you are actually in.
  const nowMinutesOn = (key: string, start: Date) => (key === todayKey
    ? Math.round((Date.now() - start.getTime()) / 60000)
    : null);
  const nowMinutes = nowMinutesOn(selectedKey, selectedDayStart);
  const reading = calendarReadEnabled && !isDemoModeActive();

  // ==== 3 Day and Week: several days on one clock ====
  // 3 Day is the selected day and the two after it; Week is the week holding
  // the selected day, starting on the weekStartsOn setting like the month grid,
  // so its days are always inside the grid the buckets are read over.
  const multiDayFirst = useMemo(
    () => (viewMode === 'week'
      ? startOfWeek(dayKeyToDate(selectedKey), { weekStartsOn })
      : dayKeyToDate(selectedKey)),
    [viewMode, selectedKey, weekStartsOn],
  );
  const multiDayCount = viewMode === 'week' ? 7 : MULTI_DAY_COLUMNS;
  /** The columns of the page that starts on `first`: this one's, or a neighbor's drawn beside it. */
  const columnsFor = useCallback((first: Date): MultiDayColumn[] => Array.from({ length: multiDayCount }, (_, i) => {
    const date = addDays(first, i);
    const key = dayKeyOf(date);
    const dayEvents = eventsForDay(key);
    const timeline = buildDayTimeline({
      dayStart: dayEvents.start,
      tasks: dayRows(dayDetail(buckets.get(key), taskById)),
      events: withPendingMove(dayEvents.shown, dayEvents.start),
      sunLocation: sunLocationOn(dayEvents.start),
      mergeDuplicates: mergeDuplicateEvents,
    });
    return {
      key,
      date,
      dayStart: dayEvents.start,
      timeline,
      isToday: key === todayKey,
      nowMinutes: key === todayKey ? Math.round((Date.now() - dayEvents.start.getTime()) / 60000) : null,
      untimed: timeline.unplaced.filter(t => !t.completed).length,
    };
    // `sunLocation` and `projects` are deps because sunLocationOn reads both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [multiDayCount, eventsForDay, withPendingMove, buckets, taskById, todayKey, sunLocation, projects, mergeDuplicateEvents]);
  const multiDayColumns = useMemo(
    () => (viewMode === 'threeDay' || viewMode === 'week' ? columnsFor(multiDayFirst) : []),
    [viewMode, multiDayFirst, columnsFor],
  );
  // The header's rows (all-day bars, "+N more", task counts) differ from page to page, and the
  // hours sit under it, so a page with fewer rows pulled them up and one with more pushed them
  // down. Every page holds space for the most any page in this view has needed (the pages beside
  // this one included, so a swipe doesn't resize it), and it only grows until the view changes.
  const headerReserveRef = useRef<{ view: string; reserve: HeaderReserve }>({ view: '', reserve: NO_HEADER_RESERVE });
  const headerReserve = useMemo(() => {
    if (viewMode !== 'threeDay' && viewMode !== 'week') return NO_HEADER_RESERVE;
    let reserve = headerReserveRef.current.view === viewMode ? headerReserveRef.current.reserve : NO_HEADER_RESERVE;
    for (const offset of [-1, 0, 1]) {
      reserve = mergeHeaderReserve(reserve, headerNeeds(offset === 0 ? multiDayColumns : columnsFor(addDays(multiDayFirst, offset * multiDayCount))));
    }
    headerReserveRef.current = { view: viewMode, reserve };
    return reserve;
  }, [viewMode, multiDayColumns, columnsFor, multiDayFirst, multiDayCount]);
  // A column's event color, by event id, over the given columns' events.
  const eventColorIn = useCallback((columns: readonly MultiDayColumn[]) => (eventId: string) => {
    for (const column of columns) {
      const event = eventsForDay(column.key).shown.find(e => e.id === eventId);
      if (event) return colorFor(event.calendarId);
    }
    return undefined;
  }, [eventsForDay, colorFor]);
  const multiDayEventColor = useMemo(() => eventColorIn(multiDayColumns), [eventColorIn, multiDayColumns]);

  // ==== Schedule: two weeks from today, empty runs folded ====
  const scheduleItems = useMemo(() => {
    if (viewMode !== 'schedule') return [];
    return scheduleDays.map(day => {
      const key = dayKeyOf(day);
      const dayEvents = eventsForDay(key);
      const agenda = agendaFor(key, dayEvents);
      const isEmpty = agenda.items.length === 0 && agenda.allDay.length === 0
        && agenda.untimed.length === 0 && !hasDayNotes(extras.get(key), true) && dayEvents.known;
      return { day, key, dayEvents, agenda, isEmpty };
    });
  }, [viewMode, scheduleDays, eventsForDay, agendaFor, extras]);
  const scheduleList = useMemo(
    () => scheduleBlocks(scheduleItems.map(({ key, isEmpty }) => ({ key, isEmpty })), todayKey),
    [scheduleItems, todayKey],
  );
  const detailScrollRef = useRef<ScrollView>(null);

  // The timelines draw the whole day, so the page opens scrolled to the hour
  // that matters (`openingMinute`) rather than at the day's start.
  const onTimelineLayout = useTimelineOpenScroll(
    detailScrollRef,
    viewMode === 'day' ? DAY_HOUR_HEIGHT : MULTI_DAY_HOUR_HEIGHT,
    () => (viewMode === 'day'
      ? openingMinute({ dayStart: selectedDayStart, nowMinutes, entryStarts: dayTimeline.entries.map(e => e.startMinutes) })
      : openingMinute({
        dayStart: multiDayColumns[0]?.dayStart ?? selectedDayStart,
        nowMinutes: multiDayColumns.find(c => c.nowMinutes !== null)?.nowMinutes ?? null,
        entryStarts: multiDayColumns.flatMap(c => c.timeline.entries.map(e => e.startMinutes)),
      })),
  );

  const selectedDate = dayKeyToDate(selectedKey);

  // ==== moving between days and months ====
  /**
   * Paging carries the selection with it, because a detail pane naming a day
   * that's no longer on screen is worse than an arbitrary one: the heading
   * would still read "Monday, August 10" under a September grid. Landing on
   * today when you page back into this month, and on the 1st otherwise, keeps
   * the two halves of the screen talking about the same month at all times.
   */
  // Stepping a day carries the month with it: the buckets are built over the
  // displayed month's grid, so a day outside it would resolve to nothing.
  const stepDay = (delta: number) => {
    const next = addDays(dayKeyToDate(selectedKey), delta);
    setSelectedKey(dayKeyOf(next));
    if (!isSameMonth(next, displayMonth)) setDisplayMonth(startOfMonth(next));
  };


  const stepMonth = (delta: number) => {
    const next = addMonths(displayMonth, delta);
    // The logical today, as goToToday and the initial state use: in the grace
    // window before dayResetTime the calendar date is already tomorrow.
    const today = getLogicalToday();
    setDisplayMonth(next);
    setSelectedKey(dayKeyOf(isSameMonth(next, today) ? today : startOfMonth(next)));
  };

  // Search is its own panel over the screen (CalendarSearchPanel). A result
  // moves the month and day to the event's, then opens its peek card.
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearchResult = (key: string, event: BusyEvent) => {
    setSearchOpen(false);
    setDisplayMonth(startOfMonth(dayKeyToDate(key)));
    openEvent(key, event);
  };

  const goToToday = () => {
    haptics.tap();
    // Lands on the same day the "today" ring is drawn on, above.
    const today = getLogicalToday();
    setDisplayMonth(startOfMonth(today));
    setSelectedKey(dayKeyOf(today));
  };

  // One callback for all forty-two cells, so `DayCell`'s memo holds — see its
  // own note. The cell hands its key back rather than each cell closing over
  // its own.
  const selectDay = useCallback((key: string) => {
    haptics.tap();
    setSelectedKey(key);
  }, []);

  // The header's arrows, which a sideways swipe on the grid or the Day, 3 Day
  // and Week views also turns. Schedule doesn't page. Neither this nor
  // stepDay/stepMonth buzzes: a swipe is silent, and the arrows tap in
  // `tapPeriod`.
  const pagePeriod = (direction: 1 | -1) => {
    if (viewMode === 'month') {
      if (gridCollapsed) stepDay(7 * direction); else stepMonth(direction);
    } else if (viewMode === 'threeDay' || viewMode === 'week') {
      stepDay(multiDayCount * direction);
    } else {
      stepDay(direction);
    }
  };

  // The arrows slide the page the way a swipe does when its neighbors are
  // drawn, and change the period at once when they aren't (just after a view
  // switch) or Schedule is showing.
  const tapPeriod = (direction: 1 | -1) => {
    haptics.tap();
    const pager = viewMode === 'month' ? gridPager : viewMode === 'schedule' ? null : detailPager;
    if (!pager?.turn(direction)) pagePeriod(direction);
  };

  // SegmentedControl taps its own haptic.
  const switchViewMode = (mode: CalendarViewMode) => {
    // Schedule always starts at today, so the month and the selection follow
    // it there, which also keeps the days read to today's month.
    if (mode === 'schedule') {
      const today = getLogicalToday();
      setDisplayMonth(startOfMonth(today));
      setSelectedKey(dayKeyOf(today));
    }
    detailScrollRef.current?.scrollTo({ y: 0, animated: false });
    setViewMode(mode);
  };

  // ==== tasks: the timed ones' taps, the untimed link, the editor and quick add ====
  const editTask = useCallback((task: Task) => {
    haptics.tap();
    setEditorInitialDraft(null);
    setEditingTask(task);
    setEditorVisible(true);
  }, []);
  // A tap on a task opens its peek card (`TaskPeekSheet`), whose Edit opens the editor.
  const [peekTask, setPeekTask] = useState<Task | null>(null);
  const [peekTaskVisible, setPeekTaskVisible] = useState(false);
  const openTask = useCallback((task: Task) => {
    haptics.tap();
    setPeekTask(task);
    setPeekTaskVisible(true);
  }, []);

  /**
   * A timed task's box does what its own row's would for the plain cases: a
   * tick, an untick, or the question it asks first. Everything else a row's
   * box can mean (logging one unit of a target, a slip, picking a meal) is
   * the row's to handle, so the box takes you to it on Today rather than
   * restating that switch here.
   */
  const toggleTask = useCallback((task: Task) => {
    const tap = completionTapFor(task);
    if (tap === 'uncomplete') {
      haptics.tap();
      uncompleteTask(task.id);
    } else if (tap === 'complete') {
      haptics.success();
      completeTask(task.id);
    } else if (tap === 'ask' || tap === 'mission') {
      haptics.tap();
      enqueue([task.id]);
    } else {
      haptics.tap();
      resetToLocateTask(task.id, true, true);
    }
  }, [completeTask, uncompleteTask, enqueue]);

  // Tapping an event opens the peek card (`EventPeekSheet`); its Details button
  // opens the event sheet narrowed to that event (`focus`). With no event the
  // sheet lists the day.
  const [focusEvent, setFocusEvent] = useState<BusyEvent | null>(null);
  const [peekEvent, setPeekEvent] = useState<BusyEvent | null>(null);
  const [peekVisible, setPeekVisible] = useState(false);
  // The other calendars a merged event is on, named for the peek sheet's "Also on".
  const [peekAlsoOn, setPeekAlsoOn] = useState<string[]>([]);
  const openEvent = useCallback((key: string, event: BusyEvent | null = null) => {
    haptics.tap();
    setSelectedKey(key);
    if (event) {
      setPeekAlsoOn(mergeDuplicateEvents
        ? otherCopiesOf(eventsForDay(key).shown, event.id)
          .map(copy => calendarsById[copy.calendarId]?.title ?? gridCalendarsById[copy.calendarId]?.title)
          .filter((title): title is string => !!title)
        : []);
      setPeekEvent(event);
      setPeekVisible(true);
      return;
    }
    setFocusEvent(null);
    setEventsSheetVisible(true);
  }, [mergeDuplicateEvents, eventsForDay, calendarsById, gridCalendarsById]);
  // Edit from the peek card opens the event's edit card straight away.
  const [editTarget, setEditTarget] = useState<{ eventId: string; occurrenceStart: string } | null>(null);
  const [editVisible, setEditVisible] = useState(false);
  const editEvent = useCallback((event: BusyEvent) => {
    setEditTarget({ eventId: event.id, occurrenceStart: event.start });
    setPeekVisible(false);
    setEditVisible(true);
  }, []);
  const openEventDetails = useCallback((event: BusyEvent) => {
    setFocusEvent(event);
    setPeekVisible(false);
    setEventsSheetVisible(true);
  }, []);

  /** The line under a day's agenda leading to its other tasks, or null with none. */
  const untimedLinkFor = (key: string, count: number): UntimedLink | null => {
    if (count === 0) return null;
    const target = untimedTargetFor(key, todayKey);
    return {
      label: describeUntimed(count),
      action: target === 'later' ? 'Open in Later' : 'Open Today',
      onPress: () => {
        haptics.tap();
        if (target === 'later') showTodayViewMode('later', key, true);
        else showTodayViewMode('today', undefined, true);
      },
    };
  };

  // Quick add already seeds the selected day onto the draft's own date field
  // (see the seed prop below) — "More details" just carries the same draft
  // into the full editor instead of dropping it.
  const handleQuickAddOpenFull = (draft: TaskDraft) => {
    setQuickAddVisible(false);
    setEditingTask(null);
    setEditorInitialDraft(draft);
    setEditorVisible(true);
  };
  // Stable, because QuickAddModal is memoized and stays mounted while hidden:
  // a fresh prop each render would re-render the hidden sheet with this screen.
  const onQuickAddClose = useStableCallback(() => { setQuickAddVisible(false); setQuickAddTime(null); setSlotDayKey(null); });
  const onQuickAddOpenFull = useStableCallback(handleQuickAddOpenFull);
  // A tapped time on the day view adds a start time (`windowStart`, which is
  // what places a task on the axis) to the day the seed already carries.
  const [quickAddTime, setQuickAddTime] = useState<string | null>(null);
  // The day a time was tapped on, which in the 3 Day view need not be the
  // selected one; quick add dates its task from it.
  const [slotDayKey, setSlotDayKey] = useState<string | null>(null);
  const quickAddDate = dayKeyToDate(slotDayKey ?? selectedKey);
  const quickAddSeed = useMemo(
    () => ({ dueDate: dayKeyToDate(slotDayKey ?? selectedKey).toISOString(), ...(quickAddTime ? { windowStart: quickAddTime } : {}) }),
    [slotDayKey, selectedKey, quickAddTime],
  );
  // The empty-slot menu on the day view, and the event it may seed.
  const [slotMenu, setSlotMenu] = useState<{ at: Date; anchor: CardAnchor } | null>(null);
  const [slotMenuOpen, setSlotMenuOpen] = useState(false);
  const [newEventSeed, setNewEventSeed] = useState<QuickEventSeed | null>(null);
  const handlePressSlotOn = useCallback((dayKey: string, minutes: number, pageX: number, pageY: number) => {
    haptics.tap();
    setSlotDayKey(dayKey);
    setSlotMenu({ at: new Date(dayStartOf(dayKey).getTime() + minutes * 60000), anchor: { x: pageX, y: pageY } });
    setSlotMenuOpen(true);
  }, [dayStartOf]);
  const handlePressSlot = useCallback(
    (minutes: number, pageX: number, pageY: number) => handlePressSlotOn(selectedKey, minutes, pageX, pageY),
    [handlePressSlotOn, selectedKey],
  );
  // The add button dragged onto the Week or 3 Day grid: the way to add on a
  // slot an event covers, where a tap opens the event.
  const timelineRef = useRef<TimelineFabHandle>(null);
  const fabDrag = useCalendarFabDrag({
    scrollRef: detailScrollRef,
    timelineRef,
    enabled: viewMode === 'day' || viewMode === 'threeDay' || viewMode === 'week',
    onDrop: handlePressSlotOn,
    onDraggingChange: setTimelineDragging,
  });
  const handlePressTimelineTask = useCallback((taskId: string) => {
    const task = useTaskStore.getState().tasks.find(t => t.id === taskId);
    if (task) openTask(task);
  }, [openTask]);
  // A box on a timeline's task block: the same answer as the agenda's box.
  const handleToggleTimelineTask = useCallback((taskId: string) => {
    const task = useTaskStore.getState().tasks.find(t => t.id === taskId);
    if (task) toggleTask(task);
  }, [toggleTask]);

  // The month as six rows of seven, so each row can carry its own trip band.
  const gridRows = useMemo(
    () => Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7)),
    [days],
  );

  // The rows drawn: all of them, or only the one holding the selected day. A
  // selection outside the grid (it can't happen through paging) falls back to
  // the full month rather than drawing nothing.
  const visibleGridRows = useMemo(() => {
    if (!gridCollapsed) return gridRows;
    const week = gridRows.find(row => row.some(d => dayKeyOf(d) === selectedKey));
    return week ? [week] : gridRows;
  }, [gridCollapsed, gridRows, selectedKey]);

  /**
   * The trips under one row of cells, a band per run of days with the trip's
   * name on it, the way a multi-day event draws in a calendar app. Ends that
   * carry on into the next or previous row are left square, so a trip across
   * a weekend reads as one band broken by the row rather than two trips.
   *
   * Not tappable: the cells above it are what a tap is for, and the day's list
   * names the trip with a link to its project.
   */
  const renderTripBands = (row: readonly Date[]) => {
    const keys = row.map(dayKeyOf);
    const lanes = tripBandLanes(
      keys,
      extras,
      dayKeyOf(addDays(row[0], -1)),
      dayKeyOf(addDays(row[row.length - 1], 1)),
    );
    if (lanes.length === 0) return null;
    return (
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {lanes.map((lane, i) => (
          <View key={i} style={styles.tripLane}>
            {lane.map(segment => (
              <View
                key={segment.projectId}
                style={[
                  styles.tripBand,
                  {
                    left: segment.startCol * cellSize + (segment.continuesBefore ? 0 : 3),
                    width: segment.span * cellSize - (segment.continuesBefore ? 0 : 3) - (segment.continuesAfter ? 0 : 3),
                  },
                  segment.continuesBefore && styles.tripBandOpenStart,
                  segment.continuesAfter && styles.tripBandOpenEnd,
                ]}
              >
                <Ionicons name="airplane" size={10} color={colors.text} />
                {/* One cell can't hold a name, only its first letters, so a
                    one-day piece (usually a trip's tail spilling into the
                    next row) is the plane alone. */}
                {segment.span > 1 && (
                  <Text maxFontSizeMultiplier={textScale.fixed} style={styles.tripBandText} numberOfLines={1}>{segment.name}</Text>
                )}
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  };

  /**
   * The day's "On this day" card: the trip you're on, the meals planned,
   * whose birthday it is and which project is due. Facts about the day the
   * app knows on its own rather than events on the calendar, so plain lines
   * above the agenda. A line with somewhere to go (a project, a person) opens it.
   *
   * The day view passes `includeMeals: false`, since its timeline band already
   * draws them.
   */
  const renderNotes = (dayExtras: DayExtras | undefined, includeMeals: boolean) => {
    if (!dayExtras || !hasDayNotes(dayExtras, includeMeals)) return null;
    const lines: { key: string; icon: React.ComponentProps<typeof Ionicons>['name']; text: string; onPress?: () => void; label?: string }[] = [
      ...dayExtras.trips.map(t => ({
        key: `trip-${t.projectId}`,
        icon: 'airplane-outline' as const,
        text: `Away: ${t.name}`,
        onPress: () => navigation.navigate('ProjectDetail', { projectId: t.projectId }),
        label: `Away: ${t.name}. Opens the project.`,
      })),
      // A meal made from a recipe opens the recipe; one typed in by name has
      // nothing to open but its day on the meal plan.
      ...(includeMeals ? dayExtras.meals : []).map(m => ({
        key: `meal-${m.id}`,
        icon: 'restaurant-outline' as const,
        text: `${MEAL_SLOT_LABELS[m.slot]}: ${m.title}`,
        onPress: m.recipeId
          ? () => navigation.navigate('RecipeDetail', { recipeId: m.recipeId! })
          : () => resetToMealPlan(m.date, null, null, true),
        label: `${MEAL_SLOT_LABELS[m.slot]}: ${m.title}. ${m.recipeId ? 'Opens the recipe.' : 'Opens the meal plan.'}`,
      })),
      ...dayExtras.birthdays.map(b => ({
        key: `bday-${b.personId}`,
        icon: 'gift-outline' as const,
        text: b.title,
        onPress: () => navigation.navigate('PersonDetail', { personId: b.personId }),
        label: `${b.title}. Opens their page.`,
      })),
      ...dayExtras.projectDeadlines.map(d => ({
        key: `deadline-${d.projectId}`,
        icon: 'flag-outline' as const,
        text: `${d.name} deadline`,
        onPress: () => navigation.navigate('ProjectDetail', { projectId: d.projectId }),
        label: `${d.name} deadline. Opens the project.`,
      })),
    ];
    return (
      <View style={styles.notesCard}>
        {lines.map((line, i) => {
          const body = (
            <>
              <Ionicons name={line.icon} size={16} color={colors.textSecondary} />
              <Text style={styles.noteText} numberOfLines={1}>{line.text}</Text>
              {line.onPress && <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />}
            </>
          );
          const rowStyle = [styles.noteRow, i > 0 && styles.noteRowDivided];
          return line.onPress ? (
            <TouchableOpacity
              key={line.key}
              style={rowStyle}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); line.onPress!(); }}
              accessibilityRole="button"
              accessibilityLabel={line.label}
            >
              {body}
            </TouchableOpacity>
          ) : (
            <View key={line.key} style={rowStyle}>{body}</View>
          );
        })}
      </View>
    );
  };

  /**
   * Why a day's events can't be shown, when they can't. "Nothing scheduled"
   * under a day nobody read would be a confident lie.
   */
  const unreadNote = (dayEvents: DayEvents): string | null => {
    if (!reading) return isDemoModeActive() ? null : 'Turn on Read my calendar in Settings to see your events here.';
    if (dayEvents.known) return null;
    return dayEvents.tripOnly
      ? 'Only events lasting several days are read this far ahead.'
      : 'Calendar not read for this day yet.';
  };

  /** One day as notes, then its agenda, then the way to its other tasks. */
  const renderAgendaDay = (key: string, dayEvents: DayEvents, agenda: DayAgenda, includeMeals: boolean) => {
    const note = unreadNote(dayEvents);
    return (
      <View style={styles.dayBody}>
        {renderNotes(extras.get(key), includeMeals)}
        <CalendarAgenda
          agenda={agenda}
          dayStart={dayEvents.start}
          colorFor={colorFor}
          use24Hour={use24Hour}
          nowMinutes={nowMinutesOn(key, dayEvents.start)}
          onPressEvent={event => openEvent(key, event)}
          onPressTask={openTask}
          onToggleTask={toggleTask}
          untimed={untimedLinkFor(key, agenda.untimed.length)}
          emptyText={note ?? 'Nothing scheduled.'}
        />
        {note !== null && agenda.items.length > 0 && <Text style={styles.unreadNote}>{note}</Text>}
      </View>
    );
  };

  /** "Today", "Tomorrow", or the weekday: a Schedule section's heading. */
  const scheduleDayName = (key: string, day: Date) => {
    if (key === todayKey) return 'Today';
    if (key === dayKeyOf(addDays(dayKeyToDate(todayKey), 1))) return 'Tomorrow';
    return format(day, 'EEEE');
  };

  /**
   * Two weeks from today as one list: each day with something on it as its
   * own section, and every run of days with nothing as a single dim line.
   */
  const renderSchedule = () => scheduleList.map(block => {
    if (block.kind === 'quiet') {
      const from = dayKeyToDate(block.from);
      const to = dayKeyToDate(block.to);
      const span = block.count === 1
        ? format(from, 'EEE, MMM d')
        : `${format(from, 'EEE, MMM d')} – ${format(to, 'EEE, MMM d')}`;
      return (
        <Text key={`quiet-${block.from}`} style={styles.quietRun}>{span} · Nothing scheduled</Text>
      );
    }
    const item = scheduleItems.find(it => it.key === block.key);
    if (!item) return null;
    const summary = summarizeAgenda(item.agenda);
    return (
      <View key={item.key} style={styles.scheduleDay}>
        <View style={styles.detailHeading}>
          <Text style={[styles.scheduleDayName, item.key === todayKey && styles.scheduleDayNameToday]}>
            {scheduleDayName(item.key, item.day)}
            <Text style={styles.scheduleDayDate}>  {format(item.day, 'MMM d')}</Text>
          </Text>
          {summary !== '' && <Text style={styles.detailSummary}>{summary}</Text>}
        </View>
        {renderAgendaDay(item.key, item.dayEvents, item.agenda, true)}
      </View>
    );
  });

  const multiDayLabel = (() => {
    const first = multiDayFirst;
    const last = addDays(first, multiDayCount - 1);
    return isSameMonth(first, last)
      ? `${format(first, 'MMM d')} – ${format(last, 'd')}`
      : `${format(first, 'MMM d')} – ${format(last, 'MMM d')}`;
  })();
  const scheduleLabel = `${format(scheduleDays[0], 'MMM d')} – ${format(scheduleDays[scheduleDays.length - 1], 'MMM d')}`;

  const selectedSummary = summarizeAgenda(selectedAgenda);
  const selectedUntimed = untimedLinkFor(selectedKey, dayTimeline.unplaced.filter(t => !t.completed).length);

  // ==== paging: the pages drawn beside the one showing ====
  // A swipe moves the page with the finger and the neighbors come in beside
  // it (`usePagePager`). The neighbors are drawn with the same data as the
  // page they become, and are never touchable.
  const multiDay = viewMode === 'threeDay' || viewMode === 'week';
  const gridPager = usePagePager({
    enabled: viewMode === 'month',
    onPrev: () => pagePeriod(-1),
    onNext: () => pagePeriod(1),
    pageKey: `${dayKeyOf(displayMonth)}:${selectedKey}:${gridCollapsed}`,
  });
  // Swiping the page under the grid moves the selected day, where the grid's
  // own swipe turns the month: the list is about one day. Off while a
  // timeline drag is live, which owns sideways moves in 3 Day and Week.
  const detailPager = usePagePager({
    enabled: viewMode !== 'schedule' && !timelineDragging,
    pages: viewMode !== 'schedule',
    onPrev: () => (viewMode === 'month' ? stepDay(-1) : pagePeriod(-1)),
    onNext: () => (viewMode === 'month' ? stepDay(1) : pagePeriod(1)),
    pageKey: `${viewMode}:${selectedKey}`,
  });

  /** A month's grid as rows of seven. */
  const rowsOfGrid = (gridDays: readonly Date[]) =>
    Array.from({ length: Math.ceil(gridDays.length / 7) }, (_, i) => gridDays.slice(i * 7, i * 7 + 7));

  /**
   * The grid's weekday names and rows. The page showing is the interactive
   * one; a neighbor is drawn from what its page will be once it is turned to
   * (`stepMonth`, `stepDay`: the month it shows and the day it selects).
   */
  const renderGridPage = (rows: readonly (readonly Date[])[], month: Date, selected: string, dots: DotsByDay, interactive: boolean) => (
    <>
      <View style={styles.dayHeaders}>
        {dayHeaders.map((d, i) => (
          <View key={i} style={styles.dayHeaderCell}>
            <Text maxFontSizeMultiplier={textScale.badge} style={styles.dayHeaderText}>{d}</Text>
          </View>
        ))}
      </View>

      <View>
        {rows.map(row => (
          <View key={dayKeyOf(row[0])}>
            <View style={styles.gridRow}>
              {row.map(day => {
                const key = dayKeyOf(day);
                const cellDots = dots.get(key);
                return (
                  <DayCell
                    key={key}
                    dayKey={key}
                    day={day}
                    dots={cellDots?.colors ?? NO_DOTS}
                    eventCount={cellDots?.count ?? 0}
                    inMonth={isSameMonth(day, month)}
                    isToday={key === todayKey}
                    isSelected={key === selected}
                    styles={styles}
                    onSelect={interactive ? selectDay : NOOP}
                  />
                );
              })}
            </View>
            {renderTripBands(row)}
          </View>
        ))}
      </View>
    </>
  );
  const renderGridNeighbor = (offset: -1 | 1) => {
    if (gridCollapsed) {
      const target = addDays(selectedDate, 7 * offset);
      const month = isSameMonth(target, displayMonth) ? displayMonth : startOfMonth(target);
      const targetKey = dayKeyOf(target);
      const week = rowsOfGrid(buildCalendarGrid(month, weekStartsOn)).find(row => row.some(d => dayKeyOf(d) === targetKey));
      if (!week) return null;
      return renderGridPage([week], month, targetKey, dotsFor(week), false);
    }
    const month = addMonths(displayMonth, offset);
    const today = getLogicalToday();
    const gridDays = buildCalendarGrid(month, weekStartsOn);
    return renderGridPage(rowsOfGrid(gridDays), month, dayKeyOf(isSameMonth(month, today) ? today : startOfMonth(month)), dotsFor(gridDays), false);
  };

  /** The month's day heading, for a day other than the selected one. */
  const renderDetailHeading = (key: string, summary: string) => (
    <View style={styles.detailHeading}>
      <Text style={styles.detailDate}>
        {format(dayKeyToDate(key), 'EEEE, MMMM d')}{key === todayKey ? ' · Today' : ''}
      </Text>
      {summary !== '' && <Text style={styles.detailSummary}>{summary}</Text>}
    </View>
  );
  const renderHeadingNeighbor = (offset: -1 | 1) => {
    const key = dayKeyOf(addDays(selectedDate, offset));
    return renderDetailHeading(key, summarizeAgenda(agendaFor(key, eventsForDay(key))));
  };

  /** The days' header of the 3 Day and Week page that starts `offset` pages away. */
  const renderMultiDayHeaderNeighbor = (offset: -1 | 1) => {
    const columns = columnsFor(addDays(multiDayFirst, offset * multiDayCount));
    return (
      <MultiDayHeader
        reserve={headerReserve}
        key={`${viewMode}:${columns[0]?.key}`}
        columns={columns}
        narrow={viewMode === 'week'}
        eventColor={eventColorIn(columns)}
        onPressDay={NOOP}
        onPressAllDay={NOOP}
        onPressUntimed={NOOP}
      />
    );
  };

  /** The hours (or the agenda) of the page `offset` pages away. */
  const renderBodyNeighbor = (offset: -1 | 1) => {
    if (multiDay) {
      const columns = columnsFor(addDays(multiDayFirst, offset * multiDayCount));
      // The same tree as the page showing (`View key={viewMode}`, then the
      // timeline), so the turn that makes this the page showing keeps its instance.
      return (
        <View key={viewMode}>
          <MultiDayTimeline
            columns={columns}
            narrow={viewMode === 'week'}
            use24Hour={use24Hour}
            eventColor={eventColorIn(columns)}
            onPressEvent={NOOP}
            onPressTask={NOOP}
            onToggleTask={NOOP}
          />
        </View>
      );
    }
    const key = dayKeyOf(addDays(selectedDate, offset));
    const dayEvents = eventsForDay(key);
    if (viewMode === 'month') return renderAgendaDay(key, dayEvents, agendaFor(key, dayEvents), true);
    const timeline = buildDayTimeline({
      dayStart: dayEvents.start,
      tasks: dayRows(dayDetail(buckets.get(key), taskById)),
      events: withPendingMove(dayEvents.shown, dayEvents.start),
      sunLocation: sunLocationOn(dayEvents.start),
      mergeDuplicates: mergeDuplicateEvents,
    });
    const untimed = untimedLinkFor(key, timeline.unplaced.filter(t => !t.completed).length);
    // The same four children as the page showing, in the same order, so the
    // turn that makes this the page showing keeps its instance.
    return (
      <>
        {renderNotes(extras.get(key), false)}
        {null}
        <View>
          <DayTimeline
            dayKey={key}
            dayStart={dayEvents.start}
            timeline={timeline}
            meals={extras.get(key)?.meals ?? NO_MEALS}
            busyKnown={dayEvents.known}
            tripOnly={dayEvents.tripOnly}
            use24Hour={use24Hour}
            nowMinutes={nowMinutesOn(key, dayEvents.start)}
            onPressTask={NOOP}
            onToggleTask={NOOP}
            eventColor={timelineEventColor}
          />
        </View>
        {untimed && (
          <View style={styles.dayBody}>
            <UntimedRow link={untimed} />
          </View>
        )}
      </>
    );
  };

  // ==== render. Everything below is JSX ====
  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Calendar"
        compact
        // The period on screen is the title, with its arrows, so the hour grid
        // gets the row a separate pager took. Schedule doesn't page: it is
        // always the two weeks from today.
        titleSlot={viewMode === 'schedule' ? (
          <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">{scheduleLabel}</Text>
        ) : viewMode === 'month' ? (
          // Collapsed to one week, the arrows page by week and the label follows
          // the selected day, since the week can straddle two months.
          <PeriodNav
            inline
            label={format(gridCollapsed ? selectedDate : displayMonth, 'MMMM yyyy')}
            onPrev={() => tapPeriod(-1)}
            onNext={() => tapPeriod(1)}
            prevAccessibilityLabel={gridCollapsed ? 'Previous week' : 'Previous month'}
            nextAccessibilityLabel={gridCollapsed ? 'Next week' : 'Next month'}
          />
        ) : viewMode === 'threeDay' || viewMode === 'week' ? (
          <PeriodNav
            inline
            label={multiDayLabel}
            onPrev={() => tapPeriod(-1)}
            onNext={() => tapPeriod(1)}
            prevAccessibilityLabel={viewMode === 'week' ? 'Previous week' : 'Previous three days'}
            nextAccessibilityLabel={viewMode === 'week' ? 'Next week' : 'Next three days'}
          />
        ) : (
          <PeriodNav
            inline
            label={`${selectedKey === todayKey ? 'Today' : format(selectedDate, 'EEE')}, ${format(selectedDate, 'MMM d')}`}
            onPrev={() => tapPeriod(-1)}
            onNext={() => tapPeriod(1)}
            prevAccessibilityLabel="Previous day"
            nextAccessibilityLabel="Next day"
          />
        )}
        actions={withScreenSettings([
          // Re-reads the system calendar now, for an event just changed in
          // another app. Absent when nothing is being read (or in a demo).
          ...(reading ? [{
            icon: 'sync-outline' as const,
            onPress: async () => {
              haptics.tap();
              setSyncingCalendar(true);
              try {
                const cal = useCalendarStore.getState();
                await Promise.all([cal.refresh(), cal.refreshAhead()]);
                readGrid();
              } finally {
                setSyncingCalendar(false);
              }
            },
            loading: syncingCalendar,
            disabled: syncingCalendar,
            accessibilityLabel: 'Sync calendar events',
          }] : []),
          // Absent when nothing is being read, as the sync button is.
          ...(reading ? [{
            icon: 'search' as const,
            onPress: () => { haptics.tap(); setSearchOpen(true); },
            accessibilityLabel: 'Search events',
          }] : []),
          {
            icon: 'today-outline',
            onPress: goToToday,
            accessibilityLabel: 'Go to today',
          },
        ], screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      {searchOpen && <CalendarSearchPanel onClose={() => setSearchOpen(false)} onSelect={openSearchResult} />}

      <View style={styles.viewModes}>
        <SegmentedControl
          options={VIEW_MODES}
          value={viewMode}
          onChange={switchViewMode}
          surface="page"
          label="Calendar view"
        />
      </View>

      {viewMode === 'month' && (
      <View style={styles.calendar} {...gridPager.handlers}>
        <PagerTrack
          pager={gridPager}
          renderPage={offset => (offset === 0
            ? renderGridPage(visibleGridRows, displayMonth, selectedKey, dotsByDay, true)
            : renderGridNeighbor(offset))}
        />
        {/* Says what a tap does rather than being a bare chevron: the grid
            folds to the selected week so the day's list can have the screen. */}
        <View style={styles.gridToggleRow}>
          <PressableScale
            style={styles.gridToggle}
            onPress={() => { haptics.tap(); animateLayout(); setGridCollapsed(c => !c); }}
            accessibilityLabel={gridCollapsed ? 'Show the whole month' : 'Show only this week'}
          >
            <RotatingChevron open={!gridCollapsed} size={iconSize.sm} color={colors.textSecondary} />
            <Text style={styles.gridToggleText}>{gridCollapsed ? 'Month' : 'Week'}</Text>
          </PressableScale>
        </View>
      </View>
      )}

      {/* One frame around the day's heading or the days' header and the hours
          under it, so a swipe anywhere on them turns the page, and the header
          and the hours slide together. */}
      <View style={styles.detail} {...detailPager.handlers}>
      {viewMode === 'month' && (
        <PagerTrack
          pager={detailPager}
          style={styles.detailHeader}
          renderPage={offset => (offset === 0
            ? renderDetailHeading(selectedKey, selectedSummary)
            : renderHeadingNeighbor(offset))}
        />
      )}

      {/* The 3 Day and Week views' days, all-day bars and task counts sit outside
          the scroll, so they stay in view while the hours move, as in Google Calendar. */}
      {multiDay && (
        <PagerTrack
          pager={detailPager}
          renderPage={offset => (offset === 0 ? (
            <MultiDayHeader
              reserve={headerReserve}
              key={`${viewMode}:${multiDayColumns[0]?.key}`}
              columns={multiDayColumns}
              narrow={viewMode === 'week'}
              eventColor={multiDayEventColor}
              onPressDay={key => { haptics.tap(); setSelectedKey(key); setViewMode('day'); }}
              onPressAllDay={(key, event) => openEvent(key, event)}
              onPressUntimed={key => {
                const column = multiDayColumns.find(c => c.key === key);
                untimedLinkFor(key, column?.untimed ?? 0)?.onPress();
              }}
            />
          ) : renderMultiDayHeaderNeighbor(offset))}
        />
      )}

      <ScrollView
        refreshControl={pullSearch.refreshControl}
        ref={detailScrollRef}
        {...fabDrag.scrollProps}
        scrollEnabled={!timelineDragging}
        style={styles.detail}
        contentContainerStyle={{ paddingBottom: tabBarHeight + FAB_SIZE + spacing.xl }}
        showsVerticalScrollIndicator={false}
      >
        {viewMode === 'schedule' ? renderSchedule() : <PagerTrack pager={detailPager} renderPage={offset => offset !== 0 ? renderBodyNeighbor(offset) : viewMode === 'month' ? (
          renderAgendaDay(selectedKey, selectedDay, selectedAgenda, true)
        ) : multiDay ? (
          <View key={viewMode} onLayout={onTimelineLayout}>
          <MultiDayTimeline
            ref={timelineRef}
            columns={multiDayColumns}
            narrow={viewMode === 'week'}
            use24Hour={use24Hour}
            eventColor={multiDayEventColor}
            onPressEvent={(key, eventId) => openEvent(key, eventsForDay(key).events.find(e => e.id === eventId) ?? null)}
            onPressTask={taskId => handlePressTimelineTask(taskId)}
            onToggleTask={handleToggleTimelineTask}
            onPressSlot={handlePressSlotOn}
            placeholder={slotMenuOpen && slotMenu && slotDayKey !== null
              ? {
                dayKey: slotDayKey,
                minutes: Math.round((slotMenu.at.getTime() - dayStartOf(slotDayKey).getTime()) / 60000),
              }
              : null}
            canMoveEvent={canMoveEventOn}
            onHoldLockedEvent={holdLockedEventOn}
            onCreateRange={isDemoModeActive() ? undefined : handleCreateRangeOn}
            onRescheduleEvent={handleRescheduleEventOn}
            onDragStateChange={setTimelineDragging}
          />
          </View>
        ) : (
          <>
            {renderNotes(selectedExtras, false)}
            {!reading && !isDemoModeActive() && (
              <View style={styles.dayBody}>
                <EmptyNote icon="calendar-outline">Turn on Read my calendar in Settings to see your events here.</EmptyNote>
                {/* The Day view is the one mode whose message sits above a
                    24-hour timeline, so the link every other mode keeps at the
                    foot of the page would be a full scroll away. */}
                <CalendarSettingsLink styles={styles} style={styles.settingsLinkInBody} />
              </View>
            )}
            <View onLayout={onTimelineLayout}>
            <DayTimeline
              ref={timelineRef}
              dayKey={selectedKey}
              dayStart={selectedDayStart}
              timeline={dayTimeline}
              meals={dayMeals}
              busyKnown={selectedDay.known}
              tripOnly={selectedDay.tripOnly}
              use24Hour={use24Hour}
              nowMinutes={nowMinutes}
              onPressTask={handlePressTimelineTask}
              onToggleTask={handleToggleTimelineTask}
              onPressEvent={eventId => openEvent(selectedKey, selectedDay.events.find(e => e.id === eventId) ?? null)}
              onPressSlot={handlePressSlot}
              placeholderMinutes={slotMenuOpen && slotMenu && (slotDayKey ?? selectedKey) === selectedKey
                ? Math.round((slotMenu.at.getTime() - selectedDayStart.getTime()) / 60000)
                : null}
              eventColor={timelineEventColor}
              canMoveEvent={canMoveTimelineEvent}
              onHoldLockedEvent={holdLockedTimelineEvent}
              onCreateRange={isDemoModeActive() ? undefined : handleCreateRange}
              onRescheduleEvent={handleRescheduleEvent}
              onDragStateChange={setTimelineDragging}
            />
            </View>
            {selectedUntimed && (
              <View style={styles.dayBody}>
                <UntimedRow link={selectedUntimed} />
              </View>
            )}
          </>
        )} />}
        {!reading && !isDemoModeActive() && viewMode !== 'day' && <CalendarSettingsLink styles={styles} />}
      </ScrollView>
      </View>

      {/* Adds on the selected day. Event is left off in a demo, where it
          would write to the real calendar, and a menu of one is a tap. */}
      <ReadOnlyEventBar notice={readOnlyNotice} onClear={clearReadOnlyNotice} />
      <FabMenu
        items={isDemoModeActive() ? FAB_ITEMS.filter(item => item.key !== 'event') : FAB_ITEMS}
        accessibilityLabel={`Add on ${format(dayKeyToDate(selectedKey), 'MMMM d')}`}
        drag={fabDrag.drag}
        dragHint="Drop on a day and time to add there. Drop on the button to cancel."
        dragLabel={fabDrag.aimDayKey ? format(dayKeyToDate(fabDrag.aimDayKey), 'EEE, MMM d') : null}
        onSelect={key => {
          if (key === 'event') {
            setNewEventSeed(null);
            setNewEventVisible(true);
          } else {
            setQuickAddTime(null);
            setSlotDayKey(null);
            setQuickAddVisible(true);
          }
        }}
      />

      <DeliverablePromptQueue {...queueProps} />

      <LazySheet open={editorVisible} warm>
        <TaskEditor
          visible={editorVisible}
          task={editingTask}
          initialDraft={editorInitialDraft}
          onClose={closeEditor}
        />
      </LazySheet>

      <LazySheet open={quickAddVisible}>
        <QuickAddModal
          visible={quickAddVisible}
          onClose={onQuickAddClose}
          onOpenFull={onQuickAddOpenFull}
          seed={quickAddSeed}
          seedLabel={quickAddTime
            ? `${format(quickAddDate, 'MMM d')}, ${formatTimeOfDay(hhmmToDate(quickAddTime, quickAddDate), use24Hour)}`
            : format(quickAddDate, 'MMM d')}
        />
      </LazySheet>

      <LazySheet open={newEventVisible}>
        <QuickEventSheet
          visible={newEventVisible}
          onClose={() => setNewEventVisible(false)}
          seed={newEventSeed ?? { day: dayKeyToDate(selectedKey) }}
        />
      </LazySheet>
      <LazySheet open={slotMenuOpen}>
        <TimeSlotMenu
          visible={slotMenuOpen}
          at={slotMenu?.at ?? null}
          anchor={slotMenu?.anchor ?? null}
          use24Hour={use24Hour}
          canAddEvent={!isDemoModeActive()}
          onClose={() => setSlotMenuOpen(false)}
          onNewTask={at => { setQuickAddTime(dateToHHMM(at)); setQuickAddVisible(true); }}
          onNewEvent={at => {
            // Half an hour, the same length a dragged-out event starts at;
            // the card's own fields change it.
            setNewEventSeed({ start: at, end: new Date(at.getTime() + PLACEHOLDER_MINUTES * 60000) });
            setNewEventVisible(true);
          }}
        />
      </LazySheet>
      <LazySheet open={peekTaskVisible}>
        <TaskPeekSheet
          visible={peekTaskVisible}
          onClose={() => setPeekTaskVisible(false)}
          task={peekTask}
          onEdit={editTask}
          onToggle={toggleTask}
        />
      </LazySheet>
      <LazySheet open={peekVisible}>
        <EventPeekSheet
          visible={peekVisible}
          onClose={() => setPeekVisible(false)}
          event={peekEvent}
          calendar={peekEvent ? eventCalendarTags?.[peekEvent.calendarId] ?? null : null}
          alsoOn={peekAlsoOn}
          onOpenDetails={openEventDetails}
          onEdit={editEvent}
        />
      </LazySheet>
      <LazySheet open={editVisible}>
        <QuickEventSheet
          visible={editVisible}
          onClose={() => setEditVisible(false)}
          seed={null}
          editing={editTarget}
        />
      </LazySheet>
      <LazySheet open={eventsSheetVisible}>
        <TodayEventsSheet
          visible={eventsSheetVisible}
          onClose={() => setEventsSheetVisible(false)}
          events={selectedDay.events}
          calendarsById={eventCalendarTags}
          title={format(dayKeyToDate(selectedKey), 'EEEE, MMM d')}
          day={dayKeyToDate(selectedKey)}
          focus={focusEvent}
        />
      </LazySheet>
      {pullSearch.sheet}
    </View>
  );
}

/**
 * Memoized, and it takes its day key rather than a closure over it.
 *
 * Forty-two of these are mounted at once and the grid re-renders on every
 * selection tap, so without the memo one tap re-rendered the whole month. The
 * memo only pays off if the props are stable, which is why `onSelect` is one
 * callback for every cell and the cell passes its own key back up — an inline
 * `onPress` arrow is a fresh identity per cell per render and defeats it
 * outright. `dots` comes from one map built per change to the events for the
 * same reason. Same rule, and the same failure, as `renderTaskRow`'s `rowKey`
 * on Today.
 */
/** The way from "Read my calendar is off" to the switch that turns it on. */
function CalendarSettingsLink({ styles, style }: { styles: ReturnType<typeof makeStyles>; style?: StyleProp<ViewStyle> }) {
  return (
    <TouchableOpacity
      style={[styles.settingsLink, style]}
      activeOpacity={interaction.activeOpacity}
      onPress={() => openSettingsEntryById('calendarRead')}
      accessibilityRole="button"
    >
      <Text style={styles.settingsLinkText}>Open calendar settings</Text>
    </TouchableOpacity>
  );
}

const DayCell = React.memo(function DayCell({
  dayKey, day, dots, eventCount, inMonth, isToday, isSelected, styles, onSelect,
}: {
  dayKey: string;
  day: Date;
  /** One color per event, in start order, up to `MAX_EVENT_DOTS`. */
  dots: readonly string[];
  eventCount: number;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  styles: ReturnType<typeof makeStyles>;
  onSelect: (dayKey: string) => void;
}) {
  const onPress = () => onSelect(dayKey);
  return (
    <TouchableOpacity
      style={styles.dayCell}
      activeOpacity={interaction.activeOpacity}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={cellLabel(day, eventCount)}
    >
      <View style={[
        styles.dayCircle,
        isSelected && styles.dayCircleSelected,
        !isSelected && isToday && styles.dayCircleToday,
      ]}>
        <Text maxFontSizeMultiplier={textScale.badge} style={[
          styles.dayText,
          !inMonth && styles.dayTextOtherMonth,
          isSelected && styles.dayTextSelected,
          !isSelected && isToday && styles.dayTextToday,
        ]}>
          {day.getDate()}
        </Text>
      </View>
      <View style={styles.dots}>
        {dots.map((color, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: color }, !inMonth && styles.dotOtherMonth]} />
        ))}
      </View>
    </TouchableOpacity>
  );
});

function cellLabel(day: Date, eventCount: number): string {
  const date = format(day, 'MMMM d');
  if (eventCount === 0) return date;
  return `${date}, ${eventCount} ${eventCount === 1 ? 'event' : 'events'}`;
}

function makeStyles(colors: Colors, textScaleFactor = 1, cellSize = 0) {
  const cellHeight = cellHeightFor(cellSize);
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    calendar: {
      paddingHorizontal: spacing.md,
    },
    viewModes: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
    },
    // PeriodNav's inline label, for Schedule's range, which doesn't page.
    headerTitle: {
      color: colors.text,
      fontSize: font.xl,
      fontWeight: fontWeight.bold,
    },
    dayHeaders: {
      flexDirection: 'row',
      marginBottom: spacing.xxs,
    },
    dayHeaderCell: {
      width: cellSize,
      alignItems: 'center',
      paddingVertical: 4,
    },
    dayHeaderText: {
      color: colors.text,
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
    },
    gridRow: {
      flexDirection: 'row',
      height: cellHeight,
    },
    // A lane is positioned by its segments, which sit at their columns'
    // offsets; the lane only reserves the height.
    tripLane: {
      height: TRIP_BAND_HEIGHT,
      marginTop: TRIP_BAND_GAP,
    },
    // Neutral grey: being away is context for the day, not an event on a
    // calendar, so it borrows none of the calendars' colors. bgQuaternary
    // rather than bgTertiary, which all but vanishes against the light
    // theme's background.
    tripBand: {
      position: 'absolute',
      top: 0,
      height: TRIP_BAND_HEIGHT,
      borderRadius: TRIP_BAND_HEIGHT / 2,
      backgroundColor: colors.bgQuaternary,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.xsm,
    },
    tripBandOpenStart: {
      borderTopLeftRadius: 0,
      borderBottomLeftRadius: 0,
    },
    tripBandOpenEnd: {
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
    tripBandText: {
      flex: 1,
      color: colors.text,
      fontSize: font.xxs,
      fontWeight: fontWeight.medium,
    },
    dayCell: {
      width: cellSize,
      height: cellHeight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayCircle: {
      width: cellSize - 18,
      height: cellSize - 18,
      borderRadius: (cellSize - 18) / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayCircleSelected: {
      backgroundColor: colors.accentFill,
    },
    dayCircleToday: {
      borderWidth: 1.5,
      borderColor: colors.accent,
    },
    dayText: {
      color: colors.text,
      fontSize: font.sm,
    },
    dayTextOtherMonth: {
      color: colors.textTertiary,
    },
    dayTextSelected: {
      color: colors.onAccent,
      fontWeight: fontWeight.semibold,
    },
    dayTextToday: {
      color: colors.accentText,
      fontWeight: fontWeight.semibold,
    },
    // Under the circle, in the room the cell keeps for it; always laid out,
    // so a day with no events doesn't sit higher than one with some.
    dots: {
      flexDirection: 'row',
      gap: 3,
      height: EVENT_DOT,
      marginTop: 2,
    },
    dot: {
      width: EVENT_DOT,
      height: EVENT_DOT,
      borderRadius: EVENT_DOT / 2,
    },
    dotOtherMonth: {
      opacity: 0.5,
    },
    gridToggleRow: {
      alignItems: 'center',
      marginTop: spacing.smd,
    },
    // A small labelled pill, so it reads as a control rather than a stray
    // chevron: what it does is written on it.
    gridToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 28,
      paddingHorizontal: spacing.smd,
      borderRadius: radius.full,
      backgroundColor: colors.bgSecondary,
      borderWidth: border.hairline,
      borderColor: colors.separator,
    },
    gridToggleText: {
      color: colors.textSecondary,
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
    },
    // Both sides: the grid sits directly above and the scrolling detail
    // directly below, and neither carries a margin of its own.
    detailHeader: {
      marginTop: spacing.md,
      marginBottom: spacing.sm,
    },
    detailHeading: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    detailDate: {
      color: colors.text,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
    detailSummary: {
      color: colors.textSecondary,
      fontSize: font.sm,
    },
    detail: {
      flex: 1,
    },
    scheduleDay: {
      marginTop: spacing.md,
      marginBottom: spacing.sm,
    },
    scheduleDayName: {
      color: colors.text,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
    scheduleDayNameToday: {
      color: colors.accentText,
    },
    scheduleDayDate: {
      color: colors.textSecondary,
      fontWeight: fontWeight.regular,
    },
    // Dim on purpose: a run of empty days is the absence of anything to read.
    quietRun: {
      color: colors.textSecondary,
      fontSize: font.sm,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
    },
    // A day's notes, agenda and task link, a block's gap apart.
    dayBody: {
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    notesCard: {
      marginHorizontal: spacing.md,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.smd,
    },
    noteRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.smd,
    },
    noteRowDivided: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.separator,
    },
    noteText: {
      flex: 1,
      color: colors.text,
      fontSize: font.md,
    },
    unreadNote: {
      color: colors.textSecondary,
      fontSize: font.sm,
      marginHorizontal: spacing.md,
    },
    settingsLink: {
      alignSelf: 'flex-start',
      marginHorizontal: spacing.md,
      marginTop: spacing.sm,
      minHeight: 44,
      justifyContent: 'center',
    },
    // Inside `dayBody`, whose own gap already spaces it from the message above.
    settingsLinkInBody: {
      marginTop: 0,
    },
    settingsLinkText: {
      color: colors.accentText,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
  });
}
