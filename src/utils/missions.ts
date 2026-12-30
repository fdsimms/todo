import type { AlarmMission, Task } from '../types';
import type { NativeMission } from 'todo-alarmkit-bridge';
import { normalizePushupCount, PUSHUP_DEFAULT_COUNT } from './pushupCounter';

/**
 * Missions: what has to be done to stop an alarm, or to check off a task that
 * carries one. Pushups is the first kind; a new kind is a new arm of
 * `AlarmMission`, a case in `normalizeMission`/`describeMission`, and a sheet
 * in `MissionSheet`.
 *
 * ## How a mission alarm keeps ringing
 *
 * Nothing tells the app an alarm went off, and the code an alarm can run
 * (its Stop's intent, its mission button's) can't be relied on to run: a
 * custom sound plays once and leaves the alert up and silent, so nobody
 * presses anything, and a tap or swipe that dismisses the alert on an
 * unlocked phone ends it without Stop's intent running. Both ended the loop
 * when it was built on Stop alone. So the rings that bring a mission alarm
 * back are scheduled ahead: a ladder of one-off rings
 * `MISSION_RING_SPACING_SECONDS` apart for half an hour (`rungCount` in
 * MissionAlarm.swift).
 *
 * - **Before it rings**, the alarm's next ring gets a ladder after it
 *   (`armAlarmMissionBackups` in alarmSchedule.ts; a task's alarm in
 *   notifications.ts). Once that ring has come, the mission is owed, and the
 *   native pending list says so whether or not anything was pressed.
 * - **Stop and the mission button** replace the ladder with one starting
 *   `MISSION_REARM_SECONDS` (or a minute) out, end every ring of it still up,
 *   and then bring the app forward if they can. The rings are scheduled
 *   before the app is asked for, so a locked phone nobody unlocks still
 *   rings again.
 * - **Only the app ends it** (`completeMission`), once the mission is done or
 *   given up. The ladder for the next ring is laid then, and again each time
 *   the app comes forward.
 *
 * The counter keeps the ring away only while the person is doing the
 * mission. Opening it puts the next ring `MISSION_IDLE_SECONDS` out (time to
 * get on the floor), and every rep puts it that far out again and stops one
 * already sounding (`silenceRing`). Nothing else renews it, so with no rep in
 * that time the ring comes back with the counter still up, and it is already
 * scheduled if the app dies mid-set. Don't add a renewal that runs on after
 * the last rep (a heartbeat): one did, and the alarm stayed silent for minutes
 * with nothing done, which read as it never coming back.
 * The app's other pushes (opening, Cancel) leave a sounding ring alone
 * (`sparingRing` in MissionAlarm.swift), since nobody is doing the mission
 * then, and a counter reopened after Cancel pushes nothing, so Cancel's
 * `MISSION_REARM_SECONDS` stands.
 *
 * The one way out other than the mission is Give up, held for
 * `MISSION_GIVE_UP_HOLD_MS` and shown on the alarm's row, so a sensor that
 * misbehaves can't leave someone with an alarm they can never stop.
 */

/**
 * Seconds between the rings laid ahead for an unfinished mission
 * (`rungSpacingSeconds` in MissionAlarm.swift, which must match). An alarm
 * sound plays once and is at most 30 seconds, so this keeps it sounding.
 */
export const MISSION_RING_SPACING_SECONDS = 30;

/**
 * Whole seconds until the alarm sounds again, given when the next ring was
 * last pushed to (`nextRingAt`, epoch ms). Once that time has passed the ring
 * has come, and the ladder behind it (`MISSION_RING_SPACING_SECONDS` apart)
 * is what comes next, so the count restarts from the spacing instead of
 * sticking at zero.
 */
export function secondsUntilRing(nextRingAt: number, now: number): number {
  const ahead = (nextRingAt - now) / 1000;
  if (ahead > 0) return Math.ceil(ahead);
  const into = (-ahead) % MISSION_RING_SPACING_SECONDS;
  return Math.ceil(MISSION_RING_SPACING_SECONDS - into);
}

/** Seconds from Stop to the next ring of an unfinished mission. */
export const MISSION_REARM_SECONDS = 15;

/**
 * How long the counter keeps the ring away without a rep: from the moment it
 * opens (time to get on the floor), then from each rep. Past it the ring
 * comes back, counter still up.
 */
export const MISSION_IDLE_SECONDS = 30;

/**
 * How long the counter holds the last rep (the final number, the ring full)
 * before it turns into the done state. Without it the last rep and the done
 * state land in the same frame and the final count is never seen.
 */
export const MISSION_FINAL_REP_BEAT_MS = 700;

/** How long the counter shows the done state before it hands the completion back. */
export const MISSION_DONE_HOLD_MS = 3_000;

/** How long Give up has to be held. */
export const MISSION_GIVE_UP_HOLD_MS = 10_000;

export const MISSION_KINDS = ['pushups'] as const;

/** The mission an editor starts from when one is first switched on. */
export const DEFAULT_MISSION: AlarmMission = { kind: 'pushups', count: PUSHUP_DEFAULT_COUNT };

/**
 * The practice run behind "Try pushups" on Alarms & Reminders: enough reps to
 * see the sensor count, few enough to try twice. Nothing rings or completes.
 */
export const PRACTICE_MISSION: AlarmMission = { kind: 'pushups', count: 5 };

/**
 * The stored form of a mission, or null for none. Anything malformed (an
 * unknown kind, a count of 0, a string count from the MCP) reads as none
 * rather than as a mission nobody can finish.
 */
export function normalizeMission(raw: unknown): AlarmMission | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { kind, count } = raw as { kind?: unknown; count?: unknown };
  if (kind === 'pushups') {
    const n = normalizePushupCount(count);
    return n === null ? null : { kind: 'pushups', count: n };
  }
  return null;
}

/** Reads a mission column (JSON text) back, tolerating anything malformed. */
export function parseMission(json: unknown): AlarmMission | null {
  if (typeof json !== 'string' || json === '') return null;
  try {
    return normalizeMission(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Whether a task or alarm has a mission to do. */
export function hasMission(holder: { mission?: AlarmMission | null }): boolean {
  return normalizeMission(holder.mission) !== null;
}

/** "20 pushups", for a row, a summary or an alert. */
export function describeMission(mission: AlarmMission): string {
  switch (mission.kind) {
    case 'pushups':
      return `${mission.count} pushup${mission.count === 1 ? '' : 's'}`;
  }
}

/** The label on the alarm's own button that opens the mission. */
export function missionButtonLabel(mission: AlarmMission): string {
  switch (mission.kind) {
    case 'pushups':
      return 'Pushups';
  }
}

/**
 * The key a mission is tracked under natively, one per thing that can ring:
 * a task or an alarm. The native side treats it as opaque.
 */
export type MissionKey = `task:${string}` | `alarm:${string}`;

export const missionKeyForTask = (taskId: string): MissionKey => `task:${taskId}`;
export const missionKeyForAlarm = (alarmId: string): MissionKey => `alarm:${alarmId}`;

/** What a mission key names, or null for one this build doesn't know. */
export function parseMissionKey(key: string): { kind: 'task' | 'alarm'; id: string } | null {
  const sep = key.indexOf(':');
  if (sep <= 0 || sep === key.length - 1) return null;
  const kind = key.slice(0, sep);
  if (kind !== 'task' && kind !== 'alarm') return null;
  return { kind, id: key.slice(sep + 1) };
}

/**
 * What the native side needs to keep an alarm ringing for a mission: its key,
 * what to do, and what the re-armed ring says. Null when there is no mission.
 */
export function nativeMission(key: MissionKey, mission: AlarmMission | null | undefined, title: string): NativeMission | null {
  const m = normalizeMission(mission);
  if (!m) return null;
  return { key, kind: m.kind, count: m.count, title, buttonLabel: missionButtonLabel(m) };
}

/** The label on an alarm's own button when all it holds back is a focus session. */
export const FOCUS_HOLD_BUTTON_LABEL = 'Focus';

/**
 * What the native side holds an alarm for: its mission, or, with none, a focus
 * session to offer once it is turned off. The focus case reuses the mission
 * loop (Stop brings the alarm back until the app has answered), with kind
 * `focus` and a count the native side never reads. Null when it holds nothing.
 */
export function nativeAlarmHold(
  alarm: { id: string; mission: AlarmMission | null; savedFocusId?: string | null },
  title: string,
): NativeMission | null {
  const key = missionKeyForAlarm(alarm.id);
  const mission = nativeMission(key, alarm.mission, title);
  if (mission) return mission;
  if (!alarm.savedFocusId) return null;
  return { key, kind: 'focus', count: 0, title, buttonLabel: FOCUS_HOLD_BUTTON_LABEL };
}

/** A task's alarm mission, titled the way its reminder is. */
export function nativeMissionForTask(task: Pick<Task, 'id' | 'title' | 'mission'>): NativeMission | null {
  return nativeMission(missionKeyForTask(task.id), task.mission, task.title);
}

/** What the native side holds for an owed entry: a task's or an alarm's mission, or an alarm's focus offer. */
export function nativeHoldForOwed(o: Pick<OwedMission, 'key' | 'mission' | 'savedFocusId' | 'source' | 'id' | 'title'>): NativeMission | null {
  return o.source === 'alarm'
    ? nativeAlarmHold({ id: o.id, mission: o.mission, savedFocusId: o.savedFocusId }, o.title)
    : nativeMission(o.key, o.mission, o.title);
}

/** A mission the app owes the person: one to open when it comes forward. */
export interface OwedMission {
  key: MissionKey;
  /** Null for an alarm held back only to offer its focus session. */
  mission: AlarmMission | null;
  /** The saved focus session an alarm offers once it is done with, or null. */
  savedFocusId: string | null;
  /** What it is for: the task's or the alarm's title. */
  title: string;
  source: 'task' | 'alarm';
  /** The task's or the alarm's id. */
  id: string;
}

interface PendingInput {
  key: string;
  kind: string;
  count: number;
  title: string;
}

/**
 * The missions owed right now, and the native ones to let go of.
 *
 * Two sources. The native pending list is the main one: a mission is on it
 * once its alarm's Stop (or its mission button) runs, or once the ring its
 * backup rings were laid after has come. The other is an alarm whose ring
 * the app can see passed with its mission undone (`missedRing`,
 * `missedMissionRing` in alarms.ts), for a ring that had no backup rings
 * laid (an alarm set by an older build) and whose Stop never ran.
 *
 * A native entry is stale, and returned to be completed, when what it was for
 * is gone or no longer asks it: a task completed, archived or deleted (on this
 * device or another), its mission removed, an alarm deleted. Without that a
 * task finished on the iPad would keep its phone ringing every 30 seconds.
 *
 * `ending` names missions just done or given up whose native entry is still
 * being cleared. They are neither owed nor stale: the pending list read before
 * the clear still names them, and owing one again in that gap reopened the
 * counter at once, whose opening push re-armed the alarm the person had just
 * stopped.
 */
export function owedMissions(input: {
  pending: readonly PendingInput[];
  taskById: (id: string) => Pick<Task, 'id' | 'title' | 'completed' | 'archived' | 'mission'> | undefined;
  alarmById: (id: string) => { id: string; label: string; mission: AlarmMission | null; savedFocusId?: string | null } | undefined;
  /** Alarms whose ring passed with the mission undone. */
  missedRingAlarmIds: readonly string[];
  /** Missions just done or given up, still being cleared natively. */
  ending?: ReadonlySet<string>;
}): { owed: OwedMission[]; stale: string[] } {
  const owed: OwedMission[] = [];
  const stale: string[] = [];
  const seen = new Set<string>();
  const ending = input.ending ?? new Set<string>();
  const add = (o: OwedMission) => {
    if (seen.has(o.key) || ending.has(o.key)) return;
    seen.add(o.key);
    owed.push(o);
  };
  for (const p of input.pending) {
    if (ending.has(p.key)) continue;
    const target = parseMissionKey(p.key);
    if (!target) {
      stale.push(p.key);
      continue;
    }
    if (target.kind === 'task') {
      const task = input.taskById(target.id);
      const mission = task ? normalizeMission(task.mission) : null;
      if (!task || task.completed || task.archived || !mission) {
        stale.push(p.key);
        continue;
      }
      add({ key: missionKeyForTask(task.id), mission, savedFocusId: null, title: task.title, source: 'task', id: task.id });
    } else {
      const alarm = input.alarmById(target.id);
      const mission = alarm ? normalizeMission(alarm.mission) : null;
      const savedFocusId = alarm?.savedFocusId || null;
      if (!alarm || (!mission && !savedFocusId)) {
        stale.push(p.key);
        continue;
      }
      // The alarm's name, not the native entry's title: that is what the ring
      // said, which is the alarm's message when it has one.
      add({ key: missionKeyForAlarm(alarm.id), mission, savedFocusId, title: alarm.label.trim() || 'Alarm', source: 'alarm', id: alarm.id });
    }
  }
  for (const id of input.missedRingAlarmIds) {
    const alarm = input.alarmById(id);
    const mission = alarm ? normalizeMission(alarm.mission) : null;
    if (!alarm || !mission) continue;
    add({ key: missionKeyForAlarm(alarm.id), mission, savedFocusId: alarm.savedFocusId || null, title: alarm.label.trim() || 'Alarm', source: 'alarm', id: alarm.id });
  }
  return { owed, stale };
}
