/**
 * Automations against a real database and the real settings store: a rule is
 * checked by the app's own parser, refused when the parser would drop it, and
 * reported as stored when the parser changed it; an edit that changes what a
 * weather rule asks clears its day mark; and a switch lands as the stored
 * value the app reads back.
 */
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import { deleteRule, listAutomations, saveRule, setAutomation } from '../automationTools';
import { dbRuleMarkSpent, dbSpendRuleMark } from '../../../src/db/database';
import { deleteCategory } from '../categoryTools';

let mockRaw: ShimDatabase;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

let replica: ReturnType<typeof openReplica>;

beforeAll(() => {
  replica = openReplica(':memory:');
});

beforeEach(() => {
  // One replica for the file, so each test starts from an empty settings
  // table: the switch one test turns on, and the rule lists another saves, are
  // otherwise what the next test reads back. The refresh re-reads the store
  // from the table, defaults and all.
  mockRaw.runSync('DELETE FROM settings');
  replica.refresh();
});

describe('automations', () => {
  it('lists every automation with its switch, and says what each needs on the phone', () => {
    const { automations } = listAutomations(replica);
    const weather = automations.find(a => a.kind === 'weather')!;
    expect(weather).toMatchObject({ on: false, rules: { type: 'weather' }, needsOnPhone: expect.stringMatching(/location/) });
    expect(automations.length).toBeGreaterThan(20);
  });

  it('turns one on as the stored value the app reads back', () => {
    expect(setAutomation(replica, 'weather', { on: true }).on).toBe(true);
    replica.refresh();
    expect(listAutomations(replica).automations.find(a => a.kind === 'weather')!.on).toBe(true);
    expect(() => setAutomation(replica, 'telepathy', { on: true })).toThrow(/No automation/);
  });

  it('adds a weather rule, and clears its day mark when an edit changes what it asks', () => {
    const { saved, created } = saveRule(replica, 'weather', { condition: 'rainy', title: 'Take an umbrella' });
    expect(created).toBe(true);
    const id = saved.id as string;
    // As if the phone had already judged it today.
    dbSpendRuleMark('weather', id, 'fired', '2026-10-04');

    saveRule(replica, 'weather', { id, title: 'Take the big umbrella' });
    expect(dbRuleMarkSpent('weather', id, 'fired', '2026-10-04')).toBe(true);
    saveRule(replica, 'weather', { id, condition: 'snowy' });
    expect(dbRuleMarkSpent('weather', id, 'fired', '2026-10-04')).toBe(false);
  });

  it('refuses a title rule the app would drop, and reports one it adjusted', () => {
    expect(() => saveRule(replica, 'title', { keywords: ['ab'], priority: 3 })).toThrow(/3 or more letters/);
    const result = saveRule(replica, 'title', { keywords: ['Pay', 'xy'], priority: 3 });
    expect(result.saved).toMatchObject({ keywords: ['pay'], priority: 3 });
    expect(result.adjusted?.[0]).toMatch(/keywords/);
  });

  it('clamps a Screen Time threshold the way the sheet does, and says so', () => {
    const result = saveRule(replica, 'screenTime', { thresholdMinutes: 2, title: 'Go outside' });
    expect((result.saved.thresholdMinutes as number)).toBeGreaterThanOrEqual(5);
    expect(result.adjusted?.join(' ')).toMatch(/thresholdMinutes/);
  });

  it('keeps a Screen Time rule\u2019s app group when it is edited from here', () => {
    const { saved } = saveRule(replica, 'screenTime', { thresholdMinutes: 30, title: 'Go outside', groupId: 'phone-only' });
    expect(saved.groupId).toBe('phone-only');
    const edited = saveRule(replica, 'screenTime', { id: saved.id as string, thresholdMinutes: 45 });
    expect(edited.saved).toMatchObject({ thresholdMinutes: 45, groupId: 'phone-only' });
  });

  it('starts a block offer at an hour and ten coins, clamps what it is given, and keeps its app group', () => {
    const { saved } = saveRule(replica, 'blockOffer', { title: 'Block Games for 1 hour', groupId: 'phone-only' });
    expect(saved).toMatchObject({ minutes: 60, coins: 10, groupId: 'phone-only' });
    const edited = saveRule(replica, 'blockOffer', { id: saved.id as string, minutes: 5, coins: 900 });
    expect(edited.saved).toMatchObject({ minutes: 15, coins: 500, groupId: 'phone-only' });
    expect(edited.adjusted?.join(' ')).toMatch(/minutes.*coins/);
    expect(listAutomations(replica).automations.find(a => a.kind === 'blockOffer')).toMatchObject({
      rules: { type: 'blockOffer', count: 1 },
      needsOnPhone: expect.stringMatching(/Rewards/),
    });
  });

  it('refuses a block offer with no title', () => {
    expect(() => saveRule(replica, 'blockOffer', { minutes: 30 })).toThrow(/block offer rule needs/);
  });

  it('deletes by id, and refuses an id it does not have', () => {
    const { saved } = saveRule(replica, 'event', { matches: ['dentist'], title: 'Floss the night before', leadDays: 1 });
    expect(deleteRule(replica, 'event', saved.id as string).removed).toMatchObject({ title: 'Floss the night before' });
    expect(() => deleteRule(replica, 'event', 'nope')).toThrow(/No event rule/);
    expect(() => saveRule(replica, 'event', { id: 'nope', title: 'x' })).toThrow(/No event rule/);
  });

  describe('the category an automation files under', () => {
    const categoryOf = (kind: string) => listAutomations(replica).automations.find(a => a.kind === kind)!.category;

    it('lists it, and writes the one chosen as a name that exists', () => {
      replica.createTask({ title: 'seed', category: 'Meals', newCategory: true } as never);
      replica.createTask({ title: 'seed', category: 'Evening Tasks', newCategory: true } as never);
      expect(setAutomation(replica, 'calendarReview', { category: ' evening tasks ' }).category).toBe('Evening Tasks');
      replica.refresh();
      expect(categoryOf('calendarReview')).toBe('Evening Tasks');
    });

    it('refuses a category that does not exist, and a call that changes nothing', () => {
      expect(() => setAutomation(replica, 'calendarReview', { category: 'Nope' })).toThrow(/isn't one of your categories/);
      expect(() => setAutomation(replica, 'calendarReview', {})).toThrow(/Say what to change/);
    });

    it('can change the category and the switch together, and warns about none', () => {
      const result = setAutomation(replica, 'birthday', { on: true, category: null });
      expect(result).toMatchObject({ on: true, category: null });
      expect(result.note).toMatch(/loose block/);
    });
  });

  describe('deleting a category', () => {
    it('moves its tasks and re-points every automation that filed under it', () => {
      replica.createTask({ title: 'Old one', category: 'Calendar', newCategory: true } as never);
      replica.createTask({ title: 'Seed', category: 'Meals', newCategory: true } as never);
      setAutomation(replica, 'eventTask', { category: 'Calendar' });
      setAutomation(replica, 'pantryCheck', { category: 'Calendar' });
      const result = deleteCategory(replica, { name: 'calendar', moveTo: 'Meals' });
      replica.refresh();
      expect(result).toMatchObject({ name: 'Calendar', movedTo: 'Meals', tasksMoved: 1 });
      expect(result.automationsRepointed).toHaveLength(2);
      expect(replica.categories().some(c => c.name === 'Calendar')).toBe(false);
      expect(categoryNamed('eventTask')).toBe('Meals');
      expect(categoryNamed('pantryCheck')).toBe('Meals');
      expect(replica.tasks().find(t => t.title === 'Old one')!.category).toBe('Meals');
    });

    it('leaves no project, stack, rule, default or follow-up naming it, moved or not', () => {
      const { useSettingsStore } = require('../../../src/store/useSettingsStore'); // eslint-disable-line @typescript-eslint/no-require-imports
      const { useProjectStore } = require('../../../src/store/useProjectStore'); // eslint-disable-line @typescript-eslint/no-require-imports
      const db = require('../../../src/db/database'); // eslint-disable-line @typescript-eslint/no-require-imports
      replica.createTask({ title: 'Seed', category: 'Kept', newCategory: true } as never);
      for (const moveTo of ['Kept', null]) {
        const task = replica.createTask({ title: 'Filed', category: 'Going', newCategory: true } as never);
        db.dbUpdateTask({ ...db.dbGetAllTasks().find((t: { id: string }) => t.id === task.id), seriesDefaults: { category: 'Going' } });
        const project = useProjectStore.getState().createProject('Trip');
        useProjectStore.getState().updateProject(project.id, { defaultTaskCategory: 'Going' });
        useSettingsStore.getState().setNewTaskDefaults({ category: 'Going' });
        useSettingsStore.getState().setTitleRules([{ id: 'r', keywords: ['pay'], match: 'startsWith', priority: 3, effort: 0, timeSegments: [], category: 'Going', tags: [] }]);
        replica.refresh();
        deleteCategory(replica, moveTo ? { name: 'Going', moveTo } : { name: 'Going', uncategorize: true });
        replica.refresh();
        expect(db.dbGetAllTasks().find((t: { id: string }) => t.id === task.id).seriesDefaults.category).toBe(moveTo);
        expect(db.dbGetAllProjects().find((p: { id: string }) => p.id === project.id).defaultTaskCategory).toBe(moveTo);
        expect(useSettingsStore.getState().newTaskDefaults.category).toBe(moveTo);
        expect(useSettingsStore.getState().titleRules[0].category).toBe(moveTo);
      }
    });

    it('refuses a category with open tasks unless told where they go', () => {
      replica.createTask({ title: 'Still open', category: 'Scratch', newCategory: true } as never);
      expect(() => deleteCategory(replica, { name: 'Scratch' })).toThrow(/still holds 1 open task/);
      expect(() => deleteCategory(replica, { name: 'Scratch', moveTo: 'Scratch' })).toThrow(/itself/);
      expect(() => deleteCategory(replica, { name: 'Scratch', moveTo: 'Nowhere' })).toThrow(/nothing can move there/);
      deleteCategory(replica, { name: 'Scratch', uncategorize: true });
      replica.refresh();
      expect(replica.tasks().find(t => t.title === 'Still open')!.category).toBeNull();
    });

    it('deletes an empty category with no extra argument', () => {
      replica.createTask({ title: 'tmp', category: 'Empty soon', newCategory: true } as never);
      deleteCategory(replica, { name: 'Empty soon', uncategorize: true });
      expect(() => deleteCategory(replica, { name: 'Empty soon' })).toThrow(/isn't one of your categories/);
    });
  });
});

function categoryNamed(kind: string): string | null {
  return listAutomations(replica).automations.find(a => a.kind === kind)!.category;
}

describe('task settings', () => {
  it('sets and clears a reminder time only on a kind that offers one', () => {
    const set = setAutomation(replica, 'mealThaw', { taskSettings: { remindAt: '17:30' } });
    expect(set.taskSettings).toEqual({ remindAt: '17:30' });
    expect(setAutomation(replica, 'mealThaw', { taskSettings: { remindAt: null } }).taskSettings).toBeUndefined();
    expect(() => setAutomation(replica, 'mealThaw', { taskSettings: { remindAt: '5:30pm' } })).toThrow(/24-hour time/);
    expect(() => setAutomation(replica, 'moodLog', { taskSettings: { remindAt: '09:00' } })).toThrow(/does not offer a reminder/);
  });

  it('sets what each new task of a kind starts with, and reads it back', () => {
    const result = setAutomation(replica, 'groceryUseUp', {
      taskSettings: { priority: 2, tags: ['cooking', ' cooking '], timeOfDay: 'evening', askOnCompletion: { kind: 'choice', options: ['Ate it', 'Froze it'] } },
    });
    expect(result.taskSettings).toEqual({
      priority: 2, tags: ['cooking'], timeOfDay: 'evening', askOnCompletion: { kind: 'choice', options: ['Ate it', 'Froze it'] },
    });
    replica.refresh();
    const again = listAutomations(replica).automations.find(a => a.kind === 'groceryUseUp')!;
    expect(again.taskSettings).toMatchObject({ priority: 2, tags: ['cooking'] });
    // Says what the automation writes itself, with the lead the person set.
    expect(again.setByApp).toContain('Deadline: The use-by date');
  });

  it('leaves out fields not named and clears one set to null', () => {
    setAutomation(replica, 'birthday', { taskSettings: { priority: 3, tags: ['people'] } });
    const result = setAutomation(replica, 'birthday', { taskSettings: { tags: null } });
    expect(result.taskSettings).toEqual({ priority: 3 });
    expect(setAutomation(replica, 'birthday', { taskSettings: { priority: null } }).taskSettings).toBeUndefined();
  });

  it('refuses a choice question with fewer than two options, and writes nothing', () => {
    const before = listAutomations(replica).automations.find(a => a.kind === 'birthday')!.on;
    expect(() => setAutomation(replica, 'birthday', { on: !before, taskSettings: { askOnCompletion: { kind: 'choice', options: ['Only'] } } }))
      .toThrow(/two options/);
    expect(listAutomations(replica).automations.find(a => a.kind === 'birthday')!.on).toBe(before);
  });
});

describe('task settings an automation writes itself', () => {
  it('refuses a time of day for one that sets its own, and a question for one never completed', () => {
    expect(() => setAutomation(replica, 'moodLog', { taskSettings: { timeOfDay: 'evening' } })).toThrow(/time of day itself/);
    expect(() => setAutomation(replica, 'limitWarning', { taskSettings: { askOnCompletion: { kind: 'yesno' } } })).toThrow(/question/);
    // Clearing is always allowed.
    expect(() => setAutomation(replica, 'moodLog', { taskSettings: { timeOfDay: null } })).not.toThrow();
  });
});
