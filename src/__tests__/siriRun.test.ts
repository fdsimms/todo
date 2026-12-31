/**
 * What Siri is told, against the real stores over a real database: the words
 * are siriAnswers.test.ts's, and what these check is that the change behind
 * them happened, on the row that was named and on nothing else.
 */
import { addDays } from 'date-fns/addDays';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockDb: any;
let mockDemo = false;
const mockQueues: Record<string, unknown[]> = {};
const mockAlert = jest.fn();

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const BS = require('better-sqlite3');
  mockDb = new BS(':memory:');
  return {
    openDatabaseSync: () => ({
      execSync(sql: string) { mockDb.exec(sql); },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      runSync(sql: string, params: any[] = []) { return mockDb.prepare(sql).run(...params); },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getAllSync<T>(sql: string, params: any[] = []): T[] { return mockDb.prepare(sql).all(...params) as T[]; },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getFirstSync<T>(sql: string, params: any[] = []): T | null { return (mockDb.prepare(sql).get(...params) as T) ?? null; },
      withTransactionSync(fn: () => void) { mockDb.transaction(fn)(); },
    }),
  };
});
jest.mock('react-native', () => ({
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
  AppState: { currentState: 'background', addEventListener: () => ({ remove() {} }) },
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios },
  NativeModules: {},
  Linking: { openURL: jest.fn() },
}));
jest.mock('../utils/demoState', () => ({ ...jest.requireActual('../utils/demoState'), isDemoModeActive: () => mockDemo }));
jest.mock('../utils/widgetBridge', () => {
  const drain = (name: string) => async () => {
    const rows = mockQueues[name] ?? [];
    delete mockQueues[name];
    return rows;
  };
  const json = (name: string) => async () => JSON.stringify(await drain(name)());
  return {
    widgetBridge: () => (mockDemo ? null : {
      drainPendingAddTasks: drain('task'),
      drainPendingDoses: json('dose'),
      drainPendingDreams: json('journal'),
      drainPendingFoods: json('food'),
      drainPendingDisposals: json('disposal'),
      drainPendingShortcutActions: json('shortcut'),
    }),
  };
});
jest.mock('../navigation/navigationRef', () => ({
  navigationRef: { isReady: () => false }, runWhenReady: jest.fn(), COOK_MODE_ROUTE: 'CookMode',
  resetToKitchen: jest.fn(), resetToMood: jest.fn(), resetToToday: jest.fn(), resetToWorkouts: jest.fn(),
}));
jest.mock('../navigation/openScreen', () => ({ openScreenByName: jest.fn() }));
jest.mock('../utils/haptics', () => ({ haptics: new Proxy({}, { get: () => () => {} }) }));
jest.mock('../utils/notifications', () => new Proxy({ __esModule: true }, {
  get: (target: Record<string, unknown>, key: string) => target[key] ?? (() => Promise.resolve()),
}));

import { initDatabase } from '../db/database';
import { useCookModeStore } from '../store/useCookModeStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useJournalStore } from '../store/useJournalStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { useMoodStore } from '../store/useMoodStore';
import { usePersonNoteStore } from '../store/usePersonNoteStore';
import { usePersonStore } from '../store/usePersonStore';
import { useProjectLockStore } from '../store/useProjectLockStore';
import { useProjectStore } from '../store/useProjectStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { saveCookPosition, savedCookPosition } from '../utils/cookPosition';
import { itemsOnList } from '../utils/groceryLists';
import { answerSiri } from '../utils/siriRun';
import type { SiriReply, SiriRequest } from '../utils/siriRequests';

// A Wednesday, mid-morning: past the day reset, so the day words are its own.
const NOW = new Date(2026, 9, 14, 10, 0);

beforeAll(() => {
  initDatabase();
  const empty: Buffer = mockDb.serialize();
  // Restored for each test, so none of them reads another's rows.
  fresh = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mockDb = new (require('better-sqlite3'))(empty);
    useTaskStore.getState().initialize();
    useSettingsStore.getState().initialize();
  };
});

let fresh: () => void;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockDemo = false;
  mockAlert.mockClear();
  fresh();
  useProjectLockStore.setState({ lockedIds: [], unlocked: false });
  useCookModeStore.setState({ page: null, setup: null });
});
afterEach(() => jest.useRealTimers());

type Ask = SiriRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;
const ask = (request: Ask): Promise<SiriReply> => answerSiri({ id: 'r', ...request } as SiriRequest);
const said = async (request: Ask): Promise<string> => (await ask(request)).say;

const tasks = () => useTaskStore.getState().tasks;
const titled = (title: string) => tasks().find(t => t.title === title)!;
const today = NOW.toISOString();
const add = (title: string, draft: object = {}) => useTaskStore.getState().addTask({ title, dueDate: today, ...draft });
const dayOf = (iso: string | null) => (iso ? new Date(iso).toDateString() : null);

describe('tasks', () => {
  it('names the next one on Today and counts the rest, a pinned one first', async () => {
    expect(await said({ kind: 'nextTask' })).toBe('Nothing is left on Today.');
    add('Fold laundry');
    add('Call the bank');
    const pinned = add('Water plants');
    useTaskStore.getState().bulkTogglePin([pinned.id]);
    expect(await said({ kind: 'nextTask' })).toBe('Next is “Water plants”. There are 2 more after it.');
  });

  it('checks off the task that was named', async () => {
    add('Fold laundry');
    add('Call the bank');
    expect(await said({ kind: 'completeTask', task: 'laundry', chosen: null })).toBe('Checked off “Fold laundry”.');
    expect(titled('Fold laundry').completed).toBe(true);
    expect(titled('Call the bank').completed).toBe(false);
  });

  it('asks when two match, and takes the answer', async () => {
    const a = add('Call Mom');
    add('Call the bank');
    const reply = await ask({ kind: 'completeTask', task: 'call', chosen: null });
    expect(reply.say).toBe('Which task?');
    expect(reply.options?.map(o => o.label).sort()).toEqual(['Call Mom', 'Call the bank']);
    expect(tasks().some(t => t.completed)).toBe(false);
    expect(await said({ kind: 'completeTask', task: 'call', chosen: a.id })).toBe('Checked off “Call Mom”.');
    expect(titled('Call the bank').completed).toBe(false);
  });

  it('changes nothing for a name it can’t find, and never acts on the closest one', async () => {
    add('Dinner');
    expect(await said({ kind: 'completeTask', task: 'dinner with Sam', chosen: null }))
      .toBe('Couldn’t find a task called “dinner with Sam”, so nothing changed. The closest is “Dinner”.');
    expect(titled('Dinner').completed).toBe(false);
  });

  it('sends a task that asks something to the app, and leaves it open', async () => {
    add('Pick a paint color', { asksForDeliverable: true, deliverableKind: 'text' });
    expect(await said({ kind: 'completeTask', task: 'paint', chosen: null }))
      .toBe('“Pick a paint color” asks a question when you check it off. Answer it in dundundun.');
    expect(titled('Pick a paint color').completed).toBe(false);
  });

  it('says when a repeating task that isn’t due yet can be checked off', async () => {
    add('Pay rent', { dueDate: addDays(NOW, 3).toISOString(), recurrenceType: 'monthly', recurrenceInterval: 1 });
    expect(await said({ kind: 'completeTask', task: 'rent', chosen: null }))
      .toBe('“Pay rent” isn’t due yet. Its next day is Saturday, October 17. It can be checked off then.');
    expect(titled('Pay rent').completed).toBe(false);
  });

  it('never hears a locked project’s tasks', async () => {
    const project = useProjectStore.getState().createProject('Surprise party');
    add('Order the cake', { projectId: project!.id });
    useProjectLockStore.setState({ lockedIds: [project!.id], unlocked: true });
    expect(await said({ kind: 'nextTask' })).toBe('Nothing is left on Today.');
    expect(await said({ kind: 'completeTask', task: 'cake', chosen: null })).toContain('Couldn’t find a task called “cake”');
    expect(titled('Order the cake').completed).toBe(false);
  });

  it('logs units of a target, and finishes it on the last one', async () => {
    const water = add('Drink water', { targetCount: 4, recurrenceType: 'daily', recurrenceInterval: 1 });
    expect(await said({ kind: 'logUnit', task: 'water', amount: 1, chosen: null })).toBe('Logged one for “Drink water”. That’s 1 of 4.');
    expect(await said({ kind: 'logUnit', task: 'water', amount: 2, chosen: null })).toBe('Logged 2 for “Drink water”. That’s 3 of 4.');
    expect(await said({ kind: 'logUnit', task: 'water', amount: 1, chosen: null })).toBe('Checked off “Drink water”.');
    expect(tasks().find(t => t.id === water.id)!.completed).toBe(true);
  });

  it('refuses to count something that isn’t a target', async () => {
    add('Fold laundry');
    expect(await said({ kind: 'logUnit', task: 'laundry', amount: 1, chosen: null }))
      .toBe('“Fold laundry” doesn’t count toward a target, so nothing was logged. Say “check off” to finish it.');
    expect(titled('Fold laundry').completed).toBe(false);
  });

  it('moves a task to another day', async () => {
    add('Fold laundry');
    expect(await said({ kind: 'moveTask', task: 'laundry', when: 'tomorrow', chosen: null })).toBe('Moved “Fold laundry” to tomorrow.');
    expect(dayOf(titled('Fold laundry').dueDate)).toBe(addDays(NOW, 1).toDateString());
    expect(await said({ kind: 'moveTask', task: 'laundry', when: 'Friday at 3 PM', chosen: null }))
      .toBe('Moved “Fold laundry” to Fri, Oct 16 in the afternoon. No reminder was set for 3:00 PM. Add one in dundundun.');
    expect(titled('Fold laundry').timeSegments).toEqual(['afternoon']);
    expect(titled('Fold laundry').reminderTime).toBeNull();
  });

  it('moves nothing for a repeat or a phrase it can’t read', async () => {
    add('Fold laundry');
    expect(await said({ kind: 'moveTask', task: 'laundry', when: 'every Monday', chosen: null })).toContain('so nothing changed');
    expect(await said({ kind: 'moveTask', task: 'laundry', when: 'when I feel like it', chosen: null })).toContain('Couldn’t read “when I feel like it” as a day');
    expect(dayOf(titled('Fold laundry').dueDate)).toBe(NOW.toDateString());
  });
});

describe('adding', () => {
  it('adds to a project on a day', async () => {
    const project = useProjectStore.getState().createProject('Questions for the vet');
    expect(await said({ kind: 'addTask', title: 'Ask about the limp', project: 'vet', when: 'Friday', chosen: null }))
      .toBe('Added “Ask about the limp” to Questions for the vet for Fri, Oct 16.');
    const task = titled('Ask about the limp');
    expect(task.projectId).toBe(project!.id);
    expect(dayOf(task.dueDate)).toBe(new Date(2026, 9, 16).toDateString());
  });

  it('sets a repeat, and a reminder at a time that was said', async () => {
    expect(await said({ kind: 'addTask', title: 'Take out the bins', project: null, when: 'every Monday', chosen: null }))
      .toBe('Added “Take out the bins”, repeating every Monday.');
    expect(titled('Take out the bins')).toMatchObject({ recurrenceType: 'weekly', recurrenceDays: [1] });
    expect(await said({ kind: 'addTask', title: 'Call the bank', project: null, when: 'tomorrow at 3 PM', chosen: null }))
      .toBe('Added “Call the bank” for tomorrow afternoon. You’ll be reminded at 3:00 PM.');
    expect(new Date(titled('Call the bank').reminderTime!)).toEqual(new Date(2026, 9, 15, 15, 0));
  });

  it('adds nothing when the project or the day can’t be read', async () => {
    useProjectStore.getState().createProject('Garden');
    expect(await said({ kind: 'addTask', title: 'X', project: 'Kitchen', when: null, chosen: null })).toBe('Couldn’t find a project called “Kitchen”, so nothing changed.');
    expect(await said({ kind: 'addTask', title: 'X', project: 'Garden', when: 'soonish', chosen: null })).toContain('Couldn’t read “soonish” as a day');
    expect(tasks()).toHaveLength(0);
  });

  it('says a locked project can’t be added to without naming it', async () => {
    const project = useProjectStore.getState().createProject('Surprise party');
    useProjectLockStore.setState({ lockedIds: [project!.id], unlocked: false });
    expect(await said({ kind: 'addTask', title: 'X', project: 'party', when: null, chosen: null }))
      .toBe('Couldn’t find a project called “party”, so nothing changed. A locked project can’t be added to with Siri.');
    expect(tasks()).toHaveLength(0);
  });

  it('files a gift idea under a person, by nickname too', async () => {
    const mom = usePersonStore.getState().createPerson('Alex Rivera')!;
    usePersonStore.getState().updatePerson(mom.id, { nickname: 'Mom' });
    expect(await said({ kind: 'giftIdea', person: 'mom', idea: 'a cast iron pan', chosen: null }))
      .toBe('Added “a cast iron pan” to gift ideas for Alex Rivera.');
    expect(usePersonNoteStore.getState().notes).toMatchObject([{ personId: mom.id, kind: 'gift', text: 'a cast iron pan' }]);
  });
});

describe('health and food', () => {
  it('says when a dose was last logged, and when the next is within the limit', async () => {
    const meds = useMedicationStore.getState();
    expect(await said({ kind: 'lastDose', medicationId: null, name: 'Ibuprofen' })).toBe('No dose of Ibuprofen is logged.');
    meds.addLog({ name: 'Ibuprofen', amount: 400, unit: 'mg', at: new Date(2026, 9, 14, 8, 10) });
    expect(await said({ kind: 'lastDose', medicationId: null, name: 'ibuprofen' })).toBe('You last logged Ibuprofen today at 8:10 AM, 400 mg.');
    meds.setLimit('Ibuprofen', { minHours: 6, maxPer24h: null, notify: false });
    expect(await said({ kind: 'lastDose', medicationId: null, name: 'Ibuprofen' }))
      .toBe('You last logged Ibuprofen today at 8:10 AM, 400 mg. The next dose is within your limit at 2:10 PM.');
  });

  it('answers a nutrient against its target, and the limits when none is named', async () => {
    useFoodLogStore.getState().addEntry({
      label: 'Soup', quantity: '1 bowl', grams: null, slot: 'lunch', at: NOW,
      nutrition: {
        basis: 'perServing', servingGrams: null, servingText: '1 bowl', amounts: { sodiumMg: 900, calorieKcal: 400 },
        portions: [], source: 'manual', sourceId: null, recordedAt: NOW.toISOString(),
      },
    });
    expect(await said({ kind: 'nutrition', nutrient: 'sodium' })).toBe('You’ve logged 900mg sodium today. There’s no target set for it.');
    useSettingsStore.getState().setNutritionTargets({ sodiumMg: 2000 });
    useSettingsStore.getState().setNutritionLimits(['sodiumMg']);
    expect(await said({ kind: 'nutrition', nutrient: 'salt' })).toBe('1,100mg left. You’ve logged 900 of 2,000mg sodium today.');
    expect(await said({ kind: 'nutrition', nutrient: null })).toBe('Sodium: 1,100mg left.');
    expect(await said({ kind: 'nutrition', nutrient: 'zinc sulfate dust' })).toBe('Couldn’t find a nutrient called “zinc sulfate dust”.');
  });

  it('names what is planned for a meal', async () => {
    const recipe = useRecipeStore.getState().addRecipe('Chicken tacos')!;
    useMealPlanStore.getState().planMeal({ date: '2026-10-14', slot: 'dinner', recipeId: recipe.id, title: recipe.name });
    expect(await said({ kind: 'meal', slot: 'dinner', day: 'today' })).toBe('Dinner today is Chicken tacos.');
    expect(await said({ kind: 'meal', slot: 'dinner', day: 'tomorrow' })).toBe('Nothing is planned for dinner tomorrow.');
  });

  it('says what needs using up', async () => {
    const grocery = useGroceryStore.getState();
    expect(await said({ kind: 'useUp' })).toBe('Nothing in the pantry needs using up.');
    grocery.addToPantry('Spinach');
    const spinach = useGroceryStore.getState().items.find(i => i.name === 'Spinach')!;
    useGroceryStore.getState().setExpiresAt(spinach.id, '2026-10-15');
    expect(await said({ kind: 'useUp' })).toBe('Use Spinach by tomorrow.');
  });

  it('answers a switched-off area with where to turn it on', async () => {
    useSettingsStore.setState({ kitchenEnabled: false, workoutsEnabled: false });
    expect(await said({ kind: 'useUp' })).toBe('This needs “Groceries & meals”, which is off in Settings.');
    expect(await said({ kind: 'logSet', reps: 8, weight: null })).toBe('This needs “Workouts”, which is off in Settings.');
  });
});

describe('groceries', () => {
  const onList = () => {
    const g = useGroceryStore.getState();
    return itemsOnList(g.items, g.listEntries, g.activeListId).map(i => [i.name, i.checked]);
  };

  it('checks an item off the list that is open', async () => {
    useGroceryStore.getState().addByName('Milk');
    useGroceryStore.getState().addByName('Eggs');
    expect(await said({ kind: 'gotGrocery', item: 'the milk', chosen: null })).toBe('Checked off Milk. 1 left on the list.');
    expect(onList()).toEqual(expect.arrayContaining([['Milk', true], ['Eggs', false]]));
    expect(await said({ kind: 'gotGrocery', item: 'milk', chosen: null })).toBe('Milk is already checked off.');
    expect(await said({ kind: 'gotGrocery', item: 'eggs', chosen: null })).toBe('Checked off Eggs. That’s everything on the list.');
  });

  it('settles an either/or, as checking one in the app does', async () => {
    useGroceryStore.getState().addByName('Apples', { name: 'Apples', quantity: null, choiceGroup: 'Fruit' });
    useGroceryStore.getState().addByName('Pears', { name: 'Pears', quantity: null, choiceGroup: 'Fruit' });
    expect(await said({ kind: 'gotGrocery', item: 'pears', chosen: null }))
      .toBe('Checked off Pears. The other options came off the list. That’s everything on the list.');
    expect(onList()).toEqual([['Pears', true]]);
  });
});

describe('cooking', () => {
  function soup() {
    const recipes = useRecipeStore.getState();
    const recipe = recipes.addRecipe('Tomato soup')!;
    recipes.addIngredient(recipe.id, '2 cups flour');
    recipes.addStep(recipe.id, 'Chop the onions.');
    recipes.addStep(recipe.id, 'Simmer the soup.');
    return recipe.id;
  }

  it('says so when nothing is being cooked', async () => {
    soup();
    expect(await said({ kind: 'cookStep', move: 'next' })).toBe('Nothing is being cooked. Open a recipe in dundundun and start cook mode.');
    expect(await said({ kind: 'cookAmount', ingredient: 'flour' })).toContain('Nothing is being cooked.');
  });

  it('moves the place kept for a cook whose page is closed', async () => {
    const id = soup();
    useRecipeStore.getState().startCookTimer(id);
    saveCookPosition(id, { rawIndex: -1, finished: false, gathered: ['x'] });
    expect(await said({ kind: 'cookStep', move: 'next' })).toBe('Step 1 of 2. Chop the onions.');
    expect(await said({ kind: 'cookStep', move: 'next' })).toBe('Step 2 of 2. Simmer the soup.');
    expect(await said({ kind: 'cookStep', move: 'repeat' })).toBe('Step 2 of 2. Simmer the soup.');
    expect(savedCookPosition(id)).toMatchObject({ rawIndex: 1, finished: false, gathered: ['x'] });
    expect(await said({ kind: 'cookStep', move: 'next' })).toBe('That was the last step of Tomato soup.');
    expect(savedCookPosition(id)).toMatchObject({ finished: true });
    expect(await said({ kind: 'cookStep', move: 'back' })).toBe('Step 2 of 2. Simmer the soup.');
    expect(await said({ kind: 'cookAmount', ingredient: 'flour' })).toBe('flour: 2 cups.');
    expect(await said({ kind: 'cookAmount', ingredient: 'saffron' })).toBe('Couldn’t find “saffron” in the ingredients.');
  });

  it('moves the page itself while it is open', async () => {
    const id = soup();
    const move = jest.fn(() => ({ rawIndex: 1, finished: false }));
    useCookModeStore.setState({ page: { recipeId: id, place: () => ({ rawIndex: 0, finished: false }), move } });
    expect(await said({ kind: 'cookStep', move: 'repeat' })).toBe('Step 1 of 2. Chop the onions.');
    expect(move).not.toHaveBeenCalled();
    expect(await said({ kind: 'cookStep', move: 'next' })).toBe('Step 2 of 2. Simmer the soup.');
    expect(move).toHaveBeenCalledWith('next');
    expect(savedCookPosition(id)).toBeNull();
  });
});

describe('workouts', () => {
  beforeEach(() => useSettingsStore.setState({ workoutsEnabled: true }));

  const start = (exerciseId: string) => {
    const workouts = useWorkoutStore.getState();
    const session = workouts.startSession();
    if (typeof session === 'string') throw new Error(session);
    workouts.addSessionExercise(session.id, exerciseId);
    useWorkoutStore.getState().addPlannedSet(session.id, exerciseId);
    return () => useWorkoutStore.getState().setsBySession[session.id];
  };

  it('needs a workout going', async () => {
    expect(await said({ kind: 'logSet', reps: 8, weight: 60 })).toBe('No workout is going. Start one in dundundun.');
  });

  it('logs the next set with the numbers said, then names the one after', async () => {
    useSettingsStore.setState({ workoutUnit: 'kg' });
    const sets = start('lib:barbell-bench-press');
    const reply = await said({ kind: 'logSet', reps: 8, weight: 60 });
    expect(reply).toMatch(/^Barbell bench press is done: 60 kg × 8\. Next is Barbell bench press, set 2 of 2/);
    expect(sets()[0]).toMatchObject({ reps: 8, weightKg: 60 });
    expect(sets()[0].completedAt).not.toBeNull();
    expect(sets()[1].completedAt).toBeNull();
    expect(await said({ kind: 'logSet', reps: null, weight: null })).toMatch(/That was the last set\.$/);
    expect(await said({ kind: 'logSet', reps: 8, weight: 60 })).toBe('Every set in this workout is done.');
  });

  it('keeps one dumbbell’s weight when the pair is what’s typed', async () => {
    useSettingsStore.setState({ workoutUnit: 'kg', dumbbellEntry: 'pair' });
    const sets = start('lib:dumbbell-bench-press');
    expect(await said({ kind: 'logSet', reps: 10, weight: 40 })).toMatch(/^Dumbbell bench press is done: 40 kg × 10\./);
    expect(sets()[0].weightKg).toBe(20);
  });

  it('refuses a number the exercise has no place for', async () => {
    const sets = start('lib:plank');
    expect(await said({ kind: 'logSet', reps: 8, weight: null })).toBe('Plank isn’t logged with reps, so nothing was logged.');
    expect(sets()[0].completedAt).toBeNull();
  });
});

describe('what an intent queued', () => {
  const at = NOW.toISOString();

  it('applies the queue and says what it saved', async () => {
    mockQueues.task = ['Buy stamps'];
    expect(await said({ kind: 'capture', queue: 'task' })).toBe('Added “Buy stamps”.');
    expect(titled('Buy stamps')).toBeTruthy();

    useMedicationStore.getState().addLog({ name: 'Ibuprofen', amount: 400, unit: 'mg', at: new Date(2026, 9, 13, 8, 0) });
    mockQueues.dose = [{ id: 'ibuprofen', name: 'Ibuprofen', at }];
    expect(await said({ kind: 'capture', queue: 'dose' })).toBe('Logged Ibuprofen, 400 mg.');
    expect(useMedicationStore.getState().logs).toHaveLength(2);

    mockQueues.journal = [{ kind: 'journal', text: 'Slept well', at }];
    expect(await said({ kind: 'capture', queue: 'journal' })).toBe('Saved to your journal.');
    mockQueues.journal = [{ text: 'A boat', at }];
    expect(await said({ kind: 'capture', queue: 'journal' })).toBe('Saved your dream.');
    expect(useJournalStore.getState().entries).toHaveLength(2);

    mockQueues.shortcut = [{ kind: 'grocery', value: 'Oat milk', at }];
    expect(await said({ kind: 'capture', queue: 'shortcut' })).toBe('Added Oat milk to your grocery list.');
    mockQueues.shortcut = [{ kind: 'water', count: 2, at }];
    expect(await said({ kind: 'capture', queue: 'shortcut' })).toMatch(/^Logged .+ of water\. That’s .+ today\.$/);
    mockQueues.shortcut = [{ kind: 'mood', value: '4', at }];
    expect(await said({ kind: 'capture', queue: 'shortcut' })).toBe('Logged your mood.');
    expect(useMoodStore.getState().logs).toHaveLength(1);
  });

  it('marks something in the pantry, and says so when it isn’t there', async () => {
    useGroceryStore.getState().addByName('Bananas');
    mockQueues.disposal = [{ id: '', name: 'Bananas', outcome: 'spoiled' }];
    expect(await said({ kind: 'capture', queue: 'disposal' })).toBe('Marked Bananas as gone bad.');
    mockQueues.disposal = [{ id: '', name: 'Papaya', outcome: 'usedUp' }];
    expect(await said({ kind: 'capture', queue: 'disposal' })).toBe('Couldn’t find Papaya in the pantry, so nothing changed.');
  });

  it('leaves the words to Siri when another drain got there first', async () => {
    expect(await said({ kind: 'capture', queue: 'dose' })).toBe('');
  });

  it('answers a meal without an alert', async () => {
    mockQueues.food = [{ text: 'Two eggs and toast', at }];
    expect(await said({ kind: 'capture', queue: 'food' })).toBe('Saved. Check it on the Food log screen to finish logging it.');
    expect(mockAlert).not.toHaveBeenCalled();
  });
});

describe('what it won’t do', () => {
  it('changes nothing in demo mode, and leaves a capture queued', async () => {
    add('Fold laundry');
    mockDemo = true;
    mockQueues.task = ['Buy stamps'];
    expect(await said({ kind: 'completeTask', task: 'laundry', chosen: null })).toContain('is in demo mode, so nothing changed');
    expect(await said({ kind: 'nextTask' })).toContain('is in demo mode');
    expect(await said({ kind: 'capture', queue: 'task' })).toContain('is added when you exit demo mode');
    expect(mockQueues.task).toEqual(['Buy stamps']);
    expect(titled('Fold laundry').completed).toBe(false);
    delete mockQueues.task;
  });

  it('answers a request it can’t read, and one that fails', async () => {
    expect(await said({ kind: 'unknown' })).toBe('dundundun couldn’t read that, so nothing changed.');
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const spy = jest.spyOn(useTaskStore.getState(), 'visibleTasks').mockImplementation(() => { throw new Error('x'); });
    expect(await said({ kind: 'nextTask' })).toBe('Something went wrong in dundundun. Open it to see what changed.');
    spy.mockRestore();
    error.mockRestore();
  });
});
