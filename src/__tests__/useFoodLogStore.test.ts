import { useFoodLogStore, writingForTask, type FoodLogDraft } from '../store/useFoodLogStore';
import { cancelCheckInFor } from '../utils/checkInRecording';
import { useCheckInStore } from '../store/useCheckInStore';
import {
  dbBulkDeleteFoodLogEntries,
  dbBulkSetFoodLogSlot,
  dbBulkUpdateFoodLogPlacement,
  dbCountFoodLogEntries,
  dbDeleteFoodLogEntry,
  dbGetFoodLogEntries,
  dbGetFoodLogEntry,
  dbGetHeldFoodEntries,
  dbGetPendingHealthFoodEntries,
  dbInsertFoodLogEntry,
  dbUpdateFoodLogEntry,
} from '../db/database';
import { logFoodEntryToHealth, pendingWriteAction, retractFoodEntryFromHealth } from '../utils/healthFoodSync';
import { estimateAmountPatch } from '../utils/foodLog';
import type { FoodLogEntry, FoodNutrition } from '../types';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../utils/checkInRecording', () => ({ cancelCheckInFor: jest.fn() }));

/**
 * Standing in for the table rather than for one call.
 *
 * `addEntry` reads the day's existing rows back out of SQLite to work out
 * where the new one appends, so a range read hard-coded to `[]` would report
 * that every day is empty and pin every entry at 0 — which is the bug these
 * tests are here to hold down. Inserts land here and the range read filters
 * them, which is as much of a database as this file needs.
 *
 * The single-row read and the update go through it too, because a Health write
 * that comes back re-reads the row before stamping its sample ids on it (see
 * `recordHealthWrite`): a read that ignored what was written would make every
 * write look like it landed on a deleted row.
 */
const mockRows: { id: string; dayKey: string }[] = [];
const mockGetRow = (id: string) => mockRows.find(r => r.id === id) ?? null;

jest.mock('../db/database', () => ({
  dbGetFoodLogEntries: jest.fn((startKey: string, endKey: string) =>
    mockRows.filter(r => r.dayKey >= startKey && r.dayKey <= endKey)),
  // Matches the real dbGetFoodLogEntry's own miss case (a null row reads as
  // null, never undefined) — see database.ts.
  dbGetFoodLogEntry: jest.fn((id: string) => mockGetRow(id)),
  dbGetFoodLogEntriesForTask: jest.fn((taskId: string) => mockRows.filter(r => (r as { taskId?: string }).taskId === taskId)),
  dbCountFoodLogEntries: jest.fn(() => 0),
  dbGetUnloggedDays: jest.fn(() => []),
  dbSetDayUnlogged: jest.fn(),
  dbGetPendingHealthFoodEntries: jest.fn(() => []),
  dbGetHeldFoodEntries: jest.fn(() => []),
  dbInsertFoodLogEntry: jest.fn((entry: { id: string; dayKey: string }) => { mockRows.push(entry); }),
  dbUpdateFoodLogEntry: jest.fn((entry: { id: string; dayKey: string }) => {
    const i = mockRows.findIndex(r => r.id === entry.id);
    if (i >= 0) mockRows[i] = entry;
  }),
  dbDeleteFoodLogEntry: jest.fn(),
  dbBulkDeleteFoodLogEntries: jest.fn(),
  dbBulkSetFoodLogSlot: jest.fn(),
  dbBulkUpdateFoodLogPlacement: jest.fn(),
  dbRestoreFoodLogSavedMeals: jest.fn(),
  dbUpdateCheckIn: jest.fn(),
}));

// Real module reaches healthBridge.ts, which imports react-native — irrelevant
// to what this file tests (store/db plumbing), and Jest's node environment
// can't parse it anyway. logFoodEntryToHealth resolves 'unavailable' with no
// bridge in a test environment regardless, so this only saves the import.
jest.mock('../utils/healthFoodSync', () => ({
  logFoodEntryToHealth: jest.fn(() => Promise.resolve({ outcome: 'unavailable', sampleIds: [] })),
  retractFoodEntryFromHealth: jest.fn(() => Promise.resolve(true)),
  pendingWriteAction: jest.fn(() => 'write'),
}));

// The real settings store reaches dbGetSetting/dbSetSetting, which the db mock
// above deliberately does not carry. Only two members matter here: whether the
// refusal has already been said, and the setter that records it.
const mockSettingsState = {
  healthFoodWriteRefusalSeen: false,
  healthWriteEnabled: false,
  setHealthFoodWriteRefusalSeen: jest.fn((seen: boolean) => {
    mockSettingsState.healthFoodWriteRefusalSeen = seen;
  }),
};
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => mockSettingsState },
}));

// Mocked purely to keep the real useTaskStore's expo-notifications import out
// of this node environment (the useGroceryStore.test.ts pattern). Stable
// jest.fn()s rather than one built fresh per getState() call, since the
// "wrote today" tests below assert on them directly.
const mockCheckHealthTasks = jest.fn();
const mockSyncWaterQuotaTasks = jest.fn();
const mockSyncMealStripCoins = jest.fn();
const mockSyncLoggedMealSlotTasks = jest.fn();
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: {
    getState: () => ({
      checkHealthTasks: mockCheckHealthTasks,
      syncWaterQuotaTasks: mockSyncWaterQuotaTasks,
      syncSnackNudgeTasks: jest.fn(),
      syncLimitWarningTasks: jest.fn(),
      syncGoalTargetTasks: jest.fn(),
      syncLoggedMealSlotTasks: mockSyncLoggedMealSlotTasks,
      syncMealStripCoins: mockSyncMealStripCoins,
    }),
  },
}));

const mockHealthRefresh = jest.fn(() => Promise.resolve());
jest.mock('../store/useHealthStore', () => ({
  useHealthStore: { getState: () => ({ refresh: mockHealthRefresh }) },
}));

jest.mock('../utils/dateUtils', () => ({
  dayKeyOf: jest.fn((d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }),
  getCurrentDayStart: jest.fn(() => new Date(2026, 3, 2)),
  // The whole point of the stamped day key: this is what a 2am reset does to a
  // late-night entry, so an entry made after midnight lands on the day before.
  getLogicalDayKey: jest.fn((d: Date) => {
    const shifted = new Date(d.getTime() - 2 * 60 * 60 * 1000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${shifted.getFullYear()}-${p(shifted.getMonth() + 1)}-${p(shifted.getDate())}`;
  }),
}));

function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
  return {
    basis: 'perServing',
    servingGrams: 100,
    servingText: '1 serving',
    amounts: { calorieKcal: 200 },
    source: 'manual',
    sourceId: null,
    portions: [],
    recordedAt: '2026-04-02T00:00:00.000Z',
    ...overrides,
  };
}

function draft(overrides: Partial<FoodLogDraft> = {}): FoodLogDraft {
  return {
    label: 'Porridge',
    quantity: '1 bowl',
    grams: 250,
    nutrition: panel(),
    slot: 'breakfast',
    at: new Date(2026, 3, 2, 9, 0),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRows.length = 0;
  (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => mockGetRow(id));
  useFoodLogStore.setState({
    entries: [], rangeStart: null, rangeEnd: null, totalCount: 0, initialized: false,
    lastAction: null, undoStack: [], redoStack: [],
  });
});

const state = () => useFoodLogStore.getState();

describe('initialize', () => {
  it('opens on the current logical day rather than the whole history', () => {
    state().initialize();
    expect(dbGetFoodLogEntries).toHaveBeenCalledWith('2026-04-02', '2026-04-02');
    expect(state().initialized).toBe(true);
  });

  it('counts the whole history separately, since one day cannot answer for it', () => {
    (dbCountFoodLogEntries as jest.Mock).mockReturnValueOnce(42);
    state().initialize();
    expect(state().totalCount).toBe(42);
  });
});

describe('loadWindow, loadInsightWindow and loadRange', () => {
  const row = (id: string, dayKey: string) => ({ id, dayKey, label: id }) as unknown as FoodLogEntry;

  it('keeps the held array when a re-read finds the same rows, so a refocus re-renders nothing', () => {
    mockRows.push(row('a', '2026-08-10') as never);
    useFoodLogStore.getState().loadWindow('2026-08-01', '2026-08-31');
    const held = useFoodLogStore.getState().windowEntries;
    // A fresh copy of the same row, the way a real SQLite read hands one back.
    mockRows[0] = { ...mockRows[0] };
    useFoodLogStore.getState().loadWindow('2026-08-01', '2026-08-31');
    expect(useFoodLogStore.getState().windowEntries).toBe(held);
  });

  it('replaces it when a row changed, arrived, or the range moved', () => {
    mockRows.push(row('a', '2026-08-10') as never);
    const { loadInsightWindow } = useFoodLogStore.getState();
    loadInsightWindow('2026-08-01', '2026-08-31');
    const first = useFoodLogStore.getState().insightEntries;
    mockRows[0] = { ...mockRows[0], label: 'b' } as never;
    loadInsightWindow('2026-08-01', '2026-08-31');
    const second = useFoodLogStore.getState().insightEntries;
    expect(second).not.toBe(first);
    mockRows.push(row('c', '2026-08-11') as never);
    loadInsightWindow('2026-08-01', '2026-08-31');
    expect(useFoodLogStore.getState().insightEntries).toHaveLength(2);
    loadInsightWindow('2026-08-02', '2026-08-31');
    expect(useFoodLogStore.getState().insightStart).toBe('2026-08-02');
  });

  it("holds the day view's rows the same way, since it re-reads them on every return to the food log", () => {
    mockRows.push(row('a', '2026-08-10') as never);
    state().loadRange('2026-08-10', '2026-08-10');
    const held = state().entries;
    mockRows[0] = { ...mockRows[0] };
    state().loadRange('2026-08-10', '2026-08-10');
    expect(state().entries).toBe(held);

    mockRows[0] = { ...mockRows[0], label: 'b' } as never;
    state().loadRange('2026-08-10', '2026-08-10');
    expect(state().entries).not.toBe(held);
    state().loadRange('2026-08-11', '2026-08-11');
    expect(state().rangeStart).toBe('2026-08-11');
  });
});

describe('entriesSince', () => {
  it('reads from the given day onward, and leaves the loaded window alone', () => {
    mockRows.push({ id: 'a', dayKey: '2026-03-01' } as never, { id: 'b', dayKey: '2026-04-01' } as never);
    expect(state().entriesSince('2026-03-15').map(e => e.id)).toEqual(['b']);
    expect(state().entries).toEqual([]);
  });

  it('reads the whole history for null', () => {
    mockRows.push({ id: 'a', dayKey: '2020-01-01' } as never, { id: 'b', dayKey: '2026-04-01' } as never);
    expect(state().entriesSince(null).map(e => e.id)).toEqual(['a', 'b']);
  });
});

/**
 * The notice that Health is refusing meals (#2516).
 *
 * The write is fire-and-forget, so each case flushes the microtask queue before
 * asserting. What is being pinned is the rule rather than the alert: the alert
 * itself lives in HealthWriteRefusedNotice, which has no test because there is
 * no renderer in this project.
 */
describe('addEntry, when Health refuses the write', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  const outcome = (result: string) =>
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: result, sampleIds: [] });

  beforeEach(() => {
    mockSettingsState.healthFoodWriteRefusalSeen = false;
    (mockSettingsState.setHealthFoodWriteRefusalSeen as jest.Mock).mockClear();
    useFoodLogStore.setState({ pendingHealthWriteRefusal: false });
  });

  it('tells subscribers once for an added entry, however many times it sets', () => {
    let heard = 0;
    const leave = useFoodLogStore.subscribe(() => { heard += 1; });
    state().addEntry(draft());
    leave();
    expect(heard).toBe(1);
  });

  it('raises the notice and records that it was said', async () => {
    outcome('refused');
    state().addEntry(draft());
    await flush();

    expect(state().pendingHealthWriteRefusal).toBe(true);
    expect(mockSettingsState.setHealthFoodWriteRefusalSeen).toHaveBeenCalledWith(true);
  });

  // The failure is ongoing and identical every time, so a notice per meal would
  // be a nag about something already said.
  it('says nothing the second time', async () => {
    outcome('refused');
    state().addEntry(draft());
    await flush();
    useFoodLogStore.setState({ pendingHealthWriteRefusal: false });

    state().addEntry(draft());
    await flush();
    expect(state().pendingHealthWriteRefusal).toBe(false);
  });

  // What stops "once" meaning "never again": a write that lands re-arms it, so
  // a breakage starting later gets its own notice.
  it('re-arms once a write lands', async () => {
    mockSettingsState.healthFoodWriteRefusalSeen = true;
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['s1'] });
    state().addEntry(draft());
    await flush();

    expect(mockSettingsState.setHealthFoodWriteRefusalSeen).toHaveBeenCalledWith(false);
    expect(mockSettingsState.healthFoodWriteRefusalSeen).toBe(false);
  });

  // `off` is the switch doing what it says, `unavailable` is a device with no
  // Health at all, and `nothingToWrite` is an entry stating no figure, which is
  // an ordinary thing to log. None of the three is a fault to report.
  it.each(['off', 'unavailable', 'nothingToWrite'])('stays silent on %s', async result => {
    outcome(result);
    state().addEntry(draft());
    await flush();

    expect(state().pendingHealthWriteRefusal).toBe(false);
    expect(mockSettingsState.setHealthFoodWriteRefusalSeen).not.toHaveBeenCalled();
  });

  it('still saves the entry, which is the reason the failure is invisible', async () => {
    outcome('refused');
    expect(state().addEntry(draft())).not.toBeNull();
    await flush();
    expect(dbInsertFoodLogEntry).toHaveBeenCalled();
  });
});

/**
 * A written nutrient sample is the one thing that can newly satisfy a health
 * rule, and `useHealthSync` only re-reads Health on mount, a settings change,
 * or the app returning to the foreground — none of which a session spent
 * entirely inside this app's own food log ever sees. Without this, logging a
 * meal that pushes today's sodium (say) under a rule's floor left the rule
 * reading a stale snapshot until the app happened to background and
 * foreground again.
 */
describe('addEntry, when the write lands', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['s1'] });
  });

  it('refreshes the Health reading and re-checks health rules for a same-day entry', async () => {
    state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }));
    await flush();

    expect(mockHealthRefresh).toHaveBeenCalled();
    expect(mockCheckHealthTasks).toHaveBeenCalled();
  });

  it('does nothing for a backdated entry, which cannot change today\'s reading', async () => {
    state().addEntry(draft({ at: new Date(2026, 3, 1, 9, 0) }));
    await flush();

    expect(mockHealthRefresh).not.toHaveBeenCalled();
    expect(mockCheckHealthTasks).not.toHaveBeenCalled();
  });

  it('re-checks only after the refresh resolves, so the rule reads the fresh snapshot', async () => {
    let resolveRefresh: () => void = () => {};
    mockHealthRefresh.mockReturnValueOnce(new Promise(resolve => { resolveRefresh = () => resolve(undefined); }));

    state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }));
    await flush();
    expect(mockCheckHealthTasks).not.toHaveBeenCalled();

    resolveRefresh();
    await flush();
    expect(mockCheckHealthTasks).toHaveBeenCalled();
  });
});

/**
 * The meals an agent logged over MCP, which only the phone can write to Health
 * (`FoodLogEntry.healthWritePending`). The rules about which are written are
 * `pendingWriteAction`'s own tests; this is the store's handling of each outcome.
 */
describe('writePendingHealthEntries', () => {
  function pending(id: string): FoodLogEntry {
    const entry = {
      id, dayKey: '2026-04-02', atISO: '2026-04-02T09:00:00.000Z', slot: null, label: 'Burrito',
      recipeId: null, itemId: null, productId: null, mealPlanEntryId: null, quantity: '1', grams: null,
      nutrition: panel(), healthSampleIds: [], healthWritePending: true, sortOrder: 0,
      createdAt: '2026-04-02T09:00:00.000Z',
    } as FoodLogEntry;
    mockRows.push(entry);
    return entry;
  }
  const row = (id: string) => mockGetRow(id) as unknown as FoodLogEntry;

  beforeEach(() => {
    (pendingWriteAction as jest.Mock).mockReturnValue('write');
  });

  it('writes a flagged entry, stores its sample ids and clears the flag', async () => {
    const e = pending('p1');
    (dbGetPendingHealthFoodEntries as jest.Mock).mockReturnValue([e]);
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['s1'] });

    await state().writePendingHealthEntries();

    expect(logFoodEntryToHealth).toHaveBeenCalledTimes(1);
    expect(row('p1').healthSampleIds).toEqual(['s1']);
    expect(row('p1').healthWritePending).toBe(false);
  });

  it('leaves the flag when writing is off or unavailable, so a later pass can write it', async () => {
    for (const outcome of ['off', 'unavailable', 'refused']) {
      const e = pending(`p-${outcome}`);
      (dbGetPendingHealthFoodEntries as jest.Mock).mockReturnValue([e]);
      (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome, sampleIds: [] });
      await state().writePendingHealthEntries();
      expect(row(`p-${outcome}`).healthWritePending).toBe(true);
      expect(row(`p-${outcome}`).healthSampleIds).toEqual([]);
    }
  });

  it('clears the flag without writing when the entry is too old', async () => {
    const e = pending('old');
    (dbGetPendingHealthFoodEntries as jest.Mock).mockReturnValue([e]);
    (pendingWriteAction as jest.Mock).mockReturnValue('drop');

    await state().writePendingHealthEntries();

    expect(logFoodEntryToHealth).not.toHaveBeenCalled();
    expect(row('old').healthWritePending).toBe(false);
  });

  it('clears the flag when nothing the entry states can be written', async () => {
    const e = pending('none');
    (dbGetPendingHealthFoodEntries as jest.Mock).mockReturnValue([e]);
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'nothingToWrite', sampleIds: [] });

    await state().writePendingHealthEntries();

    expect(row('none').healthWritePending).toBe(false);
  });

  it('does not write a meal twice when two passes overlap', async () => {
    const e = pending('dup');
    (dbGetPendingHealthFoodEntries as jest.Mock).mockReturnValue([e]);
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['s1'] });

    await Promise.all([state().writePendingHealthEntries(), state().writePendingHealthEntries()]);

    expect(logFoodEntryToHealth).toHaveBeenCalledTimes(1);
  });
});

/**
 * The log-to-task half of `logHealthMetric: 'waterMl'` — see
 * `syncWaterQuotaTasks`'s own doc comment in `useTaskStore.ts`. Fires
 * synchronously, unlike the Health re-check above, since it never waits on a
 * native round trip: the food log's own total is already known the moment
 * the write lands.
 */
describe('syncing water-quota tasks after a food-log write', () => {
  it('runs after a same-day addEntry, with no water change for food without water', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }));
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith(null);
  });

  it('passes the water an added entry holds, so a target moves by what changed', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    state().addEntry(draft({ label: 'Water', nutrition: panel({ amounts: { waterMl: 250 } }) }));
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith({ ml: 250, byTaskId: null });
  });

  it('names the task when the write is that task\'s own tap', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    writingForTask('water-task', () =>
      state().addEntry(draft({ label: 'Water', nutrition: panel({ amounts: { waterMl: 250 } }) })));
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith({ ml: 250, byTaskId: 'water-task' });
    // And only for that write.
    mockSyncWaterQuotaTasks.mockClear();
    state().addEntry(draft({ label: 'Water', nutrition: panel({ amounts: { waterMl: 250 } }) }));
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith({ ml: 250, byTaskId: null });
  });

  it('does not run for a backdated addEntry', () => {
    state().loadRange('2026-04-01', '2026-04-01');
    state().addEntry(draft({ at: new Date(2026, 3, 1, 9, 0) }));
    expect(mockSyncWaterQuotaTasks).not.toHaveBeenCalled();
  });

  it('runs after a same-day reviseEntry that actually changed a figure', () => {
    const entry: FoodLogEntry = {
      id: 'w1', dayKey: '2026-04-02', atISO: '2026-04-02T09:00:00.000Z', slot: null,
      label: 'Water', recipeId: null, itemId: null, productId: null, mealPlanEntryId: null,
      quantity: '500 ml', grams: null, nutrition: panel({ amounts: { waterMl: 500 } }),
      healthSampleIds: [], sortOrder: 0, createdAt: '2026-04-02T09:00:00.000Z',
    };
    mockRows.push(entry);
    useFoodLogStore.setState({ entries: [entry], rangeStart: '2026-04-02', rangeEnd: '2026-04-02' });

    state().reviseEntry('w1', { nutrition: panel({ amounts: { waterMl: 750 } }) });
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith({ ml: 250, byTaskId: null });
  });

  it('does not run for a reviseEntry that changed nothing Health-relevant', () => {
    const entry: FoodLogEntry = {
      id: 'w1', dayKey: '2026-04-02', atISO: '2026-04-02T09:00:00.000Z', slot: 'breakfast',
      label: 'Water', recipeId: null, itemId: null, productId: null, mealPlanEntryId: null,
      quantity: '500 ml', grams: null, nutrition: panel({ amounts: { waterMl: 500 } }),
      healthSampleIds: [], sortOrder: 0, createdAt: '2026-04-02T09:00:00.000Z',
    };
    mockRows.push(entry);
    useFoodLogStore.setState({ entries: [entry], rangeStart: '2026-04-02', rangeEnd: '2026-04-02' });

    state().reviseEntry('w1', { slot: 'lunch' });
    expect(mockSyncWaterQuotaTasks).not.toHaveBeenCalled();
  });

  it('runs after a same-day removeEntry', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue({
      id: 'w1', dayKey: '2026-04-02', healthSampleIds: [], nutrition: panel({ amounts: { waterMl: 500 } }),
    });
    state().removeEntry('w1');
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith({ ml: -500, byTaskId: null });
  });

  it('does not run for a backdated removeEntry', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue({
      id: 'w1', dayKey: '2026-04-01', healthSampleIds: [],
    });
    state().removeEntry('w1');
    expect(mockSyncWaterQuotaTasks).not.toHaveBeenCalled();
  });

  it('runs after removeEntries when any removed row was today\'s', () => {
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => ({
      id, dayKey: id === 'a' ? '2026-04-01' : '2026-04-02', healthSampleIds: [],
      nutrition: panel({ amounts: { waterMl: 300 } }),
    }));
    state().removeEntries(['a', 'b']);
    // Only today's row counts toward today's change.
    expect(mockSyncWaterQuotaTasks).toHaveBeenCalledWith({ ml: -300, byTaskId: null });
  });

  it('does not run for removeEntries when every removed row was backdated', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue({
      id: 'a', dayKey: '2026-04-01', healthSampleIds: [],
    });
    state().removeEntries(['a']);
    expect(mockSyncWaterQuotaTasks).not.toHaveBeenCalled();
  });
});

describe('addEntry, what a person just logged', () => {
  beforeEach(() => useFoodLogStore.setState({ justLogged: null }));

  it('names a person’s own log for the reward prompt, until the prompt clears it', () => {
    state().addEntry(draft({ label: 'Brownie' }));
    expect(state().justLogged?.labels).toEqual(['Brownie']);
    state().clearJustLogged();
    expect(state().justLogged).toBeNull();
  });

  it('names every food of a saved meal, logged one after another', () => {
    state().addEntry(draft({ label: 'Brownie' }));
    state().addEntry(draft({ label: 'Black coffee' }));
    expect(state().justLogged?.labels).toEqual(['Brownie', 'Black coffee']);
  });

  it('names nothing for a log that is one step of a bigger action', () => {
    state().addEntry(draft({ label: 'Brownie' }), { undoable: false });
    expect(state().justLogged).toBeNull();
  });
});

describe('addEntry', () => {
  it('writes an entry and holds it in the loaded window', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft());
    expect(entry).not.toBeNull();
    expect(dbInsertFoodLogEntry).toHaveBeenCalled();
    expect(state().entries).toHaveLength(1);
  });

  it('stamps the logical day, not the calendar one', () => {
    // 00:30 with a 2am reset belongs to the day before, which is the whole
    // reason the key is stored rather than derived from the instant on read.
    const entry = state().addEntry(draft({ at: new Date(2026, 3, 3, 0, 30) }));
    expect(entry?.dayKey).toBe('2026-04-02');
    // ...and the instant itself is untouched, because a Health sample belongs
    // at the moment it happened. The two disagreeing here is correct.
    expect(new Date(entry!.atISO).getDate()).toBe(3);
  });

  it('refuses an entry with nothing to call it', () => {
    expect(state().addEntry(draft({ label: '   ' }))).toBeNull();
    expect(dbInsertFoodLogEntry).not.toHaveBeenCalled();
  });

  it('refuses an entry with no figures, which adds nothing to a total', () => {
    expect(state().addEntry(draft({ nutrition: panel({ amounts: {} }) }))).toBeNull();
    expect(dbInsertFoodLogEntry).not.toHaveBeenCalled();
  });

  it('stores an entry outside the loaded window without showing it', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft({ at: new Date(2026, 2, 20, 13, 0) }));
    expect(entry).not.toBeNull();
    expect(dbInsertFoodLogEntry).toHaveBeenCalled();
    expect(state().entries).toHaveLength(0);
    // ...but it still counts toward the history, which is what decides whether
    // the screen exists at all.
    expect(state().totalCount).toBe(1);
  });

  it('keeps the window in order of when things were eaten', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    state().addEntry(draft({ label: 'Dinner', at: new Date(2026, 3, 2, 19, 0) }));
    state().addEntry(draft({ label: 'Lunch', at: new Date(2026, 3, 2, 13, 0) }));
    expect(state().entries.map(e => e.label)).toEqual(['Lunch', 'Dinner']);
  });

  it('writes no health samples, since nothing writes to Health yet', () => {
    expect(state().addEntry(draft())?.healthSampleIds).toEqual([]);
  });

  it('keeps the panel an unfiled database food was measured against (#2914)', () => {
    const kept = panel({ basis: 'per100g', servingGrams: null, source: 'fdc', sourceId: '171077' });
    const entry = state().addEntry(draft({ sourcePanel: kept }))!;
    expect(entry.sourcePanel).toEqual(kept);
    expect((dbInsertFoodLogEntry as jest.Mock).mock.calls[0][0].sourcePanel).toEqual(kept);
  });

  it('keeps none when the draft carries none, which is every linked food', () => {
    expect(state().addEntry(draft())!.sourcePanel).toBeNull();
  });
});

describe('addEntry undo', () => {
  it('registers an undo that removes the entry, and a redo that logs it again', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft({ label: 'Porridge' }))!;
    const action = state().lastAction;
    expect(action?.label).toBe('Logged “Porridge” in the food log');
    expect(action?.destructive).toBeUndefined();

    state().undoLastAction();
    expect(dbDeleteFoodLogEntry).toHaveBeenCalledWith(entry.id);
    expect(state().entries.find(e => e.id === entry.id)).toBeUndefined();
    // Replaying the undo must not file an entry describing itself.
    expect(state().undoStack).toHaveLength(0);
    expect(state().redoStack).toHaveLength(1);

    state().redoLastUndone();
    expect(state().entries.map(e => e.label)).toEqual(['Porridge']);
    expect(state().undoStack).toHaveLength(1);
    expect(state().redoStack).toHaveLength(0);
  });

  it('files nothing when the entry is refused', () => {
    expect(state().addEntry(draft({ label: '   ' }))).toBeNull();
    expect(state().undoStack).toHaveLength(0);
  });

  it('moveEntry files one undo for the pair, and undoing it restores the original row', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const original = state().addEntry(draft())!;
    state().setLastAction(null);
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => mockGetRow(id) ?? (id === original.id ? original : null));
    const moved = state().moveEntry(original.id, new Date(2026, 3, 1, 9, 0))!;
    expect(state().undoStack).toHaveLength(1);
    expect(state().lastAction?.label).toBe('Moved “Porridge”');

    // The mock database keeps rows a real delete would drop.
    mockRows.length = 0;
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => mockGetRow(id));
    state().undoLastAction();
    const ids = state().entries.map(e => e.id);
    expect(ids).toContain(original.id);
    expect(ids).not.toContain(moved.id);
  });

  it('moveEntry hands the food\'s "How do you feel?" question to the row that replaces it', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const original = state().addEntry(draft())!;
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => mockGetRow(id) ?? (id === original.id ? original : null));
    (cancelCheckInFor as jest.Mock).mockClear();
    useCheckInStore.setState({ checkIns: [{ id: 'c1', sourceKind: 'food', sourceId: original.id, subject: 'Porridge', about: null, dueAt: '2026-04-02T12:00:00.000Z', dayKey: original.dayKey, answer: null, answeredAt: null }] });
    const moved = state().moveEntry(original.id, new Date(2026, 3, 1, 9, 0))!;
    expect(cancelCheckInFor).not.toHaveBeenCalled();
    expect(useCheckInStore.getState().checkIns[0]).toMatchObject({ id: 'c1', sourceId: moved.id, dayKey: moved.dayKey });

    mockRows.length = 0;
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => mockGetRow(id));
    state().undoLastAction();
    expect(useCheckInStore.getState().checkIns[0]).toMatchObject({ id: 'c1', sourceId: original.id, dayKey: original.dayKey });
    useCheckInStore.setState({ checkIns: [] });
  });
});

describe('removeEntry undo', () => {
  it('registers a destructive undo that puts the row back under its id', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft())!;
    state().setLastAction(null);
    state().removeEntry(entry.id);
    expect(state().lastAction?.destructive).toBe(true);
    expect(state().lastAction?.label).toBe('Deleted “Porridge”');
    expect(state().entries).toHaveLength(0);

    // The mock database keeps rows, so drop it as the real delete would.
    mockRows.length = 0;
    state().undoLastAction();
    expect(state().entries.map(e => e.id)).toEqual([entry.id]);
    expect(state().entries[0].healthSampleIds).toEqual([]);
    expect(state().totalCount).toBe(1);
  });

  it('removeEntries files one entry for the batch', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A' }))!;
    const b = state().addEntry(draft({ label: 'B' }))!;
    state().setLastAction(null);
    state().removeEntries([a.id, b.id]);
    expect(state().undoStack).toHaveLength(1);
    expect(state().lastAction?.label).toBe('2 entries deleted');
    mockRows.length = 0;
    state().undoLastAction();
    expect(state().entries.map(e => e.id).sort()).toEqual([a.id, b.id].sort());
  });
});

describe('edit undo', () => {
  it('reviseEntry undo puts the earlier figures back', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft({ label: 'Porridge' }))!;
    state().setLastAction(null);
    state().reviseEntry(entry.id, { label: 'Oatmeal' });
    expect(state().entries[0].label).toBe('Oatmeal');
    expect(state().lastAction?.label).toBe('Edited “Porridge”');
    state().undoLastAction();
    expect(state().entries[0].label).toBe('Porridge');
    state().redoLastUndone();
    expect(state().entries[0].label).toBe('Oatmeal');
  });

  it('moveEntries undo returns each entry to its own slot', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ slot: 'breakfast' }))!;
    const b = state().addEntry(draft({ slot: 'lunch' }))!;
    state().setLastAction(null);
    state().moveEntries([a.id, b.id], 'dinner');
    state().undoLastAction();
    const slot = (id: string) => state().entries.find(e => e.id === id)?.slot;
    expect(slot(a.id)).toBe('breakfast');
    expect(slot(b.id)).toBe('lunch');
  });

  it('reorderEntries undo restores the earlier placement', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft())!;
    state().setLastAction(null);
    const before = state().entries[0];
    state().reorderEntries([{ id: a.id, slot: 'dinner', sortOrder: 9 }]);
    state().undoLastAction();
    expect(state().entries[0].slot).toBe(before.slot);
    expect(state().entries[0].sortOrder).toBe(before.sortOrder);
  });
});

describe('updateEntry', () => {
  it('changes what an edit is allowed to change', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft())!;
    state().updateEntry(entry.id, { label: 'Oatmeal', slot: 'snack' });
    expect(dbUpdateFoodLogEntry).toHaveBeenCalled();
    expect(state().entries[0].label).toBe('Oatmeal');
    expect(state().entries[0].slot).toBe('snack');
  });

  it('leaves the instant and its day key alone', () => {
    // They were stamped together from one moment under one reset time. Moving
    // one without the other counts an entry on a day it did not happen on.
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft())!;
    state().updateEntry(entry.id, { label: 'Oatmeal' });
    expect(state().entries[0].dayKey).toBe(entry.dayKey);
    expect(state().entries[0].atISO).toBe(entry.atISO);
  });

  it('shrugs at an id it does not hold', () => {
    state().updateEntry('nope', { label: 'x' });
    expect(dbUpdateFoodLogEntry).not.toHaveBeenCalled();
  });

  it('re-points an entry at a different catalog row without touching what was eaten', () => {
    // The link is provenance and `nutrition` is a snapshot of the helping.
    // Saying which row this was must never rewrite the meal — the same rule the
    // snapshot exists for, one step along.
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft({ itemId: 'item-a', productId: 'box-a' }))!;
    state().updateEntry(entry.id, { itemId: 'item-b', productId: null });
    expect(state().entries[0].itemId).toBe('item-b');
    expect(state().entries[0].productId).toBeNull();
    expect(state().entries[0].nutrition).toEqual(entry.nutrition);
    expect(state().entries[0].label).toBe(entry.label);
    expect(state().entries[0].grams).toBe(entry.grams);
  });

  it('lets the link be dropped entirely', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft({ itemId: 'item-a' }))!;
    state().updateEntry(entry.id, { itemId: null, productId: null });
    expect(state().entries[0].itemId).toBeNull();
  });
});

/**
 * Correcting an entry (#2514).
 *
 * The rule being pinned is the one `updateEntry`'s doc has always stated and
 * nothing exercised: a correction reaching the figures retracts what Health was
 * told and writes the corrected version, rather than patching the row and
 * leaving a medical record stating the meal as first typed.
 */
describe('reviseEntry', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    (retractFoodEntryFromHealth as jest.Mock).mockResolvedValue(true);
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'unavailable', sampleIds: [] });
  });

  /**
   * Puts an entry where `reviseEntry`'s own read will find it.
   *
   * Built rather than logged through `addEntry`, whose own fire-and-forget
   * Health write would land mid-test and stamp sample ids nobody asked about.
   */
  function stored(overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
    const entry: FoodLogEntry = {
      id: 'e1',
      dayKey: '2026-04-02',
      atISO: '2026-04-02T09:00:00.000Z',
      slot: 'breakfast',
      label: 'Porridge',
      recipeId: null,
      itemId: 'item-a',
      productId: null,
      mealPlanEntryId: null,
      quantity: '1 bowl',
      grams: 250,
      nutrition: panel(),
      healthSampleIds: [],
      sortOrder: 0,
      createdAt: '2026-04-02T09:00:00.000Z',
      ...overrides,
    };
    mockRows.push(entry);
    useFoodLogStore.setState({ entries: [entry], rangeStart: '2026-04-02', rangeEnd: '2026-04-02' });
    return entry;
  }

  it('resyncs the meal strip and the meal tasks when only the meal changed, though Health is untouched', () => {
    const entry = stored({ slot: 'breakfast' });
    state().reviseEntry(entry.id, { slot: 'dinner' });
    expect(mockSyncMealStripCoins).toHaveBeenCalledWith('2026-04-02', true);
    expect(mockSyncLoggedMealSlotTasks).toHaveBeenCalled();
    expect(logFoodEntryToHealth).not.toHaveBeenCalled();
  });

  it('writes the corrected helping to the row', () => {
    const entry = stored();
    state().reviseEntry(entry.id, {
      quantity: '2 bowls',
      grams: 500,
      nutrition: panel({ amounts: { calorieKcal: 400 } }),
    });
    expect(state().entries[0].quantity).toBe('2 bowls');
    expect(state().entries[0].grams).toBe(500);
    expect(state().entries[0].nutrition.amounts.calorieKcal).toBe(400);
    expect(dbUpdateFoodLogEntry).toHaveBeenCalled();
  });

  it('clears a kept panel when the correction re-measures against a row', () => {
    // Filed while it was being corrected: from here on it is measured against
    // the catalog row, and the kept panel would describe how it used to be.
    const entry = stored({ itemId: null, sourcePanel: panel({ basis: 'per100g', source: 'fdc' }) });
    state().reviseEntry(entry.id, { itemId: 'item-chicken', sourcePanel: null });
    expect(state().entries[0].sourcePanel).toBeNull();
    expect(state().entries[0].itemId).toBe('item-chicken');
  });

  it('keeps a kept panel through a correction that does not mention it', () => {
    const kept = panel({ basis: 'per100g', source: 'fdc' });
    const entry = stored({ itemId: null, sourcePanel: kept });
    state().reviseEntry(entry.id, { label: 'Chicken breast' });
    expect(state().entries[0].sourcePanel).toEqual(kept);
  });

  it('leaves the instant and its day key alone, same as updateEntry', () => {
    const entry = stored();
    state().reviseEntry(entry.id, { nutrition: panel({ amounts: { calorieKcal: 400 } }) });
    expect(state().entries[0].dayKey).toBe(entry.dayKey);
    expect(state().entries[0].atISO).toBe(entry.atISO);
  });

  it('shrugs at an id that is not stored', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(null);
    state().reviseEntry('nope', { quantity: '2 bowls' });
    expect(dbUpdateFoodLogEntry).not.toHaveBeenCalled();
  });

  it('retracts the old samples and writes the corrected figures, in that order', async () => {
    const entry = stored({ healthSampleIds: ['sample-a'] });
    const order: string[] = [];
    // Resolved on a timer, and recorded when it resolves rather than when it is
    // called, so a version that fired both at once would record them the other
    // way round and fail here.
    (retractFoodEntryFromHealth as jest.Mock).mockImplementation(
      () => new Promise(resolve => setTimeout(() => { order.push('retract'); resolve(true); }, 0)),
    );
    (logFoodEntryToHealth as jest.Mock).mockImplementation(async () => {
      order.push('write');
      return { outcome: 'written', sampleIds: ['sample-b'] };
    });

    state().reviseEntry(entry.id, { nutrition: panel({ amounts: { calorieKcal: 400 } }) });
    await flush();

    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
    expect(order).toEqual(['retract', 'write']);
    expect(state().entries[0].healthSampleIds).toEqual(['sample-b']);
  });

  it('takes a late add write back out when the entry was corrected before it landed', async () => {
    // The add's own write is still in flight when the correction arrives, so
    // the row holds no sample ids yet and the revise has nothing to retract.
    // Stamping the add's snapshot when it lands used to write the old figures
    // back over the correction and keep the old sample in Health.
    let landAdd: (r: { outcome: 'written'; sampleIds: string[] }) => void = () => {};
    (logFoodEntryToHealth as jest.Mock)
      .mockImplementationOnce(() => new Promise(resolve => { landAdd = resolve; }))
      .mockResolvedValueOnce({ outcome: 'written', sampleIds: ['sample-b'] });
    state().loadRange('2026-04-02', '2026-04-02');
    const added = state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }))!;

    state().reviseEntry(added.id, { nutrition: panel({ amounts: { calorieKcal: 400 } }) });
    await flush();
    landAdd({ outcome: 'written', sampleIds: ['sample-a'] });
    await flush();

    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
    const row = state().entries.find(e => e.id === added.id)!;
    expect(row.nutrition.amounts.calorieKcal).toBe(400);
    expect(row.healthSampleIds).toEqual(['sample-b']);
  });

  it('takes a late add write back out when the entry was deleted before it landed', async () => {
    let landAdd: (r: { outcome: 'written'; sampleIds: string[] }) => void = () => {};
    (logFoodEntryToHealth as jest.Mock)
      .mockImplementationOnce(() => new Promise(resolve => { landAdd = resolve; }));
    (dbDeleteFoodLogEntry as jest.Mock).mockImplementation((id: string) => {
      const i = mockRows.findIndex(r => r.id === id);
      if (i >= 0) mockRows.splice(i, 1);
    });
    state().loadRange('2026-04-02', '2026-04-02');
    const added = state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }))!;

    state().removeEntry(added.id);
    landAdd({ outcome: 'written', sampleIds: ['sample-a'] });
    await flush();

    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
    expect(dbUpdateFoodLogEntry).not.toHaveBeenCalled();
  });

  it('writes the corrected figures even when the retract fails', async () => {
    // Health's own record is something the person can delete there. Skipping
    // the write would instead leave Health holding only what was just corrected.
    const entry = stored({ healthSampleIds: ['sample-a'] });
    (retractFoodEntryFromHealth as jest.Mock).mockResolvedValue(false);
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['sample-b'] });

    state().reviseEntry(entry.id, { nutrition: panel({ amounts: { calorieKcal: 400 } }) });
    await flush();

    expect(logFoodEntryToHealth).toHaveBeenCalled();
  });

  it('clears the stale sample ids as the row is written, not after the retract returns', () => {
    // Nothing should ever be left pointing at samples already on their way out.
    const entry = stored({ healthSampleIds: ['sample-a'] });
    state().reviseEntry(entry.id, { nutrition: panel({ amounts: { calorieKcal: 400 } }) });
    expect(state().entries[0].healthSampleIds).toEqual([]);
  });

  it('rewrites Health when only the label changed, since that is what a sample is named', async () => {
    const entry = stored({ healthSampleIds: ['sample-a'] });
    state().reviseEntry(entry.id, { label: 'Oatmeal' });
    await flush();
    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
  });

  it('writes a share of an estimate to Health in place of the whole, keeping the whole on the row', async () => {
    const whole = panel({ amounts: { calorieKcal: 1250 }, source: 'estimated', servingGrams: null, servingText: '1 burger' });
    const entry = stored({ itemId: null, quantity: '1 burger', grams: null, nutrition: whole, healthSampleIds: ['sample-a'] });
    const patch = estimateAmountPatch(entry, 1 / 2)!;
    state().reviseEntry(entry.id, patch);
    await flush();
    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
    const written = (logFoodEntryToHealth as jest.Mock).mock.calls.at(-1)![0] as FoodLogEntry;
    expect(written.nutrition.amounts.calorieKcal).toBe(625);
    expect(state().entries[0].sourcePanel?.amounts.calorieKcal).toBe(1250);
    // "1 burger" counts the meal, so half of it is said in its own count.
    expect(state().entries[0].quantity).toBe('1/2 burger');
  });

  it('writes more of an estimate to Health, and the original back when the count is restored', async () => {
    // "I actually ate 3 slices" of a 2-slice estimate, and then back to 2.
    // Each change retracts what Health holds and writes the new figures, the
    // same retract-then-rewrite a re-measured correction gets.
    const whole = panel({ amounts: { calorieKcal: 600, proteinG: 26 }, source: 'estimated', servingGrams: null, servingText: '2 slices' });
    const entry = stored({ itemId: null, quantity: '2 slices', grams: null, nutrition: whole, healthSampleIds: ['sample-a'] });
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['sample-b'] });

    state().reviseEntry(entry.id, estimateAmountPatch(entry, 3 / 2)!);
    await flush();
    expect(retractFoodEntryFromHealth).toHaveBeenLastCalledWith(['sample-a']);
    const up = (logFoodEntryToHealth as jest.Mock).mock.calls.at(-1)![0] as FoodLogEntry;
    expect(up.nutrition.amounts).toEqual({ calorieKcal: 900, proteinG: 39 });
    expect(up.nutrition.source).toBe('estimated');
    expect(up.quantity).toBe('3 slices');
    expect(state().entries[0].healthSampleIds).toEqual(['sample-b']);

    const changed = state().entries[0];
    state().reviseEntry(changed.id, estimateAmountPatch(changed, 1)!);
    await flush();
    expect(retractFoodEntryFromHealth).toHaveBeenLastCalledWith(['sample-b']);
    const back = (logFoodEntryToHealth as jest.Mock).mock.calls.at(-1)![0] as FoodLogEntry;
    expect(back.nutrition.amounts).toEqual({ calorieKcal: 600, proteinG: 26 });
    expect(back.quantity).toBe('2 slices');
  });

  it('leaves Health alone when the correction changed nothing it holds', async () => {
    // Moving the meal or re-filing the item changed no figure Health ever saw,
    // and rewriting anyway would churn a medical record for free.
    const entry = stored({ healthSampleIds: ['sample-a'] });
    state().reviseEntry(entry.id, { slot: 'lunch', itemId: 'item-b' });
    await flush();

    expect(retractFoodEntryFromHealth).not.toHaveBeenCalled();
    expect(logFoodEntryToHealth).not.toHaveBeenCalled();
    expect(state().entries[0].slot).toBe('lunch');
    expect(state().entries[0].healthSampleIds).toEqual(['sample-a']);
  });

  it('raises the refusal notice the same way a fresh log does', async () => {
    mockSettingsState.healthFoodWriteRefusalSeen = false;
    useFoodLogStore.setState({ pendingHealthWriteRefusal: false });
    const entry = stored();
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'refused', sampleIds: [] });

    state().reviseEntry(entry.id, { nutrition: panel({ amounts: { calorieKcal: 400 } }) });
    await flush();

    expect(state().pendingHealthWriteRefusal).toBe(true);
  });
});

describe('removeEntry', () => {
  it('forgets it, and takes it out of the history count', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft())!;
    state().removeEntry(entry.id);
    expect(dbDeleteFoodLogEntry).toHaveBeenCalledWith(entry.id);
    expect(state().entries).toHaveLength(0);
    expect(state().totalCount).toBe(0);
  });

  it('drops the check-in about the meal it forgets', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue({ id: 'e1', label: 'Toast', dayKey: '2026-04-02', healthSampleIds: [], nutrition: panel() });
    state().removeEntry('e1');
    expect(cancelCheckInFor).toHaveBeenCalledWith('food', 'e1');
  });

  it('cannot drive the count below zero', () => {
    // A delete of a row outside the loaded window would otherwise make the
    // screen vanish while it still held entries.
    state().removeEntry('nope');
    expect(state().totalCount).toBe(0);
  });
});

describe('addEntry sortOrder', () => {
  it('starts the day at 0', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const entry = state().addEntry(draft())!;
    expect(entry.sortOrder).toBe(0);
  });

  it('appends to the bottom of the day rather than restarting at 0', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    state().addEntry(draft({ label: 'First' }));
    const second = state().addEntry(draft({ label: 'Second' }))!;
    expect(second.sortOrder).toBe(1);
  });

  it('does not let a different day\'s rows push this one down the order', () => {
    state().loadRange('2026-04-01', '2026-04-02');
    state().addEntry(draft({ label: 'Yesterday', at: new Date(2026, 3, 1, 9, 0) }));
    const today = state().addEntry(draft({ label: 'Today' }))!;
    expect(today.sortOrder).toBe(0);
  });

  // The day's rows are read from SQLite rather than from `entries`, which
  // holds only the loaded window. Counted from the window, a meal logged from
  // LogMealPrompt while the day view sat on another day found no siblings,
  // took 0, and tied with the day's first row instead of appending to it.
  it('appends even when the day it lands on is outside the loaded window', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    state().addEntry(draft({ label: 'Breakfast' }));
    state().addEntry(draft({ label: 'Lunch' }));
    state().loadRange('2026-03-01', '2026-03-01');
    const dinner = state().addEntry(draft({ label: 'Dinner' }))!;
    expect(dinner.dayKey).toBe('2026-04-02');
    expect(dinner.sortOrder).toBe(2);
  });
});

describe('removeEntries', () => {
  it('forgets every id at once, and drops the count by that many', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A' }))!;
    const b = state().addEntry(draft({ label: 'B' }))!;
    state().addEntry(draft({ label: 'C' }));
    state().removeEntries([a.id, b.id]);
    expect(dbBulkDeleteFoodLogEntries).toHaveBeenCalledWith([a.id, b.id]);
    expect(state().entries.map(e => e.label)).toEqual(['C']);
    expect(state().totalCount).toBe(1);
  });

  it('resyncs the meal strip for each day it forgot food on, so a paid meal is not left paid', () => {
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => ({
      id, label: id, dayKey: id === 'a' ? '2026-04-02' : '2026-04-01', healthSampleIds: [], nutrition: panel(),
    }));
    state().removeEntries(['a', 'b']);
    expect(mockSyncMealStripCoins).toHaveBeenCalledWith('2026-04-02', true);
    expect(mockSyncMealStripCoins).toHaveBeenCalledWith('2026-04-01', true);
  });

  it('drops the check-in about each meal it forgets', () => {
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) => ({ id, label: id, dayKey: '2026-04-02', healthSampleIds: [], nutrition: panel() }));
    state().removeEntries(['a', 'b']);
    expect(cancelCheckInFor).toHaveBeenCalledWith('food', 'a');
    expect(cancelCheckInFor).toHaveBeenCalledWith('food', 'b');
  });

  it('is a no-op on an empty selection', () => {
    state().removeEntries([]);
    expect(dbBulkDeleteFoodLogEntries).not.toHaveBeenCalled();
  });

  it('retracts every removed entry\'s Health samples, same rule removeEntry keeps', () => {
    (dbGetFoodLogEntry as jest.Mock).mockImplementation((id: string) =>
      id === 'a' ? { healthSampleIds: ['sample-a'] } : { healthSampleIds: [] }
    );
    state().loadRange('2026-04-02', '2026-04-02');
    state().removeEntries(['a', 'b']);
    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
  });

  it('never calls Health when nothing removed wrote a sample', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue({ healthSampleIds: [] });
    state().removeEntries(['a']);
    expect(retractFoodEntryFromHealth).not.toHaveBeenCalled();
  });
});

describe('removeEntriesForTask', () => {
  it('forgets every entry a task wrote, on any day, and leaves the rest', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const logged = state().addEntry(draft({ label: 'Metamucil', taskId: 'task-1' }), { undoable: false })!;
    const byHand = state().addEntry(draft({ label: 'Toast' }))!;

    state().removeEntriesForTask('task-1');

    expect(dbDeleteFoodLogEntry).toHaveBeenCalledWith(logged.id);
    expect(dbDeleteFoodLogEntry).not.toHaveBeenCalledWith(byHand.id);
    expect(state().entries.map(e => e.label)).toEqual(['Toast']);
  });

  it('stamps the task on the entry it writes', () => {
    const entry = state().addEntry(draft({ label: 'Metamucil', taskId: 'task-1' }))!;
    expect(entry.taskId).toBe('task-1');
    expect(state().addEntry(draft({ label: 'Toast' }))!.taskId).toBeUndefined();
  });
});

describe('moveEntries', () => {
  it('re-slots every selected entry, leaving the rest alone', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A', slot: 'breakfast' }))!;
    const b = state().addEntry(draft({ label: 'B', slot: 'breakfast' }))!;
    state().moveEntries([a.id], 'lunch');
    expect(dbBulkSetFoodLogSlot).toHaveBeenCalledWith([a.id], 'lunch');
    expect(state().entries.find(e => e.id === a.id)?.slot).toBe('lunch');
    expect(state().entries.find(e => e.id === b.id)?.slot).toBe('breakfast');
  });

  it('resyncs the meal strip and meal tasks when food changes meal, and not when it stays put', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A', slot: 'breakfast' }))!;
    mockSyncMealStripCoins.mockClear();
    mockSyncLoggedMealSlotTasks.mockClear();
    state().moveEntries([a.id], 'breakfast');
    expect(mockSyncMealStripCoins).not.toHaveBeenCalled();
    state().moveEntries([a.id], 'lunch');
    expect(mockSyncMealStripCoins).toHaveBeenCalledWith(a.dayKey, true);
    expect(mockSyncLoggedMealSlotTasks).toHaveBeenCalled();
  });
});

describe('moveEntries and saved meals', () => {
  const meal = { savedMealId: 'm1', savedMealName: 'Shake' };

  it('keeps the saved meal when every food in the tray moves together', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A', slot: 'dinner', ...meal }))!;
    const b = state().addEntry(draft({ label: 'B', slot: 'dinner', ...meal }))!;
    state().moveEntries([a.id, b.id], 'lunch');
    expect(dbBulkSetFoodLogSlot).toHaveBeenCalledWith([a.id, b.id], 'lunch', true);
    const moved = state().entries.filter(e => e.slot === 'lunch');
    expect(moved.map(e => e.savedMealId)).toEqual(['m1', 'm1']);
  });

  it('still drops one food that leaves the others behind', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A', slot: 'dinner', ...meal }))!;
    const b = state().addEntry(draft({ label: 'B', slot: 'dinner', ...meal }))!;
    state().moveEntries([a.id], 'lunch');
    expect(state().entries.find(e => e.id === a.id)?.savedMealId).toBeNull();
    expect(state().entries.find(e => e.id === b.id)?.savedMealId).toBe('m1');
  });
});

describe('reorderEntries', () => {
  it('persists a drop\'s new slot and rank together', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A', slot: 'breakfast' }))!;
    const b = state().addEntry(draft({ label: 'B', slot: 'lunch' }))!;
    const updates = [
      { id: b.id, slot: 'lunch' as const, sortOrder: 1 },
      { id: a.id, slot: 'lunch' as const, sortOrder: 2 },
    ];
    state().reorderEntries(updates);
    expect(dbBulkUpdateFoodLogPlacement).toHaveBeenCalledWith(updates);
    expect(state().entries.find(e => e.id === a.id)).toMatchObject({ slot: 'lunch', sortOrder: 2 });
    expect(state().entries.find(e => e.id === b.id)).toMatchObject({ slot: 'lunch', sortOrder: 1 });
  });

  it('resyncs the meal strip only when a drop moves food into another meal', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ label: 'A', slot: 'breakfast' }))!;
    const b = state().addEntry(draft({ label: 'B', slot: 'breakfast' }))!;
    mockSyncMealStripCoins.mockClear();
    state().reorderEntries([{ id: b.id, slot: 'breakfast', sortOrder: 1 }, { id: a.id, slot: 'breakfast', sortOrder: 2 }]);
    expect(mockSyncMealStripCoins).not.toHaveBeenCalled();
    state().reorderEntries([{ id: a.id, slot: 'dinner', sortOrder: 1 }]);
    expect(mockSyncMealStripCoins).toHaveBeenCalledWith(a.dayKey, true);
  });
});

/**
 * Re-dating an entry (#2532). `moveEntry` is a delete-and-reinsert, per
 * `foodLogEntryEdit`'s own doc comment: the instant and its day key were
 * stamped together and re-dating means a new entry, not a patch.
 */
describe('moveEntry', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'unavailable', sampleIds: [] });
    (retractFoodEntryFromHealth as jest.Mock).mockResolvedValue(true);
  });

  it('moves the entry to the new day under a fresh id, keeping its figures and meal-plan link', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const original = state().addEntry(draft({
      label: 'Porridge', at: new Date(2026, 3, 2, 9, 0), mealPlanEntryId: 'plan-1',
    }))!;
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(original);

    const moved = state().moveEntry(original.id, new Date(2026, 3, 1, 9, 0))!;

    expect(dbDeleteFoodLogEntry).toHaveBeenCalledWith(original.id);
    expect(moved.id).not.toBe(original.id);
    expect(moved.dayKey).toBe('2026-04-01');
    expect(moved.label).toBe('Porridge');
    expect(moved.mealPlanEntryId).toBe('plan-1');
    expect(state().entries.find(e => e.id === original.id)).toBeUndefined();
    expect(state().entries.find(e => e.id === moved.id)).toBeDefined();
  });

  it('carries a kept panel to the new day, since it is the same food', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const kept = panel({ basis: 'per100g', source: 'fdc' });
    const original = state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0), sourcePanel: kept }))!;
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(original);
    expect(state().moveEntry(original.id, new Date(2026, 3, 1, 9, 0))!.sourcePanel).toEqual(kept);
  });

  it('retracts the old Health sample and writes a fresh one at the new instant', async () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const original = state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }))!;
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue({ ...original, healthSampleIds: ['sample-a'] });
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['sample-b'] });

    state().moveEntry(original.id, new Date(2026, 3, 1, 9, 0));
    await flush();

    expect(retractFoodEntryFromHealth).toHaveBeenCalledWith(['sample-a']);
    expect(logFoodEntryToHealth).toHaveBeenCalled();
  });

  it('shrugs at an id that is not stored', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(null);
    const result = state().moveEntry('nope', new Date(2026, 3, 1));
    expect(result).toBeNull();
    expect(dbDeleteFoodLogEntry).not.toHaveBeenCalled();
  });
});

/**
 * Duplicating a previous meal onto another day (#2532). Unlike `moveEntry`,
 * the source entry is left untouched and the copy drops `mealPlanEntryId` —
 * it did not fulfil whatever meal the original was planned against.
 */
describe('duplicateEntry', () => {
  it('copies the entry onto the new day, leaving the original alone', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const original = state().addEntry(draft({
      label: 'Porridge', at: new Date(2026, 3, 2, 9, 0), mealPlanEntryId: 'plan-1',
    }))!;
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(original);

    const copy = state().duplicateEntry(original.id, new Date(2026, 3, 3, 9, 0))!;

    expect(copy.id).not.toBe(original.id);
    expect(copy.dayKey).toBe('2026-04-03');
    expect(copy.label).toBe('Porridge');
    expect(copy.mealPlanEntryId).toBeNull();
    expect(dbDeleteFoodLogEntry).not.toHaveBeenCalled();
    expect(state().entries.find(e => e.id === original.id)).toBeDefined();
    expect(state().entries.find(e => e.id === copy.id)).toBeDefined();
  });

  it('copies a kept panel too, so the copy can be corrected like the original', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const kept = panel({ basis: 'per100g', source: 'fdc' });
    const original = state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0), sourcePanel: kept }))!;
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(original);
    expect(state().duplicateEntry(original.id, new Date(2026, 3, 3, 9, 0))!.sourcePanel).toEqual(kept);
  });

  it('holds the copy from Health like any other new log, while writing to it is on', () => {
    state().loadRange('2026-04-01', '2026-04-03');
    const original = state().addEntry(draft({ at: new Date(2026, 3, 2, 9, 0) }))!;
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(original);
    expect(state().duplicateEntry(original.id, new Date(2026, 3, 3, 9, 0))!.healthHeldUntil).toBeUndefined();
    const before = mockSettingsState.healthWriteEnabled;
    mockSettingsState.healthWriteEnabled = true;
    const copy = state().duplicateEntry(original.id, new Date(2026, 3, 3, 9, 0))!;
    mockSettingsState.healthWriteEnabled = before;
    expect(copy.healthHeldUntil).toEqual(expect.any(String));
  });

  it('shrugs at an id that is not stored', () => {
    (dbGetFoodLogEntry as jest.Mock).mockReturnValue(null);
    const result = state().duplicateEntry('nope', new Date(2026, 3, 1));
    expect(result).toBeNull();
  });
});

describe('a slot change leaves the saved meal', () => {
  const meal = { savedMealId: 'm1', savedMealName: 'Usual lunch' };
  const link = (id: string) => {
    const e = state().entries.find(x => x.id === id)!;
    return [e.savedMealId ?? null, e.savedMealName ?? null];
  };

  it('moveEntries clears the link on an entry that changes meal, and undo puts it back', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ slot: 'lunch', ...meal }))!;
    expect(link(a.id)).toEqual(['m1', 'Usual lunch']);

    state().moveEntries([a.id], 'dinner');
    expect(link(a.id)).toEqual([null, null]);

    state().undoLastAction();
    expect(state().entries.find(e => e.id === a.id)?.slot).toBe('lunch');
    expect(link(a.id)).toEqual(['m1', 'Usual lunch']);
  });

  it('moveEntries to the slot it is already in keeps the link', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ slot: 'lunch', ...meal }))!;
    state().moveEntries([a.id], 'lunch');
    expect(link(a.id)).toEqual(['m1', 'Usual lunch']);
  });

  it('reorderEntries clears it only for a row dragged into another meal, and undo restores it', () => {
    state().loadRange('2026-04-02', '2026-04-02');
    const a = state().addEntry(draft({ slot: 'lunch', ...meal }))!;
    const b = state().addEntry(draft({ slot: 'lunch', ...meal }))!;
    state().reorderEntries([
      { id: a.id, slot: 'lunch', sortOrder: 5 },
      { id: b.id, slot: 'dinner', sortOrder: 6 },
    ]);
    expect(link(a.id)).toEqual(['m1', 'Usual lunch']);
    expect(link(b.id)).toEqual([null, null]);

    state().undoLastAction();
    expect(link(b.id)).toEqual(['m1', 'Usual lunch']);
  });
});

/**
 * An entry logged before it was eaten (`FoodLogEntry.healthHeldUntil`): the
 * hold itself is `logFoodEntryToHealth`'s (tested in `healthFoodSync.test.ts`);
 * this is the store's confirm and release.
 */
describe('held entries', () => {
  const held = (id: string, until: string): FoodLogEntry => {
    const entry = {
      id, dayKey: '2026-04-02', atISO: '2026-04-02T09:00:00.000Z', slot: 'dinner', label: 'Burger',
      recipeId: null, itemId: null, productId: null, mealPlanEntryId: null, quantity: '1', grams: null,
      nutrition: panel(), healthSampleIds: [], healthHeldUntil: until, sortOrder: 0,
      createdAt: '2026-04-02T09:00:00.000Z',
    } as FoodLogEntry;
    mockRows.push(entry);
    return entry;
  };
  const row = (id: string) => mockGetRow(id) as unknown as FoodLogEntry;

  beforeEach(() => {
    (pendingWriteAction as jest.Mock).mockReturnValue('write');
    (dbGetPendingHealthFoodEntries as jest.Mock).mockReturnValue([]);
    (dbGetHeldFoodEntries as jest.Mock).mockReturnValue([]);
  });

  it('confirming takes the hold off and writes the entry to Health', async () => {
    held('h1', '2099-01-01T00:00:00.000Z');
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['s1'] });

    state().confirmHeldEntry('h1');
    await Promise.resolve();
    await Promise.resolve();

    expect(logFoodEntryToHealth).toHaveBeenCalledTimes(1);
    expect((logFoodEntryToHealth as jest.Mock).mock.calls[0][0].healthHeldUntil).toBeNull();
    expect(row('h1').healthHeldUntil).toBeNull();
    expect(row('h1').healthSampleIds).toEqual(['s1']);
  });

  it('confirming an entry that is not held writes nothing', () => {
    const e = held('h2', '2099-01-01T00:00:00.000Z');
    mockRows[mockRows.findIndex(r => r.id === 'h2')] = { ...e, healthHeldUntil: null } as FoodLogEntry;

    state().confirmHeldEntry('h2');

    expect(logFoodEntryToHealth).not.toHaveBeenCalled();
  });

  it('releases a hold whose wait is over and writes it in the same pass', async () => {
    const e = held('due', '2000-01-01T00:00:00.000Z');
    (dbGetHeldFoodEntries as jest.Mock).mockReturnValue([e]);
    (dbGetPendingHealthFoodEntries as jest.Mock).mockImplementation(() =>
      mockRows.filter(r => (r as FoodLogEntry).healthWritePending));
    (logFoodEntryToHealth as jest.Mock).mockResolvedValue({ outcome: 'written', sampleIds: ['s2'] });

    await state().writePendingHealthEntries();

    expect(logFoodEntryToHealth).toHaveBeenCalledTimes(1);
    expect(row('due').healthHeldUntil).toBeNull();
    expect(row('due').healthSampleIds).toEqual(['s2']);
  });

  it('leaves a hold whose wait is not over alone', async () => {
    const e = held('wait', '2099-01-01T00:00:00.000Z');
    (dbGetHeldFoodEntries as jest.Mock).mockReturnValue([e]);

    await state().writePendingHealthEntries();

    expect(logFoodEntryToHealth).not.toHaveBeenCalled();
    expect(row('wait').healthHeldUntil).toBe('2099-01-01T00:00:00.000Z');
  });
});
