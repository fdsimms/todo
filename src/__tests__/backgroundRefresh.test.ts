import { setDemoModeActive } from '../utils/demoState';

// expo-task-manager and expo-background-task are both native modules, and the
// module under test calls defineTask at import time. Mocked to plain jest.fn()s
// so importing it registers nothing and the run itself can be driven directly.
// The spy is created *inside* the factory rather than closed over: the module
// under test calls defineTask at import time, and an import is hoisted above
// any `const` in this file, so a closed-over one would still be in its temporal
// dead zone when it was reached.
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn().mockResolvedValue(false),
}));
jest.mock('expo-background-task', () => ({
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
  unregisterTaskAsync: jest.fn().mockResolvedValue(undefined),
  BackgroundTaskResult: { Success: 1, Failed: 2 },
}));

// AppState is read when the watch handler runs, so it's a getter over a
// variable each test sets.
let mockAppState = 'active';
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: {
    get currentState() {
      return mockAppState;
    },
  },
}));

// The watch handler is registered with the bridge when the module loads; the
// listener is caught here so a test can fire it the way the native event would.
// Kept inside the factory, like defineTask's spy above, because the import runs
// before any `const` in this file exists.
jest.mock('../utils/widgetBridge', () => {
  const watchListeners: (() => void)[] = [];
  const siri = { listeners: [] as (() => void)[], waiting: '[]', replies: [] as [string, string][] };
  return {
    watchListeners,
    siri,
    widgetBridge: () => ({
      addWatchQueuedWorkListener: (listener: () => void) => {
        watchListeners.push(listener);
        return { remove: () => {} };
      },
      addSiriRequestListener: (listener: () => void) => {
        siri.listeners.push(listener);
        return { remove: () => {} };
      },
      takeSiriRequests: () => {
        const json = siri.waiting;
        siri.waiting = '[]';
        return Promise.resolve(json);
      },
      replyToSiri: (id: string, json: string) => {
        siri.replies.push([id, json]);
        return Promise.resolve(true);
      },
    }),
  };
});
// What each request does is siriRun.test.ts's; here it's when it runs.
jest.mock('../utils/siriRun', () => ({
  answerSiri: async (request: { kind: string }) => {
    mockCalls.push(`answerSiri:${request.kind}`);
    return { say: 'Done.' };
  },
}));

// Every pass is a store action, and what this file is testing is *which* of
// them the background run calls and in what order — not what any of them does,
// which is each pass's own test file's job.
const mockCalls: string[] = [];
const mockRecord = (name: string) => () => { mockCalls.push(name); };

let mockInitializedWith: unknown = null;
const mockTaskState = {
  initialize: (opts?: unknown) => {
    mockCalls.push('initialize');
    mockInitializedWith = opts ?? null;
  },
  sweepExpiredTasks: mockRecord('sweepExpiredTasks'),
  reanchorWallClockReminders: mockRecord('reanchorWallClockReminders'),
  checkVacationExpiry: mockRecord('checkVacationExpiry'),
  forgivePausedProjectStreaks: mockRecord('forgivePausedProjectStreaks'),
  checkAwayVacation: mockRecord('checkAwayVacation'),
  checkScheduledVacation: mockRecord('checkScheduledVacation'),
  rolloverQuotas: mockRecord('rolloverQuotas'),
  recloseQuotas: mockRecord('recloseQuotas'),
  sweepOvershootQuotas: mockRecord('sweepOvershootQuotas'),
  syncWaterQuotaTasks: mockRecord('syncWaterQuotaTasks'),
  syncSnackNudgeTasks: mockRecord('syncSnackNudgeTasks'),
  syncLimitWarningTasks: mockRecord('syncLimitWarningTasks'),
  syncGoalTargetTasks: mockRecord('syncGoalTargetTasks'),
  checkBookEventTasks: mockRecord('checkBookEventTasks'),
  dripStalledProjects: mockRecord('dripStalledProjects'),
  checkMealPlanNudge: mockRecord('checkMealPlanNudge'),
  checkProjectReviewTasks: mockRecord('checkProjectReviewTasks'),
  checkMealSlotTasks: mockRecord('checkMealSlotTasks'),
  checkPantryReviewTasks: mockRecord('checkPantryReviewTasks'),
  checkBackfillTasks: mockRecord('checkBackfillTasks'),
  checkPantryCheckTasks: mockRecord('checkPantryCheckTasks'),
  checkProduceFloorTasks: mockRecord('checkProduceFloorTasks'),
  checkMealShortfallTasks: mockRecord('checkMealShortfallTasks'),
  checkMealThawTasks: mockRecord('checkMealThawTasks'),
  checkMealLogNudgeTasks: mockRecord('checkMealLogNudgeTasks'),
  checkCalendarReviewTasks: mockRecord('checkCalendarReviewTasks'),
  checkEventDetailsTasks: mockRecord('checkEventDetailsTasks'),
  checkWeatherTasks: mockRecord('checkWeatherTasks'),
  applyWeatherWaits: mockRecord('applyWeatherWaits'),
  checkEventTasks: mockRecord('checkEventTasks'),
  checkTravelTasks: mockRecord('checkTravelTasks'),
  checkWakeUpTasks: mockRecord('checkWakeUpTasks'),
  checkScreenTimeTasks: mockRecord('checkScreenTimeTasks'),
  checkBlockOfferTasks: mockRecord('checkBlockOfferTasks'),
  checkHealthTasks: mockRecord('checkHealthTasks'),
  checkMoodTasks: mockRecord('checkMoodTasks'),
  checkJournalTasks: mockRecord('checkJournalTasks'),
  checkWaniKaniTasks: mockRecord('checkWaniKaniTasks'),
  checkFrankiTasks: mockRecord('checkFrankiTasks'),
  checkRecordmendationsTasks: mockRecord('checkRecordmendationsTasks'),
  checkWeekendNudgeTasks: mockRecord('checkWeekendNudgeTasks'),
  // Sync-shaped like every other mock here even though the real pass is
  // async (`checkWeighInTasks(): Promise<void>`) — the caller wraps it as
  // `() => { void tasks().checkWeighInTasks(); }`, so what runs synchronously
  // during the pass is this call itself, and that's the only part this file
  // is testing.
  checkWeighInTasks: mockRecord('checkWeighInTasks'),
  checkBloodPressureTasks: mockRecord('checkBloodPressureTasks'),
  checkBirthdayTasks: mockRecord('checkBirthdayTasks'),
  checkPersonDateTasks: mockRecord('checkPersonDateTasks'),
  checkBirthdayGiftTasks: mockRecord('checkBirthdayGiftTasks'),
  checkSymptomTasks: mockRecord('checkSymptomTasks'),
  checkReachOutTasks: mockRecord('checkReachOutTasks'),
  checkWaitingFollowUpTasks: mockRecord('checkWaitingFollowUpTasks'),
  sweepExpiredCompletionTimers: mockRecord('sweepExpiredCompletionTimers'),
  sweepTaskPenalties: mockRecord('sweepTaskPenalties'),
  purgeOldCompletedTasks: mockRecord('purgeOldCompletedTasks'),
  reconcileSyncedEvents: (applied: unknown) => {
    mockCalls.push('reconcileSyncedTaskEvents');
    mockTaskReconciledWith = applied;
  },
  tasks: [] as unknown[],
};
let mockTaskReconciledWith: unknown = null;
const mockSettingsState: Record<string, unknown> = { initialized: true, initialize: mockRecord('initializeSettings') };
// Carries Franki's WaniKani report into the snapshot, as the real store's does.
const mockWaniKaniState: { snapshot: object | null; useFranki: () => void } = {
  snapshot: null,
  useFranki: mockRecord('wanikaniUseFranki'),
};
const mockFrankiState: { snapshot: object | null; refresh: () => Promise<void> } = {
  snapshot: null,
  refresh: () => {
    mockCalls.push('frankiRefresh');
    mockFrankiState.snapshot = {};
    return Promise.resolve();
  },
};
const mockRecordmendationsState: { snapshot: object | null; refresh: () => Promise<void> } = {
  snapshot: null,
  refresh: () => {
    mockCalls.push('recordmendationsRefresh');
    mockRecordmendationsState.snapshot = {};
    return Promise.resolve();
  },
};
// Whether this device last synced before today began (catchUpWaitsNow), which
// is when the executor syncs before the passes as well as after them.
let mockCatchUpWaits = false;
const mockSyncState = {
  initialize: mockRecord('initializeSync'),
  syncNow: async () => { mockCalls.push('syncNow'); return null; },
};

jest.mock('../db/database', () => ({ dbReclaimFreePages: jest.fn(), dbPruneRuleMarks: jest.fn(), dbPruneQuotaChanges: jest.fn(), dbPruneTallyChanges: jest.fn() }));
jest.mock('../utils/perfReport', () => ({ savePerfRun: jest.fn() }));
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => mockTaskState },
}));
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => mockSettingsState },
}));
jest.mock('../store/useWaniKaniStore', () => ({
  useWaniKaniStore: { getState: () => mockWaniKaniState },
}));
jest.mock('../store/useFrankiStore', () => ({
  useFrankiStore: { getState: () => mockFrankiState },
}));
jest.mock('../store/useRecordmendationsStore', () => ({
  useRecordmendationsStore: { getState: () => mockRecordmendationsState },
}));
jest.mock('../store/useTemplateStore', () => ({
  useTemplateStore: { getState: () => ({ checkScheduledTemplates: mockRecord('checkScheduledTemplates') }) },
}));
let mockReconciledWith: unknown = null;
jest.mock('../store/useMealPlanStore', () => ({
  useMealPlanStore: {
    getState: () => ({
      purgeOldEntries: mockRecord('purgeOldMealPlanEntries'),
      reconcileSyncedEvents: (applied: unknown) => {
        mockCalls.push('reconcileSyncedMealEvents');
        mockReconciledWith = applied;
      },
    }),
  },
}));
jest.mock('../store/useLeftoverStore', () => ({
  useLeftoverStore: {
    getState: () => ({
      purgeOldLeftovers: mockRecord('purgeOldLeftovers'),
    }),
  },
}));
jest.mock('../store/useGroceryStore', () => ({
  useGroceryStore: {
    getState: () => ({
      tripShopId: null, tripStartedAt: null, shops: [],
      checkAwayGroceryList: mockRecord('checkAwayGroceryList'),
      reconcileAllUseUpTasks: mockRecord('reconcileAllUseUpTasks'),
    }),
  },
}));
jest.mock('../store/useEventReminderStore', () => ({
  useEventReminderStore: { getState: () => ({ remindersByKey: {} }) },
}));
// Imported by maintenancePasses for the retention group, which this refresh
// deliberately never runs — mocked all the same, since the real store reaches
// the database and the import happens either way.
jest.mock('../store/useUnattendedStore', () => ({
  useUnattendedStore: {
    getState: () => ({ purgeOldEntries: mockRecord('purgeOldEntries') }),
  },
}));
// Captured rather than dropped: this module is where the reload is registered,
// and what it runs after a sync is part of what it owns. Held inside the mock
// because the registration runs at import, ahead of this file's own `let`s.
type SyncReload = (applied: unknown) => void;
jest.mock('../store/useSyncStore', () => {
  const registered: { reload: SyncReload | null } = { reload: null };
  return {
    useSyncStore: { getState: () => mockSyncState },
    registerSyncReload: (reload: SyncReload) => { registered.reload = reload; },
    syncBeforeCatchUp: async () => { if (mockCatchUpWaits) mockCalls.push('syncBeforeCatchUp'); },
    mockRegistered: registered,
  };
});
jest.mock('../utils/wakeUpAlarm', () => ({ syncWakeUpAlarm: () => false }));
jest.mock('../store/useAlarmStore', () => ({ useAlarmStore: { getState: () => ({ rerollSounds: () => { mockCalls.push('rerollSounds'); } }) } }));
jest.mock('../utils/okAgainNotification', () => ({ syncAllOkAgainNotifications: () => { mockCalls.push('syncAllOkAgain'); } }));
jest.mock('../utils/calendarRequestDrain', () => ({ drainCalendarRequests: () => Promise.resolve() }));
jest.mock('../utils/pendingHealthFoodWrites', () => ({ runPendingHealthFoodWrites: () => {} }));
jest.mock('../utils/pendingHealthWorkoutWrites', () => ({ runPendingHealthWorkoutWrites: () => {} }));
let mockAskedWatch: unknown[] = [];
jest.mock('../utils/healthWorkoutSync', () => ({
  ...jest.requireActual('../utils/healthWorkoutSync'),
  askWatchAboutSyncedDeletes: (removed: unknown[]) => { mockAskedWatch.push(...removed); },
}));
jest.mock('../utils/deviceTimeZone', () => ({ recordDeviceTimeZone: () => { mockCalls.push('recordDeviceTimeZone'); } }));
jest.mock('../utils/notifications', () => ({
  rescheduleAllReminders: () => { mockCalls.push('rescheduleAllReminders'); },
}));
jest.mock('../utils/widgetSync', () => ({
  writeWidgetSnapshotNow: () => { mockCalls.push('writeWidgetSnapshot'); },
  scheduleWidgetSnapshotWrite: () => { mockCalls.push('scheduleWidgetSnapshot'); },
  drainWatchQueues: (handOff: string) => {
    mockCalls.push(`drainWatchQueues:${handOff}`);
    return Promise.resolve();
  },
}));
jest.mock('../hooks/useWorkoutLiveActivitySync', () => ({
  syncWorkoutLiveActivityNow: () => { mockCalls.push('syncWorkoutLiveActivity'); },
}));
// The stores App.tsx loads as their own steps. Recorded by name, inside the
// arrows, because the factory runs at import, ahead of this file's `const`s.
jest.mock('../utils/standaloneStores', () => ({
  STANDALONE_STORE_LOADS: [
    ['load project locks', () => { mockCalls.push('loadProjectLocks'); }],
    ['load app groups and schedules', () => { mockCalls.push('loadAppGroups'); }],
  ],
}));
jest.mock('../utils/appShieldReconcile', () => ({
  reconcileAppShield: () => { mockCalls.push('reconcileAppShield'); return null; },
  gateTitlesNow: () => [],
}));

import * as TaskManager from 'expo-task-manager';
import { emptyApplyReport } from '../utils/syncMerge';
import { runBackgroundFranki, runBackgroundRecordmendations, runBackgroundRefresh, runBackgroundSync, runWatchWork, BACKGROUND_REFRESH_TASK } from '../utils/backgroundRefresh';
import { catchUpPasses, retentionPasses, expiryPasses } from '../utils/maintenancePasses';

beforeEach(() => {
  mockCalls.length = 0;
  mockAskedWatch = [];
  setDemoModeActive(false);
  mockSettingsState.initialized = true;
  mockSettingsState.wanikaniTasks = false;
  mockWaniKaniState.snapshot = null;
  mockSettingsState.frankiTasks = false;
  mockSettingsState.recordmendationsTasks = false;
  mockRecordmendationsState.snapshot = null;
  mockFrankiState.snapshot = null;
  mockAppState = 'active';
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setDemoModeActive(false);
  jest.restoreAllMocks();
});

describe('runBackgroundRefresh', () => {
  it('does nothing at all in demo mode', () => {
    setDemoModeActive(true);
    expect(runBackgroundRefresh()).toEqual({ ran: false, reason: 'demo' });
    // Not one pass, and — the half that would outlive the demo — no widget
    // write and no notification rebuild off the scratch database.
    expect(mockCalls).toEqual([]);
  });

  it('runs every catch-up pass, in the launch sequence order', () => {
    runBackgroundRefresh();
    const expected = catchUpPasses().map(([name]) => name);
    // Compared against the shared list rather than a copy of it: a generator
    // added to the launch sequence has to reach the background run too, and a
    // hand-written expectation here is exactly how that would stop being true.
    const passNames = [
      'recordDeviceTimeZone',
      'reanchorWallClockReminders',
      'checkVacationExpiry', 'forgivePausedProjectStreaks', 'checkAwayVacation', 'checkScheduledVacation', 'checkAwayGroceryList',
      'rolloverQuotas', 'sweepOvershootQuotas', 'syncWaterQuotaTasks',
      'syncSnackNudgeTasks', 'syncLimitWarningTasks', 'syncGoalTargetTasks',
      'checkBookEventTasks',
      'dripStalledProjects',
      'checkMealPlanNudge', 'checkProjectReviewTasks', 'checkMealSlotTasks',
      'checkPantryReviewTasks', 'checkBackfillTasks', 'checkPantryCheckTasks', 'checkProduceFloorTasks', 'checkMealShortfallTasks',
      'checkMealThawTasks', 'checkMealLogNudgeTasks',
      'checkCalendarReviewTasks', 'checkEventDetailsTasks', 'checkWeatherTasks', 'applyWeatherWaits', 'checkEventTasks',
      'checkTravelTasks', 'checkWakeUpTasks', 'rerollSounds', 'checkScreenTimeTasks', 'checkBlockOfferTasks', 'checkHealthTasks',
      'checkMoodTasks', 'checkJournalTasks', 'checkWaniKaniTasks', 'checkFrankiTasks', 'checkRecordmendationsTasks', 'checkWeekendNudgeTasks', 'checkWeighInTasks', 'checkBloodPressureTasks',
      'checkBirthdayTasks', 'checkPersonDateTasks', 'checkBirthdayGiftTasks', 'checkSymptomTasks', 'checkReachOutTasks',
      'checkWaitingFollowUpTasks',
      'reconcileAllUseUpTasks', 'checkScheduledTemplates',
      'sweepExpiredCompletionTimers',
      'sweepTaskPenalties',
    ];
    expect(expected).toHaveLength(passNames.length);
    expect(mockCalls.slice(0, passNames.length)).toEqual(passNames);
  });

  it('never deletes anything', () => {
    runBackgroundRefresh();
    // The expiry sweep, the four purges and the storage reclaim are launch-only on purpose: nobody
    // benefits from a row being deleted earlier, and a purge deliberately
    // bypasses the undo stack. See maintenancePasses.ts.
    expect([...expiryPasses(), ...retentionPasses()]).toHaveLength(13);
    expect(mockCalls).not.toContain('sweepExpiredTasks');
    expect(mockCalls).not.toContain('purgeOldCompletedTasks');
    expect(mockCalls).not.toContain('purgeOldMealPlanEntries');
    expect(mockCalls).not.toContain('purgeOldLeftovers');
    // The ledger's own bound included, even though this run is what writes
    // most of what it holds: the background pass may not delete, and trimming
    // the log is still deleting.
    expect(mockCalls).not.toContain('purgeOldEntries');
  });

  it('rebuilds the notification queue and the widget snapshot after the passes', () => {
    runBackgroundRefresh();
    // Order matters both ways round: the passes are what write the tasks, so a
    // rebuild before them would schedule the queue the app went to sleep with,
    // and a snapshot before them would describe the old list.
    expect(mockCalls.indexOf('rescheduleAllReminders')).toBeGreaterThan(mockCalls.indexOf('checkBirthdayTasks'));
    expect(mockCalls.indexOf('writeWidgetSnapshot')).toBeGreaterThan(mockCalls.indexOf('rescheduleAllReminders'));
  });

  it('reconciles the app shield after the passes, so a block charged while closed applies', () => {
    runBackgroundRefresh();
    // The sweep inside the passes is what charges a penalty, and the day roll
    // is what makes a gate task due. Until this ran here, both wrote a block
    // nothing applied: the reconciler was a React hook, so the shield waited
    // for a foreground the block existed to make less appealing.
    expect(mockCalls).toContain('reconcileAppShield');
    expect(mockCalls.indexOf('reconcileAppShield')).toBeGreaterThan(mockCalls.indexOf('sweepTaskPenalties'));
  });

  it('opens the database on a cold background launch, where nothing has', () => {
    mockSettingsState.initialized = false;
    runBackgroundRefresh();
    // iOS launches the app with no React tree, so AppGate's two init steps
    // never ran and the SQLite handle is closed.
    expect(mockCalls[0]).toBe('initialize');
    expect(mockCalls[1]).toBe('initializeSettings');
    // And the sync store, which is not part of the task store's fan-out — it is
    // its own step in App.tsx, which a cold background launch never reaches.
    // Unhydrated it reports sync as switched off and refuses every background
    // exchange while looking exactly like a device that never turned it on.
    expect(mockCalls[2]).toBe('initializeSync');
  });

  it('loads the stores App.tsx loads on its own before reconciling the shield', () => {
    mockSettingsState.initialized = false;
    runBackgroundRefresh();
    // Unloaded, the app groups store has no schedules, so the reconcile read
    // every schedule as closed: it lifted a block mid-window and disarmed the
    // schedules until the app was next opened.
    expect(mockCalls.slice(3, 5)).toEqual(['loadProjectLocks', 'loadAppGroups']);
    expect(mockCalls.indexOf('reconcileAppShield')).toBeGreaterThan(mockCalls.indexOf('loadAppGroups'));
  });

  it('does not re-initialize a process that is merely backgrounded', () => {
    mockSettingsState.initialized = true;
    runBackgroundRefresh();
    // initialize() reloads every store from disk, which would throw away
    // whatever the user was in the middle of when they switched away.
    expect(mockCalls).not.toContain('initialize');
    expect(mockCalls).not.toContain('initializeSettings');
    expect(mockCalls).not.toContain('initializeSync');
    expect(mockCalls).not.toContain('loadAppGroups');
  });

  it('leaves the sync itself out, because it is the one thing that awaits', () => {
    runBackgroundRefresh();
    // The local half stays synchronous: no await for iOS to expire the task
    // at, so it either completes or never starts. runBackgroundSync is where
    // the network call lives, and the executor runs it afterwards.
    expect(mockCalls).not.toContain('syncNow');
  });

  it('bails rather than running eighteen passes against a database that would not open', () => {
    mockSettingsState.initialized = false;
    const initialize = mockTaskState.initialize;
    mockTaskState.initialize = () => { throw new Error('locked'); };
    const outcome = runBackgroundRefresh();
    mockTaskState.initialize = initialize;
    // The one step the others depend on, so unlike the launch sequence's
    // independent steps this short-circuits: one useful failure, not nineteen
    // identical ones.
    expect(outcome).toEqual({ ran: true, failed: ['initialize stores'] });
    expect(mockCalls).not.toContain('checkBirthdayTasks');
    expect(mockCalls).not.toContain('writeWidgetSnapshot');
  });

  it('reports a failed pass by name without abandoning the ones after it', () => {
    mockTaskState.checkBirthdayTasks = () => { throw new Error('boom'); };
    const outcome = runBackgroundRefresh();
    mockTaskState.checkBirthdayTasks = mockRecord('checkBirthdayTasks');
    expect(outcome).toEqual({ ran: true, failed: ['check birthday tasks'] });
    // The steps after the throw still ran, which is the whole point of
    // runStartupSequence isolating them.
    expect(mockCalls).toContain('writeWidgetSnapshot');
  });
});

describe('runBackgroundSync', () => {
  it('hands off to the store, which owns every guard worth having', async () => {
    await runBackgroundSync();
    // syncNow refuses unless the user switched sync on, refuses a second run
    // while one is in flight, and records the outcome for the Settings status
    // line. None of that is worth a second copy here.
    expect(mockCalls).toEqual(['syncNow']);
  });

  it('refuses in demo mode', async () => {
    setDemoModeActive(true);
    expect(await runBackgroundSync()).toBeNull();
    // runSync would refuse a demo database itself (isSyncable), but the rule is
    // that anything reaching past SQLite carries its own gate rather than
    // trusting the layer under it to have one.
    expect(mockCalls).toEqual([]);
  });
});

describe('runBackgroundFranki', () => {
  it('reads the server, runs the check and rewrites the widget when a read lands', async () => {
    mockSettingsState.frankiTasks = true;
    await runBackgroundFranki();
    // WaniKani's counts come from this read, so they are carried across and checked with it.
    expect(mockCalls).toEqual(['frankiRefresh', 'wanikaniUseFranki', 'checkFrankiTasks', 'checkWaniKaniTasks', 'writeWidgetSnapshot']);
  });

  it('reads when only the WaniKani tasks are on, since they take their counts from it', async () => {
    mockSettingsState.wanikaniTasks = true;
    await runBackgroundFranki();
    expect(mockCalls).toContain('frankiRefresh');
    expect(mockCalls).toContain('checkWaniKaniTasks');
  });

  it('stops at the read when nothing new landed', async () => {
    mockSettingsState.frankiTasks = true;
    mockFrankiState.snapshot = {};
    const refresh = mockFrankiState.refresh;
    mockFrankiState.refresh = () => { mockCalls.push('frankiRefresh'); return Promise.resolve(); };
    try {
      await runBackgroundFranki();
    } finally {
      mockFrankiState.refresh = refresh;
    }
    expect(mockCalls).toEqual(['frankiRefresh']);
  });

  it('reads nothing switched off or in demo mode', async () => {
    await runBackgroundFranki();
    mockSettingsState.frankiTasks = true;
    setDemoModeActive(true);
    await runBackgroundFranki();
    expect(mockCalls).toEqual([]);
  });
});

describe('runBackgroundRecordmendations', () => {
  it('reads the server, runs the check and rewrites the widget when a read lands', async () => {
    mockSettingsState.recordmendationsTasks = true;
    await runBackgroundRecordmendations();
    expect(mockCalls).toEqual(['recordmendationsRefresh', 'checkRecordmendationsTasks', 'writeWidgetSnapshot']);
  });

  it('stops at the read when nothing new landed', async () => {
    mockSettingsState.recordmendationsTasks = true;
    mockRecordmendationsState.snapshot = {};
    const refresh = mockRecordmendationsState.refresh;
    mockRecordmendationsState.refresh = () => { mockCalls.push('recordmendationsRefresh'); return Promise.resolve(); };
    try {
      await runBackgroundRecordmendations();
    } finally {
      mockRecordmendationsState.refresh = refresh;
    }
    expect(mockCalls).toEqual(['recordmendationsRefresh']);
  });

  it('reads nothing switched off or in demo mode', async () => {
    await runBackgroundRecordmendations();
    mockSettingsState.recordmendationsTasks = true;
    setDemoModeActive(true);
    await runBackgroundRecordmendations();
    expect(mockCalls).toEqual([]);
  });
});

describe('the background task executor', () => {
  const executor = () =>
    (TaskManager.defineTask as jest.Mock).mock.calls.find(
      ([name]) => name === BACKGROUND_REFRESH_TASK
    )![1] as () => Promise<unknown>;

  it('syncs after the passes, never before them', async () => {
    await executor()();
    // Pushing first would publish the state the app went to sleep in: the
    // passes are what write the rows worth sending.
    expect(mockCalls.indexOf('syncNow')).toBeGreaterThan(mockCalls.indexOf('writeWidgetSnapshot'));
  });

  it('syncs before the passes too when it has not synced since today began', async () => {
    mockCatchUpWaits = true;
    try {
      await executor()();
    } finally {
      mockCatchUpWaits = false;
    }
    // The passes acting on stale rows would stamp them over what the other
    // devices did (catchUpSync.ts), so the pull comes first.
    expect(mockCalls.indexOf('syncBeforeCatchUp')).toBeGreaterThanOrEqual(0);
    expect(mockCalls.indexOf('syncBeforeCatchUp')).toBeLessThan(mockCalls.indexOf('writeWidgetSnapshot'));
    expect(mockCalls.indexOf('syncNow')).toBeGreaterThan(mockCalls.indexOf('writeWidgetSnapshot'));
  });

  it('reads Franki before the sync, and still syncs when that read throws', async () => {
    mockSettingsState.frankiTasks = true;
    await executor()();
    expect(mockCalls.indexOf('syncNow')).toBeGreaterThan(mockCalls.indexOf('frankiRefresh'));
    mockCalls.length = 0;
    const refresh = mockFrankiState.refresh;
    mockFrankiState.refresh = () => Promise.reject(new Error('offline'));
    try {
      await executor()();
    } finally {
      mockFrankiState.refresh = refresh;
    }
    expect(mockCalls).toContain('syncNow');
  });

  it('does not sync when the run bailed', async () => {
    setDemoModeActive(true);
    await executor()();
    expect(mockCalls).toEqual([]);
  });
});

describe('the reload after a sync', () => {
  // #2950: a meal's calendar event is this device's, so the reload is also
  // where a peer's move or removal reaches it. After the stores re-read, so the
  // reconcile sees the synced rows and writes any new link over fresh state.
  // A task's deadline event and time block are the same shape, and are
  // reconciled from the same report after the same re-read.
  it('re-reads the stores, then reconciles task and meal events with what was applied', () => {
    const applied = { ...emptyApplyReport(), mealEntryIds: ['m1'], taskIds: ['t1'], changedTables: ['tasks', 'meal_plan_entries', 'settings'], changedSettingKeys: ['dayResetTime'] };

    const { mockRegistered } = jest.requireMock<{ mockRegistered: { reload: SyncReload } }>('../store/useSyncStore');
    mockRegistered.reload(applied);

    expect(mockCalls).toEqual([
      'initialize', 'initializeSettings', 'recloseQuotas', 'reconcileSyncedTaskEvents', 'reconcileSyncedMealEvents', 'scheduleWidgetSnapshot',
    ]);
    // The task store is handed the whole report, which is what narrows its reload.
    expect(mockInitializedWith).toEqual({ reload: true, applied });
    expect(mockTaskReconciledWith).toBe(applied);
    expect(mockReconciledWith).toBe(applied);
    expect(mockAskedWatch).toEqual([]);
  });

  // #4267: the settings load re-parses every setting, so it runs only when a
  // setting arrived.
  it('re-aims the medication notices when a dose, refill or limit arrived, and not otherwise', () => {
    const { mockRegistered } = jest.requireMock<{ mockRegistered: { reload: SyncReload } }>('../store/useSyncStore');
    mockCalls.length = 0;
    mockRegistered.reload({ ...emptyApplyReport(), changedTables: ['tasks'] });
    expect(mockCalls).not.toContain('syncAllOkAgain');
    mockRegistered.reload({ ...emptyApplyReport(), changedTables: ['medication_logs'] });
    expect(mockCalls).toContain('syncAllOkAgain');
  });

  it('leaves the settings alone when the sync wrote none', () => {
    const applied = { ...emptyApplyReport(), taskIds: ['t1'], changedTables: ['tasks'] };

    const { mockRegistered } = jest.requireMock<{ mockRegistered: { reload: SyncReload } }>('../store/useSyncStore');
    mockRegistered.reload(applied);

    expect(mockCalls).toContain('initialize');
    expect(mockCalls).not.toContain('initializeSettings');
  });

  it('re-reads the settings after a fold, whatever tables the report names', () => {
    const applied = { ...emptyApplyReport(), changedTables: ['grocery_items'], folded: true };

    const { mockRegistered } = jest.requireMock<{ mockRegistered: { reload: SyncReload } }>('../store/useSyncStore');
    mockRegistered.reload(applied);

    expect(mockCalls).toContain('initializeSettings');
  });

  // A background run has no store subscription to carry the change to the
  // widget, and may be suspended before a debounce fires.
  it('writes the widget at once when the app is not in front', () => {
    mockAppState = 'background';
    const applied = { ...emptyApplyReport(), taskIds: ['t1'], changedTables: ['tasks'] };

    const { mockRegistered } = jest.requireMock<{ mockRegistered: { reload: SyncReload } }>('../store/useSyncStore');
    mockRegistered.reload(applied);

    expect(mockCalls).toContain('writeWidgetSnapshot');
    expect(mockCalls).not.toContain('scheduleWidgetSnapshot');
  });

  // A workout the watch measured, deleted on another device: only the phone
  // paired with the watch can ask it to retract what it saved.
  it('asks the watch about workouts it measured that a sync deleted', () => {
    const removedWatchWorkouts = [{ sessionId: 's1', healthWorkoutId: 'HK-WATCH' }, { sessionId: 's2', healthWorkoutId: null }];
    const applied = { ...emptyApplyReport(), removedWatchWorkouts };

    const { mockRegistered } = jest.requireMock<{ mockRegistered: { reload: SyncReload } }>('../store/useSyncStore');
    mockRegistered.reload(applied);

    expect(mockAskedWatch).toEqual(removedWatchWorkouts);
  });
});

describe('the task registration', () => {
  it('defines the task at import time, under this app\'s own name', () => {
    // A mockDefineTask inside a component would never run on a cold background
    // launch, which is the case the whole feature exists for.
    expect(TaskManager.defineTask).toHaveBeenCalledWith(BACKGROUND_REFRESH_TASK, expect.any(Function));
    expect(BACKGROUND_REFRESH_TASK).toBe('dundundun-background-refresh');
  });
});

// A tap on the Apple Watch can wake the app with no React tree at all, so its
// handler lives here, beside the other thing that runs with the app closed.
describe('runWatchWork', () => {
  it('does nothing in demo mode, where a drain would consume real taps', async () => {
    setDemoModeActive(true);
    expect(await runWatchWork()).toBe(false);
    expect(mockCalls).toEqual([]);
  });

  it('opens the stores on a cold background launch, and puts back what needs a person', async () => {
    mockSettingsState.initialized = false;
    mockAppState = 'background';
    expect(await runWatchWork()).toBe(true);
    expect(mockCalls).toEqual([
      'initialize', 'initializeSettings', 'initializeSync', 'loadProjectLocks', 'loadAppGroups',
      'drainWatchQueues:requeue',
      // Before the snapshot, whose write ends the background time.
      'syncWorkoutLiveActivity',
      'writeWidgetSnapshot',
    ]);
  });

  it('hands a tap to the Today screen when the app is in front, without reopening anything', async () => {
    expect(await runWatchWork()).toBe(true);
    expect(mockCalls).toEqual(['drainWatchQueues:app', 'syncWorkoutLiveActivity', 'writeWidgetSnapshot']);
  });

  it('is registered with the bridge when the module loads, not from a component', async () => {
    const { watchListeners } = jest.requireMock<{ watchListeners: (() => void)[] }>('../utils/widgetBridge');
    expect(watchListeners).toHaveLength(1);
    mockAppState = 'background';
    watchListeners[0]();
    await new Promise(resolve => setImmediate(resolve));
    expect(mockCalls).toEqual(['drainWatchQueues:requeue', 'syncWorkoutLiveActivity', 'writeWidgetSnapshot']);
  });
});

// A Siri tool runs in this app's process and waits a few seconds for words to
// say, so it is answered with no React tree, like a watch tap.
describe('runSiriWork', () => {
  const { siri } = jest.requireMock<{
    siri: { listeners: (() => void)[]; waiting: string; replies: [string, string][] };
  }>('../utils/widgetBridge');
  const ask = async (...requests: object[]) => {
    siri.waiting = JSON.stringify(requests);
    siri.replies = [];
    siri.listeners[0]();
    await new Promise(resolve => setImmediate(resolve));
    return siri.replies.map(([id, json]) => [id, JSON.parse(json).say]);
  };

  it('registers one listener when the module loads', () => {
    expect(siri.listeners).toHaveLength(1);
  });

  it('opens the stores on a cold launch, closes yesterday’s targets, then answers', async () => {
    mockSettingsState.initialized = false;
    mockAppState = 'background';
    expect(await ask({ id: 'a', kind: 'nextTask' })).toEqual([['a', 'Done.']]);
    expect(mockCalls).toEqual([
      'initialize', 'initializeSettings', 'initializeSync', 'loadProjectLocks', 'loadAppGroups',
      'rolloverQuotas', 'sweepOvershootQuotas',
      'answerSiri:nextTask',
      'syncWorkoutLiveActivity', 'writeWidgetSnapshot',
    ]);
  });

  it('answers every request waiting, the unreadable ones included', async () => {
    expect(await ask({ id: 'a', kind: 'nextTask' }, { id: 'b', kind: 'newer' })).toEqual([['a', 'Done.'], ['b', 'Done.']]);
    expect(mockCalls).toContain('answerSiri:unknown');
  });

  it('does nothing when another run took the requests first', async () => {
    expect(await ask()).toEqual([]);
    expect(mockCalls).toEqual([]);
  });

  it('still answers in demo mode, and writes nothing', async () => {
    setDemoModeActive(true);
    expect(await ask({ id: 'a', kind: 'completeTask', task: 'x' })).toEqual([['a', 'Done.']]);
    expect(mockCalls).toEqual(['answerSiri:completeTask']);
  });

  it('answers when the stores won’t open, and only a queued one is called saved', async () => {
    mockSettingsState.initialized = false;
    const { initialize } = mockTaskState;
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockTaskState.initialize = () => { throw new Error('locked'); };
    expect(await ask({ id: 'a', kind: 'nextTask' }, { id: 'b', kind: 'capture', queue: 'dose' }))
      .toEqual([['a', expect.stringContaining('nothing changed')], ['b', '']]);
    expect(mockCalls.filter(c => c.startsWith('answerSiri') || c === 'writeWidgetSnapshot')).toEqual([]);
    mockTaskState.initialize = initialize;
    error.mockRestore();
  });
});
