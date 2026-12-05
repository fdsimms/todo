import type { MealPlanEntry, MealSlot, Recipe } from '../types';
import type { BusyEvent } from '../utils/calendarBusy';
import type { TodayListItem } from '../utils/taskGrouping';
import {
  eventContextRows,
  eventPlaceholderRows,
  startsInLabel,
  mealContextRows,
  goalContextRows,
  healthContextRows,
  parseHealthRowKeys,
  limitContextRows,
  insertContextRows,
  withoutContextRows,
} from '../utils/dayContextRows';

// Both mocks are here for what this module *imports*, not for what it does:
// dateUtils reaches the settings store for the 12/24-hour preference (every
// call below passes it explicitly), and taskGrouping — for LATER_TODAY_LABEL —
// reaches visibilityUtils and so the category store, which loads expo-sqlite.
// Same pair taskGrouping's own suite installs.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ use24HourTime: false, dayResetTime: '00:00' }) },
}));

jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: {
    getState: () => ({ categories: [], getCategoryByName: () => null }),
  },
}));

const NOW = new Date(2026, 7, 13, 14, 0);

let seq = 0;
function ev(start: string, end: string, overrides: Partial<BusyEvent> = {}): BusyEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    title: `Event ${seq}`,
    start,
    end,
    allDay: false,
    calendarId: 'cal',
    location: null,
    status: 'confirmed',
    availability: 'busy',
    ...overrides,
  };
}

/** An ISO instant at the given local hour on the test day. */
function at(hours: number, minutes = 0): string {
  const d = new Date(2026, 7, 13);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

function entry(slot: MealSlot, overrides: Partial<MealPlanEntry> = {}): MealPlanEntry {
  seq += 1;
  return {
    id: `m-${seq}`,
    date: '2026-08-13',
    slot,
    recipeId: null,
    title: `Meal ${seq}`,
    sortOrder: 1,
    createdAt: '2026-08-13T00:00:00.000Z',
    cookedAt: null,
    leftoverId: null,
    recipeChoices: [], recipeOverrides: [],
    recipeScale: 1,
    cookTask: null,
    shopTask: null,
    logMeal: null,
    calendarEventId: null,
    ...overrides,
  };
}

const NO_RECIPES = new Map<string, Recipe>();
const eventOpts = { now: NOW, category: 'Calendar Events', use24Hour: true };
const mealOpts = { category: 'Kitchen', hasCookTask: () => false };

const header = (label: string): TodayListItem => ({ type: 'header', label });
const task = (id: string, category: string | null = null): TodayListItem =>
  ({ type: 'task', task: { id, category } as never });

describe('eventContextRows', () => {
  it('carries the moved note for the events it names, and nothing for the rest', () => {
    const rows = eventContextRows(
      [ev(at(16), at(17), { title: 'Dinner' }), ev(at(18), at(19), { title: 'Gym', id: 'other' })],
      { ...eventOpts, movedNote: e => (e.title === 'Dinner' ? 'Moved, 2 tasks' : null) },
    );
    expect(rows.map(r => [r.title, r.movedNote])).toEqual([['Dinner', 'Moved, 2 tasks'], ['Gym', null]]);
  });

  it('carries a trimmed location so the row can offer directions, and nothing when there is none', () => {
    const rows = eventContextRows(
      [
        ev(at(16), at(17), { title: 'Dinner', location: '  1 Main St  ' }),
        ev(at(18), at(19), { title: 'Gym', id: 'a', location: '   ' }),
        ev(at(20), at(21), { title: 'Call', id: 'b', location: null }),
      ],
      eventOpts,
    );
    expect(rows.map(r => r.location)).toEqual(['1 Main St', undefined, undefined]);
  });

  it('drops an event that has already ended', () => {
    const rows = eventContextRows([ev(at(9), at(10)), ev(at(16), at(17))], eventOpts);
    expect(rows.map(r => r.caption)).toEqual(['16:00']);
  });

  it('marks the event happening right now, and only that one', () => {
    const rows = eventContextRows([ev(at(13, 30), at(14, 30)), ev(at(18), at(19))], eventOpts);
    expect(rows.map(r => [r.caption, r.now])).toEqual([['Now', true], ['18:00', false]]);
  });

  it('keeps an all-day event and leads with it, whatever the clock says', () => {
    const rows = eventContextRows(
      [
        ev(at(16), at(17), { title: 'Dentist' }),
        ev(at(0), at(24), { allDay: true, title: 'Sam out of office' }),
      ],
      eventOpts,
    );
    expect(rows.map(r => [r.title, r.caption])).toEqual([
      ['Sam out of office', 'All day'],
      ['Dentist', '16:00'],
    ]);
  });

  it('drops a cancelled event, matching every other calendar read', () => {
    expect(eventContextRows([ev(at(16), at(17), { status: 'canceled' })], eventOpts)).toEqual([]);
  });

  it('prefixes the id by kind so it cannot collide with a task id', () => {
    const [row] = eventContextRows([ev(at(16), at(17), { id: 'abc' })], eventOpts);
    expect(row.id).toBe('event-abc');
    expect(row.sourceId).toBe('abc');
  });

  it('leaves the calendar tag null with no calendarsById given', () => {
    const [row] = eventContextRows([ev(at(16), at(17))], eventOpts);
    expect(row.calendarTag).toBeNull();
  });

  it('tags a row with its own calendar\'s name and color', () => {
    const [row] = eventContextRows([ev(at(16), at(17), { calendarId: 'work' })], {
      ...eventOpts,
      calendarsById: { work: { title: 'Work', color: '#0A84FF' } },
    });
    expect(row.calendarTag).toEqual({ name: 'Work', color: '#0A84FF' });
  });

  it('leaves a row untagged when its own calendar is missing from the map', () => {
    const [row] = eventContextRows([ev(at(16), at(17), { calendarId: 'family' })], {
      ...eventOpts,
      calendarsById: { work: { title: 'Work', color: '#0A84FF' } },
    });
    expect(row.calendarTag).toBeNull();
  });

  it('drops an event the caller reports as hidden', () => {
    const rows = eventContextRows(
      [ev(at(16), at(17), { id: 'hide-me' }), ev(at(18), at(19), { id: 'keep-me' })],
      { ...eventOpts, isHidden: e => e.id === 'hide-me' },
    );
    expect(rows.map(r => r.sourceId)).toEqual(['keep-me']);
  });

  it('says how many calendars carry a merged event in place of the calendar tag', () => {
    const calendars = { a: { title: 'B+F', color: '#111' }, b: { title: 'Personal', color: '#222' } };
    const rows = eventContextRows(
      [ev(at(16), at(17), { title: 'Dinner', calendarId: 'a' }), ev(at(18), at(19), { id: 'x', title: 'Gym', calendarId: 'b' })],
      { ...eventOpts, calendarsById: calendars, calendarCountOf: e => (e.title === 'Dinner' ? 2 : 1) },
    );
    expect(rows.map(r => [r.calendarCount, r.calendarTag?.name ?? null])).toEqual([[2, null], [undefined, 'Personal']]);
  });

  it('keeps every event when no isHidden predicate is given', () => {
    const rows = eventContextRows([ev(at(16), at(17)), ev(at(18), at(19))], eventOpts);
    expect(rows).toHaveLength(2);
  });
});

describe('mealContextRows', () => {
  it('leaves out a meal that already has a live cook task', () => {
    const withTask = entry('dinner');
    const withoutTask = entry('lunch');
    const rows = mealContextRows([withTask, withoutTask], NO_RECIPES, {
      category: 'Kitchen',
      hasCookTask: entry => entry.id === withTask.id,
    });
    expect(rows.map(r => r.title)).toEqual([withoutTask.title]);
  });

  it('leaves out a meal already cooked', () => {
    const rows = mealContextRows([entry('dinner', { cookedAt: at(12) })], NO_RECIPES, mealOpts);
    expect(rows).toEqual([]);
  });

  it('reads in slot order and captions each with its slot', () => {
    const rows = mealContextRows(
      [entry('dinner', { title: 'Chilli' }), entry('breakfast', { title: 'Oats' })],
      NO_RECIPES,
      mealOpts,
    );
    expect(rows.map(r => [r.title, r.caption])).toEqual([['Oats', 'Breakfast'], ['Chilli', 'Dinner']]);
  });

  // Today ticks a meal off by this id — a row that carried only the prefixed
  // list key would have the screen peeling the prefix back off to find the
  // entry, which is exactly the re-derivation sourceId exists to stop.
  it('carries the entry id alongside the prefixed list key', () => {
    const dinner = entry('dinner');
    const [row] = mealContextRows([dinner], NO_RECIPES, mealOpts);
    expect(row.id).toBe(`meal-${dinner.id}`);
    expect(row.sourceId).toBe(dinner.id);
  });
});

describe('insertContextRows', () => {
  const rows = eventContextRows([ev(at(16), at(17), { title: 'Dentist' })], eventOpts);

  it('puts rows under their existing header, ahead of that section\'s tasks', () => {
    const out = insertContextRows(
      [header('Home'), task('a', 'Home'), header('Calendar Events'), task('b', 'Calendar Events')],
      rows,
      { categoryOrder: ['Home', 'Calendar Events'] },
    );
    expect(out.map(i => (i.type === 'context' ? `ctx:${i.row.title}` : i.type))).toEqual([
      'header', 'task', 'header', 'ctx:Dentist', 'task',
    ]);
  });

  it('creates the section when the category holds nothing else', () => {
    const out = insertContextRows([header('Home'), task('a', 'Home')], rows, {
      categoryOrder: ['Home', 'Calendar Events'],
    });
    expect(out.map(i => (i.type === 'header' ? i.label : i.type))).toEqual([
      'Home', 'task', 'Calendar Events', 'context',
    ]);
  });

  it('places a created section where the category order says, not just last', () => {
    const out = insertContextRows([header('Work'), task('a', 'Work')], rows, {
      categoryOrder: ['Calendar Events', 'Work'],
    });
    expect(out.map(i => (i.type === 'header' ? i.label : i.type))).toEqual([
      'Calendar Events', 'context', 'Work', 'task',
    ]);
  });

  it('keeps a created section above Later Today, which is not a category', () => {
    const out = insertContextRows([header('Later Today'), task('a')], rows, {
      categoryOrder: ['Calendar Events'],
    });
    expect(out.map(i => (i.type === 'header' ? i.label : i.type))).toEqual([
      'Calendar Events', 'context', 'Later Today', 'task',
    ]);
  });

  it('puts uncategorized rows at the top, with the loose tasks', () => {
    const loose = mealContextRows([entry('dinner', { title: 'Leftovers' })], NO_RECIPES, {
      category: null,
      hasCookTask: () => false,
    });
    const out = insertContextRows([task('a'), header('Home'), task('b', 'Home')], loose, {
      categoryOrder: ['Home'],
    });
    expect(out.map(i => (i.type === 'header' ? i.label : i.type))).toEqual([
      'context', 'task', 'Home', 'task',
    ]);
  });

  it('changes nothing when there are no rows', () => {
    const items = [header('Home'), task('a', 'Home')];
    expect(insertContextRows(items, [], { categoryOrder: ['Home'] })).toEqual(items);
  });
});

describe('withoutContextRows', () => {
  it('strips them back out for the drop machinery', () => {
    const withRows = insertContextRows(
      [header('Calendar Events')],
      eventContextRows([ev(at(16), at(17))], eventOpts),
      { categoryOrder: ['Calendar Events'] },
    );
    expect(withRows).toHaveLength(2);
    expect(withoutContextRows(withRows)).toEqual([header('Calendar Events')]);
  });
});

describe('healthContextRows', () => {
  const TODAY = '2026-08-13';
  const opts = { todayKey: TODAY, category: 'Health' };
  // Every case below states both fields, even the ones it isn't about, so a
  // reader can't mistake an omitted field for "doesn't matter" — the whole
  // point of this function is that the two are judged independently.
  const reading = (steps: number | null, activeEnergyKcal: number | null) =>
    ({ dayKey: TODAY, steps, activeEnergyKcal });

  it('leaves off a reading the person hid, and keeps the others', () => {
    const rows = healthContextRows(reading(4120, 300), { ...opts, hidden: ['steps'] });
    expect(rows.map(r => r.id)).toEqual(['health-activeEnergy']);
  });

  it('reads a stored hidden list back in order and drops anything unknown', () => {
    expect(parseHealthRowKeys('["rings","bogus","steps"]')).toEqual(['steps', 'rings']);
    expect(parseHealthRowKeys('nope')).toEqual([]);
    expect(parseHealthRowKeys(null)).toEqual([]);
  });

  it('says the count, with no caption', () => {
    const rows = healthContextRows(reading(4120, null), opts);
    expect(rows.map(r => [r.kind, r.title, r.caption]))
      .toEqual([['health', '4,120 steps', '']]);
  });

  it('files under the category it is given, and carries no source', () => {
    const [row] = healthContextRows(reading(900, null), opts);
    expect(row.category).toBe('Health');
    // The reading is about a day, not a row — there is nothing to point at.
    expect(row.sourceId).toBe('');
    expect(row.now).toBe(false);
    expect(row.calendarTag).toBeNull();
  });

  it('says nothing when there is no reading at all', () => {
    expect(healthContextRows(null, opts)).toEqual([]);
  });

  describe('the Activity rings line', () => {
    const rings = (move: number, exercise: number, stand: number) => ({
      move: { value: move, goal: 500 },
      exercise: { value: exercise, goal: 30 },
      stand: { value: stand, goal: 12 },
      moveByTime: false,
    });

    it('is one more row, in the wording Fitness uses', () => {
      const rows = healthContextRows({ ...reading(null, null), rings: rings(312, 18, 7) }, opts);
      expect(rows.map(r => [r.id, r.title]))
        .toEqual([['health-rings', '312/500 cal \u00B7 18/30 min \u00B7 7/12 hr']]);
    });

    it('draws nothing while every ring is still at zero, or with no summary', () => {
      expect(healthContextRows({ ...reading(null, null), rings: rings(0, 0, 0) }, opts)).toEqual([]);
      expect(healthContextRows({ ...reading(null, null), rings: null }, opts)).toEqual([]);
    });
  });

  it('says nothing about a reading from another day', () => {
    // The store holds one day-keyed snapshot, and one taken before the day
    // turned over is not an answer about this day.
    expect(healthContextRows({ dayKey: '2026-08-12', steps: 9000, activeEnergyKcal: 500 }, opts)).toEqual([]);
  });

  it('says nothing for a null count, which is also what a refusal looks like', () => {
    // HealthKit serves a refused read as an empty store, so null covers "you
    // said no" as well as "nothing recorded". A "No steps" row would be shown
    // to exactly the people who declined.
    expect(healthContextRows(reading(null, null), opts)).toEqual([]);
  });

  it('says nothing for zero, which is where every morning starts', () => {
    // The bridge keeps a real 0 truthfully; the row declines to exist for it.
    // Zero steps is not context about a day, and in practice it is also the
    // not-synced-yet state.
    expect(healthContextRows(reading(0, 0), opts)).toEqual([]);
  });

  it('does not say "1 steps"', () => {
    expect(healthContextRows(reading(1, null), opts)[0].title).toBe('1 step');
  });

  it('lands in the loose group when no category is set, like every other kind', () => {
    // The screen drops the row before it gets here in that case — the category
    // is the row's off switch — but the builder itself stays kind-blind about
    // it, exactly as eventContextRows does.
    const [row] = healthContextRows(reading(12, null), { ...opts, category: null });
    expect(row.category).toBeNull();
  });

  it('says the active calorie figure, rounded, with its own fixed id', () => {
    const [row] = healthContextRows(reading(null, 234.7), opts);
    expect(row.id).toBe('health-activeEnergy');
    expect(row.title).toBe('235 active cal');
    expect(row.caption).toBe('');
  });

  it('judges the two readings independently, in either direction', () => {
    expect(healthContextRows(reading(4120, null), opts)).toHaveLength(1);
    expect(healthContextRows(reading(null, 300), opts)).toHaveLength(1);
    expect(healthContextRows(reading(0, 300), opts)).toHaveLength(1);
    expect(healthContextRows(reading(4120, 0), opts)).toHaveLength(1);
  });

  it('says nothing for a null or zero active-calorie figure, for the same reasons as steps', () => {
    expect(healthContextRows(reading(null, null), opts)).toEqual([]);
    expect(healthContextRows(reading(null, 0), opts)).toEqual([]);
  });

  it('lists steps ahead of active calories when both are present', () => {
    const rows = healthContextRows(reading(4120, 300), opts);
    expect(rows.map(r => r.id)).toEqual(['health-steps', 'health-activeEnergy']);
  });
});

describe('startsInLabel', () => {
  const at = NOW.getTime();
  const min = (m: number) => at + m * 60000;
  it('reads minutes, then whole hours, within three hours', () => {
    expect(startsInLabel(min(45), at)).toBe('in 45 min');
    expect(startsInLabel(min(1), at)).toBe('in 1 min');
    expect(startsInLabel(min(120), at)).toBe('in 2 hr');
  });
  it('rounds a partial minute up so it never reads zero while ahead', () => {
    expect(startsInLabel(at + 30000, at)).toBe('in 1 min');
  });
  it('gives nothing for a start that has passed or is too far off', () => {
    expect(startsInLabel(at, at)).toBeNull();
    expect(startsInLabel(min(-5), at)).toBeNull();
    expect(startsInLabel(min(181), at)).toBeNull();
  });
});

describe('eventContextRows startsIn', () => {
  it('puts the cue on the next timed event only', () => {
    const rows = eventContextRows(
      [
        ev(new Date(2026, 7, 13, 15, 0).toISOString(), new Date(2026, 7, 13, 16, 0).toISOString()),
        ev(new Date(2026, 7, 13, 17, 0).toISOString(), new Date(2026, 7, 13, 18, 0).toISOString()),
      ],
      { now: NOW, category: 'Calendar', use24Hour: false },
    );
    expect(rows.map(r => r.startsIn ?? null)).toEqual(['in 60 min', null]);
  });
  it('gives a running event no cue and leaves the next one its own', () => {
    const rows = eventContextRows(
      [
        ev(new Date(2026, 7, 13, 13, 30).toISOString(), new Date(2026, 7, 13, 14, 30).toISOString()),
        ev(new Date(2026, 7, 13, 15, 0).toISOString(), new Date(2026, 7, 13, 16, 0).toISOString()),
      ],
      { now: NOW, category: 'Calendar', use24Hour: false },
    );
    expect(rows.map(r => r.startsIn ?? null)).toEqual([null, 'in 60 min']);
  });
});

describe('limitContextRows', () => {
  const targets = { satFatG: 16, sugarG: 35, proteinG: 150 };
  const opts = { category: 'Health', warnPercent: 75 };

  it('draws one row per limit, zero included, with what is left', () => {
    const rows = limitContextRows({ satFatG: 9 }, targets, ['satFatG', 'sugarG'], opts);
    expect(rows.map(r => r.title)).toEqual(['Sat fat 9 of 16g, 7g left', 'Sugar 0 of 35g, 35g left']);
    expect(rows.every(r => r.kind === 'health' && r.category === 'Health' && r.tone === undefined)).toBe(true);
  });

  it('marks a row close to its limit, and one past it', () => {
    const [near, over] = limitContextRows({ satFatG: 13, sugarG: 41.25 }, targets, ['satFatG', 'sugarG'], opts);
    expect(near.tone).toBe('near');
    expect(over).toMatchObject({ tone: 'over', title: 'Sugar 41.3 of 35g, 6.3g over' });
  });

  it('leaves out a limit whose task is on the list', () => {
    const rows = limitContextRows({ satFatG: 9 }, targets, ['satFatG', 'sugarG'], { ...opts, covered: ['satFatG'] });
    expect(rows.map(r => r.nutrientKey)).toEqual(['sugarG']);
  });

  it('draws nothing for a goal, or a limit with no target', () => {
    expect(limitContextRows({ proteinG: 80 }, targets, ['cholesterolMg'], opts)).toEqual([]);
  });

  it('fills a bar by the share of the limit used, full once past it', () => {
    const [half, over] = limitContextRows({ satFatG: 8, sugarG: 49 }, targets, ['satFatG', 'sugarG'], opts);
    const [unused] = limitContextRows({}, targets, ['sugarG'], opts);
    expect(half.visual).toEqual({ type: 'bar', fraction: 0.5 });
    expect(over.visual).toEqual({ type: 'bar', fraction: 1 });
    expect(unused.visual).toEqual({ type: 'bar', fraction: 0 });
  });
});

describe('health row visuals', () => {
  const TODAY = '2026-08-13';
  const opts = { todayKey: TODAY, category: 'Health' };
  const rings = {
    move: { value: 250, goal: 500 },
    exercise: { value: 18, goal: 30 },
    stand: { value: 7, goal: 12 },
    moveByTime: false,
  };

  it('bars steps against a step goal, and not at all without one', () => {
    const reading = { dayKey: TODAY, steps: 6000, activeEnergyKcal: null };
    expect(healthContextRows(reading, { ...opts, stepGoal: 12000 })[0].visual).toEqual({ type: 'bar', fraction: 0.5 });
    expect(healthContextRows({ ...reading, steps: 15000 }, { ...opts, stepGoal: 12000 })[0].visual)
      .toEqual({ type: 'bar', fraction: 1 });
    expect(healthContextRows(reading, opts)[0].visual).toBeUndefined();
    expect(healthContextRows(reading, { ...opts, stepGoal: null })[0].visual).toBeUndefined();
  });

  it('puts the rings on the Activity row and no bar on steps without a goal', () => {
    const rows = healthContextRows({ dayKey: TODAY, steps: 4000, activeEnergyKcal: null, rings }, opts);
    expect(rows.map(r => [r.id, r.visual?.type ?? null])).toEqual([['health-steps', null], ['health-rings', 'rings']]);
  });

  it('bars active calories against the Move goal, capped at one lap', () => {
    const [half] = healthContextRows({ dayKey: TODAY, steps: null, activeEnergyKcal: 250, rings }, opts);
    expect(half.visual).toEqual({ type: 'bar', fraction: 0.5, hue: 'move' });
    const [past] = healthContextRows({ dayKey: TODAY, steps: null, activeEnergyKcal: 900, rings }, opts);
    expect(past.visual).toMatchObject({ fraction: 1 });
  });

  it('draws no bar with no Move goal, or a Move ring counting minutes', () => {
    const noGoal = { ...rings, move: { value: 250, goal: null } };
    expect(healthContextRows({ dayKey: TODAY, steps: null, activeEnergyKcal: 250, rings: noGoal }, opts)[0].visual).toBeUndefined();
    expect(healthContextRows({ dayKey: TODAY, steps: null, activeEnergyKcal: 250, rings: { ...rings, moveByTime: true } }, opts)[0].visual).toBeUndefined();
    expect(healthContextRows({ dayKey: TODAY, steps: null, activeEnergyKcal: 250 }, opts)[0].visual).toBeUndefined();
  });
});

describe('goalContextRows', () => {
  const targets = { proteinG: 120, sodiumMg: 2000, fiberG: 30, waterMl: 2000 };
  const opts = { category: 'Health' };

  it('leaves out a goal whose task is on the list', () => {
    const rows = goalContextRows({ proteinG: 60 }, targets, ['sodiumMg'], { ...opts, covered: ['proteinG'] });
    expect(rows.map(r => r.id)).toEqual(['goal-fiberG']);
  });

  it('draws a row per target that is not a limit, with a bar and no tone', () => {
    const rows = goalContextRows({ proteinG: 60, fiberG: 45 }, targets, ['sodiumMg'], opts);
    expect(rows.map(r => r.id)).toEqual(['goal-fiberG', 'goal-proteinG']);
    const protein = rows.find(r => r.id === 'goal-proteinG')!;
    expect(protein.title).toBe('Protein 60 of 120g');
    expect(protein.tone).toBeUndefined();
    expect(protein.visual).toEqual({ type: 'bar', fraction: 0.5 });
    expect(rows.find(r => r.id === 'goal-fiberG')!.visual).toEqual({ type: 'bar', fraction: 1 });
  });

  it('leaves out water and the nutrients the person hid', () => {
    const rows = goalContextRows({}, targets, [], { ...opts, hidden: ['fiberG'] });
    expect(rows.map(r => r.id)).toEqual(['goal-proteinG', 'goal-sodiumMg']);
  });
});

describe('eventContextRows call and travel', () => {
  it('offers the call on a timed event with one, and the travel note only with a location', () => {
    const rows = eventContextRows(
      [
        ev(at(16), at(17), { title: 'Sync', videoCall: true }),
        ev(at(18), at(19), { title: 'Dinner', id: 'a', location: '1 Main St' }),
      ],
      { ...eventOpts, travelNote: () => '18 min drive' },
    );
    expect(rows.map(r => [r.videoCallStart ? true : false, r.travelNote])).toEqual([[true, undefined], [false, '18 min drive']]);
  });
});

describe('eventPlaceholderRows', () => {
  it('makes one blank event row per remembered shape, under the calendar category, with distinct keys', () => {
    const rows = eventPlaceholderRows([{ withLocation: false }, { withLocation: true }], 'Calendar');
    expect(rows).toHaveLength(2);
    expect(rows.every(r => r.kind === 'event' && r.category === 'Calendar')).toBe(true);
    expect(rows.map(r => r.placeholder)).toEqual([{ withLocation: false }, { withLocation: true }]);
    expect(new Set(rows.map(r => r.id)).size).toBe(2);
  });

  it('makes none when nothing was remembered', () => {
    expect(eventPlaceholderRows([], 'Calendar')).toEqual([]);
  });
});
