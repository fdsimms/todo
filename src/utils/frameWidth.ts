/**
 * How wide the app's column gets on a window wider than a phone.
 *
 * The layout is built for a phone: every row, header and capsule stretches to
 * the full width it is given. On an iPad or in a resizable Mac window that is
 * a task row 1,400pt wide, so the app draws everything inside one centered
 * column (`AppFrame`) and lets the rest of the window be background. A phone
 * is narrower than the cap, so nothing changes there.
 */

/** The widest the app's column gets. About the width of an iPad held upright. */
export const MAX_CONTENT_WIDTH = 720;

/**
 * How wide a screen that is only a list of rows gets once the sidebar shows
 * (`columnCapFor`). A row is a title and a figure, so a line past this makes the
 * eye travel further than the row is worth.
 */
export const LIST_CONTENT_WIDTH = 960;

/**
 * How wide a dashboard (Stats, Mood, Sleep) gets when it can lay its cards out
 * in two columns (`dashboardColumnsFor`): about 500pt a card, the width a chart
 * is already read at in the single column.
 */
export const DASHBOARD_CONTENT_WIDTH = 1040;

/** The narrowest a dashboard's column can be and still hold two cards side by side. */
export const DASHBOARD_TWO_COLUMN_MIN_WIDTH = 880;

/** The widest the side menu gets as a drawer. A phone's 85% is already under this. */
export const MAX_DRAWER_WIDTH = 400;

/**
 * From this window width up, the menu is a sidebar that is always on screen
 * instead of a drawer opened from the tab bar. An iPad held upright (about
 * 820pt) stays on the drawer; a landscape iPad or a Mac window gets the sidebar.
 */
export const SIDEBAR_MIN_WINDOW_WIDTH = 900;

/** The sidebar's width until its edge is dragged, so the content column keeps the rest. */
export const SIDEBAR_WIDTH = 236;

/** The narrowest the sidebar can be dragged, which still fits "Groceries & meals" and its icon. */
export const SIDEBAR_MIN_WIDTH = 200;

/** The widest the sidebar can be dragged, so the column beside it is never squeezed by the menu. */
export const SIDEBAR_MAX_WIDTH = 360;

/**
 * The person's layout choices for a wide window, all device-local: the sidebar
 * folded to its rail, and the three widths a dragged edge sets (null until one
 * is dragged, or after a double-click resets it, meaning "work it out from the
 * window"). One object rather than a flag each, and required by every width
 * helper, so no caller can size against a default the person has changed.
 */
export interface WidePrefs {
  sidebarCollapsed: boolean;
  sidebarWidth: number | null;
  /** The list pane beside an open page (`TwoPane`). */
  listPaneWidth: number | null;
  /** The task pane beside Today's board. */
  boardPaneWidth: number | null;
}

/** Nothing dragged, sidebar open: what a fresh install draws. */
export const DEFAULT_WIDE_PREFS: WidePrefs = {
  sidebarCollapsed: false,
  sidebarWidth: null,
  listPaneWidth: null,
  boardPaneWidth: null,
};

/**
 * A stored pane width read back: a positive whole number of points, or null
 * for "not dragged" (an empty or unreadable value). Bounds are applied where
 * the width is used, not here, since they depend on the window.
 */
export function parsePaneWidth(raw: string | null | undefined): number | null {
  if (raw == null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * A pane's width while its edge is dragged `translationX` points from where it
 * started. `grows` is the direction that widens it: right for a pane whose
 * edge is on its right (the sidebar, a list), left for one whose edge is on its
 * left (the board's task pane).
 */
export function draggedWidth(startWidth: number, translationX: number, grows: 'right' | 'left'): number {
  return Math.round(startWidth + (grows === 'right' ? translationX : -translationX));
}

/**
 * How far past its narrowest the open sidebar's edge has to be dragged before
 * letting go folds it to the rail, and how far out the rail's edge has to be
 * dragged to open it again. Far enough that a drag meant to make the sidebar
 * narrow, which stops at its minimum, doesn't fold it by overshooting.
 */
export const SIDEBAR_FOLD_DISTANCE = 48;

/**
 * What letting go of the sidebar's edge does, given the width the finger asked
 * for (`draggedWidth`, before any bounds): fold it to the rail, open the rail,
 * or nothing beyond saving the width.
 */
export function sidebarSnapFor(rawWidth: number, collapsed: boolean): 'fold' | 'open' | null {
  if (!collapsed && rawWidth <= SIDEBAR_MIN_WIDTH - SIDEBAR_FOLD_DISTANCE) return 'fold';
  if (collapsed && rawWidth >= SIDEBAR_RAIL_WIDTH + SIDEBAR_FOLD_DISTANCE) return 'open';
  return null;
}

/** How far one VoiceOver swipe (increment or decrement) moves a pane's edge. */
export const PANE_ADJUST_STEP = 40;

/** A width kept between two bounds, rounded to a whole point. A `max` under `min` gives `min`. */
export function clampWidth(width: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(Math.max(min, max), width)));
}

/** The open sidebar's width: the dragged one within its bounds, or the default. */
export function sidebarOpenWidthFor(preferred: number | null): number {
  return preferred === null ? SIDEBAR_WIDTH : clampWidth(preferred, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH);
}

/**
 * The sidebar folded to its icon rail (Settings › Appearance, the button at its
 * foot, or ⌃⌘S): one icon per menu row, with the hub's members in a popover. It
 * hands the 176pt back to the screen, which is a fourth column on Today's board
 * at 1440pt.
 */
export const SIDEBAR_RAIL_WIDTH = 60;

/**
 * How much of the window the sidebar takes: nothing, below the breakpoint, and
 * the rail or the open strip above it. `prefs` is required so every caller
 * has to say which it is sizing against: a helper that assumed the default
 * strip would center a column off from where the rail, or a dragged edge,
 * leaves it.
 */
export function sidebarWidthFor(windowWidth: number, prefs: WidePrefs): number {
  if (windowWidth < SIDEBAR_MIN_WINDOW_WIDTH) return 0;
  return prefs.sidebarCollapsed ? SIDEBAR_RAIL_WIDTH : sidebarOpenWidthFor(prefs.sidebarWidth);
}

/** The column's width in a window `windowWidth` wide, after the sidebar if there is one. */
export function frameWidthFor(windowWidth: number, prefs: WidePrefs): number {
  return Math.min(windowWidth - sidebarWidthFor(windowWidth, prefs), MAX_CONTENT_WIDTH);
}

/**
 * Where the column's left edge sits in the window, which is what a touch's
 * `pageX` has to be offset by to land in the column's own coordinates. The
 * column is centered in what the sidebar leaves.
 */
export function frameLeftFor(windowWidth: number, prefs: WidePrefs): number {
  const sidebar = sidebarWidthFor(windowWidth, prefs);
  return sidebar + Math.max(0, Math.floor((windowWidth - sidebar - frameWidthFor(windowWidth, prefs)) / 2));
}

/** The side menu's width: most of a phone, a fixed strip on anything wider. */
export function drawerWidthFor(windowWidth: number): number {
  return Math.round(Math.min(windowWidth * 0.85, MAX_DRAWER_WIDTH));
}

/** A month grid's cell: seven columns across the column, less its side margins. */
export function monthCellSizeFor(windowWidth: number, sideMargin: number, prefs: WidePrefs): number {
  return Math.floor((frameWidthFor(windowWidth, prefs) - sideMargin * 2) / 7);
}

/** A centered picker card (date, reminder, birthday): a phone's width less a margin, never past 380. */
export function pickerCardWidthFor(windowWidth: number): number {
  return Math.min(windowWidth - 32, 380);
}

/**
 * The tallest a centered picker card (date, reminder) gets: the window less a
 * gutter top and bottom. A Mac window can be as short as `MIN_WINDOW_SIZE`
 * allows, and a card taller than that had its Cancel and Save, or its Clear,
 * off the edge of the window with no way to scroll to them.
 */
export function pickerCardMaxHeightFor(windowHeight: number): number {
  return Math.max(280, windowHeight - 48);
}

/**
 * How wide an overlay's card gets. A transparent modal is a backdrop that has to
 * cover the whole window with a card on top, so `SheetModal` can't put it in the
 * column the way it does a full-screen sheet, and each card caps itself. Left
 * uncapped, quick add was 1,550pt wide on a Mac, with its chips stretched to
 * fill. Every cap is above what a phone gives a card (the widest phone is about
 * 430pt wide, less a 24 to 32pt gutter either side), so a phone never meets one.
 */
export const OVERLAY_CARD_MAX_WIDTH = 480;
/** A bottom sheet: a list or a form, a little wider than a prompt. */
export const OVERLAY_SHEET_MAX_WIDTH = 560;
/** Quick search: a list of results to read, so it takes the most. */
export const OVERLAY_SEARCH_MAX_WIDTH = 640;

/**
 * A card centered in a transparent modal. Spread it into the card's style, with
 * `alignItems: 'center'` on the container that centers it vertically.
 */
export const overlayCard = { width: '100%', maxWidth: OVERLAY_CARD_MAX_WIDTH } as const;

/** Quick search's card, which hangs from the top and is centered the same way. */
export const overlaySearchCard = { width: '100%', maxWidth: OVERLAY_SEARCH_MAX_WIDTH } as const;

/**
 * A bottom sheet's outer view, in place of `left: 0, right: 0`. It is absolutely
 * positioned from the bottom, with no inset on the cross axis, so `alignSelf`
 * centers it and `maxWidth` is what stops it spanning the window.
 */
export const overlayDock = { alignSelf: 'center', width: '100%', maxWidth: OVERLAY_SHEET_MAX_WIDTH } as const;

/**
 * A docked sheet that fills a full-window flex container (`justifyContent:
 * 'flex-end'`), which needs `alignItems: 'center'` on that container.
 */
export const overlayDocked = { width: '100%', maxWidth: OVERLAY_SHEET_MAX_WIDTH } as const;

/**
 * The tab bar's own height, without the safe-area inset underneath it.
 * Hard-coded because what floats above it (the demo banner, the undo bar, the
 * toasts) renders outside the tab navigator, where `useBottomTabBarHeight()`
 * throws. Read it through `useBottomBarHeight`, which is zero while the sidebar
 * replaces the bar.
 */
export const TAB_BAR_HEIGHT = 54;

/**
 * What is under the bar's buttons: the home indicator's inset, or this much on a
 * phone with a home button, whose inset is zero, so the add button in the bar
 * keeps the same room around it (`FAB_BAR_DROP`).
 */
export const TAB_BAR_MIN_INSET = 14;

export function tabBarInsetFor(safeAreaBottom: number): number {
  return Math.max(safeAreaBottom, TAB_BAR_MIN_INSET);
}
