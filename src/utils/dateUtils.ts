import { addDays } from 'date-fns/addDays';
import { countsUnits } from './streakUnits';
import { addHours } from 'date-fns/addHours';
import { addWeeks } from 'date-fns/addWeeks';
import { addMonths } from 'date-fns/addMonths';
import { addYears } from 'date-fns/addYears';
import { subDays } from 'date-fns/subDays';
import { format } from 'date-fns/format';
import { isSameDay } from 'date-fns/isSameDay';
import { isSameWeek } from 'date-fns/isSameWeek';
import { startOfDay } from 'date-fns/startOfDay';
import { startOfMonth } from 'date-fns/startOfMonth';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { differenceInCalendarMonths } from 'date-fns/differenceInCalendarMonths';
import { differenceInCalendarYears } from 'date-fns/differenceInCalendarYears';
import { setDate } from 'date-fns/setDate';
import { setMonth } from 'date-fns/setMonth';
import { lastDayOfMonth } from 'date-fns/lastDayOfMonth';
import type { Task } from '../types';
import { quotaWeekStart } from './quotaSchedule';
import { taskById } from './taskRows';
import { hhmmToDate, formatHHMM as formatClockTime, clockTimeToken, logicalDayStart, taskDayStart, onLogicalDay } from './clockTime';
import { useSettingsStore, type WeekStart } from '../store/useSettingsStore';
import { hasAnyHolidays, holidayOn } from './holidays';

/**
 * Returns the start of the logical "day" for a given datetime.
 * If dayResetTime is "02:00" and it's 1:30 AM, we're still in the previous logical day.
 */
export function getDayStart(date: Date = new Date(), dayResetTime?: string): Date {
  // The math itself lives in the store-free clockTime module, so the modules
  // that can't reach the store share this one rather than forking it; all this
  // wrapper adds is the setting.
  return logicalDayStart(date, dayResetTime ?? useSettingsStore.getState().dayResetTime);
}

// The visibility gates call getCurrentDayStart() several times per task, and a
// list selector runs them over every open task, so one pass asked for the same
// day start thousands of times. The answer is a pure function of the clock
// reading and the reset time, so a reading taken in the same millisecond under
// the same reset time is the same answer: nothing here can go stale, the cache
// only turns a pass into a few computations (one per millisecond it spans).
let dayStartMemo: { now: number; reset: string; startMs: number } | null = null;

/**
 * `getCurrentDayStart().getTime()` without the Date. The gates that only
 * compare a task's day against today's (the common case, several times per task
 * in every list selector) have no use for an object they would throw away, and
 * allocating one per call was a large share of a selector pass. A caller that
 * needs to read or change the Date still calls getCurrentDayStart.
 */
export function getCurrentDayStartMs(): number {
  const now = Date.now();
  const reset = useSettingsStore.getState().dayResetTime;
  if (dayStartMemo && dayStartMemo.now === now && dayStartMemo.reset === reset) {
    return dayStartMemo.startMs;
  }
  const startMs = getDayStart(new Date(now), reset).getTime();
  dayStartMemo = { now, reset, startMs };
  return startMs;
}

export function getCurrentDayStart(): Date {
  // A fresh Date each time: callers are free to mutate what they are handed.
  return new Date(getCurrentDayStartMs());
}

// The key of the current logical day, memoised the way getCurrentDayStart is:
// the answer is a pure function of the clock reading and the reset time, so a
// reading taken in the same millisecond under the same reset time can't be
// stale. Per-task gates (isInPausedProject) ask for it once per project task,
// twice over on the Later lens, and each ask built a Date, a day start and a
// string.
let dayKeyMemo: { now: number; reset: string; key: string } | null = null;

export function getCurrentLogicalDayKey(): string {
  const now = Date.now();
  const reset = useSettingsStore.getState().dayResetTime;
  if (dayKeyMemo && dayKeyMemo.now === now && dayKeyMemo.reset === reset) return dayKeyMemo.key;
  const key = getLogicalDayKey(new Date(now), reset);
  dayKeyMemo = { now, reset, key };
  return key;
}

/**
 * The logical day (as a `YYYY-MM-DD` key) a real timestamp belongs to —
 * e.g. a task completed at 1am with a 4am dayResetTime keys under
 * yesterday's date, matching every other day-boundary computation in the
 * app. Unlike `getTaskDayStart`, this is for an actual moment (a
 * `completedAt`), not a stored anchor like `dueDate` — `getDayStart`'s
 * early-morning rollback is exactly what a real timestamp wants.
 */
export function getLogicalDayKey(date: Date, dayResetTime?: string): string {
  return dayKeyOf(getDayStart(date, dayResetTime));
}

/** The key of the logical day after the one `date` falls in (`getLogicalDayKey`'s next day). */
export function getLogicalTomorrowKey(date: Date, dayResetTime?: string): string {
  return dayKeyOf(addDays(getDayStart(date, dayResetTime), 1));
}

/**
 * A date's calendar day as a `YYYY-MM-DD` string, in local time.
 *
 * Two jobs, which is why it's here rather than local to a component. It's the
 * identity of a day for comparison — CalendarPicker and WhenPicker each held
 * their own copy of this, and the three calendars have already had to be
 * de-duplicated once (that's what weekdayHeaders exists for). And it's the
 * *stored* form of a meal plan entry's date: a slot is a calendar day rather
 * than a moment, so it deliberately carries no time and no dayResetTime.
 *
 * Zero-padded, so the keys sort lexically — which is what lets a range read be
 * a plain `date >= ? AND date <= ?`.
 */
export function dayKeyOf(date: Date): string {
  // Built from the date's own fields rather than through date-fns `format`,
  // which re-reads its pattern on every call and was about thirty times
  // slower. That mattered because this sits under `getLogicalDayKey`, which
  // screens call once per completion there has ever been. The answer is the
  // same; `format` still handles what this doesn't (a year outside four
  // digits, and an invalid date, which it refuses with a RangeError).
  const y = date.getFullYear();
  if (!(y >= 1000 && y <= 9999)) return format(date, 'yyyy-MM-dd');
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return `${y}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
}

/**
 * The inverse of dayKeyOf: a stored `YYYY-MM-DD` key back into a local-midnight
 * Date, for the handful of callers that need to format it (a weekday name, a
 * calendar-day comparison). `new Date('2026-08-09')` parses as UTC midnight and
 * reads as the previous day in any zone behind UTC — appending the local-time
 * marker is what keeps it a *local* midnight instead.
 */
export function dayKeyToDate(key: string): Date {
  return new Date(`${key}T00:00:00`);
}

/**
 * A `Task.deadline` as the instant every reader expects: a bare `YYYY-MM-DD`
 * becomes local noon on that day, anything else is returned as it came.
 *
 * Every deadline reader parses the field with `new Date`, which reads a bare
 * day key as UTC midnight, the evening before anywhere west of UTC, so a use-up
 * task showed "1d overdue" on its own last day. `newTaskFromDraft` and
 * `mergeTaskUpdate` both pass the field through here, so a writer can't make
 * that mistake.
 */
export function deadlineInstant(deadline: string | null): string | null {
  if (deadline === null || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return deadline;
  const d = dayKeyToDate(deadline);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

/**
 * The logical-day-start instant for a *stored* date like a task's dueDate or
 * deferUntil — the calendar day the value represents, at the dayResetTime
 * clock time. Unlike getDayStart(), this never rolls the result back a day:
 * getDayStart()'s rollback exists to handle "now" landing in the early-morning
 * grace window before today's reset has happened yet. A stored date's own
 * clock-time carries no such meaning — it's whatever anchor hour the picker
 * used (noon, midnight, the reset hour at generation time) — so treating an
 * early clock-time as "still the previous logical day" would silently pull a
 * task scheduled for tomorrow into today whenever that anchor happens to
 * precede the current dayResetTime.
 */
export function getTaskDayStart(date: Date, dayResetTime?: string): Date {
  // The math itself lives in the store-free clockTime module, same as
  // getDayStart's does, so postpone.ts can share it rather than fork it.
  return taskDayStart(date, dayResetTime ?? useSettingsStore.getState().dayResetTime);
}

// The "HH:MM" clock helpers live in the store-free clockTime module; re-exported
// here because most callers reach for them alongside the rest of the date math.
export { hhmmToDate, dateToHHMM } from './clockTime';

/**
 * Formats an "HH:MM" clock time, honouring the 12/24-hour setting.
 *
 * Wraps the store-free version in clockTime the same way getDayStart wraps
 * dayResetTime: the preference is an optional argument, and falls back to the
 * store when the caller doesn't care. This is the one the app imports —
 * clockTime's is for modules that must not touch the store.
 */
export function formatHHMM(hhmm: string, use24Hour?: boolean): string {
  return formatClockTime(hhmm, use24Hour ?? useSettingsStore.getState().use24HourTime);
}

/**
 * Formats a Date's clock time, honouring the 12/24-hour setting — the Date
 * counterpart to formatHHMM, for reminders and Logbook timestamps.
 */
export function formatTimeOfDay(date: Date, use24Hour?: boolean): string {
  return format(date, clockTimeToken(use24Hour ?? useSettingsStore.getState().use24HourTime));
}

/**
 * The clock time an `'hours'`-recurring task's next occurrence unlocks at.
 * That recurrence type never gets a `dueDate` (see taskCompletion.ts's
 * `nextDeferUntil`) — `deferUntil` *is* the precise instant the next
 * occurrence lands, not just a floor hiding an already-dated row — so
 * whichever row wants to say "when does this come back" has nothing else to
 * read. Null once that instant has passed (the task is just due, same as
 * everything else) or for any other recurrence type, so every caller can use
 * it as a plain presence check.
 */
export function hoursUnlockLabel(
  task: Pick<Task, 'recurrenceType' | 'deferUntil'>,
  use24Hour?: boolean,
): string | null {
  if (task.recurrenceType !== 'hours' || !task.deferUntil) return null;
  const at = new Date(task.deferUntil);
  return at > new Date() ? formatTimeOfDay(at, use24Hour) : null;
}

/**
 * The configured first day of the week, for date-fns' `weekStartsOn`.
 *
 * Everything that slices a week has to agree on this or the same completion
 * lands in different weeks on different screens — which is exactly what used
 * to happen, with the calendar grid on Sunday and Stats' "this week" on
 * Monday. One reader, so there's one answer.
 */
export function getWeekStart(): WeekStart {
  return useSettingsStore.getState().weekStartsOn;
}

/**
 * The calendar date of the current logical day — i.e. the date a task needs
 * to fall on to be visible right now. Normally today's date, but in the
 * early-morning window before dayResetTime it's still yesterday's date.
 */
export function getLogicalToday(dayResetTime?: string): Date {
  return startOfDay(getDayStart(new Date(), dayResetTime));
}

export function getLogicalTomorrow(dayResetTime?: string): Date {
  return addDays(getLogicalToday(dayResetTime), 1);
}

/**
 * True during the early-morning window (after midnight, before
 * dayResetTime) — when "today" by the wall clock is still part of
 * yesterday's logical day, so "Today"/"Tomorrow" need clarifying with
 * actual dates.
 */
/**
 * The current instant, pinned to the logical day's calendar date — for
 * feeding into parseNaturalDate/parseTaskInput so "tomorrow" typed in the
 * early-morning window before dayResetTime resolves relative to the logical
 * day (still "yesterday") rather than the wall-clock calendar day. Preserves
 * the actual clock time so relative durations ("in 30 min") stay accurate.
 */
export function getLogicalNow(dayResetTime?: string): Date {
  const now = new Date();
  return isBeforeDayReset(dayResetTime) ? subDays(now, 1) : now;
}

export function isBeforeDayReset(dayResetTime?: string): boolean {
  return getLogicalToday(dayResetTime).getTime() !== startOfDay(new Date()).getTime();
}

/**
 * The date a task's row should *read* as, which isn't always its dueDate. A
 * task pushed to a later day keeps its dueDate and gains a later deferUntil
 * (see deferTask/deferGroup — deferring deliberately leaves dueDate alone so a
 * recurring task's schedule grid doesn't rotate). It surfaces on the deferred
 * day, so showing the dueDate would date a move the user *chose* to two days
 * ago. Falls back to whichever of the two is set.
 */
export function getEffectiveTaskDate(
  task: Pick<Task, 'dueDate' | 'deferUntil'>,
  dayResetTime?: string,
): string | null {
  if (task.deferUntil && task.dueDate) {
    const deferStart = getTaskDayStart(new Date(task.deferUntil), dayResetTime);
    const dueStart = getTaskDayStart(new Date(task.dueDate), dayResetTime);
    return deferStart > dueStart ? task.deferUntil : task.dueDate;
  }
  return task.deferUntil ?? task.dueDate;
}

/**
 * The moment an occurrence closed after its day is stamped with: noon on the
 * day the task reads as being on. Null for a task with no date.
 *
 * Not the raw `dueDate`, for two reasons. A pushed task keeps the `dueDate` it
 * was pushed from, and a date stored at midnight reads as the day before under
 * a later `dayResetTime` once it is treated as a moment (`getDayStart`).
 */
export function occurrenceMoment(
  task: Pick<Task, 'dueDate' | 'deferUntil'>,
  dayResetTime?: string,
): string | null {
  const iso = getEffectiveTaskDate(task, dayResetTime);
  return iso ? atNoonOfDay(new Date(iso), dayResetTime).toISOString() : null;
}

/** formatScheduledDate applied to getEffectiveTaskDate — the label for a task's own date. */
export function formatTaskDate(
  task: Pick<Task, 'dueDate' | 'deferUntil'>,
  dayResetTime?: string,
): string | null {
  const iso = getEffectiveTaskDate(task, dayResetTime);
  return iso ? formatScheduledDate(iso, dayResetTime) : null;
}

/**
 * A date that decides *when a task shows up* — `dueDate`/`deferUntil`, and the
 * other dates of a series. Nothing here can be missed: the day arrives, the
 * task becomes available, and it stays available until it's done. So a past
 * one reads as elapsed ("2d ago"), never as late.
 *
 * **"Overdue" belongs to `Task.deadline` and nothing else** — that's the
 * separate, optional field for a date there's an actual cost to blowing past,
 * and it has its own formatter (formatDeadlineDate) and its own flag badge on
 * the row. Labelling a do-date "2d overdue" tells someone they're behind on a
 * task that was only ever scheduled, and hands the word to the field where it
 * means nothing, leaving the field where it means something with no way to
 * sound more serious.
 *
 * It keeps the day count on purpose: "sitting here two days" is exactly what a
 * task row is trying to say.
 */
export function formatScheduledDate(iso: string, dayResetTime?: string): string {
  const d = new Date(iso);
  const today = getDayStart(new Date(), dayResetTime);
  if (isSameDay(d, today)) return 'Today';
  if (isSameDay(d, addDays(today, 1))) return 'Tomorrow';
  const diff = differenceInCalendarDays(d, today);
  if (diff === -1) return 'Yesterday';
  if (diff < 0) return `${Math.abs(diff)}d ago`;
  if (isSameWeek(d, today, { weekStartsOn: getWeekStart() })) return format(d, 'EEEE');
  return format(d, d.getFullYear() === today.getFullYear() ? 'MMM d' : 'MMM d, yyyy');
}

/**
 * A day's heading in a list of what has happened: its name, and its date to go beside it.
 *
 * `formatGroupHeader` is the Later list's and reads forwards ("Tomorrow"), so this is
 * its mirror rather than a reuse. Every day keeps its own date however far back it is,
 * since a month's heading would hide which day each thing happened on.
 */
export function pastDayHeading(
  dayKey: string,
  now: Date = new Date(),
  dayResetTime?: string,
): { title: string; date: string; isToday: boolean } {
  const day = dayKeyToDate(dayKey);
  const today = getDayStart(now, dayResetTime);
  const daysAgo = differenceInCalendarDays(today, day);
  return {
    title: daysAgo <= 0 ? 'Today' : daysAgo === 1 ? 'Yesterday' : format(day, 'EEEE'),
    date: format(day, day.getFullYear() === today.getFullYear() ? 'MMM d' : 'MMM d, yyyy'),
    isToday: daysAgo <= 0,
  };
}

/**
 * A date that can actually be missed — `Task.deadline` and `Project.deadline`,
 * which is why they share a name. This is the only formatter that says
 * "overdue", and it is never correct on a `dueDate`; use formatScheduledDate
 * there.
 */
export function formatDeadlineDate(iso: string, dayResetTime?: string): string {
  const d = new Date(iso);
  const today = getDayStart(new Date(), dayResetTime);
  if (isSameDay(d, today)) return 'Today';
  if (isSameDay(d, addDays(today, 1))) return 'Tomorrow';
  const diff = differenceInCalendarDays(d, today);
  if (diff < 0) return `${Math.abs(diff)}d overdue`;
  if (isSameWeek(d, today, { weekStartsOn: getWeekStart() })) return format(d, 'EEEE');
  return format(d, d.getFullYear() === today.getFullYear() ? 'MMM d' : 'MMM d, yyyy');
}

/**
 * Formats a Later-list section header.
 *
 * Dates within the next week (today + 6 days) get their own header, with the
 * date alongside the relative label so headers remain unambiguous. Dates
 * further out are batched together by month (with a year suffix when it
 * differs from the current year) so the list doesn't grow one header per day.
 */
export function formatGroupHeader(iso: string, dayResetTime?: string): string {
  const d = new Date(iso);
  const today = getDayStart(new Date(), dayResetTime);
  const diff = differenceInCalendarDays(d, today);
  if (diff < 7) {
    if (isSameDay(d, today)) return `Today, ${format(d, 'MMM d')}`;
    if (isSameDay(d, addDays(today, 1))) return `Tomorrow, ${format(d, 'MMM d')}`;
    return format(d, 'EEEE, MMM d');
  }
  return d.getFullYear() === today.getFullYear() ? format(d, 'MMMM') : format(d, 'MMMM yyyy');
}

/**
 * The day-of-month a monthly or yearly rule's grid should be anchored to, read
 * off the task's own due date.
 *
 * Only for the rules that have no other anchor: an explicit `recurrenceMonthDay`
 * ("on the 5th") or `recurrenceWeekOrdinal` ("the 2nd Tuesday") already says
 * where the grid sits, and `recurrenceFromCompletion` measures from the day you
 * finish rather than from a date at all. What's left is the picker's "same day
 * as the due date" anchor, which is the one that used to be destroyed by its
 * own clamp.
 *
 * Callers capture this whenever the user *writes* the schedule, and never when
 * the app moves the row on its own — that split is the whole mechanism, so a
 * successor spawned onto February keeps the 31st it was anchored to. Saving the
 * editor on a clamped occurrence does re-derive it, which is correct: that's the
 * date the user was shown and kept.
 */
export function recurrenceAnchorDayFor(
  task: Pick<
    Task,
    'recurrenceType' | 'recurrenceMonthDay' | 'recurrenceWeekOrdinal' | 'recurrenceFromCompletion' | 'dueDate'
  > & Partial<Pick<Task, 'recurrenceAnchorDate'>>,
): number | null {
  if (task.recurrenceType !== 'monthly' && task.recurrenceType !== 'yearly') return null;
  if (task.recurrenceMonthDay !== null || task.recurrenceWeekOrdinal !== null) return null;
  if (task.recurrenceFromCompletion) return null;
  // The grid's day, not the row's, for the same reason getNextDueDate steps
  // from it: a monthly task pulled forward from the 31st to the 28th once must
  // still come back on the 31st, and reading the moved date here would hand the
  // drift straight back through the very field that exists to prevent it.
  const anchorIso = task.recurrenceAnchorDate ?? task.dueDate;
  return anchorIso ? new Date(anchorIso).getDate() : null;
}

/**
 * A ceiling on the catch-up walk in getNextDueDate. A daily task left alone
 * for a year needs ~365 steps to reach today, which is nothing; this is the
 * backstop for a rule that somehow advances by less than it should, so the
 * completion returns a stale date rather than hanging on it.
 */
const MAX_CATCH_UP_STEPS = 500;

/**
 * The next date this task's rule produces after the occurrence it's holding.
 *
 * `catchUp` is for the callers that are *placing a real row* — completeTask's
 * successor and skipNextRecurrence — and it walks the grid forward until the
 * answer is today or later. Without it, finishing a weekly task five weeks
 * late spawns a successor dated four weeks ago: the schedule steps one
 * interval from the occurrence it was handed, and that occurrence is already
 * in the past. The row arrives overdue, and you have to complete it five more
 * times (five more tombstones) to work back to the present. `rolloverQuotas`
 * already made this call for quota tasks in its own way, for the same reason
 * ("its answer for *when* would still be in the past if the app sat closed for
 * a week"); this is that rule, for every recurring task, on the grid rather
 * than pinned to today, so a fixed schedule still lands on one of its own
 * dates.
 *
 * It is deliberately off by default. `projectOccurrences` walks this function
 * one occurrence at a time to draw a month, and a walk that skipped to today
 * on its first step would drop every earlier cell in the month on the floor;
 * `recurrenceHorizonDays` floors its own answer at tomorrow already.
 *
 * The count is not decremented per skipped occurrence — completeTask takes one
 * off for the completion that happened, and "repeat 10 times" means ten times
 * the user actually did it, not ten weeks on the calendar. `recurrenceEndDate`
 * is the opposite and is checked on the caught-up answer: a series whose end
 * has passed while the app was shut is over, not owed a final occurrence.
 */
export type RecurrenceScheduleInput = Pick<Task,
  | 'recurrenceType' | 'recurrenceInterval' | 'recurrenceDays' | 'recurrenceMonthDay' | 'recurrenceMonth'
  | 'recurrenceWeekOrdinal' | 'recurrenceAnchorDay' | 'recurrenceAnchorDate'
  | 'recurrenceFromCompletion' | 'recurrenceEndDate' | 'recurrenceCount' | 'dueDate'
> & Partial<Pick<Task, 'recurrenceHolidays' | 'quotaPeriod' | 'deferUntil'>>;

export interface RecurrenceStepOptions {
  catchUp?: boolean;
  completedAt?: Date;
  coversCompletionDay?: boolean;
  /**
   * A skip or a missed mark: nothing was done, so a from-completion schedule
   * counts from the day the occurrence was on, when that is earlier than now.
   * Counted from the moment of the tap, marking yesterday's missed put the next
   * one on tomorrow and left today with nothing.
   */
  coversNothing?: boolean;
}

/** The date `getNextOccurrence` places, as one Date: what most callers want. */
export function getNextDueDate(
  task: RecurrenceScheduleInput,
  dayResetTime?: string,
  options?: RecurrenceStepOptions,
): Date | null {
  return getNextOccurrence(task, dayResetTime, options)?.date ?? null;
}

/**
 * The next occurrence: the day it lands on, and, when a holiday moved it off
 * the rule's own date, that date too (`gridDate`), which is what a caller
 * placing a row writes to `recurrenceAnchorDate` so the occurrence after it
 * steps from the rule rather than from the moved day. Null `gridDate` means
 * the occurrence sits where the rule put it.
 */
export interface NextOccurrence {
  date: Date;
  gridDate: Date | null;
}

/**
 * A ceiling on the holiday walk below. Nothing real gets near it: it would
 * take a run of holidays longer than any calendar has, so it only ever stops
 * a rule that can't advance.
 */
const MAX_HOLIDAY_STEPS = 60;

export function getNextOccurrence(
  task: RecurrenceScheduleInput,
  dayResetTime?: string,
  options?: RecurrenceStepOptions,
): NextOccurrence | null {
  // Fixed schedule: anchor to the previous due date so the recurrence grid doesn't drift.
  // After completion: anchor to today (the completion day) so it's always relative to when you finished.
  //
  // `recurrenceAnchorDate` first, and it is null on almost every task. It holds
  // the grid's own day for the one case `dueDate` can't (#1953): an occurrence
  // *pulled forward* has to move its real date, because there is no "un-hide"
  // to pair with `deferUntil`'s hide, and without a separate anchor a Friday
  // task done once on Wednesday became a Wednesday task for ever. Irrelevant
  // under `recurrenceFromCompletion`, which measures from the day you finished
  // and has no grid to be knocked off.
  const anchorIso = task.recurrenceAnchorDate ?? task.dueDate;
  // 'hours' has no calendar grid to anchor to, so it always measures from
  // today regardless of the stored recurrenceFromCompletion — the editor
  // forces that flag true for this type, and this is the defensive mirror of
  // it for any row that predates or bypasses that.
  //
  // `completedAt` is the moment the work was done when that isn't now: the
  // morning check-in recording last night, or a widget tap drained after the
  // day turned over. Measured from now instead, "done Monday" answered on
  // Tuesday put the next one on Wednesday. 'hours' keeps now on purpose: its
  // real placement is taskCompletion's nextDeferUntil, measured from now.
  const completionMoment = task.recurrenceType !== 'hours' && options?.completedAt
    ? options.completedAt
    : new Date();
  const completionDay = getDayStart(completionMoment, dayResetTime);
  const ownIso = options?.coversNothing
    ? getEffectiveTaskDate({ dueDate: task.dueDate, deferUntil: task.deferUntil ?? null }, dayResetTime)
    : null;
  const ownDay = ownIso ? getTaskDayStart(new Date(ownIso), dayResetTime) : null;
  const base =
    !task.recurrenceFromCompletion && task.recurrenceType !== 'hours' && anchorIso
      ? getTaskDayStart(new Date(anchorIso), dayResetTime)
      : ownDay && ownDay < completionDay && task.recurrenceType !== 'hours'
        ? ownDay
        : completionDay;

  const step = (from: Date): Date => {
    switch (task.recurrenceType) {
      case 'hours':
        // Approximate only: `from` is a day-start (see `base` above and the
        // catch-up loop below, both of which normalize through
        // getTaskDayStart), so this is "midnight plus N hours", not "N hours
        // from the actual completion instant". Every caller of this branch
        // only asks whether a next occurrence exists at all (isLiveRecurring,
        // the snooze horizon, the recurrenceEndDate/recurrenceCount check
        // below) — the real successor's precise deferUntil is computed
        // separately in taskCompletion.ts, which is what makes an
        // approximation here safe rather than a second, competing answer.
        return addHours(from, task.recurrenceInterval);
      case 'daily':
        return addDays(from, task.recurrenceInterval);
      case 'weekly':
        return task.recurrenceDays.length > 0
          ? getNextWeekdayOccurrence(task.recurrenceDays, from, task.recurrenceInterval)
          : addWeeks(from, task.recurrenceInterval);
      case 'monthly':
        return task.recurrenceWeekOrdinal !== null && task.recurrenceDays.length > 0
          ? getNextWeekdayOfMonthOccurrence(task.recurrenceDays[0], task.recurrenceWeekOrdinal, from, task.recurrenceInterval)
          // recurrenceMonthDay is the user's explicit "on the 5th"; the anchor
          // behind it is the picker's "same day as the due date", which means
          // the same thing to this function and differs only in where the day
          // number came from. Falling back to `from`'s own date keeps a row
          // that predates the anchor column behaving exactly as it did.
          : getNextMonthDayOccurrence(
              task.recurrenceMonthDay ?? task.recurrenceAnchorDay ?? from.getDate(),
              from,
              task.recurrenceInterval,
            );
      case 'yearly':
        return getNextYearDayOccurrence(
          task.recurrenceMonthDay ?? task.recurrenceAnchorDay,
          task.recurrenceMonth,
          from,
          task.recurrenceInterval,
        );
      default:
        return addDays(from, 1);
    }
  };

  // A weekly target stands for its whole week, so its next row opens on the
  // first day of that week, whichever day this one was moved to or finished
  // on. Snapping the base (not the result) keeps the interval and the catch-up
  // walk below working in whole weeks. A weekly rule with named weekdays is a
  // schedule, not a target, and keeps its days.
  const weeklyTarget =
    task.quotaPeriod === 'week' && task.recurrenceType === 'weekly' && task.recurrenceDays.length === 0;
  let next = step(weeklyTarget ? quotaWeekStart(base, getWeekStart()) : base);
  if (options?.catchUp) {
    const todayStart = getDayStart(new Date(), dayResetTime);
    // A real completion covers the day it happened on, so the successor lands
    // strictly after it. Without this a daily task finished a day late got
    // today's occurrence back at once, and finishing that one a day late again
    // kept it a day behind for ever, a row that reappeared after every tap.
    // Off for a skip or a missed mark, which cover nothing: today's occurrence
    // is still owed. 'hours' steps within the day, so it can't be pushed past it.
    const coveredDay =
      options?.coversCompletionDay && task.recurrenceType !== 'hours'
        ? getDayStart(options.completedAt ?? new Date(), dayResetTime)
        : null;
    for (let i = 0; i < MAX_CATCH_UP_STEPS; i++) {
      const nextDay = getTaskDayStart(next, dayResetTime);
      if (nextDay >= todayStart && (!coveredDay || nextDay > coveredDay)) break;
      const after = step(next);
      // A rule that doesn't advance is a rule that loops — same backstop
      // projectOccurrences keeps, and the same choice: a stale answer beats a
      // hang.
      if (after <= next) break;
      next = after;
    }
  }

  // A holiday (Task.recurrenceHolidays). After the catch-up walk, which only
  // ever moves forward, so a skip or a move can't land the row back in the
  // past. 'hours' has no days to skip: it steps within one.
  let gridDate: Date | null = null;
  const rule = task.recurrenceType !== 'hours' ? task.recurrenceHolidays ?? null : null;
  if (rule) {
    const { holidaySet, customHolidays } = useSettingsStore.getState();
    const config = { set: holidaySet ?? 'none', custom: customHolidays ?? [] };
    if (hasAnyHolidays(config)) {
      const isHoliday = (d: Date) => holidayOn(dayKeyOf(d), config) !== null;
      for (let i = 0; i < MAX_HOLIDAY_STEPS && isHoliday(next); i++) {
        const following = step(next);
        if (following <= next) break;
        if (rule === 'move') {
          // The next day that isn't a holiday, as long as it comes before the
          // rule's own next date. If it doesn't, the occurrence would only
          // stack onto that one, so it's skipped instead, which is the same
          // day the move would have reached.
          let moved = addDays(next, 1);
          while (isHoliday(moved) && dayKeyOf(moved) < dayKeyOf(following)) moved = addDays(moved, 1);
          if (dayKeyOf(moved) < dayKeyOf(following)) {
            gridDate = next;
            next = moved;
            break;
          }
        }
        next = following;
      }
    }
  }

  // By calendar day, not instant: an occurrence sits at the reset hour and an
  // end date at noon or midnight of its day, so under a 4 AM reset an end
  // stored at midnight came before its own day's occurrence and dropped it.
  if (task.recurrenceEndDate && dayKeyOf(next) > dayKeyOf(new Date(task.recurrenceEndDate))) {
    return null;
  }
  if (task.recurrenceCount !== null && task.recurrenceCount <= 1) {
    return null;
  }
  // Stored at local noon of its day, like every other date a person or the app
  // writes (WhenPicker, quick add, Reminders import). Handed back at the reset
  // hour, a successor read as the day before on a device one zone west:
  // `2026-10-16T04:00Z` is midnight in New York and 23:00 the day before in
  // Chicago. 'hours' keeps its instant, which is a moment and not a day.
  if (task.recurrenceType === 'hours') return { date: next, gridDate };
  return {
    date: atNoonOfDay(next, dayResetTime),
    gridDate: gridDate ? atNoonOfDay(gridDate, dayResetTime) : null,
  };
}

/**
 * Local noon of the logical day `date` falls on. A reset hour at or after noon
 * has no noon inside its own day, so that day's start stands in.
 */
function atNoonOfDay(date: Date, dayResetTime?: string): Date {
  const dayStart = getTaskDayStart(date, dayResetTime);
  const noon = new Date(dayStart);
  noon.setHours(12, 0, 0, 0);
  return noon >= dayStart ? noon : dayStart;
}

/**
 * The next selected weekday after `from`, `interval` weeks on once the week
 * runs out.
 *
 * Positions are measured from the user's own week start rather than from
 * Sunday. Only `interval > 1` can tell the difference — that's where "the next
 * week block" has to be a specific seven days — but with a Monday start and a
 * set spanning the weekend, a Sunday-anchored block splits the pair the user
 * picked across two blocks and spaces them 9 and 5 days apart instead of 2 and
 * 12. With weekStartsOn 0 every line below reduces to what it was.
 */
function getNextWeekdayOccurrence(days: number[], from: Date, interval: number): Date {
  const weekStartsOn = getWeekStart() ?? 0;
  const position = (day: number) => (day - weekStartsOn + 7) % 7;
  const here = position(from.getDay());
  const sorted = [...days].sort((a, b) => position(a) - position(b));
  for (const day of sorted) {
    if (position(day) > here) return addDays(from, position(day) - here);
  }
  return addDays(from, 7 - here + position(sorted[0]) + (interval - 1) * 7);
}

/**
 * The Nth weekday-of-month occurrence within the month containing `monthDate`,
 * e.g. "the 2nd Tuesday" (ordinal=2) or "the last Friday" (ordinal=-1).
 * Ordinals 1-4 are always within the month (every month has at least 28 days).
 */
export function nthWeekdayOfMonth(monthDate: Date, weekday: number, ordinal: number): Date {
  if (ordinal === -1) {
    const last = lastDayOfMonth(monthDate);
    return subDays(last, (last.getDay() - weekday + 7) % 7);
  }
  const first = startOfMonth(monthDate);
  const offset = (weekday - first.getDay() + 7) % 7;
  return addDays(first, offset + (ordinal - 1) * 7);
}

function getNextWeekdayOfMonthOccurrence(weekday: number, ordinal: number, from: Date, interval: number): Date {
  const thisMonth = nthWeekdayOfMonth(from, weekday, ordinal);
  if (interval === 1 && thisMonth > from) return thisMonth;
  return nthWeekdayOfMonth(addMonths(from, interval), weekday, ordinal);
}

/**
 * Next occurrence of a fixed day-of-month (e.g. "the 5th"), clamped to the
 * last day of short months. A negative day counts back from the end of each
 * month: -1 is the last day (28-31), -2 the one before it.
 */
function getNextMonthDayOccurrence(day: number, from: Date, interval: number): Date {
  const clampToMonth = (d: Date) =>
    day < 0
      ? setDate(d, Math.max(1, lastDayOfMonth(d).getDate() + day + 1))
      : setDate(d, Math.min(day, lastDayOfMonth(d).getDate()));
  const thisMonth = clampToMonth(from);
  if (interval === 1 && thisMonth > from) return thisMonth;
  return clampToMonth(addMonths(from, interval));
}

/**
 * Next occurrence of a yearly rule, restoring the day-of-month the grid is
 * anchored to and, if the rule pins one, the month. The month never drifts on
 * its own (addYears keeps it), so with no explicit `month` only the day needs
 * putting back: "every year on Feb 29" would otherwise clamp to the 28th in
 * the first non-leap year and stay there through every leap year after, which
 * is the same one-way clamp getNextMonthDayOccurrence exists to avoid a month
 * at a time. `day === null` means no anchor was ever captured (a row older
 * than the column), which is exactly the old behaviour; `month === null`
 * means "whatever month the due date falls in" (the picker's "same month as
 * due date"), also the old behaviour.
 *
 * With an explicit month, the day still has to come from somewhere: an
 * unset day anchor falls back to `from`'s own day-of-month rather than being
 * left alone, since repositioning into a different month means there's no
 * longer an "as addYears left it" day to keep.
 */
function getNextYearDayOccurrence(day: number | null, month: number | null, from: Date, interval: number): Date {
  const next = addYears(from, interval);
  if (month === null && day === null) return next;
  const base = month === null ? next : setMonth(setDate(next, 1), month - 1);
  const targetDay = day ?? from.getDate();
  return targetDay === -1
    ? lastDayOfMonth(base)
    : setDate(base, Math.min(targetDay, lastDayOfMonth(base).getDate()));
}

/** Several set days in the order they fall: "3 dates: Nov 1, Nov 3, Nov 8". */
export function describeSetDates(dates: readonly Date[]): string {
  const days = [...dates].sort((a, b) => a.getTime() - b.getTime()).map(d => format(d, 'MMM d'));
  return `${days.length} ${days.length === 1 ? 'date' : 'dates'}: ${days.join(', ')}`;
}

/**
 * The day-of-month anchors implied by a hand-picked set of dates — what a
 * series repeats on once Repeat monthly is turned on (see Task.seriesMonthDays).
 * Deduped and sorted, so picking the 10th of one month and the 15th of the
 * next still describes one monthly pair rather than a two-month span.
 */
export function seriesMonthDaysFrom(dates: Date[]): number[] {
  return Array.from(new Set(dates.map(d => d.getDate()))).sort((a, b) => a - b);
}

/**
 * The next set of dates for a repeating series. Anchored to the month of the
 * finished set's last date plus `repeatMonths`, then rebuilt from the stored
 * day numbers rather than by shifting the current dates — so an anchor on the
 * 31st that had to clamp to the 28th for February comes back as the 31st in
 * March instead of staying on the 28th for good. `-1` means the last day of
 * the month, the same convention as recurrenceMonthDay.
 *
 * Two anchors can land on the same day in a short month (the 30th and the
 * 31st both clamp to February 28th), so the result is deduped after clamping
 * rather than before — otherwise that month would get two identical rows.
 * Time of day carries over from the set that just finished, keeping reminders
 * on the same hour.
 */
export function getNextSeriesDates(
  currentDueDates: Date[],
  monthDays: number[],
  repeatMonths: number
): Date[] {
  if (currentDueDates.length === 0 || monthDays.length === 0) return [];

  const latest = currentDueDates.reduce((max, d) => (d > max ? d : max));
  const earliest = currentDueDates.reduce((min, d) => (d < min ? d : min));
  const targetMonth = addMonths(startOfMonth(latest), Math.max(1, repeatMonths));
  const lastDay = lastDayOfMonth(targetMonth).getDate();

  const byTime = new Map<number, Date>();
  for (const day of monthDays) {
    const date = setDate(targetMonth, day === -1 ? lastDay : Math.min(Math.max(1, day), lastDay));
    date.setHours(earliest.getHours(), earliest.getMinutes(), 0, 0);
    byTime.set(+date, date);
  }
  return Array.from(byTime.values()).sort((a, b) => +a - +b);
}

/**
 * Formats time remaining until an "HH:MM" window end, e.g. "2h 15m left" or
 * "15m left". The end is placed on the current logical day with onLogicalDay,
 * like every window gate: on the calendar date instead, a window running into
 * the small hours under a later reset ("22:00–02:00" with a 4 AM reset) read
 * its 02:00 as this morning and said "0m left" all evening.
 */
export function formatWindowRemaining(windowEnd: string): string {
  const end = onLogicalDay(getCurrentDayStart(), windowEnd);
  const minutesLeft = Math.max(0, Math.round((end.getTime() - Date.now()) / 60000));
  const hours = Math.floor(minutesLeft / 60);
  const minutes = minutesLeft % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m left`;
  if (hours > 0) return `${hours}h left`;
  return `${minutes}m left`;
}

/**
 * Days remaining until a task's deadline, using the logical (reset-time-aware)
 * day boundary. Negative once the deadline has passed.
 */
export function getDeadlineCountdown(deadline: string, dayResetTime?: string): number {
  const today = getDayStart(new Date(), dayResetTime);
  const target = getDayStart(new Date(deadline), dayResetTime);
  return differenceInCalendarDays(target, today);
}

/**
 * The instant a deadline with a time of day closes: the deadline's own logical
 * day at `deadlineTime`. Null when the deadline names no time, which is every
 * deadline written before the field existed. Goes through `onLogicalDay`, so
 * "1:00 AM" under a 4 AM day reset closes in the small hours after that day.
 */
export function deadlineMoment(
  deadline: string,
  deadlineTime: string | null | undefined,
  dayResetTime?: string,
): Date | null {
  if (!deadlineTime) return null;
  return onLogicalDay(getTaskDayStart(new Date(deadline), dayResetTime), deadlineTime);
}

/** Whether a deadline with a time of day has already closed. Always false without a time. */
export function isDeadlineTimePassed(
  deadline: string,
  deadlineTime: string | null | undefined,
  now: Date = new Date(),
  dayResetTime?: string,
): boolean {
  const moment = deadlineMoment(deadline, deadlineTime, dayResetTime);
  return moment !== null && now >= moment;
}

/**
 * The deadline badge's text. Without a time it is `formatDeadlineDate`. With
 * one, the day word gains the clock time ("Today 5:00 PM"), except once the day
 * itself is past, where "3d overdue" already says everything and a time on it
 * would only crowd the badge.
 */
export function formatDeadlineLabel(
  deadline: string,
  deadlineTime: string | null | undefined,
  dayResetTime?: string,
): string {
  const day = formatDeadlineDate(deadline, dayResetTime);
  if (!deadlineTime || getDeadlineCountdown(deadline, dayResetTime) < 0) return day;
  return `${day} ${formatHHMM(deadlineTime)}`;
}

/**
 * A deadline as a row says it in words: "Due today 5:00 PM", "Was due today
 * 5:00 PM" once that time has gone by, and "3d overdue" on its own once the day
 * has, since the label already says it is late and "Due 3d overdue" says it
 * twice.
 */
export function describeDeadline(
  deadline: string,
  deadlineTime: string | null | undefined,
  dayResetTime?: string,
): string {
  const label = formatDeadlineLabel(deadline, deadlineTime, dayResetTime);
  if (getDeadlineCountdown(deadline, dayResetTime) < 0) return label;
  // Relative words read lowercase after "Due"; a weekday or a month is a name.
  const when = label.replace(/^To(day|morrow)/, word => word.toLowerCase());
  const passed = isDeadlineTimePassed(deadline, deadlineTime, new Date(), dayResetTime);
  return `${passed ? 'Was due' : 'Due'} ${when}`;
}

/**
 * Deadline expressed as a day count either side of a due date, e.g. the
 * Wednesday before a Thursday recurrence. Positive counts back from the due
 * date, negative counts forward from it — a deadline *after* the due date is
 * an ordinary case ("filed on the 1st, has to clear by the 10th"), not an
 * inverted one, since a deadline is only a target and never gates visibility.
 */
export function getDeadlineFromOffset(dueDate: Date, offsetDays: number): Date {
  return subDays(dueDate, offsetDays);
}

/**
 * The user-facing wording for a relative deadline offset, owned here so the
 * editor's row summary and its stepper label can't drift on the direction —
 * the sign is the whole meaning of the field and reads backwards if either
 * one hardcodes "before".
 */
export function describeDeadlineOffset(offsetDays: number): string {
  if (offsetDays === 0) return 'on the due date';
  const magnitude = Math.abs(offsetDays);
  const unit = magnitude === 1 ? 'day' : 'days';
  return `${magnitude} ${unit} ${offsetDays > 0 ? 'before' : 'after'} due`;
}

/**
 * Deadline expressed as a fixed day-of-month within the due date's own month,
 * e.g. "due the 20th, deadline the last day of the month" — unlike
 * getDeadlineFromOffset, this stays correct across months of different
 * lengths since it isn't a fixed day count from the due date. `day === -1`
 * means the last day of the month, same convention as recurrenceMonthDay.
 */
/**
 * Where a relative reminder (Task.reminderOffsetDays) lands: N days before
 * dueDate, at whatever time-of-day the reminder itself carries — the caller
 * still has to set the hours/minutes on the result. Same shape as
 * getDeadlineFromOffset, kept as its own function so the two concepts (a
 * reminder and a deadline) don't share a name that only means one of them.
 */
export function getReminderOffsetDate(dueDate: Date, offsetDays: number): Date {
  return subDays(dueDate, offsetDays);
}

/**
 * The user-facing wording for a relative reminder offset — owned here for the
 * same reason describeDeadlineOffset is, so the editor's row summary and the
 * picker's stepper label can't drift apart. Unlike a deadline, a reminder is
 * always "before": there's no reading of "remind me after it's due".
 */
export function describeReminderOffset(offsetDays: number): string {
  if (offsetDays === 0) return 'On due date';
  const unit = offsetDays === 1 ? 'day' : 'days';
  return `${offsetDays} ${unit} before due`;
}

/**
 * The user-facing wording for a visibility-tracking reminder (see
 * Task.reminderTracksVisibility) — owned here for the same reason
 * describeReminderOffset is, so the editor's row summary and the picker's
 * info card can't drift apart. Doesn't need the task itself: unlike an
 * offset there's no number to report, just what the reminder does.
 */
export function describeReminderTracksVisibility(): string {
  return 'When it becomes visible';
}

/**
 * The UTC offset (minutes, `Date.getTimezoneOffset()`) in effect at
 * `reminderTime`'s own moment, for a 'wallClock' reminder to compare itself
 * against later (see reanchorReminderToWallClock and
 * reanchorWallClockReminders in useTaskStore.ts). Deliberately reads the
 * offset off `reminderTime` itself rather than `new Date()` — a reminder set
 * today for a date across a DST boundary needs the offset that will be in
 * effect on its own target day, not today's. Null input (no reminder) means
 * nothing to capture. See #1205.
 */
export function captureReminderOffset(reminderTime: string | null): number | null {
  return reminderTime ? new Date(reminderTime).getTimezoneOffset() : null;
}

/**
 * Re-expresses a 'wallClock' reminder's stored instant under the device's
 * *current* timezone, so "9am" still means 9am after a flight instead of
 * whatever 9am-in-the-old-zone now reads as here.
 *
 * `wallMs` reconstructs the original wall-clock reading — the year/month/
 * day/hour/minute that were on the clock when the reminder was set — by
 * subtracting the offset that was captured at that exact moment
 * (originalOffsetMinutes) and reading the result back with the `getUTC*`
 * getters. That recovers those original wall components losslessly, no
 * matter what timezone the device is in *now*, because subtracting a
 * fixed offset and reading UTC fields is just decoding the same instant a
 * different way. Feeding those components into the **local** `Date`
 * constructor (`new Date(y, mo, d, h, mi, …)`, no `UTC` in the name) then
 * makes JS reinterpret them under whichever timezone the device is in at
 * the moment this function runs — exactly "the same wall-clock reading,
 * now in the new zone". No IANA timezone name and no timezone database
 * lookup is needed anywhere in this: this repo has no existing
 * `Intl.DateTimeFormat` `timeZone` usage and Hermes/RN's ICU support for it
 * is unverified, so this deliberately avoids depending on it. See #1205.
 */
export function reanchorReminderToWallClock(reminderTime: string, originalOffsetMinutes: number): string {
  const wallMs = new Date(reminderTime).getTime() - originalOffsetMinutes * 60000;
  const wall = new Date(wallMs);
  const reanchored = new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    wall.getUTCSeconds(),
    wall.getUTCMilliseconds()
  );
  return reanchored.toISOString();
}

export function getDeadlineFromMonthDay(dueDate: Date, day: number): Date {
  // setDate for the last day too, never lastDayOfMonth's own result: that is
  // midnight, which before the day reset is the day before.
  const last = lastDayOfMonth(dueDate).getDate();
  return setDate(dueDate, day === -1 ? last : Math.min(day, last));
}

/**
 * How many days late a weekly, monthly or yearly completion can land and
 * still count as "on schedule" (e.g. a Monday habit finished on Tuesday).
 * Daily cadences stay exact — "every day" or "every N days" means what it
 * says, with no slack.
 */
const STREAK_LATE_TOLERANCE_DAYS = 1;

/**
 * The cadence-derived gap (in days) a daily/weekly task expects between
 * consecutive completions, evaluated from `from` (the previous completion's
 * logical day) — daily is just its interval, weekly is either the interval
 * in weeks or, when specific weekdays are picked, the actual day-count to
 * the next selected weekday (so e.g. Mon/Wed/Fri expects a 2-or-3-day gap,
 * not a flat 7).
 */
function getExpectedStreakGapDays(task: Task): number {
  if (task.recurrenceType === 'daily') return task.recurrenceInterval;
  // An hours interval is hours, not weeks: the streak is keyed by day, so an
  // "every 8 hours" task expects a completion on each day, and "every 36 hours"
  // one every two. It fell through to 7 * interval and survived 56 days of gaps.
  if (task.recurrenceType === 'hours') return Math.max(1, Math.ceil(task.recurrenceInterval / 24));
  return 7 * task.recurrenceInterval;
}

/** The rule's next day after `from`, holidays included, whatever date the row itself carries. */
function nextRuleDay(task: Task, from: Date, dayResetTime?: string): Date | null {
  const next = getNextDueDate({
    ...task,
    dueDate: from.toISOString(),
    recurrenceAnchorDate: null,
    recurrenceFromCompletion: false,
    recurrenceEndDate: null,
    recurrenceCount: null,
  }, dayResetTime);
  return next && getTaskDayStart(next, dayResetTime);
}

/**
 * Whether a task on set weekdays has kept its streak: the first occurrence
 * after the last one done must be finished before the one after it comes round
 * (or a day late, whichever is later).
 *
 * Counted in occurrences because the days between two completions can't say
 * which were done. On Mon/Wed/Fri, "done Tuesday, then Friday" is Wednesday's
 * done early, or Monday's done late and Wednesday skipped. So when the days
 * alone read as a gap, the previous row is asked which occurrence it was. Once
 * that row is purged or deleted, the days are all there is.
 */
function keptWeekdayStreak(task: Task, tasks: readonly Task[], lastDay: Date, todayDay: Date, dayResetTime?: string): boolean {
  const keptFrom = (occurrence: Date): boolean => {
    let next = nextRuleDay(task, occurrence, dayResetTime);
    // A completion covers every occurrence up to the day it was made.
    while (next && next <= lastDay) next = nextRuleDay(task, next, dayResetTime);
    if (!next) return false;
    if (differenceInCalendarDays(todayDay, next) <= STREAK_LATE_TOLERANCE_DAYS) return true;
    const after = nextRuleDay(task, next, dayResetTime);
    return after !== null && todayDay < after;
  };

  let scheduled = lastDay;
  for (let i = 0; i < 6 && !task.recurrenceDays.includes(scheduled.getDay()); i++) scheduled = subDays(scheduled, 1);
  if (keptFrom(scheduled)) return true;

  // A chain that moves on at once has steps, not occurrences, before it.
  if (task.recurrenceFromCompletion || !task.previousOccurrenceId) return false;
  if (task.chainItems.length > 0 && !task.chainStepOnSchedule) return false;
  const previous = taskById(tasks, task.previousOccurrenceId);
  const day = previous?.completed ? previous.recurrenceAnchorDate ?? previous.dueDate : null;
  return !!day && keptFrom(getTaskDayStart(new Date(day), dayResetTime));
}

/**
 * Whether completing a recurring task today continues its streak, per #691:
 * the daily-only `daysBetween === 1` check reset every non-daily habit's
 * streak on its very first on-time completion. The expected gap is derived
 * from the task's own cadence instead of assuming one day, with a small
 * tolerance for lateness (e.g. a weekly Monday habit finished on Tuesday
 * still continues). Monthly/yearly use calendar-unit differences rather than
 * day counts, since month/year lengths vary. The unit supplies most of the
 * tolerance but not at a month's end: a task on the 31st done a day late lands
 * two calendar months after the last one, while a task on the 1st can be 27
 * days late and still read one. So the same one day of slack applies there
 * too, measured by stepping today back a day.
 *
 * Nothing counts as too soon: a monthly task done on March 5 for February and
 * again on March 28 has done both months, though both fall in one.
 *
 * A task that skips or moves holidays is given until its rule's own next day,
 * so a holiday it sat out is not a gap.
 *
 * A task on set weekdays counts occurrences instead of days
 * (`keptWeekdayStreak`), which is what `tasks` is for.
 */
export function getStreakOutcome(
  task: Task,
  tasks: readonly Task[],
  dayResetTime?: string,
  // The moment the completion belongs to, when that is not now: a morning
  // check-in answering for last night, a widget tap queued overnight. Measured
  // from the real clock, a Monday completion answered on Tuesday found a
  // two-day gap and reset a streak it had kept.
  at?: Date
): 'same-day' | 'continued' | 'reset' {
  if (task.recurrenceType === 'none' || !task.streakDate) return 'reset';

  // streakDate is a stored anchor (stamped from a previous getCurrentDayStart()
  // call, or shifted by hand in TaskEditor) rather than a fresh "now" moment —
  // getTaskDayStart is the one that doesn't second-guess it if dayResetTime
  // has changed since it was written. Only "now" itself uses getDayStart.
  const lastDay = getTaskDayStart(new Date(task.streakDate), dayResetTime);
  const todayDay = getDayStart(at ?? new Date(), dayResetTime);
  const daysBetween = differenceInCalendarDays(todayDay, lastDay);
  if (daysBetween <= 0) return 'same-day';

  if (task.recurrenceType === 'weekly' && task.recurrenceDays.length > 0) {
    return keptWeekdayStreak(task, tasks, lastDay, todayDay, dayResetTime) ? 'continued' : 'reset';
  }

  if (task.recurrenceHolidays && task.recurrenceType !== 'hours') {
    const next = nextRuleDay(task, lastDay, dayResetTime);
    const slack = task.recurrenceType === 'daily' ? 0 : STREAK_LATE_TOLERANCE_DAYS;
    if (next && differenceInCalendarDays(todayDay, next) <= slack) return 'continued';
  }

  if (task.recurrenceType === 'monthly' || task.recurrenceType === 'yearly') {
    const inRange = (day: Date) => {
      const unitsBetween =
        task.recurrenceType === 'monthly'
          ? differenceInCalendarMonths(day, lastDay)
          : differenceInCalendarYears(day, lastDay);
      return unitsBetween <= task.recurrenceInterval;
    };
    return inRange(todayDay) || inRange(subDays(todayDay, STREAK_LATE_TOLERANCE_DAYS)) ? 'continued' : 'reset';
  }

  const expectedGapDays = getExpectedStreakGapDays(task);
  const tolerance = task.recurrenceType === 'weekly' ? STREAK_LATE_TOLERANCE_DAYS : 0;
  return daysBetween <= expectedGapDays + tolerance ? 'continued' : 'reset';
}

/**
 * The streak to *show*: `streakCount`, except 0 once the run is already broken.
 *
 * A completion resets a streak lazily (`getStreakOutcome` measures the gap when
 * the task is next done), so the stored count keeps reading "3" for as long as
 * the task sits untouched after a missed day. Display reads this instead, and
 * the stored count is left alone: it is what the next completion's outcome, the
 * record fold and an undo all work from.
 *
 * Only a plain recurring task is judged. A negative habit's run is advanced by
 * the rollover pass, and a chain whose steps spawn immediately only moves its
 * streak at the end of a cycle, so a mid-cycle row's `streakDate` is not a gap.
 */
export function liveStreakCount(task: Task, tasks: readonly Task[], dayResetTime?: string): number {
  if (task.streakCount <= 0 || task.polarity === 'negative') return task.streakCount;
  if (countsUnits(task)) return task.streakCount;
  if (task.chainItems.length > 0 && !task.chainStepOnSchedule) return task.streakCount;
  if (task.recurrenceType === 'none' || !task.streakDate) return task.streakCount;
  return getStreakOutcome(task, tasks, dayResetTime) === 'reset' ? 0 : task.streakCount;
}
