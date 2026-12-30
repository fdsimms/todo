import { withHeldRows } from '../utils/heldRows';

const row = (id: string, title = id) => ({ id, title });

describe('withHeldRows', () => {
  it('returns the live rows when nothing is held', () => {
    expect(withHeldRows([row('a'), row('b')], [])).toEqual([row('a'), row('b')]);
  });

  it('puts a removed row back where it was', () => {
    const out = withHeldRows([row('a'), row('c')], [{ row: row('b'), index: 1 }]);
    expect(out.map(r => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps several held rows in order, whatever order they were answered in', () => {
    const held = [{ row: row('c'), index: 2 }, { row: row('a'), index: 0 }];
    expect(withHeldRows([row('b'), row('d')], held).map(r => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('shows the held copy rather than the live one', () => {
    const out = withHeldRows([row('a', 'changed'), row('b')], [{ row: row('a', 'before'), index: 0 }]);
    expect(out).toEqual([row('a', 'before'), row('b')]);
  });
});
