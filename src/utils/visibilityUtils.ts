import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import type { Task, TimeOfDay, Category } from '../types';
import { getCurrentDayStart, getCurrentDayStartMs, getTaskDayStart, getDayStart, hhmmToDate, getNextDueDate, getLogicalDayKey, getCurrentLogicalDayKey, dayKeyToDate, formatTimeOfDay, getEffectiveTaskDate } from './dateUtils';
import { effectiveWindowEndTime, onLogicalDay } from './clockTime';
import type { ExpiredTaskGraceDays } from './expiredTaskGrace';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { isAwayPauseInForce, tripSunLocationOn } from './awayDates';
import { activeChainStep } from './chain';
import { blockerIdsOf, isBlocked, isNotNeeded, isWaitingOnPerson, waitIdsOf } from './blocking';
import { resolveBlocker } from './blockerRegistry';
import { resolvePerson } from './peopleRegistry';
import { proratedFrom, quotaRunSpan, quotaWeekSpan } from './quotaSchedule';
import { isNegativeTask, isOffScheduleDay } from './negativeHabits';
import { isProjectPaused, projectPausedUntil } from './projectPause';
import { windowBounds, type SunLocation, type WindowFields } from './sunTimes';

/**
 * True while this task is waiting on another task that isn't done yet — the
 * fifth reason a task can be hidden, and the only one that isn't a clock.
 *
 * A blocked task is absent from Today, Later, Unscheduled and Inbox alike; the
 * Waiting screen is where it lives until its blocker is completed (or deleted,
 * or archived, any of which frees it — see canBlock).
 */
export function isTaskBlocked(task: Task): boolean {
  if (task.completed || task.archived) return false;
  return isBlocked(task, resolveBlocker) || isWaitingOnPerson(task, resolvePerson);
}

/**
 * Whether the task's project is paused today (Project.pausedUntil). Its tasks
 * are held off Today and Later until the pause's day arrives, repeating ones
 * included, which is the whole point of pausing rather than archiving.
 */
export function isInPausedProject(task: Pick<Task, 'projectId'>): boolean {
  if (!task.projectId) return false;
  return isProjectPaused(task.projectId, getCurrentLogicalDayKey());
}

/**
 * Whether the app is standing a task down for a stretch: vacation mode hiding
 * it, or its project paused. Every pass that acts on a task because a day went
 * by (a quota rollover, a penalty, a pace nudge, a streak) asks this, since a
 * task nobody can see mustn't be charged, closed out or nagged about. It used
 * to be `isHiddenForVacation` at each of those sites, and pause, added later,
 * reached none of them.
 */
export function isWithheld(task: Task): boolean {
  return isHiddenForVacation(task) || (!task.completed && isInPausedProject(task));
}

/**
 * True when the task is on a branch that wasn't taken: its `answerGate`
 * question got another answer, or everything it waits on is such a task (see
 * `isNotNeeded`). Off every list, the Waiting screen included, since nothing
 * is going to free it; the project's page is where it is still shown.
 */
export function isTaskNotNeeded(task: Task): boolean {
  if (task.completed || task.archived) return false;
  if (!task.answerGate && blockerIdsOf(task).length === 0) return false;
  return isNotNeeded(task, resolveBlocker);
}

/**
 * Whether a task isn't actionable yet — what the daily lists gate on: waiting
 * on something (a task, a person, a question), or not needed at all.
 */
export function isHeldBack(task: Task): boolean {
  return isTaskBlocked(task) || isTaskNotNeeded(task);
}

/**
 * A snapshot of everything getVisibleAt needs that is the same for every task
 * in one pass: the clock, the day-reset setting, when the current logical day
 * started, and the four time-of-day segment starts.
 *
 * Grouping the Later list re-derived all of it *per task* — several times per
 * task, in fact, since a task carrying both a defer date and a due date runs
 * the threshold helpers twice and each of those took its own settings read and
 * its own getCurrentDayStart. That was the bulk of what the pass cost. A
 * caller looping over many tasks takes one of these first and hands it down;
 * every helper here still reads the stores itself when it isn't given one, so
 * the single-task call sites are untouched.
 *
 * Fixing `now` for the pass is a correctness improvement as well as a cheaper
 * one: getVisibleAt falls back to the current instant for a task with no
 * future gate, so a pass that re-read the clock per task could order the same
 * pair of tasks differently depending on when each comparison happened (see
 * laterVisibleOrder, which is why that already computed visibleAt up front).
 */
export interface VisibleAtPass {
  now: Date;
  dayResetTime: string;
  todayStart: Date;
  segmentStarts: Record<TimeOfDay, string>;
}

export function beginVisibleAtPass(): VisibleAtPass {
  const { dayResetTime, morningStart, afternoonStart, eveningStart, nightStart } =
    useSettingsStore.getState();
  const now = new Date();
  return {
    now,
    dayResetTime,
    todayStart: getDayStart(now, dayResetTime),
    segmentStarts: {
      morning: morningStart,
      afternoon: afternoonStart,
      evening: eveningStart,
      night: nightStart,
    },
  };
}

// Anchored to the current *logical* day (getCurrentDayStart), not the literal
// wall-clock date — otherwise, during the early-morning grace window before
// dayResetTime, a segment threshold at or before the reset hour would appear
// to be "later today" (pointing at a clock time hours in the future) instead
// of already having passed for the logical day that's still in progress.
function segmentStartHHMM(timeOfDay: TimeOfDay, pass?: VisibleAtPass): string {
  if (pass) return pass.segmentStarts[timeOfDay];
  const { morningStart, afternoonStart, eveningStart, nightStart } = useSettingsStore.getState();
  return timeOfDay === 'morning' ? morningStart
    : timeOfDay === 'afternoon' ? afternoonStart
    : timeOfDay === 'evening' ? eveningStart
    : nightStart;
}

// The pass's todayStart is copied rather than used: setHours below mutates it,
// and it is shared with every other task in the pass.
//
// Every segment but morning is placed with onLogicalDay, so an evening or
// night start earlier than dayResetTime ("night from 01:00" under a 4 AM
// reset) lands in the small hours at the day's end rather than before the day
// began, which surfaced those tasks at the start of the day. Morning is the
// exception because it is the first segment: a morning start before the
// day's start means the morning has already begun, and rolling it would hide
// morning tasks until the day's last hours.
function getTimeOfDayThreshold(timeOfDay: TimeOfDay, pass?: VisibleAtPass): Date {
  const dayStart = pass ? pass.todayStart : getCurrentDayStart();
  const hhmm = segmentStartHHMM(timeOfDay, pass);
  if (timeOfDay !== 'morning') return onLogicalDay(dayStart, hhmm);
  const t = new Date(dayStart);
  const [h, m] = hhmm.split(':').map(Number);
  t.setHours(h, m, 0, 0);
  return t;
}

// True when the task's category is set to hide while vacation mode is on.
// Mirrors per-task `vacationPause`: the task is hidden everywhere (Today and Later).
function categoryHidesOnVacation(category: string | null): boolean {
  if (!category) return false;
  const cat = useCategoryStore.getState().getCategoryByName(category);
  return !!cat?.hideOnVacation;
}

function isCategoryHiddenOnVacation(category: string | null): boolean {
  if (!useSettingsStore.getState().vacationMode) return false;
  return categoryHidesOnVacation(category);
}

// True when a task is hidden *specifically* because vacation mode is on — either
// it's individually vacation-paused or it belongs to a category set to hide on
// vacation. These tasks are absent from both Today and Later; the screens can
// surface them behind a "show hidden" reveal.
export function isHiddenForVacation(task: Task): boolean {
  if (task.completed) return false;
  if (!useSettingsStore.getState().vacationMode) return false;
  if (task.vacationPause) return true;
  return isCategoryHiddenOnVacation(task.category);
}

// A clock time placed on one *logical* day's timeline — the day that starts at
// `dayStart` (a getCurrentDayStart()-shaped instant: a calendar date at
// dayResetTime) and runs the 24 hours from there.
//
// The wrap is the whole point. A clock time earlier than dayResetTime belongs
// to the small hours at the *end* of that logical day, not to the morning at
// its start, so it lands on the next calendar date. Comparing raw
// hours-and-minutes instead — which is what the category schedule used to do —
// makes every window slam shut at wall-clock midnight, because `now` wraps to
// 00:00 while the window's start stays at 18:00: with a 4 AM reset the user is
// still four hours from the day turning over, and an entire category's tasks
// drop off Today and re-advertise themselves as "Tomorrow". Same bug the
// per-task gates had before they were anchored (see getWindowThreshold), and
// the same fix.
//
// The function itself lives in the store-free clockTime module, so a module
// that can't reach the stores (templateSchedule) places a time the same way.
export { onLogicalDay } from './clockTime';

// The window's closing instant on the logical day that starts at `dayStart`.
//
// Once both ends are placed by onLogicalDay, "20:00–02:00" resolves the way it
// reads — the end lands six hours after the start rather than eighteen before
// it — so an evening category can legitimately run into the small hours. It
// used to be unrepresentable: an end whose raw minutes were below the start's
// made `nowMins >= start && nowMins < end` unsatisfiable, so a category set to
// close at or after midnight never appeared at all, on any day.
//
// An end that still isn't after the start (a window straddling dayResetTime
// itself, e.g. 02:00–06:00 under a 4 AM reset) has no closing time on this
// logical day, so it runs to the day's end instead — the same resolution
// effectiveWindowEnd gives a per-task window it can't place, and for the same
// reason: an inverted span would read as closed before it ever opened.
function categoryWindowEnd(dayStart: Date, cat: Category): Date {
  const start = onLogicalDay(dayStart, cat.scheduleStart!);
  const end = onLogicalDay(dayStart, cat.scheduleEnd!);
  if (end > start) return end;
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  return dayEnd;
}

function isCategoryScheduleActive(category: string | null): boolean {
  if (!category) return true;
  const cat = useCategoryStore.getState().getCategoryByName(category);
  if (!cat || !cat.scheduleDays || !cat.scheduleStart || !cat.scheduleEnd) return true;

  // The *logical* day's day-of-week, not the wall clock's — the schedule's
  // days name the user's days, and someone up at 1 AM on a 4 AM reset is still
  // in Thursday. Reading the wall clock dropped a Mon–Thu category at midnight.
  const dayStart = getCurrentDayStart();
  if (!cat.scheduleDays.includes(dayStart.getDay())) return false;

  const now = new Date();
  return now >= onLogicalDay(dayStart, cat.scheduleStart) && now < categoryWindowEnd(dayStart, cat);
}

/**
 * Whether `day` falls on one of a category's scheduled days, ignoring the
 * hour-of-day window `isCategoryScheduleActive` also checks — see #2201. The
 * quota day-close sweeps in useTaskStore (`rolloverQuotas`,
 * `sweepOvershootQuotas`, `sweepFinishedQuotaRuns`) close out a whole day
 * rather than a specific hour, so "was this a work day for this category" is
 * the question, not "is the window open right now." A category with no
 * schedule (or an unrecognised one) is unrestricted, same as
 * `isCategoryScheduleActive`.
 */
export function isCategoryScheduledDay(category: string | null, day: Date): boolean {
  if (!category) return true;
  const cat = useCategoryStore.getState().getCategoryByName(category);
  if (!cat || !cat.scheduleDays || !cat.scheduleStart || !cat.scheduleEnd) return true;
  return cat.scheduleDays.includes(day.getDay());
}

function getNextCategoryWindowStart(
  cat: Category,
  dayStart: Date = getCurrentDayStart(),
  now: Date = new Date(),
): Date | null {
  if (!cat.scheduleDays || !cat.scheduleStart || !cat.scheduleEnd) return null;

  // Walks logical days rather than calendar ones, so each candidate start is
  // placed by the same rule isCategoryScheduleActive opens the window with —
  // otherwise Later could name a moment at which the task still wouldn't show.
  // Starts at i = 0 because `dayStart`'s own window may not have opened yet
  // (before its start, or in the small hours ahead of a start that wraps past
  // midnight). `dayStart` is today's by default; getVisibleAt hands it the
  // task's own day instead, since a window before that day is no use to it.
  for (let i = 0; i <= 7; i++) {
    const candidateDay = new Date(dayStart);
    candidateDay.setDate(candidateDay.getDate() + i);
    if (!cat.scheduleDays.includes(candidateDay.getDay())) continue;
    const start = onLogicalDay(candidateDay, cat.scheduleStart);
    if (start > now) return start;
  }

  return null;
}

// Order-insensitive, because nothing guarantees two equal segment sets were
// written in the same order — the editors write single-element arrays, but
// parseTaskInput and the templates can produce several at once.
export function sameTimeSegments(a: TimeOfDay[], b: TimeOfDay[]): boolean {
  return a.length === b.length && a.every(s => b.includes(s));
}

function earliestSegmentThreshold(segments: TimeOfDay[], pass?: VisibleAtPass): Date | null {
  if (segments.length === 0) return null;
  return segments
    .map(s => getTimeOfDayThreshold(s, pass))
    .reduce((min, t) => (t < min ? t : min));
}

/** The instant a segment starts on the current logical day — the exported form of getTimeOfDayThreshold, for callers outside this file that need one segment's own threshold rather than a visibility comparison against it. */
export function timeSegmentThreshold(segment: TimeOfDay, pass?: VisibleAtPass): Date {
  return getTimeOfDayThreshold(segment, pass);
}

/**
 * Which of `segments` the clock is currently in — the latest one whose
 * threshold has already arrived today — or null if none has (including an
 * empty list). Every other reader of a time segment here asks "is this task
 * hidden or not" (earliestSegmentThreshold, streakWindowEnd); this instead
 * answers "which slot is this", for a generator that holds several check-ins
 * across one day (mood log) and needs to know which one is live right now
 * rather than merely whether the earliest has passed.
 */
export function currentTimeSegment(segments: readonly TimeOfDay[], pass?: VisibleAtPass): TimeOfDay | null {
  const now = pass ? pass.now : new Date();
  let current: TimeOfDay | null = null;
  let currentThreshold: Date | null = null;
  for (const s of segments) {
    const t = getTimeOfDayThreshold(s, pass);
    if (t <= now && (currentThreshold === null || t > currentThreshold)) {
      current = s;
      currentThreshold = t;
    }
  }
  return current;
}

// Anchored to the current *logical* day (getCurrentDayStart()), same as
// getTimeOfDayThreshold above and for the same reason: hhmmToDate()'s default
// base is the literal wall-clock date, so during the early-morning grace
// window before dayResetTime a windowStart/windowEnd time would compare
// against *today's* clock instant instead of the logical day (still
// "yesterday") that's actually in progress — hiding an already-active
// windowed task the instant the calendar flips, well before dayResetTime.
//
// Placed with onLogicalDay, so a time earlier than dayResetTime lands in the
// small hours at the end of the logical day. Set on the day start's own date,
// "before 1am" under a 4 AM reset closed at 01:00 *before* the day began, so
// the task read as expired (and sweepable) from the moment its day started.
function getWindowThreshold(hhmm: string, pass?: VisibleAtPass): Date {
  return onLogicalDay(pass ? pass.todayStart : getCurrentDayStart(), hhmm);
}

/**
 * A task's window as clock times on the logical day starting at `dayStart`
 * (today's by default), with a bound that follows the sun resolved for that
 * day. **Every reader of a window's times goes through this** rather than
 * `task.windowStart`/`windowEnd`, which for an anchored bound only hold the
 * time it resolved to when it was set (see Task.windowStartSun). A presence
 * check ("does it have a start at all") can still read the stored field, which
 * is never null while an anchor is set.
 */
export function windowBoundsFor(
  task: WindowFields,
  dayStart?: Date,
): { start: string | null; end: string | null } {
  if (!task.windowStartSun && !task.windowEndSun) {
    return { start: task.windowStart, end: task.windowEnd };
  }
  // Resolved here rather than as a default parameter: a default is evaluated
  // on every call, and most tasks have no sun anchor and never need the day.
  const day = dayStart ?? getCurrentDayStart();
  return windowBounds(task, day, sunLocationOn(day));
}

/**
 * Where sunrise and sunset are worked out for on the logical day starting at
 * `dayStart`: a trip's destination while a trip with one covers that day
 * (`tripSunLocationOn`), otherwise the saved home location, otherwise null.
 * Every reader resolving a sun anchor asks this rather than the setting, so a
 * walk "before dark" in Lisbon goes by Lisbon's sunset on those days and by
 * home's on the rest.
 */
export function sunLocationOn(dayStart: Date = getCurrentDayStart()): SunLocation | null {
  const { dayResetTime, sunLocation } = useSettingsStore.getState();
  return tripSunLocationOn(dayStart, dayResetTime) ?? sunLocation;
}

// Whether `deferUntil` still holds a task back right now. Every other
// recurrence steps in whole days, so the four call sites below all
// day-truncate deferUntil before comparing it — "6pm today" and "11pm today"
// read the same, both visible from the moment today's logical day starts. An
// 'hours' recurrence (medication due again N hours after the last dose) needs
// the exact instant deferUntil names instead: day-truncating "6pm today"
// collapses it to "today", which is already visible, defeating the entire
// point of a same-day gap.
function deferBlocksNow(task: Task, now: Date, dayResetTime: string): boolean {
  if (!task.deferUntil) return false;
  if (task.recurrenceType === 'hours') return new Date(task.deferUntil) > now;
  return getTaskDayStart(new Date(task.deferUntil), dayResetTime).getTime() > getCurrentDayStartMs();
}

// The moment deferUntil actually resolves at: the exact timestamp for an
// 'hours' recurrence, the day-start every other type already used. Only
// getVisibleAt and getBecameVisibleAt need the moment itself rather than a
// yes/no answer.
function deferMoment(task: Task, dayResetTime: string): Date {
  const raw = new Date(task.deferUntil!);
  return task.recurrenceType === 'hours' ? raw : getTaskDayStart(raw, dayResetTime);
}

// True once the task's own day (deferUntil / dueDate) has arrived — i.e. it's
// not sitting hidden behind a future date. Used to distinguish a genuinely
// expired time window from a window on a task that hasn't come up yet, and to
// gate early completion of recurring tasks shown ahead of time in Later.
export function hasDayArrived(task: Task): boolean {
  const { dayResetTime } = useSettingsStore.getState();
  const todayStartMs = getCurrentDayStartMs();
  if (deferBlocksNow(task, new Date(), dayResetTime)) return false;
  if (task.dueDate) {
    const taskDayStart = getTaskDayStart(new Date(task.dueDate), dayResetTime);
    if (taskDayStart.getTime() > todayStartMs) return false;
  }
  return true;
}

// The task's closing time, or null when its window doesn't close on the task's
// own day. Both window gates anchor to one logical day (see
// getWindowThreshold), so an end that isn't after the start on that day's
// timeline — "22:00–02:00" under a midnight reset, meaning a window that runs
// into the small hours — compares as *already past* from 02:00 onward: the
// task read as expired all day, including inside the hours the user picked,
// and never became visible once.
//
// Treated as open-ended instead, which is what "from 10pm" means in practice,
// so the task surfaces at windowStart and simply doesn't expire on its own.
// Same shape as the end <= start guard in getQuotaSpan, and for the same
// reason — a span that doesn't resolve on one day can't be divided by.
//
// The timeline starts at dayResetTime, which is what effectiveWindowEndTime
// needs it for: onLogicalDay rolls a start earlier than the reset onto the
// next date, so "03:00–05:00" under a 4 AM reset is the inverted one, and
// "22:00–02:00" is a window that closes. Compared as raw minutes the first
// kept its end and was expired, hidden and swept all day.
//
// `dayStart` says which day's window: today's by default, the task's own day
// for the two readers measuring a close that has already happened (a sun
// anchor resolves differently on each day).
export function effectiveWindowEnd(task: Task, dayStart?: Date): string | null {
  const { start, end } = windowBoundsFor(task, dayStart);
  return effectiveWindowEndTime(start, end, useSettingsStore.getState().dayResetTime);
}

// Order used only to find the boundary *after* the latest segment a task is
// placed in — every other reader in this file (earliestSegmentThreshold
// included) only ever cares about the earliest one, so this isn't a general
// ordering assumption.
const TIME_SEGMENT_ORDER: TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night'];

// The task's own day for streak-window purposes: dueDate, else deferUntil,
// else "today" — the same fallback windowClosedAt uses for a window-only
// task with no day of its own. Anchoring to the task's placement day rather
// than to "today" (as getWindowThreshold/getTimeOfDayThreshold do) matters
// specifically for a 'night'-segment window, whose close spills into the
// *next* calendar day: recomputed against "today" at evaluation time, that
// boundary is tautologically always still ahead of "now" (today can never
// have already become tomorrow), so it would never actually catch a late
// completion. Anchored to the occurrence's own day instead, "tomorrow" is a
// fixed calendar date rather than a moving target.
function streakWindowAnchor(task: Task): Date {
  // The effective day, not dueDate: a task due Monday and deferred to Thursday
  // has its window on Thursday, and measuring it from Monday called a
  // completion inside the window late.
  const { dayResetTime } = useSettingsStore.getState();
  const anchor = getEffectiveTaskDate(task, dayResetTime);
  if (!anchor) return getCurrentDayStart();
  return getTaskDayStart(new Date(anchor), dayResetTime);
}

// The instant a task's own intended window closes, for streakRequiresWindow
// (#1255) — deliberately not isTaskExpired's job (that's windowEnd only, and
// drives the Expired bucket). A task placed by an explicit windowStart/
// windowEnd uses effectiveWindowEnd, same as expiry. A task placed by
// timeSegments alone has no stored close time — its window reads as "this
// segment, until the next one starts" (a morning-only task's window ends at
// afternoonStart), which is what makes an 11pm completion of a morning habit
// late rather than merely "still today". A 'night'-only task's window runs
// to the *next* day's morning start, since there's no later segment to hand
// it off to. Returns null for a task with neither — nothing to be late
// against.
function streakWindowEnd(task: Task): Date | null {
  const dayStart = streakWindowAnchor(task);
  const explicitEnd = effectiveWindowEnd(task, dayStart);
  // onLogicalDay for getWindowThreshold's reason; the next segment is never
  // morning, so it rolls the same way getTimeOfDayThreshold's do.
  if (explicitEnd) return onLogicalDay(dayStart, explicitEnd);
  if (task.timeSegments.length === 0) return null;
  const lastIndex = Math.max(...task.timeSegments.map(s => TIME_SEGMENT_ORDER.indexOf(s)));
  const nextSegment = TIME_SEGMENT_ORDER[lastIndex + 1];
  if (nextSegment) return onLogicalDay(dayStart, segmentStartHHMM(nextSegment));
  return hhmmToDate(segmentStartHHMM('morning'), addDays(dayStart, 1));
}

// Whether completing the task at `at` lands inside its own intended window
// (see streakWindowEnd) — used to gate a streak's continuation when
// Task.streakRequiresWindow is on. A task with no window has nothing to be
// late against, so every completion counts as on-time; that's what makes the
// setting inert on such a task. `at` is when it was done, not the tap: a
// completion logged afterward with its real time is judged by that time.
export function isCompletionOnTime(task: Task, at: Date): boolean {
  const end = streakWindowEnd(task);
  if (!end) return true;
  return at < end;
}

// True while a task with a time window is currently inside that window
// (windowStart has passed, windowEnd hasn't) — used to surface the
// "time-limited, act now" indicator. Not for a task nobody can act on now:
// hidden by vacation or a paused project, or waiting on something, where the
// chip showed on its project page and the Waiting screen.
export function isTaskWindowActive(task: Task): boolean {
  if (task.completed || task.archived || !task.windowStart) return false;
  if (task.vacationPause && useSettingsStore.getState().vacationMode) return false;
  if (isCategoryHiddenOnVacation(task.category)) return false;
  if (isInPausedProject(task) || isHeldBack(task)) return false;
  if (!hasDayArrived(task)) return false;
  const now = new Date();
  if (now < getWindowThreshold(windowBoundsFor(task).start ?? task.windowStart)) return false;
  const end = effectiveWindowEnd(task);
  if (end && now >= getWindowThreshold(end)) return false;
  return true;
}

// True while the tasks a vacation pauses are actually paused — the mode the
// user set by hand, *or* a nominated trip whose span covers today with the
// pass that arms the mode not having run yet.
//
// That second half is only expiry's problem, and it is not solvable by
// reordering the passes. `sweepExpiredTasks` runs first and has to
// (#689: it must see vacationMode before checkVacationExpiry turns a finished
// vacation off), and `checkAwayVacation` has to run after checkVacationExpiry
// (one trip ending and another starting on the same day resolve in that
// order), so the arm is necessarily downstream of the sweep. The first launch
// after a departure therefore sweeps with the mode still off — and that is the
// launch carrying the biggest backlog of windows that closed while the app was
// shut, all of them on days the user had said they would be away for.
//
// So expiry asks the span rather than asking whether the arm has happened yet.
// Deliberately *only* expiry: nothing renders during the startup sequence, so
// visibility never observes the unarmed window, and a Today screen hiding rows
// for a vacation mode the Settings switch says is off would be a second, worse
// bug. This is about the one call with no way back.
function isVacationPauseInForce(): boolean {
  if (useSettingsStore.getState().vacationMode) return true;
  // The logical day's start, as checkAwayVacation asks it. Bare, the question
  // was asked of the calendar clock, which between midnight and the day start
  // is already the next day: on the morning a trip ends, the arm still held
  // and this said the pause was over, so a window that closed while the person
  // was away read as expired and could be swept.
  return isAwayPauseInForce(getCurrentDayStart());
}

// True once a task's time window has closed (windowEnd has passed on its own
// day) and it's still incomplete. Expired tasks are neither "visible" nor
// "deferred" — they move to their own Expired bucket and stay there until the
// user deals with them (delete, or skip/reschedule a recurring task).
export function isTaskExpired(task: Task): boolean {
  if (task.completed || task.archived) return false;
  const end = effectiveWindowEnd(task);
  if (!end) return false;
  // An avoid-task's end time says when its day counts as clean, never that it
  // lapsed: expiry deletes, and a standing commitment is not late for anything.
  if (isNegativeTask(task)) return false;
  const paused = isVacationPauseInForce();
  if (paused && task.vacationPause) return false;
  if (paused && categoryHidesOnVacation(task.category)) return false;
  // A paused project's task isn't late for anything: the pause is the person
  // saying "not until then", and the sweep behind this deletes what it flags.
  if (isInPausedProject(task)) return false;
  // A task waiting on another task, a person or an answer is not late for
  // anything: every list that gates on being actionable leaves it out, and it
  // sat in both Waiting and Expired, where the expired sweep could delete it
  // for a window that closed while it couldn't be done.
  if (isHeldBack(task)) return false;
  if (!isPlacedOnADay(task)) return false;
  if (!hasDayArrived(task)) return false;
  return new Date() >= getWindowThreshold(end);
}

// The instant a task's window actually closed, anchored to the task's own day
// rather than to "today" — unlike getWindowThreshold, which recomputes
// against the current day every time it's called (that's what makes an
// unfinished window task read as freshly expired again each day it's left
// incomplete). A grace period has to measure from the day it *first* expired,
// not from today's recurrence of the same clock time, or the cutoff would
// slide forward with `now` and never arrive.
//
// Falls back to getWindowThreshold's today-anchored reading when the task
// carries neither a dueDate nor a deferUntil — a window-only task with no day
// of its own (see isPlacedOnADay: windowStart alone still counts as
// "placed"). Such a task re-expires every day with no fixed day to measure a
// grace period from, so it only sweeps under Immediately, matching how the
// old boolean setting treated it.
//
// The end is resolved on that same day, not today: a bound that follows the
// sun closed at that day's sunset, which can be minutes away from today's.
function windowClosedAt(task: Task, end: string): Date {
  // The effective day: a deferred task's window closes on the day it was moved
  // to, so the grace clock starts there rather than on the stale dueDate.
  const { dayResetTime } = useSettingsStore.getState();
  const anchor = getEffectiveTaskDate(task, dayResetTime);
  if (!anchor) return getWindowThreshold(end);
  const dayStart = getTaskDayStart(new Date(anchor), dayResetTime);
  // onLogicalDay rather than hhmmToDate, for getWindowThreshold's reason.
  return onLogicalDay(dayStart, effectiveWindowEnd(task, dayStart) ?? end);
}

// True once an expired task is old enough for sweepExpiredTasks to actually
// delete it — isTaskExpired() plus a grace period on top, per the
// `autoRemoveExpiredTasks` setting (see src/utils/expiredTaskGrace.ts).
//
// Deliberately layered on top of isTaskExpired rather than duplicating its
// gates: this is the one call with no way back (sweepExpiredTasks deletes
// what it flags), so it inherits every placement and clock check that
// function already has — a task with no day to be late for still can't be
// swept just because a grace period elapsed on nothing.
//
// graceDays === null means the setting is off (Never) and nothing is ever
// swept; 0 means Immediately, matching the old boolean's "delete on close".
export function isTaskSweepable(
  task: Task,
  graceDays: ExpiredTaskGraceDays,
  now: Date = new Date()
): boolean {
  if (graceDays === null) return false;
  if (!isTaskExpired(task)) return false;
  if (graceDays === 0) return true;
  const end = effectiveWindowEnd(task);
  if (!end) return false;
  return now >= addDays(windowClosedAt(task, end), graceDays);
}

// True when the task has a day for its window to close on — the same two
// placement gates isTaskVisible applies before it looks at any clock.
// hasDayArrived() can't answer this: with no dueDate and no deferUntil it is
// vacuously true, so a task carrying nothing but a windowEnd used to read as
// expired from that clock time onward on *every* day, forever.
//
// windowEnd is deliberately not a date signal (see hasNoDateSignal) — an end
// time alone never puts a task on Today, it just sits in Unscheduled — so
// there is no day it can be late for, and letting it expire meant
// autoRemoveExpiredTasks deleting a someday task the user had merely given a
// "not after 5pm" to.
function isPlacedOnADay(task: Task): boolean {
  if (task.projectId) return task.dueDate !== null;
  return !hasNoDateSignal(task);
}

// ---- Quota tasks ---------------------------------------------------------
// A quota task is a habit logged several times a day (8 glasses of water)
// rather than done once. It is *hidden from Today while you're on pace* and
// surfaces only once you've fallen behind, so a day you keep up with produces
// no feed rows at all and a single tap (which logs one unit) usually re-hides
// it again. Reaching targetCount completes the task like any other, so the
// per-day reset is free: the next occurrence starts at progressCount 0.

//
// A target of 1 is an ordinary task everywhere except one place: the first
// week of a weekly target scaled down to the days that were left in it (see
// proratedFrom). That row is still counting toward a weekly target and has to
// pace, roll over and hand the full count on like one.
export function isQuotaTask(task: Task): boolean {
  if (task.targetCount === null) return false;
  return task.targetCount > 1 || (task.targetCount === 1 && proratedFrom(task) !== null);
}

/**
 * True for a quota task that keeps counting past its target and closes out
 * when the day (or the run) ends, rather than completing on the unit that
 * meets the target.
 *
 * Two ways in and one behaviour, so every caller asks one question rather than
 * growing a second condition beside an `allowOvershoot` check and drifting
 * from the others. The kinds are an explicit `allowOvershoot`, and an interval
 * quota, whose target is span ÷ interval rather than an achievement — nobody
 * sets out to take exactly 24 eye breaks, so there is nothing there to finish.
 */
export function quotaRidesOutTheDay(task: Task): boolean {
  return task.allowOvershoot || task.quotaIntervalMinutes !== null;
}

// The span the pace ramps across: the task's own time window when it has one,
// otherwise the global active hours, and today's hand-started time in place of
// either when there is one. Anchored to the current *logical* day, for the
// reason getWindowThreshold documents.
//
// The arithmetic lives in the store-free quotaSchedule module rather than
// here, because the pace ramp is only one of its three readers — the day-close
// sweep and the nudge scheduler need the identical span, and a span computed
// twice is a row on Today that disagrees with the notification that sent you
// to it.
function getQuotaSpan(task: Task): { start: Date; end: Date } {
  const { activeHoursStart, activeHoursEnd, weekStartsOn } = useSettingsStore.getState();
  // The one branch the whole weekly-target feature needs on this side. Every
  // reader below — the pace ramp, the hide-while-ahead, the units-to-pace
  // number, the next-due instant — is written against the span rather than
  // against the day, so widening the span to a week is all it takes for them to
  // mean "this week" instead of "today". See Task.quotaPeriod.
  if (task.quotaPeriod === 'week') {
    return quotaWeekSpan({
      quotaStartedAt: task.quotaStartedAt,
      dayStart: getCurrentDayStart(),
      weekStartsOn,
    });
  }
  const dayStart = getCurrentDayStart();
  const window = windowBoundsFor(task, dayStart);
  return quotaRunSpan({
    windowStart: window.start,
    windowEnd: window.end,
    quotaStartedAt: task.quotaStartedAt,
    activeHoursStart,
    activeHoursEnd,
    dayStart,
  });
}

// How many units you'd expect to have logged by now. Ceil rather than floor so
// the first unit is owed the moment the span opens ("start the day with one")
// instead of only after a target-th of it has passed; the last is owed as the
// span closes. Outside the span it's all or nothing.
export function quotaExpectedByNow(task: Task): number {
  if (!isQuotaTask(task)) return 0;
  const target = task.targetCount!;
  const { start, end } = getQuotaSpan(task);
  const now = new Date();
  if (now <= start) return 0;
  // end <= start can only mean a zero-length or negative window slipped
  // through quotaRunSpan (which resolves an overnight span into the next
  // calendar day) — a dividing-by-zero guard, not a real schedule.
  if (now >= end || end <= start) return target;
  return Math.min(target, Math.ceil((target * (+now - +start)) / (+end - +start)));
}

// Whether being on pace takes this target off Today. A rotation is a weekly
// target whose units have names, so it follows the weekly rule and the same
// `quotaAlwaysVisible` opt-out as any other target. A weekly target may leave
// for a later *day* when it is ahead, but not for a later time today: its next
// unit falling due this afternoon is not worth a row tucked into Later today,
// so it stays up. Anything else follows its own opt-out.
export function quotaHidesWhenOnPace(task: Task): boolean {
  if (task.quotaAlwaysVisible) return false;
  // Replaced, not added to: this task steps aside for the rest of the day it was
  // logged on (quotaRestsForToday) and is otherwise up, so being ahead of pace
  // must not also hold it off until the next unit falls due, days away.
  if (quotaRestsAfterLog(task)) return false;
  if (task.quotaPeriod === 'week' && isQuotaTask(task)) {
    return getTaskDayStart(quotaNextDueAt(task)).getTime() !== getCurrentDayStart().getTime();
  }
  return true;
}

// Whether this is a weekly target set to step aside for the rest of the day once
// a log puts it on pace (Task.quotaRestAfterLog).
function quotaRestsAfterLog(task: Task): boolean {
  return !!task.quotaRestAfterLog && task.quotaPeriod === 'week' && isQuotaTask(task);
}

// True while a quotaRestAfterLog target is out of the way: a unit was logged
// today and the count is at or above pace. Behind pace it stays up, and the
// next day start clears it by the stamp no longer matching.
export function quotaRestsForToday(task: Task): boolean {
  if (task.quotaAlwaysVisible || !quotaRestsAfterLog(task)) return false;
  if (task.quotaLoggedDayKey !== getCurrentLogicalDayKey()) return false;
  return isQuotaOnPace(task);
}

export function isQuotaOnPace(task: Task): boolean {
  // An allowOvershoot task that has reached its target is never "on pace" —
  // quotaExpectedByNow caps at targetCount, so without this it would read as
  // permanently on pace the instant it hit target and vanish from Today for
  // the rest of the day, exactly the behavior overshoot mode exists to avoid.
  // A day-rollover sweep completes it later with whatever progressCount it
  // reached; see sweepOvershootQuotas in useTaskStore.ts.
  //
  // Only a daily one. A weekly target at or past its count follows the normal
  // rule (on pace, so it leaves Today unless "Stay visible" is on) and still
  // takes logs; the week-end sweep closes it.
  if (quotaRidesOutTheDay(task) && task.quotaPeriod === 'day' && isQuotaTask(task) && task.progressCount >= task.targetCount!) {
    return false;
  }
  return task.progressCount >= quotaExpectedByNow(task);
}

// How many units it would take to be back on pace right now — i.e. how many
// logs stand between this task and dropping off Today until the next one falls
// due. 0 once it's on pace. This is the number the focus session shows, because
// "how many more before this goes quiet" is a different question from "how many
// before it's finished for the day" (target - progressCount) and the two only
// coincide at the end of the span.
//
// Capped at the target for the same reason quotaExpectedByNow caps: an
// allowOvershoot task past its target is deliberately not on pace, and there is
// no number of units that would put it back.
export function quotaUnitsToPace(task: Task): number {
  if (!isQuotaTask(task)) return 0;
  const owed = Math.min(task.targetCount!, quotaExpectedByNow(task));
  return Math.max(0, owed - task.progressCount);
}

// The moment quotaExpectedByNow ticks up to progressCount + 1 — i.e. when the
// next unit comes due. Places an on-pace quota task in Later's running order.
export function quotaNextDueAt(task: Task): Date {
  const { start, end } = getQuotaSpan(task);
  if (end <= start) return start;
  return new Date(+start + ((+end - +start) * task.progressCount) / task.targetCount!);
}

// When the next unit falls due, as the words after "next": "at 14:30" when
// that is later today, the weekday ("Thu") when it is another day. A weekly
// target's next unit is usually days away, and a bare clock time on one reads
// as *today* at that time, the one thing it isn't. Carries its own preposition
// because the two formats want different ones ("next at 14:30", "next Thu").
export function formatQuotaNextDue(next: Date): string {
  const sameDay = getTaskDayStart(next).getTime() === getCurrentDayStart().getTime();
  return sameDay ? `at ${formatTimeOfDay(next)}` : format(next, 'EEE');
}

// The same words for a target that is sitting in Later because it's on pace,
// or null for anything else. What a row outside the task list (Search, quick
// search) shows in place of a date: the task's day is today, which says
// nothing about when it comes back.
export function quotaNextDueLabel(task: Task): string | null {
  return isOnPaceQuota(task) ? formatQuotaNextDue(quotaNextDueAt(task)) : null;
}

// True when logging one more unit would take this task off Today: it's showing
// now, and one unit further along puts it back on pace. Sits here rather than
// in the row because it's the pace boundary — the row plays a send-off before
// the store catches up (see TaskItem), and getting this wrong means either a
// row that blinks away or one that fades and then stays.
//
// The unit that *meets* the target is not this: that one completes the task,
// which has its own animation.
export function quotaLeavesTodayAfterLog(task: Task): boolean {
  if (!isQuotaTask(task)) return false;
  if (task.progressCount + 1 >= task.targetCount!) return false;
  return (
    isTaskVisible(task) &&
    !isTaskVisible({ ...task, progressCount: task.progressCount + 1, quotaLoggedDayKey: getCurrentLogicalDayKey() })
  );
}

// True when the only thing keeping a daily target off Today is that you're
// keeping up with it: every other gate — its own day, its window, its
// category's schedule — says it's due right now. Drives Today's "on pace"
// reveal, which is where a unit gets logged at a time nothing asked for it
// (four glasses at once, and the fourth was never owed).
export function isOnPaceQuota(task: Task): boolean {
  if (!isQuotaTask(task) || task.completed || task.archived) return false;
  // Being on pace never keeps this off Today when the task has opted out of
  // the hide, so it's never "the only thing" keeping it away.
  if (!quotaHidesWhenOnPace(task)) return false;
  if (!isQuotaOnPace(task)) return false;
  // Asked as though it weren't a target at all: nothing else in isTaskVisible
  // reads targetCount, so dropping it lifts the pace gate specifically and
  // leaves every other one standing.
  return isTaskVisible({ ...task, targetCount: null });
}

// True for a quota occurrence closed out without reaching its target — the
// record rolloverQuotas leaves behind for a day you fell short. Derived from
// the count, so a partial day needs no column of its own.
export function isQuotaPartial(task: Task): boolean {
  return task.completed && isQuotaTask(task) && task.progressCount < task.targetCount!;
}

// The daily-target meter's level as a 0–1 fraction of the target. Every surface
// that draws a meter fills to this — the live one on a task row, and the ones
// painted at rest in the Logbook, in Search and in the quick-search palette —
// so a partial target reads the same wherever it's met.
export function quotaFraction(task: Task): number {
  return task.targetCount ? Math.min(1, task.progressCount / task.targetCount) : 0;
}

// Where "expected by now" sits on the same 0–1 scale quotaFraction uses for the
// live fill, so a row can draw both as marks on one gauge — the gap between
// them is how far behind pace the task is, without reading any number at all.
export function quotaPaceFraction(task: Task): number {
  return task.targetCount ? quotaExpectedByNow(task) / task.targetCount : 0;
}

// Re-exported so this file stays the one place to look for "what does this
// row's state mean" — the definitions live in the leaf module missed.ts
// because the pure, node-tested utils can't import this one. See missed.ts.
export { isMissed, isRealCompletion } from './missed';

// Every isTaskVisible gate except the vacation ones. Exported so the "hidden
// on vacation" reveal (vacationHiddenTasks) can ask "would this be on Today at
// all, if not for vacation mode" — re-checking vacationPause/category here
// would be circular, since those are the very reason a task lands in that
// section, but everything else still has to hold or the reveal would include
// tasks that wouldn't be on Today anyway (deferred to next month, filed in a
// project with no date, blocked, ...).
export function isVisibleApartFromVacation(task: Task): boolean {
  if (task.completed) return false;
  if (task.archived) return false;

  // A negative habit is a standing commitment, not a piece of work waiting for
  // its moment, so none of the gates below apply to it: it sits on Today all
  // day, in its clean state, on every day it covers (one day without a repeat,
  // see oneDayEndPatch). That is the feature rather than an
  // exemption from it — the row *is* the reminder, and one that disappeared
  // while you were doing well would be missing at exactly the moment it earns
  // its place. Archiving is how you stop tracking one, and vacation mode (the
  // caller's own check, above this) or pausing its project is how you pause it.
  //
  // The one gate it does honor is a defer, because rescheduling is an answer
  // the person gives on purpose ("not this week"). Ignoring it made the row's
  // Reschedule save a date and change nothing: the habit stayed on Today, and
  // the date it was pushed to was never read.
  if (isInPausedProject(task)) return false;
  if (isNegativeTask(task)) {
    const { dayResetTime } = useSettingsStore.getState();
    // A weekly or monthly habit is owed on its own days only: off them it is
    // in Later, dated to its next occurrence, like any other repeating task.
    const dueDay = task.dueDate ? getTaskDayStart(new Date(task.dueDate), dayResetTime) : null;
    if (isOffScheduleDay(task, dueDay, getCurrentDayStart())) return false;
    return !deferBlocksNow(task, new Date(), dayResetTime);
  }

  // Ahead of the time gates deliberately: being blocked isn't a "not yet" that
  // a clock resolves, so it shouldn't rank below one.
  if (isHeldBack(task)) return false;

  const now = new Date();
  const { dayResetTime } = useSettingsStore.getState();

  if (deferBlocksNow(task, now, dayResetTime)) return false;

  if (task.timeSegments.length > 0) {
    const threshold = earliestSegmentThreshold(task.timeSegments)!;
    if (now < threshold) return false;
  }

  if (task.windowStart && now < getWindowThreshold(windowBoundsFor(task).start ?? task.windowStart)) return false;

  if (isTaskExpired(task)) return false;

  // Project tasks default to living in their project, not the daily lists —
  // they only surface on Today once given an explicit due date.
  if (task.projectId && !task.dueDate) return false;

  // A non-project task with no date/time signal at all has nowhere to be
  // "due" today — it lives in the Inbox (untriaged) or Unscheduled (triaged
  // but undated) view instead, not on Today.
  if (!task.projectId && hasNoDateSignal(task)) return false;

  if (task.dueDate) {
    const taskDayStart = getTaskDayStart(new Date(task.dueDate), dayResetTime);
    if (taskDayStart.getTime() > getCurrentDayStartMs()) return false;
  }

  // Last of the gates, so a quota task still loses to its own date/defer/window
  // checks first: being on pace only hides a task that would otherwise be due
  // right now. quotaAlwaysVisible opts a task out of this specific hide —
  // logging still paces normally (see isQuotaOnPace, isOnPaceQuota), it just
  // never disappears for being ahead of it.
  if (isQuotaTask(task) && isQuotaOnPace(task) && quotaHidesWhenOnPace(task)) return false;

  // The weekly target that rests for the day it was logged on instead.
  if (quotaRestsForToday(task)) return false;

  if (!isCategoryScheduleActive(task.category)) return false;

  return true;
}

export function isTaskVisible(task: Task): boolean {
  if (task.vacationPause && useSettingsStore.getState().vacationMode) return false;
  if (isCategoryHiddenOnVacation(task.category)) return false;
  return isVisibleApartFromVacation(task);
}

// Whether a task's pin is lit right now. A pinEachOccurrence task is spawned
// pinned, so the stored flag says what the person wants; the pin only counts
// once the occurrence is visible on Today. Until then the row shows an unlit
// pin and the Pinned block leaves it out. Manual pins ignore the clock, as
// they always have.
export function isPinnedOnToday(task: Task): boolean {
  return task.pinned && (!task.pinEachOccurrence || isTaskVisible(task));
}

// True for a recurring task that's showing up in Later ahead of its own day
// (deferred to, or due on, a future day). Completing these early skips the
// point of the schedule — the next occurrence gets generated before this one
// was actually due — so callers use this to block completion until the day
// arrives.
export function isRecurrenceNotYetDue(task: Task): boolean {
  return task.recurrenceType !== 'none' && !task.completed && !hasDayArrived(task);
}

// True for a meal-plan task (written by writeMealSlotTasks in mealSlotTasks.ts)
// whose own day has come. It's the meal-plan equivalent of the "day hasn't
// arrived yet" half of isRecurrenceNotYetDue, generalized to the one other
// task kind the missed button — and the "mark missed instead of deleting"
// escape hatch — now cover. A meal-plan task never carries a recurrenceType
// (its day-to-day repetition comes from the generator writing a fresh row
// per day, not from the recurrence engine), so it needs its own check rather
// than reusing isRecurrenceNotYetDue, which is gated on recurrenceType.
// Unlike a recurring task, one not yet due isn't "missable in a different
// way" — it has no schedule to roll forward on, so it's simply not missable
// yet.
export function isMissableMealPlanTask(task: Task): boolean {
  return task.generatedKind === 'mealSlot' && !task.completed && hasDayArrived(task);
}

// True for a not-yet-completed recurring task that still has a next
// occurrence ahead of it. Used to decide whether deleting this task is
// ambiguous (could mean "skip this one" vs. "end the series") — a task whose
// series has already ended (getNextDueDate returns null), or one sitting as
// a completed log entry, has only one sensible delete outcome.
export function isLiveRecurring(task: Task): boolean {
  if (task.recurrenceType === 'none' || task.completed) return false;
  const { dayResetTime } = useSettingsStore.getState();
  return getNextDueDate(task, dayResetTime) !== null;
}

export function isTaskDeferred(task: Task): boolean {
  if (task.completed) return false;
  if (task.archived) return false;
  if (task.vacationPause && useSettingsStore.getState().vacationMode) return false;
  if (isCategoryHiddenOnVacation(task.category)) return false;
  if (isTaskExpired(task)) return false;
  // Same shape as the two below, and the reason it matters: Later is sorted and
  // sectioned end to end by getVisibleAt(), and a blocked task has no moment to
  // give it. Without this it would take getVisibleAt's `now` fallback and pin
  // itself to the top of the list under a meaningless header. A step waiting on
  // the one above it has no moment either.
  if (isHeldBack(task)) return false;
  // Paused with its project, like vacation above: off Later as well as Today,
  // and back on the day the pause ends.
  if (isInPausedProject(task)) return false;
  // Undated project tasks aren't visible, but they don't belong in Later
  // either — they have no date to be deferred to, so they just live in their
  // project until one is assigned.
  if (task.projectId && !task.dueDate) return false;
  // Same reasoning for Inbox/Unscheduled tasks: no date signal means nothing
  // to defer to, so they stay out of Later too.
  if (!task.projectId && hasNoDateSignal(task)) return false;
  return !isTaskVisible(task);
}

// True when a task is a "loose" item with no organizing metadata — the kind
// that lands in the Inbox for triage (e.g. voice-added or quickly jotted tasks).
// It's a pure computed view: as soon as a task gains a category, tag, date,
// time window, recurrence, reminder or priority it leaves the Inbox on its own,
// so there's no stored flag to keep in sync. Deliberately NOT disqualifying:
// notes, effort, estimatedMinutes, pinned, vacationPause, pendingImport —
// those don't file a task anywhere. Inbox tasks don't appear on Today (see
// isTaskVisible) — the Inbox is where they wait until triaged (dated, filed
// under a project, or otherwise organized).
//
// pendingImport earns its place on that exempt list: it holds the dueDate,
// recurrence and reminderTime an Apple Reminders import parsed out but hasn't
// applied. Every one of those fields disqualifies a task the moment it's
// written to the row — which is precisely why the import parks them beside it
// instead of on it. A voice capture the user hasn't reviewed must not file
// itself onto Today or Later; counting the suggestion here would undo that.
export function isInboxTask(task: Task): boolean {
  return (
    !task.parentId &&
    !task.completed &&
    !task.archived &&
    // A blocked task isn't untriaged — it's been given the most specific
    // instruction there is ("after that one"), it just has no date to show for
    // it. It waits on the Waiting screen, not here.
    !isHeldBack(task) &&
    // A negative habit carries no date signal and would otherwise land in every
    // dateless lens at once. It's already on Today (see
    // isVisibleApartFromVacation), and Today and Inbox are disjoint by design.
    !isNegativeTask(task) &&
    task.projectId == null &&
    task.category == null &&
    task.tags.length === 0 &&
    task.dueDate == null &&
    task.deadline == null &&
    task.deferUntil == null &&
    task.timeSegments.length === 0 &&
    task.windowStart == null &&
    task.windowEnd == null &&
    task.recurrenceType === 'none' &&
    task.reminderTime == null &&
    task.priority === 0
  );
}

// True when a task carries none of the signals that gate its day-to-day
// visibility (dueDate, deferUntil) — the fields isTaskVisible/isTaskDeferred
// check to decide whether a task is "scheduled" at all. isInboxTask is a
// subset of this: a bare inbox task has no date signal AND no other organizing
// metadata either.
//
// **A time of day (`timeSegments`) and a time window (`windowStart`, like
// `windowEnd`) are deliberately not signals.** Each says when in a day a task
// shows, not which day, so a task with only one had no day and sat on Today
// every day by accident. Clearing that time then dropped it to Unscheduled
// with nothing saying why. A task is placed by a date; its time refines that
// date. It follows that a task with no date cannot expire either: there is no
// day for its window to have closed on.
export function hasNoDateSignal(task: Task): boolean {
  return task.dueDate == null && task.deferUntil == null;
}

// True when a task is a "someday" item: organized (category, tags, priority,
// etc. — otherwise it'd be an Inbox task) but with no date/time signal to
// place it on a particular day, and not filed under a project (a project's
// own screen is that task's home instead). Drives the Unscheduled view.
export function isUnscheduledTask(task: Task): boolean {
  return (
    !task.parentId &&
    !task.completed &&
    !task.archived &&
    // Unscheduled means "could be done any time"; blocked means "can't be done
    // yet". Same absence of a date, opposite availability.
    !isHeldBack(task) &&
    // Same reason as isInboxTask's exclusion: a negative habit has no date
    // because it applies to every day, not because it's waiting to be given one.
    !isNegativeTask(task) &&
    task.projectId == null &&
    hasNoDateSignal(task) &&
    !isInboxTask(task)
  );
}

// True when a task is held back only by another task — the Waiting screen's
// selector. Deliberately not gated on hasNoDateSignal: a blocked task may well
// carry a due date (blocking overrides it), and it belongs here either way.
export function isWaitingTask(task: Task): boolean {
  return !task.parentId && !task.completed && !task.archived && isTaskBlocked(task);
}

// True when a task is hidden solely because it isn't due yet today: a
// time-of-day segment that hasn't started, or a daily target you're keeping up
// with. Excludes tasks deferred to a future day or due on a future day.
export function isUpcomingToday(task: Task): boolean {
  // A target on pace is upcoming in exactly the same sense — nothing is owed
  // *yet*, and it comes back later today when the next unit falls due
  // (quotaNextDueAt). It has no time segment of its own, so it lands in the
  // headerless bucket of Later Today rather than under Morning/Afternoon: the
  // pace ramp reaches across the whole day, so no one segment is where it
  // belongs. isOnPaceQuota has already run every gate below.
  //
  // Only while the next unit falls due on *this* logical day, though. A weekly
  // target's next unit is usually days away ("next Thu"), and listing it under
  // Later Today contradicted the row's own label; it belongs in Later, which
  // sorts it by quotaNextDueAt.
  if (isOnPaceQuota(task)) {
    return getTaskDayStart(quotaNextDueAt(task)).getTime() === getCurrentDayStart().getTime();
  }
  if (task.completed || task.archived || task.timeSegments.length === 0) return false;
  if (task.vacationPause && useSettingsStore.getState().vacationMode) return false;
  if (isCategoryHiddenOnVacation(task.category)) return false;
  // The gates that aren't a clock, as isVisibleApartFromVacation runs them: a
  // task one of these hides is not coming back at its segment, so listing it
  // under Later Today showed a paused project's task, or one waiting on
  // another, all morning and then dropped it when the evening came.
  if (isInPausedProject(task) || isNegativeTask(task) || isHeldBack(task)) return false;
  if (task.projectId && !task.dueDate) return false;
  if (isTaskExpired(task)) return false;

  const now = new Date();
  const { dayResetTime } = useSettingsStore.getState();
  const todayStart = getCurrentDayStart();

  if (task.deferUntil) {
    const deferDayStart = getTaskDayStart(new Date(task.deferUntil), dayResetTime);
    if (deferDayStart > todayStart) return false;
  }

  if (task.dueDate) {
    const taskDayStart = getTaskDayStart(new Date(task.dueDate), dayResetTime);
    if (taskDayStart > todayStart) return false;
  }

  const threshold = earliestSegmentThreshold(task.timeSegments)!;
  if (now >= threshold) return false;
  // Its category has to be open once that time comes, or it stays hidden then too.
  const cat = task.category ? useCategoryStore.getState().getCategoryByName(task.category) : undefined;
  if (!cat?.scheduleDays || !cat.scheduleStart || !cat.scheduleEnd) return true;
  return cat.scheduleDays.includes(todayStart.getDay()) && threshold < categoryWindowEnd(todayStart, cat);
}

export function getVisibleAt(task: Task, pass: VisibleAtPass = beginVisibleAtPass()): Date {
  const { now, dayResetTime, todayStart } = pass;
  const candidates: Date[] = [];

  // Both timeSegments and windowStart refine a day to a specific clock time;
  // a task normally uses one or the other, so timeSegments takes precedence
  // when both happen to be set.
  //
  // Placed on `base`'s day by the same rules isTaskVisible opens the gates
  // with (getTimeOfDayThreshold, with its morning exception, and
  // getWindowThreshold's onLogicalDay), not by copying the clock time onto
  // base's own date: a window start earlier than dayResetTime belongs to the
  // small hours at the *end* of that day, and copied it named an instant a
  // whole day before the task could show, which Later sorted under the wrong
  // day and a visibility-tracking reminder fired a day early for.
  const applyTimeThreshold = (base: Date): Date => {
    if (task.timeSegments.length > 0) {
      return earliestSegmentThreshold(task.timeSegments, { ...pass, todayStart: base })!;
    }
    if (task.windowStart) return onLogicalDay(base, windowBoundsFor(task, base).start ?? task.windowStart);
    return base;
  };

  if (task.deferUntil) {
    const moment = deferMoment(task, dayResetTime);
    // An 'hours' deferral is already the exact moment — no day-vs-time-of-day
    // refinement to apply, and the compare base is "now" rather than the
    // start of today, for the same reason deferBlocksNow uses "now".
    if (task.recurrenceType === 'hours') {
      if (moment > now) candidates.push(moment);
    } else if (moment > todayStart) {
      candidates.push(applyTimeThreshold(moment));
    }
  }

  if (task.timeSegments.length > 0 && candidates.length === 0) {
    const threshold = earliestSegmentThreshold(task.timeSegments, pass)!;
    if (threshold > now) candidates.push(threshold);
  } else if (task.windowStart && candidates.length === 0) {
    const threshold = getWindowThreshold(windowBoundsFor(task, todayStart).start ?? task.windowStart, pass);
    if (threshold > now) candidates.push(threshold);
  }

  if (task.dueDate) {
    const taskStart = getTaskDayStart(new Date(task.dueDate), dayResetTime);
    if (taskStart > todayStart) {
      const candidate = applyTimeThreshold(taskStart);
      if (candidates.length === 0 || candidate > candidates[candidates.length - 1]) {
        candidates.push(candidate);
      }
    }
  }

  if (task.category) {
    const cat = useCategoryStore.getState().getCategoryByName(task.category);
    if (cat) {
      // Walked from the task's own day, not from today: the candidates
      // combine as the latest, so a task due Saturday under a Mon–Fri
      // category used to come out as Saturday's day start (its due date)
      // against Friday's window (the next one from now), and Later filed it
      // under a day it could not appear on. The first instant it can show is
      // the first scheduled day on or after its own, at that day's start.
      const latestSoFar = candidates.reduce((latest, d) => (d > latest ? d : latest), todayStart);
      const nextWindow = getNextCategoryWindowStart(cat, getDayStart(latestSoFar, dayResetTime), now);
      if (nextWindow && nextWindow > now) candidates.push(nextWindow);
    }
  }

  // A paused project's task comes back no earlier than the day the pause
  // lifts, which is what a gate armed ahead of time has to wait for.
  if (task.projectId) {
    const until = projectPausedUntil(task.projectId, getLogicalDayKey(now, dayResetTime));
    if (until) candidates.push(getTaskDayStart(dayKeyToDate(until), dayResetTime));
  }

  // An on-pace quota task comes back when its next unit falls due rather than
  // at any day boundary — that's what orders it against everything else in Later.
  if (quotaRestsForToday(task)) {
    // Back at the start of the next logical day, not when the next unit falls
    // due: that is what lets a target running ahead of pace return tomorrow.
    candidates.push(addDays(todayStart, 1));
  } else if (isQuotaTask(task) && isQuotaOnPace(task) && !quotaRestsAfterLog(task)) {
    const nextUnit = quotaNextDueAt(task);
    if (nextUnit > now) candidates.push(nextUnit);
  }

  // A copy, not the pass's own `now`: that instant is shared with every other
  // task in the pass, and handing the same mutable Date out repeatedly is a
  // trap for any caller that adjusts what it gets back.
  if (candidates.length === 0) return new Date(now);
  return candidates.reduce((latest, d) => (d > latest ? d : latest));
}

// When the hold on this task came off, or null if nothing was ever holding it
// — the non-clock half of getBecameVisibleAt below.
//
// isHeldBack is the one reason a task is hidden that no day turnover resolves,
// so it was also the one visibility transition with nothing to mark it: a task
// waiting on another sat out of every list until the blocker was completed and
// then simply appeared, wherever its category and sort order happened to put
// it. The hold is derived rather than stored (see Task.blockedById), which is
// deliberate and stays that way — so the release moment is read back off
// whatever *did* get written: the blocker's own completion.
//
// Two releases have no timestamp to read and so mark nothing, which is the
// honest answer rather than a gap to paper over:
//
// - A blocker task or a person that was *deleted* leaves no row at all, by
//   design (canBlock and canWaitOn both read a missing row as "can't hold this
//   back", which is what saves every delete path a cascade). Archiving does
//   leave one, hence archivedAt on both.
// - Clearing blockedById or waitingOnPersonId is an edit to this task, so
//   updateTask's own seenAt stamping already covers the transition.
function getReleasedFromHoldAt(task: Task): Date | null {
  const candidates: Date[] = [];

  // Every blocker it waited on, and the question its answer gate waited on:
  // waiting for all of them, it was let go by whichever finished last, which
  // the latest-stamp reduce below picks out.
  for (const blockerId of waitIdsOf(task)) {
    const blocker = resolveBlocker(blockerId);
    const stamp = blocker?.completed
      ? blocker.completedAt
      : blocker?.archived
        ? blocker.archivedAt
        : null;
    if (stamp) candidates.push(new Date(stamp));
  }

  // A person is never completed, so filing them away is the only release of
  // this kind that writes anything down.
  if (task.waitingOnPersonId) {
    const person = resolvePerson(task.waitingOnPersonId);
    if (person?.archived && person.archivedAt) candidates.push(new Date(person.archivedAt));
  }

  if (candidates.length === 0) return null;
  return candidates.reduce((latest, d) => (d > latest ? d : latest));
}

// The most recent moment a visibility gate let this task through: the three
// "day turnover" gates (deferUntil, dueDate, a time-of-day segment), or a hold
// coming off (see getReleasedFromHoldAt). windowStart and vacationPause are
// deliberately not here — they already have their own indicators — so a task
// with none of the above returns null (never "new").
function getBecameVisibleAt(task: Task): Date | null {
  const { dayResetTime } = useSettingsStore.getState();
  const now = new Date();
  const todayStart = getCurrentDayStart();
  const candidates: Date[] = [];

  if (task.deferUntil) {
    const moment = deferMoment(task, dayResetTime);
    const compareBase = task.recurrenceType === 'hours' ? now : todayStart;
    if (moment <= compareBase) candidates.push(moment);
  }

  if (task.dueDate) {
    const dueDayStart = getTaskDayStart(new Date(task.dueDate), dayResetTime);
    if (dueDayStart <= todayStart) candidates.push(dueDayStart);
  }

  if (task.timeSegments.length > 0) {
    const threshold = earliestSegmentThreshold(task.timeSegments)!;
    if (threshold <= now) candidates.push(threshold);
  }

  const releasedAt = getReleasedFromHoldAt(task);
  // Guarded against a clock that ran ahead of this one (a restored backup, a
  // synced row), for the same reason the three gates above only count once
  // they've passed: a moment in the future isn't one the user can have missed.
  if (releasedAt && releasedAt <= now) candidates.push(releasedAt);

  if (candidates.length === 0) return null;
  return candidates.reduce((latest, d) => (d > latest ? d : latest));
}

// The active step's title while mid a multi-step chain, else null. A
// single-item chain reads no differently from a plain task anywhere else in
// the UI (no badge, same behavior), so this only kicks in once there's more
// than one step to distinguish.
export function activeChainStepTitle(task: Task): string | null {
  return activeChainStep(task)?.title ?? null;
}

// What the user should see as "the title" for a task — the active chain
// step's title mid-chain, otherwise the task's own title. Every surface that
// names a task (row, Logbook, Search, notification, widget, VoiceOver label)
// should route through this rather than reading task.title directly, so a
// chain step's identity survives everywhere it's shown, not just the
// collapsed Today row.
export function displayTitleFor(task: Task): string {
  return activeChainStepTitle(task) ?? task.title;
}

// True when the task's category has opted out of being flagged "new" — no
// row dot, no entry in the "new tasks" banner. Mirrors isCategoryHiddenOnVacation.
function isCategoryExcludedFromNewTasksBanner(category: string | null): boolean {
  if (!category) return false;
  const cat = useCategoryStore.getState().getCategoryByName(category);
  return !!cat?.excludeFromNewTasksBanner;
}

// The three sub-views a task can be flagged "new" in, which is every list a
// task can arrive in *ready to be done*.
//
// Today alone until getReleasedFromHoldAt gave a released task a moment to be
// new at, and Today alone was enough while every reason a task appeared was a
// clock: a day gate passing always lands it on Today, by definition. A hold
// coming off doesn't — an undated task waiting on another one turns up in
// Unscheduled or Inbox instead, which is the ordinary shape for "waiting on"
// (a task you can't start yet often has no date *because* it can't be started
// yet), and it would have been the half of the release nothing marked.
//
// Later is deliberately not here. A released task with a future date has not
// arrived anywhere the user can act on it; it has joined a queue for a day
// that hasn't come, and every one of Later's own rows got there the same way.
function isTaskListed(task: Task): boolean {
  return isTaskVisible(task) || isUnscheduledTask(task) || isInboxTask(task);
}

// True for a listed task that hasn't been interacted with since it most
// recently crossed a visibility gate — drives the "new" dot.
export function isTaskNew(task: Task): boolean {
  if (!isTaskListed(task)) return false;
  if (isCategoryExcludedFromNewTasksBanner(task.category)) return false;
  const becameVisibleAt = getBecameVisibleAt(task);
  if (!becameVisibleAt) return false;
  const seenAt = new Date(task.seenAt ?? task.createdAt);
  return becameVisibleAt > seenAt;
}

// True when a task counts toward its group's "N/M done today" tally — either
// still visible/due (not yet done), or completed earlier today. A child
// completed on some other day (e.g. a one-off task finished last week) stops
// counting once today no longer matches, so the tally reflects today's
// routine instead of accumulating forever. Deliberately doesn't require
// recurrence: a plain one-off grouped task still counts on the day it's done.
export function isRelevantToGroupToday(task: Task): boolean {
  return relevantToGroupOn(task, groupDay());
}

interface GroupDay { start: number; startIso: string }

function groupDay(): GroupDay {
  const start = getCurrentDayStart();
  return { start: +start, startIso: start.toISOString() };
}

// The day is handed in so a roster works it out once rather than once per row.
// A stack of daily habits is mostly finished rows, and nothing finished before
// today started can belong to today, so those are ruled out on the stamp's own
// text (as `completedOnDay` does) without parsing a date for each.
function relevantToGroupOn(task: Task, day: GroupDay): boolean {
  if (!task.completed) return isTaskVisible(task);
  const at = task.completedAt;
  if (!at) return false;
  const canonical = at.length === 24 && at.charCodeAt(23) === 90;
  if (canonical ? at < day.startIso : Date.parse(at) < day.start) return false;
  return +getDayStart(new Date(at)) === day.start;
}

// A stack's real membership, and the only thing any surface should count.
//
// A recurring task isn't one row: completing it leaves the completed row
// behind and inserts a fresh one (see completeTask), and *both* keep the same
// groupId forever — so the raw child list grows by one row per completion for
// the life of the stack. A stack of 8 nightly habits reads as 22 children
// after two weeks and 1000 after a year, none of which the user thinks of as
// being in the stack. The roster collapses that back to one entry per task
// *series*: whichever occurrence represents that series right now.
//
// In:
//   - anything relevant to today (due/visible now, or completed today), so
//     the tally still reads 8/8 after the evening's completions have each
//     spawned tomorrow's replacement;
//   - a live occurrence with no successor yet, even when it isn't due for
//     days — iron every other day is still a member of Supplements on the
//     days it isn't due, it just isn't due.
// Out:
//   - old completions (the tombstones — this is the unbounded growth);
//   - archived children;
//   - an occurrence already superseded by a later one, which now speaks for
//     the series;
//   - a future occurrence whose own predecessor is already in the roster,
//     which would otherwise count one series twice on the day it's completed
//     (tonight's finished row plus tomorrow's fresh one).
// A dated series is several real rows standing for one commitment (see
// Task.seriesId), so a stack holding "walk the dog" on the 10th and the 15th
// would otherwise read as two members. Collapses each series to the row that
// speaks for it right now — whichever is relevant to today if any is, else
// the earliest one still to come — keeping it in the position its first row
// held so the roster's order doesn't jump around.
function collapseSeries(tasks: Task[]): Task[] {
  const slotOf = new Map<string, number>();
  const out: (Task | null)[] = [];

  for (const task of tasks) {
    if (!task.seriesId) {
      out.push(task);
      continue;
    }
    const slot = slotOf.get(task.seriesId);
    if (slot === undefined) {
      slotOf.set(task.seriesId, out.length);
      out.push(task);
      continue;
    }
    const held = out[slot]!;
    const heldToday = isRelevantToGroupToday(held);
    const taskToday = isRelevantToGroupToday(task);
    if (taskToday && !heldToday) {
      out[slot] = task;
    } else if (taskToday === heldToday && (task.dueDate ?? '') < (held.dueDate ?? '')) {
      out[slot] = task;
    }
  }

  return out.filter((t): t is Task => t !== null);
}

export function groupRoster(children: Task[]): Task[] {
  const day = groupDay();
  const superseded = new Set<string>();
  const byId = new Map<string, Task>();
  for (const child of children) {
    byId.set(child.id, child);
    if (child.previousOccurrenceId) superseded.add(child.previousOccurrenceId);
  }
  const collapsed = children.filter(child => {
    const prev = child.previousOccurrenceId ? byId.get(child.previousOccurrenceId) : undefined;
    // A successor whose own predecessor is already relevant today is a
    // duplicate of it (tonight's finished row plus tomorrow's fresh one) and
    // loses to the predecessor — *unless* it's a chain step, where a 'date'
    // step can legitimately place the next step on the same day as the one
    // that spawned it (see completeTask). Checking this ahead of the child's
    // own isRelevantToGroupToday is what makes the drop stick: a plain
    // recurring successor otherwise reads as "relevant today" too whenever a
    // stored dueDate lands on today's side of the day boundary — normally
    // only true for a genuinely same-day catch-up, but also true, spuriously,
    // for a `dueDate` computed under one timezone and re-read under another
    // after the device travels — and without this check both rows survive.
    if (prev && relevantToGroupOn(prev, day) && !child.chainEnabled) return false;
    if (relevantToGroupOn(child, day)) return true;
    if (child.completed || child.archived) return false;
    if (superseded.has(child.id)) return false;
    return true;
  });
  return collapseSeries(collapsed);
}

// True when a "user dismissed this" stamp belongs to the current logical day.
// Self-expiring by construction: the stamp is compared against today rather
// than just checked for existence, so whatever it hides comes back on its own
// at the day rollover and nothing has to remember to clear it. Callers pair it
// with a live condition so the thing re-surfaces early if the circumstances
// that justified hiding it stop holding.
export function isDismissedToday(stamp: string | null): boolean {
  if (!stamp) return false;
  return +getDayStart(new Date(stamp)) === +getCurrentDayStart();
}

// A stack has no hidden-for-today state of its own to ask about: it renders
// exactly while it has a live row to show, and drops off Today in the same
// commit its last one does (see visibleGroupItems in TodayScreen). There used
// to be a dismissal stamp here — TaskGroup.completedAt, set by tapping a
// fully-done stack's tile — which left the stack sitting on Today saying "all
// 6 done for today" until the user cleared it by hand. It was one extra tap
// per stack per day to acknowledge something the finished rows had already
// said, so both the stamp and the tap are gone.
