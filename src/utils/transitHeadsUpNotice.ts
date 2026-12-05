import type { Task } from '../types';
import { travelDisruptions, travelSourceOf, travelSourceStart } from './travelTasks';
import { describeDisruptions, disruptionHeadlines, type TransitSnapshot } from './transitAlerts';

/**
 * What the evening heads-up says (see `transitHeadsUp.ts` for the setting).
 *
 * **It reads tomorrow's "Leave for X" tasks, not the calendar.** Those rows
 * are already the answer to "which events am I travelling to, and when do I
 * have to leave", with the event rules (a location, not all-day, not a video
 * call, not skipped) and the lead time folded in, so a second reading of the
 * calendar here would be a second copy of them. A trip the person finished or
 * deleted isn't listed, which is right: there is nothing left to warn about.
 *
 * **Planned work only, by construction.** The notice is built the evening
 * before and the feed can't be read again before the trip, so a live delay
 * would be a guess. `journeyDisruptions` drops live incidents for a trip
 * leaving after the day the notice is sent on (`liveUntilMs`), and what is
 * left is the schedule the MTA published ahead.
 *
 * Pure: the caller supplies the snapshot, the day and the clock formatter.
 */

export interface HeadsUpNoticeInput {
  tasks: readonly Task[];
  snapshot: TransitSnapshot;
  lineKeys: readonly string[];
  /** When freshness is judged: the moment the notice is built. */
  nowMs: number;
  /** The logical day the notice is about, `[dayStartMs, dayEndMs)`. */
  dayStartMs: number;
  dayEndMs: number;
  /** When the logical day the notice is sent on ends; live incidents count only before it. */
  liveUntilMs: number;
  /** Only events starting before noon. */
  morningOnly: boolean;
  /** "tomorrow", or "today" when quiet hours moved the notice past midnight. */
  dayWord: 'today' | 'tomorrow';
  formatTime: (date: Date) => string;
}

/** At most this many trips are written out; the rest are counted. */
export const HEADS_UP_MAX_TRIPS = 3;

export interface HeadsUpNotice {
  title: string;
  body: string;
}

/** The notice, or null when nothing on the person's lines touches the day's trips. */
export function headsUpNotice(input: HeadsUpNoticeInput): HeadsUpNotice | null {
  const trips: { startMs: number; lines: string[] }[] = [];
  for (const task of input.tasks) {
    if (task.generatedKind !== 'travel' || task.completed || task.archived) continue;
    const sourceId = travelSourceOf(task);
    const startMs = sourceId ? travelSourceStart(sourceId) : null;
    if (startMs === null || startMs < input.dayStartMs || startMs >= input.dayEndMs) continue;
    if (input.morningOnly && new Date(startMs).getHours() >= 12) continue;

    const disruptions = travelDisruptions(
      task, input.snapshot, input.lineKeys, input.nowMs, input.liveUntilMs);
    const note = describeDisruptions(disruptions);
    if (!note) continue;

    const leaveAt = task.reminderTime ? new Date(task.reminderTime) : null;
    const lines = [leaveAt ? `${task.title} at ${input.formatTime(leaveAt)}` : task.title, note];
    const headline = disruptionHeadlines(disruptions)?.split('\n')[0];
    if (headline) lines.push(headline);
    trips.push({ startMs, lines });
  }
  if (trips.length === 0) return null;

  trips.sort((a, b) => a.startMs - b.startMs);
  const shown = trips.slice(0, HEADS_UP_MAX_TRIPS).map(trip => trip.lines.join('\n'));
  const more = trips.length - HEADS_UP_MAX_TRIPS;
  if (more > 0) shown.push(more === 1 ? '1 more trip is affected' : `${more} more trips are affected`);
  return { title: `Subway changes ${input.dayWord}`, body: shown.join('\n\n') };
}
