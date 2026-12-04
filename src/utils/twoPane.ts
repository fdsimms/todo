import { clampWidth, sidebarWidthFor, type WidePrefs } from './frameWidth';

/**
 * When a screen shows a list and the thing selected in it side by side.
 *
 * Below this window width a screen is the single column it always was, and
 * opening a row pushes its page. From it, the sidebar (`sidebarWidthFor`) takes
 * its share and what is left holds the list and the open page together.
 */

/**
 * The window width from which two panes fit. Less the 236pt sidebar this leaves
 * 864pt, which is the list below plus a page at least as wide as a phone's.
 */
export const TWO_PANE_MIN_WINDOW_WIDTH = 1100;

/** The list pane's width at the breakpoint, and the narrowest it gets. */
export const TWO_PANE_LIST_WIDTH = 400;

/** The widest the list pane gets, so a row stays a length the eye can track. */
export const TWO_PANE_LIST_MAX_WIDTH = 560;

/** How much of the room beside the sidebar the list takes, between the two widths above. */
const TWO_PANE_LIST_SHARE = 0.4;

/** The narrowest the list pane can be dragged: a row's title and its meta on two lines. */
export const TWO_PANE_LIST_DRAG_MIN_WIDTH = 300;

/** The widest a dragged pane gets, list or board task pane: a column's width, past which rows only spread. */
export const PANE_DRAG_MAX_WIDTH = 720;

/** What a dragged list pane always leaves the page beside it: a phone's width. */
export const TWO_PANE_DETAIL_MIN_WIDTH = 360;

/**
 * The list pane's width in a window this wide. Until its edge is dragged it
 * grows with the window (a fixed 400pt left a big window's list wrapping
 * titles beside a page with room to spare); at the breakpoint it is 400, which
 * leaves the page a phone's width there. A dragged width is kept within its
 * bounds and within what the window leaves the page, so a window made smaller
 * afterwards squeezes the list back rather than the page.
 */
export function twoPaneListWidthFor(windowWidth: number, prefs: WidePrefs): number {
  const room = windowWidth - sidebarWidthFor(windowWidth, prefs);
  if (prefs.listPaneWidth !== null) {
    return clampWidth(prefs.listPaneWidth, TWO_PANE_LIST_DRAG_MIN_WIDTH, Math.min(PANE_DRAG_MAX_WIDTH, room - TWO_PANE_DETAIL_MIN_WIDTH));
  }
  return Math.min(TWO_PANE_LIST_MAX_WIDTH, Math.max(TWO_PANE_LIST_WIDTH, Math.round(room * TWO_PANE_LIST_SHARE)));
}

/**
 * The screens that have a second pane. On these the app's column
 * (`MAX_CONTENT_WIDTH`) is lifted, because two panes are wider than one column
 * by design; every other screen keeps the cap.
 */
export const TWO_PANE_ROUTES: ReadonlySet<string> = new Set(['Today', 'Groceries', 'Recipes', 'Projects']);

/** Whether a window this wide has room for two panes. */
export function twoPaneFor(windowWidth: number): boolean {
  return windowWidth >= TWO_PANE_MIN_WINDOW_WIDTH;
}

/**
 * The layout a screen keeps while a form is open in it, given what the window
 * just did. `hold` is the layout being kept (true for two panes), or null when
 * the window's own is in use; `previousRoom` and `room` are whether the window
 * had room for two panes a render ago and now.
 *
 * Crossing the breakpoint with an editor open swaps its host (a sheet for a
 * pane, or back), and a form can't survive that: it is a different component
 * in a different place, so it comes back fresh and an unsaved edit is gone.
 * Resizing is the Mac's main gesture and it takes one nudge across 1100pt to do
 * it. So the layout the editor opened in is kept until it closes, which is the
 * caller's `null`, or until the window comes back to it.
 */
export function nextLayoutHold(
  hold: boolean | null,
  previousRoom: boolean,
  room: boolean,
  editorOpen: boolean,
): boolean | null {
  if (hold !== null) return hold === room ? null : hold;
  return editorOpen && previousRoom !== room ? previousRoom : null;
}

/**
 * How far in from the column's right edge the floating bars' layer ends
 * (`FloatingLayer`): none, except on a two-pane screen, where the layer ends at
 * the list so a bar sits over the list and beside the add button instead of
 * stretching across the page too. The uncapped column is the window less the
 * sidebar, which is what the list's width comes off.
 *
 * Today as a board (`todayBoardPane`, null while Today isn't drawing one) has
 * no list pane: the board is the whole column while nothing is open, and the
 * column less the task pane while a task is, so the layer follows that instead.
 */
export function floatingLayerInsetFor(
  windowWidth: number,
  route: string | null | undefined,
  prefs: WidePrefs,
  todayBoardPane: TodayBoardPane | null,
): number {
  if (!columnUncappedFor(windowWidth, route)) return 0;
  if (route === 'Today' && todayBoardPane !== null) {
    return todayBoardPane === 'open' ? boardPaneWidthFor(windowWidth, prefs) : 0;
  }
  return Math.max(0, windowWidth - sidebarWidthFor(windowWidth, prefs) - twoPaneListWidthFor(windowWidth, prefs));
}

/**
 * Today's board (`todayWideLayout: 'board'`, docs/arch/wide-layout.md, "Today's
 * board"): its sections dealt into columns across the window, with the task
 * editor in a pane at the right only while a task is open.
 */

/** Whether the board's task pane is showing a task. */
export type TodayBoardPane = 'open' | 'closed';

/** The task pane beside the board at the two-pane breakpoint, and the narrowest it gets: a phone's width and a margin. */
export const BOARD_PANE_WIDTH = 420;

/** The widest the board's task pane gets. The editor is a phone-shaped form, so past this it only spreads its rows. */
export const BOARD_PANE_MAX_WIDTH = 520;

/**
 * The narrowest a board column gets, so a title still fits beside a row's
 * checkbox and its chips. It includes the 16pt margin a task card keeps on each
 * side, which is also what separates two columns. At 320 a 1,500pt window dealt
 * four columns, and a stack's name ("Supplements") and a Leave by row's title
 * were cut to a few letters; 380 gives such a window three roomy columns.
 */
export const BOARD_COLUMN_MIN_WIDTH = 380;

/**
 * The widest the board's header and footer (the tips, the Pinned Tasks block,
 * Later Today) get. They are full-width bands over the columns, and across a
 * 1,400pt window a sentence of tip ran one line and a pinned stack held one
 * short row in a bar the width of the screen.
 */
export const BOARD_BAND_MAX_WIDTH = 760;

/** The most columns a board deals into, so a section is never a sliver on a 32-inch display. */
export const BOARD_MAX_COLUMNS = 4;

/** Space between two board columns beyond the cards' own margins: none, since those already make a 32pt gutter. */
export const BOARD_COLUMN_GAP = 0;

/** The narrowest the board's task pane can be dragged: the editor at a phone's width. */
export const BOARD_PANE_DRAG_MIN_WIDTH = 360;

/**
 * The task pane's width beside the board: a third of the room, between the two
 * widths above, until its edge is dragged. A dragged width always leaves the
 * board one column (`BOARD_COLUMN_MIN_WIDTH`).
 */
export function boardPaneWidthFor(windowWidth: number, prefs: WidePrefs): number {
  const room = windowWidth - sidebarWidthFor(windowWidth, prefs);
  if (prefs.boardPaneWidth !== null) {
    return clampWidth(prefs.boardPaneWidth, BOARD_PANE_DRAG_MIN_WIDTH, Math.min(PANE_DRAG_MAX_WIDTH, room - BOARD_COLUMN_MIN_WIDTH));
  }
  return Math.min(BOARD_PANE_MAX_WIDTH, Math.max(BOARD_PANE_WIDTH, Math.round(room / 3)));
}

/**
 * How many columns a board `boardWidth` wide deals its sections into: as many as
 * fit at `BOARD_COLUMN_MIN_WIDTH` with the gaps between them, at least one and
 * at most `BOARD_MAX_COLUMNS`. `boardWidth` is the board's own content width,
 * after its side padding and any task pane.
 */
export function boardColumnsFor(boardWidth: number): number {
  const fit = Math.floor((boardWidth + BOARD_COLUMN_GAP) / (BOARD_COLUMN_MIN_WIDTH + BOARD_COLUMN_GAP));
  return Math.max(1, Math.min(BOARD_MAX_COLUMNS, fit));
}

/**
 * Whether the app's column is lifted for the screen on show. `route` is the
 * focused route, not the tab under it: a page pushed over a two-pane screen is
 * a single column again, so it keeps the cap.
 */
export function columnUncappedFor(windowWidth: number, route: string | null | undefined): boolean {
  return twoPaneFor(windowWidth) && route != null && TWO_PANE_ROUTES.has(route);
}
