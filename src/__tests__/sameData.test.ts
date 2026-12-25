import { sameData } from '../utils/sameData';

describe('sameData', () => {
  it('compares plain data by what it holds', () => {
    expect(sameData({ a: [1, { b: 'x' }], c: null }, { a: [1, { b: 'x' }], c: null })).toBe(true);
    expect(sameData({ a: [1, { b: 'x' }] }, { a: [1, { b: 'y' }] })).toBe(false);
    expect(sameData([1, 2], [1, 2, 3])).toBe(false);
    expect(sameData([], {})).toBe(false);
  });

  it('tells a missing key from an undefined one', () => {
    expect(sameData({ a: undefined }, { b: undefined })).toBe(false);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });

  it('compares dates by their instant', () => {
    expect(sameData(new Date(2026, 0, 5, 9), new Date(2026, 0, 5, 9))).toBe(true);
    expect(sameData(new Date(2026, 0, 5, 9), new Date(2026, 0, 5, 10))).toBe(false);
    expect(sameData(new Date(2026, 0, 5, 9), {})).toBe(false);
  });

  it('compares maps and sets by their entries', () => {
    expect(sameData(new Map([['a', { n: 1 }]]), new Map([['a', { n: 1 }]]))).toBe(true);
    expect(sameData(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false);
    expect(sameData(new Map([['a', 1]]), new Map([['b', 1]]))).toBe(false);
    expect(sameData(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(sameData(new Set(['a']), new Set(['b']))).toBe(false);
  });

  it('compares functions by identity', () => {
    const fn = () => 1;
    expect(sameData({ fn }, { fn })).toBe(true);
    expect(sameData({ fn }, { fn: () => 1 })).toBe(false);
  });
});
