import { buildCompletion, completionRefusal, type CompletionContext } from '../utils/taskCompletion';
import type { Task } from '../types';
import { dayKeyOf } from '../utils/dateUtils';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

// Same stubs bulkCompletion.test.ts uses: the completion core reaches
// visibilityUtils, which reaches the settings and category stores and, through
// them, expo-sqlite.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({
      dayResetTime: '00:00',
      morningStart: '06:00',
      afternoonStart: '12:00',
      eveningStart: '18:00',
      nightStart: '21:00',
      activeHoursStart: '08:00',
      activeHoursEnd: '22:00',
      vacationMode: false,
      newTaskDefaults: {},
    }),
  },
}));

jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: {
    getState: jest.fn(() => ({
      categories: [],
      getCategoryByName: jest.fn().mockReturnValue(null),
    })),
  },
}));

jest.mock('../store/useProjectStore', () => ({
  useProjectStore: {
    getState: jest.fn(() => ({
      getProjectById: jest.fn().mockReturnValue(null),
    })),
  },
}));

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 't1', title: 'Task', notes: '', completed: false, completedAt: null, missedAt: null,
  autoScheduledAt: null,
  createdAt: new Date().toISOString(), seenAt: null, dueDate: null, deadline: null,
  deadlineOffsetDays: null, deadlineMonthDay: null, deferUntil: null,
  timeSegments: [], windowStart: null, windowEnd: null, personIds: [],
  recurrenceType: 'none', recurrenceInterval: 1, recurrenceDays: [],
  recurrenceMonthDay: null, recurrenceMonth: null, recurrenceWeekOrdinal: null, recurrenceAnchorDay: null, recurrenceAnchorDate: null, recurrenceEndDate: null,
  recurrenceCount: null, recurrenceFromCompletion: false,
  targetCount: null, progressCount: 0, targetUnit: null, allowOvershoot: false,
  supplyCount: null, supplyUnit: null, supplyRefillCount: null, supplyReorderAt: 1,
  supplyLeadDays: null, supplyDeclinedAtCount: null, supplyGroceryItemId: null,
  tags: [], category: null, sortOrder: 0, pinned: false, pinnedOrder: 0, priority: 0, effort: 0,
  estimatedMinutes: null, reminderTime: null, reminderKind: 'notification', reminderOffsetDays: null, reminderTracksVisibility: false, reminderTimeAnchor: 'wallClock', reminderUtcOffsetMinutes: null, linkUrl: null,
  phoneNumber: null, emailAddress: null, location: null, blockedById: null, waitingOnPersonId: null, waitingOnPersonSince: null, waitingFollowUpDeclinedAt: null,
  deliverableKind: null, deliverableValue: null, generatedKind: null, generatedSourceId: null,
  deadlineOnCalendar: false, calendarEventId: null,
  logCompletionToCalendar: false, completionCalendarEventId: null, timeBlockEventId: null,
  pendingImport: null, backfillDismissedFields: [],
  streakCount: 0, streakDate: null, previousStreakCount: 0, previousStreakDate: null, priorBestStreak: 0,
  polarity: 'positive',
  slipCount: 0,
  slipDate: null,
  penaltyMinutes: null,
  penaltyCutoffTime: null,
  penaltyFiredAt: null,
  penaltyCreditedAt: null,
  gatesApps: false,
  showStreak: false, streakRequiresWindow: false, streakCountsUnits: false, coinsPerTap: false,
  parentId: null, groupId: null, projectId: null,
  chainEnabled: false, chainIndex: 0, chainItems: [], chainStepOnSchedule: false, vacationPause: false, excludeFromSuggestions: false,
  followUpTaskEveryN: null, followUpTaskTitle: null, followUpTaskDraft: null,
  followUpTaskOneAtATime: false, followUpTaskAtEnd: false, followUpTaskTally: 0, previousFollowUpTaskTally: 0,
  followUpTaskSourceTitle: null,
  followUpTaskSourceId: null,
  archived: false, archivedAt: null, timerStartedAt: null, actualMinutes: null,
  timedMinutes: null, timerElapsedSeconds: 0,
  healthMetric: null,
  healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null, estimateBeforeTiming: null,
  previousOccurrenceId: null,
  seriesId: null, seriesMonthDays: [], seriesRepeatMonths: 1, seriesDefaults: null,
  postponeCount: 0, postponeMuted: false, driftingSince: null,
  quotaIntervalMinutes: null, quotaReminders: false, quotaCountdownSeconds: null, quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false,
  quotaPeriod: 'day',
  rotationEnabled: false,
  rotationItems: [],
  rotationLog: [],
  rotationPeriodStart: null,
  rotationLastDone: {},
  rotationPlan: null,
  ...overrides,
});

const context = (over: Partial<CompletionContext> = {}): CompletionContext => ({
  dayResetTime: '00:00',
  vacationMode: false,
  now: new Date(localIso('2026-03-10T09:00')),
  allTasks: [],
  subtasks: [],
  ...over,
});

/** The rows, with the refusal already ruled out — every case below expects one. */
function build(task: Task, options?: Parameters<typeof buildCompletion>[1], ctx?: Partial<CompletionContext>) {
  const built = buildCompletion(task, options, context({ allTasks: [task], ...ctx }));
  if (!built) throw new Error('expected a completion');
  return built;
}

describe('completionRefusal', () => {
  it('lets an ordinary task through', () => {
    expect(completionRefusal(makeTask())).toBeNull();
  });

  it('refuses one that is already completed', () => {
    expect(completionRefusal(makeTask({ completed: true }))).toMatch(/already completed/);
  });

  // There is no tap that finishes "don't smoke" — see Task.polarity.
  it('refuses a negative habit and points at the slip instead', () => {
    expect(completionRefusal(makeTask({ polarity: 'negative' }))).toMatch(/slip/);
  });

  it('refuses a task a saved entry answers, except for the save itself and a missed mark', () => {
    const task = makeTask({ generatedKind: 'moodLog' });
    expect(completionRefusal(task)).toMatch(/saving the entry/);
    expect(completionRefusal(task, { recorded: true })).toBeNull();
    expect(completionRefusal(task, { missed: true })).toBeNull();
  });

  it('refuses a pushup task except from the counter, a missed mark or someone else', () => {
    const task = makeTask({ mission: { kind: 'pushups', count: 20 } });
    expect(completionRefusal(task)).toMatch(/20 pushups/);
    expect(completionRefusal(task, { missionDone: true })).toBeNull();
    expect(completionRefusal(task, { missed: true })).toBeNull();
    expect(completionRefusal(task, { byOther: true })).toBeNull();
    expect(buildCompletion(task, undefined, context())).toBeNull();
  });

  it('refuses a recurring task that is not due yet', () => {
    const later = new Date();
    later.setDate(later.getDate() + 5);
    const task = makeTask({ recurrenceType: 'weekly', dueDate: later.toISOString() });
    expect(completionRefusal(task)).toMatch(/not due yet/);
  });

  it('gives an hours-specific reason for a dose that is not ready yet', () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const task = makeTask({
      recurrenceType: 'hours', recurrenceInterval: 8, recurrenceFromCompletion: true, deferUntil: future,
    });
    expect(completionRefusal(task)).toMatch(/unlocks 8 hours/);
  });

  it('lets a caller confirm past an hours dose\'s own lock with logEarly', () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const task = makeTask({
      recurrenceType: 'hours', recurrenceInterval: 8, recurrenceFromCompletion: true, deferUntil: future,
    });
    expect(completionRefusal(task, { logEarly: true })).toBeNull();
  });

  // logEarly is an escape hatch for the one type with no calendar grid to
  // knock off schedule (see CompletionOptions.logEarly) — it must not also
  // open the door for a fixed-day recurrence, whose next occurrence really
  // would land off today instead of its own day.
  it('refuses a calendar-grid recurrence early even with logEarly set', () => {
    const later = new Date();
    later.setDate(later.getDate() + 5);
    const task = makeTask({ recurrenceType: 'weekly', dueDate: later.toISOString() });
    expect(completionRefusal(task, { logEarly: true })).toMatch(/not due yet/);
  });

  // The store returns early on all three; buildCompletion has to agree, or a
  // caller that skipped the check could complete something the app refuses.
  it('is the same answer buildCompletion gives', () => {
    for (const task of [
      makeTask({ completed: true }),
      makeTask({ polarity: 'negative' }),
    ]) {
      expect(completionRefusal(task)).not.toBeNull();
      expect(buildCompletion(task, {}, context())).toBeNull();
    }
  });
});

describe('buildCompletion', () => {
  it('marks the row completed and stamps the time', () => {
    const { completed } = build(makeTask());
    expect(completed.completed).toBe(true);
    expect(completed.completedAt).toBe(localIso('2026-03-10T09:00'));
    expect(completed.missedAt).toBeNull();
  });

  // The morning check-in's case: "yes, I did this last night".
  it('backdates only the completed row, never the successor', () => {
    const task = makeTask({ recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00') });
    const { completed, nextTask } = build(task, { completedAt: localIso('2026-03-09T22:00') });

    expect(completed.completedAt).toBe(localIso('2026-03-09T22:00'));
    // createdAt stays keyed to the real moment the work was recorded.
    expect(nextTask!.createdAt).toBe(localIso('2026-03-10T09:00'));
  });

  // Measured from the moment the answer was given, "done Monday" answered on
  // Tuesday put the next one on Wednesday.
  it('measures a repeat-after-completion successor from the backdated completion', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 2, 10, 8, 0, 0));
    try {
      const task = makeTask({
        recurrenceType: 'daily',
        recurrenceFromCompletion: true,
        dueDate: new Date(2026, 2, 9, 12, 0, 0).toISOString(),
      });
      const { nextTask } = build(task, { completedAt: new Date(2026, 2, 9, 22, 0, 0).toISOString() }, { now: new Date() });
      expect(new Date(nextTask!.dueDate!).toDateString()).toBe('Tue Mar 10 2026');
    } finally {
      jest.useRealTimers();
    }
  });

  it('records a miss as a completion that is also a miss', () => {
    const { completed } = build(makeTask(), { missed: true });
    expect(completed.completed).toBe(true);
    expect(completed.missedAt).toBe(localIso('2026-03-10T09:00'));
  });

  describe('the day a miss is stamped on', () => {
    const stampOf = (over: Partial<Task>, ctx?: Partial<CompletionContext>) => {
      const { completed } = build(makeTask(over), { missed: true }, ctx);
      expect(completed.missedAt).toBe(completed.completedAt);
      return completed.missedAt;
    };
    const yesterday = localIso('2026-03-09T12:00');
    const now = localIso('2026-03-10T09:00');

    it('is the occurrence\'s own once that day is over', () => {
      expect(stampOf({ recurrenceType: 'daily', dueDate: yesterday })).toBe(yesterday);
    });

    it('is now for one still on its day', () => {
      expect(stampOf({ recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00') })).toBe(now);
    });

    it('is the day it was pushed to, not the one it was pushed from', () => {
      expect(stampOf({ recurrenceType: 'weekly', dueDate: localIso('2026-03-05T12:00'), deferUntil: yesterday })).toBe(yesterday);
    });

    it('is now before the day turns over, when yesterday is still going', () => {
      const lateNight = new Date(localIso('2026-03-10T01:30'));
      expect(stampOf({ recurrenceType: 'daily', dueDate: yesterday }, { dayResetTime: '04:00', now: lateNight }))
        .toBe(lateNight.toISOString());
    });

    it('covers a meal-plan task, which has a day but no repeat', () => {
      expect(stampOf({ generatedKind: 'mealSlot', generatedSourceId: '2026-03-09#dinner', dueDate: yesterday })).toBe(yesterday);
    });

    it('is now for a one-off, a target, an hours repeat and a task with no date', () => {
      expect(stampOf({ dueDate: yesterday })).toBe(now);
      expect(stampOf({ recurrenceType: 'daily', dueDate: yesterday, targetCount: 3 })).toBe(now);
      expect(stampOf({ recurrenceType: 'hours', recurrenceInterval: 4, deferUntil: yesterday })).toBe(now);
      expect(stampOf({ recurrenceType: 'daily' })).toBe(now);
    });
  });

  it('gives a rotation successor the set\'s total, not a stale count pending in seriesDefaults', () => {
    const items = [
      { id: 'a', title: 'Cardio', perWeek: 3 },
      { id: 'b', title: 'Weight lifting', perWeek: 3 },
      { id: 'c', title: 'Rest day', perWeek: 1 },
    ];
    const task = makeTask({
      recurrenceType: 'daily',
      dueDate: localIso('2026-03-10T12:00'),
      quotaPeriod: 'week',
      rotationEnabled: true,
      rotationItems: items,
      targetCount: 7,
      seriesDefaults: { targetCount: 6 },
    });
    const { nextTask } = build(task, { missed: true });
    expect(nextTask!.targetCount).toBe(7);
  });

  it('writes nothing, so a caller decides whether the rows land', () => {
    // The whole contract: it returns rows. A test that had to stand a database
    // up to check a completion would be testing the store instead.
    const { completed, nextTask } = build(makeTask({ recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00') }));
    expect(completed).not.toBe(nextTask);
    expect(typeof completed.id).toBe('string');
  });

  describe('the successor', () => {
    it('is spawned for a recurring task, with a fresh id and the next date', () => {
      const task = makeTask({ recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00') });
      const { nextTask } = build(task);

      expect(nextTask).not.toBeNull();
      expect(nextTask!.id).not.toBe(task.id);
      expect(nextTask!.completed).toBe(false);
      expect(nextTask!.previousOccurrenceId).toBe(task.id);
    });

    it('is not spawned for a one-off', () => {
      expect(build(makeTask()).nextTask).toBeNull();
    });

    describe('a ramp-up target', () => {
      const ramped = (overrides: Partial<Task> = {}) => makeTask({
        recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00'),
        targetCount: 4, quotaRampStep: 1, quotaRampEvery: 2, quotaRampGoal: 6, quotaRampHits: 0,
        ...overrides,
      });

      it('counts a hit but keeps the target until enough hits have run', () => {
        const { nextTask } = build(ramped());
        expect(nextTask!.targetCount).toBe(4);
        expect(nextTask!.quotaRampHits).toBe(1);
      });

      it('adds the step on the hit that completes the run, and starts counting again', () => {
        const { nextTask } = build(ramped({ quotaRampHits: 1 }));
        expect(nextTask!.targetCount).toBe(5);
        expect(nextTask!.quotaRampHits).toBe(0);
      });

      it('does not step or reset on a missed occurrence', () => {
        const { nextTask } = build(ramped({ quotaRampHits: 1 }), { missed: true });
        expect(nextTask!.targetCount).toBe(4);
        expect(nextTask!.quotaRampHits).toBe(1);
      });

      it('stops at the goal', () => {
        const { nextTask } = build(ramped({ targetCount: 6, quotaRampHits: 1 }));
        expect(nextTask!.targetCount).toBe(6);
      });

      it('leaves an ordinary target alone', () => {
        const { nextTask } = build(ramped({ quotaRampStep: null }));
        expect(nextTask!.targetCount).toBe(4);
      });
    });

    // #1953: the successor's date came off the grid, so it is the grid's
    // anchor again.
    it('drops the defer and the grid anchor the completed occurrence carried', () => {
      const task = makeTask({
        recurrenceType: 'daily',
        dueDate: localIso('2026-03-10T12:00'),
        deferUntil: localIso('2026-03-11T12:00'),
        recurrenceAnchorDate: localIso('2026-03-01T12:00'),
      });
      const { nextTask } = build(task);
      expect(nextTask!.deferUntil).toBeNull();
      expect(nextTask!.recurrenceAnchorDate).toBeNull();
    });

    // A completion timer running on the row that was just completed is not a
    // fact about the fresh occurrence, which hasn't been completed yet — only
    // completionTimerMinutes/Note (the setting) carry via ...effective.
    it('does not inherit a completion timer running on the completed occurrence', () => {
      const task = makeTask({
        recurrenceType: 'daily',
        dueDate: localIso('2026-03-10T12:00'),
        completionTimerMinutes: 120,
        completionTimerStartedAt: localIso('2026-03-10T12:00'),
      });
      const { nextTask } = build(task);
      expect(nextTask!.completionTimerStartedAt).toBeNull();
      expect(nextTask!.completionTimerMinutes).toBe(120);
    });

    it('starts a fresh occurrence with no answer to the question it still asks', () => {
      const task = makeTask({
        recurrenceType: 'daily',
        dueDate: localIso('2026-03-10T12:00'),
        deliverableKind: 'text',
      });
      const { completed, nextTask } = build(task, { deliverableValue: 'Blue' });

      expect(completed.deliverableValue).toBe('Blue');
      // The question carries, the answer does not.
      expect(nextTask!.deliverableKind).toBe('text');
      expect(nextTask!.deliverableValue).toBeNull();
    });

    it('records the reasoning with the answer, never carries it, and drops it when the answer is declined', () => {
      const task = makeTask({ recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00'), deliverableKind: 'text' });
      const reasoning = { why: ' Cheapest that ships in time ', revisitIf: 'The price goes up' };
      const { completed, nextTask } = build(task, { deliverableValue: 'Blue', deliverableReasoning: reasoning });
      expect(completed).toMatchObject({ deliverableWhy: 'Cheapest that ships in time', deliverableRevisitIf: 'The price goes up' });
      expect(nextTask).toMatchObject({ deliverableWhy: null, deliverableRevisitIf: null });

      const declined = build({ ...task, deliverableWhy: 'old', deliverableRevisitIf: 'old' }, { deliverableValue: null, deliverableReasoning: reasoning });
      expect(declined.completed).toMatchObject({ deliverableWhy: null, deliverableRevisitIf: null });
      // Nobody asked (a bulk or unattended path): what the row held stays.
      const unasked = build({ ...task, deliverableWhy: 'kept' }, {});
      expect(unasked.completed.deliverableWhy).toBe('kept');
    });

    it('carries subtasks over unchecked', () => {
      const task = makeTask({ id: 'parent', recurrenceType: 'daily', dueDate: localIso('2026-03-10T12:00') });
      const sub = makeTask({ id: 'sub', parentId: 'parent', completed: true });
      const { nextTask, nextSubtasks } = build(task, {}, { subtasks: [sub] });

      expect(nextSubtasks).toHaveLength(1);
      expect(nextSubtasks[0].completed).toBe(false);
      expect(nextSubtasks[0].parentId).toBe(nextTask!.id);
      expect(nextSubtasks[0].id).not.toBe('sub');
    });
  });

  describe("the 'hours' recurrence", () => {
    const doseTask = (over: Partial<Task> = {}) => makeTask({
      recurrenceType: 'hours', recurrenceInterval: 8, recurrenceFromCompletion: true,
      ...over,
    });

    it('sets a precise deferUntil rather than a dueDate', () => {
      const { nextTask } = build(doseTask());
      expect(nextTask!.dueDate).toBeNull();
      // context().now is 2026-03-10T09:00:00.000Z; 8 hours on from there.
      expect(nextTask!.deferUntil).toBe(localIso('2026-03-10T17:00'));
    });

    it('measures from the real completion moment, not a backdated completedAt', () => {
      const { nextTask } = build(doseTask(), { completedAt: localIso('2026-03-09T22:00') });
      expect(nextTask!.deferUntil).toBe(localIso('2026-03-10T17:00'));
    });

    it('always measures from completion, ignoring the on-schedule/after-completion flag', () => {
      const { nextTask } = build(doseTask({ recurrenceFromCompletion: false, dueDate: localIso('2026-03-10T12:00') }));
      expect(nextTask!.dueDate).toBeNull();
      expect(nextTask!.deferUntil).toBe(localIso('2026-03-10T17:00'));
    });

    it('ends the series when recurrenceCount runs out, same as any other type', () => {
      expect(build(doseTask({ recurrenceCount: 1 })).nextTask).toBeNull();
    });

    it('re-anchors an existing reminder onto the new deferUntil', () => {
      const { nextTask } = build(doseTask({ reminderTime: localIso('2026-03-10T09:00') }));
      expect(nextTask!.reminderTime).toBe(nextTask!.deferUntil);
    });

    it('refuses a dose that is not ready yet, and logEarly lets it through', () => {
      const future = new Date(Date.now() + 3600_000).toISOString();
      const task = doseTask({ deferUntil: future });
      expect(buildCompletion(task, {}, context({ allTasks: [task] }))).toBeNull();
      const { nextTask } = build(task, { logEarly: true });
      // Placed the same way an on-time completion would be: measured from this
      // completion's own moment, not from the deferUntil it jumped ahead of.
      expect(nextTask!.deferUntil).toBe(localIso('2026-03-10T17:00'));
    });
  });

  describe('the supply', () => {
    const supplyTask = (over: Partial<Task> = {}) => makeTask({
      recurrenceType: 'monthly',
      dueDate: localIso('2026-03-10T12:00'),
      supplyCount: 3,
      ...over,
    });

    it('spends one unit per completed occurrence', () => {
      expect(build(supplyTask()).nextTask!.supplyCount).toBe(2);
    });

    // The rule worth not re-deriving: a missed occurrence burns a cycle of the
    // schedule but emphatically not a filter, because nobody changed one.
    it('spends nothing on a miss, unlike the repeat count', () => {
      const { nextTask } = build(supplyTask({ recurrenceCount: 5 }), { missed: true });
      expect(nextTask!.supplyCount).toBe(3);
      expect(nextTask!.recurrenceCount).toBe(4);
    });

    it('floors at zero rather than going negative', () => {
      expect(build(supplyTask({ supplyCount: 0 })).nextTask!.supplyCount).toBe(0);
    });
  });

  describe('the chain', () => {
    const chained = (over: Partial<Task> = {}) => makeTask({
      chainEnabled: true,
      chainItems: [
        { id: 'c1', title: 'Wash', estimatedMinutes: null },
        { id: 'c2', title: 'Dry', estimatedMinutes: null },
        { id: 'c3', title: 'Fold', estimatedMinutes: null },
      ],
      ...over,
    });

    it('advances one step and spawns the next immediately', () => {
      const { nextTask, advancesBySchedule } = build(chained());
      expect(nextTask!.chainIndex).toBe(1);
      // Mid-chain the recurrence's own bookkeeping does not apply.
      expect(advancesBySchedule).toBe(false);
    });

    it('ends after the last step of a chain that does not repeat', () => {
      expect(build(chained({ chainIndex: 2 })).nextTask).toBeNull();
    });

    it('wraps to the first step when the chain repeats', () => {
      const task = chained({ chainIndex: 2, recurrenceType: 'weekly', dueDate: localIso('2026-03-10T12:00') });
      const { nextTask, advancesBySchedule } = build(task);
      expect(nextTask!.chainIndex).toBe(0);
      expect(advancesBySchedule).toBe(true);
    });

    // A mid-chain miss still walks forward into the next step, the same as
    // completing it does — only a miss on the real last step ends the run.
    it('advances to the next step on a mid-chain miss', () => {
      const { nextTask, advancesBySchedule } = build(chained(), { missed: true });
      expect(nextTask!.chainIndex).toBe(1);
      expect(advancesBySchedule).toBe(false);
    });

    it('ends the attempt on a miss at the real last step', () => {
      expect(build(chained({ chainIndex: 2 }), { missed: true }).nextTask).toBeNull();
    });

    // A rotation gives each step one occurrence, so a miss keeps its turn.
    it('stays on the same step on a miss when steps follow the schedule', () => {
      const task = chained({ recurrenceType: 'daily', chainStepOnSchedule: true, dueDate: localIso('2026-03-10T12:00') });
      expect(build(task, { missed: true }).nextTask!.chainIndex).toBe(0);
      expect(build({ ...task, chainIndex: 2 }, { missed: true }).nextTask!.chainIndex).toBe(2);
      // Completing still rotates.
      expect(build(task).nextTask!.chainIndex).toBe(1);
    });

    // missChain is the escape hatch from the default above, for a chain
    // whose later steps can't stand on their own without the one just
    // missed (meal-slot's Choose → Prepare → Eat).
    it('ends the whole chain on a mid-chain miss when missChain is set', () => {
      const { nextTask, advancesBySchedule } = build(chained(), { missed: true, missChain: true });
      expect(nextTask).toBeNull();
      expect(advancesBySchedule).toBe(true);
    });

    it('missChain is inert on a miss at the real last step', () => {
      expect(build(chained({ chainIndex: 2 }), { missed: true, missChain: true }).nextTask).toBeNull();
    });

    it('missChain wraps to the first step when the chain repeats', () => {
      const task = chained({ recurrenceType: 'weekly', dueDate: localIso('2026-03-10T12:00') });
      const { nextTask } = build(task, { missed: true, missChain: true });
      expect(nextTask!.chainIndex).toBe(0);
    });

    // "repeat 10 times" means ten times through the chain, not ten steps.
    it('burns a cycle of the repeat count only at the wrap', () => {
      const mid = build(chained({ recurrenceType: 'weekly', dueDate: localIso('2026-03-10T12:00'), recurrenceCount: 4 }));
      expect(mid.nextTask!.recurrenceCount).toBe(4);

      const wrap = build(chained({ chainIndex: 2, recurrenceType: 'weekly', dueDate: localIso('2026-03-10T12:00'), recurrenceCount: 4 }));
      expect(wrap.nextTask!.recurrenceCount).toBe(3);
    });

    it('keeps a pinned chain step pinned through the run', () => {
      expect(build(chained({ pinned: true })).nextTask!.pinned).toBe(true);
    });

    it('starts a recurring successor pinned only when pinEachOccurrence is set', () => {
      const base = { recurrenceType: 'weekly' as const, dueDate: localIso('2026-03-10T12:00'), pinned: true };
      expect(build(makeTask({ ...base, pinEachOccurrence: true })).nextTask!.pinned).toBe(true);
      expect(build(makeTask(base)).nextTask!.pinned).toBe(false);
    });

    it('ignores pinEachOccurrence on a task that does not repeat', () => {
      expect(build(makeTask({ pinned: true, pinEachOccurrence: true })).nextTask).toBeNull();
    });

    // A date answer that was told to pass itself on places the next step, over
    // both the schedule's guess and "the day this one got done".
    it('lets a date answer place the next step when the step opted in', () => {
      const task = makeTask({
        chainEnabled: true,
        chainIndex: 0,
        chainItems: [
          { id: 'c1', title: 'Book haircut', estimatedMinutes: null, deliverableKind: 'date', deliverableDatesNextStep: true },
          { id: 'c2', title: 'Get haircut', estimatedMinutes: null },
        ],
      });
      const { nextTask } = build(task, { deliverableValue: localIso('2026-04-02T12:00') });
      expect(dayKeyOf(new Date(nextTask!.dueDate!))).toBe('2026-04-02');
    });
  });

  describe('the streak', () => {
    it('advances on a recurring completion', () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const task = makeTask({
        recurrenceType: 'daily',
        dueDate: new Date().toISOString(),
        streakCount: 4,
        streakDate: yesterday.toISOString(),
      });
      const { completed } = build(task);
      expect(completed.streakCount).toBe(5);
      expect(completed.previousStreakCount).toBe(4);
    });

    it('breaks on a miss, and carries the break onto the successor', () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const task = makeTask({
        recurrenceType: 'daily',
        dueDate: new Date().toISOString(),
        streakCount: 4,
        streakDate: yesterday.toISOString(),
      });
      const { completed, nextTask } = build(task, { missed: true });
      expect(completed.streakCount).toBe(0);
      // The streak lives on whichever row is running it, so the successor has
      // to carry the break or it would read as unbroken.
      expect(nextTask!.streakCount).toBe(0);
    });

    it('leaves the streak of a one-off task alone', () => {
      expect(build(makeTask({ streakCount: 3 })).completed.streakCount).toBe(3);
    });

    // Tuesday 8:00. The streak was last counted on Sunday, and Monday's
    // occurrence was never answered, so the morning check-in asks about it.
    describe('answered the next morning for the day before', () => {
      beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 10, 3, 8, 0, 0));
      });
      afterEach(() => jest.useRealTimers());

      const habit = (over: Partial<Task> = {}) => makeTask({
        recurrenceType: 'daily', recurrenceInterval: 1, dueDate: new Date(2026, 10, 2, 9).toISOString(),
        streakCount: 5, streakDate: new Date(2026, 10, 1).toISOString(), ...over,
      });

      it('keeps the streak, counted on the day it was done', () => {
        const { completed, nextTask } = build(habit(), { completedAt: new Date(2026, 10, 2, 20).toISOString() });
        expect(completed.streakCount).toBe(6);
        expect(dayKeyOf(new Date(completed.streakDate!))).toBe('2026-11-02');
        expect(nextTask!.streakCount).toBe(6);
        expect(dayKeyOf(new Date(nextTask!.streakDate!))).toBe('2026-11-02');
      });

      it('still resets when it was only answered now, the two-day gap it really is', () => {
        expect(build(habit()).completed.streakCount).toBe(1);
      });

      it('does not move the streak date back when an older day is answered after a newer one', () => {
        const counted = habit({ streakCount: 5, streakDate: new Date(2026, 10, 3).toISOString() });
        const { completed } = build(counted, { completedAt: new Date(2026, 10, 2, 20).toISOString() });
        expect(completed.streakCount).toBe(5);
        expect(dayKeyOf(new Date(completed.streakDate!))).toBe('2026-11-03');
      });
    });
  });

  describe('the deliverable answer', () => {
    // The "nobody asked" read, which is exactly what the MCP layer refuses.
    it('keeps whatever was there when no answer is passed', () => {
      const task = makeTask({ deliverableKind: 'text', deliverableValue: 'Old' });
      expect(build(task, {}).completed.deliverableValue).toBe('Old');
    });

    it('records an answer that was given', () => {
      const task = makeTask({ deliverableKind: 'text', deliverableValue: 'Old' });
      expect(build(task, { deliverableValue: 'New' }).completed.deliverableValue).toBe('New');
    });

    it('treats an explicit null as declining, clearing what was there', () => {
      const task = makeTask({ deliverableKind: 'text', deliverableValue: 'Old' });
      expect(build(task, { deliverableValue: null }).completed.deliverableValue).toBeNull();
    });
  });

  describe('the follow-up task at the end of a repeat', () => {
    const atEnd = (over: Partial<Task> = {}) => makeTask({
      title: 'Practice',
      recurrenceType: 'daily',
      recurrenceCount: 1,
      followUpTaskAtEnd: true,
      followUpTaskTitle: 'Book the recital',
      ...over,
    });

    it('is added when the last repeat is completed, due today with no successor to ride', () => {
      const { followUpTask, nextTask } = build(atEnd());
      expect(nextTask).toBeNull();
      expect(followUpTask).not.toBeNull();
      expect(followUpTask!.title).toBe('Book the recital');
      expect(followUpTask!.followUpTaskSourceTitle).toBe('Practice');
      expect(followUpTask!.followUpTaskSourceId).toBeNull();
    });

    it('waits while the repeat still has occurrences left', () => {
      const { followUpTask, nextTask } = build(atEnd({ recurrenceCount: 3 }));
      expect(nextTask).not.toBeNull();
      expect(followUpTask).toBeNull();
    });

    it('is added when the next date would fall past the end date', () => {
      const due = new Date(2026, 5, 10, 9).toISOString();
      const task = atEnd({
        recurrenceCount: null,
        dueDate: due,
        recurrenceEndDate: new Date(2026, 5, 10, 9).toISOString(),
      });
      const { followUpTask, nextTask } = build(task);
      expect(nextTask).toBeNull();
      expect(followUpTask).not.toBeNull();
    });

    it('is added when the last occurrence is missed, since the repeat is over either way', () => {
      expect(build(atEnd(), { missed: true }).followUpTask).not.toBeNull();
    });

    it('is not added for a repeat with no end', () => {
      expect(build(atEnd({ recurrenceCount: null })).followUpTask).toBeNull();
    });

    it('is not added when the rule is off', () => {
      expect(build(atEnd({ followUpTaskAtEnd: false })).followUpTask).toBeNull();
    });
  });

  describe('the follow-up task', () => {
    const everyThird = (tally: number) => makeTask({
      title: 'Practice',
      followUpTaskEveryN: 3,
      followUpTaskTitle: 'Rosin the bow',
      followUpTaskTally: tally,
    });

    it('is not earned before the Nth completion', () => {
      const { followUpTask, completed } = build(everyThird(0));
      expect(followUpTask).toBeNull();
      expect(completed.followUpTaskTally).toBe(1);
    });

    it('is earned on the Nth, and names the task that earned it', () => {
      const { followUpTask } = build(everyThird(2));
      expect(followUpTask).not.toBeNull();
      expect(followUpTask!.title).toBe('Rosin the bow');
      expect(followUpTask!.followUpTaskSourceTitle).toBe('Practice');
    });

    // followUpTaskSourceId is what TaskEditor's "Follow-up frequency" row
    // resolves the parent against, and it has to be the *successor's* id —
    // the row that will actually carry followUpTaskEveryN forward — not the
    // row that was just completed and is on its way to being purged.
    it('points the source id at the next occurrence, not the completed row', () => {
      const task = everyThird(2);
      const recurring = { ...task, recurrenceType: 'daily' as const };
      const { followUpTask, nextTask } = build(recurring);
      expect(nextTask).not.toBeNull();
      expect(followUpTask!.followUpTaskSourceId).toBe(nextTask!.id);
      expect(followUpTask!.followUpTaskSourceId).not.toBe(task.id);
    });

    // A one-off's last completion (or a series that's run out) spawns no
    // successor, so there's nothing live for the shortcut to resolve — the
    // field reads null rather than pointing at a row that won't exist.
    it('has no source id when the completion spawns no successor', () => {
      const { followUpTask, nextTask } = build(everyThird(2));
      expect(nextTask).toBeNull();
      expect(followUpTask!.followUpTaskSourceId).toBeNull();
    });

    // The tally counts completions, and a miss is not one.
    it('is not earned by a miss', () => {
      expect(build(everyThird(2), { missed: true }).followUpTask).toBeNull();
    });

    // Opt-in per rule rather than blanket: a rule whose draft does not pause
    // for a vacation still fires on one.
    it('is withheld during a vacation when the rule asked to be, leaving the tally where it was', () => {
      const task = {
        ...everyThird(2),
        followUpTaskDraft: { vacationPause: true } as Task['followUpTaskDraft'],
      };
      const built = buildCompletion(task, {}, context({ allTasks: [task], vacationMode: true }));
      expect(built!.followUpTask).toBeNull();
      // Not reset, so the first completion after the vacation fires for real.
      expect(built!.completed.followUpTaskTally).toBe(2);
    });

    it('is withheld while one of its own is still outstanding', () => {
      const task = everyThird(2);
      const outstanding = makeTask({ id: 'open', title: 'Rosin the bow' });
      const built = buildCompletion(
        { ...task, followUpTaskOneAtATime: true },
        {},
        context({ allTasks: [task, outstanding] }),
      );
      expect(built!.followUpTask).toBeNull();
    });
  });

  describe('the dated series', () => {
    it('waits for every date in the set before laying out the next one', () => {
      const first = makeTask({
        id: 'a', seriesId: 's1', seriesMonthDays: [10, 15], seriesRepeatMonths: 1,
        dueDate: localIso('2026-03-10T12:00'),
      });
      // Every row of a set carries the repeat, because buildSeriesRow puts it
      // on each one — whichever date is finished last is what triggers the
      // rollover, so any of them has to be able to.
      const second = makeTask({
        id: 'b', seriesId: 's1', seriesMonthDays: [10, 15], seriesRepeatMonths: 1,
        dueDate: localIso('2026-03-15T12:00'),
      });

      // The 15th is still outstanding, so finishing the 10th conjures nothing.
      expect(build(first, {}, { allTasks: [first, second] }).rolledOver).toEqual([]);

      // Whichever date is finished last is the one that triggers it.
      const done = { ...first, completed: true };
      const { rolledOver } = build(second, {}, { allTasks: [done, second] });
      expect(rolledOver).toHaveLength(2);
      expect(rolledOver.every(r => r.previousOccurrenceId === 'b')).toBe(true);
    });

    // types/task.ts: a fixed deadline doesn't carry forward.
    it('leaves a fixed deadline with the set it was for', () => {
      const only = makeTask({
        id: 'a', seriesId: 's1', seriesMonthDays: [12], seriesRepeatMonths: 1,
        dueDate: localIso('2026-03-12T12:00'), deadline: localIso('2026-03-20T12:00'),
      });
      expect(build(only, {}, { allTasks: [only] }).rolledOver[0].deadline).toBeNull();
    });

    it('rebuilds from the stored day numbers rather than shifting the dates', () => {
      const only = makeTask({
        id: 'a', seriesId: 's1', seriesMonthDays: [31], seriesRepeatMonths: 1,
        dueDate: localIso('2026-01-31T12:00'),
      });
      const { rolledOver } = build(only, {}, { allTasks: [only] });
      expect(rolledOver).toHaveLength(1);
      // February clamps the 31st to the 28th for this set. What matters is
      // that the clamp does not feed forward: the stored day number is still
      // 31, so March comes back as the 31st rather than drifting to the 28th
      // for ever. Same fix getNextSeriesDates applies for a dated series.
      expect(new Date(rolledOver[0].dueDate!).getDate()).toBe(28);
      expect(rolledOver[0].seriesMonthDays).toEqual([31]);
    });
  });
});
