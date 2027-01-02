import type { Reminder } from 'expo-calendar/legacy';
import { importedTaskId } from '../utils/remindersImport';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

/**
 * This feature deletes reminders out of another app, so the ordering and
 * isolation rules in the drain are the part worth testing hardest — a mistake
 * here destroys something the user can't get back.
 *
 * `notifications.test.ts` already mocks an entire Expo module to test an
 * effectful file, so the same approach works here despite the "only pure logic
 * is tested" convention.
 */

// Named `mock…` so jest allows the factory to close over it, and never imported
// at the top level — so the factory only runs inside the isolated requires
// below, long after this is initialised. Returning the same object every time
// means the spies stay stable while the module under test gets fresh
// module-level state (skipIds, lastOutcome) for each test.
const mockCalendar = {
  getRemindersPermissionsAsync: jest.fn(),
  requestRemindersPermissionsAsync: jest.fn(),
  getCalendarsAsync: jest.fn(),
  getRemindersAsync: jest.fn(),
  createReminderAsync: jest.fn(),
  updateReminderAsync: jest.fn(),
  deleteReminderAsync: jest.fn(),
  EntityTypes: { REMINDER: 'reminder', EVENT: 'event' },
};
jest.mock('expo-calendar/legacy', () => mockCalendar);

// Lists that file no task are handled in their own file, with its own tests.
const mockFileElsewhere = jest.fn();
const mockEstimateQueued = jest.fn();
jest.mock('../utils/reminderCaptureSinks', () => ({
  filesElsewhere: (filing?: { kind: string }) => filing?.kind === 'meal' || filing?.kind === 'event',
  fileElsewhere: (...args: unknown[]) => mockFileElsewhere(...args),
  estimateQueuedMeals: () => mockEstimateQueued(),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

const mockAddTask = jest.fn();
// What the store already holds. Only read with deletion off, where the names
// on these rows are what stands in for the delete.
let mockTasks: { id?: string; title: string }[] = [];
/** What a capture's filing can still point at. */
const mockTargets = { loaded: true, categories: ['Home'], projects: ['proj-wish'], tags: ['errand'] };
jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: { getState: () => ({ initialized: mockTargets.loaded, categories: mockTargets.categories.map(name => ({ name })) }) },
}));
jest.mock('../store/useProjectStore', () => ({
  useProjectStore: { getState: () => ({ initialized: mockTargets.loaded, projects: mockTargets.projects.map(id => ({ id })) }) },
}));
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => ({ addTask: mockAddTask, tasks: mockTasks, initialized: mockTargets.loaded, allTags: () => mockTargets.tags }) },
}));

// The second drain destination. Mocked out rather than imported for the same
// reason as the task store: the real one reaches expo-sqlite, which doesn't
// load under the node test env.
const mockAddByName = jest.fn();
// The two-way mirror drives four more of these, and reads three more fields per
// row. Optional so the one-way blocks below can keep saying just what they mean.
const mockGrocery = {
  renameItem: jest.fn(() => true),
  setQuantity: jest.fn(),
  setNote: jest.fn(),
  setCheckedMany: jest.fn(),
  removeFromListMany: jest.fn(),
};
interface MockGroceryItem {
  nameKey: string;
  onList: boolean;
  id?: string;
  name?: string;
  quantity?: string | null;
  checked?: boolean;
  note?: string;
  /** null is the list at home, which is the only list the mirror reads. */
  listId?: string | null;
}
let mockGroceryItems: MockGroceryItem[] = [];
/**
 * Membership lives in `grocery_list_items` now (see `GroceryListEntry`), and the
 * mirror reads the home list's entries rather than the row's own columns.
 * Derived from the fixtures so each block below can still say "on the list,
 * ticked" on the row and mean it — the two are a mirror of each other.
 */
const mockListEntries = () =>
  mockGroceryItems
    .filter(i => i.onList && (i.listId ?? null) === null)
    .map(i => ({
      itemId: i.id ?? i.nameKey,
      listId: null,
      checked: i.checked ?? false,
      sortOrder: 1,
      choiceGroup: null,
      addedAt: localIso('2026-01-01T00:00'),
    }));
jest.mock('../store/useGroceryStore', () => ({
  useGroceryStore: {
    getState: () => ({
      addByName: mockAddByName,
      items: mockGroceryItems,
      listEntries: mockListEntries(),
      ...mockGrocery,
    }),
    subscribe: jest.fn(),
  },
}));

// Demo mode swaps the whole database for a throwaway one, and both the drain
// and the mirror write to the Reminders app. Mocked rather than imported so the
// isolated require in freshSync() sees the same flag this file sets.
let mockDemoMode = false;
jest.mock('../utils/demoState', () => ({ isDemoModeActive: () => mockDemoMode }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockSettings: Record<string, any> = {};
jest.mock('../store/useSettingsStore', () => ({
  // The real store always carries a dayResetTime (default '00:00'), and the
  // drain reads it to parse a dictated "tomorrow" against the user's own day.
  // Defaulted here rather than in each block below so a case that doesn't care
  // about the day boundary doesn't have to say so; a case that does can still
  // set its own.
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00', ...mockSettings }),
    subscribe: jest.fn(),
  },
}));

/**
 * A real settings table, because the record of which reminders have already
 * been handled lives in one — and the whole point of persisting it is that it
 * outlives the module. `mockSettingsRows` deliberately survives freshSync(),
 * which is what makes "relaunch the app" expressible below.
 */
let mockSettingsRows: Record<string, string> = {};
const mockDb = {
  dbGetSetting: jest.fn((key: string) => mockSettingsRows[key] ?? null),
  dbSetSetting: jest.fn((key: string, value: string) => {
    mockSettingsRows[key] = value;
  }),
};
jest.mock('../db/database', () => mockDb);

const LIST = {
  id: 'list-1',
  title: 'Reminders',
  allowsModifications: true,
  source: { id: 's', name: 'iCloud', type: 'CalDAV' },
};

/** A second list, for the capture cases — a capture may never share one. */
const FOOD_LIST = {
  id: 'list-food',
  title: 'Food',
  allowsModifications: true,
  source: { id: 's', name: 'iCloud', type: 'CalDAV' },
};

function reminder(id: string, overrides: Partial<Reminder> = {}): Reminder {
  return { id, title: `Task ${id}`, completed: false, ...overrides };
}

/**
 * A fresh copy of the module, so the in-process handled record and lastOutcome
 * don't leak between tests. Calling it twice inside one test is how a relaunch
 * is spelled: everything in memory goes, the settings table stays.
 */
function freshSync(): typeof import('../utils/remindersImportSync') {
  let mod!: typeof import('../utils/remindersImportSync');
  jest.isolateModules(() => {
    mod = require('../utils/remindersImportSync');
  });
  return mod;
}

beforeEach(() => {
  // reset, not clear: one test makes addTask throw, and clearAllMocks would
  // leave that implementation in place for everything after it.
  jest.resetAllMocks();
  mockTasks = [];
  mockGroceryItems = [];
  mockDemoMode = false;
  mockSettingsRows = {};
  mockDb.dbGetSetting.mockImplementation((key: string) => mockSettingsRows[key] ?? null);
  mockDb.dbSetSetting.mockImplementation((key: string, value: string) => {
    mockSettingsRows[key] = value;
  });
  mockSettings = {
    kitchenEnabled: true,
    remindersImportEnabled: true,
    remindersImportListId: LIST.id,
    remindersImportConfirmedListId: LIST.id,
    // The shipped defaults, so the common path through these tests is the one
    // real users are on. remindersImportDelete especially: with it off the
    // drain stops deleting and starts consulting names instead, which is a
    // different set of rules entirely.
    remindersImportReview: true,
    remindersImportDelete: true,
    groceryImportDelete: true,
    // Always an array in the real store, so it is one here — drainTargets
    // reads it unconditionally.
    reminderCaptures: [],
    initialized: true,
  };
  mockCalendar.getRemindersPermissionsAsync.mockResolvedValue({
    granted: true,
    status: 'granted',
    canAskAgain: false,
  });
  mockCalendar.getCalendarsAsync.mockResolvedValue([LIST]);
  mockCalendar.getRemindersAsync.mockResolvedValue([]);
  mockCalendar.createReminderAsync.mockResolvedValue('created-1');
  mockCalendar.updateReminderAsync.mockResolvedValue('updated-1');
  mockCalendar.deleteReminderAsync.mockResolvedValue(undefined);
  mockGrocery.renameItem.mockReturnValue(true);
});

describe('importReminders — what it refuses to do', () => {
  it('does nothing when the import is switched off', async () => {
    mockSettings.remindersImportEnabled = false;
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('off');
    expect(mockCalendar.getRemindersAsync).not.toHaveBeenCalled();
  });

  it('does nothing until the chosen list has been confirmed', async () => {
    mockSettings.remindersImportConfirmedListId = 'a-different-list';
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('no-list');
    expect(mockCalendar.getRemindersAsync).not.toHaveBeenCalled();
  });

  it('does nothing without permission', async () => {
    mockCalendar.getRemindersPermissionsAsync.mockResolvedValue({
      granted: false,
      status: 'denied',
      canAskAgain: false,
    });
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('no-permission');
    expect(mockCalendar.getRemindersAsync).not.toHaveBeenCalled();
  });

  it('never fetches with a list id that is no longer on the device', async () => {
    // The stale id would otherwise reach predicateForReminders(in: []) — see
    // the comment in the drain. Bailing is the whole point.
    mockCalendar.getCalendarsAsync.mockResolvedValue([]);
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('list-missing');
    expect(mockCalendar.getRemindersAsync).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('stops if the chosen list has become read-only since it was picked', async () => {
    mockCalendar.getCalendarsAsync.mockResolvedValue([{ ...LIST, allowsModifications: false }]);
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('list-readonly');
    expect(mockCalendar.getRemindersAsync).not.toHaveBeenCalled();
  });

  it('asks only for reminder lists, never for calendars', async () => {
    await freshSync().importReminders();
    expect(mockCalendar.getCalendarsAsync).toHaveBeenCalledWith('reminder');
  });

  it('fetches with a null status, so undated reminders are not filtered out', async () => {
    await freshSync().importReminders();
    expect(mockCalendar.getRemindersAsync).toHaveBeenCalledWith([LIST.id], null, null, null);
  });
});

describe('importReminders — the create/delete contract', () => {
  it('creates the task before deleting the reminder', async () => {
    const order: string[] = [];
    mockAddTask.mockImplementation(() => order.push('addTask'));
    mockCalendar.deleteReminderAsync.mockImplementation(async () => {
      order.push('delete');
    });
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    // A failed delete leaves a duplicate you can see and fix; a failed create
    // after a delete loses the capture with no trace. Order is the safeguard.
    expect(order).toEqual(['addTask', 'delete']);
    expect(mockAddTask).toHaveBeenCalledWith({ title: 'Task a' });
    expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledWith('a');
    expect(outcome).toEqual({ imported: 1, deleteFailed: 0, skipped: 0, mirrored: 0, reason: 'ok' });
  });

  it('parses a dictated date phrase against the logical day, not the wall clock', async () => {
    // 1am on Aug 8 with a 2am reset: the user's day is still Aug 7, so
    // "tomorrow" is Aug 8 by their clock — not the Aug 9 the calendar date
    // alone would give. Review is off here so the parse applies on the way in
    // and the created task carries the date.
    mockSettings.dayResetTime = '02:00';
    mockSettings.remindersImportReview = false;
    jest.useFakeTimers().setSystemTime(new Date(2026, 7, 8, 1, 0, 0));
    try {
      mockCalendar.getRemindersAsync.mockResolvedValue([
        reminder('a', { title: 'Pay rent tomorrow' }),
      ]);

      await freshSync().importReminders();

      expect(mockAddTask).toHaveBeenCalledTimes(1);
      const saved = mockAddTask.mock.calls[0][0];
      expect(saved.title).toBe('Pay rent');
      const due = new Date(saved.dueDate);
      expect(due.getMonth()).toBe(7);
      expect(due.getDate()).toBe(8);
    } finally {
      jest.useRealTimers();
    }
  });

  it('imports in the order things were said', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('later', { title: 'Second', creationDate: localIso('2026-08-06T12:00') }),
      reminder('earlier', { title: 'First', creationDate: localIso('2026-08-06T09:00') }),
    ]);
    await freshSync().importReminders();
    expect(mockAddTask.mock.calls.map(c => c[0].title)).toEqual(['First', 'Second']);
  });

  // Two devices draining one iCloud list before either syncs: the capture is
  // named by what travels with the reminder, so both write the same task.
  it('imports a reminder under an id another device would give it too', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('here', { title: 'Call mum', creationDate: localIso('2026-08-06T09:00') }),
    ]);
    await freshSync().importReminders();
    const id = mockAddTask.mock.calls[0][1];
    expect(id).toMatch(/^d/);
    expect(id).toBe(importedTaskId(reminder('elsewhere', { title: 'Call mum', creationDate: localIso('2026-08-06T09:00') })));
  });

  it('leaves a reminder another device already imported to the task that synced in', async () => {
    const r = reminder('here', { title: 'Call mum', creationDate: localIso('2026-08-06T09:00') });
    mockTasks = [{ id: importedTaskId(r)!, title: 'Call mum (renamed)' }];
    mockCalendar.getRemindersAsync.mockResolvedValue([r]);
    try {
      await freshSync().importReminders();
      expect(mockAddTask).not.toHaveBeenCalled();
      expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledWith('here');
    } finally {
      mockTasks = [];
    }
  });

  it('neither imports nor deletes a completed reminder', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('done', { completed: true }),
      reminder('open'),
    ]);
    const outcome = await freshSync().importReminders();
    expect(mockAddTask).toHaveBeenCalledTimes(1);
    expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledTimes(1);
    expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledWith('open');
    expect(outcome.imported).toBe(1);
  });

  it('carries on through a reminder whose delete fails, and counts it', async () => {
    mockCalendar.deleteReminderAsync.mockImplementation(async (id: string) => {
      if (id === 'b') throw new Error('read-only');
    });
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a'),
      reminder('b'),
      reminder('c'),
    ]);

    const outcome = await freshSync().importReminders();

    expect(mockAddTask).toHaveBeenCalledTimes(3);
    expect(outcome).toEqual({ imported: 3, deleteFailed: 1, skipped: 0, mirrored: 0, reason: 'ok' });
  });

  it('does not import a reminder again once its delete has failed', async () => {
    const sync = freshSync();
    mockCalendar.deleteReminderAsync.mockRejectedValue(new Error('read-only'));
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    await sync.importReminders();
    expect(mockAddTask).toHaveBeenCalledTimes(1);

    // Still sitting in the Reminders app, so the next fetch returns it again —
    // without the skip set this duplicates on every foreground.
    await sync.importReminders();
    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });

  it('does not delete anything when creating the task throws', async () => {
    mockAddTask.mockImplementation(() => {
      throw new Error('database is locked');
    });
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
    expect(outcome.reason).toBe('error');
  });

  it('reports a fetch failure without having deleted anything', async () => {
    mockCalendar.getRemindersAsync.mockRejectedValue(new Error('EventKit is unhappy'));
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('error');
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('remembers the last run for the Settings warning rows', async () => {
    const sync = freshSync();
    expect(sync.lastImportOutcome()).toBeNull();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);
    await sync.importReminders();
    expect(sync.lastImportOutcome()).toEqual({ imported: 1, deleteFailed: 0, skipped: 0, mirrored: 0, reason: 'ok' });
  });

  it('does not import the same reminder twice when two triggers overlap', async () => {
    // EventKit is not consumed on read, and the fetch here keeps returning the
    // reminder however many times it's asked — which is also what a real fetch
    // does if it lands before the delete has propagated. Overlapping triggers
    // must still produce one task.
    const sync = freshSync();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    await Promise.all([sync.importReminders(), sync.importReminders()]);

    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });

  it('does not re-import a reminder a later fetch still returns after deleting it', async () => {
    const sync = freshSync();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    await sync.importReminders();
    await sync.importReminders();

    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });
});

describe('importReminders — what it does with a reminder that carries a schedule', () => {
  const DATED = () =>
    reminder('a', {
      title: 'go running',
      recurrenceRule: { frequency: 'daily' },
    } as Partial<Reminder>);

  it('parks the schedule as a suggestion, leaving the row bare enough for the Inbox', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([DATED()]);

    await freshSync().importReminders();

    const draft = mockAddTask.mock.calls[0][0];
    // The task itself carries nothing that isInboxTask would treat as filed —
    // that is the whole reason the suggestion is a separate field.
    expect(draft.recurrenceType).toBeUndefined();
    expect(draft.dueDate).toBeUndefined();
    expect(draft.reminderTime).toBeUndefined();
    expect(draft.title).toBe('go running');
    expect(draft.pendingImport).toMatchObject({ recurrenceType: 'daily' });
  });

  it('applies the schedule directly when the user has turned review off', async () => {
    mockSettings.remindersImportReview = false;
    mockCalendar.getRemindersAsync.mockResolvedValue([DATED()]);

    await freshSync().importReminders();

    const draft = mockAddTask.mock.calls[0][0];
    expect(draft.recurrenceType).toBe('daily');
    expect(draft.pendingImport).toBeUndefined();
  });

  it('adds no suggestion to a reminder that implies no schedule', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    await freshSync().importReminders();

    expect(mockAddTask).toHaveBeenCalledWith({ title: 'Task a' });
  });

  it('still creates before deleting when a suggestion is involved', async () => {
    // The ordering rule is what stops a failed create from destroying a
    // capture; parsing must not have quietly moved anything ahead of it.
    const order: string[] = [];
    mockAddTask.mockImplementation(() => order.push('addTask'));
    mockCalendar.deleteReminderAsync.mockImplementation(async () => {
      order.push('delete');
    });
    mockCalendar.getRemindersAsync.mockResolvedValue([DATED()]);

    await freshSync().importReminders();

    expect(order).toEqual(['addTask', 'delete']);
  });

  it('carries the notes across as part of the task, not as a suggestion', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'Pay rent', notes: 'the landlord emailed' }),
    ]);

    await freshSync().importReminders();

    expect(mockAddTask).toHaveBeenCalledWith({
      title: 'Pay rent',
      notes: 'the landlord emailed',
    });
  });
});

describe('getRemindersPermission', () => {
  it('is granted when it is granted', async () => {
    await expect(freshSync().getRemindersPermission()).resolves.toBe('granted');
  });

  it('is undetermined while the prompt can still be shown', async () => {
    mockCalendar.getRemindersPermissionsAsync.mockResolvedValue({
      granted: false,
      status: 'denied',
      canAskAgain: true,
    });
    await expect(freshSync().getRemindersPermission()).resolves.toBe('undetermined');
  });

  it('is denied once the prompt has been answered no', async () => {
    mockCalendar.getRemindersPermissionsAsync.mockResolvedValue({
      granted: false,
      status: 'denied',
      canAskAgain: false,
    });
    await expect(freshSync().getRemindersPermission()).resolves.toBe('denied');
  });
});

describe('countImportableReminders', () => {
  it('counts exactly what a drain would take, so the confirmation is honest', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a'),
      reminder('done', { completed: true }),
      reminder('blank', { title: '  ' }),
    ]);
    await expect(freshSync().countImportableReminders(LIST.id)).resolves.toBe(1);
  });

  it('returns null when the list cannot be read', async () => {
    mockCalendar.getRemindersAsync.mockRejectedValue(new Error('nope'));
    await expect(freshSync().countImportableReminders(LIST.id)).resolves.toBeNull();
  });
});

// ─── the grocery destination ─────────────────────────────────────────────────

const GROCERY_LIST = {
  id: 'list-2',
  title: 'Groceries',
  allowsModifications: true,
  source: { id: 's', name: 'iCloud', type: 'CalDAV' },
};

/** Points settings at the grocery list only, with the task import off. */
function groceryOnly() {
  mockSettings = {
    reminderCaptures: [],
    // The groceries area is on unless a test says otherwise — drainTargets
    // reads it alongside groceryImportEnabled, so an absent key would silently
    // drop the grocery destination from every case below.
    kitchenEnabled: true,
    remindersImportEnabled: false,
    remindersImportListId: null,
    remindersImportConfirmedListId: null,
    remindersImportDelete: true,
    groceryImportEnabled: true,
    groceryImportListId: GROCERY_LIST.id,
    groceryImportConfirmedListId: GROCERY_LIST.id,
    groceryImportDelete: true,
    initialized: true,
  };
  mockCalendar.getCalendarsAsync.mockResolvedValue([LIST, GROCERY_LIST]);
}

describe('importReminders — the grocery destination', () => {
  it('sends a reminder to the grocery list, not the Inbox', async () => {
    groceryOnly();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'milk' })]);

    const outcome = await freshSync().importReminders();

    expect(outcome.imported).toBe(1);
    expect(mockAddByName).toHaveBeenCalledWith('milk', undefined, undefined, { registerUndo: false, listId: null });
    expect(mockAddTask).not.toHaveBeenCalled();
  });

  // Same rule as the task side, and for the same reason: a failed delete
  // leaves a visible duplicate, a failed create after a delete loses the
  // capture silently.
  it('creates the grocery item before deleting the reminder', async () => {
    groceryOnly();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'milk' })]);
    const order: string[] = [];
    mockAddByName.mockImplementation(() => order.push('create'));
    mockCalendar.deleteReminderAsync.mockImplementation(async () => { order.push('delete'); });

    await freshSync().importReminders();

    expect(order).toEqual(['create', 'delete']);
  });

  it('reports a delete that failed after the item was created', async () => {
    groceryOnly();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'milk' })]);
    mockCalendar.deleteReminderAsync.mockRejectedValue(new Error('nope'));

    const outcome = await freshSync().importReminders();

    expect(outcome.imported).toBe(1);
    expect(outcome.deleteFailed).toBe(1);
  });

  it('stays off until its own list is confirmed', async () => {
    groceryOnly();
    mockSettings.groceryImportConfirmedListId = 'a-different-list';
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('no-list');
    expect(mockAddByName).not.toHaveBeenCalled();
  });

  it('refuses a read-only list, which would otherwise re-import for ever', async () => {
    groceryOnly();
    mockCalendar.getCalendarsAsync.mockResolvedValue([
      { ...GROCERY_LIST, allowsModifications: false },
    ]);
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('list-readonly');
    expect(mockAddByName).not.toHaveBeenCalled();
  });

  it('reports a list that has gone from the device', async () => {
    groceryOnly();
    mockCalendar.getCalendarsAsync.mockResolvedValue([LIST]);
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('list-missing');
  });

  it('does nothing when both destinations are off', async () => {
    groceryOnly();
    mockSettings.groceryImportEnabled = false;
    const outcome = await freshSync().importReminders();
    expect(outcome.reason).toBe('off');
    expect(mockCalendar.getRemindersAsync).not.toHaveBeenCalled();
  });

  it('stands down while the groceries area is off, leaving the reminders alone', async () => {
    groceryOnly();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'milk' })]);
    mockSettings.kitchenEnabled = false;

    const outcome = await freshSync().importReminders();

    // Nothing to drain into, so the pass reads as off rather than as failing.
    expect(outcome.reason).toBe('off');
    expect(mockAddByName).not.toHaveBeenCalled();
    // The reminders stay put: nothing was deleted from a list this app has
    // stopped reading, so turning the area back on picks them all up.
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('resumes on its own, with the list it had already confirmed', async () => {
    // The reason the setting and the confirmed-list id are left alone rather
    // than cleared: coming back must not re-ask for a confirmation already
    // given, and the backlog that piled up meanwhile is what it picks up.
    groceryOnly();
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'milk' })]);
    mockSettings.kitchenEnabled = false;
    await freshSync().importReminders();

    mockSettings.kitchenEnabled = true;
    const outcome = await freshSync().importReminders();

    expect(outcome.imported).toBe(1);
    expect(mockAddByName).toHaveBeenCalled();
  });

  it('drains both destinations in one pass, each to its own sink', async () => {
    mockSettings = {
      reminderCaptures: [],
      kitchenEnabled: true,
      remindersImportEnabled: true,
      remindersImportListId: LIST.id,
      remindersImportConfirmedListId: LIST.id,
      remindersImportDelete: true,
      groceryImportEnabled: true,
      groceryImportListId: GROCERY_LIST.id,
      groceryImportConfirmedListId: GROCERY_LIST.id,
      groceryImportDelete: true,
      initialized: true,
    };
    mockCalendar.getCalendarsAsync.mockResolvedValue([LIST, GROCERY_LIST]);
    mockCalendar.getRemindersAsync.mockImplementation(async (ids: string[]) =>
      ids[0] === LIST.id
        ? [reminder('t1', { title: 'call the dentist' })]
        : [reminder('g1', { title: 'milk' })]
    );

    const outcome = await freshSync().importReminders();

    expect(outcome.imported).toBe(2);
    expect(mockAddTask).toHaveBeenCalledTimes(1);
    expect(mockAddTask).toHaveBeenCalledWith(expect.objectContaining({ title: 'call the dentist' }));
    expect(mockAddByName).toHaveBeenCalledTimes(1);
    expect(mockAddByName).toHaveBeenCalledWith('milk', undefined, undefined, { registerUndo: false, listId: null });
  });

  // One misconfigured destination must not strand the other.
  it('still drains groceries when the task list has gone missing', async () => {
    mockSettings = {
      reminderCaptures: [],
      kitchenEnabled: true,
      remindersImportEnabled: true,
      remindersImportListId: 'a-list-that-vanished',
      remindersImportConfirmedListId: 'a-list-that-vanished',
      remindersImportDelete: true,
      groceryImportEnabled: true,
      groceryImportListId: GROCERY_LIST.id,
      groceryImportConfirmedListId: GROCERY_LIST.id,
      groceryImportDelete: true,
      initialized: true,
    };
    mockCalendar.getCalendarsAsync.mockResolvedValue([GROCERY_LIST]);
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('g1', { title: 'milk' })]);

    const outcome = await freshSync().importReminders();

    expect(outcome.imported).toBe(1);
    expect(mockAddByName).toHaveBeenCalledWith('milk', undefined, undefined, { registerUndo: false, listId: null });
  });
});

/**
 * "Delete after importing" off. The delete is normally what stops a capture
 * arriving twice — with it gone the reminder is handed back on every single
 * foreground, so these tests are about the thing that replaces it.
 */
describe('importReminders — with the reminders left in place', () => {
  beforeEach(() => {
    mockSettings.remindersImportDelete = false;
  });

  it('imports the task and leaves the reminder alone', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'book a haircut' })]);

    const outcome = await freshSync().importReminders();

    expect(outcome).toEqual({ imported: 1, deleteFailed: 0, skipped: 0, mirrored: 0, reason: 'ok' });
    expect(mockAddTask).toHaveBeenCalledWith({ title: 'book a haircut' });
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('skips a reminder whose name is already a task, and says so', async () => {
    mockTasks = [{ title: 'Book a haircut' }];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'book a haircut' })]);

    const outcome = await freshSync().importReminders();

    expect(outcome).toMatchObject({ imported: 0, skipped: 1, reason: 'ok' });
    expect(mockAddTask).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  // Wide on purpose: with nothing being deleted a false match costs a skip the
  // user can undo by hand, while a false miss re-imports for ever. A finished
  // task still answers "yes, that one came across already".
  it('counts a completed task as a name already taken', async () => {
    mockTasks = [{ title: 'take out the bins', completed: true } as { title: string }];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'take out the bins' })]);

    expect((await freshSync().importReminders()).skipped).toBe(1);
    expect(mockAddTask).not.toHaveBeenCalled();
  });

  it('matches the stripped title an earlier import would have saved', async () => {
    // Review off saves "pay rent", not "pay rent tomorrow" — so the name in
    // the store is the stripped one, and only matching the dictated title
    // would re-import this on the next foreground.
    mockSettings.remindersImportReview = false;
    mockTasks = [{ title: 'pay rent' }];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'pay rent tomorrow' }),
    ]);

    expect((await freshSync().importReminders()).skipped).toBe(1);
    expect(mockAddTask).not.toHaveBeenCalled();
  });

  it('keeps the index current, so one batch cannot land the same name twice', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'call mum', creationDate: localIso('2026-08-06T09:00') }),
      reminder('b', { title: 'Call Mum', creationDate: localIso('2026-08-06T10:00') }),
    ]);

    const outcome = await freshSync().importReminders();

    expect(outcome).toMatchObject({ imported: 1, skipped: 1 });
    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });

  // The skip *is* remembered, and this is the sync loop it closes: a name index
  // is evidence the user can destroy by renaming or deleting the task, so
  // treating it as the only record meant the reminder came back for ever.
  it('leaves a skipped reminder alone once its task is deleted', async () => {
    mockTasks = [{ title: 'book a haircut' }];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'book a haircut' })]);
    const sync = freshSync();

    expect((await sync.importReminders()).skipped).toBe(1);

    mockTasks = [];
    expect((await sync.importReminders()).imported).toBe(0);
    expect(mockAddTask).not.toHaveBeenCalled();
  });

  it('still deletes on the other destination, which has its own setting', async () => {
    mockSettings.groceryImportEnabled = true;
    mockSettings.groceryImportListId = GROCERY_LIST.id;
    mockSettings.groceryImportConfirmedListId = GROCERY_LIST.id;
    mockSettings.groceryImportDelete = true;
    mockCalendar.getCalendarsAsync.mockResolvedValue([LIST, GROCERY_LIST]);
    mockCalendar.getRemindersAsync.mockImplementation(async (ids: string[]) =>
      ids[0] === LIST.id ? [reminder('t1', { title: 'call the dentist' })] : [reminder('g1', { title: 'milk' })]
    );

    await freshSync().importReminders();

    expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledTimes(1);
    expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledWith('g1');
  });
});

/**
 * The bug these exist for: with the reminder left in place, editing the task it
 * became used to hand the capture straight back on the next foreground. Every
 * one of them relaunches the module mid-test — the in-memory guard was never
 * the problem, the missing durable one was.
 */
describe('importReminders — editing an imported task cannot resurrect its reminder', () => {
  beforeEach(() => {
    mockSettings.remindersImportDelete = false;
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'book a haircut' }),
    ]);
  });

  it('does not re-import after the task is deleted and the app relaunched', async () => {
    await freshSync().importReminders();
    expect(mockAddTask).toHaveBeenCalledTimes(1);

    // The user deletes the task. The reminder is still sitting in Reminders.
    mockTasks = [];
    expect((await freshSync().importReminders()).imported).toBe(0);
    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });

  it('does not re-import after the task is renamed and the app relaunched', async () => {
    await freshSync().importReminders();
    // Renaming is the worse half: the task is still there, so the duplicate
    // lands right beside it.
    mockTasks = [{ title: 'book a haircut at 3' }];

    expect((await freshSync().importReminders()).imported).toBe(0);
    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });

  it('records a name-skip too, so the backfill on the first launch holds', async () => {
    // Nothing in the record yet and a task already carrying the name — which is
    // every reminder imported before this shipped. The skip is what writes it in.
    mockTasks = [{ title: 'book a haircut' }];
    expect((await freshSync().importReminders()).skipped).toBe(1);

    mockTasks = [];
    expect((await freshSync().importReminders()).imported).toBe(0);
    expect(mockAddTask).not.toHaveBeenCalled();
  });

  it('still lets a genuinely new reminder through', async () => {
    await freshSync().importReminders();
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'book a haircut' }),
      reminder('b', { title: 'call the dentist' }),
    ]);

    expect((await freshSync().importReminders()).imported).toBe(1);
    expect(mockAddTask).toHaveBeenLastCalledWith({ title: 'call the dentist' });
  });

  it('forgets a reminder once it is gone from the list, so the record stays bounded', async () => {
    await freshSync().importReminders();
    expect(JSON.parse(mockSettingsRows.remindersImportHandled)).toEqual({ [LIST.id]: ['a'] });

    // Deleted in the Reminders app by hand. Nothing left to guard against.
    mockCalendar.getRemindersAsync.mockResolvedValue([]);
    await freshSync().importReminders();
    expect(JSON.parse(mockSettingsRows.remindersImportHandled)).toEqual({});
  });

  it('keeps holding a completed reminder, which can be un-completed', async () => {
    await freshSync().importReminders();
    // Excluded from the importable set but still sitting in the list — pruning
    // against importable rather than the raw fetch would forget it here and
    // re-import it the moment the user ticked it back open.
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'book a haircut', completed: true }),
    ]);
    await freshSync().importReminders();

    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'book a haircut' }),
    ]);
    expect((await freshSync().importReminders()).imported).toBe(0);
  });
});

describe('importReminders — the handled record with deletion on', () => {
  it('does not re-import across a relaunch when the delete failed', async () => {
    // Delete-on mode has no name index at all, so before the record was
    // persisted this duplicated the task on every single launch.
    mockCalendar.deleteReminderAsync.mockRejectedValue(new Error('read-only'));
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    await freshSync().importReminders();
    expect(mockAddTask).toHaveBeenCalledTimes(1);

    await freshSync().importReminders();
    expect(mockAddTask).toHaveBeenCalledTimes(1);
  });

  it('empties itself once the delete has propagated', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);
    await freshSync().importReminders();
    // Fetched before the delete, so it is still held for one cycle.
    expect(JSON.parse(mockSettingsRows.remindersImportHandled)).toEqual({ [LIST.id]: ['a'] });

    mockCalendar.getRemindersAsync.mockResolvedValue([]);
    await freshSync().importReminders();
    expect(JSON.parse(mockSettingsRows.remindersImportHandled)).toEqual({});
  });

  it('leaves the other list alone when only one is drained', async () => {
    // A list nobody fetched this pass must not be pruned by a fetch that never
    // covered it — that is the whole reason the record is keyed by list.
    mockSettingsRows.remindersImportHandled = JSON.stringify({ [GROCERY_LIST.id]: ['g9'] });
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    await freshSync().importReminders();

    expect(JSON.parse(mockSettingsRows.remindersImportHandled)).toEqual({
      [GROCERY_LIST.id]: ['g9'],
      [LIST.id]: ['a'],
    });
  });

  it('survives a settings row that cannot be read, rather than importing nothing', async () => {
    mockSettingsRows.remindersImportHandled = 'not json';
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    expect((await freshSync().importReminders()).imported).toBe(1);
  });
});

describe('importReminders — groceries left in place', () => {
  beforeEach(() => {
    groceryOnly();
    mockSettings.groceryImportDelete = false;
  });

  it('adds the item and leaves the reminder alone', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'milk' })]);

    const outcome = await freshSync().importReminders();

    expect(outcome).toMatchObject({ imported: 1, skipped: 0 });
    expect(mockAddByName).toHaveBeenCalledWith('milk', undefined, undefined, { registerUndo: false, listId: null });
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  // The list, not the catalog: a name only matters here while it's actually
  // sitting on the list, quantity and all.
  it('skips a name already on the list, quantity and all', async () => {
    mockGroceryItems = [{ nameKey: 'chicken', onList: true }];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: '2 lb chicken' })]);

    expect((await freshSync().importReminders()).skipped).toBe(1);
    expect(mockAddByName).not.toHaveBeenCalled();
  });

  // A row that came off the list when it was bought still knows the name in
  // the catalog, but that's history, not the list — a dictated reminder can
  // put it right back, same as typing it would.
  it('lets a name that is only in the catalog, not on the list, through', async () => {
    mockGroceryItems = [{ nameKey: 'chicken', onList: false }];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: '2 lb chicken' })]);

    expect((await freshSync().importReminders()).imported).toBe(1);
    expect(mockAddByName).toHaveBeenCalledWith('2 lb chicken', undefined, undefined, { listId: null, registerUndo: false });
  });

  it('lets a name the catalog has never seen through', async () => {
    mockGroceryItems = [{ nameKey: 'milk', onList: true }];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'eggs' })]);

    expect((await freshSync().importReminders()).imported).toBe(1);
    expect(mockAddByName).toHaveBeenCalledWith('eggs', undefined, undefined, { listId: null, registerUndo: false });
  });
});

/**
 * The two-way mirror. `groceryReminderMirror.test.ts` pins the rules; these
 * cover the half that can only go wrong here — what actually gets called, in
 * what order, and what the link record holds afterwards.
 */
describe('importReminders — the two-way grocery mirror', () => {
  const MIRROR_LIST = {
    id: 'list-2',
    title: 'Groceries',
    allowsModifications: true,
    source: { id: 's', name: 'iCloud', type: 'CalDAV' },
  };

  const row = (over: Partial<MockGroceryItem> & { id: string; name: string }): MockGroceryItem => ({
    nameKey: over.name.trim().toLowerCase(),
    quantity: null,
    onList: true,
    checked: false,
    ...over,
  });

  const links = () => JSON.parse(mockSettingsRows.groceryImportLinks || '{}');

  beforeEach(() => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.groceryImportEnabled = true;
    mockSettings.groceryImportListId = MIRROR_LIST.id;
    mockSettings.groceryImportConfirmedListId = MIRROR_LIST.id;
    mockSettings.groceryImportTwoWay = true;
    mockSettings.groceryImportDelete = false;
    mockCalendar.getCalendarsAsync.mockResolvedValue([MIRROR_LIST]);
    mockAddByName.mockImplementation((raw: string) => ({
      id: `i-${raw}`, name: raw, nameKey: raw.toLowerCase(), quantity: null, checked: false,
    }));
  });

  it('writes a reminder for a row the list already had', async () => {
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];

    const outcome = await freshSync().importReminders();

    expect(mockCalendar.createReminderAsync).toHaveBeenCalledWith(MIRROR_LIST.id, { title: 'milk' });
    expect(outcome.mirrored).toBe(1);
    expect(outcome.reason).toBe('ok');
    expect(links()[MIRROR_LIST.id]).toEqual([
      { reminderId: 'created-1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: false },
    ]);
  });

  it('adds a row for a reminder the list has never heard of', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'eggs' })]);

    const outcome = await freshSync().importReminders();

    // `listId: null` pins the import to the list at home whatever list is on
    // screen — see mirrorItems.
    expect(mockAddByName).toHaveBeenCalledWith('eggs', undefined, undefined, { registerUndo: false, listId: null });
    expect(outcome.imported).toBe(1);
    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
  });

  // The whole point of the exercise: both sides already say it, so neither gets
  // a second copy.
  it('links a name both sides already have instead of duplicating it', async () => {
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'milk' })]);

    const outcome = await freshSync().importReminders();

    expect(mockAddByName).not.toHaveBeenCalled();
    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ imported: 0, mirrored: 0, reason: 'ok' });
    expect(links()[MIRROR_LIST.id]).toEqual([
      { reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true },
    ]);
  });

  it('completes the reminder when the row is checked off here', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk', checked: true })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'milk' })]);

    await freshSync().importReminders();

    // The whole title, not just the flag — a partial update blanks it natively.
    // And the whole note: `notes` is assigned unconditionally too (#2933).
    expect(mockCalendar.updateReminderAsync).toHaveBeenCalledWith('r1', {
      title: 'milk',
      completed: true,
      notes: '',
    });
  });

  it('checks the row off when the reminder is completed there', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('r1', { title: 'milk', completed: true }),
    ]);

    await freshSync().importReminders();

    // On the list at home whatever list is on screen: the mirror only reads
    // home, so a tick landing on the trolley being shown was undone next pass.
    expect(mockGrocery.setCheckedMany).toHaveBeenCalledWith(['i1'], true, { listId: null });
    expect(mockCalendar.updateReminderAsync).not.toHaveBeenCalled();
  });

  it('deletes the reminder when the row leaves the list', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk', onList: false })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'milk' })]);

    await freshSync().importReminders();

    expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledWith('r1');
    expect(links()[MIRROR_LIST.id]).toBeUndefined();
  });

  // A dropped link is how a re-add happens: the surviving reminder reads as new
  // next pass and puts the row back. So a failed delete keeps its link.
  it('keeps the link when the delete fails', async () => {
    const link = { reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true };
    mockSettingsRows.groceryImportLinks = JSON.stringify({ [MIRROR_LIST.id]: [link] });
    mockGroceryItems = [row({ id: 'i1', name: 'milk', onList: false })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'milk' })]);
    mockCalendar.deleteReminderAsync.mockRejectedValue(new Error('nope'));

    const outcome = await freshSync().importReminders();

    expect(outcome.deleteFailed).toBe(1);
    expect(links()[MIRROR_LIST.id]).toEqual([link]);
    expect(mockAddByName).not.toHaveBeenCalled();
  });

  it('takes the row off the list when the reminder is deleted there', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([]);

    await freshSync().importReminders();

    expect(mockGrocery.removeFromListMany).toHaveBeenCalledWith(['i1'], { listId: null });
    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
  });

  // A list cleared in Reminders after a shop: the row is kept for the
  // Groceries card to offer as a purchase (reminderRemovals.ts).
  it('keeps what it took off the list, and whether it was in the cart', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: true, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk', checked: true })];
    mockCalendar.getRemindersAsync.mockResolvedValue([]);

    await freshSync().importReminders();

    const kept = JSON.parse(mockSettingsRows.groceryImportRemovals ?? '[]');
    expect(kept).toEqual([{ itemId: 'i1', inCart: true, removedAt: expect.any(String) }]);
  });

  it('dates what it took off the list from when it was checked, when the link knows', async () => {
    const checkedAt = new Date(2026, 9, 25, 11, 30).toISOString();
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: true, note: '', seen: true, checkedAt }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk', checked: true })];
    mockCalendar.getRemindersAsync.mockResolvedValue([]);

    await freshSync().importReminders();

    const kept = JSON.parse(mockSettingsRows.groceryImportRemovals ?? '[]');
    expect(kept).toEqual([{ itemId: 'i1', inCart: true, removedAt: expect.any(String), checkedAt }]);
  });

  // The completion date is what a later deletion's purchase is dated from,
  // so it has to survive onto the link before the reminder goes.
  it('keeps when a reminder was checked off in Reminders on its link', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    const done = new Date(2026, 9, 25, 11, 30);
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('r1', { title: 'milk', completed: true, completionDate: done }),
    ]);

    await freshSync().importReminders();

    expect(links()[MIRROR_LIST.id][0]).toMatchObject({ checked: true, checkedAt: done.toISOString() });
  });

  it('renames the row when the reminder is renamed there', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('r1', { title: '2 gal oat milk' }),
    ]);

    await freshSync().importReminders();

    expect(mockGrocery.renameItem).toHaveBeenCalledWith('i1', 'oat milk');
    expect(mockGrocery.setQuantity).toHaveBeenCalledWith('i1', '2 gal');
  });

  // Two rows already claim to be the same thing. The rename can't land, so the
  // app's own name is what the shadow records — otherwise the next pass reads
  // the reminder as changed again and retries for ever.
  it('corrects the shadow when a rename collides', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'eggs' })]);
    mockGrocery.renameItem.mockReturnValue(false);

    await freshSync().importReminders();

    expect(mockGrocery.setQuantity).not.toHaveBeenCalled();
    expect(links()[MIRROR_LIST.id][0].name).toBe('milk');
    // And the reminder goes back to the row's name, or the two apps show
    // different names for ever: neither side ever reads as changed again.
    expect(mockCalendar.updateReminderAsync).toHaveBeenCalledWith('r1', { title: 'milk', completed: false, notes: '' });
  });

  describe('notes (#2933)', () => {
    it('carries a note typed into the reminder onto the row', async () => {
      mockSettingsRows.groceryImportLinks = JSON.stringify({
        [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'eggs', checked: false, note: '', seen: true }],
      });
      mockGroceryItems = [row({ id: 'i1', name: 'eggs', note: '' })];
      mockCalendar.getRemindersAsync.mockResolvedValue([
        reminder('r1', { title: 'eggs', notes: 'free range, the blue carton\n' }),
      ]);

      await freshSync().importReminders();

      expect(mockGrocery.setNote).toHaveBeenCalledWith('i1', 'free range, the blue carton');
      expect(mockCalendar.updateReminderAsync).not.toHaveBeenCalled();
      expect(links()[MIRROR_LIST.id][0].note).toBe('free range, the blue carton');
    });

    it('writes a note edited here out to the reminder, with the whole title', async () => {
      mockSettingsRows.groceryImportLinks = JSON.stringify({
        [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
      });
      mockGroceryItems = [row({ id: 'i1', name: 'milk', note: 'lactose free' })];
      mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'milk' })]);

      await freshSync().importReminders();

      expect(mockCalendar.updateReminderAsync).toHaveBeenCalledWith('r1', {
        title: 'milk',
        completed: false,
        notes: 'lactose free',
      });
      expect(mockGrocery.setNote).not.toHaveBeenCalled();
    });

    // The bug the note half fixes on its own: saveReminderAsync assigns
    // `notes` unconditionally, so a tick from this side used to wipe a note
    // typed into the reminder.
    it('keeps the reminder’s note when only the tick changed here', async () => {
      mockSettingsRows.groceryImportLinks = JSON.stringify({
        [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'eggs', checked: false, note: 'free range', seen: true }],
      });
      mockGroceryItems = [row({ id: 'i1', name: 'eggs', checked: true, note: 'free range' })];
      mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'eggs', notes: 'free range' })]);

      await freshSync().importReminders();

      expect(mockCalendar.updateReminderAsync).toHaveBeenCalledWith('r1', {
        title: 'eggs',
        completed: true,
        notes: 'free range',
      });
    });

    it('writes a new reminder with the row’s note', async () => {
      mockGroceryItems = [row({ id: 'i1', name: 'milk', note: 'lactose free' })];

      await freshSync().importReminders();

      expect(mockCalendar.createReminderAsync).toHaveBeenCalledWith(MIRROR_LIST.id, {
        title: 'milk',
        notes: 'lactose free',
      });
      expect(links()[MIRROR_LIST.id][0].note).toBe('lactose free');
    });

    it('gives a row imported from a reminder the reminder’s notes', async () => {
      mockCalendar.getRemindersAsync.mockResolvedValue([
        reminder('r1', { title: 'eggs', notes: 'free range, the blue carton' }),
      ]);

      await freshSync().importReminders();

      expect(mockGrocery.setNote).toHaveBeenCalledWith('i-eggs', 'free range, the blue carton');
      expect(links()[MIRROR_LIST.id][0].note).toBe('free range, the blue carton');
    });
  });

  // `getReminder(from:)` assigns `reminder.location = details.location` on
  // every save, so an update that left it out cleared a location someone had
  // put on the reminder in the Reminders app. The mirror doesn't own it, so it
  // goes back exactly as the pass's own fetch read it.
  describe('the reminder’s location, which the mirror sends back rather than owns', () => {
    it('keeps it when only the tick changed here', async () => {
      mockSettingsRows.groceryImportLinks = JSON.stringify({
        [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
      });
      mockGroceryItems = [row({ id: 'i1', name: 'milk', checked: true })];
      mockCalendar.getRemindersAsync.mockResolvedValue([
        reminder('r1', { title: 'milk', location: 'Corner shop' }),
      ]);

      await freshSync().importReminders();

      expect(mockCalendar.updateReminderAsync).toHaveBeenCalledWith('r1', {
        title: 'milk',
        completed: true,
        notes: '',
        location: 'Corner shop',
      });
    });

    it('keeps it when the app puts a colliding rename back', async () => {
      mockSettingsRows.groceryImportLinks = JSON.stringify({
        [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
      });
      mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
      mockCalendar.getRemindersAsync.mockResolvedValue([
        reminder('r1', { title: 'eggs', location: 'Corner shop' }),
      ]);
      mockGrocery.renameItem.mockReturnValue(false);

      await freshSync().importReminders();

      expect(mockCalendar.updateReminderAsync).toHaveBeenCalledWith('r1', {
        title: 'milk',
        completed: false,
        notes: '',
        location: 'Corner shop',
      });
    });

    it('sends none for a reminder that has none', async () => {
      mockSettingsRows.groceryImportLinks = JSON.stringify({
        [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
      });
      mockGroceryItems = [row({ id: 'i1', name: 'milk', checked: true })];
      mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'milk', location: '' })]);

      await freshSync().importReminders();

      expect(mockCalendar.updateReminderAsync.mock.calls[0][1]).not.toHaveProperty('location');
    });
  });

  it('never runs the one-way drain against a mirrored list', async () => {
    mockSettings.groceryImportTwoWay = false;
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'eggs' })]);

    await freshSync().importReminders();

    // The drain imported it, and nothing was written back out.
    expect(mockAddByName).toHaveBeenCalledWith('eggs', undefined, undefined, { listId: null, registerUndo: false });
    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
  });

  it('forgets its links when the mirror is switched off', async () => {
    mockSettingsRows.groceryImportLinks = JSON.stringify({
      [MIRROR_LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockSettings.groceryImportTwoWay = false;

    await freshSync().importReminders();

    expect(links()).toEqual({});
  });

  it('refuses to touch a read-only list', async () => {
    mockCalendar.getCalendarsAsync.mockResolvedValue([
      { ...MIRROR_LIST, allowsModifications: false },
    ]);
    mockGroceryItems = [row({ id: 'i1', name: 'milk' })];

    expect((await freshSync().importReminders()).reason).toBe('list-readonly');
    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
  });

  it('marks everything in a mirrored list handled, so switching back off is not a backlog', async () => {
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('r1', { title: 'eggs' })]);

    const sync = freshSync();
    await sync.importReminders();

    expect(JSON.parse(mockSettingsRows.remindersImportHandled)).toEqual({ [MIRROR_LIST.id]: ['r1'] });
  });
});

describe('importReminders — demo mode', () => {
  // The database under demo mode is a throwaway. A drain running against it
  // imports the user's real reminders into rows that are about to be discarded
  // and deletes them from the Reminders app on the way out.
  it('drains nothing while demo mode is on', async () => {
    mockDemoMode = true;
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    expect((await freshSync().importReminders()).reason).toBe('off');
    expect(mockAddTask).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('mirrors nothing while demo mode is on', async () => {
    mockDemoMode = true;
    mockSettings.remindersImportEnabled = false;
    mockSettings.groceryImportEnabled = true;
    mockSettings.groceryImportListId = LIST.id;
    mockSettings.groceryImportConfirmedListId = LIST.id;
    mockSettings.groceryImportTwoWay = true;
    mockGroceryItems = [{ id: 'i1', name: 'milk', nameKey: 'milk', onList: true, checked: false }];

    await freshSync().importReminders();

    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  // The gate at the top is checked before the awaits, and demo can start during
  // them: a pass kicked off by a foreground still reading EventKit when the
  // user taps Start demo. Each writes only after checking again.
  it('stops a drain when demo starts while it is reading the list', async () => {
    mockCalendar.getRemindersAsync.mockImplementation(async () => {
      mockDemoMode = true;
      return [reminder('a')];
    });

    await freshSync().importReminders();

    expect(mockAddTask).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('stops a mirror when demo starts while it is reading the list', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.groceryImportEnabled = true;
    mockSettings.groceryImportListId = LIST.id;
    mockSettings.groceryImportConfirmedListId = LIST.id;
    mockSettings.groceryImportTwoWay = true;
    mockGroceryItems = [{ id: 'i1', name: 'milk', nameKey: 'milk', onList: true, checked: false }];
    mockCalendar.getRemindersAsync.mockImplementation(async () => {
      mockDemoMode = true;
      return [];
    });

    await freshSync().importReminders();

    expect(mockCalendar.createReminderAsync).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  // Turning two-way off clears the links, which is right outside demo and
  // wrong inside it: the clear landed in the demo database and, worse, in the
  // module's in-memory index, which outlives the swap. On leaving demo the real
  // mirror ran against no links, so removed rows came back from their reminders.
  it('leaves the real links alone when two-way is switched off during demo', async () => {
    mockDemoMode = true;
    const real = JSON.stringify({
      [LIST.id]: [{ reminderId: 'r1', itemId: 'i1', name: 'milk', checked: false, note: '', seen: true }],
    });
    mockSettingsRows.groceryImportLinks = real;
    mockSettings.remindersImportEnabled = false;
    mockSettings.groceryImportEnabled = true;
    mockSettings.groceryImportListId = LIST.id;
    mockSettings.groceryImportConfirmedListId = LIST.id;
    mockSettings.groceryImportTwoWay = false;

    await freshSync().importReminders();

    expect(mockSettingsRows.groceryImportLinks).toBe(real);
    expect(mockDb.dbSetSetting).not.toHaveBeenCalledWith('groceryImportLinks', expect.anything());
  });
});

/**
 * The extra capture lists. These are the *task* sink with fields stamped on the
 * draft, which is the whole reason the feature is small — so what these pin
 * down is the filing, the gating, and the two things a capture must never do:
 * write to the food log itself, or run against a list it hasn't been confirmed
 * for.
 */
describe('importReminders — capture lists', () => {
  function foodCapture(over: Record<string, unknown> = {}) {
    return {
      id: 'cap-food',
      title: 'Food',
      enabled: true,
      listId: FOOD_LIST.id,
      confirmedListId: FOOD_LIST.id,
      deleteAfterImport: true,
      filing: { kind: 'meal', slot: null },
      ...over,
    };
  }

  beforeEach(() => {
    mockCalendar.getCalendarsAsync.mockResolvedValue([LIST, FOOD_LIST]);
    // The fallback path, unless a case says otherwise.
    mockFileElsewhere.mockResolvedValue({ filed: false });
  });

  it.each([{ kind: 'meal', slot: null }, { kind: 'event' }])(
    'deletes the reminder and makes no task once a $kind list has filed it',
    async filing => {
      mockSettings.remindersImportEnabled = false;
      mockSettings.reminderCaptures = [foodCapture({ filing })];
      mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'Porridge' })]);
      mockFileElsewhere.mockResolvedValue({ filed: true });

      const outcome = await freshSync().importReminders();

      expect(outcome.imported).toBe(1);
      expect(mockAddTask).not.toHaveBeenCalled();
      expect(mockCalendar.deleteReminderAsync).toHaveBeenCalledWith('a');
    },
  );

  it('keeps why a list could not take it on the Inbox task', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ filing: { kind: 'meal', slot: null } })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'Soup' })]);
    mockFileElsewhere.mockResolvedValue({ filed: false, note: 'Why not.' });

    await freshSync().importReminders();

    expect(mockAddTask.mock.calls[0][0].notes).toBe('Why not.');
  });

  it('files a dictated food as a task carrying the meal offer when it cannot be estimated', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture()];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      // 19:40, so the slot comes out as dinner.
      reminder('a', { title: 'Grilled cheese with mozzarella', creationDate: localIso('2026-09-15T19:40') }),
    ]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('ok');
    expect(outcome.imported).toBe(1);
    expect(mockAddTask).toHaveBeenCalledTimes(1);
    const saved = mockAddTask.mock.calls[0][0];
    expect(saved.title).toBe('Grilled cheese with mozzarella');
    expect(saved.logMealSlot).toBe('dinner');
    // The offer and nothing else. An entry with no nutrition figure is refused
    // by addEntry outright, and one staged unconfirmed would make the day read
    // as logged to every nutrition read in the app.
    expect(saved.dueDate).toBeUndefined();
    expect(saved.category).toBeUndefined();
    expect(saved.projectId).toBeUndefined();
  });

  it('derives the meal from when it was dictated, not from when the drain ran', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture()];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'Porridge', creationDate: localIso('2026-09-15T08:05') }),
    ]);

    await freshSync().importReminders();

    expect(mockAddTask.mock.calls[0][0].logMealSlot).toBe('breakfast');
  });

  it('honours a capture pinned to one meal', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ filing: { kind: 'meal', slot: 'lunch' } })];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'Soup', creationDate: localIso('2026-09-15T20:00') }),
    ]);

    await freshSync().importReminders();

    expect(mockAddTask.mock.calls[0][0].logMealSlot).toBe('lunch');
  });

  it('files into a project without dating it, which is what a running list is for', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({
      id: 'cap-wish',
      filing: { kind: 'project', projectId: 'proj-wish' },
    })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'Sourdough book' })]);

    await freshSync().importReminders();

    const saved = mockAddTask.mock.calls[0][0];
    expect(saved.projectId).toBe('proj-wish');
    expect(saved.dueDate).toBeUndefined();
    expect(saved.deferUntil).toBeUndefined();
    expect(saved.logMealSlot).toBeUndefined();
  });

  it('files under a category, and tags with a tag', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ filing: { kind: 'category', category: 'Home' } })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'Change the filter' })]);
    await freshSync().importReminders();
    expect(mockAddTask.mock.calls[0][0].category).toBe('Home');

    mockAddTask.mockClear();
    mockSettings.reminderCaptures = [foodCapture({ filing: { kind: 'tag', tag: 'errand' } })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('b', { title: 'Post the parcel' })]);
    await freshSync().importReminders();
    expect(mockAddTask.mock.calls[0][0].tags).toEqual(['errand']);
  });

  it('sends a reminder to the Inbox when its category, project or tag was deleted, but not before those have loaded', async () => {
    mockSettings.remindersImportEnabled = false;
    const drain = async (id: string, filing: object) => {
      mockAddTask.mockClear();
      mockSettings.reminderCaptures = [foodCapture({ filing })];
      mockCalendar.getRemindersAsync.mockResolvedValue([reminder(id, { title: 'Change the filter' })]);
      await freshSync().importReminders();
      return mockAddTask.mock.calls[0][0];
    };
    expect((await drain('a', { kind: 'category', category: 'Gone' })).category).toBeUndefined();
    expect((await drain('b', { kind: 'project', projectId: 'gone' })).projectId).toBeUndefined();
    expect((await drain('c', { kind: 'tag', tag: 'gone' })).tags ?? []).toEqual([]);
    mockTargets.loaded = false;
    try {
      expect((await drain('d', { kind: 'category', category: 'Gone' })).category).toBe('Gone');
    } finally {
      mockTargets.loaded = true;
    }
  });

  /**
   * The filing is applied after the parsed schedule, so a list pointed at a
   * project keeps that whatever words happen to be in one reminder.
   */
  it('keeps the schedule suggestion alongside the filing', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({
      filing: { kind: 'category', category: 'Home' },
    })];
    mockCalendar.getRemindersAsync.mockResolvedValue([
      reminder('a', { title: 'Change the filter', dueDate: localIso('2026-09-20T12:00') }),
    ]);

    await freshSync().importReminders();

    const saved = mockAddTask.mock.calls[0][0];
    expect(saved.category).toBe('Home');
    expect(saved.pendingImport).toBeTruthy();
  });

  it('stays off until its own list is confirmed', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ confirmedListId: null })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('off');
    expect(mockAddTask).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('stays off when the confirmation was given for a different list', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ confirmedListId: 'some-other-list' })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('off');
    expect(mockAddTask).not.toHaveBeenCalled();
  });

  it('stays off while switched off, leaving the reminders alone', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ enabled: false })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('off');
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  /**
   * A meal capture feeds the food log's own prompt, so it goes with the area
   * that owns it — and the target is dropped rather than the row cleared, so
   * turning the area back on resumes instead of re-asking.
   */
  it('stands down a meal capture while the kitchen area is off', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.kitchenEnabled = false;
    mockSettings.reminderCaptures = [foodCapture()];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('off');
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('leaves a non-meal capture running while the kitchen area is off', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.kitchenEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({
      filing: { kind: 'tag', tag: 'errand' },
    })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'Post the parcel' })]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('ok');
    expect(mockAddTask.mock.calls[0][0].tags).toEqual(['errand']);
  });

  it('creates the task before deleting the reminder, same order as every other leg', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture()];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);
    const order: string[] = [];
    mockAddTask.mockImplementation(() => order.push('addTask'));
    mockCalendar.deleteReminderAsync.mockImplementation(async () => { order.push('delete'); });

    await freshSync().importReminders();

    expect(order).toEqual(['addTask', 'delete']);
  });

  it('leaves the reminder in place when the capture says not to delete', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture({ deleteAfterImport: false })];
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a', { title: 'Grilled cheese' })]);

    await freshSync().importReminders();

    expect(mockAddTask).toHaveBeenCalledTimes(1);
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });

  it('drains a capture alongside the Inbox leg, each to its own list', async () => {
    mockSettings.reminderCaptures = [foodCapture()];
    mockCalendar.getRemindersAsync.mockImplementation(async (ids: string[]) =>
      ids[0] === FOOD_LIST.id
        ? [reminder('f', { title: 'Grilled cheese', creationDate: localIso('2026-09-15T12:30') })]
        : [reminder('t', { title: 'Call the dentist' })]
    );

    const outcome = await freshSync().importReminders();

    expect(outcome.imported).toBe(2);
    const byTitle = new Map(mockAddTask.mock.calls.map(c => [c[0].title, c[0]]));
    expect(byTitle.get('Call the dentist')!.logMealSlot).toBeUndefined();
    expect(byTitle.get('Grilled cheese')!.logMealSlot).toBe('lunch');
  });

  it('does nothing at all under demo mode', async () => {
    mockSettings.remindersImportEnabled = false;
    mockSettings.reminderCaptures = [foodCapture()];
    mockDemoMode = true;
    mockCalendar.getRemindersAsync.mockResolvedValue([reminder('a')]);

    const outcome = await freshSync().importReminders();

    expect(outcome.reason).toBe('off');
    expect(mockAddTask).not.toHaveBeenCalled();
    expect(mockCalendar.deleteReminderAsync).not.toHaveBeenCalled();
  });
});
