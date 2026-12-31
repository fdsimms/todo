import { MAX_TAIL_TITLE_LINES, MIN_TAIL_HEIGHT, tailHeightFor, tailLimitMinutes } from '../utils/eventTail';

function entry(start: number, end: number, extra: Partial<{ instant: boolean; rail: number | null; labelMinutes: number }> = {}) {
  return { startMinutes: start, endMinutes: end, labelMinutes: start, instant: false, rail: null as number | null, ...extra };
}

describe('tailLimitMinutes', () => {
  it('runs to the end of the day when nothing follows', () => {
    expect(tailLimitMinutes([entry(60, 90)], 0, 1440)).toBe(1440);
  });

  it('stops at the start of the next entry', () => {
    expect(tailLimitMinutes([entry(60, 90), entry(150, 180)], 0, 1440)).toBe(150);
  });

  it('stops at the nearest of several later entries, whatever their order', () => {
    expect(tailLimitMinutes([entry(300, 330), entry(60, 90), entry(120, 150)], 1, 1440)).toBe(120);
  });

  it('has no room when the next entry starts as this one ends', () => {
    expect(tailLimitMinutes([entry(60, 90), entry(90, 120)], 0, 1440)).toBe(90);
  });

  it('ignores entries that ended before it', () => {
    expect(tailLimitMinutes([entry(0, 30), entry(60, 90)], 1, 1440)).toBe(1440);
  });

  it('is null when another entry overlaps it', () => {
    expect(tailLimitMinutes([entry(60, 120), entry(90, 150)], 0, 1440)).toBeNull();
    expect(tailLimitMinutes([entry(60, 120), entry(90, 150)], 1, 1440)).toBeNull();
  });

  it('is null when an instant falls inside it, and not when one falls at its end', () => {
    expect(tailLimitMinutes([entry(60, 120), entry(90, 90, { instant: true })], 0, 1440)).toBeNull();
    expect(tailLimitMinutes([entry(60, 120), entry(120, 120, { instant: true })], 0, 1440)).toBe(120);
  });

  it('lets a rail running alongside pass, but stops at a later rail header', () => {
    const rail = entry(0, 600, { rail: 0 });
    expect(tailLimitMinutes([rail, entry(60, 90)], 1, 1440)).toBe(1440);
    const laterRail = entry(200, 800, { rail: 0 });
    expect(tailLimitMinutes([entry(60, 90), laterRail], 0, 1440)).toBe(200);
  });

  it('stops at where a pushed-down rail header is drawn, not where its rail starts', () => {
    const pushed = entry(120, 800, { rail: 1, labelMinutes: 135 });
    expect(tailLimitMinutes([entry(60, 90), pushed], 0, 1440)).toBe(135);
  });

  it('is null for an index that is not there', () => {
    expect(tailLimitMinutes([], 0, 1440)).toBeNull();
  });
});

describe('tailHeightFor', () => {
  const base = { blockHeight: 22, room: 100, lineHeight: 15, padding: 4 };

  it('is 0 when the block already holds the lines', () => {
    expect(tailHeightFor({ ...base, lines: 1 })).toBe(0);
  });

  it('is what the lines need beyond the block', () => {
    expect(tailHeightFor({ ...base, lines: 2 })).toBe(12);
    expect(tailHeightFor({ ...base, lines: 3 })).toBe(27);
  });

  it('ends at the last whole line that fits before the next entry', () => {
    expect(tailHeightFor({ ...base, lines: 3, room: 24 })).toBe(12);
  });

  it('is 0 when the room before the next entry holds no further line', () => {
    expect(tailHeightFor({ ...base, lines: 3, room: 10 })).toBe(0);
  });

  it('is 0 when there is no room or too little to see', () => {
    expect(tailHeightFor({ ...base, lines: 3, room: 0 })).toBe(0);
    expect(tailHeightFor({ ...base, lines: 3, room: MIN_TAIL_HEIGHT - 1 })).toBe(0);
    expect(tailHeightFor({ ...base, lines: 3, room: -4 })).toBe(0);
  });

  it('makes room for at most MAX_TAIL_TITLE_LINES lines', () => {
    expect(tailHeightFor({ ...base, lines: 9 })).toBe(MAX_TAIL_TITLE_LINES * 15 + 4 - 22);
  });
});
