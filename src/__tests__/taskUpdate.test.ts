/**
 * The pure half of updateTask, now that it lives here. useTaskStore.test.ts
 * still covers every rule through the store, which is where the device work
 * around it is; these pin the extracted functions on their own, since the MCP
 * server calls them with no store around them at all.
 */
import { comparePinned, derivedTargetCount, mergeTaskUpdate, nextPinnedOrder, seriesFanOutRows, type TaskUpdateContext } from '../utils/taskUpdate';
import { newTaskFromDraft } from '../utils/taskDraft';
import type { Task, TaskDraft } from '../types';

const mockSettings = {
  dayResetTime: '00:00', vacationMode: false, newTaskDefaults: {}, activeHoursStart: '08:00', activeHoursEnd: '22:00',
  morningStart: '06:00', afternoonStart: '12:00', eveningStart: '17:00', nightStart: '21:00',
  sunLocation: null as { latitude: number; longitude: number } | null,
};
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));
jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: { getState: jest.fn(() => ({ categories: [], getCategoryByName: jest.fn().mockReturnValue(null) })) },
}));
jest.mock('../store/useProjectStore', () => ({
  useProjectStore: { getState: jest.fn(() => ({ getProjectById: jest.fn().mockReturnValue(null) })) },
}));

let n = 0;
const make = (draft: Partial<TaskDraft>): Task =>
  newTaskFromDraft({ title: 'Task', ...draft }, '2026-03-01T09:00:00.000Z', ++n, false, `t${n}`);

const ctx: TaskUpdateContext = { scope: 'series', freshPinnedOrder: 7, dayResetTime: '00:00' };

// An every-N-minutes target counts the run it spans. A bound that follows the
// sun spans a different stretch each day, and the stored clock time is only
// what the anchor came to the day it was set: read raw, a sunrise-to-sunset
// target saved in June kept June's count into December.
describe('the count of an every-N-minutes target over a window that follows the sun', () => {
  const june = new Date(2026, 5, 21);
  const december = new Date(2026, 11, 21);
  // Solar time matched to this process's clock, so the day's length decides
  // the count in any zone the suite runs in.
  const longitude = ((-june.getTimezoneOffset() / 60) * 15 + 540) % 360 - 180;
  const hourly = {
    windowStart: '05:00', windowEnd: '21:00', quotaStartedAt: null, quotaIntervalMinutes: 60, targetCount: 16,
  };
  afterEach(() => { mockSettings.sunLocation = null; });

  it('counts the day it is asked about, which a June count does not fit in December', () => {
    mockSettings.sunLocation = { latitude: 52, longitude };
    const sun = { ...hourly, windowStartSun: 'sunrise', windowEndSun: 'sunset' };
    const inJune = derivedTargetCount(sun, june)!;
    const inDecember = derivedTargetCount(sun, december)!;
    expect(inJune).toBeGreaterThanOrEqual(15);
    expect(inDecember).toBeLessThanOrEqual(9);
  });

  it('reads plain clock times the same every day', () => {
    expect(derivedTargetCount(hourly, june)).toBe(derivedTargetCount(hourly, december));
  });
});

describe('a deadline written as a bare day', () => {
  // Every reader parses Task.deadline with `new Date`, which reads a bare key
  // as UTC midnight: the evening before, west of UTC. Both write paths turn one
  // into local noon on that day, so no writer can repeat the leftover bug.
  const atLocalNoon = (iso: string | null) => {
    const d = new Date(iso!);
    return [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()];
  };

  it('is stored as local noon on that day when a task is created', () => {
    expect(atLocalNoon(make({ deadline: '2026-10-09' }).deadline)).toEqual([2026, 9, 9, 12]);
  });

  it('is stored as local noon on that day when a task is edited', () => {
    expect(atLocalNoon(mergeTaskUpdate(make({}), { deadline: '2026-10-09' }, ctx).deadline)).toEqual([2026, 9, 9, 12]);
  });

  it('leaves an instant, or no deadline, as it came', () => {
    expect(make({ deadline: '2026-10-09T18:00:00.000Z' }).deadline).toBe('2026-10-09T18:00:00.000Z');
    expect(mergeTaskUpdate(make({}), { deadline: null }, ctx).deadline).toBeNull();
  });
});

describe('mergeTaskUpdate', () => {
  it('moves a miss whole when its date is changed, and leaves a completion unmissed', () => {
    const today = new Date(2026, 1, 10, 9).toISOString();
    const yesterday = new Date(2026, 1, 9, 12).toISOString();
    const missed: Task = { ...make({}), completed: true, completedAt: today, missedAt: today };
    expect(mergeTaskUpdate(missed, { completedAt: yesterday }, ctx)).toMatchObject({ completedAt: yesterday, missedAt: yesterday });
    expect(mergeTaskUpdate({ ...missed, missedAt: null }, { completedAt: yesterday }, ctx).missedAt).toBeNull();
    // Reopening names both, and wins.
    expect(mergeTaskUpdate(missed, { completed: false, completedAt: null, missedAt: null }, ctx).missedAt).toBeNull();
  });

  it('drops a targetCount pending in seriesDefaults from a rotation', () => {
    const rotation = make({
      recurrenceType: 'daily',
      quotaPeriod: 'week',
      rotationEnabled: true,
      rotationItems: [
        { id: 'a', title: 'Cardio', perWeek: 3 },
        { id: 'b', title: 'Rest day', perWeek: 1 },
      ],
    });
    const stale = { ...rotation, seriesDefaults: { targetCount: 3, priority: 2 as Task["priority"] } };
    const next = mergeTaskUpdate(stale, { notes: 'x' }, ctx);
    expect(next.seriesDefaults).toEqual({ priority: 2 });
    expect(mergeTaskUpdate({ ...rotation, seriesDefaults: { targetCount: 3 } }, { notes: 'x' }, ctx).seriesDefaults).toBeNull();
  });

  it('applies the patch and leaves the rest of the row alone', () => {
    const t = make({ notes: 'keep' });
    const next = mergeTaskUpdate(t, { title: 'Renamed' }, ctx);
    expect(next.title).toBe('Renamed');
    expect(next.notes).toBe('keep');
  });

  it('clears the grid anchor when the schedule is written', () => {
    const t = { ...make({ recurrenceType: 'monthly', dueDate: '2026-01-31T12:00:00.000Z' }), recurrenceAnchorDate: '2026-01-31T12:00:00.000Z' };
    expect(mergeTaskUpdate(t, { dueDate: '2026-02-10T12:00:00.000Z' }, ctx).recurrenceAnchorDate).toBeNull();
  });

  // The editor writes every schedule field on every save, so "named" and
  // "changed" have to differ here: a retitle that re-states the same day and
  // rule is a re-save, and a pulled-forward task keeps the grid it was pulled
  // off. A different day, a cleared date or a changed rule is a new schedule.
  it('keeps the grid anchor on a same-day re-save that re-states the schedule', () => {
    const t = { ...make({ recurrenceType: 'weekly', dueDate: '2026-03-03T12:00:00.000Z' }), recurrenceAnchorDate: '2026-03-05T12:00:00.000Z' };
    const next = mergeTaskUpdate(t, { title: 'Renamed', dueDate: '2026-03-03T12:00:00.000Z', recurrenceType: 'weekly' }, ctx);
    expect(next.recurrenceAnchorDate).toBe('2026-03-05T12:00:00.000Z');
  });

  it('clears the grid anchor when the rule changes or the date is cleared', () => {
    const t = { ...make({ recurrenceType: 'weekly', dueDate: '2026-03-03T12:00:00.000Z' }), recurrenceAnchorDate: '2026-03-05T12:00:00.000Z' };
    expect(mergeTaskUpdate(t, { dueDate: '2026-03-03T12:00:00.000Z', recurrenceType: 'monthly' }, ctx).recurrenceAnchorDate).toBeNull();
    expect(mergeTaskUpdate(t, { dueDate: null }, ctx).recurrenceAnchorDate).toBeNull();
  });

  it('re-derives the anchor day from a newly written date', () => {
    // Local noon, not a `...Z` literal: the anchor day is read in local time,
    // and Feb 10 12:00 UTC is already Feb 11 in UTC+14, where CI runs.
    const t = make({ recurrenceType: 'monthly', dueDate: new Date(2026, 0, 31, 12).toISOString() });
    expect(mergeTaskUpdate(t, { dueDate: new Date(2026, 1, 10, 12).toISOString() }, ctx).recurrenceAnchorDay).toBe(10);
  });

  it('leaves the anchors alone on an edit that is not about the schedule', () => {
    const t = { ...make({ recurrenceType: 'monthly', dueDate: '2026-02-28T12:00:00.000Z' }), recurrenceAnchorDay: 31 };
    expect(mergeTaskUpdate(t, { notes: 'x' }, ctx).recurrenceAnchorDay).toBe(31);
  });

  it('stamps a pin rank only on the transition to pinned', () => {
    const t = make({});
    expect(mergeTaskUpdate(t, { pinned: true }, ctx).pinnedOrder).toBe(7);
    const pinned = { ...t, pinned: true, pinnedOrder: 2 };
    expect(mergeTaskUpdate(pinned, { pinned: true }, ctx).pinnedOrder).toBe(2);
  });

  it('drops a follow-up rule once the task no longer repeats', () => {
    const t = make({ recurrenceType: 'weekly', followUpTaskEveryN: 3, followUpTaskTitle: 'Deep clean' });
    expect(t.followUpTaskEveryN).toBe(3);
    const next = mergeTaskUpdate(t, { recurrenceType: 'none' }, ctx);
    expect(next.followUpTaskEveryN).toBeNull();
    expect(next.followUpTaskTitle).toBeNull();
  });

  it('restarts the streak when polarity changes', () => {
    const t = { ...make({}), streakCount: 9 };
    expect(mergeTaskUpdate(t, { polarity: 'negative' }, ctx).streakCount).toBe(0);
  });

  it('keeps the old content as series defaults on an occurrence-only edit', () => {
    const t = make({ title: 'Original' });
    const next = mergeTaskUpdate(t, { title: 'Just this once' }, { ...ctx, scope: 'occurrence' });
    expect(next.seriesDefaults).toEqual({ title: 'Original' });
  });

  describe('a Reminders import suggestion', () => {
    const pending = { dueDate: new Date(2026, 10, 7, 12).toISOString() };
    const imported = { ...make({ category: 'Reminders' }), pendingImport: pending };

    it.each<[string, Partial<Task>]>([
      ['a date', { dueDate: new Date(2026, 10, 7, 12).toISOString() }],
      ['a defer', { deferUntil: new Date(2026, 10, 9).toISOString() }],
      ['a time of day', { timeSegments: ['evening'] }],
      ['a repeat', { recurrenceType: 'daily' }],
      ['an alarm', { reminderTime: new Date(2026, 10, 7, 9).toISOString() }],
    ])('goes once the task is given %s some other way', (_, patch) => {
      expect(mergeTaskUpdate(imported, patch, ctx).pendingImport).toBeNull();
    });

    // The editor writes every schedule field on every save.
    it('stays through an edit that re-states an empty schedule', () => {
      const patch: Partial<Task> = { title: 'Renamed', dueDate: null, timeSegments: [], recurrenceType: 'none', reminderTime: null };
      expect(mergeTaskUpdate(imported, patch, ctx).pendingImport).toEqual(pending);
      expect(mergeTaskUpdate(imported, { category: 'Home' }, ctx).pendingImport).toEqual(pending);
    });

    it('lets a patch naming it win, as applying it and an undo do', () => {
      expect(mergeTaskUpdate(imported, { ...pending, pendingImport: null }, ctx).pendingImport).toBeNull();
      const dated = { ...imported, ...pending, pendingImport: null };
      expect(mergeTaskUpdate(dated, { dueDate: null, pendingImport: pending }, ctx).pendingImport).toEqual(pending);
    });
  });

  // A whole-snapshot undo puts back what was there, and a weekly target's
  // part-week scaling writes the full count it reverts to.
  it('lets a patch naming seriesDefaults win outright', () => {
    const t = { ...make({ title: 'Run' }), seriesDefaults: { title: 'Old' } };
    expect(mergeTaskUpdate(t, { seriesDefaults: { targetCount: 3 } }, ctx).seriesDefaults).toEqual({ targetCount: 3 });
    expect(mergeTaskUpdate(t, { seriesDefaults: null }, ctx).seriesDefaults).toBeNull();
    expect(mergeTaskUpdate(t, { notes: 'x' }, ctx).seriesDefaults).toEqual({ title: 'Old' });
  });
});

describe('seriesFanOutRows', () => {
  const series = (date: string, over: Partial<Task> = {}) => ({ ...make({ dueDate: date }), seriesId: 's1', ...over });

  it('copies content fields onto the later open dates only', () => {
    const edited = { ...series('2026-03-10T12:00:00.000Z'), notes: 'bring keys' };
    const earlier = series('2026-03-05T12:00:00.000Z');
    const later = series('2026-03-15T12:00:00.000Z');
    const done = series('2026-03-20T12:00:00.000Z', { completed: true });
    const rows = seriesFanOutRows(edited, { notes: 'bring keys' }, [edited, earlier, later, done]);
    expect(rows.map(r => r.id)).toEqual([later.id]);
    expect(rows[0].notes).toBe('bring keys');
    expect(rows[0].dueDate).toBe(later.dueDate);
  });

  it('copies only what changed, so a snapshot that names every field does not flatten the set', () => {
    const before = { ...series('2026-03-10T12:00:00.000Z'), notes: 'ten', tags: ['a'] };
    const later = { ...series('2026-03-15T12:00:00.000Z'), notes: 'fifteen: bring treats', tags: ['b'] };
    // What an undo of a defer writes back: every content field, one of them (dueDate) different.
    const snapshot = { ...before };
    const edited = { ...before, deferUntil: null };
    expect(seriesFanOutRows(edited, snapshot, [edited, later], before)).toEqual([]);
    // A real content change still reaches the later dates, and only that field.
    const renoted = { ...before, notes: 'new' };
    const rows = seriesFanOutRows(renoted, { ...snapshot, notes: 'new' }, [renoted, later], before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ notes: 'new', tags: ['b'] });
  });

  it('writes nothing for a field that is not content, or outside a series', () => {
    const edited = series('2026-03-10T12:00:00.000Z');
    const later = series('2026-03-15T12:00:00.000Z');
    expect(seriesFanOutRows(edited, { dueDate: '2026-03-11T12:00:00.000Z' }, [edited, later])).toEqual([]);
    expect(seriesFanOutRows({ ...edited, seriesId: null }, { notes: 'x' }, [edited, later])).toEqual([]);
  });

  it('never leaves a date waiting on itself', () => {
    const edited = series('2026-03-10T12:00:00.000Z');
    const later = series('2026-03-15T12:00:00.000Z');
    const rows = seriesFanOutRows({ ...edited, blockedById: later.id }, { blockedById: later.id }, [edited, later]);
    expect(rows[0].blockedById).toBeNull();
  });
});

describe('nextPinnedOrder', () => {
  it('is one past the highest pinned rank, ignoring unpinned rows', () => {
    expect(nextPinnedOrder([{ ...make({}), pinned: true, pinnedOrder: 4 }, { ...make({}), pinned: false, pinnedOrder: 9 }])).toBe(5);
  });
});

describe('comparePinned', () => {
  const pin = (id: string, pinnedOrder: number, sortOrder = 0) => ({ ...make({}), id, pinned: true, pinnedOrder, sortOrder });

  it('puts ranked pins in rank order ahead of unranked ones', () => {
    const rows = [pin('unranked', 0), pin('second', 2), pin('first', 1)];
    expect(rows.sort(comparePinned).map(t => t.id)).toEqual(['first', 'second', 'unranked']);
  });

  it('breaks ties by sortOrder, among ranked and among unranked pins', () => {
    const rows = [pin('b', 0, 2), pin('a', 0, 1), pin('d', 3, 2), pin('c', 3, 1)];
    expect(rows.sort(comparePinned).map(t => t.id)).toEqual(['c', 'd', 'a', 'b']);
  });
});

describe('a window bound that follows the sun', () => {
  const anchored = () => make({ windowStart: '19:02', windowStartSun: 'sunset', windowEnd: '06:10', windowEndSun: 'sunrise-15' });

  it('drops the anchor when that bound is written as a clock time alone', () => {
    const next = mergeTaskUpdate(anchored(), { windowStart: '20:00' }, ctx);
    expect(next.windowStart).toBe('20:00');
    expect(next.windowStartSun).toBeNull();
    // The other bound wasn't named, so it keeps following the sun.
    expect(next.windowEndSun).toBe('sunrise-15');
  });

  it('keeps an anchor written alongside its clock time, as the editor does', () => {
    const next = mergeTaskUpdate(anchored(), { windowStart: '19:05', windowStartSun: 'sunset+5' }, ctx);
    expect(next.windowStart).toBe('19:05');
    expect(next.windowStartSun).toBe('sunset+5');
  });

  it('leaves both anchors alone on a patch that names neither bound', () => {
    const next = mergeTaskUpdate(anchored(), { title: 'Walk the dog' }, ctx);
    expect(next.windowStartSun).toBe('sunset');
    expect(next.windowEndSun).toBe('sunrise-15');
  });

  it('carries the anchors onto a new task from a draft', () => {
    const t = anchored();
    expect(t.windowStartSun).toBe('sunset');
    expect(make({ windowStart: '09:00' }).windowStartSun).toBeNull();
  });
});

// "1 day before, 9 AM" is stored as the instant it comes to, so a move that
// left it alone rang the day before the old date.
describe('what moves with a task', () => {
  const at = (day: number, hour: number) => new Date(2026, 2, day, hour).toISOString();
  const when = (iso: string | null) => { const d = new Date(iso!); return [d.getMonth(), d.getDate(), d.getHours()]; };
  const dayBefore = () => make({ dueDate: at(10, 12), reminderTime: at(9, 9), reminderOffsetDays: 1 });

  it('takes a "1 day before" reminder to the day before the new date', () => {
    expect(when(mergeTaskUpdate(dayBefore(), { dueDate: at(20, 12) }, ctx).reminderTime)).toEqual([2, 19, 9]);
  });

  it('takes it along with a snooze, and back when the snooze is taken off', () => {
    const snoozed = mergeTaskUpdate(dayBefore(), { deferUntil: at(14, 12) }, ctx);
    expect(when(snoozed.reminderTime)).toEqual([2, 13, 9]);
    expect(when(mergeTaskUpdate(snoozed, { deferUntil: null }, ctx).reminderTime)).toEqual([2, 9, 9]);
  });

  it('moves it on a save that names every field, as the editor does', () => {
    const task = dayBefore();
    expect(when(mergeTaskUpdate(task, { ...task, dueDate: at(20, 12) }, ctx).reminderTime)).toEqual([2, 19, 9]);
  });

  it('keeps a reminder set in the same edit, and puts back the one an undo recorded', () => {
    const task = dayBefore();
    expect(mergeTaskUpdate(task, { dueDate: at(20, 12), reminderTime: at(18, 8) }, ctx).reminderTime).toBe(at(18, 8));
    const moved = mergeTaskUpdate(task, { dueDate: at(20, 12) }, ctx);
    expect(mergeTaskUpdate(moved, { ...task }, ctx).reminderTime).toBe(task.reminderTime);
  });

  it('leaves a reminder on a day of its own, one with no date to measure from, and a time change within the day', () => {
    const own = make({ dueDate: at(10, 12), reminderTime: at(9, 9) });
    expect(mergeTaskUpdate(own, { dueDate: at(20, 12) }, ctx).reminderTime).toBe(at(9, 9));
    expect(mergeTaskUpdate(dayBefore(), { dueDate: null }, ctx).reminderTime).toBe(at(9, 9));
    expect(mergeTaskUpdate(dayBefore(), { dueDate: at(10, 18) }, ctx).reminderTime).toBe(at(9, 9));
  });

  it('moves a relative deadline with the date but not with a snooze, and a fixed one with neither', () => {
    const task = { ...make({ dueDate: at(10, 12) }), deadline: at(8, 12), deadlineOffsetDays: 2 };
    expect(when(mergeTaskUpdate(task, { dueDate: at(20, 12) }, ctx).deadline).slice(0, 2)).toEqual([2, 18]);
    expect(mergeTaskUpdate(task, { deferUntil: at(14, 12) }, ctx).deadline).toBe(at(8, 12));
    const fixed = make({ dueDate: at(10, 12), deadline: at(12, 12) });
    expect(mergeTaskUpdate(fixed, { dueDate: at(20, 12) }, ctx).deadline).toBe(fixed.deadline);
  });
});
