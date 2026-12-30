import { BEAT_CHECK_SCALE, MAX_BEATS, beatRow, dayTally, describeDayTally } from '../utils/beats';

const row = (total: number, done: number, width = 350, size = 10) =>
  beatRow({ total, done, byOther: 0, missed: 0, width, size });
const mixed = (total: number, done: number, byOther: number, missed: number) =>
  beatRow({ total, done, byOther, missed, width: 350, size: 10 });

describe('beatRow', () => {
  it('draws nothing for nothing', () => {
    expect(row(0, 0)).toBeNull();
    expect(row(3, 1, 0)).toBeNull();
  });

  it('is one dot a task, the last one the check', () => {
    expect(row(23, 5)).toMatchObject({ dots: 22, filled: 5, checkFilled: false, size: 10 });
  });

  it('fills the check only once everything is done', () => {
    expect(row(7, 6)).toMatchObject({ dots: 6, filled: 6, checkFilled: false });
    expect(row(7, 7)).toMatchObject({ dots: 6, filled: 6, checkFilled: true });
  });

  it('is only the check for a single task', () => {
    expect(row(1, 0)).toMatchObject({ dots: 0, filled: 0, checkFilled: false });
    expect(row(1, 1)).toMatchObject({ dots: 0, filled: 0, checkFilled: true });
  });

  it('never runs past its room', () => {
    for (let total = 1; total <= 80; total++) {
      for (const width of [280, 343, 358]) {
        const r = row(total, 0, width)!;
        expect(r.dots * (r.size + r.gap) + r.size * BEAT_CHECK_SCALE).toBeLessThanOrEqual(width + 0.5);
      }
    }
  });

  it('shares a long day out over the most dots it can draw', () => {
    const r = row(100, 50)!;
    expect(r.dots).toBe(MAX_BEATS - 1);
    expect(r.filled).toBe(MAX_BEATS / 2);
  });

  it('fills one dot for the first task of a long day, and keeps the check open for the last', () => {
    expect(row(200, 1)).toMatchObject({ filled: 1, checkFilled: false });
    expect(row(200, 199)).toMatchObject({ filled: MAX_BEATS - 1, checkFilled: false });
  });

  it('treats more done than there are as all of them', () => {
    expect(row(3, 5)).toMatchObject({ filled: 2, checkFilled: true });
  });
});

describe('beatRow with misses and other people', () => {
  it('counts them among the filled dots and keeps the check open', () => {
    expect(mixed(10, 3, 2, 1)).toMatchObject({ dots: 9, filled: 6, byOther: 2, missed: 1, checkFilled: false });
  });

  it('fills the check once nothing is left, taking one the user did', () => {
    expect(mixed(6, 3, 2, 1)).toMatchObject({ dots: 5, filled: 5, byOther: 2, missed: 1, checkFilled: true });
  });

  it('draws every dot when none of it was the user\'s, so the check swallows none', () => {
    expect(mixed(1, 0, 0, 1)).toMatchObject({ dots: 1, filled: 1, missed: 1, checkFilled: true });
    expect(mixed(3, 0, 2, 1)).toMatchObject({ dots: 3, filled: 3, byOther: 2, missed: 1, checkFilled: true });
    expect(mixed(100, 0, 0, 100)).toMatchObject({ dots: MAX_BEATS, filled: MAX_BEATS, missed: MAX_BEATS });
  });

  it('keeps one dot for a single miss on a long day', () => {
    expect(mixed(200, 100, 1, 1)).toMatchObject({ byOther: 1, missed: 1 });
  });

  it('never fills more dots than it draws', () => {
    for (let total = 1; total <= 90; total++) {
      for (let missed = 0; missed <= total; missed++) {
        const r = mixed(total, 0, total - missed, missed)!;
        expect(r.filled).toBe(r.dots);
        expect(r.byOther + r.missed).toBe(r.dots);
      }
    }
  });
});

describe('describeDayTally', () => {
  it('counts each kind on its own', () => {
    expect(describeDayTally({ done: 0, byOther: 0, missed: 0, total: 0 })).toBe('Nothing on today');
    expect(describeDayTally({ done: 2, byOther: 0, missed: 0, total: 3 })).toBe('2 of 3 done today');
    expect(describeDayTally({ done: 2, byOther: 1, missed: 1, total: 5 })).toBe('2 of 5 done today, 1 done by someone else, 1 missed');
  });
});

describe('dayTally', () => {
  const task = (id: string, over: { completed?: boolean; polarity?: 'positive' | 'negative'; missedAt?: string; doneByOtherAt?: string } = {}) =>
    ({ id, completed: false, polarity: 'positive' as const, missedAt: null, doneByOtherAt: null, ...over });

  it('counts what is done and what is left', () => {
    expect(dayTally([task('a'), task('b')], [task('c')])).toEqual({ done: 1, byOther: 0, missed: 0, total: 3 });
  });

  it('counts a row held on the list while its checkmark plays once', () => {
    expect(dayTally([task('a'), task('b', { completed: true })], [task('b')])).toEqual({ done: 1, byOther: 0, missed: 0, total: 2 });
  });

  it('leaves out a habit to avoid, which is never finished', () => {
    expect(dayTally([task('a'), task('n', { polarity: 'negative' })], [])).toEqual({ done: 0, byOther: 0, missed: 0, total: 1 });
  });

  it('keeps misses and other people apart from what the user did', () => {
    const closed = [task('a'), task('b', { doneByOtherAt: '2026-12-30T10:00:00' }), task('c', { missedAt: '2026-12-30T10:00:00' })];
    expect(dayTally([task('d')], closed)).toEqual({ done: 1, byOther: 1, missed: 1, total: 4 });
  });
});
