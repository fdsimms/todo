import { agendaBirthdays, agendaCounts, agendaBody, agendaDinners, agendaMeetings, agendaSpokenBody, nextAgendaTime } from '../utils/dailyAgenda';
import type { BusyEvent } from '../utils/calendarBusy';
import type { MealPlanEntry, Person, Recipe, Task } from '../types';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

const makeTask = (overrides: Partial<Task> = {}): Task =>
  ({
    id: 't1',
    title: 'Task',
    completed: false,
    archived: false,
    parentId: null,
    dueDate: null,
    deadline: null,
    ...overrides,
  }) as Task;

const DAY = new Date(2026, 7, 6, 8, 0, 0); // Thu Aug 6 2026, 8 AM
const iso = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();

describe('agendaCounts', () => {
  // A defer is a floor over dueDate, so a deferred task is on its later day.
  it('does not count a task deferred to a later day as due or carried over', () => {
    const dueToday = makeTask({ id: 'a', dueDate: iso(2026, 7, 6), deferUntil: iso(2026, 7, 8) } as Partial<Task>);
    const carried = makeTask({ id: 'b', dueDate: iso(2026, 7, 1), deferUntil: iso(2026, 7, 8) } as Partial<Task>);
    expect(agendaCounts([dueToday, carried], DAY, '00:00')).toEqual({ due: 0, carriedOver: 0, deadlines: 0 });
  });

  it('counts a task as due on the day its defer lands', () => {
    const task = makeTask({ dueDate: iso(2026, 7, 1), deferUntil: iso(2026, 7, 6) } as Partial<Task>);
    expect(agendaCounts([task], DAY, '00:00')).toEqual({ due: 1, carriedOver: 0, deadlines: 0 });
  });

  it('counts tasks due on the target day', () => {
    const tasks = [
      makeTask({ id: 'a', dueDate: iso(2026, 7, 6) }),
      makeTask({ id: 'b', dueDate: iso(2026, 7, 6, 23) }),
      makeTask({ id: 'c', dueDate: iso(2026, 7, 7) }),
    ];
    expect(agendaCounts(tasks, DAY, '00:00').due).toBe(2);
  });

  it('counts anything dated before the target day as carried over', () => {
    const tasks = [
      makeTask({ id: 'a', dueDate: iso(2026, 7, 5) }),
      makeTask({ id: 'b', dueDate: iso(2026, 6, 30) }),
      makeTask({ id: 'c', dueDate: iso(2026, 7, 6) }),
    ];
    const counts = agendaCounts(tasks, DAY, '00:00');
    expect(counts.carriedOver).toBe(2);
    expect(counts.due).toBe(1);
  });

  it('does not count a task dated after the target day at all', () => {
    const counts = agendaCounts([makeTask({ dueDate: iso(2026, 7, 20) })], DAY, '00:00');
    expect(counts).toEqual({ due: 0, carriedOver: 0, deadlines: 0 });
  });

  it('counts deadlines falling on the target day', () => {
    const tasks = [
      makeTask({ id: 'a', deadline: iso(2026, 7, 6) }),
      makeTask({ id: 'b', deadline: iso(2026, 7, 9) }),
    ];
    expect(agendaCounts(tasks, DAY, '00:00').deadlines).toBe(1);
  });

  it('counts a task in both due and deadlines when it is both', () => {
    const task = makeTask({ dueDate: iso(2026, 7, 6), deadline: iso(2026, 7, 6) });
    expect(agendaCounts([task], DAY, '00:00')).toEqual({ due: 1, carriedOver: 0, deadlines: 1 });
  });

  it('ignores completed, archived and subtask rows', () => {
    const tasks = [
      makeTask({ id: 'a', dueDate: iso(2026, 7, 6), completed: true }),
      makeTask({ id: 'b', dueDate: iso(2026, 7, 6), archived: true }),
      makeTask({ id: 'c', dueDate: iso(2026, 7, 6), parentId: 'a' }),
    ];
    expect(agendaCounts(tasks, DAY, '00:00')).toEqual({ due: 0, carriedOver: 0, deadlines: 0 });
  });

  it('ignores an undated task entirely', () => {
    expect(agendaCounts([makeTask({})], DAY, '00:00')).toEqual({ due: 0, carriedOver: 0, deadlines: 0 });
  });

  it('is empty for no tasks', () => {
    expect(agendaCounts([], DAY, '00:00')).toEqual({ due: 0, carriedOver: 0, deadlines: 0 });
  });

  // dueDate/deadline are stored anchors, not "now" moments — a plain
  // date-only pick lands at local midnight (see getLogicalToday), which
  // carries no meaning of its own and must not be read as "still
  // yesterday" just because it's earlier than dayResetTime, the same rule
  // isTaskVisible/getEffectiveTaskDate already follow via getTaskDayStart.
  it('does not roll a midnight-anchored dueDate back a day under a late dayResetTime', () => {
    const task = makeTask({ dueDate: new Date(2026, 7, 6, 0, 0).toISOString() });
    const counts = agendaCounts([task], DAY, '02:00');
    expect(counts.due).toBe(1);
    expect(counts.carriedOver).toBe(0);
  });

  it('does not roll a midnight-anchored deadline back a day under a late dayResetTime', () => {
    const task = makeTask({ deadline: new Date(2026, 7, 6, 0, 0).toISOString() });
    expect(agendaCounts([task], DAY, '02:00').deadlines).toBe(1);
  });

  it('still excludes a task genuinely due the next day', () => {
    const task = makeTask({ dueDate: new Date(2026, 7, 7, 1, 0).toISOString() });
    expect(agendaCounts([task], DAY, '02:00').due).toBe(0);
    expect(agendaCounts([task], DAY, '02:00').carriedOver).toBe(0);
  });
});

describe('agendaBody', () => {
  it('lists each non-zero count', () => {
    expect(agendaBody({ due: 4, carriedOver: 2, deadlines: 1 })).toBe('4 due, 2 carried over, and 1 deadline');
  });

  it('leaves out the zeroes', () => {
    expect(agendaBody({ due: 3, carriedOver: 0, deadlines: 0 })).toBe('3 due');
    expect(agendaBody({ due: 0, carriedOver: 2, deadlines: 0 })).toBe('2 carried over');
  });

  it('pluralises deadlines only', () => {
    expect(agendaBody({ due: 1, carriedOver: 1, deadlines: 1 })).toBe('1 due, 1 carried over, and 1 deadline');
    expect(agendaBody({ due: 0, carriedOver: 0, deadlines: 2 })).toBe('2 deadlines');
  });

  // The whole design of the feature: a daily notification that fires on empty
  // days is the one people turn off.
  it('returns null when there is nothing on the day', () => {
    expect(agendaBody({ due: 0, carriedOver: 0, deadlines: 0 })).toBeNull();
  });
});

describe('nextAgendaTime', () => {
  it('picks today when the time is still ahead', () => {
    const now = new Date(2026, 7, 6, 6, 0);
    const next = nextAgendaTime(now, '08:00');
    expect(next.getDate()).toBe(6);
    expect(next.getHours()).toBe(8);
    expect(next.getMinutes()).toBe(0);
  });

  it('rolls to tomorrow once the time has passed', () => {
    const now = new Date(2026, 7, 6, 9, 0);
    const next = nextAgendaTime(now, '08:00');
    expect(next.getDate()).toBe(7);
    expect(next.getHours()).toBe(8);
  });

  // Scheduling for the current minute races the trigger — it either fires at
  // once or is dropped as past, and both look like a bug.
  it('rolls forward rather than returning the exact current time', () => {
    const now = new Date(2026, 7, 6, 8, 0, 0, 0);
    const next = nextAgendaTime(now, '08:00');
    expect(next.getTime()).toBeGreaterThan(now.getTime());
    expect(next.getDate()).toBe(7);
  });

  it('always returns a time strictly in the future', () => {
    const now = new Date(2026, 7, 6, 13, 37, 12);
    for (const hhmm of ['00:00', '08:00', '13:37', '13:38', '23:59']) {
      expect(nextAgendaTime(now, hhmm).getTime()).toBeGreaterThan(now.getTime());
    }
  });

  it('crosses a month boundary correctly', () => {
    const next = nextAgendaTime(new Date(2026, 7, 31, 9, 0), '08:00');
    expect(next.getMonth()).toBe(8); // September
    expect(next.getDate()).toBe(1);
  });

  it('crosses a year boundary correctly', () => {
    const next = nextAgendaTime(new Date(2026, 11, 31, 9, 0), '08:00');
    expect(next.getFullYear()).toBe(2027);
    expect(next.getMonth()).toBe(0);
    expect(next.getDate()).toBe(1);
  });

  it('zeroes the seconds rather than inheriting them from now', () => {
    const next = nextAgendaTime(new Date(2026, 7, 6, 6, 0, 45, 123), '08:00');
    expect(next.getSeconds()).toBe(0);
    expect(next.getMilliseconds()).toBe(0);
  });
});

describe('agendaSpokenBody', () => {
  it('names what is being counted, where the written body only counts', () => {
    // "3 due" is a fragment you scan, not a sentence anybody says.
    expect(agendaSpokenBody({ due: 3, carriedOver: 0, deadlines: 0 }))
      .toBe('Today: 3 tasks due.');
  });

  it('joins with "and" rather than the written body\'s middle dot', () => {
    // A middle dot is a mark that exists only on a screen.
    expect(agendaBody({ due: 3, carriedOver: 2, deadlines: 0 }))
      .toBe('3 due and 2 carried over');
    expect(agendaSpokenBody({ due: 3, carriedOver: 2, deadlines: 0 }))
      .toBe('Today: 3 tasks due and 2 carried over from earlier.');
  });

  it('uses a comma list for three', () => {
    expect(agendaSpokenBody({ due: 3, carriedOver: 2, deadlines: 1 }))
      .toBe('Today: 3 tasks due, 2 carried over from earlier, and 1 deadline.');
  });

  it('spells out "carried over", the one phrase that needs its context spoken', () => {
    expect(agendaSpokenBody({ due: 0, carriedOver: 2, deadlines: 0 }))
      .toBe('Today: 2 carried over from earlier.');
  });

  it('gets the singulars right', () => {
    expect(agendaSpokenBody({ due: 1, carriedOver: 0, deadlines: 1 }))
      .toBe('Today: 1 task due and 1 deadline.');
  });

  it('says nothing on an empty day, like the written body', () => {
    // The one thing worse than a notification on an empty day is a voice
    // announcing it.
    expect(agendaSpokenBody({ due: 0, carriedOver: 0, deadlines: 0 })).toBeNull();
  });

  it('ends with a full stop, so the synthesiser\'s intonation falls', () => {
    const spoken = agendaSpokenBody({ due: 2, carriedOver: 0, deadlines: 0 });
    expect(spoken?.endsWith('.')).toBe(true);
  });

  it('is one sentence, never the written lines', () => {
    const spoken = agendaSpokenBody({ due: 3, carriedOver: 2, deadlines: 1 });
    expect(spoken).not.toContain('\n');
  });
});

describe('agendaMeetings', () => {
  const day = new Date(2026, 9, 6);
  const next = new Date(2026, 9, 7);
  const meeting = (startH: number, endH: number, over: Partial<BusyEvent> = {}): BusyEvent => ({
    id: `m${startH}`, title: 'Meeting', calendarId: 'c', location: null, allDay: false,
    status: 'confirmed', availability: 'busy',
    start: new Date(2026, 9, 6, startH).toISOString(), end: new Date(2026, 9, 6, endH).toISOString(), ...over,
  });

  it('counts the meetings starting on the day and finds the first', () => {
    const result = agendaMeetings([meeting(14, 15), meeting(10, 11)], day, next);
    expect(result).toEqual({ count: 2, first: new Date(2026, 9, 6, 10) });
  });

  it('leaves out all-day, free and cancelled events, and last night\'s that ran past midnight', () => {
    const lateLastNight = {
      ...meeting(0, 1),
      start: new Date(2026, 9, 5, 23).toISOString(),
      end: new Date(2026, 9, 6, 1).toISOString(),
    };
    expect(agendaMeetings([
      meeting(0, 23, { allDay: true }),
      meeting(9, 10, { availability: 'free' }),
      meeting(11, 12, { status: 'canceled' }),
      lateLastNight,
    ], day, next)).toBeNull();
  });
});

describe('the agenda with meetings', () => {
  const base = { due: 3, carriedOver: 0, deadlines: 0 };
  const two = { count: 2, first: new Date(2026, 9, 6, 10) };

  it('adds them last, naming the first one\'s time', () => {
    expect(agendaBody({ ...base, meetings: two }, true)).toBe('3 due and 2 meetings, first at 10:00');
    expect(agendaBody({ ...base, meetings: { count: 1, first: two.first } }, true)).toBe('3 due and 1 meeting at 10:00');
  });

  it('is worth sending on a day of meetings with no task on it', () => {
    expect(agendaBody({ due: 0, carriedOver: 0, deadlines: 0, meetings: two }, true)).toBe('2 meetings, first at 10:00');
  });

  it('says nothing about meetings it does not know about', () => {
    expect(agendaBody({ ...base, meetings: null }, true)).toBe('3 due');
    expect(agendaBody({ ...base }, true)).toBe('3 due');
  });

  it('reads out the same line', () => {
    expect(agendaSpokenBody({ ...base, meetings: two }, true)).toBe('Today: 3 tasks due and 2 meetings, the first at 10:00.');
  });
});

describe('dinner and birthdays (#3697)', () => {
  const meal = (overrides: Partial<MealPlanEntry>): MealPlanEntry =>
    ({ id: 'm', date: '2026-08-06', slot: 'dinner', recipeId: null, title: 'Leftovers', sortOrder: 0, cookedAt: null, ...overrides }) as MealPlanEntry;
  const person = (overrides: Partial<Person>): Person =>
    ({ id: 'p', name: 'Gideon Reyes', nickname: '', archived: false, birthdayMonth: 8, birthdayDay: 6, ...overrides }) as Person;
  const empty = { due: 0, carriedOver: 0, deadlines: 0 };

  it('lists the dinners in plan order, by the live recipe name', () => {
    const recipes = [{ id: 'r1', name: 'Chicken tacos' }] as Recipe[];
    const entries = [
      meal({ id: 'b', title: 'Green salad', sortOrder: 2 }),
      meal({ id: 'a', recipeId: 'r1', title: 'Old name', sortOrder: 1 }),
      meal({ id: 'c', slot: 'lunch', title: 'Soup' }),
      meal({ id: 'd', title: 'Cooked already', cookedAt: iso(2026, 7, 6) }),
    ];
    expect(agendaDinners(entries, recipes)).toEqual(['Chicken tacos', 'Green salad']);
  });

  it('names whose birthday it is, by nickname when there is one, leaving out the archived', () => {
    const people = [
      person({ id: 'a' }),
      person({ id: 'b', name: 'Tessa Moore', nickname: 'Tess' }),
      person({ id: 'c', name: 'Archived', archived: true }),
      person({ id: 'd', name: 'Other day', birthdayDay: 7 }),
      person({ id: 'e', name: 'No birthday', birthdayMonth: null, birthdayDay: null }),
    ];
    expect(agendaBirthdays(people, new Date(2026, 7, 6, 2))).toEqual(['Gideon Reyes', 'Tess']);
  });

  it('puts each on a line of its own under the counts', () => {
    expect(agendaBody({ due: 2, carriedOver: 0, deadlines: 0, dinners: ['Chicken tacos'], birthdays: ['Gideon'] }))
      .toBe('2 due\nDinner: Chicken tacos\nGideon’s birthday');
    expect(agendaBody({ ...empty, birthdays: ['Gideon', 'Tess'] })).toBe('Birthdays: Gideon, Tess');
    expect(agendaBody({ ...empty, dinners: ['Tacos', 'Salad'] })).toBe('Dinner: Tacos, Salad');
  });

  it('still says nothing on a day with nothing on it', () => {
    expect(agendaBody({ ...empty, dinners: [], birthdays: [] })).toBeNull();
    expect(agendaSpokenBody({ ...empty, dinners: [], birthdays: [] })).toBeNull();
  });

  it('says them as sentences out loud', () => {
    expect(agendaSpokenBody({ due: 1, carriedOver: 0, deadlines: 0, dinners: ['Tacos', 'Salad'], birthdays: ['Gideon'] }))
      .toBe('Today: 1 task due. Dinner is Tacos and Salad. It’s Gideon’s birthday.');
    expect(agendaSpokenBody({ ...empty, birthdays: ['Gideon', 'Tess'] })).toBe('Gideon and Tess have birthdays.');
  });
});
