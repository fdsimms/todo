import type { TimelineEntry } from './dayTimeline';

/**
 * The "tail" of a short event in the 3 Day and Week grids: a striped strip
 * under its block that holds the rest of a title the block is too short for.
 * The strip is not part of the event. It never takes time from anything, so
 * these two functions decide only where it may go and how tall it is.
 */

/** A tail shorter than this reads as a smudge on the block's edge, so it is left off. */
export const MIN_TAIL_HEIGHT = 6;

/** A tail makes room for at most this many lines of title; a longer title still ends in an ellipsis. */
export const MAX_TAIL_TITLE_LINES = 3;

type TailEntry = Pick<TimelineEntry, 'startMinutes' | 'endMinutes' | 'labelMinutes' | 'instant' | 'rail'>;

/**
 * The minute a tail under `entries[index]` has to stop at (the start of the next
 * thing in the column, or `dayMinutes` when nothing follows), or null when it
 * can have none because something else runs during the entry. An overlap means
 * the entry is already cascaded or in a lane beside another, and a tail would
 * land on top of whatever shares its column.
 *
 * A rail runs down the column's left edge and blocks sit in past it, so a rail
 * that overlaps the entry doesn't stop its tail. A rail's header that starts
 * later does: it is drawn at the column's left like any block.
 */
export function tailLimitMinutes(entries: readonly TailEntry[], index: number, dayMinutes: number): number | null {
  const entry = entries[index];
  if (!entry) return null;
  let limit = dayMinutes;
  for (let i = 0; i < entries.length; i++) {
    if (i === index) continue;
    const other = entries[i];
    if (other.rail === null) {
      const overlaps = other.startMinutes < entry.endMinutes
        && (other.endMinutes > entry.startMinutes || (other.instant && other.startMinutes >= entry.startMinutes));
      if (overlaps) return null;
    }
    if (other.labelMinutes >= entry.endMinutes) limit = Math.min(limit, other.labelMinutes);
  }
  return limit;
}

/**
 * How far below its block a tail reaches, in points: what `lines` of title need
 * beyond the block, held to the `room` before the next thing. 0 when the block
 * already holds the title or the tail would be under `MIN_TAIL_HEIGHT`.
 */
export function tailHeightFor(opts: {
  lines: number;
  blockHeight: number;
  room: number;
  lineHeight: number;
  padding: number;
}): number {
  const lines = Math.min(opts.lines, MAX_TAIL_TITLE_LINES);
  const needed = lines * opts.lineHeight + opts.padding - opts.blockHeight;
  const tail = Math.min(needed, opts.room);
  return tail >= MIN_TAIL_HEIGHT ? tail : 0;
}
