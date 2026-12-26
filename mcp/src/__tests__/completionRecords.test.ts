/**
 * What completing a task writes besides the task. The app's `completeTask` does
 * each of these in its own store, and this server had its own shorter list, so
 * a task finished through Claude logged no food, paid a per-tap target twice
 * and left the trip it dated without dates. Both now ask the same functions
 * (`completionCoins`, `supplyOrderPatch`, `catchUpLogIds`, `awayDatesFromAnswer`,
 * `finishesProject`); this checks the server really does write them.
 */
import { type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import { completeTask, reopenTask } from '../tools';
import { moveFoodEntry } from '../logTools';
import type { FoodNutrition, Task } from '../../../src/types';

let mockRaw: ShimDatabase;
jest.mock('expo-sqlite', () => {
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

let replica: ReturnType<typeof openReplica>;
let db: typeof import('../../../src/db/database');
let rewards: typeof import('../../../src/store/useRewardStore').useRewardStore;
let settings: typeof import('../../../src/store/useSettingsStore').useSettingsStore;
let projects: typeof import('../../../src/store/useProjectStore').useProjectStore;

beforeAll(() => {
  replica = openReplica(':memory:');
  db = require('../../../src/db/database');
  rewards = require('../../../src/store/useRewardStore').useRewardStore;
  settings = require('../../../src/store/useSettingsStore').useSettingsStore;
  projects = require('../../../src/store/useProjectStore').useProjectStore;
  require('../../../src/store/useCategoryStore').useCategoryStore.getState().addCategory('Home');
  mockRaw.runSync("INSERT OR REPLACE INTO settings (key, value) VALUES ('rewardsEnabled', 'true')");
  replica.refresh();
});

const noon = (daysFromToday = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
};
const task = (fields: Partial<Task>): Task => replica.createTask({ category: 'Home', ...fields } as never);
const row = (id: string): Task => db.dbGetTasksByIds([id])[0];
const rewrite = (id: string, patch: Partial<Task>): void => {
  db.dbUpdateTask({ ...row(id), ...patch });
  replica.refresh();
};
const coinsOf = (id: string) => db.dbGetAllCoinEntries().filter(e => e.taskId === id);
const foodRows = () => mockRaw.getAllSync('SELECT id, task_id FROM food_logs') as { id: string; task_id: string | null }[];
const kcal = (calorieKcal: number): FoodNutrition => ({
  basis: 'perServing', servingGrams: null, servingText: '1 cup', amounts: { calorieKcal }, portions: [], source: 'estimated', sourceId: null, recordedAt: noon(),
});
const food = (label: string, choice?: string) =>
  ({ label, recipeId: null, itemId: null, productId: null, quantity: '1 cup', grams: null, nutrition: kcal(90), ...(choice ? { choice } : {}) });

describe('the saved meal a task names', () => {
  it('is logged with the task on it, and reopening takes it back out', () => {
    const { meal } = replica.saveMeal({ name: 'Fiber', items: [food('Fiber drink')] } as never);
    const t = task({ title: 'Take fiber', logMealSlot: 'breakfast', logSavedMealId: meal.id });
    const done = completeTask(replica, t.id, {});
    expect(foodRows().filter(f => f.task_id === t.id)).toHaveLength(1);
    expect(done.spawned).toContain('"Fiber" was logged in the food log.');

    expect(reopenTask(replica, t.id).tookBack).toContain('Removed the food its completion logged: Fiber drink.');
    expect(foodRows().filter(f => f.task_id === t.id)).toHaveLength(0);
  });

  it('is left to the person when one of its foods is an either/or, and the result says so', () => {
    const { meal } = replica.saveMeal({ name: 'Usual', items: [food('Oat milk', 'milk'), food('Cow milk', 'milk')] } as never);
    const t = task({ title: 'Eat breakfast', logMealSlot: 'breakfast', logSavedMealId: meal.id });
    const done = completeTask(replica, t.id, {});
    expect(row(t.id).completed).toBe(true);
    expect(foodRows().filter(f => f.task_id === t.id)).toHaveLength(0);
    expect(done.spawned.join(' ')).toContain('"Usual" was not logged');
  });

  it('is not logged when somebody else did the task', () => {
    const { meal } = replica.saveMeal({ name: 'Shake', items: [food('Shake')] } as never);
    const t = task({ title: 'Drink the shake', logMealSlot: 'breakfast', logSavedMealId: meal.id });
    replica.markDoneByOther(t.id);
    expect(foodRows().filter(f => f.task_id === t.id)).toHaveLength(0);
  });

  it('refuses to reopen once that food is in Apple Health', () => {
    const { meal } = replica.saveMeal({ name: 'Bar', items: [food('Bar')] } as never);
    const t = task({ title: 'Eat the bar', logMealSlot: 'snack', logSavedMealId: meal.id });
    completeTask(replica, t.id, {});
    const [entry] = db.dbGetFoodLogEntriesForTask(t.id);
    db.dbUpdateFoodLogEntry({ ...entry, healthSampleIds: ['s1'] });
    expect(() => replica.reopenTask(t.id)).toThrow('in Apple Health');
    expect(row(t.id).completed).toBe(true);
  });
});

describe('coins', () => {
  it('pays a per-tap target what its taps have not already paid', () => {
    const lib = replica.lib().rewards;
    const t = task({ title: 'Pushups', dueDate: noon(), recurrenceType: 'daily', targetCount: 4, coinsPerTap: true, difficulty: 'hard', estimatedMinutes: 60 });
    for (let i = 1; i <= 3; i++) {
      const tapId = db.dbLogQuotaTap(t.id, new Date().toISOString(), 0);
      rewrite(t.id, { progressCount: i });
      rewards.getState().recordTap(t.id, tapId, lib.coinsForTap(row(t.id), i, 4), 'Pushups');
    }
    completeTask(replica, t.id, {});
    expect(coinsOf(t.id).reduce((sum, e) => sum + e.amount, 0)).toBe(lib.baseCoinsFor(t));
  });

  it('moves nothing for a block offer whose block never ran', () => {
    const declined = task({ title: 'Block A', generatedKind: 'blockOffer', generatedSourceId: '2026-12-24:r1' });
    const ticked = task({ title: 'Block B', generatedKind: 'blockOffer', generatedSourceId: '2026-12-24:r2' });
    replica.markMissed(declined.id);
    completeTask(replica, ticked.id, {});
    expect([...coinsOf(declined.id), ...coinsOf(ticked.id)].filter(e => e.amount !== 0)).toEqual([]);
  });

  it('dates the coins to when the task was done', () => {
    const t = task({ title: 'Did this yesterday', estimatedMinutes: 60 });
    completeTask(replica, t.id, { completedAt: noon(-1) });
    expect(coinsOf(t.id).map(e => e.at)).toEqual([row(t.id).completedAt]);
  });
});

describe('answers that say something about another record', () => {
  it('leaves the task open for "Maybe", and update_answer keeps the answer', () => {
    const t = task({ title: 'Ask Julia', deliverableKind: 'choice', deliverableOptions: ['Yes', 'No', 'Maybe'] });
    expect(() => completeTask(replica, t.id, { deliverableValue: 'Maybe' })).toThrow('update_answer');
    expect(row(t.id).completed).toBe(false);
    replica.updateAnswer(t.id, { answer: 'maybe' });
    expect(row(t.id)).toMatchObject({ completed: false, deliverableValue: 'Maybe' });
  });

  it('puts an order on its supply, and a decline when no number is given', () => {
    const source = task({ title: 'Replace filter', dueDate: noon(), recurrenceType: 'weekly', supplyCount: 1, supplyReorderAt: 1, supplyUnit: 'filters' });
    const order = () => task({ title: 'Order more filters', deliverableKind: 'number', generatedKind: 'supplyReorder', generatedSourceId: source.id });
    completeTask(replica, order().id, { deliverableValue: null });
    expect(row(source.id)).toMatchObject({ supplyCount: 1, supplyDeclinedAtCount: 1 });
    const done = completeTask(replica, order().id, { deliverableValue: '30' });
    expect(row(source.id)).toMatchObject({ supplyCount: 1, supplyOnOrder: 30 });
    expect(done.spawned.join(' ')).toContain('30 are on order for "Replace filter"');
  });

  it('keeps a catch-up task in the person\'s history only while it is answered and done', () => {
    const person = replica.createPerson({ name: 'Julia' } as never);
    const t = task({ title: 'Reach out to Julia', deliverableKind: 'text', generatedKind: 'reachOut', generatedSourceId: person.id });
    completeTask(replica, t.id, { deliverableValue: 'Had coffee' });
    expect(row(t.id).personIds).toEqual([person.id]);
    replica.updateAnswer(t.id, { answer: null });
    expect(row(t.id).personIds).toEqual([]);
    replica.updateAnswer(t.id, { answer: 'Had tea' });
    expect(row(t.id).personIds).toEqual([person.id]);
    reopenTask(replica, t.id);
    expect(row(t.id).personIds).toEqual([]);
  });

  it('fills the project\'s empty Leaving date, and Coming back from a range', () => {
    const project = projects.getState().createProject('Lisbon', {});
    replica.refresh();
    const t = task({ title: 'Pick dates', projectId: project.id, deliverableKind: 'dateRange', deliverableSetsAway: true });
    const done = completeTask(replica, t.id, { deliverableValue: `${new Date(2027, 2, 14, 12).toISOString()}/${new Date(2027, 2, 20, 12).toISOString()}` });
    const saved = db.dbGetAllProjects().find(p => p.id === project.id)!;
    expect([saved.awayStart, saved.awayEnd]).toEqual([new Date(2027, 2, 14, 12).toISOString(), new Date(2027, 2, 20, 12).toISOString()]);
    expect(done.spawned.join(' ')).toContain('to 2027-03-14, and Coming back to 2027-03-20');
  });
});

describe('the project a task finishes', () => {
  afterEach(() => settings.getState().setAutoCompleteProjectsOnDone(false));

  it('completes with the setting on, and reopens with the task', () => {
    settings.getState().setAutoCompleteProjectsOnDone(true);
    const project = projects.getState().createProject('Paint', {});
    replica.refresh();
    const t = task({ title: 'Paint the wall', projectId: project.id });
    const saved = () => db.dbGetAllProjects().find(p => p.id === project.id)!;
    expect(completeTask(replica, t.id, {}).spawned.join(' ')).toContain('"Paint"');
    expect(saved().completed).toBe(true);
    expect(reopenTask(replica, t.id).tookBack.join(' ')).toContain('Reopened the project "Paint"');
    expect(saved()).toMatchObject({ completed: false, completedAt: null });
  });

  it('stays complete when the person completed it themselves', () => {
    const project = projects.getState().createProject('Shelves', {});
    replica.refresh();
    const t = task({ title: 'Put up shelves', projectId: project.id });
    completeTask(replica, t.id, { completedAt: noon(-1) });
    replica.updateProject(project.id, { completed: true } as never);
    reopenTask(replica, t.id);
    expect(db.dbGetAllProjects().find(p => p.id === project.id)!.completed).toBe(true);
  });
});

describe('the rows a completion writes', () => {
  it('stops a running timer and records what it ran', () => {
    const t = task({ title: 'Timed' });
    rewrite(t.id, { timerStartedAt: new Date(Date.now() - 20 * 60_000).toISOString() });
    completeTask(replica, t.id, {});
    expect(row(t.id)).toMatchObject({ completed: true, timerStartedAt: null, timerElapsedSeconds: 0, actualMinutes: 20 });
  });

  it('completes an occurrence whose next one is already here', () => {
    const t = task({ title: 'Daily', dueDate: noon(), recurrenceType: 'daily' });
    const open = row(t.id);
    const next = completeTask(replica, t.id, {}).nextTask!;
    // A stale open copy of the row arrives from another device and wins.
    db.dbUpdateTask(open);
    replica.refresh();
    expect(completeTask(replica, t.id, {}).nextTask?.id).toBe(next.id);

    // And once that next one is done, it is left done.
    db.dbUpdateTask(open);
    rewrite(next.id, { completed: true, completedAt: noon() });
    expect(completeTask(replica, t.id, {}).nextTask).toBeNull();
    expect(row(next.id).completed).toBe(true);
  });
});

describe('a miss, and somebody else doing it', () => {
  it('refuses to miss a planned meal before its day, and says why', () => {
    const meal = task({ title: 'Eat lunch', dueDate: noon(1) });
    rewrite(meal.id, { generatedKind: 'mealSlot', generatedSourceId: 'x#lunch' });
    expect(() => replica.markMissed(meal.id)).toThrow(/planned meal whose day hasn't come yet/);
    rewrite(meal.id, { dueDate: noon() });
    replica.markMissed(meal.id);
    expect(row(meal.id).missedAt).not.toBeNull();
  });

  it('takes both for a mission, which still only the phone can complete', () => {
    const mission: Task['mission'] = { kind: 'pushups', count: 5 };
    const [missed, done] = ['Get up', 'Get up again'].map(title => task({ title }).id);
    [missed, done].forEach(id => rewrite(id, { mission }));
    expect(() => replica.completeTask(missed)).toThrow(/doing its mission/);
    replica.markMissed(missed);
    replica.markDoneByOther(done);
    expect([row(missed).missedAt, row(done).doneByOtherAt]).not.toContain(null);
  });

  it('takes a miss for a record task, and still nobody else doing it', () => {
    const { id } = task({ title: 'Record weight' });
    rewrite(id, { generatedKind: 'weighIn', generatedSourceId: 'x' });
    expect(() => replica.markDoneByOther(id)).toThrow(/answered by saving the entry/);
    replica.markMissed(id);
    expect(row(id).missedAt).not.toBeNull();
  });
});

describe('move_food_entry', () => {
  it('keeps the hold from Health and what the entry was part of', () => {
    const held = replica.logFood({ label: 'Pizza', quantity: '1 slice', amounts: { calorieKcal: 600 }, slot: null, at: new Date(), hold: true } as never);
    mockRaw.runSync("UPDATE food_logs SET saved_meal_id = 'm1', saved_meal_name = 'Pizza night', task_id = 't1' WHERE id = ?", [held.id]);
    const { moved } = moveFoodEntry(replica, held.id, noon(-1));
    const after = db.dbGetFoodLogEntry(moved.id)!;
    expect(after).toMatchObject({ savedMealId: 'm1', savedMealName: 'Pizza night', taskId: 't1' });
    expect(after.healthHeldUntil).toBeTruthy();
    expect(after.healthWritePending ?? false).toBe(false);
  });
});
