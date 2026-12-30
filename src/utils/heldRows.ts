/**
 * A list that keeps a row on screen for a moment after the write that removes it,
 * so the control that was tapped can show it was (the morning check-in).
 */

/** A row as it looked when it was answered, and where it sat in the list. */
export interface HeldRow<T> {
  row: T;
  index: number;
}

/**
 * `live` with every held row back in its place. A held row wins over a live one
 * with the same id, so it doesn't change under the finger mid-hold.
 */
export function withHeldRows<T extends { id: string }>(live: readonly T[], held: readonly HeldRow<T>[]): T[] {
  const heldIds = new Set(held.map(h => h.row.id));
  const rows = live.filter(r => !heldIds.has(r.id));
  for (const h of [...held].sort((a, b) => a.index - b.index)) {
    rows.splice(h.index, 0, h.row);
  }
  return rows;
}
