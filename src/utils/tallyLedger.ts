/**
 * The running counts kept on synced rows (a habit's slips today, a task's
 * supply and postpones, an unlock's play time, a recipe's cook counts, a
 * grocery item's purchases), as change records (`tally_changes`, database.ts).
 *
 * Each count is a column on its row, and a row syncs whole under last writer
 * wins, so two devices each adding one while apart wrote the same number twice
 * and one of the two changes was lost. Triggers on the columns
 * (`tallyTriggerStatements`, syncTracking.ts) now record every local change as
 * a row of its own, whoever made it: an `add` of the difference when a count
 * moves, a `set` when it starts or stops being a count at all (null). After a
 * sync, each count the sync touched is put back to what its records add up to
 * (`recomputeTallies`), so both devices' changes survive.
 *
 * A count kept for a period (slips for `slip_date`, play time for `play_day`)
 * is recorded under that period and counts only its own period's records: the
 * first change of a new day starts from a zero shared by every device, so two
 * devices' first slips of the day both count.
 */

export interface TallyChange {
  id: string;
  kind: 'set' | 'add';
  /** `set`: the value (null for "not a count"). `add`: the difference. */
  amount: number | null;
  at: string;
}

// A set and an add in the same millisecond (a row inserted and then changed
// at once) are a start and a change to it, so the set sorts first.
function byTime(a: TallyChange, b: TallyChange): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (a.kind !== b.kind) return a.kind === 'set' ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * What one count's records (one row, one column, one period) add up to: the
 * latest `set` and every `add` after it, never below zero. `undefined` when
 * there is no `set` to start from, so the column is left as it is.
 */
export function tallyValue(changes: readonly TallyChange[]): number | null | undefined {
  const sorted = [...changes].sort(byTime);
  let start = -1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].kind === 'set') { start = i; break; }
  }
  if (start < 0) return undefined;
  const base = sorted[start].amount;
  if (base === null) return null;
  let value = base;
  for (const c of sorted.slice(start + 1)) {
    if (c.kind === 'add' && c.amount !== null) value += c.amount;
  }
  return Math.max(0, value);
}
