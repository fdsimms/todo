import { readFileSync } from 'fs';
import { join } from 'path';
import {
  automationEntryIdFor,
  matchesAutomationQuery,
  showsOnCalendar,
  GENERATED_KINDS,
  GENERATED_KIND_LIST,
  GENERATED_KIND_SPECS,
  generatedBy,
  generatedSourceOf,
  generatedTaskCountOf,
  nextGeneratedTaskId,
  latestCompletedTaskIdFor,
  generatorPausedForVacation,
  CALENDAR_READ_KINDS,
  describeGeneratedCounts,
  generatorBlockedBy,
  generatorSwitchedOn,
  WRITING_KINDS,
  stoppableGenerator,
  hasAnyGeneratedTask,
  latestOfferedDayKey,
  isNoticeTask,
  canPinTask,
  isUseUpKind,
  liveGeneratedTask,
  liveGeneratedTasksOfKind,
  liveUseUpTaskCount,
  wantsGeneratedTask,
} from '../utils/generatedTasks';
import { derivedId, spawnSeed } from '../utils/syncIds';
import { settingsEntryTarget } from '../utils/settingsIndex';
import type { GeneratedKind, Task } from '../types';

type TaskShape = Pick<Task, 'id' | 'generatedKind' | 'generatedSourceId' | 'completed' | 'archived'>;

let seq = 0;
function task(overrides: Partial<TaskShape> = {}): TaskShape {
  return {
    id: `task-${++seq}`,
    generatedKind: null,
    generatedSourceId: null,
    completed: false,
    archived: false,
    ...overrides,
  };
}

const from = (kind: GeneratedKind, sourceId: string | null, rest: Partial<TaskShape> = {}) =>
  task({ generatedKind: kind, generatedSourceId: sourceId, ...rest });

describe('describeGeneratedCounts', () => {
  it('counts what is on out of what is offered', () => {
    expect(describeGeneratedCounts({ on: 4, total: 26 })).toBe('4 of 26 on');
  });

  it('says what is available when nothing is on, rather than "0 of 26"', () => {
    expect(describeGeneratedCounts({ on: 0, total: 26 })).toBe('None on. 26 available');
  });
});

describe('wantsGeneratedTask', () => {
  it('defers to the setting when the source has no explicit answer', () => {
    expect(wantsGeneratedTask(null, true, true)).toBe(true);
    expect(wantsGeneratedTask(null, false, true)).toBe(false);
  });

  it('still needs the source to qualify when the setting is on', () => {
    expect(wantsGeneratedTask(null, true, false)).toBe(false);
  });

  it('lets an explicit yes beat the setting being off', () => {
    expect(wantsGeneratedTask(true, false, true)).toBe(true);
  });

  it('lets an explicit no beat the setting being on — the opt-out a delete records', () => {
    expect(wantsGeneratedTask(false, true, true)).toBe(false);
  });

  it('honours an explicit yes even for a source that would not otherwise qualify', () => {
    // "I keep wasting this one" has to outrank the default, or the answer would
    // be re-decided against the user on the next reconcile.
    expect(wantsGeneratedTask(true, true, false)).toBe(true);
  });

  it('treats undefined as "no answer", the same as null', () => {
    // Rows written before a generator's column existed read back undefined.
    expect(wantsGeneratedTask(undefined, true, true)).toBe(true);
    expect(wantsGeneratedTask(undefined, false, true)).toBe(false);
  });
});

describe('liveGeneratedTasksOfKind', () => {
  it('finds every live task of the kind, whatever source each came from', () => {
    // What the meal-plan nudge needs: it lays down a task per day of a week,
    // so there is no single source id to ask about.
    const monday = from('mealPlanNudge', '2026-08-10');
    const tuesday = from('mealPlanNudge', '2026-08-11');
    expect(liveGeneratedTasksOfKind([task(), monday, tuesday], 'mealPlanNudge')).toEqual([
      monday,
      tuesday,
    ]);
  });

  it('finds one whose source id is null, which liveGeneratedTask would too', () => {
    const legacy = from('mealPlanNudge', null);
    expect(liveGeneratedTasksOfKind([legacy], 'mealPlanNudge')).toEqual([legacy]);
  });

  it('ignores completed and archived ones', () => {
    const live = from('mealPlanNudge', '2026-08-10');
    const tasks = [
      live,
      from('mealPlanNudge', '2026-08-11', { completed: true }),
      from('mealPlanNudge', '2026-08-12', { archived: true }),
    ];
    expect(liveGeneratedTasksOfKind(tasks, 'mealPlanNudge')).toEqual([live]);
  });

  it("ignores another generator's tasks", () => {
    expect(liveGeneratedTasksOfKind([from('mealCook', 'm-1')], 'mealPlanNudge')).toEqual([]);
  });

  it('returns them in the order given, which is the store\'s own', () => {
    const a = from('mealPlanNudge', '2026-08-12');
    const b = from('mealPlanNudge', '2026-08-10');
    expect(liveGeneratedTasksOfKind([a, b], 'mealPlanNudge')).toEqual([a, b]);
  });
});

describe('liveGeneratedTask', () => {
  it('finds this source\'s task', () => {
    const wanted = from('groceryUseUp', 'g-1');
    expect(liveGeneratedTask([task(), wanted], 'groceryUseUp', 'g-1')).toBe(wanted);
  });

  it('ignores a completed one — a finished task is a record, not a live chore', () => {
    expect(
      liveGeneratedTask([from('groceryUseUp', 'g-1', { completed: true })], 'groceryUseUp', 'g-1')
    ).toBeUndefined();
  });

  it('ignores an archived one', () => {
    expect(
      liveGeneratedTask([from('groceryUseUp', 'g-1', { archived: true })], 'groceryUseUp', 'g-1')
    ).toBeUndefined();
  });

  it('ignores another source of the same kind', () => {
    expect(liveGeneratedTask([from('groceryUseUp', 'g-2')], 'groceryUseUp', 'g-1')).toBeUndefined();
  });

  it('ignores another kind carrying the same id', () => {
    // The whole hazard of one column where there used to be three: two
    // generators can hand out the same source id and must not collide.
    expect(liveGeneratedTask([from('leftoverUseUp', 'x-1')], 'groceryUseUp', 'x-1')).toBeUndefined();
  });

  it('matches on the kind alone for a generator with no source', () => {
    const nudge = from('mealPlanNudge', null);
    expect(liveGeneratedTask([nudge], 'mealPlanNudge')).toBe(nudge);
  });

  it('never matches a task nobody generated', () => {
    expect(liveGeneratedTask([task()], 'mealPlanNudge')).toBeUndefined();
  });
});

describe('hasAnyGeneratedTask', () => {
  it('counts a finished task, where liveGeneratedTask does not', () => {
    const tasks = [from('mealCook', 'm-1', { completed: true })];
    expect(hasAnyGeneratedTask(tasks, 'mealCook', 'm-1')).toBe(true);
    expect(liveGeneratedTask(tasks, 'mealCook', 'm-1')).toBeUndefined();
  });

  it('counts an archived one too', () => {
    expect(hasAnyGeneratedTask([from('mealCook', 'm-1', { archived: true })], 'mealCook', 'm-1')).toBe(true);
  });

  it('is still scoped to the kind and the source', () => {
    expect(hasAnyGeneratedTask([from('leftoverUseUp', 'm-1')], 'mealCook', 'm-1')).toBe(false);
    expect(hasAnyGeneratedTask([from('mealCook', 'm-2')], 'mealCook', 'm-1')).toBe(false);
  });
});

// The purge deletes old finished rows on one device before the deletions reach
// the other, so a bare count would give the two devices different indexes for
// the same next task.
describe('nextGeneratedTaskId', () => {
  const idAt = (i: number) => derivedId(spawnSeed.generated('groceryUseUp', 'g-1', i));
  const row = (i: number, rest: Partial<TaskShape> = {}) =>
    from('groceryUseUp', 'g-1', { id: idAt(i), completed: true, ...rest });
  const none = () => false;

  it('is the count index when nothing is in the way', () => {
    expect(nextGeneratedTaskId([], 'groceryUseUp', 'g-1', none)).toBe(idAt(0));
    expect(nextGeneratedTaskId([row(0), row(1)], 'groceryUseUp', 'g-1', none)).toBe(idAt(2));
  });

  it('lands on the same id on a device that purged the old rows and one that has not heard yet', () => {
    const unpurged = nextGeneratedTaskId([row(0), row(1), row(2)], 'groceryUseUp', 'g-1', none);
    const purgedIds = new Set([idAt(0), idAt(1)]);
    const purged = nextGeneratedTaskId([row(2)], 'groceryUseUp', 'g-1', id => purgedIds.has(id));
    expect(purged).toBe(unpurged);
    expect(purged).toBe(idAt(3));
  });

  it('reuses an index once its row and tombstone are gone everywhere', () => {
    expect(nextGeneratedTaskId([row(2)], 'groceryUseUp', 'g-1', none)).toBe(idAt(1));
  });

  it('only counts rows of its own kind and source', () => {
    const other = from('leftoverUseUp', 'g-1', { id: derivedId(spawnSeed.generated('leftoverUseUp', 'g-1', 0)) });
    expect(nextGeneratedTaskId([other], 'groceryUseUp', 'g-1', none)).toBe(idAt(0));
  });
});

describe('generatedTaskCountOf', () => {
  it('is 0 for a source with no task yet', () => {
    expect(generatedTaskCountOf([], 'groceryUseUp', 'g-1')).toBe(0);
  });

  it('counts a finished one, like hasAnyGeneratedTask — a repeat purchase must not reuse its id', () => {
    const tasks = [from('groceryUseUp', 'g-1', { completed: true })];
    expect(generatedTaskCountOf(tasks, 'groceryUseUp', 'g-1')).toBe(1);
  });

  it('counts a live one and a finished one for the same source together', () => {
    const tasks = [
      from('groceryUseUp', 'g-1', { completed: true }),
      from('groceryUseUp', 'g-1'),
    ];
    expect(generatedTaskCountOf(tasks, 'groceryUseUp', 'g-1')).toBe(2);
  });

  it('is scoped to the kind and the source, like hasAnyGeneratedTask', () => {
    const tasks = [from('leftoverUseUp', 'g-1'), from('groceryUseUp', 'g-2')];
    expect(generatedTaskCountOf(tasks, 'groceryUseUp', 'g-1')).toBe(0);
  });
});

describe('generatedSourceOf', () => {
  it('gives the source id back for the kind asked about', () => {
    expect(generatedSourceOf(from('mealCook', 'm-1'), 'mealCook')).toBe('m-1');
  });

  it('gives null for a different kind, however the id looks', () => {
    // The guard that stops "complete this task" marking a *meal* cooked
    // because a leftover happened to share the id.
    expect(generatedSourceOf(from('leftoverUseUp', 'm-1'), 'mealCook')).toBeNull();
  });

  it('gives null for a task nobody generated', () => {
    expect(generatedSourceOf(task(), 'mealCook')).toBeNull();
  });
});

describe('latestCompletedTaskIdFor', () => {
  const done = (id: string, completedAt: string, extra: Record<string, unknown> = {}) => ({
    id,
    generatedKind: 'leftoverUseUp' as const,
    generatedSourceId: 'l-1',
    completed: true,
    completedAt,
    missedAt: null,
    doneByOtherAt: null,
    ...extra,
  });

  it('finds the newest completion for the source', () => {
    const tasks = [done('a', '2026-10-15T09:00:00'), done('b', '2026-10-16T09:00:00')];
    expect(latestCompletedTaskIdFor(tasks, 'leftoverUseUp', 'l-1')).toBe('b');
  });

  it('ignores an open task, a miss and a completion somebody else did', () => {
    const tasks = [
      done('open', '2026-10-16T09:00:00', { completed: false }),
      done('miss', '2026-10-16T09:00:00', { missedAt: '2026-10-16T09:00:00' }),
      done('other', '2026-10-16T09:00:00', { doneByOtherAt: '2026-10-16T09:00:00' }),
    ];
    expect(latestCompletedTaskIdFor(tasks, 'leftoverUseUp', 'l-1')).toBeNull();
  });

  it('is scoped to the kind and the source', () => {
    const tasks = [done('a', '2026-10-16T09:00:00')];
    expect(latestCompletedTaskIdFor(tasks, 'groceryUseUp', 'l-1')).toBeNull();
    expect(latestCompletedTaskIdFor(tasks, 'leftoverUseUp', 'l-2')).toBeNull();
  });
});

describe('generatedBy', () => {
  it('stamps both fields together', () => {
    expect(generatedBy('birthday', 'p-1#2026')).toEqual({
      generatedKind: 'birthday',
      generatedSourceId: 'p-1#2026',
    });
  });

  it('defaults the source to null, for a generator projected from no row', () => {
    expect(generatedBy('calendarReview')).toEqual({
      generatedKind: 'calendarReview',
      generatedSourceId: null,
    });
  });

  it('pauses the row on vacation for every kind that stands down for it', () => {
    // The pass gate only stops new rows, and several of these write days
    // ahead, so a row written before a trip used to sit on Today during it.
    for (const kind of Object.keys(GENERATED_KIND_SPECS) as GeneratedKind[]) {
      const draft = generatedBy(kind, 'x');
      if (GENERATED_KIND_SPECS[kind].pausedOnVacation) {
        expect(draft.vacationPause).toBe(true);
      } else {
        // No key at all rather than `false`, so a draft's own default stands.
        expect('vacationPause' in draft).toBe(false);
      }
    }
    expect(generatedBy('mealSlot', '2026-08-22#lunch').vacationPause).toBe(true);
    expect(generatedBy('birthday', 'p-1#2026').vacationPause).toBeUndefined();
  });
});

describe('isNoticeTask', () => {
  it('is true for the two kinds that ask about a day rather than being work', () => {
    expect(isNoticeTask(from('calendarReview', '2026-08-29'))).toBe(true);
    expect(isNoticeTask(from('mealPlanNudge', '2026-08-31'))).toBe(true);
  });

  it('is false for a generated task that is a real piece of work', () => {
    // Being written by the app is not what makes a row a notice — a pantry
    // review deferred to Saturday is that generator working as designed, and
    // "put on sunscreen" is an ordinary task with an unusual author.
    expect(isNoticeTask(from('pantryReview', '2026-08-29'))).toBe(false);
    expect(isNoticeTask(from('weather', '2026-08-29:rule-1'))).toBe(false);
    expect(isNoticeTask(from('groceryUseUp', 'item-1'))).toBe(false);
    expect(isNoticeTask(from('projectReview', 'project-1'))).toBe(false);
    expect(isNoticeTask(from('birthdayGift', 'person-1'))).toBe(false);
  });

  it('is false for a task nobody generated', () => {
    expect(isNoticeTask(task())).toBe(false);
  });
});

describe('canPinTask', () => {
  it('is true for a task nobody generated and for ordinary generated work', () => {
    expect(canPinTask(task())).toBe(true);
    expect(canPinTask(from('pantryReview', '2026-08-29'))).toBe(true);
  });

  it('is false for a notice, except the leave-by task', () => {
    expect(canPinTask(from('calendarReview', '2026-08-29'))).toBe(false);
    expect(canPinTask(from('mealPlanNudge', '2026-08-31'))).toBe(false);
    expect(canPinTask(from('travel', 'event-1'))).toBe(true);
  });
});

describe('isUseUpKind', () => {
  it('is true for the two use-up generators only', () => {
    expect(isUseUpKind('groceryUseUp')).toBe(true);
    expect(isUseUpKind('leftoverUseUp')).toBe(true);
    expect(isUseUpKind('mealCook')).toBe(false);
    expect(isUseUpKind('mealPlanNudge')).toBe(false);
  });
});

describe('liveUseUpTaskCount', () => {
  it('counts grocery and leftover use-up tasks together', () => {
    const tasks = [from('groceryUseUp', 'g-1'), from('leftoverUseUp', 'l-1')];
    expect(liveUseUpTaskCount(tasks)).toBe(2);
  });

  it('ignores cook tasks and the nudge — they draw from no shared cap', () => {
    const tasks = [from('mealCook', 'm-1'), from('mealPlanNudge', '2026-08-10')];
    expect(liveUseUpTaskCount(tasks)).toBe(0);
  });

  it('ignores completed and archived use-up tasks', () => {
    const tasks = [
      from('groceryUseUp', 'g-1', { completed: true }),
      from('leftoverUseUp', 'l-1', { archived: true }),
    ];
    expect(liveUseUpTaskCount(tasks)).toBe(0);
  });

  it('ignores tasks nobody generated', () => {
    expect(liveUseUpTaskCount([task()])).toBe(0);
  });
});

describe('the registry', () => {
  it('describes every kind that is still written, and keeps the retired one answerable', () => {
    // GENERATED_KINDS is what a *listing* enumerates; the specs are keyed by
    // GeneratedKind, which is wider because it also holds 'mealCook'. That kind
    // folded into 'mealSlot' but stays in the union: it's a storage value, and
    // rows written before the fold still say it.
    for (const kind of GENERATED_KINDS) {
      expect(GENERATED_KIND_SPECS[kind]).toBeDefined();
    }
    expect(GENERATED_KIND_LIST).toHaveLength(GENERATED_KINDS.length);
    // Retired: described, so a legacy row is still recognised, but never listed
    // — a settings row for it would offer to turn on a half that can't happen.
    expect(GENERATED_KIND_SPECS.mealCook).toBeDefined();
    expect(GENERATED_KINDS).not.toContain('mealCook');
    expect(GENERATED_KIND_LIST.map(s => s.kind)).not.toContain('mealCook');
  });

  it('lists them in the declared order, which is the order Settings renders', () => {
    expect(GENERATED_KIND_LIST.map(s => s.kind)).toEqual([...GENERATED_KINDS]);
  });

  it('keys each spec under its own kind', () => {
    for (const kind of GENERATED_KINDS) {
      expect(GENERATED_KIND_SPECS[kind].kind).toBe(kind);
    }
  });

  it('gives every kind a label and both hint states', () => {
    for (const spec of GENERATED_KIND_LIST) {
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.onHint.length).toBeGreaterThan(0);
      expect(spec.offHint.length).toBeGreaterThan(0);
      expect(spec.icon.length).toBeGreaterThan(0);
    }
  });

  it('marks the two calendar-shaped generators as having no source row', () => {
    // It's why generatedSourceId is nullable, and why deleting either's task
    // writes no opt-out — there is nothing to write it on.
    expect(GENERATED_KIND_SPECS.mealPlanNudge.sourced).toBe(false);
    // And it stopped being the only one. A meal task's source id is a day and a
    // slot — a square on the calendar, not a row — which is what lets one exist
    // for a meal nobody has planned yet.
    expect(GENERATED_KIND_SPECS.mealSlot.sourced).toBe(false);
    expect(GENERATED_KIND_SPECS.groceryUseUp.sourced).toBe(true);
    expect(GENERATED_KIND_SPECS.leftoverUseUp.sourced).toBe(true);
    // Sourced by the project it speaks for — the id its linkUrl scopes the
    // pull sheet to, and the row its opt-out is stamped on.
    expect(GENERATED_KIND_SPECS.projectReview.sourced).toBe(true);
    // Sourced by the grocery item whose pantry guess ran out — the row its
    // linkUrl opens and its decline stamp is written on.
    expect(GENERATED_KIND_SPECS.pantryCheck.sourced).toBe(true);
    // Sourced by the MealPlanEntry it shops for — the row its opt-out
    // (MealPlanEntry.shopTask) is written on, and the one deleting the meal
    // takes with it.
    expect(GENERATED_KIND_SPECS.mealShortfall.sourced).toBe(true);
  });

  it('gives every kind a category to file under, the nudge included', () => {
    // The nudge was the odd one out until #1571: no category setting, so the
    // one task written entirely on the app's own schedule landed loose at the
    // top of Today however the other three were filed.
    expect(GENERATED_KIND_LIST.filter(s => s.categorized).map(s => s.kind))
      .toEqual(['groceryUseUp', 'pantryCheck', 'pantryReview', 'leftoverUseUp', 'mealSlot', 'mealPlanNudge', 'mealShortfall', 'mealThaw', 'mealLogNudge', 'projectReview', 'supplyReorder', 'calendarReview', 'eventDetails', 'onCallSwap', 'birthday', 'birthdayGift', 'reachOut', 'waitingFollowUp', 'weather', 'screenTime', 'blockOffer', 'health', 'eventTask', 'travel', 'wakeUp', 'moodLog', 'moodNudge', 'weekendNudge', 'backfill', 'weighIn', 'bloodPressureLog', 'waterShortfall', 'snackNudge', 'produceNudge', 'produceFloor', 'limitWarning', 'goalTarget', 'bookEvent', 'journalLog', 'dreamLog', 'wanikani', 'franki', 'symptomWatch', 'recordmendations']);
  });

  it('marks exactly the day-shaped questions, the event details offer, the leave reminder and the wake-up task as notices', () => {
    // A notice is a row with nothing to decide about it: it says what it is
    // about, you tick it, and that is the whole interaction (see
    // GeneratedKindSpec.notice). The first two are day-keyed with a title that
    // never varies; the third is pinned to an event's start, and leaving for
    // the dentist on Thursday instead is not a thing a reschedule could mean.
    expect(GENERATED_KIND_LIST.filter(s => s.notice).map(s => s.kind))
      .toEqual(['mealPlanNudge', 'calendarReview', 'eventDetails', 'travel', 'wakeUp']);
    // The retired kind answers too, since a legacy row still carries it.
    expect(GENERATED_KIND_SPECS.mealCook.notice).toBe(false);
  });

  it('shares one default category between planning the week and cooking it', () => {
    // Two generators, one section: the distinction between "plan the week" and
    // "cook what you planned" is one only the code makes.
    expect(GENERATED_KIND_SPECS.mealSlot.defaultCategory).toBe('Meal Plan');
    expect(GENERATED_KIND_SPECS.mealPlanNudge.defaultCategory).toBe('Meal Plan');
    // And the third of that set: shopping for the week you planned is the same
    // job again, from the other end.
    expect(GENERATED_KIND_SPECS.mealShortfall.defaultCategory).toBe('Meal Plan');
    expect(GENERATED_KIND_SPECS.leftoverUseUp.defaultCategory).toBe('Leftovers');
    // And one section for the two questions about the kitchen cupboard: using
    // up a bag of spinach and checking whether there's still flour are one trip
    // to the same place.
    expect(GENERATED_KIND_SPECS.groceryUseUp.defaultCategory).toBe('Groceries');
    expect(GENERATED_KIND_SPECS.pantryCheck.defaultCategory).toBe('Groceries');
    // Every categorized kind has one — an unfiled generator is one whose tasks
    // pile up in the loose block above every section. Every kind is
    // categorized, calendarReview and supplyReorder included — each owns a
    // "File them under" setting of its own now, same as every other kind.
    expect(GENERATED_KIND_LIST.filter(s => s.categorized).every(s => !!s.defaultCategory)).toBe(true);
    expect(GENERATED_KIND_SPECS.calendarReview.categorized).toBe(true);
    expect(GENERATED_KIND_SPECS.supplyReorder.categorized).toBe(true);
  });
});

// Before this field, exactly one generator of nineteen answered the question —
// checkMealPlanNudge's own inline gate — and the other eighteen carried on
// writing tasks onto Today throughout a deliberate "hide work from me". Three
// of them had the decision written up in docs/arch/generated-tasks.md and no
// field to put it in.
describe('generatorPausedForVacation', () => {
  it('is only ever true while vacation mode is on', () => {
    for (const spec of GENERATED_KIND_LIST) {
      expect(generatorPausedForVacation(spec.kind, false)).toBe(false);
    }
  });

  it('pauses the generators that invent work', () => {
    for (const kind of ['mealSlot', 'groceryUseUp', 'leftoverUseUp', 'pantryCheck',
      'pantryReview', 'projectReview', 'supplyReorder', 'mealShortfall',
      'mealPlanNudge', 'weekendNudge'] as const) {
      expect(generatorPausedForVacation(kind, true)).toBe(true);
    }
  });

  // "Sunscreen, not work" — the doc's own phrase for weather, screenTime and
  // health, and the same call for the rest of these: a birthday missed because
  // you were away is the failure the feature exists to prevent, and what is on
  // tomorrow matters more when you are travelling.
  it('leaves the ones that are not work running', () => {
    for (const kind of ['weather', 'screenTime', 'health', 'eventTask', 'moodLog', 'moodNudge',
      'birthday', 'birthdayGift', 'reachOut', 'calendarReview'] as const) {
      expect(generatorPausedForVacation(kind, true)).toBe(false);
    }
  });

  // Required rather than optional for the reason `kitchen` is: a generator
  // added to the registry has to answer, and the answer isn't guessable from
  // anything else about it.
  it('is answered by every generator in the registry', () => {
    for (const spec of GENERATED_KIND_LIST) {
      expect(typeof spec.pausedOnVacation).toBe('boolean');
    }
    // The listing skips mealCook (it folded into mealSlot), so check it apart
    // rather than leaving the one legacy kind unanswered.
    expect(typeof GENERATED_KIND_SPECS.mealCook.pausedOnVacation).toBe('boolean');
  });
});

// One answer for "is this generator on", asked by Settings' own row, by
// useCategoryStore and by the settings-search index. It was a switch per kind
// in the first two independently, which is how calendarReview came to be
// missing its read gate in both while health had it in both.
describe('generatorSwitchedOn', () => {
  const flags = (over: Record<string, boolean> = {}) => ({
    ...Object.fromEntries(GENERATED_KIND_LIST.map(sp => [sp.enabledKey, true])),
    healthReadEnabled: true,
    healthWriteEnabled: true,
    calendarReadEnabled: true,
    writingEnabled: true,
    ...over,
  } as Parameters<typeof generatorSwitchedOn>[1]);

  it('is off when the generator\'s own switch is', () => {
    expect(generatorSwitchedOn('projectReview', flags({ projectReviewTasks: false }))).toBe(false);
    expect(generatorSwitchedOn('projectReview', flags())).toBe(true);
  });

  it('needs the read as well, for the two that depend on one', () => {
    expect(generatorSwitchedOn('health', flags({ healthReadEnabled: false }))).toBe(false);
    expect(generatorSwitchedOn('calendarReview', flags({ calendarReadEnabled: false }))).toBe(false);
  });

  it('needs both Health switches for the weigh-in, which reads and writes one', () => {
    // Its pass refuses to run without either, so a row reading "on" with one
    // of them off promised a task that never came.
    expect(generatorSwitchedOn('weighIn', flags({ healthReadEnabled: false }))).toBe(false);
    expect(generatorSwitchedOn('weighIn', flags({ healthWriteEnabled: false }))).toBe(false);
    expect(generatorSwitchedOn('weighIn', flags())).toBe(true);
  });

  it('needs the calendar read for every kind whose pass refuses without it', () => {
    for (const kind of CALENDAR_READ_KINDS) {
      expect(generatorSwitchedOn(kind, flags({ calendarReadEnabled: false }))).toBe(false);
      expect(generatorSwitchedOn(kind, flags())).toBe(true);
    }
  });

  it('lists exactly the kinds whose pass refuses without the calendar read', () => {
    // Reads the store's source rather than running it, the way
    // settingsEntryWiring.test.ts reads the settings JSX: what matters is which
    // passes return early on `!settings.calendarReadEnabled`, and a pass that
    // gains or loses that refusal must take CALENDAR_READ_KINDS with it, or the
    // switch reads "on" over a pass that does nothing (eventTask did, for a while).
    const source = readFileSync(join(__dirname, '..', 'store', 'useTaskStore.ts'), 'utf8');
    const methods = source.split(/\n  (?:async )?(?=check\w+\(\) \{)/).slice(1);
    // A pass kept beside the store rather than in it, so that file grows no further.
    methods.push(readFileSync(join(__dirname, '..', 'store', 'onCallSwapSweep.ts'), 'utf8'));
    const gated = new Set<string>();
    for (const body of methods) {
      if (!body.includes('if (!settings.calendarReadEnabled) return;')) continue;
      for (const m of body.matchAll(/generatedBy\('(\w+)'|kind: '(\w+)'/g)) gated.add(m[1] ?? m[2]);
    }
    expect([...gated].sort()).toEqual([...CALENDAR_READ_KINDS].sort());
  });

  it('stands the journal and dream reminders down with the Writing area, and says why', () => {
    for (const kind of WRITING_KINDS) {
      expect(generatorSwitchedOn(kind, flags({ writingEnabled: false }))).toBe(false);
      expect(generatorSwitchedOn(kind, flags())).toBe(true);
      expect(generatorBlockedBy(kind, flags({ writingEnabled: false }))).toEqual({ setting: 'Writing', entryId: 'writingEnabled' });
      expect(generatorBlockedBy(kind, flags())).toBeNull();
    }
    expect(generatorSwitchedOn('moodLog', flags({ writingEnabled: false }))).toBe(true);
  });

  it('has the journal pass refuse to run while Writing is off, as its switches say', () => {
    const source = readFileSync(join(__dirname, '..', 'store', 'useTaskStore.ts'), 'utf8');
    const body = source.split(/\n  (?=checkJournalTasks\(\) \{)/)[1].split(/\n  \},\n/)[0];
    expect(body).toContain('if (!settings.writingEnabled) return;');
  });

  it('leaves the other generators alone when a read is off', () => {
    const noReads = flags({ healthReadEnabled: false, healthWriteEnabled: false, calendarReadEnabled: false });
    expect(generatorSwitchedOn('birthday', noReads)).toBe(true);
    expect(generatorSwitchedOn('weather', noReads)).toBe(true);
  });
});

// What "Delete and turn off" may offer: only a task some generator wrote, whose
// generator is currently on.
describe('stoppableGenerator', () => {
  const flags = (over: Record<string, boolean> = {}) => ({
    ...Object.fromEntries(GENERATED_KIND_LIST.map(sp => [sp.enabledKey, true])),
    healthReadEnabled: true,
    healthWriteEnabled: true,
    calendarReadEnabled: true,
    writingEnabled: true,
    ...over,
  } as Parameters<typeof stoppableGenerator>[1]);

  it('names the generator of a generated task whose switch is on', () => {
    expect(stoppableGenerator({ generatedKind: 'projectReview' }, flags())?.kind).toBe('projectReview');
  });

  it('offers nothing for a task nobody generated', () => {
    expect(stoppableGenerator({ generatedKind: null }, flags())).toBeNull();
  });

  it('offers nothing once the generator is already off', () => {
    expect(stoppableGenerator({ generatedKind: 'projectReview' }, flags({ projectReviewTasks: false }))).toBeNull();
    expect(stoppableGenerator({ generatedKind: 'health' }, flags({ healthReadEnabled: false }))).toBeNull();
  });

  it('offers nothing on a notice, which has no delete to hang it on', () => {
    expect(stoppableGenerator({ generatedKind: 'calendarReview' }, flags())).toBeNull();
  });
});

describe('automationEntryIdFor', () => {
  it('resolves every kind in the registry to a real Automations entry', () => {
    for (const kind of Object.keys(GENERATED_KIND_SPECS) as GeneratedKind[]) {
      const target = settingsEntryTarget(automationEntryIdFor(kind));
      expect(target).toMatchObject({ kind: 'screen', route: 'Automations', entryId: automationEntryIdFor(kind) });
    }
  });

  it('opens the rule list for the generators that have one', () => {
    expect(automationEntryIdFor('weather')).toBe('weatherRules');
    expect(automationEntryIdFor('health')).toBe('healthRules');
    expect(automationEntryIdFor('screenTime')).toBe('screenTimeRules');
    expect(automationEntryIdFor('eventTask')).toBe('eventRules');
  });

  it('sends the retired mealCook kind to the meal tasks row', () => {
    expect(automationEntryIdFor('mealCook')).toBe('gen:mealSlot');
    expect(automationEntryIdFor('groceryUseUp')).toBe('gen:groceryUseUp');
  });
});

describe('matchesAutomationQuery', () => {
  it('matches everything on a blank query', () => {
    expect(matchesAutomationQuery('', 'Meal tasks')).toBe(true);
    expect(matchesAutomationQuery('   ', 'Meal tasks')).toBe(true);
  });

  it('needs every word, in any order, ignoring case', () => {
    expect(matchesAutomationQuery('TASKS meal', 'Meal tasks', 'what to make')).toBe(true);
    expect(matchesAutomationQuery('meal weather', 'Meal tasks', 'what to make')).toBe(false);
  });

  it('looks across all the text it is given', () => {
    expect(matchesAutomationQuery('shelf life', 'Pantry checks', 'once its usual shelf life has passed')).toBe(true);
  });
});

describe('latestOfferedDayKey', () => {
  const row = (kind: GeneratedKind, sourceId: string | null) =>
    ({ generatedKind: kind, generatedSourceId: sourceId }) as Task;
  const bySource = (t: Task) => t.generatedSourceId;

  it('is the local mark when no synced row is newer', () => {
    expect(latestOfferedDayKey('2026-08-20', [row('pantryReview', '2026-08-10')], 'pantryReview', bySource))
      .toBe('2026-08-20');
  });

  it('is a synced row\'s day when it is newer than the local mark', () => {
    expect(latestOfferedDayKey('2026-08-01', [row('pantryReview', '2026-08-22')], 'pantryReview', bySource))
      .toBe('2026-08-22');
    expect(latestOfferedDayKey(null, [row('pantryReview', '2026-08-22')], 'pantryReview', bySource))
      .toBe('2026-08-22');
  });

  it('ignores other kinds, rows that name no day, and values that are not day keys', () => {
    const tasks = [row('birthday', '2026-09-01'), row('pantryReview', null), row('pantryReview', 'not-a-day')];
    expect(latestOfferedDayKey('2026-08-01', tasks, 'pantryReview', bySource)).toBe('2026-08-01');
    expect(latestOfferedDayKey(null, tasks, 'pantryReview', bySource)).toBeNull();
  });
});

describe('showsOnCalendar', () => {
  it('hides WaniKani prompts and keeps every other task', () => {
    expect(showsOnCalendar({ generatedKind: 'wanikani' })).toBe(false);
    expect(showsOnCalendar({ generatedKind: 'franki' })).toBe(true);
    expect(showsOnCalendar({ generatedKind: null })).toBe(true);
  });
});
