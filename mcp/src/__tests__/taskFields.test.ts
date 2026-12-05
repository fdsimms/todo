import { MAX_QUOTA_INTERVAL_MINUTES, MIN_QUOTA_INTERVAL_MINUTES } from '../../../src/utils/taskKinds';
import { describeDeadlineRule, describeHealthTarget, describeReminderRule, describeRepeat, describeRotation, describeSupplyFields, hasRelativeDeadline, LIMITS, taskFieldsPatch, type TaskFieldsInput } from '../taskFields';
import { HEALTH_TARGET_RANGES } from '../../../src/utils/healthTarget';
import type { FollowUpTaskDraft, Task } from '../../../src/types';

let n = 0;
const deps = {
  newId: () => `id${++n}`,
  emptyFollowUpDraft: (): FollowUpTaskDraft => ({
    notes: '', category: null, projectId: null, tags: [], priority: 0, effort: 0, difficulty: null,
    estimatedMinutes: null, timeSegments: [], vacationPause: false, subtasks: [],
  }),
};

const patchOf = (input: TaskFieldsInput, current: Task | null = null) => taskFieldsPatch(input, current, deps);
const ok = (input: TaskFieldsInput, current: Task | null = null) => {
  const r = patchOf(input, current);
  expect(r.errors).toEqual([]);
  return r.patch;
};
const errorsOf = (input: TaskFieldsInput, current: Task | null = null) => patchOf(input, current).errors.join(' ');

const existing = (over: Partial<Task> = {}): Task => ({
  id: 't1', title: 'x', parentId: null, recurrenceType: 'none', chainEnabled: false, chainItems: [], chainIndex: 0,
  targetCount: null, ...over,
}) as Task;

describe('tags', () => {
  it('stores them the way the editor does: trimmed, lower case, no leading #, once each', () => {
    expect(ok({ tags: ['Errand', ' Post Office ', '#x', 'errand', '  ', '##'] }).tags).toEqual(['errand', 'post office', 'x']);
  });

  it('clears them with an empty list', () => {
    expect(ok({ tags: [] }).tags).toEqual([]);
  });
});

describe('medication taken together', () => {
  it('sets the further medicines beside the main one, as a whole list', () => {
    expect(ok({ medication: { name: 'Iron', amount: 1, unit: 'capsule', also: [{ name: 'Vitamin C', amount: 500, unit: 'mg' }, { name: 'Zinc' }] } })).toMatchObject({
      medicationName: 'Iron', medicationAmount: 1, medicationUnit: 'capsule',
      medicationExtras: [{ name: 'Vitamin C', amount: 500, unit: 'mg' }, { name: 'Zinc', amount: null, unit: null }],
    });
  });

  it('leaves the extras alone when also is not given, clears them with [], and drops them with the medicine', () => {
    expect('medicationExtras' in ok({ medication: { name: 'Iron' } })).toBe(false);
    expect(ok({ medication: { name: 'Iron', also: [] } })).toMatchObject({ medicationExtras: [] });
    expect(ok({ medication: null })).toMatchObject({ medicationName: null, medicationExtras: [] });
  });

  it('refuses more than four, a nameless one, and an amount that is not above 0', () => {
    const five = ['A', 'B', 'C', 'D', 'E'].map(name => ({ name }));
    expect(errorsOf({ medication: { name: 'Iron', also: five } })).toMatch(/at most 4/);
    expect(errorsOf({ medication: { name: 'Iron', also: [{ name: ' ' }] } })).toMatch(/needs the medicine/);
    expect(errorsOf({ medication: { name: 'Iron', also: [{ name: 'Zinc', amount: 0 }] } })).toMatch(/amount above 0/);
  });
});

describe('logging a meal on completion', () => {
  it('sets the slot, the saved meal and the by-time choice together', () => {
    expect(ok({ logsMeal: { slot: 'breakfast', savedMealId: 'm1' } })).toMatchObject({
      logMealSlot: 'breakfast', logSavedMealId: 'm1', logMealSlotByTime: false,
    });
    expect(ok({ logsMeal: { slot: 'lunch', byTime: true } })).toMatchObject({
      logMealSlot: 'lunch', logSavedMealId: null, logMealSlotByTime: true,
    });
  });

  it('drops all three with null, which is how a saved meal comes off a task', () => {
    expect(ok({ logsMeal: null })).toMatchObject({ logMealSlot: null, logSavedMealId: null, logMealSlotByTime: false });
  });

  it('leaves the three alone when logsMeal is not given', () => {
    const patch = ok({ title: 'x' });
    expect('logMealSlot' in patch || 'logSavedMealId' in patch || 'logMealSlotByTime' in patch).toBe(false);
  });

  it('refuses an unknown slot', () => {
    expect(errorsOf({ logsMeal: { slot: 'brunch' as never } })).toMatch(/breakfast, lunch, dinner, snack or other/);
  });

  it('takes Other, but not with a clock-chosen meal', () => {
    expect(ok({ logsMeal: { slot: 'other', savedMealId: 'm1' } })).toMatchObject({ logMealSlot: 'other', logSavedMealId: 'm1', logMealSlotByTime: false });
    expect(errorsOf({ logsMeal: { slot: 'other', byTime: true } })).toMatch(/cannot go with slot "other"/);
  });
});

describe('pinning', () => {
  it('passes pin and pin-each-occurrence straight through', () => {
    expect(ok({ pinned: true, pinEachOccurrence: true })).toMatchObject({ pinned: true, pinEachOccurrence: true });
  });
});

describe('a deadline worked out from the date', () => {
  it('is dropped when a fixed deadline is written, or the deadline cleared, as the editor\'s "Fixed date" does', () => {
    const relative = existing({ deadlineOffsetDays: 3, deadlineMonthDay: null });
    expect(ok({ deadline: '2026-10-10' }, relative)).toMatchObject({ deadlineOffsetDays: null, deadlineMonthDay: null });
    expect(ok({ deadline: null }, existing({ deadlineOffsetDays: null, deadlineMonthDay: -1 }))).toMatchObject({ deadline: null, deadlineOffsetDays: null, deadlineMonthDay: null });
    // Nothing to drop on a fixed deadline, and nothing touched by an edit that
    // leaves the deadline alone.
    expect(ok({ deadline: '2026-10-10' }, existing({ deadlineOffsetDays: null, deadlineMonthDay: null }))).not.toHaveProperty('deadlineOffsetDays');
    expect(ok({ notes: 'x' }, relative)).not.toHaveProperty('deadlineOffsetDays');
  });

  it('is described in the two directions, and the month day with its last-day case', () => {
    expect(describeDeadlineRule({ deadlineOffsetDays: 3, deadlineMonthDay: null })).toEqual({ daysBeforeDate: 3 });
    expect(describeDeadlineRule({ deadlineOffsetDays: -9, deadlineMonthDay: null })).toEqual({ daysAfterDate: 9 });
    expect(describeDeadlineRule({ deadlineOffsetDays: null, deadlineMonthDay: 15 })).toEqual({ dayOfMonth: 15 });
    expect(describeDeadlineRule({ deadlineOffsetDays: null, deadlineMonthDay: -1 })).toEqual({ dayOfMonth: 'last' });
    expect(describeDeadlineRule({ deadlineOffsetDays: null, deadlineMonthDay: null })).toBeNull();
    expect(hasRelativeDeadline(null)).toBe(false);
  });
});

describe('a reminder placed by rule', () => {
  it('is described as days before the date, or as the moment the task surfaces', () => {
    expect(describeReminderRule({ reminderOffsetDays: 2, reminderTracksVisibility: false })).toEqual({ daysBeforeDate: 2 });
    expect(describeReminderRule({ reminderOffsetDays: null, reminderTracksVisibility: true })).toEqual({ whenItSurfaces: true });
    expect(describeReminderRule({ reminderOffsetDays: null, reminderTracksVisibility: false })).toBeNull();
  });
});

describe('a target that follows the water goal', () => {
  const water = existing({ followWaterTarget: true, targetCount: 8, quotaPeriod: 'day', logHealthMetric: 'waterMl', logHealthAmount: 250 });

  it('refuses a count, since the app writes that each day', () => {
    expect(errorsOf({ target: { count: 10, per: 'day' } }, water)).toMatch(/follows the food log's water goal/);
    expect(patchOf({ target: { count: 10, per: 'day' } }, water).patch).not.toHaveProperty('targetCount');
  });

  it('lets the target go, and takes the flag with it', () => {
    expect(ok({ target: null }, water)).toMatchObject({ targetCount: null, followWaterTarget: false });
  });

  it('leaves an ordinary target alone', () => {
    expect(ok({ target: { count: 10, per: 'day' } }, existing({ followWaterTarget: false }))).toMatchObject({ targetCount: 10 });
    expect(ok({ target: { count: 10, per: 'day' } })).not.toHaveProperty('followWaterTarget');
  });
});

describe('repeat', () => {
  it('writes "the 15th of every month" the way the editor does', () => {
    expect(ok({ repeat: { every: 'month', monthDay: 15 } })).toMatchObject({
      recurrenceType: 'monthly', recurrenceInterval: 1, recurrenceMonthDay: 15, recurrenceWeekOrdinal: null, recurrenceDays: [],
    });
  });

  it('writes "the 2nd Tuesday" and "the last Friday"', () => {
    expect(ok({ repeat: { every: 'month', nthWeekday: { ordinal: 2, weekday: 2 } } })).toMatchObject({
      recurrenceWeekOrdinal: 2, recurrenceDays: [2], recurrenceMonthDay: null,
    });
    expect(ok({ repeat: { every: 'month', nthWeekday: { ordinal: -1, weekday: 5 } } })).toMatchObject({
      recurrenceWeekOrdinal: -1, recurrenceDays: [5],
    });
  });

  it('writes a yearly date and a weekly pattern', () => {
    expect(ok({ repeat: { every: 'year', month: 3, monthDay: 3 } })).toMatchObject({ recurrenceType: 'yearly', recurrenceMonth: 3, recurrenceMonthDay: 3 });
    expect(ok({ repeat: { every: 'week', weekdays: [3, 1, 1] } })).toMatchObject({ recurrenceType: 'weekly', recurrenceDays: [1, 3] });
  });

  it('takes a holiday rule, reads it back, and refuses one on an hourly repeat', () => {
    const written = ok({ repeat: { every: 'week', weekdays: [2], holidays: 'move' } });
    expect(written).toMatchObject({ recurrenceType: 'weekly', recurrenceHolidays: 'move' });
    expect(describeRepeat({ ...written, recurrenceInterval: 1, recurrenceDays: [2] } as Task)).toMatchObject({ every: 'week', holidays: 'move' });
    expect(ok({ repeat: { every: 'week', weekdays: [2] } })).toMatchObject({ recurrenceHolidays: null });
    expect(errorsOf({ repeat: { every: 'hours', interval: 4, holidays: 'skip' } })).toMatch(/no days to skip/);
  });

  it('counts hourly and daily repeats from completion, as the picker does, unless told otherwise', () => {
    expect(ok({ repeat: { every: 'hours', interval: 3 } })).toMatchObject({ recurrenceType: 'hours', recurrenceInterval: 3, recurrenceFromCompletion: true });
    expect(ok({ repeat: { every: 'day' } }).recurrenceFromCompletion).toBe(true);
    expect(ok({ repeat: { every: 'day', fromCompletion: false } }).recurrenceFromCompletion).toBe(false);
    expect(ok({ repeat: { every: 'week' } }).recurrenceFromCompletion).toBe(false);
    expect(errorsOf({ repeat: { every: 'hours', fromCompletion: false } })).toMatch(/hourly/);
  });

  it('refuses combinations the editor never offers', () => {
    expect(errorsOf({ repeat: { every: 'week', monthDay: 3 } })).toMatch(/monthDay/);
    expect(errorsOf({ repeat: { every: 'day', weekdays: [1] } })).toMatch(/weekdays/);
    expect(errorsOf({ repeat: { every: 'month', monthDay: 3, nthWeekday: { ordinal: 1, weekday: 1 } } })).toMatch(/give one/);
    expect(errorsOf({ repeat: { every: 'month', nthWeekday: { ordinal: 5, weekday: 1 } } })).toMatch(/ordinal/);
    expect(errorsOf({ repeat: { every: 'year', month: 13 } })).toMatch(/1 to 12/);
    expect(errorsOf({ repeat: { every: 'day', endDate: '2027-01-01', count: 3 } })).toMatch(/give one/);
    expect(errorsOf({ repeat: { every: 'day', interval: 0 } })).toMatch(/interval/);
  });

  it('collects every problem rather than stopping at the first', () => {
    expect(patchOf({ repeat: { every: 'week', monthDay: 3, month: 2 } }).errors).toHaveLength(2);
  });

  it('"never" clears the whole rule', () => {
    expect(ok({ repeat: { every: 'never' } })).toMatchObject({
      recurrenceType: 'none', recurrenceDays: [], recurrenceMonthDay: null, recurrenceWeekOrdinal: null, recurrenceCount: null,
    });
  });

  it('reads back in the shape it was written', () => {
    const written = ok({ repeat: { every: 'month', nthWeekday: { ordinal: 2, weekday: 2 }, count: 5 } });
    expect(describeRepeat({ ...existing(), ...written } as Task)).toEqual({
      every: 'month', nthWeekday: { ordinal: 2, weekday: 2 }, count: 5,
    });
    expect(describeRepeat(existing())).toBeNull();
  });
});

describe('chain', () => {
  it('builds steps and starts at the first', () => {
    const p = ok({ chain: { steps: [{ title: 'Book haircut', asks: 'date', answerSchedulesNextStep: true }, { title: 'Get haircut', estimatedMinutes: 45 }] } });
    expect(p).toMatchObject({ chainEnabled: true, chainIndex: 0, chainStepOnSchedule: false });
    expect(p.chainItems).toEqual([
      { id: expect.any(String), title: 'Book haircut', estimatedMinutes: null, deliverableKind: 'date', deliverableDatesNextStep: true },
      { id: expect.any(String), title: 'Get haircut', estimatedMinutes: 45 },
    ]);
  });

  it('writes a step note and link, keeps them when an edit leaves them out, and clears on null', () => {
    const first = ok({ chain: { steps: [{ title: 'Get cash', notes: ' Bring $60 ', link: 'youtube://' }, { title: 'Get haircut' }] } });
    expect(first.chainItems![0]).toMatchObject({ notes: 'Bring $60', linkUrl: 'youtube://' });
    expect(first.chainItems![1]).not.toHaveProperty('notes');
    const current = { chainItems: first.chainItems!, chainIndex: 0, chainEnabled: true } as never;
    const kept = ok({ chain: { steps: [{ title: 'Get cash', estimatedMinutes: 5 }, { title: 'Get haircut' }] } }, current);
    expect(kept.chainItems![0]).toMatchObject({ notes: 'Bring $60', linkUrl: 'youtube://' });
    const cleared = ok({ chain: { steps: [{ title: 'Get cash', notes: null, link: null }, { title: 'Get haircut' }] } }, current);
    expect(cleared.chainItems![0]).not.toHaveProperty('notes');
    expect(cleared.chainItems![0]).not.toHaveProperty('linkUrl');
  });

  it('gives a step its own medication, keeps it on an edit, and refuses half a dose', () => {
    const first = ok({ chain: { steps: [{ title: 'Morning pills', medication: { name: ' Sertraline ', amount: 25, unit: 'mg' } }, { title: 'Evening pills' }] } });
    expect(first.chainItems![0]).toMatchObject({ medicationName: 'Sertraline', medicationAmount: 25, medicationUnit: 'mg' });
    expect(first.chainItems![1]).not.toHaveProperty('medicationName');
    const current = { chainItems: first.chainItems, chainIndex: 0, chainEnabled: true } as never;
    const kept = ok({ chain: { steps: [{ title: 'Morning pills' }, { title: 'Evening pills' }] } }, current);
    expect(kept.chainItems![0]).toMatchObject({ medicationName: 'Sertraline', medicationAmount: 25, medicationUnit: 'mg' });
    const cleared = ok({ chain: { steps: [{ title: 'Morning pills', medication: null }, { title: 'Evening pills' }] } }, current);
    expect(cleared.chainItems![0]).not.toHaveProperty('medicationName');
    expect(errorsOf({ chain: { steps: [{ title: 'A', medication: { name: 'X', amount: 5 } }, { title: 'B' }] } })).toMatch(/amount and medication.unit go together/);
  });

  it('needs two steps, and refuses what a step cannot carry', () => {
    expect(errorsOf({ chain: { steps: [{ title: 'Only' }] } })).toMatch(/two steps/);
    expect(errorsOf({ chain: { steps: [{ title: 'A', answerSchedulesNextStep: true }, { title: 'B' }] } })).toMatch(/asks: "date"/);
    expect(errorsOf({ chain: { steps: [{ title: 'A' }, { title: 'B' }], stepsFollowSchedule: true } })).toMatch(/repeats/);
  });

  it('keeps step ids and the live step on an edit', () => {
    const current = existing({ chainEnabled: true, chainIndex: 1, chainItems: [{ id: 'a', title: 'A', estimatedMinutes: null }, { id: 'b', title: 'B', estimatedMinutes: null }] });
    const p = ok({ chain: { steps: [{ title: 'A2' }, { title: 'B2' }, { title: 'C' }] } }, current);
    expect(p.chainItems!.map(i => i.id).slice(0, 2)).toEqual(['a', 'b']);
    expect(p.chainIndex).toBe(1);
  });

  it('lets a repeating chain follow the schedule', () => {
    expect(ok({ repeat: { every: 'week' }, chain: { steps: [{ title: 'A' }, { title: 'B' }], stepsFollowSchedule: true } }).chainStepOnSchedule).toBe(true);
  });
});

describe('target', () => {
  it('"8 times a day" makes a task with no rule repeat daily', () => {
    expect(ok({ target: { count: 8, per: 'day', unit: 'glasses' } })).toMatchObject({
      targetCount: 8, quotaPeriod: 'day', recurrenceType: 'daily', targetUnit: 'glasses',
    });
  });

  it('keeps an existing repeat for a daily target', () => {
    expect(ok({ target: { count: 3, per: 'day' } }, existing({ recurrenceType: 'weekly' })).recurrenceType).toBeUndefined();
  });

  it('"3 times a week" repeats weekly and drops the per-day machinery', () => {
    expect(ok({ target: { count: 3, per: 'week' } })).toMatchObject({
      targetCount: 3, quotaPeriod: 'week', recurrenceType: 'weekly', quotaIntervalMinutes: null, allowOvershoot: false,
    });
    expect(errorsOf({ target: { count: 3, per: 'week' }, repeat: { every: 'day' } })).toMatch(/repeats weekly/);
  });

  it('sets and clears keeping a target on Today, and leaves it alone when omitted', () => {
    expect(ok({ target: { count: 3, per: 'week', alwaysVisible: true } }).quotaAlwaysVisible).toBe(true);
    expect(ok({ target: { per: 'week', alwaysVisible: false } }, existing({ targetCount: 3, quotaPeriod: 'week', recurrenceType: 'weekly', quotaAlwaysVisible: true })).quotaAlwaysVisible).toBe(false);
    expect(ok({ target: { count: 3, per: 'week' } }).quotaAlwaysVisible).toBeUndefined();
  });

  it('takes a ramp-up and starts its run of hits at zero', () => {
    expect(ok({ target: { count: 10, per: 'day', rampUp: { add: 2, every: 3, upTo: 30 } } })).toMatchObject({
      targetCount: 10, quotaRampStep: 2, quotaRampEvery: 3, quotaRampGoal: 30, quotaRampHits: 0,
    });
    expect(ok({ target: { count: 10, per: 'day', rampUp: null } })).toMatchObject({
      quotaRampStep: null, quotaRampEvery: null, quotaRampGoal: null,
    });
  });

  it('refuses a ramp-up that cannot work', () => {
    expect(errorsOf({ target: { count: 10, per: 'day', allowOvershoot: true, rampUp: { add: 1, every: 1 } } })).toMatch(/going past/);
    expect(errorsOf({ target: { count: 10, per: 'day', rampUp: { add: 1, every: 1, upTo: 10 } } })).toMatch(/above the count/);
    expect(errorsOf({ target: { count: 10, per: 'day', rampUp: { add: 0, every: 1 } } })).toMatch(/1 to 20/);
  });

  it('clears the ramp with the target', () => {
    expect(ok({ target: null })).toMatchObject({ quotaRampStep: null, quotaRampHits: 0 });
  });

  it('refuses a count outside the app\'s range', () => {
    expect(errorsOf({ target: { count: 1, per: 'day' } })).toMatch(/2 to 99/);
  });

  it('takes a cadence and reminders without a count', () => {
    expect(ok({ target: { per: 'day', everyMinutes: 20, remind: true } })).toMatchObject({
      quotaIntervalMinutes: 20, quotaReminders: true, quotaPeriod: 'day', recurrenceType: 'daily',
    });
  });

  it('sets a look-away countdown on a target with reminders, and clears it with them', () => {
    expect(ok({ target: { per: 'day', everyMinutes: 20, remind: true, countdownSeconds: 20 } })).toMatchObject({
      quotaReminders: true, quotaCountdownSeconds: 20,
    });
    expect(ok({ target: { per: 'day', everyMinutes: 20, remind: false } })).toMatchObject({ quotaCountdownSeconds: null });
    expect(ok({ target: null })).toMatchObject({ quotaCountdownSeconds: null });
    expect(ok({ target: { per: 'day', everyMinutes: 20, remind: true, countdownSeconds: null } })).toMatchObject({ quotaCountdownSeconds: null });
  });

  it('refuses a countdown that cannot work', () => {
    expect(errorsOf({ target: { per: 'day', everyMinutes: 20, remind: true, countdownSeconds: 2 } })).toMatch(/5 to 300/);
    expect(errorsOf({ target: { per: 'day', everyMinutes: 20, remind: true, countdownSeconds: 900 } })).toMatch(/5 to 300/);
    expect(errorsOf({ target: { per: 'day', everyMinutes: 20, countdownSeconds: 20 } })).toMatch(/needs target.remind/);
    expect(errorsOf({ target: { per: 'week', count: 3, countdownSeconds: 20 } })).toMatch(/per day/);
  });

  it('keeps the limits in step with the app\'s own', () => {
    // Copied rather than imported, like supplyCount; this is what holds them together.
    expect([MIN_QUOTA_INTERVAL_MINUTES, MAX_QUOTA_INTERVAL_MINUTES]).toEqual([...LIMITS.quotaInterval]);
  });

  it('refuses a cadence that cannot work', () => {
    expect(errorsOf({ target: { per: 'day', everyMinutes: 2 } })).toMatch(/5 to 240/);
    expect(errorsOf({ target: { per: 'day', everyMinutes: 300 } })).toMatch(/5 to 240/);
    expect(errorsOf({ target: { per: 'week', count: 3, everyMinutes: 20 } })).toMatch(/per day/);
    expect(errorsOf({ target: { per: 'day', everyMinutes: 20, allowOvershoot: true } })).toMatch(/going past/);
    expect(errorsOf({ target: { per: 'day', everyMinutes: 20, rampUp: { add: 1, every: 1 } } })).toMatch(/ramp/);
    expect(errorsOf({ target: { per: 'week', count: 3, remind: true } })).toMatch(/per day/);
  });

  it('limits reminders to named places and hands the names on', () => {
    const r = patchOf({ target: { per: 'day', everyMinutes: 20, remind: true, onlyAtPlaces: [' Office ', 'Home'] } });
    expect(r.errors).toEqual([]);
    expect(r.placeNames).toEqual(['Office', 'Home']);
    expect(patchOf({ target: { per: 'day', everyMinutes: 20, remind: true, onlyAtPlaces: [] } }).placeNames).toEqual([]);
  });

  it('refuses places without reminders, or on a weekly target', () => {
    expect(errorsOf({ target: { per: 'day', everyMinutes: 20, onlyAtPlaces: ['Office'] } })).toMatch(/needs target.remind/);
    expect(errorsOf({ target: { per: 'week', count: 3, onlyAtPlaces: ['Office'] } })).toMatch(/per day/);
  });

  it('clears the places with the reminders and the target', () => {
    expect(ok({ target: { per: 'day', count: 8, remind: false } })).toMatchObject({ quotaReminders: false, quotaPlaceIds: [] });
    expect(ok({ target: null })).toMatchObject({ quotaPlaceIds: [] });
  });

  it('needs a count when there is no cadence', () => {
    expect(errorsOf({ target: { per: 'day' } })).toMatch(/count is required/);
  });

  it('a count typed over a cadence replaces it, and null clears it', () => {
    const onCadence = existing({ targetCount: 27, quotaIntervalMinutes: 20 } as Partial<Task>);
    expect(ok({ target: { per: 'day', count: 8 } }, onCadence)).toMatchObject({ targetCount: 8, quotaIntervalMinutes: null });
    expect(ok({ target: { per: 'day', count: 8, everyMinutes: null } }, onCadence)).toMatchObject({ quotaIntervalMinutes: null });
  });
});

describe('a countdown for each unit of a target', () => {
  it('writes the per-unit countdown on a weekly target', () => {
    expect(ok({ target: { count: 5, per: 'week', timePerUnit: 30 } })).toMatchObject({ targetCount: 5, quotaPeriod: 'week', timedMinutes: 30 });
  });

  it('changes only the countdown on an existing target, and clears it with null', () => {
    const current = existing({ targetCount: 5, quotaPeriod: 'week', timedMinutes: 30 });
    expect(ok({ target: { per: 'week', timePerUnit: 45 } }, current)).toMatchObject({ timedMinutes: 45 });
    expect(ok({ target: { per: 'week', timePerUnit: null } }, current)).toMatchObject({ timedMinutes: null });
  });

  it('leaves the countdown alone when not named', () => {
    const current = existing({ targetCount: 5, quotaPeriod: 'week', timedMinutes: 30 });
    expect('timedMinutes' in ok({ target: { count: 6, per: 'week' } }, current)).toBe(false);
  });

  it('refuses a countdown out of range, or given twice', () => {
    expect(errorsOf({ target: { count: 5, per: 'week', timePerUnit: 0 } })).toMatch(/1 to 180/);
    expect(errorsOf({ target: { count: 5, per: 'week', timePerUnit: 200 } })).toMatch(/1 to 180/);
    expect(errorsOf({ target: { count: 5, per: 'week', timePerUnit: 30 }, timed: { minutes: 30 } })).toMatch(/not both/);
  });

  it('drops the countdown with the target', () => {
    const current = existing({ targetCount: 5, quotaPeriod: 'week', timedMinutes: 30 });
    expect(ok({ target: null }, current)).toMatchObject({ targetCount: null, timedMinutes: null });
  });
});

describe('habit, window, follow-up, blockers', () => {
  it('makes a plain task an "avoid" habit, and refuses one on a chain or a target', () => {
    expect(ok({ habit: 'avoid' })).toMatchObject({ polarity: 'negative', showStreak: true });
    expect(errorsOf({ habit: 'avoid', target: { count: 3, per: 'day' } })).toMatch(/plain task/);
  });

  it('takes a 24-hour window and refuses anything else', () => {
    expect(ok({ window: { start: '08:00', end: '13:30' } })).toMatchObject({ windowStart: '08:00', windowEnd: '13:30' });
    expect(errorsOf({ window: { start: '8am' } })).toMatch(/HH:MM/);
    expect(ok({ window: null })).toMatchObject({ windowStart: null, windowEnd: null, windowStartSun: null, windowEndSun: null });
  });

  it('takes a bound that follows the sun, with the clock time it resolves to beside it', () => {
    const asked: [string, string | null][] = [];
    const sunDeps = {
      ...deps,
      sunClockFor: (anchor: string, dueDate: string | null) => {
        asked.push([anchor, dueDate]);
        return anchor === 'sunset-30' ? '18:12' : '06:41';
      },
    };
    const { patch, errors } = taskFieldsPatch(
      { dueDate: '2026-10-12T12:00:00', window: { start: 'sunrise+0', end: 'sunset-30' } }, null, sunDeps,
    );
    expect(errors).toEqual([]);
    expect(patch).toMatchObject({
      windowStart: '06:41', windowStartSun: 'sunrise',
      windowEnd: '18:12', windowEndSun: 'sunset-30',
    });
    // Resolved on the task's own day, the one being written alongside it.
    expect(asked.every(([, due]) => due === patch.dueDate)).toBe(true);
  });

  it('clears a bound\'s anchor when it is given a clock time instead', () => {
    expect(ok({ window: { start: '08:00' } })).toMatchObject({ windowStart: '08:00', windowStartSun: null });
  });

  it('refuses an anchor it cannot resolve, and one it cannot read', () => {
    // No sunClockFor at all, and one that answers null (no location saved).
    expect(errorsOf({ window: { end: 'sunset' } })).toMatch(/no location is saved/);
    const noPlace = { ...deps, sunClockFor: () => null };
    expect(taskFieldsPatch({ window: { end: 'sunset' } }, null, noPlace).errors.join(' ')).toMatch(/Settings, Day & time/);
    expect(errorsOf({ window: { end: 'dusk' } })).toMatch(/sunrise.*sunset/);
    expect(errorsOf({ window: { end: 'sunset-500' } })).toMatch(/up to 180/);
  });

  it('sets a follow-up only on a repeating task', () => {
    const p = ok({ repeat: { every: 'week' }, followUp: { everyN: 4, title: 'Replace shoes', notes: 'Size 10' } });
    expect(p).toMatchObject({ followUpTaskEveryN: 4, followUpTaskTitle: 'Replace shoes', followUpTaskOneAtATime: false });
    expect(p.followUpTaskDraft!.notes).toBe('Size 10');
    expect(errorsOf({ followUp: { everyN: 4, title: 'X' } })).toMatch(/repeating/);
  });

  it('keeps the draft already set up on the phone when only the count or title changes', () => {
    const draft = { ...deps.emptyFollowUpDraft(), notes: 'Size 10', category: 'Errands', tags: ['shoes'], priority: 2 as FollowUpTaskDraft['priority'] };
    const current = existing({ recurrenceType: 'weekly', followUpTaskEveryN: 4, followUpTaskTitle: 'Replace shoes', followUpTaskDraft: draft });
    const p = ok({ followUp: { everyN: 5, title: 'Replace the shoes' } }, current);
    expect(p.followUpTaskDraft).toEqual(draft);
    // A note given in the call still replaces just the note.
    expect(ok({ followUp: { everyN: 5, title: 'Replace the shoes', notes: 'Size 11' } }, current).followUpTaskDraft)
      .toEqual({ ...draft, notes: 'Size 11' });
    expect(errorsOf({ repeat: { every: 'week' }, followUp: { everyN: 1, title: 'X' } })).toMatch(/2 to 99/);
  });

  it('sets a follow-up for the end of a repeat, and only on a repeat that ends', () => {
    const p = ok({ repeat: { every: 'week', count: 6 }, followUp: { atEnd: true, title: 'Sign up again' } });
    expect(p).toMatchObject({ followUpTaskEveryN: null, followUpTaskAtEnd: true, followUpTaskTitle: 'Sign up again', followUpTaskOneAtATime: false });
    expect(errorsOf({ repeat: { every: 'week' }, followUp: { atEnd: true, title: 'X' } })).toMatch(/repeat that ends/);
    expect(errorsOf({ repeat: { every: 'week', count: 6 }, followUp: { atEnd: true, everyN: 3, title: 'X' } })).toMatch(/give one/);
    expect(errorsOf({ repeat: { every: 'week', count: 6 }, followUp: { title: 'X' } })).toMatch(/atEnd/);
  });

  it('hands blockers back for the replica to check, and refuses a task waiting on itself', () => {
    expect(patchOf({ waitsOn: ['a', 'a', 'b'] }).waitsOn).toEqual(['a', 'b']);
    expect(errorsOf({ waitsOn: ['t1'] }, existing())).toMatch(/itself/);
  });
});

describe('plain fields', () => {
  it('leaves out what was not named, so an update only touches what it says', () => {
    expect(ok({ notes: 'n' })).toEqual({ notes: 'n' });
  });

  it('accepts night as a time of day, and refuses a bad date', () => {
    expect(ok({ timeSegments: ['night'] }).timeSegments).toEqual(['night']);
    expect(errorsOf({ dueDate: 'next tuesday' })).toMatch(/ISO/);
  });
});

describe('timed', () => {
  it('sets the countdown and derives the estimate and effort the editor would', () => {
    expect(ok({ timed: { minutes: 25 } })).toMatchObject({ timedMinutes: 25, estimatedMinutes: 25 });
  });

  it('leaves an estimate or effort the caller named alone', () => {
    const p = ok({ timed: { minutes: 25 }, estimatedMinutes: 30, effort: 2 });
    expect(p.estimatedMinutes).toBe(30);
    expect(p.effort).toBe(2);
  });

  it('refuses a length outside 1 to 1440, and a subtask', () => {
    expect(errorsOf({ timed: { minutes: 0 } })).toMatch(/1 to 1440/);
    expect(errorsOf({ timed: { minutes: 5000 } })).toMatch(/1 to 1440/);
    expect(taskFieldsPatch({ timed: { minutes: 10 } }, null, deps, { isSubtask: true }).errors.join(' ')).toMatch(/share of its parent/);
  });

  it('takes seconds as a fraction of a minute', () => {
    expect(ok({ timed: { seconds: 45 } })).toMatchObject({ timedMinutes: 0.75, estimatedMinutes: 0.75 });
    expect(ok({ timed: { seconds: 90 } }).timedMinutes).toBe(1.5);
  });

  it('refuses seconds and minutes together, or neither, or a fraction of a second', () => {
    expect(errorsOf({ timed: { minutes: 1, seconds: 30 } })).toMatch(/not both/);
    expect(errorsOf({ timed: {} })).toMatch(/seconds/);
    expect(errorsOf({ timed: { seconds: 0 } })).toMatch(/seconds/);
    expect(errorsOf({ timed: { seconds: 1.5 } })).toMatch(/seconds/);
  });

  it('null removes it', () => {
    expect(ok({ timed: null }, existing({ timedMinutes: 15 } as Partial<Task>)).timedMinutes).toBeNull();
  });
});

describe('rotation counts', () => {
  it('sums per-member counts into the target', () => {
    const patch = ok({ rotation: { members: [{ title: 'Run', timesPerWeek: 3 }, 'Peloton ride'] } });
    expect(patch.targetCount).toBe(4);
    expect(patch.rotationItems!.map(i => i.perWeek)).toEqual([3, undefined]);
  });

  it('keeps a stored count when a bare name is re-sent, and replaces it when one is stated', () => {
    const cur = existing({ rotationEnabled: true, rotationItems: [{ id: 'run', title: 'Run', linkUrl: null, perWeek: 3 }, { id: 'b', title: 'Bike', linkUrl: null }] } as Partial<Task>);
    expect(ok({ rotation: { members: ['run', 'Bike'] } }, cur).targetCount).toBe(4);
    expect(ok({ rotation: { members: [{ title: 'Run', timesPerWeek: 2 }, 'Bike'] } }, cur).targetCount).toBe(3);
    expect(ok({ rotation: { members: [{ title: 'Run', timesPerWeek: 1 }, 'Bike'] } }, cur).targetCount).toBe(2);
  });

  it('refuses a count outside 1 to 7', () => {
    expect(errorsOf({ rotation: { members: [{ title: 'A', timesPerWeek: 0 }, 'B'] } })).toMatch(/1 to 7/);
    expect(errorsOf({ rotation: { members: [{ title: 'A', timesPerWeek: 8 }, 'B'] } })).toMatch(/1 to 7/);
  });
});

describe('rotation', () => {
  it('makes a weekly target the size of the set', () => {
    expect(ok({ rotation: { members: ['Spanish', 'French', 'Hindi'] } })).toMatchObject({
      rotationEnabled: true, targetCount: 3, quotaPeriod: 'week', recurrenceType: 'weekly',
    });
  });

  it('keeps a repeat the task already has', () => {
    expect(ok({ rotation: { members: ['A', 'B'] } }, existing({ recurrenceType: 'daily' })).recurrenceType).toBeUndefined();
  });

  it('keeps a member\'s id when its title is sent again, so its history stays', () => {
    const cur = existing({ rotationEnabled: true, rotationItems: [{ id: 'keep', title: 'Spanish', linkUrl: null }, { id: 'drop', title: 'Old', linkUrl: null }] } as Partial<Task>);
    const items = ok({ rotation: { members: ['spanish', 'Hindi'] } }, cur).rotationItems!;
    expect(items.map(i => i.id)).toEqual(['keep', expect.stringMatching(/^id/)]);
    expect(items[0].title).toBe('spanish');
  });

  it('refuses one member, a blank, a duplicate and a subtask', () => {
    expect(errorsOf({ rotation: { members: ['A'] } })).toMatch(/at least 2/);
    expect(errorsOf({ rotation: { members: ['A', ' '] } })).toMatch(/blank/);
    expect(errorsOf({ rotation: { members: ['A', 'a'] } })).toMatch(/different/);
    expect(taskFieldsPatch({ rotation: { members: ['A', 'B'] } }, null, deps, { isSubtask: true }).errors.join(' ')).toMatch(/subtask/);
  });

  it('null removes it and the target that was derived from it', () => {
    const cur = existing({ rotationEnabled: true, rotationItems: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], targetCount: 2 } as Partial<Task>);
    expect(ok({ rotation: null }, cur)).toMatchObject({ rotationEnabled: false, rotationItems: [], targetCount: null, quotaPeriod: 'day' });
  });

  it('describes which members this week has covered', () => {
    const t = existing({
      rotationEnabled: true,
      rotationItems: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }],
      rotationLastDone: { a: '2026-10-01T09:00:00.000Z' },
      targetCount: 2,
      progressCount: 1,
    } as Partial<Task>);
    expect(describeRotation(t, new Set(['a']))).toEqual({
      target: { count: 2, done: 1 },
      members: [{ title: 'A', doneThisWeek: true, lastDone: '2026-10-01T09:00:00.000Z' }, { title: 'B', doneThisWeek: false }],
    });
    expect(describeRotation(existing(), new Set())).toBeNull();
  });
});

describe('kinds are exclusive', () => {
  it('refuses a second kind and names the one to clear', () => {
    expect(errorsOf({ timed: { minutes: 10 } }, existing({ chainEnabled: true, chainItems: [{ id: 'a', title: 'A', estimatedMinutes: null }, { id: 'b', title: 'B', estimatedMinutes: null }] }))).toMatch(/chain and timed.*chain: null/);
    expect(errorsOf({ timed: { minutes: 10 }, healthTarget: { metric: 'steps' } })).toMatch(/timed and healthTarget/);
    expect(errorsOf({ rotation: { members: ['A', 'B'] }, target: { count: 3, per: 'day' } })).toMatch(/target and rotation/);
  });

  it('lets a kind replace another when the old one is cleared in the same call', () => {
    const cur = existing({ targetCount: 4 });
    expect(ok({ timed: { minutes: 10 }, target: null }, cur).timedMinutes).toBe(10);
  });

  it('an existing rotation is not also read as a plain target', () => {
    const cur = existing({ rotationEnabled: true, rotationItems: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], targetCount: 2 } as Partial<Task>);
    expect(ok({ rotation: { members: ['A', 'B', 'C'] } }, cur).targetCount).toBe(3);
  });
});

describe('health target', () => {
  it('sets the metric with the editor\'s starting value when no target is given', () => {
    expect(ok({ healthTarget: { metric: 'steps' } })).toMatchObject({ healthMetric: 'steps', healthTarget: 8000, healthFollowGoal: false });
  });

  it('keeps follow-goal only for a ring metric', () => {
    expect(ok({ healthTarget: { metric: 'standHours', followGoal: true } }).healthFollowGoal).toBe(true);
    expect(errorsOf({ healthTarget: { metric: 'steps', followGoal: true } })).toMatch(/followGoal only applies/);
  });

  it('refuses a target outside the metric\'s own range', () => {
    expect(errorsOf({ healthTarget: { metric: 'sleepHours', target: 20 } })).toMatch(/4 to 12/);
    expect(errorsOf({ healthTarget: { metric: 'steps', target: 100 } })).toMatch(/500 to 50000/);
  });

  it('null removes it', () => {
    expect(ok({ healthTarget: null })).toMatchObject({ healthMetric: null, healthTarget: null, healthFollowGoal: false });
  });

  it('describes a configured target, and nothing otherwise', () => {
    expect(describeHealthTarget(existing({ healthMetric: 'steps', healthTarget: 9000, healthFollowGoal: false } as Partial<Task>))).toEqual({ metric: 'steps', target: 9000 });
    expect(describeHealthTarget(existing({ healthMetric: 'steps', healthTarget: 0 } as Partial<Task>))).toBeNull();
    expect(describeHealthTarget(existing())).toBeNull();
  });

  it('every metric default is inside its own range', () => {
    for (const [metric, r] of Object.entries(HEALTH_TARGET_RANGES)) {
      expect(ok({ healthTarget: { metric: metric as keyof typeof HEALTH_TARGET_RANGES } }).healthTarget).toBe(r.default);
    }
  });
});

describe('supply', () => {
  const repeating = existing({ recurrenceType: 'daily' });

  it('sets the stock on a repeating task', () => {
    expect(ok({ supply: { count: 12, unit: 'filters', reorderAt: 2, leadDays: 3, refillCount: 6 } }, repeating)).toMatchObject({
      supplyCount: 12, supplyUnit: 'filters', supplyReorderAt: 2, supplyLeadDays: 3, supplyRefillCount: 6,
    });
  });

  it('accepts a repeat given in the same call', () => {
    expect(ok({ repeat: { every: 'week' }, supply: { count: 3 } }).supplyCount).toBe(3);
  });

  it('needs a repeat, and refuses a subtask', () => {
    expect(errorsOf({ supply: { count: 3 } })).toMatch(/needs a repeat/);
    expect(taskFieldsPatch({ supply: { count: 3 } }, repeating, deps, { isSubtask: true }).errors.join(' ')).toMatch(/subtask/);
  });

  it('allows 0 as a real count but keeps the reorder point at 1 or more', () => {
    expect(ok({ supply: { count: 0 } }, repeating).supplyCount).toBe(0);
    expect(errorsOf({ supply: { count: 3, reorderAt: 0 } }, repeating)).toMatch(/1 to 999/);
    expect(errorsOf({ supply: { count: 1000 } }, repeating)).toMatch(/0 to 999/);
  });

  it('null clears the whole stock', () => {
    expect(ok({ supply: null }, repeating)).toMatchObject({ supplyCount: null, supplyUnit: null, supplyReorderAt: 1, supplyDeclinedAtCount: null });
  });

  it('describes a stock, and nothing for a task that has none', () => {
    expect(describeSupplyFields(existing({ supplyCount: 0, supplyReorderAt: 1, supplyUnit: 'filters' } as Partial<Task>))).toEqual({ count: 0, unit: 'filters', reorderAt: 1 });
    expect(describeSupplyFields(existing({ supplyCount: null } as Partial<Task>))).toBeNull();
  });

});

describe('alarmLink', () => {
  it('links a task to tomorrow\'s alarm, checking itself off by default', () => {
    expect(ok({ alarmLink: 'next' })).toMatchObject({ alarmLink: 'next', alarmLinkLeavesOpen: false });
  });

  it('can leave the task open once the alarm is set', () => {
    expect(ok({ alarmLink: 'next', alarmLinkLeavesOpen: true })).toMatchObject({ alarmLink: 'next', alarmLinkLeavesOpen: true });
  });

  it('keeps an existing "stays open" choice when only the link is re-sent', () => {
    expect(ok({ alarmLink: 'next' }, existing({ alarmLink: 'next', alarmLinkLeavesOpen: true }))).toMatchObject({ alarmLinkLeavesOpen: true });
  });

  it('changes "stays open" on a task that is already linked', () => {
    expect(ok({ alarmLinkLeavesOpen: true }, existing({ alarmLink: 'next' }))).toMatchObject({ alarmLinkLeavesOpen: true });
  });

  it('never sets "stays open" on a task with no link', () => {
    expect(ok({ alarmLinkLeavesOpen: true }, existing())).toMatchObject({ alarmLinkLeavesOpen: false });
  });

  it('removes the link and its "stays open" flag with null', () => {
    const patch = ok({ alarmLink: null }, existing({ alarmLink: 'next', alarmLinkLeavesOpen: true }));
    expect(patch).toMatchObject({ alarmLink: null, alarmLinkLeavesOpen: false });
  });

  it('refuses a particular alarm, since alarms live only on the phone', () => {
    expect(errorsOf({ alarmLink: 'some-alarm-id' as 'next' })).toMatch(/can't be named here/);
  });

  it('refuses a checklist item', () => {
    expect(errorsOf({ alarmLink: 'next' }, existing({ parentId: 'p1' }))).toMatch(/checklist item/);
  });
});

describe('weatherWait', () => {
  it('records the want on a plain one-off', () => {
    expect(ok({ weatherWait: 'sunny' })).toMatchObject({ weatherWait: 'sunny' });
    expect(ok({ weatherWait: 'rainy' }, existing())).toMatchObject({ weatherWait: 'rainy' });
  });

  it('refuses anything that already schedules itself', () => {
    expect(errorsOf({ weatherWait: 'sunny' }, existing({ recurrenceType: 'daily' }))).toMatch(/plain one-off/);
    expect(errorsOf({ weatherWait: 'sunny' }, existing({ chainEnabled: true }))).toMatch(/plain one-off/);
    expect(errorsOf({ weatherWait: 'sunny' }, existing({ seriesId: 's1' }))).toMatch(/plain one-off/);
    expect(errorsOf({ weatherWait: 'sunny' }, existing({ parentId: 'p1' }))).toMatch(/plain one-off/);
  });

  it('judges the task as it will be, not as it is', () => {
    expect(errorsOf({ weatherWait: 'sunny', repeat: { every: 'day' } })).toMatch(/plain one-off/);
    expect(ok({ weatherWait: 'sunny', repeat: { every: 'never' } }, existing({ recurrenceType: 'daily' }))).toMatchObject({ weatherWait: 'sunny' });
  });

  it('refuses a condition that is not one of the five', () => {
    expect(errorsOf({ weatherWait: 'foggy' as never })).toMatch(/weatherWait must be one of/);
  });

  it('lets a task go when the wait is cleared, unless the caller names a defer', () => {
    expect(ok({ weatherWait: null }, existing({ weatherWait: 'sunny' }))).toMatchObject({ weatherWait: null, deferUntil: null });
    expect(ok({ weatherWait: null, deferUntil: '2026-10-09' }, existing({ weatherWait: 'sunny' })).deferUntil).not.toBeNull();
    expect(ok({ weatherWait: null }, existing())).toEqual({ weatherWait: null });
  });
});
