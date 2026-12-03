import { tallyValue, type TallyChange } from '../utils/tallyLedger';

const set = (id: string, at: string, amount: number | null): TallyChange => ({ id, kind: 'set', amount, at });
const add = (id: string, at: string, amount: number): TallyChange => ({ id, kind: 'add', amount, at });

describe('tallyValue', () => {
  it('leaves the column alone without a set to start from', () => {
    expect(tallyValue([])).toBeUndefined();
    expect(tallyValue([add('a', '2026-12-03T09:00', 1)])).toBeUndefined();
  });

  it('adds every change after the latest set, whatever order the rows arrive in', () => {
    const rows = [add('b', '2026-12-03T10:00', 1), set('s', '1970-01-01T00:00:00.000Z', 2), add('a', '2026-12-03T09:00', 1)];
    expect(tallyValue(rows)).toBe(4);
    expect(tallyValue([...rows].reverse())).toBe(4);
  });

  it('starts over at a later set', () => {
    expect(tallyValue([set('s1', '2026-12-01T00:00', 5), add('a', '2026-12-02T00:00', 1), set('s2', '2026-12-03T00:00', 0), add('b', '2026-12-03T01:00', 1)])).toBe(1);
  });

  it('reads a set and an add in the same millisecond as a start and a change to it', () => {
    expect(tallyValue([add('a', '2026-12-03T09:00', 1), set('z', '2026-12-03T09:00', 2)])).toBe(3);
  });

  it('never goes below zero, and a null set is null', () => {
    expect(tallyValue([set('s', '2026-12-03T00:00', 1), add('a', '2026-12-03T01:00', -1), add('b', '2026-12-03T02:00', -1)])).toBe(0);
    expect(tallyValue([set('s', '2026-12-03T00:00', null)])).toBeNull();
  });
});
