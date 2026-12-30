import type { Task } from '../types';
import { dayKeyToDate, getLogicalDayKey, getTaskDayStart } from './dateUtils';
import { isRealCompletion } from './missed';

/**
 * What Today's empty state says, and the count behind it.
 *
 * An empty Today has always read "All clear / Nothing to do right now", which
 * covers two quite different days with the same sentence: one where nothing
 * was ever on the list, and one where you finished everything that was. The
 * screen knows the difference — it already counts the day's completions for
 * the header's "40m done" and "2h 15m planned" — and the second of those is the
 * only moment in the app where finishing a whole day is acknowledged at all.
 */

/**
 * The top-level tasks genuinely finished within one logical day.
 *
 * `dayKey` rather than a Date so the comparison is an equality on the day a
 * completion *belongs to*, which is what `getLogicalDayKey` is for: a task
 * ticked off at 1am under a 4am reset belongs to the day before, the same way
 * every other day-boundary read in the app treats it. A calendar-day check
 * (date-fns `isToday`) drops those completions at midnight instead, three
 * hours before the day they belong to is over.
 *
 * Excludes subtasks, since a checked-off step under a live parent isn't a task
 * finished, and anything marked missed or done by someone else
 * (`isRealCompletion`).
 */
export function completedOnDay(tasks: Task[], dayKey: string, dayResetTime?: string): Task[] {
  return settledOnDay(tasks, dayKey, dayResetTime).filter(isRealCompletion);
}

/**
 * Every task closed out on a day, however it was: done, done by someone else or
 * missed. What Today's dots draw, one color and shape each.
 */
export function settledOnDay(tasks: Task[], dayKey: string, dayResetTime?: string): Task[] {
  // Nothing finished before the day started can belong to it (a logical day
  // never starts later than a later moment's does), so that one comparison
  // rules out nearly all of history before the day key, which is the
  // expensive part, is worked out. Today calls this on every task write, over
  // every completion there has ever been.
  const dayStart = getTaskDayStart(dayKeyToDate(dayKey), dayResetTime).getTime();
  // And that comparison is made on the text where it can be. A stamp as
  // `toISOString` writes it (24 characters, ending in Z) sorts the way its
  // moment does, so nearly every row is ruled out without parsing a date at
  // all; one in any other shape is parsed as before.
  const dayStartIso = new Date(dayStart).toISOString();
  return tasks.filter(t => {
    const at = t.completedAt;
    if (at == null || t.parentId) return false;
    const canonical = at.length === 24 && at.charCodeAt(23) === 90;
    if (canonical ? at < dayStartIso : Date.parse(at) < dayStart) return false;
    return t.completed && getLogicalDayKey(new Date(at), dayResetTime) === dayKey;
  });
}

/**
 * The subtitle under "All clear".
 *
 * Only the finished-the-day case is named. The other two are deliberately left
 * on one sentence: an empty Today can also mean everything left is *later*
 * today (a time-of-day segment that hasn't opened, a daily target on pace —
 * those render in the Later Today section below the empty state, not as rows),
 * so "nothing scheduled" would be wrong there and "nothing to do right now" is
 * true of both.
 *
 * The count alone, no time: the header directly above already reads "40m done"
 * from the same completions whenever the estimates exist, and saying it twice
 * on one screen is worse than saying it once.
 */
export function describeAllClear(opts: { filtered: boolean; doneToday: number }): string {
  if (opts.filtered) return 'No tasks match these filters';
  if (opts.doneToday > 0) {
    return `${opts.doneToday} task${opts.doneToday === 1 ? '' : 's'} done today`;
  }
  return 'Nothing to do right now';
}

/**
 * Whether Today's empty state plays the beat (the mark animating in, with its
 * haptic and, if switched on, its sound) rather than showing the mark at rest.
 *
 * Only on a day something was finished, since the beat marks finishing and an
 * empty day has nothing to mark; never through a filter, which empties the list
 * without anything being done; and once per logical day, so it stays a reward
 * rather than something that replays every time Today happens to be empty.
 */
export function shouldPlayBeat(opts: {
  filtered: boolean;
  doneToday: number;
  lastDayKey: string | null;
  todayKey: string;
}): boolean {
  return !opts.filtered && opts.doneToday > 0 && opts.lastDayKey !== opts.todayKey;
}
