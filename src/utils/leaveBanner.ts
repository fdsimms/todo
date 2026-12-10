import type { Task } from '../types';
import type { BusyEvent } from './calendarBusy';
import { buildLeaveRun, type AlreadyThereCheck, type LeaveRun } from './leaveLiveActivity';
import { formatTimeOfDay } from './dateUtils';

/**
 * The in-app "leave by" banner. The Live Activity doesn't show while the app is
 * open, so this says the same thing from inside it. It reads the same source:
 * the live "Leave for X" task (`buildLeaveRun`), so it follows the typed lead,
 * the Apple Maps estimate and the "already there" refusal with no second copy
 * of those rules, and it goes away when the task is finished or deleted.
 */

/** How long before the leave-by time the banner appears. */
export const LEAVE_BANNER_WINDOW_MINUTES = 30;

export interface LeaveBanner {
  /** Dismissals are remembered under this: a changed leave-by time is a new key. */
  key: string;
  taskId: string;
  eventTitle: string;
  /** "Leave by 6:40 PM" */
  leaveByLine: string;
  /** "In 12 min", or "Leave now" once the time has come. */
  countdownLine: string;
}

export function leaveBannerKey(run: Pick<LeaveRun, 'taskId' | 'leaveAtMs'>): string {
  return `${run.taskId}@${run.leaveAtMs}`;
}

/** Whole minutes, rounded up so the line never says "In 0 min" before the time. */
export function describeLeaveCountdown(leaveAtMs: number, nowMs: number): string {
  const minutes = Math.ceil((leaveAtMs - nowMs) / 60000);
  if (minutes <= 0) return 'Leave now';
  if (minutes < 60) return `In ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `In ${h} hr` : `In ${h} hr ${m} min`;
}

/**
 * Pure. What the banner shows, or null: the setting is off, nothing is within
 * the window, the phone is already there, or this leave-by time was dismissed.
 */
export function buildLeaveBanner(
  tasks: readonly Task[],
  events: readonly BusyEvent[],
  now: Date,
  opts: { enabled: boolean; check?: AlreadyThereCheck; dismissed: readonly string[]; use24Hour?: boolean },
): LeaveBanner | null {
  const run = buildLeaveRun(tasks, events, now, {
    enabled: opts.enabled,
    check: opts.check,
    windowMinutes: LEAVE_BANNER_WINDOW_MINUTES,
  });
  if (!run) return null;
  const key = leaveBannerKey(run);
  if (opts.dismissed.includes(key)) return null;
  return {
    key,
    taskId: run.taskId,
    eventTitle: run.eventTitle,
    leaveByLine: `Leave by ${formatTimeOfDay(new Date(run.leaveAtMs), opts.use24Hour)}`,
    countdownLine: describeLeaveCountdown(run.leaveAtMs, now.getTime()),
  };
}
