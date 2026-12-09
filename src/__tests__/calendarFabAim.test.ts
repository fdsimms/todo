import { aimAtGrid, axisTopAfterScroll, FAB_AIM_OFFSET, type AimGrid } from '../utils/calendarFabAim';

// Seven columns of 50, starting at x 36; an axis from 8 AM to 9 PM, 48 per hour.
const grid: AimGrid = {
  left: 36, width: 350, axisTop: 200, columnCount: 7, firstMinute: 480, lastMinute: 1260, hourHeight: 48,
};
const viewport = { top: 150, bottom: 700 };

describe('aimAtGrid', () => {
  it('reads the slot above the finger, not under it', () => {
    // Axis y 100 is 8 AM + 125 minutes = 10:05, snapped down to 10:00.
    const aim = aimAtGrid(100, 300 + FAB_AIM_OFFSET, grid, viewport);
    expect(aim).toEqual({ index: 1, minutes: 600 });
  });

  it('picks the column the finger is over', () => {
    expect(aimAtGrid(36, 400, grid, viewport)?.index).toBe(0);
    expect(aimAtGrid(85, 400, grid, viewport)?.index).toBe(0);
    expect(aimAtGrid(86, 400, grid, viewport)?.index).toBe(1);
    expect(aimAtGrid(385, 400, grid, viewport)?.index).toBe(6);
  });

  it('is null in the hour gutter and past the last column', () => {
    expect(aimAtGrid(20, 400, grid, viewport)).toBeNull();
    expect(aimAtGrid(386, 400, grid, viewport)).toBeNull();
  });

  it('is null when the aim point is outside the visible list', () => {
    expect(aimAtGrid(100, 150 + FAB_AIM_OFFSET - 1, grid, viewport)).toBeNull();
    expect(aimAtGrid(100, 700 + FAB_AIM_OFFSET + 1, grid, viewport)).toBeNull();
  });

  it('clamps to the drawn span', () => {
    expect(aimAtGrid(100, 150 + FAB_AIM_OFFSET, { ...grid, axisTop: 400 }, viewport)?.minutes).toBe(480);
    expect(aimAtGrid(100, 700 + FAB_AIM_OFFSET, { ...grid, axisTop: 0 }, viewport)?.minutes).toBe(1245);
  });

  it('is null for a grid with no width or columns', () => {
    expect(aimAtGrid(100, 400, { ...grid, width: 0 }, viewport)).toBeNull();
    expect(aimAtGrid(100, 400, { ...grid, columnCount: 0 }, viewport)).toBeNull();
  });
});

describe('axisTopAfterScroll', () => {
  it('moves the axis up by what the list scrolled', () => {
    expect(axisTopAfterScroll(200, 0, 120)).toBe(80);
    expect(axisTopAfterScroll(200, 120, 20)).toBe(300);
    expect(axisTopAfterScroll(200, 50, 50)).toBe(200);
  });
});
