import { QUOTA_TAP_HISTORY, latestLiveTap, quotaTally, tallyMatches, type QuotaChange } from '../utils/quotaLedger';

function set(id: string, at: string, count: number, streak = 0, tapTimes: string[] = []): QuotaChange {
  return { id, kind: 'set', count, streak, tapTimes, undoes: null, at };
}
function tap(id: string, at: string, streak = 0): QuotaChange {
  return { id, kind: 'tap', count: 1, streak, tapTimes: [], undoes: null, at };
}
function undo(id: string, at: string, undoes: string | null, streak = 0): QuotaChange {
  return { id, kind: 'undo', count: -1, streak, tapTimes: [], undoes, at };
}

describe('quotaTally', () => {
  it('has nothing to say without a set to start from', () => {
    expect(quotaTally([])).toBeNull();
    expect(quotaTally([tap('a', '2026-12-03T09:00')])).toBeNull();
  });

  it('adds every tap after the latest set, in any order the rows arrive', () => {
    const rows = [tap('b', '2026-12-03T10:00', 1), set('s', '2026-12-03T04:00', 2, 5, ['x']), tap('a', '2026-12-03T09:00', 1)];
    expect(quotaTally(rows)).toEqual({
      progressCount: 4,
      streakCount: 7,
      tapTimes: ['x', '2026-12-03T09:00', '2026-12-03T10:00'],
    });
    expect(quotaTally([...rows].reverse())).toEqual(quotaTally(rows));
  });

  it('starts over at a later set and ignores taps before it', () => {
    const rows = [set('s1', '2026-12-02T04:00', 0), tap('a', '2026-12-02T09:00'), set('s2', '2026-12-03T04:00', 0), tap('b', '2026-12-03T09:00')];
    expect(quotaTally(rows)!.progressCount).toBe(1);
  });

  it('takes back the tap an undo names, once however many undo it', () => {
    const rows = [
      set('s', '2026-12-03T04:00', 0),
      tap('a', '2026-12-03T09:00', 1),
      tap('b', '2026-12-03T10:00', 1),
      undo('u', '2026-12-03T11:00', 'b', -1),
      undo('u2', '2026-12-03T11:01', 'b', -1),
    ];
    expect(quotaTally(rows)).toEqual({ progressCount: 1, streakCount: 1, tapTimes: ['2026-12-03T09:00'] });
  });

  it('ignores an undo of a tap from before the latest set', () => {
    const rows = [set('s1', '2026-12-03T04:00', 0), tap('a', '2026-12-03T09:00'), set('s2', '2026-12-03T10:00', 3), undo('u', '2026-12-03T11:00', 'a')];
    expect(quotaTally(rows)!.progressCount).toBe(3);
  });

  it('counts a bare undo against a count that came from a set, never below zero', () => {
    expect(quotaTally([set('s', '2026-12-03T04:00', 2, 0, ['x', 'y']), undo('u', '2026-12-03T09:00', null)]))
      .toEqual({ progressCount: 1, streakCount: 0, tapTimes: ['x'] });
    expect(quotaTally([set('s', '2026-12-03T04:00', 0), undo('u', '2026-12-03T09:00', null)])!.progressCount).toBe(0);
  });

  it('keeps only the latest tap times', () => {
    const taps = Array.from({ length: QUOTA_TAP_HISTORY + 5 }, (_, i) => tap(`t${i}`, `2026-12-03T09:${String(i).padStart(2, '0')}`));
    const tally = quotaTally([set('s', '2026-12-03T04:00', 0), ...taps])!;
    expect(tally.progressCount).toBe(QUOTA_TAP_HISTORY + 5);
    expect(tally.tapTimes).toHaveLength(QUOTA_TAP_HISTORY);
  });
});

describe('a day closed by a device that was behind', () => {
  const close = (id: string, at: string, streak: number): QuotaChange =>
    ({ id, kind: 'close', count: 0, streak, tapTimes: [], undoes: null, at });

  it('moves the streak and leaves the count', () => {
    expect(quotaTally([set('s', '2026-12-03T04:00', 0, 5), tap('a', '2026-12-03T09:00'), close('c', '2026-12-03T09:01', 0)]))
      .toEqual({ progressCount: 1, streakCount: 0, tapTimes: ['2026-12-03T09:00'] });
  });

  it('gives way to a finish it had not heard of, dated after what it knew', () => {
    const rows = [set('s', '2026-12-03T04:00', 0, 5), close('c', '2026-12-03T04:01', 0), set('done', '2026-12-03T20:00', 1, 6, ['x'])];
    expect(quotaTally(rows)).toEqual({ progressCount: 1, streakCount: 6, tapTimes: ['x'] });
  });
});

describe('latestLiveTap', () => {
  it('is the newest tap since the latest set that nothing has undone', () => {
    const rows = [set('s', '2026-12-03T04:00', 0), tap('a', '2026-12-03T09:00'), tap('b', '2026-12-03T10:00'), undo('u', '2026-12-03T11:00', 'b')];
    expect(latestLiveTap(rows)?.id).toBe('a');
    expect(latestLiveTap([...rows, undo('u2', '2026-12-03T12:00', 'a')])).toBeNull();
  });
});

describe('tallyMatches', () => {
  it('compares the count, the streak and the tap times', () => {
    const tally = { progressCount: 1, streakCount: 0, tapTimes: ['x'] };
    expect(tallyMatches({ progressCount: 1, streakCount: 0, quotaTapTimes: ['x'] }, tally)).toBe(true);
    expect(tallyMatches({ progressCount: 1, streakCount: 0, quotaTapTimes: [] }, tally)).toBe(false);
    expect(tallyMatches({ progressCount: 1, streakCount: 0, quotaTapTimes: ['x'] }, null)).toBe(false);
  });
});
