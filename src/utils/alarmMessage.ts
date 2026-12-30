import type { Task } from '../types';
import type { BusyEvent } from './calendarBusy';
import { calendarKey } from './alarms';

/**
 * What can be picked as an alarm's message from the morning it rings on: that
 * day's events and the tasks dated for it. A pick is copied into the message as
 * words (`Alarm.message`), so it reads the same on the lock screen and on the
 * pushup screen, and doesn't change if the event or task does.
 *
 * `day` is midnight of that day, or the ring itself for an alarm later today:
 * a timed event that starts before it is left out.
 */
export interface MessageChoice {
  key: string;
  kind: 'event' | 'task';
  text: string;
  /** An event's start time, or null (an all-day event, a task). */
  detail: string | null;
}

/** The most of each kind offered, so the card stays one screen. */
export const MESSAGE_CHOICE_LIMIT = 4;

export function messageChoices(
  events: readonly BusyEvent[],
  tasks: readonly Pick<Task, 'id' | 'title' | 'dueDate' | 'completed' | 'archived' | 'parentId'>[],
  day: Date,
  clock: (at: Date) => string,
  /** The task the card was opened from, which is no reminder for itself. */
  excludeTaskId: string | null,
): MessageChoice[] {
  const key = calendarKey(day);
  const eventChoices = events
    .filter(e => e.status !== 'canceled' && calendarKey(new Date(e.start)) === key
      && (e.allDay || Date.parse(e.start) >= day.getTime()))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .slice(0, MESSAGE_CHOICE_LIMIT)
    .map((e): MessageChoice => ({
      key: `event:${e.id}|${e.start}`,
      kind: 'event',
      text: e.title,
      detail: e.allDay ? null : clock(new Date(e.start)),
    }));
  const taskChoices = tasks
    .filter(t => !t.completed && !t.archived && !t.parentId && t.id !== excludeTaskId
      && !!t.dueDate && calendarKey(new Date(t.dueDate)) === key)
    .slice(0, MESSAGE_CHOICE_LIMIT)
    .map((t): MessageChoice => ({ key: `task:${t.id}`, kind: 'task', text: t.title, detail: null }));
  return [...eventChoices, ...taskChoices];
}
