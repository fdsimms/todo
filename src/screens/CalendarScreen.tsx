import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import { useStableCallback } from '../hooks/useStableCallback';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { isSameMonth } from 'date-fns/isSameMonth';
import { startOfMonth } from 'date-fns/startOfMonth';
import { startOfWeek } from 'date-fns/startOfWeek';
import type { MealPlanEntry, Task } from '../types';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings } from '../hooks/useScreenSettings';
import { TaskEditor, type TaskDraft } from '../components/TaskEditor';
import { PeriodNav } from '../components/PeriodNav';
import { CalendarSearchPanel } from '../components/CalendarSearchPanel';
import { PagerTrack, usePagePager } from '../components/PagePager';
import { QuickAddModal } from '../components/QuickAddModal';
import { TodayEventsSheet } from '../components/TodayEventsSheet';
import { EventPeekSheet } from '../components/EventPeekSheet';
import { TaskPeekSheet } from '../components/TaskPeekSheet';
import { untimedLinkFor } from '../components/CalendarAgenda';
import { agendaDayParts, CalendarAgendaPage, type AgendaDay } from '../components/CalendarAgendaPage';
import { CalendarDayPage, type CalendarDay } from '../components/CalendarDayPage';
import { CalendarMonthGrid, MAX_EVENT_DOTS, type MonthGridData } from '../components/CalendarMonthGrid';
import { CalendarSettingsLink } from '../components/CalendarSettingsLink';
import { CardSection } from '../components/CardSection';
import { PageColors, useColors } from '../theme/ThemeContext';
import { useCardPage } from '../hooks/useCardPage';
import { border, spacing, font, fontWeight, radius, iconSize, type Colors } from '../theme';
import { monthCellSizeFor } from '../utils/frameWidth';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { RotatingChevron } from '../components/RotatingChevron';
import { resetToLocateTask } from '../navigation/navigationRef';
import { buildCalendarGrid, weekdayHeaders } from '../utils/calendarGrid';
import { dateToHHMM, dayKeyOf, dayKeyToDate, formatTimeOfDay, getDayStart, getLogicalToday, hhmmToDate } from '../utils/dateUtils';
import { buildDayBuckets, dayDetail, dayRows } from '../utils/calendarMonth';
import { daySpanLabel, dayTitle, longestPeriodTitles, monthPageAt, monthTitle, type MonthTurn } from '../utils/calendarPages';
import {
  buildDayAgenda,
  dayEventColors,
  scheduleBlocks,
  SCHEDULE_DAYS,
  summarizeAgenda,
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
import { usePageCache, useKept } from '../hooks/usePageCache';
import { usePageScrolls } from '../hooks/usePageScrolls';
import { FOLDED_ALL_DAY_SLOTS, headerRowCount } from '../utils/allDaySpans';
import { DayTitles, DAY_HOUR_HEIGHT } from '../components/DayTimeline';
import { MultiDayHeader, MultiDayTimeline, MultiDayTitles, MULTI_DAY_HOUR_HEIGHT } from '../components/MultiDayTimeline';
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
} from '../utils/calendarExtras';
import { LazySheet } from '../components/LazySheet';
import { useAnswerFirstCompletion } from '../hooks/useAnswerFirstCompletion';
import { DeliverablePromptQueue } from '../components/DeliverablePromptQueue';
import { ReadOnlyEventBar } from '../components/ReadOnlyEventBar';
import { Fab, useFabClearance } from '../components/Fab';
import { PressableScale } from '../components/PressableScale';
import { CalendarViewMenu, type CalendarViewMode } from '../components/CalendarViewMenu';
import { ActionMenu, type ActionMenuAction } from '../components/ActionMenu';
import { useWidePrefs } from '../hooks/useWidePrefs';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

const NO_MEALS: MealPlanEntry[] = [];
/** What the header keeps room for in each view, so its arrows hold still. */
const WIDEST_TITLES = {
  day: longestPeriodTitles('day'),
  days: longestPeriodTitles('days'),
  month: longestPeriodTitles('month'),
};
/** The scroll views that aren't one per page (`usePageScrolls`). */
const COLUMNS_SCROLL = 'columns';
const SCHEDULE_SCROLL = 'schedule';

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
  /** Not known yet, and the read that will say is still out. */
  pending: boolean;
  /** Only the multi-day read reaches this day. */
  tripOnly: boolean;
  /** Everything read for the day, hidden events included (the event sheet unhides them). */
  events: BusyEvent[];
  /** What the grid and the agenda draw: `events` less the hidden ones. */
  shown: BusyEvent[];
}

/** How long after the focus read the mount effect counts as the same arrival. */
const GRID_READ_COVERS_MS = 250;
/** How long a calendar read runs before the page says so. */
const SLOW_READ_MS = 300;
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
 * pages drawn beside the one showing and the ones measured ahead past those
 * (`MultiDayTitles`): two weeks covers two Day, 3 Day or Week pages, and six
 * weeks the next month's grid.
 */
const PAGE_MARGIN_DAYS = 14;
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
 * stores and screen state, the month (grid, buckets, events, a day's agenda),
 * the timelines' drags, 3 Day and Week, Schedule, moving between days and
 * months, paging, tasks and the editor, the pages each view draws, then the
 * JSX. What a page draws is in its own component (`CalendarDayPage`,
 * `CalendarAgendaPage`, `CalendarMonthGrid`, `MultiDayTimeline`). The add button opens the quick-add event card
 * (`QuickEventSheet`) on the selected day.
 */
export function CalendarScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  const colors = useColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Calendar', 'Calendar settings');
  const { width: windowWidth } = useWindowDimensions();
  const widePrefs = useWidePrefs();
  const cellSize = monthCellSizeFor(windowWidth, spacing.md, widePrefs);
  const styles = useMemo(() => makeStyles(colors), [colors]);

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
  // Same rule as Today's: which calendar an event came from is only worth a
  // tag in the event sheet once more than one is being read.
  const calendarsById = useKept(useCalendarStore(s => s.calendarsById));
  // Kept through a read that finds the same calendars, which every turn of a page ends in.
  const gridCalendarsById = useKept(useCalendarStore(s => s.gridCalendarsById));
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
  const gridUnread = useCalendarStore(s => s.gridUnread);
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
  // The header's "…", which holds what there's no room for beside the date.
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<CardAnchor | null>(null);
  // Week, month or one day on a clock (opens on week). Session-only: which way you are reading
  // this month is not a preference about the app.
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  // How many rows 3 Day and Week give the all-day events. Held here rather than in
  // the header so unfolding it lasts through paging, where a page folding back up
  // moved the hours; opening a view folds it again.
  const [allDaySlots, setAllDaySlots] = useState(FOLDED_ALL_DAY_SLOTS);
  // Schedule is the one view whose days are cards, on the gray page those sit on.
  const onCardPage = viewMode === 'schedule';
  useCardPage(onCardPage);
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

  // ==== the month: grid, buckets, events and a day's agenda ====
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
   * - `pending`: unknown, but inside the days being read, so the answer is on
   *   its way.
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
    const [firstKey, lastKey] = gridRangeKey.split(':');
    const pending = !known && reading && !gridUnread && key >= firstKey && key <= lastKey;
    const events = inFortnight
      ? eventsIn(calendarEvents, start, end)
      : inGrid ? eventsIn(gridEvents, start, end)
        : tripOnly ? eventsIn(aheadEvents, start, end) : [];
    const shown = events.filter(e => !isEventHidden(hiddenByKey, e));
    return { start, known, pending, tripOnly, events, shown };
  }, [dayStartOf, calendarReadEnabled, calendarLoaded, calendarWindowStart, calendarWindowEnd, gridLoaded,
      gridStart, gridEnd, gridUnread, gridRangeKey, aheadLoaded, aheadWindowEnd, calendarEvents, gridEvents, aheadEvents, hiddenByKey]);

  // A calendar's color from whichever read last named it. EventKit can hand
  // back an empty string, which counts as none.
  const colorFor = useCallback(
    (calendarId: string) => calendarsById[calendarId]?.color || gridCalendarsById[calendarId]?.color || undefined,
    [calendarsById, gridCalendarsById],
  );

  /**
   * One page of the month's grid, by the month's first day, or by that and a
   * week's first day when the grid is folded to a week. Built once per change
   * to what it shows, so neither a selection tap nor a turn redraws a page.
   */
  const gridPageOf = usePageCache(useCallback((pageKey: string): MonthGridData => {
    const [monthKey, weekKey] = pageKey.split(':');
    const month = dayKeyToDate(monthKey);
    const gridDays = buildCalendarGrid(month, weekStartsOn);
    // As rows of seven, so each row can carry its own trip bands.
    const rows = Array.from({ length: Math.ceil(gridDays.length / 7) }, (_, i) => gridDays.slice(i * 7, i * 7 + 7))
      .filter(row => !weekKey || dayKeyOf(row[0]) === weekKey);
    const dots: Map<string, { colors: readonly string[]; count: number }> = new Map();
    for (const day of rows.flat()) {
      const key = dayKeyOf(day);
      const { shown } = eventsForDay(key);
      if (shown.length === 0) continue;
      dots.set(key, { colors: dayEventColors(shown, colorFor, MAX_EVENT_DOTS), count: shown.length });
    }
    const lanes = rows.map(row => tripBandLanes(
      row.map(dayKeyOf),
      extras,
      dayKeyOf(addDays(row[0], -1)),
      dayKeyOf(addDays(row[row.length - 1], 1)),
    ));
    return { month, rows, dots, lanes };
  }, [weekStartsOn, eventsForDay, colorFor, extras]));

  // The logical day, so the cell ringed as "today" is the day the rest of the
  // app is showing. Before a 02:00 day reset the calendar has already rolled
  // over and Today has not.
  const todayKey = logicalTodayKey;

  const reading = calendarReadEnabled && !isDemoModeActive();
  const calendarOff = !reading && !isDemoModeActive();

  // The day on screen is waiting for its read, and has been for long enough to say so.
  const selectedPending = useMemo(() => eventsForDay(selectedKey).pending, [eventsForDay, selectedKey]);
  const slowRead = useDebouncedValue(selectedPending, SLOW_READ_MS) && selectedPending;

  /** A day as a list: its events and timed tasks, its notes, and the tasks with no time. */
  const agendaDayOf = usePageCache(useCallback((key: string): AgendaDay => {
    const dayEvents = eventsForDay(key);
    const unread = calendarOff
      ? 'Turn on Read my calendar in Settings to see your events here.'
      : !reading || dayEvents.known ? null
        // Said only once the read is slow, and left empty until then: most
        // answer before it could be read, and "not read" would be wrong.
        : dayEvents.pending ? (slowRead ? 'Reading your calendar…' : '')
          : dayEvents.tripOnly
            ? 'Only events lasting several days are read this far ahead.'
            : 'Calendar not read for this day yet.';
    return {
      key,
      dayStart: dayEvents.start,
      extras: extras.get(key),
      unread,
      agenda: buildDayAgenda({
        dayStart: dayEvents.start,
        tasks: dayRows(dayDetail(buckets.get(key), taskById)),
        events: dayEvents.shown,
        // The day's own sun: a trip's destination on a day it covers, else home.
        sunLocation: sunLocationOn(dayEvents.start),
        mergeDuplicates: mergeDuplicateEvents,
        now: key === todayKey ? new Date() : null,
      }),
    };
    // `sunLocation` and `projects` are deps because sunLocationOn reads both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventsForDay, calendarOff, reading, slowRead, extras, buckets, taskById, todayKey, sunLocation, projects, mergeDuplicateEvents]));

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

  /** A day on the clock: all of the Day view's page, and a column of 3 Day's and Week's. */
  const clockDayOf = usePageCache(useCallback((key: string): CalendarDay => {
    const { start, known, pending, tripOnly, shown } = eventsForDay(key);
    const dayEnd = addDays(start, 1).getTime();
    const events = withPendingMove(shown, start);
    const timeline = buildDayTimeline({
      dayStart: start,
      tasks: dayRows(dayDetail(buckets.get(key), taskById)),
      events,
      sunLocation: sunLocationOn(start),
      mergeDuplicates: mergeDuplicateEvents,
    });
    const eventColors = new Map<string, string>();
    // Only an event wholly on its day can be dragged: a block the day clipped is
    // part of an event, and dragging the part would move or shorten the whole.
    const movable = new Set<string>();
    for (const event of events) {
      const color = colorFor(event.calendarId);
      if (color) eventColors.set(event.id, color);
      const readOnly = (calendarsById[event.calendarId] ?? gridCalendarsById[event.calendarId])?.readOnly;
      if (event.allDay || readOnly || isDemoModeActive()) continue;
      if (Date.parse(event.start) >= start.getTime() && Date.parse(event.end) <= dayEnd) movable.add(event.id);
    }
    return {
      key,
      date: dayKeyToDate(key),
      dayStart: start,
      known,
      pending,
      tripOnly,
      timeline,
      isToday: key === todayKey,
      untimed: timeline.unplaced.filter(t => !t.completed).length,
      eventColors,
      movable,
      extras: extras.get(key),
    };
    // `sunLocation` and `projects` are deps because sunLocationOn reads both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventsForDay, withPendingMove, buckets, taskById, todayKey, sunLocation, projects, mergeDuplicateEvents, colorFor, calendarsById, gridCalendarsById, extras]));

  // ==== the timelines' drags: making, moving and stretching events ====
  // True while a drag on the timeline holds the finger; the scroll view is off
  // for that long (see DayTimeline's onDragStateChange).
  const [timelineDragging, setTimelineDragging] = useState(false);
  const readOnlyCalendarOf = useCallback((dayKey: string, eventId: string) => {
    const event = eventsForDay(dayKey).shown.find(e => e.id === eventId);
    const info = event ? calendarsById[event.calendarId] ?? gridCalendarsById[event.calendarId] : undefined;
    return info?.readOnly ? info : null;
  }, [eventsForDay, calendarsById, gridCalendarsById]);
  // Holding an event in a read-only calendar says so up front, where the drop
  // used to be the first place anyone found out ("Couldn't move the event").
  const [readOnlyNotice, setReadOnlyNotice] = useState<{ text: string } | null>(null);
  const clearReadOnlyNotice = useCallback(() => setReadOnlyNotice(null), []);
  const holdLockedEvent = useStableCallback((dayKey: string, eventId: string) => {
    const info = readOnlyCalendarOf(dayKey, eventId);
    if (!info) return;
    haptics.impactMedium();
    setReadOnlyNotice({
      text: info.title
        ? `${info.title} is a read-only calendar, so its events can’t be moved.`
        : 'This is a read-only calendar, so its events can’t be moved.',
    });
  });
  const atMinutesOn = (dayKey: string, minutes: number) => new Date(dayStartOf(dayKey).getTime() + minutes * 60000);
  const createEventOver = useStableCallback((dayKey: string, startMinutes: number, endMinutes: number) => {
    setNewEventSeed({ start: atMinutesOn(dayKey, startMinutes), end: atMinutesOn(dayKey, endMinutes) });
    setNewEventVisible(true);
  });
  /**
   * Writes a dragged event's new times. Minutes count from the start of the
   * day it was dropped on, which in 3 Day can be another day than its own.
   */
  const rescheduleEvent = useStableCallback(async (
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
  });

  // The now line, for the page that holds today. Only a page holding it is
  // handed it, so the minute passing doesn't redraw the others.
  const todayMinutes = Math.round((Date.now() - dayStartOf(todayKey).getTime()) / 60000);

  // ==== 3 Day and Week: several days on one clock ====
  // 3 Day is the selected day and the two after it; Week is the week holding
  // the selected day, starting on the weekStartsOn setting like the month grid,
  // so its days are always inside the grid the buckets are read over.
  const multiDay = viewMode === 'threeDay' || viewMode === 'week';
  const multiDayFirst = useMemo(
    () => (viewMode === 'week'
      ? startOfWeek(dayKeyToDate(selectedKey), { weekStartsOn })
      : dayKeyToDate(selectedKey)),
    [viewMode, selectedKey, weekStartsOn],
  );
  const multiDayCount = viewMode === 'week' ? 7 : MULTI_DAY_COLUMNS;
  // A page's columns, by its first day and how many days it has.
  const columnsOf = usePageCache(useCallback((pageKey: string): CalendarDay[] => {
    const [firstKey, count] = pageKey.split(':');
    const first = dayKeyToDate(firstKey);
    return Array.from({ length: Number(count) }, (_, i) => clockDayOf(dayKeyOf(addDays(first, i))));
  }, [clockDayOf]));
  /** The columns `offset` pages from the one showing. */
  const columnsAt = (offset: number) =>
    columnsOf(`${dayKeyOf(addDays(multiDayFirst, offset * multiDayCount))}:${multiDayCount}`);

  // ==== Schedule: two weeks from today, empty runs folded ====
  const scheduleItems = useMemo(() => {
    if (viewMode !== 'schedule') return [];
    return scheduleDays.map(date => {
      const day = agendaDayOf(dayKeyOf(date));
      const { agenda } = day;
      const isEmpty = agenda.items.length === 0 && agenda.allDay.length === 0
        && agenda.untimed.length === 0 && !hasDayNotes(day.extras, true) && eventsForDay(day.key).known;
      return { date, key: day.key, day, isEmpty };
    });
  }, [viewMode, scheduleDays, eventsForDay, agendaDayOf]);
  const scheduleList = useMemo(
    () => scheduleBlocks(scheduleItems.map(({ key, isEmpty }) => ({ key, isEmpty })), todayKey),
    [scheduleItems, todayKey],
  );
  const selectedDate = dayKeyToDate(selectedKey);

  // ==== moving between days and months ====
  /**
   * Paging carries the selection with it, because a detail pane naming a day
   * that's no longer on screen is worse than an arbitrary one: the heading
   * would still read "Monday, August 10" under a September grid. Stepping a day
   * carries the month with it for the same reason, and because the tasks are
   * bucketed over the displayed month's grid. `monthPageAt` says where each
   * turn lands, for the page drawn beside this one and for the turn itself.
   */
  const pageAt = (turn: MonthTurn, direction: 1 | -1) =>
    monthPageAt({ month: displayMonth, selectedKey }, turn, direction, dayKeyToDate(todayKey));
  const showPage = (page: { month: Date; selectedKey: string }) => {
    setDisplayMonth(page.month);
    setSelectedKey(page.selectedKey);
  };
  const stepDay = (delta: number) => {
    const next = addDays(selectedDate, delta);
    showPage({ month: isSameMonth(next, displayMonth) ? displayMonth : startOfMonth(next), selectedKey: dayKeyOf(next) });
  };

  // Search is its own panel over the screen (CalendarSearchPanel). A result
  // moves the month and day to the event's, then opens its peek card.
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearchResult = (key: string, event: BusyEvent) => {
    setSearchOpen(false);
    setDisplayMonth(startOfMonth(dayKeyToDate(key)));
    setSelectedKey(key);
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

  // ==== paging: the page showing and the ones drawn beside it ====
  // A swipe or an arrow slides the page away and the next one in beside it
  // (`usePagePager`), so nothing on a page may change as it arrives: the pages
  // beside this one are the same components with the same props as the page they
  // become, their data is cached by page (`usePageCache`), their handlers never
  // change, and what sits above or below a page is the same size on all of them
  // (but for the 3 Day and Week header, which fits its page: `headerRowCount`).
  //
  // Schedule doesn't page. Neither pager buzzes: a swipe is silent, and the
  // arrows tap in `tapPeriod`.
  //
  // Month has two, one inside the other. The month's slides the grid and the day
  // under it together; the day's slides only the day's list, and leaves a swipe
  // that would take the day off the grid to the month's, so the grid never
  // changes by itself.
  /**
   * What a turn of the month pager moves by: a swipe on the day's list that
   * leaves the grid (`day`) lands on another page than one on the grid does.
   * Set as a finger lands, before anything slides.
   */
  const [monthTurnFrom, setMonthTurnFrom] = useState<'grid' | 'day'>('grid');
  const monthTouch = useRef<'grid' | 'day'>('grid');
  const monthTurn: MonthTurn = monthTurnFrom === 'day' ? 'day' : gridCollapsed ? 'week' : 'month';
  const weekKeyOf = (dayKey: string) => dayKeyOf(startOfWeek(dayKeyToDate(dayKey), { weekStartsOn }));
  /** Whether the next or previous day is on another page of the grid. */
  const dayLeavesGrid = (direction: 1 | -1) => {
    const next = pageAt('day', direction);
    return gridCollapsed ? weekKeyOf(next.selectedKey) !== weekKeyOf(selectedKey) : next.month !== displayMonth;
  };
  const turnMonth = (direction: 1 | -1) => {
    showPage(pageAt(monthTurn, direction));
    setMonthTurnFrom('grid');
  };
  const monthPager = usePagePager({
    enabled: viewMode === 'month',
    onPrev: () => turnMonth(-1),
    onNext: () => turnMonth(1),
    pageKey: `${dayKeyOf(displayMonth)}:${gridCollapsed ? weekKeyOf(selectedKey) : ''}`,
    // Checked by where the finger is and not only by the day's pager having
    // refused, which it also does for a moment between two turns.
    canTurn: direction => !detailPager.busy() && (monthTouch.current === 'grid' || dayLeavesGrid(direction)),
  });
  // Off while a timeline drag is live, which owns sideways moves in 3 Day and Week.
  const turnDetail = (direction: 1 | -1) => {
    // The 3 Day and Week header fits its page, so a turn onto a taller or
    // shorter one slides the hours to their new place.
    if (multiDay) {
      const rowsAt = (offset: number) => {
        const columns = columnsAt(offset);
        return headerRowCount(columns.map(c => c.timeline.allDay), columns.map(c => c.untimed), reading ? allDaySlots : 0);
      };
      if (rowsAt(direction) !== rowsAt(0)) animateLayout();
    }
    stepDay((multiDay ? multiDayCount : 1) * direction);
  };
  const detailPager = usePagePager({
    enabled: viewMode !== 'schedule' && !timelineDragging,
    pages: viewMode !== 'schedule',
    onPrev: () => turnDetail(-1),
    onNext: () => turnDetail(1),
    pageKey: `${viewMode}:${selectedKey}`,
    canTurn: direction => viewMode !== 'month' || (!monthPager.busy() && !dayLeavesGrid(direction)),
    onStart: () => scrolls.align(),
  });
  const aimMonthTurn = (from: 'grid' | 'day') => {
    if (monthPager.busy()) return;
    monthTouch.current = from;
    if (from === 'grid' || dayLeavesGrid(1) || dayLeavesGrid(-1)) setMonthTurnFrom(from);
  };

  const tapPeriod = (direction: 1 | -1) => {
    haptics.tap();
    if (viewMode !== 'month') {
      detailPager.turn(direction);
    } else if (monthTurnFrom === 'grid') {
      monthPager.turn(direction);
    } else {
      // The pages beside this one are still the ones a day swipe would have turned to.
      setMonthTurnFrom('grid');
      requestAnimationFrame(() => { monthPager.turn(direction); });
    }
  };

  // Each page's own scroll view, by its place on the strip: `usePageScrolls`.
  const dayScroll = (place: number) => `day:${place}`;
  const monthScroll = (place: number, dayPlace: number) => `month:${place}:${dayPlace}`;
  const showingScroll = viewMode === 'day' ? dayScroll(detailPager.page)
    : viewMode === 'month' ? monthScroll(monthPager.page, detailPager.page)
      : viewMode === 'schedule' ? SCHEDULE_SCROLL : COLUMNS_SCROLL;
  const scrolls = usePageScrolls(() => (viewMode === 'day'
    ? { showing: showingScroll, beside: [dayScroll(detailPager.page - 1), dayScroll(detailPager.page + 1)] }
    : null));

  // The timelines draw the whole day, so a view opens scrolled to the hour
  // that matters (`openingMinute`) rather than at the day's start.
  const openAtHour = useTimelineOpenScroll({
    view: viewMode,
    hourHeight: viewMode === 'day' ? DAY_HOUR_HEIGHT : MULTI_DAY_HOUR_HEIGHT,
    minutes: () => {
      const shown = viewMode === 'day' ? [clockDayOf(selectedKey)] : columnsAt(0);
      return openingMinute({
        dayStart: shown[0].dayStart,
        nowMinutes: shown.some(day => day.isToday) ? todayMinutes : null,
        entryStarts: shown.flatMap(day => day.timeline.entries.map(e => e.startMinutes)),
      });
    },
    scrollTo: y => scrolls.scrollTo(showingScroll, y),
  });
  const noteDayHours = useStableCallback((place: number, top: number) => {
    scrolls.noteHours(dayScroll(place), top);
    if (place === detailPager.page) openAtHour(top);
  });

  // The timelines of the pages, by place, for the add button's drag to aim at
  // the one showing. One callback per place: a new ref redraws a memoized page.
  const timelines = useRef(new Map<number, TimelineFabHandle>()).current;
  const timelineRefs = useRef(new Map<number, (handle: TimelineFabHandle | null) => void>()).current;
  const timelineRefAt = (place: number) => {
    let ref = timelineRefs.get(place);
    if (!ref) {
      ref = handle => { if (handle) timelines.set(place, handle); else timelines.delete(place); };
      timelineRefs.set(place, ref);
    }
    return ref;
  };

  // The titles of the pages after the next, measured before they are needed so
  // their tails are drawn from the first frame, and today's, which its button jumps to.
  const pagesArmed = detailPager.armed;
  const aheadColumns = useMemo(() => {
    if (!pagesArmed || !multiDay) return [];
    const todayFirst = viewMode === 'week' ? startOfWeek(dayKeyToDate(todayKey), { weekStartsOn }) : dayKeyToDate(todayKey);
    return [addDays(multiDayFirst, -2 * multiDayCount), addDays(multiDayFirst, 2 * multiDayCount), todayFirst]
      .map(first => columnsOf(`${dayKeyOf(first)}:${multiDayCount}`));
  }, [pagesArmed, multiDay, viewMode, todayKey, weekStartsOn, multiDayFirst, multiDayCount, columnsOf]);
  const aheadDays = useMemo(() => {
    if (!pagesArmed || viewMode !== 'day') return [];
    const day = dayKeyToDate(selectedKey);
    return [dayKeyOf(addDays(day, -2)), dayKeyOf(addDays(day, 2)), todayKey].map(clockDayOf);
  }, [pagesArmed, viewMode, selectedKey, todayKey, clockDayOf]);

  const openView = (mode: CalendarViewMode) => {
    setAllDaySlots(FOLDED_ALL_DAY_SLOTS);
    setMonthTurnFrom('grid');
    setViewMode(mode);
  };
  const switchViewMode = (mode: CalendarViewMode) => {
    haptics.tap();
    // Schedule always starts at today, so the month and the selection follow
    // it there, which also keeps the days read to today's month.
    if (mode === 'schedule') {
      const today = getLogicalToday();
      setDisplayMonth(startOfMonth(today));
      setSelectedKey(dayKeyOf(today));
    }
    // The tab of the view already showing goes to its top. Another view's
    // scroll views are new, and start there.
    if (mode === viewMode) scrolls.scrollTo(showingScroll, 0);
    openView(mode);
  };

  // ==== tasks: the timed ones' taps, the editor and quick add ====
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
  // The day the event sheet is about. Not always the selected one: 3 Day starts
  // at that, so selecting the day of an event tapped in its second column would
  // move the columns under the card that opens.
  const [eventDayKey, setEventDayKey] = useState(selectedKey);
  const openEvent = useCallback((key: string, event: BusyEvent | null = null) => {
    haptics.tap();
    setEventDayKey(key);
    if (viewMode !== 'threeDay') setSelectedKey(key);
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
  }, [viewMode, mergeDuplicateEvents, eventsForDay, calendarsById, gridCalendarsById]);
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
  const pressSlot = useStableCallback((dayKey: string, minutes: number, pageX: number, pageY: number) => {
    haptics.tap();
    setSlotDayKey(dayKey);
    setSlotMenu({ at: new Date(dayStartOf(dayKey).getTime() + minutes * 60000), anchor: { x: pageX, y: pageY } });
    setSlotMenuOpen(true);
  });
  // The slot the menu is choosing for, drawn on its page until it closes.
  const slotPlaceholder = useMemo(() => (slotMenuOpen && slotMenu && slotDayKey !== null
    ? {
      dayKey: slotDayKey,
      minutes: Math.round((slotMenu.at.getTime() - dayStartOf(slotDayKey).getTime()) / 60000),
    }
    : null), [slotMenuOpen, slotMenu, slotDayKey, dayStartOf]);
  // The add button dragged onto the Week or 3 Day grid: the way to add on a
  // slot an event covers, where a tap opens the event.
  const fabDrag = useCalendarFabDrag({
    scroll: () => scrolls.get(showingScroll),
    timeline: () => timelines.get(detailPager.page) ?? null,
    enabled: viewMode === 'day' || viewMode === 'threeDay' || viewMode === 'week',
    onDrop: pressSlot,
    onDraggingChange: setTimelineDragging,
  });
  /** "Today", "Tomorrow", or the weekday: a Schedule section's heading. */
  const scheduleDayName = (key: string, day: Date) => {
    if (key === todayKey) return 'Today';
    if (key === dayKeyOf(addDays(dayKeyToDate(todayKey), 1))) return 'Tomorrow';
    return format(day, 'EEEE');
  };

  /**
   * Two weeks from today as one list: each day with something on it as its
   * own card, and every run of days with nothing as a single dim line.
   */
  const renderSchedule = () => scheduleList.map(block => {
    if (block.kind === 'quiet') {
      const from = dayKeyToDate(block.from);
      const to = dayKeyToDate(block.to);
      const span = block.count === 1
        ? format(from, 'EEE, MMM d')
        : `${format(from, 'EEE, MMM d')} – ${format(to, 'EEE, MMM d')}`;
      return (
        <Text key={`quiet-${block.from}`} style={styles.quietRun}>{span}: nothing scheduled</Text>
      );
    }
    const item = scheduleItems.find(it => it.key === block.key);
    if (!item) return null;
    const summary = summarizeAgenda(item.day.agenda);
    return (
      <CardSection
        key={item.key}
        title={scheduleDayName(item.key, item.date)}
        aside={format(item.date, 'MMM d')}
        tone={item.key === todayKey ? 'gold' : 'gray'}
        count={summary || undefined}
        lineInset={0}
      >
        {agendaDayParts({
          day: item.day,
          todayKey,
          nowMinutes: item.key === todayKey ? todayMinutes : null,
          use24Hour,
          colorFor,
          onPressEvent: openEvent,
          onPressTask: openTask,
          onToggleTask: toggleTask,
        }, true, styles.unreadNote)}
      </CardSection>
    );
  });

  const scheduleLabel = `${format(scheduleDays[0], 'MMM d')} – ${format(scheduleDays[scheduleDays.length - 1], 'MMM d')}`;

  // ==== the pages: each view's, for the one showing and the ones beside it ====
  // The pull on a page that isn't showing never starts: it is the same control
  // held at rest, so its scroll view is built the same.
  const idleRefresh = useMemo(
    () => (pullSearch.pulling ? React.cloneElement(pullSearch.refreshControl, { refreshing: false }) : pullSearch.refreshControl),
    [pullSearch.pulling, pullSearch.refreshControl],
  );
  const refreshFor = (showing: boolean) => (showing ? pullSearch.refreshControl : idleRefresh);
  const contentStyle = useMemo(
    () => ({ paddingBottom: tabBarHeight + fabClearance }),
    [tabBarHeight, fabClearance],
  );

  const pressTimelineTask = useCallback((taskId: string) => {
    const task = useTaskStore.getState().tasks.find(t => t.id === taskId);
    if (task) openTask(task);
  }, [openTask]);
  // A box on a timeline's task block: the same answer as the agenda's box.
  const toggleTimelineTask = useStableCallback((taskId: string) => {
    const task = useTaskStore.getState().tasks.find(t => t.id === taskId);
    if (task) toggleTask(task);
  });
  const pressTimelineEvent = useStableCallback((dayKey: string, eventId: string) => {
    openEvent(dayKey, eventsForDay(dayKey).events.find(e => e.id === eventId) ?? null);
  });
  const pressEvent = useStableCallback(openEvent);
  const pressAgendaTask = useStableCallback(openTask);
  const toggleAgendaTask = useStableCallback(toggleTask);
  const openDay = useStableCallback((dayKey: string) => {
    haptics.tap();
    setSelectedKey(dayKey);
    openView('day');
  });
  const pressUntimed = useStableCallback((dayKey: string) => {
    untimedLinkFor(dayKey, clockDayOf(dayKey).untimed, todayKey)?.onPress();
  });

  const renderDayPage = (offset: -1 | 0 | 1, place: number) => {
    const day = clockDayOf(dayKeyOf(addDays(selectedDate, offset)));
    return (
      <CalendarDayPage
        day={day}
        todayKey={todayKey}
        nowMinutes={day.isToday ? todayMinutes : null}
        calendarOff={calendarOff}
        slowRead={slowRead}
        use24Hour={use24Hour}
        scroll={scrolls.propsFor(dayScroll(place))}
        scrollEnabled={offset !== 0 || !timelineDragging}
        refreshControl={refreshFor(offset === 0)}
        contentStyle={contentStyle}
        place={place}
        onHoursLayout={noteDayHours}
        timelineRef={timelineRefAt(place)}
        placeholderMinutes={slotPlaceholder?.dayKey === day.key ? slotPlaceholder.minutes : null}
        onPressTask={pressTimelineTask}
        onToggleTask={toggleTimelineTask}
        onPressEvent={pressTimelineEvent}
        onPressSlot={pressSlot}
        onHoldLockedEvent={holdLockedEvent}
        onCreateRange={isDemoModeActive() ? undefined : createEventOver}
        onRescheduleEvent={rescheduleEvent}
        onDragStateChange={setTimelineDragging}
      />
    );
  };

  const renderColumnsHeader = (offset: -1 | 0 | 1) => (
    <MultiDayHeader
      columns={columnsAt(offset)}
      allDaySlots={reading ? allDaySlots : 0}
      onChangeAllDaySlots={setAllDaySlots}
      narrow={viewMode === 'week'}
      onPressDay={openDay}
      onPressAllDay={pressEvent}
      onPressUntimed={pressUntimed}
    />
  );
  const renderColumns = (offset: -1 | 0 | 1, place: number) => {
    const columns = columnsAt(offset);
    return (
      <MultiDayTimeline
        ref={timelineRefAt(place)}
        columns={columns}
        narrow={viewMode === 'week'}
        use24Hour={use24Hour}
        nowMinutes={columns.some(day => day.isToday) ? todayMinutes : null}
        onPressEvent={pressTimelineEvent}
        onPressTask={pressTimelineTask}
        onToggleTask={toggleTimelineTask}
        onPressSlot={pressSlot}
        placeholder={columns.some(day => day.key === slotPlaceholder?.dayKey) ? slotPlaceholder : null}
        onHoldLockedEvent={holdLockedEvent}
        onCreateRange={isDemoModeActive() ? undefined : createEventOver}
        onRescheduleEvent={rescheduleEvent}
        onDragStateChange={setTimelineDragging}
      />
    );
  };

  /** The month and day a page of the Month view is about. */
  const monthPage = (offset: -1 | 0 | 1) => (offset === 0 ? { month: displayMonth, selectedKey } : pageAt(monthTurn, offset));
  const renderMonthGrid = (offset: -1 | 0 | 1) => {
    const page = monthPage(offset);
    const monthKey = dayKeyOf(startOfMonth(page.month));
    return (
      <CalendarMonthGrid
        page={gridPageOf(gridCollapsed ? `${monthKey}:${weekKeyOf(page.selectedKey)}` : monthKey)}
        weekdayNames={dayHeaders}
        selectedKey={page.selectedKey}
        todayKey={todayKey}
        cellSize={cellSize}
        reservedLanes={gridCollapsed && trips.length > 0 ? 1 : 0}
        onSelect={selectDay}
      />
    );
  };
  const renderAgendaPage = (key: string, showing: boolean, scrollKey: string) => (
    <CalendarAgendaPage
      day={agendaDayOf(key)}
      todayKey={todayKey}
      nowMinutes={key === todayKey ? todayMinutes : null}
      use24Hour={use24Hour}
      colorFor={colorFor}
      onPressEvent={pressEvent}
      onPressTask={pressAgendaTask}
      onToggleTask={toggleAgendaTask}
      calendarOff={calendarOff}
      scroll={scrolls.propsFor(scrollKey)}
      refreshControl={refreshFor(showing)}
      contentStyle={contentStyle}
    />
  );
  /** The day under a page of the grid: the day's own pager, inside the month's. */
  const renderMonthDay = (offset: -1 | 0 | 1, place: number) => {
    const { selectedKey: dayKey } = monthPage(offset);
    return (
      <View style={styles.detail} {...detailPager.handlers} onTouchStart={() => aimMonthTurn('day')}>
        <PagerTrack
          fill
          pager={detailPager}
          sides={offset === 0}
          renderPage={(dayOffset, dayPlace) => (
            // The day past the grid's edge is on the next page of the month's pager, not beside this one.
            dayOffset !== 0 && dayLeavesGrid(dayOffset) ? null : renderAgendaPage(
              dayKeyOf(addDays(dayKeyToDate(dayKey), dayOffset)),
              offset === 0 && dayOffset === 0,
              monthScroll(place, dayPlace),
            )
          )}
        />
      </View>
    );
  };

  const syncCalendar = async () => {
    // Re-reads the system calendar now, for an event just changed in another app.
    setSyncingCalendar(true);
    try {
      const cal = useCalendarStore.getState();
      await Promise.all([cal.refresh(), cal.refreshAhead()]);
      readGrid();
    } finally {
      setSyncingCalendar(false);
    }
  };
  const moreActions: ActionMenuAction[] = [
    // Both absent when nothing is being read (or in a demo).
    ...(reading ? [
      ...(syncingCalendar ? [] : [{ key: 'sync', label: 'Sync calendar events', icon: 'sync-outline' as const, onPress: () => { void syncCalendar(); } }]),
      { key: 'search', label: 'Search events', icon: 'search-outline' as const, onPress: () => setSearchOpen(true) },
    ] : []),
    ...(screenSettings.hasSettings ? [{
      key: 'settings', label: 'Calendar settings', icon: 'settings-outline' as const, onPress: () => screenSettings.open(moreAnchor),
    }] : []),
  ];

  // ==== render. Everything below is JSX ====
  return (
    <View style={[styles.container, onCardPage && styles.cardPage, { paddingTop: insets.top }]}>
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
            label={monthTitle(gridCollapsed ? selectedDate : displayMonth)}
            widest={WIDEST_TITLES.month}
            onPrev={() => tapPeriod(-1)}
            onNext={() => tapPeriod(1)}
            prevAccessibilityLabel={gridCollapsed ? 'Previous week' : 'Previous month'}
            nextAccessibilityLabel={gridCollapsed ? 'Next week' : 'Next month'}
          />
        ) : viewMode === 'threeDay' || viewMode === 'week' ? (
          <PeriodNav
            inline
            label={daySpanLabel(multiDayFirst, addDays(multiDayFirst, multiDayCount - 1))}
            widest={WIDEST_TITLES.days}
            onPrev={() => tapPeriod(-1)}
            onNext={() => tapPeriod(1)}
            prevAccessibilityLabel={viewMode === 'week' ? 'Previous week' : 'Previous three days'}
            nextAccessibilityLabel={viewMode === 'week' ? 'Next week' : 'Next three days'}
          />
        ) : (
          <PeriodNav
            inline
            label={dayTitle(selectedDate, selectedKey === todayKey)}
            widest={WIDEST_TITLES.day}
            onPrev={() => tapPeriod(-1)}
            onNext={() => tapPeriod(1)}
            prevAccessibilityLabel="Previous day"
            nextAccessibilityLabel="Next day"
          />
        )}
        // The view is a menu here rather than a row of tabs under the header, so
        // the hour grid gets that row (the owner's choice, 31 December 2026).
        beforeActions={<CalendarViewMenu view={viewMode} onSelect={switchViewMode} />}
        actions={[
          {
            icon: 'toToday',
            onPress: goToToday,
            accessibilityLabel: 'Go to today',
          },
          ...(moreActions.length > 0 ? [{
            icon: 'more' as const,
            onPress: (e: GestureResponderEvent) => {
              haptics.tap();
              setMoreAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
              setMoreOpen(true);
            },
            loading: syncingCalendar,
            accessibilityLabel: 'More calendar actions',
          }] : []),
        ]}
      />
      <ActionMenu visible={moreOpen} title="Calendar" actions={moreActions} anchor={moreAnchor} onClose={() => setMoreOpen(false)} />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      {searchOpen && <CalendarSearchPanel onClose={() => setSearchOpen(false)} onSelect={openSearchResult} />}

      {/* In each view one frame around everything that slides, so a swipe
          anywhere on it turns the page. */}
      {viewMode === 'month' && (
        <View style={styles.detail} {...monthPager.handlers}>
          <View style={styles.calendar} onTouchStart={() => aimMonthTurn('grid')}>
            <PagerTrack pager={monthPager} renderPage={renderMonthGrid} />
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
          <PagerTrack fill pager={monthPager} renderPage={renderMonthDay} />
        </View>
      )}

      {viewMode === 'day' && (
        <View style={styles.detail} {...detailPager.handlers}>
          <DayTitles days={aheadDays} />
          <PagerTrack fill pager={detailPager} renderPage={renderDayPage} />
        </View>
      )}

      {multiDay && (
        <View key={viewMode} style={styles.detail} {...detailPager.handlers}>
          <MultiDayTitles pages={aheadColumns} narrow={viewMode === 'week'} />
          {/* The days, all-day bars and task counts sit outside the scroll, so
              they stay in view while the hours move, as in Google Calendar. */}
          <PagerTrack pager={detailPager} style={styles.multiDayHeader} renderPage={renderColumnsHeader} />
          {/* One scroll view for every page: their hours are the same height, so
              a turn leaves the time of day where it was. */}
          <ScrollView
            {...scrolls.propsFor(COLUMNS_SCROLL)}
            refreshControl={pullSearch.refreshControl}
            scrollEnabled={!timelineDragging}
            style={styles.detail}
            contentContainerStyle={contentStyle}
            showsVerticalScrollIndicator={false}
          >
            <View onLayout={e => openAtHour(e.nativeEvent.layout.y)}>
              <PagerTrack pager={detailPager} renderPage={renderColumns} />
            </View>
            {calendarOff && <CalendarSettingsLink />}
          </ScrollView>
        </View>
      )}

      {viewMode === 'schedule' && (
        <ScrollView
          {...scrolls.propsFor(SCHEDULE_SCROLL)}
          refreshControl={pullSearch.refreshControl}
          style={styles.detail}
          contentContainerStyle={contentStyle}
          showsVerticalScrollIndicator={false}
        >
          <PageColors>{renderSchedule()}</PageColors>
          {calendarOff && <CalendarSettingsLink />}
        </ScrollView>
      )}

      {/* A new event on the selected day. A demo can't write to the real
          calendar, so there it makes a task instead. */}
      <ReadOnlyEventBar notice={readOnlyNotice} onClear={clearReadOnlyNotice} />
      <Fab
        accessibilityLabel={`New ${isDemoModeActive() ? 'task' : 'event'} on ${format(dayKeyToDate(selectedKey), 'MMMM d')}`}
        drag={fabDrag.drag}
        dragHint="Drop on a day and time to add there. Drop on the button to cancel."
        dragLabel={fabDrag.aimDayKey ? format(dayKeyToDate(fabDrag.aimDayKey), 'EEE, MMM d') : null}
        onPress={() => {
          if (isDemoModeActive()) {
            setQuickAddTime(null);
            setSlotDayKey(null);
            setQuickAddVisible(true);
          } else {
            setNewEventSeed(null);
            setNewEventVisible(true);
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
          events={eventsForDay(eventDayKey).events}
          calendarsById={eventCalendarTags}
          title={format(dayKeyToDate(eventDayKey), 'EEEE, MMM d')}
          day={dayKeyToDate(eventDayKey)}
          focus={focusEvent}
        />
      </LazySheet>
      {pullSearch.sheet}
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    // Clear of the header above.
    calendar: {
      paddingTop: spacing.sm,
    },
    multiDayHeader: {
      paddingTop: spacing.xsm,
    },
    // PeriodNav's inline label, for Schedule's range, which doesn't page.
    headerTitle: {
      color: colors.text,
      fontSize: font.lg,
      fontWeight: fontWeight.bold,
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
    detail: {
      flex: 1,
    },
    cardPage: {
      backgroundColor: colors.page,
    },
    // Dim on purpose: a run of empty days is the absence of anything to read.
    quietRun: {
      color: colors.textSecondary,
      fontSize: font.sm,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
    },
    unreadNote: {
      color: colors.textSecondary,
      fontSize: font.sm,
      marginHorizontal: spacing.md,
      paddingVertical: spacing.smd,
    },
  });
}
