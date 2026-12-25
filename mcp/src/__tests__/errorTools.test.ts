import { listErrors } from '../errorTools';
import type { Replica } from '../replica';

const row = (id: string, source: string, at: string, stack = '') =>
  ({ id, at, source, name: 'TypeError', message: `m-${id}`, stack });

const replica = (rows: ReturnType<typeof row>[]) => ({ errorLog: () => rows }) as unknown as Replica;

const ROWS = [
  row('c', 'ai', '2026-10-12T10:00:00.000Z'),
  row('b', 'recipe-component-import', '2026-10-12T09:00:00.000Z', 'at foo'),
  row('a', 'ai', '2026-10-11T09:00:00.000Z'),
];

describe('listErrors', () => {
  it('returns the rows in the order the phone kept them, with the total', () => {
    const result = listErrors(replica(ROWS));
    expect(result.total).toBe(3);
    expect(result.errors.map(e => e.id)).toEqual(['c', 'b', 'a']);
  });

  it('narrows by source and still reports the whole total', () => {
    const result = listErrors(replica(ROWS), { source: 'Recipe-Component-Import' });
    expect(result.errors.map(e => e.id)).toEqual(['b']);
    expect(result.total).toBe(3);
  });

  it('gives a failure that repeats one row, its newest, with how often and since when', () => {
    const repeat = (id: string, at: string) => ({ ...row(id, 'sync', at), message: `no record type at 0x${id}` });
    const result = listErrors(replica([
      repeat('30', '2026-10-12T12:00:00.000Z'),
      repeat('20', '2026-10-12T11:00:00.000Z'),
      ...ROWS,
      repeat('10', '2026-10-10T09:00:00.000Z'),
    ]), { limit: 2 });
    expect(result).toMatchObject({ total: 6, distinct: 4 });
    expect(result.errors.map(e => e.id)).toEqual(['30', 'c']);
    expect(result.errors[0]).toMatchObject({ at: '2026-10-12T12:00:00.000Z', times: 3, firstAt: '2026-10-10T09:00:00.000Z' });
    expect(result.errors[1]).not.toHaveProperty('times');
  });

  it('limits the count and omits an empty stack', () => {
    const result = listErrors(replica(ROWS), { limit: 2 });
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]).not.toHaveProperty('stack');
    expect(result.errors[1].stack).toBe('at foo');
  });

  it('says an empty log is not proof of no problems', () => {
    const result = listErrors(replica([]));
    expect(result.errors).toEqual([]);
    expect(result.note).toMatch(/not that nothing went wrong/);
  });
});
