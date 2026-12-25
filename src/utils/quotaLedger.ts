/**
 * A daily target's count as change records (`quota_changes`, database.ts).
 *
 * The count, the streak a unit-counting target adds to and the tap times used
 * to be three columns on the task row and nothing else, so two phones each
 * logging a glass while apart wrote 1 over 0 twice, and sync kept whichever
 * row was stamped last: two glasses drunk, one counted. Each tap is now a row
 * of its own, and the columns on the task are what these rows add up to,
 * recomputed after every sync (`recomputeQuotaTallies`), so both phones' taps
 * survive.
 *
 * Four kinds of row:
 * - `set`: a writer that puts the count somewhere outright (a new day's reset,
 *   a completion filling it to the target, a reopen, the water log moving it).
 *   Everything before the latest one is history and no longer counted.
 * - `tap`: one unit logged, +1 to the count and +`streak` to the streak.
 * - `undo`: one unit taken back. It names the tap it undoes when there is one
 *   after the latest `set`, under an id derived from that tap, so two phones
 *   undoing the same tap write one row between them.
 * - `close`: the day ended (`dbClosingDay`), which moves the streak and not
 *   the count. It is dated just after the last change the device closing it
 *   knew of, so a tap or a finish it hadn't heard of yet still counts. Stored as
 *   a `set` under a derived id, and read only while the task is closed: a day
 *   that turns out to be open again closes afresh.
 */

/** How many tap times a task keeps (Task.quotaTapTimes). */
export const QUOTA_TAP_HISTORY = 50;

export type QuotaChangeKind = 'set' | 'tap' | 'undo' | 'close';

export interface QuotaChange {
  id: string;
  kind: QuotaChangeKind;
  /** `set`: the count. `tap`: 1. `undo`: -1. */
  count: number;
  /** `set`/`close`: the streak. `tap`/`undo`: what it added or takes back. */
  streak: number;
  /** `set` only: the tap times it carries forward. */
  tapTimes: string[];
  /** `undo` only: the tap it takes back, or null for one from before the latest `set`. */
  undoes: string | null;
  /** When it happened (an ISO instant), which orders the rows. */
  at: string;
}

export interface QuotaTally {
  progressCount: number;
  streakCount: number;
  tapTimes: string[];
}

// A set and a tap in the same millisecond are a start and a change to it, so
// the set sorts first.
function byTime(a: QuotaChange, b: QuotaChange): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if ((a.kind === 'set') !== (b.kind === 'set')) return a.kind === 'set' ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The rows that still count: the latest `set` and everything after it, oldest first. Null without a `set`. */
function liveChanges(changes: readonly QuotaChange[]): { base: QuotaChange; after: QuotaChange[] } | null {
  const sorted = [...changes].sort(byTime);
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].kind === 'set') return { base: sorted[i], after: sorted.slice(i + 1) };
  }
  return null;
}

/**
 * What the rows add up to. Null when there is no `set` row to start from: the
 * task row's own columns are then the only record, and nothing should
 * overwrite them.
 */
export function quotaTally(changes: readonly QuotaChange[]): QuotaTally | null {
  const live = liveChanges(changes);
  if (!live) return null;
  const { base, after } = live;
  const tapIds = new Set(after.filter(c => c.kind === 'tap').map(c => c.id));
  // An undo counts only when its tap does: one naming a tap from before the
  // latest set is history along with the tap.
  const undone = new Set<string>();
  let count = base.count;
  let streak = base.streak;
  let times = [...base.tapTimes];
  const timeOf = new Map<string, string>();
  for (const c of after) {
    if (c.kind === 'tap') {
      count += 1;
      streak += c.streak;
      times.push(c.at);
      timeOf.set(c.id, c.at);
    } else if (c.kind === 'close') {
      streak = c.streak;
    } else if (c.kind === 'undo') {
      if (c.undoes !== null) {
        if (!tapIds.has(c.undoes) || undone.has(c.undoes)) continue;
        undone.add(c.undoes);
        const at = timeOf.get(c.undoes);
        const index = at === undefined ? -1 : times.lastIndexOf(at);
        if (index >= 0) times.splice(index, 1);
      } else {
        times = times.slice(0, -1);
      }
      count = Math.max(0, count - 1);
      streak = Math.max(0, streak + c.streak);
    }
  }
  return { progressCount: count, streakCount: streak, tapTimes: times.slice(-QUOTA_TAP_HISTORY) };
}

/** The latest tap after the latest `set` that nothing has undone: what an undo takes back. */
export function latestLiveTap(changes: readonly QuotaChange[]): QuotaChange | null {
  const live = liveChanges(changes);
  if (!live) return null;
  const undone = new Set(live.after.filter(c => c.kind === 'undo' && c.undoes !== null).map(c => c.undoes));
  for (let i = live.after.length - 1; i >= 0; i--) {
    const c = live.after[i];
    if (c.kind === 'tap' && !undone.has(c.id)) return c;
  }
  return null;
}

type TalliedTask = { progressCount: number; streakCount: number; quotaTapTimes?: readonly string[] | null };

/** Whether a task's own columns already say what `tally` says. */
export function tallyMatches(task: TalliedTask, tally: QuotaTally | null): boolean {
  return countMatches(task, tally) && task.streakCount === tally?.streakCount;
}

/** `tallyMatches`, but for the streak: the same count, tapped at the same times. */
export function countMatches(task: TalliedTask, tally: QuotaTally | null): boolean {
  if (!tally) return false;
  const times = task.quotaTapTimes ?? [];
  return task.progressCount === tally.progressCount
    && times.length === tally.tapTimes.length
    && times.every((t, i) => t === tally.tapTimes[i]);
}
