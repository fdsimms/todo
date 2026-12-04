import type { Task } from '../types';
import {
  DEFAULT_WORK_MODE,
  filterByWorkMode,
  matchesWorkMode,
  parseWorkMode,
  togglePick,
  workModeCategory,
  categoryInWorkMode,
  projectInWorkMode,
  reorderWithinFull,
  workModeActive,
  type WorkMode,
} from '../utils/workMode';

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't',
  parentId: null,
  category: null,
  projectId: null,
  ...overrides,
} as Task);

const on = (over: Partial<WorkMode> = {}): WorkMode => ({
  enabled: true,
  categories: ['Work'],
  projectIds: ['p-career'],
  ...over,
});

describe('matchesWorkMode', () => {
  it('shows everything while off', () => {
    expect(matchesWorkMode(task({ category: 'Health' }), { ...on(), enabled: false })).toBe(true);
  });

  it('shows everything when nothing is picked, even while on', () => {
    const mode = on({ categories: [], projectIds: [] });
    expect(workModeActive(mode)).toBe(false);
    expect(matchesWorkMode(task({ category: 'Health' }), mode)).toBe(true);
  });

  it('shows a task in a picked category and hides one in another', () => {
    expect(matchesWorkMode(task({ category: 'Work' }), on())).toBe(true);
    expect(matchesWorkMode(task({ category: 'Health' }), on())).toBe(false);
  });

  it('shows a task in a picked project under an unpicked category', () => {
    expect(matchesWorkMode(task({ category: 'Health', projectId: 'p-career' }), on())).toBe(true);
  });

  it('hides a task in an unpicked project and an unpicked category', () => {
    expect(matchesWorkMode(task({ category: 'Health', projectId: 'p-wedding' }), on())).toBe(false);
  });

  it('hides a task in an unpicked project that has no category', () => {
    expect(matchesWorkMode(task({ projectId: 'p-wedding' }), on())).toBe(false);
  });

  it('always shows a task filed under nothing, which includes the Inbox', () => {
    expect(matchesWorkMode(task(), on())).toBe(true);
  });

  it('matches a category by its exact name', () => {
    expect(matchesWorkMode(task({ category: 'work' }), on())).toBe(false);
  });

  describe('subtasks', () => {
    const parent = task({ id: 'a', category: 'Health' });
    const byId = new Map([[parent.id, parent]]);

    it('follow their top-level task', () => {
      expect(matchesWorkMode(task({ id: 'b', parentId: 'a' }), on(), byId)).toBe(false);
      const workParent = task({ id: 'a', category: 'Work' });
      expect(matchesWorkMode(task({ id: 'b', parentId: 'a' }), on(), new Map([['a', workParent]]))).toBe(true);
    });

    it('show when the parent cannot be found, rather than vanishing', () => {
      expect(matchesWorkMode(task({ id: 'b', parentId: 'gone' }), on(), byId)).toBe(true);
      expect(matchesWorkMode(task({ id: 'b', parentId: 'a' }), on())).toBe(true);
    });
  });
});

describe('filterByWorkMode', () => {
  const list = [task({ id: '1', category: 'Work' }), task({ id: '2', category: 'Health' }), task({ id: '3' })];

  it('narrows the list', () => {
    expect(filterByWorkMode(list, on()).map(t => t.id)).toEqual(['1', '3']);
  });

  it('hands back the same array when it is not narrowing', () => {
    expect(filterByWorkMode(list, DEFAULT_WORK_MODE)).toBe(list);
    expect(filterByWorkMode(list, on({ categories: [], projectIds: [] }))).toBe(list);
  });
});

describe('parseWorkMode', () => {
  it('reads a stored value back', () => {
    expect(parseWorkMode(JSON.stringify(on()))).toEqual(on());
  });

  it('falls back to off for anything that is not the right shape', () => {
    expect(parseWorkMode(null)).toEqual(DEFAULT_WORK_MODE);
    expect(parseWorkMode('not json')).toEqual(DEFAULT_WORK_MODE);
    expect(parseWorkMode('null')).toEqual(DEFAULT_WORK_MODE);
    expect(parseWorkMode('7')).toEqual(DEFAULT_WORK_MODE);
  });

  it('keeps only strings in the pick lists and only a real true as enabled', () => {
    expect(parseWorkMode('{"enabled":"yes","categories":["Work",3,null],"projectIds":"x"}')).toEqual({
      enabled: false,
      categories: ['Work'],
      projectIds: [],
    });
  });
});

describe('togglePick', () => {
  it('adds and removes, keeping the order picked', () => {
    expect(togglePick(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePick(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('workModeCategory', () => {
  it('leaves the default alone when Work mode is not narrowing', () => {
    expect(workModeCategory('Health', DEFAULT_WORK_MODE)).toBe('Health');
  });

  it('swaps a hidden default for the first picked category', () => {
    expect(workModeCategory('Health', on({ categories: ['Work', 'Career'] }))).toBe('Work');
  });

  it('keeps a picked default and an empty one', () => {
    expect(workModeCategory('Work', on())).toBe('Work');
    expect(workModeCategory(null, on())).toBeNull();
  });

  it('keeps a default when only projects are picked', () => {
    expect(workModeCategory('Health', on({ categories: [] }))).toBe('Health');
  });
});

describe('list rows', () => {
  it('shows only picked categories while narrowing', () => {
    expect(categoryInWorkMode('Work', on())).toBe(true);
    expect(categoryInWorkMode('Health', on())).toBe(false);
    expect(categoryInWorkMode('Health', DEFAULT_WORK_MODE)).toBe(true);
  });

  it('shows a project that is picked or filed under a picked category', () => {
    expect(projectInWorkMode({ id: 'p-career', category: 'Health' }, on())).toBe(true);
    expect(projectInWorkMode({ id: 'x', category: 'Work' }, on())).toBe(true);
    expect(projectInWorkMode({ id: 'x', category: 'Health' }, on())).toBe(false);
    expect(projectInWorkMode({ id: 'x' }, on())).toBe(false);
  });

  it('lays a reordered subset into its own slots and leaves hidden rows put', () => {
    expect(reorderWithinFull(['a', 'h1', 'b', 'h2', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'h1', 'a', 'h2', 'b']);
  });
});
