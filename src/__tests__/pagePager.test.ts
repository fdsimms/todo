import { clampPagePosition, MAX_QUEUED_TURNS, pageTurnFor, PAGE_FLING_VELOCITY, queueTurn } from '../utils/pagePager';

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
    expect(clampPagePosition(-900, 400, () => true)).toBe(-400);
    expect(clampPagePosition(900, 400, () => true)).toBe(400);
    expect(clampPagePosition(-120, 400, () => true)).toBe(-120);
  });

  it('stays put on a side with no page to turn to', () => {
    const onlyNext = (direction: 1 | -1) => direction === 1;
    expect(clampPagePosition(120, 400, onlyNext)).toBe(0);
    expect(clampPagePosition(-120, 400, onlyNext)).toBe(-120);
    expect(clampPagePosition(0, 400, () => false)).toBe(0);
  });
});

describe('queueTurn', () => {
  it('adds up taps in one direction', () => {
    expect(queueTurn(queueTurn(0, 1), 1)).toBe(2);
    expect(queueTurn(queueTurn(0, -1), -1)).toBe(-2);
  });

  it('takes one back on a tap the other way', () => {
    expect(queueTurn(queueTurn(0, 1), -1)).toBe(0);
  });

  it('stops counting at the most that can wait', () => {
    let queued = 0;
    for (let i = 0; i < 10; i += 1) queued = queueTurn(queued, 1);
    expect(queued).toBe(MAX_QUEUED_TURNS);
  });
});
