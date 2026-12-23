import { BEAT_CHECK_SCALE, MAX_BEATS, beatRow, dayTally } from '../utils/beats';

const row = (total: number, done: number, width = 350, size = 10) => beatRow({ total, done, width, size });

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

describe('dayTally', () => {
  const task = (id: string, over: { completed?: boolean; polarity?: 'positive' | 'negative' } = {}) =>
    ({ id, completed: false, polarity: 'positive' as const, ...over });

  it('counts what is done and what is left', () => {
    expect(dayTally([task('a'), task('b')], [task('c')])).toEqual({ done: 1, total: 3 });
  });

  it('counts a row held on the list while its checkmark plays once', () => {
    expect(dayTally([task('a'), task('b', { completed: true })], [task('b')])).toEqual({ done: 1, total: 2 });
  });

  it('leaves out a habit to avoid, which is never finished', () => {
    expect(dayTally([task('a'), task('n', { polarity: 'negative' })], [])).toEqual({ done: 0, total: 1 });
  });
});
