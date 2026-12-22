import { droppedKeys, unknownArgsProblem } from '../unknownArgs';

describe('droppedKeys', () => {
  it('names what parsing dropped, at any depth', () => {
    expect(droppedKeys(
      { title: 'a', dueDay: 'x', repeat: { every: 1, unti: 'y' }, items: [{ id: 1 }, { id: 2, nme: 'z' }] },
      { title: 'a', repeat: { every: 1 }, items: [{ id: 1 }, { id: 2 }] },
    )).toEqual(['dueDay', 'repeat.unti', 'items[1].nme']);
  });

  it('leaves a value parsing turned into another shape alone', () => {
    expect(droppedKeys({ when: { a: 1 } }, { when: '2026-01-01' })).toEqual([]);
  });
});

describe('unknownArgsProblem', () => {
  it('names the unknown argument and what the tool takes', () => {
    expect(unknownArgsProblem('update_task', { id: '1', dueDay: 'x' }, { id: '1' }, ['id', 'dueDate']))
      .toBe("update_task doesn't take dueDay, so nothing was done. Check the spelling against the tool's schema. It takes: id, dueDate.");
  });

  it('ignores the write guard\'s own arguments, and a call with nothing extra', () => {
    expect(unknownArgsProblem('x', { apply: true, confirmToken: 't', willDo: [] }, {}, [])).toBeNull();
    expect(unknownArgsProblem('x', undefined, {}, [])).toBeNull();
  });
});
