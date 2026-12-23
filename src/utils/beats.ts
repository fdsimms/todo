import type { Task } from '../types';
import { isNegativeTask } from './negativeHabits';

/**
 * The row of beats: one dot for each thing there is to do, ending in the check
 * from the app icon (`Beats` draws it). Day, project and fast all read the same
 * way, so how many there are and how many are filled is worked out once, here.
 */
export interface BeatRow {
  /** Dots before the check. */
  dots: number;
  /** How many of them are filled, from the left. */
  filled: number;
  /** The check fills only when everything is done. */
  checkFilled: boolean;
  /** Dot diameter and the space between two, in points. */
  size: number;
  gap: number;
}

/** The check is drawn this much larger than a dot. */
export const BEAT_CHECK_SCALE = 1.7;

/** Past this many a dot is too small to count, so each one stands for a share of the day instead. */
export const MAX_BEATS = 40;

const MIN_SIZE = 5;
/** The gap against the dot: under half, so the row reads as one line. */
const GAP_RATIO = 0.45;

/**
 * Null with nothing to draw. `width` is the row's room; `size` the dot it
 * aims for, which it goes under when there are too many to fit.
 *
 * Something left to do always leaves the check open, and something done always
 * fills at least one dot, however the shares round.
 */
export function beatRow({ total, done, width, size }: {
  total: number;
  done: number;
  width: number;
  size: number;
}): BeatRow | null {
  if (total <= 0 || width <= 0) return null;
  const doneCapped = Math.max(0, Math.min(done, total));
  const count = Math.min(total, MAX_BEATS);
  const checkFilled = doneCapped >= total;
  const dots = count - 1;
  const share = total === count ? doneCapped : Math.round((doneCapped / total) * count);
  const filled = checkFilled ? dots : Math.min(dots, doneCapped > 0 ? Math.max(1, share) : 0);
  // dots * (size + gap) + check = width
  const units = dots * (1 + GAP_RATIO) + BEAT_CHECK_SCALE;
  const fitted = Math.max(MIN_SIZE, Math.min(size, Math.floor((width / units) * 2) / 2));
  const gap = dots === 0
    ? 0
    : Math.max(1, Math.min(fitted * GAP_RATIO, (width - fitted * (dots + BEAT_CHECK_SCALE)) / dots));
  return { dots, filled, checkFilled, size: fitted, gap };
}

/**
 * Today as beats: what the day finished, out of that and what is still on it. A
 * row just checked off is in both lists for a moment (Today holds it while its
 * checkmark plays), so it counts once, as done. A "don't do this" habit isn't
 * something to finish, so it isn't a beat: it would keep the check open all day.
 */
export function dayTally(
  visible: readonly Pick<Task, 'id' | 'completed' | 'polarity'>[],
  completed: readonly Pick<Task, 'id'>[],
): { done: number; total: number } {
  const done = new Set(completed.map(t => t.id));
  let left = 0;
  for (const task of visible) {
    if (!task.completed && !done.has(task.id) && !isNegativeTask(task)) left++;
  }
  return { done: done.size, total: done.size + left };
}
