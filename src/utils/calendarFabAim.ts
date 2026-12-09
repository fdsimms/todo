import { slotMinutesAt } from './dayTimeline';

/**
 * Where the dragged add button points on the Week and 3 Day grids.
 *
 * Window-space throughout, like `fabDrop.ts`: the button lives in a sibling of
 * the scroll view, so the page position from its responder and a
 * `measureInWindow` of the grid are the two numbers that already agree.
 */

/**
 * How far above the finger the slot is read, in points. The button is drawn
 * under the finger, so a slot read at the finger's own spot is the one place
 * the preview can't be seen. A little more than the button's radius puts it
 * just above the button's top edge.
 */
export const FAB_AIM_OFFSET = 40;

export interface AimGrid {
  /** Window x of the first column's left edge, past the hour gutter. */
  left: number;
  /** Width of all the columns together. */
  width: number;
  /** Window y of the top of the time axis at the current scroll offset. */
  axisTop: number;
  columnCount: number;
  firstMinute: number;
  lastMinute: number;
  hourHeight: number;
}

export interface AimViewport {
  top: number;
  bottom: number;
}

export interface Aim {
  /** Index into the grid's columns. */
  index: number;
  /** Minutes from that column's day start, snapped as a tap's are. */
  minutes: number;
}

/**
 * Where the axis top is now, given where it was measured. The grid moves up
 * by exactly what the list scrolled since, so a measurement taken when the
 * drag began stays right while the drag scrolls the list.
 */
export function axisTopAfterScroll(topAtStart: number, offsetAtStart: number, offsetNow: number): number {
  return topAtStart - (offsetNow - offsetAtStart);
}

/**
 * The day and time the button is aimed at, or null when the aim point is off
 * the grid sideways, or above or below the part of it on screen (the headers
 * above the list, the tab bar below it), so a drop there isn't a drop on a
 * time the person can't see.
 */
export function aimAtGrid(
  pageX: number,
  pageY: number,
  grid: AimGrid,
  viewport: AimViewport,
): Aim | null {
  if (!(grid.width > 0) || grid.columnCount <= 0) return null;
  const y = pageY - FAB_AIM_OFFSET;
  if (y < viewport.top || y > viewport.bottom) return null;
  if (pageX < grid.left || pageX >= grid.left + grid.width) return null;
  const index = Math.min(
    grid.columnCount - 1,
    Math.floor(((pageX - grid.left) / grid.width) * grid.columnCount),
  );
  return {
    index,
    minutes: slotMinutesAt(y - grid.axisTop, grid.firstMinute, grid.lastMinute, grid.hourHeight),
  };
}
