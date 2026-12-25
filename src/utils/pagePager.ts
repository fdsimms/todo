/** How far a page has to be dragged, as a share of its width, to turn rather than spring back. */
export const PAGE_TURN_FRACTION = 0.33;
/** How fast (points per ms) a sideways flick has to be to turn the page whatever the distance. */
export const PAGE_FLING_VELOCITY = 0.4;

/**
 * Where a released drag settles: `1` the next page, `-1` the previous, `0` back
 * where it was.
 *
 * `position` is where the page sits when the finger lifts (negative once it has
 * moved left, toward the next page) and `velocity` the finger's last speed
 * (negative moving left). A flick decides on its own, unless it runs against
 * the way the page was dragged, which is a change of mind. Otherwise the page
 * turns once it has crossed `PAGE_TURN_FRACTION` of the width.
 */
export function pageTurnFor(position: number, velocity: number, width: number): -1 | 0 | 1 {
  if (width <= 0) return 0;
  if (Math.abs(velocity) > PAGE_FLING_VELOCITY) {
    if (position !== 0 && Math.sign(velocity) !== Math.sign(position)) return 0;
    return velocity < 0 ? 1 : -1;
  }
  if (Math.abs(position) > width * PAGE_TURN_FRACTION) return position < 0 ? 1 : -1;
  return 0;
}

/**
 * A drag's position held to one page either side, so the neighbors never leave
 * a gap, and to where it is on a side `canTurn` says has no page of its own.
 */
export function clampPagePosition(position: number, width: number, canTurn: (direction: 1 | -1) => boolean): number {
  if (position !== 0 && !canTurn(position < 0 ? 1 : -1)) return 0;
  return Math.max(-width, Math.min(width, position));
}

/** How many arrow taps wait their turn while a page is sliding. More than this and a run of taps would play on after the finger stopped. */
export const MAX_QUEUED_TURNS = 3;

/**
 * The turns still to make after an arrow is tapped while a page is sliding:
 * positive for later pages, negative for earlier ones. A tap the other way
 * takes one back, so the screen ends where the taps add up to.
 */
export function queueTurn(queued: number, direction: 1 | -1): number {
  return Math.max(-MAX_QUEUED_TURNS, Math.min(MAX_QUEUED_TURNS, queued + direction));
}
