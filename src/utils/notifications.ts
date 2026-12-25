import * as Notifications from 'expo-notifications';
import { isProjectLockedAtAll, maskedOutsideApp } from './projectLock';
import { placeGateAllows, placeTrustedUntil, readPlaceFix } from './placeGate';
import type { PermissionResponse } from 'expo-modules-core';
import { AppState, Platform } from 'react-native';
import type { CheckIn, Experiment, RestTimer, StepTimer, Task } from '../types';
import { CHECK_IN_ACTIONS, CHECK_IN_ANSWERS, answerLabel, checkInQuestion, checkInTitle } from './checkIns';
import type { FocusSession } from '../types';
import { isTimedTask, isTimerRunning, timerRemaining } from './timer';
import {
  MAX_REPEAT_ALARMS,
  describeRepeatCount,
  formatStepDuration,
  isRepeatingTimer,
  isStepTimerRunning,
  stepTimerEndsAt,
  stepTimerRings,
} from './stepTimers';
import {
  currentFocusStep,
  focusStepRemaining,
  isFocusRunning,
  isFocusSessionFinished,
} from './focusPlan';
import { displayTitleFor, hasDayArrived, isHeldBack, isQuotaTask, isTaskNotNeeded, isWithheld, windowBoundsFor } from './visibilityUtils';
import { PLACE_REMINDER_PREFIX, placeRemindersToCancel, wantedPlaceReminders } from './placeReminders';
import { agendaBirthdays, agendaCounts, agendaBody, agendaDinners, agendaMeetings, agendaSpokenBody, nextAgendaTime } from './dailyAgenda';
import { calendarCovers } from './eventConflicts';
import { useSettingsStore } from '../store/useSettingsStore';
import { matchesWorkMode } from './workMode';
import { useCalendarStore } from '../store/useCalendarStore';
import { useTransitStore } from '../store/useTransitStore';
import { travelDisruptionNote } from './travelTasks';
import { headsUpNotice } from './transitHeadsUpNotice';
import { nudgeReminderPastMeeting } from './reminderNudge';
import {
  isAlarmKitAvailable, requestAlarmAuthorization, scheduleNativeAlarm, cancelNativeAlarm,
  armNativeMissionBackups, disarmNativeMissionBackups,
} from 'todo-alarmkit-bridge';
import { ALARM_MAX_RINGS, alarmChainIds, alarmChainTimes, stepTimerAlarmUuid, taskAlarmUuid } from './alarmChain';
import { isDemoModeActive } from './demoState';
import { experimentNoticeContent, experimentNoticeDayKey } from './experiments';
import { onLogicalDay, taskDayStart } from './clockTime';
import { quotaRunSpan, quotaDueTimesAfter } from './quotaSchedule';
import { addDays } from 'date-fns/addDays';
import { dayKeyOf, formatTimeOfDay, getCurrentDayStart, getDayStart, getEffectiveTaskDate, getTaskDayStart } from './dateUtils';
import { focusMeetingHeadsUp } from './focusWindow';
import { resolveActiveTrip } from './activeTrip';
import type { Shop } from '../types';
import type { EventReminder } from './eventReminders';
import { reminderTriggerDate } from './eventReminders';
import { hasMission, missionKeyForTask, nativeMissionForTask } from './missions';
import { soundFileForAlarm } from './alarmSoundDevice';
import { parseSoundPool, pickFromPool, seededRandom } from './alarmSounds';

export { isAlarmKitAvailable, requestAlarmAuthorization };

// A reminder rings as a native AlarmKit alarm only when the task asked for it
// AND the platform can actually deliver one — everywhere else (older iOS,
// Android, web, Expo Go) it silently falls back to a plain notification
// rather than dropping the reminder.
function usesAlarmKit(task: Task): boolean {
  return (task.reminderKind === 'alarm' || task.reminderKind === 'persistent') && isAlarmKitAvailable();
}

/**
 * How many times this task's reminder rings.
 *
 * A 'persistent' reminder that has fallen back to a plain notification rings
 * once, like every other notification: the fallback is a *notification*, and
 * twelve of them five minutes apart is a push-notification storm, not a
 * quieter version of an alarm. The loudness of this kind comes from AlarmKit's
 * alert, and where that isn't available the honest degrade is one reminder.
 */
function ringCountFor(task: Task): number {
  // A task with a mission rings once: the rings laid after it bring it back
  // until the mission is done (missions.ts), which makes the pre-laid chain a
  // second loop on top of that one.
  if (hasMission(task)) return 1;
  return task.reminderKind === 'persistent' && usesAlarmKit(task) ? ALARM_MAX_RINGS : 1;
}

// ─── Quiet hours ─────────────────────────────────────────────────────────────
//
// "Don't buzz me between X and Y" (useSettingsStore's quietHoursStart/End,
// both null = off). Pure clock-time comparison against a trigger Date's local
// hours/minutes — deliberately no dayResetTime/logical-day anchoring the way
// visibilityUtils' window gates use, because this isn't about which day a task
// belongs to, it's "what time does my phone read right now."

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * True when `date`'s wall-clock time falls inside the quiet-hours window.
 * Handles an overnight window (start > end, e.g. "22:00"–"07:00") by treating
 * "inside" as either side of midnight, same shape as effectiveWindowEnd's
 * overnight handling in visibilityUtils.ts. An equal start/end (zero-length
 * window) is treated as off rather than "always quiet."
 */
export function isWithinQuietHours(
  date: Date, quietHoursStart: string | null, quietHoursEnd: string | null
): boolean {
  if (!quietHoursStart || !quietHoursEnd) return false;
  const startMin = hhmmToMinutes(quietHoursStart);
  const endMin = hhmmToMinutes(quietHoursEnd);
  if (startMin === endMin) return false;
  const minutes = date.getHours() * 60 + date.getMinutes();
  return startMin < endMin
    ? minutes >= startMin && minutes < endMin
    : minutes >= startMin || minutes < endMin;
}

/**
 * Pushes a trigger date that lands inside quiet hours out to the window's
 * close. For an overnight window the close is on the *same* calendar day when
 * the trigger fell on the early-morning side (e.g. 3am inside 22:00–07:00
 * closes at that day's 7am) and on the *next* day when it fell on the
 * before-midnight side (e.g. 23:00 inside 22:00–07:00 closes at tomorrow's
 * 7am) — mirroring the wrap-around a window spanning midnight actually means.
 * A date outside the window (or quiet hours off) passes through unchanged.
 */
export function deferPastQuietHours(
  date: Date, quietHoursStart: string | null, quietHoursEnd: string | null
): Date {
  if (!isWithinQuietHours(date, quietHoursStart, quietHoursEnd)) return date;
  const startMin = hhmmToMinutes(quietHoursStart!);
  const endMin = hhmmToMinutes(quietHoursEnd!);
  const [endH, endM] = quietHoursEnd!.split(':').map(Number);
  const result = new Date(date);
  result.setHours(endH, endM, 0, 0);
  if (startMin > endMin) {
    // Overnight window — only the before-midnight side needs the day bumped;
    // the early-morning side's close is already later today.
    const minutes = date.getHours() * 60 + date.getMinutes();
    if (minutes >= startMin) result.setDate(result.getDate() + 1);
  }
  return result;
}

/**
 * Whether a notification arriving while the app is open should stay silent.
 * The focus step chime exists for a phone that is locked or backgrounded; the
 * session sheet already shows "Time's up" on screen, and a banner over it is
 * often the previous step's, still sliding in after the person tapped on.
 * The same goes for a rest timer: the card on the workout screen turns to
 * "Rest over" at the same instant and `useRestTimer` buzzes, so a banner only
 * covers the countdown it is announcing.
 */
export function isRedundantInForeground(data: unknown, appIsActive: boolean): boolean {
  if (!appIsActive || typeof data !== 'object' || data === null) return false;
  const { focusSessionId, restTimerId, lookAwayEnd } = data as {
    focusSessionId?: unknown; restTimerId?: unknown; lookAwayEnd?: unknown;
  };
  // A look-away countdown's own end: the card on screen chimes at the same
  // instant, so only a phone put down mid-countdown wants the banner.
  return typeof focusSessionId === 'string' || typeof restTimerId === 'string' || lookAwayEnd === true;
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const quiet = isRedundantInForeground(
      notification.request.content.data,
      AppState.currentState === 'active',
    );
    return {
      shouldShowAlert: !quiet,
      shouldShowBanner: !quiet,
      shouldShowList: true,
      shouldPlaySound: !quiet,
      shouldSetBadge: false,
    };
  },
});

// The category a task reminder's notification carries, so the system offers
// Complete/Snooze action buttons on it (see useNotificationTapSync, which
// tells the two apart by actionIdentifier). iOS resolves a notification's
// actions from whichever category was registered by the time it's
// *delivered*, not whenever the app next happens to call
// scheduleNotificationAsync — so this has to run at module scope, before the
// first reminder is ever scheduled, rather than lazily inside
// scheduleTaskReminder. It returns a Promise; at module scope there's
// nothing to await it, so the rejection (e.g. on a platform with no such
// API) is swallowed here rather than becoming an unhandled one.
export const TASK_REMINDER_CATEGORY = 'task-reminder';
export const COMPLETE_ACTION_IDENTIFIER = 'complete';
export const SNOOZE_ACTION_IDENTIFIER = 'snooze';
// How far "Snooze" pushes a reminder out. Fixed rather than a setting — this
// is a lightweight notification action, not the reschedule picker
// (snoozeEngine.ts).
export const SNOOZE_MINUTES = 15;

// Every notification this file scheduled used to ship as the implicit
// `.active` default, so all of them were silenced by any Focus and none were
// distinguishable from each other by urgency — see #2289. `timeSensitive` is
// for the reminders/alarms someone is actively waiting on right now (a
// deadline reminder they set for this moment, a countdown they started and
// walked away from); `passive` is for the quieter, generated ones that
// should land in the notification list without lighting the screen — the
// same ambient/urgent split this file's own comments already draw between
// "a task reminder" and "a nudge nobody asked to be interrupted for."
// Needs the `com.apple.developer.usernotifications.
// time-sensitive` entitlement declared in app.json — Apple grants it
// automatically, but an undeclared entitlement silently downgrades the
// request back to `.active`.
const REMINDER_INTERRUPTION_LEVEL = 'timeSensitive' as const;
const NUDGE_INTERRUPTION_LEVEL = 'passive' as const;

Notifications.setNotificationCategoryAsync(TASK_REMINDER_CATEGORY, [
  {
    identifier: COMPLETE_ACTION_IDENTIFIER,
    buttonTitle: 'Complete',
    // Background action taps don't reliably run JS in Expo managed, so both
    // actions foreground the app — the same trade the widget's
    // CompleteTaskIntent.openAppWhenRun makes.
    options: { opensAppToForeground: true },
  },
  {
    identifier: SNOOZE_ACTION_IDENTIFIER,
    buttonTitle: 'Snooze',
    options: { opensAppToForeground: true },
  },
]).catch(() => {});

// The Better / Same / Worse buttons on a check-in. Registered at module scope
// for the same reason as the task-reminder category above.
export const CHECK_IN_CATEGORY = 'check-in';

Notifications.setNotificationCategoryAsync(
  CHECK_IN_CATEGORY,
  CHECK_IN_ANSWERS.map(a => ({
    identifier: CHECK_IN_ACTIONS[a],
    buttonTitle: answerLabel(a),
    options: { opensAppToForeground: true },
  })),
).catch(() => {});

export async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const existing = (await Notifications.getPermissionsAsync()) as unknown as PermissionResponse;
  if (existing.granted) return true;
  const result = (await Notifications.requestPermissionsAsync()) as unknown as PermissionResponse;
  return result.granted;
}

/**
 * `undetermined` means the OS prompt hasn't been shown yet, so asking still
 * works; `denied` means it has, and on iOS asking again is a no-op — the only
 * way back is the system Settings app.
 */
export type NotificationPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

/**
 * The live permission state, for showing the user why their reminders aren't
 * arriving. `requestNotificationPermissions` returns a bare boolean that
 * nothing surfaced, so a declined prompt just looked like the app was broken.
 */
export async function getNotificationPermission(): Promise<NotificationPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  const existing = (await Notifications.getPermissionsAsync()) as unknown as PermissionResponse;
  if (existing.granted) return 'granted';
  // `canAskAgain` is the honest signal for "the prompt is still available":
  // iOS reports `undetermined` only before the first ask, and some platforms
  // report a provisional status that is neither granted nor a hard denial.
  return existing.status === 'undetermined' || existing.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * A reminder shows on the lock screen, where Face ID can't be asked, so a task
 * in a locked project is announced without its title.
 */
function reminderTitleFor(task: Task): string {
  if (isProjectLockedAtAll(task.projectId)) return 'Task reminder';
  return displayTitleFor(task) || 'Task reminder';
}

/**
 * A reminder's body: the task's notes, or a plain line when there are none. A
 * "Leave for X" row leads with the disruption note ("G skipping stops; F
 * delayed"), which moved out of its title so the title is only the event.
 */
function reminderBodyFor(task: Task): string {
  if (isProjectLockedAtAll(task.projectId)) return 'You have a task coming up';
  const settings = useSettingsStore.getState();
  const note = task.generatedKind === 'travel' && settings.transitAlerts
    ? travelDisruptionNote(
        task, useTransitStore.getState().snapshot, settings.transitLines, Date.now(),
        +addDays(getCurrentDayStart(), 1))
    : null;
  const notes = task.notes || '';
  if (note) return notes ? `${note}\n${notes}` : note;
  return notes || 'You have a task coming up';
}

/**
 * Whether Work mode (`utils/workMode.ts`) has this task's reminders switched off on
 * this device. Sits beside `isWithheld` at every place a reminder is scheduled, and
 * for the same reason: the rebuild only schedules what is wanted, so a reminder
 * already pending when the mode came on is let go of by the cancel loop in
 * `rescheduleAllReminders`, which `useReminderWithholdSync` runs on a change. Local
 * to this device: the phone's own copy of the task keeps reminding.
 */
function silencedByWorkMode(task: Task): boolean {
  return !matchesWorkMode(task, useSettingsStore.getState().workMode);
}

export async function scheduleTaskReminder(task: Task): Promise<void> {
  // Demo tasks are seeded through this same store action, but a real native
  // notification or AlarmKit alarm is a side effect on the device, not on the
  // scratch database demo mode swaps back out — so it must never fire for a
  // task nobody but the demo will ever see again.
  if (isDemoModeActive()) return;
  if (!task.reminderTime || task.completed || task.archived) return;
  // A withheld task (vacation mode hiding it, or a paused project) is held
  // until that lifts; the reschedule pass after that puts a still-future
  // reminder back. Checked through isWithheld rather than the pause alone, as
  // every day-driven pass is (CLAUDE.md, "Visibility model").
  if (isWithheld(task)) return;
  if (silencedByWorkMode(task)) return;
  // A task on a branch that wasn't taken will never be done (Task.answerGate).
  if (isTaskNotNeeded(task)) return;
  let triggerDate = new Date(task.reminderTime);
  if (triggerDate <= new Date()) return;

  // A meeting first, quiet hours second: nudging past a 9am meeting into a
  // 9:15–9:45 quiet-hours window still needs the second push, and applying
  // them in the other order could land a reminder back inside quiet hours
  // with nothing left to defer it again.
  const { calendarReadEnabled, reminderMeetingNudgeEnabled, quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  if (calendarReadEnabled && reminderMeetingNudgeEnabled) {
    const { events, loaded } = useCalendarStore.getState();
    if (loaded) triggerDate = nudgeReminderPastMeeting(triggerDate, events).time;
  }

  // Quiet hours defer rather than drop: a reminder still matters at 7am even
  // if the moment the user asked for it was 3am. (Timer alarms below take the
  // opposite call — see scheduleTimerAlarm.)
  triggerDate = deferPastQuietHours(triggerDate, quietHoursStart, quietHoursEnd);

  if (usesAlarmKit(task)) {
    // Belt-and-suspenders: a reminder that switched from 'alarm' to
    // 'notification' (or vice versa) must never leave a stale entry behind
    // in the backend it no longer uses.
    await Notifications.cancelScheduledNotificationAsync(task.id).catch(() => {});
    // Clear the previous chain before laying down the new one. Shortening a
    // persistent reminder to a plain alarm otherwise leaves rings 1..11 of the
    // old chain scheduled, and they'd ring against a task with nothing left
    // pointing at them — an alarm no cancel path can name is the one failure
    // this feature genuinely cannot ship with.
    await cancelAlarmChain(task.id);

    const title = reminderTitleFor(task);
    const { quietHoursStart: qStart, quietHoursEnd: qEnd } = useSettingsStore.getState();
    const times = alarmChainTimes(triggerDate, ringCountFor(task));
    // Its ringtone, installed first if it's a built-in tone not used yet; the
    // default when there is none or its file can't be had (alarmSounds.ts).
    // A pool picks one for this ring, seeded by the task and its time so the
    // reminder rescheduled on the next launch keeps it.
    const pool = parseSoundPool(task.alarmSoundPool);
    const picked = pool.length > 0 ? pickFromPool(pool, null, seededRandom(`${task.id}|${triggerDate.getTime()}`)) : (task.alarmSound ?? null);
    const sound = await soundFileForAlarm(picked);

    for (let i = 0; i < times.length; i++) {
      // Repeats that run into quiet hours are dropped, not deferred — the
      // opposite call to the first ring above, and the same one
      // scheduleTimerAlarm makes. Deferring them would stack the remainder of
      // the chain onto the window's close, so a 3am chain silenced at 3am
      // would fire its leftover rings back to back at 7am.
      if (isWithinQuietHours(times[i], qStart, qEnd)) break;
      // A task with a mission rings with its mission button, and Stop brings
      // it back until the mission is done (see missions.ts).
      await scheduleNativeAlarm(taskAlarmUuid(task.id, i), times[i], title, nativeMissionForTask(task), sound);
    }
    // And the rings that follow the first, every 30 seconds until the
    // mission is done, so it comes back with nothing pressed (missions.ts).
    // They ignore quiet hours the way a re-armed ring always has: a mission
    // ring that has started ends with the mission.
    const mission = nativeMissionForTask(task);
    if (mission && times.length > 0 && !isWithinQuietHours(times[0], qStart, qEnd)) {
      await armNativeMissionBackups(mission, times[0], taskAlarmUuid(task.id, 0), sound);
    } else {
      await disarmNativeMissionBackups(missionKeyForTask(task.id));
    }
    return;
  }

  await cancelAlarmChain(task.id);
  await disarmNativeMissionBackups(missionKeyForTask(task.id));
  await Notifications.cancelScheduledNotificationAsync(task.id).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: task.id,
    content: {
      title: reminderTitleFor(task),
      body: reminderBodyFor(task),
      data: { taskId: task.id },
      sound: true,
      categoryIdentifier: TASK_REMINDER_CATEGORY,
      // A reminder the user set on this specific task for this specific
      // moment — the one kind in this file that should break through a
      // Focus, per REMINDER_INTERRUPTION_LEVEL's own doc comment.
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

/**
 * Cancel every alarm a task could be holding.
 *
 * Deliberately uninformed: it names all `ALARM_MAX_RINGS` ids without knowing
 * (or being able to know) which kind the reminder was, because the caller
 * usually only has an id — and because the two ways of being wrong are not
 * symmetric. Cancelling an alarm that was never scheduled is a no-op AlarmKit
 * already swallows; *failing* to cancel one leaves a task ringing every five
 * minutes with the task it belonged to already gone. The calls go out together
 * rather than in sequence, and on every platform without AlarmKit the bridge
 * short-circuits before touching native at all, so the loop costs nothing off
 * an iOS 26 device.
 */
async function cancelAlarmChain(taskId: string): Promise<void> {
  await Promise.all(
    alarmChainIds(taskId, ALARM_MAX_RINGS).map(id => cancelNativeAlarm(id).catch(() => {}))
  );
}

export async function cancelTaskReminder(taskId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(taskId).catch(() => {});
  await cancelAlarmChain(taskId);
  await disarmNativeMissionBackups(missionKeyForTask(taskId));
}

// Its own identifier namespace, distinct from the bare task id
// scheduleTaskReminder uses, so a completion timer can never collide with (or
// get silently cancelled by) an ordinary reminder on the same task.
function completionTimerNotificationId(taskId: string): string {
  return `completion-timer-${taskId}`;
}

/**
 * The optional reminder a task can ask for a fixed span after it's completed
 * (see Task.completionTimerMinutes) — "take the iron pill" -> "eat, 2 hours
 * later". Scheduled from the moment of completion, not from the task's own
 * schedule, so it ignores reminderTime/quiet hours entirely: it's a plain
 * kitchen-timer alarm, not a task reminder that happens to be late.
 */
export async function scheduleCompletionTimer(task: Task, completedAt: Date = new Date()): Promise<void> {
  if (isDemoModeActive()) return;
  if (!task.completionTimerMinutes || task.completionTimerMinutes <= 0) return;
  const triggerDate = new Date(completedAt.getTime() + task.completionTimerMinutes * 60000);
  await Notifications.cancelScheduledNotificationAsync(completionTimerNotificationId(task.id)).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: completionTimerNotificationId(task.id),
    content: {
      // A locked project's task is not named here, as in a plain reminder.
      title: maskedOutsideApp(task.projectId, displayTitleFor(task) || 'Task timer', 'Task timer'),
      body: maskedOutsideApp(
        task.projectId,
        task.completionTimerEndNote || `“${displayTitleFor(task) || task.title}” timer is up.`,
        'Your timer is up.',
      ),
      data: { taskId: task.id, completionTimer: true },
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

export async function cancelCompletionTimer(taskId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(completionTimerNotificationId(taskId)).catch(() => {});
}

const MEDICATION_OK_AGAIN_PREFIX = 'medication-ok-';

function medicationOkAgainId(key: string): string {
  return `${MEDICATION_OK_AGAIN_PREFIX}${key}`;
}

/**
 * "You can take it again": the notification a medication's limit can ask for
 * (`MedicationLimit.notify`), fired when the spacing or the 24-hour cap you
 * set next allows a dose. One per medication, replaced on every dose, the way
 * a completion timer is replaced on every completion. Like that timer it
 * ignores quiet hours: it answers a question you asked about a clock, and
 * holding it back would make the answer wrong. Not counted in
 * `nonReminderSlots`, the same as completion timers: there is at most one per
 * medication you set it on.
 */
export async function scheduleMedicationOkAgain(key: string, name: string, at: Date): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(medicationOkAgainId(key)).catch(() => {});
  if (at.getTime() <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: medicationOkAgainId(key),
    content: {
      title: name,
      body: 'The limit you set now allows another dose.',
      data: { medicationOkAgain: key },
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
    },
  });
}

function checkInNotificationId(id: string): string {
  return `check-in-${id}`;
}

/**
 * The question a check-in asks, delivered when its wait is up. Like the "OK
 * again" notification it ignores quiet hours: it was asked for at a specific
 * moment after a dose or a food. One per check-in, with answer buttons.
 */
export async function scheduleCheckIn(checkIn: CheckIn): Promise<void> {
  if (isDemoModeActive()) return;
  const at = new Date(checkIn.dueAt);
  await Notifications.cancelScheduledNotificationAsync(checkInNotificationId(checkIn.id)).catch(() => {});
  if (at.getTime() <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: checkInNotificationId(checkIn.id),
    content: {
      title: checkInTitle(checkIn),
      body: checkInQuestion(checkIn),
      data: { checkInId: checkIn.id },
      categoryIdentifier: CHECK_IN_CATEGORY,
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
    },
  });
}

export async function cancelCheckIn(id: string): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(checkInNotificationId(id)).catch(() => {});
}

// ─── Experiment finish notices ───────────────────────────────────────────────

/** Every finish notice's identifier starts with this, so a sync can find the ones it no longer wants. */
export const EXPERIMENT_NOTICE_PREFIX = 'experiment-end:';

/**
 * When an experiment's finish notice fires, or null when that has passed:
 * the start of your active hours on the logical day after its last day, pushed
 * past quiet hours. That morning is the first moment the whole stretch can be
 * read, and the start of active hours is when you are up to read it.
 */
export function experimentNoticeAt(
  experiment: Pick<Experiment, 'startDate' | 'endDate'>,
  now: Date,
  settings: { dayResetTime: string; activeHoursStart: string; quietHoursStart: string | null; quietHoursEnd: string | null },
): Date | null {
  const noticeKey = experimentNoticeDayKey(experiment);
  // Planned and open-ended ones have no last day, so nothing to announce yet.
  if (!noticeKey) return null;
  const dayStart = taskDayStart(new Date(`${noticeKey}T00:00:00`), settings.dayResetTime);
  const at = deferPastQuietHours(
    onLogicalDay(dayStart, settings.activeHoursStart),
    settings.quietHoursStart,
    settings.quietHoursEnd,
  );
  return at.getTime() > now.getTime() ? at : null;
}

/**
 * Lays down one finish notice per experiment still to finish, and cancels
 * every other one this kind scheduled: a deleted experiment, one moved
 * earlier, or one that came in by sync from another phone. The experiments
 * sync, so each phone schedules its own from the rows it holds rather than
 * relying on the phone it was started on.
 *
 * Not counted against `MAX_PENDING_REMINDERS`, like a check-in: one per
 * experiment, and there are a handful.
 */
export async function syncExperimentNotices(experiments: readonly Experiment[]): Promise<void> {
  // A demo session's experiments are fiction; a notice about one would be a
  // claim about the real person's health on their lock screen.
  if (isDemoModeActive()) return;
  const { dayResetTime, activeHoursStart, quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  const now = new Date();
  const wanted = new Set<string>();
  for (const experiment of experiments) {
    const identifier = `${EXPERIMENT_NOTICE_PREFIX}${experiment.id}`;
    await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => {});
    const at = experimentNoticeAt(experiment, now, { dayResetTime, activeHoursStart, quietHoursStart, quietHoursEnd });
    if (!at) continue;
    wanted.add(identifier);
    const { title, body } = experimentNoticeContent(experiment.label);
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title, body, data: { experimentId: experiment.id }, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    }).catch(() => {});
  }
  const pending = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  for (const request of pending) {
    if (request.identifier.startsWith(EXPERIMENT_NOTICE_PREFIX) && !wanted.has(request.identifier)) {
      await Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => {});
    }
  }
}

export async function cancelMedicationOkAgain(key: string): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(medicationOkAgainId(key)).catch(() => {});
}

/** Drops the "OK again" notification of every medication not in `keep`: one renamed, or whose limit went, on another device. */
export async function cancelMedicationOkAgainExcept(keep: ReadonlySet<string>): Promise<void> {
  if (isDemoModeActive()) return;
  const wanted = new Set([...keep].map(medicationOkAgainId));
  const pending = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  const stale = pending.map(n => n.identifier).filter(id => id.startsWith(MEDICATION_OK_AGAIN_PREFIX) && !wanted.has(id));
  await Promise.all(stale.map(id => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
}

// One fixed id: only one fast runs at a time, and scheduling replaces it.
const FAST_GOAL_ID = 'fast-goal';

/**
 * The notice that a running fast has reached its goal (src/utils/fasting.ts).
 * Rings through quiet hours, like the medication notice above it, because it
 * answers a question the person asked about a clock. Neutral by design: it
 * says the goal was reached and nothing about what to do next.
 */
export async function scheduleFastGoal(goalHours: number, at: Date): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(FAST_GOAL_ID).catch(() => {});
  if (at.getTime() <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: FAST_GOAL_ID,
    content: {
      title: 'Fasting goal reached',
      body: `It has been ${goalHours} ${goalHours === 1 ? 'hour' : 'hours'} since your fast started.`,
      data: { fastGoal: true },
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
}

export async function cancelFastGoal(): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(FAST_GOAL_ID).catch(() => {});
}

const playTimeUpId = (unlockId: string) => `play-time-up-${unlockId}`;

/**
 * The notice that an unlock's play time for the day is used up
 * (src/utils/rewardUnlocks.ts). One per unlock, replaced on every start, stop
 * or added time. Rings through quiet hours like the fast's goal above it: it
 * answers a clock the person started. It enforces nothing; the console is
 * out of the app's reach.
 */
export async function schedulePlayTimeUp(unlockId: string, title: string, at: Date): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(playTimeUpId(unlockId)).catch(() => {});
  if (at.getTime() <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: playTimeUpId(unlockId),
    content: {
      title: `${title} time is up`,
      body: 'That is the time you set for today.',
      data: { playTimeUp: unlockId },
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
}

export async function cancelPlayTimeUp(unlockId: string): Promise<void> {
  if (isDemoModeActive()) return;
  await Notifications.cancelScheduledNotificationAsync(playTimeUpId(unlockId)).catch(() => {});
}

// iOS caps pending local notification requests at 64.
export const MAX_PENDING_REMINDERS = 64;

/**
 * Every reminder still ahead of `now`, soonest first — uncapped.
 *
 * Split out from rescheduleAllReminders so Settings can count what the user
 * asked for against what iOS will actually hold, without re-deriving the rule
 * and drifting from it.
 */
export function upcomingReminders(tasks: Task[], now: Date = new Date()): Task[] {
  return tasks
    .filter(t => t.reminderTime && !t.completed && !t.archived && !isWithheld(t) && !silencedByWorkMode(t) && !isTaskNotNeeded(t) && new Date(t.reminderTime) > now)
    .sort((a, b) => new Date(a.reminderTime!).getTime() - new Date(b.reminderTime!).getTime());
}

/**
 * The other things `rescheduleAllReminders` puts in the 64-slot queue, so the
 * reminders can be given what's actually left rather than the whole cap.
 *
 * Reminders are the one elastic kind here: there can be hundreds of them, the
 * furthest-out ones are the right thing to lose, and Settings already has a
 * line telling the user when some will not fire. Every kind below is either a
 * singleton or bounded by something the user is actively doing, so each one
 * gets its slot and the reminders divide the remainder.
 *
 * **Each count comes from the same predicate its scheduler uses**, not from a
 * re-derivation of it — `quotaNudgeInstants`, `timerAlarmTrigger`,
 * `agendaRequest`, `tripReminderTrigger` and `eventReminderTrigger` are each
 * shared with the function that does the scheduling. That is the whole point:
 * the previous arithmetic reserved a flat `MAX_QUOTA_NUDGES_AHEAD` per nudging
 * task, which over-charged every run whose instants fell in quiet hours, every
 * run already part-way through its day, and every task hidden for a vacation
 * (`quotaNudgeTasks` doesn't filter those, and `scheduleQuotaNudges` refuses
 * them) — so a task holding one pending nudge reserved six, and five reminders
 * that would have fit were dropped instead.
 *
 * **Two kinds are deliberately outside this**, because they are scheduled
 * outside the rebuild — by `useFocusStore` and `useStepTimerStore`, which this
 * file must not import for the same reason it takes `trip` and `eventReminders`
 * as raw fields. Both are small (a focus session has one step alarm at a time)
 * and both fire in minutes rather than days, so leaving them uncounted costs at
 * most a handful of slots at the far end of the queue. Named here rather than
 * reserved for with a guessed constant.
 *
 * **`nudges` is each run's floor only.** The rest of a run is handed out by
 * `planNudgeExtension` from what the reminders leave, after them rather than
 * before, so it can never be what pushes a reminder out and has no place in a
 * count of what the reminders don't get.
 */
export interface NonReminderSlots {
  nudges: number;
  timerAlarms: number;
  dailyAgenda: number;
  transitHeadsUp: number;
  tripReminder: number;
  eventReminders: number;
  /** Every slot above, and so what the reminders don't get. */
  total: number;
}

/** The trip/event inputs `rescheduleAllReminders` already takes, for the count. */
export interface ReminderBudgetExtras {
  trip?: { shopId: string | null; startedAt: string | null; shops: readonly Shop[] };
  eventReminders?: readonly EventReminder[];
}

export function nonReminderSlots(
  tasks: Task[],
  now: Date = new Date(),
  extras?: ReminderBudgetExtras
): NonReminderSlots {
  const { quietHoursStart, quietHoursEnd } = useSettingsStore.getState();

  const nudges = quotaNudgeTasks(tasks).reduce(
    (n, task) => n + quotaNudgeInstants(task, now).length,
    0
  );
  const timerAlarms = tasks.filter(t => timerAlarmTrigger(t, now) !== null).length;
  const dailyAgenda = agendaRequest(tasks, now) ? 1 : 0;
  const transitHeadsUp = headsUpRequest(tasks, now) ? 1 : 0;
  const tripReminder =
    tripReminderTrigger(extras?.trip?.shopId ?? null, extras?.trip?.startedAt ?? null,
      extras?.trip?.shops ?? [], now) ? 1 : 0;
  const eventReminders = (extras?.eventReminders ?? []).filter(
    r => eventReminderTrigger(r, now, quietHoursStart, quietHoursEnd) !== null
  ).length;

  return {
    nudges,
    timerAlarms,
    dailyAgenda,
    transitHeadsUp,
    tripReminder,
    eventReminders,
    total: nudges + timerAlarms + dailyAgenda + transitHeadsUp + tripReminder + eventReminders,
  };
}

export interface PendingReminderStats {
  /** Upcoming reminders the user has actually asked for. */
  wanted: number;
  /** How many of those iOS will hold — the rest are silently never scheduled. */
  scheduled: number;
  /** wanted − scheduled: reminders that will not fire, and used to say so. */
  dropped: number;
}

/**
 * What the reminder queue looks like against the OS cap.
 *
 * The scheduler drops the furthest-out reminders when there are more than the
 * cap, which is the right call — nearer ones matter sooner — but it happens
 * silently, so a user with 80 future reminders has 16 that will never fire and
 * nothing anywhere tells them.
 *
 * `extras` is optional and mirrors `rescheduleAllReminders`' own optional
 * fields: a caller that has the active trip and the event reminders in hand
 * (Settings does) gets the exact number, and one that doesn't still gets a
 * count that's right about every task-derived kind.
 */
export function pendingReminderStats(
  tasks: Task[],
  now: Date = new Date(),
  extras?: ReminderBudgetExtras
): PendingReminderStats {
  // AlarmKit alarms don't compete for the 64-notification OS cap — they're a
  // separate subsystem from UNUserNotificationCenter — so they're excluded
  // from the count Settings shows against that cap.
  const wanted = upcomingReminders(tasks, now).filter(t => !usesAlarmKit(t)).length;
  // Everything else in the queue is counted against the cap *before* the
  // reminders, matching the order rescheduleAllReminders lays them down in, so
  // the "N reminders won't fire" line in Settings stays true rather than
  // reporting a budget the rest of the queue has already spent.
  const scheduled = Math.min(
    wanted,
    Math.max(0, MAX_PENDING_REMINDERS - nonReminderSlots(tasks, now, extras).total)
  );
  return { wanted, scheduled, dropped: wanted - scheduled };
}

export async function rescheduleAllReminders(
  tasks: Task[],
  // Optional and destructured to plain fields (not a Shop-store read) for the
  // same reason rescheduleTripReminder takes them raw: this file must not
  // import useGroceryStore. Omitted entirely, every existing caller (and
  // every test) still gets the right behavior — no active trip, so the
  // reminder is simply left cancelled.
  trip?: { shopId: string | null; startedAt: string | null; shops: readonly Shop[] },
  // Same reasoning, same shape: raw reminders rather than a useEventReminderStore
  // read, so this file never has to import that store either.
  eventReminders?: readonly EventReminder[]
): Promise<void> {
  const now = new Date();

  const upcoming = upcomingReminders(tasks, now);

  // AlarmKit is a separate subsystem from the UNUserNotificationCenter every
  // other kind in this file schedules against, with no equivalent
  // pending-request cap, so every AlarmKit task reschedules from the full,
  // uncapped list rather than sharing the 64-slot budget below.
  for (const task of upcoming) {
    if (usesAlarmKit(task)) await scheduleTaskReminder(task);
  }

  // Everything else first, then reminders against what's left of the budget.
  // The order is the priority call and it's deliberate: a nudge is the next
  // twenty minutes, a timer alarm is the next five, and a reminder further down
  // a 64-deep queue is days out — so the furthest-out reminders are the right
  // thing to lose. pendingReminderStats counts the same kinds in the same
  // order, so Settings reports the same budget this spends.
  //
  // The budget is taken before any of it is laid down rather than tallied as it
  // goes, because the reminders have to be *sliced* to fit and that needs the
  // number up front. nonReminderSlots asks each kind's own trigger function, so
  // the two can't disagree about what a kind will actually schedule.
  const slots = nonReminderSlots(tasks, now, { trip, eventReminders });

  const reminderBudget = Math.max(0, MAX_PENDING_REMINDERS - slots.total);
  const budgeted = upcoming.filter(t => !usesAlarmKit(t)).slice(0, reminderBudget);

  // Then whatever is still free goes to the pace runs' later nudges, less the
  // headroom kept for what is scheduled between rebuilds. Only after the
  // reminders have been sliced, so a reminder that fit before this existed
  // still fits: the extension spends slack, never a slot anything else wanted.
  // Replaced wholesale, so a run that lost its extension (a crowded queue, a
  // completed task) doesn't keep a reach this rebuild didn't give it.
  const slack = MAX_PENDING_REMINDERS - NUDGE_EXTENSION_HEADROOM - slots.total - budgeted.length;
  const plan = planNudgeExtension(tasks, now, slack);
  nudgeAheadByTask.clear();
  plan.forEach((ahead, id) => nudgeAheadByTask.set(id, ahead));

  for (const task of quotaNudgeTasks(tasks)) {
    await scheduleQuotaNudges(task, now, plan.get(task.id) ?? MAX_QUOTA_NUDGES_AHEAD);
  }

  for (const task of budgeted) await scheduleTaskReminder(task);

  // A task that is withheld now (vacation mode, a paused project) or no longer
  // needed is left out of `upcoming`, so nothing above touches the reminder it
  // had pending, and with no blanket cancel up top that one would still fire.
  // Let go of it by identifier, the way every other kind here is.
  if (!isDemoModeActive()) {
    for (const task of tasks) {
      if (!task.reminderTime || task.completed || task.archived) continue;
      if (isWithheld(task) || isTaskNotNeeded(task) || silencedByWorkMode(task)) await cancelTaskReminder(task.id);
    }
  }

  // Every kind this function schedules is now namespaced and cancelled on its
  // own terms rather than through a blanket `cancelAllScheduledNotificationsAsync`
  // up top: AlarmKit and budgeted reminders just above rebuild by identifier
  // (the bare task id, self-replacing), pace nudges under a `pace:` prefix
  // (cancelQuotaNudges), timer alarms under a `timer:` prefix (swept below —
  // see cancelAllTimerAlarms), the daily agenda and trip reminder under their
  // own fixed ids (cancelled inside scheduleDailyAgenda/rescheduleTripReminder
  // themselves), and calendar-event reminders under an `event-reminder:<key>`
  // id (rescheduleAllEventReminders below). Nothing here depends on any other
  // kind's cancel, which is the point: a sixth kind is one more function, not
  // an edit to a shared teardown no test would catch omitting.
  await rescheduleAllTimerAlarms(tasks);
  await rescheduleAllPlaceReminders(tasks);
  await scheduleDailyAgenda(tasks);
  await scheduleTransitHeadsUp(tasks);
  await rescheduleTripReminder(trip?.shopId ?? null, trip?.startedAt ?? null, trip?.shops ?? []);
  await rescheduleAllEventReminders(eventReminders ?? []);
}

// ─── Place reminders ─────────────────────────────────────────────────────────

/**
 * Arms the reminders at a place (src/utils/placeReminders.ts) that should be
 * pending, and cancels the rest. Their own namespace (`place:`), scheduled by
 * the system's location trigger through todo-eventkit-bridge rather than
 * expo-notifications, which has no schedulable location trigger. A build
 * without the native function arms nothing.
 */
export async function rescheduleAllPlaceReminders(tasks: readonly Task[]): Promise<void> {
  if (isDemoModeActive()) return;
  let bridge: typeof import('todo-eventkit-bridge');
  try {
    bridge = require('todo-eventkit-bridge') as typeof import('todo-eventkit-bridge');
  } catch {
    return;
  }
  if (!bridge.canSchedulePlaceNotifications()) return;
  // Required here rather than imported: savedPlaces reads the settings table,
  // and this file is loaded by tests and the widget path with no database.
  const { readSavedPlaces } = require('./savedPlaces') as typeof import('./savedPlaces');
  const wanted = wantedPlaceReminders(
    tasks as Task[],
    readSavedPlaces(),
    task => !isWithheld(task) && !silencedByWorkMode(task) && !isHeldBack(task) && !isTaskNotNeeded(task) && hasDayArrived(task),
  );
  const pending = await bridge.pendingNotificationIds(PLACE_REMINDER_PREFIX);
  await bridge.cancelPlaceNotifications(placeRemindersToCancel(pending, wanted));
  for (const reminder of wanted) await bridge.schedulePlaceNotification(reminder);
}

// ─── Daily agenda ────────────────────────────────────────────────────────────

// Namespaced like the timer alarms, and a fixed id rather than a per-day one:
// scheduling the agenda always replaces the pending one instead of stacking a
// second copy behind it.
const DAILY_AGENDA_ID = 'daily-agenda';

/**
 * Schedules the next morning's summary, replacing any pending one.
 *
 * **Only ever the next one.** A repeating trigger can't carry a body that
 * changes between scheduling and firing, and the count is the whole point of
 * the notification — so this reschedules from live tasks every time reminders
 * are rebuilt, and each firing covers exactly one day. The trade is that an
 * app left unopened past the next agenda stops sending them until it's opened
 * again, which is the right way round: a summary that's silently weeks stale
 * is worse than no summary.
 *
 * Nothing is scheduled for a day with nothing on it (see agendaBody) — a daily
 * notification that fires on empty days is the one people turn off.
 */
/**
 * When the next agenda would fire and what it would say, or null for the days
 * it stays silent on. Shared with `nonReminderSlots` so the budget and the
 * scheduler agree about whether the agenda is spending a slot at all — an
 * agenda switched off, or one whose day has nothing on it, costs nothing and
 * must not be reserved for.
 */
function agendaRequest(
  tasks: Task[], now: Date,
): { when: Date; body: string; spoken: string | null } | null {
  const {
    dailyAgendaEnabled, dailyAgendaTime, dayResetTime, quietHoursStart, quietHoursEnd,
    calendarReadEnabled, use24HourTime, kitchenEnabled,
  } = useSettingsStore.getState();
  if (!dailyAgendaEnabled) return null;

  // Held to the end of quiet hours, like every other thing this file schedules.
  // The agenda was the one exception, and the default settings walk straight
  // into it: "Match my awake hours" writes the window as 22:00 to 08:00 and the
  // agenda's own default is 08:00, so it clears the window by a single minute
  // and any earlier time the user picks fires inside it.
  //
  // Deferred rather than suppressed, which is the choice a reminder makes
  // rather than the one a timer alarm makes: an agenda is a summary of the day
  // ahead, so it is still worth having at the moment you are up, where a nudge
  // whose moment has passed is not. Deferring before the body is built rather
  // than after is what keeps the counts about the day it actually arrives on.
  const when = deferPastQuietHours(
    nextAgendaTime(now, dailyAgendaTime), quietHoursStart, quietHoursEnd,
  );
  // Withheld tasks (vacation, a paused project) and ones waiting on something
  // are filtered here rather than inside agendaCounts, which stays free of
  // store reads so it can be tested directly. Neither can be done today, so
  // counting them "due" and then "carried over" every morning was noise.
  // Finished rows go first for cost alone: agendaCounts skips them anyway.
  const counts = agendaCounts(tasks.filter(t => !t.completed && !isWithheld(t) && !silencedByWorkMode(t) && !isHeldBack(t)), when, dayResetTime);
  // The day's meetings, when the calendar was read for it; a day it wasn't
  // read for says nothing about meetings rather than claiming none.
  if (calendarReadEnabled) {
    const { events, loaded, windowStart, windowEnd } = useCalendarStore.getState();
    const dayStart = getDayStart(when, dayResetTime);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    if (loaded && calendarCovers(windowStart, windowEnd, dayStart, dayEnd)) {
      counts.meetings = agendaMeetings(events, dayStart, dayEnd);
    }
  }
  // Names rather than counts, read for the same logical day. The meal plan is
  // left out entirely with the kitchen switched off, the way every other
  // kitchen surface is; dayKeyOf the logical day's start, since a meal's date
  // is a plain day key (MealPlanEntry.date).
  //
  // The three stores are required here rather than imported, the way
  // healthWorkoutSync reaches its store: each opens the database, and this file
  // is imported for its pure helpers by far more than schedules an agenda.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useMealPlanStore } = require('../store/useMealPlanStore') as typeof import('../store/useMealPlanStore');
  const { useRecipeStore } = require('../store/useRecipeStore') as typeof import('../store/useRecipeStore');
  const { usePersonStore } = require('../store/usePersonStore') as typeof import('../store/usePersonStore');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const agendaDay = getDayStart(when, dayResetTime);
  const mealPlan = useMealPlanStore.getState();
  if (kitchenEnabled && mealPlan.initialized) {
    counts.dinners = agendaDinners(mealPlan.entriesForDayLive(dayKeyOf(agendaDay)), useRecipeStore.getState().recipes);
  }
  counts.birthdays = agendaBirthdays(usePersonStore.getState().people, agendaDay);
  const body = agendaBody(counts, use24HourTime);
  // Composed here and carried on the notification rather than recomputed when
  // it is tapped, which is what makes the spoken line trustworthy: it says what
  // this notification said, about the day this notification was for. A handler
  // that re-counted would be reading whatever the store held at the moment of
  // the tap — possibly empty, since a tap is also a cold launch — and would
  // drift from the words on screen the moment anything was ticked off between
  // the notification arriving and somebody reaching the phone.
  const spoken = agendaSpokenBody(counts, use24HourTime);
  return body ? { when, body, spoken } : null;
}

export async function scheduleDailyAgenda(tasks: Task[]): Promise<void> {
  await cancelDailyAgenda();
  if (isDemoModeActive()) return;

  const request = agendaRequest(tasks, new Date());
  if (!request) return;

  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_AGENDA_ID,
    content: {
      title: 'Today',
      body: request.body,
      // agendaSpoken rides along so a tap can read it out without recomputing
      // (see agendaRequest). Null is a real value here rather than an omission:
      // the two bodies can disagree about emptiness in principle, and a handler
      // that fell back to the written body would speak a middle dot.
      data: { dailyAgenda: true, agendaSpoken: request.spoken },
      sound: true,
      interruptionLevel: NUDGE_INTERRUPTION_LEVEL,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: request.when },
  });
}

export async function cancelDailyAgenda(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(DAILY_AGENDA_ID).catch(() => {});
}

// ─── Subway heads-up ─────────────────────────────────────────────────────────

// A fixed id, like the daily agenda: scheduling replaces the pending one.
const TRANSIT_HEADS_UP_ID = 'transit-heads-up';

/**
 * What the next evening heads-up would say and when it lands, `'keep'` for a
 * moment the feed hasn't been read yet, or null for no notice.
 *
 * **`'keep'` is what stops a launch erasing a good notice.** The snapshot lives
 * in memory (`useTransitStore`), so a cold start, and every background run
 * iOS gives the app, begins with none. Rebuilding from nothing would cancel
 * the notice a foreground session scheduled hours earlier, and the evening
 * after an app was left closed all day would have none. With no snapshot the
 * pending notice is left exactly as it is, and the next foreground read
 * replaces it with one built from the feed.
 *
 * **Only the next one**, for the agenda's reason: its text is worked out
 * when it is scheduled, so each firing covers one day and an app left closed
 * for days stops sending, which beats sending a stale one.
 */
function headsUpRequest(
  tasks: Task[], now: Date,
): { when: Date; title: string; body: string } | 'keep' | null {
  const settings = useSettingsStore.getState();
  if (!settings.transitHeadsUp || !settings.transitAlerts || settings.transitLines.length === 0) return null;
  const snapshot = useTransitStore.getState().snapshot;
  if (!snapshot) return 'keep';

  const target = nextAgendaTime(now, settings.transitHeadsUpTime);
  const when = deferPastQuietHours(target, settings.quietHoursStart, settings.quietHoursEnd);
  // The logical day the notice is sent on, then the one after it: the day it
  // is about. A time past midnight but before the day resets is still the day
  // before, so "tomorrow" is counted from the logical day, not the calendar.
  const sentOn = getDayStart(target, settings.dayResetTime);
  const dayStart = addDays(sentOn, 1);
  const dayEnd = addDays(sentOn, 2);
  const arrivesOn = getDayStart(when, settings.dayResetTime);
  const notice = headsUpNotice({
    tasks,
    snapshot,
    lineKeys: settings.transitLines,
    nowMs: now.getTime(),
    dayStartMs: +dayStart,
    dayEndMs: +dayEnd,
    liveUntilMs: +dayStart,
    morningOnly: settings.transitHeadsUpMorningOnly,
    // Quiet hours can hold it into the day it is about, and "tomorrow" would
    // then be wrong on arrival.
    dayWord: +arrivesOn >= +dayStart ? 'today' : 'tomorrow',
    formatTime: date => formatTimeOfDay(date, settings.use24HourTime),
  });
  return notice ? { when, ...notice } : null;
}

/**
 * Schedules the next evening notice about planned subway work on the person's
 * lines, replacing any pending one. See `headsUpRequest` for when it leaves the
 * pending one alone.
 */
export async function scheduleTransitHeadsUp(tasks: Task[]): Promise<void> {
  // Nothing at all, cancelling included: the pending notice was built from the
  // real tasks and feed, and a demo session's invented ones must not erase it.
  if (isDemoModeActive()) return;
  const request = headsUpRequest(tasks, new Date());
  if (request === 'keep') return;
  await cancelTransitHeadsUp();
  if (!request) return;

  await Notifications.scheduleNotificationAsync({
    identifier: TRANSIT_HEADS_UP_ID,
    content: {
      title: request.title,
      body: request.body,
      data: { transitHeadsUp: true },
      sound: true,
      // Not `passive` like the agenda: this one was switched on to be told, at a
      // time the person chose, so it is allowed to light the screen.
      interruptionLevel: 'active' as const,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: request.when },
  });
}

export async function cancelTransitHeadsUp(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(TRANSIT_HEADS_UP_ID).catch(() => {});
}

// ─── Look-away countdown ─────────────────────────────────────────────────────

// A single fixed id: a countdown is seconds long, so there is only ever one.
const LOOK_AWAY_END_ID = 'look-away-end';

/**
 * The chime for a look-away countdown's last second, for a phone put down or
 * locked once it started. With the app in front the card chimes itself and
 * `isRedundantInForeground` keeps this one off the screen. Quiet hours suppress
 * it, like a timer alarm: nothing in them is scheduled.
 */
export async function scheduleLookAwayEnd(endsAt: Date): Promise<void> {
  await cancelLookAwayEnd();
  if (isDemoModeActive()) return;
  const { quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  if (isWithinQuietHours(endsAt, quietHoursStart, quietHoursEnd)) return;
  await Notifications.scheduleNotificationAsync({
    identifier: LOOK_AWAY_END_ID,
    content: {
      title: 'Break over',
      body: 'You can look back at the screen.',
      data: { lookAwayEnd: true },
      sound: true,
      interruptionLevel: 'active',
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: endsAt },
  });
}

export async function cancelLookAwayEnd(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(LOOK_AWAY_END_ID).catch(() => {});
}

// Timer alarms are namespaced away from reminders, which use the bare task id as
// their identifier. Sharing the id would mean any title/notes edit — which
// cancels and reschedules the reminder — silently destroying a running timer's
// alarm along the way.
const timerAlarmId = (taskId: string): string => `timer:${taskId}`;

/**
 * Fire a local notification when a timed task's countdown runs out, so the user
 * doesn't have to sit watching it. Scheduled against the remaining time, so it
 * lands correctly whether the timer was just started or resumed part-way.
 */
/**
 * When a task's timer alarm would fire, or null if it wouldn't. Shared with
 * `nonReminderSlots`, so a paused timer, one already up, and one landing inside
 * quiet hours all cost the budget nothing — the same three refusals the
 * scheduler below makes.
 */
function timerAlarmTrigger(task: Task, now: Date): Date | null {
  if (task.completed || task.archived) return null;
  if (!isTimedTask(task) || !isTimerRunning(task)) return null;

  const remaining = timerRemaining(task);
  if (remaining <= 0) return null; // already up — the row shows it as ready on sight

  const triggerDate = new Date(now.getTime() + remaining * 1000);

  // Quiet hours suppress rather than defer here, unlike scheduleTaskReminder:
  // a finished timer's "ready to complete" is stale by the time the window
  // ends, and a stack of them all landing at 7am is worse than none.
  const { quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  if (isWithinQuietHours(triggerDate, quietHoursStart, quietHoursEnd)) return null;

  return triggerDate;
}

export async function scheduleTimerAlarm(task: Task): Promise<void> {
  if (isDemoModeActive()) return;
  await cancelTimerAlarm(task.id);

  const triggerDate = timerAlarmTrigger(task, new Date());
  if (!triggerDate) return;

  await Notifications.scheduleNotificationAsync({
    identifier: timerAlarmId(task.id),
    content: {
      title: 'Time’s up',
      // A target's countdown is for one unit, and tapping it logs one rather
      // than completing the task, so it can't say "complete".
      body: isQuotaTask(task)
        ? `${maskedOutsideApp(task.projectId, displayTitleFor(task) || 'Your task', 'Your task')} is ready to log`
        : `${maskedOutsideApp(task.projectId, displayTitleFor(task) || 'Your task', 'Your task')} is ready to complete`,
      data: { taskId: task.id },
      sound: true,
      // A countdown the user started and is waiting on, same urgency as a
      // reminder — see REMINDER_INTERRUPTION_LEVEL.
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

export async function cancelTimerAlarm(taskId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(timerAlarmId(taskId)).catch(() => {});
}

/**
 * Every `timer:`-prefixed alarm actually pending, cancelled outright.
 *
 * `cancelTimerAlarm` above already runs at every point a task's timer stops
 * (pause, complete, delete, archive — see the call sites in useTaskStore), so
 * in the ordinary course of a session nothing here is ever stale. This exists
 * for `rescheduleAllTimerAlarms`'s one caller, the full-rebuild that runs once
 * at launch: it has to account for whatever the OS still holds from the
 * previous session, and unlike a per-task id there's no fixed identifier to
 * cancel by, so the prefix has to be swept rather than named.
 */
async function cancelAllTimerAlarms(): Promise<void> {
  const pending = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  const ids = pending.map(n => n.identifier).filter(id => id.startsWith('timer:'));
  await Promise.all(ids.map(id => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
}

// ─── Focus session steps ─────────────────────────────────────────────────────

// One id, because there is only ever one session and only ever one step of it
// running: scheduling always replaces whatever was pending rather than
// stacking a second chime behind it. Namespaced away from reminders and timer
// alarms for the reason the timer's own note gives.
const FOCUS_STEP_ALARM_ID = 'focus-step';

/**
 * Chime when the current focus step runs out, so nobody has to sit watching a
 * countdown.
 *
 * Scheduled against what's *left* of the step rather than its full length, so
 * it lands correctly whether the step just started, was resumed part-way, or
 * had time added to it. `session` is nullable and a null cancels: every write
 * in `useFocusStore` funnels through here, including the one that ends the
 * session, so there's no separate path that has to remember to clean up.
 *
 * The chime never advances anything. It says the step is up; the session waits
 * where it is until the user moves it on (see the note in utils/focusPlan.ts).
 */
export async function scheduleFocusStepAlarm(session: FocusSession | null): Promise<void> {
  if (isDemoModeActive()) return;
  await cancelFocusStepAlarm();
  if (session === null || isFocusSessionFinished(session)) return;
  // A paused session has no end time to fire at. Resuming reschedules.
  if (!isFocusRunning(session)) return;

  const step = currentFocusStep(session);
  if (!step) return;
  const remaining = focusStepRemaining(session);
  if (remaining <= 0) return; // already up — the session shows it as ready on sight

  const triggerDate = new Date(Date.now() + remaining * 1000);

  // Suppressed rather than deferred inside quiet hours, exactly as
  // scheduleTimerAlarm is: "your break is over" delivered at 7am, hours after
  // the fact, is noise rather than information.
  const { quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  if (isWithinQuietHours(triggerDate, quietHoursStart, quietHoursEnd)) return;

  const isRest = step.kind === 'rest';
  const nextIsRest = session.steps[session.stepIndex + 1]?.kind === 'rest';
  await Notifications.scheduleNotificationAsync({
    identifier: FOCUS_STEP_ALARM_ID,
    content: {
      title: isRest ? 'Break’s over' : 'Time’s up',
      body: isRest
        ? 'Back to it.'
        : nextIsRest
          ? 'That stretch is done. Take your break.'
          : 'That stretch is done.',
      data: { focusSessionId: session.id },
      sound: true,
      // Mid-session and actively waiting on this step to end — see
      // REMINDER_INTERRUPTION_LEVEL.
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

export async function cancelFocusStepAlarm(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(FOCUS_STEP_ALARM_ID).catch(() => {});
}

// One id for the same reason the step chime has one: one session, one next
// meeting, and rescheduling replaces rather than stacks.
const FOCUS_MEETING_ID = 'focus-meeting';

/**
 * A heads-up shortly before the next meeting while a focus session is on
 * (`focusMeetingHeadsUp`), paused or running, since a paused session is still
 * one you mean to get back to. Rescheduled on every session write, beside the
 * step chime, and a null or finished session cancels it.
 *
 * Gated like every calendar reader: reading on, and the last read succeeded.
 * Suppressed inside quiet hours, as the step chime is.
 */
export async function scheduleFocusMeetingHeadsUp(session: FocusSession | null): Promise<void> {
  if (isDemoModeActive()) return;
  await cancelFocusMeetingHeadsUp();
  if (session === null || isFocusSessionFinished(session)) return;
  const { calendarReadEnabled, quietHoursStart, quietHoursEnd, use24HourTime } = useSettingsStore.getState();
  if (!calendarReadEnabled) return;
  const { events, loaded } = useCalendarStore.getState();
  if (!loaded) return;

  const headsUp = focusMeetingHeadsUp(events, new Date());
  if (!headsUp || isWithinQuietHours(headsUp.at, quietHoursStart, quietHoursEnd)) return;

  const time = formatTimeOfDay(headsUp.startsAt, use24HourTime);
  await Notifications.scheduleNotificationAsync({
    identifier: FOCUS_MEETING_ID,
    content: {
      title: 'Meeting soon',
      body: headsUp.title ? `“${headsUp.title}” starts at ${time}.` : `A calendar event starts at ${time}.`,
      data: { focusSessionId: session.id },
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: headsUp.at },
  });
}

export async function cancelFocusMeetingHeadsUp(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(FOCUS_MEETING_ID).catch(() => {});
}

// ─── Daily-target pace nudges ────────────────────────────────────────────────

// One id per instant, namespaced away from every other kind here. The index is
// the position in the day's grid rather than a timestamp, so rescheduling the
// same run overwrites its own pending requests instead of stacking a second
// set behind them.
const quotaNudgeId = (taskId: string, index: number): string => `pace:${taskId}:${index}`;

/**
 * How many of a run's nudges are always held pending: the floor every run gets
 * whatever else is in the queue.
 *
 * iOS holds 64 local notification requests in total (MAX_PENDING_REMINDERS),
 * and a run at a 20-minute cadence across a working day wants 24 on its own.
 * Handing one task a third of the budget *ahead of* the reminders would
 * silently starve the reminders the user actually set on real tasks, so only
 * the next few are guaranteed and charged before them (`nonReminderSlots`).
 *
 * **The rest of the run gets whatever the reminders leave** (#2203). Six alone
 * meant a phone left alone for two hours stopped being nudged after the sixth,
 * which is exactly the case the feature exists for: a routine you're meant to be
 * interrupted by is one you are by definition not opening the app to check. So
 * the rebuild hands a run's later instants the slots nothing else wanted
 * (`planNudgeExtension`), and only once every reminder that fits has been given
 * its slot. A crowded queue still falls back to six, topped up at the next
 * foreground or background run; a quiet one carries the whole day.
 */
export const MAX_QUOTA_NUDGES_AHEAD = 6;

/**
 * Slots the rebuild never hands to a run's extra nudges, kept for what gets
 * scheduled between rebuilds without asking it: a reminder set mid-session
 * (`scheduleTaskReminder` adds one without a rebuild), a cooking step timer, a
 * focus step alarm and its meeting heads-up, a completion timer, a medication's
 * "OK again", a look-away countdown's end chime. A run's extension is a nicety and those are not, so a queue filled
 * to the cap with nudges would be the extension spending a slot it was only
 * borrowing. Eight covers a session's worth with room over.
 */
export const NUDGE_EXTENSION_HEADROOM = 8;

/**
 * How many grid positions each run was given at the last rebuild, for the
 * per-task reschedules between rebuilds (an edit to the run's title, window or
 * count). Without it the first such edit would cut an extended run back to six
 * until the next rebuild, which is the very gap the extension closes.
 *
 * Reusing the number is budget-safe to within the headroom: a reschedule cancels
 * the run's own requests before laying any down and looks at no more grid
 * positions than the rebuild planned. The one way it can hold more than it was
 * charged is a position quiet hours dropped at the rebuild landing outside them
 * from a later `now`, the same slack the floor has always had, and
 * `NUDGE_EXTENSION_HEADROOM` is what absorbs it. Process memory only, on
 * purpose: a cold launch runs the rebuild, which writes it afresh.
 */
const nudgeAheadByTask = new Map<string, number>();

export async function cancelQuotaNudges(taskId: string): Promise<void> {
  // The floor's ids are named outright, and anything past them is swept by
  // prefix, because a run's extension is sized per rebuild and there is no
  // fixed last id to name: a run extended in a previous session, then completed
  // in this one, still holds positions this process never laid down. The colon
  // after the task id keeps `eyes` from matching `eyes2`'s requests.
  const prefix = `pace:${taskId}:`;
  const pending = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  const ids = new Set(Array.from({ length: MAX_QUOTA_NUDGES_AHEAD }, (_, i) => quotaNudgeId(taskId, i)));
  for (const n of pending) if (n.identifier.startsWith(prefix)) ids.add(n.identifier);
  await Promise.all(
    [...ids].map(id => Notifications.cancelScheduledNotificationAsync(id).catch(() => {}))
  );
}

/**
 * Nudge each time a unit of a daily target falls due.
 *
 * **N one-shots rather than one repeating trigger**, for the reason
 * `src/utils/alarmChain.ts` sets out at length: the layer underneath only
 * understands one fire at one time, and a repeating trigger can't carry a body
 * that changes between scheduling and firing. The instants come from
 * `quotaDueTimes`, which is the same grid the pace ramp on the row is built
 * from — computed once in `quotaSchedule.ts` precisely so the notification and
 * the row it sends you to can't disagree about when a unit was owed.
 *
 * Quiet-hours instants are dropped rather than deferred, the call
 * `scheduleTimerAlarm` and the alarm chain's repeats both make: deferring them
 * would stack the rest of the run onto the window's close and deliver six at
 * once at 7am.
 */
/**
 * The instants a run's nudges will actually be scheduled at, each with the grid
 * position it's identified by.
 *
 * Pure, and shared with `nonReminderSlots`, because the count is a budget
 * figure as well as a schedule: reserving a flat `MAX_QUOTA_NUDGES_AHEAD` per
 * nudging task over-charged the queue every time this returned fewer, which is
 * most of the day. A run whose remaining instants fall in quiet hours, a run
 * already past its sixth-from-last unit, and a task hidden for a vacation all
 * schedule fewer than six (or none), and every slot over-reserved is a reminder
 * dropped that would have fit.
 *
 * **The index is kept rather than re-numbered** after the quiet-hours filter,
 * so an id still names a position in the day's grid — see `quotaNudgeId`.
 *
 * `ahead` is how many grid positions to look at: the floor by default, more for
 * a run the rebuild extended (`planNudgeExtension`).
 */
function quotaNudgeInstants(
  task: Task,
  now: Date,
  ahead: number = MAX_QUOTA_NUDGES_AHEAD
): { index: number; time: Date }[] {
  if (!task.quotaReminders || task.completed || task.archived) return [];
  if (task.targetCount === null || task.targetCount < 2) return [];
  if (isWithheld(task)) return [];
  // Limited to places: only while the last foreground fix says the phone is at
  // one (see placeGate.ts). Inside this function, not beside it, because the
  // count is also the queue budget `nonReminderSlots` charges.
  const fix = readPlaceFix();
  if (!placeGateAllows(task, fix, now)) return [];
  // And none may fire after the fix stops being trusted: the gate above vouches
  // for the phone's whereabouts now, not for wherever it is in six hours.
  const trustedUntil = placeTrustedUntil(task, fix);

  const { activeHoursStart, activeHoursEnd, quietHoursStart, quietHoursEnd, dayResetTime } =
    useSettingsStore.getState();
  // The later of the day `now` is in and the row's own day. A finished target
  // hands over to a row dated for its next day, and anchoring that one to today
  // rang "one is due now" for the rest of a day already done, and all weekend
  // for a Monday to Friday target.
  const today = getDayStart(now, dayResetTime);
  const date = getEffectiveTaskDate(task, dayResetTime);
  const own = date ? getTaskDayStart(new Date(date), dayResetTime) : today;
  const dayStart = own > today ? own : today;
  const window = windowBoundsFor(task, dayStart);
  const span = quotaRunSpan({
    windowStart: window.start,
    windowEnd: window.end,
    quotaStartedAt: task.quotaStartedAt,
    activeHoursStart,
    activeHoursEnd,
    dayStart,
  });

  return quotaDueTimesAfter(span, task.targetCount, now, ahead)
    .map((time, index) => ({ index, time }))
    .filter(({ time }) => +time <= trustedUntil)
    .filter(({ time }) => !isWithinQuietHours(time, quietHoursStart, quietHoursEnd));
}

/**
 * How far past the floor each run may reach, given `slack` slots nothing else in
 * the queue wants. Returns grid positions per task id, for the runs that got
 * any; a run not named keeps `MAX_QUOTA_NUDGES_AHEAD`.
 *
 * **Soonest first across every run**, not shared out evenly: the slack goes to
 * whichever nudges fire next, whoever they belong to, so two runs split the
 * hours ahead rather than one of them being covered into the evening while the
 * other stops at lunch. It also means a run's share is always a contiguous
 * stretch of its own grid from now, which is what a single `ahead` per run can
 * express.
 *
 * A run's positions beyond the floor that quiet hours or a place's expiry drop
 * are skipped rather than charged, the same rule `quotaNudgeInstants` gives the
 * floor itself, so a slot is only spent on a nudge that will be scheduled.
 */
export function planNudgeExtension(
  tasks: Task[],
  now: Date,
  slack: number
): Map<string, number> {
  const plan = new Map<string, number>();
  if (slack <= 0) return plan;

  const extras: { taskId: string; index: number; time: number }[] = [];
  for (const task of quotaNudgeTasks(tasks)) {
    // A run's grid has at most targetCount positions, so asking for that many
    // is asking for the rest of the run.
    for (const { index, time } of quotaNudgeInstants(task, now, task.targetCount ?? 0)) {
      if (index >= MAX_QUOTA_NUDGES_AHEAD) extras.push({ taskId: task.id, index, time: +time });
    }
  }
  extras.sort((a, b) => a.time - b.time || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));

  for (const { taskId, index } of extras.slice(0, slack)) {
    plan.set(taskId, Math.max(plan.get(taskId) ?? 0, index + 1));
  }
  return plan;
}

/**
 * `now` is a parameter so `rescheduleAllReminders` can hand down the instant it
 * took the budget at. Counting and scheduling off two different `new Date()`s
 * lets a grid instant fall between them, which reserves a slot this then
 * doesn't spend — an off-by-one in the direction of dropping a reminder that
 * would have fit. Every other caller wants the wall clock and takes the default.
 *
 * `ahead` is the same: the rebuild passes the reach it just planned, and every
 * other caller gets whatever the last rebuild gave this run (`nudgeAheadByTask`).
 */
export async function scheduleQuotaNudges(
  task: Task,
  now: Date = new Date(),
  ahead: number = nudgeAheadByTask.get(task.id) ?? MAX_QUOTA_NUDGES_AHEAD
): Promise<void> {
  await cancelQuotaNudges(task.id);
  if (isDemoModeActive()) return;
  if (silencedByWorkMode(task)) return;

  // A locked project's target is not named or quoted: this lands on the lock screen.
  const title = maskedOutsideApp(task.projectId, displayTitleFor(task) || 'Daily target', 'Daily target');
  const body = maskedOutsideApp(task.projectId, task.notes || 'One is due now.', 'One is due now.');
  for (const { index, time } of quotaNudgeInstants(task, now, ahead)) {
    await Notifications.scheduleNotificationAsync({
      identifier: quotaNudgeId(task.id, index),
      content: {
        title,
        // The notes carry the instruction where there are any — for a routine
        // whose whole content is "what do I actually do", that sentence is the
        // notification, and the title alone would be a nag with no method.
        body,
        // countdownSeconds rides along so a tap can open the look-away card
        // without reading the task, which a cold launch may not have loaded yet.
        data: { taskId: task.id, quotaNudge: true, ...(task.quotaCountdownSeconds ? { countdownSeconds: task.quotaCountdownSeconds } : {}) },
        sound: true,
        categoryIdentifier: TASK_REMINDER_CATEGORY,
        // A generated pacing nudge, not a moment the user asked to be
        // interrupted for — see NUDGE_INTERRUPTION_LEVEL.
        interruptionLevel: NUDGE_INTERRUPTION_LEVEL,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: time,
      },
    });
  }
}

/** Every task currently wanting nudges, for the rebuild below. */
export function quotaNudgeTasks(tasks: Task[]): Task[] {
  return tasks.filter(
    t => t.quotaReminders && !t.completed && !t.archived && t.targetCount !== null && t.targetCount >= 2
  );
}

// ─── Cooking step timers ─────────────────────────────────────────────────────

// One id per timer, namespaced away from task reminders and timer alarms for
// the reason the timer's own note above gives. Several step timers run at once
// by design, so unlike the focus step's single fixed id these can't share one.
// Slot 0 keeps the id a timer that rings once has always had; a repeating
// timer's later rings are `#1`, `#2`, and so on.
const stepAlarmNotificationId = (timerId: string, slot: number = 0): string =>
  slot === 0 ? `step-timer:${timerId}` : `step-timer:${timerId}#${slot}`;

/**
 * Ring when a cooking step timer runs out. A workout's rest goes through here
 * too and turns off below to `scheduleRestAlarm`, whose policy is the opposite.
 *
 * **Two deliberate divergences from every other alarm in this file**, both
 * following from the same fact: this is a countdown the user started seconds
 * ago and then walked away from a hot pan.
 *
 * - **Quiet hours don't apply.** `scheduleTimerAlarm` and
 *   `scheduleFocusStepAlarm` suppress inside the window, and they're right to:
 *   a task timer may have been left running for hours, and "your break is over"
 *   delivered at 7am is noise. A step timer is minutes long and was started on
 *   purpose by someone standing at a stove. Someone cooking at 11pm with quiet
 *   hours from 10 has not asked the app to let dinner burn.
 * - **It rings as a native alarm where AlarmKit can deliver one**, rather than
 *   as a plain notification, so it comes through the silent switch and a focus
 *   mode. That is what a kitchen timer is: the phone is face down on the
 *   counter, or in another room, which is the entire reason a timer was set
 *   rather than the cook just watching the pan. Everywhere AlarmKit isn't
 *   available it falls back to a notification with a sound, the same degrade
 *   `usesAlarmKit` gives a task reminder.
 *
 * Scheduled against what's *left* rather than the full length, so it lands
 * correctly whether the timer just started, was resumed from a pause, or had a
 * minute added to it. Always cancels first, so every one of those is a
 * replacement rather than a second alarm behind the first.
 */
export async function scheduleStepAlarm(timer: StepTimer): Promise<void> {
  // A step timer is started through the same store action inside demo mode,
  // and an alarm is a side effect on the device rather than on the scratch
  // database — it would outlive the demo it belongs to.
  if (isDemoModeActive()) return;
  await cancelStepAlarm(timer.id);
  if (!isStepTimerRunning(timer)) return;

  const triggerDate = stepTimerEndsAt(timer);
  if (!triggerDate || triggerDate.getTime() <= Date.now()) return; // already up — the row says so on sight

  if (timer.kind === 'rest') {
    await scheduleRestAlarm(timer, triggerDate);
    return;
  }

  const title = timer.recipeName || 'Cooking timer';
  // A repeating timer arms only the round that is running: the next one starts
  // when the cook starts it, and its alarm is armed then. The alarm says which
  // round this is, since it may be the only thing the cook sees all afternoon.
  const count = isRepeatingTimer(timer) ? describeRepeatCount(stepTimerRings(timer) + 1, timer.repeatTarget) : null;
  const what = timer.stepExcerpt || timer.stepLabel;

  if (isAlarmKitAvailable()) {
    // AlarmKit's alert carries one line, so it has to say both which dish and
    // which step on its own.
    const step = isRepeatingTimer(timer) ? what : timer.stepLabel;
    const label = `${title}${step ? `: ${step}` : ''}${count ? ` (${count})` : ''}`;
    await scheduleNativeAlarm(stepTimerAlarmUuid(timer.id), triggerDate, label);
    return;
  }

  const length = formatStepDuration(timer.durationSeconds);
  const body = count
    ? `${what}: ${count}.`
    : timer.stepLabel
      ? `${timer.stepLabel}: your ${length} timer is up.`
      : `Your ${length} timer is up.`;
  await Notifications.scheduleNotificationAsync({
    identifier: stepAlarmNotificationId(timer.id),
    content: {
      title,
      body,
      data: { stepTimerId: timer.id, recipeId: timer.recipeId },
      sound: true,
      // Someone standing at a stove needs this the moment it fires, same
      // urgency as a reminder, see REMINDER_INTERRUPTION_LEVEL.
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

/**
 * The rest between two sets ringing: the step timer's policy turned round on
 * both counts, deliberately (docs/arch/workouts.md, "Rest timers respect quiet
 * hours"). A rest is ninety seconds someone is standing beside a bench for, a
 * dozen times a session, so:
 *
 * - **Quiet hours suppress it**, as `scheduleTimerAlarm` does: nothing is
 *   scheduled inside the window at all. The in-app buzz still comes when the
 *   rest ends with the app in front (`useRestTimer`), which is the case a
 *   6 AM session is.
 * - **It is a plain notification with a sound, never an AlarmKit alarm.** A
 *   full-screen alarm to dismiss after every set is the wrong weight for a
 *   rest, and nothing burns if the next set starts thirty seconds late.
 *
 * Shares the step timer's identifier and cancel, so `cancelStepAlarm` and the
 * store's cancel-before-schedule cover it unchanged.
 */
async function scheduleRestAlarm(timer: RestTimer, triggerDate: Date): Promise<void> {
  const { quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  if (isWithinQuietHours(triggerDate, quietHoursStart, quietHoursEnd)) return;
  await Notifications.scheduleNotificationAsync({
    identifier: stepAlarmNotificationId(timer.id),
    content: {
      title: 'Rest is over',
      body: timer.sessionTitle ? `${timer.sessionTitle}: time for your next set.` : 'Time for your next set.',
      data: { restTimerId: timer.id, workoutSessionId: timer.sessionId },
      sound: true,
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

/**
 * Cancel a step timer's alarm in both backends without being told which one it
 * used — same uninformed cancel `cancelAlarmChain` makes, and for the same
 * reason: cancelling one that was never scheduled is a no-op, where failing to
 * cancel one leaves a phone ringing about a pan that came off the heat ten
 * minutes ago.
 */
export async function cancelStepAlarm(timerId: string): Promise<void> {
  // Every slot a timer could be holding: an earlier build armed one alarm per
  // ring ahead for a repeating timer, and those can still be pending.
  const slots = Array.from({ length: MAX_REPEAT_ALARMS }, (_, slot) => slot);
  await Promise.all(slots.flatMap(slot => [
    Notifications.cancelScheduledNotificationAsync(stepAlarmNotificationId(timerId, slot)).catch(() => {}),
    cancelNativeAlarm(stepTimerAlarmUuid(timerId, slot)).catch(() => {}),
  ]));
}

export async function rescheduleAllTimerAlarms(tasks: Task[]): Promise<void> {
  await cancelAllTimerAlarms();
  for (const task of tasks) {
    if (isTimedTask(task) && isTimerRunning(task) && !task.completed && !task.archived) {
      await scheduleTimerAlarm(task);
    }
  }
}

// ─── Active-trip reminder ────────────────────────────────────────────────────

// A fixed id, like the daily agenda: there's only ever one trip, so
// scheduling always replaces whatever was pending rather than stacking a
// second copy behind it.
const TRIP_REMINDER_ID = 'active-trip-reminder';

// Long enough that an ordinary shop is unambiguously over, well short of
// TRIP_MAX_MS (activeTrip.ts) ending the trip outright — a nudge with time
// left to act on, not a postmortem on one that already auto-expired.
const TRIP_REMINDER_DELAY_MS = 2 * 60 * 60 * 1000;

/**
 * The backstop for someone who's left the store (or just left the app) and
 * forgotten to finish shopping — a single notification two hours after a
 * trip starts, for whenever the persistent trip bar isn't enough because the
 * app isn't open to show it. Opt-in (`tripReminderEnabled`), same reasoning
 * as the daily agenda: a notification nobody asked for is how people turn
 * notifications off wholesale.
 */
/**
 * When the trip reminder would fire, or null if it wouldn't — the setting off,
 * no trip resolving, the two hours already gone, or the moment landing inside
 * quiet hours. Takes the same raw trip fields `rescheduleTripReminder` does, so
 * `nonReminderSlots` can ask the question without resolving the trip twice.
 */
function tripReminderTrigger(
  shopId: string | null,
  startedAt: string | null,
  shops: readonly Shop[],
  now: Date
): Date | null {
  if (!startedAt) return null;
  if (!resolveActiveTrip(shopId, startedAt, shops, now)) return null;
  return tripReminderTriggerAt(startedAt, now);
}

/** The half of the above that a caller already holding a live trip needs. */
function tripReminderTriggerAt(startedAt: string, now: Date): Date | null {
  const { tripReminderEnabled, quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  if (!tripReminderEnabled) return null;

  const triggerDate = new Date(Date.parse(startedAt) + TRIP_REMINDER_DELAY_MS);
  if (triggerDate <= now) return null;

  // Suppressed rather than deferred, like the timer alarm: "still shopping?"
  // is stale by the time a quiet-hours window ends, and a nudge that arrives
  // hours after the question stopped applying is worse than none.
  if (isWithinQuietHours(triggerDate, quietHoursStart, quietHoursEnd)) return null;

  return triggerDate;
}

export async function scheduleTripReminder(shopName: string, startedAt: string): Promise<void> {
  await cancelTripReminder();
  if (isDemoModeActive()) return;

  const triggerDate = tripReminderTriggerAt(startedAt, new Date());
  if (!triggerDate) return;

  await Notifications.scheduleNotificationAsync({
    identifier: TRIP_REMINDER_ID,
    content: {
      title: 'Still shopping?',
      body: `Tap to finish your trip at ${shopName}.`,
      data: { activeTripReminder: true },
      sound: true,
      // Not passive: this exists to catch a trip the user forgot, which means
      // they aren't looking at the phone, and a passive notification makes no
      // banner or sound and just sits in the list (a trip was finished five
      // hours late with the setting on and nothing noticed). It is opt-in, so
      // the "nobody asked for this" reason the nudges are passive doesn't
      // apply, and time-sensitive also gets through a Focus, which people are
      // often in while shopping.
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

export async function cancelTripReminder(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(TRIP_REMINDER_ID).catch(() => {});
}

/**
 * Rebuilds the trip reminder as part of `rescheduleAllReminders`'s full
 * resync, the same job `rescheduleAllTimerAlarms` does for timer alarms.
 * Takes the trip's raw fields rather than reading `useGroceryStore` directly,
 * so this file never has to import the grocery store — `rescheduleAllReminders`'s
 * one caller already has both stores in hand.
 */
export async function rescheduleTripReminder(
  shopId: string | null,
  startedAt: string | null,
  shops: readonly Shop[]
): Promise<void> {
  const shop = resolveActiveTrip(shopId, startedAt, shops, new Date());
  if (!shop || !startedAt) {
    await cancelTripReminder();
    return;
  }
  await scheduleTripReminder(shop.name, startedAt);
}

// ─── Calendar-event reminders ────────────────────────────────────────────────

// Namespaced rather than a bare `reminder.key`: a BusyEvent id is just an
// EventKit string with no relation to this app's own id space, so nothing
// stops one from coinciding with a task id or another reminder's key.
function eventReminderNotificationId(key: string): string {
  return `event-reminder:${key}`;
}

/**
 * Schedules (or replaces) the one notification for a calendar-event reminder
 * (`useEventReminderStore`). Cancel-then-reschedule, like every other
 * reminder in this file — there is no check-if-already-scheduled path.
 */
/**
 * When an event reminder would fire, or null if it wouldn't. Shared with
 * `nonReminderSlots`; the quiet-hours settings are passed in rather than read
 * here so counting a whole list costs one store read instead of one per event.
 */
function eventReminderTrigger(
  reminder: EventReminder,
  now: Date,
  quietHoursStart: string | null,
  quietHoursEnd: string | null
): Date | null {
  const triggerDate = reminderTriggerDate(reminder);
  if (triggerDate <= now) return null;

  // Suppressed rather than deferred, like the timer and trip alarms: "starts
  // in 15 minutes" shown after the event has already started is actively
  // wrong, not just late, and a same-day meeting reminder landing inside
  // quiet hours is the common case this guards.
  if (isWithinQuietHours(triggerDate, quietHoursStart, quietHoursEnd)) return null;

  return triggerDate;
}

export async function scheduleEventReminder(reminder: EventReminder): Promise<void> {
  // Same reasoning as scheduleTaskReminder: a real notification is a device
  // side effect, and must never fire for an event a demo session rendered.
  if (isDemoModeActive()) return;
  const id = eventReminderNotificationId(reminder.key);
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});

  const { quietHoursStart, quietHoursEnd } = useSettingsStore.getState();
  const triggerDate = eventReminderTrigger(reminder, new Date(), quietHoursStart, quietHoursEnd);
  if (!triggerDate) return;

  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: {
      title: reminder.eventTitle,
      body: reminder.offsetMinutes === 0
        ? 'Starting now'
        : `Starts in ${reminder.offsetMinutes < 60 ? `${reminder.offsetMinutes} min` : `${reminder.offsetMinutes / 60} hr`}`,
      sound: true,
      // A reminder the user set for this exact moment before a meeting —
      // see REMINDER_INTERRUPTION_LEVEL.
      interruptionLevel: REMINDER_INTERRUPTION_LEVEL,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    },
  });
}

export async function cancelEventReminder(key: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(eventReminderNotificationId(key)).catch(() => {});
}

/**
 * Rebuilds every pending event reminder as part of `rescheduleAllReminders`'s
 * full resync, the same job `rescheduleAllTimerAlarms`/`rescheduleTripReminder`
 * do. The caller (`useEventReminderStore.initialize`) is expected to have
 * already pruned reminders for events that have started.
 */
export async function rescheduleAllEventReminders(reminders: readonly EventReminder[]): Promise<void> {
  for (const reminder of reminders) {
    await scheduleEventReminder(reminder);
  }
}
