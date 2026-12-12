// The date picker: a month grid, Today/Tomorrow and the other quick days,
// time-of-day segments, a typed date, Suggest, how full each day is, and the
// offer for a task that keeps being put off. One component of ~760 lines, so
// grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//   QuickButton             one quick-day button, above the styles
import React, { useMemo, useRef, useState, useEffect, useDeferredValue } from 'react';
import {
  Keyboard,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  Animated,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { startOfMonth } from 'date-fns/startOfMonth';
import { addMonths } from 'date-fns/addMonths';
import { subMonths } from 'date-fns/subMonths';
import { isSameMonth } from 'date-fns/isSameMonth';
import { isSameDay } from 'date-fns/isSameDay';
import { format } from 'date-fns/format';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, interaction, animation, type Colors, textScale } from '../theme';
import { AnimatedText } from '../theme/AppFont';
import { haptics } from '../utils/haptics';
import {
  buildCalendarGrid, weekdayHeaders,
  canPageToPreviousMonth, clampMonthToEarliest, isDayBefore,
  canPageToNextMonth, clampMonthToLatest, isDayAfter,
} from '../utils/calendarGrid';
import { dayKeyOf, getTaskDayStart, getLogicalNow, getLogicalToday, getLogicalTomorrow } from '../utils/dateUtils';
import { projectDateShortcuts, type ProjectDateAnchor } from '../utils/projectDateShortcuts';
import { parseNaturalDate } from '../utils/parseNaturalDate';
import { generateId } from '../utils/id';
import type { TimeOfDay, Effort, Priority, Task } from '../types';
import { useTaskStore } from '../store/useTaskStore';
import { useTasksWhileOpen } from '../hooks/useTasksWhileOpen';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCalendarStore } from '../store/useCalendarStore';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { computeSnoozeSuggestion } from '../utils/snoozeEngine';
import { buildDayBuckets } from '../utils/calendarMonth';
import { assumedMinutesFor, buildDayLoads, describeDayShade, shadeFor, type DayLoad } from '../utils/dayLoad';
import { dayShadeBackground } from '../theme/dayShade';
import { liveAwaySpans } from '../utils/awayDates';
import { useProjectStore } from '../store/useProjectStore';
import { useShallow } from 'zustand/react/shallow';
import { shouldNudgePostpone } from '../utils/postpone';
import { reachOutPersonId, offerDeclinedRecently } from '../utils/reachOutTasks';
import { PostponeCheckBanner, type PostponeCheckAction } from './PostponeCheckBanner';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetScrim } from './SheetScrim';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { pickerCardMaxHeightFor, pickerCardWidthFor } from '../utils/frameWidth';
import { FieldLabel } from './FieldLabel';
import { HoverTouchable } from './HoverTouchable';
import { useResetOnOpen } from '../hooks/useResetOnOpen';

// Placeholder fields the snooze engine doesn't consider — only the ones it
// actually reads (title/notes/tags/category/priority/effort) get overridden
// with the in-progress edits below.
const BLANK_SNOOZE_TASK: Task = {
  id: '', title: '', notes: '', completed: false, completedAt: null, missedAt: null,
  autoScheduledAt: null,
  createdAt: '', seenAt: null, dueDate: null, deadline: null,
  deadlineOffsetDays: null, deadlineMonthDay: null, deferUntil: null,
  timeSegments: [], windowStart: null, windowEnd: null,
  recurrenceType: 'none', recurrenceInterval: 1, recurrenceDays: [],
  recurrenceMonthDay: null, recurrenceMonth: null, recurrenceWeekOrdinal: null, recurrenceAnchorDay: null, recurrenceAnchorDate: null, recurrenceEndDate: null,
  recurrenceCount: null, recurrenceFromCompletion: false,
  supplyCount: null, supplyUnit: null, supplyRefillCount: null, supplyReorderAt: 1,
  supplyLeadDays: null, supplyDeclinedAtCount: null, supplyGroceryItemId: null,
  targetCount: null, progressCount: 0, targetUnit: null, allowOvershoot: false,
  tags: [], personIds: [], category: null, sortOrder: 0, pinned: false, pinnedOrder: 0, priority: 0, effort: 0,
  estimatedMinutes: null, reminderTime: null, reminderKind: 'notification', reminderOffsetDays: null, reminderTracksVisibility: false, reminderTimeAnchor: 'wallClock', reminderUtcOffsetMinutes: null, linkUrl: null, phoneNumber: null, emailAddress: null, location: null, blockedById: null, waitingOnPersonId: null, waitingOnPersonSince: null, waitingFollowUpDeclinedAt: null, deliverableKind: null, deliverableValue: null, generatedKind: null, generatedSourceId: null,
  deadlineOnCalendar: false, calendarEventId: null,
  logCompletionToCalendar: false, completionCalendarEventId: null,
  timeBlockEventId: null,
  pendingImport: null,
  backfillDismissedFields: [],
  streakCount: 0, streakDate: null, previousStreakCount: 0, previousStreakDate: null, priorBestStreak: 0, showStreak: false, streakRequiresWindow: false, streakCountsUnits: false, coinsPerTap: false,
  polarity: 'positive', slipCount: 0, slipDate: null, penaltyMinutes: null, penaltyCutoffTime: null, penaltyFiredAt: null, penaltyCreditedAt: null, gatesApps: false,
  parentId: null, groupId: null, projectId: null,
  chainEnabled: false, chainIndex: 0, chainItems: [], chainStepOnSchedule: false, vacationPause: false, excludeFromSuggestions: false, pinEachOccurrence: false,
  followUpTaskEveryN: null, followUpTaskTitle: null, followUpTaskDraft: null, followUpTaskOneAtATime: false, followUpTaskAtEnd: false, followUpTaskTally: 0, previousFollowUpTaskTally: 0, followUpTaskSourceTitle: null, followUpTaskSourceId: null,
  archived: false, archivedAt: null, timerStartedAt: null, actualMinutes: null,
  timedMinutes: null, timerElapsedSeconds: 0,
  previousOccurrenceId: null,
  seriesId: null, seriesMonthDays: [], seriesRepeatMonths: 1, seriesDefaults: null,
  postponeCount: 0, postponeMuted: false, driftingSince: null,
  quotaIntervalMinutes: null, quotaReminders: false, quotaCountdownSeconds: null, quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false,
  quotaPeriod: 'day',
  rotationEnabled: false,
  rotationItems: [],
  rotationLog: [],
  rotationPeriodStart: null,
  rotationLastDone: {},
  rotationPlan: null,
  healthMetric: null,
  healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null, estimateBeforeTiming: null,
};

interface Props {
  visible: boolean;
  value?: Date | null;
  timeSegments?: TimeOfDay[];
  // Context for the "Suggest" date feature.
  taskId?: string;
  taskTitle?: string;
  taskNotes?: string;
  taskTags?: string[];
  taskCategory?: string | null;
  taskPriority?: Priority;
  taskEffort?: Effort;
  taskEstimatedMinutes?: number | null;
  /**
   * `release` puts the picker back to taking taps. A day tap locks it while it
   * confirms, and a host that closes the picker itself never needs this. One
   * that asks something first and may be told Cancel (the row's reschedule,
   * through `confirmScheduleMove`) calls it then, or the open picker stays
   * locked with its tapped day still showing as pending.
   */
  onConfirm: (date: Date | null, timeSegments: TimeOfDay[], release: () => void, segmentsTouched: boolean) => void;
  onClear?: () => void;
  onCancel: () => void;
  /** Runs once the picker is fully gone, for a host that unmounts itself on confirm (the bulk bar). */
  onDismiss?: () => void;
  title?: string;
  /** Content shown above everything else in the body, for a caller whose date has a mode to choose first (a repeating task's deadline). */
  header?: React.ReactNode;
  // Hides the "Time of day" section and the "Suggest" button — used when
  // there's no single task to anchor them to, e.g. rescheduling a whole group.
  showTimeOfDay?: boolean;
  showSuggest?: boolean;
  /**
   * Whether days before today may be picked. True (every existing caller)
   * because backdating is a real thing to want — a task finished last Tuesday,
   * a deadline that has already been and gone. False for a date that is about
   * to *place* something: a chain step's answer scheduling the next step
   * (DeliverablePromptSheet) has no use for last Tuesday, and picking it spawns
   * a task overdue on arrival.
   *
   * A flag rather than a `minDate` on purpose. The floor has to be the logical
   * today (`getLogicalToday`, computed here from `dayResetTime`), and a date
   * parameter invites a call site to pass `new Date()` — which is exactly the
   * grace-window bug in CLAUDE.md, one day out for anyone whose day starts
   * after midnight. Today itself stays pickable: the floor is a day, not a
   * moment.
   */
  allowPast?: boolean;
  /**
   * Whether days after today may be picked. True for every existing caller,
   * because a task can of course be scheduled forward. False for a date that
   * records something that has *already happened*: a mood entry you forgot to
   * log (MoodLogSheet) has no meaning tomorrow, and picking Thursday would
   * file a feeling against a day nobody has lived yet.
   *
   * The exact mirror of `allowPast` above, flag rather than `maxDate` for the
   * identical reason: the ceiling has to be the logical today, and a date
   * parameter invites a call site to pass `new Date()`. Today itself stays
   * pickable on both sides — each bound is a day, not a moment.
   */
  allowFuture?: boolean;
  /**
   * Opts this picker in to the postpone check (see PostponeCheckBanner).
   *
   * Deliberately its own prop rather than a gate on `taskId`, which would get
   * the feature exactly backwards: the row's own reschedule — the main push
   * path — passes no taskId today, while DeloadSheet and ProjectPullSheet both
   * do and are the two places the prompt would be pure noise, since each
   * already explains every move it's proposing. Only the two due-date pickers
   * opt in.
   */
  postponeTaskId?: string;
  /**
   * Picking a different day than `value` commits no time of day, unless the
   * person touched the time-of-day pills in this opening. For a one-off task
   * snoozed to Evening and pushed again, where the evening wasn't meant for the
   * new day (`dropsTimeOfDayOnMove`). Saving without changing the day keeps it.
   */
  resetTimeOfDayOnMove?: boolean;
  /**
   * "Break it up" — closes the picker and hands over to the host, which opens
   * the AI breakdown sheet or the editor. The pill is hidden when this is
   * absent, so a host with nowhere to send the user doesn't offer it.
   */
  onBreakUp?: () => void;
  /**
   * Shows a "next tuesday" / "in 3 days" text field above the quick buttons,
   * parsed by `parseNaturalDate` — the same parser quick add and the task
   * editor already use. Submitting it commits exactly like tapping the day it
   * resolves to (same pop, same haptic, same `allowPast` floor), so it's a
   * faster way to reach a day the grid already offers rather than a second
   * path into the picker.
   *
   * Opt-in rather than always on: most hosts hand this picker a task whose
   * title is right there to read, so a "next tuesday" the user already typed
   * once — as "walk the dog next tuesday" — is rarely worth typing a second
   * time. The two call sites that carried this on `CalendarPicker`
   * (`MealPlanScreen`'s bulk move and "Move to") have no such text to lean
   * on, which is the case this earns its keep.
   */
  nlEnabled?: boolean;
  /**
   * A project date to count back from (see projectDateAnchor): the deadline,
   * or the day a trip leaves. Adds a row of "1 week", "2 weeks" before it,
   * for a task in that project. Omitted for anything else.
   */
  projectAnchor?: ProjectDateAnchor | null;
}

const CAL_PADDING = 10;
// Rows are shorter than the columns are wide: a square cell made the month
// grid taller than the controls above it. The circle is sized from the row.
const ROW_HEIGHT = 40;
const DAY_CIRCLE = 32;

// How long the selection "pop" plays before the modal commits and closes: the
// moment the bouncy spring first reaches its peak. At 320 the pop had peaked
// and was most of the way back before the sheet let go, and every reschedule
// waited that out.
const CONFIRM_DELAY_MS = 180;


const SEGMENTS: { key: TimeOfDay; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'morning', label: 'Morning', icon: 'sunny-outline' },
  { key: 'afternoon', label: 'Afternoon', icon: 'partly-sunny-outline' },
  { key: 'evening', label: 'Evening', icon: 'moon-outline' },
  { key: 'night', label: 'Night', icon: 'moon' },
];

const noonOf = (d: Date) => {
  const n = new Date(d);
  n.setHours(12, 0, 0, 0);
  return n;
};

export function WhenPicker({
  visible, value, timeSegments: initialSegments,
  taskId, taskTitle, taskNotes, taskTags, taskCategory, taskPriority, taskEffort, taskEstimatedMinutes,
  onConfirm, onClear, onCancel, onDismiss,
  title = 'When?', header, showTimeOfDay = true, showSuggest = true, allowPast = true, allowFuture = true,
  postponeTaskId, resetTimeOfDayOnMove = false, onBreakUp, nlEnabled,
  projectAnchor = null,
}: Props) {
  // ==== theme, and the task and calendar stores ====
  const colors = useColors();
  const { shadows } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const styles = useMemo(() => makeStyles(colors, windowWidth, windowHeight), [colors, windowWidth, windowHeight]);
  const tasks = useTasksWhileOpen(visible);
  const projects = useProjectStore(useShallow(s => s.projects));
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const calendarReadEnabled = useSettingsStore(s => s.calendarReadEnabled);
  const calendarEvents = useCalendarStore(s => s.events);
  const calendarLoaded = useCalendarStore(s => s.loaded);
  // The span those events were actually read for — a day outside it knows
  // nothing about meetings, which is not the same as having none.
  const calendarWindowStart = useCalendarStore(s => s.windowStart);
  const calendarWindowEnd = useCalendarStore(s => s.windowEnd);

  // ==== local state (month, time of day, typed date, pending pick) ====
  const [displayMonth, setDisplayMonth] = useState(() => getLogicalToday(dayResetTime));
  const [segments, setSegments] = useState<TimeOfDay[]>([]);
  const [nlText, setNlText] = useState('');
  // Day currently being confirmed — drives the brief "you picked it" feedback.
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  // Whether the pending pick came from a calendar cell. Cells and quick buttons
  // share day keys (so a quick button also pops its cell), but a cell tap must
  // not pop a quick button that merely lands on the same day.
  const [pendingFromGrid, setPendingFromGrid] = useState(false);
  const quickPendingKey = pendingFromGrid ? null : pendingKey;
  const [suggestion, setSuggestion] = useState<{ key: string; reason: string } | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  // Session-only: silencing the postpone banner for the rest of *this* visit
  // is what the three non-mute actions want (the task is being dealt with, so
  // the prompt has done its job and shouldn't sit there restating the count).
  const [checkDismissed, setCheckDismissed] = useState(false);

  // ==== animation and the confirm timer ====
  const popAnim = useRef(new Animated.Value(1)).current;
  // The entrance. This used to be a spring layered on top of the Modal's own
  // `animationType="fade"`, which is a UIKit cross-dissolve — ~350ms during
  // which the card is present but not yet readable, on top of however long it
  // took to get here. Every other sheet in the app animates itself over
  // `animationType="none"` for exactly this reason; this one now does too, at
  // duration.fast.
  const cardScale = useRef(new Animated.Value(0.92)).current;
  const enterAnim = useRef(new Animated.Value(0)).current;
  const pendingRef = useRef(false);
  const segmentsTouchedRef = useRef(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ==== date bounds (today, tomorrow, the past and future limits) ====
  const today = useMemo(() => getLogicalToday(dayResetTime), [visible, dayResetTime]);
  const tomorrow = useMemo(() => getLogicalTomorrow(dayResetTime), [visible, dayResetTime]);
  const tomorrowKey = dayKeyOf(tomorrow);
  // The floor, or null for no floor — see the allowPast prop. Both quick
  // buttons are on or after it, so neither needs gating.
  const earliestDay = allowPast ? null : today;
  // The ceiling, or null for none — see the allowFuture prop.
  const latestDay = allowFuture ? null : today;

  // ==== the after-vacation day ====
  // "After vacation" — only when there's a real date to land on. `vacationEnd`
  // is the day vacation mode reads as "back", the same date LookAheadSheet
  // prefills its own "back on" field from (see the comment there): it's
  // stamped a future date only when the user set one, never derived from
  // `vacationStart`, which just records when the mode was switched on.
  const vacationMode = useSettingsStore(s => s.vacationMode);
  const vacationEnd = useSettingsStore(s => s.vacationEnd);
  const afterVacationDay = useMemo(() => {
    if (!vacationMode || !vacationEnd) return null;
    const end = new Date(vacationEnd);
    if (end <= today) return null;
    if (latestDay && isDayAfter(end, latestDay)) return null;
    return end;
  }, [vacationMode, vacationEnd, today, latestDay]);
  const afterVacationKey = afterVacationDay ? dayKeyOf(afterVacationDay) : null;

  // ==== resetting on open ====
  // The state half of the opening edge is taken during render
  // (useResetOnOpen), so the picker opens in one render and its entrance isn't
  // held back by a second.
  useResetOnOpen(visible, () => {
      // Clamped, so a picker holding a value from before the floor doesn't open
      // on a month whose every cell is refused and whose back chevron is off.
      // Both bounds, floor first: a value outside either end must not open on a
      // month whose every cell is refused.
      // The logical today when there's no value: on the 1st, before
      // dayResetTime, the calendar's month doesn't hold the day being lived.
      setDisplayMonth(clampMonthToLatest(clampMonthToEarliest(value ?? getLogicalToday(dayResetTime), earliestDay), latestDay));
      setSegments(initialSegments ?? []);
      setNlText('');
      setPendingKey(null);
      setPendingFromGrid(false);
      setSuggestion(null);
      setSuggestError(null);
      setCheckDismissed(false);
  });
  // The rest of the edge: refs and animated values, which belong after the
  // commit rather than in a render.
  useEffect(() => {
    if (visible) {
      segmentsTouchedRef.current = false;
      pendingRef.current = false;
      popAnim.setValue(1);
      cardScale.setValue(0.92);
      enterAnim.setValue(0);
      Animated.parallel([
        Animated.timing(enterAnim, { toValue: 1, duration: animation.duration.fast, useNativeDriver: true }),
        Animated.spring(cardScale, { toValue: 1, ...animation.spring.snappy, useNativeDriver: true }),
      ]).start();
    } else {
      // Park the entrance at its first frame on the way out. Without the
      // native cross-dissolve there's nothing to hide a re-open rendering one
      // frame at the values the last dismissal left behind — a full-size,
      // fully-opaque card that then snaps back to 0.92 to animate in.
      cardScale.setValue(0.92);
      enterAnim.setValue(0);
    }
    return () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    };
  }, [visible]);

  // ==== the month grid ====
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const calendarDays = useMemo(
    () => buildCalendarGrid(displayMonth, weekStartsOn),
    [displayMonth, weekStartsOn]
  );
  const dayHeaders = useMemo(() => weekdayHeaders(weekStartsOn), [weekStartsOn]);
  // The row today sits in (-1 when it isn't on this month's grid), which gets a
  // band behind it so the eye finds the week before it finds the day.
  const bandRow = useMemo(() => {
    const i = calendarDays.findIndex(d => isSameDay(d, today));
    return i < 0 ? -1 : Math.floor(i / 7);
  }, [calendarDays, today]);
  const canPageBack = canPageToPreviousMonth(displayMonth, earliestDay);
  const canPageForward = canPageToNextMonth(displayMonth, latestDay);

  // ==== how full each day is, and away spans ====
  /**
   * How full each day of the visible month already is (#1791).
   *
   * Suggest has always scored every one of these days on exactly this — it
   * just never showed its working, so a date chosen by hand was chosen blind.
   * Gated on `visible` because several hosts mount this picker closed, and a
   * projection walk over the whole task list is not something a closed sheet
   * should pay for. Deliberately *not* gated on `showSuggest`: that flag says
   * there's no single task to anchor a suggestion to (a stack's reschedule, a
   * template's anchor date), which is a different question from whether the
   * day being picked is already full — and on both of those it very much is.
   */
  /**
   * Every live away span, so a day inside a trip can say so.
   *
   * All of them rather than `nextAwayProject`'s one: the grid pages months and
   * can reach past the trip a reader is standing nearest to. Archived and
   * completed projects are dropped for the reason nextAwayProject drops them —
   * those are history, not schedule — but a span already over is *kept*, since
   * a picker showing last month is entitled to say you were away.
   */
  const awaySpans = useMemo(
    () => (visible ? liveAwaySpans(projects, dayResetTime) : []),
    [visible, projects, dayResetTime],
  );

  // The load dots walk every task and project recurrences across the grid, which
  // on a big list is long enough to hold the sheet off screen when it was
  // computed in the render that opens it. The deferred flag lets the sheet
  // paint first and the dots fill in a beat later.
  const loadsWanted = useDeferredValue(visible);
  const dayLoads = useMemo(() => {
    if (!loadsWanted || calendarDays.length === 0) return new Map<string, DayLoad>();
    const buckets = buildDayBuckets(tasks, {
      from: calendarDays[0],
      to: calendarDays[calendarDays.length - 1],
      dayResetTime,
      projectFrom: today,
    });
    const busyEvents = calendarReadEnabled && calendarLoaded ? calendarEvents : [];
    return buildDayLoads(calendarDays, buckets, {
      taskById: new Map(tasks.map(t => [t.id, t])),
      busyEvents,
      busyWindow: calendarWindowStart && calendarWindowEnd
        ? { start: new Date(calendarWindowStart), end: new Date(calendarWindowEnd) }
        : null,
      awaySpans,
      dayResetTime,
      assumedTaskMinutes: assumedMinutesFor(tasks),
    });
  }, [loadsWanted, calendarDays, tasks, dayResetTime, calendarReadEnabled, calendarLoaded, calendarEvents,
      calendarWindowStart, calendarWindowEnd, awaySpans, today]);

  // ==== picking a day or a time of day ====
  const toggleSegment = (seg: TimeOfDay) => {
    segmentsTouchedRef.current = true;
    setSegments(prev =>
      prev.includes(seg) ? [] : [seg]
    );
  };

  // Play a quick pop + haptic on the chosen target, then commit & close.
  const release = () => {
    pendingRef.current = false;
    setPendingKey(null);
    setPendingFromGrid(false);
    popAnim.setValue(1);
  };

  const confirmWithFeedback = (date: Date | null, key: string, fromGrid = false) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    // The free-text field can still hold focus when a calendar day or quick
    // button is tapped. SheetModal already holds the close until the keyboard
    // is gone; this only starts it moving a beat sooner.
    Keyboard.dismiss();
    setPendingKey(key);
    setPendingFromGrid(fromGrid);
    if (date) setDisplayMonth(startOfMonth(date));
    haptics.success();
    popAnim.setValue(0.7);
    Animated.spring(popAnim, {
      toValue: 1.16,
      useNativeDriver: true,
      ...animation.spring.bouncy,
    }).start();
    const movedDay = !!date && (!value || getTaskDayStart(date).getTime() !== getTaskDayStart(value).getTime());
    const committed = resetTimeOfDayOnMove && movedDay && !segmentsTouchedRef.current ? [] : segments;
    const touched = segmentsTouchedRef.current;
    confirmTimer.current = setTimeout(() => onConfirm(date, committed, release, touched), CONFIRM_DELAY_MS);
  };

  const handleDayPress = (day: Date) => {
    // The cell is already disabled; this is the belt to that pair of braces.
    if (earliestDay && isDayBefore(day, earliestDay)) return;
    if (latestDay && isDayAfter(day, latestDay)) return;
    // Picking today resolves the task, same as the quick button — only a day
    // after it is a deferral the reach-out offer needs to hear about.
    if (!isSameDay(day, today)) declineReachOutOfferIfShown();
    confirmWithFeedback(noonOf(day), isSameDay(day, today) ? 'today' : dayKeyOf(day), true);
  };

  const handleToday = () => confirmWithFeedback(noonOf(today), 'today');
  const handleTomorrow = () => { declineReachOutOfferIfShown(); confirmWithFeedback(noonOf(tomorrow), tomorrowKey); };
  const handleAfterVacation = () => {
    if (!afterVacationDay || !afterVacationKey) return;
    declineReachOutOfferIfShown();
    confirmWithFeedback(noonOf(afterVacationDay), afterVacationKey);
  };
  // Offering a quick button for a day the grid refuses would be the one
  // control in the picker that disagrees with the rest of it.
  const showTomorrow = latestDay === null;
  // Counted back from the project's date; only the ones still ahead, and none
  // when the grid itself has a latest day (a picker that caps the future).
  const projectShortcuts = useMemo(
    () => (projectAnchor && latestDay === null ? projectDateShortcuts(projectAnchor, today) : []),
    [projectAnchor, latestDay, today],
  );

  // ==== the typed date ====
  // As-you-type: just page the grid to what's been typed so far, the same
  // preview CalendarPicker's own nlText gives. Nothing commits until Enter —
  // partial text like "next tu" resolves to a real (wrong) date along the way
  // and would otherwise close the picker out from under whoever's still typing.
  const onNlChange = (text: string) => {
    setNlText(text);
    const parsed = parseNaturalDate(text, getLogicalNow(dayResetTime), new Date());
    if (parsed) setDisplayMonth(startOfMonth(parsed));
  };

  // Enter commits exactly like tapping the day it resolved to — same feedback,
  // same allowPast floor, same reach-out decline. Unparseable or refused text
  // is left alone rather than cleared, so a typo can be fixed in place.
  const onNlSubmit = () => {
    const parsed = parseNaturalDate(nlText, getLogicalNow(dayResetTime), new Date());
    if (!parsed) return;
    if (earliestDay && isDayBefore(parsed, earliestDay)) return;
    if (latestDay && isDayAfter(parsed, latestDay)) return;
    if (!isSameDay(parsed, today)) declineReachOutOfferIfShown();
    confirmWithFeedback(noonOf(parsed), isSameDay(parsed, today) ? 'today' : dayKeyOf(parsed));
  };

  // ==== save and Suggest ====
  // Lets the time-of-day segment be changed on its own, without also
  // having to tap a calendar day just to commit the change.
  const handleSave = () => {
    if (pendingRef.current) return;
    Keyboard.dismiss();
    haptics.tap();
    onConfirm(value ?? null, segments, release, segmentsTouchedRef.current);
  };

  const handleSuggest = () => {
    if (pendingRef.current) return;
    setSuggestion(null);
    setSuggestError(null);
    // No press haptic: the suggestion is computed synchronously, so success
    // or error below already lands on this same tap.
    try {
      const draftTask: Task = {
        ...BLANK_SNOOZE_TASK,
        id: taskId ?? generateId(),
        title: taskTitle ?? '',
        notes: taskNotes ?? '',
        tags: taskTags ?? [],
        category: taskCategory ?? null,
        priority: taskPriority ?? 0,
        effort: taskEffort ?? 0,
        estimatedMinutes: taskEstimatedMinutes ?? null,
      };
      const busyEvents = calendarReadEnabled && calendarLoaded ? calendarEvents : [];
      const res = computeSnoozeSuggestion(draftTask, tasks, busyEvents, awaySpans);
      setSuggestion({ key: dayKeyOf(res.date), reason: res.reason });
      setDisplayMonth(startOfMonth(res.date));
      haptics.success();
    } catch (e) {
      setSuggestError(e instanceof Error ? e.message : 'Couldn’t suggest a date.');
      haptics.error();
    }
  };

  // ==== the postpone check ====
  const postponeCheckEnabled = useSettingsStore(s => s.postponeCheckEnabled);
  const postponeCheckThreshold = useSettingsStore(s => s.postponeCheckThreshold);
  const updateTask = useTaskStore(s => s.updateTask);
  const archiveTask = useTaskStore(s => s.archiveTask);
  const people = usePersonStore(s => s.people);
  const updatePersonRecord = usePersonStore(s => s.updatePerson);

  const postponeTask = postponeTaskId ? tasks.find(t => t.id === postponeTaskId) : undefined;
  // Resolves only for a solo reach-out task — a group-sourced one
  // (reachOutPersonId can return a PersonGroup id) has no single person to
  // turn reminders off for, so it falls back to the generic "Stop asking"
  // below rather than guessing which member to touch.
  const reachOutPerson = postponeTask
    ? people.find(p => p.id === reachOutPersonId(postponeTask))
    : undefined;
  // Whether the reach-out-specific offer is the one to show right now, rather
  // than the generic mute — false during the hold window after it was last
  // declined by deferring past it (see offerDeclinedRecently).
  const reachOutOfferActive = !!reachOutPerson && !offerDeclinedRecently(reachOutPerson, getLogicalToday());
  const showPostponeCheck =
    !!postponeTask &&
    !checkDismissed &&
    shouldNudgePostpone(postponeTask, postponeCheckEnabled, postponeCheckThreshold);

  // Deferring the task again while the reach-out offer is showing, instead of
  // accepting it, is the decline — same "the very next deferral" the offer
  // must not immediately re-ask after. Called from the commit paths that
  // actually push the date out, never from "Do it today".
  const declineReachOutOfferIfShown = () => {
    if (showPostponeCheck && reachOutOfferActive && reachOutPerson) {
      updatePersonRecord(reachOutPerson.id, { reachOutOfferDeclinedAt: new Date().toISOString() });
    }
  };

  // SheetModal holds the close until the keyboard is gone (see its doc
  // comment), so this dismiss isn't what prevents the freeze; it only starts
  // the keyboard moving a beat sooner.
  const cancel = () => {
    Keyboard.dismiss();
    onCancel();
  };

  const postponeActions = useMemo<PostponeCheckAction[]>(() => {
    if (!postponeTask) return [];
    const actions: PostponeCheckAction[] = [];
    if (onBreakUp) {
      actions.push({
        key: 'break',
        label: 'Break it up',
        onPress: () => { haptics.tap(); setCheckDismissed(true); onBreakUp(); },
      });
    }
    actions.push({
      key: 'drop',
      label: 'Drop it',
      // Archives at once, the way the task editor's Archive row does:
      // nothing is deleted, and archiveTask puts an undo on the bar.
      onPress: () => {
        haptics.tap();
        archiveTask(postponeTask.id);
        cancel();
      },
    });
    // A reach-out task gets its own way out instead of the generic mute:
    // muting only this one task instance would leave the underlying cadence
    // running, so a fresh reach-out task would just replace it next cycle.
    // Naming the reminder, never the friendship — see docs/arch/people.md.
    if (reachOutOfferActive && reachOutPerson) {
      const name = displayNameOf(reachOutPerson);
      actions.push({
        key: 'reachOutOff',
        label: `Turn off reminders for ${name}`,
        onPress: () => {
          haptics.tap();
          updatePersonRecord(reachOutPerson.id, { cadenceDays: 0, nudgeOptIn: false, cadenceSetAt: null });
          setCheckDismissed(true);
        },
      });
    } else {
      actions.push({
        key: 'mute',
        label: 'Stop asking',
        onPress: () => {
          haptics.tap();
          // Commits straight away in both hosts: a mute isn't a scheduling field,
          // so it has no reason to wait for the editor's Save.
          updateTask(postponeTask.id, { postponeMuted: true });
          setCheckDismissed(true);
        },
      });
    }
    return actions;
  }, [postponeTask, onBreakUp, archiveTask, updateTask, cancel, reachOutOfferActive, reachOutPerson, updatePersonRecord]);

  const suggestionLabel = suggestion
    ? `${format(new Date(`${suggestion.key}T12:00:00`), 'EEE, MMM d')}: ${suggestion.reason}`
    : null;

  return (
    <SheetModal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={cancel}
      onDismiss={onDismiss}
    >
      <View style={styles.backdrop}>
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.dim, { opacity: enterAnim }]}
          pointerEvents="none"
        />
        <SheetScrim onPress={cancel} />
        <Animated.View style={[styles.card, shadows.popover, { opacity: enterAnim, transform: [{ scale: cardScale }] }]}>
          {/* Header */}
          <View style={styles.header}>
            <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={cancel} minWidth={28} />
            <Text style={styles.headerTitle}>{title}</Text>
            <SheetHeaderButton label={BUTTON_LABEL.save} onPress={handleSave} style={styles.headerSaveText} />
          </View>

          <ScrollView style={styles.body} bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {header}
          {/* Natural language input */}
          {nlEnabled && (
            <>
              <FieldLabel inCard>Type a date</FieldLabel>
              <View style={styles.nlSection}>
                <TextField
                  style={styles.nlInput}
                  value={nlText}
                  onChangeText={onNlChange}
                  onSubmitEditing={onNlSubmit}
                  placeholder='e.g. “next monday”, “in 3 days”'
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="done"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                />
              </View>
              <View style={styles.sectionGap} />
            </>
          )}

          {/* Time of day — its own section, distinct from the date shortcuts */}
          {showTimeOfDay && (
            <>
              <View style={styles.timeSection}>
                <Text style={styles.sectionLabel}>Time of day</Text>
                <View style={styles.segmentRow}>
                  {SEGMENTS.map(seg => {
                    const active = segments.includes(seg.key);
                    const segColor = {
                      morning: colors.timeMorning,
                      afternoon: colors.timeAfternoon,
                      evening: colors.timeEvening,
                      night: colors.timeNight,
                    }[seg.key];
                    return (
                      <HoverTouchable
                        key={seg.key}
                        style={[styles.segmentPill, active && { backgroundColor: segColor + '33' }]}
                        onPress={() => {
                          haptics.tap();
                          toggleSegment(seg.key);
                        }}
                        activeOpacity={interaction.activeOpacity}
                      >
                        <Ionicons
                          name={seg.icon}
                          size={14}
                          color={active ? segColor : colors.textSecondary}
                        />
                        <Text style={[styles.segmentLabel, active && { color: segColor, fontWeight: fontWeight.semibold }]}>
                          {seg.label}
                        </Text>
                      </HoverTouchable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sectionGap} />
            </>
          )}

          {/* Date shortcuts — separate section: choosing a day is its own thing */}
          <View style={styles.quickSection}>
            <Text style={styles.sectionLabel}>Pick a day</Text>
            <View style={styles.quickRow}>
              <QuickButton
                styles={styles}
                colors={colors}
                icon="star"
                iconColor={colors.warningText}
                label="Today"
                pending={quickPendingKey === 'today'}
                popAnim={popAnim}
                onPress={handleToday}
              />
              {showTomorrow && (
                <QuickButton
                  styles={styles}
                  colors={colors}
                  icon="sunny"
                  iconColor={colors.timeMorning}
                  label="Tomorrow"
                  pending={quickPendingKey === tomorrowKey}
                  popAnim={popAnim}
                  onPress={handleTomorrow}
                />
              )}
              {showSuggest && (
                <HoverTouchable
                  style={[styles.quickButton, styles.suggestButton]}
                  onPress={handleSuggest}
                  activeOpacity={interaction.activeOpacity}
                >
                  <Ionicons name="sparkles" size={15} color={colors.purple} />
                  <Text style={[styles.quickButtonLabel, { color: colors.purpleText, fontWeight: fontWeight.semibold }]}>
                    Suggest
                  </Text>
                </HoverTouchable>
              )}
            </View>

            {projectShortcuts.length > 0 && projectAnchor && (
              <View style={styles.projectShortcutBlock}>
                <Text style={styles.projectShortcutLabel}>
                  {projectAnchor.label}, {format(projectAnchor.date, 'EEE, MMM d')}
                </Text>
                <View style={styles.projectShortcutRow}>
                  {projectShortcuts.map(shortcut => {
                    const key = `project-${dayKeyOf(shortcut.date)}`;
                    return (
                      <TouchableOpacity
                        key={key}
                        style={styles.projectShortcut}
                        onPress={() => { declineReachOutOfferIfShown(); confirmWithFeedback(noonOf(shortcut.date), key); }}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`${shortcut.label}${shortcut.label === 'On the day' ? '' : ' before'}, ${format(shortcut.date, 'EEEE, MMMM d')}`}
                      >
                        <AnimatedText
                          style={[
                            styles.projectShortcutText,
                            quickPendingKey === key && { transform: [{ scale: popAnim }] },
                          ]}
                        >
                          {shortcut.label}
                        </AnimatedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {afterVacationDay && (
              <TouchableOpacity
                style={styles.afterVacationRow}
                onPress={handleAfterVacation}
                activeOpacity={interaction.activeOpacity}
              >
                <Animated.View style={[
                  styles.afterVacationInner,
                  quickPendingKey === afterVacationKey && { transform: [{ scale: popAnim }] },
                ]}>
                  <Ionicons
                    name={quickPendingKey === afterVacationKey ? 'checkmark-circle' : 'airplane'}
                    size={15}
                    color={colors.accent}
                  />
                  <Text style={styles.afterVacationLabel}>
                    After vacation, {format(afterVacationDay, 'EEE, MMM d')}
                  </Text>
                </Animated.View>
              </TouchableOpacity>
            )}

            {showPostponeCheck && postponeTask && (
              <PostponeCheckBanner
                count={postponeTask.postponeCount}
                primary={{
                  key: 'today',
                  label: 'Do it today',
                  // The existing quick button, so this commits through exactly
                  // the same path the Today chip does — including the reset the
                  // rule applies to a task pulled back to today.
                  onPress: handleToday,
                }}
                secondary={postponeActions}
              />
            )}

            {(suggestionLabel || suggestError) && (
              <View style={styles.suggestBanner}>
                <Ionicons
                  name={suggestError ? 'alert-circle' : 'sparkles'}
                  size={13}
                  color={suggestError ? colors.red : colors.purple}
                />
                <Text style={[styles.suggestBannerText, suggestError && { color: colors.redText }]} numberOfLines={2}>
                  {suggestError ?? suggestionLabel}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.sectionGap} />

          {/* Calendar section */}
          <View style={styles.calSection}>
            <View style={styles.monthNav}>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => setDisplayMonth(m => subMonths(m, 1))}
                disabled={!canPageBack}
                hitSlop={8}
                style={styles.navBtn}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                accessibilityState={{ disabled: !canPageBack }}
              >
                <Ionicons
                  name="chevron-back"
                  size={16}
                  color={canPageBack ? colors.accent : colors.textTertiary}
                />
              </HoverTouchable>
              <Text style={styles.monthLabel}>{format(displayMonth, 'MMMM yyyy')}</Text>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => setDisplayMonth(m => addMonths(m, 1))}
                disabled={!canPageForward}
                hitSlop={8}
                style={styles.navBtn}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                accessibilityState={{ disabled: !canPageForward }}
              >
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={canPageForward ? colors.accent : colors.textTertiary}
                />
              </HoverTouchable>
            </View>

            <View style={styles.dayHeaders}>
              {dayHeaders.map((d, i) => (
                <View key={i} style={styles.dayHeaderCell}>
                  <Text maxFontSizeMultiplier={textScale.badge} style={styles.dayHeaderText}>{d}</Text>
                </View>
              ))}
            </View>

            <View style={styles.grid}>
              {bandRow >= 0 && <View style={[styles.todayRowBand, { top: bandRow * ROW_HEIGHT }]} />}
              {calendarDays.map((day, idx) => {
                const inMonth = isSameMonth(day, displayMonth);
                const isSelected = value ? isSameDay(day, value) : false;
                const todayDay = isSameDay(day, today);
                const outOfRange =
                  (earliestDay !== null && isDayBefore(day, earliestDay)) ||
                  (latestDay !== null && isDayAfter(day, latestDay));
                const key = todayDay ? 'today' : dayKeyOf(day);
                const isPending = pendingKey === key && pendingRef.current;
                const isSuggested = suggestion?.key === dayKeyOf(day);
                const load = dayLoads.get(dayKeyOf(day));
                // The calendar's shade, so a day reads the same in both grids.
                // Away has no band to say it here, so it keeps its dashes.
                // A day already gone carries no load shade: it can't be planned into, and
                // a busy past day read louder than today itself.
                const isPast = isDayBefore(day, today);
                const shade = outOfRange || isPast ? 0 : shadeFor(load);
                const away = !outOfRange && !isPast && !!load?.away;
                const tint = isSelected || isPending || todayDay ? null : dayShadeBackground(shade, colors);
                const spoken = [shade >= 2 ? describeDayShade(shade) : '', away ? 'away' : ''].filter(Boolean).join(', ');
                const dateLabel = todayDay ? `Today, ${format(day, 'EEEE, MMMM d')}` : format(day, 'EEEE, MMMM d');

                return (
                  <TouchableOpacity
                    key={idx}
                    style={styles.dayCell}
                    onPress={() => handleDayPress(day)}
                    disabled={outOfRange}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={spoken ? `${dateLabel}, ${spoken}` : dateLabel}
                    accessibilityState={{ selected: isSelected, disabled: outOfRange }}
                  >
                    <View style={styles.dayStack}>
                      <Animated.View style={[
                        styles.dayCircle,
                        tint !== null && { backgroundColor: tint },
                        // A refused day gets none of the marked treatments,
                        // including the accent fill for the current value: a
                        // floor can only ever exclude a value the picker was
                        // opened with (see clampMonthToEarliest), and dim grey
                        // on an accent circle is unreadable as well as
                        // misleading about what a tap would do.
                        isSelected && !isPending && !outOfRange && styles.dayCircleSelected,
                        isSelected && !isPending && !outOfRange && todayDay && styles.dayCircleTodayScheduled,
                        !isSelected && !isPending && todayDay && styles.dayCircleToday,
                        !isPending && isSuggested && styles.dayCircleSuggested,
                        isPending && styles.dayCirclePending,
                        isPending && { transform: [{ scale: popAnim }] },
                      ]}>
                        {isPending ? (
                          <Ionicons name="checkmark-sharp" size={DAY_CIRCLE * 0.5} color={colors.onAccent} />
                        ) : (
                          <Text maxFontSizeMultiplier={textScale.badge} style={[
                            styles.dayText,
                            (!inMonth || isPast) && styles.dayTextOtherMonth,
                            isSelected && !outOfRange && styles.dayTextSelected,
                            !isSelected && todayDay && styles.dayTextToday,
                            isSuggested && styles.dayTextSuggested,
                            // Last, so it wins over every treatment above.
                            outOfRange && styles.dayTextOutOfRange,
                          ]}>
                            {format(day, 'd')}
                          </Text>
                        )}
                      </Animated.View>
                      {isSelected && !isPending && !outOfRange && (
                        <View
                          style={[
                            styles.scheduledBadge,
                            { borderColor: bandRow === Math.floor(idx / 7) ? colors.bgTertiary : colors.bgSecondary },
                          ]}
                        >
                          <Ionicons name="checkmark-sharp" size={9} color={colors.onAccent} />
                        </View>
                      )}
                      {/* Reserved on every cell, marked or not, so the dashes
                          can't nudge their own circle out of line. */}
                      <View style={styles.weightSlot}>
                        {away && (
                          // Two segments with a gap: a run of them reads across
                          // the row as the stretch of days it is. Grey, since a
                          // coloured dot here would read as an event marker.
                          <View style={styles.weightAway}>
                            <View style={styles.weightAwayDash} />
                            <View style={styles.weightAwayDash} />
                          </View>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Footer: Save is the primary button and takes the width; Clear is the quieter one beside it. */}
          <View style={styles.sectionGap} />
          <View style={styles.footerRow}>
            {onClear && (
              <HoverTouchable style={styles.clearBtn} onPress={() => { Keyboard.dismiss(); onClear(); }} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
                <Text style={styles.clearLabel}>Clear</Text>
              </HoverTouchable>
            )}
            <HoverTouchable style={styles.saveBtn} onPress={handleSave} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
              <Text style={styles.saveLabel}>{BUTTON_LABEL.save}</Text>
            </HoverTouchable>
          </View>
          </ScrollView>
        </Animated.View>
      </View>
    </SheetModal>
  );
}

function QuickButton({
  styles, colors, icon, iconColor, label, pending, popAnim, onPress,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  label: string;
  pending: boolean;
  popAnim: Animated.Value;
  onPress: () => void;
}) {
  return (
    <HoverTouchable
      style={styles.quickButton}
      onPress={onPress}
      activeOpacity={interaction.activeOpacity}
    >
      <Animated.View style={[styles.quickButtonInner, pending && { transform: [{ scale: popAnim }] }]}>
        <Ionicons
          name={pending ? 'checkmark-circle' : icon}
          size={15}
          color={pending ? colors.accent : iconColor}
        />
        <Text style={[styles.quickButtonLabel, pending && styles.quickButtonLabelActive]} numberOfLines={1}>
          {label}
        </Text>
      </Animated.View>
    </HoverTouchable>
  );
}

const makeStyles = (colors: Colors, windowWidth: number, windowHeight: number) => {
  // Read per render: a Mac window or an iPad in Split View is resized after launch.
  const cardWidth = pickerCardWidthFor(windowWidth);
  const cellSize = Math.floor((cardWidth - CAL_PADDING * 2) / 7);
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  // The dim is its own layer rather than the container's background so it can
  // fade in with the card.
  dim: {
    backgroundColor: colors.backdrop,
  },
  card: {
    width: cardWidth,
    maxHeight: pickerCardMaxHeightFor(windowHeight),
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  // Everything under the header, so a short window scrolls it and leaves Cancel and Save where they are.
  body: { flexShrink: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  headerTitle: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
  // Right-aligned inside its own min width so the title stays centered when
  // "Save" is wider than "Cancel".
  headerSaveText: {
    minWidth: 28,
    textAlign: 'right',
  },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: spacing.xs + 2,
  },
  nlSection: {
    marginHorizontal: spacing.md,
  },
  nlInput: {
    color: colors.text,
    fontSize: font.md,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
  },
  timeSection: {
    marginHorizontal: spacing.md,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 2,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  segmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  segmentPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.bgQuaternary,
  },
  segmentLabel: {
    color: colors.text,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  quickSection: {
    marginHorizontal: spacing.md,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 2,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  projectShortcutBlock: { marginTop: spacing.sm, gap: spacing.xs },
  projectShortcutLabel: { color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.medium },
  projectShortcutRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  projectShortcut: {
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xsm,
    borderRadius: radius.full,
    backgroundColor: colors.bgQuaternary,
  },
  projectShortcutText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  quickButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.bgQuaternary,
  },
  quickButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  quickButtonLabel: {
    color: colors.text,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  quickButtonLabelActive: {
    color: colors.accent,
    fontWeight: fontWeight.semibold,
  },
  suggestButton: {
    backgroundColor: colors.purple + '22',
  },
  afterVacationRow: {
    marginTop: spacing.sm,
    paddingVertical: 9,
    borderRadius: radius.sm,
    backgroundColor: colors.bgQuaternary,
    alignItems: 'center',
  },
  afterVacationInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
  },
  afterVacationLabel: {
    color: colors.text,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  suggestBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xxs,
  },
  suggestBannerText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: font.xs,
    lineHeight: 16,
  },
  sectionGap: {
    height: spacing.sm,
  },
  calSection: {
    paddingHorizontal: CAL_PADDING,
    paddingBottom: spacing.xs,
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  navBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  dayHeaders: {
    flexDirection: 'row',
  },
  dayHeaderCell: {
    width: cellSize,
    alignItems: 'center',
    paddingVertical: spacing.xxs,
  },
  dayHeaderText: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    height: ROW_HEIGHT * 6,
  },
  dayCell: {
    width: cellSize,
    height: ROW_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayStack: {
    alignItems: 'center',
  },
  dayCircle: {
    width: DAY_CIRCLE,
    height: DAY_CIRCLE,
    borderRadius: DAY_CIRCLE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weightSlot: {
    height: 3,
    marginTop: 1,
    justifyContent: 'center',
  },
  weightAway: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  weightAwayDash: {
    width: 5,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.textSecondary,
  },
  dayCircleSelected: {
    backgroundColor: colors.accentFill,
  },
  // Neutral rather than violet, so today never competes with the accent fill
  // on the scheduled day: two violet marks on one grid read as the same thing.
  dayCircleToday: {
    backgroundColor: colors.text,
  },
  // Today is also the scheduled day: the accent fill wins, ringed in the
  // neutral so it still reads as today.
  dayCircleTodayScheduled: {
    borderWidth: 2.5,
    borderColor: colors.text,
  },
  todayRowBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: ROW_HEIGHT,
    borderRadius: radius.md,
    backgroundColor: colors.bgTertiary,
  },
  scheduledBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentFill,
  },
  dayCircleSuggested: {
    borderWidth: 1.5,
    borderColor: colors.purple,
    backgroundColor: colors.purple + '22',
  },
  dayCirclePending: {
    backgroundColor: colors.accentFill,
  },
  dayText: {
    color: colors.text,
    fontSize: font.xs + 1,
    fontWeight: fontWeight.regular,
  },
  dayTextOtherMonth: {
    color: colors.textTertiary,
  },
  dayTextSelected: {
    color: colors.onAccent,
    fontWeight: fontWeight.semibold,
  },
  // Dimmer than dayTextOtherMonth's grey: an adjacent month's day is merely
  // out of context and still pickable, this one is refused. Dimness is the
  // signal here rather than decoration, which is the case CLAUDE.md's note on
  // textTertiary's contrast leaves it right for — but only so far. The digits
  // still have to be readable, because a calendar you can't read is one you
  // can't orient in ("where's the 24th"), so this stops at a little over half
  // rather than at the ~25% iOS greys a disabled cell out.
  dayTextOutOfRange: {
    color: colors.textTertiary,
    opacity: 0.55,
  },
  dayTextToday: {
    color: colors.bg,
    fontWeight: fontWeight.bold,
  },
  dayTextSuggested: {
    color: colors.purpleText,
    fontWeight: fontWeight.semibold,
  },
  footerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  saveBtn: {
    flex: 2,
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  saveLabel: {
    color: colors.onAccent,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
  // Quiet on purpose: Clear removes the date, so it must not out-shout Save.
  clearBtn: {
    flex: 1,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  clearLabel: {
    color: colors.redText,
    fontSize: font.md,
    fontWeight: fontWeight.medium,
  },
});
};
