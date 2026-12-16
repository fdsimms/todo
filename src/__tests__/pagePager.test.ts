import { clampPagePosition, pageTurnFor, PAGE_FLING_VELOCITY } from '../utils/pagePager';

describe('pageTurnFor', () => {
  const width = 400;

  it('springs back from a short, slow drag', () => {
    expect(pageTurnFor(-100, -0.1, width)).toBe(0);
    expect(pageTurnFor(100, 0.1, width)).toBe(0);
  });

  it('turns once a slow drag passes a third of the width', () => {
    expect(pageTurnFor(-150, -0.1, width)).toBe(1);
    expect(pageTurnFor(150, 0.1, width)).toBe(-1);
  });

  it('turns on a flick however short the drag', () => {
    expect(pageTurnFor(-30, -(PAGE_FLING_VELOCITY + 0.1), width)).toBe(1);
    expect(pageTurnFor(30, PAGE_FLING_VELOCITY + 0.1, width)).toBe(-1);
  });

  it('treats a flick against the drag as a change of mind, even past the halfway point', () => {
    expect(pageTurnFor(-250, PAGE_FLING_VELOCITY + 0.1, width)).toBe(0);
    expect(pageTurnFor(250, -(PAGE_FLING_VELOCITY + 0.1), width)).toBe(0);
  });

  it('does not turn with no width to measure', () => {
    expect(pageTurnFor(-500, -2, 0)).toBe(0);
  });
});

describe('clampPagePosition', () => {
  it('holds the drag to one page either way', () => {
    expect(clampPagePosition(-900, 400)).toBe(-400);
    expect(clampPagePosition(900, 400)).toBe(400);
    expect(clampPagePosition(-120, 400)).toBe(-120);
  });
});
