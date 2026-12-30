import {
  armNativeMissionBackups,
  cancelNativeAlarm,
  completeNativeMission,
  disarmNativeMissionBackups,
  isAlarmKitAvailable,
  requestAlarmAuthorization,
  scheduleNativeAlarm,
  scheduleWeeklyNativeAlarm,
} from 'todo-alarmkit-bridge';
import type { Alarm } from '../types';
import { alarmNativeUuid, atTime, calendarKey, isRepeating, isSkipSpent, nextFireAt, ringTitle } from './alarms';
import { isOverrideSpent, overrideAt, overrideDay } from './morningAlarm';
import { missionKeyForAlarm, nativeAlarmHold, nativeMission } from './missions';
import { isDemoModeActive } from './demoState';
import { soundFileForAlarm } from './alarmSoundDevice';

/**
 * Puts one alarm on the device the way the store holds it: cancelled, then
 * scheduled again if it is switched on and still has a ring ahead.
 *
 * The one door from the alarm store to AlarmKit, and it is shut in demo mode:
 * the demo's alarms live in a throwaway database, and one scheduled natively
 * would ring after the demo was gone (CLAUDE.md, "Nothing in demo mode may
 * write outside the demo database"). It also leaves the real alarms alone
 * while the demo runs, since nothing here cancels them either.
 *
 * Its sound is installed first if it is a built-in tone not yet used, and
 * rings as the default if its file can't be had (alarmSoundDevice.ts).
 *
 * An alarm with a mission also gets the rings that follow its next ring
 * (`armAlarmMissionBackups`).
 *
 * Returns whether the alarm is now scheduled.
 */
export async function syncAlarmToDevice(alarm: Alarm, now: Date = new Date()): Promise<boolean> {
  if (isDemoModeActive() || !isAlarmKitAvailable()) return false;
  const scheduled = await placeOnDevice(alarm, now);
  await armAlarmMissionBackups(alarm, now);
  return scheduled;
}

async function placeOnDevice(alarm: Alarm, now: Date): Promise<boolean> {
  const id = alarmNativeUuid(alarm.id);
  await cancelNativeAlarm(id);
  await cancelNativeAlarm(overrideUuid(alarm.id));
  await cancelNativeAlarm(fallbackUuid(alarm.id));
  await cancelNativeAlarm(skipFallbackUuid(alarm.id));
  await cancelNativeAlarm(messageUuid(alarm.id));
  await cancelNativeAlarm(messageFallbackUuid(alarm.id));
  const next = nextFireAt(alarm, now);
  if (!alarm.enabled || next === null) return false;
  await ensureAuthorized();
  const sound = await soundFileForAlarm(alarm.sound);
  // Each native alarm says what its own ring is for: a message for one date is
  // on that date's alert and no other.
  const holdFor = (title: string) => nativeAlarmHold(alarm, title);
  const once = (nativeId: string, at: Date) =>
    scheduleNativeAlarm(nativeId, at, ringTitle(alarm, at), holdFor(ringTitle(alarm, at)), sound);
  if (!isRepeating(alarm)) return once(id, next);

  const override = alarm.override && !isOverrideSpent(alarm.override, now) ? alarm.override : null;
  const skipped = alarm.skippedOn && !isSkipSpent(alarm.skippedOn, now) ? alarm.skippedOn : null;
  const messageDate = datedMessageDay(alarm, now);
  // The weekly schedule's title, for every day that isn't one of its own below.
  const usual = alarm.message?.date === null ? ringTitle(alarm, next) : alarm.label.trim() || 'Alarm';
  const weeklyOn = (days: number[]) =>
    scheduleWeeklyNativeAlarm(id, alarm.hour, alarm.minute, days, usual, holdFor(usual), sound);
  if (!override && !skipped && !messageDate) return weeklyOn(alarm.repeatDays);
  // One day that isn't the usual: a morning at another time (morningAlarm.ts),
  // a day skipped ("Skip today") or a morning with a message of its own.
  // AlarmKit can't move, drop or retitle one occurrence of a weekly alarm, so
  // the weekly schedule leaves that weekday out, the day rings as a one-off,
  // and a one-off a week later rings that weekday as usual: the app puts the
  // full weekly back once the day is over, but only when it next runs, and a
  // week without opening it shouldn't cost that day its alarm. A skipped day
  // rings nothing of its own.
  const overrideDate = override ? overrideDay(override) : null;
  const skipDate = skipped ? dayOfKey(skipped) : null;
  const leftOut = [overrideDate, skipDate, messageDate].filter((d): d is Date => d !== null);
  const others = alarm.repeatDays.filter(d => !leftOut.some(day => day.getDay() === d));
  let ok = others.length === 0 || await weeklyOn(others);
  const oneOff = async (nativeId: string, at: Date) => {
    if (at.getTime() > now.getTime()) ok = await once(nativeId, at) && ok;
  };
  // The override's own ring, unless that same day is the one skipped.
  const skipsOverrideDay = override !== null && skipped === override.date;
  if (override && !skipsOverrideDay) await oneOff(overrideUuid(alarm.id), overrideAt(override));
  if (overrideDate) await oneOff(fallbackUuid(alarm.id), weekLaterRing(alarm, overrideDate));
  if (skipDate && !skipsOverrideDay) await oneOff(skipFallbackUuid(alarm.id), weekLaterRing(alarm, skipDate));
  // A message on the override's or the skipped day is already covered above.
  if (messageDate) {
    const key = calendarKey(messageDate);
    if (key !== override?.date && key !== skipped) {
      await oneOff(messageUuid(alarm.id), atTime(messageDate, alarm.hour, alarm.minute));
      await oneOff(messageFallbackUuid(alarm.id), weekLaterRing(alarm, messageDate));
    }
  }
  return ok;
}

/** The day a repeating alarm's one-date message is for, while it rings that weekday and isn't over. */
function datedMessageDay(alarm: Alarm, now: Date): Date | null {
  const date = alarm.message?.date;
  if (!date || isSkipSpent(date, now)) return null;
  const day = dayOfKey(date);
  return alarm.repeatDays.includes(day.getDay()) ? day : null;
}

/**
 * Lays the rings that follow an alarm's next ring when it has a mission, so
 * it keeps coming back until the mission is done with nothing pressed
 * (missions.ts, "How a mission alarm keeps ringing"). Takes them away when it
 * is off, has no ring ahead or has no mission. Safe to call every time the
 * app comes forward: the same ring and mission again changes nothing.
 *
 * Only a mission's alarm gets them, not one that only offers a focus session:
 * that one is answered by opening the app, and rings once like any alarm.
 */
export async function armAlarmMissionBackups(alarm: Alarm, now: Date = new Date()): Promise<void> {
  if (isDemoModeActive() || !isAlarmKitAvailable()) return;
  const key = missionKeyForAlarm(alarm.id);
  const next = alarm.enabled ? nextFireAt(alarm, now) : null;
  const mission = next ? nativeMission(key, alarm.mission, ringTitle(alarm, next)) : null;
  if (!next || !mission) {
    await disarmNativeMissionBackups(key);
    return;
  }
  const sound = await soundFileForAlarm(alarm.sound);
  await armNativeMissionBackups(mission, next, nativeIdRingingAt(alarm, next, now), sound);
}

/**
 * The native id of the alarm that rings at `at`, one of the ids
 * `syncAlarmToDevice` schedules: an override's one-off, a stand-in a week
 * after a moved or skipped day, or the alarm's own.
 */
function nativeIdRingingAt(alarm: Alarm, at: Date, now: Date): string {
  if (isRepeating(alarm)) {
    const same = (d: Date) => d.getTime() === at.getTime();
    const override = alarm.override && !isOverrideSpent(alarm.override, now) ? alarm.override : null;
    if (override && same(overrideAt(override))) return overrideUuid(alarm.id);
    if (override && same(weekLaterRing(alarm, overrideDay(override)))) return fallbackUuid(alarm.id);
    const skipped = alarm.skippedOn && !isSkipSpent(alarm.skippedOn, now) ? alarm.skippedOn : null;
    if (skipped && same(weekLaterRing(alarm, dayOfKey(skipped)))) return skipFallbackUuid(alarm.id);
    const messageDate = datedMessageDay(alarm, now);
    if (messageDate && calendarKey(messageDate) !== skipped) {
      if (same(atTime(messageDate, alarm.hour, alarm.minute))) return messageUuid(alarm.id);
      if (same(weekLaterRing(alarm, messageDate))) return messageFallbackUuid(alarm.id);
    }
  }
  return alarmNativeUuid(alarm.id);
}

/** The usual ring a week after `day`. */
function weekLaterRing(alarm: Alarm, day: Date): Date {
  return atTime(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 7), alarm.hour, alarm.minute);
}

/** Takes an alarm off the device, and ends any mission its ring left owed. */
export async function removeAlarmFromDevice(alarmId: string): Promise<void> {
  if (isDemoModeActive() || !isAlarmKitAvailable()) return;
  await disarmNativeMissionBackups(missionKeyForAlarm(alarmId));
  await cancelNativeAlarm(alarmNativeUuid(alarmId));
  await cancelNativeAlarm(overrideUuid(alarmId));
  await cancelNativeAlarm(fallbackUuid(alarmId));
  await cancelNativeAlarm(skipFallbackUuid(alarmId));
  await cancelNativeAlarm(messageUuid(alarmId));
  await cancelNativeAlarm(messageFallbackUuid(alarmId));
  await completeNativeMission(missionKeyForAlarm(alarmId));
}

/** The native ids of an override's one-off ring and its next-week stand-in. */
function overrideUuid(alarmId: string): string {
  return alarmNativeUuid(`${alarmId}:override`);
}
function fallbackUuid(alarmId: string): string {
  return alarmNativeUuid(`${alarmId}:fallback`);
}
/** The one-off that stands in a week after a skipped day. */
function skipFallbackUuid(alarmId: string): string {
  return alarmNativeUuid(`${alarmId}:skip-fallback`);
}

/** The one-off for a morning with its own message, and its next-week stand-in. */
function messageUuid(alarmId: string): string {
  return alarmNativeUuid(`${alarmId}:message`);
}
function messageFallbackUuid(alarmId: string): string {
  return alarmNativeUuid(`${alarmId}:message-fallback`);
}

/** Midnight of a `YYYY-MM-DD` key. */
function dayOfKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

let authorizationAsked = false;

/**
 * Asks for alarm permission once per launch, before the first alarm is set.
 * AlarmKit refuses a schedule while the answer is "not determined", and
 * asking at the moment somebody sets an alarm is when the question makes
 * sense to them.
 */
async function ensureAuthorized(): Promise<void> {
  if (authorizationAsked) return;
  authorizationAsked = true;
  await requestAlarmAuthorization();
}
