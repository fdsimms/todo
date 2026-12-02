import {
  DEFAULT_WIDE_PREFS,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampWidth,
  draggedWidth,
  parsePaneWidth,
  sidebarOpenWidthFor,
  sidebarSnapFor,
  SIDEBAR_FOLD_DISTANCE,
  MAX_CONTENT_WIDTH,
  MAX_DRAWER_WIDTH,
  OVERLAY_CARD_MAX_WIDTH,
  OVERLAY_SEARCH_MAX_WIDTH,
  OVERLAY_SHEET_MAX_WIDTH,
  SIDEBAR_MIN_WINDOW_WIDTH,
  SIDEBAR_RAIL_WIDTH,
  SIDEBAR_WIDTH,
  drawerWidthFor,
  frameLeftFor,
  frameWidthFor,
  monthCellSizeFor,
  pickerCardWidthFor,
  sidebarWidthFor,
} from '../utils/frameWidth';

const WIDE = DEFAULT_WIDE_PREFS;
const RAIL = { ...DEFAULT_WIDE_PREFS, sidebarCollapsed: true };

describe('frameWidthFor', () => {
  it('is the whole window on a phone', () => {
    expect(frameWidthFor(393, WIDE)).toBe(393);
    expect(frameWidthFor(MAX_CONTENT_WIDTH, WIDE)).toBe(MAX_CONTENT_WIDTH);
  });

  it('stops at the cap on anything wider', () => {
    expect(frameWidthFor(834, WIDE)).toBe(MAX_CONTENT_WIDTH);
    expect(frameWidthFor(1440, WIDE)).toBe(MAX_CONTENT_WIDTH);
  });

  it('is what the sidebar leaves once there is one', () => {
    expect(frameWidthFor(SIDEBAR_MIN_WINDOW_WIDTH, WIDE)).toBe(SIDEBAR_MIN_WINDOW_WIDTH - SIDEBAR_WIDTH);
  });
});

describe('sidebarWidthFor', () => {
  it('is nothing below the breakpoint, so a phone and an upright iPad keep the drawer', () => {
    expect(sidebarWidthFor(393, WIDE)).toBe(0);
    expect(sidebarWidthFor(834, WIDE)).toBe(0);
    expect(sidebarWidthFor(SIDEBAR_MIN_WINDOW_WIDTH - 1, WIDE)).toBe(0);
  });

  it('is a fixed strip from the breakpoint up', () => {
    expect(sidebarWidthFor(SIDEBAR_MIN_WINDOW_WIDTH, WIDE)).toBe(SIDEBAR_WIDTH);
    expect(sidebarWidthFor(1440, WIDE)).toBe(SIDEBAR_WIDTH);
  });

  it('is the rail when folded, and still nothing below the breakpoint', () => {
    expect(sidebarWidthFor(1440, RAIL)).toBe(SIDEBAR_RAIL_WIDTH);
    expect(sidebarWidthFor(834, RAIL)).toBe(0);
  });

  it('centers the column in what the rail leaves', () => {
    expect(frameLeftFor(1440, RAIL)).toBe(SIDEBAR_RAIL_WIDTH + (1440 - SIDEBAR_RAIL_WIDTH - MAX_CONTENT_WIDTH) / 2);
  });

  it('never leaves the column narrower than a phone', () => {
    expect(frameWidthFor(SIDEBAR_MIN_WINDOW_WIDTH, WIDE)).toBeGreaterThan(393);
  });
});

describe('frameLeftFor', () => {
  it('is zero when the column fills the window', () => {
    expect(frameLeftFor(393, WIDE)).toBe(0);
    expect(frameLeftFor(MAX_CONTENT_WIDTH, WIDE)).toBe(0);
  });

  it('centers the column in a wider window', () => {
    expect(frameLeftFor(834, WIDE)).toBe(57);
  });

  it('starts after the sidebar, and centers in what it leaves', () => {
    expect(frameLeftFor(SIDEBAR_MIN_WINDOW_WIDTH, WIDE)).toBe(SIDEBAR_WIDTH);
    expect(frameLeftFor(1440, WIDE)).toBe(SIDEBAR_WIDTH + (1440 - SIDEBAR_WIDTH - MAX_CONTENT_WIDTH) / 2);
  });

  it('rounds down on an odd gutter so the column is never pushed off the window', () => {
    expect(frameLeftFor(MAX_CONTENT_WIDTH + 1, WIDE)).toBe(0);
    expect(frameLeftFor(MAX_CONTENT_WIDTH + 3, WIDE)).toBe(1);
  });
});

describe('drawerWidthFor', () => {
  it('is 85% of a phone, as it always was', () => {
    expect(drawerWidthFor(393)).toBe(334);
  });

  it('stops at a fixed strip on a wide window', () => {
    expect(drawerWidthFor(834)).toBe(MAX_DRAWER_WIDTH);
    expect(drawerWidthFor(1440)).toBe(MAX_DRAWER_WIDTH);
  });
});

describe('monthCellSizeFor', () => {
  it('is seven columns across a phone, less the margins', () => {
    expect(monthCellSizeFor(393, 16, WIDE)).toBe(51);
  });

  it('is measured against the column, not the window', () => {
    expect(monthCellSizeFor(1440, 16, WIDE)).toBe(monthCellSizeFor(MAX_CONTENT_WIDTH, 16, WIDE));
    expect(monthCellSizeFor(1440, 16, WIDE)).toBe(98);
  });
});

describe('overlay caps', () => {
  // A cap that bound on a phone would change a layout that has always been right.
  // 430 is the widest phone window; a card sits inside a 24pt gutter at the least.
  const WIDEST_PHONE = 430;

  it('never bind on a phone', () => {
    expect(OVERLAY_CARD_MAX_WIDTH).toBeGreaterThanOrEqual(WIDEST_PHONE - 24 * 2);
    expect(OVERLAY_SHEET_MAX_WIDTH).toBeGreaterThanOrEqual(WIDEST_PHONE - 16 * 2);
    expect(OVERLAY_SEARCH_MAX_WIDTH).toBeGreaterThanOrEqual(WIDEST_PHONE - 16 * 2);
  });

  it('rank a prompt under a sheet under a list of results', () => {
    expect(OVERLAY_CARD_MAX_WIDTH).toBeLessThan(OVERLAY_SHEET_MAX_WIDTH);
    expect(OVERLAY_SHEET_MAX_WIDTH).toBeLessThan(OVERLAY_SEARCH_MAX_WIDTH);
  });

  it('stay inside the content column, so an overlay is never wider than the page behind it', () => {
    expect(OVERLAY_SEARCH_MAX_WIDTH).toBeLessThanOrEqual(MAX_CONTENT_WIDTH);
  });
});

describe('pickerCardWidthFor', () => {
  it('leaves a margin on a narrow window and caps at 380 on a wide one', () => {
    expect(pickerCardWidthFor(360)).toBe(328);
    expect(pickerCardWidthFor(393)).toBe(361);
    expect(pickerCardWidthFor(1440)).toBe(380);
  });
});

describe('a dragged sidebar', () => {
  it('is drawn at the dragged width, kept within its bounds', () => {
    expect(sidebarOpenWidthFor(null)).toBe(SIDEBAR_WIDTH);
    expect(sidebarOpenWidthFor(300)).toBe(300);
    expect(sidebarOpenWidthFor(50)).toBe(SIDEBAR_MIN_WIDTH);
    expect(sidebarOpenWidthFor(900)).toBe(SIDEBAR_MAX_WIDTH);
    expect(sidebarWidthFor(1440, { ...WIDE, sidebarWidth: 300 })).toBe(300);
  });

  it('gives way to the rail and to a window with no sidebar', () => {
    expect(sidebarWidthFor(1440, { ...RAIL, sidebarWidth: 300 })).toBe(SIDEBAR_RAIL_WIDTH);
    expect(sidebarWidthFor(834, { ...WIDE, sidebarWidth: 300 })).toBe(0);
  });

  it('centers the column in what it leaves', () => {
    const prefs = { ...WIDE, sidebarWidth: 320 };
    expect(frameLeftFor(1440, prefs)).toBe(320 + (1440 - 320 - MAX_CONTENT_WIDTH) / 2);
  });
});

describe('parsePaneWidth', () => {
  it('reads a stored width, and anything unreadable as not dragged', () => {
    expect(parsePaneWidth('312')).toBe(312);
    expect(parsePaneWidth('312.6')).toBe(313);
    expect(parsePaneWidth('')).toBeNull();
    expect(parsePaneWidth(null)).toBeNull();
    expect(parsePaneWidth('wide')).toBeNull();
    expect(parsePaneWidth('-40')).toBeNull();
    expect(parsePaneWidth('0')).toBeNull();
  });
});

describe('draggedWidth and clampWidth', () => {
  it('widens a pane toward the side its edge is on', () => {
    expect(draggedWidth(400, 30, 'right')).toBe(430);
    expect(draggedWidth(400, 30, 'left')).toBe(370);
    expect(draggedWidth(400, -30, 'left')).toBe(430);
  });

  it('keeps a width between its bounds, and at the floor when the room is less than it', () => {
    expect(clampWidth(250, 200, 360)).toBe(250);
    expect(clampWidth(100, 200, 360)).toBe(200);
    expect(clampWidth(500, 200, 360)).toBe(360);
    expect(clampWidth(250, 200, 150)).toBe(200);
  });
});

describe('sidebarSnapFor', () => {
  it('folds the open sidebar only when dragged well past its narrowest', () => {
    expect(sidebarSnapFor(SIDEBAR_MIN_WIDTH, false)).toBeNull();
    expect(sidebarSnapFor(SIDEBAR_MIN_WIDTH - SIDEBAR_FOLD_DISTANCE + 1, false)).toBeNull();
    expect(sidebarSnapFor(SIDEBAR_MIN_WIDTH - SIDEBAR_FOLD_DISTANCE, false)).toBe('fold');
    expect(sidebarSnapFor(300, false)).toBeNull();
  });

  it('opens the rail when its edge is dragged outward far enough', () => {
    expect(sidebarSnapFor(SIDEBAR_RAIL_WIDTH + 10, true)).toBeNull();
    expect(sidebarSnapFor(SIDEBAR_RAIL_WIDTH + SIDEBAR_FOLD_DISTANCE, true)).toBe('open');
    expect(sidebarSnapFor(20, true)).toBeNull();
  });
});
