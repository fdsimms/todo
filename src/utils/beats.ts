import type { Task } from '../types';
import { isDoneByOther, isMissed } from './missed';
import { isNegativeTask } from './negativeHabits';

/**
 * The row of beats: one dot for each thing there is to do, ending in the check
 * from the app icon (`Beats` draws it). Day, project and fast all read the same
 * way, so how many there are and how many are filled is worked out once, here.
 */
export interface BeatRow {
  /** Dots before the check. */
  dots: number;
  /**
   * How many of them are filled, from the left: done first, then `byOther`,
   * then `missed`, the last two of which are counted here too.
   */
  filled: number;
  byOther: number;
  missed: number;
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
 * Something left to do always leaves the check open, and each kind there is at
 * least one of always gets a dot, however the shares round.
 *
 * The check stands for one of the things itself. With nothing left that is one
 * the user did; with none of those, every dot is drawn and the check is extra,
 * so a miss or somebody else's work is never swallowed by it.
 */
export function beatRow({ total, done, byOther, missed, width, size }: {
  total: number;
  done: number;
  byOther: number;
  missed: number;
  width: number;
  size: number;
}): BeatRow | null {
  if (total <= 0 || width <= 0) return null;
  const count = Math.min(total, MAX_BEATS);
  const checkFilled = done + byOther + missed >= total;
  const dots = checkFilled && done <= 0 ? count : count - 1;
  const share = (n: number) => {
    if (n <= 0) return 0;
    return total === count ? n : Math.max(1, Math.round((n / total) * count));
  };
  const missedDots = Math.min(dots, share(missed));
  let otherDots = Math.min(dots - missedDots, share(byOther));
  const room = dots - missedDots - otherDots;
  const doneDots = checkFilled && done > 0 ? room : Math.min(room, share(done));
  // With nothing left and none of it the user's, rounding can't leave an open dot.
  if (checkFilled && done <= 0 && byOther > 0) otherDots = dots - missedDots;
  const missedOnly = checkFilled && done <= 0 && byOther <= 0;
  const missedDrawn = missedOnly ? dots : missedDots;
  const filled = doneDots + otherDots + missedDrawn;
  // dots * (size + gap) + check = width
  const units = dots * (1 + GAP_RATIO) + BEAT_CHECK_SCALE;
  const fitted = Math.max(MIN_SIZE, Math.min(size, Math.floor((width / units) * 2) / 2));
  const gap = dots === 0
    ? 0
    : Math.max(1, Math.min(fitted * GAP_RATIO, (width - fitted * (dots + BEAT_CHECK_SCALE)) / dots));
  return { dots, filled, byOther: otherDots, missed: missedDrawn, checkFilled, size: fitted, gap };
}

/**
 * Today as beats: what the day closed out, out of that and what is still on it. A
 * row just checked off is in both lists for a moment (Today holds it while its
 * checkmark plays), so it counts once, as closed. A "don't do this" habit isn't
 * something to finish, so it isn't a beat: it would keep the check open all day.
 */
export function dayTally(
  visible: readonly Pick<Task, 'id' | 'completed' | 'polarity'>[],
  settled: readonly Pick<Task, 'id' | 'missedAt' | 'doneByOtherAt'>[],
): { done: number; byOther: number; missed: number; total: number } {
  const closed = new Set<string>();
  let done = 0;
  let byOther = 0;
  let missed = 0;
  for (const task of settled) {
    closed.add(task.id);
    if (isMissed(task)) missed++;
    else if (isDoneByOther(task)) byOther++;
    else done++;
  }
  let left = 0;
  for (const task of visible) {
    if (!task.completed && !closed.has(task.id) && !isNegativeTask(task)) left++;
  }
  return { done, byOther, missed, total: closed.size + left };
}

/** What a screen reader says for the day's row, each kind counted on its own. */
export function describeDayTally({ done, byOther, missed, total }: ReturnType<typeof dayTally>): string {
  if (total === 0) return 'Nothing on today';
  return [
    `${done} of ${total} done today`,
    byOther > 0 ? `${byOther} done by someone else` : null,
    missed > 0 ? `${missed} missed` : null,
  ].filter(Boolean).join(', ');
}
