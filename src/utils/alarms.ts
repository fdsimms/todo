import type { Alarm, AlarmMessage } from '../types';
import { taskAlarmUuid } from './alarmChain';
import { describeMission, hasMission } from './missions';

/**
 * Alarms of their own: a clock time, the weekdays it repeats on, and an
 * optional mission (see missions.ts), listed on the Alarms & Reminders
 * screen. Deliberately not tasks: an alarm is not something to do, so it has
 * no place on Today, in the Logbook or in a project, and it is device-only
 * (never synced, never backed up) because it belongs to the phone it rings
 * on.
 *
 * Two shapes share the type. A repeating alarm has `repeatDays` and no
 * `fireAt`, and rings on AlarmKit's own weekly schedule. A one-off (a quick
 * alarm, or a time with no days chosen) carries the instant it rings at,
 * worked out when it was set, and is spent once that instant has passed: a
 * quick alarm is deleted then, and any other one-off shows as rung until it
 * is switched on again.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The quick-alarm buttons on the screen, in minutes. */
export const QUICK_ALARM_MINUTES = [20, 30, 60] as const;

/** The choices on the quick-alarm card, in minutes. */
export const QUICK_ALARM_CHOICES = [10, 20, 30, 45, 60, 90] as const;

/**
 * How long after a ring the app still treats an unfinished mission as owed
 * when it is opened, for a ring whose Stop never ran the re-arm (see
 * `missedMissionRing`). Longer than that, and opening the app the next
 * evening would demand pushups for a morning long gone.
 */
export const MISSED_MISSION_WINDOW_MS = 12 * 60 * 60 * 1000;

/** The shortest and longest a quick alarm can be set for, in minutes. */
export const QUICK_ALARM_MIN_MINUTES = 1;
export const QUICK_ALARM_MAX_MINUTES = 12 * 60;

/** A quick alarm's length as a person says it: "40 min", "1 hr", "1 hr 40 min". */
export function describeQuickLength(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/** "30 min", "1 hr", "1.5 hr". */
export function formatAlarmMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hr`;
}

/** The clock time on `day`'s calendar date. */
export function atTime(day: Date, hour: number, minute: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0);
}

/** The next instant after `now` that a clock time comes round. */
export function nextClockTime(hour: number, minute: number, now: Date): Date {
  const today = atTime(now, hour, minute);
  if (today.getTime() > now.getTime()) return today;
  // Tomorrow by the calendar, not 24 hours on: the night before a spring-forward
  // is 24 hours short of the next date, so adding DAY_MS at 23:30 landed two
  // days out and the alarm skipped a day.
  return atTime(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), hour, minute);
}

export function isRepeating(alarm: Pick<Alarm, 'repeatDays'>): boolean {
  return alarm.repeatDays.length > 0;
}

/**
 * `day`'s calendar date as `YYYY-MM-DD`, local: `dayKeyOf`'s answer, written
 * here because dateUtils reaches the settings store, and the alarm rules are
 * read from places (the database, the native scheduling) that mustn't load it.
 */
export function calendarKey(day: Date): string {
  const m = day.getMonth() + 1;
  const d = day.getDate();
  return `${day.getFullYear()}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
}

/**
 * When a repeating alarm rings on `day`'s calendar date, or null if it
 * doesn't ring that day: its own time, or the one-night time its `override`
 * names for that date (see morningAlarm.ts). A day it was told to skip
 * (`skippedOn`, "Skip next") has no ring, so every question about the next or
 * the last ring (the row, the countdown, a mission owed, a sound re-roll)
 * already leaves that day out.
 */
export function repeatingRingOn(
  alarm: Pick<Alarm, 'repeatDays' | 'hour' | 'minute' | 'override'> & { skippedOn?: string | null },
  day: Date,
): Date | null {
  if (!alarm.repeatDays.includes(day.getDay())) return null;
  if (alarm.skippedOn && alarm.skippedOn === calendarKey(day)) return null;
  const o = alarm.override;
  if (o && o.date === calendarKey(day)) return atTime(day, o.hour, o.minute);
  return atTime(day, alarm.hour, alarm.minute);
}

/**
 * The ring "Skip next" would cancel: the next ring of a switched-on repeating
 * alarm that isn't already skipped, today's if it is still ahead and otherwise
 * the next day it rings. Null when there is nothing to skip, which is when the
 * control is hidden. "Today" is the calendar date, the way a wake-up alarm
 * belongs to a calendar morning (morningAlarm.ts), so a 3:30 AM alarm is
 * Monday's on Monday whatever `dayResetTime` says.
 */
export function skippableRing(alarm: Alarm, now: Date): Date | null {
  if (!alarm.enabled || !isRepeating(alarm)) return null;
  const unskipped = { ...alarm, skippedOn: null };
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
    const at = repeatingRingOn(unskipped, day);
    if (at && at.getTime() > now.getTime()) return alarm.skippedOn === calendarKey(at) ? null : at;
  }
  return null;
}

/**
 * The ring the alarm is skipping, while it is still to come (until it would
 * have rung), or null when it isn't skipping one.
 */
export function skippedRing(alarm: Alarm, now: Date): Date | null {
  if (!alarm.enabled || !isRepeating(alarm) || !alarm.skippedOn) return null;
  const [y, m, d] = alarm.skippedOn.split('-').map(Number);
  const at = repeatingRingOn({ ...alarm, skippedOn: null }, new Date(y, m - 1, d));
  return at && at.getTime() > now.getTime() ? at : null;
}

/** A skip whose day is over: the alarm is back to ringing every day it repeats on. */
export function isSkipSpent(skippedOn: string, now: Date): boolean {
  const [y, m, d] = skippedOn.split('-').map(Number);
  return new Date(y, m - 1, d + 1).getTime() <= now.getTime();
}

/**
 * When the alarm rings next after `now`, or null for one that won't: a one-off
 * already spent. Ignores `enabled`, so a row can still say when a switched-off
 * alarm would ring.
 */
export function nextFireAt(alarm: Alarm, now: Date): Date | null {
  if (!isRepeating(alarm)) {
    if (!alarm.fireAt) return null;
    const at = new Date(alarm.fireAt);
    return at.getTime() > now.getTime() ? at : null;
  }
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const at = repeatingRingOn(alarm, day);
    if (at && at.getTime() > now.getTime()) return at;
  }
  return null;
}

/** The last time the alarm rang at or before `now`, or null if it hasn't. */
export function previousFireAt(alarm: Alarm, now: Date): Date | null {
  if (!isRepeating(alarm)) {
    if (!alarm.fireAt) return null;
    const at = new Date(alarm.fireAt);
    return at.getTime() <= now.getTime() ? at : null;
  }
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const at = repeatingRingOn(alarm, day);
    if (at && at.getTime() <= now.getTime()) return at;
  }
  return null;
}

/**
 * A repeating alarm with a sound pool that has rung since its sound was last
 * picked, so the next ring wants a new one. AlarmKit plays the sound it was
 * scheduled with for every ring of a weekly schedule, so this can only be
 * acted on when the app next runs. A one-off rings once and never owes one.
 */
export function soundOwesReroll(alarm: Alarm, now: Date): boolean {
  if (!alarm.enabled || !isRepeating(alarm) || alarm.soundPool.length < 2) return false;
  const rang = previousFireAt(alarm, now);
  if (!rang) return false;
  const since = alarm.soundRolledAt ?? alarm.armedAt;
  return rang.getTime() > new Date(since).getTime();
}

/** A one-off whose ring has passed. A repeating alarm is never spent. */
export function isSpent(alarm: Alarm, now: Date): boolean {
  return !isRepeating(alarm) && nextFireAt(alarm, now) === null;
}

/**
 * The ring an alarm still owes a mission for, found when the app opens, or
 * null. This is the backstop for a ring whose Stop never ran the native
 * re-arm (the alert timed out on its own, say): the loop in missions.ts only
 * starts from Stop. It counts a ring that came after the alarm was last set
 * (`armedAt`), after its mission was last finished, and within
 * `MISSED_MISSION_WINDOW_MS` of now.
 */
export function missedMissionRing(alarm: Alarm, now: Date): Date | null {
  if (!alarm.enabled || !hasMission(alarm)) return null;
  const rang = previousFireAt(alarm, now);
  if (!rang) return null;
  if (rang.getTime() < new Date(alarm.armedAt).getTime()) return null;
  if (alarm.missionDoneAt && new Date(alarm.missionDoneAt).getTime() >= rang.getTime()) return null;
  if (now.getTime() - rang.getTime() > MISSED_MISSION_WINDOW_MS) return null;
  return rang;
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "today", "tomorrow" or the weekday ("Mon") a ring at `at` falls on, for a line about skipping it. */
export function describeRingDay(at: Date, now: Date): string {
  const startOf = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const ahead = Math.round((startOf(at) - startOf(now)) / DAY_MS);
  return ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : DAY_SHORT[at.getDay()];
}

/** "Every day", "Weekdays", "Weekends", "Mon, Wed, Fri", or "Once". */
export function describeRepeat(days: readonly number[], weekStartsOn: 0 | 1 = 0): string {
  const set = new Set(days);
  if (set.size === 0) return 'Once';
  if (set.size === 7) return 'Every day';
  if (set.size === 5 && [1, 2, 3, 4, 5].every(d => set.has(d))) return 'Weekdays';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends';
  const order = [0, 1, 2, 3, 4, 5, 6].map(i => (i + weekStartsOn) % 7);
  return order.filter(d => set.has(d)).map(d => DAY_SHORT[d]).join(', ');
}

/**
 * `describeRepeat` for a chip: "Daily" where the row says "Every day", the
 * rest the same words ("Weekdays", "Weekends", "Mon, Wed, Fri", "Once").
 */
export function shortRepeatLabel(days: readonly number[], weekStartsOn: 0 | 1 = 0): string {
  return new Set(days).size === 7 ? 'Daily' : describeRepeat(days, weekStartsOn);
}

/** "in 28 min", "in 2 hr 5 min", for a ring under a day away. */
export function describeTimeUntil(at: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 60_000));
  if (minutes < 60) return `in ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `in ${h} hr` : `in ${h} hr ${m} min`;
}

/**
 * `describeTimeUntil` for a ring that can be days away ("in 2 days 5 hr"): a
 * weekday alarm switched on Friday night rings Monday. Under a day it is the
 * same words.
 */
export function describeLongTimeUntil(at: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 60_000));
  if (minutes < 24 * 60) return describeTimeUntil(at, now);
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const dayText = `${days} ${days === 1 ? 'day' : 'days'}`;
  return hours === 0 ? `in ${dayText}` : `in ${dayText} ${hours} hr`;
}

/**
 * What the toast after a switch says: when the alarm rings next once it is on
 * ("Alarm rings in 7 hr 26 min"), or that it is off. A repeating alarm with
 * nothing coming up (every ring skipped) just says it is on.
 */
export function alarmToggleMessage(alarm: Alarm, now: Date): string {
  if (!alarm.enabled) return 'Alarm off';
  const next = nextFireAt(alarm, now);
  return next ? `Alarm rings ${describeLongTimeUntil(next, now)}` : 'Alarm on';
}

/**
 * How long until a switched-on alarm next rings ("in 8 hr 11 min"), shown under
 * its switch, or null for one that is off, spent or has nothing coming up. It
 * counts to `nextFireAt`, so a skipped ring is left out.
 */
export function alarmCountdown(alarm: Alarm, now: Date): string | null {
  if (!alarm.enabled || isSpent(alarm, now)) return null;
  const next = nextFireAt(alarm, now);
  return next ? describeLongTimeUntil(next, now) : null;
}

/**
 * The secondary line under an alarm's time: its label, then when it repeats
 * or, for a one-off, that it is once, tomorrow or has rung (how far off it is
 * shows under the switch, `alarmCountdown`).
 */
export function alarmSubtitle(alarm: Alarm, now: Date, weekStartsOn: 0 | 1 = 0): string {
  const parts: string[] = [];
  if (alarm.label.trim()) parts.push(alarm.label.trim());
  if (isRepeating(alarm)) {
    parts.push(describeRepeat(alarm.repeatDays, weekStartsOn));
  } else {
    const next = nextFireAt(alarm, now);
    if (!next) parts.push('Rang');
    else if (!alarm.enabled || next.getTime() - now.getTime() < DAY_MS) parts.push('Once');
    else parts.push('Tomorrow');
  }
  return parts.join(', ');
}

/** What the alarm's own alert says. */
export function alarmAlertTitle(alarm: Pick<Alarm, 'label'>): string {
  return alarm.label.trim() || 'Alarm';
}

/** The alarm's message for the ring at `at`, or null when it has none for that day. */
export function messageOn(alarm: { message?: AlarmMessage | null }, at: Date): AlarmMessage | null {
  const m = alarm.message;
  if (!m) return null;
  return m.date === null || m.date === calendarKey(at) ? m : null;
}

/**
 * What the alert for the ring at `at` says: its message when it has one, so
 * it is read on the lock screen, and otherwise the alarm's name.
 */
export function ringTitle(alarm: Pick<Alarm, 'label' | 'message'>, at: Date): string {
  const m = messageOn(alarm, at);
  if (!m) return alarmAlertTitle(alarm);
  return m.detail ? `${m.detail} ${m.text}` : m.text;
}

/**
 * The mission line on an alarm row, or null for none: what it asks, and, for
 * a day after somebody gave up on it, that they did. Give up is the agreed way
 * out of a mission (missions.ts), and this row is where it stays visible.
 */
export function alarmMissionLine(alarm: Pick<Alarm, 'mission' | 'missionGaveUp' | 'missionDoneAt'>, now: Date): string | null {
  if (!alarm.mission) return null;
  const what = describeMission(alarm.mission);
  return missionGaveUpRecently(alarm, now) ? `${what} (gave up)` : what;
}

/** Whether the last mission ended with Give up within the day before `now`. */
export function missionGaveUpRecently(alarm: Pick<Alarm, 'missionGaveUp' | 'missionDoneAt'>, now: Date): boolean {
  if (!alarm.missionGaveUp || !alarm.missionDoneAt) return false;
  const ago = now.getTime() - new Date(alarm.missionDoneAt).getTime();
  return ago >= 0 && ago < DAY_MS;
}

/**
 * The UUID an alarm rings under natively. Through the same hash a task's ring
 * uses (AlarmKit wants a UUID and `generateId()` doesn't make one), namespaced
 * so an alarm and a task can never derive the same id.
 */
export function alarmNativeUuid(alarmId: string): string {
  return taskAlarmUuid(`alarm:${alarmId}`);
}

/**
 * A one-off alarm's fields for a clock time: the next time it comes round.
 * A repeating alarm has no `fireAt`.
 */
export function scheduleFields(
  hour: number,
  minute: number,
  repeatDays: readonly number[],
  now: Date,
): Pick<Alarm, 'hour' | 'minute' | 'repeatDays' | 'fireAt'> {
  const days = [...new Set(repeatDays)].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  return {
    hour,
    minute,
    repeatDays: days,
    fireAt: days.length > 0 ? null : nextClockTime(hour, minute, now).toISOString(),
  };
}

/**
 * A quick alarm `minutes` from now: a one-off at that instant, to the minute
 * the clock shows, since a native alarm rings on a fixed date.
 */
export function quickAlarmFields(minutes: number, now: Date): Pick<Alarm, 'hour' | 'minute' | 'repeatDays' | 'fireAt' | 'quick'> {
  const at = new Date(now.getTime() + minutes * 60_000);
  at.setSeconds(0, 0);
  return { hour: at.getHours(), minute: at.getMinutes(), repeatDays: [], fireAt: at.toISOString(), quick: true };
}

/**
 * The alarms in the order the screen lists them: by the next time each rings,
 * so the one about to go off is at the top, with the spent and the switched
 * off after, by clock time.
 */
export function sortAlarms(alarms: readonly Alarm[], now: Date): Alarm[] {
  const clock = (a: Alarm) => a.hour * 60 + a.minute;
  return [...alarms].sort((a, b) => {
    const na = a.enabled ? nextFireAt(a, now) : null;
    const nb = b.enabled ? nextFireAt(b, now) : null;
    if (na && nb) return na.getTime() - nb.getTime();
    if (na) return -1;
    if (nb) return 1;
    return clock(a) - clock(b);
  });
}
