/**
 * How a segmented control's options share its track, so that no label is cut short.
 *
 * Equal segments while every label fits one. When one doesn't, the row is shared out by
 * label instead, so a long label takes the room the short ones aren't using. When even
 * that is too tight (a long set, or larger text), the options go onto as few rows as
 * hold every label whole, each row filling the track.
 *
 * Widths are each option's whole segment, its padding and icon included, and measured in
 * the chosen segment's heavier type: measured in the lighter one, picking an option would
 * change what fits.
 */

export interface SegmentRow {
  /** The options on this row, as places in the control's own list. */
  indexes: number[];
  /**
   * What each segment starts from before the row's spare room is shared out, or null for
   * equal segments. A number rather than the label's own width, which grows as it's chosen.
   */
  basis: number[] | null;
}

const EQUAL = null;

/** The narrowest track these options fit side by side in, each as wide as its own label. */
function widthNeeded(indexes: readonly number[], widths: readonly number[], gap: number): number {
  return indexes.reduce((sum, i) => sum + widths[i], 0) + gap * (indexes.length - 1);
}

function fitsEqually(indexes: readonly number[], perRow: number, widths: readonly number[], inner: number, gap: number): boolean {
  const segment = (inner - gap * (perRow - 1)) / perRow;
  return indexes.every(i => widths[i] <= segment);
}

/** `count` rows in order, as even as they come, with the short row last. Null when that makes fewer rows. */
function evenSplit(indexes: readonly number[], count: number): number[][] | null {
  const perRow = Math.ceil(indexes.length / count);
  const rows: number[][] = [];
  for (let i = 0; i < indexes.length; i += perRow) rows.push(indexes.slice(i, i + perRow));
  return rows.length === count ? rows : null;
}

/** `count` rows in order whose widest needs the least room, for a set an even split can't hold. */
function tightestSplit(indexes: readonly number[], count: number, need: (row: readonly number[]) => number): number[][] {
  if (count === 1) return [[...indexes]];
  let best: number[][] = [];
  let bestNeed = Infinity;
  // Longest first row first, so a tie keeps the short row at the bottom.
  for (let first = indexes.length - count + 1; first >= 1; first--) {
    const rows = [indexes.slice(0, first), ...tightestSplit(indexes.slice(first), count - 1, need)];
    const widest = Math.max(...rows.map(need));
    if (widest < bestNeed) {
      best = rows;
      bestNeed = widest;
    }
  }
  return best;
}

/**
 * The rows to draw, or null to draw the control the plain way: one row of equal segments,
 * or the equal grid `columns` asks for. A grid that can't hold its labels keeps at least
 * as many rows as it had.
 */
export function segmentLayout(
  widths: readonly number[],
  inner: number,
  gap: number,
  columns?: number,
): SegmentRow[] | null {
  const count = widths.length;
  if (count === 0 || !(inner > 0)) return null;
  const all = widths.map((_, i) => i);
  const perRow = columns === undefined ? count : Math.max(1, Math.floor(columns));
  if (fitsEqually(all, perRow, widths, inner, gap)) return null;

  const need = (row: readonly number[]) => widthNeeded(row, widths, gap);
  const holds = (rows: number[][]) => rows.every(row => need(row) <= inner);
  const drawn = (indexes: number[]): SegmentRow => ({
    indexes,
    basis: fitsEqually(indexes, indexes.length, widths, inner, gap) ? EQUAL : indexes.map(i => widths[i]),
  });

  for (let rowCount = Math.ceil(count / perRow); rowCount < count; rowCount++) {
    const even = evenSplit(all, rowCount);
    if (even && holds(even)) return even.map(drawn);
    const tightest = tightestSplit(all, rowCount, need);
    if (holds(tightest)) return tightest.map(drawn);
  }
  // One to a row, the whole track each. A label wider than that wraps.
  return all.map(i => ({ indexes: [i], basis: EQUAL }));
}
