/**
 * Database layer integration tests.
 *
 * expo-sqlite is replaced with an in-memory better-sqlite3 instance so every
 * SQL query, JSON serialisation round-trip, and migration can be exercised
 * without a device or simulator.
 */

import {
  initDatabase,
  dbLogQuotaTap,
  dbUndoQuotaTap,
  dbQuotaTally,
  dbPruneQuotaChanges,
  dbPruneTallyChanges,
  dbInsertExperiment,
  dbGetAllExperiments,
  dbUpdateExperiment,
  ensureDatabaseReady,
  dbGetAlarms,
  dbSaveAlarm,
  dbDeleteAlarm,
  dbGetSetting,
  dbGetAllSettings,
  dbRuleMarkSpent,
  dbGetRuleBodies,
  dbRuleListStarted,
  dbSaveRuleList,
  dbSeedRuleList,
  dbSpendRuleMark,
  dbClearRuleMarks,
  dbPruneRuleMarks,
  dbStorageStats,
  dbOptimizeStorage,
  dbReclaimFreePages,
  dbSetSetting,
  dbSettingArrivedOver,
  dbGetAllTasks,
  dbGetAllJournalEntries,
  dbGetAllMoodLogs,
  dbDeleteJournalEntry,
  dbInsertTask,
  dbUpdateTask,
  taskUpdateShape,
  dbDeleteTask,
  dbDeleteSubtasks,
  dbClearAllPins,
  dbBatchUpdateSortOrders,
  dbBulkDeleteTasks,
  dbBulkSetPriority,
  dbBulkSetDefer,
  dbBulkSetTimeSegments,
  dbSetCategoryDefaultTimeSegments,
  dbSetCategoryMark,
  dbBulkAddTags,
  dbRemoveTagFromAllTasks,
  dbGetTagRegistry,
  dbAddToTagRegistry,
  dbRemoveFromTagRegistry,
  dbGetCategoryRegistry,
  dbGetAllTemplates,
  dbInsertTemplate,
  dbUpdateTemplate,
  dbDeleteTemplate,
  dbGetAllProjects,
  dbInsertProject,
  dbUpdateProject,
  dbDeleteProject,
  dbBatchUpdateProjectSortOrders,
  dbTransaction,
  dbGetAllCategories,
  dbInsertCategory,
  dbInsertCategoryRow,
  dbInsertProjectCategory,
  dbInsertProjectCategoryRow,
  dbGetAllProjectCategories,
  dbDeleteProjectCategory,
  dbReorderProjectCategories,
  dbDeleteCategory,
  dbGetAllTaskGroups,
  dbInsertTaskGroup,
  dbUpdateTaskGroup,
  dbDeleteTaskGroup,
  dbTableColumns,
  dbExportTables,
  dbReplaceAllData,
  dbGetAllExercises,
  dbGetAllGymExercises,
  dbSaveExercise,
  dbDeleteExercise,
  dbGetAllWorkoutRoutines,
  dbSaveWorkoutRoutine,
  dbGetAllWorkoutPrograms,
  dbSaveWorkoutProgram,
  dbGetAllRoutineVersions,
  dbSaveRoutineVersion,
  dbDeleteRoutineVersion,
  dbGetAllProgramVersions,
  dbSaveProgramVersion,
  dbDeleteProgramVersion,
  dbGetAllWorkoutSessions,
  dbSaveWorkoutSession,
  dbDeleteWorkoutSession,
  dbGetWorkoutSets,
  dbGetWorkoutSetsForExercise,
  dbCountWorkoutSetsBySession,
  dbWorkoutBodyweightSets,
  dbWorkoutLiftVolumes,
  dbSaveWorkoutSet,
  dbSaveWorkoutSets,
  dbDeleteWorkoutSet,
  dbGetGtinLookup,
  dbSetGtinLookup,
  dbCountGtinLookups,
  dbClearGtinLookups,
  BACKUP_TABLES,
  BACKUP_EXCLUDED_TABLES,
  dbGetAllGroceryItems,
  dbInsertRecipe,
  dbUpdateRecipe,
  dbGetAllRecipes,
  dbInsertGroceryItem,
  dbUpdateGroceryItem,
  dbRepointItemReferences,
  dbRestoreRepoint,
  dbDeleteGroceryItem,
  dbRepointStoreAliases,
  dbSetStoreAlias,
  dbGetAllStoreAliases,
  dbFinishGroceryShopping,
  dbGetAllItemShopLinks,
  dbInsertGroceryShop,
  dbGetAllGroceryShops,
  dbSetShopReceiptStyle,
  dbSetShopAisles,
  dbSetShopAisleOrder,
  dbGetAllItemSubLinks,
  dbSetItemSubLink,
  dbDeleteItemSubLink,
  dbSetItemShopLink,
  dbGetAllItemProducts,
  dbSetItemProduct,
  dbDeleteItemProduct,
  dbSetProductGtin,
  dbClearGroceryList,
  dbGetAllGroceryLists,
  dbInsertGroceryList,
  dbDeleteGroceryList,
  dbGetAllGroceryListEntries,
  dbSetGroceryListEntry,
  dbGetGroceryAisleOrder,
  dbGetGroceryAisleOverrides,
  dbSetGroceryAisleOverrides,
  dbSetGroceryAisleOrder,
  dbGetGroceryGroupBy,
  dbSetGroceryGroupBy,
  dbGetMealPlanEntries,
  dbGetMealPlanEntriesForRecipe,
  dbInsertMealPlanEntry,
  dbUpdateMealPlanEntry,
  dbDeleteMealPlanEntry,
  dbPurgeOldMealPlanEntries,
  dbGetAllLeftovers,
  dbInsertLeftover,
  dbUpdateLeftover,
  dbDeleteLeftover,
  dbPurgeOldLeftovers,
  dbSyncChangesSince,
  dbCountRowsNotHeld,
  dbHasLocalChangesSince,
  dbRecipeImagePaths,
  dbFillTaskCalendarExternalIds,
  dbBackfillRecurrenceAnchorDays,
  dbFillMealCalendarExternalIds,
  dbUpdateTaskCalendarLinks,
  dbUpdateTaskReminderKeepingStamp,
  dbUpdateMealCalendarLink,
  dbCalendarEventIdsWantingExternalIds,
  dbPruneSyncDeletions,
  isSyncableDatabase,
  dbApplySyncChanges,
  dbInsertFoodLogEntry,
  dbGetHeldFoodEntries,
  dbGetPendingHealthFoodEntries,
  dbGetFoodLogEntry,
  dbGetFoodLogEntriesForTask,
  dbInsertSavedMeal,
  dbUpdateSavedMealItems,
  dbGetSavedMeals,
  dbGetPendingEstimates,
  dbSavePendingEstimate,
  dbDeletePendingEstimate,
  dbGetPendingRecipeEstimates,
  dbSavePendingRecipeEstimate,
  dbDeletePendingRecipeEstimate,
  dbUpdateFoodLogEntry,
  dbGetDeviceId,
  dbGetSyncCursor,
  dbSetSyncCursor,
  dbGetAllPersonNotes,
  dbGetUnattendedLog,
  dbInsertMedicationRefill,
  dbRenameMedicationRefills,
  dbGetMedicationRefills,
} from '../db/database';
import { SYNC_FORMAT, type SyncPayload } from '../utils/syncMerge';
import {
  SYNC_TRACKED_TABLES,
  SYNC_TALLIES,
  SYNC_EXCLUDED_TABLES,
  SYNC_DELETIONS_TABLE,
  SYNC_DEVICE_LOCAL_COLUMNS,
  TOMBSTONE_RETENTION_DAYS,
  SYNC_INSTALL_SIGNATURE_KEY,
  installSignature,
} from '../db/syncTracking';
import { buildBackup, serializeBackup, parseBackup } from '../utils/backup';
import { OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';
import type { Task, TaskTemplate, TemplateItem, Project, Category, TaskGroup, GroceryItem, ItemProduct, ItemShopLink, Shop, Leftover, MealPlanEntry, MealSlot, Recipe, FoodLogEntry, FoodNutrition, SavedMeal } from '../types';
import { PORTION_PRODUCT_KEY } from '../types';

// ---------------------------------------------------------------------------
// Mock expo-sqlite with an in-memory better-sqlite3 database.
// The factory is called lazily (when database.ts first imports expo-sqlite),
// so `mockRawDb` is always assigned before any test runs.
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockRawDb: any; // better-sqlite3 Database instance — set by the mock factory below

jest.mock('expo-sqlite', () => {
  // Must use require() inside the factory because jest.mock is hoisted
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const BS = require('better-sqlite3');
  mockRawDb = new BS(':memory:');

  return {
    openDatabaseSync: () => ({
      execSync(sql: string) {
        mockRawDb.exec(sql);
      },
      // Returns better-sqlite3's result, which carries `changes` — expo-sqlite's
      // does too, and dbPurgeOldMealPlanEntries reads it to report what a purge
      // took.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      runSync(sql: string, params: any[] = []) {
        return mockRawDb.prepare(sql).run(...params);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getAllSync<T>(sql: string, params: any[] = []): T[] {
        return mockRawDb.prepare(sql).all(...params) as T[];
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getFirstSync<T>(sql: string, params: any[] = []): T | null {
        return (mockRawDb.prepare(sql).get(...params) as T) ?? null;
      },
      // expo-sqlite's own shape (a bare BEGIN/COMMIT), not better-sqlite3's
      // transaction(), which nests through savepoints and so would let a
      // nested transaction pass here that throws on device.
      withTransactionSync(fn: () => void) {
        mockRawDb.exec('BEGIN');
        try {
          fn();
          mockRawDb.exec('COMMIT');
        } catch (e) {
          mockRawDb.exec('ROLLBACK');
          throw e;
        }
      },
    }),
  };
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'task-1',
  title: 'Test Task',
  notes: '',
  completed: false,
  completedAt: null,
  missedAt: null,
  autoScheduledAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  seenAt: null,
  dueDate: null,
  deadline: null,
  deadlineOffsetDays: null,
  deadlineTime: null,
  deadlineMonthDay: null,
  deferUntil: null,
  timeSegments: [],
  windowStart: null,
  windowEnd: null,
  recurrenceType: 'none',
  recurrenceInterval: 1,
  recurrenceDays: [],
  recurrenceMonthDay: null,
  recurrenceMonth: null,
  recurrenceWeekOrdinal: null,
  recurrenceAnchorDay: null,
  recurrenceAnchorDate: null,
  recurrenceEndDate: null,
  recurrenceCount: null,
  recurrenceFromCompletion: false,
  supplyCount: null,
  supplyUnit: null,
  supplyRefillCount: null,
  supplyReorderAt: 1,
  supplyLeadDays: null,
  supplyDeclinedAtCount: null,
  supplyGroceryItemId: null,
  targetCount: null,
  targetUnit: null,
  allowOvershoot: false,
  quotaIntervalMinutes: null,
  quotaReminders: false,
  quotaCountdownSeconds: null,
  quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false, quotaPeriod: 'day',
  rotationEnabled: false,
  rotationItems: [],
  rotationLog: [],
  rotationPeriodStart: null,
  rotationLastDone: {},
  rotationPlan: null,
  progressCount: 0,
  tags: [],
  category: null,
  sortOrder: 1,
  pinned: false,
  pinnedOrder: 0,
  postponeCount: 0,
  postponeMuted: false,
  driftingSince: null,
  priority: 0,
  effort: 0,
  estimatedMinutes: null,
  streakCount: 0,
  streakDate: null,
  previousStreakCount: 0,
  previousStreakDate: null,
  priorBestStreak: 0,
  polarity: 'positive',
  slipCount: 0,
  slipDate: null,
  penaltyMinutes: null,
  penaltyCutoffTime: null,
  penaltyFiredAt: null,
  penaltyCreditedAt: null,
  gatesApps: false,
  showStreak: false,
  streakRequiresWindow: false, streakCountsUnits: false, coinsPerTap: false,
  parentId: null,
  groupId: null,
  projectId: null,
  reminderTime: null,
  reminderKind: 'notification',
  reminderOffsetDays: null, reminderTracksVisibility: false, reminderTimeAnchor: 'wallClock', reminderUtcOffsetMinutes: null,
  chainEnabled: false,
  chainIndex: 0,
  chainItems: [],
  chainStepOnSchedule: false,
  followUpTaskEveryN: null,
  followUpTaskTitle: null,
  followUpTaskDraft: null,
  followUpTaskOneAtATime: false, followUpTaskAtEnd: false,
  followUpTaskTally: 0,
  previousFollowUpTaskTally: 0,
  followUpTaskSourceTitle: null,
  followUpTaskSourceId: null,
  vacationPause: false, excludeFromSuggestions: false,
  timerStartedAt: null,
  timedMinutes: null,
  timerElapsedSeconds: 0,
  healthMetric: null,
  healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null, estimateBeforeTiming: null,
  actualMinutes: null,
  previousOccurrenceId: null,
  seriesId: null,
  seriesMonthDays: [],
  seriesRepeatMonths: 1,
  seriesDefaults: null,
  archived: false,
  archivedAt: null,
  linkUrl: null,
  phoneNumber: null,
  emailAddress: null, location: null,
  blockedById: null,
  waitingOnPersonId: null,
  waitingOnPersonSince: null,
  waitingFollowUpDeclinedAt: null,
  deliverableKind: null,
  deliverableValue: null,
  generatedKind: null,
  generatedSourceId: null,
  deadlineOnCalendar: false,
  calendarEventId: null,
  logCompletionToCalendar: false,
  completionCalendarEventId: null,
  timeBlockEventId: null,
  pendingImport: null,
  backfillDismissedFields: [],
  personIds: [],
  ...overrides,
});

// ---------------------------------------------------------------------------
// Setup — create schema once, clear rows before each test
// ---------------------------------------------------------------------------

beforeAll(() => {
  initDatabase();
});

// Every table, read off the schema rather than listed. A hand-kept list is what
// left categories, task_groups, grocery_item_subs and grocery_store_aliases
// carrying the previous test's rows, so a block reading `dbGetAll…()[0]` or
// inserting a name that has to be unique passed in declaration order and in no
// other. sqlite_* is SQLite's own bookkeeping; nothing here declares a foreign
// key, so the order is free.
beforeEach(() => {
  const tables = mockRawDb
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  mockRawDb.exec(tables.map(t => `DELETE FROM "${t.name}";`).join(' '));
});

// ---------------------------------------------------------------------------
// initDatabase
// ---------------------------------------------------------------------------

describe('initDatabase', () => {
  // A commit waits on no disk sync under WAL with NORMAL, which is the whole
  // point of setting it. Per connection, so initDatabase is where it belongs.
  it('turns the per-write disk sync down to NORMAL', () => {
    initDatabase();
    // better-sqlite3 reports 1 for NORMAL (0 OFF, 2 FULL, 3 EXTRA).
    expect(mockRawDb.pragma('synchronous', { simple: true })).toBe(1);
  });

  describe('sync tracking install', () => {
    const triggerSql = (name: string) =>
      (mockRawDb.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name) as
        { sql: string } | undefined)?.sql;
    const SENTINEL = 'tasks_sync_stamp_update';

    // Stands in for "last release's trigger body": different text, same name.
    const plantStaleTrigger = () => {
      mockRawDb.exec(`DROP TRIGGER ${SENTINEL}; CREATE TRIGGER ${SENTINEL} AFTER UPDATE ON tasks BEGIN SELECT 1; END;`);
    };

    // The planted stub outlives the test that plants it (the database is shared
    // across the file), and a stamp trigger that is `SELECT 1` silently turns
    // every later "restamps" assertion false under --randomize. Put the real
    // triggers back.
    afterEach(() => {
      dbSetSetting(SYNC_INSTALL_SIGNATURE_KEY, 'reset-after-test');
      initDatabase();
    });

    it('records what it installed', () => {
      initDatabase();
      expect(dbGetSetting(SYNC_INSTALL_SIGNATURE_KEY)).toBe(installSignature());
    });

    it('leaves the triggers alone on a launch that finds them current', () => {
      initDatabase();
      plantStaleTrigger();
      initDatabase();
      expect(triggerSql(SENTINEL)).toContain('SELECT 1');
    });

    it('reinstalls when the stored signature is not the current one', () => {
      initDatabase();
      plantStaleTrigger();
      dbSetSetting(SYNC_INSTALL_SIGNATURE_KEY, 'previous-release');
      initDatabase();
      expect(triggerSql(SENTINEL)).not.toContain('SELECT 1');
      expect(dbGetSetting(SYNC_INSTALL_SIGNATURE_KEY)).toBe(installSignature());
    });

    it('reinstalls when a trigger is missing even though the signature matches', () => {
      initDatabase();
      mockRawDb.exec(`DROP TRIGGER ${SENTINEL}`);
      initDatabase();
      expect(triggerSql(SENTINEL)).toBeDefined();
    });
  });

  describe('ensureDatabaseReady', () => {
    const FLAG = 'recipe_cookbook_backfill_done';
    const clearFlag = () => mockRawDb.prepare('DELETE FROM settings WHERE key = ?').run(FLAG);

    it('does not repeat the migrations on a handle that has already been through them', () => {
      initDatabase();
      clearFlag();
      ensureDatabaseReady();
      expect(dbGetSetting(FLAG)).toBeNull();
    });

    it('is what initDatabase still does when called directly', () => {
      initDatabase();
      clearFlag();
      initDatabase();
      expect(dbGetSetting(FLAG)).toBe('1');
    });
  });

  it('creates the tasks table', () => {
    const row = mockRawDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tasks'")
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('tasks');
  });

  it('creates the settings table', () => {
    const row = mockRawDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'")
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('settings');
  });

  it('adds all migration columns to tasks', () => {
    const cols = (
      mockRawDb.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]
    ).map((c) => c.name);
    for (const col of [
      'focused', 'pinned', 'priority', 'effort', 'streak_count', 'streak_date',
      'recurrence_from_completion', 'parent_id', 'reminder_time',
      'cycle_enabled', 'cycle_index', 'cycle_items',
      'time_of_day', 'category', 'vacation_pause', 'estimated_minutes',
      'window_start', 'window_end', 'missed_at', 'done_by_other_at',
    ]) {
      expect(cols).toContain(col);
    }
  });

  it('round-trips missed_at, so a miss survives a restart', () => {
    dbInsertTask(makeTask({
      id: 'missed-1',
      completed: true,
      completedAt: '2025-01-05T09:00:00.000Z',
      missedAt: '2025-01-05T09:00:00.000Z',
    }));
    dbInsertTask(makeTask({ id: 'done-1', completed: true, completedAt: '2025-01-05T09:00:00.000Z' }));

    const byId = new Map(dbGetAllTasks().map(t => [t.id, t]));
    expect(byId.get('missed-1')!.missedAt).toBe('2025-01-05T09:00:00.000Z');
    // Null, not undefined — every legacy row reads this way too, which is what
    // keeps isRealCompletion true for the whole existing Logbook.
    expect(byId.get('done-1')!.missedAt).toBeNull();

    dbUpdateTask({ ...byId.get('missed-1')!, missedAt: null });
    expect(dbGetAllTasks().find(t => t.id === 'missed-1')!.missedAt).toBeNull();
  });

  it('round-trips done_by_other_at, so a completion somebody else made survives a restart', () => {
    dbInsertTask(makeTask({ id: 'other-1', completed: true, completedAt: '2025-01-05T09:00:00.000Z', doneByOtherAt: '2025-01-05T09:00:00.000Z' }));
    dbInsertTask(makeTask({ id: 'done-1', completed: true, completedAt: '2025-01-05T09:00:00.000Z' }));
    const byId = new Map(dbGetAllTasks().map(t => [t.id, t]));
    expect(byId.get('other-1')!.doneByOtherAt).toBe('2025-01-05T09:00:00.000Z');
    expect(byId.get('done-1')!.doneByOtherAt).toBeNull();
    dbUpdateTask({ ...byId.get('other-1')!, doneByOtherAt: null });
    expect(dbGetAllTasks().find(t => t.id === 'other-1')!.doneByOtherAt).toBeNull();
  });

  it('round-trips auto_scheduled_at, both with and without a date beside it', () => {
    dbInsertTask(makeTask({
      id: 'dripped',
      dueDate: '2025-01-05T12:00:00.000Z',
      autoScheduledAt: '2025-01-05T09:00:00.000Z',
    }));
    // The shape a decline leaves behind: stamp, no date. It has to survive a
    // restart or the back-off would forget itself the moment the app is killed.
    dbInsertTask(makeTask({ id: 'declined', autoScheduledAt: '2025-01-05T09:00:00.000Z' }));
    dbInsertTask(makeTask({ id: 'plain', dueDate: '2025-01-05T12:00:00.000Z' }));

    const byId = new Map(dbGetAllTasks().map(t => [t.id, t]));
    expect(byId.get('dripped')!.autoScheduledAt).toBe('2025-01-05T09:00:00.000Z');
    expect(byId.get('declined')!.autoScheduledAt).toBe('2025-01-05T09:00:00.000Z');
    // Null, not undefined — how every row written before this shipped reads,
    // so no existing task starts out claiming the app scheduled it.
    expect(byId.get('plain')!.autoScheduledAt).toBeNull();

    dbUpdateTask({ ...byId.get('dripped')!, autoScheduledAt: null });
    expect(dbGetAllTasks().find(t => t.id === 'dripped')!.autoScheduledAt).toBeNull();
  });

  it('is idempotent — safe to call multiple times', () => {
    expect(() => initDatabase()).not.toThrow();
  });

  it('creates an index on tasks(parent_id)', () => {
    const row = mockRawDb
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_tasks_parent_id'")
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('idx_tasks_parent_id');
  });

  it('backfills seen_at from created_at for legacy rows so they are not treated as new', () => {
    mockRawDb
      .prepare(
        "INSERT INTO tasks (id, created_at, seen_at) VALUES ('legacy-row', '2025-01-01T00:00:00.000Z', NULL)"
      )
      .run();
    initDatabase();
    const row = mockRawDb.prepare('SELECT seen_at FROM tasks WHERE id = ?').get('legacy-row') as { seen_at: string };
    expect(row.seen_at).toBe('2025-01-01T00:00:00.000Z');
  });

  // Dreams were a column on the mood entry before they were their own log.
  describe('moving dreams off mood entries', () => {
    const insertMood = (id: string, cols: { mood?: number | null; note?: string | null; dream?: string | null }) => {
      mockRawDb
        .prepare(
          'INSERT INTO mood_logs (id, logged_at, day_key, mood, symptoms, context_tags, note, dream)' +
            " VALUES (?, '2026-08-17T07:00:00.000Z', '2026-08-17', ?, '[]', '[]', ?, ?)"
        )
        .run(id, cols.mood ?? null, cols.note ?? null, cols.dream ?? null);
    };

    it('copies each dream to a journal entry with an id derived from its mood entry, once', () => {
      insertMood('rated', { mood: 4, dream: '  Flying  ' });
      insertMood('only-dream', { dream: 'A long corridor' });
      insertMood('plain', { mood: 2 });
      dbSetSetting('journal_dream_migration_done', '');

      initDatabase();

      const dreams = dbGetAllJournalEntries().filter(e => e.kind === 'dream');
      expect(dreams.map(e => [e.id, e.text, e.dayKey]).sort()).toEqual([
        ['dream-only-dream', 'A long corridor', '2026-08-17'],
        ['dream-rated', 'Flying', '2026-08-17'],
      ]);
      // A mood entry that held only the dream is gone; the rest keep their mood.
      expect(dbGetAllMoodLogs().map(l => l.id).sort()).toEqual(['plain', 'rated']);

      // Flagged: a dream deleted from the journal afterwards does not come back.
      dbDeleteJournalEntry('dream-rated');
      initDatabase();
      expect(dbGetAllJournalEntries().map(e => e.id)).toEqual(['dream-only-dream']);
    });
  });

  describe('taking medicine and symptom names out of Activity', () => {
    it('retitles only the named entries an agent wrote, once', () => {
      const add = (id: string, actor: string | null, subject: string, title: string) => mockRawDb
        .prepare("INSERT INTO unattended_log (id, at, action, kind, title, row_count, actor, subject) VALUES (?, '2026-12-01T00:00:00.000Z', 'edited', NULL, ?, 1, ?, ?)")
        .run(id, title, actor, subject);
      add('med', 'agent', 'medication', 'Zinc');
      add('dose', 'agent', 'medication', 'Medication dose');
      add('symptom', 'agent', 'mood', 'Headache');
      add('day', 'agent', 'mood', '2026-12-01');
      add('checkin', 'agent', 'mood', 'Mood check-in');
      add('food', 'agent', 'food', 'Soup');
      add('app', null, 'medication', 'Kept');
      dbSetSetting('private_activity_titles_done', '');
      // Foods have a pass of their own, below: done already here, so this one is seen leaving them alone.
      dbSetSetting('private_food_activity_titles_done', '1');

      initDatabase();

      const titles = () => Object.fromEntries(dbGetUnattendedLog().map(e => [e.id, e.title]));
      expect(titles()).toEqual({
        med: 'Medication', dose: 'Medication dose', symptom: 'Symptom details',
        day: '2026-12-01', checkin: 'Mood check-in', food: 'Soup', app: 'Kept',
      });

      add('later', 'agent', 'medication', 'Zinc');
      initDatabase();
      expect(titles().later).toBe('Zinc');
    });

    it('does the same for foods, under a mark of their own', () => {
      const add = (id: string, actor: string | null, title: string) => mockRawDb
        .prepare("INSERT INTO unattended_log (id, at, action, kind, title, row_count, actor, subject) VALUES (?, '2026-12-01T00:00:00.000Z', 'created', NULL, ?, 1, ?, 'food')")
        .run(id, title, actor);
      add('food', 'agent', 'Soup');
      add('titled', 'agent', 'Food log');
      add('targets', 'agent', 'Food log targets');
      add('meal', 'agent', 'Saved meal');
      add('app', null, 'Kept');
      dbSetSetting('private_food_activity_titles_done', '');

      initDatabase();

      const titles = () => Object.fromEntries(dbGetUnattendedLog().map(e => [e.id, e.title]));
      expect(titles()).toEqual({ food: 'Food log', titled: 'Food log', targets: 'Food log targets', meal: 'Saved meal', app: 'Kept' });

      add('later', 'agent', 'Soup');
      initDatabase();
      expect(titles().later).toBe('Soup');
    });
  });

  it('moves only the renamed medication\'s refills', () => {
    dbInsertMedicationRefill({ id: 'a', medicationKey: 'old', amount: 30, at: '2026-01-01T00:00:00.000Z' });
    dbInsertMedicationRefill({ id: 'b', medicationKey: 'other', amount: 10, at: '2026-01-02T00:00:00.000Z' });
    dbRenameMedicationRefills('old', 'new');
    expect(dbGetMedicationRefills().map(r => r.medicationKey)).toEqual(['new', 'other']);
  });

  // 'opaque' is retired from ReceiptStyle. Without this pass a store marked it
  // reads back as 'itemized' — rowToShop's fallback for anything unrecognised —
  // and the receipt sheet offers to spend a request reading paper that has no
  // item names on it at all.
  describe('retiring the opaque receipt style', () => {
    const insertShop = (id: string, style: string) => {
      mockRawDb
        .prepare(
          'INSERT INTO grocery_shops (id, name, name_key, sort_order, created_at, receipt_style)' +
            " VALUES (?, ?, ?, 1, '2026-01-01T00:00:00.000Z', ?)"
        )
        .run(id, id, id, style);
    };
    const styleOf = (id: string) =>
      dbGetAllGroceryShops().find(s => s.id === id)?.receiptStyle;

    it("rewrites an opaque store to 'none' rather than leaving it to read as itemized", () => {
      insertShop('corner-shop', 'opaque');

      initDatabase();

      expect(styleOf('corner-shop')).toBe('none');
    });

    it('leaves the two surviving styles alone', () => {
      insertShop('supermarket', 'itemized');
      insertShop('market-stall', 'none');

      initDatabase();

      expect(styleOf('supermarket')).toBe('itemized');
      expect(styleOf('market-stall')).toBe('none');
    });

    // The UPDATE is unguarded, so it runs on every launch for ever. It has to
    // stay a no-op on a database that has already been through it, including
    // one where the user has since said this store's receipts do have names.
    it('is a no-op on a second run and does not undo a later answer', () => {
      insertShop('corner-shop', 'opaque');
      initDatabase();
      dbSetShopReceiptStyle('corner-shop', 'itemized');

      initDatabase();

      expect(styleOf('corner-shop')).toBe('itemized');
    });
  });

  // A row that misses this pass reads as a task nobody generated: its meal
  // would spawn a second cook task, and the first would stop being rewritten
  // when the meal moved. Nothing writes the old columns any more, so this is
  // the only thing standing between an existing install and that.
  describe('backfilling generated_kind from the per-generator columns (#1524)', () => {
    const legacy = (id: string, column: string, value: string) => {
      mockRawDb
        .prepare(`INSERT INTO tasks (id, created_at, ${column}) VALUES (?, '2025-01-01T00:00:00.000Z', ?)`)
        .run(id, value);
    };
    const generated = (id: string) =>
      mockRawDb
        .prepare('SELECT generated_kind, generated_source_id FROM tasks WHERE id = ?')
        .get(id) as { generated_kind: string | null; generated_source_id: string | null };

    it('carries each old column onto the kind that replaced it', () => {
      legacy('cook', 'meal_entry_id', 'm-1');
      legacy('grocery', 'grocery_item_id', 'g-1');
      legacy('leftover', 'leftover_id', 'lo-1');

      initDatabase();

      expect(generated('cook')).toEqual({ generated_kind: 'mealCook', generated_source_id: 'm-1' });
      expect(generated('grocery')).toEqual({ generated_kind: 'groceryUseUp', generated_source_id: 'g-1' });
      expect(generated('leftover')).toEqual({ generated_kind: 'leftoverUseUp', generated_source_id: 'lo-1' });
    });

    it('recognises the nudge by the link it used to be keyed on, with no source', () => {
      legacy('nudge', 'link_url', 'dundundun://mealplan');

      initDatabase();

      expect(generated('nudge')).toEqual({
        generated_kind: 'mealPlanNudge',
        generated_source_id: null,
      });
    });

    it('leaves a task nobody generated alone', () => {
      legacy('typed', 'link_url', 'https://example.com');

      initDatabase();

      expect(generated('typed')).toEqual({ generated_kind: null, generated_source_id: null });
    });

    it('is a no-op on a second run, and does not overwrite a row already stamped', () => {
      legacy('cook', 'meal_entry_id', 'm-1');
      initDatabase();
      // The user has since deleted the cook task and the row was reused for a
      // different generator — a contrived case, but it's what "guarded on NULL"
      // is protecting: the backfill must never rewrite a live answer.
      mockRawDb
        .prepare("UPDATE tasks SET generated_kind = 'leftoverUseUp', generated_source_id = 'lo-9' WHERE id = 'cook'")
        .run();

      initDatabase();

      expect(generated('cook')).toEqual({ generated_kind: 'leftoverUseUp', generated_source_id: 'lo-9' });
    });
  });
});

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

describe('dbUpdateTask given the row as it was', () => {
  const done = { completed: true, completedAt: '2025-01-05T09:00:00.000Z', streakCount: 4, tags: ['home'] };

  it('pairs every column it can write with a value', () => {
    const shape = taskUpdateShape(makeTask());
    expect(shape.columns).toBe(shape.values);
  });

  it('leaves the row the same as writing all of it', () => {
    const narrow = makeTask({ id: 'narrow' });
    const whole = makeTask({ id: 'whole' });
    dbInsertTask(narrow);
    dbInsertTask(whole);
    dbUpdateTask({ ...narrow, ...done }, narrow);
    dbUpdateTask({ ...whole, ...done });
    const byId = new Map(dbGetAllTasks().map(t => [t.id, t]));
    expect({ ...byId.get('narrow')!, id: '', updatedAt: null }).toEqual({ ...byId.get('whole')!, id: '', updatedAt: null });
    expect(byId.get('narrow')!.completed).toBe(true);
    expect(byId.get('narrow')!.tags).toEqual(['home']);
  });

  it('writes only the columns that differ', () => {
    const task = makeTask({ id: 't1', notes: 'as loaded' });
    dbInsertTask(task);
    // The stored row moves on without this copy hearing of it.
    dbUpdateTask({ ...task, notes: 'changed since' });
    dbUpdateTask({ ...task, completed: true }, task);
    const stored = dbGetAllTasks().find(t => t.id === 't1')!;
    expect(stored.completed).toBe(true);
    expect(stored.notes).toBe('changed since');
  });
});

// A rule's "already judged this day" mark is a row of its own, so two phones
// spending marks on different rules (or days) both keep theirs through sync,
// where one JSON list of rules let the later write drop the other's.
describe('daily-target change records', () => {
  const kinds = (id: string) =>
    (mockRawDb.prepare('SELECT kind FROM quota_changes WHERE task_id = ? ORDER BY at, id').all(id) as { kind: string }[]).map(r => r.kind);

  it('writes nothing for a target nobody has logged yet', () => {
    dbInsertTask(makeTask({ id: 'w', targetCount: 8 }));
    expect(kinds('w')).toEqual([]);
  });

  it('starts a tap from the row\'s own count, and a tap\'s own write adds no set', () => {
    const task = makeTask({ id: 'w', targetCount: 8, progressCount: 2 });
    dbInsertTask(task);
    expect(kinds('w')).toEqual(['set']);
    mockRawDb.prepare('DELETE FROM quota_changes').run();

    const at = '2026-12-03T09:00:00.000Z';
    dbLogQuotaTap('w', at, 0);
    dbUpdateTask({ ...task, progressCount: 3, quotaTapTimes: [at] }, task);
    expect(kinds('w')).toEqual(['set', 'tap']);
    expect(dbQuotaTally('w')).toEqual({ progressCount: 3, streakCount: 0, tapTimes: [at] });
  });

  it('records a count put somewhere outright as a set, with or without the row before', () => {
    const task = makeTask({ id: 'w', targetCount: 8 });
    dbInsertTask(task);
    dbLogQuotaTap('w', '2026-12-03T09:00:00.000Z', 0);
    const tapped = { ...task, progressCount: 1, quotaTapTimes: ['2026-12-03T09:00:00.000Z'] };
    dbUpdateTask(tapped, task);

    dbUpdateTask({ ...tapped, progressCount: 0, quotaTapTimes: [] });
    expect(dbQuotaTally('w')!.progressCount).toBe(0);
    expect(kinds('w')).toEqual(['set', 'tap', 'set']);
  });

  it('writes no set for an edit that leaves the count alone', () => {
    const task = makeTask({ id: 'w', targetCount: 8, progressCount: 2 });
    dbInsertTask(task);
    dbUpdateTask({ ...task, title: 'Water, still' }, task);
    dbUpdateTask({ ...task, title: 'Water, again' });
    expect(kinds('w')).toEqual(['set']);
  });

  it('undoes the latest tap under an id derived from it', () => {
    dbInsertTask(makeTask({ id: 'w', targetCount: 8 }));
    const first = dbLogQuotaTap('w', '2026-12-03T09:00:00.000Z', 0);
    const second = dbLogQuotaTap('w', '2026-12-03T10:00:00.000Z', 0);
    expect(dbUndoQuotaTap('w', '2026-12-03T11:00:00.000Z', 0)).toBe(second);
    expect(dbUndoQuotaTap('w', '2026-12-03T11:01:00.000Z', 0)).toBe(first);
    expect(dbUndoQuotaTap('w', '2026-12-03T11:02:00.000Z', 0)).toBeNull();
    expect(dbQuotaTally('w')!.progressCount).toBe(0);
  });

  it('recounts a task when only a peer\'s tap arrives, and reports it as a changed task', () => {
    const task = makeTask({ id: 'w', targetCount: 8 });
    dbInsertTask(task);
    const at = '2026-12-03T09:00:00.000Z';
    dbLogQuotaTap('w', at, 0);
    dbUpdateTask({ ...task, progressCount: 1, quotaTapTimes: [at] }, task);
    const stampBefore = (mockRawDb.prepare("SELECT updated_at FROM tasks WHERE id = 'w'").get() as { updated_at: string }).updated_at;

    const report = dbApplySyncChanges({
      format: SYNC_FORMAT,
      deviceId: 'peer',
      since: null,
      until: '2030-01-01T00:00:00.000Z',
      tables: {
        quota_changes: [{
          id: 'peer-tap', task_id: 'w', kind: 'tap', count: 1, streak: 0, tap_times: null, undoes: null,
          at: '2026-12-03T09:30:00.000Z', updated_at: '2026-12-03T09:30:00.000Z',
        }],
      },
      deletions: [],
    });

    const row = mockRawDb.prepare("SELECT progress_count, updated_at FROM tasks WHERE id = 'w'").get() as { progress_count: number; updated_at: string };
    expect(row.progress_count).toBe(2);
    // A recount is no edit of this device's, so the row keeps its stamp.
    expect(row.updated_at).toBe(stampBefore);
    expect(report.quotaTallied).toEqual(['w']);
    expect(report.taskIds).toContain('w');
    expect(report.changedTables).toContain('tasks');
  });

  it('prunes the rows of a task that is gone or finished before the cutoff', () => {
    dbInsertTask(makeTask({ id: 'open', targetCount: 8 }));
    dbInsertTask(makeTask({ id: 'done', targetCount: 8, completed: true, completedAt: '2026-11-01T09:00:00.000Z' }));
    dbInsertTask(makeTask({ id: 'gone', targetCount: 8 }));
    for (const id of ['open', 'done', 'gone']) dbLogQuotaTap(id, '2026-11-01T08:00:00.000Z', 0);
    mockRawDb.prepare("DELETE FROM tasks WHERE id = 'gone'").run();

    dbPruneQuotaChanges('2026-11-20T00:00:00.000Z');
    expect(kinds('open')).toEqual(['set', 'tap']);
    expect(kinds('done')).toEqual([]);
    expect(kinds('gone')).toEqual([]);
  });
});

describe('running-count change records', () => {
  const changes = (field: string) =>
    mockRawDb.prepare("SELECT kind, amount, period FROM tally_changes WHERE tbl = 'tasks' AND row_key = 't' AND field = ? ORDER BY at, kind DESC, id")
      .all(field) as { kind: string; amount: number | null; period: string }[];

  it('records a move as the difference', () => {
    dbInsertTask(makeTask({ id: 't', postponeCount: 2 }));
    mockRawDb.prepare("UPDATE tasks SET postpone_count = 3 WHERE id = 't'").run();
    expect(changes('postpone_count')).toEqual([{ kind: 'set', amount: 2, period: '' }, { kind: 'add', amount: 1, period: '' }]);
  });

  it('starts a count that has no records from its old value, under an id every device derives alike', () => {
    dbInsertTask(makeTask({ id: 't', postponeCount: 2 }));
    mockRawDb.prepare('DELETE FROM tally_changes').run();
    mockRawDb.prepare("UPDATE tasks SET postpone_count = 3 WHERE id = 't'").run();
    expect(changes('postpone_count')).toEqual([{ kind: 'set', amount: 2, period: '' }, { kind: 'add', amount: 1, period: '' }]);
    expect(mockRawDb.prepare("SELECT id, at FROM tally_changes WHERE kind = 'set'").get())
      .toEqual({ id: 'tally-base:tasks:t:postpone_count:', at: '1970-01-01T00:00:00.000Z' });
  });

  it('records a new row only when it holds something', () => {
    dbInsertTask(makeTask({ id: 't' }));
    expect(changes('postpone_count')).toEqual([]);
    expect(changes('supply_count')).toEqual([]);
  });

  it('starts a new day\'s count from a zero every device shares', () => {
    dbInsertTask(makeTask({ id: 't', slipCount: 2, slipDate: '2026-12-02' }));
    mockRawDb.prepare("UPDATE tasks SET slip_count = 1, slip_date = '2026-12-03' WHERE id = 't'").run();
    const ids = mockRawDb.prepare("SELECT id FROM tally_changes WHERE field = 'slip_count' AND period = '2026-12-03' AND kind = 'set'").all() as { id: string }[];
    expect(ids).toEqual([{ id: 'tally-base:tasks:t:slip_count:2026-12-03' }]);
    expect(changes('slip_count').filter(c => c.period === '2026-12-03')).toEqual([
      { kind: 'set', amount: 0, period: '2026-12-03' },
      { kind: 'add', amount: 1, period: '2026-12-03' },
    ]);
  });

  it('records nothing for a restore', () => {
    dbInsertTask(makeTask({ id: 't' }));
    const row = mockRawDb.prepare("SELECT * FROM tasks WHERE id = 't'").get() as Record<string, unknown>;
    dbReplaceAllData({ tasks: [{ ...row, postpone_count: 4 }] as never });
    expect(changes('postpone_count')).toEqual([]);
  });

  it('prunes the records of rows gone and those before a later set', () => {
    dbInsertTask(makeTask({ id: 't', postponeCount: 2 }));
    dbInsertTask(makeTask({ id: 'gone', postponeCount: 2 }));
    mockRawDb.prepare("UPDATE tasks SET postpone_count = 3 WHERE id = 't'").run();
    mockRawDb.prepare("UPDATE tasks SET supply_count = 5 WHERE id = 't'").run();
    mockRawDb.prepare("DELETE FROM tasks WHERE id = 'gone'").run();

    dbPruneTallyChanges('2999-01-01T00:00:00.000Z');
    expect(mockRawDb.prepare("SELECT COUNT(*) AS n FROM tally_changes WHERE row_key = 'gone'").get()).toEqual({ n: 0 });
    expect(changes('postpone_count').map(c => c.kind)).toEqual(['set', 'add']);

    // A set to none supersedes what came before it. The records carry the time of their write, and a later set only supersedes
    // an earlier one with a strictly greater time, so the first is dated back rather than left to a clock that can tick once.
    mockRawDb.prepare("UPDATE tally_changes SET at = '2000-01-01T00:00:00.000Z' WHERE row_key = 't' AND field = 'supply_count'").run();
    mockRawDb.prepare("UPDATE tasks SET supply_count = NULL WHERE id = 't'").run();
    dbPruneTallyChanges('2999-01-01T00:00:00.000Z');
    expect(changes('supply_count')).toEqual([{ kind: 'set', amount: null, period: '' }]);
  });
});

describe('rule day marks', () => {
  it('spends a mark once, per list, rule, kind and day', () => {
    expect(dbRuleMarkSpent('weather', 'r1', 'fired', '2026-10-04')).toBe(false);
    dbSpendRuleMark('weather', 'r1', 'fired', '2026-10-04');
    dbSpendRuleMark('weather', 'r1', 'fired', '2026-10-04');
    expect(dbRuleMarkSpent('weather', 'r1', 'fired', '2026-10-04')).toBe(true);
    expect(dbRuleMarkSpent('weather', 'r1', 'ahead', '2026-10-04')).toBe(false);
    expect(dbRuleMarkSpent('weather', 'r1', 'fired', '2026-10-05')).toBe(false);
    expect(dbRuleMarkSpent('health', 'r1', 'fired', '2026-10-04')).toBe(false);
  });

  it('clears one rule\'s marks, of one kind or all of them', () => {
    dbSpendRuleMark('weather', 'r1', 'fired', '2026-10-04');
    dbSpendRuleMark('weather', 'r1', 'ahead', '2026-10-05');
    dbSpendRuleMark('weather', 'r2', 'fired', '2026-10-04');

    dbClearRuleMarks('weather', 'r1', 'ahead');
    expect(dbRuleMarkSpent('weather', 'r1', 'ahead', '2026-10-05')).toBe(false);
    expect(dbRuleMarkSpent('weather', 'r1', 'fired', '2026-10-04')).toBe(true);

    dbClearRuleMarks('weather', 'r1');
    expect(dbRuleMarkSpent('weather', 'r1', 'fired', '2026-10-04')).toBe(false);
    expect(dbRuleMarkSpent('weather', 'r2', 'fired', '2026-10-04')).toBe(true);
  });

  it('prunes days before the cutoff and keeps the rest', () => {
    dbSpendRuleMark('screenTime', 'r1', 'fired', '2026-09-30');
    dbSpendRuleMark('screenTime', 'r1', 'fired', '2026-10-01');
    dbPruneRuleMarks('2026-10-01');
    expect(dbRuleMarkSpent('screenTime', 'r1', 'fired', '2026-09-30')).toBe(false);
    expect(dbRuleMarkSpent('screenTime', 'r1', 'fired', '2026-10-01')).toBe(true);
  });

  it('carries the marks the rule lists held over into rows, once', () => {
    dbSetSetting('weatherRules', JSON.stringify([
      { id: 'w1', lastFiredDayKey: '2026-10-04', lastAheadDayKey: '2026-10-05' },
      { id: 'w2', lastFiredDayKey: null },
    ]));
    dbSetSetting('healthRules', JSON.stringify([{ id: 'h1', lastFiredDayKey: '2026-10-04' }]));
    dbSetSetting('blockOfferRules', 'not json');
    dbSetSetting('rule_day_marks_backfill_done', '');

    initDatabase();

    expect(dbRuleMarkSpent('weather', 'w1', 'fired', '2026-10-04')).toBe(true);
    expect(dbRuleMarkSpent('weather', 'w1', 'ahead', '2026-10-05')).toBe(true);
    expect(dbRuleMarkSpent('weather', 'w2', 'fired', '2026-10-04')).toBe(false);
    expect(dbRuleMarkSpent('health', 'h1', 'fired', '2026-10-04')).toBe(true);

    // Flagged: a mark cleared afterwards is not put back by the next launch.
    dbClearRuleMarks('weather', 'w1');
    initDatabase();
    expect(dbRuleMarkSpent('weather', 'w1', 'fired', '2026-10-04')).toBe(false);
  });
});

// Each rule is a row (`rules`), so an edit to one rule never restamps another:
// two phones editing different rules keep both through sync.
describe('rule rows', () => {
  const stampOf = (list: string, id: string) =>
    (mockRawDb.prepare('SELECT updated_at FROM rules WHERE list = ? AND id = ?').get(list, id) as { updated_at: string } | undefined)?.updated_at;
  const setStamp = (list: string, id: string, stamp: string) =>
    mockRawDb.prepare('UPDATE rules SET updated_at = ? WHERE list = ? AND id = ?').run(stamp, list, id);
  const ids = (list: Parameters<typeof dbGetRuleBodies>[0]) => dbGetRuleBodies(list).map(r => (r as { id: string }).id);

  it('saves a list, and reads it back in order', () => {
    dbSaveRuleList('weather', [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]);
    expect(dbGetRuleBodies('weather')).toEqual([{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]);
    expect(dbGetRuleBodies('title')).toEqual([]);
    expect(dbRuleListStarted('weather')).toBe(true);
  });

  it('rewrites only the rule that changed, and deletes the one that went', () => {
    dbSaveRuleList('health', [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }]);
    setStamp('health', 'a', '2026-01-01T00:00:00.000Z');
    setStamp('health', 'b', '2026-01-01T00:00:00.000Z');

    dbSaveRuleList('health', [{ id: 'a', title: 'A' }, { id: 'b', title: 'B, edited' }]);

    expect(stampOf('health', 'a')).toBe('2026-01-01T00:00:00.000Z');
    expect(stampOf('health', 'b')).not.toBe('2026-01-01T00:00:00.000Z');
    expect(ids('health')).toEqual(['a', 'b']);
  });

  it('puts a rule added mid-list between its neighbours, and keeps a kept rule\'s place', () => {
    dbSaveRuleList('title', [{ id: 'a' }, { id: 'c' }]);
    dbSaveRuleList('title', [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    expect(ids('title')).toEqual(['a', 'b', 'c', 'd']);
    // An undo putting a deleted rule back returns it where it was.
    dbSaveRuleList('title', [{ id: 'a' }, { id: 'c' }, { id: 'd' }]);
    dbSaveRuleList('title', [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    expect(ids('title')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('seeds defaults with the oldest stamp, and never over a rule already there', () => {
    dbSaveRuleList('event', [{ id: 'default-event-flight', title: 'Edited here' }]);
    dbSeedRuleList('screenTime', [{ id: 'default-screentime-30', title: 'Take a walk' }]);
    dbSeedRuleList('event', [{ id: 'default-event-flight', title: 'Pack a bag' }, { id: 'default-event-dentist', title: 'Bring insurance card' }]);

    expect(stampOf('screenTime', 'default-screentime-30')).toBe('1970-01-01T00:00:00.000Z');
    expect(dbGetRuleBodies('event')).toEqual([
      { id: 'default-event-flight', title: 'Edited here' },
      { id: 'default-event-dentist', title: 'Bring insurance card' },
    ]);
  });

  it('copies each JSON list into rows once, with the stamp the list was saved with', () => {
    dbSetSetting('weatherRules', JSON.stringify([{ id: 'w1', title: 'Umbrella' }]));
    dbSetSetting('titleRules', '[]');
    mockRawDb.prepare("UPDATE settings SET updated_at = '2026-03-01T00:00:00.000Z' WHERE key = 'weatherRules'").run();
    dbSetSetting('rule_rows_migration_done', '');

    initDatabase();

    expect(dbGetRuleBodies('weather')).toEqual([{ id: 'w1', title: 'Umbrella' }]);
    expect(stampOf('weather', 'w1')).toBe('2026-03-01T00:00:00.000Z');
    // An emptied list counts as started, so its defaults aren't seeded over it.
    expect(dbRuleListStarted('title')).toBe(true);
    expect(dbRuleListStarted('health')).toBe(false);

    // Flagged: a rule deleted afterwards is not copied back by the next launch.
    dbSaveRuleList('weather', []);
    initDatabase();
    expect(dbGetRuleBodies('weather')).toEqual([]);
  });

  it('rebuilds the rows from a backup taken before rules had a table', () => {
    dbSaveRuleList('weather', [{ id: 'now', title: 'Here now' }]);
    const tables = dbExportTables();
    delete (tables as Record<string, unknown>).rules;
    tables.settings = [
      ...tables.settings.filter(r => r.key !== 'weatherRules'),
      { key: 'weatherRules', value: JSON.stringify([{ id: 'old', title: 'From the backup' }]) },
    ];

    dbReplaceAllData(tables);

    expect(dbGetRuleBodies('weather')).toEqual([{ id: 'old', title: 'From the backup' }]);
  });
});

describe('dbGetSetting / dbSetSetting', () => {
  it('returns null for a missing key', () => {
    expect(dbGetSetting('nonexistent')).toBeNull();
  });

  it('stores and retrieves a value', () => {
    dbSetSetting('theme', 'dark');
    expect(dbGetSetting('theme')).toBe('dark');
  });

  it('overwrites an existing value (INSERT OR REPLACE semantics)', () => {
    dbSetSetting('theme', 'light');
    dbSetSetting('theme', 'dark');
    expect(dbGetSetting('theme')).toBe('dark');
  });

  it('stores multiple independent keys', () => {
    dbSetSetting('a', '1');
    dbSetSetting('b', '2');
    expect(dbGetSetting('a')).toBe('1');
    expect(dbGetSetting('b')).toBe('2');
  });
});

describe('dbGetAllSettings', () => {
  it('returns every stored key in one read', () => {
    dbSetSetting('a', '1');
    dbSetSetting('b', '2');
    const all = dbGetAllSettings();
    expect(all.get('a')).toBe('1');
    expect(all.get('b')).toBe('2');
  });

  it('agrees with dbGetSetting on a missing key', () => {
    expect(dbGetAllSettings().get('nonexistent')).toBeUndefined();
    expect(dbGetSetting('nonexistent')).toBeNull();
  });

  // A Map rather than an object literal, so a stored key that happens to name
  // something on Object.prototype reads as absent rather than as a function.
  it('does not answer for keys it never stored', () => {
    expect(dbGetAllSettings().get('constructor')).toBeUndefined();
    dbSetSetting('constructor', 'stored');
    expect(dbGetAllSettings().get('constructor')).toBe('stored');
  });
});

// ---------------------------------------------------------------------------
// Tasks — CRUD
// ---------------------------------------------------------------------------

describe('dbGetAllTasks', () => {
  it('returns an empty array when no tasks exist', () => {
    expect(dbGetAllTasks()).toEqual([]);
  });

  it('returns tasks ordered by sort_order ASC then created_at ASC', () => {
    dbInsertTask(makeTask({ id: 'a', sortOrder: 2, createdAt: '2025-01-01T00:00:00.000Z' }));
    dbInsertTask(makeTask({ id: 'b', sortOrder: 1, createdAt: '2025-01-02T00:00:00.000Z' }));
    dbInsertTask(makeTask({ id: 'c', sortOrder: 1, createdAt: '2025-01-01T00:00:00.000Z' }));
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('dbInsertTask + rowToTask round-trip', () => {
  it('returns a task with all scalar fields intact', () => {
    const task = makeTask({ id: 't1', title: 'My Task', notes: 'some notes', sortOrder: 5 });
    dbInsertTask(task);
    const [result] = dbGetAllTasks();
    expect(result.id).toBe('t1');
    expect(result.title).toBe('My Task');
    expect(result.notes).toBe('some notes');
    expect(result.sortOrder).toBe(5);
  });

  it('round-trips slotIn as three states, and its marks, through insert and update', () => {
    dbInsertTask(makeTask({ id: 'slot', slotIn: null }));
    expect(dbGetAllTasks()[0].slotIn).toBeNull();
    dbUpdateTask({ ...dbGetAllTasks()[0], slotIn: false });
    expect(dbGetAllTasks()[0].slotIn).toBe(false);
    dbUpdateTask({ ...dbGetAllTasks()[0], slotIn: true, slotDecidedOn: '2026-10-19', slotWaitingSince: '2026-10-15' });
    const [t] = dbGetAllTasks();
    expect(t.slotIn).toBe(true);
    expect(t.slotDecidedOn).toBe('2026-10-19');
    expect(t.slotWaitingSince).toBe('2026-10-15');
  });

  it('round-trips projectId', () => {
    dbInsertTask(makeTask({ id: 'proj', projectId: 'project-1' }));
    const [t] = dbGetAllTasks();
    expect(t.projectId).toBe('project-1');
  });

  it('round-trips estimatedMinutes (precise time estimate)', () => {
    dbInsertTask(makeTask({ id: 'est', estimatedMinutes: 75 }));
    const [t] = dbGetAllTasks();
    expect(t.estimatedMinutes).toBe(75);
  });

  it('returns null estimatedMinutes when unset', () => {
    dbInsertTask(makeTask({ id: 'noest' }));
    const [t] = dbGetAllTasks();
    expect(t.estimatedMinutes).toBeNull();
  });

  it('round-trips reminderOffsetDays through both insert and update', () => {
    const task = makeTask({ id: 'rem-offset', reminderOffsetDays: 2 });
    dbInsertTask(task);
    expect(dbGetAllTasks()[0].reminderOffsetDays).toBe(2);

    dbUpdateTask({ ...task, reminderOffsetDays: 5 });
    expect(dbGetAllTasks()[0].reminderOffsetDays).toBe(5);
  });

  it('returns null reminderOffsetDays when unset', () => {
    dbInsertTask(makeTask({ id: 'no-rem-offset' }));
    const [t] = dbGetAllTasks();
    expect(t.reminderOffsetDays).toBeNull();
  });

  it('round-trips reminderTracksVisibility through both insert and update', () => {
    const task = makeTask({ id: 'rem-visibility', reminderTracksVisibility: true });
    dbInsertTask(task);
    expect(dbGetAllTasks()[0].reminderTracksVisibility).toBe(true);

    dbUpdateTask({ ...task, reminderTracksVisibility: false });
    expect(dbGetAllTasks()[0].reminderTracksVisibility).toBe(false);
  });

  it('defaults reminderTracksVisibility to false when unset', () => {
    dbInsertTask(makeTask({ id: 'no-rem-visibility' }));
    const [t] = dbGetAllTasks();
    expect(t.reminderTracksVisibility).toBe(false);
  });

  it('round-trips a daily target and its unit', () => {
    dbInsertTask(makeTask({ id: 'quota', targetCount: 12, progressCount: 5, targetUnit: '8oz glasses' }));
    const [t] = dbGetAllTasks();
    expect(t.targetCount).toBe(12);
    expect(t.progressCount).toBe(5);
    expect(t.targetUnit).toBe('8oz glasses');
  });

  it('round-trips a health target', () => {
    dbInsertTask(makeTask({ id: 'health', healthMetric: 'steps', healthTarget: 8000 }));
    const [t] = dbGetAllTasks();
    expect(t.healthMetric).toBe('steps');
    expect(t.healthTarget).toBe(8000);
  });

  it('round-trips whether a ring task follows the Fitness goal, on insert and update', () => {
    dbInsertTask(makeTask({ id: 'follow', healthMetric: 'standHours', healthTarget: 12, healthFollowGoal: true }));
    dbInsertTask(makeTask({ id: 'follow2', healthMetric: 'standHours', healthTarget: 12 }));
    dbUpdateTask(makeTask({ id: 'follow2', healthMetric: 'standHours', healthTarget: 12, healthFollowGoal: true }));
    const read = new Map(dbGetAllTasks().map(t => [t.id, t.healthFollowGoal]));
    expect(read.get('follow')).toBe(true);
    expect(read.get('follow2')).toBe(true);
    dbInsertTask(makeTask({ id: 'plain' }));
    expect(dbGetAllTasks().find(t => t.id === 'plain')!.healthFollowGoal).toBe(false);
  });

  it('round-trips each Activity ring metric', () => {
    for (const metric of ['exerciseMinutes', 'activeEnergyKcal', 'standHours'] as const) {
      dbInsertTask(makeTask({ id: `ring-${metric}`, healthMetric: metric, healthTarget: 10 }));
    }
    const read = new Map(dbGetAllTasks().map(t => [t.id, t.healthMetric]));
    expect(read.get('ring-exerciseMinutes')).toBe('exerciseMinutes');
    expect(read.get('ring-activeEnergyKcal')).toBe('activeEnergyKcal');
    expect(read.get('ring-standHours')).toBe('standHours');
  });

  it('round-trips a health target through an update', () => {
    // The insert and the update bind their columns separately, so a pair that
    // saves on create and vanishes on edit is a real and invisible failure.
    dbInsertTask(makeTask({ id: 'health2' }));
    dbUpdateTask(makeTask({ id: 'health2', healthMetric: 'sleepHours', healthTarget: 8 }));
    const [t] = dbGetAllTasks();
    expect(t.healthMetric).toBe('sleepHours');
    expect(t.healthTarget).toBe(8);
  });

  it('reads a task with no health target as having none', () => {
    dbInsertTask(makeTask({ id: 'plain' }));
    const [t] = dbGetAllTasks();
    expect(t.healthMetric).toBeNull();
    expect(t.healthTarget).toBeNull();
  });

  it('reads an unrecognised metric as no target rather than as a broken one', () => {
    // A column holding something this build doesn't understand would otherwise
    // produce a task whose readiness nothing can compute.
    dbInsertTask(makeTask({ id: 'odd' }));
    mockRawDb.prepare("UPDATE tasks SET health_metric='heartRate', health_target=60 WHERE id='odd'").run();
    const [t] = dbGetAllTasks();
    expect(t.healthMetric).toBeNull();
  });

  it('round-trips a completion timer', () => {
    dbInsertTask(makeTask({ id: 'timer1', completionTimerMinutes: 120 }));
    const [t] = dbGetAllTasks();
    expect(t.completionTimerMinutes).toBe(120);
  });

  it('round-trips a completion timer through an update', () => {
    dbInsertTask(makeTask({ id: 'timer2' }));
    dbUpdateTask(makeTask({ id: 'timer2', completionTimerMinutes: 30 }));
    const [t] = dbGetAllTasks();
    expect(t.completionTimerMinutes).toBe(30);
  });

  it('reads a task with no completion timer as having none', () => {
    dbInsertTask(makeTask({ id: 'timer3' }));
    const [t] = dbGetAllTasks();
    expect(t.completionTimerMinutes).toBeNull();
  });

  it('round-trips a mission through insert and update', () => {
    dbInsertTask(makeTask({ id: 'push1', mission: { kind: 'pushups', count: 20 } }));
    expect(dbGetAllTasks()[0].mission).toEqual({ kind: 'pushups', count: 20 });
    dbUpdateTask(makeTask({ id: 'push1', mission: null }));
    expect(dbGetAllTasks()[0].mission).toBeNull();
  });

  it('round-trips a task alarm’s ringtone, and reads an unknown one as the default', () => {
    dbInsertTask(makeTask({ id: 'tone1', alarmSound: 'beacon' }));
    expect(dbGetAllTasks()[0].alarmSound).toBe('beacon');
    dbUpdateTask(makeTask({ id: 'tone1', alarmSound: 'kazoo' }));
    expect(dbGetAllTasks()[0].alarmSound).toBeNull();
  });

  it('round-trips a task’s template link, and clears it', () => {
    dbInsertTask(makeTask({ id: 'tl1', templateId: 'tpl-packing' }));
    expect(dbGetAllTasks().find((t) => t.id === 'tl1')?.templateId).toBe('tpl-packing');
    dbUpdateTask(makeTask({ id: 'tl1', templateId: null }));
    expect(dbGetAllTasks().find((t) => t.id === 'tl1')?.templateId).toBeNull();
  });

  it('round-trips a task alarm’s sound pool, and reads fewer than two as none', () => {
    dbInsertTask(makeTask({ id: 'pool1', alarmSoundPool: ['chime', 'rise'] }));
    expect(dbGetAllTasks()[0].alarmSoundPool).toEqual(['chime', 'rise']);
    dbUpdateTask(makeTask({ id: 'pool1', alarmSoundPool: ['chime'] }));
    expect(dbGetAllTasks()[0].alarmSoundPool).toEqual([]);
  });

  it('round-trips an alarm, and deletes it', () => {
    const alarm = {
      id: 'al1', label: 'Wake up', hour: 7, minute: 30, repeatDays: [1, 3, 5], fireAt: null, enabled: true,
      mission: { kind: 'pushups' as const, count: 15 }, savedFocusId: 'fs1', quick: false, armedAt: '2026-10-14T07:00:00.000Z',
      missionDoneAt: null, missionGaveUp: false, sound: 'custom:snd1',
      soundPool: ['custom:snd1', 'chime'], soundRolledAt: '2026-10-14T07:00:00.000Z',
      override: { date: '2026-10-26', hour: 6, minute: 30 },
      skippedOn: '2026-10-28',
      message: { text: 'Bring the passport', detail: null, date: '2026-10-26' },
      createdAt: '2026-10-14T07:00:00.000Z',
    };
    dbSaveAlarm(alarm);
    expect(dbGetAlarms()).toEqual([alarm]);
    dbSaveAlarm({ ...alarm, enabled: false, missionGaveUp: true, missionDoneAt: '2026-10-15T07:05:00.000Z' });
    expect(dbGetAlarms()[0]).toMatchObject({ enabled: false, missionGaveUp: true });
    dbSaveAlarm({ ...alarm, sound: null, soundPool: [], soundRolledAt: null, override: null, skippedOn: null });
    expect(dbGetAlarms()[0]).toMatchObject({ sound: null, soundPool: [], soundRolledAt: null, override: null, skippedOn: null });
    dbDeleteAlarm('al1');
    expect(dbGetAlarms()).toEqual([]);
  });

  it('returns null targetUnit when unset', () => {
    dbInsertTask(makeTask({ id: 'nounit', targetCount: 12 }));
    const [t] = dbGetAllTasks();
    expect(t.targetUnit).toBeNull();
  });

  it('deserialises boolean columns back to JS booleans', () => {
    dbInsertTask(
      makeTask({
        id: 'bools',
        completed: true,
        completedAt: '2025-06-10T10:00:00.000Z',
        pinned: true,
        recurrenceFromCompletion: true,
        supplyCount: null,
        supplyUnit: null,
        supplyRefillCount: null,
        supplyReorderAt: 1,
        supplyLeadDays: null,
        supplyDeclinedAtCount: null,
        supplyGroceryItemId: null,
        targetCount: null,
        targetUnit: null,
        allowOvershoot: false,
        quotaIntervalMinutes: null,
        quotaReminders: false,
        quotaCountdownSeconds: null,
        quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false,
        progressCount: 0,
        chainEnabled: true,
        vacationPause: true,
      }),
    );
    const [t] = dbGetAllTasks();
    expect(t.completed).toBe(true);
    expect(t.pinned).toBe(true);
    expect(t.recurrenceFromCompletion).toBe(true);
    expect(t.chainEnabled).toBe(true);
    expect(t.vacationPause).toBe(true);
  });

  it('deserialises false boolean columns correctly', () => {
    dbInsertTask(makeTask({ id: 'falsy' }));
    const [t] = dbGetAllTasks();
    expect(t.completed).toBe(false);
    expect(t.pinned).toBe(false);
    expect(t.recurrenceFromCompletion).toBe(false);
    expect(t.chainEnabled).toBe(false);
    expect(t.vacationPause).toBe(false);
  });

  it('deserialises JSON array columns (tags, recurrenceDays, chainItems)', () => {
    const tags = ['work', 'urgent'];
    const recurrenceDays = [1, 3, 5];
    const chainItems = [
      {
        id: 'ci', title: 'Item A', estimatedMinutes: null, deliverableKind: null,
        deliverableDatesNextStep: false,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
    ];
    dbInsertTask(makeTask({ id: 'json', tags, recurrenceDays, chainItems }));
    const [t] = dbGetAllTasks();
    expect(t.tags).toEqual(tags);
    expect(t.recurrenceDays).toEqual(recurrenceDays);
    expect(t.chainItems).toEqual(chainItems);
  });

  it("round-trips a chain step's question and its dates-next-step flag", () => {
    // Both ride inside the cycle_items JSON rather than columns of their own,
    // so the round trip is what proves parseChainItems and the serializer
    // agree about them.
    const chainItems = [
      {
        id: 'book', title: 'Book haircut', estimatedMinutes: null,
        deliverableKind: 'date' as const, deliverableDatesNextStep: true,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
      {
        id: 'get', title: 'Get haircut', estimatedMinutes: null,
        deliverableKind: null, deliverableDatesNextStep: false,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
    ];
    dbInsertTask(makeTask({ id: 'chain-q', chainEnabled: true, chainItems }));

    expect(dbGetAllTasks()[0].chainItems).toEqual(chainItems);
  });

  it("round-trips a chain step's own medication and dose", () => {
    // Rides inside the cycle_items JSON like the question above, so the round
    // trip is what proves parseChainItems and the serializer agree about it.
    const chainItems = [
      {
        id: 'am', title: 'Morning pills', estimatedMinutes: null,
        deliverableKind: null, deliverableDatesNextStep: false,
        medicationName: 'Levothyroxine', medicationAmount: 75, medicationUnit: 'mcg',
        linkUrl: null, notes: null,
      },
      {
        id: 'pm', title: 'Evening pills', estimatedMinutes: null,
        deliverableKind: null, deliverableDatesNextStep: false,
        medicationName: 'Magnesium', medicationAmount: 1, medicationUnit: 'tablet',
        linkUrl: null, notes: null,
      },
    ];
    dbInsertTask(makeTask({ id: 'chain-med', chainEnabled: true, chainItems }));

    expect(dbGetAllTasks()[0].chainItems).toEqual(chainItems);
  });

  it('round-trips the further medicines a task records, on insert and on update', () => {
    const extras = [
      { name: 'Thorne Vitamin C 500 mg', amount: 1, unit: 'capsule' },
      { name: 'Zinc', amount: null, unit: null },
    ];
    dbInsertTask(makeTask({
      id: 'med-extras', medicationName: 'Ritual Iron Bio Series', medicationAmount: 1, medicationUnit: 'capsule',
      medicationExtras: extras,
    }));
    expect(dbGetAllTasks().find(t => t.id === 'med-extras')?.medicationExtras).toEqual(extras);

    const stored = dbGetAllTasks().find(t => t.id === 'med-extras')!;
    dbUpdateTask({ ...stored, medicationExtras: [extras[1]] });
    expect(dbGetAllTasks().find(t => t.id === 'med-extras')?.medicationExtras).toEqual([extras[1]]);

    dbUpdateTask({ ...stored, medicationExtras: [] });
    expect(dbGetAllTasks().find(t => t.id === 'med-extras')?.medicationExtras).toBeUndefined();
  });

  it('reads no extras for a task with no main medicine, whatever the column holds', () => {
    dbInsertTask(makeTask({ id: 'med-none', medicationName: null, medicationExtras: [{ name: 'Zinc', amount: null, unit: null }] }));
    expect(dbGetAllTasks().find(t => t.id === 'med-none')?.medicationExtras).toBeUndefined();
  });

  it("round-trips a chain step's own link", () => {
    // Rides inside the cycle_items JSON like the fields above, so the round
    // trip is what proves parseChainItems and the serializer agree about it.
    const chainItems = [
      {
        id: 'email', title: 'Check email', estimatedMinutes: null,
        deliverableKind: null, deliverableDatesNextStep: false,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: 'googlegmail://', notes: null,
      },
      {
        id: 'cal', title: 'Check calendar', estimatedMinutes: null,
        deliverableKind: null, deliverableDatesNextStep: false,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
    ];
    dbInsertTask(makeTask({ id: 'chain-link', chainEnabled: true, chainItems }));

    expect(dbGetAllTasks()[0].chainItems).toEqual(chainItems);
  });

  it('round-trips chainStepOnSchedule through both insert and update', () => {
    dbInsertTask(makeTask({ id: 'rot', chainStepOnSchedule: true }));
    expect(dbGetAllTasks()[0].chainStepOnSchedule).toBe(true);
    // Both statements bind it positionally at the end of a long placeholder
    // list, so exercise the update path too — a misaligned parameter there
    // writes a neighbouring column's value instead of failing.
    dbUpdateTask({ ...dbGetAllTasks()[0], chainStepOnSchedule: false, title: 'Renamed' });
    const [t] = dbGetAllTasks();
    expect(t.chainStepOnSchedule).toBe(false);
    expect(t.title).toBe('Renamed');
  });

  it('round-trips pinnedOrder through both insert and update', () => {
    // Bound dead last in both statements — the newest column, and so the one
    // most likely to be left off one of the two placeholder lists. A
    // misalignment here writes allowOvershoot's value into pinned_order.
    dbInsertTask(makeTask({ id: 'po', pinned: true, pinnedOrder: 3 }));
    expect(dbGetAllTasks()[0].pinnedOrder).toBe(3);
    dbUpdateTask({ ...dbGetAllTasks()[0], pinnedOrder: 7, title: 'Renamed' });
    const [t] = dbGetAllTasks();
    expect(t.pinnedOrder).toBe(7);
    expect(t.title).toBe('Renamed');
    // The neighbour it would collide with if a placeholder were dropped.
    expect(t.allowOvershoot).toBe(false);
  });

  it('defaults pinnedOrder to 0 for a row written before the column existed', () => {
    // Straight to SQL, omitting pinned_order the way a build predating the
    // migration did — dbInsertTask always supplies it, so it can't reach this.
    // 0 is what makes the upgrade a no-op: pinnedTasks falls back to sortOrder
    // for ties, so an existing install's section reads exactly as it did.
    mockRawDb
      .prepare(
        'INSERT INTO tasks (id, title, notes, completed, created_at, tags, category, sort_order, pinned, priority, effort, recurrence_type, recurrence_interval, recurrence_days, recurrence_from_completion, streak_count, cycle_enabled, cycle_index, cycle_items, vacation_pause, previous_streak_count, progress_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run('legacy', 'Old row', '', 0, '2026-01-01T00:00:00.000Z', '[]', null, 1, 1, 0, 0, 'none', 1, '[]', 0, 0, 0, 0, '[]', 0, 0, 0);
    expect(dbGetAllTasks()[0].pinnedOrder).toBe(0);
  });

  it('round-trips followUpTaskDraft through both insert and update', () => {
    // A JSON blob bound positionally in the middle of both long placeholder
    // lists, so exercise the update path too — a misalignment there writes a
    // neighbouring column's value instead of failing.
    const draft = {
      notes: 'In the case pocket',
      category: 'Home',
      projectId: null,
      tags: ['upkeep'],
      priority: 2 as const,
      effort: 1 as const,
      difficulty: 'hard' as const,
      estimatedMinutes: 5,
      timeSegments: ['evening' as const],
      vacationPause: false,
      subtasks: [{ id: 's1', title: 'Wipe the strings' }],
    };
    dbInsertTask(makeTask({
      id: 'xd', followUpTaskEveryN: 4, followUpTaskTitle: 'Rosin', followUpTaskDraft: draft,
      followUpTaskSourceTitle: 'Practice violin', followUpTaskSourceId: 'violin-1',
    }));
    expect(dbGetAllTasks()[0].followUpTaskDraft).toEqual(draft);
    expect(dbGetAllTasks()[0].followUpTaskTitle).toBe('Rosin');
    expect(dbGetAllTasks()[0].followUpTaskSourceTitle).toBe('Practice violin');
    expect(dbGetAllTasks()[0].followUpTaskSourceId).toBe('violin-1');

    dbUpdateTask({ ...dbGetAllTasks()[0], followUpTaskDraft: { ...draft, notes: 'Moved' }, title: 'Renamed' });
    const [t] = dbGetAllTasks();
    expect(t.followUpTaskDraft?.notes).toBe('Moved');
    expect(t.title).toBe('Renamed');
    // The neighbours it would collide with if a placeholder were dropped.
    expect(t.followUpTaskTally).toBe(0);
    expect(t.followUpTaskEveryN).toBe(4);
    expect(t.followUpTaskSourceTitle).toBe('Practice violin');
    // extra_task_source_id sits at the very end of both column lists, so a
    // dropped or shifted placeholder there would misalign nothing else and
    // fail silently without its own assertion.
    expect(t.followUpTaskSourceId).toBe('violin-1');
  });

  it('reads a row written before the draft column as "just the title"', () => {
    // Which is exactly how every rule behaved before drafts existed — the
    // spawn falls back to the spawning task's own filing. dbInsertTask always
    // supplies the column, so this goes straight to SQL the way a build
    // predating the migration did.
    mockRawDb
      .prepare(
        'INSERT INTO tasks (id, title, notes, completed, created_at, tags, category, sort_order, pinned, priority, effort, recurrence_type, recurrence_interval, recurrence_days, recurrence_from_completion, streak_count, cycle_enabled, cycle_index, cycle_items, vacation_pause, previous_streak_count, progress_count, extra_task_every_n, extra_task_title) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run('legacy', 'Practice violin', '', 0, '2026-01-01T00:00:00.000Z', '[]', null, 1, 0, 0, 0, 'none', 1, '[]', 0, 0, 0, 0, '[]', 0, 0, 0, 4, 'Rosin the bow');
    const [t] = dbGetAllTasks();
    expect(t.followUpTaskTitle).toBe('Rosin the bow');
    expect(t.followUpTaskDraft).toBeNull();
  });

  it('round-trips phoneNumber through both insert and update', () => {
    // Bound last in both statements, same positional risk as
    // chainStepOnSchedule above — and stored verbatim, so the formatting has
    // to survive the trip too.
    dbInsertTask(makeTask({ id: 'ph', phoneNumber: '+44 20 7946 0018' }));
    expect(dbGetAllTasks()[0].phoneNumber).toBe('+44 20 7946 0018');
    dbUpdateTask({ ...dbGetAllTasks()[0], phoneNumber: '(555) 123-4567', title: 'Renamed' });
    const [t] = dbGetAllTasks();
    expect(t.phoneNumber).toBe('(555) 123-4567');
    expect(t.title).toBe('Renamed');
  });

  it('returns null phoneNumber when unset', () => {
    dbInsertTask(makeTask({ id: 'nophone' }));
    expect(dbGetAllTasks()[0].phoneNumber).toBeNull();
  });

  it('round-trips emailAddress through both insert and update', () => {
    dbInsertTask(makeTask({ id: 'em', emailAddress: 'first@example.com' }));
    expect(dbGetAllTasks()[0].emailAddress).toBe('first@example.com');
    dbUpdateTask({ ...dbGetAllTasks()[0], emailAddress: 'second@example.com', title: 'Renamed' });
    const [t] = dbGetAllTasks();
    expect(t.emailAddress).toBe('second@example.com');
    expect(t.title).toBe('Renamed');
  });

  it('returns null emailAddress when unset', () => {
    dbInsertTask(makeTask({ id: 'noemail' }));
    expect(dbGetAllTasks()[0].emailAddress).toBeNull();
  });

  it('deserialises timeSegments from a JSON array', () => {
    dbInsertTask(makeTask({ id: 'ts', timeSegments: ['morning', 'evening'] }));
    expect(dbGetAllTasks()[0].timeSegments).toEqual(['morning', 'evening']);
  });

  it('round-trips windowStart and windowEnd', () => {
    dbInsertTask(makeTask({ id: 'win', windowStart: '08:00', windowEnd: '13:00' }));
    const [t] = dbGetAllTasks();
    expect(t.windowStart).toBe('08:00');
    expect(t.windowEnd).toBe('13:00');
  });

  it('returns null windowStart/windowEnd when unset', () => {
    dbInsertTask(makeTask({ id: 'nowin' }));
    const [t] = dbGetAllTasks();
    expect(t.windowStart).toBeNull();
    expect(t.windowEnd).toBeNull();
  });

  it('stores empty timeSegments as NULL in the column', () => {
    dbInsertTask(makeTask({ id: 'nots' }));
    const row = mockRawDb
      .prepare('SELECT time_of_day FROM tasks WHERE id = ?')
      .get('nots') as { time_of_day: string | null };
    expect(row.time_of_day).toBeNull();
  });

  it('handles legacy single-string time_of_day format (non-JSON)', () => {
    dbInsertTask(makeTask({ id: 'legacy' }));
    mockRawDb.prepare("UPDATE tasks SET time_of_day = 'afternoon' WHERE id = 'legacy'").run();
    expect(dbGetAllTasks()[0].timeSegments).toEqual(['afternoon']);
  });

  it('returns null for all nullable optional fields when not set', () => {
    dbInsertTask(makeTask({ id: 'nulls' }));
    const [t] = dbGetAllTasks();
    expect(t.dueDate).toBeNull();
    expect(t.deadline).toBeNull();
    expect(t.deferUntil).toBeNull();
    expect(t.completedAt).toBeNull();
    expect(t.recurrenceEndDate).toBeNull();
    expect(t.recurrenceCount).toBeNull();
    expect(t.streakDate).toBeNull();
    expect(t.parentId).toBeNull();
    expect(t.reminderTime).toBeNull();
    expect(t.category).toBeNull();
    expect(t.previousOccurrenceId).toBeNull();
    expect(t.seriesDefaults).toBeNull();
  });

  it('round-trips previousOccurrenceId', () => {
    dbInsertTask(makeTask({ id: 'occurrence', previousOccurrenceId: 'original-task' }));
    const [t] = dbGetAllTasks();
    expect(t.previousOccurrenceId).toBe('original-task');
  });

  it('round-trips a dated series id and its repeat rule', () => {
    dbInsertTask(makeTask({ id: 'series-row', seriesId: 'set-1', seriesMonthDays: [10, 15], seriesRepeatMonths: 2 }));
    const [t] = dbGetAllTasks();
    expect(t.seriesId).toBe('set-1');
    expect(t.seriesMonthDays).toEqual([10, 15]);
    expect(t.seriesRepeatMonths).toBe(2);
  });

  it('defaults a task with no series to null / empty / 1', () => {
    dbInsertTask(makeTask({ id: 'plain-row' }));
    const [t] = dbGetAllTasks();
    expect(t.seriesId).toBeNull();
    expect(t.seriesMonthDays).toEqual([]);
    expect(t.seriesRepeatMonths).toBe(1);
  });

  it('round-trips seriesDefaults', () => {
    dbInsertTask(makeTask({ id: 'with-series-defaults', title: 'Edited', seriesDefaults: { title: 'Original' } }));
    const [t] = dbGetAllTasks();
    expect(t.seriesDefaults).toEqual({ title: 'Original' });
  });

  it('returns null seriesDefaults when unset', () => {
    dbInsertTask(makeTask({ id: 'no-series-defaults' }));
    const [t] = dbGetAllTasks();
    expect(t.seriesDefaults).toBeNull();
  });

  it('round-trips pendingImport through both insert and update', () => {
    const pending = {
      recurrenceType: 'daily' as const,
      recurrenceInterval: 1,
      recurrenceFromCompletion: true,
      supplyCount: null,
      supplyUnit: null,
      supplyRefillCount: null,
      supplyReorderAt: 1,
      supplyLeadDays: null,
      supplyDeclinedAtCount: null,
      supplyGroceryItemId: null,
      title: 'go running',
    };
    dbInsertTask(makeTask({ id: 'with-pending', pendingImport: pending }));
    expect(dbGetAllTasks()[0].pendingImport).toEqual(pending);

    // Applying or dismissing a suggestion clears it through dbUpdateTask, so
    // the update half has to carry the column too.
    dbUpdateTask(makeTask({ id: 'with-pending', pendingImport: null }));
    expect(dbGetAllTasks()[0].pendingImport).toBeNull();
  });

  it('returns null pendingImport when unset, as every pre-existing row is', () => {
    dbInsertTask(makeTask({ id: 'no-pending' }));
    expect(dbGetAllTasks()[0].pendingImport).toBeNull();
  });

  it('round-trips previousStreakCount and previousStreakDate', () => {
    dbInsertTask(makeTask({
      id: 'streaky',
      previousStreakCount: 4,
      previousStreakDate: '2025-06-09T00:00:00.000Z',
    }));
    const [t] = dbGetAllTasks();
    expect(t.previousStreakCount).toBe(4);
    expect(t.previousStreakDate).toBe('2025-06-09T00:00:00.000Z');
  });

  it('round-trips priorBestStreak', () => {
    dbInsertTask(makeTask({ id: 'record', streakCount: 12, priorBestStreak: 34 }));
    const [t] = dbGetAllTasks();
    expect(t.priorBestStreak).toBe(34);
    dbUpdateTask({ ...t, priorBestStreak: 40 });
    expect(dbGetAllTasks()[0].priorBestStreak).toBe(40);
  });

  it('round-trips polarity and the slip pair', () => {
    dbInsertTask(makeTask({
      id: 'avoid', polarity: 'negative', slipCount: 3, slipDate: '2026-01-10T00:00:00.000Z', penaltyMinutes: null, penaltyCutoffTime: null, penaltyFiredAt: null,
    }));
    dbInsertTask(makeTask({ id: 'plain' }));
    const tasks = dbGetAllTasks();
    const avoid = tasks.find(t => t.id === 'avoid')!;
    expect(avoid.polarity).toBe('negative');
    expect(avoid.slipCount).toBe(3);
    expect(avoid.slipDate).toBe('2026-01-10T00:00:00.000Z');
    const plain = tasks.find(t => t.id === 'plain')!;
    expect(plain.polarity).toBe('positive');
    expect(plain.slipCount).toBe(0);
    expect(plain.slipDate).toBeNull();
  });

  it('persists polarity and a slip through an update', () => {
    dbInsertTask(makeTask({ id: 'avoid-upd' }));
    const [before] = dbGetAllTasks();
    dbUpdateTask({ ...before, polarity: 'negative', slipCount: 1, slipDate: '2026-01-11T00:00:00.000Z' });
    const [after] = dbGetAllTasks();
    expect(after.polarity).toBe('negative');
    expect(after.slipCount).toBe(1);
    expect(after.slipDate).toBe('2026-01-11T00:00:00.000Z');
  });

  it('round-trips difficulty, reading a row without one as unrated', () => {
    dbInsertTask(makeTask({ id: 'hard', difficulty: 'hard' }));
    dbInsertTask(makeTask({ id: 'plain' }));
    const tasks = dbGetAllTasks();
    expect(tasks.find(t => t.id === 'hard')!.difficulty).toBe('hard');
    expect(tasks.find(t => t.id === 'plain')!.difficulty).toBeNull();
    const hard = tasks.find(t => t.id === 'hard')!;
    dbUpdateTask({ ...hard, difficulty: 'normal' });
    expect(dbGetAllTasks().find(t => t.id === 'hard')!.difficulty).toBe('normal');
  });

  it('round-trips showStreak', () => {
    dbInsertTask(makeTask({ id: 'habit', showStreak: true }));
    dbInsertTask(makeTask({ id: 'plain' }));
    const tasks = dbGetAllTasks();
    expect(tasks.find(t => t.id === 'habit')!.showStreak).toBe(true);
    expect(tasks.find(t => t.id === 'plain')!.showStreak).toBe(false);
  });

  it('persists showStreak through an update', () => {
    dbInsertTask(makeTask({ id: 'habit-upd' }));
    const [before] = dbGetAllTasks();
    dbUpdateTask({ ...before, showStreak: true });
    expect(dbGetAllTasks()[0].showStreak).toBe(true);
  });

  it('round-trips streakRequiresWindow', () => {
    dbInsertTask(makeTask({ id: 'habit', streakRequiresWindow: true }));
    dbInsertTask(makeTask({ id: 'plain' }));
    const tasks = dbGetAllTasks();
    expect(tasks.find(t => t.id === 'habit')!.streakRequiresWindow).toBe(true);
    expect(tasks.find(t => t.id === 'plain')!.streakRequiresWindow).toBe(false);
  });

  it('persists streakRequiresWindow through an update', () => {
    dbInsertTask(makeTask({ id: 'habit-upd2' }));
    const [before] = dbGetAllTasks();
    dbUpdateTask({ ...before, streakRequiresWindow: true });
    expect(dbGetAllTasks()[0].streakRequiresWindow).toBe(true);
  });

  it('round-trips excludeFromSuggestions', () => {
    dbInsertTask(makeTask({ id: 'quiet', excludeFromSuggestions: true }));
    dbInsertTask(makeTask({ id: 'plain-suggest' }));
    const tasks = dbGetAllTasks();
    expect(tasks.find(t => t.id === 'quiet')!.excludeFromSuggestions).toBe(true);
    expect(tasks.find(t => t.id === 'plain-suggest')!.excludeFromSuggestions).toBe(false);
  });

  it('round-trips pinEachOccurrence, and reads it as off when never set', () => {
    dbInsertTask(makeTask({ id: 'pin-each', pinEachOccurrence: true }));
    dbInsertTask(makeTask({ id: 'pin-plain' }));
    const tasks = dbGetAllTasks();
    expect(tasks.find(t => t.id === 'pin-each')!.pinEachOccurrence).toBe(true);
    expect(tasks.find(t => t.id === 'pin-plain')!.pinEachOccurrence).toBe(false);
    dbUpdateTask({ ...tasks.find(t => t.id === 'pin-each')!, pinEachOccurrence: false });
    expect(dbGetAllTasks().find(t => t.id === 'pin-each')!.pinEachOccurrence).toBe(false);
  });

  it('persists excludeFromSuggestions through an update', () => {
    dbInsertTask(makeTask({ id: 'quiet-upd' }));
    const [before] = dbGetAllTasks();
    dbUpdateTask({ ...before, excludeFromSuggestions: true });
    expect(dbGetAllTasks()[0].excludeFromSuggestions).toBe(true);
  });

  it('round-trips seenAt', () => {
    dbInsertTask(makeTask({ id: 'seen', seenAt: '2025-06-10T08:00:00.000Z' }));
    const [t] = dbGetAllTasks();
    expect(t.seenAt).toBe('2025-06-10T08:00:00.000Z');
  });

  it('returns null seenAt when unset', () => {
    dbInsertTask(makeTask({ id: 'unseen', seenAt: null }));
    const [t] = dbGetAllTasks();
    expect(t.seenAt).toBeNull();
  });

  it('persists non-null optional fields', () => {
    const task = makeTask({
      id: 'full',
      dueDate: '2025-07-01T00:00:00.000Z',
      deadline: '2025-07-04T00:00:00.000Z',
      deferUntil: '2025-06-15T00:00:00.000Z',
      completedAt: '2025-06-10T10:00:00.000Z',
      recurrenceEndDate: '2025-12-31T00:00:00.000Z',
      recurrenceCount: 5,
      recurrenceMonth: 12,
      streakDate: '2025-06-09T00:00:00.000Z',
      parentId: 'parent-id',
      reminderTime: '2025-06-10T08:00:00.000Z',
      category: 'Work',
    });
    dbInsertTask(task);
    const [t] = dbGetAllTasks();
    expect(t.dueDate).toBe(task.dueDate);
    expect(t.deadline).toBe(task.deadline);
    expect(t.deferUntil).toBe(task.deferUntil);
    expect(t.reminderTime).toBe(task.reminderTime);
    expect(t.category).toBe(task.category);
    expect(t.recurrenceEndDate).toBe(task.recurrenceEndDate);
    expect(t.recurrenceCount).toBe(task.recurrenceCount);
    expect(t.recurrenceMonth).toBe(task.recurrenceMonth);
  });
});

describe('dbUpdateTask', () => {
  it('updates all mutable fields and leaves the id unchanged', () => {
    dbInsertTask(makeTask({ id: 'u1', title: 'Original' }));
    const updated: Task = {
      ...makeTask({ id: 'u1' }),
      title: 'Updated',
      notes: 'new notes',
      completed: true,
      completedAt: '2025-06-10T00:00:00.000Z',
      dueDate: '2025-07-01T00:00:00.000Z',
      deadline: '2025-07-04T00:00:00.000Z',
      timeSegments: ['afternoon'],
      windowStart: '08:00',
      windowEnd: '13:00',
      recurrenceType: 'weekly',
      recurrenceInterval: 2,
      recurrenceDays: [1, 5],
      tags: ['updated'],
      category: 'Work',
      sortOrder: 99,
      pinned: true,
      priority: 3,
      effort: 2,
      estimatedMinutes: 75,
      streakCount: 5,
      chainEnabled: true,
      chainItems: [{ id: 'ci', title: 'C', estimatedMinutes: null }],
      vacationPause: true,
    };
    dbUpdateTask(updated);
    const [result] = dbGetAllTasks();
    expect(result.id).toBe('u1');
    expect(result.title).toBe('Updated');
    expect(result.completed).toBe(true);
    expect(result.recurrenceType).toBe('weekly');
    expect(result.tags).toEqual(['updated']);
    expect(result.priority).toBe(3);
    expect(result.effort).toBe(2);
    expect(result.estimatedMinutes).toBe(75);
    expect(result.streakCount).toBe(5);
    expect(result.vacationPause).toBe(true);
    expect(result.windowStart).toBe('08:00');
    expect(result.windowEnd).toBe('13:00');
    expect(result.deadline).toBe('2025-07-04T00:00:00.000Z');
  });

  it('writes a target unit, and clears it again', () => {
    dbInsertTask(makeTask({ id: 'q', targetCount: 12 }));
    dbUpdateTask(makeTask({ id: 'q', targetCount: 12, targetUnit: 'glasses' }));
    expect(dbGetAllTasks()[0].targetUnit).toBe('glasses');

    dbUpdateTask(makeTask({ id: 'q', targetCount: 12, targetUnit: null }));
    expect(dbGetAllTasks()[0].targetUnit).toBeNull();
  });

  it('does not touch other rows', () => {
    dbInsertTask(makeTask({ id: 'keep', title: 'Keep Me' }));
    dbInsertTask(makeTask({ id: 'edit', title: 'Edit Me' }));
    dbUpdateTask(makeTask({ id: 'edit', title: 'Edited' }));
    expect(dbGetAllTasks().find((t) => t.id === 'keep')?.title).toBe('Keep Me');
  });

  it('round-trips seriesDefaults through an update, including clearing it back to null', () => {
    dbInsertTask(makeTask({ id: 'sd', title: 'Edited today' }));
    dbUpdateTask(makeTask({ id: 'sd', title: 'Edited today', seriesDefaults: { title: 'Series title' } }));
    expect(dbGetAllTasks()[0].seriesDefaults).toEqual({ title: 'Series title' });

    dbUpdateTask(makeTask({ id: 'sd', title: 'Edited today', seriesDefaults: null }));
    expect(dbGetAllTasks()[0].seriesDefaults).toBeNull();
  });
});

describe('dbDeleteTask', () => {
  it('removes the specified task', () => {
    dbInsertTask(makeTask({ id: 'del' }));
    dbDeleteTask('del');
    expect(dbGetAllTasks()).toHaveLength(0);
  });

  it('leaves other tasks untouched', () => {
    dbInsertTask(makeTask({ id: 'keep' }));
    dbInsertTask(makeTask({ id: 'del' }));
    dbDeleteTask('del');
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['keep']);
  });

  it('is a no-op for a non-existent id', () => {
    dbInsertTask(makeTask({ id: 'a' }));
    expect(() => dbDeleteTask('nonexistent')).not.toThrow();
    expect(dbGetAllTasks()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Subtasks
// ---------------------------------------------------------------------------

describe('dbDeleteSubtasks', () => {
  it('removes tasks whose parent_id matches', () => {
    dbInsertTask(makeTask({ id: 'parent' }));
    dbInsertTask(makeTask({ id: 'child', parentId: 'parent' }));
    dbDeleteSubtasks('parent');
    const ids = dbGetAllTasks().map((t) => t.id);
    expect(ids).toContain('parent');
    expect(ids).not.toContain('child');
  });

  it('leaves tasks belonging to a different parent alone', () => {
    dbInsertTask(makeTask({ id: 'child-a', parentId: 'A' }));
    dbInsertTask(makeTask({ id: 'child-b', parentId: 'B' }));
    dbDeleteSubtasks('A');
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['child-b']);
  });

  it('is safe when there are no matching subtasks', () => {
    dbInsertTask(makeTask({ id: 'lone' }));
    expect(() => dbDeleteSubtasks('lone')).not.toThrow();
    expect(dbGetAllTasks()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Pin
// ---------------------------------------------------------------------------

describe('dbClearAllPins', () => {
  it('sets pinned = false on every pinned task', () => {
    dbInsertTask(makeTask({ id: 'f1', pinned: true }));
    dbInsertTask(makeTask({ id: 'f2', pinned: true }));
    dbInsertTask(makeTask({ id: 'n', pinned: false }));
    dbClearAllPins();
    dbGetAllTasks().forEach((t) => expect(t.pinned).toBe(false));
  });

  it('is safe to call when no tasks are pinned', () => {
    dbInsertTask(makeTask({ id: 'n' }));
    expect(() => dbClearAllPins()).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Batch sort orders
// ---------------------------------------------------------------------------

describe('dbBatchUpdateSortOrders', () => {
  it('updates sort_order for each specified task', () => {
    dbInsertTask(makeTask({ id: 'a', sortOrder: 1 }));
    dbInsertTask(makeTask({ id: 'b', sortOrder: 2 }));
    dbBatchUpdateSortOrders([
      { id: 'a', sortOrder: 10 },
      { id: 'b', sortOrder: 5 },
    ]);
    const tasks = dbGetAllTasks();
    expect(tasks.find((t) => t.id === 'a')?.sortOrder).toBe(10);
    expect(tasks.find((t) => t.id === 'b')?.sortOrder).toBe(5);
  });

  it('is a no-op for an empty array', () => {
    dbInsertTask(makeTask({ id: 'a', sortOrder: 42 }));
    dbBatchUpdateSortOrders([]);
    expect(dbGetAllTasks()[0].sortOrder).toBe(42);
  });
});

// ---------------------------------------------------------------------------
// Bulk task operations
// ---------------------------------------------------------------------------

describe('dbTransaction', () => {
  it('commits every write made inside the callback', () => {
    dbTransaction(() => {
      dbInsertTask(makeTask({ id: 'a' }));
      dbInsertTask(makeTask({ id: 'b' }));
    });
    expect(dbGetAllTasks().map((t) => t.id).sort()).toEqual(['a', 'b']);
  });

  it('rolls back every write if the callback throws', () => {
    dbInsertTask(makeTask({ id: 'existing' }));
    expect(() => {
      dbTransaction(() => {
        dbInsertTask(makeTask({ id: 'a' }));
        throw new Error('boom');
      });
    }).toThrow('boom');
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['existing']);
  });

  it('joins a transaction already open rather than nesting one', () => {
    // A store action that wraps its writes calls others that wrap theirs
    // (addFromPlan → setAisleMany). A second BEGIN throws on device.
    dbTransaction(() => {
      dbInsertTask(makeTask({ id: 'a' }));
      dbTransaction(() => dbInsertTask(makeTask({ id: 'b' })));
      dbBulkDeleteTasks(['nothing']);
    });
    expect(dbGetAllTasks().map((t) => t.id).sort()).toEqual(['a', 'b']);
  });

  it('rolls an inner write back with the outer transaction', () => {
    expect(() => {
      dbTransaction(() => {
        dbTransaction(() => dbInsertTask(makeTask({ id: 'inner' })));
        throw new Error('boom');
      });
    }).toThrow('boom');
    expect(dbGetAllTasks()).toEqual([]);
  });
});

describe('dbBulkDeleteTasks', () => {
  it('deletes the specified task and cascades to its subtasks', () => {
    dbInsertTask(makeTask({ id: 'p' }));
    dbInsertTask(makeTask({ id: 'child', parentId: 'p' }));
    dbInsertTask(makeTask({ id: 'other' }));
    dbBulkDeleteTasks(['p']);
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['other']);
  });

  it('deletes multiple tasks in one call', () => {
    dbInsertTask(makeTask({ id: 'a' }));
    dbInsertTask(makeTask({ id: 'b' }));
    dbInsertTask(makeTask({ id: 'c' }));
    dbBulkDeleteTasks(['a', 'b']);
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['c']);
  });

  it('is a no-op for an empty array', () => {
    dbInsertTask(makeTask({ id: 'a' }));
    dbBulkDeleteTasks([]);
    expect(dbGetAllTasks()).toHaveLength(1);
  });

  it('chunks past the 500-id batch size, deleting parents and subtasks across chunks', () => {
    const ids = Array.from({ length: 600 }, (_, i) => `p${i}`);
    for (const id of ids) {
      dbInsertTask(makeTask({ id }));
      dbInsertTask(makeTask({ id: `${id}-child`, parentId: id }));
    }
    dbInsertTask(makeTask({ id: 'survivor' }));
    dbBulkDeleteTasks(ids);
    expect(dbGetAllTasks().map((t) => t.id)).toEqual(['survivor']);
  });
});

describe('dbBulkSetPriority', () => {
  it('updates priority on the specified tasks only', () => {
    dbInsertTask(makeTask({ id: 'a', priority: 0 }));
    dbInsertTask(makeTask({ id: 'b', priority: 0 }));
    dbBulkSetPriority(['a'], 3);
    const tasks = dbGetAllTasks();
    expect(tasks.find((t) => t.id === 'a')?.priority).toBe(3);
    expect(tasks.find((t) => t.id === 'b')?.priority).toBe(0);
  });

  it('is a no-op for an empty array', () => {
    dbInsertTask(makeTask({ id: 'a', priority: 1 }));
    dbBulkSetPriority([], 4);
    expect(dbGetAllTasks()[0].priority).toBe(1);
  });
});

describe('dbBulkSetDefer', () => {
  it('sets defer_until on the specified tasks only', () => {
    const until = '2025-06-20T00:00:00.000Z';
    dbInsertTask(makeTask({ id: 'a' }));
    dbInsertTask(makeTask({ id: 'b' }));
    dbBulkSetDefer(['a'], until);
    const tasks = dbGetAllTasks();
    expect(tasks.find((t) => t.id === 'a')?.deferUntil).toBe(until);
    expect(tasks.find((t) => t.id === 'b')?.deferUntil).toBeNull();
  });

  it('is a no-op for an empty array', () => {
    dbInsertTask(makeTask({ id: 'a' }));
    dbBulkSetDefer([], '2025-12-01T00:00:00.000Z');
    expect(dbGetAllTasks()[0].deferUntil).toBeNull();
  });
});

describe('dbBulkSetTimeSegments', () => {
  it('sets time_of_day on the specified tasks only', () => {
    dbInsertTask(makeTask({ id: 'a', timeSegments: ['evening'] }));
    dbInsertTask(makeTask({ id: 'b', timeSegments: ['evening'] }));

    dbBulkSetTimeSegments(['a'], ['night']);

    const tasks = dbGetAllTasks();
    expect(tasks.find((t) => t.id === 'a')?.timeSegments).toEqual(['night']);
    expect(tasks.find((t) => t.id === 'b')?.timeSegments).toEqual(['evening']);
  });

  // The point of having this alongside dbBulkSetWhen: that one writes
  // due_date in the same statement, so it can't move a segment without
  // unscheduling the task.
  it('leaves due_date alone', () => {
    dbInsertTask(makeTask({ id: 'a', dueDate: '2025-06-20T00:00:00.000Z', timeSegments: ['evening'] }));

    dbBulkSetTimeSegments(['a'], ['night']);

    expect(dbGetAllTasks()[0].dueDate).toBe('2025-06-20T00:00:00.000Z');
  });

  it('writes null rather than an empty array when the set is cleared', () => {
    dbInsertTask(makeTask({ id: 'a', timeSegments: ['evening'] }));

    dbBulkSetTimeSegments(['a'], []);

    expect(dbGetAllTasks()[0].timeSegments).toEqual([]);
  });

  it('is a no-op for an empty array', () => {
    dbInsertTask(makeTask({ id: 'a', timeSegments: ['evening'] }));
    dbBulkSetTimeSegments([], ['night']);
    expect(dbGetAllTasks()[0].timeSegments).toEqual(['evening']);
  });
});

describe('dbBulkAddTags', () => {
  it('merges new tags with existing tags', () => {
    dbInsertTask(makeTask({ id: 'a', tags: ['work'] }));
    dbBulkAddTags(['a'], ['urgent', 'focus']);
    expect(dbGetAllTasks()[0].tags).toEqual(expect.arrayContaining(['work', 'urgent', 'focus']));
  });

  it('deduplicates tags that already exist', () => {
    dbInsertTask(makeTask({ id: 'a', tags: ['work'] }));
    dbBulkAddTags(['a'], ['work', 'new']);
    const tags = dbGetAllTasks()[0].tags;
    expect(tags.filter((t) => t === 'work')).toHaveLength(1);
    expect(tags).toContain('new');
  });

  it('updates multiple tasks in one call', () => {
    dbInsertTask(makeTask({ id: 'a', tags: [] }));
    dbInsertTask(makeTask({ id: 'b', tags: [] }));
    dbBulkAddTags(['a', 'b'], ['shared']);
    dbGetAllTasks().forEach((t) => expect(t.tags).toContain('shared'));
  });

  it('is a no-op when ids is empty', () => {
    dbInsertTask(makeTask({ id: 'a', tags: ['x'] }));
    dbBulkAddTags([], ['new']);
    expect(dbGetAllTasks()[0].tags).toEqual(['x']);
  });

  it('is a no-op when tagsToAdd is empty', () => {
    dbInsertTask(makeTask({ id: 'a', tags: ['x'] }));
    dbBulkAddTags(['a'], []);
    expect(dbGetAllTasks()[0].tags).toEqual(['x']);
  });
});

// ---------------------------------------------------------------------------
// Tag registry
// ---------------------------------------------------------------------------

describe('Tag Registry', () => {
  it('dbGetTagRegistry returns [] when no registry has been set', () => {
    expect(dbGetTagRegistry()).toEqual([]);
  });

  it('dbAddToTagRegistry adds a new tag', () => {
    dbAddToTagRegistry('work');
    expect(dbGetTagRegistry()).toContain('work');
  });

  it('dbAddToTagRegistry does not add a duplicate', () => {
    dbAddToTagRegistry('work');
    dbAddToTagRegistry('work');
    expect(dbGetTagRegistry().filter((t) => t === 'work')).toHaveLength(1);
  });

  it('dbRemoveFromTagRegistry removes the tag and leaves others', () => {
    dbAddToTagRegistry('work');
    dbAddToTagRegistry('home');
    dbRemoveFromTagRegistry('work');
    const registry = dbGetTagRegistry();
    expect(registry).not.toContain('work');
    expect(registry).toContain('home');
  });

  it('dbRemoveTagFromAllTasks strips the tag from matching tasks', () => {
    dbInsertTask(makeTask({ id: 'a', tags: ['work', 'urgent'] }));
    dbInsertTask(makeTask({ id: 'b', tags: ['home'] }));
    dbRemoveTagFromAllTasks('work');
    const tasks = dbGetAllTasks();
    expect(tasks.find((t) => t.id === 'a')?.tags).toEqual(['urgent']);
    expect(tasks.find((t) => t.id === 'b')?.tags).toEqual(['home']);
  });

  it('dbRemoveTagFromAllTasks leaves tasks with no tags untouched', () => {
    dbInsertTask(makeTask({ id: 'a', tags: [] }));
    expect(() => dbRemoveTagFromAllTasks('anything')).not.toThrow();
    expect(dbGetAllTasks()[0].tags).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Category registry
// ---------------------------------------------------------------------------

describe('Category Registry', () => {
  it('dbGetCategoryRegistry returns [] when not set', () => {
    expect(dbGetCategoryRegistry()).toEqual([]);
  });

  // Nothing removes the legacy registry, so a migration keyed on an empty
  // table brought every legacy category back after the person deleted them all.
  it('moves the legacy registry into the categories table once, not again after they are deleted', () => {
    dbSetSetting('category_registry', JSON.stringify(['Work', 'Home']));
    dbSetSetting('category_registry_migration_done', '');
    initDatabase();
    expect(dbGetAllCategories().map(c => c.name).sort()).toEqual(['Home', 'Work']);

    for (const c of dbGetAllCategories()) dbDeleteCategory(c.name);
    initDatabase();
    expect(dbGetAllCategories()).toEqual([]);
  });
});

describe('Templates', () => {
  const makeTemplateItem = (overrides: Partial<TemplateItem> = {}): TemplateItem => ({
    id: 'item-1',
    title: 'Pack bags',
    notes: '',
    optional: false,
    anchor: 'start',
    dueOffsetDays: null,
    deferOffsetDays: null,
    deadlineOffsetDays: null,
    deadlineTime: null,
    windowStart: null,
    windowEnd: null,
    windowStartSun: null,
    windowEndSun: null,
    linkUrl: null,
    location: null,
    recurrenceWeekOrdinal: null,
    targetCount: null,
    targetUnit: null,
    quotaPeriod: 'day',
    allowOvershoot: false,
    coinsPerTap: false,
    quotaReminders: false,
    chainStepOnSchedule: false,
    phoneNumber: null,
    emailAddress: null,
    blockedByItemIds: [],
    reminderOffsetMinutes: null,
    timeSegments: [],
    tags: [],
    category: null,
    priority: 0,
    effort: 0,
    polarity: 'positive',
    recurrenceType: 'none',
    recurrenceInterval: 1,
    recurrenceDays: [],
    recurrenceMonthDay: null,
    recurrenceMonth: null,
    recurrenceFromCompletion: false,
    recurrenceHolidays: null,
    quotaRampStep: null,
    quotaRampEvery: null,
    quotaRampGoal: null,
    recurrenceCount: null,
    vacationPause: false, excludeFromSuggestions: false, pinEachOccurrence: false, medicationChecklist: false, weatherGear: null, conditionsMatch: 'all', weatherWait: null, slotIn: null, difficulty: null,
    estimatedMinutes: null,
    completionTimerMinutes: null, completionTimerNote: null, completionTimerEndNote: null,
    penaltyMinutes: null,
    penaltyCutoffTime: null,
    gatesApps: false,
    medicationName: null,
    medicationAmount: null,
    medicationUnit: null,
    logMealSlot: null,
    logMealSlotByTime: false,
    deliverableKind: null,
    deliverableOptions: [],
    deliverableSetsAway: false,
    chainEnabled: false,
    chainItems: [],
    rotationEnabled: false,
    rotationItems: [],
    chainIndex: 0,
    subtasks: [],
    groupId: null,
    refTemplateId: null,
    refTemplateName: '',
    conditions: [],
    variants: [],
    answerGate: null,
    ...overrides,
  });

  const makeTemplate = (overrides: Partial<TaskTemplate> = {}): TaskTemplate => ({
    id: 'tpl-1',
    name: 'Pre-vacation',
    items: [],
    itemGroups: [],
    questions: [],
    createdAt: '2025-01-01T00:00:00.000Z',
    sortOrder: 1,
    category: null,
    applyContainer: 'stack',
    schedule: null,
    scheduleLastFiredKey: null,
    anchorsAreAway: false,
    ...overrides,
  });

  it('insert → getAll round-trips items JSON', () => {
    const items = [
      makeTemplateItem({ id: 'a', title: 'Trash', dueOffsetDays: 0, timeSegments: ['morning'], tags: ['home'] }),
      makeTemplateItem({ id: 'b', title: 'Rental car', dueOffsetDays: -1, optional: true, priority: 2 }),
    ];
    dbInsertTemplate(makeTemplate({ items }));
    const [tpl] = dbGetAllTemplates();
    expect(tpl.name).toBe('Pre-vacation');
    expect(tpl.items).toEqual(items);
  });

  it('insert → getAll keeps an item group saved as a checklist', () => {
    dbInsertTemplate(makeTemplate({
      itemGroups: [{ id: 'g1', title: 'Clothes', sortOrder: 1, checklist: true }, { id: 'g2', title: 'Misc', sortOrder: 2 }],
    }));
    const [tpl] = dbGetAllTemplates();
    expect(tpl.itemGroups).toEqual([
      { id: 'g1', title: 'Clothes', sortOrder: 1, checklist: true },
      { id: 'g2', title: 'Misc', sortOrder: 2 },
    ]);
  });

  it('round-trips list, reading a row without it as off', () => {
    dbInsertTemplate(makeTemplate({ list: true }));
    expect(dbGetAllTemplates()[0].list).toBe(true);
    dbUpdateTemplate(makeTemplate({ list: false }));
    expect(dbGetAllTemplates()[0].list).toBe(false);
  });

  it('insert → getAll round-trips a schedule and its last-fired key', () => {
    const schedule = {
      frequency: 'monthly' as const,
      weekday: 0,
      monthDay: 31,
      month: 1,
      time: '07:30',
      anchorSpanDays: 7,
    };
    dbInsertTemplate(makeTemplate({ schedule, scheduleLastFiredKey: '2026-08' }));
    const [tpl] = dbGetAllTemplates();
    expect(tpl.schedule).toEqual(schedule);
    expect(tpl.scheduleLastFiredKey).toBe('2026-08');
  });

  // The pre-migration state, and what every existing template reads as: no
  // schedule at all, so nothing starts firing on an upgrade.
  it('reads a template with no schedule as never firing by itself', () => {
    dbInsertTemplate(makeTemplate());
    const [tpl] = dbGetAllTemplates();
    expect(tpl.schedule).toBeNull();
    expect(tpl.scheduleLastFiredKey).toBeNull();
  });

  it('insert → getAll round-trips itemGroups JSON', () => {
    const itemGroups = [{ id: 'g1', title: 'Supplements', sortOrder: 1 }];
    dbInsertTemplate(makeTemplate({ itemGroups }));
    const [tpl] = dbGetAllTemplates();
    expect(tpl.itemGroups).toEqual(itemGroups);
  });

  it('insert → getAll round-trips questions JSON', () => {
    const questions = [{
      id: 'q1',
      name: 'nights',
      prompt: 'How many nights?',
      kind: 'number' as const,
      options: [],
      defaultValue: '',
      fromDates: 'nights' as const,
      multiple: false,
      showForecast: false,
      fromOnCall: false,
    }, {
      id: 'q2',
      name: 'weather',
      prompt: "What's the weather like?",
      kind: 'choice' as const,
      options: ['Mild', 'Cold'],
      defaultValue: '',
      fromDates: 'none' as const,
      multiple: true,
      showForecast: true,
      fromOnCall: false,
    }, {
      id: 'q3',
      name: 'on call',
      prompt: 'On call during this trip?',
      kind: 'choice' as const,
      options: ['Yes', 'No'],
      defaultValue: '',
      fromDates: 'none' as const,
      multiple: false,
      showForecast: false,
      fromOnCall: true,
    }];
    dbInsertTemplate(makeTemplate({ questions }));
    expect(dbGetAllTemplates()[0].questions).toEqual(questions);
  });

  it('reads a template asking nothing back as asking nothing, corrupted JSON included', () => {
    dbInsertTemplate(makeTemplate());
    expect(dbGetAllTemplates()[0].questions).toEqual([]);
    mockRawDb.prepare('UPDATE templates SET questions = ? WHERE id = ?').run('not json', 'tpl-1');
    expect(dbGetAllTemplates()[0].questions).toEqual([]);
  });

  it('fills defaults for questions missing fields (forward compat)', () => {
    dbInsertTemplate(makeTemplate());
    mockRawDb
      .prepare('UPDATE templates SET questions = ? WHERE id = ?')
      .run(JSON.stringify([{ id: 'q1', prompt: 'What kind?', kind: 'nonsense', futureField: 1 }]), 'tpl-1');
    // An unknown kind reads as text rather than being dropped — the conditions
    // pointing at it stay live either way. See normalizeTemplateQuestion.
    expect(dbGetAllTemplates()[0].questions[0]).toEqual({
      id: 'q1',
      name: '',
      prompt: 'What kind?',
      kind: 'text',
      options: [],
      defaultValue: '',
      fromDates: 'none',
      multiple: false,
      showForecast: false,
      fromOnCall: false,
    });
  });

  it('orders by sort_order then created_at', () => {
    dbInsertTemplate(makeTemplate({ id: 'b', name: 'B', sortOrder: 2 }));
    dbInsertTemplate(makeTemplate({ id: 'a', name: 'A', sortOrder: 1 }));
    expect(dbGetAllTemplates().map(t => t.name)).toEqual(['A', 'B']);
  });

  it('dbUpdateTemplate updates name and items', () => {
    dbInsertTemplate(makeTemplate());
    dbUpdateTemplate(makeTemplate({ name: 'Trip prep', items: [makeTemplateItem()] }));
    const [tpl] = dbGetAllTemplates();
    expect(tpl.name).toBe('Trip prep');
    expect(tpl.items).toHaveLength(1);
  });

  it('dbDeleteTemplate removes the row', () => {
    dbInsertTemplate(makeTemplate());
    dbDeleteTemplate('tpl-1');
    expect(dbGetAllTemplates()).toHaveLength(0);
  });

  it('returns [] items for corrupted JSON', () => {
    dbInsertTemplate(makeTemplate());
    mockRawDb.prepare('UPDATE templates SET items = ? WHERE id = ?').run('not json', 'tpl-1');
    expect(dbGetAllTemplates()[0].items).toEqual([]);
  });

  it('fills defaults for items missing fields (forward compat)', () => {
    dbInsertTemplate(makeTemplate());
    mockRawDb
      .prepare('UPDATE templates SET items = ? WHERE id = ?')
      .run(JSON.stringify([{ id: 'x', title: 'Old item', futureField: 123 }]), 'tpl-1');
    const [tpl] = dbGetAllTemplates();
    expect(tpl.items[0]).toMatchObject({
      id: 'x',
      title: 'Old item',
      optional: false,
      dueOffsetDays: null,
      tags: [],
      priority: 0,
    });
  });
});

describe('Projects', () => {
  const makeProject = (overrides: Partial<Project> = {}): Project => ({
    id: 'project-1',
    title: 'Summer Bucket List',
    notes: '',
    deadline: null,
    category: null,
    defaultTaskCategory: null,
    sortOrder: 1,
    archived: false,
    archivedAt: null,
    completed: false,
    completedAt: null,
    ongoing: false,
    createdAt: '2025-01-01T00:00:00.000Z',
    nudgeCadenceDays: 14,
    autoSchedule: false,
    nudgeOptIn: true,
    weekendSource: false,
    reviewDeclinedAt: null,
    reviewedAt: null,
    backfillDismissedFields: [],
    awayStart: null,
    awayEnd: null,
    awayPauses: false,
    awayPauseDeclinedFor: null,
    destination: null,
    awayListId: null,
    awayListDeclinedFor: null,
    pausedUntil: null,
    personIds: [],
    links: [],
    inOrder: false,
    ...overrides,
  });

  it('insert → getAll round-trips a project', () => {
    dbInsertProject(makeProject({ deadline: '2026-09-01T00:00:00.000Z' }));
    const [p] = dbGetAllProjects();
    expect(p.title).toBe('Summer Bucket List');
    expect(p.deadline).toBe('2026-09-01T00:00:00.000Z');
    expect(p.archived).toBe(false);
    expect(p.completed).toBe(false);
  });

  it('round-trips task defaults on insert and update, and clears them', () => {
    dbInsertProject(makeProject({ id: 'p-defaults', taskDefaults: { priority: 0, difficulty: 'easy', effort: 2, showStreak: null, vacationPause: null, excludeFromSuggestions: null } }));
    expect(dbGetAllProjects().find(row => row.id === 'p-defaults')?.taskDefaults).toEqual({ priority: 0, difficulty: 'easy', effort: 2, showStreak: null, vacationPause: null, excludeFromSuggestions: null });

    dbUpdateProject(makeProject({ id: 'p-defaults', taskDefaults: { priority: 3, difficulty: null, effort: null, showStreak: null, vacationPause: null, excludeFromSuggestions: null } }));
    expect(dbGetAllProjects().find(row => row.id === 'p-defaults')?.taskDefaults).toEqual({ priority: 3, difficulty: null, effort: null, showStreak: null, vacationPause: null, excludeFromSuggestions: null });

    dbUpdateProject(makeProject({ id: 'p-defaults', taskDefaults: null }));
    expect(dbGetAllProjects().find(row => row.id === 'p-defaults')?.taskDefaults).toBeNull();
  });

  it('round-trips a completed project, stamping completedAt', () => {
    dbInsertProject(makeProject({ id: 'p-done', completed: true, completedAt: '2026-01-05T00:00:00.000Z' }));
    const p = dbGetAllProjects().find(row => row.id === 'p-done');
    expect(p?.completed).toBe(true);
    expect(p?.completedAt).toBe('2026-01-05T00:00:00.000Z');
  });

  it('round-trips ongoing as a real boolean, both on insert and on update', () => {
    dbInsertProject(makeProject({ id: 'p-ongoing', ongoing: true }));
    expect(dbGetAllProjects().find(row => row.id === 'p-ongoing')?.ongoing).toBe(true);

    dbUpdateProject(makeProject({ id: 'p-ongoing', ongoing: false }));
    expect(dbGetAllProjects().find(row => row.id === 'p-ongoing')?.ongoing).toBe(false);
  });

  it('round-trips groupOnToday on insert and update, reading a row without it as off', () => {
    dbInsertProject(makeProject({ id: 'p-band', groupOnToday: true }));
    expect(dbGetAllProjects().find(row => row.id === 'p-band')?.groupOnToday).toBe(true);

    dbUpdateProject(makeProject({ id: 'p-band', groupOnToday: false }));
    expect(dbGetAllProjects().find(row => row.id === 'p-band')?.groupOnToday).toBe(false);

    dbInsertProject(makeProject({ id: 'p-unset' }));
    expect(dbGetAllProjects().find(row => row.id === 'p-unset')?.groupOnToday).toBe(false);
  });

  it('round-trips list on insert and update, reading a row without it as off', () => {
    dbInsertProject(makeProject({ id: 'p-list', list: true }));
    expect(dbGetAllProjects().find(row => row.id === 'p-list')?.list).toBe(true);

    dbUpdateProject(makeProject({ id: 'p-list', list: false }));
    expect(dbGetAllProjects().find(row => row.id === 'p-list')?.list).toBe(false);

    dbInsertProject(makeProject({ id: 'p-not-list' }));
    expect(dbGetAllProjects().find(row => row.id === 'p-not-list')?.list).toBe(false);
  });

  it('orders by sort_order', () => {
    dbInsertProject(makeProject({ id: 'b', title: 'B', sortOrder: 2 }));
    dbInsertProject(makeProject({ id: 'a', title: 'A', sortOrder: 1 }));
    expect(dbGetAllProjects().map(p => p.title)).toEqual(['A', 'B']);
  });

  it('round-trips the nudge settings, with auto-schedule as a real boolean', () => {
    dbInsertProject(makeProject({ nudgeCadenceDays: 3, autoSchedule: true }));
    const [p] = dbGetAllProjects();
    expect(p.nudgeCadenceDays).toBe(3);
    expect(p.autoSchedule).toBe(true);
  });

  it('updates the nudge settings in place', () => {
    dbInsertProject(makeProject());
    dbUpdateProject(makeProject({ nudgeCadenceDays: 0, autoSchedule: false }));
    const [p] = dbGetAllProjects();
    expect(p.nudgeCadenceDays).toBe(0);
    expect(p.autoSchedule).toBe(false);
  });

  it('round-trips reviewedAt, both on insert and on update', () => {
    dbInsertProject(makeProject({ id: 'p-reviewed', reviewedAt: '2026-02-01T00:00:00.000Z' }));
    expect(dbGetAllProjects().find(row => row.id === 'p-reviewed')?.reviewedAt).toBe('2026-02-01T00:00:00.000Z');

    dbUpdateProject(makeProject({ id: 'p-reviewed', reviewedAt: null }));
    expect(dbGetAllProjects().find(row => row.id === 'p-reviewed')?.reviewedAt).toBeNull();
  });

  it('round-trips nudgeOptIn, defaulting existing rows to false', () => {
    dbInsertProject(makeProject({ nudgeOptIn: true }));
    expect(dbGetAllProjects()[0].nudgeOptIn).toBe(true);

    dbUpdateProject(makeProject({ nudgeOptIn: false }));
    expect(dbGetAllProjects()[0].nudgeOptIn).toBe(false);
  });

  it('round-trips weekendSource, defaulting existing rows to false', () => {
    // The migration backfills 0 deliberately: nominating a project as somewhere
    // to look for weekend plans is a statement nobody has made yet, and
    // backfilling true would have the weekend nudge quoting projects at people
    // who never picked one. See Project.weekendSource.
    dbInsertProject(makeProject({ weekendSource: true }));
    expect(dbGetAllProjects()[0].weekendSource).toBe(true);

    dbUpdateProject(makeProject({ weekendSource: false }));
    expect(dbGetAllProjects()[0].weekendSource).toBe(false);
  });

  it('updates fields in place', () => {
    dbInsertProject(makeProject());
    dbUpdateProject(makeProject({ title: 'Renamed', archived: true, archivedAt: '2025-02-01T00:00:00.000Z' }));
    const [p] = dbGetAllProjects();
    expect(p.title).toBe('Renamed');
    expect(p.archived).toBe(true);
    expect(p.archivedAt).toBe('2025-02-01T00:00:00.000Z');
  });

  it('deletes a project', () => {
    dbInsertProject(makeProject());
    dbDeleteProject('project-1');
    expect(dbGetAllProjects()).toHaveLength(0);
  });

  it('batch-updates sort orders', () => {
    dbInsertProject(makeProject({ id: 'a', sortOrder: 1 }));
    dbInsertProject(makeProject({ id: 'b', sortOrder: 2 }));
    dbBatchUpdateProjectSortOrders([{ id: 'a', sortOrder: 2 }, { id: 'b', sortOrder: 1 }]);
    expect(dbGetAllProjects().map(p => p.id)).toEqual(['b', 'a']);
  });

  it('a task references a project by id', () => {
    dbInsertProject(makeProject());
    dbInsertTask(makeTask({ id: 't1', projectId: 'project-1' }));
    const [t] = dbGetAllTasks();
    expect(t.projectId).toBe('project-1');
  });
});

describe('Task groups', () => {
  const stack = (overrides: Partial<TaskGroup> = {}): TaskGroup => ({
    id: 'g-round-trip',
    title: 'Kitchen refresh',
    notes: '',
    tags: [],
    category: null,
    sortOrder: 1,
    collapsed: false,
    onToday: false,
    projectId: null,
    ...overrides,
  });

  it('round-trips onToday through insert and update', () => {
    dbInsertTaskGroup(stack({ onToday: true }));
    expect(dbGetAllTaskGroups()[0].onToday).toBe(true);

    dbUpdateTaskGroup(stack({ onToday: false, collapsed: true }));
    const [saved] = dbGetAllTaskGroups();
    expect(saved.onToday).toBe(false);
    expect(saved.collapsed).toBe(true);

    // The describe below asserts on the whole task_groups table, so put this
    // row back the way it found it.
    dbDeleteTaskGroup('g-round-trip');
  });
  it('round-trips the list flags through insert and update', () => {
    dbInsertTaskGroup(stack({ projectId: 'p1', keepsTasks: true }));
    expect(dbGetAllTaskGroups()[0]).toMatchObject({ checklist: false, keepsTasks: true });

    dbUpdateTaskGroup(stack({ projectId: 'p1', checklist: true, keepsTasks: false }));
    expect(dbGetAllTaskGroups()[0]).toMatchObject({ checklist: true, keepsTasks: false });

    dbDeleteTaskGroup('g-round-trip');
  });
});

describe('Categories', () => {
  const makeTaskGroup = (overrides: Partial<TaskGroup> = {}): TaskGroup => ({
    id: 'group-1',
    title: 'Test Group',
    notes: '',
    tags: [],
    category: null,
    sortOrder: 1,
    collapsed: false,
    onToday: false,
    projectId: null,
    ...overrides,
  });

  it('dbSetCategoryDefaultTimeSegments round-trips, and clears back to empty', () => {
    const { id } = dbInsertCategory('Evening tasks');
    expect(dbGetAllCategories()[0].defaultTimeSegments).toEqual([]);

    dbSetCategoryDefaultTimeSegments(id, ['night']);
    expect(dbGetAllCategories()[0].defaultTimeSegments).toEqual(['night']);

    dbSetCategoryDefaultTimeSegments(id, []);
    expect(dbGetAllCategories()[0].defaultTimeSegments).toEqual([]);

    // This describe has no per-test cleanup and the two tests below assert on
    // the whole categories table, so put the row back.
    dbDeleteCategory('Evening tasks');
  });

  it('dbDeleteCategory removes the row and nulls category on both tasks and stacks', () => {
    dbInsertCategory('Home');
    dbInsertTask(makeTask({ id: 't1', category: 'Home' }));
    dbInsertTaskGroup(makeTaskGroup({ id: 'g1', category: 'Home' }));

    dbDeleteCategory('Home');

    expect(dbGetAllCategories()).toHaveLength(0);
    expect(dbGetAllTasks()[0].category).toBeNull();
    expect(dbGetAllTaskGroups()[0].category).toBeNull();
  });

  it('dbInsertCategoryRow restores a full category snapshot, including schedule fields', () => {
    const category: Category = {
      id: 'cat-1',
      name: 'Home',
      scheduleDays: [1, 2, 3],
      scheduleStart: '09:00',
      scheduleEnd: '17:00',
      hideOnVacation: true,
      excludeFromSuggestions: true,
      excludeFromNewTasksBanner: true,
      slotIn: false,
      defaultTimeSegments: ['evening'],
      sortOrder: 3,
      emoji: '🏠',
      color: 'teal',
      backfillDismissedFields: ['vacation'],
    };
    // Read back with the icon it has none of.
    dbInsertCategoryRow(category);
    expect(dbGetAllCategories()).toEqual([{ ...category, icon: null }]);
  });

  it('keeps a category\'s icon, through an undone delete too', () => {
    const { id } = dbInsertCategory('Home');
    dbSetCategoryMark(id, null, 'home');
    const [saved] = dbGetAllCategories();
    expect(saved).toMatchObject({ emoji: null, icon: 'home' });
    dbDeleteCategory('Home');
    dbInsertCategoryRow(saved);
    expect(dbGetAllCategories()).toEqual([saved]);
  });

  // A device on an older version sets an emoji without knowing there is an icon to clear.
  it('reads the emoji when a row has both, and no icon for a name that isn\'t one', () => {
    const { id } = dbInsertCategory('Home');
    dbSetCategoryMark(id, '🏠', 'home');
    expect(dbGetAllCategories()[0]).toMatchObject({ emoji: '🏠', icon: null });
    dbSetCategoryMark(id, null, 'notAnIcon' as never);
    expect(dbGetAllCategories()[0]).toMatchObject({ emoji: null, icon: null });
  });

  it('keeps a project category\'s color through a reorder and an undone delete', () => {
    const travel = dbInsertProjectCategory('Travel');
    const home = dbInsertProjectCategory('Home');
    expect(dbGetAllProjectCategories().map(c => c.color)).toEqual([null, null]);
    dbReorderProjectCategories([{ id: home.id, sortOrder: 1, color: 'coral' }, { id: travel.id, sortOrder: 2, color: 'blue' }]);
    const saved = dbGetAllProjectCategories();
    expect(saved.map(c => [c.name, c.color])).toEqual([['Home', 'coral'], ['Travel', 'blue']]);
    dbDeleteProjectCategory('Travel');
    dbInsertProjectCategoryRow(saved[1]);
    expect(dbGetAllProjectCategories()).toEqual(saved);
  });
});

// ---------------------------------------------------------------------------
// Backup / restore
// ---------------------------------------------------------------------------

describe('backup and restore', () => {
  beforeEach(() => {
    mockRawDb.exec(
      'DELETE FROM tasks; DELETE FROM settings; DELETE FROM templates; DELETE FROM projects;' +
      'DELETE FROM categories; DELETE FROM task_groups; DELETE FROM project_categories;' +
      'DELETE FROM template_categories;'
    );
  });

  it('dbTableColumns reports the live schema, migrations included', () => {
    const columns = dbTableColumns('tasks');
    expect(columns).toContain('id');
    expect(columns).toContain('title');
    // Added by a migration rather than the CREATE TABLE, so its presence is
    // what proves this reads the real schema and not the original statement.
    expect(columns).toContain('series_id');
  });

  it('dbExportTables returns every backed-up table, even the empty ones', () => {
    const tables = dbExportTables();
    for (const table of BACKUP_TABLES) {
      expect(Array.isArray(tables[table])).toBe(true);
    }
  });

  it('exports rows as raw columns rather than model objects', () => {
    dbInsertTask(makeTask({ id: 't1', title: 'Walk the dog', completed: true }));
    const [row] = dbExportTables().tasks;
    // snake_case column names and SQLite's 0/1 booleans — the raw row.
    expect(row.id).toBe('t1');
    expect(row.title).toBe('Walk the dog');
    expect(row.completed).toBe(1);
  });

  it('round-trips a full database through export and restore', () => {
    dbInsertTask(makeTask({ id: 't1', title: 'Walk the dog', tags: ['home'], priority: 3 }));
    dbInsertTask(makeTask({ id: 't2', title: 'Pay rent', completed: true }));
    dbInsertProject({
      id: 'p1', title: 'Summer list', notes: '', deadline: null,
      category: null, defaultTaskCategory: null, sortOrder: 1, archived: false, archivedAt: null, completed: false, completedAt: null,
      ongoing: false,
      createdAt: '2025-01-01T00:00:00.000Z', nudgeCadenceDays: 14, autoSchedule: false,
      nudgeOptIn: true,
      weekendSource: false,
      reviewDeclinedAt: null,
      reviewedAt: null,
      backfillDismissedFields: [],
      awayStart: null,
      awayEnd: null,
      awayPauses: false,
      awayPauseDeclinedFor: null,
      destination: null,
      awayListId: null,
      awayListDeclinedFor: null,
      pausedUntil: null,
      personIds: [],
      links: [],
      inOrder: false,
    });
    dbInsertCategory('Home');
    dbSetSetting('themeMode', 'light');

    const before = dbExportTables();
    const backup = buildBackup(before, { appVersion: '1.0.0', exportedAt: new Date() });

    // Wipe everything, exactly as a fresh install would look.
    mockRawDb.exec('DELETE FROM tasks; DELETE FROM settings; DELETE FROM projects; DELETE FROM categories;');
    expect(dbGetAllTasks()).toHaveLength(0);

    dbReplaceAllData(backup.tables);

    // Everything except updated_at, which a restore deliberately moves — see
    // the note in dbReplaceAllData. Compared without it rather than not at
    // all, so the rest of the round trip is still asserted exactly.
    const withoutStamps = (tables: Record<string, Array<Record<string, unknown>>>) =>
      Object.fromEntries(
        Object.entries(tables).map(([t, rows]) => [
          t,
          rows.map(({ updated_at: _ignored, ...rest }) => rest),
        ])
      );
    expect(withoutStamps(dbExportTables())).toEqual(withoutStamps(before));
    expect(dbGetAllTasks().map(t => t.id).sort()).toEqual(['t1', 't2']);
    expect(dbGetAllProjects()).toHaveLength(1);
    expect(dbGetAllCategories()).toHaveLength(1);
    expect(dbGetSetting('themeMode')).toBe('light');
  });

  // #2950: kept off the sync wire, but kept in a backup, because a restore on a
  // new phone is exactly where the server id is what finds the event again.
  it('keeps each calendar event\'s server id beside its device id through a restore', () => {
    dbInsertTask(makeTask({
      id: 't1', calendarEventId: 'evt-1', calendarEventExternalId: 'ext-1',
      timeBlockEventId: 'blk-1', timeBlockExternalId: 'blk-ext-1',
      completionCalendarEventId: 'done-1', completionCalendarEventExternalId: 'done-ext-1',
    }));
    dbInsertMealPlanEntry({
      id: 'meal-b', date: '2026-08-13', slot: 'dinner', recipeId: null, title: 'Chili',
      sortOrder: 1, createdAt: '2026-08-01T00:00:00.000Z', cookedAt: null, leftoverId: null,
      recipeChoices: [], recipeOverrides: [], recipeScale: 1, cookTask: null, shopTask: null, logMeal: null,
      calendarEventId: 'evt-2', calendarEventExternalId: 'ext-2',
    });
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });
    mockRawDb.exec('DELETE FROM tasks; DELETE FROM meal_plan_entries;');

    dbReplaceAllData(backup.tables);

    expect(dbGetAllTasks().find(t => t.id === 't1')).toMatchObject({
      calendarEventId: 'evt-1', calendarEventExternalId: 'ext-1',
      timeBlockEventId: 'blk-1', timeBlockExternalId: 'blk-ext-1',
      completionCalendarEventId: 'done-1', completionCalendarEventExternalId: 'done-ext-1',
    });
    expect(dbGetMealPlanEntries('2026-08-13', '2026-08-13').find(e => e.id === 'meal-b'))
      .toMatchObject({ calendarEventId: 'evt-2', calendarEventExternalId: 'ext-2' });
  });

  const stampOf = (table: string, id: string) =>
    (mockRawDb.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).get(id) as { updated_at: string | null }).updated_at;
  const setStamp = (table: string, id: string, stamp: string) =>
    mockRawDb.prepare(`UPDATE ${table} SET updated_at = ? WHERE id = ?`).run(stamp, id);
  const meal = (id: string, calendarEventId: string | null, calendarEventExternalId: string | null = null) =>
    dbInsertMealPlanEntry({
      id, date: '2026-08-13', slot: 'dinner', recipeId: null, title: 'Chili',
      sortOrder: 1, createdAt: '2026-08-01T00:00:00.000Z', cookedAt: null, leftoverId: null,
      recipeChoices: [], recipeOverrides: [], recipeScale: 1, cookTask: null, shopTask: null, logMeal: null,
      calendarEventId, calendarEventExternalId,
    });

  // #2950's launch backfill: the server id beside every event this phone wrote
  // before it kept one, filled in without the row reading as edited.
  describe('filling in calendar server ids', () => {
    beforeEach(() => mockRawDb.exec('DELETE FROM tasks; DELETE FROM meal_plan_entries;'));

    it('lists every device event id with no server id beside it, once each', () => {
      dbInsertTask(makeTask({
        id: 't1', calendarEventId: 'dl-1', timeBlockEventId: 'blk-1', completionCalendarEventId: 'done-1',
      }));
      dbInsertTask(makeTask({ id: 't2', calendarEventId: 'dl-2', calendarEventExternalId: 'ext-dl-2' }));
      meal('m1', 'meal-1');
      meal('m2', 'meal-2', 'ext-meal-2');
      meal('m3', null);
      expect(dbCalendarEventIdsWantingExternalIds().sort()).toEqual(['blk-1', 'dl-1', 'done-1', 'meal-1']);
    });

    it('fills each missing server id from what was read, and nothing already set', () => {
      dbInsertTask(makeTask({
        id: 't1', calendarEventId: 'dl-1', timeBlockEventId: 'blk-1', timeBlockExternalId: 'blk-kept',
        completionCalendarEventId: 'done-1',
      }));
      dbInsertTask(makeTask({ id: 't2', calendarEventId: 'dl-unread' }));
      meal('m1', 'meal-1');

      const found = { 'dl-1': 'ext-dl-1', 'blk-1': 'ext-blk-1', 'done-1': 'ext-done-1', 'meal-1': 'ext-meal-1' };
      expect(dbFillTaskCalendarExternalIds(found)).toEqual(['t1']);
      expect(dbFillMealCalendarExternalIds(found)).toEqual(['m1']);

      expect(dbGetAllTasks().find(t => t.id === 't1')).toMatchObject({
        calendarEventExternalId: 'ext-dl-1',
        // Already had one: kept, whatever was read.
        timeBlockExternalId: 'blk-kept',
        completionCalendarEventExternalId: 'ext-done-1',
      });
      expect(dbGetAllTasks().find(t => t.id === 't2')?.calendarEventExternalId).toBeNull();
      expect(dbGetMealPlanEntries('2026-08-13', '2026-08-13').find(e => e.id === 'm1')?.calendarEventExternalId)
        .toBe('ext-meal-1');
    });

    it('leaves each row\'s sync stamp where it was, so a stale copy can\'t beat a peer\'s edit', () => {
      dbInsertTask(makeTask({ id: 't1', calendarEventId: 'dl-1' }));
      meal('m1', 'meal-1');
      setStamp('tasks', 't1', '2026-01-01T00:00:00.000Z');
      setStamp('meal_plan_entries', 'm1', '2026-01-02T00:00:00.000Z');

      dbFillTaskCalendarExternalIds({ 'dl-1': 'ext-dl-1' });
      dbFillMealCalendarExternalIds({ 'meal-1': 'ext-meal-1' });

      expect(stampOf('tasks', 't1')).toBe('2026-01-01T00:00:00.000Z');
      expect(stampOf('meal_plan_entries', 'm1')).toBe('2026-01-02T00:00:00.000Z');
      // And so neither reads as changed since a cursor past its old stamp.
      const since = dbSyncChangesSince('2026-06-01T00:00:00.000Z');
      expect(since.tables.tasks ?? []).toEqual([]);
      expect(since.tables.meal_plan_entries ?? []).toEqual([]);
    });

    // The same shape for the launch's anchor backfill: each device derives the
    // same anchor, so filling it in is not an edit to send.
    it('fills a missing recurrence anchor without moving the row\'s sync stamp', () => {
      dbInsertTask(makeTask({ id: 't1', recurrenceType: 'monthly', recurrenceAnchorDay: null }));
      dbInsertTask(makeTask({ id: 't2', recurrenceType: 'monthly', recurrenceAnchorDay: 15 }));
      setStamp('tasks', 't1', '2026-01-01T00:00:00.000Z');

      dbBackfillRecurrenceAnchorDays([{ id: 't1', day: 31 }, { id: 't2', day: 3 }]);

      expect(dbGetAllTasks().find(t => t.id === 't1')?.recurrenceAnchorDay).toBe(31);
      // Already anchored: left alone.
      expect(dbGetAllTasks().find(t => t.id === 't2')?.recurrenceAnchorDay).toBe(15);
      expect(stampOf('tasks', 't1')).toBe('2026-01-01T00:00:00.000Z');
    });

    it('leaves a row alone whose device id moved on since the ids were read', () => {
      dbInsertTask(makeTask({ id: 't1', calendarEventId: 'dl-rewritten' }));
      expect(dbFillTaskCalendarExternalIds({ 'dl-1': 'ext-dl-1' })).toEqual([]);
      expect(dbGetAllTasks().find(t => t.id === 't1')?.calendarEventExternalId).toBeNull();
    });
  });

  // The write a reconcile makes after a sync, onto rows another device edited:
  // the link columns only, with the row's stamp put back, so this device's copy
  // can't beat the peer's edit that brought the row here.
  describe('writing a calendar link without restamping the row', () => {
    beforeEach(() => mockRawDb.exec('DELETE FROM tasks; DELETE FROM meal_plan_entries;'));

    it('writes only the task link columns named, and keeps the sync stamp', () => {
      dbInsertTask(makeTask({
        id: 't1', title: 'Pay rent', calendarEventId: 'dl-1', calendarEventExternalId: 'ext-dl-1',
        completionCalendarEventId: 'done-1', completionCalendarEventExternalId: 'ext-done-1',
      }));
      setStamp('tasks', 't1', '2026-01-01T00:00:00.000Z');

      // Each of the three pairs, as the three post-sync writes name them.
      dbUpdateTaskCalendarLinks('t1', { completionCalendarEventId: null, completionCalendarEventExternalId: null });
      dbUpdateTaskCalendarLinks('t1', { calendarEventId: 'dl-2', calendarEventExternalId: 'ext-dl-2' });
      dbUpdateTaskCalendarLinks('t1', { timeBlockEventId: 'blk-1', timeBlockExternalId: 'ext-blk-1' });

      expect(dbGetAllTasks().find(t => t.id === 't1')).toMatchObject({
        title: 'Pay rent',
        calendarEventId: 'dl-2', calendarEventExternalId: 'ext-dl-2',
        completionCalendarEventId: null, completionCalendarEventExternalId: null,
        timeBlockEventId: 'blk-1', timeBlockExternalId: 'ext-blk-1',
      });
      expect(stampOf('tasks', 't1')).toBe('2026-01-01T00:00:00.000Z');
      // And so the row doesn't read as changed since a cursor past its old stamp.
      expect(dbSyncChangesSince('2026-06-01T00:00:00.000Z').tables.tasks ?? []).toEqual([]);
    });

    it('does the same for a planned meal', () => {
      meal('m1', 'meal-1');
      setStamp('meal_plan_entries', 'm1', '2026-01-02T00:00:00.000Z');

      dbUpdateMealCalendarLink('m1', { calendarEventId: 'meal-2', calendarEventExternalId: 'ext-meal-2' });

      expect(dbGetMealPlanEntries('2026-08-13', '2026-08-13').find(e => e.id === 'm1'))
        .toMatchObject({ title: 'Chili', calendarEventId: 'meal-2', calendarEventExternalId: 'ext-meal-2' });
      expect(stampOf('meal_plan_entries', 'm1')).toBe('2026-01-02T00:00:00.000Z');
      expect(dbSyncChangesSince('2026-06-01T00:00:00.000Z').tables.meal_plan_entries ?? []).toEqual([]);
    });

    // A reminder time the launch pass derives (a zone move, a visibility
    // reminder following getVisibleAt): every device works it out itself, so
    // the write mustn't read as an edit that beats a peer's.
    it('writes a recomputed reminder time and keeps the sync stamp', () => {
      dbInsertTask(makeTask({
        id: 't1', title: 'Call Mom',
        reminderTime: '2026-01-15T14:00:00.000Z', reminderUtcOffsetMinutes: 300,
      }));
      setStamp('tasks', 't1', '2026-01-01T00:00:00.000Z');

      dbUpdateTaskReminderKeepingStamp('t1', '2026-01-15T17:00:00.000Z', 480);

      expect(dbGetAllTasks().find(t => t.id === 't1')).toMatchObject({
        title: 'Call Mom', reminderTime: '2026-01-15T17:00:00.000Z', reminderUtcOffsetMinutes: 480,
      });
      expect(stampOf('tasks', 't1')).toBe('2026-01-01T00:00:00.000Z');
      expect(dbSyncChangesSince('2026-06-01T00:00:00.000Z').tables.tasks ?? []).toEqual([]);
      expect(() => dbUpdateTaskReminderKeepingStamp('gone', '2026-01-15T17:00:00.000Z', 480)).not.toThrow();
    });

    // The ordinary whole-row write is the contrast: it restamps, which is what
    // a row that genuinely changed here wants.
    it('restamps through the ordinary update, which is what the reconcile after a local edit still uses', () => {
      dbInsertTask(makeTask({ id: 't1', calendarEventId: 'dl-1' }));
      setStamp('tasks', 't1', '2026-01-01T00:00:00.000Z');

      dbUpdateTask({ ...dbGetAllTasks().find(t => t.id === 't1')!, calendarEventId: 'dl-2' });

      expect(stampOf('tasks', 't1')).not.toBe('2026-01-01T00:00:00.000Z');
      expect((dbSyncChangesSince('2026-06-01T00:00:00.000Z').tables.tasks ?? []).map(r => r.id)).toEqual(['t1']);
    });

    it('writes nothing for a row that has gone, and nothing when no column is named', () => {
      expect(() => dbUpdateTaskCalendarLinks('gone', { calendarEventId: 'dl-1' })).not.toThrow();
      dbInsertTask(makeTask({ id: 't1', calendarEventId: 'dl-1' }));
      setStamp('tasks', 't1', '2026-01-01T00:00:00.000Z');
      dbUpdateTaskCalendarLinks('t1', {});
      expect(dbGetAllTasks().find(t => t.id === 't1')?.calendarEventId).toBe('dl-1');
      expect(stampOf('tasks', 't1')).toBe('2026-01-01T00:00:00.000Z');
    });
  });

  it('survives a serialize/parse round trip on the way through', () => {
    dbInsertTask(makeTask({ id: 't1', title: 'Quoted "title" and \\ backslash', notes: 'a\nb' }));
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });

    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    mockRawDb.exec('DELETE FROM tasks;');
    dbReplaceAllData(parsed.backup.tables);

    const [task] = dbGetAllTasks();
    expect(task.title).toBe('Quoted "title" and \\ backslash');
    expect(task.notes).toBe('a\nb');
  });

  it('replaces rather than merges — rows absent from the backup are gone', () => {
    dbInsertTask(makeTask({ id: 'keep', title: 'In the backup' }));
    const backup = dbExportTables();

    dbInsertTask(makeTask({ id: 'added-later', title: 'Not in the backup' }));
    expect(dbGetAllTasks()).toHaveLength(2);

    dbReplaceAllData(backup);
    expect(dbGetAllTasks().map(t => t.id)).toEqual(['keep']);
  });

  it('drops columns the running schema does not have', () => {
    const rows = [{ id: 't1', title: 'From the future', created_at: '2025-01-01T00:00:00.000Z', invented_in_v2: 'ignored' }];
    expect(() => dbReplaceAllData({ tasks: rows })).not.toThrow();
    expect(dbGetAllTasks()[0].title).toBe('From the future');
  });

  it('fills in the schema default for a column the backup predates', () => {
    // An old backup with only the original columns still restores; everything
    // added by a migration since falls back to its default.
    dbReplaceAllData({ tasks: [{ id: 't1', title: 'Old backup', created_at: '2025-01-01T00:00:00.000Z' }] });
    const [task] = dbGetAllTasks();
    expect(task.title).toBe('Old backup');
    expect(task.priority).toBe(0);
    expect(task.seriesMonthDays).toEqual([]);
  });

  // The column names reach SQL as text, so this is the guard that matters.
  it('ignores a column name carrying SQL instead of executing it', () => {
    const evil = [{ id: 't1', title: 'Nice try', created_at: '2025-01-01T00:00:00.000Z', 'x"); DROP TABLE tasks; --': 'boom' }];
    expect(() => dbReplaceAllData({ tasks: evil })).not.toThrow();
    expect(dbTableColumns('tasks')).toContain('id'); // table still exists
    expect(dbGetAllTasks()[0].title).toBe('Nice try');
  });

  it('leaves the old data in place when the restore throws part way', () => {
    dbInsertTask(makeTask({ id: 'original', title: 'Still here' }));
    const good = dbExportTables();

    // A row whose id is the right type but whose value violates NOT NULL —
    // enough to fail the insert after the DELETEs have already run.
    const broken = { ...good, tasks: [{ id: 't1', title: 'ok' }, { id: null, title: 'bad' }] };
    expect(() => dbReplaceAllData(broken as never)).toThrow();

    // The whole thing is one transaction, so the failure rolled the DELETEs
    // back too and the user still has what they had.
    expect(dbGetAllTasks().map(t => t.id)).toEqual(['original']);
  });

  it('restores an empty backup to an empty database without throwing', () => {
    dbInsertTask(makeTask({ id: 't1' }));
    dbReplaceAllData({});
    expect(dbGetAllTasks()).toHaveLength(0);
  });

  it('does not carry the API key out of the database', () => {
    dbSetSetting('anthropicApiKey', 'sk-ant-secret');
    dbSetSetting('themeMode', 'dark');
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });

    const keys = backup.tables.settings.map(r => r.key);
    expect(keys).not.toContain('anthropicApiKey');
    expect(keys).toContain('themeMode');
    expect(serializeBackup(backup)).not.toContain('sk-ant-secret');
  });

  // Restoring must not wipe a key the user entered on this device: the backup
  // deliberately doesn't carry one, so there'd be nothing to put it back from.
  it('leaves an existing API key in place across a restore', () => {
    dbSetSetting('anthropicApiKey', 'sk-ant-local');
    dbSetSetting('themeMode', 'dark');
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });

    dbSetSetting('themeMode', 'light'); // a change the restore should undo
    dbReplaceAllData(backup.tables);

    expect(dbGetSetting('anthropicApiKey')).toBe('sk-ant-local');
    expect(dbGetSetting('themeMode')).toBe('dark');
  });

  it('keeps the device key even when restoring a backup that carries one', () => {
    dbSetSetting('anthropicApiKey', 'sk-ant-local');
    // A hand-edited file, or one from a build that didn't redact.
    dbReplaceAllData({ settings: [{ key: 'anthropicApiKey', value: 'sk-ant-from-file' }] });
    expect(dbGetSetting('anthropicApiKey')).toBe('sk-ant-local');
  });

  it('does not invent an API key row when the device has none', () => {
    dbReplaceAllData({ settings: [{ key: 'themeMode', value: 'dark' }] });
    expect(dbGetSetting('anthropicApiKey')).toBeNull();
  });

  // A restore from another device used to bring that device's sync id along,
  // after which each skipped the other's payloads as its own echoes while the
  // pull cursor moved past them: every change from the other device dropped.
  it('keeps this device\'s sync identity and cursors across a restore', () => {
    dbSetSetting('syncDeviceId', 'device-A');
    dbSetSetting('syncCursor:cloudkit:pull', 'a-cursor');
    dbSetSetting('themeMode', 'dark');
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });
    const keys = backup.tables.settings.map(r => r.key);
    expect(keys).not.toContain('syncDeviceId');
    expect(keys).not.toContain('syncCursor:cloudkit:pull');

    dbSetSetting('syncDeviceId', 'device-B');
    dbSetSetting('syncCursor:cloudkit:pull', 'b-cursor');
    dbReplaceAllData({
      settings: [
        ...backup.tables.settings,
        // A file from a build that exported them anyway.
        { key: 'syncDeviceId', value: 'device-A' },
        { key: 'syncCursor:cloudkit:pull', value: 'a-cursor' },
      ],
    });

    expect(dbGetSetting('syncDeviceId')).toBe('device-B');
    expect(dbGetSetting('syncCursor:cloudkit:pull')).toBe('b-cursor');
    expect(dbGetSetting('themeMode')).toBe('dark');
  });

  it('does not adopt a backed-up sync id on a device that has none', () => {
    dbReplaceAllData({ settings: [{ key: 'syncDeviceId', value: 'device-A' }] });
    expect(dbGetSetting('syncDeviceId')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Groceries
// ---------------------------------------------------------------------------

/**
 * Inserts a catalog row *and*, when it says it's on the list, its membership of
 * the list at home.
 *
 * Membership lives in `grocery_list_items` now (see `GroceryListEntry`), so a
 * fixture that only inserts the item describes a row in nobody's trolley — and
 * every test below that finishes a trip or clears a list would then find
 * nothing. The item's own four columns are the home entry's mirror, so writing
 * both here is exactly what "this row is on the list, ticked" has always meant.
 */
function insertListedGroceryItem(item: GroceryItem): void {
  dbInsertGroceryItem(item);
  if (!item.onList) return;
  dbSetGroceryListEntry({
    itemId: item.id,
    listId: null,
    checked: item.checked,
    sortOrder: item.sortOrder,
    choiceGroup: item.choiceGroup,
    pinned: false, checkedAt: null, addedAt: item.lastAddedAt ?? item.createdAt,
  });
}

function makeGroceryItem(overrides: Partial<GroceryItem> & { id: string; name: string }): GroceryItem {
  return {
    nameFromScan: false,
    nameKey: overrides.name.toLowerCase(),
    preferredProductId: null,
    productStrict: false,
    aisle: 'Other',
    quantity: null,
    quantityFromRecipe: false,
    note: '',
    onList: true,
    checked: false,
    sortOrder: 1,
    purchaseCount: 0,
    lastAddedAt: null,
    lastPurchasedAt: null,
    purchaseIntervalDays: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    onHandUntil: null,
    sourceRecipeId: null,
    sourceRecipeTitle: null,
    choiceGroup: null,
    isStaple: false,
    expiresAt: null,
    frozenAt: null,
    openedAt: null,
    runningLowAt: null,
    shelfLifeDays: null,
    useUpTask: null,
    pantryCheckDeclinedAt: null,
    pantryReviewedAt: null,
    usedUpCount: 0,
    spoiledCount: 0,
    lastSpoiledAt: null,
    varietyOfKey: null, nutrition: null, backfillDismissedFields: [],
    lastPriceMinor: null,
    lastPricedAt: null,
    lastPriceQuantity: null, priceHistory: [],
    ...overrides,
  };
}

function makeProduct(
  overrides: Partial<ItemProduct> & { id: string; itemId: string }
): ItemProduct {
  const brand = overrides.brand ?? null;
  const variant = overrides.variant ?? null;
  return {
    brand,
    variant,
    productKey: `${(brand ?? '').toLowerCase()}|${(variant ?? '').toLowerCase()}`,
    rating: null,
    nutrition: null,
    note: '',
    purchaseCount: 0,
    lastPurchasedAt: null,
    gtin: null,
    onHandUntil: null,
    expiresAt: null,
    frozenAt: null,
    openedAt: null,
    isPortion: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeShop(overrides: { id: string; name: string }): Shop {
  return {
    nameKey: overrides.name.toLowerCase(),
    sortOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    excludeFromSuggestions: false,
    receiptStyle: 'itemized' as const,
    aisles: null,
    aisleOrder: null,
    ...overrides,
  };
}

function makeShopLink(overrides: Partial<ItemShopLink> & { itemId: string; shopId: string }): ItemShopLink {
  return {
    purchaseCount: 0,
    lastPurchasedAt: null,
    unavailableAt: null,
    lastPriceMinor: null,
    lastPricedAt: null,
    lastPriceQuantity: null,
    priceHistory: [],
    productId: null,
    unavailableProductIds: {},
    ...overrides,
  };
}

describe('grocery items', () => {
  it('round-trips every field through rowToGroceryItem', () => {
    const item = makeGroceryItem({
      id: 'g1',
      name: 'Whole Milk',
      nameKey: 'whole milk',
      aisle: 'Dairy & Eggs',
      quantity: '2 gal',
      note: 'the blue cap one',
      onList: true,
      checked: true,
      sortOrder: 4,
      purchaseCount: 12,
      lastAddedAt: '2026-08-01T00:00:00.000Z',
      lastPurchasedAt: '2026-07-25T00:00:00.000Z',
      sourceRecipeId: 'recipe-1',
      sourceRecipeTitle: 'Chili',
      isStaple: true,
      expiresAt: '2026-08-17',
      useUpTask: true,
      pantryCheckDeclinedAt: null,
      pantryReviewedAt: '2026-08-20T09:00:00.000Z',
      usedUpCount: 0,
      spoiledCount: 0,
      lastSpoiledAt: null,
      varietyOfKey: null,
      nutrition: {
        basis: 'per100g',
        servingGrams: 240,
        servingText: '1 cup (240ml)',
        // Deliberately a partial panel: a source that never mentioned fibre is
        // the ordinary case, and the absent key has to survive the column
        // rather than come back as a confident zero.
        amounts: { calorieKcal: 61, proteinG: 3.2, fatG: 3.3, sugarG: 5.1 },
        portions: [],
        source: 'fdc',
        sourceId: '746782',
        recordedAt: '2026-08-21T10:00:00.000Z',
      },
      backfillDismissedFields: ['substitutes'],
      preferredProductId: 'p1',
      productStrict: true,
      nameFromScan: true,
    });
    insertListedGroceryItem(item);

    expect(dbGetAllGroceryItems()).toEqual([item]);
  });

  // Absent and empty are two answers (see GroceryItem.foodKinds): never filed,
  // so the name's guess applies, and filed as nothing. Both have to survive.
  it('round-trips a food-kind filing, keeping absent and empty apart', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Tofurky', foodKinds: ['protein'] }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Rice', nameKey: 'rice', foodKinds: [] }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g3', name: 'Kale', nameKey: 'kale' }));
    const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i]));
    expect(byId.get('g1')!.foodKinds).toEqual(['protein']);
    expect(byId.get('g2')!.foodKinds).toEqual([]);
    expect('foodKinds' in byId.get('g3')!).toBe(false);

    dbUpdateGroceryItem({ ...byId.get('g3')!, foodKinds: ['vegetable', 'herb'] });
    expect(dbGetAllGroceryItems().find(i => i.id === 'g3')!.foodKinds).toEqual(['vegetable', 'herb']);
  });


  // A trip is the only thing that writes the rolling window, and it has to land
  // at both levels — the item's run is the fallback for a trip that named no
  // store. See GroceryItem.priceHistory.
  it('records a priced trip into the rolling window, at both levels', () => {
    const shop = { id: 's1', name: 'Costco', nameKey: 'costco', sortOrder: 1,
      createdAt: '2026-01-01T00:00:00.000Z', excludeFromSuggestions: false,
      receiptStyle: 'itemized' as const, aisles: null, aisleOrder: null };
    dbInsertGroceryShop(shop);
    const item = makeGroceryItem({
      id: 'g1', name: 'Olive oil', onList: true, checked: true, quantity: '1 l',
    });
    insertListedGroceryItem(item);

    dbFinishGroceryShopping('2026-08-01T00:00:00.000Z', shop.id, {}, { g1: 1299 });

    // productId null: this row names no preferred product, which is the honest
    // record of not knowing which box came home. See PriceObservation.
    expect(dbGetAllGroceryItems()[0].priceHistory).toEqual([
      { minor: 1299, quantity: '1 l', at: '2026-08-01T00:00:00.000Z', productId: null },
    ]);
    expect(dbGetAllItemShopLinks()[0].priceHistory).toEqual([
      { minor: 1299, quantity: '1 l', at: '2026-08-01T00:00:00.000Z', productId: null },
    ]);
  });

  // A quantity a recipe wrote is the cooking amount ("3 cups"), not the pack
  // that came home, so the price pairs with nothing rather than with that.
  it('records a price against no quantity when a recipe wrote the row’s quantity', () => {
    const shop = { id: 's1', name: 'Costco', nameKey: 'costco', sortOrder: 1,
      createdAt: '2026-01-01T00:00:00.000Z', excludeFromSuggestions: false,
      receiptStyle: 'itemized' as const, aisles: null, aisleOrder: null };
    dbInsertGroceryShop(shop);
    const item = makeGroceryItem({
      id: 'g1', name: 'Milk', onList: true, checked: true, quantity: '3 cups', quantityFromRecipe: true,
    });
    insertListedGroceryItem(item);

    dbFinishGroceryShopping('2026-08-01T00:00:00.000Z', shop.id, {}, { g1: 429 });

    const after = dbGetAllGroceryItems()[0];
    expect(after.lastPriceMinor).toBe(429);
    expect(after.lastPriceQuantity).toBeNull();
    expect(after.priceHistory[0].quantity).toBeNull();
    const link = dbGetAllItemShopLinks()[0];
    expect(link.lastPriceMinor).toBe(429);
    expect(link.lastPriceQuantity).toBeNull();
    expect(link.priceHistory[0].quantity).toBeNull();
  });

  it('clears a typed quantity once the item is bought, so a later plain add starts blank', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Pasta', onList: true, checked: true, quantity: '1 lb' });
    insertListedGroceryItem(item);

    dbFinishGroceryShopping('2026-08-01T00:00:00.000Z', null, {}, {});

    expect(dbGetAllGroceryItems()[0].quantity).toBeNull();
  });

  it('appends each trip to the window, newest first', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Olive oil', onList: true, checked: true });
    insertListedGroceryItem(item);

    dbFinishGroceryShopping('2026-06-01T00:00:00.000Z', null, {}, { g1: 1299 });
    // Back in the trolley for a second trip. Through the membership table, not
    // the row: the item's own `checked` is that entry's mirror now, so writing
    // it directly would leave the trip nothing to find.
    dbSetGroceryListEntry({
      itemId: 'g1', listId: null, checked: true, sortOrder: 1,
      choiceGroup: null, pinned: false, checkedAt: null, addedAt: '2026-07-01T00:00:00.000Z',
    });
    dbFinishGroceryShopping('2026-08-01T00:00:00.000Z', null, {}, { g1: 1399 });

    expect(dbGetAllGroceryItems()[0].priceHistory.map(o => o.minor)).toEqual([1399, 1299]);
  });

  it('keeps a checked row\'s check time and drops it once the row is unchecked', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Olive oil', onList: true }));
    const entry = {
      itemId: 'g1', listId: null, checked: true, sortOrder: 1, choiceGroup: null,
      pinned: false, checkedAt: '2026-07-01T10:00:00.000Z', addedAt: '2026-07-01T00:00:00.000Z',
    };

    dbSetGroceryListEntry(entry);
    expect(dbGetAllGroceryListEntries()[0].checkedAt).toBe('2026-07-01T10:00:00.000Z');

    // Even an entry that still carries a time stores none once it is unchecked.
    dbSetGroceryListEntry({ ...entry, checked: false });
    expect(dbGetAllGroceryListEntries()[0].checkedAt).toBeNull();
  });

  it('stores a pin on the entry and a finished trip clears the ones left behind', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Olive oil', onList: true, checked: true }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Salt', onList: true }));
    const base = { listId: null, sortOrder: 1, choiceGroup: null, checkedAt: null, addedAt: '2026-07-01T00:00:00.000Z' };
    dbSetGroceryListEntry({ ...base, itemId: 'g1', checked: true, pinned: true });
    dbSetGroceryListEntry({ ...base, itemId: 'g2', checked: false, pinned: true });
    expect(dbGetAllGroceryListEntries().map(e => e.pinned)).toEqual([true, true]);

    dbFinishGroceryShopping('2026-08-01T00:00:00.000Z');

    const left = dbGetAllGroceryListEntries();
    expect(left.map(e => e.itemId)).toEqual(['g2']);
    expect(left[0].pinned).toBe(false);
  });

  it('records nothing for a trip that named no price', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Olive oil', onList: true, checked: true });
    insertListedGroceryItem(item);

    dbFinishGroceryShopping('2026-08-01T00:00:00.000Z', null, {}, {});

    expect(dbGetAllGroceryItems()[0].priceHistory).toEqual([]);
  });

  // A product is a clause beside the name, never part of it — so an item that
  // names one keeps the same name_key an unnamed one would have, and stays the
  // row a recipe calling for "cottage cheese" matches. See ItemProduct.
  it('stores a product without disturbing the item’s name key', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Cottage cheese', nameKey: 'cottage cheese' });
    insertListedGroceryItem(item);
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: 'Good Culture', variant: 'low fat' }));
    dbUpdateGroceryItem({ ...item, preferredProductId: 'p1' });

    const [read] = dbGetAllGroceryItems();
    expect(read.preferredProductId).toBe('p1');
    expect(read.nameKey).toBe('cottage cheese');
    expect(dbGetAllItemProducts()).toEqual([
      expect.objectContaining({ id: 'p1', itemId: 'g1', brand: 'Good Culture', variant: 'low fat' }),
    ]);
  });

  it('upserts a product by id, so editing one is not a second row', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread' }));
    const product = makeProduct({ id: 'p1', itemId: 'g1', brand: "Arnold's", variant: 'wheat' });
    dbSetItemProduct(product);
    dbSetItemProduct({ ...product, variant: 'white', productKey: "arnolds|white", rating: 'avoid', note: 'Too soft' });

    const products = dbGetAllItemProducts();
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ variant: 'white', rating: 'avoid', note: 'Too soft' });
  });

  // The no-duplicates guarantee lives in SQLite, not in a store method a
  // future call site could go around — same as grocery_items.name_key.
  it('refuses two products of one item with the same key', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: "Arnold's", variant: 'wheat' }));
    expect(() =>
      dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g1', brand: "Arnold's", variant: 'wheat' }))
    ).toThrow();
  });

  // A merge re-parents the loser's boxes with this upsert and then deletes the
  // loser, whose cascade removes every box still pointing at it.
  it('re-parents a product when its row is written under another item, and it survives the old item’s delete', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Stroopwafels' }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Maple stroopwafel' }));
    const product = makeProduct({ id: 'p1', itemId: 'g2', brand: 'Maple Terroir', variant: 'maple' });
    dbSetItemProduct(product);
    dbSetProductGtin('p1', '00629098282008');

    dbSetItemProduct({ ...product, itemId: 'g1' });
    dbDeleteGroceryItem('g2');

    expect(dbGetAllItemProducts()).toEqual([
      expect.objectContaining({ id: 'p1', itemId: 'g1', brand: 'Maple Terroir', gtin: '00629098282008' }),
    ]);
  });

  it('leaves a box’s barcode alone when the row is rewritten', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Sausage' }));
    const product = makeProduct({ id: 'p1', itemId: 'g1', brand: 'Beyond Meat', variant: 'Cajun' });
    dbSetItemProduct(product);
    dbSetProductGtin('p1', '00850003201115');
    // The upsert deliberately carries no `gtin` column, so a stale value on the
    // row handed in can't wipe a link — see dbSetItemProduct.
    dbSetItemProduct({ ...product, note: 'the green packet' });

    expect(dbGetAllItemProducts()[0]).toMatchObject({
      note: 'the green packet',
      gtin: '00850003201115',
    });
  });

  // A box's own label panel, unlike its barcode, is an ordinary column of the
  // upsert: rewriting the row is how a corrected or re-fetched panel lands.
  it('round-trips a box’s nutrition, and lets a rewrite replace it', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Yogurt' }));
    const panel = {
      basis: 'perServing' as const,
      servingGrams: 170,
      servingText: '1 container (170g)',
      amounts: { calorieKcal: 90, proteinG: 15, sugarG: 4 },
      portions: [],
      source: 'openFoodFacts' as const,
      sourceId: '0894700010045',
      recordedAt: '2026-08-21T10:00:00.000Z',
    };
    const product = makeProduct({ id: 'p1', itemId: 'g1', brand: 'Fage', variant: '0%', nutrition: panel });
    dbSetItemProduct(product);
    expect(dbGetAllItemProducts()[0].nutrition).toEqual(panel);

    const corrected = { ...panel, amounts: { ...panel.amounts, proteinG: 18 }, source: 'manual' as const };
    dbSetItemProduct({ ...product, nutrition: corrected });
    expect(dbGetAllItemProducts()[0].nutrition).toEqual(corrected);
  });

  // A GTIN denotes one box in the world, so pointing it at a second one has to
  // take it off the first rather than fail or duplicate.
  it('moves a barcode off the box that held it', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Sausage' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: 'Beyond Meat' }));
    dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g1', brand: 'Field Roast' }));
    dbSetProductGtin('p1', '00850003201115');
    dbSetProductGtin('p2', '00850003201115');

    const byId = Object.fromEntries(dbGetAllItemProducts().map(p => [p.id, p.gtin]));
    expect(byId).toEqual({ p1: null, p2: '00850003201115' });
  });

  it('is a no-op to re-claim a barcode the same box already has', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Sausage' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: 'Beyond Meat' }));
    dbSetProductGtin('p1', '00850003201115');
    dbSetProductGtin('p1', '00850003201115');

    expect(dbGetAllItemProducts()[0].gtin).toBe('00850003201115');
  });

  // The uniqueness guarantee lives in SQLite rather than only in the write
  // path, same as the product-key index above.
  it('refuses two boxes claiming one barcode behind dbSetProductGtin’s back', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Sausage' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: 'Beyond Meat' }));
    dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g1', brand: 'Field Roast' }));
    dbSetProductGtin('p1', '00850003201115');
    expect(() =>
      mockRawDb
        .prepare('UPDATE grocery_item_products SET gtin = ? WHERE id = ?')
        .run('00850003201115', 'p2')
    ).toThrow();
  });

  // Partial index: the barcode-less majority isn't indexed and can't collide
  // with itself.
  it('allows any number of boxes with no barcode', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: "Arnold's" }));
    dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g1', brand: "Dave's" }));

    expect(dbGetAllItemProducts().every(p => p.gtin === null)).toBe(true);
  });

  it('drops the link with the box, so a deleted product frees its barcode', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Sausage' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: 'Beyond Meat' }));
    dbSetProductGtin('p1', '00850003201115');
    dbDeleteItemProduct('p1');
    dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g1', brand: 'Field Roast' }));

    expect(() => dbSetProductGtin('p2', '00850003201115')).not.toThrow();
    expect(dbGetAllItemProducts()[0].gtin).toBe('00850003201115');
  });

  // Scoped to the item, not the catalog: two items may both have a "store
  // brand" product and those are two different boxes.
  it('allows the same product key under two different items', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread' }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Milk' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: null, variant: 'store brand' }));
    dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g2', brand: null, variant: 'store brand' }));

    expect(dbGetAllItemProducts()).toHaveLength(2);
  });

  it('round-trips the middle rating', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Chips' }));
    mockRawDb
      .prepare('INSERT INTO grocery_item_products (id, item_id, brand, product_key, rating, created_at) VALUES (?,?,?,?,?,?)')
      .run('p1', 'g1', 'Cape Cod', 'cape cod|', 'fine', '2026-01-01T00:00:00.000Z');

    expect(dbGetAllItemProducts()[0].rating).toBe('fine');
  });

  // Anything that isn't one of the three known ratings reads as no opinion, so a
  // column written by a newer build can't render as a rating this one can't
  // explain.
  it('reads an unknown rating as no opinion', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread' }));
    mockRawDb
      .prepare('INSERT INTO grocery_item_products (id, item_id, brand, product_key, rating, created_at) VALUES (?,?,?,?,?,?)')
      .run('p1', 'g1', "Arnold's", 'arnolds|', 'adored', '2026-01-01T00:00:00.000Z');

    expect(dbGetAllItemProducts()[0].rating).toBeNull();
  });

  // "Freeze some" (#2925): the one unnamed box an item can have.
  it('round-trips a frozen portion, and reads a box written before the column as not one', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Chicken thighs' }));
    dbSetItemProduct(makeProduct({
      id: 'p1', itemId: 'g1', brand: null, variant: null, productKey: PORTION_PRODUCT_KEY,
      isPortion: true, frozenAt: '2026-08-01T12:00:00.000Z',
    }));
    // Written the way a build from before the column would have written it.
    mockRawDb
      .prepare('INSERT INTO grocery_item_products (id, item_id, brand, product_key, created_at) VALUES (?,?,?,?,?)')
      .run('p2', 'g1', 'Bell & Evans', 'bell evans|', '2026-01-01T00:00:00.000Z');

    const byId = Object.fromEntries(dbGetAllItemProducts().map(p => [p.id, p]));
    expect(byId.p1).toMatchObject({ isPortion: true, frozenAt: '2026-08-01T12:00:00.000Z', brand: null });
    expect(byId.p2.isPortion).toBe(false);
  });

  it('holds an item to one portion, through the same key index as its brands', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Chicken thighs' }));
    const portion = makeProduct({
      id: 'p1', itemId: 'g1', brand: null, variant: null, productKey: PORTION_PRODUCT_KEY, isPortion: true,
    });
    dbSetItemProduct(portion);
    expect(() => dbSetItemProduct({ ...portion, id: 'p2' })).toThrow();
  });

  // Hand-written, because FKs are off — a box that isn't a box *of* anything
  // is unreadable, not merely orphaned.
  it('deletes an item’s products with the item', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: "Arnold's", variant: 'wheat' }));
    dbDeleteGroceryItem('g1');

    expect(dbGetAllItemProducts()).toEqual([]);
  });

  // Both directions of the cascade: the item that preferred it, and the store
  // links that named it. See dbDeleteItemProduct.
  it('writes a store link\'s price history, so an undone trip leaves none behind', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
    dbInsertGroceryShop(makeShop({ id: 's1', name: 'Safeway' }));
    const history: ItemShopLink['priceHistory'] = [{ at: '2026-03-01T00:00:00.000Z', minor: 399, quantity: null, productId: null }];
    dbSetItemShopLink(makeShopLink({ itemId: 'g1', shopId: 's1', priceHistory: history }));
    expect(dbGetAllItemShopLinks()[0].priceHistory).toEqual(history);
    dbSetItemShopLink(makeShopLink({ itemId: 'g1', shopId: 's1', priceHistory: [] }));
    expect(dbGetAllItemShopLinks()[0].priceHistory).toEqual([]);
  });

  it('takes every pointer at a product with it when the product goes', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread', preferredProductId: 'p1' }));
    dbInsertGroceryShop(makeShop({ id: 's1', name: 'Safeway' }));
    dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: "Arnold's", variant: 'wheat' }));
    dbSetItemShopLink(makeShopLink({
      itemId: 'g1',
      shopId: 's1',
      productId: 'p1',
      unavailableProductIds: { p1: '2026-03-04T00:00:00.000Z', p2: '2026-03-05T00:00:00.000Z' },
    }));

    dbDeleteItemProduct('p1');

    expect(dbGetAllGroceryItems()[0].preferredProductId).toBeNull();
    const [link] = dbGetAllItemShopLinks();
    expect(link.productId).toBeNull();
    // Only the deleted one: a claim about a different box is untouched.
    expect(link.unavailableProductIds).toEqual({ p2: '2026-03-05T00:00:00.000Z' });
  });

  it('round-trips productStrict, defaulting an untouched row to off', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Cottage cheese', productStrict: true }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Milk' }));

    const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i.productStrict]));
    expect(byId.get('g1')).toBe(true);
    expect(byId.get('g2')).toBe(false);
  });

  // Every row that predates the column has no opinion about which one to buy,
  // and nothing backfills one out of the name.
  it('reads a row written without a preferred product as having none', () => {
    mockRawDb
      .prepare('INSERT INTO grocery_items (id, name, name_key, created_at) VALUES (?,?,?,?)')
      .run('g1', 'Milk', 'milk', '2026-01-01T00:00:00.000Z');

    const [read] = dbGetAllGroceryItems();
    expect(read.preferredProductId).toBeNull();
    expect(read.productStrict).toBe(false);
  });

  // The map is JSON in SQLite, so it has to survive a malformed blob — from a
  // sync merge, a hand-edited backup, or an install that upgraded across the
  // migration. Unknown always counts, so "no claims" is the safe answer.
  it('reads a malformed unavailable_product_ids blob as no claims', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
    dbInsertGroceryShop(makeShop({ id: 's1', name: 'Safeway' }));
    mockRawDb
      .prepare('INSERT INTO grocery_item_shops (item_id, shop_id, unavailable_product_ids) VALUES (?,?,?)')
      .run('g1', 's1', 'not json');

    expect(dbGetAllItemShopLinks()[0].unavailableProductIds).toEqual({});
  });

  // The tri-state, which a plain INTEGER NOT NULL DEFAULT 0 would have
  // flattened: unanswered has to survive as unanswered, or every item in the
  // catalog reads as an explicit "no use-up task". See GroceryItem.useUpTask.
  it('keeps useUpTask\'s three states apart', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', useUpTask: null }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Eggs', useUpTask: false }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g3', name: 'Bread', useUpTask: true }));

    const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i.useUpTask]));
    expect(byId.get('g1')).toBeNull();
    expect(byId.get('g2')).toBe(false);
    expect(byId.get('g3')).toBe(true);
  });

  // Same reading as in_catalog above: a row written before the column existed
  // has never been asked the question.
  it('reads a row written without use_up_task or expires_at as unanswered and undated', () => {
    mockRawDb
      .prepare('INSERT INTO grocery_items (id, name, name_key, created_at) VALUES (?,?,?,?)')
      .run('g9', 'Milk', 'milk', '2026-01-01T00:00:00.000Z');
    const [item] = dbGetAllGroceryItems();
    expect(item.useUpTask).toBeNull();
    expect(item.expiresAt).toBeNull();
  });

  it('leaves sourceRecipeId/sourceRecipeTitle null when the item was never added from a recipe', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
    const item = dbGetAllGroceryItems()[0];
    expect(item.sourceRecipeId).toBeNull();
    expect(item.sourceRecipeTitle).toBeNull();
  });

  it('keeps null quantity null rather than turning it into a string', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
    expect(dbGetAllGroceryItems()[0].quantity).toBeNull();
  });

  it('round-trips quantityFromRecipe, defaulting false for a row that never sets it', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Rice', quantity: '3/4 cup', quantityFromRecipe: true }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Milk' }));

    const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i.quantityFromRecipe]));
    expect(byId.get('g1')).toBe(true);
    expect(byId.get('g2')).toBe(false);
  });

  it('stores booleans as 0/1 and reads them back as booleans', () => {
    insertListedGroceryItem(makeGroceryItem({
      id: 'g1', name: 'Milk', onList: false, checked: false,
    }));
    const raw = mockRawDb.prepare('SELECT on_list, checked FROM grocery_items WHERE id = ?').get('g1') as {
      on_list: number;
      checked: number;
    };
    expect(raw.on_list).toBe(0);
    expect(raw.checked).toBe(0);

    const item = dbGetAllGroceryItems()[0];
    expect(item.onList).toBe(false);
    expect(item.checked).toBe(false);
  });

  // Retired, never dropped — the same treatment `task_groups.completed_at`
  // gets. Asserted so a future migration can't quietly stop satisfying the
  // column's NOT NULL.
  it('still writes the retired in_catalog column', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', onList: false }));
    const raw = mockRawDb
      .prepare('SELECT in_catalog FROM grocery_items WHERE id = ?')
      .get('g1') as { in_catalog: number };
    expect(raw.in_catalog).toBe(1);
  });

  // The no-duplicates guarantee lives in the schema, not in a store method a
  // future call site could bypass.
  it('rejects a second row with the same name_key', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', nameKey: 'milk' }));
    expect(() =>
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'MILK', nameKey: 'milk' }))
    ).toThrow();
  });

  it('updates in place', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Milk' });
    insertListedGroceryItem(item);
    dbUpdateGroceryItem({ ...item, aisle: 'Dairy & Eggs', quantity: '1 gal' });

    const [after] = dbGetAllGroceryItems();
    expect(after.aisle).toBe('Dairy & Eggs');
    expect(after.quantity).toBe('1 gal');
  });

  // The four mirror columns follow the entries alone, so an undo writing back
  // a snapshot taken before a tick can't untick a row the entry says is
  // checked, or put a row back "on the list" with no entry.
  it('leaves the list mirror columns to the entries', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Milk' });
    insertListedGroceryItem(item);
    dbUpdateGroceryItem({ ...item, onList: false, checked: true, choiceGroup: 'g', sortOrder: 99 });

    const [after] = dbGetAllGroceryItems();
    expect(after).toMatchObject({ onList: true, checked: false, choiceGroup: null });
    expect(after.sortOrder).not.toBe(99);
  });

  it('keeps the row\'s sync stamp when a check only moves the mirror', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Milk' });
    insertListedGroceryItem(item);
    mockRawDb.prepare("UPDATE grocery_items SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'g1'").run();
    const [entry] = dbGetAllGroceryListEntries();

    dbSetGroceryListEntry({ ...entry, checked: true });

    expect(dbGetAllGroceryItems()[0].checked).toBe(true);
    const stamp = mockRawDb.prepare("SELECT updated_at FROM grocery_items WHERE id = 'g1'").get();
    expect(stamp).toEqual({ updated_at: '2026-01-01T00:00:00.000Z' });
  });

  // Only the finish-trip write used to set price_history, so writing back a
  // "before" row (an undone trip, a merge) left the undone price in it.
  it('writes the price history with the rest of the row', () => {
    const item = makeGroceryItem({ id: 'g1', name: 'Milk' });
    insertListedGroceryItem(item);
    const history: GroceryItem['priceHistory'] = [{ at: '2026-03-01T00:00:00.000Z', minor: 399, quantity: null, productId: null }];
    dbUpdateGroceryItem({ ...item, priceHistory: history });
    expect(dbGetAllGroceryItems()[0].priceHistory).toEqual(history);
    dbUpdateGroceryItem({ ...item, priceHistory: [] });
    expect(dbGetAllGroceryItems()[0].priceHistory).toEqual([]);
  });

  // A manual merge's other half: rows in other stores that named the loser.
  it('repoints food log entries to a merged item, and puts back only those on undo', () => {
    mockRawDb.exec('DELETE FROM food_logs');
    const ins = mockRawDb.prepare(
      "INSERT INTO food_logs (id, day_key, at_iso, label, item_id, nutrition, created_at) VALUES (?, '2026-03-01', '2026-03-01T12:00:00.000Z', 'x', ?, '{}', '2026-03-01')"
    );
    ins.run('f1', 'loser');
    ins.run('f2', 'winner');
    const snap = dbRepointItemReferences('loser', 'winner');
    const items = () => mockRawDb.prepare('SELECT id, item_id FROM food_logs ORDER BY id').all();
    expect(items()).toEqual([{ id: 'f1', item_id: 'winner' }, { id: 'f2', item_id: 'winner' }]);
    dbRestoreRepoint(snap);
    expect(items()).toEqual([{ id: 'f1', item_id: 'loser' }, { id: 'f2', item_id: 'winner' }]);
  });

  it('repoints a food log entry naming a box the merge folded, and puts it back on undo', () => {
    mockRawDb.exec('DELETE FROM food_logs');
    mockRawDb.prepare(
      "INSERT INTO food_logs (id, day_key, at_iso, label, item_id, product_id, nutrition, created_at) VALUES ('f1', '2026-03-01', '2026-03-01T12:00:00.000Z', 'x', 'loser', 'box-l', '{}', '2026-03-01')"
    ).run();
    const snap = dbRepointItemReferences('loser', 'winner', new Map([['box-l', 'box-w'], ['box-kept', 'box-kept']]));
    const row = () => mockRawDb.prepare('SELECT item_id, product_id FROM food_logs').get();
    expect(row()).toEqual({ item_id: 'winner', product_id: 'box-w' });
    dbRestoreRepoint(snap);
    expect(row()).toEqual({ item_id: 'loser', product_id: 'box-l' });
  });

  it('deletes', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
    dbDeleteGroceryItem('g1');
    expect(dbGetAllGroceryItems()).toEqual([]);
  });

  describe('receipt aliases', () => {
    const alias = (id: string, itemId: string, rawKey: string, shopId = 'shop-1') => ({
      id, shopId, rawKey, itemId, hitCount: 1,
      createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt: '2026-01-01T00:00:00.000Z',
    });

    it('goes with the item it was taught for', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Cilantro' }));
      dbSetStoreAlias(alias('a1', 'g1', 'grn onion'));

      dbDeleteGroceryItem('g1');

      expect(dbGetAllStoreAliases()).toEqual([]);
    });

    // Which is why mergeItems re-points first — see dbRepointStoreAliases.
    it('survives the merge cascade when re-pointed first', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Cilantro' }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Coriander' }));
      dbSetStoreAlias(alias('a1', 'g1', 'grn onion'));
      dbSetStoreAlias(alias('a2', 'g2', 'corndr'));

      dbRepointStoreAliases('g1', 'g2');
      dbDeleteGroceryItem('g1');

      const after = dbGetAllStoreAliases();
      expect(after).toHaveLength(2);
      expect(after.every(a => a.itemId === 'g2')).toBe(true);
      expect(after.map(a => a.rawKey).sort()).toEqual(['corndr', 'grn onion']);
    });

    it('leaves other items alone', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Cilantro' }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Coriander' }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g3', name: 'Bread' }));
      dbSetStoreAlias(alias('a1', 'g1', 'grn onion'));
      dbSetStoreAlias(alias('a3', 'g3', 'wht loaf'));

      dbRepointStoreAliases('g1', 'g2');

      const byId = new Map(dbGetAllStoreAliases().map(a => [a.id, a.itemId]));
      expect(byId.get('a1')).toBe('g2');
      expect(byId.get('a3')).toBe('g3');
    });
  });

  describe('substitute links', () => {
    const link = (
      itemId: string,
      subItemId: string,
      note: string | null = null,
      ratio: { ratioFrom: string | null; ratioTo: string | null } = { ratioFrom: null, ratioTo: null }
    ) => ({
      itemId,
      subItemId,
      note,
      createdAt: '2026-01-01T00:00:00.000Z',
      standing: false,
      ...ratio,
    });

    beforeEach(() => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Butter', nameKey: 'butter' }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Margarine', nameKey: 'margarine' }));
    });

    it('round-trips a link and its note', () => {
      dbSetItemSubLink(link('g1', 'g2', 'Not for baking'));
      expect(dbGetAllItemSubLinks()).toEqual([
        {
          itemId: 'g1', subItemId: 'g2', note: 'Not for baking', createdAt: '2026-01-01T00:00:00.000Z',
          ratioFrom: null, ratioTo: null, standing: false,
        },
      ]);
    });

    it('upserts the note without minting a second row or moving the stamp', () => {
      dbSetItemSubLink(link('g1', 'g2', 'Not for baking'));
      dbSetItemSubLink({ ...link('g1', 'g2', 'Frying only'), createdAt: '2026-09-09T00:00:00.000Z' });

      const rows = dbGetAllItemSubLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0].note).toBe('Frying only');
      expect(rows[0].createdAt).toBe('2026-01-01T00:00:00.000Z');
    });

    it('round-trips the either-one flag, and reads an ordinary link without it', () => {
      dbSetItemSubLink({ ...link('g1', 'g2', null), either: true });
      expect(dbGetAllItemSubLinks()[0].either).toBe(true);
      dbSetItemSubLink(link('g1', 'g2', null));
      expect(dbGetAllItemSubLinks()[0]).not.toHaveProperty('either');
    });

    it('round-trips a ratio, and upserts it in place like the note', () => {
      dbSetItemSubLink(link('g1', 'g2', null, { ratioFrom: '1 clove', ratioTo: '1/4 tsp' }));
      expect(dbGetAllItemSubLinks()[0]).toMatchObject({ ratioFrom: '1 clove', ratioTo: '1/4 tsp' });

      dbSetItemSubLink(link('g1', 'g2', null, { ratioFrom: '1 clove', ratioTo: '1/2 tsp' }));
      const rows = dbGetAllItemSubLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0].ratioTo).toBe('1/2 tsp');
    });

    it('round-trips the standing bit, and defaults it off', () => {
      // 0 for every row that predates it — a rule that rewrites what lands in
      // the trolley can only be ticked by the person it rewrites for.
      dbSetItemSubLink(link('g1', 'g2'));
      expect(dbGetAllItemSubLinks()[0].standing).toBe(false);

      dbSetItemSubLink({ ...link('g1', 'g2'), standing: true });
      expect(dbGetAllItemSubLinks()[0].standing).toBe(true);

      dbSetItemSubLink(link('g1', 'g2'));
      expect(dbGetAllItemSubLinks()[0].standing).toBe(false);
    });

    it('keeps the two directions apart', () => {
      dbSetItemSubLink(link('g1', 'g2'));
      dbSetItemSubLink(link('g2', 'g1'));
      expect(dbGetAllItemSubLinks()).toHaveLength(2);

      dbDeleteItemSubLink('g1', 'g2');
      expect(dbGetAllItemSubLinks()).toEqual([expect.objectContaining({ itemId: 'g2', subItemId: 'g1' })]);
    });

    // Hand-written, because expo-sqlite has foreign keys off — ON DELETE
    // CASCADE would silently do nothing. Both directions, since the deleted
    // row can be either half of a pair.
    it('cascades on item delete, from both sides', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g3', name: 'Olive oil', nameKey: 'olive oil' }));
      dbSetItemSubLink(link('g1', 'g2'));
      dbSetItemSubLink(link('g3', 'g2'));

      dbDeleteGroceryItem('g2');

      expect(dbGetAllItemSubLinks()).toEqual([]);
    });
  });

  it('orders by sort_order', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Zucchini', nameKey: 'zucchini', sortOrder: 9 }));
    insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Apples', nameKey: 'apples', sortOrder: 2 }));
    expect(dbGetAllGroceryItems().map(i => i.id)).toEqual(['g2', 'g1']);
  });

  // The two functions that had to grow a list scope, and the one SQL subtlety
  // that scope turns on: `list_id IS ?` rather than `= ?`, because `=` is never
  // true against NULL and NULL is the list at home. Written against real SQLite
  // for exactly that reason — the store's own tests mock the db away, so a `=`
  // here would pass every one of them and silently finish nothing.
  // Membership lives in grocery_list_items now — a row can be in two trolleys
  // at once with its own tick in each (see GroceryListEntry). These cover the
  // half only real SQLite can: the (item, list) key, the cascade, and the
  // mirror that keeps grocery_items' own four columns answering for home.
  describe('list membership', () => {
    function seedTwoLists() {
      dbInsertGroceryList({ id: 'l1', name: 'Airbnb', sortOrder: 1, createdAt: '2026-08-01T00:00:00.000Z' });
      // `onList: false` on both, so the only membership here is the entries
      // written below — the helper above would otherwise file each in the
      // trolley at home as well, which is not what this seed describes.
      insertListedGroceryItem(makeGroceryItem({ id: 'milk', name: 'Milk', nameKey: 'milk', onList: false }));
      insertListedGroceryItem(makeGroceryItem({ id: 'coffee', name: 'Coffee', nameKey: 'coffee', onList: false }));
      // Milk in both trolleys — the ordinary case, and the one a single
      // `list_id` column could not express.
      dbSetGroceryListEntry({
        itemId: 'milk', listId: null, checked: true, sortOrder: 1,
        choiceGroup: null, pinned: false, checkedAt: null, addedAt: '2026-08-01T00:00:00.000Z',
      });
      dbSetGroceryListEntry({
        itemId: 'milk', listId: 'l1', checked: false, sortOrder: 1,
        choiceGroup: null, pinned: false, checkedAt: null, addedAt: '2026-08-01T00:00:00.000Z',
      });
      dbSetGroceryListEntry({
        itemId: 'coffee', listId: 'l1', checked: true, sortOrder: 2,
        choiceGroup: null, pinned: false, checkedAt: null, addedAt: '2026-08-01T00:00:00.000Z',
      });
    }

    it('keeps one row in two trolleys, each with its own tick', () => {
      seedTwoLists();
      const mine = dbGetAllGroceryListEntries().filter(e => e.itemId === 'milk');
      expect(mine).toHaveLength(2);
      expect(mine.find(e => e.listId === null)!.checked).toBe(true);
      expect(mine.find(e => e.listId === 'l1')!.checked).toBe(false);
    });

    it('mirrors the home entry onto the item, and reads on_list as "any trolley"', () => {
      seedTwoLists();
      const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i]));
      // Milk has a home entry, so its four columns are that entry's.
      expect(byId.get('milk')!.onList).toBe(true);
      expect(byId.get('milk')!.checked).toBe(true);
      // Coffee is on the Airbnb list alone: on_list says so (the broad
      // question, which is what stops a prune sweeping it), but `checked`
      // answers for a home entry that doesn't exist.
      expect(byId.get('coffee')!.onList).toBe(true);
      expect(byId.get('coffee')!.checked).toBe(false);
    });

    it('finishes the home list without touching an away one', () => {
      seedTwoLists();

      expect(dbFinishGroceryShopping('2026-08-07T12:00:00.000Z')).toEqual(['milk']);

      // Milk left the home trolley and stayed in the Airbnb one.
      const left = dbGetAllGroceryListEntries().filter(e => e.itemId === 'milk');
      expect(left.map(e => e.listId)).toEqual(['l1']);
      expect(dbGetAllGroceryItems().find(i => i.id === 'milk')!.purchaseCount).toBe(1);
    });

    it('finishes an away list without touching home', () => {
      seedTwoLists();

      expect(dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', null, {}, {}, new Set(), 'l1'))
        .toEqual(['coffee']);

      const left = dbGetAllGroceryListEntries();
      expect(left.filter(e => e.itemId === 'coffee')).toEqual([]);
      expect(left.some(e => e.itemId === 'milk' && e.listId === null)).toBe(true);
    });

    it('clears the recipe credit on an away trip’s rows too', () => {
      dbInsertGroceryList({ id: 'l1', name: 'Airbnb', sortOrder: 1, createdAt: '2026-08-01T00:00:00.000Z' });
      insertListedGroceryItem(makeGroceryItem({
        id: 'coffee', name: 'Coffee', nameKey: 'coffee', onList: false,
        sourceRecipeId: 'r1', sourceRecipeTitle: 'Paella',
      }));
      dbSetGroceryListEntry({
        itemId: 'coffee', listId: 'l1', checked: true, sortOrder: 1,
        choiceGroup: null, pinned: false, checkedAt: null, addedAt: '2026-08-01T00:00:00.000Z',
      });

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', null, {}, {}, new Set(), 'l1');

      const row = dbGetAllGroceryItems().find(i => i.id === 'coffee')!;
      expect(row.sourceRecipeId).toBeNull();
      expect(row.sourceRecipeTitle).toBeNull();
    });

    it('records nothing on an away trip’s rows', () => {
      seedTwoLists();

      // A shop, a use-by day and a price all passed in, and all ignored.
      dbFinishGroceryShopping(
        '2026-08-07T12:00:00.000Z', 'shop-1', { coffee: '2026-08-10' }, { coffee: 899 }, new Set(), 'l1'
      );

      const row = dbGetAllGroceryItems().find(i => i.id === 'coffee')!;
      expect(row.purchaseCount).toBe(0);
      expect(row.lastPurchasedAt).toBeNull();
      expect(row.expiresAt).toBeNull();
      expect(row.lastPriceMinor).toBeNull();
      expect(dbGetAllItemShopLinks()).toEqual([]);
    });

    it('clears one list at a time', () => {
      seedTwoLists();

      expect(dbClearGroceryList('l1').sort()).toEqual(['coffee', 'milk']);

      expect(dbGetAllGroceryListEntries().map(e => e.itemId)).toEqual(['milk']);
      // Milk is still in the trolley at home, so it still reads as on a list.
      expect(dbGetAllGroceryItems().find(i => i.id === 'milk')!.onList).toBe(true);
      // Coffee is in no trolley at all now.
      expect(dbGetAllGroceryItems().find(i => i.id === 'coffee')!.onList).toBe(false);
    });

    it('deletes a list and empties its trolley, leaving the rows themselves alone', () => {
      seedTwoLists();

      expect(dbDeleteGroceryList('l1').sort()).toEqual(['coffee', 'milk']);

      expect(dbGetAllGroceryLists()).toEqual([]);
      // Nothing points at a list that no longer exists — an entry left behind
      // would keep a deleted list's rows in somebody's count for ever.
      expect(dbGetAllGroceryListEntries().every(e => e.listId === null)).toBe(true);
      // And the rows are still in the catalog.
      expect(dbGetAllGroceryItems()).toHaveLength(2);
    });

    it('takes a deleted item out of every trolley', () => {
      seedTwoLists();

      dbDeleteGroceryItem('milk');

      expect(dbGetAllGroceryListEntries().some(e => e.itemId === 'milk')).toBe(false);
    });
  });

  describe('dbFinishGroceryShopping', () => {
    it('touches only the checked rows and returns their ids', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', nameKey: 'milk', checked: true, purchaseCount: 3 }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Eggs', nameKey: 'eggs', checked: false }));

      expect(dbFinishGroceryShopping('2026-08-07T12:00:00.000Z')).toEqual(['g1']);

      const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i]));
      expect(byId.get('g1')!.onList).toBe(false);
      expect(byId.get('g1')!.checked).toBe(false);
      expect(byId.get('g1')!.purchaseCount).toBe(4);
      expect(byId.get('g1')!.lastPurchasedAt).toBe('2026-08-07T12:00:00.000Z');
      // Not bought, so still on the list for next time.
      expect(byId.get('g2')!.onList).toBe(true);
    });

    it('stamps a fresh day where the trip names one and clears the old day elsewhere', () => {
      insertListedGroceryItem(makeGroceryItem({
        id: 'g1', name: 'Spinach', nameKey: 'spinach', checked: true, expiresAt: '2026-08-01',
      }));
      insertListedGroceryItem(makeGroceryItem({
        id: 'g2', name: 'Pesto', nameKey: 'pesto', checked: true, expiresAt: '2026-08-02',
      }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', null, { g1: '2026-08-12' });

      const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i]));
      expect(byId.get('g1')!.expiresAt).toBe('2026-08-12');
      // The opened jar's day: the jar carried home is sealed.
      expect(byId.get('g2')!.expiresAt).toBeNull();
    });

    it('pairs a price with the amount the receipt printed, where it printed one', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Chicken', nameKey: 'chicken', checked: true, quantity: '2 lb' }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', null, {}, { g1: 1047 }, new Set(), null, { g1: '3.5 lb' });

      expect(dbGetAllGroceryItems()[0]).toMatchObject({ lastPriceMinor: 1047, lastPriceQuantity: '3.5 lb' });
    });

    it('measures the gap since the last purchase into the running average', () => {
      insertListedGroceryItem(makeGroceryItem({
        id: 'g1', name: 'Milk', nameKey: 'milk', checked: true, purchaseCount: 3,
        lastPurchasedAt: '2026-08-01T12:00:00.000Z', purchaseIntervalDays: 10,
      }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z');

      // Halfway from 10 towards the 6-day gap this trip measured.
      expect(dbGetAllGroceryItems()[0].purchaseIntervalDays).toBeCloseTo(8);
    });

    it('leaves the average alone on a first purchase, with no gap to measure', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', nameKey: 'milk', checked: true }));
      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z');
      expect(dbGetAllGroceryItems()[0].purchaseIntervalDays).toBeNull();
    });

    // Same lifetime as quantity_from_recipe: the recipe credit says why this
    // trip needed the row, and buying it ends that trip. See
    // GroceryItem.sourceRecipeId.
    it('clears the recipe credit on a row it buys', () => {
      insertListedGroceryItem(makeGroceryItem({
        id: 'g1', name: 'Rice', nameKey: 'rice', checked: true,
        sourceRecipeId: 'r1', sourceRecipeTitle: 'Paella',
      }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z');

      const item = dbGetAllGroceryItems()[0];
      expect(item.sourceRecipeId).toBeNull();
      expect(item.sourceRecipeTitle).toBeNull();
    });

    // The SQL half of the product stamp — the store-side mirror of the patch
    // in useGroceryStore.finishShopping. Only a strict row earns it.
    it('records the product on the link only when the item insists on one', () => {
      insertListedGroceryItem(makeGroceryItem({
        id: 'g1', name: 'Cottage cheese', nameKey: 'cottage cheese', checked: true,
        preferredProductId: 'p1', productStrict: true,
      }));
      insertListedGroceryItem(makeGroceryItem({
        id: 'g2', name: 'Yoghurt', nameKey: 'yoghurt', checked: true,
        preferredProductId: 'p2', productStrict: false,
      }));
      dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: 'Good Culture' }));
      dbSetItemProduct(makeProduct({ id: 'p2', itemId: 'g2', brand: 'Fage' }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', 'shop-1');

      const byItem = new Map(dbGetAllItemShopLinks().map(l => [l.itemId, l.productId]));
      expect(byItem.get('g1')).toBe('p1');
      expect(byItem.get('g2')).toBeNull();
    });

    // The product's own counter, which is what makes "bought 3 times" sayable
    // under one box on an item bought forty times. Not conditional on strict,
    // unlike the link above: naming a product is already the statement that
    // this is the one you buy.
    it('bumps the preferred product’s purchase count, strict or not', () => {
      insertListedGroceryItem(makeGroceryItem({
        id: 'g1', name: 'Bread', checked: true, preferredProductId: 'p1',
      }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Milk', checked: true }));
      dbSetItemProduct(makeProduct({ id: 'p1', itemId: 'g1', brand: "Arnold's", variant: 'wheat' }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', 'shop-1');

      const [product] = dbGetAllItemProducts();
      expect(product.purchaseCount).toBe(1);
      expect(product.lastPurchasedAt).toBe('2026-08-07T12:00:00.000Z');
    });

    // The packet you froze, opened, or declared yourself out of is not the
    // packet you have just carried home — the same correction the item row
    // already gets from the blanket clear above it.
    it('clears the bought box’s own pantry claims', () => {
      insertListedGroceryItem(makeGroceryItem({
        id: 'g1', name: 'Bread', checked: true, preferredProductId: 'p1',
      }));
      dbSetItemProduct(makeProduct({
        id: 'p1', itemId: 'g1', brand: "Arnold's",
        onHandUntil: '1970-01-01T00:00:00.000Z',
        expiresAt: '2026-08-01',
        frozenAt: '2026-07-01T00:00:00.000Z',
        openedAt: '2026-07-20T00:00:00.000Z',
      }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', 'shop-1');

      const [product] = dbGetAllItemProducts();
      expect(product.onHandUntil).toBeNull();
      expect(product.expiresAt).toBeNull();
      expect(product.frozenAt).toBeNull();
      expect(product.openedAt).toBeNull();
    });

    // A box nobody preferred at the till says nothing about which one came
    // home, so its claims are left exactly where they were.
    it('leaves a box the trip did not name alone', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread', checked: true }));
      dbSetItemProduct(makeProduct({
        id: 'p1', itemId: 'g1', brand: 'Store brand', frozenAt: '2026-07-01T00:00:00.000Z',
      }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', 'shop-1');

      expect(dbGetAllItemProducts()[0].frozenAt).toBe('2026-07-01T00:00:00.000Z');
    });

    // The scan sheet's own toggle, made about the bag being carried home right
    // now — it has to survive the blanket `frozen_at = NULL` that is about the
    // *previous* bag, or the freeze lives in memory only and is gone on reload.
    it('stamps the rows this trip is putting straight in the freezer', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Chicken', checked: true }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Milk', checked: true }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', null, {}, {}, new Set(['g1']));

      const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i.frozenAt]));
      expect(byId.get('g1')).toBe('2026-08-07T12:00:00.000Z');
      expect(byId.get('g2')).toBeNull();
    });

    // Coming home with something refutes every claim about this store's shelf
    // at once — the same correction the item-level negative already gets.
    it('clears every per-product claim at the store it was bought from', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Bread', checked: true }));
      dbSetItemShopLink(makeShopLink({
        itemId: 'g1',
        shopId: 'shop-1',
        unavailableProductIds: { p1: '2026-03-04T00:00:00.000Z' },
      }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z', 'shop-1');

      expect(dbGetAllItemShopLinks()[0].unavailableProductIds).toEqual({});
    });

    // Deleting would lose the ranking signal, not just the row.
    it('never deletes', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', checked: true }));
      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z');
      expect(dbGetAllGroceryItems()).toHaveLength(1);
    });

    it('ignores a checked row that is already off the list', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', onList: false, checked: true }));
      expect(dbFinishGroceryShopping('2026-08-07T12:00:00.000Z')).toEqual([]);
    });

    it('is a no-op on an empty trolley', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
      expect(dbFinishGroceryShopping('2026-08-07T12:00:00.000Z')).toEqual([]);
      expect(dbGetAllGroceryItems()[0].purchaseCount).toBe(0);
    });

    // #1770 — a purchase is evidence probablyHaveReason reads for itself, not
    // an assertion to store. What a trip writes here is a clear, so that
    // coming home with something takes back an "Out of it" left on it.
    it('clears on_hand_until rather than stamping a window', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', checked: true, onHandUntil: OUT_OF_IT_UNTIL }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Eggs', checked: true, onHandUntil: '2026-09-01T00:00:00.000Z' }));

      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z');

      const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i]));
      expect(byId.get('g1')!.onHandUntil).toBeNull();
      expect(byId.get('g2')!.onHandUntil).toBeNull();
    });

    it('leaves on_hand_until alone on a row the trip did not buy', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', checked: true }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Eggs', checked: false, onHandUntil: OUT_OF_IT_UNTIL }));
      dbFinishGroceryShopping('2026-08-07T12:00:00.000Z');
      const byId = new Map(dbGetAllGroceryItems().map(i => [i.id, i]));
      expect(byId.get('g2')!.onHandUntil).toBe(OUT_OF_IT_UNTIL);
    });
  });

  describe('dbClearGroceryList', () => {
    it('empties the list without crediting a purchase', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk', nameKey: 'milk', checked: true, purchaseCount: 3 }));
      insertListedGroceryItem(makeGroceryItem({ id: 'g2', name: 'Eggs', nameKey: 'eggs' }));

      expect(dbClearGroceryList().sort()).toEqual(['g1', 'g2']);

      const items = dbGetAllGroceryItems();
      expect(items.every(i => !i.onList && !i.checked)).toBe(true);
      expect(items.find(i => i.id === 'g1')!.purchaseCount).toBe(3);
    });

    // Unlists and never deletes: which rows an abandoned trip leaves behind
    // needs an item's links to answer, so `clearList` owns that sweep now.
    it('parks every row off-list instead of deleting any', () => {
      insertListedGroceryItem(makeGroceryItem({ id: 'g1', name: 'Milk' }));
      const cleared = dbClearGroceryList();
      const items = dbGetAllGroceryItems();
      expect(cleared).toEqual(['g1']);
      expect(items).toHaveLength(1);
      expect(items[0].onList).toBe(false);
      expect(items[0].checked).toBe(false);
    });
  });

  describe('aisle order', () => {
    it('is null on a fresh database', () => {
      expect(dbGetGroceryAisleOrder()).toBeNull();
    });

    it('survives a round trip', () => {
      dbSetGroceryAisleOrder(['Frozen', 'Produce', 'Other']);
      expect(dbGetGroceryAisleOrder()).toEqual(['Frozen', 'Produce', 'Other']);
    });

    it('shrugs off a corrupt value rather than throwing on startup', () => {
      dbSetSetting('grocery_aisle_order', 'not json');
      expect(dbGetGroceryAisleOrder()).toBeNull();
      dbSetSetting('grocery_aisle_order', '{"nope":1}');
      expect(dbGetGroceryAisleOrder()).toBeNull();
    });

    it('drops non-string entries', () => {
      dbSetSetting('grocery_aisle_order', '["Produce",7,null,"Frozen"]');
      expect(dbGetGroceryAisleOrder()).toEqual(['Produce', 'Frozen']);
    });
  });

  describe('grocery group by', () => {
    it('is aisle on a fresh database', () => {
      expect(dbGetGroceryGroupBy()).toBe('aisle');
    });

    it('survives a round trip', () => {
      dbSetGroceryGroupBy('recipe');
      expect(dbGetGroceryGroupBy()).toBe('recipe');
    });

    it('survives a round trip as the store lens too', () => {
      dbSetGroceryGroupBy('store');
      expect(dbGetGroceryGroupBy()).toBe('store');
    });

    it('reads back anything but recipe or store as aisle', () => {
      dbSetSetting('grocery_group_by', 'nonsense');
      expect(dbGetGroceryGroupBy()).toBe('aisle');
    });
  });

  describe('remembered aisles', () => {
    it('is empty on a fresh database', () => {
      expect(dbGetGroceryAisleOverrides()).toEqual({});
    });

    it('survives a round trip', () => {
      dbSetGroceryAisleOverrides({ nduja: 'Deli', milk: 'Frozen' });
      expect(dbGetGroceryAisleOverrides()).toEqual({ nduja: 'Deli', milk: 'Frozen' });
    });

    it('shrugs off a corrupt value rather than throwing on startup', () => {
      dbSetSetting('grocery_aisle_overrides', 'not json');
      expect(dbGetGroceryAisleOverrides()).toEqual({});
      dbSetSetting('grocery_aisle_overrides', '["Produce"]');
      expect(dbGetGroceryAisleOverrides()).toEqual({});
    });

    it('drops entries that are not a name filed under an aisle', () => {
      dbSetSetting('grocery_aisle_overrides', '{"nduja":"Deli","milk":7,"bread":null,"":"Bakery"}');
      expect(dbGetGroceryAisleOverrides()).toEqual({ nduja: 'Deli' });
    });
  });

  describe('backup', () => {
    it('is in BACKUP_TABLES, so the first restore does not silently destroy it', () => {
      expect(BACKUP_TABLES).toContain('grocery_items');
    });

    it('survives an export/restore round trip', () => {
      const item = makeGroceryItem({
        id: 'g1',
        name: 'Whole Milk',
        nameKey: 'whole milk',
        aisle: 'Dairy & Eggs',
        quantity: '2 gal',
        purchaseCount: 12,
      });
      insertListedGroceryItem(item);

      const backup = dbExportTables();
      mockRawDb.exec('DELETE FROM grocery_items');
      expect(dbGetAllGroceryItems()).toEqual([]);

      dbReplaceAllData(backup);
      expect(dbGetAllGroceryItems()).toEqual([item]);
    });
  });
});

// ---------------------------------------------------------------------------
// Meal plan
// ---------------------------------------------------------------------------

describe('meal plan entries', () => {
  let mealSeq = 0;
  const makeEntry = (
    date: string,
    slot: MealSlot = 'dinner',
    overrides: Partial<MealPlanEntry> = {}
  ): MealPlanEntry => {
    mealSeq += 1;
    return {
      id: `meal-${mealSeq}`,
      date,
      slot,
      recipeId: null,
      title: `Meal ${mealSeq}`,
      sortOrder: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      recipeChoices: [], recipeOverrides: [],
      recipeScale: 1,
      cookTask: null,
      shopTask: null,
      logMeal: null,
      thawTask: null,
      calendarEventId: null,
      calendarEventExternalId: null,
      cookedAt: null,
      leftoverId: null,
      ...overrides,
    };
  };

  beforeEach(() => {
    mockRawDb.exec('DELETE FROM meal_plan_entries');
    mealSeq = 0;
  });

  it('round-trips an entry', () => {
    const planned = makeEntry('2026-08-05', 'dinner', {
      recipeId: 'r1', title: 'Sausage ragù', sortOrder: 2,
    });
    dbInsertMealPlanEntry(planned);

    expect(dbGetMealPlanEntries('2026-08-03', '2026-08-09')).toEqual([planned]);
  });

  it('round-trips component choices through insert and update, empty for an old row', () => {
    const planned = makeEntry('2026-08-05', 'dinner', {
      recipeId: 'r1', title: 'Steak dinner', recipeChoices: ['c-roast'],
    });
    dbInsertMealPlanEntry(planned);

    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].recipeChoices).toEqual(['c-roast']);

    // Back to the default is stored as no answer, and has to survive as one.
    dbUpdateMealPlanEntry({ ...planned, recipeChoices: [], recipeOverrides: [] });
    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].recipeChoices).toEqual([]);
  });

  it('round-trips a meal\'s one-off replacements through insert and update, empty for an old row', () => {
    const fillets = {
      id: 'ing-fillets', name: 'vegan fish fillets', nameKey: 'vegan fish fillets', quantity: '8 oz',
      aisle: null, prep: null, purpose: null, section: null, choiceGroup: null,
    };
    const planned = makeEntry('2026-08-05', 'dinner', {
      recipeId: 'r1', title: 'Stew',
      recipeOverrides: [{ targetId: 'c-fish', replacement: fillets, note: 'Cook first' }, { targetId: 'l-salt', replacement: null }],
    });
    dbInsertMealPlanEntry(planned);
    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].recipeOverrides).toEqual(planned.recipeOverrides);

    dbUpdateMealPlanEntry({ ...planned, recipeOverrides: [] });
    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].recipeOverrides).toEqual([]);
  });

  it('round-trips which of two interchangeable items a meal used, empty for an old row', () => {
    const planned = makeEntry('2026-08-05', 'dinner', {
      recipeId: 'r1', title: 'Banana bread', itemPicks: [{ pair: 'butter|vegan butter', use: 'vegan butter' }],
    });
    dbInsertMealPlanEntry(planned);
    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].itemPicks).toEqual(planned.itemPicks);

    dbUpdateMealPlanEntry({ ...planned, itemPicks: [{ pair: 'butter|vegan butter', use: 'butter' }] });
    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].itemPicks).toEqual([{ pair: 'butter|vegan butter', use: 'butter' }]);

    dbUpdateMealPlanEntry({ ...planned, itemPicks: undefined });
    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].itemPicks).toBeUndefined();
  });

  it('stores a free-text meal with a null recipe', () => {
    const planned = makeEntry('2026-08-05', 'dinner', { recipeId: null, title: 'Leftovers' });
    dbInsertMealPlanEntry(planned);

    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')[0].recipeId).toBeNull();
  });

  it('reads a range inclusively at both ends and excludes what falls outside', () => {
    dbInsertMealPlanEntry(makeEntry('2026-08-02'));
    dbInsertMealPlanEntry(makeEntry('2026-08-03'));
    dbInsertMealPlanEntry(makeEntry('2026-08-09'));
    dbInsertMealPlanEntry(makeEntry('2026-08-10'));

    expect(dbGetMealPlanEntries('2026-08-03', '2026-08-09').map(e => e.date))
      .toEqual(['2026-08-03', '2026-08-09']);
  });

  it('reads every entry planned from one recipe, whatever its date', () => {
    // What a change to the recipe itself has to reach: a rename retitles
    // these, a delete reconciles their tasks, and most sit outside any week.
    dbInsertMealPlanEntry(makeEntry('2026-09-20', 'dinner', { recipeId: 'r1' }));
    dbInsertMealPlanEntry(makeEntry('2026-06-01', 'lunch', { recipeId: 'r1' }));
    dbInsertMealPlanEntry(makeEntry('2026-08-05', 'dinner', { recipeId: 'r2' }));
    dbInsertMealPlanEntry(makeEntry('2026-08-05', 'dinner', { recipeId: null }));

    expect(dbGetMealPlanEntriesForRecipe('r1').map(e => e.date)).toEqual(['2026-06-01', '2026-09-20']);
    expect(dbGetMealPlanEntriesForRecipe('nothing')).toEqual([]);
  });

  it('orders by day then by sort order', () => {
    dbInsertMealPlanEntry(makeEntry('2026-08-05', 'dinner', { sortOrder: 2 }));
    dbInsertMealPlanEntry(makeEntry('2026-08-05', 'dinner', { sortOrder: 1 }));
    dbInsertMealPlanEntry(makeEntry('2026-08-04', 'dinner', { sortOrder: 9 }));

    expect(dbGetMealPlanEntries('2026-08-01', '2026-08-31').map(e => [e.date, e.sortOrder]))
      .toEqual([['2026-08-04', 9], ['2026-08-05', 1], ['2026-08-05', 2]]);
  });

  // Two things on one dinner is real — chicken *and* a salad — so there is
  // deliberately no UNIQUE(date, slot) for an insert to trip over.
  it('accepts two entries in the same slot on the same day', () => {
    dbInsertMealPlanEntry(makeEntry('2026-08-05', 'dinner'));
    dbInsertMealPlanEntry(makeEntry('2026-08-05', 'dinner', { sortOrder: 2 }));

    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')).toHaveLength(2);
  });

  it('updates a moved entry in place', () => {
    const planned = makeEntry('2026-08-05', 'dinner');
    dbInsertMealPlanEntry(planned);
    dbUpdateMealPlanEntry({ ...planned, date: '2026-08-07', slot: 'lunch', sortOrder: 3 });

    expect(dbGetMealPlanEntries('2026-08-01', '2026-08-31')).toEqual([
      { ...planned, date: '2026-08-07', slot: 'lunch', sortOrder: 3 },
    ]);
  });

  it('deletes one entry and leaves the rest', () => {
    const a = makeEntry('2026-08-05');
    const b = makeEntry('2026-08-06');
    dbInsertMealPlanEntry(a);
    dbInsertMealPlanEntry(b);

    dbDeleteMealPlanEntry(a.id);

    expect(dbGetMealPlanEntries('2026-08-01', '2026-08-31').map(e => e.id)).toEqual([b.id]);
  });

  // The column is a bare string and a restored backup can carry anything. An
  // entry that renders in the wrong slot is recoverable; one that vanishes from
  // the week is not.
  it('reads an unrecognised slot as dinner rather than dropping the row', () => {
    mockRawDb.prepare(
      `INSERT INTO meal_plan_entries (id, date, slot, recipe_id, title, sort_order, created_at)
       VALUES (?,?,?,?,?,?,?)`
    ).run('m-odd', '2026-08-05', 'brunch', null, 'Shakshuka', 1, '2026-01-01T00:00:00.000Z');

    const [row] = dbGetMealPlanEntries('2026-08-05', '2026-08-05');
    expect(row.slot).toBe('dinner');
    expect(row.title).toBe('Shakshuka');
  });

  describe('purge', () => {
    it('takes everything before the cutoff and reports how many', () => {
      dbInsertMealPlanEntry(makeEntry('2026-02-08'));
      dbInsertMealPlanEntry(makeEntry('2026-02-09'));
      dbInsertMealPlanEntry(makeEntry('2026-08-05'));

      expect(dbPurgeOldMealPlanEntries('2026-02-09')).toBe(1);
      expect(dbGetMealPlanEntries('2026-01-01', '2026-12-31').map(e => e.date))
        .toEqual(['2026-02-09', '2026-08-05']);
    });

    it('is a no-op when nothing is old enough', () => {
      dbInsertMealPlanEntry(makeEntry('2026-08-05'));
      expect(dbPurgeOldMealPlanEntries('2026-02-09')).toBe(0);
      expect(dbGetMealPlanEntries('2026-01-01', '2026-12-31')).toHaveLength(1);
    });
  });

  describe('backup', () => {
    it('is in BACKUP_TABLES, so the first restore does not silently destroy it', () => {
      expect(BACKUP_TABLES).toContain('meal_plan_entries');
    });

    it('survives an export/restore round trip', () => {
      const planned = makeEntry('2026-08-05', 'dinner', { recipeId: 'r1', title: 'Sausage ragù' });
      dbInsertMealPlanEntry(planned);

      const backup = dbExportTables();
      mockRawDb.exec('DELETE FROM meal_plan_entries');
      expect(dbGetMealPlanEntries('2026-08-01', '2026-08-31')).toEqual([]);

      dbReplaceAllData(backup);
      expect(dbGetMealPlanEntries('2026-08-01', '2026-08-31')).toEqual([planned]);
    });
  });

  it('round-trips a leftover-backed entry', () => {
    const planned = makeEntry('2026-08-05', 'dinner', {
      leftoverId: 'lo-1', title: 'Chilli (2 days old)',
    });
    dbInsertMealPlanEntry(planned);

    expect(dbGetMealPlanEntries('2026-08-05', '2026-08-05')).toEqual([planned]);
  });
});

// ---------------------------------------------------------------------------
// Person notes
// ---------------------------------------------------------------------------

describe('person notes', () => {
  // `food` was a third kind, for the meal plan's guests, and was removed with
  // them. Installs that wrote one keep the row, and it has to come back as a
  // plain note rather than vanish from the person's page.
  it('reads a removed kind as a plain note', () => {
    mockRawDb.prepare(
      `INSERT INTO person_notes (id, person_id, kind, text, created_at, relevant_on, archived_at, sort_order)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run('n-food', 'p1', 'food', 'No shellfish', '2026-01-01T00:00:00.000Z', null, null, 1);

    const [note] = dbGetAllPersonNotes();
    expect(note.kind).toBe('note');
    expect(note.text).toBe('No shellfish');
  });
});

// ---------------------------------------------------------------------------
// Leftovers
// ---------------------------------------------------------------------------

describe('leftovers', () => {
  let leftoverSeq = 0;
  const makeLeftover = (overrides: Partial<Leftover> = {}): Leftover => {
    leftoverSeq += 1;
    return {
      id: `lo-${leftoverSeq}`,
      title: `Leftover ${leftoverSeq}`,
      recipeId: null,
      sourceEntryId: null,
      storedAt: '2026-08-10T09:00:00.000Z',
      keepUntil: '2026-08-13',
      finishedAt: null,
      outcome: null,
      frozenAt: null,
      weightG: null,
      nutrition: null,
      createdAt: '2026-08-10T09:00:00.000Z',
      useUpTask: null,
      ...overrides,
    };
  };

  beforeEach(() => {
    mockRawDb.exec('DELETE FROM leftovers');
    leftoverSeq = 0;
  });

  it('round-trips a live leftover', () => {
    const chilli = makeLeftover({ title: 'Chilli', recipeId: 'r1', sourceEntryId: 'meal-1' });
    dbInsertLeftover(chilli);

    expect(dbGetAllLeftovers()).toEqual([chilli]);
  });

  it('round-trips a nutrition panel on the container, and clears it', () => {
    const panel: FoodNutrition = {
      basis: 'perServing', servingGrams: null, servingText: 'whole container', amounts: { calorieKcal: 720 },
      source: 'estimated', sourceId: null, portions: [], recordedAt: '2026-08-10T09:00:00.000Z',
    };
    const curry = makeLeftover({ title: 'Curry', nutrition: panel });
    dbInsertLeftover(curry);
    expect(dbGetAllLeftovers()[0].nutrition).toEqual(panel);

    dbUpdateLeftover({ ...curry, nutrition: null });
    expect(dbGetAllLeftovers()[0].nutrition).toBeNull();

    // A garbled column reads as no figures, never a half panel.
    mockRawDb.exec(`UPDATE leftovers SET nutrition = 'not json' WHERE id = '${curry.id}'`);
    expect(dbGetAllLeftovers()[0].nutrition).toBeNull();
  });

  it('round-trips a closed-out one', () => {
    const eaten = makeLeftover({ finishedAt: '2026-08-12T18:00:00.000Z', outcome: 'eaten' });
    dbInsertLeftover(eaten);

    expect(dbGetAllLeftovers()).toEqual([eaten]);
  });

  it('reads most urgent first', () => {
    dbInsertLeftover(makeLeftover({ id: 'later', keepUntil: '2026-08-20' }));
    dbInsertLeftover(makeLeftover({ id: 'sooner', keepUntil: '2026-08-12' }));

    expect(dbGetAllLeftovers().map(l => l.id)).toEqual(['sooner', 'later']);
  });

  it('updates in place without touching the id or createdAt', () => {
    const chilli = makeLeftover({ id: 'lo-a' });
    dbInsertLeftover(chilli);

    dbUpdateLeftover({ ...chilli, title: 'Beef chilli', keepUntil: '2026-08-15' });

    const stored = dbGetAllLeftovers()[0];
    expect(stored.title).toBe('Beef chilli');
    expect(stored.keepUntil).toBe('2026-08-15');
    expect(stored.createdAt).toBe(chilli.createdAt);
  });

  it('deletes without cascading onto the entries that ate it', () => {
    const chilli = makeLeftover({ id: 'lo-a' });
    dbInsertLeftover(chilli);
    dbInsertMealPlanEntry({
      id: 'meal-x', date: '2026-08-11', slot: 'dinner', recipeId: null,
      title: 'Chilli (1 day old)', sortOrder: 1, createdAt: '2026-08-11T00:00:00.000Z',
      cookedAt: null, leftoverId: 'lo-a', recipeChoices: [], recipeOverrides: [], recipeScale: 1, cookTask: null,
      shopTask: null, logMeal: null, calendarEventId: null,
    });

    dbDeleteLeftover('lo-a');

    expect(dbGetAllLeftovers()).toEqual([]);
    // Last Tuesday still reads right — the captured title is the point.
    const entries = dbGetMealPlanEntries('2026-08-11', '2026-08-11');
    expect(entries).toHaveLength(1);
    expect(entries[0].title).toBe('Chilli (1 day old)');
    expect(entries[0].leftoverId).toBe('lo-a');
  });

  it('reads a row with an outcome but no stamp as still in the fridge', () => {
    // Only reachable from a hand-edited or mangled restore, but the two columns
    // are one fact and the mapper is where that is enforced.
    mockRawDb.exec(
      "INSERT INTO leftovers (id, title, stored_at, keep_until, outcome, created_at)" +
      " VALUES ('lo-x', 'Odd', '2026-08-10T09:00:00.000Z', '2026-08-13', 'tossed', '2026-08-10T09:00:00.000Z')"
    );

    const stored = dbGetAllLeftovers()[0];
    expect(stored.finishedAt).toBeNull();
    expect(stored.outcome).toBeNull();
  });

  it('reads a stamp with no outcome as eaten rather than as waste', () => {
    mockRawDb.exec(
      "INSERT INTO leftovers (id, title, stored_at, keep_until, finished_at, created_at)" +
      " VALUES ('lo-y', 'Odd', '2026-08-10T09:00:00.000Z', '2026-08-13', '2026-08-12T18:00:00.000Z', '2026-08-10T09:00:00.000Z')"
    );

    expect(dbGetAllLeftovers()[0].outcome).toBe('eaten');
  });

  describe('purge', () => {
    it('takes closed-out rows past the cutoff and reports how many', () => {
      dbInsertLeftover(makeLeftover({ id: 'old', finishedAt: '2026-05-01T00:00:00.000Z', outcome: 'eaten' }));
      dbInsertLeftover(makeLeftover({ id: 'recent', finishedAt: '2026-08-12T00:00:00.000Z', outcome: 'eaten' }));

      expect(dbPurgeOldLeftovers('2026-06-01T00:00:00.000Z')).toBe(1);
      expect(dbGetAllLeftovers().map(l => l.id)).toEqual(['recent']);
    });

    it('never takes a live row, however long it has been in there', () => {
      dbInsertLeftover(makeLeftover({ id: 'forgotten', storedAt: '2020-01-01T00:00:00.000Z' }));

      expect(dbPurgeOldLeftovers('2026-06-01T00:00:00.000Z')).toBe(0);
      expect(dbGetAllLeftovers().map(l => l.id)).toEqual(['forgotten']);
    });
  });

  describe('backup', () => {
    it('is in BACKUP_TABLES, ahead of the entries that point at it', () => {
      expect(BACKUP_TABLES).toContain('leftovers');
      expect(BACKUP_TABLES.indexOf('leftovers'))
        .toBeLessThan(BACKUP_TABLES.indexOf('meal_plan_entries'));
    });

    it('survives an export/restore round trip', () => {
      const chilli = makeLeftover({ title: 'Chilli', recipeId: 'r1' });
      dbInsertLeftover(chilli);

      const backup = dbExportTables();
      mockRawDb.exec('DELETE FROM leftovers');
      expect(dbGetAllLeftovers()).toEqual([]);

      dbReplaceAllData(backup);
      expect(dbGetAllLeftovers()).toEqual([chilli]);
    });
  });
});

// ---------------------------------------------------------------------------
// Sync change tracking
// ---------------------------------------------------------------------------

describe('sync change tracking', () => {
  beforeEach(() => {
    // The shared beforeEach deletes rows, which is itself tracked — so clear
    // the tombstones it just wrote before asserting on what a test produces.
    mockRawDb.exec('DELETE FROM sync_deletions');
  });

  it('gives every tracked table an updated_at column', () => {
    for (const { name } of SYNC_TRACKED_TABLES) {
      const cols = mockRawDb.prepare(`PRAGMA table_info("${name}")`).all() as Array<{ name: string }>;
      expect(cols.map(c => c.name)).toContain('updated_at');
    }
  });

  it('reports a newly created task', () => {
    dbInsertTask(makeTask({ id: 'sync-1', title: 'Buy milk' }));

    const changes = dbSyncChangesSince(null);

    expect(changes.tables.tasks.map(r => r.id)).toContain('sync-1');
    expect(changes.until).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(changes.since).toBeNull();
  });

  it('reports nothing new once the cursor has caught up', () => {
    dbInsertTask(makeTask({ id: 'sync-1' }));
    const first = dbSyncChangesSince(null);

    const second = dbSyncChangesSince(first.until);

    // The inclusive lower bound can re-send rows stamped exactly at the
    // cursor, which is harmless — what must not appear is anything newer.
    for (const row of second.tables.tasks) {
      // ISO strings sort lexicographically, which is why the cursor can be one.
      expect(String(row.updated_at) <= second.until).toBe(true);
    }
    expect(second.deletions).toEqual([]);
  });

  it('reports a task edited after the cursor', () => {
    dbInsertTask(makeTask({ id: 'sync-1', title: 'Before' }));
    const first = dbSyncChangesSince(null);
    mockRawDb.prepare("UPDATE tasks SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = 'sync-1'").run();

    dbUpdateTask(makeTask({ id: 'sync-1', title: 'After' }));

    const second = dbSyncChangesSince(first.until);
    const row = second.tables.tasks.find(r => r.id === 'sync-1');
    expect(row?.title).toBe('After');
  });

  // #2950: the event this device wrote for a meal is its own.
  it('sends a planned meal without the id of this device\'s calendar event', () => {
    dbInsertMealPlanEntry({
      id: 'meal-sync', date: '2026-08-13', slot: 'dinner', recipeId: null, title: 'Chili',
      sortOrder: 1, createdAt: '2026-08-01T00:00:00.000Z', cookedAt: null, leftoverId: null,
      recipeChoices: [], recipeOverrides: [], recipeScale: 1, cookTask: null, shopTask: null, logMeal: null,
      calendarEventId: 'evt-this-phone', calendarEventExternalId: 'ext-this-phone',
    });

    const row = dbSyncChangesSince(null).tables.meal_plan_entries.find(r => r.id === 'meal-sync');

    expect(row?.title).toBe('Chili');
    expect(row).not.toHaveProperty('calendar_event_id');
    expect(row).not.toHaveProperty('calendar_event_external_id');
  });

  it('reports a deletion as a tombstone, not a missing row', () => {
    dbInsertTask(makeTask({ id: 'sync-1' }));
    const first = dbSyncChangesSince(null);

    dbDeleteTask('sync-1');

    const second = dbSyncChangesSince(first.until);
    expect(second.deletions).toEqual([
      expect.objectContaining({ table: 'tasks', rowKey: 'sync-1' }),
    ]);
  });

  it('reports every row of a cascading bulk delete', () => {
    dbInsertTask(makeTask({ id: 'parent' }));
    dbInsertTask(makeTask({ id: 'child', parentId: 'parent' }));
    const first = dbSyncChangesSince(null);

    dbBulkDeleteTasks(['parent']);

    const second = dbSyncChangesSince(first.until);
    const keys = second.deletions.filter(d => d.table === 'tasks').map(d => d.rowKey).sort();
    expect(keys).toEqual(['child', 'parent']);
  });

  it('counts the rows this device lacks or has an older copy of', () => {
    dbInsertTask(makeTask({ id: 'held-1' }));
    const stamp = dbSyncChangesSince(null).tables.tasks.find(r => r.id === 'held-1')!.updated_at as string;
    expect(dbCountRowsNotHeld([['tasks', 'held-1', stamp], ['tasks', 'held-1', null]])).toBe(0);
    expect(dbCountRowsNotHeld([['tasks', 'held-1', '2999-01-01T00:00:00.000Z']])).toBe(1);
    expect(dbCountRowsNotHeld([['tasks', 'elsewhere', stamp], ['no_such_table', 'x', null]])).toBe(2);
  });

  describe('dbHasLocalChangesSince', () => {
    const cursor = () => dbSyncChangesSince(null).until;
    const wait = () => {
      const until = Date.now() + 3;
      while (Date.now() < until) { /* let SQLite's clock move on */ }
    };

    it('is false once everything has gone out', () => {
      dbInsertTask(makeTask({ id: 'probe-1' }));
      const since = cursor();
      expect(dbHasLocalChangesSince(since)).toBe(false);
    });

    it('sees a task edited after the cursor', () => {
      dbInsertTask(makeTask({ id: 'probe-2' }));
      const since = cursor();
      wait();
      dbUpdateTask(makeTask({ id: 'probe-2', title: 'Edited' }));
      expect(dbHasLocalChangesSince(since)).toBe(true);
    });

    it('still sees an edit made after it has answered "nothing" for the same cursor', () => {
      dbInsertTask(makeTask({ id: 'probe-quiet' }));
      const since = cursor();
      expect(dbHasLocalChangesSince(since)).toBe(false);
      // The second ask is answered from the first; the edit after it is not.
      expect(dbHasLocalChangesSince(since)).toBe(false);
      wait();
      dbUpdateTask(makeTask({ id: 'probe-quiet', title: 'Edited' }));
      expect(dbHasLocalChangesSince(since)).toBe(true);
    });

    it('sees a local deletion', () => {
      dbInsertTask(makeTask({ id: 'probe-3' }));
      const since = cursor();
      wait();
      dbDeleteTask('probe-3');
      expect(dbHasLocalChangesSince(since)).toBe(true);
    });

    // The sync writes its own cursors as settings rows: counted, they would
    // read as an edit after every sync and start another one.
    it('ignores a setting that never syncs', () => {
      const since = cursor();
      wait();
      dbSetSyncCursor('cloudkit:push', since);
      expect(dbHasLocalChangesSince(since)).toBe(false);
    });

    it('sees a setting that syncs', () => {
      const since = cursor();
      wait();
      dbSetSetting('themeMode', 'light');
      expect(dbHasLocalChangesSince(since)).toBe(true);
    });

    // A peer whose clock runs ahead stamps rows in this device's future.
    it('ignores a row stamped later than now', () => {
      const since = cursor();
      dbInsertTask(makeTask({ id: 'probe-4' }));
      mockRawDb.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run('2999-01-01T00:00:00.000Z', 'probe-4');
      expect(dbHasLocalChangesSince(since)).toBe(false);
    });
  });

  it('reports every tombstone on a first read, since a peer may already hold the row', () => {
    dbInsertTask(makeTask({ id: 'sync-1' }));
    dbDeleteTask('sync-1');

    expect(dbSyncChangesSince(null).deletions).toEqual([
      expect.objectContaining({ table: 'tasks', rowKey: 'sync-1' }),
    ]);
  });

  it('reports an allowlisted setting', () => {
    dbSetSetting('themeMode', 'dark');

    const rows = dbSyncChangesSince(null).tables.settings;
    expect(rows.map(r => r.key)).toContain('themeMode');
  });

  it('never reports a migration flag or a device-local setting', () => {
    // The failure this prevents is silent and permanent: a device receiving
    // "..._done = 1" skips that migration for good.
    dbSetSetting('effort_xxs_migration_done', '1');
    dbSetSetting('remindersImportListId', 'CAL-123');
    dbGetDeviceId();
    dbSetSyncCursor('cloudkit', '2026-01-01T00:00:00.000Z');

    const keys = dbSyncChangesSince(null).tables.settings.map(r => r.key);

    expect(keys).not.toContain('effort_xxs_migration_done');
    expect(keys).not.toContain('remindersImportListId');
    expect(keys).not.toContain('syncDeviceId');
    expect(keys).not.toContain('syncCursor:cloudkit');
  });

  it('prunes only tombstones past the retention window', () => {
    const insert = mockRawDb.prepare(
      `INSERT INTO sync_deletions (table_name, row_key, deleted_at)
       VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?))`
    );
    insert.run('tasks', 'ancient', `-${TOMBSTONE_RETENTION_DAYS + 1} days`);
    insert.run('tasks', 'recent', '-1 days');

    const removed = dbPruneSyncDeletions();

    expect(removed).toBe(1);
    const left = mockRawDb.prepare('SELECT row_key FROM sync_deletions').all() as Array<{ row_key: string }>;
    expect(left.map(r => r.row_key)).toEqual(['recent']);
  });

  it('treats the real database as syncable', () => {
    // Demo mode is what this exists to exclude; the mock never swaps handles,
    // so the real one must answer true or the transport would sync nothing.
    expect(isSyncableDatabase()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Applying a peer's changes
// ---------------------------------------------------------------------------

describe('dbApplySyncChanges', () => {
  beforeEach(() => {
    mockRawDb.exec('DELETE FROM sync_deletions');
    mockRawDb.exec('DELETE FROM sync_received');
  });

  const payload = (over: Partial<SyncPayload> = {}): SyncPayload => ({
    format: SYNC_FORMAT,
    deviceId: 'peer',
    since: null,
    until: '2030-01-01T00:00:00.000Z',
    tables: {},
    deletions: [],
    ...over,
  });

  /**
   * A complete task row as a peer would actually send it.
   *
   * Built by inserting locally and reading the row back, because a real
   * payload comes from `SELECT *` and carries every column — and
   * INSERT OR REPLACE replaces the whole row, so a hand-written partial row
   * would both violate NOT NULL constraints and quietly blank the columns it
   * omitted. Cleaned up afterwards so the row genuinely looks unseen.
   */
  const peerTaskRow = (id: string, title: string, updatedAt: string) => {
    dbInsertTask(makeTask({ id, title }));
    const row = mockRawDb.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown>;
    mockRawDb.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    mockRawDb.exec('DELETE FROM sync_deletions');
    return { ...row, title, updated_at: updatedAt };
  };

  const rowOf = (id: string) =>
    mockRawDb.prepare('SELECT title, updated_at FROM tasks WHERE id = ?').get(id) as
      | { title: string; updated_at: string | null }
      | undefined;

  const stampLocal = (id: string, at: string) =>
    mockRawDb.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(at, id);

  it('says which transport a setting came in over until it is written here', () => {
    const arrives = (transport: string, value: string, at: string) => dbApplySyncChanges(payload({
      tables: { settings: [{ key: 'symptomDetails', value, updated_at: at }] },
    }), transport);
    try {
      dbSetSetting('symptomDetails', '[]');
      expect(dbSettingArrivedOver('symptomDetails')).toBeNull();

      mockRawDb.exec("UPDATE settings SET updated_at = '2026-10-01T00:00:00.000Z' WHERE key = 'symptomDetails'");
      arrives('cloudkit', '[1]', '2026-10-02T00:00:00.000Z');
      expect(dbSettingArrivedOver('symptomDetails')).toBe('cloudkit');
      arrives('server', '[2]', '2026-10-03T00:00:00.000Z');
      expect(dbSettingArrivedOver('symptomDetails')).toBe('server');

      const until = Date.now() + 3;
      while (Date.now() < until) { /* spin: let SQLite's clock move on */ }
      dbSetSetting('symptomDetails', '[3]');
      expect(dbSettingArrivedOver('symptomDetails')).toBeNull();
    } finally {
      mockRawDb.exec("DELETE FROM settings WHERE key = 'symptomDetails'");
      mockRawDb.exec('DELETE FROM sync_deletions');
    }
  });

  // A peer takes Milk off the list under the id it knows. This device folded
  // that id into another earlier and holds the entry under the survivor's, so
  // the deletion found nothing here, was only remembered, and the entry stayed
  // on this list for good.
  it('takes an entry off the list when the peer\'s deletion names an item this device folded away', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'fold-win', name: 'Milk', nameKey: 'milk', onList: true }));
    mockRawDb.prepare(
      "INSERT OR REPLACE INTO sync_aliases (table_name, loser_id, winner_id, created_at) VALUES ('grocery_items', 'fold-lose', 'fold-win', '2026-10-01T00:00:00.000Z')"
    ).run();
    try {
      expect(dbGetAllGroceryListEntries().some(e => e.itemId === 'fold-win' && e.listId === null)).toBe(true);

      const report = dbApplySyncChanges(payload({
        deletions: [{ table: 'grocery_list_items', rowKey: 'fold-lose|', deletedAt: '2099-01-01T00:00:00.000Z' }],
      }));

      expect(dbGetAllGroceryListEntries().some(e => e.itemId === 'fold-win')).toBe(false);
      expect(report.deleted).toBe(1);
    } finally {
      mockRawDb.exec("DELETE FROM sync_aliases WHERE loser_id = 'fold-lose'");
      mockRawDb.exec("DELETE FROM grocery_list_items WHERE item_id = 'fold-win'");
      mockRawDb.exec("DELETE FROM grocery_items WHERE id = 'fold-win'");
    }
  });

  it('deletes a gym\'s note when the peer names the exercise this device folded away', () => {
    mockRawDb.exec("INSERT INTO gym_exercises (id, gym_id, exercise_id, notes) VALUES ('g1|ex-win', 'g1', 'ex-win', 'Left rack')");
    mockRawDb.exec("INSERT OR REPLACE INTO sync_aliases (table_name, loser_id, winner_id, created_at) VALUES ('exercises', 'ex-lose', 'ex-win', '2026-10-01T00:00:00.000Z')");
    try {
      const report = dbApplySyncChanges(payload({
        deletions: [{ table: 'gym_exercises', rowKey: 'g1|ex-lose', deletedAt: '2099-01-01T00:00:00.000Z' }],
      }));
      expect(report.deleted).toBe(1);
      expect(dbGetAllGymExercises().some(g => g.id === 'g1|ex-win')).toBe(false);
    } finally {
      mockRawDb.exec("DELETE FROM sync_aliases WHERE loser_id = 'ex-lose'");
      mockRawDb.exec("DELETE FROM gym_exercises WHERE gym_id = 'g1'");
    }
  });

  it('leaves an entry alone when its own edit is newer than the peer\'s deletion of the folded id', () => {
    insertListedGroceryItem(makeGroceryItem({ id: 'fold-win', name: 'Milk', nameKey: 'milk', onList: true }));
    mockRawDb.prepare(
      "INSERT OR REPLACE INTO sync_aliases (table_name, loser_id, winner_id, created_at) VALUES ('grocery_items', 'fold-lose', 'fold-win', '2026-10-01T00:00:00.000Z')"
    ).run();
    try {
      const report = dbApplySyncChanges(payload({
        deletions: [{ table: 'grocery_list_items', rowKey: 'fold-lose|', deletedAt: '2000-01-01T00:00:00.000Z' }],
      }));

      expect(dbGetAllGroceryListEntries().some(e => e.itemId === 'fold-win')).toBe(true);
      expect(report.deletionsRefused).toBe(1);
    } finally {
      mockRawDb.exec("DELETE FROM sync_aliases WHERE loser_id = 'fold-lose'");
      mockRawDb.exec("DELETE FROM grocery_list_items WHERE item_id = 'fold-win'");
      mockRawDb.exec("DELETE FROM grocery_items WHERE id = 'fold-win'");
    }
  });

  // The group's definition is not synced, so its id means nothing on a peer.
  // A peer's edit of the unlock arrives; this phone's own group stays.
  it('keeps this device\'s app group on an unlock the peer edited, even from a peer that sends one', () => {
    mockRawDb.exec("DELETE FROM reward_unlocks WHERE id = 'unlock-1'");
    mockRawDb.prepare(
      "INSERT INTO reward_unlocks (id, title, created_at, block_group_id) VALUES ('unlock-1', 'Games', '2026-10-01T00:00:00.000Z', 'grp-local')"
    ).run();
    try {
      const peerRow = {
        ...(mockRawDb.prepare("SELECT * FROM reward_unlocks WHERE id = 'unlock-1'").get() as Record<string, unknown>),
        title: 'Games and video', block_group_id: 'grp-from-peer', updated_at: '2099-01-01T00:00:00.000Z',
      };
      const report = dbApplySyncChanges(payload({ tables: { reward_unlocks: [peerRow] } }));

      const after = mockRawDb.prepare("SELECT title, block_group_id FROM reward_unlocks WHERE id = 'unlock-1'").get() as { title: string; block_group_id: string };
      expect(report.updated).toBe(1);
      expect(after).toEqual({ title: 'Games and video', block_group_id: 'grp-local' });
    } finally {
      mockRawDb.exec("DELETE FROM reward_unlocks WHERE id = 'unlock-1'");
    }
  });

  it('inserts a row this device has never seen', () => {
    const report = dbApplySyncChanges(payload({
      tables: { tasks: [peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z')] },
    }));

    expect(report.inserted).toBe(1);
    expect(rowOf('p1')?.title).toBe('From peer');
  });

  it('keeps the peer stamp rather than restamping as a local change', () => {
    // The stamp triggers' peer guard doing its job. Restamping would have the
    // two devices trade the row back and forth forever.
    dbApplySyncChanges(payload({
      tables: { tasks: [peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z')] },
    }));

    expect(rowOf('p1')?.updated_at).toBe('2026-01-01T00:00:00.000Z');
  });

  it('overwrites a local row the peer edited later', () => {
    const remote = peerTaskRow('p1', 'Peer wins', '2026-06-01T00:00:00.000Z');
    dbInsertTask(makeTask({ id: 'p1', title: 'Local' }));
    stampLocal('p1', '2026-01-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(report.updated).toBe(1);
    expect(rowOf('p1')?.title).toBe('Peer wins');
  });

  it('keeps a local row edited after the peer copy', () => {
    const remote = peerTaskRow('p1', 'Stale peer', '2026-01-01T00:00:00.000Z');
    dbInsertTask(makeTask({ id: 'p1', title: 'Local wins' }));
    stampLocal('p1', '2026-06-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(report.skipped).toBe(1);
    expect(rowOf('p1')?.title).toBe('Local wins');
  });

  // A device compacting the store may only delete a payload it applied in
  // full; anything it had to drop means it can't stand in for that payload.
  describe('counting what it could not keep', () => {
    it('counts nothing for a payload it applied in full', () => {
      const report = dbApplySyncChanges(payload({
        tables: { tasks: [peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z')] },
      }));
      expect(report.lossy).toBe(0);
    });

    it('counts a table it does not have', () => {
      const report = dbApplySyncChanges(payload({
        tables: { future_things: [{ id: 'f1', updated_at: '2026-01-01T00:00:00.000Z' }] },
      }));
      expect(report.lossy).toBe(1);
    });

    it('counts a row carrying a column it does not have', () => {
      const row = { ...peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z'), future_column: 'x' };
      const report = dbApplySyncChanges(payload({ tables: { tasks: [row] } }));
      expect(report.lossy).toBe(1);
      expect(rowOf('p1')?.title).toBe('From peer');
    });

    it('counts a setting it does not sync', () => {
      const report = dbApplySyncChanges(payload({
        tables: { settings: [{ key: 'syncDeviceId', value: 'x', updated_at: '2026-01-01T00:00:00.000Z' }] },
      }));
      expect(report.lossy).toBe(1);
    });
  });

  it('keeps a deletion that arrives before its row, so the older row stays deleted', () => {
    const remote = peerTaskRow('p1', 'Deleted elsewhere', '2026-01-01T00:00:00.000Z');
    dbApplySyncChanges(payload({
      deletions: [{ table: 'tasks', rowKey: 'p1', deletedAt: '2026-02-01T00:00:00.000Z' }],
    }));

    const report = dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(report.inserted).toBe(0);
    expect(rowOf('p1')).toBeUndefined();
  });

  it('still lets a row edited after an early-arriving deletion come back', () => {
    const remote = peerTaskRow('p1', 'Edited after', '2026-03-01T00:00:00.000Z');
    dbApplySyncChanges(payload({
      deletions: [{ table: 'tasks', rowKey: 'p1', deletedAt: '2026-02-01T00:00:00.000Z' }],
    }));

    dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(rowOf('p1')?.title).toBe('Edited after');
  });

  // #2950. A peer without the meal calendar set used to "delete" this phone's
  // event id, write null, and sync the null back, so this phone lost its link
  // and wrote a duplicate event on its next edit.
  describe('a meal\'s calendar event id', () => {
    beforeEach(() => {
      mockRawDb.prepare("DELETE FROM meal_plan_entries WHERE id = 'meal-p'").run();
      mockRawDb.exec('DELETE FROM sync_deletions');
    });
    const localMeal = () => dbInsertMealPlanEntry({
      id: 'meal-p', date: '2026-08-13', slot: 'dinner', recipeId: null, title: 'Chili',
      sortOrder: 1, createdAt: '2026-08-01T00:00:00.000Z', cookedAt: null, leftoverId: null,
      recipeChoices: [], recipeOverrides: [], recipeScale: 1, cookTask: null, shopTask: null, logMeal: null,
      calendarEventId: 'evt-this-phone', calendarEventExternalId: 'ext-this-phone',
    });
    const peerMealRow = (over: Record<string, unknown>) => {
      const row = mockRawDb.prepare('SELECT * FROM meal_plan_entries WHERE id = ?').get('meal-p') as Record<string, unknown>;
      return { ...row, updated_at: '2030-01-01T00:00:00.000Z', ...over };
    };
    const stored = () =>
      mockRawDb.prepare('SELECT date, calendar_event_id FROM meal_plan_entries WHERE id = ?').get('meal-p') as
        { date: string; calendar_event_id: string | null };

    it('survives a peer\'s edit to the rest of the row, even one that sends its own', () => {
      localMeal();
      mockRawDb.prepare("UPDATE meal_plan_entries SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'meal-p'").run();

      // An older build still sends the column: null here, the way the bug wrote it.
      const report = dbApplySyncChanges(payload({
        tables: { meal_plan_entries: [peerMealRow({ date: '2026-08-14', calendar_event_id: null })] },
      }));

      expect(report.updated).toBe(1);
      expect(stored()).toEqual({ date: '2026-08-14', calendar_event_id: 'evt-this-phone' });
    });

    // #2950: the server id beside it is this device's for the same reason.
    it('keeps the server id beside it through a peer\'s edit that sends one of its own', () => {
      localMeal();
      mockRawDb.prepare("UPDATE meal_plan_entries SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'meal-p'").run();

      dbApplySyncChanges(payload({
        tables: { meal_plan_entries: [peerMealRow({ date: '2026-08-14', calendar_event_external_id: 'ext-other-phone' })] },
      }));

      const row = mockRawDb.prepare('SELECT calendar_event_external_id FROM meal_plan_entries WHERE id = ?')
        .get('meal-p') as { calendar_event_external_id: string | null };
      expect(row.calendar_event_external_id).toBe('ext-this-phone');
    });

    it('arrives empty on a meal this device has never seen', () => {
      localMeal();
      const row = peerMealRow({ calendar_event_id: 'evt-other-phone' });
      mockRawDb.prepare('DELETE FROM meal_plan_entries WHERE id = ?').run('meal-p');
      mockRawDb.exec('DELETE FROM sync_deletions');

      dbApplySyncChanges(payload({ tables: { meal_plan_entries: [row] } }));

      expect(stored().calendar_event_id).toBeNull();
    });

    // The rest of #2950: the event only this device can move or delete.
    describe('reported for the calendar reconcile after the sync', () => {
      it('names every meal it wrote, and no other row', () => {
        localMeal();
        mockRawDb.prepare("UPDATE meal_plan_entries SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'meal-p'").run();

        const report = dbApplySyncChanges(payload({
          tables: {
            meal_plan_entries: [peerMealRow({ date: '2026-08-14' })],
            tasks: [peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z')],
          },
        }));

        expect(report.mealEntryIds).toEqual(['meal-p']);
        expect(report.removedMealEvents).toEqual([]);
      });

      it('names a meal that arrived new too, leaving the reconcile to skip it', () => {
        localMeal();
        const row = peerMealRow({});
        mockRawDb.prepare('DELETE FROM meal_plan_entries WHERE id = ?').run('meal-p');
        mockRawDb.exec('DELETE FROM sync_deletions');

        const report = dbApplySyncChanges(payload({ tables: { meal_plan_entries: [row] } }));

        expect(report.inserted).toBe(1);
        expect(report.mealEntryIds).toEqual(['meal-p']);
      });

      it('leaves out a meal whose local copy is newer', () => {
        localMeal();
        mockRawDb.prepare("UPDATE meal_plan_entries SET updated_at = '2031-01-01T00:00:00.000Z' WHERE id = 'meal-p'").run();

        const report = dbApplySyncChanges(payload({
          tables: { meal_plan_entries: [peerMealRow({ date: '2026-08-14' })] },
        }));

        expect(report.skipped).toBe(1);
        expect(report.mealEntryIds).toEqual([]);
      });

      it('hands back the event of a meal it deleted, read before the row went', () => {
        localMeal();
        mockRawDb.prepare("UPDATE meal_plan_entries SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'meal-p'").run();

        const report = dbApplySyncChanges(payload({
          deletions: [{ table: 'meal_plan_entries', rowKey: 'meal-p', deletedAt: '2026-06-01T00:00:00.000Z' }],
        }));

        expect(report.deleted).toBe(1);
        expect(stored()).toBeUndefined();
        // With the server id beside it, so the delete can still find the event on
        // a phone where the local id names nothing (#2950).
        expect(report.removedMealEvents).toEqual([
          { eventId: 'evt-this-phone', externalId: 'ext-this-phone', date: '2026-08-13' },
        ]);
      });

      it('hands back nothing for a deleted meal with no event here, or a deletion it refused', () => {
        localMeal();
        mockRawDb.prepare(
          "UPDATE meal_plan_entries SET calendar_event_id = NULL, updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'meal-p'"
        ).run();
        const unlinked = dbApplySyncChanges(payload({
          deletions: [{ table: 'meal_plan_entries', rowKey: 'meal-p', deletedAt: '2026-06-01T00:00:00.000Z' }],
        }));
        expect(unlinked.deleted).toBe(1);
        expect(unlinked.removedMealEvents).toEqual([]);

        localMeal();
        mockRawDb.prepare("UPDATE meal_plan_entries SET updated_at = '2026-09-01T00:00:00.000Z' WHERE id = 'meal-p'").run();
        const refused = dbApplySyncChanges(payload({
          deletions: [{ table: 'meal_plan_entries', rowKey: 'meal-p', deletedAt: '2026-06-01T00:00:00.000Z' }],
        }));
        expect(refused.deletionsRefused).toBe(1);
        expect(refused.removedMealEvents).toEqual([]);
        expect(stored().calendar_event_id).toBe('evt-this-phone');
      });
    });
  });

  // #2950, the same shape on tasks: a peer without "Write deadlines to" set
  // wrote null over this phone's deadline event id; another phone's editor
  // cleared a time block it couldn't open; an uncomplete elsewhere dropped
  // this phone's completion event.
  describe('a task\'s calendar event ids', () => {
    const ids = () =>
      mockRawDb.prepare(
        'SELECT title, calendar_event_id, calendar_event_external_id, completion_calendar_event_id, time_block_event_id, time_block_external_id FROM tasks WHERE id = ?',
      ).get('ev1') as Record<string, string | null>;

    it('never leave this device', () => {
      dbInsertTask(makeTask({
        id: 'ev1', calendarEventId: 'dl', calendarEventExternalId: 'dl-ext',
        completionCalendarEventId: 'done', completionCalendarEventExternalId: 'done-ext',
        timeBlockEventId: 'block', timeBlockExternalId: 'block-ext',
      }));
      const row = dbSyncChangesSince(null).tables.tasks.find(r => r.id === 'ev1');
      expect(row?.title).toBeDefined();
      expect(row).not.toHaveProperty('calendar_event_id');
      expect(row).not.toHaveProperty('calendar_event_external_id');
      expect(row).not.toHaveProperty('completion_calendar_event_id');
      expect(row).not.toHaveProperty('completion_calendar_event_external_id');
      expect(row).not.toHaveProperty('time_block_event_id');
      expect(row).not.toHaveProperty('time_block_external_id');
    });

    it('survive a peer\'s edit that sends nulls for them', () => {
      dbInsertTask(makeTask({
        id: 'ev1', title: 'Rent', calendarEventId: 'dl', calendarEventExternalId: 'dl-ext',
        completionCalendarEventId: 'done', timeBlockEventId: 'block', timeBlockExternalId: 'block-ext',
      }));
      stampLocal('ev1', '2026-01-01T00:00:00.000Z');
      const peer = {
        ...(mockRawDb.prepare('SELECT * FROM tasks WHERE id = ?').get('ev1') as Record<string, unknown>),
        title: 'Pay rent', updated_at: '2030-01-01T00:00:00.000Z',
        calendar_event_id: null, calendar_event_external_id: null,
        completion_calendar_event_id: null, time_block_event_id: null, time_block_external_id: null,
      };

      dbApplySyncChanges(payload({ tables: { tasks: [peer] } }));

      expect(ids()).toEqual({
        title: 'Pay rent', calendar_event_id: 'dl', calendar_event_external_id: 'dl-ext',
        completion_calendar_event_id: 'done', time_block_event_id: 'block', time_block_external_id: 'block-ext',
      });
    });

    // The events only this device can move or delete, as for meals above.
    describe('reported for the calendar reconcile after the sync', () => {
      const linked = () => {
        dbInsertTask(makeTask({
          id: 'ev1', title: 'Rent', calendarEventId: 'dl', completionCalendarEventId: 'done', timeBlockEventId: 'block',
        }));
        stampLocal('ev1', '2026-01-01T00:00:00.000Z');
      };
      const peerEdit = (over: Record<string, unknown> = {}) => ({
        ...(mockRawDb.prepare('SELECT * FROM tasks WHERE id = ?').get('ev1') as Record<string, unknown>),
        title: 'Pay rent', updated_at: '2030-01-01T00:00:00.000Z', ...over,
      });

      it('names every task it wrote, new or updated', () => {
        linked();

        const report = dbApplySyncChanges(payload({
          tables: { tasks: [peerEdit(), peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z')] },
        }));

        expect(report).toMatchObject({ inserted: 1, updated: 1 });
        expect(report.taskIds.sort()).toEqual(['ev1', 'p1']);
        expect(report.mealEntryIds).toEqual([]);
        expect(report.removedTaskEvents).toEqual([]);
      });

      it('leaves out a task whose local copy is newer', () => {
        linked();
        stampLocal('ev1', '2031-01-01T00:00:00.000Z');

        const report = dbApplySyncChanges(payload({ tables: { tasks: [peerEdit()] } }));

        expect(report.skipped).toBe(1);
        expect(report.taskIds).toEqual([]);
      });

      it('hands back the deadline event of a task it deleted, read before the row went', () => {
        linked();

        const report = dbApplySyncChanges(payload({
          deletions: [{ table: 'tasks', rowKey: 'ev1', deletedAt: '2026-06-01T00:00:00.000Z' }],
        }));

        expect(report.deleted).toBe(1);
        expect(rowOf('ev1')).toBeUndefined();
        // Only the deadline event: never the block, never the completion record.
        expect(report.removedTaskEvents).toEqual([{ eventId: 'dl', externalId: null }]);
      });

      it('hands back nothing for a deleted task with no deadline event here, or a deletion it refused', () => {
        linked();
        mockRawDb.prepare('UPDATE tasks SET calendar_event_id = NULL WHERE id = ?').run('ev1');
        stampLocal('ev1', '2026-01-01T00:00:00.000Z');
        const unlinked = dbApplySyncChanges(payload({
          deletions: [{ table: 'tasks', rowKey: 'ev1', deletedAt: '2026-06-01T00:00:00.000Z' }],
        }));
        expect(unlinked.deleted).toBe(1);
        expect(unlinked.removedTaskEvents).toEqual([]);

        linked();
        stampLocal('ev1', '2026-09-01T00:00:00.000Z');
        const refused = dbApplySyncChanges(payload({
          deletions: [{ table: 'tasks', rowKey: 'ev1', deletedAt: '2026-06-01T00:00:00.000Z' }],
        }));
        expect(refused.deletionsRefused).toBe(1);
        expect(refused.removedTaskEvents).toEqual([]);
        expect(ids().calendar_event_id).toBe('dl');
      });
    });
  });

  it('is idempotent — applying the same payload twice changes nothing', () => {
    // What lets dbSyncChangesSince re-send rows at the cursor freely.
    const p = payload({ tables: { tasks: [peerTaskRow('p1', 'From peer', '2026-01-01T00:00:00.000Z')] } });
    dbApplySyncChanges(p);

    const second = dbApplySyncChanges(p);

    expect(second).toMatchObject({ inserted: 0, updated: 0, skipped: 1 });
  });

  it('applies a deletion', () => {
    dbInsertTask(makeTask({ id: 'p1' }));
    stampLocal('p1', '2026-01-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({
      deletions: [{ table: 'tasks', rowKey: 'p1', deletedAt: '2026-06-01T00:00:00.000Z' }],
    }));

    expect(report.deleted).toBe(1);
    expect(rowOf('p1')).toBeUndefined();
  });

  it('refuses a deletion the local row was edited after', () => {
    dbInsertTask(makeTask({ id: 'p1', title: 'Still wanted' }));
    stampLocal('p1', '2026-06-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({
      deletions: [{ table: 'tasks', rowKey: 'p1', deletedAt: '2026-01-01T00:00:00.000Z' }],
    }));

    expect(report.deletionsRefused).toBe(1);
    expect(rowOf('p1')?.title).toBe('Still wanted');
  });

  it('does not resurrect a row this device deleted after the peer last edited it', () => {
    // B edits offline at t2, A deletes at t3 > t2, A pulls B's edit: the
    // deletion is newer, so the row stays gone and the tombstone survives to
    // be re-sent.
    const remote = peerTaskRow('p1', 'Edited on B', '2026-02-01T00:00:00.000Z');
    mockRawDb.prepare('INSERT INTO sync_deletions (table_name, row_key, deleted_at) VALUES (?, ?, ?)')
      .run('tasks', 'p1', '2026-03-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(report).toMatchObject({ inserted: 0, skipped: 1 });
    expect(rowOf('p1')).toBeUndefined();
    const tomb = mockRawDb.prepare('SELECT deleted_at FROM sync_deletions WHERE row_key = ?').get('p1');
    expect(tomb).toEqual({ deleted_at: '2026-03-01T00:00:00.000Z' });
  });

  it('still brings a deleted row back for an edit made after the deletion', () => {
    const remote = peerTaskRow('p1', 'Edited later', '2026-04-01T00:00:00.000Z');
    mockRawDb.prepare('INSERT INTO sync_deletions (table_name, row_key, deleted_at) VALUES (?, ?, ?)')
      .run('tasks', 'p1', '2026-03-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(report.inserted).toBe(1);
    expect(rowOf('p1')?.title).toBe('Edited later');
  });

  it('keeps local columns a peer on an older build did not send', () => {
    // A peer one version behind has no idea the newer columns exist, so its
    // payload simply lacks them. They must keep their local values, not reset.
    const olderPeer = peerTaskRow('p1', 'Peer title', '2026-06-01T00:00:00.000Z') as Record<string, unknown>;
    delete olderPeer.notes;
    delete olderPeer.priority;
    dbInsertTask(makeTask({ id: 'p1', title: 'Local', notes: 'keep me', priority: 3 }));
    stampLocal('p1', '2026-01-01T00:00:00.000Z');

    const report = dbApplySyncChanges(payload({ tables: { tasks: [olderPeer as ReturnType<typeof peerTaskRow>] } }));

    expect(report.updated).toBe(1);
    const row = mockRawDb.prepare('SELECT title, notes, priority FROM tasks WHERE id = ?').get('p1');
    expect(row).toEqual({ title: 'Peer title', notes: 'keep me', priority: 3 });
  });

  // A phone on iCloud and a payload store pulls an iPad's older edit from
  // iCloud after its last push to the store. The row keeps the iPad's stamp,
  // which predates the store's cursor, so only the arrival record finds it.
  it('relays a received row to the other transports but not back to its own', () => {
    const cursor = dbSyncChangesSince(null).until;
    dbApplySyncChanges(
      payload({ tables: { tasks: [peerTaskRow('p1', 'From the iPad', '2020-01-01T00:00:00.000Z')] } }),
      'cloudkit'
    );

    const toServer = dbSyncChangesSince(cursor, 'server').tables.tasks.map(r => r.id);
    const toCloud = dbSyncChangesSince(cursor, 'cloudkit').tables.tasks.map(r => r.id);
    expect(toServer).toContain('p1');
    expect(toCloud).not.toContain('p1');
  });

  it('keeps a relayed deletion at the time it was made, and relays it by arrival', () => {
    dbInsertTask(makeTask({ id: 'p1' }));
    stampLocal('p1', '2020-01-01T00:00:00.000Z');
    const cursor = dbSyncChangesSince(null).until;

    dbApplySyncChanges(payload({
      deletions: [{ table: 'tasks', rowKey: 'p1', deletedAt: '2020-02-01T00:00:00.000Z' }],
    }), 'cloudkit');

    const toServer = dbSyncChangesSince(cursor, 'server').deletions;
    expect(toServer).toEqual([{ table: 'tasks', rowKey: 'p1', deletedAt: '2020-02-01T00:00:00.000Z' }]);
    expect(dbSyncChangesSince(cursor, 'cloudkit').deletions).toEqual([]);
  });

  it('still sends a deletion made on this device to every transport', () => {
    dbInsertTask(makeTask({ id: 'p1' }));
    const cursor = dbSyncChangesSince(null).until;
    mockRawDb.prepare('DELETE FROM tasks WHERE id = ?').run('p1');

    expect(dbSyncChangesSince(cursor, 'cloudkit').deletions.map(d => d.rowKey)).toEqual(['p1']);
    expect(dbSyncChangesSince(cursor, 'server').deletions.map(d => d.rowKey)).toEqual(['p1']);
  });

  // ─── Two rows naming the same thing ──────────────────────────────────────

  describe('a natural-key clash', () => {
    beforeEach(() => {
      for (const t of ['grocery_items', 'grocery_list_items', 'grocery_item_shops',
        'food_logs', 'categories', 'meal_plan_entries', 'recipes', 'sync_aliases']) {
        mockRawDb.exec(`DELETE FROM ${t}`);
      }
      mockRawDb.exec('DELETE FROM sync_deletions');
    });

    const insertLocal = (table: string, values: Record<string, unknown>) => {
      const cols = Object.keys(values);
      mockRawDb.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(...cols.map(c => values[c]));
    };
    /**
     * A full row as a peer would send it: inserted, read back and removed —
     * so build it before inserting the local row it's meant to clash with.
     */
    const peerRow = (table: string, values: Record<string, unknown>, updatedAt: string) => {
      insertLocal(table, values);
      const cols = Object.keys(values);
      const key = 'id' in values ? 'id' : cols[0];
      const row = mockRawDb.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).get(values[key]) as Record<string, unknown>;
      mockRawDb.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(values[key]);
      mockRawDb.exec('DELETE FROM sync_deletions');
      return { ...row, updated_at: updatedAt } as ReturnType<typeof peerTaskRow>;
    };
    const item = (id: string, over: Record<string, unknown> = {}) => ({
      id, name: 'Milk', name_key: 'milk', created_at: '2026-01-01T00:00:00.000Z', ...over,
    });
    const items = () => mockRawDb.prepare('SELECT id, purchase_count, on_list FROM grocery_items ORDER BY id').all();
    const T1 = '2026-02-01T00:00:00.000Z';

    it('folds the local copy into an incoming one with the smaller id, moving what pointed at it', () => {
      const incoming = peerRow('grocery_items', item('a-peer', { purchase_count: 2 }), T1);
      insertLocal('grocery_items', item('b-local', { purchase_count: 7 }));
      insertLocal('grocery_list_items', { item_id: 'b-local', list_id: '' });
      insertLocal('grocery_item_shops', { item_id: 'b-local', shop_id: 's1', purchase_count: 4 });
      insertLocal('food_logs', { id: 'f1', day_key: '2026-03-01', at_iso: '2026-03-01T12:00:00.000Z', label: 'milk', item_id: 'b-local', nutrition: '{}', created_at: '2026-03-01' });

      dbApplySyncChanges(payload({ tables: { grocery_items: [incoming] } }));

      expect(items()).toEqual([{ id: 'a-peer', purchase_count: 7, on_list: 1 }]);
      expect(mockRawDb.prepare('SELECT item_id FROM grocery_list_items').all()).toEqual([{ item_id: 'a-peer' }]);
      expect(mockRawDb.prepare('SELECT item_id, purchase_count FROM grocery_item_shops').all())
        .toEqual([{ item_id: 'a-peer', purchase_count: 4 }]);
      expect(mockRawDb.prepare('SELECT item_id FROM food_logs').all()).toEqual([{ item_id: 'a-peer' }]);
      // The loser's deletion is what tells every other device.
      expect(mockRawDb.prepare("SELECT row_key FROM sync_deletions WHERE table_name = 'grocery_items'").all())
        .toEqual([{ row_key: 'b-local' }]);
    });

    it('folds an incoming copy with the larger id into the local one, and redirects what arrives for it later', () => {
      const incoming = peerRow('grocery_items', item('b-peer', { purchase_count: 9 }), T1);
      const lateEntry = peerRow('grocery_list_items', { item_id: 'b-peer', list_id: '' }, '2026-02-02T00:00:00.000Z');
      insertLocal('grocery_items', item('a-local', { purchase_count: 2 }));

      dbApplySyncChanges(payload({ tables: { grocery_items: [incoming] } }));
      expect(items()).toEqual([{ id: 'a-local', purchase_count: 9, on_list: 0 }]);

      // A list entry the peer wrote for its own copy before it heard of the fold.
      dbApplySyncChanges(payload({ tables: { grocery_list_items: [lateEntry] } }));
      expect(mockRawDb.prepare('SELECT item_id FROM grocery_list_items').all()).toEqual([{ item_id: 'a-local' }]);
    });

    it('gives the same result when the same payload arrives twice', () => {
      const p = payload({ tables: { grocery_items: [peerRow('grocery_items', item('a-peer', { purchase_count: 2 }), T1)] } });
      insertLocal('grocery_items', item('b-local', { purchase_count: 7 }));
      dbApplySyncChanges(p);
      const first = items();
      dbApplySyncChanges(p);
      expect(items()).toEqual(first);
    });

    it('folds an edit a peer made to the copy this device already folded away', () => {
      const first = peerRow('grocery_items', item('b-peer', { purchase_count: 3 }), T1);
      const edited = peerRow('grocery_items', item('b-peer', { purchase_count: 11 }), '2026-03-01T00:00:00.000Z');
      insertLocal('grocery_items', item('a-local', { purchase_count: 2 }));
      dbApplySyncChanges(payload({ tables: { grocery_items: [first] } }));
      dbApplySyncChanges(payload({ tables: { grocery_items: [edited] } }));
      expect(items()).toEqual([{ id: 'a-local', purchase_count: 11, on_list: 0 }]);
    });

    it('folds two categories with one name, which nothing refers to by id', () => {
      const incoming = peerRow('categories', { id: 'b-peer', name: 'Work', sort_order: 4 }, T1);
      insertLocal('categories', { id: 'c-local', name: 'Work', sort_order: 1 });
      dbApplySyncChanges(payload({ tables: { categories: [incoming] } }));
      expect(mockRawDb.prepare('SELECT id FROM categories').all()).toEqual([{ id: 'b-peer' }]);
    });

    // The home list is list_id '', and a key part that was empty used to read
    // as no key at all, so every home-list entry a peer sent was skipped.
    it('applies a home-list entry from a peer', () => {
      const entry = peerRow('grocery_list_items', { item_id: 'a1', list_id: '' }, T1);
      const report = dbApplySyncChanges(payload({ tables: { grocery_list_items: [entry] } }));
      expect(report.inserted).toBe(1);
      expect(mockRawDb.prepare('SELECT item_id, list_id FROM grocery_list_items').all()).toEqual([{ item_id: 'a1', list_id: '' }]);
    });

    // A backup taken on an install that somehow held two rows with one name.
    it('folds duplicates inside a restored backup, and what pointed at the loser follows', () => {
      dbReplaceAllData({
        recipes: [
          { id: 'r1', name: 'Chili', name_key: 'chili', created_at: '2026-01-01', cook_count: 1 },
          { id: 'r2', name: 'chili', name_key: 'chili', created_at: '2026-01-02', cook_count: 4 },
        ],
        meal_plan_entries: [{ id: 'm1', date: '2026-03-01', slot: 'dinner', recipe_id: 'r2', title: 'Chili', created_at: '2026-01-02' }],
        grocery_items: [item('a1'), item('b2')],
        grocery_list_items: [
          { item_id: 'a1', list_id: '', checked: 0 },
          { item_id: 'b2', list_id: '', checked: 1 },
        ],
      });
      // Recipes are the exception: a name is unique per cookbook, so two rows
      // sharing one are kept (see NATURAL_KEYS), and what pointed at either
      // still does.
      expect(mockRawDb.prepare('SELECT id, cook_count FROM recipes ORDER BY id').all()).toEqual([
        { id: 'r1', cook_count: 1 },
        { id: 'r2', cook_count: 4 },
      ]);
      expect(mockRawDb.prepare('SELECT recipe_id FROM meal_plan_entries').all()).toEqual([{ recipe_id: 'r2' }]);
      expect(mockRawDb.prepare('SELECT item_id, checked FROM grocery_list_items').all()).toEqual([{ item_id: 'a1', checked: 0 }]);
    });
  });

  // ─── The on-list columns a grocery row mirrors ───────────────────────────
  //
  // grocery_items' on_list/checked/sort_order/choice_group are derived from
  // grocery_list_items (dbSyncGroceryHomeColumns). A peer's item row carries
  // the peer's copy of them and a peer's entry changes what they should be, so
  // the apply recomputes them rather than trusting either.

  describe('the grocery on-list mirror', () => {
    beforeEach(() => {
      for (const t of ['grocery_items', 'grocery_list_items', 'sync_aliases']) {
        mockRawDb.exec(`DELETE FROM ${t}`);
      }
      mockRawDb.exec('DELETE FROM sync_deletions');
    });

    const PEER = '2030-02-01T00:00:00.000Z';
    const insertItem = (values: Record<string, unknown>) => {
      const row = { id: 'milk', name: 'Milk', name_key: 'milk', created_at: '2026-01-01T00:00:00.000Z', ...values };
      const cols = Object.keys(row);
      mockRawDb.prepare(`INSERT INTO grocery_items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(...cols.map(c => (row as Record<string, unknown>)[c]));
    };
    const insertEntry = (values: Record<string, unknown>) => {
      const row = { item_id: 'milk', list_id: '', checked: 0, sort_order: 0, ...values };
      const cols = Object.keys(row);
      mockRawDb.prepare(`INSERT INTO grocery_list_items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(...cols.map(c => (row as Record<string, unknown>)[c]));
    };
    /** The item row as a peer would send it, removed again so it reads as unseen. */
    const peerItem = (values: Record<string, unknown>) => {
      insertItem(values);
      const row = mockRawDb.prepare('SELECT * FROM grocery_items WHERE id = ?').get('milk') as Record<string, unknown>;
      mockRawDb.exec("DELETE FROM grocery_items WHERE id = 'milk'");
      mockRawDb.exec('DELETE FROM sync_deletions');
      return { ...row, updated_at: PEER } as ReturnType<typeof peerTaskRow>;
    };
    const mirror = () => mockRawDb.prepare(
      "SELECT on_list, checked, sort_order, choice_group, updated_at FROM grocery_items WHERE id = 'milk'"
    ).get() as { on_list: number; checked: number; sort_order: number; choice_group: string | null; updated_at: string };

    it('keeps a row on the list when a newer peer copy of it says it is off', () => {
      // The peer touched the parked row before it heard the item was added here.
      const incoming = peerItem({ on_list: 0, aisle: 'Dairy' });
      insertItem({ on_list: 1 });
      insertEntry({});

      dbApplySyncChanges(payload({ tables: { grocery_items: [incoming] } }));

      expect(mirror()).toMatchObject({ on_list: 1, checked: 0 });
      expect((mockRawDb.prepare("SELECT aisle FROM grocery_items WHERE id = 'milk'").get() as { aisle: string }).aisle)
        .toBe('Dairy');
    });

    it('keeps the home tick when a newer peer copy of the row says it is unticked', () => {
      const incoming = peerItem({ on_list: 1, checked: 0, quantity: '2' });
      insertItem({ on_list: 1, checked: 1, sort_order: 3 });
      insertEntry({ checked: 1, sort_order: 3 });

      dbApplySyncChanges(payload({ tables: { grocery_items: [incoming] } }));

      expect(mirror()).toMatchObject({ on_list: 1, checked: 1, sort_order: 3 });
    });

    it('takes a row off the list when the peer removed its entry', () => {
      insertItem({ on_list: 1 });
      insertEntry({});

      dbApplySyncChanges(payload({
        deletions: [{ table: 'grocery_list_items', rowKey: 'milk|', deletedAt: PEER }],
      }));

      expect(mockRawDb.prepare('SELECT * FROM grocery_list_items').all()).toEqual([]);
      expect(mirror()).toMatchObject({ on_list: 0, checked: 0 });
    });

    it('puts a row on the list when the peer added an entry for it', () => {
      insertItem({ on_list: 0 });
      const entry = { item_id: 'milk', list_id: '', checked: 1, sort_order: 5, choice_group: 'g1', added_at: null, updated_at: PEER };

      dbApplySyncChanges(payload({ tables: { grocery_list_items: [entry] } }));

      expect(mirror()).toMatchObject({ on_list: 1, checked: 1, sort_order: 5, choice_group: 'g1' });
    });

    it('counts an entry on another list as on the list without taking its tick', () => {
      insertItem({ on_list: 0 });
      const entry = { item_id: 'milk', list_id: 'airbnb', checked: 1, sort_order: 2, choice_group: null, added_at: null, updated_at: PEER };

      dbApplySyncChanges(payload({ tables: { grocery_list_items: [entry] } }));

      expect(mirror()).toMatchObject({ on_list: 1, checked: 0 });
    });

    it('leaves the peer stamp alone when the columns already agree, so the row is not sent back', () => {
      insertEntry({ checked: 1 });
      const incoming = peerItem({ on_list: 1, checked: 1, note: 'oat' });

      dbApplySyncChanges(payload({ tables: { grocery_items: [incoming] } }));

      expect(mirror().updated_at).toBe(PEER);
    });
  });

  it('passes an applied deletion on as its own tombstone', () => {
    // This device now genuinely holds the deletion and must tell a third one.
    dbInsertTask(makeTask({ id: 'p1' }));
    stampLocal('p1', '2026-01-01T00:00:00.000Z');

    dbApplySyncChanges(payload({
      deletions: [{ table: 'tasks', rowKey: 'p1', deletedAt: '2026-06-01T00:00:00.000Z' }],
    }));

    const left = mockRawDb.prepare('SELECT row_key FROM sync_deletions').all() as Array<{ row_key: string }>;
    expect(left.map(r => r.row_key)).toContain('p1');
  });

  it('clears a local tombstone when a peer re-creates the row', () => {
    const remote = peerTaskRow('p1', 'Back', '2030-01-01T00:00:00.000Z');
    dbInsertTask(makeTask({ id: 'p1' }));
    dbDeleteTask('p1');

    dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    const left = mockRawDb.prepare('SELECT row_key FROM sync_deletions').all() as Array<{ row_key: string }>;
    expect(left.map(r => r.row_key)).not.toContain('p1');
  });

  it('handles a composite-keyed row', () => {
    dbApplySyncChanges(payload({
      tables: {
        grocery_item_shops: [
          { item_id: 'i1', shop_id: 's1', purchase_count: 3, updated_at: '2026-01-01T00:00:00.000Z' },
        ],
      },
    }));

    const row = mockRawDb
      .prepare('SELECT purchase_count FROM grocery_item_shops WHERE item_id = ? AND shop_id = ?')
      .get('i1', 's1') as { purchase_count: number } | undefined;
    expect(row?.purchase_count).toBe(3);
  });

  it('applies a composite-keyed deletion', () => {
    mockRawDb
      .prepare(
        "INSERT OR REPLACE INTO grocery_item_shops (item_id, shop_id, purchase_count, updated_at) VALUES ('i1', 's1', 1, '2026-01-01T00:00:00.000Z')"
      )
      .run();

    dbApplySyncChanges(payload({
      deletions: [{ table: 'grocery_item_shops', rowKey: 'i1|s1', deletedAt: '2026-06-01T00:00:00.000Z' }],
    }));

    const row = mockRawDb
      .prepare('SELECT item_id FROM grocery_item_shops WHERE item_id = ? AND shop_id = ?')
      .get('i1', 's1');
    expect(row).toBeUndefined();
  });

  it('ignores a table it has never heard of', () => {
    // A peer on a newer build must not fail the whole sync.
    expect(() =>
      dbApplySyncChanges(payload({
        tables: { some_future_table: [{ id: 'x', updated_at: '2026-01-01T00:00:00.000Z' }] },
        deletions: [{ table: 'some_future_table', rowKey: 'x', deletedAt: '2026-01-01T00:00:00.000Z' }],
      }))
    ).not.toThrow();
  });

  it('drops a column it has never heard of but keeps the row', () => {
    const remote = { ...peerTaskRow('p1', 'Kept', '2026-01-01T00:00:00.000Z'), some_future_column: 'ignored' };

    dbApplySyncChanges(payload({ tables: { tasks: [remote] } }));

    expect(rowOf('p1')?.title).toBe('Kept');
  });

  it('applies an allowlisted setting from a peer', () => {
    dbApplySyncChanges(payload({
      tables: { settings: [{ key: 'themeMode', value: 'light', updated_at: '2030-01-01T00:00:00.000Z' }] },
    }));

    expect(dbGetSetting('themeMode')).toBe('light');
  });

  it('refuses a migration flag from a peer even though the table is tracked', () => {
    // Checked on the way in as well as the way out: a peer on another build
    // decides its own allowlist, and this device must not trust it with a
    // flag that would make it skip a migration permanently.
    dbApplySyncChanges(payload({
      tables: {
        settings: [
          { key: 'effort_xxs_migration_done', value: '1', updated_at: '2030-01-01T00:00:00.000Z' },
          { key: 'syncDeviceId', value: 'their-device', updated_at: '2030-01-01T00:00:00.000Z' },
        ],
      },
    }));

    expect(dbGetSetting('effort_xxs_migration_done')).toBeNull();
    expect(dbGetSetting('syncDeviceId')).toBeNull();
  });

  it('restamps restored rows so a restore reaches the other device', () => {
    dbInsertTask(makeTask({ id: 'r1', title: 'Restored' }));
    const before = dbExportTables();
    mockRawDb.exec('DELETE FROM tasks');

    dbReplaceAllData(before);

    const row = mockRawDb.prepare("SELECT updated_at FROM tasks WHERE id = 'r1'").get() as { updated_at: string };
    const exported = before.tasks.find(r => r.id === 'r1') as { updated_at: string };
    expect(row.updated_at).not.toBe(exported.updated_at);
  });
});

describe('sync identity', () => {
  it('mints a device id once and keeps it', () => {
    const first = dbGetDeviceId();
    expect(first).toEqual(expect.any(String));
    expect(dbGetDeviceId()).toBe(first);
  });

  it('tracks a cursor per source', () => {
    dbSetSyncCursor('relay', '2026-01-01T00:00:00.000Z');
    dbSetSyncCursor('other', '2026-02-01T00:00:00.000Z');

    expect(dbGetSyncCursor('relay')).toBe('2026-01-01T00:00:00.000Z');
    expect(dbGetSyncCursor('other')).toBe('2026-02-01T00:00:00.000Z');
    expect(dbGetSyncCursor('never-used')).toBeNull();
  });
});


// ---------------------------------------------------------------------------
// Schema completeness — every real table must be accounted for
// ---------------------------------------------------------------------------

/**
 * What a table needs listing itself under is a decision, not a default. Both
 * BACKUP_TABLES and SYNC_TRACKED_TABLES are hand-written for exactly that
 * reason (see the comments on each) — but a hand-written list only protects
 * what someone remembered to add to it. These tests are the backstop: they
 * read the schema SQLite actually has, rather than the schema database.ts
 * *says* it has, so a table that's real but unlisted fails here instead of
 * surfacing as a support conversation after somebody's restore came back
 * missing a feature's worth of data.
 */
describe('schema completeness', () => {
  const realTableNames = (): string[] =>
    (
      mockRawDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>
    ).map(r => r.name);

  // A number two devices each add to while apart loses one device's change
  // under last-writer-wins, unless it is kept as change records (SYNC_TALLIES,
  // or a daily target's quota_changes). Every column on a synced table whose
  // name says it counts or measures something is named here, so a new one is
  // decided rather than left to last-writer-wins by default.
  it('decides for every count-like column on a synced table whether it is a running count', () => {
    const NOT_RUNNING_COUNTS: Record<string, string> = {
      // A daily target's count and the streak a unit-counting target adds to:
      // their own change records (quota_changes, utils/quotaLedger.ts).
      'tasks.progress_count': 'quota_changes',
      'tasks.streak_count': 'quota_changes for a target; otherwise set by a completion, the same on every device',
      // Settings typed by the person, or values a pass sets outright.
      'tasks.recurrence_count': 'a setting', 'tasks.estimated_minutes': 'a setting', 'tasks.target_count': 'a setting',
      'tasks.timed_minutes': 'a setting', 'tasks.supply_refill_count': 'a setting',
      'tasks.quota_interval_minutes': 'a setting', 'tasks.completion_timer_minutes': 'a setting',
      'tasks.penalty_minutes': 'a setting', 'tasks.streak_counts_units': 'a flag',
      'tasks.quota_countdown_seconds': 'a setting', 'tasks.reminder_utc_offset_minutes': 'derived per device',
      'reward_unlocks.play_minutes': 'a setting', 'recipes.estimated_minutes': 'a setting', 'recipes.prep_minutes': 'a setting',
      'tasks.supply_declined_at_count': 'a stamp of the count an offer was declined at',
      'tasks.previous_streak_count': 'a snapshot for undo',
      'tasks.quota_ramp_hits': 'occurrences in a row, set by a completion the same way on every device',
      'tasks.actual_minutes': 'set by a completion from its own timer',
      'recipes.last_cook_minutes': 'the latest measurement, not a total', 'recipes.last_prep_minutes': 'the latest measurement, not a total',
      // Running timers: one runs on one device at a time (decided: left as is).
      'tasks.timer_elapsed_seconds': 'a running timer', 'recipes.timer_elapsed_seconds': 'a running timer',
      'recipes.prep_timer_elapsed_seconds': 'a running timer',
      // Rows that are each one record, written once.
      'screen_time_days.minutes': 'one day, only ever raised', 'workout_sets.duration_seconds': 'one set',
      'focus_session_log.worked_seconds': 'one session', 'focus_session_log.rested_seconds': 'one session',
      'focus_session_log.planned_work_minutes': 'one session', 'unattended_log.row_count': 'one entry',
      'quota_changes.count': 'a change record itself',
    };
    const tallies = new Set(Object.entries(SYNC_TALLIES).flatMap(([t, fields]) => fields.map(f => `${t}.${f.column}`)));
    const undecided: string[] = [];
    for (const table of SYNC_TRACKED_TABLES) {
      const columns = mockRawDb.prepare(`PRAGMA table_info("${table.name}")`).all() as { name: string; type: string }[];
      for (const c of columns) {
        if (!/(count|_ms$|minutes|seconds|^total_|_hits?$)/.test(c.name) || !/INT|REAL/i.test(c.type)) continue;
        const name = `${table.name}.${c.name}`;
        if (!tallies.has(name) && !(name in NOT_RUNNING_COUNTS)) undecided.push(name);
      }
    }
    expect(undecided).toEqual([]);
    // And nothing named both ways.
    expect([...tallies].filter(n => n in NOT_RUNNING_COUNTS)).toEqual([]);
  });

  it('accounts for every real table in BACKUP_TABLES or its exclusion list', () => {
    const accounted = new Set<string>([...BACKUP_TABLES, ...BACKUP_EXCLUDED_TABLES]);
    const unaccounted = realTableNames().filter(name => !accounted.has(name));

    expect(unaccounted).toEqual([]);
  });

  it('never lists a table as both backed up and deliberately excluded', () => {
    const overlap = BACKUP_TABLES.filter(name =>
      (BACKUP_EXCLUDED_TABLES as readonly string[]).includes(name)
    );
    expect(overlap).toEqual([]);
  });

  it('does not carry a stale entry for a table that no longer exists', () => {
    // The opposite failure: a table renamed or dropped, with BACKUP_TABLES
    // never updated to match. dbExportTables would throw on it immediately,
    // but that's a worse way to find out than a test.
    const real = new Set(realTableNames());
    const stale = BACKUP_TABLES.filter(name => !real.has(name));
    expect(stale).toEqual([]);
  });

  it('accounts for every real table in SYNC_TRACKED_TABLES or its exclusion list', () => {
    const accounted = new Set<string>([
      ...SYNC_TRACKED_TABLES.map(t => t.name),
      ...SYNC_EXCLUDED_TABLES,
    ]);
    const unaccounted = realTableNames().filter(name => !accounted.has(name));

    expect(unaccounted).toEqual([]);
  });

  it('never lists a table as both sync-tracked and deliberately excluded', () => {
    const tracked = new Set(SYNC_TRACKED_TABLES.map(t => t.name));
    const overlap = SYNC_EXCLUDED_TABLES.filter(name => tracked.has(name));
    expect(overlap).toEqual([]);
  });

  it('does not carry a stale sync-tracked entry for a table that no longer exists', () => {
    const real = new Set(realTableNames());
    const stale = SYNC_TRACKED_TABLES.map(t => t.name).filter(name => !real.has(name));
    expect(stale).toEqual([]);
  });

  it('keeps only real columns of real tables on the device', () => {
    for (const [table, columns] of Object.entries(SYNC_DEVICE_LOCAL_COLUMNS)) {
      const real = (mockRawDb.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).map(c => c.name);
      expect(columns.filter(c => !real.includes(c))).toEqual([]);
    }
  });

  it('excludes the tombstone table from sync tracking by its real name, not a stale copy', () => {
    // SYNC_EXCLUDED_TABLES has to spell 'sync_deletions' as a literal — it's
    // declared before SYNC_DELETIONS_TABLE in the same file, so it can't
    // reference the constant directly. This is what catches the two ever
    // drifting apart if the table is renamed and only one of them updated.
    expect(SYNC_EXCLUDED_TABLES).toContain(SYNC_DELETIONS_TABLE);
  });
});

describe('the barcode cache', () => {
  // The suite's shared beforeEach clears the tables it knows about, and this
  // one is newer than that list. Clearing here keeps each case independent.
  beforeEach(() => { dbClearGtinLookups(); });

  const entry = (gtin: string, found = true) => ({
    gtin, found, name: found ? 'Milk' : '', brand: null, quantity: null, category: null,
    nutrition: null,
    source: found ? 'openfoodfacts' : '', fetchedAt: '2026-08-21T12:00:00.000Z',
  });

  it('round-trips a hit', () => {
    dbSetGtinLookup(entry('00036000291452'));
    expect(dbGetGtinLookup('00036000291452')).toMatchObject({ found: true, name: 'Milk' });
  });

  it('round-trips a miss, which is the whole reason misses are stored', () => {
    dbSetGtinLookup(entry('00000096385074', false));
    expect(dbGetGtinLookup('00000096385074')).toMatchObject({ found: false, name: '' });
  });

  it('answers null for a barcode nobody has asked about', () => {
    expect(dbGetGtinLookup('00000000000000')).toBeNull();
  });

  it('upserts rather than minting a second row for one barcode', () => {
    dbSetGtinLookup(entry('00036000291452', false));
    dbSetGtinLookup(entry('00036000291452', true));
    expect(dbCountGtinLookups()).toBe(1);
    expect(dbGetGtinLookup('00036000291452')).toMatchObject({ found: true });
  });

  it('counts what is saved', () => {
    dbSetGtinLookup(entry('00036000291452'));
    dbSetGtinLookup(entry('00000096385074'));
    expect(dbCountGtinLookups()).toBe(2);
  });

  it('clears, which is the only way back from a hit that never expires', () => {
    dbSetGtinLookup(entry('00036000291452'));
    dbClearGtinLookups();
    expect(dbCountGtinLookups()).toBe(0);
    expect(dbGetGtinLookup('00036000291452')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

// A recipe's INSERT and UPDATE each list forty-four columns by hand, so the
// thing worth pinning is that the column list, the placeholders and the
// argument array still agree — a mismatch there is a runtime throw with no
// type error in front of it, and nothing else in the suite exercises this SQL.
describe('recipe rows', () => {
  // Recipes aren't in the shared beforeEach's list, and every read here is a
  // `dbGetAllRecipes()[0]`, so they clear here instead.
  beforeEach(() => {
    mockRawDb.exec('DELETE FROM recipes;');
  });

  const makeRecipe = (overrides: Partial<Recipe> & { id: string; name: string }): Recipe => ({
    nameKey: overrides.name.toLowerCase(),
    notes: '',
    sourceUrl: null,
    sourceName: null,
    author: null,
    source: null,
    sourceType: null,
    sourcePage: null,
    cookbookId: null,
    servings: null,
    servingsMax: null,
    recipeYield: null,
    cookedWeightG: null,
    leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStepId: null,
    imagePath: null,
    mealType: null,
    tags: [],
    ingredients: [],
    emptySections: [],
    emptyStepSections: [],
    components: [],
    blanks: [],
    prepTasks: [],
    steps: [],
    sortOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    cookCount: 0,
    lastCookedAt: null,
    vote: null,
    upNext: false,
    upNextOrder: 0,
    estimatedMinutes: null,
    timerStartedAt: null,
    timerElapsedSeconds: 0,
    lastCookMinutes: null,
    cookTimeCount: 0,
    totalCookMinutes: 0,
    prepMinutes: null,
    prepTimerStartedAt: null,
    prepTimerElapsedSeconds: 0,
    lastPrepMinutes: null,
    prepTimeCount: 0,
    totalPrepMinutes: 0,
    backfillDismissedFields: [],
    ...overrides,
  });

  it('round-trips a recipe, backfill dismissals included', () => {
    const recipe = makeRecipe({
      id: 'r1',
      name: 'Chili',
      servings: 6,
      servingsMax: 8,
      estimatedMinutes: 45,
      prepMinutes: 20,
      recipeYield: '1 big pot',
      backfillDismissedFields: ['prepTime'],
    });
    dbInsertRecipe(recipe);

    expect(dbGetAllRecipes()).toEqual([recipe]);
  });

  it('round-trips an oven temperature and its unit through insert and update', () => {
    const recipe = makeRecipe({ id: 'r1', name: 'Banana Bread', ovenTemp: 180, ovenTempUnit: 'C', ovenTempStepId: 'step-4' });
    dbInsertRecipe(recipe);
    expect(dbGetAllRecipes()).toEqual([recipe]);

    const hotter = { ...recipe, ovenTemp: 425, ovenTempUnit: 'F' as const, ovenTempStepId: null };
    dbUpdateRecipe(hotter);
    expect(dbGetAllRecipes()).toEqual([hotter]);
  });

  it('round-trips a recipe’s blanks through insert and update', () => {
    const recipe = makeRecipe({
      id: 'r1',
      name: 'Any Grain Bowl',
      blanks: [{ id: 'b1', label: 'Grain', kind: 'grain', max: 1, quantity: '1 cup', options: [], excluded: [] }],
    });
    dbInsertRecipe(recipe);
    expect(dbGetAllRecipes()).toEqual([recipe]);

    const edited = {
      ...recipe,
      blanks: [...recipe.blanks, { id: 'b2', label: 'Cheese', kind: null, max: 1, quantity: '', options: ['feta', 'cheddar'], excluded: [] }],
    };
    dbUpdateRecipe(edited);
    expect(dbGetAllRecipes()).toEqual([edited]);
  });

  it('round-trips an update, so the SET list and its arguments stay in step', () => {
    const recipe = makeRecipe({ id: 'r1', name: 'Chili' });
    dbInsertRecipe(recipe);

    const answered = { ...recipe, servings: 4, estimatedMinutes: 30, backfillDismissedFields: ['prepTime'] };
    dbUpdateRecipe(answered);

    expect(dbGetAllRecipes()).toEqual([answered]);
  });

  // Empty on every row that predates the column, which is what "nothing
  // dismissed yet" has to read as. See Recipe.backfillDismissedFields.
  it('reads a recipe that never dismissed anything as an empty list', () => {
    dbInsertRecipe(makeRecipe({ id: 'r1', name: 'Dal' }));
    expect(dbGetAllRecipes()[0].backfillDismissedFields).toEqual([]);
  });

  // #2704: which photos this device holds, and which ones an applied payload
  // stopped pointing at, both read from here.
  it('reads recipe photo paths, for the ids asked about or for every recipe with one', () => {
    dbInsertRecipe(makeRecipe({ id: 'r1', name: 'Dal', imagePath: 'file:///x/recipe-images/p1.jpg' }));
    dbInsertRecipe(makeRecipe({ id: 'r2', name: 'Chili', imagePath: null }));
    dbInsertRecipe(makeRecipe({ id: 'r3', name: 'Soup', imagePath: 'file:///x/recipe-images/p3.jpg' }));

    expect([...dbRecipeImagePaths().entries()].sort()).toEqual([
      ['r1', 'file:///x/recipe-images/p1.jpg'],
      ['r3', 'file:///x/recipe-images/p3.jpg'],
    ]);
    expect([...dbRecipeImagePaths(['r2', 'r3']).entries()]).toEqual([['r3', 'file:///x/recipe-images/p3.jpg']]);
    expect(dbRecipeImagePaths([]).size).toBe(0);
  });
});

describe('a store\'s aisle range', () => {
  const insertShop = (id: string) => {
    dbInsertGroceryShop({
      id, name: id, nameKey: id, sortOrder: 1, createdAt: '2026-01-01T00:00:00.000Z',
      excludeFromSuggestions: false, receiptStyle: 'itemized', aisles: null, aisleOrder: null,
    });
  };
  const rangeOf = (id: string) => dbGetAllGroceryShops().find(s => s.id === id)?.aisles;

  it('reads back as null for a store nobody has scoped', () => {
    insertShop('cvs');
    expect(rangeOf('cvs')).toBeNull();
  });

  it('round-trips a range', () => {
    insertShop('cvs');

    dbSetShopAisles('cvs', ['Personal Care', 'Household']);

    expect(rangeOf('cvs')).toEqual(['Personal Care', 'Household']);
  });

  it('stores an empty range as no range at all', () => {
    insertShop('cvs');
    dbSetShopAisles('cvs', ['Personal Care']);

    dbSetShopAisles('cvs', []);

    expect(rangeOf('cvs')).toBeNull();
  });

  it('clears one on null', () => {
    insertShop('cvs');
    dbSetShopAisles('cvs', ['Personal Care']);

    dbSetShopAisles('cvs', null);

    expect(rangeOf('cvs')).toBeNull();
  });

  // Resolve-or-shrug, and deliberately on the permissive side: a store whose
  // range can't be read sells everything rather than nothing.
  it('reads a blob that will not parse as no range', () => {
    insertShop('cvs');
    mockRawDb.prepare('UPDATE grocery_shops SET aisles = ? WHERE id = ?').run('{oops', 'cvs');

    expect(rangeOf('cvs')).toBeNull();
  });

  it('drops non-string members rather than carrying them into the range', () => {
    insertShop('cvs');
    mockRawDb
      .prepare('UPDATE grocery_shops SET aisles = ? WHERE id = ?')
      .run(JSON.stringify(['Produce', 3, '', null]), 'cvs');

    expect(rangeOf('cvs')).toEqual(['Produce']);
  });
});

// ---------------------------------------------------------------------------
// A store's own aisle walk (#2938)
// ---------------------------------------------------------------------------

describe('a store\'s own aisle walk', () => {
  const insertShop = (id: string) => {
    dbInsertGroceryShop({
      id, name: id, nameKey: id, sortOrder: 1, createdAt: '2026-01-01T00:00:00.000Z',
      excludeFromSuggestions: false, receiptStyle: 'itemized', aisles: null, aisleOrder: null,
    });
  };
  const walkOf = (id: string) => dbGetAllGroceryShops().find(s => s.id === id)?.aisleOrder;

  it('reads back as none for a store nobody has arranged', () => {
    insertShop('tj');
    expect(walkOf('tj')).toBeNull();
  });

  it('round-trips an order', () => {
    insertShop('tj');

    dbSetShopAisleOrder('tj', ['Frozen', 'Produce', 'Dairy & Eggs']);

    expect(walkOf('tj')).toEqual(['Frozen', 'Produce', 'Dairy & Eggs']);
  });

  it('stores an empty order, and null, as none at all', () => {
    insertShop('tj');
    dbSetShopAisleOrder('tj', ['Frozen']);
    dbSetShopAisleOrder('tj', []);
    expect(walkOf('tj')).toBeNull();

    dbSetShopAisleOrder('tj', ['Frozen']);
    dbSetShopAisleOrder('tj', null);
    expect(walkOf('tj')).toBeNull();
  });

  // Resolve-or-shrug, on the side that changes nothing: an order that can't
  // be read is the usual order.
  it('reads a blob that will not parse as none', () => {
    insertShop('tj');
    mockRawDb.prepare('UPDATE grocery_shops SET aisle_order = ? WHERE id = ?').run('{oops', 'tj');

    expect(walkOf('tj')).toBeNull();
  });

  it('is its own column, apart from the range', () => {
    insertShop('tj');
    dbSetShopAisles('tj', ['Produce']);
    dbSetShopAisleOrder('tj', ['Frozen', 'Produce']);

    const [shop] = dbGetAllGroceryShops();
    expect(shop.aisles).toEqual(['Produce']);
    expect(shop.aisleOrder).toEqual(['Frozen', 'Produce']);
  });

  // It is about the store, not the phone: a second device shopping there
  // walks the same aisles in the same order.
  it('travels in a sync payload', () => {
    insertShop('tj');
    dbSetShopAisleOrder('tj', ['Frozen', 'Produce']);

    const out = dbSyncChangesSince(null);
    const row = out.tables.grocery_shops.find(r => r.id === 'tj');
    expect(JSON.parse(String(row?.aisle_order))).toEqual(['Frozen', 'Produce']);

    mockRawDb.exec('DELETE FROM grocery_shops; DELETE FROM sync_deletions;');
    dbApplySyncChanges({
      format: SYNC_FORMAT,
      deviceId: 'peer',
      since: null,
      until: '2030-01-01T00:00:00.000Z',
      tables: { grocery_shops: [{ ...row!, updated_at: '2026-04-02T12:00:00.000Z' }] },
      deletions: [],
    });
    expect(walkOf('tj')).toEqual(['Frozen', 'Produce']);
  });

  it('survives a backup and restore', () => {
    insertShop('tj');
    dbSetShopAisleOrder('tj', ['Frozen', 'Produce']);
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });

    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    mockRawDb.exec('DELETE FROM grocery_shops;');
    dbReplaceAllData(parsed.backup.tables);

    expect(walkOf('tj')).toEqual(['Frozen', 'Produce']);
  });
});

// ---------------------------------------------------------------------------
// Food log entries: the panel an unfiled database food keeps (#2914)
// ---------------------------------------------------------------------------

describe('a food log entry\'s kept panel', () => {
  beforeEach(() => {
    mockRawDb.exec('DELETE FROM food_logs; DELETE FROM sync_deletions;');
  });

  const chicken: FoodNutrition = {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 165, proteinG: 31 },
    source: 'fdc',
    sourceId: '171077',
    portions: [{ amount: 1, label: 'breast', grams: 172 }],
    recordedAt: '2026-04-02T00:00:00.000Z',
  };

  const makeEntry = (overrides: Partial<FoodLogEntry> = {}): FoodLogEntry => ({
    id: 'f1',
    dayKey: '2026-04-02',
    atISO: '2026-04-02T12:00:00.000Z',
    slot: 'lunch',
    label: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
    recipeId: null,
    itemId: null,
    productId: null,
    mealPlanEntryId: null,
    quantity: '200 g',
    grams: 200,
    nutrition: {
      ...chicken,
      basis: 'perServing',
      servingGrams: 200,
      servingText: '200 g',
      amounts: { calorieKcal: 330, proteinG: 62 },
      portions: [],
    },
    sourcePanel: chicken,
    healthSampleIds: [],
    sortOrder: 0,
    createdAt: '2026-04-02T12:00:00.000Z',
    ...overrides,
  });

  it('round-trips through insert and read', () => {
    dbInsertFoodLogEntry(makeEntry());
    expect(dbGetFoodLogEntry('f1')?.sourcePanel).toEqual(chicken);
  });

  it('keeps which of two interchangeable items a dish was made with, and reads none for an entry that never said', () => {
    dbInsertFoodLogEntry(makeEntry({ recipeId: 'r1', itemPicks: [{ pair: 'butter|vegan butter', use: 'vegan butter' }] }));
    expect(dbGetFoodLogEntry('f1')?.itemPicks).toEqual([{ pair: 'butter|vegan butter', use: 'vegan butter' }]);
    dbInsertFoodLogEntry(makeEntry({ id: 'f2' }));
    expect(dbGetFoodLogEntry('f2')).not.toHaveProperty('itemPicks');
  });

  it('reads as none for an entry that kept nothing', () => {
    dbInsertFoodLogEntry(makeEntry({ sourcePanel: null }));
    expect(dbGetFoodLogEntry('f1')?.sourcePanel).toBeNull();
    dbInsertFoodLogEntry(makeEntry({ id: 'f2', sourcePanel: undefined }));
    expect(dbGetFoodLogEntry('f2')?.sourcePanel).toBeNull();
  });

  it('is written and cleared by an update', () => {
    dbInsertFoodLogEntry(makeEntry({ sourcePanel: null }));
    dbUpdateFoodLogEntry(makeEntry());
    expect(dbGetFoodLogEntry('f1')?.sourcePanel).toEqual(chicken);
    dbUpdateFoodLogEntry(makeEntry({ itemId: 'item-chicken', sourcePanel: null }));
    expect(dbGetFoodLogEntry('f1')?.sourcePanel).toBeNull();
  });

  it('reads a blob that will not parse as none kept, and keeps the entry', () => {
    // Unlike a bad `nutrition`, which drops the row: the helping is still
    // whole, and all this costs is the correction.
    dbInsertFoodLogEntry(makeEntry());
    mockRawDb.prepare('UPDATE food_logs SET source_panel = ? WHERE id = ?').run('{oops', 'f1');
    const read = dbGetFoodLogEntry('f1');
    expect(read).not.toBeNull();
    expect(read?.sourcePanel).toBeNull();
  });

  it('keeps the pending-Health flag, and lists only flagged entries that hold no samples', () => {
    dbInsertFoodLogEntry(makeEntry({ id: 'plain' }));
    dbInsertFoodLogEntry(makeEntry({ id: 'flagged', healthWritePending: true }));
    dbInsertFoodLogEntry(makeEntry({ id: 'written', healthWritePending: true, healthSampleIds: ['s1'] }));
    expect(dbGetFoodLogEntry('plain')?.healthWritePending).toBe(false);
    expect(dbGetFoodLogEntry('flagged')?.healthWritePending).toBe(true);
    expect(dbGetPendingHealthFoodEntries().map(e => e.id)).toEqual(['flagged']);

    dbUpdateFoodLogEntry(makeEntry({ id: 'flagged', healthWritePending: false }));
    expect(dbGetPendingHealthFoodEntries()).toEqual([]);
  });

  it('keeps a hold, lists held entries, and keeps them out of the pending-write list', () => {
    dbInsertFoodLogEntry(makeEntry({ id: 'plain' }));
    dbInsertFoodLogEntry(makeEntry({ id: 'held', healthHeldUntil: '2026-10-04T23:00:00.000Z', healthWritePending: true }));
    expect(dbGetFoodLogEntry('plain')?.healthHeldUntil).toBeNull();
    expect(dbGetFoodLogEntry('held')?.healthHeldUntil).toBe('2026-10-04T23:00:00.000Z');
    expect(dbGetHeldFoodEntries().map(e => e.id)).toEqual(['held']);
    expect(dbGetPendingHealthFoodEntries()).toEqual([]);

    dbUpdateFoodLogEntry(makeEntry({ id: 'held', healthHeldUntil: null, healthWritePending: true }));
    expect(dbGetHeldFoodEntries()).toEqual([]);
    expect(dbGetPendingHealthFoodEntries().map(e => e.id)).toEqual(['held']);
  });

  it('travels in a sync payload, since it describes the entry rather than the device', () => {
    dbInsertFoodLogEntry(makeEntry());
    const out = dbSyncChangesSince(null);
    const row = out.tables.food_logs.find(r => r.id === 'f1');
    expect(JSON.parse(String(row?.source_panel))).toEqual(chicken);

    // And a peer's row lands with it.
    mockRawDb.exec('DELETE FROM food_logs; DELETE FROM sync_deletions;');
    dbApplySyncChanges({
      format: SYNC_FORMAT,
      deviceId: 'peer',
      since: null,
      until: '2030-01-01T00:00:00.000Z',
      tables: { food_logs: [{ ...row!, updated_at: '2026-04-02T12:00:00.000Z' }] },
      deletions: [],
    });
    expect(dbGetFoodLogEntry('f1')?.sourcePanel).toEqual(chicken);
  });

  it('survives a backup and restore', () => {
    dbInsertFoodLogEntry(makeEntry());
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });
    expect(backup.tables.food_logs[0].source_panel).not.toBeNull();

    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    mockRawDb.exec('DELETE FROM food_logs;');
    dbReplaceAllData(parsed.backup.tables);
    expect(dbGetFoodLogEntry('f1')?.sourcePanel).toEqual(chicken);
  });
});

// ---------------------------------------------------------------------------
// Saved meals: the panel an item keeps (#2914)
// ---------------------------------------------------------------------------

describe('a saved meal item\'s kept panel', () => {
  beforeEach(() => {
    mockRawDb.exec('DELETE FROM saved_meals; DELETE FROM sync_deletions;');
  });

  const chicken: FoodNutrition = {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 165, proteinG: 31 },
    source: 'fdc',
    sourceId: '171077',
    portions: [{ amount: 1, label: 'breast', grams: 172 }],
    recordedAt: '2026-04-02T00:00:00.000Z',
  };

  const helping: FoodNutrition = {
    ...chicken,
    basis: 'perServing',
    servingGrams: 200,
    servingText: '200 g',
    amounts: { calorieKcal: 330, proteinG: 62 },
    portions: [],
  };

  const makeMeal = (sourcePanel?: FoodNutrition | null): SavedMeal => ({
    id: 'm1',
    name: 'Lunch',
    items: [{
      label: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
      recipeId: null,
      itemId: null,
      productId: null,
      quantity: '200 g',
      grams: 200,
      nutrition: helping,
      ...(sourcePanel !== undefined ? { sourcePanel } : {}),
    }],
    createdAt: '2026-04-02T12:00:00.000Z',
  });

  it('round-trips through insert and read', () => {
    dbInsertSavedMeal(makeMeal(chicken));
    expect(dbGetSavedMeals()[0].items[0].sourcePanel).toEqual(chicken);
  });

  it('round-trips the either/or a food is an option of, and reads none for an ordinary food', () => {
    const base = makeMeal(chicken).items[0];
    dbInsertSavedMeal({ ...makeMeal(chicken), items: [{ ...base, choice: 'Broth' }, { ...base, label: 'Rice' }] });
    const [broth, rice] = dbGetSavedMeals()[0].items;
    expect(broth.choice).toBe('Broth');
    expect(rice).not.toHaveProperty('choice');
  });

  it('rewrites a meal’s items in place', () => {
    dbInsertSavedMeal(makeMeal(chicken));
    dbUpdateSavedMealItems('m1', [{ ...makeMeal(chicken).items[0], quantity: '100 g', grams: 100 }]);
    const meals = dbGetSavedMeals();
    expect(meals).toHaveLength(1);
    expect(meals[0].name).toBe('Lunch');
    expect(meals[0].items[0].grams).toBe(100);
  });

  it('reads a meal saved before items kept a panel as none kept', () => {
    dbInsertSavedMeal(makeMeal());
    const stored = mockRawDb.prepare('SELECT items FROM saved_meals WHERE id = ?').get('m1') as { items: string };
    expect(JSON.parse(stored.items)[0]).not.toHaveProperty('sourcePanel');
    const item = dbGetSavedMeals()[0].items[0];
    expect(item.sourcePanel).toBeNull();
    expect(item.nutrition).toEqual(helping);
  });

  it('reads a panel that will not parse as none kept, and keeps the item', () => {
    dbInsertSavedMeal(makeMeal(chicken));
    const broken = JSON.stringify([{ ...makeMeal().items[0], sourcePanel: { basis: 'nonsense' } }]);
    mockRawDb.prepare('UPDATE saved_meals SET items = ? WHERE id = ?').run(broken, 'm1');
    const meals = dbGetSavedMeals();
    expect(meals).toHaveLength(1);
    expect(meals[0].items).toHaveLength(1);
    expect(meals[0].items[0].sourcePanel).toBeNull();
  });

  it('travels in a sync payload inside the items blob', () => {
    dbInsertSavedMeal(makeMeal(chicken));
    const out = dbSyncChangesSince(null);
    const row = out.tables.saved_meals.find(r => r.id === 'm1');
    expect(JSON.parse(String(row?.items))[0].sourcePanel).toEqual(chicken);

    mockRawDb.exec('DELETE FROM saved_meals; DELETE FROM sync_deletions;');
    dbApplySyncChanges({
      format: SYNC_FORMAT,
      deviceId: 'peer',
      since: null,
      until: '2030-01-01T00:00:00.000Z',
      tables: { saved_meals: [{ ...row!, updated_at: '2026-04-02T12:00:00.000Z' }] },
      deletions: [],
    });
    expect(dbGetSavedMeals()[0].items[0].sourcePanel).toEqual(chicken);
  });

  it('survives a backup and restore', () => {
    dbInsertSavedMeal(makeMeal(chicken));
    const backup = buildBackup(dbExportTables(), { appVersion: '1.0.0', exportedAt: new Date() });
    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    mockRawDb.exec('DELETE FROM saved_meals;');
    dbReplaceAllData(parsed.backup.tables);
    expect(dbGetSavedMeals()[0].items[0].sourcePanel).toEqual(chicken);
  });
});

describe('pending estimates (the offline food log queue)', () => {
  const waiting = {
    id: 'p1',
    description: 'cheeseburger and fries',
    slot: 'lunch' as const,
    atISO: '2026-04-01T16:30:00.000Z',
    mealPlanEntryId: null,
    context: [{ label: 'My chili', quantity: '1 bowl', amounts: { calorieKcal: 400 } }],
    status: 'waiting' as const,
    estimate: null,
    estimatedAtISO: null,
    error: null,
    createdAt: '2026-04-01T16:31:00.000Z',
  };
  const estimate = {
    label: 'Cheeseburger and fries',
    quantity: '1 burger and a regular fries',
    amounts: { calorieKcal: 1100 },
    basis: 'typical' as const,
    confidence: 'medium' as const,
    attribution: null,
    questions: [],
    breakdown: [],
  };

  it('round-trips a waiting meal with its context', () => {
    dbSavePendingEstimate(waiting);
    expect(dbGetPendingEstimates()).toEqual([waiting]);
  });

  it('round-trips a ready meal with its estimate', () => {
    const ready = { ...waiting, status: 'ready' as const, estimate, estimatedAtISO: '2026-04-01T20:00:00.000Z' };
    dbSavePendingEstimate(ready);
    expect(dbGetPendingEstimates()).toEqual([ready]);
  });

  it('rewrites a meal in place when its id is saved again', () => {
    dbSavePendingEstimate(waiting);
    dbSavePendingEstimate({ ...waiting, status: 'failed', error: 'Check your API key in Settings.' });
    const rows = dbGetPendingEstimates();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'failed', error: 'Check your API key in Settings.' });
  });

  it('reads a ready meal whose estimate will not parse as waiting again, not lost', () => {
    dbSavePendingEstimate({ ...waiting, status: 'ready', estimate, estimatedAtISO: '2026-04-01T20:00:00.000Z' });
    mockRawDb.exec("UPDATE pending_estimates SET estimate = '{not json'");
    expect(dbGetPendingEstimates()[0]).toMatchObject({ status: 'waiting', estimate: null, estimatedAtISO: null });
  });

  it('lists them in the order the meals were eaten', () => {
    dbSavePendingEstimate({ ...waiting, id: 'dinner', atISO: '2026-04-01T23:00:00.000Z' });
    dbSavePendingEstimate({ ...waiting, id: 'lunch' });
    expect(dbGetPendingEstimates().map(p => p.id)).toEqual(['lunch', 'dinner']);
  });

  it('deletes one meal', () => {
    dbSavePendingEstimate(waiting);
    dbDeletePendingEstimate('p1');
    expect(dbGetPendingEstimates()).toEqual([]);
  });

  it('stays out of a backup, since a request belongs to the phone that lost its signal', () => {
    dbSavePendingEstimate(waiting);
    expect(Object.keys(dbExportTables())).not.toContain('pending_estimates');
  });
});

describe('pending recipe estimates (the offline recipe queue)', () => {
  const waiting = {
    recipeId: 'r1',
    estimateKey: 'Stew\n4\n1 lb beef|beef|',
    title: 'Stew',
    servings: 4,
    lines: ['1 lb beef', '2 cups stock'],
    status: 'waiting' as const,
    estimate: null,
    error: null,
    createdAt: '2026-04-01T16:31:00.000Z',
  };

  it('round-trips a waiting row, fingerprint and lines included', () => {
    dbSavePendingRecipeEstimate(waiting);
    expect(dbGetPendingRecipeEstimates()).toEqual([waiting]);
  });

  it('round-trips a ready row with its estimate', () => {
    const ready = { ...waiting, status: 'ready' as const, estimate: { amounts: { calorieKcal: 2400 }, confidence: 'medium' as const } };
    dbSavePendingRecipeEstimate(ready);
    expect(dbGetPendingRecipeEstimates()).toEqual([ready]);
  });

  it('keeps one row per recipe', () => {
    dbSavePendingRecipeEstimate(waiting);
    dbSavePendingRecipeEstimate({ ...waiting, estimateKey: 'newer' });
    const rows = dbGetPendingRecipeEstimates();
    expect(rows).toHaveLength(1);
    expect(rows[0].estimateKey).toBe('newer');
  });

  it('reads a ready row whose estimate will not parse as waiting again', () => {
    dbSavePendingRecipeEstimate({ ...waiting, status: 'ready', estimate: { amounts: { calorieKcal: 1 }, confidence: 'low' } });
    mockRawDb.exec("UPDATE pending_recipe_estimates SET estimate = '{nope'");
    expect(dbGetPendingRecipeEstimates()[0]).toMatchObject({ status: 'waiting', estimate: null });
  });

  it('drops a row with no lines, which could not be asked about', () => {
    dbSavePendingRecipeEstimate(waiting);
    mockRawDb.exec("UPDATE pending_recipe_estimates SET lines = '[]'");
    expect(dbGetPendingRecipeEstimates()).toEqual([]);
  });

  it('deletes one row, and stays out of a backup', () => {
    dbSavePendingRecipeEstimate(waiting);
    expect(Object.keys(dbExportTables())).not.toContain('pending_recipe_estimates');
    dbDeletePendingRecipeEstimate('r1');
    expect(dbGetPendingRecipeEstimates()).toEqual([]);
  });
});

describe('logSavedMealId', () => {
  it('round-trips through insert and update, and reads as none when unset', () => {
    dbInsertTask(makeTask({ id: 'meta', logSavedMealId: 'sm-1' }));
    expect(dbGetAllTasks().find(t => t.id === 'meta')!.logSavedMealId).toBe('sm-1');
    dbUpdateTask({ ...dbGetAllTasks().find(t => t.id === 'meta')!, logSavedMealId: null });
    expect(dbGetAllTasks().find(t => t.id === 'meta')!.logSavedMealId).toBeNull();
    dbInsertTask(makeTask({ id: 'plain' }));
    expect(dbGetAllTasks().find(t => t.id === 'plain')!.logSavedMealId).toBeNull();
  });
});

describe('a food log entry\'s task link', () => {
  beforeEach(() => {
    mockRawDb.exec('DELETE FROM food_logs; DELETE FROM sync_deletions;');
  });

  const entry = (overrides: Partial<FoodLogEntry>): FoodLogEntry => ({
    id: 'f1', dayKey: '2026-04-02', atISO: '2026-04-02T08:00:00.000Z', slot: 'breakfast', label: 'Metamucil',
    recipeId: null, itemId: null, productId: null, mealPlanEntryId: null, quantity: '1 serving', grams: null,
    nutrition: { basis: 'perServing', servingGrams: null, servingText: null, amounts: { fiberG: 3 }, source: 'manual', sourceId: null, portions: [], recordedAt: '2026-04-02T08:00:00.000Z' },
    healthSampleIds: [], sortOrder: 0, createdAt: '2026-04-02T08:00:00.000Z', ...overrides,
  });

  it('is stored, read back, and finds only that task\'s entries on any day', () => {
    dbInsertFoodLogEntry(entry({ id: 'a', taskId: 't-1', dayKey: '2026-03-01' }));
    dbInsertFoodLogEntry(entry({ id: 'b', taskId: 't-2' }));
    dbInsertFoodLogEntry(entry({ id: 'c' }));
    expect(dbGetFoodLogEntry('a')?.taskId).toBe('t-1');
    expect(dbGetFoodLogEntry('c')?.taskId).toBeNull();
    expect(dbGetFoodLogEntriesForTask('t-1').map(e => e.id)).toEqual(['a']);
    expect(dbGetFoodLogEntriesForTask('nobody')).toEqual([]);
  });
});

describe('streakCountsUnits', () => {
  it('round-trips through insert and update', () => {
    dbInsertTask(makeTask({ id: 'weekly', streakCountsUnits: true }));
    expect(dbGetAllTasks().find(t => t.id === 'weekly')!.streakCountsUnits).toBe(true);
    dbUpdateTask({ ...dbGetAllTasks().find(t => t.id === 'weekly')!, streakCountsUnits: false, coinsPerTap: false });
    expect(dbGetAllTasks().find(t => t.id === 'weekly')!.streakCountsUnits).toBe(false);
  });
});

describe('logMealSlotByTime', () => {
  it('round-trips through insert and update, and reads as off when unset', () => {
    dbInsertTask(makeTask({ id: 'bytime', logMealSlotByTime: true }));
    expect(dbGetAllTasks().find(t => t.id === 'bytime')!.logMealSlotByTime).toBe(true);
    dbUpdateTask({ ...dbGetAllTasks().find(t => t.id === 'bytime')!, logMealSlotByTime: false });
    expect(dbGetAllTasks().find(t => t.id === 'bytime')!.logMealSlotByTime).toBe(false);
    dbInsertTask(makeTask({ id: 'plain2' }));
    expect(dbGetAllTasks().find(t => t.id === 'plain2')!.logMealSlotByTime).toBe(false);
  });
});

describe('storage stats and compacting', () => {
  it('reports a size and counts the pages a delete leaves free', () => {
    for (let i = 0; i < 400; i++) dbInsertTask(makeTask({ id: `bulk${i}`, notes: 'x'.repeat(2000) }));
    const full = dbStorageStats();
    expect(full.databaseBytes).toBeGreaterThan(0);
    dbBulkDeleteTasks(Array.from({ length: 400 }, (_, i) => `bulk${i}`));
    const after = dbStorageStats();
    expect(after.databaseBytes).toBe(full.databaseBytes);
    expect(after.freeBytes).toBeGreaterThan(0);
  });

  it('gives the freed pages back on optimize, and keeps the rows that remain', () => {
    dbInsertTask(makeTask({ id: 'keeper' }));
    for (let i = 0; i < 400; i++) dbInsertTask(makeTask({ id: `bulk${i}`, notes: 'x'.repeat(2000) }));
    dbBulkDeleteTasks(Array.from({ length: 400 }, (_, i) => `bulk${i}`));
    const { before, after } = dbOptimizeStorage();
    expect(after).toBeLessThan(before);
    expect(dbStorageStats().freeBytes).toBe(0);
    expect(dbGetAllTasks().map(t => t.id)).toEqual(['keeper']);
  });

  it('refuses inside a transaction', () => {
    expect(() => dbTransaction(() => { dbOptimizeStorage(); })).toThrow();
  });
});

// The file stays switched on from the first compact for the rest of the run (one in-memory
// database serves every test), so the "not compacted yet" case isn't reachable from here.
describe('reclaiming freed pages at launch', () => {
  const fill = () => {
    for (let i = 0; i < 400; i++) dbInsertTask(makeTask({ id: `bulk${i}`, notes: 'x'.repeat(2000) }));
  };
  const drain = () => dbBulkDeleteTasks(Array.from({ length: 400 }, (_, i) => `bulk${i}`));

  it('hands deleted space back after a compact has switched it on', () => {
    dbOptimizeStorage();
    expect(dbStorageStats().autoReclaim).toBe(true);
    fill();
    drain();
    const before = dbStorageStats();
    expect(before.freeBytes).toBeGreaterThan(0);
    const reclaimed = dbReclaimFreePages();
    expect(reclaimed).toBeGreaterThan(0);
    expect(dbStorageStats().databaseBytes).toBe(before.databaseBytes - reclaimed);
    expect(dbStorageStats().freeBytes).toBe(0);
  });

  it('takes at most the pages it was given per run', () => {
    dbOptimizeStorage();
    fill();
    drain();
    const before = dbStorageStats();
    const reclaimed = dbReclaimFreePages(2);
    expect(reclaimed).toBeGreaterThan(0);
    expect(reclaimed).toBeLessThan(before.freeBytes);
  });
});

describe('workouts', () => {
  const exercise = {
    id: 'c1', name: 'Landmine row', kind: 'weight_reps' as const, primaryMuscles: ['upper_back' as const],
    secondaryMuscles: ['biceps' as const], equipment: 'barbell' as const, barKg: null, dumbbells: null, loadEntry: null as 'each' | 'pair' | null, bodyweightFraction: 0.5 as number | null, notes: 'V handle', otherNames: [] as string[],
    archived: false, isCustom: true, createdAt: '2026-10-01T10:00:00.000Z',
  };
  const session = {
    id: 's1', routineId: 'r1', programId: null, taskId: null, gymId: 'g1', title: 'Upper A', startedAt: '2026-10-10T22:00:00.000Z',
    endedAt: '2026-10-10T23:00:00.000Z', notes: '', effort: 7, healthWorkoutId: null, healthWritePending: false, measuredOnWatch: false, timesEdited: false,
    routineVersionId: 'v1', bodyweightKg: 82.5 as number | null,
  };
  const set = (id: string, extra: Partial<Parameters<typeof dbSaveWorkoutSet>[0]> = {}) => ({
    id, sessionId: 's1', exerciseId: 'lib:back-squat', position: 0, setIndex: 0, kind: 'working' as const,
    weightKg: 100, reps: 5, durationSeconds: null, distanceM: null, rpe: 8, completedAt: '2026-10-10T22:10:00.000Z',
    supersetKey: null, note: null, ...extra,
  });

  it('round-trips the dumbbell count and weight entry, and reads junk as nothing', () => {
    dbSaveExercise({ ...exercise, equipment: 'dumbbell', dumbbells: 1, loadEntry: 'pair' });
    expect(dbGetAllExercises()[0]).toMatchObject({ dumbbells: 1, loadEntry: 'pair' });
    mockRawDb.prepare('UPDATE exercises SET dumbbells = 7, load_entry = ?').run('both');
    expect(dbGetAllExercises()[0]).toMatchObject({ dumbbells: null, loadEntry: null });
  });

  it('round-trips the body weight stamped on a workout and an exercise\'s share of it, and reads junk as none', () => {
    dbSaveWorkoutSession(session);
    dbSaveExercise(exercise);
    expect(dbGetAllWorkoutSessions()[0].bodyweightKg).toBe(82.5);
    expect(dbGetAllExercises()[0].bodyweightFraction).toBe(0.5);
    dbSaveWorkoutSession({ ...session, bodyweightKg: null });
    dbSaveExercise({ ...exercise, bodyweightFraction: null });
    expect(dbGetAllWorkoutSessions()[0].bodyweightKg).toBeNull();
    expect(dbGetAllExercises()[0].bodyweightFraction).toBeNull();
    mockRawDb.prepare('UPDATE exercises SET bodyweight_fraction = 3').run();
    expect(dbGetAllExercises()[0].bodyweightFraction).toBeNull();
  });

  it('round-trips an exercise, keying the name of a custom one only', () => {
    dbSaveExercise(exercise);
    dbSaveExercise({ ...exercise, id: 'lib:back-squat', name: 'High-bar squat', isCustom: false });
    expect(dbGetAllExercises()).toEqual(expect.arrayContaining([exercise]));
    expect(mockRawDb.prepare('SELECT id, name_key FROM exercises ORDER BY id').all()).toEqual([
      { id: 'c1', name_key: 'landmine row' },
      { id: 'lib:back-squat', name_key: null },
    ]);
    dbDeleteExercise('c1');
    expect(dbGetAllExercises().map(e => e.id)).toEqual(['lib:back-squat']);
  });

  it('round-trips an exercise\'s other names, and reads a row written without them as none', () => {
    dbSaveExercise({ ...exercise, otherNames: ['Sled row', 'Landmine pull'] });
    expect(dbGetAllExercises().find(e => e.id === 'c1')!.otherNames).toEqual(['Sled row', 'Landmine pull']);
    mockRawDb.prepare('UPDATE exercises SET other_names = ? WHERE id = ?').run('garbled', 'c1');
    expect(dbGetAllExercises().find(e => e.id === 'c1')!.otherNames).toEqual([]);
  });

  it('refuses a second custom exercise by the same name, whatever the spacing or case', () => {
    dbSaveExercise(exercise);
    expect(() => dbSaveExercise({ ...exercise, id: 'c2', name: 'landmine  ROW' })).toThrow();
  });

  it('round-trips a routine and a program, JSON and all', () => {
    const routine = {
      id: 'r1', name: 'Upper A', notes: '', programId: 'p1', sortOrder: 0, createdAt: '2026-10-01T10:00:00.000Z', groupName: null, archived: false,
      currentVersionId: 'v1',
      items: [{ exerciseId: 'c1', supersetKey: 'a', restSeconds: 90, progression: { scheme: 'double' as const, incrementKg: 2.5 },
        targets: [{ kind: 'working' as const, repsMin: 8, repsMax: 10, weightKg: 40 }] }],
    };
    const program = {
      id: 'p1', name: 'Upper and lower', weeks: 8, rotation: ['r1', 'r2'], scheme: 'double' as const,
      trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 120 }], startedAt: null, archived: false, createdAt: '2026-10-01T10:00:00.000Z',
      currentVersionId: null,
    };
    dbSaveWorkoutRoutine(routine);
    dbSaveWorkoutProgram(program);
    expect(dbGetAllWorkoutRoutines()).toEqual([routine]);
    dbSaveWorkoutRoutine({ ...routine, groupName: 'Gym', archived: true });
    expect(dbGetAllWorkoutRoutines()).toEqual([{ ...routine, groupName: 'Gym', archived: true }]);
    dbSaveWorkoutRoutine(routine);
    expect(dbGetAllWorkoutPrograms()).toEqual([program]);
  });

  it('round-trips routine and program versions, oldest first, and reads an unknown source as an edit', () => {
    const item = { exerciseId: 'c1', supersetKey: null, restSeconds: null, progression: null, targets: [{ kind: 'working' as const, repsMin: 5, repsMax: 5 }] };
    const later = {
      id: 'v2', routineId: 'r1', createdAt: '2026-10-05T10:00:00.000Z', name: 'Upper A', notes: 'Seat 4', items: [item],
      source: 'workout' as const, label: 'Heavy',
    };
    const earlier = { ...later, id: 'v1', createdAt: '2026-10-01T10:00:00.000Z', notes: '', source: 'created' as const, label: null };
    dbSaveRoutineVersion(later);
    dbSaveRoutineVersion(earlier);
    expect(dbGetAllRoutineVersions()).toEqual([earlier, later]);
    mockRawDb.prepare('UPDATE workout_routine_versions SET source = ? WHERE id = ?').run('from-the-future', 'v1');
    expect(dbGetAllRoutineVersions()[0].source).toBe('edit');
    dbDeleteRoutineVersion('v1');
    expect(dbGetAllRoutineVersions().map(v => v.id)).toEqual(['v2']);

    const pv = {
      id: 'pv1', programId: 'p1', createdAt: '2026-10-01T10:00:00.000Z', name: 'Upper and lower', weeks: null, rotation: ['r1', 'r1'],
      scheme: null, routineVersionIds: { r1: 'v2' }, label: null,
    };
    dbSaveProgramVersion(pv);
    expect(dbGetAllProgramVersions()).toEqual([pv]);
    dbDeleteProgramVersion('pv1');
    expect(dbGetAllProgramVersions()).toEqual([]);
  });

  it('round-trips the rests set mid-workout, and reads junk as none', () => {
    dbSaveWorkoutSession({ ...session, restOverrides: { 'lib:back-squat': 120, c1: 0 } });
    expect(dbGetAllWorkoutSessions()[0].restOverrides).toEqual({ 'lib:back-squat': 120, c1: 0 });
    dbSaveWorkoutSession({ ...session, restOverrides: {} });
    expect(dbGetAllWorkoutSessions()[0]).not.toHaveProperty('restOverrides');
    mockRawDb.prepare('UPDATE workout_sessions SET rest_overrides = ?').run('{"a":-5,"b":"x","c":90.4}');
    expect(dbGetAllWorkoutSessions()[0].restOverrides).toEqual({ c: 90 });
    mockRawDb.prepare('UPDATE workout_sessions SET rest_overrides = ?').run('not json');
    expect(dbGetAllWorkoutSessions()[0]).not.toHaveProperty('restOverrides');
  });

  it('round-trips the progression chosen mid-workout, and reads junk as none', () => {
    dbSaveWorkoutSession({ ...session, progressionOverrides: { 'lib:push-up': 'double', c1: 'rpe' } });
    expect(dbGetAllWorkoutSessions()[0].progressionOverrides).toEqual({ 'lib:push-up': 'double', c1: 'rpe' });
    dbSaveWorkoutSession({ ...session, progressionOverrides: {} });
    expect(dbGetAllWorkoutSessions()[0]).not.toHaveProperty('progressionOverrides');
    mockRawDb.prepare('UPDATE workout_sessions SET progression_overrides = ?').run('{"a":"linear","b":"nonsense","c":4}');
    expect(dbGetAllWorkoutSessions()[0].progressionOverrides).toEqual({ a: 'linear' });
    mockRawDb.prepare('UPDATE workout_sessions SET progression_overrides = ?').run('not json');
    expect(dbGetAllWorkoutSessions()[0]).not.toHaveProperty('progressionOverrides');
  });

  it('round-trips the rep range given mid-workout, and reads junk as none', () => {
    dbSaveWorkoutSession({ ...session, repTargetOverrides: { 'lib:push-up': { repsMin: 8, repsMax: 12 } } });
    expect(dbGetAllWorkoutSessions()[0].repTargetOverrides).toEqual({ 'lib:push-up': { repsMin: 8, repsMax: 12 } });
    dbSaveWorkoutSession({ ...session, repTargetOverrides: {} });
    expect(dbGetAllWorkoutSessions()[0]).not.toHaveProperty('repTargetOverrides');
    mockRawDb.prepare('UPDATE workout_sessions SET rep_target_overrides = ?').run('{"a":{"repsMin":5,"repsMax":5},"b":{"repsMin":9,"repsMax":3},"c":4,"d":{"repsMin":1.5,"repsMax":2}}');
    expect(dbGetAllWorkoutSessions()[0].repTargetOverrides).toEqual({ a: { repsMin: 5, repsMax: 5 } });
    mockRawDb.prepare('UPDATE workout_sessions SET rep_target_overrides = ?').run('not json');
    expect(dbGetAllWorkoutSessions()[0]).not.toHaveProperty('repTargetOverrides');
  });

  it('round-trips sessions and sets, in the order they are done', () => {
    dbSaveWorkoutSession(session);
    dbSaveWorkoutSets([set('b', { setIndex: 1 }), set('a'), set('c', { exerciseId: 'c1', position: 1, completedAt: null })]);
    expect(dbGetAllWorkoutSessions()).toEqual([session]);
    expect(dbGetWorkoutSets('s1').map(x => x.id)).toEqual(['a', 'b', 'c']);
    expect(dbGetWorkoutSets('s1')[2].completedAt).toBeNull();
    expect(dbGetWorkoutSetsForExercise('lib:back-squat').map(x => x.id)).toEqual(['a', 'b']);
    expect(dbCountWorkoutSetsBySession()).toEqual({ s1: 3 });
    dbDeleteWorkoutSet('b');
    expect(dbCountWorkoutSetsBySession()).toEqual({ s1: 2 });
  });

  it('sums weight times reps per session and exercise, from done working sets only', () => {
    dbSaveWorkoutSession(session);
    dbSaveWorkoutSets([
      set('a', { weightKg: 50, reps: 10 }),
      set('b', { setIndex: 1, weightKg: 60, reps: 5 }),
      set('w', { setIndex: 2, kind: 'warmup', weightKg: 20, reps: 10 }),
      set('p', { setIndex: 3, completedAt: null }),
      set('n', { setIndex: 4, weightKg: null }),
      set('c', { exerciseId: 'c1', position: 1, weightKg: 10, reps: 10 }),
    ]);
    const rows = dbWorkoutLiftVolumes().sort((x, y) => x.exerciseId.localeCompare(y.exerciseId));
    expect(rows).toEqual([
      { sessionId: 's1', exerciseId: 'c1', kilograms: 100 },
      { sessionId: 's1', exerciseId: 'lib:back-squat', kilograms: 800 },
    ]);
  });

  it('sums reps per session, exercise and weight, from done working sets only, for the bodyweight volume', () => {
    dbSaveWorkoutSession(session);
    dbSaveWorkoutSets([
      set('a', { exerciseId: 'lib:pull-up', weightKg: null, reps: 8 }),
      set('b', { exerciseId: 'lib:pull-up', setIndex: 1, weightKg: null, reps: 7 }),
      set('c', { exerciseId: 'lib:assisted-pull-up', position: 1, weightKg: 30, reps: 5 }),
      set('d', { exerciseId: 'lib:assisted-pull-up', position: 1, setIndex: 1, weightKg: 20, reps: 5 }),
      set('w', { exerciseId: 'lib:pull-up', setIndex: 2, kind: 'warmup', weightKg: null, reps: 3 }),
      set('p', { exerciseId: 'lib:pull-up', setIndex: 3, completedAt: null, weightKg: null, reps: 9 }),
      set('n', { exerciseId: 'lib:plank', position: 2, weightKg: null, reps: null }),
    ]);
    const rows = dbWorkoutBodyweightSets().sort((x, y) => x.exerciseId.localeCompare(y.exerciseId) || (x.weightKg ?? 0) - (y.weightKg ?? 0));
    expect(rows).toEqual([
      { sessionId: 's1', exerciseId: 'lib:assisted-pull-up', weightKg: 20, reps: 5 },
      { sessionId: 's1', exerciseId: 'lib:assisted-pull-up', weightKg: 30, reps: 5 },
      { sessionId: 's1', exerciseId: 'lib:pull-up', weightKg: null, reps: 15 },
    ]);
  });

  it('deletes a session\'s sets with it, and nobody else\'s', () => {
    dbSaveWorkoutSession(session);
    dbSaveWorkoutSession({ ...session, id: 's2' });
    dbSaveWorkoutSet(set('a'));
    dbSaveWorkoutSet(set('b', { sessionId: 's2' }));
    dbDeleteWorkoutSession('s1');
    expect(dbGetAllWorkoutSessions().map(x => x.id)).toEqual(['s2']);
    expect(mockRawDb.prepare('SELECT id FROM workout_sets').all()).toEqual([{ id: 'b' }]);
  });

  it('takes a session\'s sets with it when the delete arrives from a peer', () => {
    // The peer tombstoned only the sets it had; 'a' was logged here before the
    // session's delete arrived, and would otherwise be left with no session.
    dbSaveWorkoutSession(session);
    dbSaveWorkoutSession({ ...session, id: 's2' });
    dbSaveWorkoutSet(set('a'));
    dbSaveWorkoutSet(set('b', { sessionId: 's2' }));
    mockRawDb.prepare("UPDATE workout_sessions SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 's1'").run();

    const report = dbApplySyncChanges({
      format: SYNC_FORMAT, deviceId: 'peer', since: null, until: '2030-01-01T00:00:00.000Z', tables: {},
      deletions: [{ table: 'workout_sessions', rowKey: 's1', deletedAt: '2026-06-01T00:00:00.000Z' }],
    });

    expect(report.deleted).toBe(1);
    expect(dbGetAllWorkoutSessions().map(x => x.id)).toEqual(['s2']);
    expect(mockRawDb.prepare('SELECT id FROM workout_sets').all()).toEqual([{ id: 'b' }]);
    // Measured by nothing but the phone: nothing for the watch.
    expect(report.removedWatchWorkouts).toEqual([]);
  });

  it('hands back the sessions it deleted that the Apple Watch measured, read before the rows went', () => {
    // One whose watch workout arrived, one the watch was still measuring, one
    // the phone wrote itself, and one whose delete is refused for a later edit.
    dbSaveWorkoutSession({ ...session, id: 'w1', healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
    dbSaveWorkoutSession({ ...session, id: 'w2', healthWorkoutId: null, measuredOnWatch: true });
    dbSaveWorkoutSession({ ...session, id: 'p1', healthWorkoutId: 'HK-PHONE', measuredOnWatch: false, timesEdited: false });
    dbSaveWorkoutSession({ ...session, id: 'w3', healthWorkoutId: 'HK-KEPT', measuredOnWatch: true });
    mockRawDb.prepare("UPDATE workout_sessions SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id IN ('w1', 'w2', 'p1')").run();
    mockRawDb.prepare("UPDATE workout_sessions SET updated_at = '2026-09-01T00:00:00.000Z' WHERE id = 'w3'").run();

    const report = dbApplySyncChanges({
      format: SYNC_FORMAT, deviceId: 'peer', since: null, until: '2030-01-01T00:00:00.000Z', tables: {},
      deletions: ['w1', 'w2', 'p1', 'w3'].map(rowKey => ({ table: 'workout_sessions', rowKey, deletedAt: '2026-06-01T00:00:00.000Z' })),
    });

    expect(report.deleted).toBe(3);
    expect(report.deletionsRefused).toBe(1);
    expect(report.removedWatchWorkouts).toEqual([
      { sessionId: 'w1', healthWorkoutId: 'HK-WATCH' },
      { sessionId: 'w2', healthWorkoutId: null },
    ]);
  });

  it('goes into a backup, every table of it', () => {
    dbSaveExercise(exercise);
    dbSaveWorkoutSession(session);
    dbSaveWorkoutSet(set('a'));
    const tables = dbExportTables();
    for (const t of [
      'exercises', 'workout_routines', 'workout_programs', 'workout_routine_versions', 'workout_program_versions',
      'workout_sessions', 'workout_sets',
    ]) {
      expect(Object.keys(tables)).toContain(t);
    }
    expect(tables.workout_sets).toHaveLength(1);
  });

  // Two phones that each created the same custom exercise before they synced.
  it('folds two custom exercises with one name into one, and the sets follow', () => {
    dbReplaceAllData({
      exercises: [
        { ...rowOf(exercise), id: 'a1', name: 'Landmine row', name_key: 'landmine row' },
        { ...rowOf(exercise), id: 'b2', name: 'landmine row', name_key: 'landmine row', created_at: '2026-09-01T10:00:00.000Z' },
      ],
      workout_sessions: [{ id: 's1', title: 'Upper', started_at: '2026-10-10T22:00:00.000Z' }],
      workout_sets: [{ id: 'x', session_id: 's1', exercise_id: 'b2' }],
      gym_exercises: [
        { id: 'g1|a1', gym_id: 'g1', exercise_id: 'a1', notes: '', bar_kg: 15 },
        { id: 'g1|b2', gym_id: 'g1', exercise_id: 'b2', notes: 'Left rack' },
        { id: 'g2|b2', gym_id: 'g2', exercise_id: 'b2', notes: 'No clips' },
      ],
    });
    expect(dbGetAllGymExercises().map(g => [g.id, g.exerciseId, g.notes, g.barKg]).sort()).toEqual([
      ['g1|a1', 'a1', 'Left rack', 15], ['g2|a1', 'a1', 'No clips', null],
    ]);
    expect(dbGetAllExercises().map(e => [e.id, e.createdAt])).toEqual([['a1', '2026-09-01T10:00:00.000Z']]);
    expect(dbGetWorkoutSets('s1').map(x => x.exerciseId)).toEqual(['a1']);
  });

  it('never folds an override of a built-in, which has no name key', () => {
    dbSaveExercise({ ...exercise, id: 'lib:barbell-row', name: 'Landmine row', isCustom: false });
    dbSaveExercise(exercise);
    expect(dbGetAllExercises()).toHaveLength(2);
  });
});

function rowOf(e: { id: string; name: string; kind: string; primaryMuscles: string[]; secondaryMuscles: string[]; equipment: string; barKg: number | null; notes: string; archived: boolean; isCustom: boolean; createdAt: string }) {
  return {
    id: e.id, name: e.name, kind: e.kind, primary_muscles: JSON.stringify(e.primaryMuscles),
    secondary_muscles: JSON.stringify(e.secondaryMuscles), equipment: e.equipment, bar_kg: e.barKg, notes: e.notes,
    archived: e.archived ? 1 : 0, is_custom: e.isCustom ? 1 : 0, created_at: e.createdAt,
  };
}

describe('experiment photos', () => {
  it('round-trips angles and photos, and reads an experiment with neither as it always did', () => {
    initDatabase();
    const base = {
      label: 'Minoxidil', startDate: '2026-11-10T12:00:00.000Z', endDate: '2026-11-19T12:00:00.000Z', days: null,
      startedAt: null, symptoms: [], note: null, createdAt: '2026-11-01T00:00:00.000Z',
    };
    const photos = [{ name: 'a.jpg', angle: 'Hairline', takenAt: '2026-11-11T09:00:00.000Z', dayKey: '2026-11-11' }];
    dbInsertExperiment({ id: 'photo-exp', ...base, photoAngles: ['Hairline'], photos });
    dbInsertExperiment({ id: 'plain-exp', ...base });
    const read = (id: string) => dbGetAllExperiments().find(e => e.id === id)!;
    expect(read('photo-exp').photoAngles).toEqual(['Hairline']);
    expect(read('photo-exp').photos).toEqual(photos);
    expect('photoAngles' in read('plain-exp')).toBe(false);
    expect('photos' in read('plain-exp')).toBe(false);

    dbUpdateExperiment({ ...read('photo-exp'), photos: undefined });
    expect('photos' in read('photo-exp')).toBe(false);
    expect(read('photo-exp').photoAngles).toEqual(['Hairline']);
  });
});
