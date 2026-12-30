import type { Alarm, AlarmOverride, AlarmSoundFile } from '../types';
import { alarmMissionLine, alarmSubtitle, atTime, calendarKey, describeRingDay, describeTimeUntil, isRepeating, messageOn, nextFireAt, repeatingRingOn, shortRepeatLabel, skippedRing } from './alarms';
import { describeMission } from './missions';
import { describeSoundChoice } from './alarmSounds';
import { logicalDayStart } from './clockTime';

/**
 * Tomorrow's alarm, as a task sees it: the rules behind a task like "Set alarm
 * for morning" pointing at the device's own alarms (`Task.alarmLink`), so its
 * row can show the alarm and a card can keep it or change its time.
 *
 * ## Which morning
 *
 * "Tomorrow" is the calendar date of the logical tomorrow. A wake-up alarm
 * belongs to a calendar morning, not a logical day: with the day starting at
 * 4 AM, a 3:30 AM alarm on Monday would otherwise count as Sunday's. Taken
 * from the logical day, the task done at 1 AM (still Sunday by the person's
 * clock) asks about Monday morning, and so does the one done at 9 PM.
 *
 * ## Changing one morning
 *
 * AlarmKit can't move one occurrence of a weekly alarm, so "just tomorrow" is
 * `Alarm.override`: the repeating alarm keeps its own time and names a
 * different one for a single date. `syncAlarmToDevice` turns that into native
 * alarms (the weekly schedule without that weekday, a one-off at the override,
 * and a one-off a week later at the usual time in case the app isn't opened
 * to put the weekly back), and `clearSpentOverrides` drops the override once
 * its day is over, which reschedules the weekly as it was.
 */

/** `Task.alarmLink` for whichever alarm rings first tomorrow. */
export const NEXT_ALARM_LINK = 'next';

/** Midnight of the calendar date the task is asking about. */
export function morningDate(now: Date, dayResetTime = '00:00'): Date {
  const start = logicalDayStart(now, dayResetTime);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
}

/**
 * When an alarm rings on `day`'s calendar date, or null if it doesn't. Ignores
 * `enabled`; the caller decides whether a switched-off alarm counts.
 */
export function ringOn(alarm: Alarm, day: Date): Date | null {
  if (isRepeating(alarm)) return repeatingRingOn(alarm, day);
  if (!alarm.fireAt) return null;
  const at = new Date(alarm.fireAt);
  return calendarKey(at) === calendarKey(day) ? at : null;
}

export interface MorningAlarm {
  /** Midnight of the morning asked about. */
  date: Date;
  /** The alarm that rings that morning, and when, or null for none. */
  ring: { alarm: Alarm; at: Date } | null;
  /** With no ring that morning, the next one after it, to say when it is. */
  next: { alarm: Alarm; at: Date } | null;
}

/**
 * The alarm a task's link means for the coming morning. `next` (or an id that
 * isn't on this device) is the first switched-on alarm to ring that date; an
 * id is that alarm alone. A ring already past (a 6 AM alarm, checked at 7 AM
 * on the morning itself) doesn't count.
 */
export function morningAlarmFor(link: string, alarms: readonly Alarm[], now: Date, dayResetTime = '00:00'): MorningAlarm {
  const date = morningDate(now, dayResetTime);
  const linked = link === NEXT_ALARM_LINK ? undefined : alarms.find(a => a.id === link);
  const pool = (linked ? [linked] : alarms).filter(a => a.enabled);
  const after = (at: Date | null) => at !== null && at.getTime() > now.getTime();

  let ring: MorningAlarm['ring'] = null;
  for (const alarm of pool) {
    const at = ringOn(alarm, date);
    if (after(at) && (!ring || at!.getTime() < ring.at.getTime())) ring = { alarm, at: at! };
  }
  if (ring) return { date, ring, next: null };

  // Nothing that morning: the first ring in the week after it, for the card's
  // "the next one is" line.
  let next: MorningAlarm['next'] = null;
  for (let offset = 1; offset <= 7 && !next; offset++) {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
    for (const alarm of pool) {
      const at = ringOn(alarm, day);
      if (after(at) && (!next || at!.getTime() < next.at.getTime())) next = { alarm, at: at! };
    }
  }
  return { date, ring: null, next };
}

/**
 * The override for ringing at `hour:minute` on `day` only, or null when that
 * is the alarm's own time (no override needed). Only a repeating alarm that
 * rings that day takes one; the caller checks.
 */
export function overrideFor(alarm: Pick<Alarm, 'hour' | 'minute'>, day: Date, hour: number, minute: number): AlarmOverride | null {
  if (hour === alarm.hour && minute === alarm.minute) return null;
  return { date: calendarKey(day), hour, minute };
}

/** Midnight of an override's date. */
export function overrideDay(override: AlarmOverride): Date {
  const [y, m, d] = override.date.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The instant an override rings. */
export function overrideAt(override: AlarmOverride): Date {
  return atTime(overrideDay(override), override.hour, override.minute);
}

/** An override whose day is over: the alarm is back on its own time. */
export function isOverrideSpent(override: AlarmOverride, now: Date): boolean {
  const day = overrideDay(override);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() <= now.getTime();
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A block under an alarm's row that says what is different about one ring. */
export type AlarmCardNote =
  /** The next ring has a time of its own: "Today only", and the usual time to compare it with. */
  | { kind: 'only'; title: string; usual: string }
  /** A ring that is being skipped: its day ("Today") and the time it would have rung. */
  | { kind: 'skipped'; day: string; time: string };

/**
 * What an alarm's row shows besides its switch, one field at a time so each
 * can be drawn as its own piece (a heading, weekday dots, chips, a block) and
 * none is joined to another with a dot that wraps mid-phrase.
 *
 * `time` is the next ring, the one the countdown under the switch counts to,
 * so a one-night time shows as the big time and the usual one moves into a
 * note. Without a next ring (switched off with every ring skipped) it is the
 * alarm's own time.
 */
export interface AlarmCard {
  /** The alarm's name, or "". */
  label: string;
  time: Date;
  /** "Next ring tomorrow", only while a ring is skipped, to say the big time is the one after it. */
  caption: string | null;
  /** The weekdays it repeats on, for the dots; null for a one-off. */
  repeatDays: readonly number[] | null;
  /** "Once", "Tomorrow" or "Rang" for a one-off, in the place the dots take for a repeating alarm. */
  once: string | null;
  /** "10 pushups", or null for no mission. */
  mission: string | null;
  /** The sound chosen, or null for the system's. */
  sound: string | null;
  /** The message on the next ring, or null for none. */
  message: string | null;
  notes: AlarmCardNote[];
}

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** `clock` formats a time the way the person's settings do. */
export function alarmCard(
  alarm: Alarm,
  now: Date,
  clock: (at: Date) => string,
  imported: readonly AlarmSoundFile[],
): AlarmCard {
  const next = nextFireAt(alarm, now);
  const repeating = isRepeating(alarm);
  const notes: AlarmCardNote[] = [];

  const o = alarm.override;
  if (next && o && repeating && !isOverrideSpent(o, now) && o.date === calendarKey(next)) {
    notes.push({
      kind: 'only',
      title: `${capitalized(describeRingDay(next, now))} only`,
      usual: clock(atTime(next, alarm.hour, alarm.minute)),
    });
  }
  const skipped = skippedRing(alarm, now);
  if (skipped) notes.push({ kind: 'skipped', day: capitalized(describeRingDay(skipped, now)), time: clock(skipped) });

  return {
    label: alarm.label.trim(),
    time: next ?? atTime(now, alarm.hour, alarm.minute),
    caption: skipped && next ? `Next ring ${describeRingDay(next, now)}` : null,
    repeatDays: repeating ? alarm.repeatDays : null,
    once: repeating ? null : alarmSubtitle({ ...alarm, label: '' }, now),
    mission: alarmMissionLine(alarm, now),
    sound: alarm.sound !== null || alarm.soundPool.length >= 2 ? describeSoundChoice(alarm.sound, alarm.soundPool, imported) : null,
    message: next ? messageOn(alarm, next)?.text ?? null : null,
    notes,
  };
}

/**
 * The chip on the task's row: "Mon 7:00 AM", or "No alarm Mon" for a morning
 * with none. `clock` formats a time the way the person's settings do.
 */
export function morningChipLabel(morning: MorningAlarm, clock: (at: Date) => string): string {
  const day = DAY_SHORT[morning.date.getDay()];
  return morning.ring ? `${day} ${clock(morning.ring.at)}` : `No alarm ${day}`;
}

/** One fact per field, each drawn as its own chip on the row. */
export interface MorningFacts {
  /** "Daily", "Weekdays", "Once", or "Just tomorrow" for a morning with its own time. */
  repeat: string;
  /** The alarm's usual time ("7:00 AM") when this morning has its own, else null. */
  usualTime: string | null;
  /** "20 pushups", or null for no mission. */
  mission: string | null;
  /** The sound chosen, or null for the system's. */
  sound: string | null;
  /** "in 7 hr 13 min". */
  countdown: string;
}

/**
 * What the row says about tomorrow's alarm besides its time, a field at a
 * time so each can be its own chip and none is squeezed into a dotted line
 * that wraps mid-phrase: how it repeats (or that this morning has its own
 * time), the mission, a sound you picked, and how long until it rings. Null
 * when nothing rings that morning, since the card is what answers that. Each
 * part is the one the alarm's own screen shows, so the row and the alarm can't
 * disagree.
 */
export function morningFacts(
  morning: MorningAlarm,
  now: Date,
  clock: (at: Date) => string,
  imported: readonly AlarmSoundFile[],
  weekStartsOn: 0 | 1 = 0,
): MorningFacts | null {
  if (!morning.ring) return null;
  const { alarm, at } = morning.ring;
  const ownTime = !!alarm.override && isRepeating(alarm) && alarm.override.date === calendarKey(morning.date);
  return {
    repeat: ownTime ? 'Just tomorrow' : isRepeating(alarm) ? shortRepeatLabel(alarm.repeatDays, weekStartsOn) : 'Once',
    usualTime: ownTime ? clock(atTime(morning.date, alarm.hour, alarm.minute)) : null,
    mission: alarm.mission ? describeMission(alarm.mission) : null,
    sound: alarm.sound !== null || alarm.soundPool.length >= 2 ? describeSoundChoice(alarm.sound, alarm.soundPool, imported) : null,
    countdown: describeTimeUntil(at, now),
  };
}
