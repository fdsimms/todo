import { sameMealPlanEntries, useMealPlanStore } from '../store/useMealPlanStore';
import {
  dbGetMealPlanEntries,
  dbInsertMealPlanEntry,
  dbUpdateMealPlanEntry,
  dbUpdateMealCalendarLink,
  dbDeleteMealPlanEntry,
  dbPurgeOldMealPlanEntries,
  dbGetMealPlanAddedToList,
  dbSetMealPlanAddedToList,
  dbGetMealPlanEntry,
  dbGetMealPlanEntriesForRecipe,
  dbGetAllWeekPoolEntries,
  dbInsertWeekPoolEntry,
  dbDeleteWeekPoolEntry,
  dbUpdateWeekPoolEntry,
} from '../db/database';
import type { GroceryItem, MealPlanEntry, MealSlot, Recipe, Task } from '../types';
import { useGroceryStore } from '../store/useGroceryStore';
import { groceryNameKey } from '../utils/groceryParse';
import { mealSlotSourceId, mealSlotTaskDraft } from '../utils/mealSlotTasks';
import { dayKeyOf, dayKeyToDate } from '../utils/dateUtils';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

jest.mock('../db/database', () => ({
  dbGetMealPlanEntries: jest.fn().mockReturnValue([]),
  dbGetMealPlanEntriesForRecipe: jest.fn().mockReturnValue([]),
  dbGetMealPlanEntry: jest.fn().mockReturnValue(null),
  dbInsertMealPlanEntry: jest.fn(),
  dbUpdateMealPlanEntry: jest.fn(),
  // The post-sync reconcile's write: the link columns only, stamp kept.
  dbUpdateMealCalendarLink: jest.fn(),
  dbDeleteMealPlanEntry: jest.fn(),
  dbPurgeOldMealPlanEntries: jest.fn().mockReturnValue(0),
  // The weekly pool (WeekPoolEntry): rows the store holds in memory.
  dbGetAllWeekPoolEntries: jest.fn().mockReturnValue([]),
  dbInsertWeekPoolEntry: jest.fn(),
  dbUpdateWeekPoolEntry: jest.fn(),
  dbDeleteWeekPoolEntry: jest.fn(),
  dbPurgeOldWeekPoolEntries: jest.fn().mockReturnValue(0),
  dbGetMealPlanAddedToList: jest.fn().mockReturnValue({}),
  dbSetMealPlanAddedToList: jest.fn(),
  // The real grocery store is driven below, and a cooking now writes to it —
  // marking what it used as opened. Nothing here asserts the row hit SQLite,
  // only what the store holds afterwards.
  dbUpdateGroceryItem: jest.fn(),
  // Runs the body straight through: the grocery store batches its bulk writes
  // into one transaction, and what the tests below check is the writes.
  dbTransaction: jest.fn((fn: () => void) => fn()),
  // #2950's launch backfill: the ids of the rows the write filled.
  dbFillMealCalendarExternalIds: jest.fn().mockReturnValue([]),
}));

// mealCookTasks defaults on, matching the real store — so every test here runs
// with cook-task reconciliation live rather than only the ones that opt in.
let mockMealCookTasks = true;
let mockMealsOnToday = 'inline';
// "Usually cooking for" (#2910); 0 is not set, the default.
let mockHouseholdServings = 0;
// mealCalendarId defaults to null, also matching the real store: the calendar
// mirror is off until a calendar is picked, so only the tests that opt in run
// with it live.
let mockMealCalendarId: string | null = null;
// Defaults to all three, matching the real store's shipped default.
let mockMealPlanNudgeSlots: MealSlot[] = ['breakfast', 'lunch', 'dinner'];
// Mocked for the same reason the task store below is: this suite is about what
// the meal plan asks of its collaborators, and the one path here that creates a
// task (setCookTask(true)) makes sure its category exists first — which is the
// real store's job, tested in useCategoryStore's own suite.
jest.mock('../store/useCategoryStore', () => ({
  ensureGeneratedTaskCategory: jest.fn(),
  useCategoryStore: { getState: () => ({ categories: [], addCategory: jest.fn() }) },
}));

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({
      dayResetTime: '00:00',
      get mealPlanNudgeSlots() { return mockMealPlanNudgeSlots; },
      get mealCookTasks() { return mockMealCookTasks; },
      kitchenEnabled: true,
      get mealsOnToday() { return mockMealsOnToday; },
      get householdServings() { return mockHouseholdServings; },
      get mealCalendarId() { return mockMealCalendarId; },
    }),
  },
}));

// useMealPlanStore reaches calendarSync.ts (a real react-native import) both
// directly, for the delete on a vanishing meal, and via mealCalendarSync.ts —
// same reason useTaskStore.test.ts and useDemoStore.test.ts mock it.
const mockDeleteCalendarEvent = jest.fn().mockResolvedValue(undefined);
const mockCreateAllDayEvent = jest.fn().mockResolvedValue('evt-new');
// Hands back the id it was given, which is what EventKit reports for an event
// rewritten in place (and moved, #2949, when the calendar changed).
const mockMoveAllDayEvent = jest.fn((id: string) => Promise.resolve(id));
let mockCalendarPermission = 'granted';
// Whether a local id still names its event here: yes unless a test says not.
const mockEventExists = jest.fn((_id: string) => Promise.resolve(true));
jest.mock('../utils/calendarSync', () => ({
  getCalendarPermission: () => Promise.resolve(mockCalendarPermission),
  calendarEventExists: (id: string) => mockEventExists(id),
  deleteCalendarEvent: (...args: unknown[]) => mockDeleteCalendarEvent(...args),
  createAllDayEvent: (...args: unknown[]) => mockCreateAllDayEvent(...args),
  moveAllDayEvent: (...args: unknown[]) => mockMoveAllDayEvent(...(args as [string])),
}));
// #2950: the native module that reads an event's calendar server id, and finds
// an event by one. No server ids and no matches unless a test says so.
const mockExternalIds = jest.fn((_ids: string[]) => Promise.resolve({} as Record<string, string>));
const mockEventsWithExternalId = jest.fn((_id: string) => Promise.resolve([] as unknown[]));
jest.mock('todo-eventkit-bridge', () => ({
  externalIdentifiers: (ids: string[]) => mockExternalIds(ids),
  eventsWithExternalIdentifier: (id: string) => mockEventsWithExternalId(id),
}));

// useGroceryStore (real, below) imports these unconditionally for
// startTrip/endTrip — same expo-notifications-in-node problem the task store
// mock above exists for.
jest.mock('../utils/notifications', () => ({
  scheduleTripReminder: jest.fn().mockResolvedValue(undefined),
  cancelTripReminder: jest.fn().mockResolvedValue(undefined),
}));

// The task store is mocked rather than driven for real: this suite is about
// what the meal plan *asks* of it, and the real one drags expo-notifications
// into a node environment. The other side of the link — a completion actually
// stamping cookedAt — is covered against the real stores in
// useTaskStore.test.ts.
const mockTaskState = {
  tasks: [] as Task[],
  addTask: jest.fn((draft: Partial<Task>) => {
    const task = { id: `t-${mockTaskState.tasks.length + 1}`, completed: false, archived: false, ...draft } as Task;
    mockTaskState.tasks.push(task);
    return task;
  }),
  // The options param is unused by the mock but declared, so a test can assert
  // what was passed — reconcileCookTask has to opt out of postpone counting.
  updateTask: jest.fn((
    id: string,
    updates: Partial<Task>,
    _options?: { scope?: 'occurrence' | 'series'; skipPostponeCount?: boolean },
  ) => {
    mockTaskState.tasks = mockTaskState.tasks.map(t => (t.id === id ? { ...t, ...updates } : t));
  }),
  deleteTask: jest.fn((id: string) => {
    mockTaskState.tasks = mockTaskState.tasks.filter(t => t.id !== id);
  }),
  setLastAction: jest.fn(),
  syncMealStripCoins: jest.fn(),
  requestAutoComplete: jest.fn(),
  completeTask: jest.fn((id: string) => {
    mockTaskState.tasks = mockTaskState.tasks.map(t => (t.id === id ? { ...t, completed: true } : t));
  }),
  uncompleteTask: jest.fn((id: string) => {
    mockTaskState.tasks = mockTaskState.tasks.map(t => (t.id === id ? { ...t, completed: false } : t));
  }),
};
const mockOfferMealLog = jest.fn();
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => mockTaskState },
  offerMealLog: (...args: unknown[]) => mockOfferMealLog(...args),
}));

const mockRecipeNameKey = (name: string): string =>
  jest.requireActual('../utils/recipeUtils').recipeNameKey(name);

// Mutable, so the cooked-offer tests below can put a recipe behind an entry —
// the offer is computed from the cooked recipe's ingredient lines.
const mockRecipeState = {
  recipes: [] as Recipe[],
  // Off by default, which is "the list hasn't loaded": nothing reads a recipe
  // as deleted until it has (see recipeIsGone), so the many tests here that
  // plan against a bare 'r1' keep planning a recipe. The ones about a deleted
  // recipe switch it on.
  initialized: false,
  markCooked: jest.fn(),
  restoreCookStats: jest.fn(),
  stopCookTimer: jest.fn(),
  stopPrepTimer: jest.fn(),
  cookTimerSnapshot: jest.fn((): unknown => null),
  restoreCookTimers: jest.fn(),
  setUpNext: jest.fn(),
  // A name-only recipe, refused on a taken name the way the real store is, so
  // saveEntryAsRecipe's two branches are both reachable.
  addRecipe: jest.fn((name: string): Recipe | null => {
    const nameKey = mockRecipeNameKey(name);
    if (!nameKey || mockRecipeState.recipes.some(r => r.nameKey === nameKey)) return null;
    const created = { id: `r-new-${nameKey}`, name: name.trim(), nameKey, servings: null } as unknown as Recipe;
    mockRecipeState.recipes.push(created);
    return created;
  }),
};
jest.mock('../store/useRecipeStore', () => ({
  useRecipeStore: { getState: () => mockRecipeState },
}));

// The leftover store decides whether a planned leftover still wants its use-up
// task (its own suite covers that); this suite is about which leftovers a slot
// change asks it about (#2932). Mocked too because the real one reaches the
// Health bridge at import.
const mockReconcileLeftoverUseUpTask = jest.fn();
const mockAskFinishLeftover = jest.fn();
jest.mock('../store/useLeftoverStore', () => ({
  useLeftoverStore: {
    getState: () => ({ reconcileLeftoverUseUpTask: mockReconcileLeftoverUseUpTask, askFinishLeftover: mockAskFinishLeftover }),
  },
}));

/** The live cook task for an entry, as the store's own helpers find it. */
const cookTaskFor = (entryId: string) =>
  mockTaskState.tasks.find(t => t.generatedSourceId === entryId && !t.completed);

let seq = 0;
function entry(
  date: string,
  slot: MealSlot,
  overrides: Partial<MealPlanEntry> = {}
): MealPlanEntry {
  seq += 1;
  return {
    id: `m-${seq}`,
    date,
    slot,
    recipeId: null,
    title: `Meal ${seq}`,
    sortOrder: 1,
    createdAt: localIso('2026-01-01T00:00'),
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

const getEntries = () => useMealPlanStore.getState().entries;

/** Loads the week of 3–9 Aug 2026 with whatever rows the db is pretending to hold. */
function loadWeek(rows: MealPlanEntry[] = []) {
  (dbGetMealPlanEntries as jest.Mock).mockReturnValue(rows);
  useMealPlanStore.getState().loadRange('2026-08-03', '2026-08-09');
  (dbGetMealPlanEntries as jest.Mock).mockReturnValue([]);
}

beforeEach(() => {
  jest.clearAllMocks();
  seq = 0;
  mockMealCookTasks = true;
  mockHouseholdServings = 0;
  mockMealCalendarId = null;
  mockCalendarPermission = 'granted';
  mockMealPlanNudgeSlots = ['breakfast', 'lunch', 'dinner'];
  mockCreateAllDayEvent.mockResolvedValue('evt-new');
  mockMoveAllDayEvent.mockImplementation((id: string) => Promise.resolve(id));
  mockTaskState.tasks = [];
  (dbGetMealPlanEntries as jest.Mock).mockReturnValue([]);
  (dbGetMealPlanEntry as jest.Mock).mockReturnValue(null);
  (dbPurgeOldMealPlanEntries as jest.Mock).mockReturnValue(0);
  (dbGetMealPlanAddedToList as jest.Mock).mockReturnValue({});
  mockRecipeState.recipes = [];
  mockRecipeState.initialized = false;
  (dbGetMealPlanEntriesForRecipe as jest.Mock).mockReturnValue([]);
  useGroceryStore.setState({ items: [], listEntries: [] });
  (dbGetAllWeekPoolEntries as jest.Mock).mockReturnValue([]);
  useMealPlanStore.setState({
    entries: [], pool: [], rangeStart: null, rangeEnd: null, addedToListAt: {}, initialized: false,
    lastAction: null, undoStack: [], redoStack: [],
    cookRecap: null, plannedSlotCounts: {}, cookingCounts: null, cookHistory: null,
  });
});

// ─── Fixtures for the post-cook recap ──────────────────────────────────────
//
// Only the handful of fields the recap's own pipeline reads
// (plannedIngredientsForRecipe → classifyPlanned → consumedRows); cast rather
// than filled out, since this suite is about which cook paths raise an offer
// and the shapes themselves are pinned in mealPlanGroceries.test.ts.

function recipeWith(name: string, ingredientNames: string[]): Recipe {
  return {
    id: `r-${name}`,
    name,
    ingredients: ingredientNames.map((n, i) => ({
      id: `${name}-i${i}`, name: n, nameKey: groceryNameKey(n),
      quantity: '', aisle: null, prep: null, purpose: null, section: null, choiceGroup: null,
    })),
    emptySections: [],
    emptyStepSections: [],
    components: [],
  } as unknown as Recipe;
}

/** A catalog row the pantry claims you have — an explicit, unexpired "Got it". */
function onHand(name: string): GroceryItem {
  return {
    id: `g-${name}`,
    name,
    nameKey: groceryNameKey(name),
    onList: false,
    checked: false,
    isStaple: false,
    purchaseCount: 0,
    onHandUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  } as unknown as GroceryItem;
}

describe('refreshPlannedSlotCounts', () => {
  const counts = () => useMealPlanStore.getState().plannedSlotCounts;

  it('counts each asked-for day out of three, from the database rather than the window', () => {
    // Nothing is loaded — which is the normal state for the week a nudge asks
    // about, since it fires for the week *after* the one on screen.
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-11', 'breakfast'),
      entry('2026-08-11', 'dinner'),
      entry('2026-08-12', 'dinner'),
    ]);

    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-11', '2026-08-12', '2026-08-13']);

    expect(counts()).toEqual({ '2026-08-11': 2, '2026-08-12': 1, '2026-08-13': 0 });
    expect(useMealPlanStore.getState().entries).toEqual([]); // window untouched
  });

  it('reads the whole span in one query', () => {
    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-13', '2026-08-11', '2026-08-16']);

    expect(dbGetMealPlanEntries).toHaveBeenCalledTimes(1);
    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-08-11', '2026-08-16');
  });

  it('leaves the loaded window alone', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-11', 'lunch')]);

    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-11']);

    expect(useMealPlanStore.getState().rangeStart).toBe('2026-08-03');
    expect(useMealPlanStore.getState().entries).toHaveLength(1);
    expect(useMealPlanStore.getState().entries[0].date).toBe('2026-08-05');
  });

  it('drops days that stop being asked about', () => {
    useMealPlanStore.setState({ plannedSlotCounts: { '2026-08-04': 3 } });

    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-11']);

    expect(counts()).toEqual({ '2026-08-11': 0 });
  });

  it('clears the map when nothing is asking any more', () => {
    useMealPlanStore.setState({ plannedSlotCounts: { '2026-08-11': 2 } });

    useMealPlanStore.getState().refreshPlannedSlotCounts([]);

    expect(counts()).toEqual({});
    expect(dbGetMealPlanEntries).not.toHaveBeenCalled();
  });

  it('counts only the meals mealPlanNudgeSlots names', () => {
    mockMealPlanNudgeSlots = ['dinner'];
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-11', 'breakfast'),
      entry('2026-08-11', 'dinner'),
    ]);

    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-11']);

    expect(counts()).toEqual({ '2026-08-11': 1 });
  });

  it('keeps the same object when the counts have not changed', () => {
    // It's wired to something that fires often (every change to the loaded
    // window, plus every focus), so an unrelated meal moving must not
    // re-render a stack of seven rows.
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-11', 'dinner')]);
    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-11']);
    const first = counts();

    useMealPlanStore.getState().refreshPlannedSlotCounts(['2026-08-11']);

    expect(counts()).toBe(first);
  });
});

describe('refreshCookingCounts', () => {
  const window = { startKey: '2026-07-15', endKey: '2026-08-13', todayKey: '2026-08-13' };
  const cooked = (date: string, slot: MealSlot = 'dinner') =>
    entry(date, slot, { cookedAt: `${date}T19:00:00.000Z` });

  it('is null until something asks — an absent count is not a zero', () => {
    expect(useMealPlanStore.getState().cookingCounts).toBeNull();
  });

  it('counts the window out of the database rather than the loaded week', () => {
    // The window MealPlanScreen has open is a different week entirely, which is
    // the normal case for a hidden tab asking about a rolling month.
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      cooked('2026-08-10'),
      entry('2026-08-11', 'dinner'),
      cooked('2026-08-12'),
    ]);

    useMealPlanStore.getState().refreshCookingCounts(window);

    expect(useMealPlanStore.getState().cookingCounts).toEqual({
      days: 30,
      daysCooked: 2,
      planned: 3,
      plannedCooked: 2,
    });
    expect(dbGetMealPlanEntries).toHaveBeenLastCalledWith('2026-07-15', '2026-08-13');
  });

  it('leaves the loaded window alone', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);

    useMealPlanStore.getState().refreshCookingCounts(window);

    expect(useMealPlanStore.getState().rangeStart).toBe('2026-08-03');
    expect(useMealPlanStore.getState().entries).toHaveLength(1);
    expect(useMealPlanStore.getState().entries[0].date).toBe('2026-08-05');
  });

  it('keeps the same object when nothing moved', () => {
    // Wired to a screen focus, so a revisit that changes nothing must not
    // re-render the section.
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);
    useMealPlanStore.getState().refreshCookingCounts(window);
    const first = useMealPlanStore.getState().cookingCounts;

    useMealPlanStore.getState().refreshCookingCounts(window);

    expect(useMealPlanStore.getState().cookingCounts).toBe(first);
  });

  it('picks up a meal marked cooked since the last read', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-10', 'dinner')]);
    useMealPlanStore.getState().refreshCookingCounts(window);
    expect(useMealPlanStore.getState().cookingCounts!.plannedCooked).toBe(0);

    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);
    useMealPlanStore.getState().refreshCookingCounts(window);

    expect(useMealPlanStore.getState().cookingCounts!.plannedCooked).toBe(1);
  });

  it('goes back to null on initialize, rather than describing a swapped-out database', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);
    useMealPlanStore.getState().refreshCookingCounts(window);
    expect(useMealPlanStore.getState().cookingCounts).not.toBeNull();

    useMealPlanStore.getState().initialize();

    expect(useMealPlanStore.getState().cookingCounts).toBeNull();
  });
});

describe('refreshCookHistory', () => {
  const cooked = (date: string, slot: MealSlot = 'dinner') =>
    entry(date, slot, { cookedAt: `${date}T19:00:00.000Z` });

  it('is null until something asks — an absent history is not an empty one', () => {
    expect(useMealPlanStore.getState().cookHistory).toBeNull();
  });

  it('keeps the cooked rows and drops the merely planned ones', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      cooked('2026-08-10'),
      entry('2026-08-11', 'dinner'),
      cooked('2026-08-12'),
    ]);

    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');

    expect(useMealPlanStore.getState().cookHistory!.map(e => e.date)).toEqual([
      '2026-08-10',
      '2026-08-12',
    ]);
    expect(dbGetMealPlanEntries).toHaveBeenLastCalledWith('2026-02-14', '2026-08-13');
  });

  it('leaves the loaded window alone', () => {
    // The whole point of the separate read: the Logbook asks about six months
    // on a tab that stays mounted, and must not clobber the week Meal plan has
    // open (see the note on `cookHistory`).
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-03-10')]);

    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');

    expect(useMealPlanStore.getState().rangeStart).toBe('2026-08-03');
    expect(useMealPlanStore.getState().entries).toHaveLength(1);
    expect(useMealPlanStore.getState().entries[0].date).toBe('2026-08-05');
  });

  it('keeps the same array when nothing moved', () => {
    // Wired to a screen focus, so a revisit that changes nothing must not
    // re-render the list.
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');
    const first = useMealPlanStore.getState().cookHistory;

    // A fresh read allocates fresh row objects, so identity alone would never
    // match — the guard compares what a row is built from.
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      { ...cooked('2026-08-10'), id: first![0].id, title: first![0].title },
    ]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');

    expect(useMealPlanStore.getState().cookHistory).toBe(first);
  });

  it('picks up a meal marked cooked since the last read', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-10', 'dinner')]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');
    expect(useMealPlanStore.getState().cookHistory).toEqual([]);

    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');

    expect(useMealPlanStore.getState().cookHistory).toHaveLength(1);
  });

  it('notices a renamed meal, which only the title compare can catch', () => {
    const row = cooked('2026-08-10');
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([row]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');

    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([{ ...row, title: 'Takeout curry' }]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');

    expect(useMealPlanStore.getState().cookHistory![0].title).toBe('Takeout curry');
  });

  it('goes back to null on initialize, rather than describing a swapped-out database', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([cooked('2026-08-10')]);
    useMealPlanStore.getState().refreshCookHistory('2026-02-14', '2026-08-13');
    expect(useMealPlanStore.getState().cookHistory).not.toBeNull();

    useMealPlanStore.getState().initialize();

    expect(useMealPlanStore.getState().cookHistory).toBeNull();
  });
});

describe('loadRange', () => {
  it('reads only the window asked for', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);

    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-08-03', '2026-08-09');
    expect(getEntries()).toHaveLength(1);
    expect(useMealPlanStore.getState().rangeStart).toBe('2026-08-03');
    expect(useMealPlanStore.getState().rangeEnd).toBe('2026-08-09');
  });

  it('puts what it loaded into reading order', () => {
    loadWeek([
      entry('2026-08-05', 'dinner'),
      entry('2026-08-05', 'breakfast'),
      entry('2026-08-04', 'dinner'),
    ]);

    expect(getEntries().map(e => [e.date, e.slot])).toEqual([
      ['2026-08-04', 'dinner'],
      ['2026-08-05', 'breakfast'],
      ['2026-08-05', 'dinner'],
    ]);
  });

  it('replaces the previous window rather than accumulating', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-12', 'dinner')]);
    useMealPlanStore.getState().loadRange('2026-08-10', '2026-08-16');

    expect(getEntries().map(e => e.date)).toEqual(['2026-08-12']);
  });

  // The screen re-reads its week on every return to it, and the read builds
  // fresh rows each time; handing those over unchecked re-rendered the week.
  it('keeps the rows it holds when a re-read of the same week finds the same rows', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);
    const held = getEntries();

    loadWeek([{ ...dinner }]);
    expect(getEntries()).toBe(held);
  });

  it('takes the re-read when a row changed', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);
    const held = getEntries();

    loadWeek([{ ...dinner, title: 'Tacos' }]);
    expect(getEntries()).not.toBe(held);
    expect(getEntries()[0].title).toBe('Tacos');
  });
});

describe('sameMealPlanEntries', () => {
  it('compares rows by contents, in order', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'lunch');
    expect(sameMealPlanEntries([a, b], [{ ...a }, { ...b }])).toBe(true);
    expect(sameMealPlanEntries([a, b], [b, a])).toBe(false);
    expect(sameMealPlanEntries([a], [{ ...a, cookedAt: localIso('2026-08-05T19:00') }])).toBe(false);
    expect(sameMealPlanEntries([a], [])).toBe(false);
  });
});

describe('entriesForDayLive', () => {
  it('reads the loaded window rather than going to disk, for a day inside it', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockClear();

    const result = useMealPlanStore.getState().entriesForDayLive('2026-08-05');

    expect(result).toHaveLength(1);
    expect(dbGetMealPlanEntries).not.toHaveBeenCalled();
  });

  it('falls through to SQLite for a day outside the loaded window', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-09-01', 'lunch')]);

    const result = useMealPlanStore.getState().entriesForDayLive('2026-09-01');

    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-09-01', '2026-09-01');
    expect(result.map(e => e.slot)).toEqual(['lunch']);
  });

  it('goes to SQLite for any day before anything has been loaded', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-05', 'breakfast')]);

    const result = useMealPlanStore.getState().entriesForDayLive('2026-08-05');

    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-08-05', '2026-08-05');
    expect(result).toHaveLength(1);
  });
});

describe('entriesInRangeLive', () => {
  it('filters the loaded window when it holds the whole range', () => {
    loadWeek([entry('2026-08-04', 'dinner'), entry('2026-08-07', 'lunch')]);
    (dbGetMealPlanEntries as jest.Mock).mockClear();

    const result = useMealPlanStore.getState().entriesInRangeLive('2026-08-05', '2026-08-09');

    expect(result.map(e => e.date)).toEqual(['2026-08-07']);
    expect(dbGetMealPlanEntries).not.toHaveBeenCalled();
  });

  it('reads SQLite for a range reaching past the window, and leaves the window alone', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-20', 'lunch')]);

    const result = useMealPlanStore.getState().entriesInRangeLive('2026-08-01', '2026-09-11');

    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-08-01', '2026-09-11');
    expect(result.map(e => e.date)).toEqual(['2026-08-20']);
    expect(useMealPlanStore.getState().rangeStart).toBe('2026-08-03');
    expect(getEntries().map(e => e.date)).toEqual(['2026-08-05']);
  });
});

describe('initialize', () => {
  it('reloads whatever window is loaded, so a database swap is picked up', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-06', 'lunch')]);

    useMealPlanStore.getState().initialize();

    expect(dbGetMealPlanEntries).toHaveBeenLastCalledWith('2026-08-03', '2026-08-09');
    expect(getEntries().map(e => e.date)).toEqual(['2026-08-06']);
    expect(useMealPlanStore.getState().initialized).toBe(true);
  });

  it('holds nothing when no window has been asked for yet', () => {
    useMealPlanStore.getState().initialize();

    expect(dbGetMealPlanEntries).not.toHaveBeenCalled();
    expect(getEntries()).toEqual([]);
    expect(useMealPlanStore.getState().initialized).toBe(true);
  });

  it('loads addedToListAt from the database, same as any other database swap', () => {
    (dbGetMealPlanAddedToList as jest.Mock).mockReturnValue({ '2026-08-09': localIso('2026-08-09T00:00') });
    useMealPlanStore.getState().initialize();
    expect(useMealPlanStore.getState().addedToListAt).toEqual({ '2026-08-09': localIso('2026-08-09T00:00') });
  });
});

describe('planMeal', () => {
  it('writes the row and shows it on the week', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: '  Sausage   ragù ',
    })!;

    expect(planned.title).toBe('Sausage ragù');
    expect(planned.recipeId).toBe('r1');
    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(planned);
    expect(getEntries()).toEqual([planned]);
  });

  it('notifies subscribers when the meal lands outside the loaded window, without adding it', () => {
    loadWeek();
    const before = useMealPlanStore.getState().entries;
    useMealPlanStore.getState().planMeal({ date: '2026-09-20', slot: 'dinner', recipeId: 'r1', title: 'Ragù' });

    // A new array (what Today's meal strip re-reads on), still without the row.
    expect(useMealPlanStore.getState().entries).not.toBe(before);
    expect(getEntries()).toEqual([]);
  });

  it('takes a planned recipe off Up Next, and the undo puts it back in its place', () => {
    loadWeek();
    mockRecipeState.recipes = [{ id: 'r1', name: 'Ragù', upNext: true, upNextOrder: 3 } as unknown as Recipe];
    useMealPlanStore.getState().planMeal({ date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragù' });
    expect(mockRecipeState.setUpNext).toHaveBeenCalledWith('r1', false);
    useMealPlanStore.getState().undoLastAction();
    expect(mockRecipeState.setUpNext).toHaveBeenLastCalledWith('r1', true, 3);
  });

  it('carries a tracked leftover, and touches nothing about the leftover itself', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', leftoverId: 'lo-1', title: 'Chilli (2 days old)',
    })!;

    expect(planned.leftoverId).toBe('lo-1');
    expect(planned.recipeId).toBeNull();
  });

  // #2932: a leftover planned into a meal whose row says "Eat Chilli" has no
  // "Use up Chilli" beside it, so every change to that plan asks again.
  it('asks the leftover about its use-up task when it is planned, moved, removed or replaced', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', leftoverId: 'lo-1', title: 'Chilli (2 days old)',
    })!;
    expect(mockReconcileLeftoverUseUpTask).toHaveBeenCalledWith('lo-1');

    mockReconcileLeftoverUseUpTask.mockClear();
    useMealPlanStore.getState().moveEntry(planned.id, { date: '2026-08-06' });
    expect(mockReconcileLeftoverUseUpTask).toHaveBeenCalledWith('lo-1');

    mockReconcileLeftoverUseUpTask.mockClear();
    useMealPlanStore.getState().bulkReplaceItem([planned.id], { recipeId: null, title: 'Takeout' });
    // The replacement names no leftover, so the one it displaced is asked from
    // the original entry.
    expect(mockReconcileLeftoverUseUpTask).toHaveBeenCalledWith('lo-1');

    useMealPlanStore.getState().lastAction!.undo();
    mockReconcileLeftoverUseUpTask.mockClear();
    useMealPlanStore.getState().removeEntry(planned.id);
    expect(mockReconcileLeftoverUseUpTask).toHaveBeenCalledWith('lo-1');
  });

  it('asks no leftover about an ordinary plan', () => {
    loadWeek();
    useMealPlanStore.getState().planMeal({ date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragù' });
    expect(mockReconcileLeftoverUseUpTask).not.toHaveBeenCalled();
  });

  it('starts a recipe at the household size when one is set (#2910)', () => {
    mockHouseholdServings = 4;
    mockRecipeState.recipes = [
      { ...recipeWith('Pasta', []), servings: 2 },
      { ...recipeWith('Chili', []), servings: 4, servingsMax: 6 },
      { ...recipeWith('Toast', []), servings: null },
    ];
    loadWeek();
    const plan = (recipeId: string | null, title: string) => useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId, title,
    })!.recipeScale;

    expect(plan('r-Pasta', 'Pasta')).toBe(2);
    // Already feeds four, and a recipe with no servings has nothing to scale by.
    expect(plan('r-Chili', 'Chili')).toBe(1);
    expect(plan('r-Toast', 'Toast')).toBe(1);
    // A typed meal has no recipe to scale.
    expect(plan(null, 'Takeout')).toBe(1);
  });

  it('starts every meal as written while no household size is set', () => {
    mockRecipeState.recipes = [{ ...recipeWith('Pasta', []), servings: 2 }];
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r-Pasta', title: 'Pasta',
    })!;

    expect(planned.recipeScale).toBe(1);
  });

  it('leaves leftoverId null for an ordinary plan', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragù',
    })!;

    expect(planned.leftoverId).toBeNull();
  });

  // "Leftovers" is a plan, not a skipped step.
  it('accepts a meal with no recipe at all', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: 'Leftovers',
    })!;

    expect(planned.recipeId).toBeNull();
    expect(getEntries()).toEqual([planned]);
  });

  it('refuses a blank title', () => {
    loadWeek();
    expect(useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: '   ',
    })).toBeNull();
    expect(dbInsertMealPlanEntry).not.toHaveBeenCalled();
    expect(getEntries()).toEqual([]);
  });

  // Two things on one dinner is real — chicken *and* a salad.
  it('lets a slot hold more than one thing, ordered behind what is there', () => {
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-05', 'dinner', { sortOrder: 3 }),
    ]);
    const second = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: 'Green salad',
    })!;

    expect(second.sortOrder).toBe(4);
  });

  /**
   * The invariant that makes this store range-scoped rather than a partial copy
   * of the table that grows every time something is planned offscreen.
   */
  it('writes a row outside the loaded window without holding it in memory', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-09-20', slot: 'dinner', title: 'Roast',
    })!;

    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(planned);
    expect(getEntries()).toEqual([]);
  });

  it('holds nothing before a window has been loaded', () => {
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: 'Roast',
    })!;

    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(planned);
    expect(getEntries()).toEqual([]);
  });

  it('registers an undo that removes the planned meal again', () => {
    loadWeek();
    const planned = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: 'Roast',
    })!;

    expect(useMealPlanStore.getState().lastAction?.label).toBe('Planned “Roast”');
    useMealPlanStore.getState().undoLastAction();

    expect(dbDeleteMealPlanEntry).toHaveBeenCalledWith(planned.id);
    expect(getEntries()).toEqual([]);
  });
});

describe('moveEntry', () => {
  it('moves a meal to another day', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().moveEntry(dinner.id, { date: '2026-08-07' });

    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, date: '2026-08-07', slot: 'dinner' })
    );
    expect(getEntries().map(e => e.date)).toEqual(['2026-08-07']);
  });

  it('changes the slot without touching the day', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().moveEntry(dinner.id, { slot: 'lunch' });

    expect(getEntries()[0]).toEqual(expect.objectContaining({
      date: '2026-08-05', slot: 'lunch',
    }));
  });

  it('re-orders to the end of where it lands', () => {
    const moving = entry('2026-08-05', 'dinner', { sortOrder: 1 });
    loadWeek([moving]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-07', 'dinner', { sortOrder: 5 }),
    ]);

    useMealPlanStore.getState().moveEntry(moving.id, { date: '2026-08-07' });

    expect(getEntries()[0].sortOrder).toBe(6);
  });

  it('drops a meal moved out of the loaded window from memory', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().moveEntry(dinner.id, { date: '2026-10-01' });

    expect(dbUpdateMealPlanEntry).toHaveBeenCalledTimes(1);
    expect(getEntries()).toEqual([]);
  });

  it('does nothing when the move changes nothing', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().moveEntry(dinner.id, { date: '2026-08-05', slot: 'dinner' });

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('shrugs at an id it does not hold', () => {
    loadWeek();
    useMealPlanStore.getState().moveEntry('gone', { date: '2026-08-07' });
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('registers an undo that moves the meal back to its original day and slot', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().moveEntry(dinner.id, { date: '2026-08-07', slot: 'lunch' });
    expect(useMealPlanStore.getState().lastAction?.label).toBe(`Moved “${dinner.title}”`);
    useMealPlanStore.getState().undoLastAction();

    expect(dbUpdateMealPlanEntry).toHaveBeenLastCalledWith(dinner);
    expect(getEntries()[0]).toEqual(expect.objectContaining({ date: '2026-08-05', slot: 'dinner' }));
  });
});

describe('removeEntry', () => {
  it('deletes the row and takes it off the week', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().removeEntry(dinner.id);

    expect(dbDeleteMealPlanEntry).toHaveBeenCalledWith(dinner.id);
    expect(getEntries()).toEqual([]);
  });

  it('registers an undo that re-inserts the removed meal', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().removeEntry(dinner.id);
    expect(useMealPlanStore.getState().lastAction?.label).toBe(`Removed “${dinner.title}”`);
    useMealPlanStore.getState().undoLastAction();

    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(dinner);
    expect(getEntries()).toEqual([dinner]);
  });

  // Today's meal picker takes a meal back off with the plan never opened.
  it('removes a meal from a day that was never loaded, and can put it back', () => {
    const offscreen = entry('2026-08-20', 'dinner');
    loadWeek();
    (dbGetMealPlanEntry as jest.Mock).mockReturnValue(offscreen);

    useMealPlanStore.getState().removeEntry(offscreen.id);
    expect(useMealPlanStore.getState().lastAction?.label).toBe(`Removed “${offscreen.title}”`);
    useMealPlanStore.getState().undoLastAction();
    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(offscreen);
  });

  it('does not register an undo for an id it does not hold', () => {
    loadWeek();
    useMealPlanStore.getState().removeEntry('gone');
    expect(useMealPlanStore.getState().lastAction).toBeNull();
  });
});

describe('setItemPicks', () => {
  it('saves a pick for a meal on a day that was never loaded', () => {
    const offscreen = entry('2026-08-20', 'dinner');
    loadWeek();
    (dbGetMealPlanEntry as jest.Mock).mockReturnValue(offscreen);
    const picks = [{ rowId: 'r1', itemId: 'oat' }] as unknown as Parameters<ReturnType<typeof useMealPlanStore.getState>['setItemPicks']>[1];
    useMealPlanStore.getState().setItemPicks(offscreen.id, picks);
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith({ ...offscreen, itemPicks: picks });
  });
});

describe('renameEntry', () => {
  it('rewrites a free-text entry title and writes it back', () => {
    const dinner = entry('2026-08-05', 'dinner', { title: 'Eating out' });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, '  Takeout night  ');

    const updated = getEntries().find(e => e.id === dinner.id)!;
    expect(updated.title).toBe('Takeout night');
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, title: 'Takeout night' })
    );
  });

  it('refuses a blank title', () => {
    const dinner = entry('2026-08-05', 'dinner', { title: 'Eating out' });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, '   ');

    expect(getEntries()[0].title).toBe('Eating out');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('is a no-op on a recipe-backed entry', () => {
    const dinner = entry('2026-08-05', 'dinner', { title: 'Sausage ragù', recipeId: 'r1' });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, 'Something else');

    expect(getEntries()[0].title).toBe('Sausage ragù');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('is a no-op on a leftover-backed entry — the title carries its age', () => {
    const dinner = entry('2026-08-05', 'dinner', { title: 'Chilli (2 days old)', leftoverId: 'lo-1' });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, 'Something else');

    expect(getEntries()[0].title).toBe('Chilli (2 days old)');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('shrugs at an unknown id', () => {
    loadWeek([]);
    expect(() => useMealPlanStore.getState().renameEntry('gone', 'New title')).not.toThrow();
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('renames a meal whose recipe was deleted, and lets go of the dead recipe', () => {
    // It reads as its typed title everywhere, and its row wears the free-text
    // pencil, so it renames like one. The choices and the scale belonged to
    // cooking that recipe; a "2×" nothing can change would sit on "Tacos".
    mockRecipeState.initialized = true;
    const dinner = entry('2026-08-05', 'dinner', {
      recipeId: 'r-gone', title: 'Chili', recipeChoices: ['c-1'], recipeScale: 2,
      // Goes with the picks: both are about cooking a recipe that is gone.
      recipeOverrides: [{ targetId: 'c-fish', replacement: null }],
      itemPicks: [{ pair: 'butter|vegan butter', use: 'butter' }],
    });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, 'Tacos');

    // The answer to an "either one" pair goes with the picks and replacements:
    // it was about cooking that recipe.
    expect(getEntries()[0]).toEqual({
      ...dinner, title: 'Tacos', recipeId: null, recipeChoices: [], recipeOverrides: [], itemPicks: [], recipeScale: 1,
    });
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, title: 'Tacos', recipeId: null })
    );
  });

  it('undoes a dangling rename back onto the recipe it pointed at', () => {
    mockRecipeState.initialized = true;
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r-gone', title: 'Chili', recipeScale: 2 });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, 'Tacos');
    useMealPlanStore.getState().undoLastAction();

    expect(getEntries()[0]).toEqual(dinner);
  });

  it('still refuses a meal whose recipe is there', () => {
    mockRecipeState.initialized = true;
    mockRecipeState.recipes = [recipeWith('Chili', [])];
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, 'Tacos');

    expect(getEntries()[0].title).toBe('Chili');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('reads nothing as deleted before the recipe list has loaded', () => {
    // An empty list then says nothing about any recipe, and clearing a pointer
    // on that evidence would unlink a meal from a recipe that's still there.
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r1', title: 'Chili' });
    loadWeek([dinner]);

    useMealPlanStore.getState().renameEntry(dinner.id, 'Tacos');

    expect(getEntries()[0]).toEqual(dinner);
  });
});

describe('setRecipeChoices', () => {
  it('records the pick and writes it back', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeChoices(dinner.id, ['c-roast']);

    expect(getEntries().find(e => e.id === dinner.id)!.recipeChoices).toEqual(['c-roast']);
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, recipeChoices: ['c-roast'] })
    );
  });

  it('replaces rather than merges, so going back to the default clears it', () => {
    const dinner = entry('2026-08-05', 'dinner', { recipeChoices: ['c-roast'] });
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeChoices(dinner.id, []);

    expect(getEntries().find(e => e.id === dinner.id)!.recipeChoices).toEqual([]);
  });

  it('shrugs at an unknown entry', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbUpdateMealPlanEntry as jest.Mock).mockClear();

    useMealPlanStore.getState().setRecipeChoices('gone', ['c-roast']);

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });
});

describe('setRecipeOverrides', () => {
  const swap = { targetId: 'c-fish', replacement: null, note: 'Not tonight' };

  it('records the replacements and writes them back, and an empty list restores the recipe', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeOverrides(dinner.id, [swap]);
    expect(getEntries().find(e => e.id === dinner.id)!.recipeOverrides).toEqual([swap]);
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, recipeOverrides: [swap] })
    );

    useMealPlanStore.getState().setRecipeOverrides(dinner.id, []);
    expect(getEntries().find(e => e.id === dinner.id)!.recipeOverrides).toEqual([]);
  });

  it('shrugs at an unknown entry', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbUpdateMealPlanEntry as jest.Mock).mockClear();
    useMealPlanStore.getState().setRecipeOverrides('gone', [swap]);
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });
});

describe('setRecipeScale', () => {
  it('records the factor and writes it back', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeScale(dinner.id, 2);

    expect(getEntries().find(e => e.id === dinner.id)!.recipeScale).toBe(2);
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, recipeScale: 2 })
    );
  });

  it('goes back to as-written', () => {
    const dinner = entry('2026-08-05', 'dinner', { recipeScale: 0.5 });
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeScale(dinner.id, 1);

    expect(getEntries().find(e => e.id === dinner.id)!.recipeScale).toBe(1);
  });

  it('clamps a nonsense factor to as-written rather than storing it', () => {
    const dinner = entry('2026-08-05', 'dinner', { recipeScale: 2 });
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeScale(dinner.id, 0);

    expect(getEntries().find(e => e.id === dinner.id)!.recipeScale).toBe(1);
  });

  it('skips the write when the factor is unchanged', () => {
    const dinner = entry('2026-08-05', 'dinner', { recipeScale: 2 });
    loadWeek([dinner]);
    (dbUpdateMealPlanEntry as jest.Mock).mockClear();

    useMealPlanStore.getState().setRecipeScale(dinner.id, 2);

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('is allowed on an already-cooked entry, same as a pick', () => {
    const dinner = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    loadWeek([dinner]);

    useMealPlanStore.getState().setRecipeScale(dinner.id, 2);

    expect(getEntries().find(e => e.id === dinner.id)!.recipeScale).toBe(2);
  });

  it('shrugs at an unknown entry', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    (dbUpdateMealPlanEntry as jest.Mock).mockClear();

    useMealPlanStore.getState().setRecipeScale('gone', 2);

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });
});

describe('setCooked', () => {
  it('tells subscribers once, for the row and its recap together', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);
    let heard = 0;
    const leave = useMealPlanStore.subscribe(() => { heard += 1; });

    useMealPlanStore.getState().setCooked(dinner.id, true);
    leave();

    expect(heard).toBe(1);
  });

  it('stamps cookedAt and writes it back', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    const updated = getEntries().find(e => e.id === dinner.id)!;
    expect(updated.cookedAt).not.toBeNull();
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(expect.objectContaining({ id: dinner.id, cookedAt: expect.any(String) }));
  });

  it('stops the recipe’s cook timer when ticked, and never on un-ticking', () => {
    mockRecipeState.stopCookTimer.mockClear();
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r1', title: 'Ragu' });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);
    expect(mockRecipeState.stopCookTimer).toHaveBeenCalledWith('r1');
    // And the prep timer Start cooking paused, so the next cooking doesn't resume it.
    expect(mockRecipeState.stopPrepTimer).toHaveBeenCalledWith('r1');

    mockRecipeState.stopCookTimer.mockClear();
    useMealPlanStore.getState().setCooked(dinner.id, false);
    expect(mockRecipeState.stopCookTimer).not.toHaveBeenCalled();
  });

  // The meal plan's toggle, Today's meal row and the meal strip have no task
  // to tick, and the task's completion used to be the only place it was asked.
  it('asks whether a leftover-backed meal finished the leftover, and not on un-cooking', () => {
    mockAskFinishLeftover.mockClear();
    const lunch = entry('2026-08-05', 'lunch', { leftoverId: 'l-1', title: 'Leftover chili' });
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([lunch, dinner]);

    useMealPlanStore.getState().setCooked(lunch.id, true);
    expect(mockAskFinishLeftover).toHaveBeenCalledWith('l-1');

    mockAskFinishLeftover.mockClear();
    useMealPlanStore.getState().setCooked(lunch.id, false);
    useMealPlanStore.getState().setCooked(dinner.id, true);
    expect(mockAskFinishLeftover).not.toHaveBeenCalled();
  });

  it('pays the meal strip for a cook and an un-cook alike, on the meal\'s own day', () => {
    mockTaskState.syncMealStripCoins.mockClear();
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);
    useMealPlanStore.getState().setCooked(dinner.id, false);
    expect(mockTaskState.syncMealStripCoins).toHaveBeenCalledTimes(2);
    expect(mockTaskState.syncMealStripCoins).toHaveBeenCalledWith('2026-08-05', true);
  });

  // A snack, or a slot whose task is switched off, has no task to complete,
  // so the offer the task path raises has to come from the tick itself.
  it('offers to log the meal it cooked, and not on un-cooking', () => {
    mockOfferMealLog.mockClear();
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);
    expect(mockOfferMealLog).toHaveBeenCalledWith(expect.objectContaining({ id: dinner.id }));

    mockOfferMealLog.mockClear();
    useMealPlanStore.getState().setCooked(dinner.id, false);
    expect(mockOfferMealLog).not.toHaveBeenCalled();
  });

  // Cooking a recipe says the food is made, not eaten, so it doesn't ask.
  it('does not offer to log a recipe meal when it is marked cooked', () => {
    mockOfferMealLog.mockClear();
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r-1' });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);
    expect(mockOfferMealLog).not.toHaveBeenCalled();
  });

  // The half that used not to exist: a row could be ticked and never un-ticked
  // except through the bulk bar (#1361).
  it('clears cookedAt again', () => {
    const dinner = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, false);

    expect(getEntries().find(e => e.id === dinner.id)!.cookedAt).toBeNull();
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(expect.objectContaining({ id: dinner.id, cookedAt: null }));
  });

  // Idempotence is what holds the recipe's cookCount to one bump per cooking.
  it('is a no-op on an entry already in the target state', () => {
    const dinner = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('is a no-op un-cooking something that was never cooked', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, false);

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  // The undo is the caller's: marking cooked is two writes (this and the
  // recipe's counters) and only the caller knows they were one action.
  it('registers no undo of its own', () => {
    const dinner = entry('2026-08-05', 'dinner');
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    expect(useMealPlanStore.getState().lastAction).toBeNull();
  });

  it('shrugs at an unknown id', () => {
    loadWeek([]);
    expect(() => useMealPlanStore.getState().setCooked('gone', true)).not.toThrow();
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });
});

describe('listRowsLeftBy', () => {
  /** An unticked row on the home list, credited to `recipeId` by a recipe add. */
  function creditedRow(name: string, recipeId: string): GroceryItem {
    return {
      id: `g-${name}`, name, nameKey: groceryNameKey(name), onList: true, checked: false,
      quantity: '1', quantityFromRecipe: true, sourceRecipeId: recipeId, sourceRecipeTitle: 'Tacos',
      createdAt: localIso('2026-01-01T00:00'),
    } as unknown as GroceryItem;
  }
  function onList(...rows: GroceryItem[]) {
    useGroceryStore.setState({
      items: rows,
      listEntries: rows.map(r => ({
        itemId: r.id, listId: null, checked: false, sortOrder: 0, choiceGroup: null, pinned: false, checkedAt: null, addedAt: r.createdAt,
      })),
    });
  }

  it('finds the rows only a removed meal put on the list (#2912)', () => {
    mockRecipeState.recipes = [recipeWith('Tacos', [])];
    const tortillas = creditedRow('Tortillas', 'r-Tacos');
    onList(tortillas, creditedRow('Rice', 'r-Paella'));
    const tacos = entry('2026-08-05', 'dinner', { recipeId: 'r-Tacos', title: 'Tacos' });

    expect(useMealPlanStore.getState().listRowsLeftBy([tacos]))
      .toEqual([{ itemId: tortillas.id, listId: null, name: 'Tortillas' }]);
  });

  it('keeps them while the recipe is still planned on another uncooked night', () => {
    mockRecipeState.recipes = [recipeWith('Tacos', [])];
    onList(creditedRow('Tortillas', 'r-Tacos'));
    const tacos = entry('2026-08-05', 'dinner', { recipeId: 'r-Tacos', title: 'Tacos' });
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-08', 'dinner', { recipeId: 'r-Tacos', title: 'Tacos' }),
    ]);

    expect(useMealPlanStore.getState().listRowsLeftBy([tacos])).toEqual([]);
  });

  it('counts a night that is already cooked as wanting nothing', () => {
    mockRecipeState.recipes = [recipeWith('Tacos', [])];
    const tortillas = creditedRow('Tortillas', 'r-Tacos');
    onList(tortillas);
    const cookedTacos = entry('2026-08-05', 'dinner', { recipeId: 'r-Tacos', cookedAt: localIso('2026-08-05T19:00') });
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-08', 'dinner', { recipeId: 'r-Tacos', cookedAt: localIso('2026-08-08T19:00') }),
    ]);

    // The removed meal was cooked, so its shopping is done with.
    expect(useMealPlanStore.getState().listRowsLeftBy([cookedTacos])).toEqual([]);
    // A cooked night elsewhere doesn't hold the rows of an uncooked one removed.
    const tacos = entry('2026-08-06', 'dinner', { recipeId: 'r-Tacos' });
    expect(useMealPlanStore.getState().listRowsLeftBy([tacos]).map(r => r.name)).toEqual(['Tortillas']);
  });

  it('offers nothing for a typed meal, which put nothing on the list by recipe', () => {
    onList(creditedRow('Tortillas', 'r-Tacos'));
    expect(useMealPlanStore.getState().listRowsLeftBy([entry('2026-08-05', 'dinner', { title: 'Tacos' })])).toEqual([]);
  });
});

describe('copyEntryTo', () => {
  it('puts one meal on the other days named, in its own slot (#2913)', () => {
    const monday = entry('2026-08-03', 'lunch', {
      recipeId: 'r1', title: 'Pasta salad', recipeScale: 2, cookTask: false,
    });
    loadWeek([monday]);

    const n = useMealPlanStore.getState().copyEntryTo(monday.id, ['2026-08-04', '2026-08-05']);

    expect(n).toBe(2);
    const copies = getEntries().filter(e => e.id !== monday.id);
    expect(copies.map(e => [e.date, e.slot, e.recipeId, e.recipeScale, e.cookTask])).toEqual([
      ['2026-08-04', 'lunch', 'r1', 2, false],
      ['2026-08-05', 'lunch', 'r1', 2, false],
    ]);
    expect(new Set(copies.map(e => e.id)).size).toBe(2);
    expect(copies.every(e => e.cookedAt === null && e.calendarEventId === null)).toBe(true);
  });

  it("lands after what that day's slot already holds rather than replacing it", () => {
    const monday = entry('2026-08-03', 'lunch', { title: 'Soup' });
    const tuesday = entry('2026-08-04', 'lunch', { title: 'Sandwich', sortOrder: 1 });
    loadWeek([monday, tuesday]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([tuesday]);

    useMealPlanStore.getState().copyEntryTo(monday.id, ['2026-08-04']);

    const lunches = getEntries().filter(e => e.date === '2026-08-04');
    expect(lunches.map(e => [e.title, e.sortOrder])).toEqual([['Sandwich', 1], ['Soup', 2]]);
  });

  it("skips the meal's own day, and copies nothing from a leftover night", () => {
    const monday = entry('2026-08-03', 'lunch', { title: 'Soup' });
    const chili = entry('2026-08-03', 'dinner', { title: 'Chili', leftoverId: 'lo-1' });
    loadWeek([monday, chili]);

    expect(useMealPlanStore.getState().copyEntryTo(monday.id, ['2026-08-03'])).toBe(0);
    expect(useMealPlanStore.getState().copyEntryTo(chili.id, ['2026-08-04'])).toBe(0);
    expect(dbInsertMealPlanEntry).not.toHaveBeenCalled();
  });

  it('refuses a day that already has this meal in this slot, however it was reached (#2913)', () => {
    const monday = entry('2026-08-03', 'lunch', { recipeId: 'r1', title: 'Pasta salad' });
    loadWeek([monday]);
    // A date past the loaded week, as "Another date…" picks: the day's own
    // rows are read from SQLite rather than from the window.
    (dbGetMealPlanEntries as jest.Mock).mockImplementation((start: string) => (
      start === '2026-10-06' ? [entry('2026-10-06', 'lunch', { recipeId: 'r1', title: 'Pasta salad' })]
        : start === '2026-10-07' ? [entry('2026-10-07', 'dinner', { recipeId: 'r1', title: 'Pasta salad' })]
          : []
    ));

    expect(useMealPlanStore.getState().copyEntryTo(monday.id, ['2026-10-06'])).toBe(0);
    expect(dbInsertMealPlanEntry).not.toHaveBeenCalled();
    expect(useMealPlanStore.getState().lastAction).toBeNull();

    // The same recipe in another slot is another meal, and a day with nothing
    // takes it; only the refused day is dropped from a call naming several.
    expect(useMealPlanStore.getState().copyEntryTo(monday.id, ['2026-10-06', '2026-10-07', '2026-10-08'])).toBe(2);
    const written = (dbInsertMealPlanEntry as jest.Mock).mock.calls.map(c => [c[0].date, c[0].slot]);
    expect(written).toEqual([['2026-10-07', 'lunch'], ['2026-10-08', 'lunch']]);
  });

  it('undoes every copy it wrote in one step', () => {
    const monday = entry('2026-08-03', 'lunch', { title: 'Soup' });
    loadWeek([monday]);

    useMealPlanStore.getState().copyEntryTo(monday.id, ['2026-08-04', '2026-08-05']);
    useMealPlanStore.getState().undoLastAction();

    expect(getEntries()).toEqual([monday]);
    expect(dbDeleteMealPlanEntry).toHaveBeenCalledTimes(2);
  });
});

describe('copyWeek', () => {
  it('writes the source week onto the target, shifted', () => {
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-05', 'dinner', { title: 'Ragù', recipeId: 'r1' }),
      entry('2026-08-07', 'lunch', { title: 'Soup' }),
    ]);

    const n = useMealPlanStore.getState().copyWeek('2026-08-03', '2026-08-10');

    expect(n).toBe(2);
    const written = (dbInsertMealPlanEntry as jest.Mock).mock.calls.map(c => c[0]);
    expect(written.map(e => [e.date, e.slot, e.title])).toEqual([
      ['2026-08-12', 'dinner', 'Ragù'],
      ['2026-08-14', 'lunch', 'Soup'],
    ]);
  });

  it('gives every copy its own id rather than reusing the source row', () => {
    loadWeek();
    const source = entry('2026-08-05', 'dinner');
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([source]);

    useMealPlanStore.getState().copyWeek('2026-08-03', '2026-08-10');

    const written = (dbInsertMealPlanEntry as jest.Mock).mock.calls[0][0];
    expect(written.id).not.toBe(source.id);
  });

  it('writes nothing and reports zero for an empty source week', () => {
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([]);

    expect(useMealPlanStore.getState().copyWeek('2026-08-03', '2026-08-10')).toBe(0);
    expect(dbInsertMealPlanEntry).not.toHaveBeenCalled();
    expect(useMealPlanStore.getState().lastAction).toBeNull();
  });

  it('holds the copies in memory when they land in the loaded window', () => {
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-07-30', 'dinner')]);

    // 27 Jul → 3 Aug, i.e. into the week loadWeek loaded.
    useMealPlanStore.getState().copyWeek('2026-07-27', '2026-08-03');

    expect(getEntries().map(e => e.date)).toEqual(['2026-08-06']);
  });

  // Same range-scoping invariant every other write here keeps.
  it('writes outside the loaded window without holding it', () => {
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-05', 'dinner')]);

    useMealPlanStore.getState().copyWeek('2026-08-03', '2026-09-14');

    expect(dbInsertMealPlanEntry).toHaveBeenCalledTimes(1);
    expect(getEntries()).toEqual([]);
  });

  // One action, one undo — a copy that took seven shakes to unpick would be
  // worse than no undo at all.
  it('undoes the whole copy in one go', () => {
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-07-30', 'dinner'),
      entry('2026-07-31', 'dinner'),
    ]);
    useMealPlanStore.getState().copyWeek('2026-07-27', '2026-08-03');
    expect(getEntries()).toHaveLength(2);

    useMealPlanStore.getState().undoLastAction();

    expect(getEntries()).toEqual([]);
    expect(dbDeleteMealPlanEntry).toHaveBeenCalledTimes(2);
  });
});

describe('copySlotFromWeek', () => {
  /** Answers each week's read from its own rows, keyed by the week's start. */
  const weeks = (byStart: Record<string, MealPlanEntry[]>) =>
    (dbGetMealPlanEntries as jest.Mock).mockImplementation((start: string) => byStart[start] ?? []);

  it("copies last week's lunches into a week whose dinners are planned (#2913)", () => {
    const tacos = entry('2026-08-03', 'dinner', { title: 'Tacos' });
    loadWeek([tacos]);
    weeks({
      '2026-07-27': [
        entry('2026-07-27', 'lunch', { title: 'Pasta salad', recipeId: 'r1', recipeScale: 2 }),
        entry('2026-07-28', 'lunch', { title: 'Wraps' }),
        entry('2026-07-27', 'dinner', { title: 'Ragù' }),
      ],
      '2026-08-03': [tacos],
    });

    const n = useMealPlanStore.getState().copySlotFromWeek('2026-07-27', '2026-08-03', 'lunch');

    expect(n).toBe(2);
    expect(getEntries().map(e => [e.date, e.slot, e.title, e.recipeScale])).toEqual([
      ['2026-08-03', 'lunch', 'Pasta salad', 2],
      ['2026-08-03', 'dinner', 'Tacos', 1],
      ['2026-08-04', 'lunch', 'Wraps', 1],
    ]);
    expect(useMealPlanStore.getState().lastAction?.label).toBe('Copied 2 lunches');
  });

  it("leaves last week's leftover nights behind, as a week copy does", () => {
    loadWeek([entry('2026-08-03', 'dinner')]);
    weeks({
      '2026-07-27': [
        entry('2026-07-27', 'lunch', { title: 'Soup' }),
        entry('2026-07-28', 'lunch', { title: 'Leftover chili', leftoverId: 'lo-1' }),
      ],
    });

    expect(useMealPlanStore.getState().copySlotFromWeek('2026-07-27', '2026-08-03', 'lunch')).toBe(1);
    const written = (dbInsertMealPlanEntry as jest.Mock).mock.calls.map(c => c[0].title);
    expect(written).toEqual(['Soup']);
  });

  // The offer's rule, held here too: a week with any lunch in it is one the
  // user is already planning lunches in, and a copy would have to merge.
  it('writes nothing once the week has anything in that slot', () => {
    const soup = entry('2026-08-05', 'lunch', { title: 'Soup' });
    loadWeek([soup]);
    weeks({
      '2026-07-27': [entry('2026-07-27', 'lunch', { title: 'Wraps' })],
      '2026-08-03': [soup],
    });

    expect(useMealPlanStore.getState().copySlotFromWeek('2026-07-27', '2026-08-03', 'lunch')).toBe(0);
    expect(dbInsertMealPlanEntry).not.toHaveBeenCalled();
    expect(useMealPlanStore.getState().lastAction).toBeNull();
  });

  it('undoes the whole slot in one go', () => {
    loadWeek([entry('2026-08-03', 'dinner')]);
    weeks({
      '2026-07-27': [
        entry('2026-07-27', 'lunch'),
        entry('2026-07-28', 'lunch'),
        entry('2026-07-29', 'lunch'),
      ],
    });
    useMealPlanStore.getState().copySlotFromWeek('2026-07-27', '2026-08-03', 'lunch');
    expect(getEntries()).toHaveLength(4);

    useMealPlanStore.getState().undoLastAction();

    expect(getEntries().map(e => e.slot)).toEqual(['dinner']);
    expect(dbDeleteMealPlanEntry).toHaveBeenCalledTimes(3);
  });

  it('names one meal in the singular', () => {
    loadWeek([entry('2026-08-03', 'dinner')]);
    weeks({ '2026-07-27': [entry('2026-07-27', 'breakfast')] });

    useMealPlanStore.getState().copySlotFromWeek('2026-07-27', '2026-08-03', 'breakfast');

    expect(useMealPlanStore.getState().lastAction?.label).toBe('Copied 1 breakfast');
  });
});

describe('slotsToCopyFrom', () => {
  it('reads both weeks and answers which slots the target could take (#2913)', () => {
    (dbGetMealPlanEntries as jest.Mock).mockImplementation((start: string) => (
      start === '2026-07-27'
        ? [entry('2026-07-27', 'lunch'), entry('2026-07-27', 'dinner'), entry('2026-07-28', 'snack')]
        : [entry('2026-08-03', 'dinner')]
    ));

    expect(useMealPlanStore.getState().slotsToCopyFrom('2026-07-27', '2026-08-03')).toEqual(['lunch', 'snack']);
    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-07-27', '2026-08-02');
    expect(dbGetMealPlanEntries).toHaveBeenCalledWith('2026-08-03', '2026-08-09');
  });
});

describe('findPlannedWeekBefore', () => {
  it('finds the most recent week that has anything in it', () => {
    (dbGetMealPlanEntries as jest.Mock)
      .mockReturnValueOnce([])                              // 1 week back
      .mockReturnValueOnce([entry('2026-07-29', 'dinner')]); // 2 weeks back

    expect(useMealPlanStore.getState().findPlannedWeekBefore('2026-08-10', 4))
      .toBe('2026-07-27');
  });

  it('takes last week when last week has something', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([entry('2026-08-05', 'dinner')]);
    expect(useMealPlanStore.getState().findPlannedWeekBefore('2026-08-10', 4))
      .toBe('2026-08-03');
  });

  it('gives up rather than searching forever', () => {
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([]);
    expect(useMealPlanStore.getState().findPlannedWeekBefore('2026-08-10', 4)).toBeNull();
    expect(dbGetMealPlanEntries).toHaveBeenCalledTimes(4);
  });
});

describe('purgeOldEntries', () => {
  it('reports what the delete took', () => {
    (dbPurgeOldMealPlanEntries as jest.Mock).mockReturnValue(4);
    expect(useMealPlanStore.getState().purgeOldEntries()).toBe(4);
  });

  it('passes a day key 180 days back', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 7, 8));
    useMealPlanStore.getState().purgeOldEntries();
    expect(dbPurgeOldMealPlanEntries).toHaveBeenCalledWith('2026-02-09');
    jest.useRealTimers();
  });

  // The loaded window can overlap the horizon — someone paging back through
  // spring — so memory has to follow the delete rather than wait for a reload.
  it('drops purged days from the loaded window too', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 7, 8));
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-02-08', 'dinner'),
      entry('2026-02-10', 'dinner'),
    ]);
    useMealPlanStore.getState().loadRange('2026-02-08', '2026-02-14');
    (dbPurgeOldMealPlanEntries as jest.Mock).mockReturnValue(1);

    useMealPlanStore.getState().purgeOldEntries();

    expect(getEntries().map(e => e.date)).toEqual(['2026-02-10']);
    jest.useRealTimers();
  });

  it('leaves the window alone when nothing was old enough', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    useMealPlanStore.getState().purgeOldEntries();
    expect(getEntries()).toHaveLength(1);
  });

  it('trims addedToListAt stamps past the same horizon', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 7, 8));
    useMealPlanStore.setState({
      addedToListAt: { '2026-02-08': localIso('2026-02-08T00:00'), '2026-08-03': localIso('2026-08-03T00:00') },
    });

    useMealPlanStore.getState().purgeOldEntries();

    expect(useMealPlanStore.getState().addedToListAt).toEqual({
      '2026-08-03': localIso('2026-08-03T00:00'),
    });
    expect(dbSetMealPlanAddedToList).toHaveBeenCalledWith({ '2026-08-03': localIso('2026-08-03T00:00') });
    jest.useRealTimers();
  });

  it('does not touch storage when no stamp was old enough to trim', () => {
    useMealPlanStore.setState({ addedToListAt: { '2026-08-03': localIso('2026-08-03T00:00') } });
    useMealPlanStore.getState().purgeOldEntries();
    expect(dbSetMealPlanAddedToList).not.toHaveBeenCalled();
  });
});

describe('undoLastAction', () => {
  it('is a no-op with nothing to undo', () => {
    loadWeek();
    expect(() => useMealPlanStore.getState().undoLastAction()).not.toThrow();
  });

  it('clears lastAction after undoing, so a second shake finds nothing', () => {
    loadWeek();
    useMealPlanStore.getState().planMeal({ date: '2026-08-05', slot: 'dinner', title: 'Roast' });
    useMealPlanStore.getState().undoLastAction();
    expect(useMealPlanStore.getState().lastAction).toBeNull();
  });
});

describe('stampAddedToList', () => {
  it('records now against the week key and persists it', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 7, 12, 9, 30));
    useMealPlanStore.getState().stampAddedToList('2026-08-09');

    expect(useMealPlanStore.getState().addedToListAt['2026-08-09']).toBe(
      new Date(2026, 7, 12, 9, 30).toISOString()
    );
    expect(dbSetMealPlanAddedToList).toHaveBeenCalledWith(
      expect.objectContaining({ '2026-08-09': expect.any(String) })
    );
    jest.useRealTimers();
  });

  it('keeps stamps for other weeks rather than replacing the whole map', () => {
    useMealPlanStore.setState({ addedToListAt: { '2026-08-02': localIso('2026-08-02T00:00') } });
    useMealPlanStore.getState().stampAddedToList('2026-08-09');

    const stamps = useMealPlanStore.getState().addedToListAt;
    expect(Object.keys(stamps).sort()).toEqual(['2026-08-02', '2026-08-09']);
  });
});

// Bulk selection (#1110).

describe('bulkDeleteEntries', () => {
  it('deletes every named row and drops it from the week', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'lunch');
    const untouched = entry('2026-08-07', 'dinner');
    loadWeek([a, b, untouched]);

    useMealPlanStore.getState().bulkDeleteEntries([a.id, b.id]);

    expect(dbDeleteMealPlanEntry).toHaveBeenCalledWith(a.id);
    expect(dbDeleteMealPlanEntry).toHaveBeenCalledWith(b.id);
    expect(dbDeleteMealPlanEntry).toHaveBeenCalledTimes(2);
    expect(getEntries().map(e => e.id)).toEqual([untouched.id]);
  });

  it('does nothing for an empty selection', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    useMealPlanStore.getState().bulkDeleteEntries([]);
    expect(dbDeleteMealPlanEntry).not.toHaveBeenCalled();
  });

  // The bulk bar's Remove runs without a confirm, so the batch has to come
  // back in one undo, the way a single removeEntry does.
  it('files one destructive undo that puts every meal back', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'lunch');
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkDeleteEntries([a.id, b.id]);

    const action = useMealPlanStore.getState().lastAction!;
    expect(action.label).toBe('Removed 2 meals');
    expect(action.destructive).toBe(true);

    useMealPlanStore.getState().undoLastAction();

    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(a);
    expect(dbInsertMealPlanEntry).toHaveBeenCalledWith(b);
    expect(getEntries().map(e => e.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('names the meal when only one is removed', () => {
    const a = entry('2026-08-05', 'dinner');
    loadWeek([a]);
    useMealPlanStore.getState().bulkDeleteEntries([a.id]);
    expect(useMealPlanStore.getState().lastAction!.label).toBe(`Removed “${a.title}”`);
  });

  // Regression: reconcileMealSlot used to run before the `entries` array had
  // the removed rows filtered out of it, so it read the slot as still planned
  // and left the live task saying "Make X" forever — the same bug removeEntry
  // and copyWeek's undo already avoided by reconciling after the state write.
  it('puts the choosing back on the slot the removed meal vacated', () => {
    loadWeek();
    mockTaskState.addTask({
      ...mealSlotTaskDraft('2026-08-05', 'dinner', null, 'Meal Plan'),
    } as Partial<Task>);
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    const slotTaskFor = (dayKey: string, slot: MealSlot) =>
      mockTaskState.tasks.find(
        (t: Task) => t.generatedSourceId === mealSlotSourceId(dayKey, slot) && !t.completed
      );
    expect(slotTaskFor('2026-08-05', 'dinner')!.title).toBe('Ragu');

    useMealPlanStore.getState().bulkDeleteEntries([meal.id]);

    const task = slotTaskFor('2026-08-05', 'dinner')!;
    expect(task.title).toBe('Dinner');
    expect(task.chainItems.map((c: { title: string }) => c.title))
      .toEqual(['Choose dinner', 'Prepare dinner', 'Eat dinner']);
  });
});

describe('bulkMoveEntries', () => {
  it('moves every named entry to the new day', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-05', 'lunch');
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkMoveEntries([a.id, b.id], { date: '2026-08-07' });

    expect(getEntries().map(e => [e.date, e.slot]).sort()).toEqual([
      ['2026-08-07', 'dinner'],
      ['2026-08-07', 'lunch'],
    ]);
  });

  it('orders two moved entries landing on the same slot against each other, not just against the table', () => {
    const a = entry('2026-08-05', 'dinner', { sortOrder: 1 });
    const b = entry('2026-08-06', 'lunch', { sortOrder: 1 });
    loadWeek([a, b]);
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-07', 'dinner', { sortOrder: 5 }),
    ]);

    useMealPlanStore.getState().bulkMoveEntries([a.id, b.id], { date: '2026-08-07', slot: 'dinner' });

    const sortOrders = getEntries().map(e => e.sortOrder).sort((x, y) => x - y);
    expect(sortOrders).toEqual([6, 7]);
  });

  it('drops an entry moved out of the loaded window from memory', () => {
    const a = entry('2026-08-05', 'dinner');
    loadWeek([a]);

    useMealPlanStore.getState().bulkMoveEntries([a.id], { date: '2026-10-01' });

    expect(getEntries()).toEqual([]);
  });

  it('skips an entry that would land exactly where it already is', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-05', 'lunch');
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkMoveEntries([a.id, b.id], { date: '2026-08-05', slot: 'dinner' });

    // Only b (lunch → dinner) actually moves; a is already there.
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledTimes(1);
    expect(getEntries().find(e => e.id === b.id)!.slot).toBe('dinner');
  });

  it('does nothing for an empty selection or an unchanged target', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    useMealPlanStore.getState().bulkMoveEntries([], { date: '2026-08-07' });
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('registers an undo that moves every entry back to its own original day and slot', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'lunch');
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkMoveEntries([a.id, b.id], { date: '2026-08-07' });
    useMealPlanStore.getState().undoLastAction();

    expect(getEntries().map(e => [e.id, e.date, e.slot]).sort()).toEqual([
      [a.id, '2026-08-05', 'dinner'],
      [b.id, '2026-08-06', 'lunch'],
    ]);
  });
});

describe('bulkReplaceItem', () => {
  it('swaps the recipe and title on every named entry', () => {
    const a = entry('2026-08-05', 'dinner', { recipeId: 'old-recipe', title: 'Old ragù' });
    const b = entry('2026-08-06', 'dinner', { recipeId: 'old-recipe', title: 'Old ragù' });
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkReplaceItem([a.id, b.id], { recipeId: 'new-recipe', title: 'New ragù' });

    for (const e of getEntries()) {
      expect(e.recipeId).toBe('new-recipe');
      expect(e.title).toBe('New ragù');
    }
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledTimes(2);
  });

  it('accepts a free-text replacement with no recipe', () => {
    const a = entry('2026-08-05', 'dinner', { recipeId: 'r1', title: 'Sausage ragù' });
    loadWeek([a]);

    useMealPlanStore.getState().bulkReplaceItem([a.id], { recipeId: null, title: 'Takeout' });

    const updated = getEntries().find(e => e.id === a.id)!;
    expect(updated.recipeId).toBeNull();
    expect(updated.title).toBe('Takeout');
  });

  it('clears recipeChoices and leftoverId — a different item carries neither over', () => {
    const a = entry('2026-08-05', 'dinner', {
      recipeId: 'r1', recipeChoices: ['c-roast'], leftoverId: 'lo-1',
    });
    loadWeek([a]);

    useMealPlanStore.getState().bulkReplaceItem([a.id], { recipeId: 'r2', title: 'New dish' });

    const updated = getEntries().find(e => e.id === a.id)!;
    expect(updated.recipeChoices).toEqual([]);
    expect(updated.leftoverId).toBeNull();
  });

  it('leaves cookedAt untouched — relabelling a past night does not un-cook it', () => {
    const a = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    loadWeek([a]);

    useMealPlanStore.getState().bulkReplaceItem([a.id], { recipeId: null, title: 'New name' });

    expect(getEntries().find(e => e.id === a.id)!.cookedAt).toBe(localIso('2026-08-05T18:00'));
  });

  it('refuses a blank title', () => {
    const a = entry('2026-08-05', 'dinner', { title: 'Original' });
    loadWeek([a]);

    useMealPlanStore.getState().bulkReplaceItem([a.id], { recipeId: null, title: '   ' });

    expect(getEntries()[0].title).toBe('Original');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('keeps the servings rather than the factor when both recipes say how many they serve', () => {
    // 2x a pasta that serves 2 is four servings, which is 1x of a soup that
    // serves 4. Carrying the 2x over made it eight servings of soup.
    mockRecipeState.recipes = [
      { ...recipeWith('Pasta', []), servings: 2 },
      { ...recipeWith('Soup', []), servings: 4 },
      { ...recipeWith('Stew', []), servings: 8 },
    ];
    const tuesday = entry('2026-08-04', 'dinner', { recipeId: 'r-Pasta', recipeScale: 2 });
    const friday = entry('2026-08-07', 'dinner', { recipeId: 'r-Pasta', recipeScale: 2 });
    loadWeek([tuesday, friday]);

    useMealPlanStore.getState().bulkReplaceItem([tuesday.id], { recipeId: 'r-Soup', title: 'Soup' });
    useMealPlanStore.getState().bulkReplaceItem([friday.id], { recipeId: 'r-Stew', title: 'Stew' });

    expect(getEntries().find(e => e.id === tuesday.id)!.recipeScale).toBe(1);
    expect(getEntries().find(e => e.id === friday.id)!.recipeScale).toBe(0.5);
  });

  it('keeps the factor when there is no head count to carry', () => {
    mockRecipeState.recipes = [
      { ...recipeWith('Pasta', []), servings: 2 },
      { ...recipeWith('Soup', []), servings: null },
      { ...recipeWith('Stew', []), servings: 8 },
    ];
    const noServings = entry('2026-08-04', 'dinner', { recipeId: 'r-Pasta', recipeScale: 2 });
    const asWritten = entry('2026-08-05', 'dinner', { recipeId: 'r-Pasta', recipeScale: 1 });
    const freeText = entry('2026-08-06', 'dinner', { recipeId: null, title: 'Takeout', recipeScale: 2 });
    const sameRecipe = entry('2026-08-07', 'dinner', { recipeId: 'r-Stew', recipeScale: 1.5 });
    loadWeek([noServings, asWritten, freeText, sameRecipe]);

    // The new recipe states no servings.
    useMealPlanStore.getState().bulkReplaceItem([noServings.id], { recipeId: 'r-Soup', title: 'Soup' });
    // As-written names no head count, so it isn't turned into half a stew.
    useMealPlanStore.getState().bulkReplaceItem([asWritten.id], { recipeId: 'r-Stew', title: 'Stew' });
    // A typed meal had no recipe to count servings from.
    useMealPlanStore.getState().bulkReplaceItem([freeText.id], { recipeId: 'r-Stew', title: 'Stew' });
    // Replacing a recipe with itself changes nothing it serves.
    useMealPlanStore.getState().bulkReplaceItem([sameRecipe.id], { recipeId: 'r-Stew', title: 'Stew' });

    const scaleOf = (id: string) => getEntries().find(e => e.id === id)!.recipeScale;
    expect(scaleOf(noServings.id)).toBe(2);
    expect(scaleOf(asWritten.id)).toBe(1);
    expect(scaleOf(freeText.id)).toBe(2);
    expect(scaleOf(sameRecipe.id)).toBe(1.5);
  });

  it('starts an as-written night at the household size, as planning the new recipe would (#2910)', () => {
    mockHouseholdServings = 4;
    mockRecipeState.recipes = [
      { ...recipeWith('Chili', []), servings: 4 },
      { ...recipeWith('Pasta', []), servings: 2 },
    ];
    const recipeNight = entry('2026-08-04', 'dinner', { recipeId: 'r-Chili', recipeScale: 1 });
    const typedNight = entry('2026-08-05', 'dinner', { recipeId: null, title: 'Takeout', recipeScale: 1 });
    const scaledNight = entry('2026-08-06', 'dinner', { recipeId: 'r-Chili', recipeScale: 2 });
    loadWeek([recipeNight, typedNight, scaledNight]);

    useMealPlanStore.getState().bulkReplaceItem(
      [recipeNight.id, typedNight.id, scaledNight.id], { recipeId: 'r-Pasta', title: 'Pasta' });

    const scaleOf = (id: string) => getEntries().find(e => e.id === id)!.recipeScale;
    expect(scaleOf(recipeNight.id)).toBe(2);
    expect(scaleOf(typedNight.id)).toBe(2);
    // A night somebody scaled keeps its own head count (eight), not the household's.
    expect(scaleOf(scaledNight.id)).toBe(4);
  });

  it("keeps one meal's day, slot and per-meal answers, which removing and re-planning lost (#2911)", () => {
    // The one-meal Replace on a meal's own sheet is this with a list of one.
    const a = entry('2026-08-05', 'lunch', {
      recipeId: 'r-tacos', title: 'Tacos', cookTask: false, shopTask: false, logMeal: true, sortOrder: 3,
    });
    loadWeek([a]);

    useMealPlanStore.getState().bulkReplaceItem([a.id], { recipeId: 'r-soup', title: 'Soup' });

    const updated = getEntries().find(e => e.id === a.id)!;
    expect(updated).toMatchObject({
      id: a.id, date: '2026-08-05', slot: 'lunch', sortOrder: 3,
      cookTask: false, shopTask: false, logMeal: true,
      recipeId: 'r-soup', title: 'Soup',
    });
  });

  it('registers an undo that restores every entry to its original recipe and title', () => {
    const a = entry('2026-08-05', 'dinner', {
      recipeId: 'old-recipe', title: 'Old ragù', recipeChoices: ['c-roast'], leftoverId: 'lo-1',
    });
    loadWeek([a]);

    useMealPlanStore.getState().bulkReplaceItem([a.id], { recipeId: 'new-recipe', title: 'New ragù' });
    useMealPlanStore.getState().undoLastAction();

    expect(getEntries()[0]).toEqual(a);
  });
});

describe('saveEntryAsRecipe', () => {
  it('makes a recipe named after a typed meal and points the meal at it (#2929)', () => {
    mockRecipeState.initialized = true;
    const tacos = entry('2026-08-05', 'dinner', { title: 'Tacos', cookTask: false });
    loadWeek([tacos]);

    const result = useMealPlanStore.getState().saveEntryAsRecipe(tacos.id);

    expect(result?.created).toBe(true);
    expect(mockRecipeState.addRecipe).toHaveBeenCalledWith('Tacos');
    const updated = getEntries().find(e => e.id === tacos.id)!;
    expect(updated).toMatchObject({ recipeId: result!.recipe.id, title: 'Tacos', cookTask: false });
  });

  it('uses the recipe already called that rather than refusing (#2929)', () => {
    // Planned as typed text before the recipe existed: this is the one the
    // meal was always going to mean, and the store won't make a second.
    mockRecipeState.initialized = true;
    mockRecipeState.recipes = [{ ...recipeWith('Tacos', []), nameKey: 'tacos' } as Recipe];
    const tacos = entry('2026-08-05', 'dinner', { title: 'tacos' });
    loadWeek([tacos]);

    const result = useMealPlanStore.getState().saveEntryAsRecipe(tacos.id);

    expect(result).toEqual({ recipe: mockRecipeState.recipes[0], created: false });
    expect(mockRecipeState.addRecipe).not.toHaveBeenCalled();
    expect(getEntries()[0]).toMatchObject({ recipeId: 'r-Tacos', title: 'Tacos' });
  });

  it('turns a meal whose recipe was deleted into a recipe too, since it reads as typed text', () => {
    mockRecipeState.initialized = true;
    const orphan = entry('2026-08-05', 'dinner', { recipeId: 'deleted', title: 'Chili' });
    loadWeek([orphan]);

    const result = useMealPlanStore.getState().saveEntryAsRecipe(orphan.id);

    expect(result?.created).toBe(true);
    expect(getEntries()[0].recipeId).toBe(result!.recipe.id);
  });

  it('leaves a live recipe meal and a leftover night alone', () => {
    mockRecipeState.initialized = true;
    mockRecipeState.recipes = [{ ...recipeWith('Soup', []), nameKey: 'soup' } as Recipe];
    const soup = entry('2026-08-05', 'dinner', { recipeId: 'r-Soup', title: 'Soup' });
    const leftover = entry('2026-08-06', 'dinner', { title: 'Chili', leftoverId: 'lo-1' });
    loadWeek([soup, leftover]);

    expect(useMealPlanStore.getState().saveEntryAsRecipe(soup.id)).toBeNull();
    expect(useMealPlanStore.getState().saveEntryAsRecipe(leftover.id)).toBeNull();
    expect(mockRecipeState.addRecipe).not.toHaveBeenCalled();
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('undoes to the typed meal and keeps the recipe it made', () => {
    mockRecipeState.initialized = true;
    const tacos = entry('2026-08-05', 'dinner', { title: 'Tacos' });
    loadWeek([tacos]);

    useMealPlanStore.getState().saveEntryAsRecipe(tacos.id);
    useMealPlanStore.getState().undoLastAction();

    expect(getEntries()[0]).toEqual(tacos);
    expect(mockRecipeState.recipes.map(r => r.name)).toEqual(['Tacos']);
  });
});

describe('cookRecap', () => {
  /** A cooked meal of `recipe`, with the catalog holding `stocked`. */
  function cook(recipe: Recipe, stocked: GroceryItem[]) {
    mockRecipeState.recipes = [recipe];
    useGroceryStore.setState({ items: stocked });
    const dinner = entry('2026-08-05', 'dinner', { recipeId: recipe.id, title: recipe.name });
    loadWeek([dinner]);
    useMealPlanStore.getState().setCooked(dinner.id, true);
    return dinner;
  }

  const chili = () => recipeWith('Chili', ['soy sauce', 'cumin', 'gochujang']);

  it('is raised by a cook, naming the meal and the dish', () => {
    const dinner = cook(chili(), [onHand('soy sauce'), onHand('cumin')]);

    expect(useMealPlanStore.getState().cookRecap).toEqual({
      entryId: dinner.id,
      title: 'Chili',
      canLogLeftovers: true,
      recipeId: 'r-Chili',
      recipeName: 'Chili',
      choices: [],
      itemPicks: [],
      overrides: [],
      scale: 1,
    });
  });

  // The gate the used-up banner needed and a sheet doesn't: each section is
  // gated on its own subject, so a cooking the app can say nothing about the
  // pantry for still has a rating and a fridge to ask about. CookRecap is what
  // declines to open when every section turns out empty.
  it('is raised even when the app claims nothing about any of the ingredients', () => {
    cook(chili(), []);
    expect(useMealPlanStore.getState().cookRecap?.recipeName).toBe('Chili');
  });

  // A free-text meal has no ingredients and no rating, but it can still have
  // left half a tray of it in the fridge.
  it('is raised by a free-text meal, carrying no recipe', () => {
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    const dinner = entry('2026-08-05', 'dinner', { title: 'Leftover night curry' });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    expect(useMealPlanStore.getState().cookRecap).toMatchObject({
      title: 'Leftover night curry',
      canLogLeftovers: true,
      recipeId: null,
      recipeName: null,
    });
  });

  // Eating a tub of chilli closes that container out; it doesn't fill a new
  // one. The recap is still raised — the cooking may have used things up — but
  // with the fridge question withheld.
  it('withholds the leftovers question from a meal that is itself leftovers', () => {
    mockRecipeState.recipes = [];
    const e = entry('2026-08-05', 'dinner', { title: 'Chilli', leftoverId: 'lo-1' });
    loadWeek([e]);

    useMealPlanStore.getState().setCooked(e.id, true);

    expect(useMealPlanStore.getState().cookRecap?.canLogLeftovers).toBe(false);
  });

  it('withholds it from a meal with no name to call a container', () => {
    mockRecipeState.recipes = [];
    const e = entry('2026-08-05', 'dinner', { title: '  ' });
    loadWeek([e]);

    useMealPlanStore.getState().setCooked(e.id, true);

    expect(useMealPlanStore.getState().cookRecap?.canLogLeftovers).toBe(false);
  });

  it('is retracted by un-cooking — the tap it was about is undone', () => {
    const dinner = cook(chili(), [onHand('soy sauce')]);
    expect(useMealPlanStore.getState().cookRecap).not.toBeNull();

    useMealPlanStore.getState().setCooked(dinner.id, false);

    expect(useMealPlanStore.getState().cookRecap).toBeNull();
  });

  // Ticking the "Make X" task off on Today is a cooking too, and the whole
  // reason this lives in the store rather than on the meal plan screen. It is
  // also the path that used to raise the leftovers question all by itself.
  it('is raised by a cook logged from the task, leftovers question and all', () => {
    mockRecipeState.recipes = [chili()];
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCookedPaired(dinner.id, true);

    expect(useMealPlanStore.getState().cookRecap).toMatchObject({
      recipeName: 'Chili',
      canLogLeftovers: true,
    });
  });

  it('is retracted by un-ticking that same task', () => {
    mockRecipeState.recipes = [chili()];
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    loadWeek([dinner]);
    useMealPlanStore.getState().setCookedPaired(dinner.id, true);

    useMealPlanStore.getState().setCookedPaired(dinner.id, false);

    expect(useMealPlanStore.getState().cookRecap).toBeNull();
  });

  // Marking last week's dinners cooked on a Sunday is bookkeeping. Asking about
  // each of them would be asking someone to recall five kitchens.
  it('is never raised by a bulk mark', () => {
    mockRecipeState.recipes = [chili()];
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    const a = entry('2026-08-05', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    const b = entry('2026-08-06', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkSetCooked([a.id, b.id], true);

    expect(useMealPlanStore.getState().cookRecap).toBeNull();
  });

  it('carries the entry’s own picks and batch, so it asks about what was actually made', () => {
    mockRecipeState.recipes = [chili()];
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    const dinner = entry('2026-08-05', 'dinner', {
      recipeId: 'r-Chili', title: 'Chili', recipeChoices: ['c-1'], recipeScale: 2,
    });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    expect(useMealPlanStore.getState().cookRecap).toMatchObject({ choices: ['c-1'], scale: 2 });
  });

  // Resolve-or-shrug at the point the pointer is captured, so the sheet's
  // sections don't each repeat a lookup that already failed.
  it('carries no recipe when the one it names has since been deleted', () => {
    mockRecipeState.recipes = [];
    const dinner = entry('2026-08-05', 'dinner', { recipeId: 'r-gone', title: 'Chili' });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    expect(useMealPlanStore.getState().cookRecap).toMatchObject({
      title: 'Chili',
      recipeId: null,
      recipeName: null,
    });
  });

  it('is cleared on request — skipped, or answered out', () => {
    cook(chili(), [onHand('soy sauce')]);

    useMealPlanStore.getState().clearCookRecap();

    expect(useMealPlanStore.getState().cookRecap).toBeNull();
  });
});

// The one claim a cooking makes without being asked: you cannot cook with a
// sealed jar. What it *used up* is still the offer's question above.
describe('a cooking marks what it used as opened', () => {
  const chili = () => recipeWith('Chili', ['soy sauce', 'cumin', 'gochujang']);
  const openedOf = (name: string) =>
    useGroceryStore.getState().items.find(i => i.name === name)?.openedAt ?? null;

  /** A meal of `recipe` on `date`, ticked cooked, with the catalog holding `stocked`. */
  function cookOn(date: string, recipe: Recipe, stocked: GroceryItem[]) {
    mockRecipeState.recipes = [recipe];
    useGroceryStore.setState({ items: stocked });
    const dinner = entry(date, 'dinner', { recipeId: recipe.id, title: recipe.name });
    loadWeek([dinner]);
    useMealPlanStore.getState().setCooked(dinner.id, true);
    return dinner;
  }

  it('opens the lines the app already claims you have', () => {
    cookOn('2026-08-05', chili(), [onHand('soy sauce'), onHand('cumin')]);

    expect(openedOf('soy sauce')).not.toBeNull();
    expect(openedOf('cumin')).not.toBeNull();
  });

  // Same restraint consumedRows imposes on the question: a standing "I always
  // have salt" isn't a packet, and a row the app doesn't think you have wasn't
  // what got cooked with.
  it('leaves a staple and a row it does not claim you have alone', () => {
    cookOn('2026-08-05', recipeWith('Chili', ['salt', 'cumin']), [
      { ...onHand('salt'), isStaple: true },
      { ...onHand('cumin'), onHandUntil: localIso('2026-01-01T00:00') },
    ]);

    expect(openedOf('salt')).toBeNull();
    expect(openedOf('cumin')).toBeNull();
  });

  // A Tuesday dinner is routinely ticked off on Thursday, and openedAt re-dates
  // a use-by day — stamping the tap would hand the jar the days in between.
  it('dates the opening to the meal’s own day once that day has passed', () => {
    cookOn('2026-08-05', chili(), [onHand('soy sauce')]);

    expect(openedOf('soy sauce')).toBe(new Date('2026-08-05T12:00:00').toISOString());
  });

  it('dates today’s cooking to now', () => {
    const today = dayKeyOf(new Date());
    const before = Date.now();
    cookOn(today, chili(), [onHand('soy sauce')]);

    const opened = Date.parse(openedOf('soy sauce')!);
    expect(opened).toBeGreaterThanOrEqual(before);
    expect(opened).toBeLessThanOrEqual(Date.now());
  });

  // Bookkeeping, for the same reason the offer refuses it: the opening dates
  // would be the Sunday somebody caught up on, not the nights they cooked.
  it('is never written by a bulk mark', () => {
    mockRecipeState.recipes = [chili()];
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    const a = entry('2026-08-05', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    const b = entry('2026-08-06', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkSetCooked([a.id, b.id], true);

    expect(openedOf('soy sauce')).toBeNull();
  });

  // The store can't tell an undo from "I haven't cooked this after all", and
  // the same cooking's other write isn't retracted either. Resealing is a tap
  // on the item's own sheet.
  it('is not retracted by un-cooking', () => {
    const dinner = cookOn('2026-08-05', chili(), [onHand('soy sauce')]);

    useMealPlanStore.getState().setCooked(dinner.id, false);

    expect(openedOf('soy sauce')).not.toBeNull();
  });

  it('opens nothing for a free-text meal, which has no ingredients', () => {
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    const dinner = entry('2026-08-05', 'dinner', { title: 'Takeout' });
    loadWeek([dinner]);

    useMealPlanStore.getState().setCooked(dinner.id, true);

    expect(openedOf('soy sauce')).toBeNull();
  });
});

describe('bulkSetCooked', () => {
  it('stamps cookedAt on every named entry not already cooked', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'lunch');
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkSetCooked([a.id, b.id], true);

    for (const e of getEntries()) expect(e.cookedAt).not.toBeNull();
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledTimes(2);
  });

  it('clears cookedAt on every named entry that has one', () => {
    const a = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    loadWeek([a]);

    useMealPlanStore.getState().bulkSetCooked([a.id], false);

    expect(getEntries()[0].cookedAt).toBeNull();
  });

  it('is idempotent — an entry already at the target state is not rewritten', () => {
    const alreadyCooked = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    const alreadyRaw = entry('2026-08-06', 'lunch');
    loadWeek([alreadyCooked, alreadyRaw]);

    useMealPlanStore.getState().bulkSetCooked([alreadyCooked.id], true);
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();

    useMealPlanStore.getState().bulkSetCooked([alreadyRaw.id], false);
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('moves the meal strip coins of each day it changed, and again on undo', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'lunch');
    loadWeek([a, b]);
    mockTaskState.syncMealStripCoins.mockClear();

    useMealPlanStore.getState().bulkSetCooked([a.id, b.id], true);
    expect(mockTaskState.syncMealStripCoins.mock.calls).toEqual([['2026-08-05', true], ['2026-08-06', true]]);
    useMealPlanStore.getState().undoLastAction();
    expect(mockTaskState.syncMealStripCoins).toHaveBeenCalledTimes(4);
  });

  it('does nothing for an empty selection', () => {
    loadWeek([entry('2026-08-05', 'dinner')]);
    useMealPlanStore.getState().bulkSetCooked([], true);
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('registers an undo that restores each entry to its own original cookedAt', () => {
    const a = entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') });
    const b = entry('2026-08-06', 'lunch', { cookedAt: null });
    loadWeek([a, b]);

    useMealPlanStore.getState().bulkSetCooked([a.id, b.id], true);
    useMealPlanStore.getState().undoLastAction();

    const byId = new Map(getEntries().map(e => [e.id, e]));
    expect(byId.get(a.id)!.cookedAt).toBe(localIso('2026-08-05T18:00'));
    expect(byId.get(b.id)!.cookedAt).toBeNull();
  });
});


// ─── Cook tasks (#1402) ─────────────────────────────────────────────────────

describe('meal tasks', () => {
  /**
   * A meal task as `checkMealSlotTasks` would have laid it down that morning —
   * planted directly, because creating one is deliberately not this store's
   * job. That split is the thing most of these tests are about: the meal plan
   * only ever *updates* the row the daily pass wrote, so that swiping today's
   * lunch away isn't undone by planning lunch (see reconcileMealSlot).
   */
  function plantSlotTask(dayKey: string, slot: MealSlot, entry: MealPlanEntry | null = null) {
    return mockTaskState.addTask({
      ...mealSlotTaskDraft(dayKey, slot, entry, 'Meal Plan'),
    } as Partial<Task>);
  }

  const slotTaskFor = (dayKey: string, slot: MealSlot) =>
    mockTaskState.tasks.find(
      t => t.generatedSourceId === mealSlotSourceId(dayKey, slot) && !t.completed
    );

  it('plants as a three-step chain when the slot is empty', () => {
    const task = plantSlotTask('2026-08-05', 'lunch');
    expect(task.title).toBe('Lunch');
    expect(task.generatedKind).toBe('mealSlot');
    expect(task.generatedSourceId).toBe('2026-08-05#lunch');
    expect(task.chainEnabled).toBe(true);
    expect(task.chainItems.map(c => c.title))
      .toEqual(['Choose lunch', 'Prepare lunch', 'Eat lunch']);
    // Choose lunch isn't hidden — it's step 0 of 3, nowhere near the meal
    // itself. Only Eat lunch, the step that finishes the chain, hides until
    // afternoon.
    expect(task.timeSegments).toEqual([]);
    // And its link opens the picker already on the right slot.
    expect(task.linkUrl).toBe('dundundun://mealplan?date=2026-08-05&pick=lunch');
  });

  it('planning a meal never creates a task — only the daily pass does', () => {
    loadWeek();
    useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Frijoles de la olla',
    });
    expect(mockTaskState.addTask).not.toHaveBeenCalled();
  });

  it('planning a recipe rewrites the live row past its first step', () => {
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    mockTaskState.addTask.mockClear();

    useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Frijoles de la olla',
    });

    const task = slotTaskFor('2026-08-05', 'dinner')!;
    // "Already chosen" is the same task with its first step gone.
    expect(task.chainItems.map(c => c.title))
      .toEqual(['Make Frijoles de la olla', 'Eat Frijoles de la olla']);
    expect(task.title).toBe('Frijoles de la olla');
    // Answered with a recipe, so the link opens that instead of the day, and
    // names the meal so its scale and picks travel with it (#2931).
    const planned = useMealPlanStore.getState().entries.find(e => e.date === '2026-08-05' && e.slot === 'dinner')!;
    expect(task.linkUrl).toBe(`dundundun://recipe?id=r1&entry=${planned.id}`);
    expect(mockTaskState.addTask).not.toHaveBeenCalled();
  });

  it('a second recipe in the slot gets a task of its own', () => {
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    const store = useMealPlanStore.getState();
    store.planMeal({ date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Frijoles de la olla' });
    // The first dish is the slot's own task, so nothing is added for it.
    expect(mockTaskState.addTask).toHaveBeenCalledTimes(1);
    mockTaskState.addTask.mockClear();

    store.planMeal({ date: '2026-08-05', slot: 'dinner', recipeId: 'r2', title: 'Cornbread' });
    const second = useMealPlanStore.getState().entries
      .find(e => e.date === '2026-08-05' && e.slot === 'dinner' && e.title === 'Cornbread')!;
    const extra = mockTaskState.tasks.find(
      t => t.generatedSourceId === mealSlotSourceId('2026-08-05', 'dinner', second.id) && !t.completed
    )!;
    expect(extra.chainItems.map(c => c.title)).toEqual(['Make Cornbread', 'Eat Cornbread']);
    // The first dish's task is untouched.
    expect(slotTaskFor('2026-08-05', 'dinner')!.title).toBe('Frijoles de la olla');

    // Removing the second dish takes its task with it.
    useMealPlanStore.getState().removeEntry(second.id);
    expect(mockTaskState.tasks.some(t => t.id === extra.id)).toBe(false);
  });

  it('a second recipe gets no task when the slot has none', () => {
    loadWeek();
    const store = useMealPlanStore.getState();
    store.planMeal({ date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Frijoles de la olla' });
    store.planMeal({ date: '2026-08-05', slot: 'dinner', recipeId: 'r2', title: 'Cornbread' });
    expect(mockTaskState.addTask).not.toHaveBeenCalled();
  });

  it('a leftover or a takeaway leaves one step and no chain at all', () => {
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');

    useMealPlanStore.getState().planMeal({ date: '2026-08-05', slot: 'dinner', title: 'Takeaway' });

    const task = slotTaskFor('2026-08-05', 'dinner')!;
    // There is nothing to cook, so there is nothing to step through — and a
    // single-item chain reads as a plain task everywhere anyway.
    expect(task.chainEnabled).toBe(false);
    expect(task.title).toBe('Eat Takeaway');
  });

  it('clearing the slot puts the choosing back', () => {
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    expect(slotTaskFor('2026-08-05', 'dinner')!.title).toBe('Ragu');

    useMealPlanStore.getState().removeEntry(meal.id);

    const task = slotTaskFor('2026-08-05', 'dinner')!;
    expect(task.title).toBe('Dinner');
    expect(task.chainItems.map(c => c.title))
      .toEqual(['Choose dinner', 'Prepare dinner', 'Eat dinner']);
    // The row itself survives the meal — it's the day's dinner question, not
    // the meal's task.
    expect(mockTaskState.deleteTask).not.toHaveBeenCalled();
  });

  it('a move rewrites both slots', () => {
    // Two slots change, and only one of them is the one being moved to. The
    // dates are already right on both — a meal task's day comes from its source
    // id and never moves, so a meal changing day is two rows changing content.
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    plantSlotTask('2026-08-07', 'breakfast');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;

    useMealPlanStore.getState().moveEntry(meal.id, { date: '2026-08-07', slot: 'breakfast' });

    // Where it landed…
    const landed = slotTaskFor('2026-08-07', 'breakfast')!;
    expect(landed.title).toBe('Ragu');
    expect(dayKeyOf(new Date(landed.dueDate!))).toBe('2026-08-07');
    // …and the slot it left, which is the half a one-sided reconcile misses.
    expect(slotTaskFor('2026-08-05', 'dinner')!.title).toBe('Dinner');

    // Never the date: that's the user's to move, and rewriting a row they
    // deferred back onto today is the one thing this must not do.
    expect(mockTaskState.updateTask.mock.calls.every(call => !('dueDate' in call[1]))).toBe(true);
    // Written as a consequence of the meal moving, not as the user ducking it.
    expect(mockTaskState.updateTask.mock.calls[0][2]).toEqual({ skipPostponeCount: true });
  });

  it('retitles the row when the meal is renamed', () => {
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: 'Beans',
    })!;
    useMealPlanStore.getState().renameEntry(meal.id, 'Frijoles');
    expect(slotTaskFor('2026-08-05', 'dinner')!.title).toBe('Eat Frijoles');
  });

  it('leaves the steps alone once the chain has been started', () => {
    // chainIndex > 0 means a step has been ticked and the next row spawned, and
    // the index is only meaningful against the list it came from. Step 1 of
    // [Choose, Prepare, Eat] has no honest answer in [Make X, Eat X].
    loadWeek();
    const planted = plantSlotTask('2026-08-05', 'dinner');
    mockTaskState.updateTask(planted.id, { chainIndex: 1 } as Partial<Task>);

    useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    });

    const task = slotTaskFor('2026-08-05', 'dinner')!;
    expect(task.chainItems.map(c => c.title))
      .toEqual(['Choose dinner', 'Prepare dinner', 'Eat dinner']);
    // The fields that aren't the steps still chase the meal.
    expect(task.title).toBe('Ragu');
  });

  it('leaves a cooked meal alone rather than re-titling its row', () => {
    loadWeek([entry('2026-08-05', 'dinner', {
      recipeId: 'r1', title: 'Ragu', cookedAt: localIso('2026-08-05T18:00'),
    })]);
    plantSlotTask('2026-08-05', 'dinner');
    const cooked = getEntries()[0];
    mockTaskState.updateTask.mockClear();

    useMealPlanStore.getState().moveEntry(cooked.id, { date: '2026-08-07' });
    // The night has happened; re-dating its row at that point edits history.
    expect(mockTaskState.updateTask).not.toHaveBeenCalled();
  });

  it('setLogMeal writes the per-meal answer and touches no task', () => {
    // Unlike setCookTask there is nothing to reconcile: what this gates is an
    // offer made when the meal is finished, not a row on a list.
    loadWeek();
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    expect(meal.logMeal).toBeNull();

    useMealPlanStore.getState().setLogMeal(meal.id, false);
    expect(useMealPlanStore.getState().entries.find(e => e.id === meal.id)!.logMeal).toBe(false);
  });

  it('setLogMeal hands the question back to the setting with null', () => {
    loadWeek();
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    useMealPlanStore.getState().setLogMeal(meal.id, false);
    useMealPlanStore.getState().setLogMeal(meal.id, null);
    expect(useMealPlanStore.getState().entries.find(e => e.id === meal.id)!.logMeal).toBeNull();
  });

  it('setCookTask(false) removes the row and stops it coming back', () => {
    // The per-meal "no" survives the fold — it's the one thing a meal task
    // inherits from the cook task it replaces.
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    expect(slotTaskFor('2026-08-05', 'dinner')).toBeDefined();

    useMealPlanStore.getState().setCookTask(meal.id, false);
    expect(slotTaskFor('2026-08-05', 'dinner')).toBeUndefined();
    // Deleted as the app tidying up, not as the user deciding — so no opt-out
    // is written back onto the row that already says it.
    expect(mockTaskState.deleteTask).toHaveBeenCalledWith(
      expect.any(String), { skipGeneratedOptOut: true, ignoreUnlockLock: true }
    );
  });

  it('marking cooked makes the live step read ready and completes nothing', () => {
    // Ticking is what earns the coins, so marking a meal cooked leaves that to
    // the person. Each step after this one is spawned already marked.
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;

    useMealPlanStore.getState().setCooked(meal.id, true);

    expect(slotTaskFor('2026-08-05', 'dinner')?.generatedReadyAt).toEqual(expect.any(String));
    expect(mockTaskState.completeTask).not.toHaveBeenCalled();
  });

  it('un-marking a cooked meal clears the ready mark', () => {
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    useMealPlanStore.getState().setCooked(meal.id, true);

    useMealPlanStore.getState().setCooked(meal.id, false);

    expect(slotTaskFor('2026-08-05', 'dinner')?.generatedReadyAt).toBeNull();
  });

  it('un-ticking a cooked meal reopens the step that ended the chain', () => {
    loadWeek();
    const planted = plantSlotTask('2026-08-05', 'dinner');
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', title: 'Takeaway',
    })!;
    useMealPlanStore.getState().setCooked(meal.id, true);
    // The person ticks the step that ends the chain.
    mockTaskState.completeTask(planted.id);
    mockTaskState.uncompleteTask.mockClear();

    useMealPlanStore.getState().setCooked(meal.id, false);
    expect(mockTaskState.uncompleteTask).toHaveBeenCalledWith(planted.id);
  });

  it('setCookedPaired resolves an entry outside the loaded window', () => {
    const offscreen = entry('2026-09-20', 'dinner', { recipeId: 'r1' });
    (dbGetMealPlanEntry as jest.Mock).mockReturnValue(offscreen);
    loadWeek();

    const undo = useMealPlanStore.getState().setCookedPaired(offscreen.id, true);
    expect(undo).not.toBeNull();
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: offscreen.id, cookedAt: expect.any(String) })
    );
  });

  it('setCookedPaired returns null when there is nothing to do', () => {
    loadWeek([entry('2026-08-05', 'dinner', { cookedAt: localIso('2026-08-05T18:00') })]);
    const cooked = getEntries()[0];
    expect(useMealPlanStore.getState().setCookedPaired(cooked.id, true)).toBeNull();
    expect(useMealPlanStore.getState().setCookedPaired('nope', true)).toBeNull();
  });

  it('setCookTask(true) is the one way a row appears outside the daily pass', () => {
    // An explicit per-meal yes beats the day's set of meals, the same way the
    // cook task's own tri-state beat the global setting: a lunch you cook once
    // a month can have a task without lunch being a meal you want asked about
    // every day.
    loadWeek();
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'lunch', recipeId: 'r1', title: 'Ragu',
    })!;
    expect(slotTaskFor('2026-08-05', 'lunch')).toBeUndefined();

    useMealPlanStore.getState().setCookTask(meal.id, true);

    const task = slotTaskFor('2026-08-05', 'lunch')!;
    expect(task.chainItems.map(c => c.title)).toEqual(['Make Ragu', 'Eat Ragu']);
  });

  it('writes no task while Today shows the meal strip, even when a meal asks for one', () => {
    // The strip stands in for the meal tasks, and the daily pass would only
    // drop a row written here at the next foreground.
    mockMealsOnToday = 'top';
    try {
      loadWeek();
      const meal = useMealPlanStore.getState().planMeal({
        date: '2026-08-05', slot: 'lunch', recipeId: 'r1', title: 'Ragu',
      })!;
      useMealPlanStore.getState().setCookTask(meal.id, true);
      expect(slotTaskFor('2026-08-05', 'lunch')).toBeUndefined();
    } finally {
      mockMealsOnToday = 'inline';
    }
  });

  it('reads a meal whose recipe was deleted as the typed meal it now is', () => {
    // The entry keeps the pointer on purpose; the task mustn't read it as a
    // recipe to make, or its link opens "This recipe is gone".
    mockRecipeState.initialized = true;
    loadWeek();
    plantSlotTask('2026-08-05', 'dinner');

    useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r-gone', title: 'Chili',
    });

    const task = slotTaskFor('2026-08-05', 'dinner')!;
    expect(task.title).toBe('Eat Chili');
    expect(task.chainEnabled).toBe(false);
    expect(task.linkUrl).toBe('dundundun://mealplan?date=2026-08-05');
  });

  it('reconcileRecipeSlots turns "Make X" back into a typed meal once X is deleted', () => {
    mockRecipeState.initialized = true;
    mockRecipeState.recipes = [recipeWith('Chili', [])];
    const thursday = entry('2026-08-06', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    // Monday is outside the loaded week: the reconcile has to reach it too.
    const monday = entry('2026-08-10', 'dinner', { recipeId: 'r-Chili', title: 'Chili' });
    loadWeek([thursday]);
    plantSlotTask('2026-08-06', 'dinner', thursday);
    plantSlotTask('2026-08-10', 'dinner', monday);
    expect(slotTaskFor('2026-08-06', 'dinner')!.linkUrl).toBe(`dundundun://recipe?id=r-Chili&entry=${thursday.id}`);

    // What useRecipeStore.deleteRecipe does: the recipe leaves the list, then
    // the plan is told.
    mockRecipeState.recipes = [];
    (dbGetMealPlanEntriesForRecipe as jest.Mock).mockReturnValue([thursday, monday]);
    (dbGetMealPlanEntries as jest.Mock).mockImplementation((start: string) =>
      start === '2026-08-10' ? [monday] : []);
    useMealPlanStore.getState().reconcileRecipeSlots(['r-Chili']);

    for (const day of ['2026-08-06', '2026-08-10']) {
      const task = slotTaskFor(day, 'dinner')!;
      expect(task.title).toBe('Eat Chili');
      expect(task.chainItems.map(c => c.title)).toEqual(['Eat Chili']);
      expect(task.linkUrl).toBe(`dundundun://mealplan?date=${day}`);
    }
    expect(dbGetMealPlanEntriesForRecipe).toHaveBeenCalledWith('r-Chili');
    // The plan itself is untouched: the pointer stays, so last Tuesday isn't blanked.
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });

  it('a slot with no task is left alone entirely', () => {
    // Every mutation reconciles, and most days have no meal task at all — a
    // slot nobody enabled, a day the pass hasn't reached. None of them should
    // write anything.
    loadWeek();
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    useMealPlanStore.getState().moveEntry(meal.id, { date: '2026-08-06' });
    useMealPlanStore.getState().removeEntry(meal.id);

    expect(mockTaskState.addTask).not.toHaveBeenCalled();
    expect(mockTaskState.updateTask).not.toHaveBeenCalled();
    expect(mockTaskState.deleteTask).not.toHaveBeenCalled();
  });
});

describe('retitleRecipeEntries', () => {
  const slotTaskFor = (dayKey: string, slot: MealSlot) =>
    mockTaskState.tasks.find(
      t => t.generatedSourceId === mealSlotSourceId(dayKey, slot) && !t.completed
    );
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));

  it('rewrites the captured title everywhere the recipe is planned, the task and the event with it', async () => {
    mockMealCalendarId = 'cal-1';
    const thursday = entry('2026-08-06', 'dinner', {
      recipeId: 'r1', title: 'Chicken thing', calendarEventId: 'evt-1',
    });
    // Outside the loaded week, and cooked: the calendar is the household's
    // record of the week, and the plan row already shows the new name.
    const lastMonth = entry('2026-07-02', 'dinner', {
      recipeId: 'r1', title: 'Chicken thing', calendarEventId: 'evt-0', cookedAt: localIso('2026-07-02T19:00'),
    });
    loadWeek([thursday]);
    mockTaskState.addTask({ ...mealSlotTaskDraft('2026-08-06', 'dinner', thursday, 'Meal Plan') } as Partial<Task>);
    (dbGetMealPlanEntriesForRecipe as jest.Mock).mockReturnValue([lastMonth, thursday]);

    useMealPlanStore.getState().retitleRecipeEntries('r1', 'Lemon garlic chicken');
    await settle();

    expect(getEntries()[0].title).toBe('Lemon garlic chicken');
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: lastMonth.id, title: 'Lemon garlic chicken' })
    );
    expect(slotTaskFor('2026-08-06', 'dinner')!.chainItems.map(c => c.title))
      .toEqual(['Make Lemon garlic chicken', 'Eat Lemon garlic chicken']);
    expect(mockMoveAllDayEvent).toHaveBeenCalledWith('evt-1', 'cal-1', expect.objectContaining({
      title: 'Dinner: Lemon garlic chicken',
    }));
    expect(mockMoveAllDayEvent).toHaveBeenCalledWith('evt-0', 'cal-1', expect.objectContaining({
      title: 'Dinner: Lemon garlic chicken',
    }));
  });

  it('leaves a leftover alone, and writes nothing already up to date', () => {
    const leftover = entry('2026-08-06', 'dinner', { recipeId: 'r1', leftoverId: 'lo-1', title: 'Chili (2 days old)' });
    const current = entry('2026-08-07', 'dinner', { recipeId: 'r1', title: 'Chili' });
    loadWeek([leftover, current]);
    (dbGetMealPlanEntriesForRecipe as jest.Mock).mockReturnValue([leftover, current]);

    useMealPlanStore.getState().retitleRecipeEntries('r1', 'Chili');

    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
    expect(getEntries().map(e => e.title)).toEqual(['Chili (2 days old)', 'Chili']);
  });

  it('refuses a blank name', () => {
    (dbGetMealPlanEntriesForRecipe as jest.Mock).mockReturnValue([entry('2026-08-07', 'dinner', { recipeId: 'r1' })]);
    useMealPlanStore.getState().retitleRecipeEntries('r1', '   ');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
  });
});

describe('meal tasks and the undo queue', () => {
  it('arms no task-store undo when setCookTask(false) takes a row', () => {
    loadWeek();
    mockTaskState.addTask({
      ...mealSlotTaskDraft('2026-08-05', 'dinner', null, 'Meal Plan'),
    } as Partial<Task>);
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;

    useMealPlanStore.getState().setCookTask(meal.id, false);

    // The meal's own answer owns this; a competing "Task deleted" under the
    // next shake would be a second offer for one gesture.
    expect(mockTaskState.setLastAction).toHaveBeenCalledWith(null);
  });

  it('arms the bulk delete itself, not whatever came before it', () => {
    loadWeek();
    const a = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    const b = useMealPlanStore.getState().planMeal({
      date: '2026-08-06', slot: 'dinner', recipeId: 'r2', title: 'Salmon',
    })!;

    useMealPlanStore.getState().bulkDeleteEntries([a.id, b.id]);

    expect(useMealPlanStore.getState().lastAction!.label).toBe('Removed 2 meals');
  });
});

describe('calendar events (#1494)', () => {
  /** Lets the fire-and-forget reconcile settle before asserting on it. */
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));

  it('writes nothing while no calendar is picked', async () => {
    loadWeek();
    useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    });
    await settle();

    expect(mockCreateAllDayEvent).not.toHaveBeenCalled();
    expect(getEntries()[0].calendarEventId).toBeNull();
  });

  it('creates an all-day event for a planned meal and links it back', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek();
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    await settle();

    expect(mockCreateAllDayEvent).toHaveBeenCalledWith('cal-1', {
      title: 'Dinner: Ragu',
      date: expect.any(Date),
    });
    // The id is persisted, not just held in memory — otherwise the next
    // reconcile writes a second event for the same night.
    expect(getEntries().find(e => e.id === meal.id)!.calendarEventId).toBe('evt-new');
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: meal.id, calendarEventId: 'evt-new' })
    );
  });

  it('updates the existing event in place when a meal moves day', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek([entry('2026-08-05', 'dinner', { id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1' })]);

    useMealPlanStore.getState().moveEntry('m-a', { date: '2026-08-07' });
    await settle();

    expect(mockMoveAllDayEvent).toHaveBeenCalledWith('evt-1', 'cal-1', expect.objectContaining({
      title: 'Dinner: Ragu',
    }));
    expect(mockCreateAllDayEvent).not.toHaveBeenCalled();
  });

  it('renames the event when the meal is renamed', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek([entry('2026-08-05', 'dinner', { id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1' })]);

    useMealPlanStore.getState().renameEntry('m-a', 'Lasagne');
    await settle();

    expect(mockMoveAllDayEvent).toHaveBeenCalledWith('evt-1', 'cal-1', expect.objectContaining({
      title: 'Dinner: Lasagne',
    }));
  });

  it('deletes the event when the meal is removed', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek([entry('2026-08-05', 'dinner', { id: 'm-a', calendarEventId: 'evt-1' })]);

    useMealPlanStore.getState().removeEntry('m-a');

    expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-1');
  });

  it('deletes the event found by its server id when a restored phone\'s local id names nothing (#2950)', async () => {
    mockMealCalendarId = 'cal-1';
    mockEventExists.mockResolvedValueOnce(false);
    mockEventsWithExternalId.mockResolvedValueOnce([{ id: 'evt-this-phone', allDay: true, calendarId: 'cal-1' }]);
    loadWeek([entry('2026-08-05', 'dinner', {
      id: 'm-a', calendarEventId: 'evt-old-phone', calendarEventExternalId: 'ext-1',
    })]);

    useMealPlanStore.getState().removeEntry('m-a');
    await settle();

    expect(mockEventsWithExternalId).toHaveBeenCalledWith('ext-1');
    expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-this-phone');
    expect(mockDeleteCalendarEvent).not.toHaveBeenCalledWith('evt-old-phone');
  });

  it('deletes the event of a meal whose id was only just written back', async () => {
    // The undo closure captured the entry before reconcileMealEvent had an id
    // to write, so dropMealEvent has to re-resolve the row — trusting the
    // closure's copy leaks the event for good.
    mockMealCalendarId = 'cal-1';
    loadWeek();
    useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    });
    await settle();

    useMealPlanStore.getState().undoLastAction();

    expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-new');
  });

  it('deletes every event a bulk delete takes', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek([
      entry('2026-08-05', 'dinner', { id: 'm-a', calendarEventId: 'evt-1' }),
      entry('2026-08-06', 'dinner', { id: 'm-b', calendarEventId: 'evt-2' }),
    ]);

    useMealPlanStore.getState().bulkDeleteEntries(['m-a', 'm-b']);

    expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-1');
    expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-2');
  });

  it('gives a copied week its own events rather than the source week\'s', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-05', 'dinner', { id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1' }),
    ]);

    useMealPlanStore.getState().copyWeek('2026-08-03', '2026-08-10');
    await settle();

    // Two rows pointing at one device event means whichever reconciles last
    // rewrites the other's night.
    expect(mockMoveAllDayEvent).not.toHaveBeenCalledWith('evt-1', expect.anything(), expect.anything());
    expect(mockCreateAllDayEvent).toHaveBeenCalledWith('cal-1', expect.objectContaining({
      title: 'Dinner: Ragu',
    }));
  });

  it('leaves a cooked meal on the calendar when it is ticked off', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek([entry('2026-08-05', 'dinner', { id: 'm-a', calendarEventId: 'evt-1' })]);

    useMealPlanStore.getState().setCooked('m-a', true);
    await settle();

    expect(mockDeleteCalendarEvent).not.toHaveBeenCalled();
  });

  // #2950: the calendar server's id is kept beside the device's, so a backup
  // restored on a new phone finds the old phone's events rather than writing
  // each one again.
  it('links the server id of the event it writes, beside the event id', async () => {
    mockMealCalendarId = 'cal-1';
    mockExternalIds.mockResolvedValueOnce({ 'evt-new': 'ext-new' });
    loadWeek();
    const meal = useMealPlanStore.getState().planMeal({
      date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Ragu',
    })!;
    await settle();

    expect(getEntries().find(e => e.id === meal.id)).toMatchObject({
      calendarEventId: 'evt-new', calendarEventExternalId: 'ext-new',
    });
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: meal.id, calendarEventId: 'evt-new', calendarEventExternalId: 'ext-new' })
    );
  });

  it('moves a restored meal\'s event, found by its server id, rather than writing a second one', async () => {
    mockMealCalendarId = 'cal-1';
    // The old phone's local id names nothing here; its event came down from
    // the shared calendar under the same server id and a new local one.
    loadWeek([entry('2026-08-05', 'dinner', {
      id: 'm-a', title: 'Ragu', calendarEventId: 'evt-old-phone', calendarEventExternalId: 'ext-1',
    })]);
    mockMoveAllDayEvent.mockImplementationOnce(() => Promise.resolve(null as unknown as string));
    mockEventsWithExternalId.mockResolvedValueOnce([{ id: 'evt-this-phone', allDay: true, calendarId: 'cal-1' }]);

    useMealPlanStore.getState().moveEntry('m-a', { date: '2026-08-07' });
    await settle();

    expect(mockEventsWithExternalId).toHaveBeenCalledWith('ext-1');
    expect(mockMoveAllDayEvent).toHaveBeenLastCalledWith('evt-this-phone', 'cal-1', {
      title: 'Dinner: Ragu',
      date: dayKeyToDate('2026-08-07'),
    });
    expect(mockCreateAllDayEvent).not.toHaveBeenCalled();
    expect(getEntries().find(e => e.id === 'm-a')).toMatchObject({
      calendarEventId: 'evt-this-phone', calendarEventExternalId: 'ext-1',
    });
  });

  it('writes a fresh event for a restored meal whose server id finds several copies', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek([entry('2026-08-05', 'dinner', {
      id: 'm-a', title: 'Ragu', calendarEventId: 'evt-old-phone', calendarEventExternalId: 'ext-1',
    })]);
    mockMoveAllDayEvent.mockImplementationOnce(() => Promise.resolve(null as unknown as string));
    mockEventsWithExternalId.mockResolvedValueOnce([
      { id: 'evt-a', allDay: true, calendarId: 'cal-1' },
      { id: 'evt-b', allDay: true, calendarId: 'cal-1' },
    ]);

    useMealPlanStore.getState().renameEntry('m-a', 'Lasagne');
    await settle();

    expect(mockMoveAllDayEvent).toHaveBeenCalledTimes(1);
    expect(mockCreateAllDayEvent).toHaveBeenCalledWith('cal-1', expect.objectContaining({ title: 'Dinner: Lasagne' }));
    expect(getEntries().find(e => e.id === 'm-a')!.calendarEventId).toBe('evt-new');
  });

  it('gives a copied meal no server id of its own until its own event is written', async () => {
    mockMealCalendarId = 'cal-1';
    loadWeek();
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue([
      entry('2026-08-05', 'dinner', {
        id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1', calendarEventExternalId: 'ext-1',
      }),
    ]);

    useMealPlanStore.getState().copyWeek('2026-08-03', '2026-08-10');

    const inserted = (dbInsertMealPlanEntry as jest.Mock).mock.calls.map(c => c[0] as MealPlanEntry);
    expect(inserted.length).toBeGreaterThan(0);
    expect(inserted.every(e => e.calendarEventId === null && e.calendarEventExternalId === null)).toBe(true);
  });

  // #2950: the event is this device's, so a change made on another device
  // reaches it only through the reconcile the sync reload runs.
  describe('after a sync', () => {
    const synced = (over: { mealEntryIds?: string[]; removedMealEvents?: { eventId: string; externalId: string | null; date: string }[] }) => ({
      mealEntryIds: [], removedMealEvents: [], ...over,
    });

    it('moves this device\'s event when another device moved the meal', async () => {
      mockMealCalendarId = 'cal-1';
      // The row as the reload re-read it: Wednesday's dinner, now on Friday.
      loadWeek([entry('2026-08-07', 'dinner', { id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1' })]);

      useMealPlanStore.getState().reconcileSyncedEvents(synced({ mealEntryIds: ['m-a'] }));
      await settle();

      expect(mockMoveAllDayEvent).toHaveBeenCalledWith('evt-1', 'cal-1', {
        title: 'Dinner: Ragu',
        date: dayKeyToDate('2026-08-07'),
      });
      expect(mockCreateAllDayEvent).not.toHaveBeenCalled();
    });

    it('reads a meal outside the loaded week from SQLite', async () => {
      mockMealCalendarId = 'cal-1';
      loadWeek();
      (dbGetMealPlanEntry as jest.Mock).mockImplementation((id: string) =>
        id === 'm-far' ? entry('2026-09-18', 'lunch', { id: 'm-far', title: 'Soup', calendarEventId: 'evt-far' }) : null
      );

      useMealPlanStore.getState().reconcileSyncedEvents(synced({ mealEntryIds: ['m-far'] }));
      await settle();

      expect(mockMoveAllDayEvent).toHaveBeenCalledWith('evt-far', 'cal-1', expect.objectContaining({
        title: 'Lunch: Soup',
      }));
    });

    it('writes no event for a synced meal this device never wrote one for', async () => {
      mockMealCalendarId = 'cal-1';
      loadWeek([entry('2026-08-07', 'dinner', { id: 'm-a', calendarEventId: null })]);

      useMealPlanStore.getState().reconcileSyncedEvents(synced({ mealEntryIds: ['m-a'] }));
      await settle();

      expect(mockCreateAllDayEvent).not.toHaveBeenCalled();
      expect(mockMoveAllDayEvent).not.toHaveBeenCalled();
      expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
    });

    it('links the fresh event when the old one had gone, same as a local edit', async () => {
      mockMealCalendarId = 'cal-1';
      mockMoveAllDayEvent.mockImplementation(() => Promise.resolve(null as unknown as string));
      loadWeek([entry('2026-08-07', 'dinner', { id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1' })]);

      useMealPlanStore.getState().reconcileSyncedEvents(synced({ mealEntryIds: ['m-a'] }));
      await settle();

      expect(mockCreateAllDayEvent).toHaveBeenCalledWith('cal-1', expect.objectContaining({ title: 'Dinner: Ragu' }));
      expect(getEntries()[0].calendarEventId).toBe('evt-new');
      // The row is another device's edit, not this one's: the link is written
      // on its own and the row keeps its sync stamp, so the next merge can't
      // put this device's copy over the peer's. A local edit's reconcile
      // (retitleRecipeEntries above) still writes the whole row.
      expect(dbUpdateMealCalendarLink).toHaveBeenCalledWith('m-a', expect.objectContaining({ calendarEventId: 'evt-new' }));
      expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
    });

    it('deletes this device\'s event when no calendar is picked any more, same as a local edit', async () => {
      loadWeek([entry('2026-08-07', 'dinner', { id: 'm-a', calendarEventId: 'evt-1' })]);

      useMealPlanStore.getState().reconcileSyncedEvents(synced({ mealEntryIds: ['m-a'] }));
      await settle();

      expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-1');
      expect(getEntries()[0].calendarEventId).toBeNull();
      expect(dbUpdateMealCalendarLink).toHaveBeenCalledWith('m-a', { calendarEventId: null, calendarEventExternalId: null });
      expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
    });

    it('deletes the event of a meal another device removed', async () => {
      mockMealCalendarId = 'cal-1';
      loadWeek();

      useMealPlanStore.getState().reconcileSyncedEvents(synced({
        removedMealEvents: [{ eventId: 'evt-9', externalId: null, date: dayKeyOf(new Date()) }],
      }));
      await settle();

      expect(mockDeleteCalendarEvent).toHaveBeenCalledWith('evt-9');
    });

    // Without access the move fails, the fallback creates nothing, and the
    // null it returns would have been written over the link.
    it('touches nothing without calendar access, so no link is lost', async () => {
      mockCalendarPermission = 'denied';
      mockMealCalendarId = 'cal-1';
      loadWeek([entry('2026-08-07', 'dinner', { id: 'm-a', title: 'Ragu', calendarEventId: 'evt-1' })]);

      useMealPlanStore.getState().reconcileSyncedEvents(synced({
        mealEntryIds: ['m-a'],
        removedMealEvents: [{ eventId: 'evt-9', externalId: null, date: dayKeyOf(new Date()) }],
      }));
      await settle();

      expect(mockMoveAllDayEvent).not.toHaveBeenCalled();
      expect(mockDeleteCalendarEvent).not.toHaveBeenCalled();
      expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
      expect(getEntries()[0].calendarEventId).toBe('evt-1');
    });
  });
});

// ─── finishCookForRecipe — Done on a cook timer's Live Activity ─────────────
//
// The recipe-shaped door onto the pairing setCookedPaired is the entry-shaped
// door onto: the caller knows which dish came off the heat and nothing else.
describe('finishCookForRecipe', () => {
  const today = dayKeyOf(new Date());
  const stats = { cookCount: 3, lastCookedAt: localIso('2026-01-01T00:00') };

  /**
   * Today's plan as SQLite would answer it. Both reads are stubbed because
   * both happen for real: this action reads the day, and `setCookedPaired`
   * re-resolves the row it names — an entry outside the loaded window is the
   * normal case here, since the plan screen may never have been opened.
   */
  function planToday(rows: MealPlanEntry[]) {
    const byId = new Map(rows.map(r => [r.id, r]));
    (dbGetMealPlanEntries as jest.Mock).mockReturnValue(rows);
    (dbGetMealPlanEntry as jest.Mock).mockImplementation((id: string) => byId.get(id) ?? null);
    // Writes land back in the map, so the undo below re-resolves the row as it
    // now stands rather than as it was — otherwise `setCooked`'s own guard
    // reads it as already un-ticked and does nothing.
    (dbUpdateMealPlanEntry as jest.Mock).mockImplementation((row: MealPlanEntry) => {
      byId.set(row.id, row);
    });
  }

  afterEach(() => {
    (dbUpdateMealPlanEntry as jest.Mock).mockReset();
  });

  beforeEach(() => {
    // The pairing looks the recipe up before it bumps anything, so the library
    // has to hold the dish being cooked in every one of these.
    mockRecipeState.recipes = [{ ...recipeWith('Ragu', []), id: 'r1' }];
    mockRecipeState.markCooked.mockReturnValue(stats);
  });

  it('ticks off today’s planned meal for that recipe', () => {
    const dinner = entry(today, 'dinner', { recipeId: 'r1', title: 'Ragu' });
    planToday([dinner]);

    useMealPlanStore.getState().finishCookForRecipe('r1');

    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, cookedAt: expect.any(String) })
    );
    expect(mockRecipeState.markCooked).toHaveBeenCalledWith('r1');
  });

  // The post-cook sheet is the point of preferring the plan: the rating, the
  // fridge and the used-up ingredients are questions about the cooking, not
  // about which surface the tap landed on.
  it('raises the post-cook sheet, same as ticking the row would', () => {
    mockRecipeState.recipes = [recipeWith('Chili', ['soy sauce', 'cumin'])];
    useGroceryStore.setState({ items: [onHand('soy sauce')] });
    planToday([entry(today, 'dinner', { recipeId: 'r-Chili', title: 'Chili' })]);

    useMealPlanStore.getState().finishCookForRecipe('r-Chili');

    expect(useMealPlanStore.getState().cookRecap).toMatchObject({ recipeName: 'Chili' });
  });

  // The loaded window is whatever the plan screen last asked for, and is empty
  // until someone opens it — a cook started from the recipe library must still
  // find the meal it was planned as.
  it('reads the day straight from SQLite rather than the loaded window', () => {
    loadWeek();
    const dinner = entry(today, 'dinner', { recipeId: 'r1', title: 'Ragu' });
    planToday([dinner]);

    useMealPlanStore.getState().finishCookForRecipe('r1');

    expect(dbGetMealPlanEntries).toHaveBeenLastCalledWith(today, today);
    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, cookedAt: expect.any(String) })
    );
  });

  it('bumps the recipe’s own counters when nothing on the plan matches', () => {
    planToday([entry(today, 'dinner', { recipeId: 'r2', title: 'Something else' })]);

    useMealPlanStore.getState().finishCookForRecipe('r1');

    expect(mockRecipeState.markCooked).toHaveBeenCalledWith('r1');
    expect(dbUpdateMealPlanEntry).not.toHaveBeenCalled();
    // No entry, so no sheet — CookRecap is built around an entry id.
    expect(useMealPlanStore.getState().cookRecap).toBeNull();
  });

  // CookingBar and the Live Activity both read a running cook timer
  // as "still cooking", so finishing the cook has to end it.
  it('stops the recipe’s cook timer, with or without a plan entry', () => {
    planToday([entry(today, 'dinner', { recipeId: 'r1', title: 'Ragu' })]);
    useMealPlanStore.getState().finishCookForRecipe('r1');
    expect(mockRecipeState.stopCookTimer).toHaveBeenCalledWith('r1');

    mockRecipeState.stopCookTimer.mockClear();
    planToday([]);
    useMealPlanStore.getState().finishCookForRecipe('r1');
    expect(mockRecipeState.stopCookTimer).toHaveBeenCalledWith('r1');
  });

  it('does nothing at all for a recipe that no longer exists', () => {
    mockRecipeState.recipes = [];

    useMealPlanStore.getState().finishCookForRecipe('r-gone');

    expect(mockRecipeState.markCooked).not.toHaveBeenCalled();
    expect(useMealPlanStore.getState().lastAction).toBeNull();
  });

  // A Done pressed by accident on a Lock Screen is exactly the tap worth being
  // able to take back: lastCookedAt steers the suggestion ranking for weeks.
  it('registers an undo that puts the meal and the counters back', () => {
    const dinner = entry(today, 'dinner', { recipeId: 'r1', title: 'Ragu' });
    planToday([dinner]);

    useMealPlanStore.getState().finishCookForRecipe('r1');
    const action = useMealPlanStore.getState().lastAction!;
    expect(action.label).toBe('Cooked “Ragu”');

    action.undo();

    expect(dbUpdateMealPlanEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: dinner.id, cookedAt: null })
    );
    expect(mockRecipeState.restoreCookStats).toHaveBeenCalledWith('r1', stats);
  });

  it('puts a running cook timer back on undo, rather than leaving it stopped and logged', () => {
    const running = { timerStartedAt: localIso('2026-01-01T18:00'), timerElapsedSeconds: 0 };
    mockRecipeState.cookTimerSnapshot.mockReturnValueOnce(running);
    planToday([entry(today, 'dinner', { recipeId: 'r1', title: 'Ragu' })]);

    useMealPlanStore.getState().finishCookForRecipe('r1');
    useMealPlanStore.getState().lastAction!.undo();

    expect(mockRecipeState.restoreCookTimers).toHaveBeenCalledWith('r1', running);
  });

  it('registers an undo for the off-plan cooking too', () => {
    useMealPlanStore.getState().finishCookForRecipe('r1');
    const action = useMealPlanStore.getState().lastAction!;
    expect(action.label).toBe('Cooked “Ragu”');

    action.undo();

    expect(mockRecipeState.restoreCookStats).toHaveBeenCalledWith('r1', stats);
  });

  // A dish cooked twice in a day ticks the row that hasn't happened yet.
  it('skips a row already ticked off and takes the next one', () => {
    const lunch = entry(today, 'lunch', {
      recipeId: 'r1', title: 'Ragu', cookedAt: localIso('2026-01-01T12:00'),
    });
    const dinner = entry(today, 'dinner', { recipeId: 'r1', title: 'Ragu' });
    planToday([lunch, dinner]);

    useMealPlanStore.getState().finishCookForRecipe('r1');

    expect(dbUpdateMealPlanEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: dinner.id, cookedAt: expect.any(String) })
    );
  });
});

describe('fillCalendarExternalIds (#2950)', () => {
  const { dbFillMealCalendarExternalIds } = jest.requireMock('../db/database') as {
    dbFillMealCalendarExternalIds: jest.Mock;
  };

  it('fills the loaded window in memory for the rows the database write filled', () => {
    dbFillMealCalendarExternalIds.mockReturnValueOnce(['m-a']);
    useMealPlanStore.setState({
      entries: [
        entry('2026-08-05', 'dinner', { id: 'm-a', calendarEventId: 'evt-a' }),
        entry('2026-08-06', 'dinner', { id: 'm-b', calendarEventId: 'evt-b' }),
      ],
    });
    const found = { 'evt-a': 'ext-a', 'evt-b': 'ext-b' };

    useMealPlanStore.getState().fillCalendarExternalIds(found);

    expect(dbFillMealCalendarExternalIds).toHaveBeenCalledWith(found);
    const byId = Object.fromEntries(useMealPlanStore.getState().entries.map(e => [e.id, e]));
    expect(byId['m-a'].calendarEventExternalId).toBe('ext-a');
    expect(byId['m-b'].calendarEventExternalId ?? null).toBeNull();
  });
});

describe('the weekly pool', () => {
  const WEEK = '2026-08-03';
  const store = () => useMealPlanStore.getState();

  it('adds a meal to a week with no day, ordered after what is already there', () => {
    const a = store().addToPool(WEEK, { recipeId: 'r1', title: '  Tacos ' })!;
    const b = store().addToPool(WEEK, { title: 'Soup' })!;

    expect(a.title).toBe('Tacos');
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    expect(dbInsertWeekPoolEntry).toHaveBeenCalledWith(a);
    expect(store().pool.map(e => e.id)).toEqual([a.id, b.id]);
    // Not a planned meal: nothing reaches the plan or its side effects.
    expect(dbInsertMealPlanEntry).not.toHaveBeenCalled();
  });

  it('refuses a title that cleans to nothing', () => {
    expect(store().addToPool(WEEK, { title: '   ' })).toBeNull();
    expect(store().pool).toEqual([]);
  });

  it('takes a recipe off Up Next, and the undo puts it back and drops the row', () => {
    mockRecipeState.recipes = [{ id: 'r1', name: 'Tacos', upNext: true, upNextOrder: 2 } as unknown as Recipe];
    const row = store().addToPool(WEEK, { recipeId: 'r1', title: 'Tacos' })!;
    expect(mockRecipeState.setUpNext).toHaveBeenCalledWith('r1', false);

    store().undoLastAction();

    expect(mockRecipeState.setUpNext).toHaveBeenLastCalledWith('r1', true, 2);
    expect(dbDeleteWeekPoolEntry).toHaveBeenCalledWith(row.id);
    expect(store().pool).toEqual([]);
  });

  it('removes a meal, and the undo restores the same row', () => {
    const row = store().addToPool(WEEK, { title: 'Soup' })!;
    store().removeFromPool(row.id);
    expect(store().pool).toEqual([]);

    store().undoLastAction();

    expect(dbInsertWeekPoolEntry).toHaveBeenLastCalledWith(row);
    expect(store().pool).toEqual([row]);
  });

  it('places a meal on a day: the pool row goes and a planned meal takes its place', () => {
    loadWeek();
    const row = store().addToPool(WEEK, { recipeId: 'r1', title: 'Tacos' })!;

    const planned = store().placePoolEntry(row.id, { date: '2026-08-05', slot: 'dinner' })!;

    expect(planned).toMatchObject({ date: '2026-08-05', slot: 'dinner', recipeId: 'r1', title: 'Tacos' });
    expect(store().pool).toEqual([]);
    expect(dbDeleteWeekPoolEntry).toHaveBeenCalledWith(row.id);
    expect(getEntries()).toEqual([planned]);
  });

  it('undoes a placement in one step, back to the pool', () => {
    loadWeek();
    const row = store().addToPool(WEEK, { title: 'Tacos' })!;
    const planned = store().placePoolEntry(row.id, { date: '2026-08-05', slot: 'dinner' })!;

    store().undoLastAction();

    expect(dbDeleteMealPlanEntry).toHaveBeenCalledWith(planned.id);
    expect(getEntries()).toEqual([]);
    expect(store().pool).toEqual([row]);
    // The add itself is the next step back: placing registered one entry, not two.
    store().undoLastAction();
    expect(store().pool).toEqual([]);
  });

  it('returns null for a row that is already gone', () => {
    expect(store().placePoolEntry('missing', { date: '2026-08-05', slot: 'dinner' })).toBeNull();
  });

  it('takes a planned meal back into the pool, and refuses one with answers or cooked', () => {
    loadWeek();
    const plain = store().planMeal({ date: '2026-08-05', slot: 'dinner', title: 'Soup' })!;
    expect(store().sendToPool(plain.id, WEEK)).toBe(true);
    expect(getEntries()).toEqual([]);
    expect(store().pool).toHaveLength(1);
    expect(store().pool[0]).toMatchObject({ weekStart: WEEK, title: 'Soup' });

    const cooked = store().planMeal({ date: '2026-08-06', slot: 'dinner', title: 'Pasta' })!;
    useMealPlanStore.setState({ entries: getEntries().map(e => (e.id === cooked.id ? { ...e, cookedAt: '2026-08-06T18:00:00.000Z' } : e)) });
    expect(store().sendToPool(cooked.id, WEEK)).toBe(false);

    const picked = store().planMeal({ date: '2026-08-07', slot: 'dinner', title: 'Bowl' })!;
    useMealPlanStore.setState({ entries: getEntries().map(e => (e.id === picked.id ? { ...e, recipeChoices: ['x'] } : e)) });
    expect(store().sendToPool(picked.id, WEEK)).toBe(false);
  });

  it('carries what is left to next week, and the undo moves it back', () => {
    const a = store().addToPool(WEEK, { title: 'Tacos' })!;
    const b = store().addToPool('2026-08-10', { title: 'Soup' })!;

    expect(store().carryPoolOver(WEEK, '2026-08-10')).toBe(1);

    const next = store().pool.filter(e => e.weekStart === '2026-08-10');
    expect(next.map(e => e.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(next.find(e => e.id === a.id)!.sortOrder).toBeGreaterThan(b.sortOrder);
    expect(dbUpdateWeekPoolEntry).toHaveBeenCalled();

    store().undoLastAction();
    expect(store().pool.find(e => e.id === a.id)!.weekStart).toBe(WEEK);
  });

  it('retitles a pooled recipe when the recipe is renamed', () => {
    const row = store().addToPool(WEEK, { recipeId: 'r1', title: 'Tacos' })!;
    store().retitleRecipeEntries('r1', 'Street tacos');
    expect(dbUpdateWeekPoolEntry).toHaveBeenCalledWith(row.id, { title: 'Street tacos' });
    expect(store().pool[0].title).toBe('Street tacos');
  });
});
