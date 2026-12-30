import * as SQLite from 'expo-sqlite';
// One name per line, deliberately, and not to be re-joined. See the note
// on the settings load in useSettingsStore.ts: a list every new type is added to, so one line is a guaranteed conflict.
import type {
  AnswerGate,
  HealthTargetMetric,
  Cookbook,
  DeliverableKind,
  FoodKind,
  FoodLogEntry,
  GeneratedKind,
  LoggedSymptom,
  MedicationLog,
  CheckIn,
  CoinEntry,
  Reward,
  RewardUnlock,
  UnlockIgnoreList,
  UnlockPendingChange,
  Milestone,
  Experiment,
  Cookware,
  CopyFlag,
  TaskAttachment,
  Fast,
  Exercise,
  Gym,
  GymExerciseSetting,
  WorkoutRoutine,
  WorkoutRoutineVersion,
  WorkoutProgramVersion,
  WorkoutProgram,
  ProgressionScheme,
  WorkoutSession,
  WorkoutSet,
  ComplexPart,
  JournalEntry,
  EventPeopleLink,
  CalendarRequest,
  CalendarRequestChanges,
  CalendarRequestPayload,
  CalendarRequestStatus,
  MoodLevel,
  MoodLog,
  NutrientKey,
  Person,
  PersonDate,
  PersonGroup,
  PersonNote,
  PersonNoteKind,
  Task,
  Category,
  SectionColor,
  GroceryGroupBy,
  GroceryItem,
  GroceryList,
  GroceryListEntry,
  GtinLookup,
  ItemProduct,
  ItemShopLink,
  ItemSubLink,
  Leftover,
  MealPlanEntry,
  WeekPoolEntry,
  MealSkip,
  LogMealSlot,
  MealSlot,
  Recipe,
  RecipeMealType,
  RecipeSourceType,
  RecipeVote,
  ReceiptStyle,
  SavedMeal,
  SavedMealItem,
  Shop,
  StoreAlias,
  TaskGroup,
  FocusSession,
  Alarm,
  FocusSessionRecord,
  FocusStep,
  FocusStepRecord,
  Project,
  ProjectLink,
  ProjectCategory,
  TaskTemplate,
  TemplateCategory,
  TemplateContainer,
  TemplateItem,
  TemplateItemGroup,
  TemplateQuestion,
  TemplateSchedule,
  TimeOfDay,
  WeatherCondition,
  UnattendedAction,
  UnattendedRevert,
  UnattendedSubject,
  UnattendedEntry,
} from '../types';
import { HEALTH_TARGET_METRICS } from '../utils/healthTarget';
import { DEFAULT_NUDGE_CADENCE_DAYS, LOG_MEAL_SLOTS, MEAL_SLOTS, NUTRIENT_KEYS, PERSON_NOTE_KINDS, RECIPE_MEAL_TYPES, RECIPE_SOURCE_TYPES, isReceiptStyle } from '../types';
import { generateId } from '../utils/id';
import { isSectionColor } from '../utils/sectionColor';
import { isBeatIconName, type BeatIconName } from '../utils/beatIcon';
import { derivedId, spawnSeed } from '../utils/syncIds';
import { countMatches, latestLiveTap, quotaTally, tallyMatches, type QuotaChange, type QuotaTally } from '../utils/quotaLedger';
import { tallyValue, type TallyChange } from '../utils/tallyLedger';
import type { MedicationRefill } from '../utils/medicationSettings';
import { cleanRack } from '../utils/dumbbellRack';
import { isCookwareType } from '../utils/cookware';
import type { PendingEstimate } from '../utils/estimateQueue';
import type { PendingRecipeEstimate } from '../utils/recipeEstimateQueue';
import { parseTaskFieldDefaults, serializeTaskFieldDefaults } from '../utils/taskFieldDefaults';
import { appendPriceObservation, parsePriceHistory } from '../utils/priceHistory';
import { nextPurchaseIntervalDays } from '../utils/purchaseInterval';
import { parseFoodNutrition, serializeFoodNutrition } from '../utils/foodNutrition';
import { parseRecipeSources, serializeRecipeSources } from '../utils/recipeSourcesCodec';
import { parseUnavailableProductIds, productKeyFor } from '../utils/groceryProduct';
import { parseChainItems } from '../utils/chain';
import { parseExperimentPhotos, serializeExperimentPhotos } from '../utils/experimentPhotos';
import { parseMedicationExtras } from '../utils/medicationLog';
import { parseRotationItems, parseRotationLastDone, parseRotationLog, parseRotationPlan } from '../utils/rotation';
import { parseFollowUpTaskDraft } from '../utils/followUpTask';
import { cookbookKey, parseRecipeIngredients, parsePrepTasks, parseSteps } from '../utils/recipeUtils';
import { parseRecipeTags } from '../utils/recipeTags';
import { parseItemPicks } from '../utils/itemEither';
import { parseRecipeChoices, parseRecipeComponents, parseRecipeOverrides } from '../utils/recipeComponents';
import { parseRecipeBlanks } from '../utils/recipeBlanks';
import { parseFoodKinds, serializeFoodKinds } from '../utils/foodKinds';
import { parseEmptySections } from '../utils/recipeSections';
import { normalizeScale } from '../utils/recipeScale';
import { normalizeTemplateItem, normalizeTemplateQuestion } from '../utils/templateUtils';
import { isDeviceLocalSetting, projectRow, type BackupRow } from '../utils/backup';
import type { HeldRow } from '../utils/serverLogs';
import { foldRows, foldWinner, NATURAL_KEYS, REFERENCES, SETTING_REFERENCES } from '../utils/naturalKeyFold';
import { readBodyweightFraction } from '../utils/bodyweightLoad';
import {
  NO_SCHEME, exerciseNameKey, readEquipment, readEquipmentList, readExerciseKind, readIdList, readMuscles, readOtherNames, readRoutineItems, readProgramScheme,
  readSetKind, readTrainingMaxes, readIdMap, readRoutineVersionSource,
} from '../utils/workoutData';
import { readParts } from '../utils/workoutComplex';
import {
  CURSOR_KEY_PREFIX,
  rowKeyExpr,
  SYNC_DELETIONS_TABLE,
  SYNC_ALIASES_TABLE,
  SYNC_RECEIVED_TABLE,
  SYNC_TRACKED_TABLES,
  TOMBSTONE_RETENTION_DAYS,
  KEY_SEPARATOR,
  NOW_EXPR,
  isSyncedSettingKey,
  serverSharingKey,
  SYNCED_SETTING_KEYS,
  isDeviceLocalColumn,
  withoutDeviceLocalColumns,
  backfillStatements,
  installStatements,
  installSignature,
  SYNC_INSTALL_SIGNATURE_KEY,
  SYNC_TRIGGERS_PER_TABLE,
  SYNC_TALLIES,
  updatedAtMigrations,
  type SyncTable,
} from './syncTracking';
import { parseMission } from '../utils/missions';
import { parseAlarmSound, parseSoundPool } from '../utils/alarmSounds';
import { parseAlarmMessage, parseAlarmOverride, parseAlarmSkip } from '../utils/alarmOverride';
import {
  emptyApplyReport,
  remoteDeletionWins,
  remoteRowWins,
  type ApplyReport,
  type SyncChangeSet,
  type SyncDeletion,
  type SyncPayload,
} from '../utils/syncMerge';

export type { SyncChangeSet, SyncDeletion } from '../utils/syncMerge';

// A task row's JSON columns are empty on nearly every row ('[]', '{}' or
// null), and reading the tasks at launch parsed each of them for every row of
// history. An empty one is answered without the parser. Always a fresh value,
// as JSON.parse gives, since callers keep what they are handed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function jsonArray(raw: unknown): any {
  return raw == null || raw === '[]' ? [] : JSON.parse(raw as string);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function jsonObject(raw: unknown): any {
  return raw == null || raw === '{}' ? {} : JSON.parse(raw as string);
}

function parseWeatherWait(raw: unknown): WeatherCondition | null {
  return raw === 'sunny' || raw === 'rainy' || raw === 'snowy' || raw === 'cold' || raw === 'hot' ? raw : null;
}

/** A JSON array of ids from a TEXT column; anything unreadable is the empty list. */
function parseIdList(raw: unknown): string[] {
  if (typeof raw !== 'string' || raw === '[]') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function parseTimeSegments(raw: unknown): TimeOfDay[] {
  if (!raw) return [];
  const s = raw as string;
  if (s.startsWith('[')) {
    try { return JSON.parse(s) as TimeOfDay[]; } catch { return []; }
  }
  return [s as TimeOfDay];
}

// Deliberately more forgiving than series_defaults' bare JSON.parse one row
// below: a suggestion nobody has approved yet is recoverable (the reminder is
// gone, but the title still says what the user asked for), whereas a throw in
// here takes the whole task row — and every row after it — down with it. Drop
// the chip, keep the task.
function parsePendingImport(raw: unknown): Partial<Task> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw as string) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Partial<Task>;
  } catch {
    return null;
  }
}

const REAL_DB_NAME = 'todo.db';
const DEMO_DB_NAME = 'demo.db';

const realDb = SQLite.openDatabaseSync(REAL_DB_NAME);

// Every db* function below reads this binding at call time rather than
// capturing a handle, which is what lets demo mode swap the whole data
// source out from under the stores (see useDemoStore): point `db` at a
// throwaway file, re-run initDatabase() + each store's initialize(), and
// the entire app is reading demo data with no other code involved. The real
// handle is never closed, so switching back is just a reassignment.
let db = realDb;

// How many transactions are open on `db` right now. expo-sqlite's
// withTransactionSync is a bare BEGIN/COMMIT, so a second one opened inside
// the first throws ("cannot start a transaction within a transaction"), and
// its ROLLBACK then undoes the outer one's writes while the store's state
// keeps them. Store actions call each other freely (addFromPlan → setAisle →
// setAisleMany), so "never nest" was a rule nobody could see from the call
// site. An inner call joins the transaction already open instead: it commits
// or rolls back with the outer one, which is what a caller wrapping several
// writes in one transaction asked for in the first place.
let transactionDepth = 0;

function withTransaction(fn: () => void): void {
  if (transactionDepth > 0) {
    fn();
    return;
  }
  transactionDepth++;
  try {
    db.withTransactionSync(fn);
  } finally {
    transactionDepth--;
  }
}

// Opens a blank demo database, deleting any file left behind by a previous
// session that was killed mid-demo (the active-demo flag lives in memory
// only, so a crash always lands back on real data — at worst with a stale
// file that this call clears). Caller is responsible for running
// initDatabase() afterwards to create the tables.
export function switchToDemoDatabase(): void {
  if (db !== realDb) return;
  try {
    SQLite.deleteDatabaseSync(DEMO_DB_NAME);
  } catch {
    // No such file — the normal case.
  }

  const demo = SQLite.openDatabaseSync(DEMO_DB_NAME);
  // Wipe whatever the file still holds, rather than trusting the delete
  // above to have emptied it: deleteDatabaseSync removes only the main file
  // and leaves any -wal/-shm sidecar behind, and it throws outright if the
  // database is still open — both of which fail silently here and would
  // otherwise show up as one demo's leftovers appearing in the next. Written
  // against `demo` and not `db` so it can't reach real data even by mistake.
  const tables = demo.getAllSync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  );
  for (const { name } of tables) {
    demo.execSync(`DROP TABLE IF EXISTS "${name}"`);
  }
  db = demo;
}

// Points every db* function back at the user's real data and destroys the
// demo file, so nothing written during a demo survives it.
export function switchToRealDatabase(): void {
  if (db === realDb) return;
  const demo = db;
  db = realDb;
  try {
    demo.closeSync();
  } catch {
    // Already closed — nothing to do, the swap above is what matters.
  }
  try {
    SQLite.deleteDatabaseSync(DEMO_DB_NAME);
  } catch {
    // Best effort: a file we failed to delete is inert (it's only ever read
    // while demo mode is on, and entering demo mode deletes it first).
  }
}

export function isUsingDemoDatabase(): boolean {
  return db !== realDb;
}

export function initDatabase(): void {
  runInitDatabase();
  initializedHandles.add(db);
}

// Handles whose schema and migrations have already run in this process, for
// `ensureDatabaseReady`. A sync that applied rows reloads every store, and the
// first thing each reload did was initDatabase(): ~400 statements to learn
// nothing, since the schema cannot have changed under an open connection and
// every data migration in it is behind a done flag. A demo database is a new
// handle each time it is entered, so it still gets the full pass.
const initializedHandles = new WeakSet<object>();

/**
 * `initDatabase()` unless this handle has already been through it. What a
 * store's `initialize()` calls, so a reload after a sync is only the store
 * loads. Anything that deliberately re-runs the migrations (resetting a done
 * flag, a test) calls `initDatabase()` itself.
 */
export function ensureDatabaseReady(): void {
  if (!initializedHandles.has(db)) initDatabase();
}

function runInitDatabase(): void {
  // synchronous = NORMAL is the setting WAL is designed around: a commit is
  // still atomic and the file can't be corrupted, and an app being killed
  // loses nothing, but the commit no longer waits on a disk sync. The default,
  // FULL, synced on every write, and nearly every tap writes (a completion, a
  // tab switch remembering where it was). What it gives up is the last moments
  // of writes if the phone itself loses power or the OS crashes. Set per
  // connection, so it is here, where both the real and the demo database are
  // set up.
  db.execSync(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      seen_at TEXT,
      due_date TEXT,
      defer_until TEXT,
      time_of_day TEXT,
      window_start TEXT,
      window_end TEXT,
      recurrence_type TEXT NOT NULL DEFAULT 'none',
      recurrence_interval INTEGER NOT NULL DEFAULT 1,
      recurrence_days TEXT NOT NULL DEFAULT '[]',
      recurrence_end_date TEXT,
      recurrence_count INTEGER,
      recurrence_from_completion INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '[]',
      sort_order REAL NOT NULL DEFAULT 0,
      focused INTEGER NOT NULL DEFAULT 0,
      priority INTEGER NOT NULL DEFAULT 0,
      effort INTEGER NOT NULL DEFAULT 0,
      estimated_minutes INTEGER,
      streak_count INTEGER NOT NULL DEFAULT 0,
      streak_date TEXT,
      parent_id TEXT,
      reminder_time TEXT,
      reminder_kind TEXT,
      cycle_enabled INTEGER NOT NULL DEFAULT 0,
      cycle_index INTEGER NOT NULL DEFAULT 0,
      cycle_items TEXT NOT NULL DEFAULT '[]',
      timer_started_at TEXT,
      actual_minutes INTEGER,
      previous_occurrence_id TEXT,
      group_id TEXT
    );

    CREATE TABLE IF NOT EXISTS task_groups (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      priority INTEGER NOT NULL DEFAULT 0,
      category TEXT,
      sort_order REAL NOT NULL DEFAULT 0,
      collapsed INTEGER NOT NULL DEFAULT 1,
      completed_at TEXT
    );

    -- At most one row ever: starting a focus session replaces whatever was
    -- here, ending one deletes it. A table rather than a settings key because
    -- the plan is structured data the app reads on every tick, not a
    -- preference (see FocusSession in types).
    -- Alarms of their own (see Alarm in types and utils/alarms.ts). Device-only:
    -- neither synced nor backed up, because an alarm belongs to the phone it
    -- rings on. repeat_days and mission are JSON; fire_at is set only on a
    -- one-off alarm.
    CREATE TABLE IF NOT EXISTS alarms (
      id TEXT PRIMARY KEY NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      hour INTEGER NOT NULL,
      minute INTEGER NOT NULL,
      repeat_days TEXT NOT NULL DEFAULT '[]',
      fire_at TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      mission TEXT,
      quick INTEGER NOT NULL DEFAULT 0,
      armed_at TEXT NOT NULL,
      mission_done_at TEXT,
      mission_gave_up INTEGER NOT NULL DEFAULT 0,
      sound TEXT,
      -- Unread: the Apple Music wake-up song it held was removed. Left so an
      -- existing table and a new one have the same columns.
      wake_song TEXT,
      override TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS focus_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      started_at TEXT NOT NULL,
      steps TEXT NOT NULL DEFAULT '[]',
      step_index INTEGER NOT NULL DEFAULT 0,
      step_started_at TEXT,
      step_elapsed_seconds REAL NOT NULL DEFAULT 0,
      completed_task_ids TEXT NOT NULL DEFAULT '[]',
      step_log TEXT NOT NULL DEFAULT '[]'
    );

    -- One row per session that finished, written once and never updated —
    -- the opposite invariant to focus_sessions above, which is why it's a
    -- second table rather than a status column on the first. The live row is
    -- a cursor into a plan still being pruned and re-timed; these are closed
    -- accounts, and every reader of the past would otherwise have to reason
    -- about a plan's unrun tail. See FocusSessionRecord in types.
    CREATE TABLE IF NOT EXISTS focus_session_log (
      id TEXT PRIMARY KEY NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL,
      worked_seconds REAL NOT NULL DEFAULT 0,
      rested_seconds REAL NOT NULL DEFAULT 0,
      planned_work_minutes REAL NOT NULL DEFAULT 0,
      steps TEXT NOT NULL DEFAULT '[]',
      completed_task_ids TEXT NOT NULL DEFAULT '[]'
    );

    -- What an unattended pass did, one row per effect, written once and never
    -- updated -- the same invariant as focus_session_log above.
    --
    -- Only effects: a row exists where a task actually appeared or went, never
    -- where a pass merely ran. The catch-up list is 27 idempotent steps and
    -- runs at every launch, every background refresh and every foreground
    -- return, so recording passes would fill this with repeats and call it
    -- history. See UnattendedEntry in types, and ledgerCutoff in
    -- utils/retention.ts for the bound -- this is the one table in the app that
    -- may never be kept forever, because nothing but a ceiling bounds it.
    CREATE TABLE IF NOT EXISTS unattended_log (
      id TEXT PRIMARY KEY NOT NULL,
      at TEXT NOT NULL,
      action TEXT NOT NULL,
      kind TEXT,
      title TEXT NOT NULL DEFAULT '',
      task_id TEXT,
      row_count INTEGER NOT NULL DEFAULT 1
    );

    -- Failures worth reading later (see utils/errorLog.ts): an unrecognized AI
    -- or import error, with the name, a trimmed message and a short stack, never
    -- a request body. Synced so the MCP server can read it, which is the only
    -- way a phone's console output reaches anyone not holding the phone.
    -- Capped by errorLogCutoff / ERROR_LOG_MAX_ROWS, not kept forever.
    CREATE TABLE IF NOT EXISTS error_log (
      id TEXT PRIMARY KEY NOT NULL,
      at TEXT NOT NULL,
      source TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      stack TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      target_start_date TEXT,
      target_end_date TEXT,
      sort_order REAL NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE,
      schedule_days TEXT,
      schedule_start TEXT,
      schedule_end TEXT,
      sort_order REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS project_categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE,
      sort_order REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS people (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      nickname TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      sort_order REAL NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      created_at TEXT NOT NULL,
      birthday_month INTEGER,
      birthday_day INTEGER,
      birth_year INTEGER,
      birthday_task_opt_out INTEGER NOT NULL DEFAULT 0,
      phone_number TEXT,
      email TEXT,
      link_url TEXT,
      cadence_days INTEGER NOT NULL DEFAULT 0,
      nudge_opt_in INTEGER NOT NULL DEFAULT 0,
      reach_out_declined_at TEXT,
      ask_about TEXT NOT NULL DEFAULT ''
    );

    -- A couple or household, hand-named and hand-ordered — see PersonGroup in
    -- types/index.ts. No archived flag: a group with no members left in it is
    -- simply an empty label, same as a stack with no live children.
    CREATE TABLE IF NOT EXISTS person_groups (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS person_notes (
      id TEXT PRIMARY KEY NOT NULL,
      person_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'note',
      text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      relevant_on TEXT,
      archived_at TEXT,
      sort_order REAL NOT NULL DEFAULT 0
    );

    -- How you were doing at one moment — see MoodLog in types/index.ts and
    -- src/utils/moodLog.ts. Several rows a day is the normal case, which is why
    -- day_key is an ordinary indexed column rather than the primary key: the
    -- day is a thing entries are grouped *by* on read, not a slot they occupy.
    CREATE TABLE IF NOT EXISTS mood_logs (
      id TEXT PRIMARY KEY NOT NULL,
      logged_at TEXT NOT NULL,
      day_key TEXT NOT NULL,
      -- Nullable: an entry that only records a symptom has no mood to state,
      -- and a default would put an invented number into every average.
      mood INTEGER,
      symptoms TEXT NOT NULL DEFAULT '[]',
      note TEXT
    );

    -- Something written down: a journal entry or a dream — see JournalEntry in
    -- types/index.ts and docs/arch/journal.md. One table for both kinds since
    -- they are one shape; day_key is indexed below for the same reason
    -- mood_logs' is.
    CREATE TABLE IF NOT EXISTS journal_entries (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      logged_at TEXT NOT NULL,
      day_key TEXT NOT NULL,
      text TEXT NOT NULL
    );

    -- A dated marker for something that changed — see Milestone in
    -- types/index.ts and docs/arch/mood-log.md. No index on date: these are
    -- rare, hand-entered rows, not a table anything scans by day the way
    -- mood_logs is.
    CREATE TABLE IF NOT EXISTS milestones (
      id TEXT PRIMARY KEY NOT NULL,
      label TEXT NOT NULL,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- A change tried for a set stretch of days — see Experiment in
    -- types/wellbeing.ts and docs/arch/mood-log.md. Rare, hand-entered rows
    -- like milestones, so no index. symptoms is a JSON array of names.
    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY NOT NULL,
      label TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      symptoms TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      created_at TEXT NOT NULL
    );

    -- A line of on-screen copy marked as needing a manual pass — see CopyFlag
    -- in types/index.ts. Temporary dev tooling: drop this table with the rest
    -- of the feature before the app opens to real users.
    CREATE TABLE IF NOT EXISTS copy_flags (
      id TEXT PRIMARY KEY NOT NULL,
      text TEXT NOT NULL,
      screen TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      resolution TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );


    -- Fasts, started and ended by hand (src/utils/fasting.ts). At most one
    -- row has a null ended_at. See Fast.
    CREATE TABLE IF NOT EXISTS fasts (
      id TEXT PRIMARY KEY NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      goal_hours REAL NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Workouts (docs/arch/workouts.md). The built-in exercise library is code
    -- (utils/exerciseLibrary.ts); exercises holds custom exercises and the
    -- person's changes to a built-in one, which reuse its id. name_key is set
    -- on custom rows only and is unique (a partial index in the migrations),
    -- so two devices that each create "Cable fly" fold into one row
    -- (NATURAL_KEYS); an override row leaves it null. Muscles are JSON arrays.
    CREATE TABLE IF NOT EXISTS exercises (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT,
      kind TEXT NOT NULL,
      primary_muscles TEXT NOT NULL DEFAULT '[]',
      secondary_muscles TEXT NOT NULL DEFAULT '[]',
      equipment TEXT NOT NULL,
      bar_kg REAL,
      dumbbells INTEGER,
      load_entry TEXT,
      notes TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0,
      is_custom INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    -- A routine's items are one JSON blob read and written whole, the
    -- saved_meals call: a routine is edited as a unit. See WorkoutRoutine.
    CREATE TABLE IF NOT EXISTS workout_routines (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      program_id TEXT,
      sort_order REAL NOT NULL DEFAULT 0,
      items TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    -- A routine's history: one row per version, the plan as it stood
    -- (docs/arch/workouts.md, "Routine and program history"). items is JSON,
    -- as on workout_routines. Numbered by created_at, never by a column.
    CREATE TABLE IF NOT EXISTS workout_routine_versions (
      id TEXT PRIMARY KEY NOT NULL,
      routine_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      items TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'edit',
      label TEXT
    );

    -- A program's history: its structure as it stood, with the routine
    -- versions current then (routine_versions, a JSON map routine id ->
    -- version id). Training maxes are not versioned.
    CREATE TABLE IF NOT EXISTS workout_program_versions (
      id TEXT PRIMARY KEY NOT NULL,
      program_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      name TEXT NOT NULL,
      weeks INTEGER,
      rotation TEXT NOT NULL DEFAULT '[]',
      scheme TEXT NOT NULL,
      routine_versions TEXT NOT NULL DEFAULT '{}',
      label TEXT
    );

    -- Places the person trains (docs/arch/workouts.md, "Gyms"). equipment is a
    -- JSON array of ExerciseEquipment. A pin is a pair of coordinates or neither.
    CREATE TABLE IF NOT EXISTS gyms (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      equipment TEXT NOT NULL DEFAULT '[]',
      place_text TEXT NOT NULL DEFAULT '',
      latitude REAL,
      longitude REAL,
      radius_m REAL NOT NULL DEFAULT 150,
      sort_order REAL NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- One row per (gym, exercise) that differs at that gym. The id is
    -- gym_id + '|' + exercise_id (gymExerciseId), so it is the natural key.
    CREATE TABLE IF NOT EXISTS gym_exercises (
      id TEXT PRIMARY KEY NOT NULL,
      gym_id TEXT NOT NULL,
      exercise_id TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      bar_kg REAL,
      increment_kg REAL
    );

    -- Routines in rotation. rotation (routine ids) and training_maxes are JSON.
    -- The current week and next routine are derived from sessions, never kept.
    CREATE TABLE IF NOT EXISTS workout_programs (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      weeks INTEGER,
      rotation TEXT NOT NULL DEFAULT '[]',
      scheme TEXT NOT NULL,
      training_maxes TEXT NOT NULL DEFAULT '[]',
      started_at TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- The health record: these two are in HEALTH_SYNC_TABLES. ended_at is null
    -- while a session is live. Sets are rows of their own because they are
    -- appended one at a time and sync by id; deleting a session deletes its
    -- sets explicitly (nothing here declares a foreign key).
    CREATE TABLE IF NOT EXISTS workout_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      routine_id TEXT,
      program_id TEXT,
      task_id TEXT,
      title TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      effort INTEGER,
      health_workout_id TEXT,
      health_write_pending INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS workout_sets (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL,
      exercise_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      set_index INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL DEFAULT 'working',
      weight_kg REAL,
      reps INTEGER,
      duration_seconds INTEGER,
      distance_m REAL,
      rpe REAL,
      completed_at TEXT,
      superset_key TEXT,
      note TEXT
    );

    -- Who a calendar event occurrence is with — see EventPeopleLink in
    -- types/index.ts and docs/arch/people.md. event_key is deliberately not
    -- UNIQUE: two phones can link the same occurrence before they sync, and
    -- the reader collapses those (eventPeople.ts) rather than a constraint
    -- failing the sync apply.
    CREATE TABLE IF NOT EXISTS event_people_links (
      id TEXT PRIMARY KEY NOT NULL,
      event_key TEXT NOT NULL,
      event_start TEXT NOT NULL,
      event_end TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      person_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_event_people_links_event_key ON event_people_links(event_key);

    -- An event an agent asked for, waiting on the device that writes them — see
    -- CalendarRequest in types/index.ts and src/utils/calendarRequestDrain.ts.
    CREATE TABLE IF NOT EXISTS calendar_requests (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      all_day INTEGER NOT NULL DEFAULT 0,
      location TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      failure_reason TEXT,
      event_external_id TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL
    );

    -- One dose taken, at one moment — see MedicationLog in types/index.ts and
    -- src/utils/medicationLog.ts. Same shape call mood_logs makes and for the
    -- same reason: several doses a day is the normal case, so day_key is an
    -- indexed column rather than the key.
    --
    -- amount and unit are nullable together: a dose recorded without a number
    -- is an ordinary thing ("took one"), and a zero would be a claim nobody
    -- made. task_id is provenance and deliberately carries no foreign key —
    -- a dose outlives the task that recorded it.
    CREATE TABLE IF NOT EXISTS medication_logs (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      taken_at TEXT NOT NULL,
      day_key TEXT NOT NULL,
      amount REAL,
      unit TEXT,
      as_needed INTEGER NOT NULL DEFAULT 0,
      task_id TEXT,
      note TEXT
    );

    -- A medication supply's refills, one row each (MedicationRefill), counted
    -- into what is left by supplyRemaining from the supply's since onward.
    CREATE TABLE IF NOT EXISTS medication_refills (
      id TEXT PRIMARY KEY NOT NULL,
      medication_key TEXT NOT NULL,
      amount REAL NOT NULL,
      at TEXT NOT NULL
    );

    -- A follow-up asked after a dose or a food (see CheckIn). source_id is
    -- provenance and carries no foreign key: the dose or entry it was about
    -- may be deleted, and the answer is still what it was.
    CREATE TABLE IF NOT EXISTS check_ins (
      id TEXT PRIMARY KEY NOT NULL,
      source_kind TEXT NOT NULL,
      source_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      about TEXT,
      due_at TEXT NOT NULL,
      day_key TEXT NOT NULL,
      answer TEXT,
      answered_at TEXT
    );

    -- The coin ledger and the rewards it buys — see CoinEntry/Reward in
    -- types/index.ts and src/utils/rewards.ts. The balance is the sum of
    -- coin_entries, never a stored number, so the ledger merges across devices
    -- by union. task_id and reward_id are provenance and carry no foreign key:
    -- an entry outlives a task the retention window purges, and a reward
    -- deleted after it was claimed.
    CREATE TABLE IF NOT EXISTS coin_entries (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      amount INTEGER NOT NULL,
      at TEXT NOT NULL,
      task_id TEXT,
      reward_id TEXT,
      label TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_coin_entries_task ON coin_entries(task_id);
    CREATE TABLE IF NOT EXISTS rewards (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      cost INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      link_url TEXT,
      note TEXT,
      one_time INTEGER NOT NULL DEFAULT 0,
      task_id TEXT
    );
    -- A treat opened by doing the day's work rather than bought with coins
    -- (see RewardUnlock in types/index.ts and src/utils/rewardUnlocks.ts).
    -- It moves no coins, so nothing in coin_entries points at it. The play_*
    -- columns are the day's timer: which day it counts, the time used before
    -- the running stretch, minutes added, and when the running stretch began.
    CREATE TABLE IF NOT EXISTS reward_unlocks (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      glyph TEXT,
      created_at TEXT NOT NULL,
      share_pct INTEGER NOT NULL DEFAULT 60,
      required_task_ids TEXT NOT NULL DEFAULT '[]',
      play_minutes INTEGER,
      free_on_weekends INTEGER NOT NULL DEFAULT 0,
      free_on_vacation INTEGER NOT NULL DEFAULT 0,
      guards_task_id TEXT,
      pin TEXT,
      play_day TEXT,
      play_used_ms INTEGER NOT NULL DEFAULT 0,
      play_extra_ms INTEGER NOT NULL DEFAULT 0,
      play_started_at TEXT
    );

    -- One thing eaten, at one moment — see FoodLogEntry in types/index.ts and
    -- src/utils/foodLog.ts. Same shape call mood_logs makes: several rows a day
    -- is the normal case, so day_key is an indexed column rather than the key,
    -- and at_iso is the real instant the day is ordered by.
    --
    -- nutrition is NOT NULL because an entry with no figures records nothing a
    -- total could use — the one thing this table exists to hold. The pointers
    -- beside it are all nullable and all dangle freely: a deleted recipe leaves
    -- an entry that still says what was eaten and still has its numbers.
    -- Days the person marked as not fully logged. Keyed on the day, so two
    -- phones marking one day make one row. See utils/nutritionStats.ts.
    CREATE TABLE IF NOT EXISTS food_unlogged_days (
      day_key TEXT PRIMARY KEY NOT NULL
    );

    CREATE TABLE IF NOT EXISTS food_logs (
      id TEXT PRIMARY KEY NOT NULL,
      day_key TEXT NOT NULL,
      at_iso TEXT NOT NULL,
      -- Nullable: something eaten outside a meal is an ordinary thing to record,
      -- and inventing a slot for it would put it in a section it wasn't in.
      slot TEXT,
      label TEXT NOT NULL,
      recipe_id TEXT,
      item_id TEXT,
      product_id TEXT,
      meal_plan_entry_id TEXT,
      quantity TEXT NOT NULL DEFAULT '',
      grams REAL,
      nutrition TEXT NOT NULL,
      health_sample_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    -- Several food_logs entries bundled under a name so they can be logged
    -- again in one tap — see SavedMeal in types/index.ts. items is the whole
    -- list of SavedMealItem as one JSON blob rather than a child table: there
    -- is nothing here that is ever queried by one item's own fields, only
    -- read or written as the whole meal, the same call chainItems makes on
    -- tasks.
    CREATE TABLE IF NOT EXISTS saved_meals (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      items TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Meals described with no connection, waiting for an estimate and then
    -- for a person to log it — see utils/estimateQueue.ts. Device-local: a
    -- request belongs to the phone that lost its signal, so it is neither
    -- synced nor backed up (BACKUP_EXCLUDED_TABLES). context and estimate are
    -- JSON blobs read and written whole, the saved_meals call.
    CREATE TABLE IF NOT EXISTS pending_estimates (
      id TEXT PRIMARY KEY NOT NULL,
      description TEXT NOT NULL,
      slot TEXT,
      at_iso TEXT NOT NULL,
      meal_plan_entry_id TEXT,
      context TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'waiting',
      estimate TEXT,
      estimated_at TEXT,
      error TEXT,
      created_at TEXT NOT NULL
    );

    -- One row per logical day the usage monitor watched: the highest usage rung
    -- reached, in minutes (utils/screenTimeUsage.ts). Synced as part of the
    -- health record (HEALTH_SYNC_TABLES) so the MCP server can read it against
    -- mood. Keyed on the day alone: two phones recording the same day keep
    -- whichever row was written last, which is the phone the person used most
    -- recently and an acceptable answer for a floor in 30 minute steps.
    CREATE TABLE IF NOT EXISTS screen_time_days (
      day_key TEXT PRIMARY KEY NOT NULL,
      minutes INTEGER NOT NULL DEFAULT 0
    );

    -- Each automation rule's "already judged" mark for a day (dbSpendRuleMark):
    -- one row per rule list, rule, kind and day, written once and never
    -- changed. The mark used to be a field on the rule inside the list's one
    -- settings row, so every daily pass rewrote the whole list and its stamp
    -- beat an edit made on another phone before the two had synced. A row
    -- here is only ever inserted or deleted, so two phones' marks merge as a
    -- union and no rule is rewritten to record one.
    CREATE TABLE IF NOT EXISTS rule_day_marks (
      list TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      day_key TEXT NOT NULL,
      PRIMARY KEY (list, rule_id, kind, day_key)
    );

    -- The rules the person wrote for title rules and the five rule-driven
    -- generators, one row per rule (dbSaveRuleList). Each list used to be one
    -- JSON settings row, so an edit to one rule on one phone and to another
    -- rule on the other phone kept only the later list. body is the rule as
    -- its list's parser reads it; position orders a list (and breaks a title
    -- rule's ties), and is never rewritten for rules that didn't move.
    CREATE TABLE IF NOT EXISTS rules (
      list TEXT NOT NULL,
      id TEXT NOT NULL,
      position REAL NOT NULL DEFAULT 0,
      body TEXT NOT NULL,
      PRIMARY KEY (list, id)
    );

    -- A daily target's count, streak and tap times as change records, one row
    -- per tap, undo or outright set (utils/quotaLedger.ts). The columns on the
    -- task row are what these add up to, recomputed after every sync, so two
    -- phones each logging a unit while apart both count. kind is set, tap or
    -- undo; tap_times is a set's JSON list; undoes names the tap an undo takes
    -- back; at orders the rows.
    CREATE TABLE IF NOT EXISTS quota_changes (
      id TEXT PRIMARY KEY NOT NULL,
      task_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      streak INTEGER NOT NULL DEFAULT 0,
      tap_times TEXT,
      undoes TEXT,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_quota_changes_task ON quota_changes (task_id);

    -- The other running counts as change records (utils/tallyLedger.ts),
    -- written by the triggers SYNC_TALLIES installs (syncTracking.ts): one row
    -- per change to one count (tbl, row_key, field), within its period ('' for
    -- a count kept for no period). kind is set or add; amount is the value or
    -- the difference.
    CREATE TABLE IF NOT EXISTS tally_changes (
      id TEXT PRIMARY KEY NOT NULL,
      tbl TEXT NOT NULL,
      row_key TEXT NOT NULL,
      field TEXT NOT NULL,
      period TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      amount REAL,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tally_changes_count ON tally_changes (tbl, row_key, field, period);

    -- Device-local: 1 while a sync apply or a restore writes counts this
    -- device must not record as its own changes (the tally triggers' WHEN).
    CREATE TABLE IF NOT EXISTS tally_guard (id INTEGER PRIMARY KEY CHECK (id = 1), suspended INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO tally_guard (id, suspended) VALUES (1, 0);

    -- A recipe's nutrition estimate asked for with no connection — see
    -- utils/recipeEstimateQueue.ts. One row per recipe, device-local like
    -- pending_estimates. estimate_key is the sheet's fingerprint of what was
    -- asked about, and the row is believed only while it still matches.
    CREATE TABLE IF NOT EXISTS pending_recipe_estimates (
      recipe_id TEXT PRIMARY KEY NOT NULL,
      estimate_key TEXT NOT NULL,
      title TEXT NOT NULL,
      servings REAL,
      lines TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'waiting',
      estimate TEXT,
      error TEXT,
      created_at TEXT NOT NULL
    );

    -- Empty weights of pots, pans and tubs. Names are deliberately not unique:
    -- two devices adding "Dutch oven" offline must both survive a merge.
    CREATE TABLE IF NOT EXISTS cookware (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      weight_g REAL NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS template_categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE,
      sort_order REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS grocery_items (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      aisle TEXT NOT NULL DEFAULT 'Other',
      quantity TEXT,
      note TEXT NOT NULL DEFAULT '',
      on_list INTEGER NOT NULL DEFAULT 1,
      checked INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0,
      purchase_count INTEGER NOT NULL DEFAULT 0,
      last_added_at TEXT,
      last_purchased_at TEXT,
      created_at TEXT NOT NULL
    );

    -- The shopping lists other than the one at home. There is deliberately no
    -- row for home: grocery_items.list_id is NULL for it, which is what makes
    -- this table need no backfill and what stops the one list that must always
    -- exist from being renamed or deleted. See GroceryList in types.
    CREATE TABLE IF NOT EXISTS grocery_lists (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Which lists a row is in, and its place in each. The source of truth for
    -- every list including the one at home; grocery_items' own on_list/checked/
    -- sort_order/choice_group mirror the home entry so that every reader
    -- written before separate lists existed keeps working. See GroceryListEntry.
    --
    -- list_id is '' for home rather than NULL: this is keyed on the pair, and
    -- SQLite treats NULLs in a key as distinct, so a NULL would let one row
    -- join one list twice.
    CREATE TABLE IF NOT EXISTS grocery_list_items (
      item_id TEXT NOT NULL,
      list_id TEXT NOT NULL DEFAULT '',
      checked INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0,
      choice_group TEXT,
      added_at TEXT,
      checked_at TEXT,
      PRIMARY KEY (item_id, list_id)
    );

    CREATE TABLE IF NOT EXISTS grocery_shops (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Which stores an item has been bought at, as counters rather than a row
    -- per trip. See ItemShopLink in types for why, and for the invariant that
    -- these counts are partial while grocery_items.purchase_count is the total.
    CREATE TABLE IF NOT EXISTS grocery_item_shops (
      item_id TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      purchase_count INTEGER NOT NULL DEFAULT 0,
      last_purchased_at TEXT,
      unavailable_at TEXT,
      PRIMARY KEY (item_id, shop_id)
    );

    -- "If there's no butter, use margarine." Directional: symmetry is two
    -- rows, not a flag. See ItemSubLink in types for why this is item-level
    -- rather than a second choiceGroup on the recipe.
    CREATE TABLE IF NOT EXISTS grocery_item_subs (
      item_id TEXT NOT NULL,
      sub_item_id TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (item_id, sub_item_id)
    );

    -- One box on the shelf, hanging off the item it's a product of: Arnold's
    -- wheat under Bread. product_key is normalised and unique *within the
    -- item*, not across the catalog — two items may both have a "store brand".
    -- See ItemProduct in types for why this isn't a JSON column on the item and
    -- isn't a second grocery_items row.
    CREATE TABLE IF NOT EXISTS grocery_item_products (
      id TEXT PRIMARY KEY NOT NULL,
      item_id TEXT NOT NULL,
      brand TEXT,
      variant TEXT,
      product_key TEXT NOT NULL,
      rating TEXT,
      note TEXT NOT NULL DEFAULT '',
      purchase_count INTEGER NOT NULL DEFAULT 0,
      last_purchased_at TEXT,
      gtin TEXT,
      -- The four per-box pantry columns. One item can hold two packets at
      -- once, so these are what make "the Beyond one is frozen, the Impossible
      -- one isn't" sayable. See ItemProduct.onHandUntil.
      on_hand_until TEXT,
      expires_at TEXT,
      frozen_at TEXT,
      opened_at TEXT,
      created_at TEXT NOT NULL
    );

    -- What a barcode turned out to be. A cache of a shared, unchanging fact
    -- (what a GTIN denotes), keyed by the code rather than by an item, and the
    -- one grocery table that records nothing about the user. Misses are stored
    -- too — a barcode nobody has heard of is exactly the one that would
    -- otherwise hit the network on every unpack — and they expire, where hits
    -- don't. See GtinLookup in types, and gtin.ts for why the key is GTIN-14.
    -- "At this store, GV MLK 2% GAL means milk." Written only from a
    -- confirmation in a review sheet, never from the app's own guess. Keyed by
    -- id rather than the (shop_id, raw_key) pair it is unique on, because
    -- sync's row_key joins composite keys with '|' and this one is receipt
    -- text. shop_id is '' (never NULL) for a text that isn't store-specific:
    -- SQLite treats NULLs as distinct in a UNIQUE index. See StoreAlias.
    CREATE TABLE IF NOT EXISTS grocery_store_aliases (
      id TEXT PRIMARY KEY NOT NULL,
      shop_id TEXT NOT NULL DEFAULT '',
      raw_key TEXT NOT NULL,
      item_id TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_used_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gtin_lookups (
      gtin TEXT PRIMARY KEY NOT NULL,
      found INTEGER NOT NULL DEFAULT 0,
      name TEXT NOT NULL DEFAULT '',
      brand TEXT,
      quantity TEXT,
      source TEXT NOT NULL DEFAULT '',
      fetched_at TEXT NOT NULL
    );

    -- A book recipes come out of, so a shelf entered a page at a time doesn't
    -- drift into three spellings of one title. Recipes point at it by id via
    -- recipes.cookbook_id, and keep their own mirrored source/author — see
    -- Cookbook in types for why the mirror is deliberate.
    CREATE TABLE IF NOT EXISTS cookbooks (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      title_key TEXT NOT NULL,
      author TEXT,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- A dish, and what it takes to shop for it. The ingredients column is a
    -- JSON array rather than its own table for the reason templates.items is
    -- one: nothing outside this row holds an ingredient's id. See Recipe in
    -- types for the rest of the reasoning.
    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      source_url TEXT,
      servings INTEGER,
      ingredients TEXT NOT NULL DEFAULT '[]',
      favorite INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Something cooked that's now in the fridge with a clock on it. stored_at is
    -- an ISO instant; keep_until is a YYYY-MM-DD local day key, the same split
    -- meal_plan_entries makes and for the same reason — see Leftover in types.
    -- No name_key and no uniqueness: two batches of the same dish are two
    -- containers with two different clocks.
    CREATE TABLE IF NOT EXISTS leftovers (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      recipe_id TEXT,
      source_entry_id TEXT,
      stored_at TEXT NOT NULL,
      keep_until TEXT NOT NULL,
      finished_at TEXT,
      outcome TEXT,
      created_at TEXT NOT NULL
    );

    -- One thing planned for one meal of one day. The date column holds a
    -- YYYY-MM-DD local day key, not an ISO instant like every other date in this
    -- schema — see MealPlanEntry in types for why, and for why recipe_id has no
    -- cascade when a recipe is deleted.
    -- No UNIQUE(date, slot): two things on one dinner is real.
    CREATE TABLE IF NOT EXISTS meal_plan_entries (
      id TEXT PRIMARY KEY NOT NULL,
      date TEXT NOT NULL,
      slot TEXT NOT NULL,
      recipe_id TEXT,
      title TEXT NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- A meal chosen for a week with no day or slot — see WeekPoolEntry in
    -- types. week_start is the YYYY-MM-DD key of the week's first day.
    CREATE TABLE IF NOT EXISTS week_pool_entries (
      id TEXT PRIMARY KEY NOT NULL,
      week_start TEXT NOT NULL,
      recipe_id TEXT,
      title TEXT NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- A meal the person said they skipped — see MealSkip in types. day_key is a
    -- YYYY-MM-DD logical day key like meal_plan_entries.date, and the id is
    -- derived from the day and slot, so there is at most one row per meal.
    CREATE TABLE IF NOT EXISTS meal_skips (
      id TEXT PRIMARY KEY NOT NULL,
      day_key TEXT NOT NULL,
      slot TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Migrations for existing installs (safe to run multiple times — a column
  // that is already there is skipped, and anything that still slips through
  // fails silently). Appending here is still the way to add a column, never by
  // editing the CREATE TABLE above.
  const migrations = [
    'ALTER TABLE tasks ADD COLUMN focused INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN effort INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN streak_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN streak_date TEXT',
    'ALTER TABLE tasks ADD COLUMN recurrence_from_completion INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN parent_id TEXT',
    'ALTER TABLE tasks ADD COLUMN reminder_time TEXT',
    'ALTER TABLE tasks ADD COLUMN cycle_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN cycle_index INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE tasks ADD COLUMN cycle_items TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE tasks ADD COLUMN time_of_day TEXT',
    'ALTER TABLE tasks ADD COLUMN category TEXT',
    'ALTER TABLE tasks ADD COLUMN vacation_pause INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN estimated_minutes INTEGER',
    'ALTER TABLE categories ADD COLUMN hide_on_vacation INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN recurrence_count INTEGER',
    'ALTER TABLE tasks ADD COLUMN timer_started_at TEXT',
    'ALTER TABLE tasks ADD COLUMN actual_minutes INTEGER',
    'ALTER TABLE tasks ADD COLUMN window_start TEXT',
    'ALTER TABLE tasks ADD COLUMN window_end TEXT',
    'ALTER TABLE tasks ADD COLUMN previous_occurrence_id TEXT',
    'ALTER TABLE tasks ADD COLUMN seen_at TEXT',
    'ALTER TABLE tasks ADD COLUMN deadline TEXT',
    'ALTER TABLE categories ADD COLUMN sort_order REAL NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN previous_streak_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN previous_streak_date TEXT',
    'ALTER TABLE tasks ADD COLUMN series_defaults TEXT',
    'ALTER TABLE tasks ADD COLUMN deadline_offset_days INTEGER',
    'ALTER TABLE tasks ADD COLUMN group_id TEXT',
    'ALTER TABLE tasks ADD COLUMN archived INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN archived_at TEXT',
    'ALTER TABLE categories ADD COLUMN emoji TEXT',
    'ALTER TABLE tasks ADD COLUMN project_id TEXT',
    'ALTER TABLE projects ADD COLUMN category TEXT',
    'ALTER TABLE tasks ADD COLUMN recurrence_month_day INTEGER',
    "ALTER TABLE templates ADD COLUMN item_groups TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE tasks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN deadline_month_day INTEGER',
    'ALTER TABLE tasks ADD COLUMN recurrence_week_ordinal INTEGER',
    'ALTER TABLE tasks ADD COLUMN link_url TEXT',
    'ALTER TABLE templates ADD COLUMN category TEXT',
    'ALTER TABLE task_groups ADD COLUMN completed_at TEXT',
    'ALTER TABLE categories ADD COLUMN exclude_from_pin_suggestions INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN target_count INTEGER',
    'ALTER TABLE tasks ADD COLUMN progress_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN series_id TEXT',
    "ALTER TABLE tasks ADD COLUMN series_month_days TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE tasks ADD COLUMN series_repeat_months INTEGER NOT NULL DEFAULT 1',
    'CREATE INDEX IF NOT EXISTS idx_tasks_parent_id ON tasks(parent_id)',
    'ALTER TABLE tasks ADD COLUMN timed_minutes INTEGER',
    'ALTER TABLE tasks ADD COLUMN timer_elapsed_seconds INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN show_streak INTEGER NOT NULL DEFAULT 0',
    // Existing templates default to 'stack' rather than 'none': the setting is
    // inert until the user names a run in the apply sheet, so this changes
    // nothing for anyone until they opt in, and 'stack' is the right answer
    // for most templates when they do.
    "ALTER TABLE templates ADD COLUMN apply_container TEXT NOT NULL DEFAULT 'stack'",
    // 0 = never, matching DEFAULT_NUDGE_CADENCE_DAYS: a project that predates
    // the nudge feature has never been asked whether it wants chasing, and
    // answering yes on its behalf is how the feature starts by nagging about
    // projects nobody opted in. It shipped as DEFAULT 14 and rows written by
    // that version keep their 14 — this only decides what a device that hasn't
    // run the migration yet backfills.
    'ALTER TABLE projects ADD COLUMN nudge_cadence_days INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE projects ADD COLUMN auto_schedule INTEGER NOT NULL DEFAULT 0',
    // Nullable rather than defaulted: null *is* the meaningful value here
    // ("waiting on nothing"), and every existing row wants it.
    'ALTER TABLE tasks ADD COLUMN blocked_by_id TEXT',
    // Nullable for the same reason, and read through parseTimeSegments so it
    // shares the tasks column's tolerance for the legacy plain-string format.
    'ALTER TABLE categories ADD COLUMN default_time_segments TEXT',
    'ALTER TABLE tasks ADD COLUMN reminder_kind TEXT',
    // Named chain_* rather than cycle_* like its three siblings: those keep the
    // pre-rename name only because renaming them needs a data migration for
    // existing installs (see rowToTask). A new column has no such cost, so it
    // gets the name the feature actually has. Defaults to 0 = "right away",
    // which is how every chain has always behaved.
    'ALTER TABLE tasks ADD COLUMN chain_step_on_schedule INTEGER NOT NULL DEFAULT 0',
    // The grocery catalog's no-duplicates guarantee, and it lives here rather
    // than in a store method a future call site could bypass. The index is a
    // migration while the table itself is in the CREATE block above — same
    // split as idx_tasks_parent_id, and it means a device that got the table
    // from an earlier build still picks the index up.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_grocery_items_name_key ON grocery_items(name_key)',
    'CREATE INDEX IF NOT EXISTS idx_grocery_items_on_list ON grocery_items(on_list)',
    // Same reasoning as idx_grocery_items_name_key: the no-two-spellings-of-one
    // -store guarantee belongs in SQLite, not in a store method a future call
    // site could go around.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_grocery_shops_name_key ON grocery_shops(name_key)',
    // The store → items read (the catalog's store filter). item → shops needs no
    // index: it's the leading column of the primary key.
    'CREATE INDEX IF NOT EXISTS idx_grocery_item_shops_shop ON grocery_item_shops(shop_id)',
    // The reverse read — "what is this item a substitute *for*" — which the
    // both-ways tick and dbDeleteGroceryItem's second cascade both need.
    // item → substitutes needs no index: it's the leading column of the key.
    'CREATE INDEX IF NOT EXISTS idx_grocery_item_subs_sub ON grocery_item_subs(sub_item_id)',
    // The pair a lookup keys on, and the guarantee that one phrase at one store
    // can only ever mean one thing.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_grocery_store_aliases_key ON grocery_store_aliases(shop_id, raw_key)',
    'CREATE INDEX IF NOT EXISTS idx_grocery_store_aliases_item ON grocery_store_aliases(item_id)',
    // "1 clove" → "1/4 tsp" (#1573). Both null or both set — see
    // ItemSubLink.ratioFrom — so no default and no backfill: an existing link
    // simply has no ratio, which is the row it already was.
    'ALTER TABLE grocery_item_subs ADD COLUMN ratio_from TEXT',
    'ALTER TABLE grocery_item_subs ADD COLUMN ratio_to TEXT',
    // "Always use oat milk for milk" (#1571). 0 for every existing row, which
    // is exactly the link they already were: a substitute that informs and
    // never buys. No backfill could ever be right here — a rule that rewrites
    // what lands in the trolley has to be ticked by the person it rewrites for.
    'ALTER TABLE grocery_item_subs ADD COLUMN standing INTEGER NOT NULL DEFAULT 0',
    // "Either one": the pair is interchangeable and each cooking says which was
    // used. See ItemSubLink.either.
    'ALTER TABLE grocery_item_subs ADD COLUMN either INTEGER NOT NULL DEFAULT 0',
    // Nullable, and null is the value every existing row wants: a task nobody
    // imported from Reminders has no suggestion pending. JSON, like
    // series_defaults, because it holds a Partial<Task> rather than a scalar.
    'ALTER TABLE tasks ADD COLUMN pending_import TEXT',
    // Null for every existing row, which is exactly right: nothing completed
    // before this shipped was a miss. See Task.missedAt for why a missed row
    // is stored as a completed one.
    'ALTER TABLE tasks ADD COLUMN missed_at TEXT',
    // Null for every existing row, and that reads correctly: a date already on
    // a task when this shipped is one the user is presumed to have set, so no
    // row starts out narrating itself. See Task.autoScheduledAt.
    'ALTER TABLE tasks ADD COLUMN auto_scheduled_at TEXT',
    // Was the "do tasks in order" toggle, now removed (users have the waiting
    // feature for that). The column stays on the table, unread and never
    // written, the way target_start_date does — dropping one costs a migration
    // for every install and buys nothing.
    'ALTER TABLE projects ADD COLUMN sequential INTEGER NOT NULL DEFAULT 0',
    // Defaults to 1, and that's the only safe value for an existing install:
    // every row already on a device predates the provisional idea, so all of
    // them are catalog members and none may be deleted out from under a
    // "Remove from list". New rows pass the flag explicitly (see
    // dbInsertGroceryItem), so the default only ever applies to history.
    'ALTER TABLE grocery_items ADD COLUMN in_catalog INTEGER NOT NULL DEFAULT 1',
    // Null for every existing target, which is exactly the old behaviour: no
    // unit means the meter keeps reading as the bare "5/12" it always has.
    'ALTER TABLE tasks ADD COLUMN target_unit TEXT',
    // This used to create a UNIQUE index on recipes(name_key), the
    // no-duplicate-recipes guarantee. A name is now unique per cookbook
    // rather than across the box (two books can each have a "Lentil Soup"),
    // which is a rule the store keeps (`recipeInBook`) and the database
    // deliberately doesn't: a composite index would make every write that
    // moves a recipe between books (link, unlink, deleting or merging a book)
    // able to fail, and sync's natural-key fold would silently merge the two
    // books' recipes into one. Dropped here, in the index's old slot, so an
    // install that has it loses it and a fresh one never gets it.
    'DROP INDEX IF EXISTS idx_recipes_name_key',
    // Nullable like link_url, and null is what every existing row wants: no
    // task written before this shipped has a number to call.
    'ALTER TABLE tasks ADD COLUMN phone_number TEXT',
    // Null for every existing recipe — no recipe written before this shipped
    // had a place to say who it's from. See Recipe.sourceName.
    'ALTER TABLE recipes ADD COLUMN source_name TEXT',
    // Every read of this table is "give me the entries between two day keys" —
    // the week on screen, and the purge horizon. Nothing ever asks for an entry
    // by recipe, so there's no second index here.
    'CREATE INDEX IF NOT EXISTS idx_meal_plan_entries_date ON meal_plan_entries(date)',
    // Every read of the pool is one week's meals.
    'CREATE INDEX IF NOT EXISTS idx_week_pool_entries_week ON week_pool_entries(week_start)',
    // Every read of the skips is a range of days, from the strip's today back.
    'CREATE INDEX IF NOT EXISTS idx_meal_skips_day ON meal_skips(day_key)',
    // Every read is "this person's notes" — the detail screen, the birthday
    // task's gift ideas, a meal's guests — so the person is the index.
    'CREATE INDEX IF NOT EXISTS idx_person_notes_person ON person_notes(person_id)',
    // Every insight read groups by day (see src/utils/moodInsights.ts), and the
    // logging sheet asks for one day's entries on open.
    'CREATE INDEX IF NOT EXISTS idx_mood_logs_day ON mood_logs(day_key)',
    // Same read as mood_logs: the screens group by day, and a check-in asks
    // whether today already has one.
    'CREATE INDEX IF NOT EXISTS idx_journal_entries_day ON journal_entries(day_key)',
    // Every read this table has is one day's entries or a run of days: the day
    // view opens on one, and a total is defined over a range of them.
    'CREATE INDEX IF NOT EXISTS idx_food_logs_day ON food_logs(day_key)',
    // Same read as mood_logs above: every stat groups doses by day, and the
    // "how often this month" window is a run of day keys.
    'CREATE INDEX IF NOT EXISTS idx_medication_logs_day ON medication_logs(day_key)',
    'CREATE INDEX IF NOT EXISTS idx_check_ins_source ON check_ins(source_kind, source_id)',
    // Null for every existing row is exactly right: nothing predating this has
    // been asserted as on hand. See GroceryItem.onHandUntil.
    'ALTER TABLE grocery_items ADD COLUMN on_hand_until TEXT',
    // Empty array for every existing recipe — no recipe written before this
    // shipped had prep steps to carry. See Recipe.prepTasks.
    "ALTER TABLE recipes ADD COLUMN prep_tasks TEXT NOT NULL DEFAULT '[]'",
    // Zero/null for every existing recipe and entry — nothing predating this
    // has ever been marked cooked. See Recipe.cookCount/lastCookedAt and
    // MealPlanEntry.cookedAt.
    'ALTER TABLE recipes ADD COLUMN cook_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE recipes ADD COLUMN last_cooked_at TEXT',
    'ALTER TABLE meal_plan_entries ADD COLUMN cooked_at TEXT',
    // Nullable like phone_number, and null is what every existing row wants:
    // no task written before this shipped has an address to email.
    'ALTER TABLE tasks ADD COLUMN email_address TEXT',
    // See GroceryItem.sourceRecipeId/sourceRecipeTitle — both null on every
    // existing row, same as an item typed by hand always will be.
    'ALTER TABLE grocery_items ADD COLUMN source_recipe_id TEXT',
    'ALTER TABLE grocery_items ADD COLUMN source_recipe_title TEXT',
    'ALTER TABLE grocery_items ADD COLUMN choice_group TEXT',
    // 0 for every existing store — nothing predating this feature was ever
    // meant to drop out of suggestions. Same naming convention as
    // categories' exclude_from_pin_suggestions.
    'ALTER TABLE grocery_shops ADD COLUMN exclude_from_suggestions INTEGER NOT NULL DEFAULT 0',
    // See ReceiptStyle. Text rather than an integer flag because it reads back
    // as itself in a sqlite browser; 'itemized' for every existing row, which
    // is what they have all been treated as.
    "ALTER TABLE grocery_shops ADD COLUMN receipt_style TEXT NOT NULL DEFAULT 'itemized'",
    // Null for every existing recipe — splits the old single sourceName
    // attribution into author/source (#1266). Not backfilled from
    // source_name: an old value can't be reliably assigned to one or the
    // other, so old recipes just keep reading their legacy column until
    // edited. See Recipe.author/Recipe.source.
    'ALTER TABLE recipes ADD COLUMN author TEXT',
    'ALTER TABLE recipes ADD COLUMN source TEXT',
    // Null for every existing recipe — an old `servings` number stays exactly
    // what it was (the low end / whole count), and none of them were ever a
    // range. See Recipe.servingsMax.
    'ALTER TABLE recipes ADD COLUMN servings_max INTEGER',
    // Null for every existing recipe — no recipe written before this shipped
    // had a photo attached. See Recipe.imagePath / src/utils/recipePhoto.ts.
    'ALTER TABLE recipes ADD COLUMN image_path TEXT',
    // Cook timer + actual-time logging (#1091). Null/zero for every existing
    // recipe — nothing predating this shipped has a duration or a timed
    // session. estimated_minutes doubles as the cook timer's countdown
    // target; timer_started_at/timer_elapsed_seconds are the banked-segment
    // pair Task.timerStartedAt/timerElapsedSeconds already use. The logged
    // actual time is an aggregate, not a per-session table — see
    // Recipe.lastCookMinutes/cookTimeCount/totalCookMinutes for why.
    'ALTER TABLE recipes ADD COLUMN estimated_minutes INTEGER',
    'ALTER TABLE recipes ADD COLUMN timer_started_at TEXT',
    'ALTER TABLE recipes ADD COLUMN timer_elapsed_seconds INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE recipes ADD COLUMN last_cook_minutes INTEGER',
    'ALTER TABLE recipes ADD COLUMN cook_time_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE recipes ADD COLUMN total_cook_minutes INTEGER NOT NULL DEFAULT 0',
    // Null for every existing recipe — nothing predating this shipped had a
    // meal type to carry. See Recipe.mealType / RecipeMealType (#1104).
    'ALTER TABLE recipes ADD COLUMN meal_type TEXT',
    // Empty array for every existing recipe — nothing predating this was
    // composed of another recipe. A JSON blob for the reason `ingredients` is
    // one, and a link table would buy nothing here: the only question anyone
    // asks of it is "what are this recipe's parts", which is a read of this
    // row. See Recipe.components.
    "ALTER TABLE recipes ADD COLUMN components TEXT NOT NULL DEFAULT '[]'",
    // Null for every existing entry — nothing planned before leftovers were
    // trackable can be eating one. See MealPlanEntry.leftoverId. (The leftovers
    // table itself needs no migration: its CREATE TABLE IF NOT EXISTS above runs
    // on every launch, so an existing install gets it on the next open.)
    'ALTER TABLE meal_plan_entries ADD COLUMN leftover_id TEXT',
    // Empty for every existing entry — a meal planned before a recipe could
    // offer alternatives has nothing to have chosen, and an empty list is
    // exactly "use the defaults". JSON in one column rather than a link table
    // for the reason `components` is: the only question asked of it is "what
    // did this meal pick", which is a read of this row. See
    // MealPlanEntry.recipeChoices.
    "ALTER TABLE meal_plan_entries ADD COLUMN recipe_choices TEXT NOT NULL DEFAULT '[]'",
    // The list read is "what's still in the fridge", which scans the whole table
    // rather than a range the way the meal plan does — small, but it's also the
    // index the retention purge sweeps on.
    'CREATE INDEX IF NOT EXISTS idx_leftovers_finished ON leftovers(finished_at)',
    // Null for every existing recipe, same as servings_max — nothing predating
    // this had a yield beyond a serving count. See Recipe.recipeYield.
    'ALTER TABLE recipes ADD COLUMN recipe_yield TEXT',
    // 0/false for every existing quota task, which is exactly today's
    // behaviour: reaching target_count still completes it immediately. See
    // Task.allowOvershoot (#1257).
    'ALTER TABLE tasks ADD COLUMN allow_overshoot INTEGER NOT NULL DEFAULT 0',
    // Empty array for every existing recipe — nothing predating this could be
    // tagged. A JSON blob rather than a join table for the reason `ingredients`
    // is one: nothing outside this row holds a tag's identity (there's no
    // registry — see Recipe.tags), so it needs no id, and it's read as part of
    // the row it belongs to every single time.
    "ALTER TABLE recipes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
    // Null for every existing recipe — prep time is new and independent of
    // estimated_minutes (cook time). See Recipe.prepMinutes.
    'ALTER TABLE recipes ADD COLUMN prep_minutes INTEGER',
    // The prep timer's own banked-segment pair, mirroring timer_started_at/
    // timer_elapsed_seconds above but for prep instead of cook.
    'ALTER TABLE recipes ADD COLUMN prep_timer_started_at TEXT',
    'ALTER TABLE recipes ADD COLUMN prep_timer_elapsed_seconds INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE recipes ADD COLUMN last_prep_minutes INTEGER',
    'ALTER TABLE recipes ADD COLUMN prep_time_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE recipes ADD COLUMN total_prep_minutes INTEGER NOT NULL DEFAULT 0',
    // Null for every existing recipe — nothing predating this classified its
    // source. See Recipe.sourceType/sourcePage.
    'ALTER TABLE recipes ADD COLUMN source_type TEXT',
    'ALTER TABLE recipes ADD COLUMN source_page TEXT',
    // 1 — as written — for every meal planned before a recipe could be halved
    // or doubled. REAL rather than INTEGER because half is the point of the
    // feature. See MealPlanEntry.recipeScale.
    'ALTER TABLE meal_plan_entries ADD COLUMN recipe_scale REAL NOT NULL DEFAULT 1',
    // 0 for every existing row, and that needs no backfill to be correct: the
    // Pinned section sorted by sort_order until now, and pinnedTasks() still
    // falls back to it for ties. So an install upgrading into this sees its
    // pins in exactly the order it left them, and only a drag (or a fresh pin,
    // which stamps max+1) ever writes a non-zero rank. See Task.pinnedOrder.
    'ALTER TABLE tasks ADD COLUMN pinned_order INTEGER NOT NULL DEFAULT 0',
    // Superseded by generated_kind/generated_source_id at the end of this
    // array, which is backfilled from it below. Kept declared because the
    // migrations array only appends and a legacy install still has rows here;
    // nothing writes it any more.
    'ALTER TABLE tasks ADD COLUMN meal_entry_id TEXT',
    // Deliberately nullable with NO default, unlike every other boolean in this
    // schema (INTEGER NOT NULL DEFAULT 0). NULL is a third state meaning "the
    // user hasn't said, so the setting decides", and a DEFAULT 0 would instead
    // record every meal ever planned as an explicit "no cook task" — which is
    // the one value that suppresses the feature for ever after. See
    // MealPlanEntry.cookTask.
    'ALTER TABLE meal_plan_entries ADD COLUMN cook_task INTEGER',
    // 0 for every existing row, and there is no honest alternative: nothing
    // before this shipped recorded a reschedule, so no task can arrive already
    // accused of being ducked. It also means the picker stays silent on an
    // upgraded install until the user actually pushes something. See
    // Task.postponeCount and utils/postpone.ts.
    'ALTER TABLE tasks ADD COLUMN postpone_count INTEGER NOT NULL DEFAULT 0',
    // 0 for every existing row — nobody has asked to be left alone about a task
    // whose prompt didn't exist yet. See Task.postponeMuted.
    'ALTER TABLE tasks ADD COLUMN postpone_muted INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing link, which is the only correct backfill: a store
    // the app has a purchase record for has never been said to lack the item.
    // See ItemShopLink.unavailableAt for why this is a date rather than a flag
    // and why it can sit on a row that also has purchases.
    'ALTER TABLE grocery_item_shops ADD COLUMN unavailable_at TEXT',
    // 0 for every existing project, deliberately — unlike every other nudge
    // column here, this one is NOT a "changes nothing on upgrade" backfill.
    // It gates every nudge surface (see Project.nudgeOptIn), including the
    // ones nudge_cadence_days already opted a project into, so an install
    // upgrading into this stops seeing the gone-quiet banner and the pull
    // sheet for any project until it's re-opted-in by hand. That reversal is
    // the point of the feature (#1427): the previous "0 = never ask" default
    // still surfaced a stalled project the moment the Pull sheet was opened
    // by hand, which is exactly what a reference list never wants.
    'ALTER TABLE projects ADD COLUMN nudge_opt_in INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing row, and nothing backfills it: an item bought
    // before this shipped has no purchase date the app can trust to be the
    // *last* one, and inventing a use-by day for a catalog of hundreds is how
    // this feature would announce itself with a screenful of tasks. The next
    // trip stamps the rows it buys. See GroceryItem.expiresAt.
    'ALTER TABLE grocery_items ADD COLUMN expires_at TEXT',
    // Nullable with no default, for exactly the reason meal_plan_entries.
    // cook_task is: NULL is the third state ("the setting decides"), and a
    // DEFAULT 0 would record every item in the catalog as an explicit refusal.
    'ALTER TABLE grocery_items ADD COLUMN use_up_task INTEGER',
    // NULL on every existing row — nobody has corrected a shelf life for a
    // feature that didn't exist, so every item keeps deferring to the lexicon
    // guess exactly as before. See GroceryItem.shelfLifeDays.
    'ALTER TABLE grocery_items ADD COLUMN shelf_life_days INTEGER',
    // NULL on every existing row — nothing was in the freezer before there was
    // a freezer, so every item keeps counting down exactly as it did. See
    // GroceryItem.frozenAt.
    'ALTER TABLE grocery_items ADD COLUMN frozen_at TEXT',
    // NULL on every existing row — nothing has been opened before there was an
    // opened, so every item keeps counting from its purchase exactly as it did.
    // See GroceryItem.openedAt.
    'ALTER TABLE grocery_items ADD COLUMN opened_at TEXT',
    // NULL on every existing row: nobody has said they're nearly out of
    // anything, and null is what "no answer" already means for this column's
    // two neighbours. See GroceryItem.runningLowAt.
    'ALTER TABLE grocery_items ADD COLUMN running_low_at TEXT',
    // Superseded by generated_kind/generated_source_id, same as meal_entry_id.
    'ALTER TABLE tasks ADD COLUMN grocery_item_id TEXT',
    // These columns are still named for what this feature used to be called
    // ("extra task", renamed to "follow-up task" after they shipped). Same
    // call cycle_enabled/cycle_index/cycle_items make for "chain": renaming
    // the columns too would need a data migration for existing installs, so
    // the JS-facing names (Task.followUpTask*) are the new ones and the
    // storage layer keeps the old ones.
    //
    // NULL on every existing row — nobody has a rule for a feature that didn't
    // exist, and NULL is what "off" already means for this field.
    'ALTER TABLE tasks ADD COLUMN extra_task_every_n INTEGER',
    'ALTER TABLE tasks ADD COLUMN extra_task_title TEXT',
    // 0, which is the only honest backfill: past completions were never
    // counted, so no upgraded task can start part-way toward its first
    // follow-up task. See Task.followUpTaskTally.
    'ALTER TABLE tasks ADD COLUMN extra_task_tally INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN previous_extra_task_tally INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing row, which is exactly "an ordinary task that
    // completes by being ticked" — no task written before this shipped asks a
    // question. See Task.deliverableKind.
    'ALTER TABLE tasks ADD COLUMN deliverable_kind TEXT',
    'ALTER TABLE tasks ADD COLUMN deliverable_value TEXT',
    // 0 for every existing row — nothing predating this feature was ever
    // marked a standing staple. See GroceryItem.isStaple.
    'ALTER TABLE grocery_items ADD COLUMN is_staple INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing row, for the same reason postpone_count is 0: a
    // task whose pushes were never counted has no first push to date, and
    // inventing one from created_at would put a fabricated "drifting since" on
    // every task in the database. See Task.driftingSince.
    'ALTER TABLE tasks ADD COLUMN drifting_since TEXT',
    // Nullable on every one of the six: null is "no price known", which is the
    // honest state for every row that predates this and for most rows after it.
    // Prices are additive — nothing reads a missing one as zero. See
    // GroceryItem.lastPriceMinor.
    'ALTER TABLE grocery_items ADD COLUMN last_price_minor INTEGER',
    'ALTER TABLE grocery_items ADD COLUMN last_priced_at TEXT',
    'ALTER TABLE grocery_items ADD COLUMN last_price_quantity TEXT',
    'ALTER TABLE grocery_item_shops ADD COLUMN last_price_minor INTEGER',
    'ALTER TABLE grocery_item_shops ADD COLUMN last_priced_at TEXT',
    'ALTER TABLE grocery_item_shops ADD COLUMN last_price_quantity TEXT',
    // 0 for every existing row — nothing predating this feature had ever
    // asked to mirror its deadline. See Task.deadlineOnCalendar.
    'ALTER TABLE tasks ADD COLUMN deadline_on_calendar INTEGER NOT NULL DEFAULT 0',
    // NULL for every existing row: a deadline for the day as a whole. See Task.deadlineTime.
    'ALTER TABLE tasks ADD COLUMN deadline_time TEXT',
    // NULL until the first successful device write. See Task.calendarEventId.
    'ALTER TABLE tasks ADD COLUMN calendar_event_id TEXT',
    // Its own column rather than a second use of calendar_event_id: a deadline
    // event and a time block are two events on two days, and a task can have
    // both. NULL until the user puts one on the calendar by hand — nothing
    // backfills it. See Task.timeBlockEventId.
    'ALTER TABLE tasks ADD COLUMN time_block_event_id TEXT',
    // 0 for every existing row, same reasoning as deadline_on_calendar above.
    // See Task.logCompletionToCalendar.
    'ALTER TABLE tasks ADD COLUMN log_completion_to_calendar INTEGER DEFAULT 0',
    // NULL until the completion that writes it. See Task.completionCalendarEventId.
    'ALTER TABLE tasks ADD COLUMN completion_calendar_event_id TEXT',
    // Superseded by generated_kind/generated_source_id, same as the two above.
    'ALTER TABLE tasks ADD COLUMN leftover_id TEXT',
    // Nullable with no default, for exactly the reason grocery_items.
    // use_up_task is: NULL is the third state ("the setting decides"), and a
    // DEFAULT 0 would record every leftover already in the fridge as an
    // explicit refusal. See Leftover.useUpTask.
    'ALTER TABLE leftovers ADD COLUMN use_up_task INTEGER',
    // The fridge half of the same column, added in the same change for the
    // reason freshness.ts exists: one of the two having a freezer and the
    // other not is how the kitchen's halves drift. See Leftover.frozenAt.
    'ALTER TABLE leftovers ADD COLUMN frozen_at TEXT',
    // NULL on every meal already planned, which is what makes the rollout
    // silent: picking a calendar mirrors the meals planned from then on
    // rather than back-filling a shared calendar with a fortnight of dinners
    // nobody asked for. See MealPlanEntry.calendarEventId.
    'ALTER TABLE meal_plan_entries ADD COLUMN calendar_event_id TEXT',
    // The one pair that replaced meal_entry_id / grocery_item_id / leftover_id
    // above, once a fourth generator would have meant a fourth column (#1524).
    // NULL on every task a person typed. See Task.generatedKind.
    //
    // The three old columns stay declared and readable but are no longer
    // written — the same disposition task_groups.completed_at has, and for the
    // same reason: the migrations array only appends, so there is no dropping
    // them, and a backfilled row is the only thing that ever needed to be read.
    'ALTER TABLE tasks ADD COLUMN generated_kind TEXT',
    'ALTER TABLE tasks ADD COLUMN generated_source_id TEXT',
    // NULL on every row that predates this and on most rows after it — "no
    // opinion about which one" is the honest default, and nothing backfills a
    // brand out of a name (see GroceryItem.brand for why that parse is unsafe).
    // Deliberately not part of name_key, so no key is stranded by this landing.
    //
    // LEGACY, unread since products landed — see the note on
    // grocery_item_shops.brand below. The backfill in initDatabase turns
    // whatever is in here into a real ItemProduct row once.
    'ALTER TABLE grocery_items ADD COLUMN brand TEXT',
    // 0 for every existing row: a brand recorded before this column existed is
    // a preference, not a filter over stores. Still live, and still this
    // column: it's `GroceryItem.productStrict` now. See its note for why one
    // flag covers both the brand-level and the product-level rule.
    'ALTER TABLE grocery_items ADD COLUMN brand_strict INTEGER NOT NULL DEFAULT 0',
    // NULL like brand above, and for the same reasons — nothing infers a
    // product line out of a name, and it's out of name_key, so no key moves.
    // LEGACY alongside brand above, and back-filled with it.
    'ALTER TABLE grocery_items ADD COLUMN variant TEXT',
    // NULL on every link that predates this — "which one this store had" was
    // never asked, and NULL reads as unknown rather than as a conflict, so no
    // existing store loses its coverage.
    //
    // LEGACY, unread since products landed — kept declared for the reason
    // task_groups.completed_at is: the migration list is append-only and a
    // column can't be dropped, so the honest thing is to say so here. The
    // product_id column added further down replaced it. The backfill in
    // initDatabase reads both of these once and then never again.
    'ALTER TABLE grocery_item_shops ADD COLUMN brand TEXT',
    // LEGACY, same as the column above: replaced by unavailable_product_ids,
    // which keys the claim to the product it was made about.
    'ALTER TABLE grocery_item_shops ADD COLUMN brand_unavailable_at TEXT',
    // NULL for every existing recipe, which is what "use the standard three
    // days" already meant before a recipe could say otherwise — so nothing is
    // backfilled and no leftover already in the fridge moves. See
    // Recipe.leftoverKeepDays.
    'ALTER TABLE recipes ADD COLUMN leftover_keep_days INTEGER',
    // NULL for every existing recipe: no oven temperature was ever recorded, and
    // the unit only means something once one is. See Recipe.ovenTemp.
    'ALTER TABLE recipes ADD COLUMN oven_temp INTEGER',
    "ALTER TABLE recipes ADD COLUMN oven_temp_unit TEXT NOT NULL DEFAULT 'F'",
    // NULL means preheat before cooking starts, which is every existing recipe.
    'ALTER TABLE recipes ADD COLUMN oven_temp_step_id TEXT',
    // The change-tracking column every synced table carries. Generated from
    // SYNC_TRACKED_TABLES rather than written out thirteen times, so a table
    // added to that list can't be left without one. See db/syncTracking.ts.
    ...updatedAtMigrations(),
    // 0 for every existing category — nothing predating this feature was ever
    // meant to drop out of the new-todos banner (or its per-row dot). Same
    // naming convention as exclude_from_pin_suggestions above.
    'ALTER TABLE categories ADD COLUMN exclude_from_new_tasks_banner INTEGER NOT NULL DEFAULT 0',
    // 0 for every existing row — a quantity already on a row before this
    // column existed has always behaved as the user's own, so nothing
    // pre-existing starts getting cleared on the next finish. See
    // GroceryItem.quantityFromRecipe.
    'ALTER TABLE grocery_items ADD COLUMN quantity_from_recipe INTEGER NOT NULL DEFAULT 0',
    // '[]' for every existing recipe — a heading declared with nothing under it
    // is new state, not something any prior row could have had an opinion
    // about. See Recipe.emptySections.
    "ALTER TABLE recipes ADD COLUMN empty_sections TEXT NOT NULL DEFAULT '[]'",
    // '[]' for every existing recipe — no recipe written before this shipped
    // had its method as discrete steps rather than one blob in `notes`. See
    // Recipe.steps.
    "ALTER TABLE recipes ADD COLUMN steps TEXT NOT NULL DEFAULT '[]'",
    // '[]' for every existing template — a template that predates this asks
    // nothing beyond its anchor dates, which is exactly how it behaved. Items'
    // own `conditions` need no migration: `items` is a JSON blob, and
    // normalizeTemplateItem defaults the field for anything written before it.
    // See TaskTemplate.questions.
    "ALTER TABLE templates ADD COLUMN questions TEXT NOT NULL DEFAULT '[]'",
    // 0/NULL for every existing project — nothing before this shipped
    // recorded finishing a project as anything but archiving it. Independent
    // of `archived`: see Project.completed.
    'ALTER TABLE projects ADD COLUMN completed INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE projects ADD COLUMN completed_at TEXT',
    // NULL on every existing row, which is exactly what "just the title"
    // means — a rule written before this shipped says nothing else about the
    // task it adds, and the spawn still reads it that way. See
    // Task.followUpTaskDraft.
    'ALTER TABLE tasks ADD COLUMN extra_task_draft TEXT',
    // 0 for every existing row — a habit tracked before this shipped always
    // continued its streak on any same-day-or-cadence completion regardless
    // of time, which is exactly what 0 preserves. See Task.streakRequiresWindow.
    'ALTER TABLE tasks ADD COLUMN streak_requires_window INTEGER NOT NULL DEFAULT 0',
    // NULL for every existing template, which parseTemplateSchedule reads as
    // "never fires by itself" — so an install that upgrades into these columns
    // has exactly the templates it had, all of them tap-to-apply.
    // See TaskTemplate.schedule.
    'ALTER TABLE templates ADD COLUMN schedule TEXT',
    'ALTER TABLE templates ADD COLUMN schedule_last_fired_key TEXT',
    // '[]' at both levels — a price recorded before this shipped left no
    // observation behind it, and back-filling one from `last_price_minor`
    // would invent a history of exactly one that reads as a baseline. An
    // install that upgrades into these columns starts collecting on its next
    // trip and falls back to `last_price_minor` until it has any, which is
    // what it already did. See GroceryItem.priceHistory.
    "ALTER TABLE grocery_items ADD COLUMN price_history TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE grocery_item_shops ADD COLUMN price_history TEXT NOT NULL DEFAULT '[]'",
    // NULL on every existing row, and nothing backfills it: nobody has declined
    // a review task for a generator that didn't exist. It reads as "never
    // declined", which is the state that lets the first one appear. See
    // Project.reviewDeclinedAt for why this is a date rather than a boolean.
    'ALTER TABLE projects ADD COLUMN review_declined_at TEXT',
    // Which of the item's products the user wants. NULL on every existing row;
    // the one-time backfill below turns a legacy brand/variant pair into a
    // product and points this at it, so an install that upgrades into these
    // columns reads exactly as it did. See GroceryItem.preferredProductId.
    'ALTER TABLE grocery_items ADD COLUMN preferred_product_id TEXT',
    // The product you last got at this store, replacing the bare brand string
    // in the column beside it. NULL on every existing link, and nothing
    // backfills it: the old column recorded a brand *name*, and which of the
    // item's products that named is exactly what the app can't work out for a
    // row whose brand has since been edited. It reads as "we've never seen
    // which one came home here", which is the honest answer and the state
    // every link starts in anyway. See ItemShopLink.productId.
    'ALTER TABLE grocery_item_shops ADD COLUMN product_id TEXT',
    // The per-product negative claims, as a JSON map of product id → stamp.
    // '{}' on every existing link; the backfill below migrates a legacy
    // brand_unavailable_at onto the product it was actually about, which is
    // the whole point of keying them. See ItemShopLink.unavailableProductIds.
    "ALTER TABLE grocery_item_shops ADD COLUMN unavailable_product_ids TEXT NOT NULL DEFAULT '{}'",
    // One row per box, unique within the item — see the CREATE above and
    // ItemProduct in types. A migration rather than part of the CREATE for the
    // same reason idx_grocery_items_name_key is: a device that got the table
    // from an earlier build still picks the index up.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_grocery_item_products_key ON grocery_item_products(item_id, product_key)',
    // How the barcode source files the product, for aisleForProductCategory.
    // Null on every row cached before this shipped and deliberately never
    // backfilled — see GtinLookup.category.
    'ALTER TABLE gtin_lookups ADD COLUMN category TEXT',
    // NULL for every existing recipe — no opinion is exactly what a recipe
    // written before this shipped has. See Recipe.vote. Originally 'up'/
    // 'down'; the one-time backfill below rewrites those (and the old
    // favorite column) into the three-rung 'loved'/'liked'/'never' domain.
    'ALTER TABLE recipes ADD COLUMN vote TEXT',
    // NULL on every existing row — nobody has turned down a pantry check for a
    // generator that didn't exist, and NULL is what "never asked" means for
    // this column. See GroceryItem.pantryCheckDeclinedAt.
    'ALTER TABLE grocery_items ADD COLUMN pantry_check_declined_at TEXT',
    // The barcode on a box, NULL for every product named by hand. See
    // ItemProduct.gtin.
    'ALTER TABLE grocery_item_products ADD COLUMN gtin TEXT',
    // Partial, because a GTIN is globally unique where a product key is unique
    // only within its item — and because the overwhelming majority of rows
    // have no barcode, which a plain UNIQUE index would index anyway. SQLite
    // treats NULLs as distinct, so the WHERE clause is about size and intent
    // rather than correctness.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_grocery_item_products_gtin ON grocery_item_products(gtin) WHERE gtin IS NOT NULL',
    // Nobody has answered a question that didn't exist, so every existing row
    // starts at zero and reads as "never said" rather than as "never happens" —
    // see describeDisposalHistory, which renders nothing until something has
    // been answered. See GroceryItem.usedUpCount.
    'ALTER TABLE grocery_items ADD COLUMN used_up_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE grocery_items ADD COLUMN spoiled_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE grocery_items ADD COLUMN last_spoiled_at TEXT',
    // The pantry, per box rather than per item. NULL on every existing row is
    // exactly right and needs no backfill: a box nobody has said anything about
    // defers to its item, which is what every box did before these existed, so
    // an install upgrading into them reads precisely as it did yesterday. See
    // ItemProduct.onHandUntil for why there are four of these and not five.
    'ALTER TABLE grocery_item_products ADD COLUMN on_hand_until TEXT',
    'ALTER TABLE grocery_item_products ADD COLUMN expires_at TEXT',
    'ALTER TABLE grocery_item_products ADD COLUMN frozen_at TEXT',
    'ALTER TABLE grocery_item_products ADD COLUMN opened_at TEXT',
    // NULL on every existing row, and the backfill lives in useTaskStore's
    // initialize() rather than here: the value is the *local* day-of-month of
    // an ISO due date, and SQLite's strftime would read a stored 'Z' offset
    // as UTC and hand back the wrong day either side of midnight. NULL reads
    // as "no anchor captured", which getNextDueDate treats exactly as it
    // behaved before this column existed. See Task.recurrenceAnchorDay.
    'ALTER TABLE tasks ADD COLUMN recurrence_anchor_day INTEGER',
    // Which fields the Backfill screen (src/screens/BackfillScreen.tsx) has
    // been told not to ask about again, for this task specifically — "this
    // one genuinely doesn't need a time estimate" rather than "not right now"
    // (the latter is skippedIds, session-only, never persisted). '[]' on
    // every existing row reads as "hasn't been asked", which is correct: the
    // screen didn't exist before this.
    "ALTER TABLE tasks ADD COLUMN backfill_dismissed_fields TEXT NOT NULL DEFAULT '[]'",
    // How many units of a consumable a recurring task has left, and the four
    // numbers that decide when to ask for more. NULL on every existing row,
    // which reads as "not a supply task" — the state every task was in before
    // this column existed. See Task.supplyCount and src/utils/supply.ts.
    'ALTER TABLE tasks ADD COLUMN supply_count INTEGER',
    'ALTER TABLE tasks ADD COLUMN supply_unit TEXT',
    'ALTER TABLE tasks ADD COLUMN supply_refill_count INTEGER',
    // NOT NULL with a default, unlike its neighbours, because it is only ever
    // read alongside a non-null supply_count and "no threshold" is not a state
    // the feature has: a supply with nothing to compare against would never
    // ask for more. 1 is the floor the editor also enforces.
    'ALTER TABLE tasks ADD COLUMN supply_reorder_at INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE tasks ADD COLUMN supply_lead_days INTEGER',
    'ALTER TABLE tasks ADD COLUMN supply_declined_at_count INTEGER',
    'ALTER TABLE tasks ADD COLUMN supply_grocery_item_id TEXT',
    'ALTER TABLE tasks ADD COLUMN supply_on_order INTEGER',
    // Same mechanism as tasks.backfill_dismissed_fields above, for the
    // category-level fields (see src/utils/categoryBackfill.ts).
    "ALTER TABLE categories ADD COLUMN backfill_dismissed_fields TEXT NOT NULL DEFAULT '[]'",
    // Same mechanism again, for the project-level fields (see
    // src/utils/projectBackfill.ts).
    "ALTER TABLE projects ADD COLUMN backfill_dismissed_fields TEXT NOT NULL DEFAULT '[]'",
    // Who a task involves — see Task.personIds. An array on the row rather than
    // a join table because rows get copied constantly here (recurrence
    // successors, series members, chain steps, template instantiation) and a
    // JSON column rides `...effective` onto every one of them for free.
    "ALTER TABLE tasks ADD COLUMN person_ids TEXT NOT NULL DEFAULT '[]'",
    // Somebody you're waiting on (#2087). Null on every existing row.
    'ALTER TABLE tasks ADD COLUMN waiting_on_person_id TEXT',
    // Where the recurrence grid steps from once an occurrence has been pulled
    // forward off it (#1953). Null on every existing row, which reads as
    // "dueDate is still the anchor" — i.e. exactly what they all mean today.
    'ALTER TABLE tasks ADD COLUMN recurrence_anchor_date TEXT',
    // Nullable with no default, for cook_task's reason above: NULL is the third
    // state meaning "the user hasn't said, so the setting decides", and a
    // DEFAULT 0 would record every meal ever planned as an explicit "no shop
    // task" — the one value that suppresses the feature for ever after. See
    // MealPlanEntry.shopTask.
    'ALTER TABLE meal_plan_entries ADD COLUMN shop_task INTEGER',
    // Something to ask them about next time — see Person.askAbout. Appended
    // rather than added to the CREATE TABLE above, so an install that already
    // has the people table picks it up.
    "ALTER TABLE people ADD COLUMN ask_about TEXT NOT NULL DEFAULT ''",
    // `meal_plan_entries.person_ids` was "who a planned meal is for" (#2077).
    // The feature was removed and nothing reads or writes the column, so the
    // ALTER that used to sit here is gone and new installs never create it.
    // Installs that already ran it keep the column: it is NOT NULL DEFAULT
    // '[]', nothing selects it by name, and both the restore and the sync
    // apply path intersect incoming columns against the live schema
    // (`projectRow`), so the two shapes interoperate untouched.
    // When a person's cadence was last turned on — see Person.cadenceSetAt.
    // Null on every existing row, including everybody already opted in today;
    // those keep reading as "no cadence-set anchor" (the reach-out pass falls
    // back to its old immediate-due behavior for them) rather than being
    // silently re-dated to now.
    'ALTER TABLE people ADD COLUMN cadence_set_at TEXT',
    // The gift task's own opt-out, beside birthday_task_opt_out — see
    // Person.birthdayGiftTaskOptOut. Default 0 on every existing row, which
    // reads as "not opted out" and is correct: the generator itself ships off,
    // so no existing install sees a new task from this alone.
    'ALTER TABLE people ADD COLUMN birthday_gift_task_opt_out INTEGER NOT NULL DEFAULT 0',
    // Days before due_date a reminder fires, an alternative to a fixed
    // reminder_time the same way deadline_offset_days is to a fixed deadline
    // (see Task.reminderOffsetDays). Null on every existing row, which reads
    // as exactly the behaviour they already had — a reminder that tracks the
    // due date's own day.
    'ALTER TABLE tasks ADD COLUMN reminder_offset_days INTEGER',
    // Per-task counterpart to categories.exclude_from_pin_suggestions — see
    // Task.excludeFromSuggestions. Default 0 on every existing row, which
    // reads as "not opted out", the state every task was in before this
    // column existed.
    'ALTER TABLE tasks ADD COLUMN exclude_from_suggestions INTEGER NOT NULL DEFAULT 0',
    // Task.pinEachOccurrence: a recurring task whose successor starts pinned.
    // Default 0 on every existing row, the behaviour they all had.
    'ALTER TABLE tasks ADD COLUMN pin_each_occurrence INTEGER NOT NULL DEFAULT 0',
    // Same mechanism as tasks/categories/projects.backfill_dismissed_fields
    // above, for the Backfill screen's fourth pool — see
    // Person.backfillDismissedFields. Empty on every existing row, which reads
    // as "nothing has been declined yet" and is what every person was already
    // in before the screen could walk them.
    "ALTER TABLE people ADD COLUMN backfill_dismissed_fields TEXT NOT NULL DEFAULT '[]'",
    // Which PersonGroup this person belongs to — see Person.groupId. Null on
    // every existing row, which is exactly right: nobody was in a group
    // before this column existed, and a null reads the same as "ungrouped"
    // does anywhere else in the app.
    'ALTER TABLE people ADD COLUMN group_id TEXT',
    // How often one unit of a daily target falls due, in minutes — see
    // Task.quotaIntervalMinutes. Null on every existing row, which reads as
    // "the count is the primitive", exactly how every quota task worked
    // before this column existed.
    'ALTER TABLE tasks ADD COLUMN quota_interval_minutes INTEGER',
    // Whether a daily target nudges when each unit falls due — see
    // Task.quotaReminders. 0 on every existing row: a quota has always
    // surfaced on Today silently, and turning that into a notification for
    // tasks nobody asked to be nudged about would be the one way this lands
    // as a regression.
    'ALTER TABLE tasks ADD COLUMN quota_reminders INTEGER NOT NULL DEFAULT 0',
    // When today's run was started by hand, if it was — see
    // Task.quotaStartedAt. Null on every existing row and on every fresh
    // occurrence, which reads as "the window decides", the only behaviour
    // there has ever been.
    'ALTER TABLE tasks ADD COLUMN quota_started_at TEXT',
    // Which shopping list a row is on. Read only by the one-time migration that
    // moved membership into grocery_list_items below, and written by nothing
    // since — the same treatment in_catalog gets, because dropping a column
    // isn't this schema's migration style. See GroceryListEntry.
    'ALTER TABLE grocery_items ADD COLUMN list_id TEXT',
    // Which book on the shelf a recipe came out of — see Recipe.cookbookId.
    // Null on every existing row, and the one-time backfill below gathers the
    // ones that already carry a cookbook attribution as free text.
    'ALTER TABLE recipes ADD COLUMN cookbook_id TEXT',
    // Same reasoning as idx_grocery_shops_name_key: the no-two-spellings-of-one
    // -book guarantee belongs in SQLite, not in a store method a future call
    // site could go around. Keyed on title *and* author, so a shelf can hold
    // two different books called "Dinner" — see Cookbook.titleKey.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_cookbooks_title_key ON cookbooks(title_key)',
    // NULL on every existing row — nothing was a variety of anything before
    // varieties existed, so every item keeps matching recipe lines by its own
    // exact key alone. See GroceryItem.varietyOfKey.
    'ALTER TABLE grocery_items ADD COLUMN variety_of_key TEXT',
    // JSON array of the item's other names, NULL on every existing row (no
    // item had one before they existed). See GroceryItem.otherNames.
    'ALTER TABLE grocery_items ADD COLUMN other_names TEXT',
    // When the "turn off reminders for X" offer (see PostponeCheckBanner's
    // reach-out variant) was last declined by deferring past it — a lapsing
    // stamp, not a verdict, same shape as reach_out_declined_at beside it. See
    // Person.reachOutOfferDeclinedAt. Null on every existing row, which reads
    // as "never declined", the only state that could be true before this
    // column existed.
    'ALTER TABLE people ADD COLUMN reach_out_offer_declined_at TEXT',
    // A physical place the task is about — see Task.location in types/index.ts.
    'ALTER TABLE tasks ADD COLUMN location TEXT',
    // 0 for every existing row, and there is no better backfill available: a
    // task's past runs aren't recoverable from the tombstones (retention
    // purges them, and a run is a gap calculation rather than a count). 0
    // reads as "no record set yet", so an install upgrading into this column
    // starts measuring from whatever run it is on. See Task.priorBestStreak.
    'ALTER TABLE tasks ADD COLUMN prior_best_streak INTEGER NOT NULL DEFAULT 0',
    // Same mechanism as tasks/categories/projects/people.backfill_dismissed_fields
    // above, for the Backfill screen's item pool (variety, substitutes). Empty
    // on every existing row, which reads as "nothing dismissed yet" — the only
    // honest state before this column existed. See GroceryItem.backfillDismissedFields.
    "ALTER TABLE grocery_items ADD COLUMN backfill_dismissed_fields TEXT NOT NULL DEFAULT '[]'",
    // Opts a daily target out of hiding on Today while it's on pace — see
    // Task.quotaAlwaysVisible. 0 on every existing row: a quota task has
    // always hidden while on pace, and this column only ever turns that off.
    'ALTER TABLE tasks ADD COLUMN quota_always_visible INTEGER NOT NULL DEFAULT 0',
    // Whether a water target task's count follows the food log's water target
    // (Task.followWaterTarget). 0 on every existing row: a target has always
    // been the number it was typed as.
    'ALTER TABLE tasks ADD COLUMN follow_water_target INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing row — the review deck has never answered for one,
    // which is exactly what "no answer to keep quiet" means for this column.
    // See GroceryItem.pantryReviewedAt.
    'ALTER TABLE grocery_items ADD COLUMN pantry_reviewed_at TEXT',
    // NULL on every existing stack, which is the honest reading: a stack that
    // predates this column was scoped by its children and stays that way. Only
    // a stack built from a project's own screen gets an id here, so it can sit
    // on that project's page before it has any members. See TaskGroup.projectId.
    'ALTER TABLE task_groups ADD COLUMN project_id TEXT',
    // Unread and never written now that the List project type is gone. It stays
    // because SQLite can't cheaply drop a column; a row that was a list is an
    // ordinary ongoing project.
    "ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'project'",
    // The one statement here that isn't an ADD COLUMN. 'opaque' is gone from
    // ReceiptStyle, and a store that prints prices without item names is now a
    // store whose receipt can't be read: 'none', not 'itemized'. Left to
    // rowToShop's fallback they would come back as 'itemized' and the sheet
    // would offer to spend a request reading paper with nothing on it to match.
    // Idempotent like the ALTERs around it, so it costs a no-op UPDATE on every
    // later launch rather than needing a schema version to guard it, and it
    // runs before the sync triggers are installed (below) so it stays a local
    // repair on each device rather than a change to push.
    "UPDATE grocery_shops SET receipt_style = 'none' WHERE receipt_style = 'opaque'",
    // Empty on a session already in flight when the app upgrades into this
    // column: what its earlier steps cost was never recorded, and inventing a
    // figure for them would put a made-up number into Stats on the very first
    // session anyone sees. It logs from the step it's on. See
    // FocusSession.stepLog.
    "ALTER TABLE focus_sessions ADD COLUMN step_log TEXT NOT NULL DEFAULT '[]'",
    // Every read of the log is "the recent ones", newest first — the Stats
    // sections all cut by date — so the end date is the index. A migration
    // rather than part of the CREATE for the usual reason: a device that got
    // the table from an earlier build still picks the index up.
    'CREATE INDEX IF NOT EXISTS idx_focus_session_log_ended ON focus_session_log(ended_at)',
    'CREATE INDEX IF NOT EXISTS idx_unattended_log_at ON unattended_log(at)',
    'CREATE INDEX IF NOT EXISTS idx_error_log_at ON error_log(at)',
    // See Project.ongoing — a running list with no finish line, so the
    // "Mark Complete" banner never offers itself for it.
    'ALTER TABLE projects ADD COLUMN ongoing INTEGER NOT NULL DEFAULT 0',
    // Whether reminder_time is a wall-clock reading that follows the device
    // across timezones, or a fixed instant — see Task.reminderTimeAnchor.
    // Defaults to 'wallClock' on every existing row, which is what a bare
    // reminder_time has always behaved like (it just didn't track a
    // timezone change before now). See #1205.
    "ALTER TABLE tasks ADD COLUMN reminder_time_anchor TEXT DEFAULT 'wallClock'",
    // The UTC offset in effect at reminder_time's own moment when it was
    // last set — see Task.reminderUtcOffsetMinutes. Null on every existing
    // row, since no offset was ever captured before this column existed;
    // reanchorWallClockReminders (useTaskStore.ts) skips a null rather than
    // guessing one, so an existing reminder keeps behaving exactly as it
    // does today until the user next edits it. See #1205.
    'ALTER TABLE tasks ADD COLUMN reminder_utc_offset_minutes INTEGER',
    // 'day' on every existing row, which is what every daily target has always
    // counted across. The column only ever adds the weekly kind (see
    // Task.quotaPeriod), so an install upgrading into it reads exactly as it did.
    "ALTER TABLE tasks ADD COLUMN quota_period TEXT NOT NULL DEFAULT 'day'",
    "ALTER TABLE tasks ADD COLUMN rotation_enabled INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE tasks ADD COLUMN rotation_items TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE tasks ADD COLUMN rotation_log TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE tasks ADD COLUMN rotation_period_start TEXT",
    "ALTER TABLE tasks ADD COLUMN rotation_last_done TEXT NOT NULL DEFAULT '{}'",
    // 'positive' on every existing row, which is what every task in the app has
    // always been: something to do. The column only ever adds the opposite kind
    // (see Task.polarity), so an install upgrading into it reads exactly as it
    // did.
    "ALTER TABLE tasks ADD COLUMN polarity TEXT NOT NULL DEFAULT 'positive'",
    // 0/NULL on every existing row — no task that predates this column has ever
    // had a slip logged against it, which is exactly what those mean. See
    // Task.slipCount, and slipsToday() for why the pair travels together.
    'ALTER TABLE tasks ADD COLUMN slip_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN slip_date TEXT',
    // NULL on every existing row, which is "no allowance": the first slip of a
    // day fails it, as it always has. See Task.slipAllowance.
    'ALTER TABLE tasks ADD COLUMN slip_allowance INTEGER',
    // Null for every existing row: nothing completed before this shipped was
    // marked as done by someone else. See Task.doneByOtherAt.
    'ALTER TABLE tasks ADD COLUMN done_by_other_at TEXT',
    // NULL on every existing row, which is exactly "not a health-target task" —
    // the pair travels together and neither means anything alone (see
    // hasHealthTarget). No default, because a target nobody set is not a target
    // of zero.
    'ALTER TABLE tasks ADD COLUMN health_metric TEXT',
    'ALTER TABLE tasks ADD COLUMN health_target INTEGER',
    // Task.healthFollowGoal. 0 on every existing row: a target has always been
    // the number typed into the task.
    'ALTER TABLE tasks ADD COLUMN health_follow_goal INTEGER NOT NULL DEFAULT 0',
    // 0 on every existing row, deliberately: nominating a project as somewhere
    // to look for weekend plans is a statement nobody has made yet, and
    // backfilling it true would have the weekend nudge quoting projects at
    // people who never picked one. Same reasoning as nudge_opt_in above.
    // See Project.weekendSource.
    'ALTER TABLE projects ADD COLUMN weekend_source INTEGER NOT NULL DEFAULT 0',
    // 0 on every existing row: a follow-up task rule written before this shipped
    // added one every Nth completion regardless of what was still outstanding,
    // and backfilling it true would quietly stop rules firing for people who
    // never asked for that. See Task.followUpTaskOneAtATime.
    'ALTER TABLE tasks ADD COLUMN extra_task_one_at_a_time INTEGER NOT NULL DEFAULT 0',
    // 0 on every existing row: no rule written before this fires at the end of
    // a repeat. See Task.followUpTaskAtEnd.
    'ALTER TABLE tasks ADD COLUMN extra_task_at_end INTEGER NOT NULL DEFAULT 0',
    // Task.weatherWait: the kind of day a one-off task is waiting for. Null on every
    // existing row, which is the state they all had.
    'ALTER TABLE tasks ADD COLUMN weather_wait TEXT',
    // Task.waitForSeriesEnd: hold this task until a repeating blocker's last occurrence is done.
    'ALTER TABLE tasks ADD COLUMN wait_for_series_end INTEGER NOT NULL DEFAULT 0',
    // Null on every existing row: nothing is planned until someone plans it.
    // See Task.rotationPlan.
    'ALTER TABLE tasks ADD COLUMN rotation_plan TEXT',
    // Null on every existing row — none of them were spawned by the rule.
    // See Task.followUpTaskSourceTitle.
    'ALTER TABLE tasks ADD COLUMN extra_task_source_title TEXT',
    // Null on every existing row: a project is a trip only once somebody says
    // it is, and there is nothing to infer it from — no title reading, no
    // reading of `kind` (see Project.awayStart for why not). Deliberately new
    // columns rather than reviving `target_start_date`, which stays unread:
    // that field meant "a target to start by" and these mean "the days I am
    // not here", and quietly changing what a column means for every install
    // that already has one is the kind of thing a comment cannot undo.
    'ALTER TABLE projects ADD COLUMN away_start TEXT',
    'ALTER TABLE projects ADD COLUMN away_end TEXT',
    // 0 on every existing row, for the reason nudge_opt_in and weekend_source
    // are: letting a trip switch vacation mode is a statement nobody has made
    // yet, and backfilling it true would hide tasks for people who never asked.
    // See Project.awayPauses.
    'ALTER TABLE projects ADD COLUMN away_pauses INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE projects ADD COLUMN away_pause_declined_for TEXT',
    // 0 on every existing row: a template's anchors mean "days away" only once
    // somebody says so, and there is nothing to infer it from (see
    // TaskTemplate.anchorsAreAway for why a fromDates question is not that
    // signal). An install upgrading into it reads exactly as it did.
    'ALTER TABLE templates ADD COLUMN anchors_are_away INTEGER NOT NULL DEFAULT 0',
    // Null on every existing row. See Project.destination.
    'ALTER TABLE projects ADD COLUMN destination TEXT',
    // Null on every existing row: a trip has a shopping list only once somebody
    // nominates one, and an existing away list has nothing saying which trip it
    // belongs to. See Project.awayListId.
    'ALTER TABLE projects ADD COLUMN away_list_id TEXT',
    'ALTER TABLE projects ADD COLUMN away_list_declined_for TEXT',
    // Null on every existing row: nothing is paused until somebody pauses it.
    // See Project.pausedUntil.
    'ALTER TABLE projects ADD COLUMN paused_until TEXT',
    // Null on every existing row. See Person.location.
    'ALTER TABLE people ADD COLUMN location TEXT',
    // Null on every existing row. See Person.faxNumber.
    'ALTER TABLE people ADD COLUMN fax_number TEXT',
    // Null on every existing row. See Person.address.
    'ALTER TABLE people ADD COLUMN address TEXT',
    // Person.pinned. Default 0 on every existing row: nobody starts pinned.
    'ALTER TABLE people ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
    // Person.dates: a person's other dates (an anniversary, the day you met), as
    // a JSON list. Empty on every existing row.
    "ALTER TABLE people ADD COLUMN dates TEXT NOT NULL DEFAULT '[]'",
    // Null on every existing row: a completion timer is something a task opts
    // into, not something to infer. See Task.completionTimerMinutes.
    'ALTER TABLE tasks ADD COLUMN completion_timer_minutes INTEGER',
    // Null on every existing row, same reasoning as completion_timer_minutes
    // above: writing to Health is an opt-in a task doesn't have until someone
    // sets it. Superseded by log_health_metric/log_health_amount below, which
    // generalized this from water-only to any nutrient — kept on the schema
    // and read as a fallback in rowToTask, since dropping a column an
    // existing row's data lives in would lose that row's setting on upgrade.
    'ALTER TABLE tasks ADD COLUMN log_water_ml INTEGER',
    // MedicationLog.strength: what one counted unit contained when the dose was
    // taken. Null on every existing row, which reads as no strength stated.
    'ALTER TABLE medication_logs ADD COLUMN strength_amount REAL',
    'ALTER TABLE medication_logs ADD COLUMN strength_unit TEXT',
    // Freeform, non-symptom context ("vacation", "big deadline") — see
    // MoodLog.contextTags. Same shape as symptoms minus severity.
    "ALTER TABLE mood_logs ADD COLUMN context_tags TEXT NOT NULL DEFAULT '[]'",
    // MoodLog.dream. Null on every existing row: no entry has a dream until one is written.
    'ALTER TABLE mood_logs ADD COLUMN dream TEXT',
    // MoodLog.change: worse / same / better than the previous entry. Null on every existing row (never asked).
    'ALTER TABLE mood_logs ADD COLUMN mood_change TEXT',
    // Null on every existing row, and null is the honest reading: a food nobody
    // has looked up has unknown nutrition, which is a different thing from a
    // food with none. Nullable rather than defaulting to '{}' for that reason —
    // an empty panel would read as known-and-blank. See GroceryItem.nutrition
    // and FoodNutrition.amounts.
    'ALTER TABLE grocery_items ADD COLUMN nutrition TEXT',
    // The same column on a box rather than on the catalog row, and the one that
    // a barcode's label panel lands in. See ItemProduct.nutrition.
    'ALTER TABLE grocery_item_products ADD COLUMN nutrition TEXT',
    // What the barcode source said the product is made of, so a code already in
    // the cache doesn't have to be asked again to get it. Null on every row
    // cached before this shipped and deliberately never backfilled, exactly as
    // the category column above is — a hit never expires, so filling these in
    // would mean re-asking the network about every barcode ever scanned. See
    // GtinLookup.nutrition.
    'ALTER TABLE gtin_lookups ADD COLUMN nutrition TEXT',
    // 0 on every existing stack, so the first Today render after upgrading
    // treats each one that's on the list as newly arrived and collapses it
    // once. That's the same one-time flattening task_groups_collapsed_default
    // did above, and it's the honest reading: nothing recorded whether these
    // stacks were on Today before now. See TaskGroup.onToday.
    'ALTER TABLE task_groups ADD COLUMN on_today INTEGER NOT NULL DEFAULT 0',
    // Nullable with no default, for cook_task's reason: NULL is the third state
    // meaning "the user hasn't said, so the setting decides", and a DEFAULT 0
    // would record every meal ever planned as an explicit "never ask me about
    // this one". See MealPlanEntry.logMeal.
    'ALTER TABLE meal_plan_entries ADD COLUMN log_meal INTEGER',
    // Hand-set position within the day, one number space across every meal
    // slot — see FoodLogEntry.sortOrder.
    'ALTER TABLE food_logs ADD COLUMN sort_order REAL NOT NULL DEFAULT 0',
    // 0 on every existing row, which is the only honest reading: nothing
    // recorded who named a row before this column, and defaulting to 1 would
    // queue the whole catalog up to be renamed. Only the scan path writes it,
    // and only for a name it proposed and the user left alone — see
    // GroceryItem.nameFromScan.
    'ALTER TABLE grocery_items ADD COLUMN name_from_scan INTEGER NOT NULL DEFAULT 0',
    // Same mechanism as tasks/categories/projects/people/grocery_items'
    // backfill_dismissed_fields above, for the Backfill screen's recipe pool
    // (servings, cook time, prep time). Empty on every existing row, which
    // reads as "nothing dismissed yet" — the only honest state before this
    // column existed. See Recipe.backfillDismissedFields.
    "ALTER TABLE recipes ADD COLUMN backfill_dismissed_fields TEXT NOT NULL DEFAULT '[]'",
    // NULL for every existing recipe, which is the honest reading: nothing
    // before this ever weighed a finished dish, and there is no figure to
    // derive one from. REAL rather than INTEGER because a scaled cooking
    // divides on the way in — a 1,450g double batch stores 725. See
    // Recipe.cookedWeightG.
    'ALTER TABLE recipes ADD COLUMN cooked_weight_g REAL',
    // NULL for every existing container, same as the recipe column above and
    // for the same reason: nothing before this weighed one, and there is no
    // figure to derive one from. See Leftover.weightG.
    'ALTER TABLE leftovers ADD COLUMN weight_g REAL',
    // NULL until someone looks the container up: unknown is not an empty panel,
    // the reason grocery_items.nutrition is nullable too. See Leftover.nutrition.
    'ALTER TABLE leftovers ADD COLUMN nutrition TEXT',
    // Generalizes log_water_ml (still on the schema below, read as a fallback
    // in rowToTask for rows written before this) from "water only" to any
    // NutrientKey. NULL on every existing row; a row that already had
    // log_water_ml set keeps working via that fallback rather than losing the
    // setting on upgrade. See Task.logHealthMetric / Task.logHealthAmount.
    'ALTER TABLE tasks ADD COLUMN log_health_metric TEXT',
    'ALTER TABLE tasks ADD COLUMN log_health_amount REAL',
    // What failing this task costs, in blocked-app minutes, and when it counts
    // as failed. NULL on every existing row, which is the feature being off —
    // see Task.penaltyMinutes for why one column carries both the switch and
    // the size. penalty_fired_at is per-occurrence and never copied onto a
    // successor, so a recurring task can fail again tomorrow.
    'ALTER TABLE tasks ADD COLUMN penalty_minutes INTEGER',
    'ALTER TABLE tasks ADD COLUMN penalty_cutoff_time TEXT',
    'ALTER TABLE tasks ADD COLUMN penalty_fired_at TEXT',
    // Beside it, and per-occurrence for its reason: the charge given back.
    'ALTER TABLE tasks ADD COLUMN penalty_credited_at TEXT',
    // The other direction from the three above: not what failing costs, but
    // what has to be done before the apps unblock at all. 0 on every existing
    // row, which is the feature being off. See Task.gatesApps.
    'ALTER TABLE tasks ADD COLUMN gates_apps INTEGER NOT NULL DEFAULT 0',
    // The aisles a store sells from. NULL on every existing row, which is the
    // feature being off: a store nobody has scoped sells everything, exactly as
    // every store did before this column. Deliberately nullable rather than
    // defaulting to '[]', because an empty list would have to read as "sells
    // nothing". See Shop.aisles.
    'ALTER TABLE grocery_shops ADD COLUMN aisles TEXT',
    // What completing this task writes to the medication log. NULL on every
    // existing row, which is the feature being off — the same one-column-
    // carries-both-the-switch-and-the-value shape log_health_metric above
    // uses. See Task.medicationName and MedicationLog.
    'ALTER TABLE tasks ADD COLUMN medication_name TEXT',
    'ALTER TABLE tasks ADD COLUMN medication_amount REAL',
    'ALTER TABLE tasks ADD COLUMN medication_unit TEXT',
    // grocery_list_items is keyed (item_id, list_id), so list_id is the
    // trailing column of that index and nothing can seek on it alone — every
    // read of "what is on this list" was a full scan of the membership table,
    // which grows with catalog size times number of lists.
    'CREATE INDEX IF NOT EXISTS idx_grocery_list_items_list ON grocery_list_items(list_id)',
    // NULL on every existing row, which reads as "never marked reviewed" —
    // the state that lets the review task keep appearing exactly as it always
    // has. See Project.reviewedAt.
    'ALTER TABLE projects ADD COLUMN reviewed_at TEXT',
    // When the row was ticked into the cart, NULL while unchecked and on rows
    // ticked before this existed (which read as "unknown age", never stale).
    // See GroceryListEntry.checkedAt.
    'ALTER TABLE grocery_list_items ADD COLUMN checked_at TEXT',
    // 0 on every existing row: nothing is pinned. See GroceryListEntry.pinned.
    'ALTER TABLE grocery_list_items ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
    // Null on every existing row: a completion timer with no note falls back
    // to the generic notification body. See Task.completionTimerNote.
    'ALTER TABLE tasks ADD COLUMN completion_timer_note TEXT',
    // Null on every existing row: the notification when a completion timer
    // ends falls back to the generic body. See Task.completionTimerEndNote.
    'ALTER TABLE tasks ADD COLUMN completion_timer_end_note TEXT',
    // Null on every existing row: no completion timer is running until one is
    // started. See Task.completionTimerStartedAt.
    'ALTER TABLE tasks ADD COLUMN completion_timer_started_at TEXT',
    // Which meal slot completing this task logs to the food log. NULL on
    // every existing row, which is the feature being off. See Task.logMealSlot.
    'ALTER TABLE tasks ADD COLUMN log_meal_slot TEXT',
    // Null on every existing row, and null is the honest answer for them: the
    // estimate that stood when a task was timed was never recorded before
    // this, so nothing can be said about how those guesses compared. See
    // Task.estimateBeforeTiming.
    'ALTER TABLE tasks ADD COLUMN estimate_before_timing INTEGER',
    // Null on every existing row: nothing before this recorded when a wait on
    // a person started. See Task.waitingOnPersonSince.
    'ALTER TABLE tasks ADD COLUMN waiting_on_person_since TEXT',
    // Null on every existing row: nobody has swiped away a follow-up nudge
    // yet. See Task.waitingFollowUpDeclinedAt.
    'ALTER TABLE tasks ADD COLUMN waiting_follow_up_declined_at TEXT',
    // 0 on a session already in flight when the app upgrades into this column
    // — it started under whatever Settings said before the setup sheet had
    // its own override, which is exactly what false means here. See
    // FocusSession.hideTimers.
    'ALTER TABLE focus_sessions ADD COLUMN hide_timers INTEGER NOT NULL DEFAULT 0',
    // False on every existing recipe: the Up Next shelf is empty until
    // someone adds to it. See Recipe.upNext/upNextOrder.
    'ALTER TABLE recipes ADD COLUMN up_next INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE recipes ADD COLUMN up_next_order INTEGER NOT NULL DEFAULT 0',
    // Null on every existing row: a project has no default task category
    // until somebody nominates one. See Project.defaultTaskCategory.
    'ALTER TABLE projects ADD COLUMN default_task_category TEXT',
    // Priority, difficulty and estimate new tasks in the project start with (JSON). See Project.taskDefaults.
    'ALTER TABLE projects ADD COLUMN task_defaults TEXT',
    // The other alternative to a fixed reminder_time, mutually exclusive with
    // reminder_offset_days — see Task.reminderTracksVisibility. 0 on every
    // existing row, which reads as exactly the behaviour they already had: a
    // reminder that doesn't track visibility at all.
    'ALTER TABLE tasks ADD COLUMN reminder_tracks_visibility INTEGER NOT NULL DEFAULT 0',
    // 'individual' on every existing row: a business marker is new, and every
    // person entered before it existed was a person. See Person.kind.
    "ALTER TABLE people ADD COLUMN kind TEXT NOT NULL DEFAULT 'individual'",
    // Null on every existing row: a yearly rule's month, previously never
    // stored, always fell out of whatever month dueDate happened to be in.
    // See Task.recurrenceMonth.
    'ALTER TABLE tasks ADD COLUMN recurrence_month INTEGER',
    // Empty on every existing row: a task waited on one thing at most until
    // this. See Task.blockedByIds.
    "ALTER TABLE tasks ADD COLUMN blocked_by_ids TEXT NOT NULL DEFAULT '[]'",
    // Empty and off on every existing row: no question offered options, and no
    // answer set a trip's departure. See Task.deliverableOptions/SetsAway.
    "ALTER TABLE tasks ADD COLUMN deliverable_options TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE tasks ADD COLUMN deliverable_sets_away INTEGER NOT NULL DEFAULT 0',
    // Null on every existing row: no wait has named its own follow-up day
    // yet. See Task.followUpOn.
    'ALTER TABLE tasks ADD COLUMN follow_up_on TEXT',
    // A project names nobody, keeps no links and works in any order until
    // somebody says otherwise. See Project.personIds/links/inOrder.
    "ALTER TABLE projects ADD COLUMN person_ids TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE projects ADD COLUMN links TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE projects ADD COLUMN in_order INTEGER NOT NULL DEFAULT 0',
    // Unread and never written, like projects.kind above (it only served lists).
    'ALTER TABLE projects ADD COLUMN show_checked INTEGER NOT NULL DEFAULT 0',
    // Off on every existing project and section: the next task shows, as it
    // always has. See Project.hideNextStep / TaskGroup.hideNextStep.
    'ALTER TABLE projects ADD COLUMN hide_next_step INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE task_groups ADD COLUMN hide_next_step INTEGER NOT NULL DEFAULT 0',
    // Off on every existing section: none is hidden. See TaskGroup.done.
    'ALTER TABLE task_groups ADD COLUMN done INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing project: no event. See Project.eventDate.
    'ALTER TABLE projects ADD COLUMN event_date TEXT',
    // Where the destination geocoded to; null until the trip page looks it up.
    // See Project.destinationLatitude.
    'ALTER TABLE projects ADD COLUMN destination_latitude REAL',
    'ALTER TABLE projects ADD COLUMN destination_longitude REAL',
    // Off on every existing section. See TaskGroup.checklist.
    'ALTER TABLE task_groups ADD COLUMN checklist INTEGER NOT NULL DEFAULT 0',
    // Empty on every existing recipe: a method heading declared ahead of any
    // step is new. See Recipe.emptyStepSections.
    "ALTER TABLE recipes ADD COLUMN empty_step_sections TEXT NOT NULL DEFAULT '[]'",
    // NULL on every existing reward: priced in coins only. See Reward.priceMinor.
    'ALTER TABLE rewards ADD COLUMN price_minor INTEGER',
    // Off on every existing reward: dollar prices were never taxed. See Reward.taxable.
    'ALTER TABLE rewards ADD COLUMN taxable INTEGER NOT NULL DEFAULT 0',
    // Nullable with no default, for log_meal's reason: NULL is "the setting
    // decides", and a DEFAULT 0 would record every meal ever planned as having
    // declined a freezer reminder. See MealPlanEntry.thawTask.
    'ALTER TABLE meal_plan_entries ADD COLUMN thaw_task INTEGER',
    // Null on every existing row: no follow-up task written before this
    // carried a pointer back to its parent's live occurrence, only the title
    // snapshot in extra_task_source_title. See Task.followUpTaskSourceId.
    'ALTER TABLE tasks ADD COLUMN extra_task_source_id TEXT',
    // Null on every existing entry, which is the truth: nothing kept the panel
    // an unfiled database food was measured against before this, so those
    // entries stay rename-only. See FoodLogEntry.sourcePanel.
    'ALTER TABLE food_logs ADD COLUMN source_panel TEXT',
    // Set on an entry the MCP server logged, which cannot reach Health itself:
    // the phone writes it on its next foreground and clears the flag. Off on
    // every existing row, so nothing already in the log is ever written. See
    // FoodLogEntry.healthWritePending.
    'ALTER TABLE food_logs ADD COLUMN health_write_pending INTEGER NOT NULL DEFAULT 0',
    // When a held entry is let go to Health without a confirm, null on an entry
    // that is not held, which is every existing row. See
    // FoodLogEntry.healthHeldUntil.
    'ALTER TABLE food_logs ADD COLUMN health_held_until TEXT',
    // Off on every existing box: each one was named as a brand, and "Freeze
    // some" is what makes the first unnamed one. See ItemProduct.isPortion.
    'ALTER TABLE grocery_item_products ADD COLUMN is_portion INTEGER NOT NULL DEFAULT 0',
    // The calendar server's id beside a meal's and a deadline's device event id
    // (#2950), null until that event's next write reads one. Device-local in
    // sync like the ids beside them, and in backups, which is what they are
    // for: a restore on a new phone finds the old phone's events by them rather
    // than writing each one again. See utils/calendarEventLink.ts.
    'ALTER TABLE meal_plan_entries ADD COLUMN calendar_event_external_id TEXT',
    'ALTER TABLE tasks ADD COLUMN calendar_event_external_id TEXT',
    // The same beside a time block's id, so a restored backup's task finds its
    // block again instead of dropping the pointer. See Task.timeBlockExternalId.
    'ALTER TABLE tasks ADD COLUMN time_block_external_id TEXT',
    // And beside a completion event's, so reopening a task on a restored phone
    // still deletes the old phone's event. See Task.completionCalendarEventExternalId.
    'ALTER TABLE tasks ADD COLUMN completion_calendar_event_external_id TEXT',
    // A store's own aisle walk (#2938). NULL on every existing row, which is
    // every store following the usual order exactly as it did before this
    // column. Nullable rather than '[]' for the reason `aisles` is: an empty
    // list is not a state, and NULL is what "no order of its own" reads as.
    // A whole-row column like the rest of grocery_shops, so it syncs and is
    // backed up with no list to add it to. See Shop.aisleOrder.
    'ALTER TABLE grocery_shops ADD COLUMN aisle_order TEXT',
    // Whether a group's members are nudged one at a time instead of as one row
    // — see PersonGroup.catchUpSeparately. 0 on every existing row: every group
    // has always been one candidate.
    'ALTER TABLE person_groups ADD COLUMN catch_up_separately INTEGER NOT NULL DEFAULT 0',
    // NULL on every existing row: no task had a bounty before this. See
    // Task.bountyPushes.
    'ALTER TABLE tasks ADD COLUMN bounty_pushes INTEGER',
    // NULL on every existing row: never rated, which earns exactly what every
    // task did before the column. See Task.difficulty.
    'ALTER TABLE tasks ADD COLUMN difficulty TEXT',
    // NULL on every existing row: the app's own entry, about a task, with
    // nothing to revert. See UnattendedActor, UnattendedSubject and
    // UnattendedRevert.
    'ALTER TABLE unattended_log ADD COLUMN actor TEXT',
    'ALTER TABLE unattended_log ADD COLUMN subject TEXT',
    'ALTER TABLE unattended_log ADD COLUMN revert_json TEXT',
    // NULL on every existing row: not part of a confirmed agent call. See
    // UnattendedEntry.batchId.
    'ALTER TABLE unattended_log ADD COLUMN batch_id TEXT',
    // NULL on every existing row: an entry about a task, or one with no row to
    // read back. See UnattendedEntry.recordId.
    'ALTER TABLE unattended_log ADD COLUMN record_id TEXT',
    // NULL on every existing row: shown whatever any question is answered.
    // JSON `{ taskId, answers }`. See Task.answerGate.
    'ALTER TABLE tasks ADD COLUMN answer_gate TEXT',
    // NULL on every existing row: an answer recorded with no reasoning. See
    // Task.deliverableWhy / deliverableRevisitIf.
    'ALTER TABLE tasks ADD COLUMN deliverable_why TEXT',
    'ALTER TABLE tasks ADD COLUMN deliverable_revisit_if TEXT',
    // NULL on every existing row: no gap between purchases has been measured
    // yet. See GroceryItem.purchaseIntervalDays.
    'ALTER TABLE grocery_items ADD COLUMN purchase_interval_days REAL',
    // 'create' on every existing row: each was a request for a new event. See
    // CalendarRequest.action, and targetRequestId / changes beside it.
    "ALTER TABLE calendar_requests ADD COLUMN action TEXT NOT NULL DEFAULT 'create'",
    'ALTER TABLE calendar_requests ADD COLUMN target_request_id TEXT',
    'ALTER TABLE calendar_requests ADD COLUMN changes TEXT',
    // 'event' on every existing row. See CalendarRequest.kind: the two task
    // kinds name a task and carry their numbers in payload.
    "ALTER TABLE calendar_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'event'",
    'ALTER TABLE calendar_requests ADD COLUMN task_id TEXT',
    'ALTER TABLE calendar_requests ADD COLUMN payload TEXT',
    // A window bound that follows the sun ("sunset-30"). NULL on every
    // existing row: a clock time stays a clock time. See Task.windowStartSun.
    'ALTER TABLE tasks ADD COLUMN window_start_sun TEXT',
    'ALTER TABLE tasks ADD COLUMN window_end_sun TEXT',
    // 'skip' / 'move' for an occurrence the rule lands on a holiday; NULL on
    // every existing row, which happens anyway. See Task.recurrenceHolidays.
    'ALTER TABLE tasks ADD COLUMN recurrence_holidays TEXT',
    // LEGACY, unread since meters were removed: a one-off due at a meter
    // reading ("every 5,000 miles"). Kept declared because the migration list
    // is append-only and a column can't be dropped.
    'ALTER TABLE tasks ADD COLUMN meter_name TEXT',
    'ALTER TABLE tasks ADD COLUMN meter_unit TEXT',
    'ALTER TABLE tasks ADD COLUMN meter_every REAL',
    'ALTER TABLE tasks ADD COLUMN meter_due_at REAL',
    'ALTER TABLE tasks ADD COLUMN meter_limit_months INTEGER',
    'ALTER TABLE tasks ADD COLUMN meter_held_until TEXT',
    // LEGACY, unread since the rain skip was removed: a threshold for skipping
    // an occurrence after rain. Kept declared because the migration list is
    // append-only and a column can't be dropped.
    'ALTER TABLE tasks ADD COLUMN rain_skip_mm REAL',
    'ALTER TABLE tasks ADD COLUMN rain_skipped_on TEXT',
    // Ramp up a daily or weekly target (Task.quotaRampStep and friends). NULL
    // on every existing row, which never ramps; hits start at 0.
    'ALTER TABLE tasks ADD COLUMN quota_ramp_step INTEGER',
    'ALTER TABLE tasks ADD COLUMN quota_ramp_every INTEGER',
    'ALTER TABLE tasks ADD COLUMN quota_ramp_goal INTEGER',
    'ALTER TABLE tasks ADD COLUMN quota_ramp_hits INTEGER NOT NULL DEFAULT 0',
    // 0 on every existing row, which keeps the streak counting periods in a
    // row. See Task.streakCountsUnits.
    'ALTER TABLE tasks ADD COLUMN streak_counts_units INTEGER NOT NULL DEFAULT 0',
    // 0 on every existing row: coins are paid when the target is reached, as
    // before the column. See Task.coinsPerTap.
    'ALTER TABLE tasks ADD COLUMN coins_per_tap INTEGER NOT NULL DEFAULT 0',
    // The saved meal completing this task logs straight to the food log. NULL on
    // every existing row, which is the feature being off. See Task.logSavedMealId.
    'ALTER TABLE tasks ADD COLUMN log_saved_meal_id TEXT',
    // Task.logMealSlotByTime: 0 on every existing row, which is the slot staying fixed.
    'ALTER TABLE tasks ADD COLUMN log_meal_slot_by_time INTEGER NOT NULL DEFAULT 0',
    // Task.quotaPlaceIds: JSON array of saved-place ids a daily target's reminders
    // are limited to. '[]' on every existing row, which is reminders anywhere.
    "ALTER TABLE tasks ADD COLUMN quota_place_ids TEXT NOT NULL DEFAULT '[]'",
    // Task.gateGroupId: the group of apps a gate task holds. NULL on every
    // existing row, which is the gate setting's own group, as before.
    'ALTER TABLE tasks ADD COLUMN gate_group_id TEXT',
    // The task whose completion wrote this entry, so un-completing it can take
    // the entry back. NULL on every row but those. See FoodLogEntry.taskId.
    'ALTER TABLE food_logs ADD COLUMN task_id TEXT',
    // The saved meal an entry was logged as part of, and the name it had then.
    // NULL on every existing entry. See FoodLogEntry.savedMealId.
    'ALTER TABLE food_logs ADD COLUMN saved_meal_id TEXT',
    'ALTER TABLE food_logs ADD COLUMN saved_meal_name TEXT',
    // LEGACY, unread since the decision look-back was removed: the answered
    // row a "How did it turn out?" task looked back on. Kept declared for the
    // same reason as the meter columns.
    'ALTER TABLE tasks ADD COLUMN review_of_task_id TEXT',
    // Null on every existing entry: all of them were open when written. See
    // JournalEntry.openOn.
    'ALTER TABLE journal_entries ADD COLUMN open_on TEXT',
    // JournalEntry.tags / JournalEntry.personIds: JSON arrays of strings.
    'ALTER TABLE journal_entries ADD COLUMN tags TEXT',
    'ALTER TABLE journal_entries ADD COLUMN person_ids TEXT',
    // JournalEntry.photos: a JSON array of file names, device-local (syncTracking.ts).
    'ALTER TABLE journal_entries ADD COLUMN photos TEXT',
    // Off on every existing project: Today keeps its category sections until
    // a project asks for a band of its own. See Project.groupOnToday.
    'ALTER TABLE projects ADD COLUMN group_on_today INTEGER NOT NULL DEFAULT 0',
    // Off on every existing project: the page stays a list. See Project.boardView.
    'ALTER TABLE projects ADD COLUMN board_view INTEGER NOT NULL DEFAULT 0',
    // Null on every existing reward: none guards a habit. See Reward.guardsTaskId.
    'ALTER TABLE rewards ADD COLUMN guards_task_id TEXT',
    // Null on every existing reward: none is limited. See Reward.claimEveryDays.
    'ALTER TABLE rewards ADD COLUMN claim_every_days INTEGER',
    'ALTER TABLE rewards ADD COLUMN glyph TEXT',
    // Null on every existing reward: logging food asks about none. See Reward.foodWords.
    'ALTER TABLE rewards ADD COLUMN food_words TEXT',
    // Null on every existing unlock: all of today's work counts. See RewardUnlock.ignoreAfter.
    'ALTER TABLE reward_unlocks ADD COLUMN ignore_after TEXT',
    // Null on every existing unlock: none blocks apps while locked. See RewardUnlock.blockGroupId.
    'ALTER TABLE reward_unlocks ADD COLUMN block_group_id TEXT',
    // What a folded-away row's natural key was when it folded (see addAlias), so a
    // later edit that changes it is told from a stale copy of the same row.
    'ALTER TABLE sync_aliases ADD COLUMN loser_key TEXT',
    // JSON { categories, stackIds, projectIds }, null on every existing unlock: nothing is left out. See RewardUnlock.ignoreList.
    'ALTER TABLE reward_unlocks ADD COLUMN ignore_list TEXT',
    // JSON { from, fields }, null on every existing unlock: no change is waiting. See RewardUnlock.pendingChange.
    'ALTER TABLE reward_unlocks ADD COLUMN pending_change TEXT',
    // Null on every existing row: no row has had a second recipe fold into it
    // yet. See GroceryItem.recipeSources.
    'ALTER TABLE grocery_items ADD COLUMN recipe_sources TEXT',
    // JSON array of one-off replacements for one planned meal, '[]' on every
    // existing entry: none has replaced a line yet. See MealPlanEntry.recipeOverrides.
    "ALTER TABLE meal_plan_entries ADD COLUMN recipe_overrides TEXT NOT NULL DEFAULT '[]'",
    // Which of two "either one" items this cooking used. See MealPlanEntry.itemPicks.
    "ALTER TABLE meal_plan_entries ADD COLUMN item_picks TEXT NOT NULL DEFAULT '[]'",
    // The same answer kept on the dish it measured. See FoodLogEntry.itemPicks.
    "ALTER TABLE food_logs ADD COLUMN item_picks TEXT NOT NULL DEFAULT '[]'",
    // Null on every existing item: nobody has filed one, so the name's guess
    // applies. See GroceryItem.foodKinds.
    'ALTER TABLE grocery_items ADD COLUMN food_kinds TEXT',
    // JSON array of placeholders filled from the kitchen, '[]' on every existing
    // recipe. See Recipe.blanks.
    "ALTER TABLE recipes ADD COLUMN blanks TEXT NOT NULL DEFAULT '[]'",
    // Workouts (docs/arch/workouts.md). A custom exercise's name is unique, so
    // two devices creating "Cable fly" offline fold into one row; an override
    // of a built-in leaves name_key null and takes no part.
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_exercises_name_key ON exercises(name_key) WHERE name_key IS NOT NULL',
    'CREATE INDEX IF NOT EXISTS idx_workout_sessions_started ON workout_sessions(started_at)',
    'CREATE INDEX IF NOT EXISTS idx_workout_sets_session ON workout_sets(session_id)',
    'CREATE INDEX IF NOT EXISTS idx_workout_sets_exercise ON workout_sets(exercise_id, completed_at)',
    // Task.workoutRoutineId: the routine "Start workout" on the task opens. NULL
    // on every existing row, which is a task with no workout.
    'ALTER TABLE tasks ADD COLUMN workout_routine_id TEXT',
    // Task.workoutProgramId: the program whose next routine "Workout" on the
    // task starts. NULL on every existing row.
    'ALTER TABLE tasks ADD COLUMN workout_program_id TEXT',
    // Task.generatedReadyAt: when the thing a generated task asks for was seen
    // to be done. NULL on every existing row, which reads as not done yet.
    'ALTER TABLE tasks ADD COLUMN generated_ready_at TEXT',
    // WorkoutRoutine.groupName / archived: the Routines tab's headings and its
    // Archived section. NULL and 0 on every existing row, which reads as ungrouped and live.
    'ALTER TABLE workout_routines ADD COLUMN group_name TEXT',
    'ALTER TABLE workout_routines ADD COLUMN archived INTEGER NOT NULL DEFAULT 0',
    // Exercise.otherNames: other names a person knows an exercise by, as a JSON
    // array. '[]' on every existing row, which reads as none.
    "ALTER TABLE exercises ADD COLUMN other_names TEXT NOT NULL DEFAULT '[]'",
    // Task.quotaRestAfterLog and Task.quotaLoggedDayKey: a weekly target that
    // steps aside for the rest of the day once a log puts it on pace. 0 / NULL
    // on every existing row, which reads as the pace rule it always had.
    'ALTER TABLE tasks ADD COLUMN quota_rest_after_log INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN quota_logged_day_key TEXT',
    // Task.quotaTapTimes: when each unit of the current period was logged, as a JSON
    // array of ISO instants. NULL on every existing row, which reads as none recorded.
    'ALTER TABLE tasks ADD COLUMN quota_tap_times TEXT',
    // Task.medicationExtras: further medicines the task records beside
    // medication_name, as a JSON array. NULL on every existing row, which reads
    // as none.
    'ALTER TABLE tasks ADD COLUMN medication_extras TEXT',
    // Task.attachments: a JSON array of { name, kind, title }; null when there are none.
    'ALTER TABLE tasks ADD COLUMN attachments TEXT',
    // Task.reminderPlaceId / reminderPlaceOn: a reminder at a saved place.
    'ALTER TABLE tasks ADD COLUMN reminder_place_id TEXT',
    'ALTER TABLE tasks ADD COLUMN reminder_place_on TEXT',
    'ALTER TABLE cookware ADD COLUMN kind TEXT',
    // WorkoutSession.measuredOnWatch: the Apple Watch measured the workout and
    // saves it to Health itself. 0 on every existing row, none of which a
    // watch session measured (phase 9 is the first that does).
    'ALTER TABLE workout_sessions ADD COLUMN measured_on_watch INTEGER NOT NULL DEFAULT 0',
    // WorkoutSession.timesEdited: somebody changed the session's times. 0 on
    // every existing row, which nothing reads until a watch's copy arrives for
    // it, and none can be waiting for one from before phase 9.
    'ALTER TABLE workout_sessions ADD COLUMN times_edited INTEGER NOT NULL DEFAULT 0',
    // WorkoutSession.gymId: the gym it was done at. NULL on every existing
    // session, which is one with no gym chosen.
    'ALTER TABLE workout_sessions ADD COLUMN gym_id TEXT',
    // Task.slotIn: NULL on every existing row, which follows its category, and
    // every category starts at 0, so nothing waits until someone says so.
    'ALTER TABLE tasks ADD COLUMN slot_in INTEGER',
    'ALTER TABLE tasks ADD COLUMN slot_decided_on TEXT',
    'ALTER TABLE tasks ADD COLUMN slot_waiting_since TEXT',
    'ALTER TABLE categories ADD COLUMN slot_in INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE exercises ADD COLUMN dumbbells INTEGER',
    'ALTER TABLE exercises ADD COLUMN load_entry TEXT',
    // Off on every existing project and section: nothing reads as a list until
    // somebody turns it on. Deliberately new columns rather than reviving
    // projects.kind, whose leftover 'list' values predate this and were never
    // a decision made about this feature. See Project.list / TaskGroup.keepsTasks.
    'ALTER TABLE projects ADD COLUMN is_list INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE task_groups ADD COLUMN keeps_tasks INTEGER NOT NULL DEFAULT 0',
    // Off on every existing template, so none starts making lists. See
    // TaskTemplate.list.
    'ALTER TABLE templates ADD COLUMN is_list INTEGER NOT NULL DEFAULT 0',
    // Routine and program history. NULL on every existing routine, program and
    // session: a routine with no version yet reads as one implicit first
    // version, and a workout with none is counted against the version in
    // effect when it started (routineVersions.ts).
    'ALTER TABLE workout_routines ADD COLUMN current_version_id TEXT',
    'ALTER TABLE workout_programs ADD COLUMN current_version_id TEXT',
    'ALTER TABLE workout_sessions ADD COLUMN routine_version_id TEXT',
    // WorkoutSession.restOverrides: rests set per exercise mid-workout, JSON. NULL on a workout that set none.
    'ALTER TABLE workout_sessions ADD COLUMN rest_overrides TEXT',
    // WorkoutSession.progressionOverrides: a progression scheme set per exercise mid-workout where the routine can't take it, JSON. NULL on a workout that set none.
    'ALTER TABLE workout_sessions ADD COLUMN progression_overrides TEXT',
    // WorkoutSession.bodyweightKg: the body weight read from Health when the workout started. NULL on every existing
    // workout, which has no bodyweight figure (none is backfilled), and on one started with no Health reading.
    'ALTER TABLE workout_sessions ADD COLUMN bodyweight_kg REAL',
    // Exercise.bodyweightFraction: the share of body weight a movement moves. NULL on every existing exercise, which uses
    // the library's figure (or 1 for a custom one).
    'ALTER TABLE exercises ADD COLUMN bodyweight_fraction REAL',
    'CREATE INDEX IF NOT EXISTS idx_workout_routine_versions_routine ON workout_routine_versions(routine_id)',
    'CREATE INDEX IF NOT EXISTS idx_workout_program_versions_program ON workout_program_versions(program_id)',
    // Task.mission: NULL on every existing row, which is no mission.
    'ALTER TABLE tasks ADD COLUMN mission TEXT',
    // Task.alarmSound: NULL on every existing row, which rings with the default.
    'ALTER TABLE tasks ADD COLUMN alarm_sound TEXT',
    // Alarm.soundPool / soundRolledAt: NULL on every existing alarm, which has no pool.
    // Task.alarmSoundPool: NULL on every existing row, which has no pool.
    'ALTER TABLE tasks ADD COLUMN alarm_sound_pool TEXT',
    'ALTER TABLE alarms ADD COLUMN sound_pool TEXT',
    'ALTER TABLE alarms ADD COLUMN sound_rolled_at TEXT',
    // Alarm.savedFocusId: NULL on every existing alarm, which starts no focus session.
    'ALTER TABLE alarms ADD COLUMN saved_focus_id TEXT',
    // Alarm.skippedOn: the one date a repeating alarm skips ("Skip today"), YYYY-MM-DD. NULL for none.
    'ALTER TABLE alarms ADD COLUMN skipped_on TEXT',
    'ALTER TABLE alarms ADD COLUMN message TEXT',
    // Task.alarmLink / alarmLinkLeavesOpen: NULL and 0 on every existing row,
    // which is no linked alarm.
    'ALTER TABLE tasks ADD COLUMN alarm_link TEXT',
    'ALTER TABLE tasks ADD COLUMN alarm_link_leaves_open INTEGER NOT NULL DEFAULT 0',
    // Task.templateId: NULL on every existing row, which is no linked template.
    'ALTER TABLE tasks ADD COLUMN template_id TEXT',
    // CoinEntry.saved: 0 on every existing entry, which put nothing into and
    // took nothing out of the savings for a goal.
    'ALTER TABLE coin_entries ADD COLUMN saved INTEGER NOT NULL DEFAULT 0',
    // CoinEntry.streakBonus: 0 on every existing entry, which counts its whole
    // amount as work in an unlock's share.
    'ALTER TABLE coin_entries ADD COLUMN streak_bonus INTEGER NOT NULL DEFAULT 0',
    // Gym.dumbbells (lightest, heaviest, step; kg of one dumbbell): all NULL on
    // every existing gym, which is a rack nobody described.
    'ALTER TABLE gyms ADD COLUMN dumbbell_min_kg REAL',
    'ALTER TABLE gyms ADD COLUMN dumbbell_max_kg REAL',
    'ALTER TABLE gyms ADD COLUMN dumbbell_step_kg REAL',
    // Task.experimentId: NULL on every existing row, which is no linked experiment.
    'ALTER TABLE tasks ADD COLUMN experiment_id TEXT',
    // How many seconds a tap on one of a daily target's nudges counts down
    // (a 20/20/20 eye break's 20) — see Task.quotaCountdownSeconds. Null on
    // every existing row: a nudge has only ever opened Today.
    'ALTER TABLE tasks ADD COLUMN quota_countdown_seconds INTEGER',
    // Task.logSavedMealServings: NULL on every existing row, which logs the saved meal once.
    'ALTER TABLE tasks ADD COLUMN log_saved_meal_servings REAL',
    // Task.medicationChecklistSeen: a JSON array of medicine keys; NULL on every existing row, which is not a medicines checklist.
    'ALTER TABLE tasks ADD COLUMN medication_checklist_seen TEXT',
    // Experiment.days: NULL on every existing experiment, which already has its
    // last day, so the planned length is never read.
    'ALTER TABLE experiments ADD COLUMN days INTEGER',
    // Experiment.startedAt: NULL on every existing experiment, so its whole first day counts.
    'ALTER TABLE experiments ADD COLUMN started_at TEXT',
    // Experiment.photoAngles and Experiment.photos: NULL on every existing
    // experiment, which tracks no photos. `photos` is device-local.
    'ALTER TABLE experiments ADD COLUMN photo_angles TEXT',
    'ALTER TABLE experiments ADD COLUMN photos TEXT',
    // exercises.parts and workout_sets.parts: a complex's plan and one round's figures, JSON (`ComplexPart[]`).
    // NULL on every existing row, which is every exercise and set that isn't a complex.
    'ALTER TABLE exercises ADD COLUMN parts TEXT',
    'ALTER TABLE workout_sets ADD COLUMN parts TEXT',
    // WorkoutSession.repTargetOverrides: the rep range a Rep range or Linear progression reads for an exercise whose routine item has none, JSON. NULL on a workout that set none.
    'ALTER TABLE workout_sessions ADD COLUMN rep_target_overrides TEXT',
    // Category.color: NULL on every existing row, which takes its color from its
    // place in the order until one is picked (`categoryColorOf`).
    'ALTER TABLE categories ADD COLUMN color TEXT',
    // ProjectCategory.color: NULL on every existing row, which takes its color from
    // its place in the order (`projectCategoryColorOf`).
    'ALTER TABLE project_categories ADD COLUMN color TEXT',
    // Category.icon: NULL on every existing row, which keeps its emoji (or the folder).
    'ALTER TABLE categories ADD COLUMN icon TEXT',
  ];
  // Asking SQLite for a table's columns once is cheaper than handing it every
  // ALTER for that table and catching the duplicate-column error, and by the
  // second launch every one of them is a duplicate. The statement's own text
  // is the only thing consulted, so a migration this can't read (anything but
  // a plain ADD COLUMN) is simply run and allowed to fail exactly as before.
  const columnsOf = new Map<string, Set<string>>();
  const hasColumn = (table: string, column: string): boolean => {
    let columns = columnsOf.get(table);
    if (!columns) {
      // Empty for a table that doesn't exist, which lands on the ALTER and its
      // catch below — the same path that case took before.
      columns = new Set(
        db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`).map(r => r.name)
      );
      columnsOf.set(table, columns);
    }
    return columns.has(column);
  };
  for (const sql of migrations) {
    const addColumn = /^ALTER TABLE (\w+) ADD COLUMN (\w+)\b/.exec(sql);
    if (addColumn && hasColumn(addColumn[1], addColumn[2])) continue;
    try {
      db.runSync(sql);
      // So a column this pass just added isn't re-read from a stale set if the
      // list ever names it twice.
      if (addColumn) columnsOf.get(addColumn[1])?.add(addColumn[2]);
    } catch (_) { /* column already exists */ }
  }

  // Change tracking for multi-device sync. Ordered deliberately: the columns
  // exist by now (above), the backfill runs while there are still no triggers
  // to fire, and only then are the triggers installed — so stamping every
  // pre-existing row costs one UPDATE per table rather than one per row.
  for (const sql of backfillStatements()) {
    try { db.runSync(sql); } catch (_) { /* table predates this install */ }
  }
  // The reinstall drops and recreates every trigger (so an edited body reaches
  // an install holding the old one), which is ~350 statements written to the
  // schema on each cold start. Skipped while the text it would run is what was
  // last installed here and every trigger is still present; the backfill above
  // stays unconditional, since it is an index lookup that touches no rows.
  const signature = installSignature();
  const triggersPresent = db.getFirstSync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%\\_sync\\_%' ESCAPE '\\'"
  )?.n ?? 0;
  const trackingCurrent =
    dbGetSetting(SYNC_INSTALL_SIGNATURE_KEY) === signature &&
    triggersPresent >= SYNC_TRACKED_TABLES.length * SYNC_TRIGGERS_PER_TABLE;
  if (!trackingCurrent) {
    for (const sql of installStatements()) {
      try { db.runSync(sql); } catch (_) { /* trigger or index already current */ }
    }
    dbSetSetting(SYNC_INSTALL_SIGNATURE_KEY, signature);
  }
  try { dbPruneSyncDeletions(); } catch (_) { /* nothing to prune */ }

  // After the triggers, so the moved dreams are stamped and travel to peers.
  migrateMoodDreams();

  // The five task backfills below are behind one flag, the same shape every
  // other one-time migration in this function uses. They are a no-op in rows
  // written from the second launch on, but not in cost: none of the columns
  // they test is indexed, so each is a full scan of `tasks` on every cold
  // start. The flag is what makes "a no-op after the first run" true of the
  // work as well as of the result.
  if (dbGetSetting('task_backfill_seen_generated_done') !== '1') {
    // Backfill seen_at for tasks that predate the "new" dot feature so they
    // don't all light up as new the moment this ships — treat them as already
    // seen as of their creation. New rows always insert with seen_at set, so
    // this only ever touches legacy rows and is a no-op after the first run.
    try { db.runSync('UPDATE tasks SET seen_at = created_at WHERE seen_at IS NULL'); } catch (_) {}

    // Backfill generated_kind/generated_source_id from the three per-generator
    // columns they replaced, same shape as the seen_at backfill above: guarded on
    // the new column being NULL, so it touches only legacy rows and is a no-op
    // from the second launch onwards. Nothing writes the old columns any more, so
    // a row that misses this pass would read as a task nobody generated — the
    // meal would spawn a second cook task, and the first would stop being
    // rewritten when the meal moved.
    for (const [kind, column] of [
      ['mealCook', 'meal_entry_id'],
      ['groceryUseUp', 'grocery_item_id'],
      ['leftoverUseUp', 'leftover_id'],
    ] as const) {
      try {
        db.runSync(
          `UPDATE tasks SET generated_kind = ?, generated_source_id = ${column}
           WHERE generated_kind IS NULL AND ${column} IS NOT NULL`,
          [kind]
        );
      } catch (_) { /* column never existed on this install */ }
    }
    // The nudge had no back-pointer at all: it was recognised by its link, which
    // is what `hasLiveMealPlanNudgeTask` used to match on. Anything carrying that
    // link is what the old check would have counted, so this preserves the
    // dedupe rule exactly — including for a task the user happened to write with
    // the same link, which the old rule also counted.
    try {
      db.runSync(
        `UPDATE tasks SET generated_kind = 'mealPlanNudge'
         WHERE generated_kind IS NULL AND link_url = 'dundundun://mealplan'`
      );
    } catch (_) {}
    dbSetSetting('task_backfill_seen_generated_done', '1');
  }

  // One-time migration: populate categories table from legacy category_registry
  // setting. Behind a flag rather than "the table is empty": nothing removes the
  // registry, so deleting every category brought the legacy ones back at the
  // next launch, under new ids that then synced out.
  if (dbGetSetting('category_registry_migration_done') !== '1') {
    const catCount = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM categories')?.n ?? 0;
    if (catCount === 0) {
      const registry = dbGetCategoryRegistry();
      for (const name of registry) {
        try {
          db.runSync('INSERT OR IGNORE INTO categories (id, name) VALUES (?, ?)', [generateId(), name]);
        } catch (_) {}
      }
    }
    dbSetSetting('category_registry_migration_done', '1');
  }

  // One-time migration: projects previously stored a category name drawn from
  // the shared task-category pool (see `categories` table). Now that projects
  // have their own separate category pool, seed project_categories with
  // whatever names existing projects were already using so they don't lose
  // their assignment.
  // Behind a flag for the same reason, and so an install with no project
  // categories doesn't scan every project on each launch.
  if (dbGetSetting('project_categories_seed_done') !== '1') {
    const projCatCount = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM project_categories')?.n ?? 0;
    if (projCatCount === 0) {
      const rows = db.getAllSync<{ category: string }>(
        "SELECT DISTINCT category FROM projects WHERE category IS NOT NULL AND category != ''"
      );
      rows.forEach((row, i) => {
        try { db.runSync('INSERT OR IGNORE INTO project_categories (id, name, sort_order) VALUES (?, ?, ?)', [generateId(), row.category, i + 1]); } catch (_) {}
      });
    }
    dbSetSetting('project_categories_seed_done', '1');
  }

  // One-time move of each rule's day marks out of its rule list into
  // rule_day_marks, so a mark spent before the upgrade still counts after it
  // and a rule isn't judged twice that day.
  if (dbGetSetting('rule_day_marks_backfill_done') !== '1') {
    for (const [key, list] of RULE_MARK_SETTING_KEYS) {
      let rules: unknown;
      try { rules = JSON.parse(dbGetSetting(key) ?? 'null'); } catch (_) { rules = null; }
      if (!Array.isArray(rules)) continue;
      for (const rule of rules) {
        if (!rule || typeof rule !== 'object' || typeof rule.id !== 'string') continue;
        if (typeof rule.lastFiredDayKey === 'string') dbSpendRuleMark(list, rule.id, 'fired', rule.lastFiredDayKey);
        if (typeof rule.lastAheadDayKey === 'string') dbSpendRuleMark(list, rule.id, 'ahead', rule.lastAheadDayKey);
      }
    }
    dbSetSetting('rule_day_marks_backfill_done', '1');
  }

  // One-time copy of each rule list out of its JSON settings row into `rules`.
  // Device-local flag on purpose: every device copies its own JSON, and each
  // row keeps the stamp of the list it came from, so a device that upgrades
  // later, holding an older copy, can't beat an edit made since.
  if (dbGetSetting('rule_rows_migration_done') !== '1') {
    copyRuleListsFromSettings();
    dbSetSetting('rule_rows_migration_done', '1');
  }

  // One-time cleanup: the cookbook index feature was removed, so its table is
  // dropped from installs that still have it. Its sync triggers go with it.
  if (dbGetSetting('cookbook_index_table_dropped_done') !== '1') {
    try { db.runSync('DROP TABLE IF EXISTS cookbook_index_entries'); } catch (_) {}
    dbSetSetting('cookbook_index_table_dropped_done', '1');
  }

  // One-time cleanup: meters and saved views were removed, so their tables are
  // dropped from installs that still have them, sync triggers included.
  if (dbGetSetting('meters_views_tables_dropped_done') !== '1') {
    try { db.runSync('DROP TABLE IF EXISTS meter_readings'); } catch (_) {}
    try { db.runSync('DROP TABLE IF EXISTS saved_views'); } catch (_) {}
    dbSetSetting('meters_views_tables_dropped_done', '1');
  }

  // One-time cleanup: restaurant dish ratings were removed, so their table is
  // dropped from installs that still have it, sync triggers included. Any photo
  // files are left where they are: nothing reads that folder now.
  if (dbGetSetting('dish_ratings_table_dropped_done') !== '1') {
    try { db.runSync('DROP TABLE IF EXISTS dish_ratings'); } catch (_) {}
    dbSetSetting('dish_ratings_table_dropped_done', '1');
  }

  // One-time cleanup: Activity entries an agent wrote about a medicine or a
  // symptom used its name as the title. That log syncs through iCloud, which
  // the records themselves are withheld from, so the old rows get the titles
  // `agentLedger.ts` gives them now. A normal restamping write, so it travels.
  if (dbGetSetting('private_activity_titles_done') !== '1') {
    db.runSync(
      `UPDATE unattended_log SET title = 'Medication'
        WHERE actor = 'agent' AND subject = 'medication' AND title NOT IN ('Medication', 'Medication dose')`
    );
    db.runSync(
      `UPDATE unattended_log SET title = 'Symptom details'
        WHERE actor = 'agent' AND subject = 'mood' AND title NOT IN ('Mood log', 'Mood check-in', 'Symptom details')
          AND title NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`
    );
    dbSetSetting('private_activity_titles_done', '1');
  }

  // The same cleanup for foods, which kept their names as titles a while longer.
  if (dbGetSetting('private_food_activity_titles_done') !== '1') {
    db.runSync(
      `UPDATE unattended_log SET title = 'Food log'
        WHERE actor = 'agent' AND subject = 'food' AND title NOT IN ('Food log', 'Food log targets', 'Saved meal')`
    );
    dbSetSetting('private_food_activity_titles_done', '1');
  }

  // One-time cleanup: the YNAB integration was removed. Its open generated
  // tasks are deleted (nothing would ever update or close them), a finished one
  // stays as plain history with the generator link cleared, and its settings
  // rows go. Without this, a row naming a generator that no longer exists would
  // reach code that looks the kind up. The keychain token is cleared separately
  // (`removeLegacyYnabToken`).
  if (dbGetSetting('ynab_removed_done') !== '1') {
    try {
      db.runSync(`DELETE FROM tasks WHERE generated_kind = 'ynab' AND completed = 0`);
      db.runSync(`UPDATE tasks SET generated_kind = NULL, generated_source_id = NULL WHERE generated_kind = 'ynab'`);
    } catch (_) {}
    for (const key of [
      'ynabTasks', 'ynabTaskCategory', 'ynabOverspentTasks', 'ynabGroceryBudget', 'ynabPlanId',
      'ynabGroceryCategoryId', 'ynabQueueLastDayKey', 'ynabOverspentDeclined',
    ]) {
      try { dbDeleteSetting(key); } catch (_) {}
    }
    dbSetSetting('ynab_removed_done', '1');
  }

  // One-time migration: give existing categories a stable sort_order (their
  // prior alphabetical position) so introducing manual reordering doesn't
  // reshuffle everyone's existing category list.
  if (dbGetSetting('category_sort_order_migration_done') !== '1') {
    const rows = db.getAllSync<{ id: string }>('SELECT id FROM categories ORDER BY name ASC');
    rows.forEach((row, i) => {
      try { db.runSync('UPDATE categories SET sort_order = ? WHERE id = ?', [i + 1, row.id]); } catch (_) {}
    });
    dbSetSetting('category_sort_order_migration_done', '1');
  }

  // One-time migration: an item's brand/variant pair becomes a real product
  // row, and the item points at it.
  //
  // Every install that had ever set either field arrives here with exactly one
  // box named, which is precisely what the old two-string model could hold —
  // so this changes nothing on screen. It just gives that box an identity, so
  // the next one you try is a second row rather than an overwrite.
  //
  // Guarded on a settings flag rather than on the table being empty: a user who
  // adds products, deletes them all and relaunches must not have their old
  // brand resurrected. (The flag is deliberately absent from SYNCED_SETTING_KEYS
  // — sending it to a device that hasn't run this would skip the migration
  // there permanently.)
  if (dbGetSetting('grocery_products_migration_done') !== '1') {
    const legacy = db.getAllSync<{ id: string; brand: string | null; variant: string | null }>(
      `SELECT id, brand, variant FROM grocery_items
        WHERE (brand IS NOT NULL AND brand != '') OR (variant IS NOT NULL AND variant != '')`
    );
    for (const row of legacy) {
      try {
        const productKey = productKeyFor(row.brand, row.variant);
        if (!productKey) continue;
        const productId = generateId();
        db.runSync(
          `INSERT OR IGNORE INTO grocery_item_products
             (id, item_id, brand, variant, product_key, rating, note, purchase_count, last_purchased_at, created_at)
           VALUES (?,?,?,?,?,NULL,'',0,NULL,?)`,
          [productId, row.id, row.brand ?? null, row.variant ?? null, productKey, new Date().toISOString()]
        );
        db.runSync('UPDATE grocery_items SET preferred_product_id = ? WHERE id = ?', [productId, row.id]);
        // The store-side evidence follows the same box. A link's legacy brand
        // string is only safe to read as "this product" when it still matches
        // what the item asks for — an item whose brand was edited since left
        // that column naming something that is no longer any product of this
        // item, and the honest reading of it is then "we don't know which one".
        if (row.brand) {
          db.runSync(
            'UPDATE grocery_item_shops SET product_id = ? WHERE item_id = ? AND brand = ?',
            [productId, row.id, row.brand]
          );
        }
        // The negative claims, keyed to the product they were actually about —
        // the whole reason unavailable_product_ids is a map. Per link because
        // each carries its own stamp, which is the part that makes a claim
        // weighable rather than permanent.
        const claims = db.getAllSync<{ shop_id: string; brand_unavailable_at: string }>(
          `SELECT shop_id, brand_unavailable_at FROM grocery_item_shops
            WHERE item_id = ? AND brand_unavailable_at IS NOT NULL`,
          [row.id]
        );
        for (const claim of claims) {
          db.runSync(
            'UPDATE grocery_item_shops SET unavailable_product_ids = ? WHERE item_id = ? AND shop_id = ?',
            [JSON.stringify({ [productId]: claim.brand_unavailable_at }), row.id, claim.shop_id]
          );
        }
      } catch (_) { /* a column this install never had */ }
    }
    dbSetSetting('grocery_products_migration_done', '1');
  }

  // One-time migration: membership moves off grocery_items and into
  // grocery_list_items, so a row can be in two trolleys at once (see
  // GroceryListEntry). Every row currently on a list gets an entry carrying the
  // checked/sort_order/choice_group it already had, filed under the list its
  // (short-lived) list_id named — '' for the home list, which is every row on
  // any install that has ever shipped.
  //
  // The item's own four columns are deliberately left exactly as they are: they
  // are the home entry's mirror from here on, and for a home row this migration
  // is therefore a no-op on them. A row that was on an *away* list has its
  // on_list cleared instead, because those columns now answer for home alone and
  // it isn't on it.
  if (dbGetSetting('grocery_list_items_migration_done') !== '1') {
    try {
      db.runSync(
        `INSERT OR IGNORE INTO grocery_list_items
           (item_id, list_id, checked, sort_order, choice_group, added_at)
         SELECT id, COALESCE(list_id, ''), checked, sort_order, choice_group,
                COALESCE(last_added_at, created_at)
           FROM grocery_items WHERE on_list = 1`
      );
      db.runSync(
        `UPDATE grocery_items SET on_list = 0, checked = 0, choice_group = NULL
          WHERE on_list = 1 AND list_id IS NOT NULL AND list_id != ''`
      );
    } catch (_) { /* a column this install never had */ }
    dbSetSetting('grocery_list_items_migration_done', '1');
  }

  // One-time: a row already checked when `checked_at` arrived has no tick time.
  // Stamp it with now, so a cart left over from before the update is named stale
  // six hours after it, rather than never. Rows are unchecked or stamped from
  // here on (`dbSetGroceryListEntry`), so this needs to run once.
  if (dbGetSetting('grocery_checked_at_backfill_done') !== '1') {
    try {
      db.runSync(
        'UPDATE grocery_list_items SET checked_at = ? WHERE checked = 1 AND checked_at IS NULL',
        [new Date().toISOString()]
      );
    } catch (_) { /* a column this install never had */ }
    dbSetSetting('grocery_checked_at_backfill_done', '1');
  }

  // One-time migration: collapse all existing task groups by default.
  if (dbGetSetting('task_groups_collapsed_default_done') !== '1') {
    try { db.runSync('UPDATE task_groups SET collapsed = 1'); } catch (_) {}
    dbSetSetting('task_groups_collapsed_default_done', '1');
  }

  // One-time migration: introducing the XXS bucket at effort=1 shifts every
  // existing preset (previously XS=1..XL=5) up by one, so XS=2..XL=6. Bump
  // stored values so old tasks/templates keep their original size.
  if (dbGetSetting('effort_xxs_migration_done') !== '1') {
    try { db.runSync('UPDATE tasks SET effort = effort + 1 WHERE effort >= 1'); } catch (_) {}
    const templateRows = db.getAllSync<{ id: string; items: string }>('SELECT id, items FROM templates');
    for (const row of templateRows) {
      try {
        const items = JSON.parse(row.items ?? '[]') as Array<Record<string, unknown>>;
        let changed = false;
        const shifted = items.map(item => {
          const e = item.effort as number | undefined;
          if (typeof e === 'number' && e >= 1) { changed = true; return { ...item, effort: e + 1 }; }
          return item;
        });
        if (changed) db.runSync('UPDATE templates SET items = ? WHERE id = ?', [JSON.stringify(shifted), row.id]);
      } catch (_) {}
    }
    dbSetSetting('effort_xxs_migration_done', '1');
  }

  // One-time migration: the "focus" feature was renamed to "pin" — carry
  // over any tasks that were focused into the new pinned column. The old
  // focused column is left in place, unused, rather than dropped.
  if (dbGetSetting('pinned_backfill_from_focused_done') !== '1') {
    try { db.runSync('UPDATE tasks SET pinned = focused WHERE focused = 1'); } catch (_) {}
    dbSetSetting('pinned_backfill_from_focused_done', '1');
  }

  // One-time migration: a stack now owns its members' category (see
  // applyGroupCategory in useTaskStore), but until this shipped only tasks
  // created *inside* a stack inherited it — anything dragged or bulk-grouped
  // in kept whatever it had. Bring existing members in line so the rule holds
  // for the stacks that already exist, not just the ones made from here on.
  //
  // Live rows only. A completed occurrence is history: it was finished under
  // the category it had at the time, and the Logbook and the by-category
  // stats should keep saying so. That matches every other stack cascade,
  // which is roster-scoped for the same reason.
  if (dbGetSetting('stack_category_ownership_backfill_done') !== '1') {
    try {
      db.runSync(`
        UPDATE tasks SET category = (
          SELECT category FROM task_groups WHERE task_groups.id = tasks.group_id
        )
        WHERE group_id IS NOT NULL
          AND completed = 0
          AND EXISTS (SELECT 1 FROM task_groups WHERE task_groups.id = tasks.group_id)
      `);
    } catch (_) {}
    dbSetSetting('stack_category_ownership_backfill_done', '1');
  }

  // One-time migration: the recipe box's separate favorite star was folded
  // into the vote/rating scale, which grew from two rungs to three (see
  // Recipe.vote, RecipeVote). An explicit vote wins outright — 'up' becomes
  // 'loved' and 'down' becomes 'never', regardless of favorite — and a
  // favorite with no vote at all becomes 'liked', the closest reading of a
  // plain star. The old favorite column is left in place, unused, rather
  // than dropped, same as the focused→pinned migration above.
  if (dbGetSetting('recipe_rating_expansion_backfill_done') !== '1') {
    try {
      db.runSync("UPDATE recipes SET vote = 'loved' WHERE vote = 'up'");
      db.runSync("UPDATE recipes SET vote = 'never' WHERE vote = 'down'");
      db.runSync("UPDATE recipes SET vote = 'liked' WHERE vote IS NULL AND favorite = 1");
    } catch (_) {}
    dbSetSetting('recipe_rating_expansion_backfill_done', '1');
  }

  // One-time migration: gather the cookbook attributions that were already
  // there as free text into real Cookbook rows (see Cookbook in types). Every
  // recipe classified as a cookbook and carrying a title gets grouped with the
  // others that name the same book, one row per distinct title+author.
  //
  // The recipes keep their own source/author untouched — those are the mirror
  // the link maintains from here on, and they already hold exactly what the
  // book says. So this writes cookbooks and cookbook_id, and nothing else: a
  // backfill that also rewrote the strings could only make them worse.
  //
  // An author disagreeing across two recipes of one title is treated as two
  // books rather than reconciled, because that is what the key says and
  // guessing which typing is right is how a backfill loses data. They merge
  // the moment someone corrects one of them by hand.
  if (dbGetSetting('recipe_cookbook_backfill_done') !== '1') {
    try {
      const rows = db.getAllSync<Record<string, unknown>>(
        `SELECT id, source, author FROM recipes
         WHERE source_type = 'cookbook' AND source IS NOT NULL AND TRIM(source) != ''
         ORDER BY created_at ASC`
      );
      const byKey = new Map<string, string>();
      const now = new Date().toISOString();
      let order = 1;
      for (const row of rows) {
        const title = ((row.source as string) ?? '').trim();
        if (!title) continue;
        const author = ((row.author as string) ?? '').trim() || null;
        const key = cookbookKey(title, author);
        let cookbookId = byKey.get(key);
        if (!cookbookId) {
          cookbookId = generateId();
          db.runSync(
            'INSERT INTO cookbooks (id, title, title_key, author, sort_order, created_at) VALUES (?,?,?,?,?,?)',
            [cookbookId, title, key, author, order++, now]
          );
          byKey.set(key, cookbookId);
        }
        db.runSync('UPDATE recipes SET cookbook_id = ? WHERE id = ?', [cookbookId, row.id as string]);
      }
    } catch (_) {}
    dbSetSetting('recipe_cookbook_backfill_done', '1');
  }
}

// ─── Backup / restore ────────────────────────────────────────────────────────

/**
 * Every table a backup carries, and the only tables restore touches.
 *
 * Spelled out rather than discovered from sqlite_master so that the SQL below
 * never interpolates a name that didn't come from this file, and so a table
 * added later is an explicit decision to include — a new table quietly missing
 * from backups is a much worse failure than one quietly missing from this list,
 * because it only shows up when someone restores.
 *
 * That "explicit decision" used to be enforced by nothing but habit.
 * `database.test.ts`'s "every real table is accounted for" check now reads
 * the live schema and fails if a table is in neither this list nor
 * BACKUP_EXCLUDED_TABLES below — so forgetting one is a red test at the PR
 * that added the table, not a support conversation after someone's restore
 * came back missing a feature's worth of data.
 *
 * Order matters on the way in: nothing here declares a foreign key, but rows
 * are inserted parents-first anyway so a future constraint doesn't turn this
 * into a debugging session.
 */
export const BACKUP_TABLES = [
  'categories',
  'project_categories',
  'template_categories',
  'cookware',
  'projects',
  // Before people: a person's group_id points at one of these, so restoring
  // groups first means a restored person never names a group that isn't
  // there yet.
  'person_groups',
  // Before tasks: a task's personIds point at these, so restoring the people
  // first means a restored task never names somebody who isn't there yet.
  'people',
  // After people: a note points at one, so restoring the people first means a
  // restored note never names somebody who isn't there yet.
  'person_notes',
  // Points at nothing at all — a mood entry is a standalone record of a moment,
  // so its position here is only about keeping related rows together.
  'mood_logs',
  // Also points at nothing, for the same reason and beside the same neighbor.
  'milestones',
  // Experiments point at nothing either; beside the milestones they're read with.
  'experiments',
  // Copy flags point at nothing.
  'copy_flags',
  // Fasts point at nothing either.
  'fasts',
  // Daily phone use points at nothing; it is read against the mood log above.
  'screen_time_days',
  // Marked days name no row; they are read against the food log by day.
  'food_unlogged_days',
  // A rule's day marks name a rule, which restores after them.
  'rule_day_marks',
  // The rules themselves point at nothing (a category or project by name or
  // id, which may dangle). A backup from before this table rebuilds them from
  // the settings rows it does carry (dbReplaceAllData).
  'rules',
  // A daily target's change records name a task. A backup from before this
  // table has none, and a task with none keeps its own columns until its next
  // tap writes a starting row from them (dbLogQuotaTap).
  'quota_changes',
  // The other running counts' change records name a row in one of the tables
  // above by key. A backup from before this table has none, and a count with
  // none keeps its column until its next change writes a starting row.
  'tally_changes',
  // Workouts, parents first: a routine names a program and exercises, a
  // session names a routine and a program, a set names a session and an
  // exercise. All of them are ids that may dangle (a set on a built-in
  // exercise names a library id with no row at all), so the order keeps
  // related rows together rather than meeting a constraint.
  'exercises',
  'workout_programs',
  'workout_routines',
  'workout_routine_versions',
  'workout_program_versions',
  'gyms',
  'gym_exercises',
  'workout_sessions',
  'workout_sets',
  // Journal and dream entries: standalone, beside the mood log they grew out of.
  'journal_entries',
  // After people: a link names people by id, so they are restored first.
  'event_people_links',
  // Points at nothing. A pending request restored onto a phone that writes
  // them is written then, which is what it was waiting for.
  'calendar_requests',
  // The medication log, beside the two above it. Its one pointer (task_id) is
  // provenance rather than a reference — a dose whose task is gone is still a
  // dose — so it has no ordering requirement against `tasks`.
  'medication_logs',
  // A medication's refills name it by key, like its doses.
  'medication_refills',
  // A check-in is a health record beside the dose or food it follows up on.
  // source_id is provenance, so no ordering requirement against either log.
  'check_ins',
  // The coin ledger and the rewards it buys. Standalone: every pointer an entry
  // carries is provenance and may dangle, so no ordering requirement.
  'coin_entries',
  'rewards',
  'reward_unlocks',
  // The food log, for the same reason: standalone rows nothing else points at.
  // Its pointers all run the other way and all dangle freely, so it has no
  // ordering requirement against the tables above it.
  'food_logs',
  // Also standalone: a saved meal points at nothing and nothing points at it,
  // beside food_logs for the same reason as the entries it's built from.
  'saved_meals',
  'task_groups',
  'grocery_shops',
  // Before grocery_items: an entry points at one, so restoring the lists first
  // means a restored trolley never names a list that isn't there.
  'grocery_lists',
  'grocery_items',
  // After grocery_items: an entry names one.
  'grocery_list_items',
  'grocery_item_shops',
  'grocery_item_subs',
  'grocery_item_products',
  'grocery_store_aliases',
  // Before recipes: a recipe can point at a cookbook.
  'cookbooks',
  'recipes',
  // Before meal_plan_entries: an entry can point at a leftover.
  'leftovers',
  'meal_plan_entries',
  'week_pool_entries',
  // Points at nothing: a day and a meal, not an entry.
  'meal_skips',
  'templates',
  'tasks',
  // After tasks, though nothing enforces it: a record's `completedTaskIds` and
  // its steps' `taskId`s are ids inside JSON, not foreign keys, and they are
  // allowed to dangle — a session that worked a task since deleted is still a
  // true account of that session. Restoring in this order simply means the
  // rows they name are usually there.
  'focus_session_log',
  // Beside focus_session_log for its reason: append-only rows nothing else
  // points at. Its `task_id` is provenance inside a row rather than a foreign
  // key, and is allowed to dangle by design -- almost every task it names has
  // been deleted, which is frequently the very thing the entry records.
  'unattended_log',
  'settings',
] as const;

/**
 * Real tables deliberately outside BACKUP_TABLES, with the reason attached —
 * an exception has to be argued for here, not just missing from the list
 * above, or the completeness check this exists for would have nothing to
 * catch a genuine omission with.
 */
export const BACKUP_EXCLUDED_TABLES = [
  // Tombstones for change tracking (#1550) — bookkeeping about the sync
  // mechanism, not app data. Restoring already deletes and reinserts every
  // backed-up table, which writes fresh tombstones through the ordinary
  // triggers; carrying the old ones forward would restore stale deletion
  // history rather than the task list the user actually asked for back.
  'sync_deletions',
  // Which peer rows arrived when, over which transport (see
  // SYNC_RECEIVED_TABLE). Relay bookkeeping for this device's sync, about rows
  // the restore is about to replace; the same reasoning as the tombstones.
  'sync_received',
  // Which id a folded row now lives under (see SYNC_ALIASES_TABLE). About ids
  // the restore is about to replace; the same reasoning again.
  'sync_aliases',
  // Whether this device's tally triggers are paused: about a write in
  // progress here, so nothing a backup describes.
  'tally_guard',
  // The barcode cache. Every row is reconstructible from the barcode alone,
  // and reconstructing one costs a single free request the next time that item
  // is scanned — so putting it in a backup would inflate the file with data
  // that is not the user's and that a restore does not need to recover. What a
  // GTIN means is also not something a restore could get *wrong*, which is the
  // risk BACKUP_TABLES exists to manage.
  'gtin_lookups',
  // The focus session in flight. It describes what the user is doing *right
  // now* on this device — a countdown mid-step, against tasks whose ids the
  // restore is about to replace wholesale. Restoring it would resume a session
  // from another day (or another phone) over a task list that has since moved
  // on; there is nothing here a user would miss having back.
  'focus_sessions',
  // Meals waiting for an estimate (see utils/estimateQueue.ts). A request
  // belongs to the phone that lost its signal, and restoring one onto another
  // phone, or days later, would ask the model about a meal nobody is waiting
  // on. Restore replaces the food log wholesale; a stale queue would sit beside
  // it offering to log entries into a day that has been rewritten.
  'pending_estimates',
  // The recipe counterpart, excluded for the same reason and one more: its
  // rows are believed only against a fingerprint of ingredient lines that a
  // restore is about to rewrite.
  'pending_recipe_estimates',
  // Alarms (see Alarm in types). An alarm belongs to the phone it rings on,
  // and a restore onto another phone, or weeks later, would set alarms for a
  // morning nobody planned. They are quick to set again; a wrong one ringing
  // at 6am is not quick to forgive.
  'alarms',
  // The error log (see utils/errorLog.ts). A diagnostic trail of what went
  // wrong on this phone recently; restoring another day's failures over a
  // fixed bug would send somebody chasing an error that no longer happens. It
  // syncs for the MCP server's sake, which is not the same as being worth
  // carrying into a backup.
  'error_log',
] as const;

/** The live column names of a table, straight from the schema. */
export function dbTableColumns(table: string): string[] {
  return db.getAllSync<{ name: string }>(`PRAGMA table_info("${table}")`).map(r => r.name);
}

/** Every row of every backed-up table, exactly as stored. */
export function dbExportTables(): Record<string, BackupRow[]> {
  const out: Record<string, BackupRow[]> = {};
  for (const table of BACKUP_TABLES) {
    out[table] = db.getAllSync<BackupRow>(`SELECT * FROM "${table}"`);
  }
  return out;
}

/**
 * Replaces the contents of every backed-up table with the given rows.
 *
 * One transaction on purpose: a restore that half-applied would leave tasks
 * pointing at categories and projects that no longer exist, which is a worse
 * state than either the old data or the new. Either the whole file lands or
 * nothing does and the user still has what they had.
 *
 * Columns are intersected with the live schema by projectRow before they reach
 * any SQL — see the note there; that intersection is what makes it safe to
 * build these statements from names that came out of a file.
 */
export function dbReplaceAllData(tables: Record<string, BackupRow[]>): void {
  // A restore writes counts as the backup holds them, not changes made here;
  // the backup's own change records (tally_changes) come back with it.
  withTalliesPaused(() => replaceAllData(tables));
}

function replaceAllData(tables: Record<string, BackupRow[]>): void {
  // The settings a backup deliberately doesn't carry are device-local, not
  // part of what a backup describes — so a restore has no business deleting
  // them either. Without this the API key is wiped by restoring, and because
  // it was redacted on the way out there is nothing in the file to put back:
  // the user silently loses a credential they never exported.
  const preserved = db
    .getAllSync<BackupRow>('SELECT * FROM settings')
    .filter(row => isDeviceLocalSetting(row.key));

  withTransaction(() => {
    // Cleared in reverse, children first, for the same reason rows go back in
    // parents-first.
    for (const table of [...BACKUP_TABLES].reverse()) {
      db.runSync(`DELETE FROM "${table}"`);
    }
    // The aliases describe ids the restore just replaced wholesale.
    db.runSync(`DELETE FROM ${SYNC_ALIASES_TABLE}`);
    const ctx = loadFoldContext();

    for (const table of BACKUP_TABLES) {
      const rows = tables[table];
      if (!rows || rows.length === 0) continue;
      // updated_at is deliberately dropped, so every restored row is stamped
      // as a change made here and now.
      //
      // A backup written since change tracking shipped carries the timestamps
      // the rows had when it was taken, and keeping them would mean a peer
      // holding newer copies wins — the restore would be silently undone a
      // minute later, with nothing on screen explaining why. Restoring is an
      // explicit choice about which data you want, so it has to travel.
      //
      // It is also the only coherent option: the DELETE above writes a
      // tombstone per row, and those are stamped now regardless. Preserving
      // the inserts' stamps would give a restore where the removals propagate
      // and the restorations don't.
      const allowed = dbTableColumns(table).filter(c => c !== 'updated_at');

      for (const raw of rows) {
        // Skipped rather than only overwritten below: a device that has never
        // synced has no id of its own to put back, and would otherwise adopt
        // the backed-up device's.
        if (table === 'settings' && isDeviceLocalSetting(raw.key)) continue;
        // Two rows in the file naming the same thing (a backup taken on an
        // install that had one) fold into one, the way sync folds them, rather
        // than the unique index silently deleting the first along with what
        // pointed at it. Later tables' references follow through the aliases.
        const projected = remapReferences(ctx, table, projectRow(raw, allowed));
        if (absorbAliasedRow(ctx, table, projected)) continue;
        const placed = foldClashes(ctx, table, projected);
        if (!placed) continue;
        let row = placed.row;
        // A row moved onto a survivor's key by the aliases (the folded copy's
        // list entry, landing on the survivor's own) folds into what's there.
        const tracked = trackedTable(table);
        const key = tracked ? rowKeyOf(tracked, row) : null;
        if (tracked && key !== null) {
          const where = keyClause(tracked, key);
          const existing = db.getFirstSync<BackupRow>(`SELECT * FROM "${table}" WHERE ${where.sql}`, where.values);
          if (existing) row = foldRows(table, existing, row);
        }
        const columns = Object.keys(row);
        if (columns.length === 0) continue;
        const quoted = columns.map(c => `"${c}"`).join(', ');
        const placeholders = columns.map(() => '?').join(', ');
        db.runSync(
          `INSERT OR REPLACE INTO "${table}" (${quoted}) VALUES (${placeholders})`,
          columns.map(c => row[c])
        );
      }
    }

    // A folded item's list entries were restored after it, so its on-list
    // columns are worked out again now they're all in.
    for (const winner of new Set(ctx.aliases.get('grocery_items')?.values() ?? [])) {
      dbSyncGroceryHomeColumns(winner);
    }

    // Put the device-local settings back. After the inserts, so a backup that
    // somehow does carry one of these keys still loses to what's on the device.
    for (const row of preserved) {
      db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [row.key, row.value]);
    }

    // A backup taken before rules had rows of their own carries them only as
    // the JSON settings rows it just restored. Restoring is a choice made now,
    // so they are stamped now, like every other restored row.
    if (!('rules' in tables)) copyRuleListsFromSettings({ stampNow: true });
  });
}

// ─── Sync change tracking ────────────────────────────────────────────────────

/**
 * Whether the live handle is one whose changes may be synced.
 *
 * Demo mode swaps the whole database for a throwaway (see
 * switchToDemoDatabase), and its contents are seeded fiction — uploading them
 * would put fake groceries on the user's real phone. The transport must gate
 * on this rather than assuming, because the swap is invisible from outside:
 * every db* function keeps working and quietly answers about demo data.
 */
export function isSyncableDatabase(): boolean {
  return db === realDb;
}

/**
 * Everything that changed after `since`, or everything there is when null.
 *
 * Read inside a transaction against a single `until` taken from the database's
 * own clock, and bounded by it at both ends. Both halves matter: taking the
 * cursor from SQLite rather than JS keeps it on the same clock the triggers
 * stamp with (a device whose JS clock runs a few milliseconds ahead would
 * otherwise skip its own writes), and the upper bound means a row written
 * while this is being read is left for the next window instead of being
 * reported under a cursor that has already moved past it.
 *
 * **The lower bound is inclusive, and that is deliberate.** Stamps have
 * millisecond resolution, so several changes can share one — and an exclusive
 * `> since` silently drops any row written in the same millisecond as the
 * previous read's `until`. Re-sending a row costs a duplicate that the apply
 * side discards (last-writer-wins is idempotent by construction); dropping one
 * costs an edit that never arrives and that nothing will ever retry. This is
 * also what makes the stamp trigger's same-millisecond no-op safe — see the
 * note on it in syncTracking.ts.
 *
 * Deliberately returns raw rows rather than model objects, exactly as
 * backup.ts does — see the note in its header. A column added to the schema
 * and not yet threaded into rowToTask still syncs.
 */
export function dbSyncChangesSince(since: string | null, transport?: string): SyncChangeSet {
  let result: SyncChangeSet | null = null;

  withTransaction(() => {
    const until =
      db.getFirstSync<{ now: string }>(`SELECT ${NOW_EXPR} AS now`)?.now ??
      new Date().toISOString();

    const tables: Record<string, BackupRow[]> = {};
    for (const { name } of SYNC_TRACKED_TABLES) {
      const rows = since === null
        ? db.getAllSync<BackupRow>(
            `SELECT * FROM "${name}" WHERE updated_at <= ?`,
            [until]
          )
        : db.getAllSync<BackupRow>(
            `SELECT * FROM "${name}" WHERE updated_at >= ? AND updated_at <= ?`,
            [since, until]
          );
      if (since !== null) relayReceivedRows(name, since, until, transport, rows);
      // Only some settings rows travel; every other table sends all of them.
      // Filtered here rather than in the trigger so the policy lives in one
      // readable list — see SYNCED_SETTING_KEYS.
      // And only some *columns* of some tables — see SYNC_DEVICE_LOCAL_COLUMNS.
      tables[name] = name === 'settings'
        ? rows.filter(r => typeof r.key === 'string' && isSyncedSettingKey(r.key))
        : rows.map(r => withoutDeviceLocalColumns(name, r));
    }

    // A first read sends every tombstone this device holds too. Its peers may
    // already have the rows they name: this device can be joining a transport
    // other devices have used for months, or have heard of a row over another
    // transport and deleted it. Leaving them out kept those rows alive on
    // every peer. A peer that never had the row records the tombstone and
    // nothing else, and one that edited it later refuses it.
    const deletionRows = since === null
      ? db.getAllSync<{ table_name: string; row_key: string; deleted_at: string }>(
          `SELECT table_name, row_key, deleted_at FROM ${SYNC_DELETIONS_TABLE}
            WHERE deleted_at <= ? OR received_at <= ?
            ORDER BY deleted_at ASC`,
          [until, until]
        )
      : db.getAllSync<{ table_name: string; row_key: string; deleted_at: string }>(
          // A deletion made here goes out by its own time; one applied from a
          // peer keeps the peer's time, so it is relayed by its arrival
          // instead, to every transport but the one it came in on.
          `SELECT table_name, row_key, deleted_at FROM ${SYNC_DELETIONS_TABLE}
            WHERE (received_at IS NULL AND deleted_at >= ? AND deleted_at <= ?)
               OR (received_at >= ? AND received_at <= ? AND source IS NOT ?)
            ORDER BY deleted_at ASC`,
          [since, until, since, until, transport ?? null]
        );

    result = {
      since,
      until,
      tables,
      deletions: deletionRows
        .filter(r => r.table_name !== 'settings' || isSyncedSettingKey(r.row_key))
        .map(r => ({
          table: r.table_name,
          rowKey: r.row_key,
          deletedAt: r.deleted_at,
        })),
    };
  });

  // withTransactionSync runs the callback synchronously, so this is always set.
  return result as unknown as SyncChangeSet;
}

/**
 * How many of `rows` this device doesn't have, or has an older copy of: what
 * would be lost with the sync server's copy (`utils/serverLogs`).
 */
export function dbCountRowsNotHeld(rows: readonly HeldRow[]): number {
  const mine = new Map<string, Map<string, string | null>>();
  let missing = 0;
  for (const [name, key, updatedAt] of rows) {
    let keys = mine.get(name);
    if (!keys) {
      // Looked up rather than used as it came: the name is a server's answer.
      const table = SYNC_TRACKED_TABLES.find(t => t.name === name);
      const held = table
        ? db.getAllSync<{ key: string; updated_at: string | null }>(`SELECT ${rowKeyExpr(table)} AS key, updated_at FROM "${table.name}"`)
        : [];
      keys = new Map(held.map(r => [String(r.key), r.updated_at]));
      mine.set(name, keys);
    }
    if (!keys.has(key) || (updatedAt !== null && (keys.get(key) ?? '') < updatedAt)) missing++;
  }
  return missing;
}

/**
 * Whether anything this device would send has changed after `since`: a
 * tracked row, a synced setting or a local deletion. One statement of index
 * seeks rather than `dbSyncChangesSince`'s full read, so it is cheap enough to
 * ask every couple of seconds, which is what lets an edit leave the device
 * straight away instead of on the next sync tick (`useSyncOnForeground`).
 *
 * Exclusive where the read is inclusive: a row stamped exactly `since` went in
 * the window that ended there. A stamp later than SQLite's own now is a peer's
 * whose clock runs ahead, not an edit made here, and is ignored, or it would
 * read as pending until this clock caught up.
 */
export function dbHasLocalChangesSince(since: string): boolean {
  // Asked every two seconds while the app is open, and the probe below is one
  // statement over every synced table, prepared afresh each time. So once it
  // has answered "nothing" for a window, it is not asked again until this
  // connection has written something: `total_changes()` counts every row a
  // statement here has changed, and costs nothing to read.
  const changes = db.getFirstSync<{ n: number }>('SELECT total_changes() AS n')?.n ?? null;
  if (quietProbe && changes !== null && quietProbe.db === db && quietProbe.since === since && quietProbe.changes === changes) {
    return false;
  }
  const synced = SYNCED_SETTING_KEYS;
  const probes = SYNC_TRACKED_TABLES.map(({ name }) =>
    name === 'settings'
      ? `SELECT 1 FROM settings WHERE updated_at > ? AND updated_at <= ${NOW_EXPR}
           AND key IN (${synced.map(() => '?').join(', ')})`
      : `SELECT 1 FROM "${name}" WHERE updated_at > ? AND updated_at <= ${NOW_EXPR}`
  );
  probes.push(
    `SELECT 1 FROM ${SYNC_DELETIONS_TABLE} WHERE received_at IS NULL AND deleted_at > ? AND deleted_at <= ${NOW_EXPR}`
  );
  const params: string[] = [];
  for (const { name } of SYNC_TRACKED_TABLES) {
    params.push(since);
    if (name === 'settings') params.push(...synced);
  }
  params.push(since);
  // And a row this device worked out that goes out under an old stamp (stampDerivedRow).
  probes.push(`SELECT 1 FROM ${SYNC_RECEIVED_TABLE} WHERE source IS NULL AND received_at > ? AND received_at <= ${NOW_EXPR}`);
  params.push(since);
  // Each arm is wrapped so its own LIMIT is legal inside the compound select.
  const sql = probes.map(p => `SELECT * FROM (${p} LIMIT 1)`).join(' UNION ALL ');
  const found = db.getFirstSync(`${sql} LIMIT 1`, params) !== null;
  quietProbe = found || changes === null ? null : { db, since, changes };
  return found;
}

// The last `dbHasLocalChangesSince` that found nothing: which database, for
// which window, and how many changes the connection had made by then.
let quietProbe: { db: typeof realDb; since: string; changes: number } | null = null;

/**
 * Adds to `rows` the peer rows that arrived in the window over a transport
 * other than `transport`, and whose own stamp put them outside it. See
 * SYNC_RECEIVED_TABLE for why the stamp alone can't find them.
 */
function relayReceivedRows(
  name: string,
  since: string,
  until: string,
  transport: string | undefined,
  rows: BackupRow[]
): void {
  const table = trackedTable(name);
  if (!table) return;
  const received = db.getAllSync<{ row_key: string }>(
    `SELECT row_key FROM ${SYNC_RECEIVED_TABLE}
      WHERE table_name = ? AND received_at >= ? AND received_at <= ? AND source IS NOT ?`,
    [name, since, until, transport ?? null]
  );
  if (received.length === 0) return;
  const have = new Set(rows.map(r => rowKeyOf(table, r)));
  for (const { row_key } of received) {
    if (have.has(row_key)) continue;
    const where = keyClause(table, row_key);
    // Gone since it arrived: its tombstone is what goes out instead.
    const row = db.getFirstSync<BackupRow>(`SELECT * FROM "${name}" WHERE ${where.sql}`, where.values);
    if (row) rows.push(row);
  }
}

/**
 * The transport the stored value of a setting came in over, or null when it was
 * last written on this device. For a pass that has to know whether a value is
 * this device's own word: a key a transport has since stopped carrying
 * (HEALTH_SYNC_SETTING_KEYS) leaves behind a copy nothing will bring up to date.
 *
 * An edit made here after the arrival stamps the row later than it, which is
 * what tells the two apart. Null too once the arrival record is pruned, so a
 * caller that needs the answer for longer has to keep it.
 */
export function dbSettingArrivedOver(key: string): string | null {
  return db.getFirstSync<{ source: string | null }>(
    `SELECT r.source AS source FROM ${SYNC_RECEIVED_TABLE} r JOIN settings s ON s.key = r.row_key
      WHERE r.table_name = 'settings' AND r.row_key = ? AND r.received_at >= s.updated_at`,
    [key]
  )?.source ?? null;
}

const DEVICE_ID_KEY = 'syncDeviceId';

/**
 * This device's stable id, minted on first use.
 *
 * Lives in `settings`, which syncs by allowlist (SYNCED_SETTING_KEYS), and
 * this key and the cursors below are deliberately off it: two devices sharing
 * an id would each skip the other's payloads as their own. A backup leaves
 * them out for the same reason (isDeviceLocalSetting in utils/backup.ts).
 */
export function dbGetDeviceId(): string {
  const existing = dbGetSetting(DEVICE_ID_KEY);
  if (existing) return existing;
  const id = generateId();
  dbSetSetting(DEVICE_ID_KEY, id);
  return id;
}

/**
 * How far this device has caught up with a given source.
 *
 * Keyed by source rather than global because a device may eventually read from
 * more than one place (a relay, another device's file), and one shared cursor
 * would have whichever synced first hide the others' changes.
 */
export function dbGetSyncCursor(source: string): string | null {
  return dbGetSetting(`${CURSOR_KEY_PREFIX}${source}`);
}

export function dbSetSyncCursor(source: string, cursor: string): void {
  dbSetSetting(`${CURSOR_KEY_PREFIX}${source}`, cursor);
}

/**
 * Tracked tables the app writes into on its own, with nobody having entered
 * anything: the settings table, the error log and the record of unattended
 * writes. A device holding rows only in these has nothing of the person's.
 */
const SELF_WRITTEN_SYNC_TABLES = new Set(['settings', 'error_log', 'unattended_log']);

/**
 * Whether this device holds anything a person entered, which is what decides
 * whether turning sync on has to ask what happens to it (`joinChoiceNeeded`).
 * One indexed probe per table rather than `dbSyncChangesSince(null)`, which
 * reads every row there is just to answer yes.
 */
export function dbHasOwnSyncData(): boolean {
  return SYNC_TRACKED_TABLES.some(
    t => !SELF_WRITTEN_SYNC_TABLES.has(t.name)
      && db.getFirstSync(`SELECT 1 AS present FROM "${t.name}" LIMIT 1`) !== null
  );
}

/**
 * Device-only tables about the rows an erase removes: a focus session over
 * tasks that are gone, and meals or recipes waiting for an estimate.
 */
const ERASED_DEVICE_TABLES = ['focus_sessions', 'pending_estimates', 'pending_recipe_estimates'];

/**
 * Empties this device so it can join sync holding only what its other devices
 * have (`joinAfterErasing` in syncEngine). Not a restore with no rows, which
 * is `dbReplaceAllData({})`, for two reasons, and both are about what the
 * erase must not do to the other devices:
 *
 * - **It leaves no tombstones.** Every DELETE writes one through the ordinary
 *   triggers, and pushed, they would delete the same rows on every peer that
 *   holds them: all of them, on a device that has synced before. A restore
 *   wants its deletions to travel; this is the one replace that must not, so
 *   the tombstones are cleared in the same transaction, along with the record
 *   of which rows arrived from where (they are all gone) and the fold aliases.
 *   The single exception is this device's own sharing report, below.
 * - **Only the settings that sync go**, plus this device's sync id and every
 *   cursor. The synced ones would otherwise win over a peer's when they were
 *   changed more recently here. The rest are this device's own (calendar ids,
 *   the API key) or one-time migration flags, and those have to stay: the data
 *   arriving is already migrated, and a cleared flag reruns the migration over
 *   it.
 *
 * A new device id makes this a new peer, so the pull that follows also applies
 * the payloads this device pushed before, which the echo filter would skip
 * under the old id. Without it, a row only this device ever wrote would never
 * come back. Cursors go so that pull starts from the beginning, for every
 * transport.
 *
 * Returns the calendar events the erased rows held, for the caller to delete
 * through `reconcileSyncedEvents`, as a synced deletion does.
 */
export function dbEraseForSyncJoin(): Pick<ApplyReport, 'removedMealEvents' | 'removedTaskEvents'> {
  const removed: Pick<ApplyReport, 'removedMealEvents' | 'removedTaskEvents'> = {
    removedMealEvents: [],
    removedTaskEvents: [],
  };
  withTransaction(() => {
    // The calendar events this device wrote for the rows about to go, read
    // first because the event ids are device-local columns and nothing else
    // holds them (the same read a synced deletion makes, `dbApplySyncChanges`).
    // The same two kinds a deletion removes: a meal's event and a task's
    // deadline event, never a time block or a completion event.
    for (const meal of db.getAllSync<{ calendar_event_id: string; calendar_event_external_id: string | null; date: string }>(
      'SELECT calendar_event_id, calendar_event_external_id, date FROM meal_plan_entries WHERE calendar_event_id IS NOT NULL'
    )) {
      removed.removedMealEvents.push({
        eventId: meal.calendar_event_id,
        externalId: meal.calendar_event_external_id ?? null,
        date: meal.date,
      });
    }
    for (const task of db.getAllSync<{ calendar_event_id: string; calendar_event_external_id: string | null }>(
      'SELECT calendar_event_id, calendar_event_external_id FROM tasks WHERE calendar_event_id IS NOT NULL'
    )) {
      removed.removedTaskEvents.push({ eventId: task.calendar_event_id, externalId: task.calendar_event_external_id ?? null });
    }

    for (const table of SYNC_TRACKED_TABLES) {
      if (table.name !== 'settings') db.runSync(`DELETE FROM "${table.name}"`);
    }
    for (const table of ERASED_DEVICE_TABLES) db.runSync(`DELETE FROM "${table}"`);
    const oldDeviceId = dbGetSetting(DEVICE_ID_KEY);
    const keys = db
      .getAllSync<{ key: string }>('SELECT key FROM settings')
      .map(row => row.key)
      .filter(key => isSyncedSettingKey(key) || key === DEVICE_ID_KEY || key.startsWith(CURSOR_KEY_PREFIX));
    for (const key of keys) db.runSync('DELETE FROM settings WHERE key = ?', [key]);
    db.runSync(`DELETE FROM ${SYNC_DELETIONS_TABLE}`);
    db.runSync(`DELETE FROM ${SYNC_RECEIVED_TABLE}`);
    db.runSync(`DELETE FROM ${SYNC_ALIASES_TABLE}`);
    // The one deletion that should travel: this device's sharing report under
    // the id it is giving up. Only this device ever writes that row, so
    // deleting it everywhere loses nobody's data, and left alone the server
    // would keep reading switches from a device that no longer exists.
    const oldReport = oldDeviceId ? serverSharingKey(oldDeviceId) : null;
    if (oldReport && keys.includes(oldReport)) {
      db.runSync(
        `INSERT OR REPLACE INTO ${SYNC_DELETIONS_TABLE} (table_name, row_key, deleted_at) VALUES ('settings', ?, ${NOW_EXPR})`,
        [oldReport]
      );
    }
  });
  return removed;
}

/** The tracked-table definition for a name off the wire, or null if unknown. */
function trackedTable(name: string): SyncTable | null {
  return SYNC_TRACKED_TABLES.find(t => t.name === name) ?? null;
}

/** `WHERE id = ?`, and-ed across a composite key, with its bound values. */
function keyClause(table: SyncTable, rowKey: string): { sql: string; values: string[] } {
  // A single-column key is the whole string: `gym_exercises` ids are
  // `gymId|exerciseId` (gymExerciseId), so splitting on the separator bound two
  // values to one placeholder and threw, which failed the whole apply.
  const values = table.key.length === 1 ? [rowKey] : rowKey.split(KEY_SEPARATOR);
  return {
    sql: table.key.map(col => `"${col}" = ?`).join(' AND '),
    values,
  };
}

/** The row key of a row off the wire, or null if it doesn't carry its own key. */
function rowKeyOf(table: SyncTable, row: BackupRow): string | null {
  const parts: string[] = [];
  for (const col of table.key) {
    const v = row[col];
    if (typeof v !== 'string') return null;
    parts.push(v);
  }
  // An empty part is a real value inside a composite key: the home list is
  // list_id '' (see GroceryList), so refusing it skipped every home-list entry
  // a peer sent and the shared list never synced. Only a key that is empty as
  // a whole is no key at all.
  if (parts.every(p => p === '')) return null;
  return parts.join(KEY_SEPARATOR);
}

/**
 * Applies a peer's changes to the local database.
 *
 * One transaction: a half-applied payload is the state nothing can recover
 * from, since the cursor would advance past changes that never landed. Same
 * reasoning as dbReplaceAllData.
 *
 * Three properties this leans on, all of them from the tracking layer:
 *
 * - **Rows are written with the peer's `updated_at`**, so the stamp triggers
 *   leave them alone (that guard is exactly what it exists for). Restamping
 *   them as locally-modified would have the two devices trade the same row
 *   back and forth forever, each reading the other's echo as news.
 * - **An insert clears the row's tombstone**, so a peer's re-creation of a row
 *   this device deleted resolves without special handling here.
 * - **A delete performed here writes a local tombstone**, which is correct:
 *   this device now genuinely holds that deletion and should pass it on to any
 *   third device.
 *
 * Unknown tables and unknown columns are dropped rather than rejected —
 * `projectRow` intersects against the live schema, the same way a restore
 * does. A peer on a newer build sending a column this one has never heard of
 * must not fail the whole sync.
 */
/** What dbRepointItemReferences changed, for its undo to put back exactly. */
export interface RepointSnapshot {
  rows: Array<{ table: string; id: string; column: string; before: BackupRow[string] }>;
  settings: Array<{ key: string; before: string }>;
}

/**
 * Points the references a manual item merge doesn't otherwise reach at the
 * survivor: food log entries, saved meals and the Reminders grocery links.
 * mergeItems moves the grocery tables itself; these belong to other stores and
 * were left naming a deleted row. Reuses the fold's own reference map, so the
 * two merges can't disagree about what points at an item.
 */
export function dbRepointItemReferences(
  fromId: string,
  intoId: string,
  // Boxes the merge folded into one of the survivor's (a loser's box id →
  // the survivor box that now stands for it). A food log entry or a saved
  // meal naming the folded box otherwise points at a deleted row.
  productRemap: ReadonlyMap<string, string> = new Map()
): RepointSnapshot {
  const snapshot: RepointSnapshot = { rows: [], settings: [] };
  const tables = new Set(['food_logs', 'saved_meals']);
  const repoint = (target: string, from: string, into: string) => {
    for (const ref of REFERENCES) {
      if (ref.target !== target || !tables.has(ref.table)) continue;
      const rows = ref.match === 'equals'
        ? db.getAllSync<BackupRow>(`SELECT * FROM "${ref.table}" WHERE "${ref.column}" = ?`, [from])
        : db.getAllSync<BackupRow>(`SELECT * FROM "${ref.table}" WHERE instr("${ref.column}", ?) > 0`, [from]);
      for (const row of rows) {
        const next = ref.rewrite(row, from, into);
        if (!next) continue;
        snapshot.rows.push({ table: ref.table, id: String(row.id), column: ref.column, before: row[ref.column] });
        db.runSync(`UPDATE "${ref.table}" SET "${ref.column}" = ? WHERE id = ?`, [next[ref.column], row.id]);
      }
    }
  };
  withTransaction(() => {
    repoint('grocery_items', fromId, intoId);
    for (const [from, into] of productRemap) {
      if (from !== into) repoint('grocery_item_products', from, into);
    }
    for (const setting of SETTING_REFERENCES) {
      if (setting.target !== 'grocery_items') continue;
      const value = dbGetSetting(setting.key);
      if (value === null) continue;
      const next = setting.rewrite(value, fromId, intoId);
      if (next === null) continue;
      snapshot.settings.push({ key: setting.key, before: value });
      dbSetSetting(setting.key, next);
    }
  });
  return snapshot;
}

export function dbRestoreRepoint(snapshot: RepointSnapshot): void {
  withTransaction(() => {
    // Newest first: a row rewritten twice (a saved meal naming both the item
    // and one of its boxes) recorded its intermediate value the second time,
    // and only the first record holds what it was before the merge.
    for (const r of [...snapshot.rows].reverse()) {
      db.runSync(`UPDATE "${r.table}" SET "${r.column}" = ? WHERE id = ?`, [r.before, r.id]);
    }
    for (const s of snapshot.settings) dbSetSetting(s.key, s.before);
  });
}

// ─── Natural-key folds ──────────────────────────────────────────────────────
//
// Two rows naming the same thing (two "Milk"s added on two devices) are folded
// into one rather than one silently replacing the other. The rules — which id
// survives, how two rows combine, what points at a row — live in
// utils/naturalKeyFold.ts; this is the SQL that carries them out. Every write
// here leaves updated_at to the triggers, so a fold travels as a change made
// on this device.

/** The aliases in force during one apply or restore, loaded once. */
interface FoldContext {
  aliases: Map<string, Map<string, string>>;
  /** `table|loser id` to the loser's natural key when it folded, where it was recorded. */
  loserKeys: Map<string, string>;
}

function loadFoldContext(): FoldContext {
  const aliases = new Map<string, Map<string, string>>();
  const loserKeys = new Map<string, string>();
  for (const r of db.getAllSync<{ table_name: string; loser_id: string; winner_id: string; loser_key: string | null }>(
    `SELECT table_name, loser_id, winner_id, loser_key FROM ${SYNC_ALIASES_TABLE}`
  )) {
    if (!aliases.has(r.table_name)) aliases.set(r.table_name, new Map());
    aliases.get(r.table_name)!.set(r.loser_id, r.winner_id);
    if (r.loser_key) loserKeys.set(`${r.table_name}|${r.loser_id}`, r.loser_key);
  }
  return { aliases, loserKeys };
}

/**
 * What a row is called, for telling a stale copy of a folded-away row from an
 * edit that changed it: the values of its natural-key columns, or null when
 * the table has none or the row does not carry them (a partial row from an
 * older build, which is then treated as the same thing, as before).
 */
function identityOf(name: string, row: BackupRow): string | null {
  const keys = NATURAL_KEYS[name];
  if (!keys) return null;
  const parts: unknown[][] = [];
  for (const key of keys) {
    const values = key.columns.map(c => row[c]);
    if (values.some(v => v === undefined)) return null;
    if (key.ignoreNull && values.some(v => v === null)) continue;
    parts.push(values);
  }
  return parts.length > 0 ? JSON.stringify(parts) : null;
}

/** Where `id` lives now, following folds of folds. */
function resolveAlias(ctx: FoldContext, table: string, id: string): string {
  const map = ctx.aliases.get(table);
  let cur = id;
  for (let i = 0; map && i < 16 && map.has(cur); i++) cur = map.get(cur)!;
  return cur;
}

function addAlias(ctx: FoldContext, table: string, loser: string, winner: string, loserRow?: BackupRow): void {
  if (!ctx.aliases.has(table)) ctx.aliases.set(table, new Map());
  const map = ctx.aliases.get(table)!;
  map.set(loser, winner);
  const identity = loserRow ? identityOf(table, loserRow) : null;
  if (identity) ctx.loserKeys.set(`${table}|${loser}`, identity);
  else ctx.loserKeys.delete(`${table}|${loser}`);
  db.runSync(
    `INSERT OR REPLACE INTO ${SYNC_ALIASES_TABLE} (table_name, loser_id, winner_id, created_at, loser_key)
     VALUES (?, ?, ?, ${NOW_EXPR}, ?)`,
    [table, loser, winner, identity]
  );
}

/** Forgets that `loser` was folded away: it is a row of its own again. */
function removeAlias(ctx: FoldContext, table: string, loser: string): void {
  ctx.aliases.get(table)?.delete(loser);
  ctx.loserKeys.delete(`${table}|${loser}`);
  db.runSync(`DELETE FROM ${SYNC_ALIASES_TABLE} WHERE table_name = ? AND loser_id = ?`, [table, loser]);
}

/** `row` with every reference to a folded-away row pointed at its survivor. */
function remapReferences(ctx: FoldContext, table: string, row: BackupRow): BackupRow {
  let out = row;
  for (const ref of REFERENCES) {
    if (ref.table !== table) continue;
    const map = ctx.aliases.get(ref.target);
    if (!map) continue;
    for (const loser of map.keys()) {
      const next = ref.rewrite(out, loser, resolveAlias(ctx, ref.target, loser));
      if (next) out = next;
    }
  }
  return out;
}

/**
 * A deletion of a composite-key row whose key names a row this device has since
 * folded into another, as the same deletion at the survivor's key, or null when
 * its key names nothing folded.
 *
 * An incoming row has its references pointed at survivors (`remapReferences`),
 * but a deletion is only a key. The peer took Milk off the list under the id it
 * knew, `(g2, '')`; this device had folded g2 into g1 and holds the entry as
 * `(g1, '')`, so the deletion found nothing, was kept as a tombstone, and the
 * entry stayed on this list for good. The key's columns are rewritten by the
 * same references as a row's.
 */
function redirectedDeletion(ctx: FoldContext, table: SyncTable, deletion: SyncDeletion): SyncDeletion | null {
  // `gym_exercises` keeps its pair in one id column, joined the same way.
  const inId = table.name === 'gym_exercises';
  const columns = inId ? ['gym_id', 'exercise_id'] : table.key;
  if (columns.length < 2) return null;
  const parts = deletion.rowKey.split(KEY_SEPARATOR);
  if (parts.length !== columns.length) return null;
  const keyRow: BackupRow = inId ? { id: deletion.rowKey } : {};
  columns.forEach((col, i) => { keyRow[col] = parts[i]; });
  const remapped = remapReferences(ctx, table.name, keyRow);
  if (remapped === keyRow) return null;
  const key = rowKeyOf(table, remapped);
  return key === null || key === deletion.rowKey ? null : { ...deletion, rowKey: key };
}

/** Local rows other than `row` itself that share one of its natural keys. */
function naturalKeyClashes(name: string, row: BackupRow): BackupRow[] {
  const keys = NATURAL_KEYS[name];
  if (!keys || typeof row.id !== 'string') return [];
  const found = new Map<string, BackupRow>();
  for (const key of keys) {
    const values = key.columns.map(c => row[c]);
    if (values.some(v => v === undefined)) continue;
    if (key.ignoreNull && values.some(v => v === null)) continue;
    const where = key.columns.map(c => `"${c}" IS ?`).join(' AND ');
    for (const hit of db.getAllSync<BackupRow>(
      `SELECT * FROM "${name}" WHERE ${where} AND id <> ?`,
      [...values, row.id]
    )) {
      found.set(String(hit.id), hit);
    }
  }
  return [...found.values()];
}

/**
 * What the apply in progress has written, for `ApplyReport.changedTables`. Null
 * outside an apply. A module variable rather than a parameter because the fold
 * helpers below call each other several levels deep and only two of them
 * need it.
 */
let applyWrites: { tables: Set<string>; settingKeys: Set<string>; folded: boolean } | null = null;

/** Notes that the apply changed a row of `table` (and which, for a setting). */
function noteApplyWrite(table: string, rowKey?: string): void {
  if (!applyWrites) return;
  applyWrites.tables.add(table);
  if (table === 'settings' && rowKey !== undefined) applyWrites.settingKeys.add(rowKey);
}

/** Writes `row`'s columns (never updated_at) over the row at `where`. */
function updateRowStampNow(name: string, where: { sql: string; values: string[] }, row: BackupRow): void {
  const columns = Object.keys(row).filter(c => c !== 'updated_at');
  if (columns.length === 0) return;
  db.runSync(
    `UPDATE OR REPLACE "${name}" SET ${columns.map(c => `"${c}" = ?`).join(', ')} WHERE ${where.sql}`,
    [...columns.map(c => row[c]), ...where.values]
  );
}

function insertRowStampNow(name: string, row: BackupRow): void {
  const columns = Object.keys(row).filter(c => c !== 'updated_at');
  db.runSync(
    `INSERT OR REPLACE INTO "${name}" (${columns.map(c => `"${c}"`).join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map(c => row[c])
  );
}

/** Bookkeeping a table keeps derived from others, redone for a row a fold touched. */
function afterFold(name: string, id: string): void {
  // A fold takes the larger of two counts; recorded as this device's own set
  // once the apply is done (recordFoldedTallies), so a recount keeps it.
  if (SYNC_TALLIES[name] && applyFoldedTallies) applyFoldedTallies.add(`${name}\u0000${id}`);
  // The item's on-list columns mirror its home-list entry, which the fold may
  // just have merged or moved onto it.
  // Restamped where it corrects anything, so the fix travels back (the
  // resync's rule, not the local write's).
  if (name === 'grocery_items') resyncGroceryHomeColumns(id);
}

/**
 * Retires `loser` in favour of `winner`: deletes it (the tombstone tells every
 * peer), remembers where it went, and points everything local at the winner.
 * The caller has already folded the loser's values into the winner.
 */
function foldAway(ctx: FoldContext, name: string, loser: string, winner: string, loserRow?: BackupRow): void {
  // Everything below writes wherever the loser was named, which no list of
  // tables kept here would stay right about: the report says so instead.
  if (applyWrites) applyWrites.folded = true;
  addAlias(ctx, name, loser, winner, loserRow);
  db.runSync(`DELETE FROM "${name}" WHERE id = ?`, [loser]);
  for (const ref of REFERENCES) {
    if (ref.target !== name) continue;
    const rows = ref.match === 'equals'
      ? db.getAllSync<BackupRow>(`SELECT * FROM "${ref.table}" WHERE "${ref.column}" = ?`, [loser])
      : db.getAllSync<BackupRow>(
          `SELECT * FROM "${ref.table}" WHERE instr("${ref.column}", ?) > 0`,
          [loser]
        );
    for (const row of rows) {
      const next = ref.rewrite(row, loser, winner);
      if (next) repointLocalRow(ctx, ref.table, row, next);
    }
  }
  for (const setting of SETTING_REFERENCES) {
    if (setting.target !== name) continue;
    const value = dbGetSetting(setting.key);
    if (value === null) continue;
    const next = setting.rewrite(value, loser, winner);
    if (next !== null) dbSetSetting(setting.key, next);
  }
  afterFold(name, winner);
}

/**
 * Rewrites one local row after a reference in it moved. A reference that is
 * part of the row's own key (a list entry is keyed by item and list) moves the
 * row, and it may land on a row already there — the same entry reached from
 * both copies — which is folded rather than replaced. A reference that is part
 * of a natural key (a product is unique per item) may clash the same way.
 */
function repointLocalRow(ctx: FoldContext, name: string, before: BackupRow, after: BackupRow): void {
  const table = trackedTable(name);
  if (!table) return;
  const oldKey = rowKeyOf(table, before);
  const newKey = rowKeyOf(table, after);
  if (oldKey === null || newKey === null) return;

  if (oldKey !== newKey) {
    const oldWhere = keyClause(table, oldKey);
    db.runSync(`DELETE FROM "${name}" WHERE ${oldWhere.sql}`, oldWhere.values);
    // A substitute pointing at itself is no substitute.
    if (name === 'grocery_item_subs' && after.item_id === after.sub_item_id) return;
    const newWhere = keyClause(table, newKey);
    const existing = db.getFirstSync<BackupRow>(`SELECT * FROM "${name}" WHERE ${newWhere.sql}`, newWhere.values);
    if (existing) updateRowStampNow(name, newWhere, foldRows(name, existing, after));
    else insertRowStampNow(name, after);
    return;
  }

  const placed = foldClashes(ctx, name, after);
  if (!placed) return;
  updateRowStampNow(name, keyClause(table, newKey), placed.row);
}

/**
 * Folds `row` against any local row naming the same thing. Returns the row to
 * write — which may have absorbed others, in which case `folded` says it is a
 * local change to stamp now — or null when `row` lost and was folded into an
 * existing row instead, which has already been written.
 */
function foldClashes(ctx: FoldContext, name: string, row: BackupRow): { row: BackupRow; folded: boolean } | null {
  let current = row;
  let folded = false;
  for (const other of naturalKeyClashes(name, current)) {
    const mine = String(current.id);
    const theirs = String(other.id);
    if (foldWinner(mine, theirs) === mine) {
      current = { ...foldRows(name, current, other), id: mine };
      foldAway(ctx, name, theirs, mine, other);
      folded = true;
    } else {
      const merged = { ...foldRows(name, other, current), id: theirs };
      updateRowStampNow(name, { sql: 'id = ?', values: [theirs] }, merged);
      foldAway(ctx, name, mine, theirs, current);
      return null;
    }
  }
  return { row: current, folded };
}

/**
 * An incoming row for an id this device already folded away: a peer that
 * edited the loser before it heard of the fold. Its values fold into the
 * survivor rather than bringing the loser back. Returns false when `row` isn't
 * one of those.
 */
function absorbAliasedRow(ctx: FoldContext, name: string, row: BackupRow): boolean {
  if (typeof row.id !== 'string') return false;
  const winner = resolveAlias(ctx, name, row.id);
  if (winner === row.id) return false;
  // A peer that renamed the loser before it heard of the fold has made it a
  // different thing, no longer a duplicate: absorbed into the survivor its
  // rename was lost on this device while the peer kept both. Told from a stale
  // copy of the same row by the name it had when it folded (a survivor renamed
  // since would otherwise look like the loser had been). A newer deletion of the
  // loser still wins, as for any row; then it folds in as before.
  const folded = ctx.loserKeys.get(`${name}|${row.id}`);
  const now = identityOf(name, row);
  if (folded && now !== null && now !== folded && typeof row.updated_at === 'string') {
    const tombstone = db.getFirstSync<{ deleted_at: string }>(
      `SELECT deleted_at FROM ${SYNC_DELETIONS_TABLE} WHERE table_name = ? AND row_key = ?`,
      [name, row.id]
    );
    if (!tombstone || !remoteDeletionWins(row.updated_at, tombstone.deleted_at)) {
      removeAlias(ctx, name, row.id);
      return false;
    }
  }
  const local = db.getFirstSync<BackupRow>(`SELECT * FROM "${name}" WHERE id = ?`, [winner]);
  if (local) {
    updateRowStampNow(name, { sql: 'id = ?', values: [winner] }, { ...foldRows(name, local, row), id: winner });
    noteApplyWrite(name);
    afterFold(name, winner);
  }
  return true;
}

/**
 * Whether a task with this id was deleted, here or on a peer, within the
 * tombstone window. A derived id is the same on every device, so this is how a
 * pass that writes one learns the row it is about to write was already
 * written and deleted.
 */
export function dbTaskWasDeleted(id: string): boolean {
  return dbTaskTombstone(id) !== null;
}

/** A task's tombstone: when it was deleted, and when and how that deletion arrived here. */
export interface TaskTombstone {
  deletedAt: string;
  /** When a peer's deletion was applied here; null for one made on this database. */
  receivedAt: string | null;
  /** The transport a peer's deletion came in on; null for one made here. */
  source: string | null;
}

/**
 * The tombstone a task id left within the tombstone window, or null. What the
 * apply checks before inserting a peer's copy of a row it doesn't hold: a copy
 * last edited at or before `deletedAt` is refused (`remoteDeletionWins`).
 */
export function dbTaskTombstone(id: string): TaskTombstone | null {
  const row = db.getFirstSync<{ deleted_at: string; received_at: string | null; source: string | null }>(
    `SELECT deleted_at, received_at, source FROM ${SYNC_DELETIONS_TABLE} WHERE table_name = 'tasks' AND row_key = ?`,
    [id]
  );
  return row ? { deletedAt: row.deleted_at, receivedAt: row.received_at ?? null, source: row.source ?? null } : null;
}

/**
 * Keeps a peer's deletion of a row this device doesn't hold, under the peer's
 * time, unless a later deletion of it is already here. Recorded as received,
 * the way an applied deletion is, so it is relayed to the other transports
 * rather than sent back to the one it came from.
 */
function recordRemoteTombstone(deletion: SyncPayload['deletions'][number], transport?: string): void {
  const existing = db.getFirstSync<{ deleted_at: string }>(
    `SELECT deleted_at FROM ${SYNC_DELETIONS_TABLE} WHERE table_name = ? AND row_key = ?`,
    [deletion.table, deletion.rowKey]
  );
  if (existing && existing.deleted_at >= deletion.deletedAt) return;
  db.runSync(
    `INSERT OR REPLACE INTO ${SYNC_DELETIONS_TABLE} (table_name, row_key, deleted_at, received_at, source)
     VALUES (?, ?, ?, ${NOW_EXPR}, ?)`,
    [deletion.table, deletion.rowKey, deletion.deletedAt, transport ?? null]
  );
}

export function dbApplySyncChanges(payload: SyncPayload, transport?: string): ApplyReport {
  const writes = { tables: new Set<string>(), settingKeys: new Set<string>(), folded: false };
  applyWrites = writes;
  const folded = new Set<string>();
  applyFoldedTallies = folded;
  try {
    // A peer's counts are not this device's changes to them.
    const report = withTalliesPaused(() => applySyncChanges(payload, transport));
    recordFoldedTallies(folded);
    report.changedTables = [...writes.tables];
    report.changedSettingKeys = [...writes.settingKeys];
    report.folded = writes.folded;
    return report;
  } finally {
    applyWrites = null;
    applyFoldedTallies = null;
  }
}

/** Tally rows a fold in the apply under way wrote into, as `table\0id`. */
let applyFoldedTallies: Set<string> | null = null;

/** Runs `fn` with the tally triggers paused (`tally_guard`), and turns them back on after. */
function withTalliesPaused<T>(fn: () => T): T {
  const was = db.getFirstSync<{ suspended: number }>('SELECT suspended FROM tally_guard LIMIT 1')?.suspended ?? 0;
  // Written whole rather than updated, so a missing row (none yet, or wiped)
  // can't leave the triggers running.
  db.runSync('INSERT OR REPLACE INTO tally_guard (id, suspended) VALUES (1, 1)');
  try {
    return fn();
  } finally {
    db.runSync('INSERT OR REPLACE INTO tally_guard (id, suspended) VALUES (1, ?)', [was]);
  }
}

/** The key columns and table entry for a tally table, as SYNC_TRACKED_TABLES lists it. */
function tallyTable(name: string) {
  return SYNC_TRACKED_TABLES.find(t => t.name === name) ?? null;
}

/** A tally row's period: its period column's value, or '' for a count kept for no period. */
function periodOf(row: BackupRow, period: string | undefined): string {
  if (!period) return '';
  const value = row[period];
  return typeof value === 'string' ? value : '';
}

/**
 * Puts each named row's counts back to what their change records add up to,
 * after a sync wrote a peer's row or records. Keeps the row's stamp, as
 * `recomputeQuotaTallies` does, and runs with the triggers paused, so the
 * recount is no change of this device's. Returns the rows it changed, as
 * `[table, rowKey]`.
 */
function recomputeTallies(rows: Iterable<string>): [string, string][] {
  const changed: [string, string][] = [];
  for (const entry of new Set(rows)) {
    const [name, rowKey] = entry.split('\u0000');
    const table = tallyTable(name);
    const fields = SYNC_TALLIES[name];
    if (!table || !fields) continue;
    const where = rowKeyWhere(table, rowKey);
    const row = db.getFirstSync<BackupRow>(`SELECT * FROM "${name}" WHERE ${where.sql}`, where.values);
    if (!row) continue;
    const sets: string[] = [];
    const values: (number | null)[] = [];
    for (const { column, period } of fields) {
      const changes = db
        .getAllSync<{ id: string; kind: string; amount: number | null; at: string }>(
          'SELECT id, kind, amount, at FROM tally_changes WHERE tbl = ? AND row_key = ? AND field = ? AND period = ?',
          [name, rowKey, column, periodOf(row, period)]
        )
        .map((c): TallyChange => ({ id: c.id, kind: c.kind === 'set' ? 'set' : 'add', amount: c.amount, at: c.at }));
      const value = tallyValue(changes);
      if (value === undefined) continue;
      const current = row[column] === null || row[column] === undefined ? null : Number(row[column]);
      if (current === value) continue;
      sets.push(`"${column}" = ?`);
      values.push(value);
    }
    if (sets.length === 0) continue;
    db.runSync(`UPDATE "${name}" SET ${sets.join(', ')} WHERE ${where.sql}`, [...values, ...where.values]);
    restoreStamp(name, where.sql, where.values, row.updated_at ?? null);
    changed.push([name, rowKey]);
  }
  return changed;
}

/** `WHERE` for one row by its sync key (composite keys joined by KEY_SEPARATOR). */
function rowKeyWhere(table: { key: readonly string[] }, rowKey: string): { sql: string; values: string[] } {
  const parts = table.key.length === 1 ? [rowKey] : rowKey.split(KEY_SEPARATOR);
  return { sql: table.key.map(c => `"${c}" = ?`).join(' AND '), values: parts };
}

/**
 * Records the counts a fold just wrote (the larger of two) as this device's
 * own `set`s, so a recount keeps them and the next sync tells the peers.
 */
function recordFoldedTallies(rows: ReadonlySet<string>): void {
  for (const entry of rows) {
    const [name, id] = entry.split('\u0000');
    const fields = SYNC_TALLIES[name];
    // Only a table keyed by id folds rows together.
    if (!fields || tallyTable(name)?.key.join() !== 'id') continue;
    const row = db.getFirstSync<BackupRow>(`SELECT * FROM "${name}" WHERE id = ?`, [id]);
    if (!row) continue;
    for (const { column, period } of fields) {
      db.runSync(
        `INSERT INTO tally_changes (id, tbl, row_key, field, period, kind, amount, at)
         VALUES (?, ?, ?, ?, ?, 'set', ?, ${NOW_EXPR})`,
        [generateId(), name, id, column, periodOf(row, period), (row[column] as number | null) ?? null]
      );
    }
  }
}

/**
 * Drops change records nothing reads any more: those of rows that are gone,
 * those of a period a row has moved past, and those before a count's latest
 * set, once older than `before`. Deletes travel as tombstones.
 */
export function dbPruneTallyChanges(before: string): void {
  withTransaction(() => {
    for (const [name, fields] of Object.entries(SYNC_TALLIES)) {
      const table = tallyTable(name);
      if (!table) continue;
      const key = table.key.map(c => `t."${c}"`).join(` || '${KEY_SEPARATOR}' || `);
      db.runSync(
        `DELETE FROM tally_changes WHERE tbl = ? AND row_key NOT IN (SELECT ${key} FROM "${name}" t)`,
        [name]
      );
      for (const { column, period } of fields) {
        if (!period) continue;
        db.runSync(
          `DELETE FROM tally_changes WHERE tbl = ? AND field = ? AND at < ? AND id NOT LIKE 'tally-base:%'
             AND period <> COALESCE((SELECT t."${period}" FROM "${name}" t WHERE ${key} = tally_changes.row_key), '')`,
          [name, column, before]
        );
        db.runSync(
          `DELETE FROM tally_changes WHERE tbl = ? AND field = ? AND id LIKE 'tally-base:%'
             AND period <> COALESCE((SELECT t."${period}" FROM "${name}" t WHERE ${key} = tally_changes.row_key), '')
             AND NOT EXISTS (SELECT 1 FROM tally_changes c WHERE c.tbl = tally_changes.tbl AND c.row_key = tally_changes.row_key
               AND c.field = tally_changes.field AND c.period = tally_changes.period AND c.id <> tally_changes.id)`,
          [name, column]
        );
      }
    }
    db.runSync(
      `DELETE FROM tally_changes WHERE at < ? AND EXISTS (
         SELECT 1 FROM tally_changes s WHERE s.tbl = tally_changes.tbl AND s.row_key = tally_changes.row_key
           AND s.field = tally_changes.field AND s.period = tally_changes.period AND s.kind = 'set'
           AND s.at > tally_changes.at)`,
      [before]
    );
  });
}

function applySyncChanges(payload: SyncPayload, transport?: string): ApplyReport {
  const report = emptyApplyReport();

  withTransaction(() => {
    const ctx = loadFoldContext();
    // Grocery rows whose on-list mirror this apply may have left wrong: an item
    // row arrives with the peer's copy of it, and an entry arriving or leaving
    // changes what it should be. Recomputed once at the end, after every table
    // and deletion, since a payload's tables arrive in no particular order.
    const groceryItemIds = new Set<string>();
    // Tasks whose count a peer's row or change record may have moved, put back
    // to what their change records add up to once every row is in.
    const quotaTaskIds = new Set<string>();
    // Rows holding a running count (SYNC_TALLIES) a peer's row or change
    // record may have moved, as `table\0rowKey`, recounted the same way.
    const tallyRows = new Set<string>();
    for (const [name, rows] of Object.entries(payload.tables)) {
      const table = trackedTable(name);
      if (!table) {
        report.lossy += rows.length;
        continue;
      }
      // Never a device-local column, even from a peer that sends one (an older
      // build): the local value is this device's own and must survive the
      // apply. See SYNC_DEVICE_LOCAL_COLUMNS.
      const columns = dbTableColumns(name);
      const known = new Set(columns);
      const allowed = columns.filter(c => !isDeviceLocalColumn(name, c));

      for (const received of rows) {
        // A column this schema lacks is dropped by projectRow below, so this
        // device can't stand in for the payload (see ApplyReport.lossy).
        if (Object.keys(received).some(c => !known.has(c))) report.lossy++;
        // Pointed at the survivors of any fold first, since that can move the
        // row's own key (a list entry is keyed by the item it lists).
        const raw = remapReferences(ctx, name, received);
        const rowKey = rowKeyOf(table, raw);
        const remoteStamp = raw.updated_at;
        if (rowKey === null || typeof remoteStamp !== 'string') {
          report.skipped++;
          report.lossy++;
          continue;
        }
        // Checked again on the way in, not just on the way out. A peer on an
        // older or newer build decides its own allowlist, and a migration flag
        // arriving here would make this device skip that migration for good —
        // so this side refuses rather than trusting the sender's policy.
        if (name === 'settings' && !isSyncedSettingKey(rowKey)) {
          report.skipped++;
          report.lossy++;
          continue;
        }
        if (absorbAliasedRow(ctx, name, projectRow(raw, allowed))) {
          report.updated++;
          continue;
        }

        const where = keyClause(table, rowKey);
        const local = db.getFirstSync<{ updated_at: string | null }>(
          `SELECT updated_at FROM "${name}" WHERE ${where.sql}`,
          where.values
        );

        if (local && !remoteRowWins(local.updated_at, remoteStamp)) {
          report.skipped++;
          continue;
        }

        // No local row may mean this device deleted it. A peer's copy older
        // than that deletion is exactly what remoteDeletionWins would have
        // refused to keep, so it must not come back just because the delete
        // landed first; inserting it would also fire the undelete trigger and
        // erase the tombstone, leaving nothing to re-send. A later edit still
        // brings the row back, as designed.
        if (!local) {
          const tombstone = db.getFirstSync<{ deleted_at: string }>(
            `SELECT deleted_at FROM ${SYNC_DELETIONS_TABLE} WHERE table_name = ? AND row_key = ?`,
            [name, rowKey]
          );
          if (tombstone && remoteDeletionWins(remoteStamp, tombstone.deleted_at)) {
            report.skipped++;
            continue;
          }
        }

        const projected = projectRow(raw, allowed);
        if (Object.keys(projected).length === 0) {
          report.skipped++;
          continue;
        }
        // Another local row naming the same thing: fold rather than let the
        // unique index delete one of them.
        const placed = foldClashes(ctx, name, projected);
        if (!placed) {
          report.updated++;
          continue;
        }
        // Every path from here writes this row. Which meals changed is what the
        // calendar reconcile after the sync reads (#2950); it decides for itself
        // which of them hold an event of this device's.
        if (name === 'meal_plan_entries' && typeof placed.row.id === 'string') {
          report.mealEntryIds.push(placed.row.id);
        }
        // And which tasks, for their deadline events and time blocks: device-local
        // the same way, so the same reconcile is the only thing that reaches them.
        if (name === 'tasks' && typeof placed.row.id === 'string') {
          report.taskIds.push(placed.row.id);
        }
        noteApplyWrite(name, rowKey);
        if (name === 'tasks' && typeof placed.row.id === 'string') quotaTaskIds.add(placed.row.id);
        if (name === 'quota_changes' && typeof placed.row.task_id === 'string') quotaTaskIds.add(placed.row.task_id);
        if (SYNC_TALLIES[name]) tallyRows.add(`${name}\u0000${rowKey}`);
        if (name === 'tally_changes' && typeof placed.row.tbl === 'string' && typeof placed.row.row_key === 'string') {
          tallyRows.add(`${placed.row.tbl}\u0000${placed.row.row_key}`);
        }
        if (placed.folded) {
          if (local) updateRowStampNow(name, where, placed.row);
          else insertRowStampNow(name, placed.row);
          afterFold(name, String(placed.row.id));
          if (local) report.updated++;
          else report.inserted++;
          continue;
        }
        const row = placed.row;
        const columns = Object.keys(row);
        if (local) {
          // An existing row is updated column by column rather than replaced,
          // so a column the peer's build doesn't have keeps its local value.
          // A whole-row REPLACE reset it to the default, which a peer one
          // version behind did to every newer column on every edit. OR REPLACE
          // keeps the insert path's behaviour on a clash with another UNIQUE
          // column, rather than throwing and wedging the whole apply.
          const assignments = columns.map(c => `"${c}" = ?`).join(', ');
          db.runSync(
            `UPDATE OR REPLACE "${name}" SET ${assignments} WHERE ${where.sql}`,
            [...columns.map(c => row[c]), ...where.values]
          );
          report.updated++;
        } else {
          const quoted = columns.map(c => `"${c}"`).join(', ');
          const placeholders = columns.map(() => '?').join(', ');
          db.runSync(
            `INSERT OR REPLACE INTO "${name}" (${quoted}) VALUES (${placeholders})`,
            columns.map(c => row[c])
          );
          report.inserted++;
        }
        db.runSync(
          `INSERT OR REPLACE INTO ${SYNC_RECEIVED_TABLE} (table_name, row_key, source, received_at)
           VALUES (?, ?, ?, ${NOW_EXPR})`,
          [name, rowKey, transport ?? null]
        );
        if (name === 'grocery_items' && typeof row.id === 'string') groceryItemIds.add(row.id);
        if (name === 'grocery_list_items' && typeof row.item_id === 'string') groceryItemIds.add(row.item_id);
      }
    }

    // Each deletion, then the same one at the survivor's key where its own key
    // names a row folded away since (redirectedDeletion). The original stays: it
    // records the tombstone the peer's id needs.
    const deletions = payload.deletions.flatMap(d => {
      const t = trackedTable(d.table);
      const redirected = t ? redirectedDeletion(ctx, t, d) : null;
      return redirected ? [d, redirected] : [d];
    });
    for (const deletion of deletions) {
      const table = trackedTable(deletion.table);
      if (!table || (deletion.table === 'settings' && !isSyncedSettingKey(deletion.rowKey))) {
        report.lossy++;
        continue;
      }

      const where = keyClause(table, deletion.rowKey);
      const local = db.getFirstSync<{ updated_at: string | null }>(
        `SELECT updated_at FROM "${deletion.table}" WHERE ${where.sql}`,
        where.values
      );
      // Not here, either already gone or not yet arrived. Payloads from
      // several devices arrive in push order, not edit order, so the row this
      // deletes can still be on its way (a device that made it offline pushes
      // after the device that deleted it). The tombstone is kept so the
      // insert check above refuses that older copy when it lands; with no
      // tombstone the deleted row came back for good.
      if (!local) {
        recordRemoteTombstone(deletion, transport);
        continue;
      }

      if (!remoteDeletionWins(local.updated_at, deletion.deletedAt)) {
        report.deletionsRefused++;
        continue;
      }

      if (deletion.table === 'grocery_list_items') {
        const entry = db.getFirstSync<{ item_id: string }>(
          `SELECT item_id FROM grocery_list_items WHERE ${where.sql}`,
          where.values
        );
        if (entry) groceryItemIds.add(entry.item_id);
      }
      // The meal's event id is device-local, so this row is the only place it
      // lives: read it now or the event outlives the meal (#2950).
      if (deletion.table === 'meal_plan_entries') {
        const meal = db.getFirstSync<{
          calendar_event_id: string | null;
          calendar_event_external_id: string | null;
          date: string;
        }>(
          `SELECT calendar_event_id, calendar_event_external_id, date FROM meal_plan_entries WHERE ${where.sql}`,
          where.values
        );
        if (meal?.calendar_event_id) {
          report.removedMealEvents.push({
            eventId: meal.calendar_event_id,
            externalId: meal.calendar_event_external_id ?? null,
            date: meal.date,
          });
        }
      }
      // A task's deadline event, for the same reason. Not its time block, which
      // the app never deletes, nor its completion event, which is history.
      if (deletion.table === 'tasks') {
        const task = db.getFirstSync<{
          calendar_event_id: string | null;
          calendar_event_external_id: string | null;
        }>(
          `SELECT calendar_event_id, calendar_event_external_id FROM tasks WHERE ${where.sql}`,
          where.values
        );
        if (task?.calendar_event_id) {
          report.removedTaskEvents.push({
            eventId: task.calendar_event_id,
            externalId: task.calendar_event_external_id ?? null,
          });
        }
      }
      // A workout the Apple Watch measured is the watch's to retract, and only
      // the phone it is paired with can ask it: a delete made on another
      // device reaches it only here. Read before the delete, like the events.
      if (deletion.table === 'workout_sessions') {
        const session = db.getFirstSync<{ health_workout_id: string | null; measured_on_watch: number | null }>(
          `SELECT health_workout_id, measured_on_watch FROM workout_sessions WHERE ${where.sql}`,
          where.values
        );
        if (session && Number(session.measured_on_watch) === 1) {
          report.removedWatchWorkouts.push({ sessionId: deletion.rowKey, healthWorkoutId: session.health_workout_id ?? null });
        }
      }
      db.runSync(`DELETE FROM "${deletion.table}" WHERE ${where.sql}`, where.values);
      noteApplyWrite(deletion.table, deletion.rowKey);
      // The tombstone trigger just stamped this deletion with local now. Put
      // the peer's time back, or a third device hearing it relayed would take
      // it as newer than it is and delete an edit made after the real one; the
      // arrival goes in received_at, which is what relays it.
      db.runSync(
        `UPDATE ${SYNC_DELETIONS_TABLE}
            SET deleted_at = ?, received_at = ${NOW_EXPR}, source = ?
          WHERE table_name = ? AND row_key = ?`,
        [deletion.deletedAt, transport ?? null, deletion.table, deletion.rowKey]
      );
      // A session's sets go with it, as in dbDeleteWorkoutSession. The peer
      // tombstoned only the sets it had, so any this device logged before the
      // delete arrived would otherwise be left pointing at no session.
      if (deletion.table === 'workout_sessions') {
        db.runSync('DELETE FROM workout_sets WHERE session_id = ?', [deletion.rowKey]);
        noteApplyWrite('workout_sets');
      }
      report.deleted++;
    }

    for (const id of groceryItemIds) resyncGroceryHomeColumns(id);
    if (groceryItemIds.size > 0) noteApplyWrite('grocery_items');
    for (const id of recomputeQuotaTallies(quotaTaskIds)) {
      noteApplyWrite('tasks', id);
      report.quotaTallied.push(id);
      // A task whose own row didn't arrive is still a changed task, for the
      // store's delta reload and the event reconcile.
      if (!report.taskIds.includes(id)) report.taskIds.push(id);
    }
    // A row a fold wrote into keeps the fold's count (recordFoldedTallies).
    for (const entry of applyFoldedTallies ?? []) tallyRows.delete(entry);
    for (const [name, rowKey] of recomputeTallies(tallyRows)) {
      noteApplyWrite(name, rowKey);
      if (name === 'tasks' && !report.taskIds.includes(rowKey)) report.taskIds.push(rowKey);
    }
  });

  return report;
}

/**
 * Drops tombstones older than the retention window.
 *
 * Runs at startup from initDatabase. Kept exported so the transport can call
 * it after a successful round trip, but note that it must never be given a
 * shorter window than TOMBSTONE_RETENTION_DAYS on the reasoning there — a
 * tombstone dropped before every device has seen it resurrects the row.
 */
export function dbPruneSyncDeletions(olderThanDays = TOMBSTONE_RETENTION_DAYS): number {
  // Arrival records only matter until every transport has pushed past them,
  // and an alias only until every peer has stopped sending rows written before
  // the fold, so the tombstones' window is more than enough for both.
  db.runSync(
    `DELETE FROM ${SYNC_ALIASES_TABLE}
      WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    [`-${olderThanDays} days`]
  );
  db.runSync(
    `DELETE FROM ${SYNC_RECEIVED_TABLE}
      WHERE received_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    [`-${olderThanDays} days`]
  );
  const res = db.runSync(
    `DELETE FROM ${SYNC_DELETIONS_TABLE}
      WHERE deleted_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    [`-${olderThanDays} days`]
  );
  return res.changes ?? 0;
}

// ─── Settings ────────────────────────────────────────────────────────────────

export function dbGetSetting(key: string): string | null {
  return db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])?.value ?? null;
}

/**
 * Which of these link schemes a task, a chain step, a reward, a template item
 * or a title rule already carries. For the one-time pass that saves a retired
 * built-in app as a chip for whoever was using it (`adoptRetiredLinkApps`); a
 * chain step's link is inside the task's `cycle_items` JSON, hence the LIKE.
 */
export function dbLinkSchemesInUse(schemes: readonly string[]): string[] {
  return schemes.filter(scheme => {
    const task = db.getFirstSync<{ one: number }>(
      'SELECT 1 AS one FROM tasks WHERE link_url = ? OR cycle_items LIKE ? LIMIT 1',
      [scheme, `%"${scheme}"%`]
    );
    if (task) return true;
    if (db.getFirstSync<{ one: number }>('SELECT 1 AS one FROM rewards WHERE link_url = ? LIMIT 1', [scheme])) return true;
    // A template item's link is inside its `items` JSON, and a title rule's is
    // inside a settings value.
    return !!(
      db.getFirstSync<{ one: number }>('SELECT 1 AS one FROM templates WHERE items LIKE ? LIMIT 1', [`%"${scheme}"%`])
      ?? db.getFirstSync<{ one: number }>(
        "SELECT 1 AS one FROM settings WHERE key != 'savedLinks' AND value LIKE ? LIMIT 1",
        [`%"${scheme}"%`]
      )
    );
  });
}

/**
 * The whole settings table in one read. `useSettingsStore.initialize` wants
 * ~180 keys on the synchronous startup path, and asking for them one at a time
 * is ~180 round trips through the bridge for a table small enough to fit in a
 * single statement. Returns a Map rather than an object so a key that collides
 * with something on Object.prototype can't be read as a value that was never
 * stored.
 */
export function dbGetAllSettings(): Map<string, string> {
  const rows = db.getAllSync<{ key: string; value: string }>('SELECT key, value FROM settings');
  return new Map(rows.map(r => [r.key, r.value]));
}

export function dbSetSetting(key: string, value: string): void {
  db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
}

/** Every list of user-authored rules (`rules.list`). */
export type RuleListName = 'title' | 'weather' | 'event' | 'health' | 'screenTime' | 'blockOffer';

/** The settings key each list was stored under, as one JSON row, before `rules`. */
const RULE_LIST_SETTING_KEYS: Readonly<Record<RuleListName, string>> = {
  title: 'titleRules',
  weather: 'weatherRules',
  event: 'eventRules',
  health: 'healthRules',
  screenTime: 'screenTimeRules',
  blockOffer: 'blockOfferRules',
};

/** The oldest stamp a row can carry: any real edit, on any device, beats it. */
const OLDEST_STAMP = '1970-01-01T00:00:00.000Z';

const ruleListStartedKey = (list: RuleListName) => `rule_list_started_${list}`;

/**
 * Whether this list has ever been written on this device: by the copy out of
 * settings, a save, or seeding the shipped defaults. A list that was never
 * started gets its defaults; one emptied on purpose stays empty.
 */
export function dbRuleListStarted(list: RuleListName): boolean {
  return dbGetSetting(ruleListStartedKey(list)) === '1';
}

/** The list's rules as stored, in order, for the list's own parser. */
export function dbGetRuleBodies(list: RuleListName): unknown[] {
  const rows = db.getAllSync<{ body: string }>(
    'SELECT body FROM rules WHERE list = ? ORDER BY position, id', [list]
  );
  const out: unknown[] = [];
  for (const row of rows) {
    try { out.push(JSON.parse(row.body)); } catch (_) { /* a row that won't parse is skipped, as the old list's parser skipped an entry */ }
  }
  return out;
}

const ruleIdOf = (rule: unknown): string | null => {
  const id = rule && typeof rule === 'object' ? (rule as { id?: unknown }).id : null;
  return typeof id === 'string' && id ? id : null;
};

/**
 * The shipped defaults, for a list this device has never started. Stamped as
 * old as a row can be, so a peer that already edited or deleted a default
 * wins over this copy when the two meet; the ids are fixed, so two devices
 * seeding the same defaults write the same rows.
 */
export function dbSeedRuleList(list: RuleListName, rules: readonly unknown[]): void {
  withTransaction(() => {
    rules.forEach((rule, i) => {
      const id = ruleIdOf(rule);
      if (!id) return;
      db.runSync(
        'INSERT OR IGNORE INTO rules (list, id, position, body, updated_at) VALUES (?, ?, ?, ?, ?)',
        [list, id, i, JSON.stringify(rule), OLDEST_STAMP]
      );
    });
    dbSetSetting(ruleListStartedKey(list), '1');
  });
}

/**
 * Saves a whole list, writing only what changed: a rule whose body is the same
 * keeps its row and its stamp, so editing one rule here never beats an edit
 * to a different rule on another device. A rule already stored keeps its
 * position; a new one is placed between its neighbours in the list given, so
 * an undo putting a deleted rule back returns it where it was.
 */
export function dbSaveRuleList(list: RuleListName, rules: readonly unknown[]): void {
  withTransaction(() => {
    const existing = new Map(
      db.getAllSync<{ id: string; position: number; body: string }>(
        'SELECT id, position, body FROM rules WHERE list = ?', [list]
      ).map(r => [r.id, r])
    );
    const ids = rules.map(ruleIdOf);
    const positions: (number | null)[] = ids.map(id => (id && existing.has(id) ? existing.get(id)!.position : null));
    for (let i = 0; i < positions.length; i++) {
      if (positions[i] !== null || !ids[i]) continue;
      let prev: number | null = null;
      for (let j = i - 1; j >= 0 && prev === null; j--) prev = positions[j];
      let next: number | null = null;
      for (let j = i + 1; j < positions.length && next === null; j++) next = positions[j];
      positions[i] = prev === null && next === null ? i
        : prev === null ? next! - 1
        : next === null ? prev + 1
        : (prev + next) / 2;
    }
    const kept = new Set<string>();
    rules.forEach((rule, i) => {
      const id = ids[i];
      if (!id || kept.has(id)) return;
      kept.add(id);
      const body = JSON.stringify(rule);
      const row = existing.get(id);
      if (!row) {
        db.runSync('INSERT INTO rules (list, id, position, body) VALUES (?, ?, ?, ?)', [list, id, positions[i], body]);
      } else if (row.body !== body) {
        db.runSync('UPDATE rules SET body = ? WHERE list = ? AND id = ?', [body, list, id]);
      }
    });
    for (const id of existing.keys()) {
      if (!kept.has(id)) db.runSync('DELETE FROM rules WHERE list = ? AND id = ?', [list, id]);
    }
    dbSetSetting(ruleListStartedKey(list), '1');
  });
}

/**
 * Copies each list's JSON settings row into `rules`, stamped with that row's
 * own stamp (or now, for a restore). A list with no row is left unstarted, so
 * its defaults are seeded on load.
 */
function copyRuleListsFromSettings(opts: { stampNow?: boolean } = {}): void {
  for (const [list, key] of Object.entries(RULE_LIST_SETTING_KEYS) as [RuleListName, string][]) {
    const row = db.getFirstSync<{ value: string; updated_at: string | null }>(
      'SELECT value, updated_at FROM settings WHERE key = ?', [key]
    );
    if (!row) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(row.value); } catch (_) { parsed = null; }
    if (!Array.isArray(parsed)) continue;
    const stamp = opts.stampNow ? null : row.updated_at ?? OLDEST_STAMP;
    parsed.forEach((rule, i) => {
      const id = ruleIdOf(rule);
      if (!id) return;
      db.runSync(
        'INSERT OR REPLACE INTO rules (list, id, position, body, updated_at) VALUES (?, ?, ?, ?, ?)',
        [list, id, i, JSON.stringify(rule), stamp]
      );
    });
    dbSetSetting(ruleListStartedKey(list), '1');
  }
}

/** The rule lists whose rules carry a day mark, and the settings key each is stored under. */
export type RuleMarkList = 'weather' | 'health' | 'screenTime' | 'blockOffer';
/** `fired`: judged for that day. `ahead`: a weather rule's evening look at that day. */
export type RuleMarkKind = 'fired' | 'ahead';

const RULE_MARK_SETTING_KEYS: readonly (readonly [string, RuleMarkList])[] = [
  ['weatherRules', 'weather'],
  ['healthRules', 'health'],
  ['screenTimeRules', 'screenTime'],
  ['blockOfferRules', 'blockOffer'],
];

/** Whether this rule's mark of this kind is spent for `dayKey` (`rule_day_marks`). */
export function dbRuleMarkSpent(list: RuleMarkList, ruleId: string, kind: RuleMarkKind, dayKey: string): boolean {
  return !!db.getFirstSync(
    'SELECT 1 AS one FROM rule_day_marks WHERE list = ? AND rule_id = ? AND kind = ? AND day_key = ?',
    [list, ruleId, kind, dayKey]
  );
}

/** Spends the mark. Already spent is left alone, so the row and its stamp don't change. */
export function dbSpendRuleMark(list: RuleMarkList, ruleId: string, kind: RuleMarkKind, dayKey: string): void {
  db.runSync(
    'INSERT OR IGNORE INTO rule_day_marks (list, rule_id, kind, day_key) VALUES (?, ?, ?, ?)',
    [list, ruleId, kind, dayKey]
  );
}

/**
 * Every mark this rule has, for an edit that changed what the rule asks
 * (`clearMarksOnRuleEdit`) or a rule deleted. Deletes travel as tombstones, so
 * the other phone's copy goes too.
 */
export function dbClearRuleMarks(list: RuleMarkList, ruleId: string, kind?: RuleMarkKind): void {
  if (kind) db.runSync('DELETE FROM rule_day_marks WHERE list = ? AND rule_id = ? AND kind = ?', [list, ruleId, kind]);
  else db.runSync('DELETE FROM rule_day_marks WHERE list = ? AND rule_id = ?', [list, ruleId]);
}

/** Drops marks for days before `beforeDayKey`. Only today's and tomorrow's are ever read. */
export function dbPruneRuleMarks(beforeDayKey: string): void {
  db.runSync('DELETE FROM rule_day_marks WHERE day_key < ?', [beforeDayKey]);
}

// ==== Daily-target change records (quota_changes, utils/quotaLedger.ts) ====

/** A task's change records, as `quotaTally` reads them. The row that ended its day counts only while it is `closed`. */
function quotaChangesOf(taskId: string, closed: boolean): QuotaChange[] {
  const closeId = derivedId(spawnSeed.quotaClose(taskId));
  return db
    .getAllSync<{ id: string; kind: string; count: number; streak: number; tap_times: string | null; undoes: string | null; at: string }>(
      'SELECT id, kind, count, streak, tap_times, undoes, at FROM quota_changes WHERE task_id = ?',
      [taskId]
    )
    .filter(r => closed || r.id !== closeId)
    .map(r => ({
      id: r.id,
      kind: r.id === closeId ? 'close' : r.kind === 'set' || r.kind === 'undo' ? r.kind : 'tap',
      count: Number(r.count) || 0,
      streak: Number(r.streak) || 0,
      tapTimes: parseIdList(r.tap_times),
      undoes: r.undoes ?? null,
      at: r.at,
    }));
}

/** What a task's change records add up to, or null when it has none to start from. */
export function dbQuotaTally(taskId: string): QuotaTally | null {
  return quotaTallyOf(taskId, isStoredTaskCompleted(taskId));
}

function quotaTallyOf(taskId: string, closed: boolean): QuotaTally | null {
  return quotaTally(quotaChangesOf(taskId, closed));
}

function isStoredTaskCompleted(taskId: string): boolean {
  return db.getFirstSync<{ completed: number | null }>('SELECT completed FROM tasks WHERE id = ?', [taskId])?.completed === 1;
}

type QuotaColumns = Pick<Task, 'progressCount' | 'streakCount' | 'quotaTapTimes'>;

function storedQuotaColumns(taskId: string): QuotaColumns | null {
  const row = db.getFirstSync<{ progress_count: number | null; streak_count: number | null; quota_tap_times: string | null }>(
    'SELECT progress_count, streak_count, quota_tap_times FROM tasks WHERE id = ?',
    [taskId]
  );
  if (!row) return null;
  return {
    progressCount: Number(row.progress_count) || 0,
    streakCount: Number(row.streak_count) || 0,
    quotaTapTimes: parseIdList(row.quota_tap_times),
  };
}

function insertQuotaSet(taskId: string, values: QuotaColumns, at: string, id: string = generateId()): void {
  db.runSync(
    `INSERT OR IGNORE INTO quota_changes (id, task_id, kind, count, streak, tap_times, undoes, at)
     VALUES (?, ?, 'set', ?, ?, ?, NULL, ?)`,
    [
      id, taskId, values.progressCount, values.streakCount,
      values.quotaTapTimes?.length ? JSON.stringify(values.quotaTapTimes) : null, at,
    ]
  );
}

/**
 * Gives a task with no `set` row one from its own columns, dated at the epoch
 * under a derived id, so the tap about to be written has a count to add to and
 * two phones starting the same task write one row.
 */
function ensureQuotaBase(taskId: string): void {
  const stored = storedQuotaColumns(taskId);
  if (stored) startQuotaFrom(taskId, stored);
}

function startQuotaFrom(taskId: string, values: QuotaColumns): void {
  const hasSet = db.getFirstSync(
    `SELECT 1 AS one FROM quota_changes WHERE task_id = ? AND kind = 'set' AND id <> ?`,
    [taskId, derivedId(spawnSeed.quotaClose(taskId))]
  );
  if (!hasSet) insertQuotaSet(taskId, values, OLDEST_STAMP, derivedId(spawnSeed.quotaBase(taskId)));
}

// While true, a task closed by the writes under way is closed by the day ending (dbClosingDay).
let closingDay = false;

/**
 * Runs the writes that end a target's day. A completion a person makes says
 * what the count is; a day going by doesn't, and this device may not have
 * heard of every tap yet: one that was offline overnight recorded its own old
 * count as the latest word, and a target the phone had finished went back to
 * 0 with its streak gone. So here a close records the streak it leaves and no
 * count, dated by what this device knew (`close` in utils/quotaLedger.ts).
 */
export function dbClosingDay<T>(fn: () => T): T {
  const was = closingDay;
  closingDay = true;
  try {
    return fn();
  } finally {
    closingDay = was;
  }
}

function writeQuotaClose(task: Task): void {
  const id = derivedId(spawnSeed.quotaClose(task.id));
  const last = db.getFirstSync<{ at: string | null }>(
    'SELECT MAX(at) AS at FROM quota_changes WHERE task_id = ? AND id <> ?', [task.id, id]
  )?.at ?? OLDEST_STAMP;
  db.runSync(
    `INSERT INTO quota_changes (id, task_id, kind, count, streak, tap_times, undoes, at)
     VALUES (?, ?, 'set', ?, ?, ?, NULL, ?)
     ON CONFLICT (id) DO UPDATE SET count = excluded.count, streak = excluded.streak, tap_times = excluded.tap_times, at = excluded.at`,
    [id, task.id, task.progressCount, task.streakCount, task.quotaTapTimes?.length ? JSON.stringify(task.quotaTapTimes) : null, justAfter(last)]
  );
}

/** One millisecond on: the first stamp that beats `stamp`, and the last that loses to anything written after it. */
function justAfter(stamp: string): string {
  return new Date(Date.parse(stamp) + 1).toISOString();
}

/**
 * Writes the rows a target's day ending leaves (`planQuotaRollover`): the ones
 * it closes, updated, and the new day's, inserted (the caller leaves out any
 * already here).
 *
 * Each goes out stamped just after the row it was worked out from, not now.
 * The merge keeps the later stamp (`remoteRowWins`), and this is only what the
 * day looked like from here: stamped now, a device that was offline overnight
 * beat the phone that had finished the target, and reset its streak. What a
 * person did elsewhere since is later than what this device knew, so it wins,
 * and a day it leaves open is closed again (`recloseQuotas`). An old stamp
 * falls outside the next push's window, so each row is listed as received,
 * from nowhere, for the push to pick up (`relayReceivedRows`).
 */
export function dbWriteQuotaRollover(closed: readonly Task[], spawned: readonly Task[]): void {
  withTransaction(() => dbClosingDay(() => {
    const stamps = new Map<string, string>();
    for (const row of closed) {
      const known = db.getFirstSync<{ updated_at: string | null }>('SELECT updated_at FROM tasks WHERE id = ?', [row.id])?.updated_at;
      dbUpdateTask(row);
      if (known) stamps.set(row.id, justAfter(known));
    }
    for (const row of spawned) {
      dbInsertTask(row);
      if (row.targetCount !== null) startQuotaFrom(row.id, row);
      const from = stamps.get(row.parentId ?? row.previousOccurrenceId ?? '');
      if (from) stamps.set(row.id, from);
    }
    for (const [id, stamp] of stamps) stampDerivedRow('tasks', id, stamp);
    for (const row of spawned) {
      const stamp = stamps.get(row.id);
      if (stamp && row.targetCount !== null) stampDerivedRow('quota_changes', derivedId(spawnSeed.quotaBase(row.id)), stamp);
    }
  }));
}

/**
 * Starts the day after `closed` from the streak `closed` ended with, when that
 * day is already here: it synced in from a device that closed the one before
 * without its last units. Its own taps stand. Returns whether anything changed.
 */
export function dbCarryQuotaStreak(closed: Task, nextId: string): boolean {
  const baseId = derivedId(spawnSeed.quotaBase(nextId));
  const base = db.getFirstSync<{ streak: number }>('SELECT streak FROM quota_changes WHERE id = ?', [baseId]);
  if (!base || Number(base.streak) === closed.streakCount) return false;
  withTransaction(() => {
    db.runSync('UPDATE quota_changes SET streak = ? WHERE id = ?', [closed.streakCount, baseId]);
    recomputeQuotaTallies([nextId]);
  });
  return true;
}

/** Puts a row's stamp at `stamp`, and has the next push to every transport send it though the stamp is old. */
function stampDerivedRow(table: 'tasks' | 'quota_changes', id: string, stamp: string): void {
  restoreStamp(table, 'id = ?', [id], stamp);
  db.runSync(
    `INSERT OR REPLACE INTO ${SYNC_RECEIVED_TABLE} (table_name, row_key, source, received_at) VALUES (?, ?, NULL, ${NOW_EXPR})`,
    [table, id]
  );
}

/**
 * One unit logged on a daily target, at `at` (the instant the caller also
 * appends to `quotaTapTimes`). `streak` is what the unit adds to the streak (1
 * for a target that counts units, else 0). Returns the tap's id, which its coins
 * are keyed by (`spawnSeed.coinTapRow`). Write it before the task row, so
 * `dbUpdateTask` finds the row's new count already accounted for.
 */
export function dbLogQuotaTap(taskId: string, at: string, streak: number): string {
  ensureQuotaBase(taskId);
  const id = generateId();
  db.runSync(
    `INSERT INTO quota_changes (id, task_id, kind, count, streak, tap_times, undoes, at)
     VALUES (?, ?, 'tap', 1, ?, NULL, NULL, ?)`,
    [id, taskId, streak, at]
  );
  return id;
}

/**
 * One unit taken back: the latest tap nothing has undone, under an id derived
 * from it, or a bare -1 when every tap since the latest set is already undone
 * (a count that came from a set). `streak` is what the undo takes off the
 * streak when no tap is named (0 or -1); a named tap's own is taken back.
 * Returns the tap undone, or null.
 */
export function dbUndoQuotaTap(taskId: string, at: string, streak: number): string | null {
  ensureQuotaBase(taskId);
  const tap = latestLiveTap(quotaChangesOf(taskId, isStoredTaskCompleted(taskId)));
  db.runSync(
    `INSERT OR IGNORE INTO quota_changes (id, task_id, kind, count, streak, tap_times, undoes, at)
     VALUES (?, ?, 'undo', -1, ?, NULL, ?, ?)`,
    tap
      ? [derivedId(spawnSeed.quotaUndo(tap.id)), taskId, -tap.streak, tap.id, at]
      : [generateId(), taskId, streak, null, at]
  );
  return tap?.id ?? null;
}

/**
 * Records a write that put a target's count, streak or tap times somewhere
 * outright (a reset, a completion, a reopen, the water log), as a `set` row,
 * so a sync's recompute starts from it rather than putting the old count back.
 * Called by `dbInsertTask` and `dbUpdateTask` for every task with a target, and
 * a no-op when nothing changed or when the rows already add up to the new
 * values (a tap's own write, which `dbLogQuotaTap` recorded first). A day that
 * ended with its count as it stood records only the streak (`dbClosingDay`).
 */
function noteQuotaWrite(task: Task, previous: QuotaColumns | null): void {
  if (task.targetCount === null) return;
  if (previous && tallyMatches(task, {
    progressCount: previous.progressCount,
    streakCount: previous.streakCount,
    tapTimes: [...(previous.quotaTapTimes ?? [])],
  })) return;
  if (closingDay && task.completed && previous) startQuotaFrom(task.id, previous);
  const tally = quotaTallyOf(task.id, task.completed);
  // A task that has never had a row and still holds nothing needs no start,
  // but for a streak it is carrying on. That one starts from the row every
  // device derives, so one that started the same day from an older streak,
  // offline, has it put right and keeps its own taps.
  if (!tally && !previous && task.progressCount === 0 && !(task.quotaTapTimes?.length)) {
    const any = db.getFirstSync('SELECT 1 AS one FROM quota_changes WHERE task_id = ?', [task.id]);
    if (!any) {
      if (task.streakCount !== 0) startQuotaFrom(task.id, task);
      return;
    }
  }
  if (tallyMatches(task, tally)) return;
  if (closingDay && task.completed && countMatches(task, tally)) {
    writeQuotaClose(task);
    return;
  }
  insertQuotaSet(task.id, task, new Date().toISOString());
}

/**
 * Puts a row's `updated_at` back to `stamp` after an update that was no edit of
 * this device's (a recompute, a keep-the-stamp write). It is a second statement
 * because the stamp trigger restamps an update that leaves `updated_at` as it
 * was. When the first update landed in the same millisecond as the old stamp,
 * the trigger already left it alone, so the stamp is as wanted and a second
 * statement would be the very no-op the trigger restamps, a millisecond later.
 */
function restoreStamp(table: string, whereSql: string, whereValues: SQLite.SQLiteBindValue[], stamp: string | number | null): void {
  const now = db.getFirstSync<{ updated_at: string | null }>(
    `SELECT updated_at FROM "${table}" WHERE ${whereSql}`, whereValues
  );
  if (!now || (now.updated_at ?? null) === stamp) return;
  db.runSync(`UPDATE "${table}" SET updated_at = ? WHERE ${whereSql}`, [stamp, ...whereValues]);
}

/**
 * Puts each named task's count, streak and tap times back to what its change
 * records add up to, after a sync wrote a peer's task row or change records.
 * Keeps the row's stamp, as `dbUpdateTaskReminderKeepingStamp` does: every
 * device derives the same values from the same rows, so the recompute is no
 * edit of this device's and must not beat a peer's. Returns the ids it changed.
 */
function recomputeQuotaTallies(taskIds: Iterable<string>): string[] {
  const changed: string[] = [];
  for (const id of new Set(taskIds)) {
    const row = db.getFirstSync<{
      updated_at: string | null; target_count: number | null; completed: number | null; streak_date: string | null; previous_occurrence_id: string | null;
    }>(
      'SELECT updated_at, target_count, completed, streak_date, previous_occurrence_id FROM tasks WHERE id = ?',
      [id]
    );
    const tally = quotaTallyOf(id, row?.completed === 1);
    if (!tally) continue;
    const stored = storedQuotaColumns(id);
    if (!stored || tallyMatches(stored, tally)) continue;
    // A target taken off the task leaves its rows behind; they no longer count.
    if (row?.target_count === null || row?.target_count === undefined) continue;
    db.runSync(
      'UPDATE tasks SET progress_count = ?, streak_count = ?, quota_tap_times = ? WHERE id = ?',
      [tally.progressCount, tally.streakCount, tally.tapTimes.length ? JSON.stringify(tally.tapTimes) : null, id]
    );
    // A streak given back needs the day it was last met, or the next finish starts it over at 1.
    if (tally.streakCount > 0 && !row.streak_date && row.previous_occurrence_id) {
      const before = db.getFirstSync<{ streak_date: string | null; prior_best_streak: number | null }>(
        'SELECT streak_date, prior_best_streak FROM tasks WHERE id = ?', [row.previous_occurrence_id]
      );
      db.runSync(
        'UPDATE tasks SET streak_date = ?, prior_best_streak = MAX(prior_best_streak, ?) WHERE id = ?',
        [before?.streak_date ?? null, Number(before?.prior_best_streak) || 0, id]
      );
    }
    restoreStamp('tasks', 'id = ?', [id], row.updated_at ?? null);
    changed.push(id);
  }
  return changed;
}

/**
 * Drops the change records of tasks that are gone, or finished more than
 * `keepDays` days ago. Nothing reads them once a task is closed for good: a
 * reopen writes a set of its own. Deletes travel as tombstones, so the other
 * phone's copies go too.
 */
export function dbPruneQuotaChanges(finishedBefore: string): void {
  db.runSync(
    `DELETE FROM quota_changes WHERE task_id NOT IN (SELECT id FROM tasks)
       OR task_id IN (SELECT id FROM tasks WHERE completed = 1 AND completed_at IS NOT NULL AND completed_at < ?)`,
    [finishedBefore]
  );
}

/** The days marked as not fully logged, which food statistics leave out. */
export function dbGetUnloggedDays(): string[] {
  return db.getAllSync<{ day_key: string }>('SELECT day_key FROM food_unlogged_days ORDER BY day_key')
    .map(row => row.day_key);
}

export function dbSetDayUnlogged(dayKey: string, unlogged: boolean): void {
  db.runSync(
    unlogged
      ? 'INSERT OR IGNORE INTO food_unlogged_days (day_key) VALUES (?)'
      : 'DELETE FROM food_unlogged_days WHERE day_key = ?',
    [dayKey],
  );
}

/** Every day the usage monitor has a reading for, oldest first (`screen_time_days`). */
export function dbGetScreenTimeDays(): { dayKey: string; minutes: number }[] {
  return db
    .getAllSync<{ day_key: string; minutes: number }>('SELECT day_key, minutes FROM screen_time_days ORDER BY day_key')
    .map(r => ({ dayKey: r.day_key, minutes: r.minutes }));
}

/**
 * Raises a day's reading to `minutes`, creating the day at that figure. Never
 * lowers one: a rung is a floor, so a late or repeated crossing for a lower
 * rung must leave the day where it is. Writing 0 is how a day is marked
 * watched before any rung fires.
 *
 * The update is guarded by a WHERE rather than written as MAX(): the table
 * syncs, every UPDATE restamps the row (see "Sync stamps" in
 * `.claude/rules/database.md`), and the app marks today watched on every
 * foreground, so an update that changed nothing would still win a merge
 * against a peer's newer reading.
 */
export function dbRaiseScreenTimeDay(dayKey: string, minutes: number): void {
  db.runSync(
    `INSERT INTO screen_time_days (day_key, minutes) VALUES (?, ?)
     ON CONFLICT(day_key) DO UPDATE SET minutes = excluded.minutes WHERE excluded.minutes > minutes`,
    [dayKey, minutes],
  );
}

/** Forgets every reading, for when the person turns the recording off. */
export function dbClearScreenTimeDays(): void {
  db.runSync('DELETE FROM screen_time_days');
}

/**
 * Removes a setting outright, rather than blanking it the way the nullable
 * settings do. Only one caller wants this: moving the API key to the keychain
 * has to leave *no* row behind, and an empty string is still a row holding the
 * name of a credential this app used to keep in plaintext.
 */
export function dbDeleteSetting(key: string): void {
  db.runSync('DELETE FROM settings WHERE key = ?', [key]);
}

// ─── Tasks ────────────────────────────────────────────────────────────────────

/** Task.attachments off its JSON column, keeping only whole entries with a `task-` file name. */
function parseTaskAttachments(raw: unknown): TaskAttachment[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((a): a is TaskAttachment =>
      !!a && typeof a.name === 'string' && /^task-[A-Za-z0-9._-]+$/.test(a.name)
      && (a.kind === 'photo' || a.kind === 'file') && typeof a.title === 'string');
  } catch {
    return [];
  }
}

/** A JSON array of strings from a TEXT column; anything else reads as null. */
function parseKeyList(raw: unknown): string[] | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : null;
  } catch {
    return null;
  }
}

function rowToTask(row: Record<string, unknown>): Task {
  return {
    id: row.id as string,
    title: row.title as string,
    notes: row.notes as string,
    completed: Boolean(row.completed),
    completedAt: (row.completed_at as string) ?? null,
    missedAt: (row.missed_at as string) ?? null,
    autoScheduledAt: (row.auto_scheduled_at as string) ?? null,
    createdAt: row.created_at as string,
    seenAt: (row.seen_at as string) ?? null,
    dueDate: (row.due_date as string) ?? null,
    deadline: (row.deadline as string) ?? null,
    deadlineOffsetDays: (row.deadline_offset_days as number | null) ?? null,
    deadlineMonthDay: (row.deadline_month_day as number | null) ?? null,
    deadlineTime: (row.deadline_time as string | null) ?? null,
    deadlineOnCalendar: Boolean(row.deadline_on_calendar),
    deferUntil: (row.defer_until as string) ?? null,
    timeSegments: parseTimeSegments(row.time_of_day),
    windowStart: (row.window_start as string) ?? null,
    windowEnd: (row.window_end as string) ?? null,
    windowStartSun: (row.window_start_sun as string) ?? null,
    windowEndSun: (row.window_end_sun as string) ?? null,
    recurrenceType: (row.recurrence_type as Task['recurrenceType']) ?? 'none',
    recurrenceInterval: (row.recurrence_interval as number) ?? 1,
    recurrenceDays: jsonArray(row.recurrence_days) as number[],
    recurrenceMonthDay: (row.recurrence_month_day as number | null) ?? null,
    recurrenceMonth: (row.recurrence_month as number | null) ?? null,
    recurrenceWeekOrdinal: (row.recurrence_week_ordinal as number | null) ?? null,
    recurrenceAnchorDay: (row.recurrence_anchor_day as number | null) ?? null,
    recurrenceAnchorDate: (row.recurrence_anchor_date as string | null) ?? null,
    waitingOnPersonId: (row.waiting_on_person_id as string | null) ?? null,
    waitingOnPersonSince: (row.waiting_on_person_since as string | null) ?? null,
    waitingFollowUpDeclinedAt: (row.waiting_follow_up_declined_at as string | null) ?? null,
    recurrenceEndDate: (row.recurrence_end_date as string) ?? null,
    recurrenceCount: (row.recurrence_count as number | null) ?? null,
    recurrenceFromCompletion: Boolean(row.recurrence_from_completion),
    recurrenceHolidays: row.recurrence_holidays === 'skip' || row.recurrence_holidays === 'move' ? row.recurrence_holidays : null,
    slotIn: row.slot_in === null || row.slot_in === undefined ? null : Boolean(row.slot_in),
    slotDecidedOn: (row.slot_decided_on as string | null) ?? null,
    slotWaitingSince: (row.slot_waiting_since as string | null) ?? null,
    quotaRampStep: (row.quota_ramp_step as number | null) ?? null,
    quotaRampEvery: (row.quota_ramp_every as number | null) ?? null,
    quotaRampGoal: (row.quota_ramp_goal as number | null) ?? null,
    quotaRampHits: (row.quota_ramp_hits as number | null) ?? 0,
    streakCountsUnits: Boolean(row.streak_counts_units),
    coinsPerTap: Boolean(row.coins_per_tap),
    logSavedMealId: (row.log_saved_meal_id as string | null) || null,
    logMealSlotByTime: Boolean(row.log_meal_slot_by_time),
    quotaPlaceIds: parseIdList(row.quota_place_ids),
    gateGroupId: (row.gate_group_id as string | null) ?? null,
    workoutRoutineId: (row.workout_routine_id as string | null) || null,
    workoutProgramId: (row.workout_program_id as string | null) || null,
    generatedReadyAt: (row.generated_ready_at as string | null) ?? null,
    quotaRestAfterLog: Boolean(row.quota_rest_after_log),
    quotaLoggedDayKey: (row.quota_logged_day_key as string | null) ?? null,
    quotaTapTimes: parseIdList(row.quota_tap_times),
    // Read only alongside a name, for the reason Task.medicationName gives.
    ...(typeof row.reminder_place_id === 'string' && row.reminder_place_id
      ? { reminderPlaceId: row.reminder_place_id, reminderPlaceOn: row.reminder_place_on === 'leave' ? 'leave' as const : 'arrive' as const }
      : {}),
    ...(row.attachments ? (() => {
      const attachments = parseTaskAttachments(row.attachments);
      return attachments.length > 0 ? { attachments } : {};
    })() : {}),
    ...((row.medication_name as string | null) && row.medication_extras
      ? (() => {
          const extras = parseMedicationExtras(row.medication_extras);
          return extras.length > 0 ? { medicationExtras: extras } : {};
        })()
      : {}),
    targetCount: (row.target_count as number | null) ?? null,
    progressCount: (row.progress_count as number) ?? 0,
    targetUnit: (row.target_unit as string | null) ?? null,
    allowOvershoot: Boolean(row.allow_overshoot),
    quotaIntervalMinutes: (row.quota_interval_minutes as number | null) ?? null,
    quotaReminders: Boolean(row.quota_reminders),
    quotaCountdownSeconds: (row.quota_countdown_seconds as number | null) ?? null,
    logSavedMealServings: (row.log_saved_meal_servings as number | null) ?? null,
    medicationChecklistSeen: parseKeyList(row.medication_checklist_seen),
    quotaStartedAt: (row.quota_started_at as string | null) ?? null,
    quotaAlwaysVisible: Boolean(row.quota_always_visible),
    followWaterTarget: Boolean(row.follow_water_target),
    // Anything but the one known alternative reads as 'day', which is both the
    // pre-column default and the safe way round: a weekly target misread as
    // daily is merely owed its whole count today, where a daily one misread as
    // weekly would quietly stop asking for six days.
    quotaPeriod: row.quota_period === 'week' ? 'week' : 'day',
    rotationEnabled: Boolean(row.rotation_enabled),
    rotationItems: parseRotationItems(jsonArray(row.rotation_items)),
    rotationLog: parseRotationLog(jsonArray(row.rotation_log)),
    rotationPeriodStart: (row.rotation_period_start as string | null) ?? null,
    rotationLastDone: parseRotationLastDone(jsonObject(row.rotation_last_done)),
    supplyCount: (row.supply_count as number | null) ?? null,
    supplyUnit: (row.supply_unit as string | null) ?? null,
    supplyRefillCount: (row.supply_refill_count as number | null) ?? null,
    // ?? 1 rather than ?? 0: the column defaults to 1 for rows written since
    // the migration, and a row read back through a path that predates it (a
    // backup restore, a sync payload from an older device) has to land on the
    // same floor rather than on a threshold that can never fire.
    supplyReorderAt: (row.supply_reorder_at as number | null) ?? 1,
    supplyLeadDays: (row.supply_lead_days as number | null) ?? null,
    supplyDeclinedAtCount: (row.supply_declined_at_count as number | null) ?? null,
    supplyGroceryItemId: (row.supply_grocery_item_id as string | null) ?? null,
    supplyOnOrder: (row.supply_on_order as number | null) ?? null,
    tags: jsonArray(row.tags) as string[],
    personIds: jsonArray(row.person_ids) as string[],
    category: (row.category as string) ?? null,
    sortOrder: row.sort_order as number,
    pinned: Boolean(row.pinned),
    pinnedOrder: (row.pinned_order as number) ?? 0,
    priority: ((row.priority as number) ?? 0) as Task['priority'],
    effort: ((row.effort as number) ?? 0) as Task['effort'],
    estimatedMinutes: (row.estimated_minutes as number | null) ?? null,
    streakCount: (row.streak_count as number) ?? 0,
    streakDate: (row.streak_date as string) ?? null,
    parentId: (row.parent_id as string) ?? null,
    groupId: (row.group_id as string) ?? null,
    projectId: (row.project_id as string) ?? null,
    reminderTime: (row.reminder_time as string) ?? null,
    reminderKind: ((row.reminder_kind as Task['reminderKind']) ?? 'notification'),
    reminderOffsetDays: (row.reminder_offset_days as number | null) ?? null,
    reminderTracksVisibility: Boolean(row.reminder_tracks_visibility),
    reminderTimeAnchor: (row.reminder_time_anchor as 'wallClock' | 'fixed' | null) ?? 'wallClock',
    reminderUtcOffsetMinutes: (row.reminder_utc_offset_minutes as number | null) ?? null,
    // Column names stay cycle_* — this is the pre-rename "Cycle" feature
    // (now "Chain") and renaming the columns would need a data migration
    // for existing installs. The JS-facing field names are the new ones.
    chainEnabled: Boolean(row.cycle_enabled),
    chainIndex: (row.cycle_index as number) ?? 0,
    chainItems: parseChainItems(jsonArray(row.cycle_items)),
    chainStepOnSchedule: Boolean(row.chain_step_on_schedule),
    followUpTaskEveryN: (row.extra_task_every_n as number | null) ?? null,
    followUpTaskTitle: (row.extra_task_title as string | null) ?? null,
    followUpTaskDraft: parseFollowUpTaskDraft(row.extra_task_draft as string | null),
    followUpTaskOneAtATime: row.extra_task_one_at_a_time === 1,
    followUpTaskAtEnd: row.extra_task_at_end === 1,
    weatherWait: parseWeatherWait(row.weather_wait),
    waitForSeriesEnd: row.wait_for_series_end === 1,
    rotationPlan: parseRotationPlan(row.rotation_plan),
    followUpTaskTally: (row.extra_task_tally as number) ?? 0,
    previousFollowUpTaskTally: (row.previous_extra_task_tally as number) ?? 0,
    followUpTaskSourceTitle: (row.extra_task_source_title as string | null) ?? null,
    followUpTaskSourceId: (row.extra_task_source_id as string | null) ?? null,
    vacationPause: Boolean(row.vacation_pause),
    excludeFromSuggestions: Boolean(row.exclude_from_suggestions),
    pinEachOccurrence: Boolean(row.pin_each_occurrence),
    bountyPushes: (row.bounty_pushes as number | null) ?? null,
    difficulty: row.difficulty === 'trivial' || row.difficulty === 'easy' || row.difficulty === 'normal' || row.difficulty === 'hard' ? row.difficulty : null,
    answerGate: parseAnswerGate(row.answer_gate),
    deliverableWhy: (row.deliverable_why as string | null) ?? null,
    deliverableRevisitIf: (row.deliverable_revisit_if as string | null) ?? null,
    timerStartedAt: (row.timer_started_at as string | null) ?? null,
    actualMinutes: (row.actual_minutes as number | null) ?? null,
    estimateBeforeTiming: (row.estimate_before_timing as number | null) ?? null,
    timedMinutes: (row.timed_minutes as number | null) ?? null,
    // Narrowed rather than cast: a column holding anything else is a row this
    // build doesn't understand, and "not a health-target task" is the safe read
    // of it — the alternative is a task whose readiness nothing can compute.
    healthMetric: (HEALTH_TARGET_METRICS as readonly unknown[]).includes(row.health_metric)
      ? (row.health_metric as HealthTargetMetric)
      : null,
    healthTarget: (row.health_target as number | null) ?? null,
    healthFollowGoal: Boolean(row.health_follow_goal),
    completionTimerMinutes: (row.completion_timer_minutes as number | null) ?? null,
    mission: parseMission(row.mission),
    alarmSound: parseAlarmSound(row.alarm_sound),
    alarmSoundPool: parseSoundPool(row.alarm_sound_pool),
    alarmLink: typeof row.alarm_link === 'string' && row.alarm_link !== '' ? row.alarm_link : null,
    alarmLinkLeavesOpen: Boolean(row.alarm_link_leaves_open),
    templateId: typeof row.template_id === 'string' && row.template_id !== '' ? row.template_id : null,
    experimentId: typeof row.experiment_id === 'string' && row.experiment_id !== '' ? row.experiment_id : null,
    completionTimerNote: (row.completion_timer_note as string | null) ?? null,
    completionTimerEndNote: (row.completion_timer_end_note as string | null) ?? null,
    completionTimerStartedAt: (row.completion_timer_started_at as string | null) ?? null,
    // Narrowed the same way healthMetric above is: an unrecognized column value
    // reads as "not logging", the safe answer for a row this build can't place.
    // The log_water_ml fallback is for a row written before this generalized
    // from water-only — see the log_health_metric migration's own comment.
    logHealthMetric: (NUTRIENT_KEYS as readonly string[]).includes(row.log_health_metric as string)
      ? (row.log_health_metric as NutrientKey)
      : ((row.log_water_ml as number | null) ? 'waterMl' : null),
    logHealthAmount: (row.log_health_metric as string | null)
      ? ((row.log_health_amount as number | null) ?? null)
      : ((row.log_water_ml as number | null) ?? null),
    penaltyMinutes: (row.penalty_minutes as number | null) ?? null,
    penaltyCutoffTime: (row.penalty_cutoff_time as string | null) ?? null,
    penaltyFiredAt: (row.penalty_fired_at as string | null) ?? null,
    penaltyCreditedAt: (row.penalty_credited_at as string | null) ?? null,
    gatesApps: row.gates_apps === 1,
    // A blank name reads as "not logging", so a row that somehow stored one
    // can't write nameless doses. The amount is kept only alongside a name,
    // for the reason Task.medicationName gives: the name is the switch.
    medicationName: ((row.medication_name as string | null) || null),
    medicationAmount: (row.medication_name as string | null)
      ? ((row.medication_amount as number | null) ?? null)
      : null,
    medicationUnit: (row.medication_name as string | null)
      ? ((row.medication_unit as string | null) || null)
      : null,
    // Narrowed the same way logHealthMetric above is: an unrecognized column
    // value reads as "not logging", the safe answer for a row this build
    // can't place.
    logMealSlot: (LOG_MEAL_SLOTS as readonly string[]).includes(row.log_meal_slot as string)
      ? (row.log_meal_slot as LogMealSlot)
      : null,
    timerElapsedSeconds: (row.timer_elapsed_seconds as number | null) ?? 0,
    previousOccurrenceId: (row.previous_occurrence_id as string | null) ?? null,
    seriesId: (row.series_id as string | null) ?? null,
    seriesMonthDays: jsonArray(row.series_month_days) as number[],
    seriesRepeatMonths: (row.series_repeat_months as number) ?? 1,
    previousStreakCount: (row.previous_streak_count as number) ?? 0,
    priorBestStreak: (row.prior_best_streak as number) ?? 0,
    previousStreakDate: (row.previous_streak_date as string) ?? null,
    showStreak: Boolean(row.show_streak),
    streakRequiresWindow: Boolean(row.streak_requires_window),
    // Anything but the one known alternative reads as 'positive', which is both
    // the pre-column default and the safe way round: a row misread as positive
    // is an ordinary task, where one misread as negative would be a task that
    // can no longer be completed.
    polarity: row.polarity === 'negative' ? 'negative' : 'positive',
    slipCount: (row.slip_count as number) ?? 0,
    slipDate: (row.slip_date as string) ?? null,
    slipAllowance: (row.slip_allowance as number | null) ?? null,
    doneByOtherAt: (row.done_by_other_at as string) ?? null,
    seriesDefaults: row.series_defaults ? (JSON.parse(row.series_defaults as string) as Partial<Task>) : null,
    archived: Boolean(row.archived),
    archivedAt: (row.archived_at as string) ?? null,
    linkUrl: (row.link_url as string) ?? null,
    phoneNumber: (row.phone_number as string) ?? null,
    emailAddress: (row.email_address as string) ?? null,
    blockedById: (row.blocked_by_id as string | null) ?? null,
    blockedByIds: parseStringList(row.blocked_by_ids),
    deliverableKind: (row.deliverable_kind as DeliverableKind | null) ?? null,
    deliverableValue: (row.deliverable_value as string | null) ?? null,
    deliverableOptions: parseStringList(row.deliverable_options),
    deliverableSetsAway: row.deliverable_sets_away === 1,
    followUpOn: (row.follow_up_on as string | null) ?? null,
    generatedKind: (row.generated_kind as GeneratedKind | null) ?? null,
    generatedSourceId: (row.generated_source_id as string | null) ?? null,
    pendingImport: parsePendingImport(row.pending_import),
    postponeCount: (row.postpone_count as number) ?? 0,
    postponeMuted: Boolean(row.postpone_muted),
    driftingSince: (row.drifting_since as string | null) ?? null,
    calendarEventId: (row.calendar_event_id as string | null) ?? null,
    logCompletionToCalendar: Boolean(row.log_completion_to_calendar),
    completionCalendarEventId: (row.completion_calendar_event_id as string | null) ?? null,
    timeBlockEventId: (row.time_block_event_id as string | null) ?? null,
    calendarEventExternalId: (row.calendar_event_external_id as string | null) ?? null,
    timeBlockExternalId: (row.time_block_external_id as string | null) ?? null,
    completionCalendarEventExternalId: (row.completion_calendar_event_external_id as string | null) ?? null,
    backfillDismissedFields: jsonArray(row.backfill_dismissed_fields) as string[],
    location: (row.location as string) ?? null,
  };
}

export function dbGetAllTasks(): Task[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM tasks ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToTask);
}

/** The highest task `sortOrder`, or 0 when there is none above it. One cell, where a new task's order needed every row. */
export function dbGetMaxTaskSortOrder(): number {
  return db.getFirstSync<{ m: number }>('SELECT MAX(0, COALESCE(MAX(sort_order), 0)) AS m FROM tasks')?.m ?? 0;
}

/** Every task id, one narrow column: what a delta reload diffs against to find deletions. */
export function dbGetTaskIds(): string[] {
  return db.getAllSync<{ id: string }>('SELECT id FROM tasks').map(r => r.id);
}

/** The named tasks only. Chunked under SQLite's bound-variable limit; ids no longer present are simply absent. */
export function dbGetTasksByIds(ids: string[]): Task[] {
  const out: Task[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db.getAllSync<Record<string, unknown>>(
      `SELECT * FROM tasks WHERE id IN (${chunk.map(() => '?').join(',')})`,
      chunk
    );
    for (const row of rows) out.push(rowToTask(row));
  }
  return out;
}

export function dbInsertTask(task: Task): void {
  insertTaskRow(task);
  noteQuotaWrite(task, null);
}

function insertTaskRow(task: Task): void {
  db.runSync(
    `INSERT INTO tasks (
      id, title, notes, completed, completed_at, created_at, seen_at,
      due_date, deadline, deadline_offset_days, deadline_month_day, deadline_time, defer_until, time_of_day, window_start, window_end,
      recurrence_type, recurrence_interval, recurrence_days, recurrence_month_day, recurrence_week_ordinal, recurrence_anchor_day, recurrence_anchor_date, recurrence_end_date, recurrence_count, recurrence_from_completion,
      tags, category, sort_order, pinned, priority, effort, estimated_minutes, streak_count, streak_date, parent_id, reminder_time,
      cycle_enabled, cycle_index, cycle_items, vacation_pause, timer_started_at, actual_minutes, previous_occurrence_id,
      previous_streak_count, previous_streak_date, series_defaults, group_id, archived, archived_at, project_id, link_url,
      timed_minutes, timer_elapsed_seconds, target_count, progress_count, series_id, series_month_days, series_repeat_months,
      show_streak, blocked_by_id, reminder_kind, chain_step_on_schedule, pending_import, missed_at, auto_scheduled_at,
      target_unit, phone_number, email_address, allow_overshoot, pinned_order, generated_kind,
      generated_source_id, postpone_count, postpone_muted, drifting_since,
      extra_task_every_n, extra_task_title, extra_task_draft, extra_task_one_at_a_time, extra_task_tally, previous_extra_task_tally, extra_task_source_title,
      deliverable_kind, deliverable_value, deadline_on_calendar, calendar_event_id,
      log_completion_to_calendar, completion_calendar_event_id, time_block_event_id,
      calendar_event_external_id, time_block_external_id, completion_calendar_event_external_id,
      streak_requires_window, backfill_dismissed_fields,
      supply_count, supply_unit, supply_refill_count, supply_reorder_at,
      supply_lead_days, supply_declined_at_count, supply_grocery_item_id, supply_on_order,
      person_ids, waiting_on_person_id, reminder_offset_days, exclude_from_suggestions,
      quota_interval_minutes, quota_reminders, quota_started_at, quota_always_visible, follow_water_target, quota_period,
      rotation_enabled, rotation_items, rotation_log, rotation_period_start, rotation_last_done, location,
      prior_best_streak, reminder_time_anchor, reminder_utc_offset_minutes, polarity, slip_count, slip_date,
      health_metric, health_target, health_follow_goal, completion_timer_minutes, completion_timer_note, completion_timer_end_note, completion_timer_started_at, log_health_metric, log_health_amount,
      penalty_minutes, penalty_cutoff_time, penalty_fired_at, penalty_credited_at, gates_apps,
      medication_name, medication_amount, medication_unit, log_meal_slot,
      estimate_before_timing, waiting_on_person_since, waiting_follow_up_declined_at,
      reminder_tracks_visibility, recurrence_month,
      blocked_by_ids, deliverable_options, deliverable_sets_away, follow_up_on, extra_task_source_id,
      pin_each_occurrence, bounty_pushes, difficulty, answer_gate, deliverable_why, deliverable_revisit_if, extra_task_at_end, weather_wait, wait_for_series_end, rotation_plan, slip_allowance, done_by_other_at, window_start_sun, window_end_sun, recurrence_holidays,
      quota_ramp_step, quota_ramp_every, quota_ramp_goal, quota_ramp_hits, streak_counts_units, log_saved_meal_id, coins_per_tap, log_meal_slot_by_time, quota_place_ids, gate_group_id, workout_routine_id, workout_program_id, generated_ready_at,
      slot_in, slot_decided_on, slot_waiting_since, quota_rest_after_log, quota_logged_day_key, quota_tap_times, medication_extras, attachments, reminder_place_id, reminder_place_on,
      mission, alarm_sound, alarm_link, alarm_link_leaves_open, alarm_sound_pool, template_id, experiment_id, quota_countdown_seconds, log_saved_meal_servings, medication_checklist_seen
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      task.id, task.title, task.notes, task.completed ? 1 : 0,
      task.completedAt, task.createdAt, task.seenAt, task.dueDate, task.deadline, task.deadlineOffsetDays ?? null, task.deadlineMonthDay ?? null, task.deadlineTime ?? null, task.deferUntil,
      task.timeSegments.length ? JSON.stringify(task.timeSegments) : null, task.windowStart, task.windowEnd,
      task.recurrenceType, task.recurrenceInterval,
      JSON.stringify(task.recurrenceDays), task.recurrenceMonthDay ?? null, task.recurrenceWeekOrdinal ?? null, task.recurrenceAnchorDay ?? null, task.recurrenceAnchorDate ?? null, task.recurrenceEndDate, task.recurrenceCount,
      task.recurrenceFromCompletion ? 1 : 0,
      JSON.stringify(task.tags), task.category ?? null, task.sortOrder,
      task.pinned ? 1 : 0, task.priority, task.effort, task.estimatedMinutes ?? null,
      task.streakCount, task.streakDate, task.parentId ?? null, task.reminderTime,
      task.chainEnabled ? 1 : 0, task.chainIndex, JSON.stringify(task.chainItems),
      task.vacationPause ? 1 : 0, task.timerStartedAt ?? null, task.actualMinutes ?? null,
      task.previousOccurrenceId ?? null,
      task.previousStreakCount, task.previousStreakDate,
      task.seriesDefaults ? JSON.stringify(task.seriesDefaults) : null,
      task.groupId ?? null,
      task.archived ? 1 : 0, task.archivedAt ?? null,
      task.projectId ?? null,
      task.linkUrl ?? null,
      task.timedMinutes ?? null, task.timerElapsedSeconds ?? 0,
      task.targetCount ?? null, task.progressCount,
      task.seriesId ?? null, JSON.stringify(task.seriesMonthDays), task.seriesRepeatMonths,
      task.showStreak ? 1 : 0,
      task.blockedById ?? null,
      task.reminderKind,
      task.chainStepOnSchedule ? 1 : 0,
      task.pendingImport ? JSON.stringify(task.pendingImport) : null,
      task.missedAt ?? null,
      task.autoScheduledAt ?? null,
      task.targetUnit ?? null,
      task.phoneNumber ?? null,
      task.emailAddress ?? null,
      task.allowOvershoot ? 1 : 0,
      task.pinnedOrder,
      task.generatedKind ?? null,
      task.generatedSourceId ?? null,
      task.postponeCount,
      task.postponeMuted ? 1 : 0,
      task.driftingSince ?? null,
      task.followUpTaskEveryN ?? null,
      task.followUpTaskTitle ?? null,
      task.followUpTaskDraft ? JSON.stringify(task.followUpTaskDraft) : null,
      task.followUpTaskOneAtATime ? 1 : 0,
      task.followUpTaskTally,
      task.previousFollowUpTaskTally,
      task.followUpTaskSourceTitle ?? null,
      task.deliverableKind ?? null,
      task.deliverableValue ?? null,
      task.deadlineOnCalendar ? 1 : 0,
      task.calendarEventId ?? null,
      task.logCompletionToCalendar ? 1 : 0,
      task.completionCalendarEventId ?? null,
      task.timeBlockEventId ?? null,
      task.calendarEventExternalId ?? null,
      task.timeBlockExternalId ?? null,
      task.completionCalendarEventExternalId ?? null,
      task.streakRequiresWindow ? 1 : 0,
      JSON.stringify(task.backfillDismissedFields),
      task.supplyCount ?? null,
      task.supplyUnit ?? null,
      task.supplyRefillCount ?? null,
      task.supplyReorderAt,
      task.supplyLeadDays ?? null,
      task.supplyDeclinedAtCount ?? null,
      task.supplyGroceryItemId ?? null,
      task.supplyOnOrder ?? null,
      JSON.stringify(task.personIds), task.waitingOnPersonId ?? null,
      task.reminderOffsetDays ?? null,
      task.excludeFromSuggestions ? 1 : 0,
      task.quotaIntervalMinutes ?? null,
      task.quotaReminders ? 1 : 0,
      task.quotaStartedAt ?? null,
      task.quotaAlwaysVisible ? 1 : 0,
      task.followWaterTarget ? 1 : 0,
      task.quotaPeriod,
      task.rotationEnabled ? 1 : 0,
      JSON.stringify(task.rotationItems),
      JSON.stringify(task.rotationLog),
      task.rotationPeriodStart ?? null,
      JSON.stringify(task.rotationLastDone),
      task.location ?? null,
      task.priorBestStreak,
      task.reminderTimeAnchor,
      task.reminderUtcOffsetMinutes ?? null,
      task.polarity,
      task.slipCount,
      task.slipDate ?? null,
      task.healthMetric ?? null,
      task.healthTarget ?? null,
      task.healthFollowGoal ? 1 : 0,
      task.completionTimerMinutes ?? null,
      task.completionTimerNote ?? null,
      task.completionTimerEndNote ?? null,
      task.completionTimerStartedAt ?? null,
      task.logHealthMetric ?? null,
      task.logHealthAmount ?? null,
      task.penaltyMinutes ?? null,
      task.penaltyCutoffTime ?? null,
      task.penaltyFiredAt ?? null,
      task.penaltyCreditedAt ?? null,
      task.gatesApps ? 1 : 0,
      task.medicationName ?? null,
      task.medicationAmount ?? null,
      task.medicationUnit ?? null,
      task.logMealSlot ?? null,
      task.estimateBeforeTiming ?? null,
      task.waitingOnPersonSince ?? null,
      task.waitingFollowUpDeclinedAt ?? null,
      task.reminderTracksVisibility ? 1 : 0,
      task.recurrenceMonth ?? null,
      JSON.stringify(task.blockedByIds ?? []),
      JSON.stringify(task.deliverableOptions ?? []),
      task.deliverableSetsAway ? 1 : 0,
      task.followUpOn ?? null,
      task.followUpTaskSourceId ?? null,
      task.pinEachOccurrence ? 1 : 0,
      task.bountyPushes ?? null,
      task.difficulty ?? null,
      task.answerGate ? JSON.stringify(task.answerGate) : null,
      task.deliverableWhy ?? null,
      task.deliverableRevisitIf ?? null,
      task.followUpTaskAtEnd ? 1 : 0,
      task.weatherWait ?? null,
      task.waitForSeriesEnd ? 1 : 0,
      task.rotationPlan ? JSON.stringify(task.rotationPlan) : null,
      task.slipAllowance ?? null,
      task.doneByOtherAt ?? null,
      task.windowStartSun ?? null, task.windowEndSun ?? null,
      task.recurrenceHolidays ?? null,
      task.quotaRampStep ?? null,
      task.quotaRampEvery ?? null,
      task.quotaRampGoal ?? null,
      task.quotaRampHits ?? 0,
      task.streakCountsUnits ? 1 : 0,
      task.logSavedMealId ?? null,
      task.coinsPerTap ? 1 : 0,
      task.logMealSlotByTime ? 1 : 0,
      JSON.stringify(task.quotaPlaceIds ?? []),
      task.gateGroupId ?? null,
      task.workoutRoutineId ?? null,
      task.workoutProgramId ?? null,
      task.generatedReadyAt ?? null,
      task.slotIn === null || task.slotIn === undefined ? null : task.slotIn ? 1 : 0,
      task.slotDecidedOn ?? null,
      task.slotWaitingSince ?? null,
      task.quotaRestAfterLog ? 1 : 0,
      task.quotaLoggedDayKey ?? null,
      task.quotaTapTimes?.length ? JSON.stringify(task.quotaTapTimes) : null,
      task.medicationName && task.medicationExtras?.length ? JSON.stringify(task.medicationExtras) : null,
      task.attachments?.length ? JSON.stringify(task.attachments) : null,
      task.reminderPlaceId ?? null,
      task.reminderPlaceId ? (task.reminderPlaceOn ?? 'arrive') : null,
      task.mission ? JSON.stringify(task.mission) : null,
      task.alarmSound ?? null,
      task.alarmLink ?? null,
      task.alarmLinkLeavesOpen ? 1 : 0,
      task.alarmSoundPool?.length ? JSON.stringify(task.alarmSoundPool) : null,
      task.templateId ?? null,
      task.experimentId ?? null,
      task.quotaCountdownSeconds ?? null,
      task.logSavedMealServings ?? null,
      task.medicationChecklistSeen ? JSON.stringify(task.medicationChecklistSeen) : null,
    ]
  );
}

// The columns `dbUpdateTask` writes, and `taskUpdateValues` below gives one
// value for each, in this order.
const TASK_UPDATE_SET = `
      title=?, notes=?, completed=?, completed_at=?, seen_at=?,
      due_date=?, deadline=?, deadline_offset_days=?, deadline_month_day=?, deadline_time=?, defer_until=?, time_of_day=?, window_start=?, window_end=?,
      recurrence_type=?, recurrence_interval=?, recurrence_days=?, recurrence_month_day=?, recurrence_week_ordinal=?, recurrence_anchor_day=?, recurrence_anchor_date=?, recurrence_end_date=?, recurrence_count=?, recurrence_from_completion=?,
      tags=?, category=?, sort_order=?, pinned=?, priority=?, effort=?, estimated_minutes=?,
      streak_count=?, streak_date=?, parent_id=?, reminder_time=?,
      cycle_enabled=?, cycle_index=?, cycle_items=?, vacation_pause=?, timer_started_at=?, actual_minutes=?,
      previous_occurrence_id=?, previous_streak_count=?, previous_streak_date=?, series_defaults=?, group_id=?,
      archived=?, archived_at=?, project_id=?, link_url=?,
      timed_minutes=?, timer_elapsed_seconds=?, target_count=?, progress_count=?, series_id=?, series_month_days=?, series_repeat_months=?,
      show_streak=?, blocked_by_id=?, reminder_kind=?, chain_step_on_schedule=?, pending_import=?, missed_at=?, auto_scheduled_at=?,
      target_unit=?, phone_number=?, email_address=?, allow_overshoot=?, pinned_order=?, generated_kind=?,
      generated_source_id=?, postpone_count=?, postpone_muted=?, drifting_since=?,
      extra_task_every_n=?, extra_task_title=?, extra_task_draft=?, extra_task_one_at_a_time=?, extra_task_tally=?, previous_extra_task_tally=?, extra_task_source_title=?,
      deliverable_kind=?, deliverable_value=?, deadline_on_calendar=?, calendar_event_id=?,
      log_completion_to_calendar=?, completion_calendar_event_id=?, time_block_event_id=?,
      calendar_event_external_id=?, time_block_external_id=?, completion_calendar_event_external_id=?,
      streak_requires_window=?, backfill_dismissed_fields=?,
      supply_count=?, supply_unit=?, supply_refill_count=?, supply_reorder_at=?,
      supply_lead_days=?, supply_declined_at_count=?, supply_grocery_item_id=?, supply_on_order=?,
      person_ids=?, waiting_on_person_id=?, reminder_offset_days=?, exclude_from_suggestions=?,
      quota_interval_minutes=?, quota_reminders=?, quota_started_at=?, quota_always_visible=?, follow_water_target=?, quota_period=?,
      rotation_enabled=?, rotation_items=?, rotation_log=?, rotation_period_start=?, rotation_last_done=?, location=?,
      prior_best_streak=?, reminder_time_anchor=?, reminder_utc_offset_minutes=?, polarity=?, slip_count=?, slip_date=?,
      health_metric=?, health_target=?, health_follow_goal=?, completion_timer_minutes=?, completion_timer_note=?, completion_timer_end_note=?, completion_timer_started_at=?, log_health_metric=?, log_health_amount=?,
      penalty_minutes=?, penalty_cutoff_time=?, penalty_fired_at=?, penalty_credited_at=?, gates_apps=?,
      medication_name=?, medication_amount=?, medication_unit=?, log_meal_slot=?,
      estimate_before_timing=?, waiting_on_person_since=?, waiting_follow_up_declined_at=?,
      reminder_tracks_visibility=?, recurrence_month=?,
      blocked_by_ids=?, deliverable_options=?, deliverable_sets_away=?, follow_up_on=?, extra_task_source_id=?,
      pin_each_occurrence=?, bounty_pushes=?, difficulty=?, answer_gate=?, deliverable_why=?, deliverable_revisit_if=?, extra_task_at_end=?, weather_wait=?, wait_for_series_end=?, rotation_plan=?, slip_allowance=?, done_by_other_at=?, window_start_sun=?, window_end_sun=?, recurrence_holidays=?,
      quota_ramp_step=?, quota_ramp_every=?, quota_ramp_goal=?, quota_ramp_hits=?, streak_counts_units=?, log_saved_meal_id=?, coins_per_tap=?, log_meal_slot_by_time=?, quota_place_ids=?, gate_group_id=?, workout_routine_id=?, workout_program_id=?, generated_ready_at=?,
      slot_in=?, slot_decided_on=?, slot_waiting_since=?, quota_rest_after_log=?, quota_logged_day_key=?, quota_tap_times=?, medication_extras=?, attachments=?, reminder_place_id=?, reminder_place_on=?,
      mission=?, alarm_sound=?, alarm_link=?, alarm_link_leaves_open=?, alarm_sound_pool=?, template_id=?, experiment_id=?, quota_countdown_seconds=?, log_saved_meal_servings=?, medication_checklist_seen=?`;

const TASK_UPDATE_COLUMNS = TASK_UPDATE_SET.split(',').map(part => part.trim().replace(/=\?$/, ''));

function taskUpdateValues(task: Task) {
  return [
    task.title, task.notes, task.completed ? 1 : 0, task.completedAt, task.seenAt,
    task.dueDate, task.deadline, task.deadlineOffsetDays ?? null, task.deadlineMonthDay ?? null, task.deadlineTime ?? null, task.deferUntil, task.timeSegments.length ? JSON.stringify(task.timeSegments) : null,
    task.windowStart, task.windowEnd,
    task.recurrenceType, task.recurrenceInterval,
    JSON.stringify(task.recurrenceDays), task.recurrenceMonthDay ?? null, task.recurrenceWeekOrdinal ?? null, task.recurrenceAnchorDay ?? null, task.recurrenceAnchorDate ?? null, task.recurrenceEndDate, task.recurrenceCount,
    task.recurrenceFromCompletion ? 1 : 0,
    JSON.stringify(task.tags), task.category ?? null, task.sortOrder,
    task.pinned ? 1 : 0, task.priority, task.effort, task.estimatedMinutes ?? null,
    task.streakCount, task.streakDate, task.parentId ?? null, task.reminderTime,
    task.chainEnabled ? 1 : 0, task.chainIndex, JSON.stringify(task.chainItems),
    task.vacationPause ? 1 : 0, task.timerStartedAt ?? null, task.actualMinutes ?? null,
    task.previousOccurrenceId ?? null,
    task.previousStreakCount, task.previousStreakDate,
    task.seriesDefaults ? JSON.stringify(task.seriesDefaults) : null,
    task.groupId ?? null,
    task.archived ? 1 : 0, task.archivedAt ?? null,
    task.projectId ?? null,
    task.linkUrl ?? null,
    task.timedMinutes ?? null, task.timerElapsedSeconds ?? 0,
    task.targetCount ?? null, task.progressCount,
    task.seriesId ?? null, JSON.stringify(task.seriesMonthDays), task.seriesRepeatMonths,
    task.showStreak ? 1 : 0,
    task.blockedById ?? null,
    task.reminderKind,
    task.chainStepOnSchedule ? 1 : 0,
    task.pendingImport ? JSON.stringify(task.pendingImport) : null,
    task.missedAt ?? null,
    task.autoScheduledAt ?? null,
    task.targetUnit ?? null,
    task.phoneNumber ?? null,
    task.emailAddress ?? null,
    task.allowOvershoot ? 1 : 0,
    task.pinnedOrder,
    task.generatedKind ?? null,
    task.generatedSourceId ?? null,
    task.postponeCount,
    task.postponeMuted ? 1 : 0,
    task.driftingSince ?? null,
    task.followUpTaskEveryN ?? null,
    task.followUpTaskTitle ?? null,
    task.followUpTaskDraft ? JSON.stringify(task.followUpTaskDraft) : null,
    task.followUpTaskOneAtATime ? 1 : 0,
    task.followUpTaskTally,
    task.previousFollowUpTaskTally,
    task.followUpTaskSourceTitle ?? null,
    task.deliverableKind ?? null,
    task.deliverableValue ?? null,
    task.deadlineOnCalendar ? 1 : 0,
    task.calendarEventId ?? null,
    task.logCompletionToCalendar ? 1 : 0,
    task.completionCalendarEventId ?? null,
    task.timeBlockEventId ?? null,
    task.calendarEventExternalId ?? null,
    task.timeBlockExternalId ?? null,
    task.completionCalendarEventExternalId ?? null,
    task.streakRequiresWindow ? 1 : 0,
    JSON.stringify(task.backfillDismissedFields),
    task.supplyCount ?? null,
    task.supplyUnit ?? null,
    task.supplyRefillCount ?? null,
    task.supplyReorderAt,
    task.supplyLeadDays ?? null,
    task.supplyDeclinedAtCount ?? null,
    task.supplyGroceryItemId ?? null,
      task.supplyOnOrder ?? null,
    JSON.stringify(task.personIds), task.waitingOnPersonId ?? null,
    task.reminderOffsetDays ?? null,
    task.excludeFromSuggestions ? 1 : 0,
    task.quotaIntervalMinutes ?? null,
    task.quotaReminders ? 1 : 0,
    task.quotaStartedAt ?? null,
    task.quotaAlwaysVisible ? 1 : 0,
    task.followWaterTarget ? 1 : 0,
    task.quotaPeriod,
    task.rotationEnabled ? 1 : 0,
    JSON.stringify(task.rotationItems),
    JSON.stringify(task.rotationLog),
    task.rotationPeriodStart ?? null,
    JSON.stringify(task.rotationLastDone),
    task.location ?? null,
    task.priorBestStreak,
    task.reminderTimeAnchor,
    task.reminderUtcOffsetMinutes ?? null,
    task.polarity,
    task.slipCount,
    task.slipDate ?? null,
    task.healthMetric ?? null,
    task.healthTarget ?? null,
    task.healthFollowGoal ? 1 : 0,
    task.completionTimerMinutes ?? null,
    task.completionTimerNote ?? null,
    task.completionTimerEndNote ?? null,
    task.completionTimerStartedAt ?? null,
    task.logHealthMetric ?? null,
    task.logHealthAmount ?? null,
    task.penaltyMinutes ?? null,
    task.penaltyCutoffTime ?? null,
    task.penaltyFiredAt ?? null,
    task.penaltyCreditedAt ?? null,
    task.gatesApps ? 1 : 0,
    task.medicationName ?? null,
    task.medicationAmount ?? null,
    task.medicationUnit ?? null,
    task.logMealSlot ?? null,
    task.estimateBeforeTiming ?? null,
    task.waitingOnPersonSince ?? null,
    task.waitingFollowUpDeclinedAt ?? null,
    task.reminderTracksVisibility ? 1 : 0,
    task.recurrenceMonth ?? null,
    JSON.stringify(task.blockedByIds ?? []),
    JSON.stringify(task.deliverableOptions ?? []),
    task.deliverableSetsAway ? 1 : 0,
    task.followUpOn ?? null,
    task.followUpTaskSourceId ?? null,
    task.pinEachOccurrence ? 1 : 0,
    task.bountyPushes ?? null,
    task.difficulty ?? null,
    task.answerGate ? JSON.stringify(task.answerGate) : null,
    task.deliverableWhy ?? null,
    task.deliverableRevisitIf ?? null,
    task.followUpTaskAtEnd ? 1 : 0,
    task.weatherWait ?? null,
    task.waitForSeriesEnd ? 1 : 0,
    task.rotationPlan ? JSON.stringify(task.rotationPlan) : null,
    task.slipAllowance ?? null,
    task.doneByOtherAt ?? null,
    task.windowStartSun ?? null, task.windowEndSun ?? null,
    task.recurrenceHolidays ?? null,
    task.quotaRampStep ?? null,
    task.quotaRampEvery ?? null,
    task.quotaRampGoal ?? null,
    task.quotaRampHits ?? 0,
    task.streakCountsUnits ? 1 : 0,
    task.logSavedMealId ?? null,
    task.coinsPerTap ? 1 : 0,
    task.logMealSlotByTime ? 1 : 0,
    JSON.stringify(task.quotaPlaceIds ?? []),
    task.gateGroupId ?? null,
    task.workoutRoutineId ?? null,
    task.workoutProgramId ?? null,
    task.generatedReadyAt ?? null,
    task.slotIn === null || task.slotIn === undefined ? null : task.slotIn ? 1 : 0,
    task.slotDecidedOn ?? null,
    task.slotWaitingSince ?? null,
    task.quotaRestAfterLog ? 1 : 0,
    task.quotaLoggedDayKey ?? null,
    task.quotaTapTimes?.length ? JSON.stringify(task.quotaTapTimes) : null,
    task.medicationName && task.medicationExtras?.length ? JSON.stringify(task.medicationExtras) : null,
    task.attachments?.length ? JSON.stringify(task.attachments) : null,
    task.reminderPlaceId ?? null,
    task.reminderPlaceId ? (task.reminderPlaceOn ?? 'arrive') : null,
    task.mission ? JSON.stringify(task.mission) : null,
    task.alarmSound ?? null,
    task.alarmLink ?? null,
    task.alarmLinkLeavesOpen ? 1 : 0,
    task.alarmSoundPool?.length ? JSON.stringify(task.alarmSoundPool) : null,
    task.templateId ?? null,
    task.experimentId ?? null,
    task.quotaCountdownSeconds ?? null,
    task.logSavedMealServings ?? null,
    task.medicationChecklistSeen ? JSON.stringify(task.medicationChecklistSeen) : null,
  ];
}

/**
 * Writes a task's row. Given the row as it was (`before`), it writes only the
 * columns that differ, which is what a tap wants: a completion changes a
 * handful of some 190 columns, and the whole-row statement is long to prepare
 * (expo-sqlite prepares on every call), binds every value and rewrites every
 * indexed column. Nothing is written when nothing differs.
 *
 * `before` has to be the row as the database holds it, which the store's copy
 * is (it writes here first). Without it the whole row is written, which is
 * right for a row whose stored state the caller doesn't know.
 */
export function dbUpdateTask(task: Task, before?: Task): void {
  const values = taskUpdateValues(task);
  if (!before || before.id !== task.id) {
    const previous = task.targetCount === null ? null : storedQuotaColumns(task.id);
    db.runSync(`UPDATE tasks SET${TASK_UPDATE_SET}\n    WHERE id=?`, [...values, task.id]);
    if (previous) noteQuotaWrite(task, previous);
    return;
  }
  noteQuotaWrite(task, before);
  const was = taskUpdateValues(before);
  const sets: string[] = [];
  const changed: typeof values = [];
  for (let i = 0; i < values.length; i++) {
    if (values[i] === was[i]) continue;
    sets.push(`${TASK_UPDATE_COLUMNS[i]}=?`);
    changed.push(values[i]);
  }
  if (sets.length === 0) return;
  db.runSync(`UPDATE tasks SET ${sets.join(', ')} WHERE id=?`, [...changed, task.id]);
}

/** How many columns and values a task update pairs up, for the test that holds them equal. */
export function taskUpdateShape(task: Task): { columns: number; values: number } {
  return { columns: TASK_UPDATE_COLUMNS.length, values: taskUpdateValues(task).length };
}

export function dbMarkTaskSeen(id: string, seenAt: string): void {
  db.runSync('UPDATE tasks SET seen_at = ? WHERE id = ?', [seenAt, id]);
}

export function dbBatchUpdateSortOrders(updates: { id: string; sortOrder: number }[]): void {
  withTransaction(() => {
    for (const { id, sortOrder } of updates) {
      db.runSync('UPDATE tasks SET sort_order = ? WHERE id = ?', [sortOrder, id]);
    }
  });
}

export function dbBatchUpdatePinnedOrders(updates: { id: string; pinnedOrder: number }[]): void {
  withTransaction(() => {
    for (const { id, pinnedOrder } of updates) {
      db.runSync('UPDATE tasks SET pinned_order = ? WHERE id = ?', [pinnedOrder, id]);
    }
  });
}

// Recipes' own version of dbBatchUpdatePinnedOrders — same reasoning, a
// different table: reordering the Up Next shelf renumbers every row in one
// transaction rather than one dbUpdateRecipe round-trip per row.
export function dbBatchUpdateRecipeUpNextOrders(updates: { id: string; upNextOrder: number }[]): void {
  withTransaction(() => {
    for (const { id, upNextOrder } of updates) {
      db.runSync('UPDATE recipes SET up_next_order = ? WHERE id = ?', [upNextOrder, id]);
    }
  });
}

/**
 * The per-id companion to dbBulkSetWhen / dbBulkSetDefer, which stay
 * single-purpose deliberately (see the note on dbBulkSetDefer). A bulk
 * reschedule sets one date on every task but lands a *different* postpone count
 * on each, since the rule depends on where each task was before — so it can't
 * ride along on those setters. Same split dbBatchUpdatePinnedOrders makes
 * beside bulkTogglePin.
 */
export function dbBatchUpdatePostponeCounts(
  updates: { id: string; postponeCount: number; driftingSince: string | null; bountyPushes: number | null }[],
): void {
  withTransaction(() => {
    for (const { id, postponeCount, driftingSince, bountyPushes } of updates) {
      // Written together, never separately: the count and the day it started
      // from describe one run of pushes, and a batch that set one without the
      // other would leave a row claiming pushes with no start (or a start with
      // no pushes) until the next single-task write happened to repair it.
      // A bounty's push count rides the same outcome, so it's written here too.
      db.runSync('UPDATE tasks SET postpone_count = ?, drifting_since = ?, bounty_pushes = ? WHERE id = ?', [
        postponeCount,
        driftingSince,
        bountyPushes,
        id,
      ]);
    }
  });
}

export function dbDeleteTask(id: string): void {
  db.runSync('DELETE FROM tasks WHERE id = ?', [id]);
}

export function dbDeleteSubtasks(parentId: string): void {
  db.runSync('DELETE FROM tasks WHERE parent_id = ?', [parentId]);
}

export function dbClearAllPins(): void {
  db.runSync('UPDATE tasks SET pinned = 0 WHERE pinned = 1');
}

// Lets a store-level cascade (looping a single-task action like completeTask
// or deleteTask over many ids) commit as one WAL transaction instead of one
// per iteration. Safe to wrap around anything in this file, a dbBulk*
// function included: see withTransaction.
export function dbTransaction(fn: () => void): void {
  withTransaction(fn);
}

/**
 * A device event id and the column holding the calendar server's id beside it.
 * Every pair `fillCalendarExternalIds` fills.
 */
const CALENDAR_ID_PAIRS: Readonly<Record<'tasks' | 'meal_plan_entries', ReadonlyArray<readonly [string, string]>>> = {
  tasks: [
    ['calendar_event_id', 'calendar_event_external_id'],
    ['time_block_event_id', 'time_block_external_id'],
    ['completion_calendar_event_id', 'completion_calendar_event_external_id'],
  ],
  meal_plan_entries: [['calendar_event_id', 'calendar_event_external_id']],
};

/**
 * Writes the calendar server id `found` holds for each device event id, beside
 * that id, on every row of `table` that holds it with no server id yet, and
 * returns the ids of the rows it wrote (#2950). The one-time launch backfill's
 * write (`backfillCalendarExternalIds`).
 *
 * **Each row keeps the sync stamp it had.** Any UPDATE restamps a row as a
 * local change (the stamp trigger), and a row's stamp is what decides which
 * copy wins against a peer's. Restamped, every row holding an event would read
 * as edited here just now, at launch, which is when a peer's edits made while
 * the app was closed are least likely to have arrived yet: the next sync would
 * put this device's stale copy over each of them. The columns written are
 * device-local and never sent, so nothing about the row changed that a peer
 * could want; putting the old stamp back, which the trigger lets through as
 * the sync apply's own writes are let through, says exactly that.
 *
 * A row whose device id has moved on since `found` was read no longer matches
 * and is left alone, and so is one that already has a server id.
 */
function fillCalendarExternalIds(
  table: 'tasks' | 'meal_plan_entries',
  found: Readonly<Record<string, string>>
): string[] {
  const pairs = CALENDAR_ID_PAIRS[table];
  if (Object.keys(found).length === 0) return [];
  const wanting = pairs.map(([idCol, extCol]) => `(${idCol} IS NOT NULL AND ${extCol} IS NULL)`).join(' OR ');
  const written: string[] = [];
  withTransaction(() => {
    const rows = db.getAllSync<Record<string, string | null>>(
      `SELECT id, updated_at, ${pairs.flat().join(', ')} FROM ${table} WHERE ${wanting}`
    );
    for (const row of rows) {
      const sets: string[] = [];
      const values: string[] = [];
      for (const [idCol, extCol] of pairs) {
        const eventId = row[idCol];
        if (eventId && !row[extCol] && found[eventId]) {
          sets.push(`${extCol} = ?`);
          values.push(found[eventId]);
        }
      }
      if (sets.length === 0) continue;
      db.runSync(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, [...values, row.id as string]);
      db.runSync(`UPDATE ${table} SET updated_at = ? WHERE id = ?`, [row.updated_at ?? null, row.id as string]);
      written.push(row.id as string);
    }
  });
  return written;
}

/**
 * Fills in `recurrence_anchor_day` on rows that predate the column, and puts
 * each row's sync stamp back (`fillCalendarExternalIds`' shape). Every device
 * derives the same anchor from the dates it already syncs, so this is not an
 * edit to send; written through `dbUpdateTask`, every such row became this
 * device's newest copy at launch, and a peer's edit made while it was closed
 * lost to it. Only a row still without an anchor is touched.
 */
export function dbBackfillRecurrenceAnchorDays(anchors: ReadonlyArray<{ id: string; day: number }>): void {
  if (anchors.length === 0) return;
  withTransaction(() => {
    for (const { id, day } of anchors) {
      const row = db.getFirstSync<{ updated_at: string | null }>(
        'SELECT updated_at FROM tasks WHERE id = ? AND recurrence_anchor_day IS NULL',
        [id],
      );
      if (!row) continue;
      db.runSync('UPDATE tasks SET recurrence_anchor_day = ? WHERE id = ?', [day, id]);
      db.runSync('UPDATE tasks SET updated_at = ? WHERE id = ?', [row.updated_at ?? null, id]);
    }
  });
}

/** `fillCalendarExternalIds` over tasks: deadline events, time blocks and completion events. */
export function dbFillTaskCalendarExternalIds(found: Readonly<Record<string, string>>): string[] {
  return fillCalendarExternalIds('tasks', found);
}

/** `fillCalendarExternalIds` over planned meals' events. */
export function dbFillMealCalendarExternalIds(found: Readonly<Record<string, string>>): string[] {
  return fillCalendarExternalIds('meal_plan_entries', found);
}

/**
 * A task's calendar link fields, as `Task` names them, against the columns
 * holding them. Every column `dbUpdateTaskCalendarLinks` may write, and all of
 * them device-local (`SYNC_DEVICE_LOCAL_COLUMNS.tasks`): the three events this
 * device wrote for the task, each with its calendar server id beside it.
 */
const TASK_CALENDAR_LINK_COLUMNS = {
  calendarEventId: 'calendar_event_id',
  calendarEventExternalId: 'calendar_event_external_id',
  completionCalendarEventId: 'completion_calendar_event_id',
  completionCalendarEventExternalId: 'completion_calendar_event_external_id',
  timeBlockEventId: 'time_block_event_id',
  timeBlockExternalId: 'time_block_external_id',
} as const;

/** The same for a planned meal's one event (`SYNC_DEVICE_LOCAL_COLUMNS.meal_plan_entries`). */
const MEAL_CALENDAR_LINK_COLUMNS = {
  calendarEventId: 'calendar_event_id',
  calendarEventExternalId: 'calendar_event_external_id',
} as const;

/** The calendar link fields of a task a reconcile may write on their own. */
export type TaskCalendarLinks = Partial<Pick<Task, keyof typeof TASK_CALENDAR_LINK_COLUMNS>>;
/** The calendar link fields of a planned meal a reconcile may write on their own. */
export type MealCalendarLink = Partial<Pick<MealPlanEntry, keyof typeof MEAL_CALENDAR_LINK_COLUMNS>>;

/**
 * Writes only the device-local columns named onto one row of `table`, and puts
 * the row's sync stamp back afterwards. `fillCalendarExternalIds`' write, for a
 * reconcile over a row this device didn't edit.
 *
 * **The row keeps the sync stamp it had.** Any UPDATE restamps a row as a local
 * change (the stamp trigger), and the stamp is what decides which copy wins
 * against a peer's. A pass that runs unattended after a sync, bringing this
 * device's calendar events in line with rows another device changed, writes
 * nothing but the event ids back, and those columns never leave this device.
 * Restamped, every row it touched would read as edited here just now, at the
 * one moment a peer's edits are least likely to have all arrived, and the next
 * sync would put this device's stale copy over each of them. Putting the old
 * stamp back, which the trigger lets through as the sync apply's own writes are
 * let through, says nothing about the row changed that a peer could want.
 *
 * Which is why only a device-local column may come through here: a synced
 * column written without a restamp would never reach a peer at all. The check
 * is against `SYNC_DEVICE_LOCAL_COLUMNS`, so a column added to one of the maps
 * above has to be on that list too, and `database.test.ts` exercises every
 * column in both maps.
 *
 * A row that is gone by the time the reconcile's device write resolves is left
 * alone, as the callers already leave it: nothing to patch.
 */
function updateDeviceLocalColumns(
  table: 'tasks' | 'meal_plan_entries',
  id: string,
  sets: Readonly<Record<string, string | null>>
): void {
  const columns = Object.keys(sets);
  if (columns.length === 0) return;
  for (const column of columns) {
    if (!isDeviceLocalColumn(table, column)) {
      throw new Error(`${table}.${column} syncs, so it goes through the row's ordinary update`);
    }
  }
  withTransaction(() => {
    const row = db.getFirstSync<{ updated_at: string | null }>(
      `SELECT updated_at FROM ${table} WHERE id = ?`, [id]
    );
    if (!row) return;
    db.runSync(
      `UPDATE ${table} SET ${columns.map(c => `${c} = ?`).join(', ')} WHERE id = ?`,
      [...columns.map(c => sets[c]), id]
    );
    db.runSync(`UPDATE ${table} SET updated_at = ? WHERE id = ?`, [row.updated_at ?? null, id]);
  });
}

/** The columns `links` names, mapped by `map`; a field present as `undefined` writes null. */
function linkColumns(
  map: Readonly<Record<string, string>>,
  links: Readonly<Record<string, string | null | undefined>>
): Record<string, string | null> {
  const sets: Record<string, string | null> = {};
  for (const [field, column] of Object.entries(map)) {
    if (field in links) sets[column] = links[field] ?? null;
  }
  return sets;
}

/**
 * Writes the calendar link fields `links` names onto a task, and nothing else,
 * keeping the row's sync stamp (`updateDeviceLocalColumns`). For a reconcile
 * that runs over a row this device didn't edit; one that follows a local edit
 * writes the whole row through `dbUpdateTask`, since that row did change here.
 */
export function dbUpdateTaskCalendarLinks(id: string, links: TaskCalendarLinks): void {
  updateDeviceLocalColumns('tasks', id, linkColumns(TASK_CALENDAR_LINK_COLUMNS, links));
}

/**
 * Writes a reminder time this device worked out for itself (a wall-clock
 * reminder moved to the zone the phone is in now, a visibility-tracking one
 * that followed `getVisibleAt`), keeping the row's sync stamp.
 *
 * These columns sync, unlike the ones `updateDeviceLocalColumns` takes, but
 * this value is derived: every device recomputes it from the row on its own
 * launch and foreground passes. Restamped, the pass made the row read as
 * edited here at launch, before a peer's edits made while the app was closed
 * had arrived, so the next sync put this copy over them; and two phones in
 * different zones each rewrote the other's reminder on every sync. Kept
 * stamped, the new time rides along with the row's next real edit, and a
 * peer's copy that wins is recomputed again here by the next pass.
 */
export function dbUpdateTaskReminderKeepingStamp(
  id: string,
  reminderTime: string,
  reminderUtcOffsetMinutes: number
): void {
  withTransaction(() => {
    const row = db.getFirstSync<{ updated_at: string | null }>(
      'SELECT updated_at FROM tasks WHERE id = ?', [id]
    );
    if (!row) return;
    db.runSync(
      'UPDATE tasks SET reminder_time = ?, reminder_utc_offset_minutes = ? WHERE id = ?',
      [reminderTime, reminderUtcOffsetMinutes, id]
    );
    restoreStamp('tasks', 'id = ?', [id], row.updated_at ?? null);
  });
}

/** `dbUpdateTaskCalendarLinks` for a planned meal's event. */
export function dbUpdateMealCalendarLink(id: string, link: MealCalendarLink): void {
  updateDeviceLocalColumns('meal_plan_entries', id, linkColumns(MEAL_CALENDAR_LINK_COLUMNS, link));
}

/**
 * Every device event id on a task or a planned meal with no calendar server
 * id beside it yet, which is what the launch backfill reads server ids for.
 * Read from the tables rather than the stores, because the meal plan store
 * holds only the window of days last asked for.
 */
export function dbCalendarEventIdsWantingExternalIds(): string[] {
  const ids = new Set<string>();
  for (const table of ['tasks', 'meal_plan_entries'] as const) {
    for (const [idCol, extCol] of CALENDAR_ID_PAIRS[table]) {
      const rows = db.getAllSync<{ event_id: string }>(
        `SELECT ${idCol} AS event_id FROM ${table} WHERE ${idCol} IS NOT NULL AND ${idCol} <> '' AND ${extCol} IS NULL`
      );
      for (const row of rows) ids.add(row.event_id);
    }
  }
  return [...ids];
}

const BULK_DELETE_CHUNK_SIZE = 500;

export function dbBulkDeleteTasks(ids: string[]): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (let i = 0; i < ids.length; i += BULK_DELETE_CHUNK_SIZE) {
      const chunk = ids.slice(i, i + BULK_DELETE_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      db.runSync(`DELETE FROM tasks WHERE parent_id IN (${placeholders})`, chunk);
      db.runSync(`DELETE FROM tasks WHERE id IN (${placeholders})`, chunk);
    }
  });
}

export function dbBulkSetPriority(ids: string[], priority: number): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET priority = ? WHERE id = ?', [priority, id]);
    }
  });
}

export function dbBulkSetDifficulty(ids: string[], difficulty: string | null): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET difficulty = ? WHERE id = ?', [difficulty, id]);
    }
  });
}

export function dbBulkSetDefer(ids: string[], deferUntil: string): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET defer_until = ? WHERE id = ?', [deferUntil, id]);
    }
  });
}

export function dbBulkSetWhen(ids: string[], dueDate: string | null, timeSegments: TimeOfDay[]): void {
  if (ids.length === 0) return;
  const timeOfDay = timeSegments.length ? JSON.stringify(timeSegments) : null;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET due_date = ?, time_of_day = ? WHERE id = ?', [dueDate, timeOfDay, id]);
    }
  });
}

// Deliberately not dbBulkSetWhen with a null date: that one writes due_date
// too, so reusing it to change a time-of-day would unschedule every task it
// touched. The whole point of this one is that it moves the segment and
// nothing else.
export function dbBulkSetTimeSegments(ids: string[], timeSegments: TimeOfDay[]): void {
  if (ids.length === 0) return;
  const timeOfDay = timeSegments.length ? JSON.stringify(timeSegments) : null;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET time_of_day = ? WHERE id = ?', [timeOfDay, id]);
    }
  });
}

export function dbBulkSetCategory(ids: string[], category: string | null): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET category = ? WHERE id = ?', [category, id]);
    }
  });
}

export function dbBulkSetPinned(ids: string[], pinned: boolean): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      db.runSync('UPDATE tasks SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, id]);
    }
  });
}

export function dbGetTagRegistry(): string[] {
  const val = dbGetSetting('tag_registry');
  if (!val) return [];
  try { return JSON.parse(val) as string[]; } catch { return []; }
}

export function dbAddToTagRegistry(tag: string): void {
  const current = dbGetTagRegistry();
  if (!current.includes(tag)) {
    dbSetSetting('tag_registry', JSON.stringify([...current, tag]));
  }
}

export function dbRemoveFromTagRegistry(tag: string): void {
  const current = dbGetTagRegistry();
  dbSetSetting('tag_registry', JSON.stringify(current.filter(t => t !== tag)));
}

export function dbRemoveTagFromAllTasks(tag: string): void {
  const rows = db.getAllSync<{ id: string; tags: string }>(
    "SELECT id, tags FROM tasks WHERE tags != '[]'"
  );
  withTransaction(() => {
    for (const row of rows) {
      const existing: string[] = JSON.parse(row.tags ?? '[]');
      if (!existing.includes(tag)) continue;
      const updated = existing.filter(t => t !== tag);
      db.runSync('UPDATE tasks SET tags = ? WHERE id = ?', [JSON.stringify(updated), row.id]);
    }
  });
}

export function dbBulkAddTags(ids: string[], tagsToAdd: string[]): void {
  if (ids.length === 0 || tagsToAdd.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      const row = db.getFirstSync<{ tags: string }>('SELECT tags FROM tasks WHERE id = ?', [id]);
      if (!row) continue;
      const existing: string[] = JSON.parse(row.tags ?? '[]');
      const merged = Array.from(new Set([...existing, ...tagsToAdd]));
      db.runSync('UPDATE tasks SET tags = ? WHERE id = ?', [JSON.stringify(merged), id]);
    }
  });
}

export function dbGetCategoryRegistry(): string[] {
  const val = dbGetSetting('category_registry');
  if (!val) return [];
  try { return JSON.parse(val) as string[]; } catch { return []; }
}

// ─── Categories ───────────────────────────────────────────────────────────────

function rowToCategory(row: Record<string, unknown>): Category {
  return {
    id: row.id as string,
    name: row.name as string,
    scheduleDays: row.schedule_days ? JSON.parse(row.schedule_days as string) as number[] : null,
    scheduleStart: (row.schedule_start as string) ?? null,
    scheduleEnd: (row.schedule_end as string) ?? null,
    hideOnVacation: Boolean(row.hide_on_vacation),
    excludeFromSuggestions: Boolean(row.exclude_from_pin_suggestions),
    excludeFromNewTasksBanner: Boolean(row.exclude_from_new_tasks_banner),
    defaultTimeSegments: parseTimeSegments(row.default_time_segments),
    slotIn: Boolean(row.slot_in),
    sortOrder: row.sort_order as number,
    emoji: (row.emoji as string | null) ?? null,
    // Both at once can only be an emoji picked after the icon, on a phone still
    // running a version that doesn't know icons, so the emoji is the newer choice.
    icon: !row.emoji && isBeatIconName(row.icon) ? row.icon : null,
    color: isSectionColor(row.color) ? row.color : null,
    backfillDismissedFields: JSON.parse((row.backfill_dismissed_fields as string) ?? '[]') as string[],
  };
}

export function dbGetAllCategories(): Category[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM categories ORDER BY sort_order ASC, name ASC');
  return rows.map(rowToCategory);
}

export function dbInsertCategory(name: string): Category {
  const id = generateId();
  const maxOrder = db.getFirstSync<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories')?.m ?? 0;
  const sortOrder = maxOrder + 1;
  db.runSync('INSERT INTO categories (id, name, sort_order) VALUES (?, ?, ?)', [id, name, sortOrder]);
  return { id, name, scheduleDays: null, scheduleStart: null, scheduleEnd: null, hideOnVacation: false, excludeFromSuggestions: false, excludeFromNewTasksBanner: false, defaultTimeSegments: [], slotIn: false, sortOrder, emoji: null, icon: null, color: null, backfillDismissedFields: [] };
}

export function dbReorderCategories(updates: { id: string; sortOrder: number; color: SectionColor }[]): void {
  withTransaction(() => {
    for (const { id, sortOrder, color } of updates) {
      db.runSync('UPDATE categories SET sort_order = ?, color = ? WHERE id = ?', [sortOrder, color, id]);
    }
  });
}

export function dbSetCategoryHideOnVacation(id: string, hide: boolean): void {
  db.runSync('UPDATE categories SET hide_on_vacation = ? WHERE id = ?', [hide ? 1 : 0, id]);
}

// Column stays exclude_from_pin_suggestions — this predates the rename to
// "excludeFromSuggestions" (see Category.excludeFromSuggestions) and renaming
// it would need a data migration for existing installs, the same trade the
// cycle_*/chain* columns already make.
export function dbSetCategoryExcludeFromSuggestions(id: string, exclude: boolean): void {
  db.runSync('UPDATE categories SET exclude_from_pin_suggestions = ? WHERE id = ?', [exclude ? 1 : 0, id]);
}

export function dbSetCategoryExcludeFromNewTasksBanner(id: string, exclude: boolean): void {
  db.runSync('UPDATE categories SET exclude_from_new_tasks_banner = ? WHERE id = ?', [exclude ? 1 : 0, id]);
}

export function dbSetCategorySlotIn(id: string, slotIn: boolean): void {
  db.runSync('UPDATE categories SET slot_in = ? WHERE id = ?', [slotIn ? 1 : 0, id]);
}

// Same mechanism as dismissBackfillField/updateTask for tasks: the screen
// computes the deduped array (see dismissCategoryBackfillField), this just
// persists it.
export function dbSetCategoryBackfillDismissedFields(id: string, fields: string[]): void {
  db.runSync('UPDATE categories SET backfill_dismissed_fields = ? WHERE id = ?', [JSON.stringify(fields), id]);
}

export function dbSetCategoryMark(id: string, emoji: string | null, icon: BeatIconName | null): void {
  db.runSync('UPDATE categories SET emoji = ?, icon = ? WHERE id = ?', [emoji, icon, id]);
}

export function dbSetCategoryColor(id: string, color: SectionColor): void {
  db.runSync('UPDATE categories SET color = ? WHERE id = ?', [color, id]);
}

// Stored as null rather than '[]' when empty, matching how tasks.time_of_day
// spells "no segment" — so parseTimeSegments reads both columns the same way.
export function dbSetCategoryDefaultTimeSegments(id: string, segments: TimeOfDay[]): void {
  db.runSync(
    'UPDATE categories SET default_time_segments = ? WHERE id = ?',
    [segments.length ? JSON.stringify(segments) : null, id]
  );
}

export function dbUpdateCategory(id: string, updates: Partial<Pick<Category, 'scheduleDays' | 'scheduleStart' | 'scheduleEnd'>>): void {
  db.runSync(
    'UPDATE categories SET schedule_days = ?, schedule_start = ?, schedule_end = ? WHERE id = ?',
    [
      updates.scheduleDays ? JSON.stringify(updates.scheduleDays) : null,
      updates.scheduleStart ?? null,
      updates.scheduleEnd ?? null,
      id,
    ]
  );
}

export function dbDeleteCategory(name: string): void {
  withTransaction(() => {
    db.runSync('DELETE FROM categories WHERE name = ?', [name]);
    db.runSync('UPDATE tasks SET category = NULL WHERE category = ?', [name]);
    db.runSync('UPDATE task_groups SET category = NULL WHERE category = ?', [name]);
  });
}

// Full-row insert used only to restore a category snapshot on undo —
// dbInsertCategory(name) mints a fresh id/sortOrder and can't bring back
// the schedule/vacation fields a deleted category carried.
export function dbInsertCategoryRow(category: Category): void {
  db.runSync(
    'INSERT INTO categories (id, name, schedule_days, schedule_start, schedule_end, hide_on_vacation, exclude_from_pin_suggestions, exclude_from_new_tasks_banner, default_time_segments, sort_order, emoji, backfill_dismissed_fields, slot_in, color, icon) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      category.id,
      category.name,
      category.scheduleDays ? JSON.stringify(category.scheduleDays) : null,
      category.scheduleStart,
      category.scheduleEnd,
      category.hideOnVacation ? 1 : 0,
      category.excludeFromSuggestions ? 1 : 0,
      category.excludeFromNewTasksBanner ? 1 : 0,
      category.defaultTimeSegments.length ? JSON.stringify(category.defaultTimeSegments) : null,
      category.sortOrder,
      category.emoji,
      JSON.stringify(category.backfillDismissedFields),
      category.slotIn ? 1 : 0,
      category.color ?? null,
      category.icon ?? null,
    ]
  );
}

export function dbRenameCategory(id: string, oldName: string, newName: string): void {
  withTransaction(() => {
    db.runSync('UPDATE categories SET name = ? WHERE id = ?', [newName, id]);
    db.runSync('UPDATE tasks SET category = ? WHERE category = ?', [newName, oldName]);
    db.runSync('UPDATE task_groups SET category = ? WHERE category = ?', [newName, oldName]);
    db.runSync(
      'UPDATE projects SET default_task_category = ? WHERE default_task_category = ?',
      [newName, oldName]
    );
  });
}

// ─── Project Categories ─────────────────────────────────────────────────────

function rowToProjectCategory(row: Record<string, unknown>): ProjectCategory {
  return {
    id: row.id as string,
    name: row.name as string,
    sortOrder: row.sort_order as number,
    color: isSectionColor(row.color) ? row.color : null,
  };
}

export function dbGetAllProjectCategories(): ProjectCategory[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM project_categories ORDER BY sort_order ASC, name ASC');
  return rows.map(rowToProjectCategory);
}

export function dbInsertProjectCategory(name: string): ProjectCategory {
  const id = generateId();
  const maxOrder = db.getFirstSync<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM project_categories')?.m ?? 0;
  const sortOrder = maxOrder + 1;
  db.runSync('INSERT INTO project_categories (id, name, sort_order) VALUES (?, ?, ?)', [id, name, sortOrder]);
  return { id, name, sortOrder, color: null };
}

/**
 * Deleting a project category unfiles the projects in it, exactly as
 * dbDeleteCategory does for tasks and stacks. It touches no task: a project's
 * category is purely for grouping the Projects page and never reaches the
 * tasks inside it (see Project.category).
 */
export function dbDeleteProjectCategory(name: string): void {
  withTransaction(() => {
    db.runSync('DELETE FROM project_categories WHERE name = ?', [name]);
    db.runSync('UPDATE projects SET category = NULL WHERE category = ?', [name]);
  });
}

/** Full-row insert, used only to restore a snapshot on undo — see dbInsertCategoryRow. */
export function dbInsertProjectCategoryRow(category: ProjectCategory): void {
  db.runSync(
    'INSERT INTO project_categories (id, name, sort_order, color) VALUES (?, ?, ?, ?)',
    [category.id, category.name, category.sortOrder, category.color ?? null]
  );
}

export function dbRenameProjectCategory(id: string, oldName: string, newName: string): void {
  withTransaction(() => {
    db.runSync('UPDATE project_categories SET name = ? WHERE id = ?', [newName, id]);
    db.runSync('UPDATE projects SET category = ? WHERE category = ?', [newName, oldName]);
  });
}

export function dbReorderProjectCategories(updates: { id: string; sortOrder: number; color: SectionColor }[]): void {
  withTransaction(() => {
    for (const { id, sortOrder, color } of updates) {
      db.runSync('UPDATE project_categories SET sort_order = ?, color = ? WHERE id = ?', [sortOrder, color, id]);
    }
  });
}

// ─── Task Groups ────────────────────────────────────────────────────────────

function rowToTaskGroup(row: Record<string, unknown>): TaskGroup {
  return {
    id: row.id as string,
    title: row.title as string,
    notes: row.notes as string,
    tags: JSON.parse((row.tags as string) ?? '[]') as string[],
    category: (row.category as string) ?? null,
    sortOrder: row.sort_order as number,
    collapsed: Boolean(row.collapsed),
    onToday: Boolean(row.on_today),
    projectId: (row.project_id as string) ?? null,
    checklist: row.checklist === 1,
    keepsTasks: row.keeps_tasks === 1,
    hideNextStep: row.hide_next_step === 1,
    done: row.done === 1,
  };
}

export function dbGetAllTaskGroups(): TaskGroup[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM task_groups ORDER BY sort_order ASC');
  return rows.map(rowToTaskGroup);
}

export function dbInsertTaskGroup(group: TaskGroup): void {
  db.runSync(
    // completed_at is deliberately absent: it held the old "stack dismissed
    // for today" stamp, which no longer exists (see TaskGroup). The column
    // stays on the table for installs that already have it, and stays null.
    'INSERT INTO task_groups (id, title, notes, tags, category, sort_order, collapsed, on_today, project_id, checklist, hide_next_step, keeps_tasks, done) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      group.id, group.title, group.notes, JSON.stringify(group.tags),
      group.category ?? null, group.sortOrder, group.collapsed ? 1 : 0,
      group.onToday ? 1 : 0, group.projectId ?? null, group.checklist ? 1 : 0, group.hideNextStep ? 1 : 0,
      group.keepsTasks ? 1 : 0, group.done ? 1 : 0,
    ]
  );
}

export function dbUpdateTaskGroup(group: TaskGroup): void {
  db.runSync(
    'UPDATE task_groups SET title=?, notes=?, tags=?, category=?, sort_order=?, collapsed=?, on_today=?, project_id=?, checklist=?, hide_next_step=?, keeps_tasks=?, done=? WHERE id=?',
    [
      group.title, group.notes, JSON.stringify(group.tags),
      group.category ?? null, group.sortOrder, group.collapsed ? 1 : 0,
      group.onToday ? 1 : 0, group.projectId ?? null, group.checklist ? 1 : 0, group.hideNextStep ? 1 : 0,
      group.keepsTasks ? 1 : 0, group.done ? 1 : 0, group.id,
    ]
  );
}

export function dbDeleteTaskGroup(id: string): void {
  db.runSync('DELETE FROM task_groups WHERE id = ?', [id]);
}

// ─── Focus sessions ─────────────────────────────────────────────────────────

function rowToAlarm(row: Record<string, unknown>): Alarm {
  let repeatDays: number[] = [];
  try {
    const parsed: unknown = JSON.parse((row.repeat_days as string) || '[]');
    if (Array.isArray(parsed)) {
      repeatDays = parsed.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6);
    }
  } catch {
    // A damaged day list reads as no repeat, which rings once.
  }
  return {
    id: row.id as string,
    label: (row.label as string) ?? '',
    hour: row.hour as number,
    minute: row.minute as number,
    repeatDays,
    fireAt: (row.fire_at as string | null) ?? null,
    enabled: Boolean(row.enabled),
    mission: parseMission(row.mission),
    savedFocusId: typeof row.saved_focus_id === 'string' && row.saved_focus_id !== '' ? row.saved_focus_id : null,
    quick: Boolean(row.quick),
    armedAt: row.armed_at as string,
    missionDoneAt: (row.mission_done_at as string | null) ?? null,
    missionGaveUp: Boolean(row.mission_gave_up),
    sound: parseAlarmSound(row.sound),
    soundPool: parseSoundPool(row.sound_pool),
    soundRolledAt: (row.sound_rolled_at as string | null) ?? null,
    override: parseAlarmOverride(row.override),
    skippedOn: parseAlarmSkip(row.skipped_on),
    message: parseAlarmMessage(row.message),
    createdAt: row.created_at as string,
  };
}

export function dbGetAlarms(): Alarm[] {
  return db.getAllSync<Record<string, unknown>>('SELECT * FROM alarms ORDER BY created_at').map(rowToAlarm);
}

/** Inserts or replaces one alarm. One write for both, since an alarm row is small and always written whole. */
export function dbSaveAlarm(alarm: Alarm): void {
  db.runSync(
    `INSERT OR REPLACE INTO alarms
      (id, label, hour, minute, repeat_days, fire_at, enabled, mission, quick, armed_at, mission_done_at, mission_gave_up,
       sound, override, created_at, sound_pool, sound_rolled_at, saved_focus_id, skipped_on, message)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      alarm.id, alarm.label, alarm.hour, alarm.minute, JSON.stringify(alarm.repeatDays), alarm.fireAt,
      alarm.enabled ? 1 : 0, alarm.mission ? JSON.stringify(alarm.mission) : null, alarm.quick ? 1 : 0,
      alarm.armedAt, alarm.missionDoneAt, alarm.missionGaveUp ? 1 : 0,
      alarm.sound,
      alarm.override ? JSON.stringify(alarm.override) : null, alarm.createdAt,
      alarm.soundPool.length > 0 ? JSON.stringify(alarm.soundPool) : null, alarm.soundRolledAt, alarm.savedFocusId,
      alarm.skippedOn,
      alarm.message ? JSON.stringify(alarm.message) : null,
    ],
  );
}

export function dbDeleteAlarm(id: string): void {
  db.runSync('DELETE FROM alarms WHERE id = ?', [id]);
}

function rowToFocusSession(row: Record<string, unknown>): FocusSession {
  return {
    id: row.id as string,
    startedAt: row.started_at as string,
    steps: JSON.parse((row.steps as string) ?? '[]') as FocusStep[],
    stepIndex: row.step_index as number,
    stepStartedAt: (row.step_started_at as string) ?? null,
    stepElapsedSeconds: row.step_elapsed_seconds as number,
    completedTaskIds: JSON.parse((row.completed_task_ids as string) ?? '[]') as string[],
    // `?? '[]'` rather than trusting the column default: a session written by
    // a build predating step_log is still sitting in this table on upgrade,
    // and it reads back with the column missing entirely.
    stepLog: JSON.parse((row.step_log as string) ?? '[]') as FocusStepRecord[],
    hideTimers: row.hide_timers === 1,
  };
}

/** The session in flight, or null. Never more than one row to choose between. */
export function dbGetFocusSession(): FocusSession | null {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM focus_sessions LIMIT 1');
  return rows.length === 0 ? null : rowToFocusSession(rows[0]);
}

/**
 * Write the session, replacing whatever was there.
 *
 * Deletes first rather than upserting on the id: the table's invariant is one
 * row, not one row per id, and a start that reused an id would otherwise be
 * the only thing keeping a stale session out.
 */
export function dbSaveFocusSession(session: FocusSession): void {
  withTransaction(() => {
    db.runSync('DELETE FROM focus_sessions');
    db.runSync(
      `INSERT INTO focus_sessions
         (id, started_at, steps, step_index, step_started_at, step_elapsed_seconds, completed_task_ids, step_log, hide_timers)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        session.id, session.startedAt, JSON.stringify(session.steps), session.stepIndex,
        session.stepStartedAt, session.stepElapsedSeconds, JSON.stringify(session.completedTaskIds),
        JSON.stringify(session.stepLog), session.hideTimers ? 1 : 0,
      ]
    );
  });
}

export function dbClearFocusSession(): void {
  db.runSync('DELETE FROM focus_sessions');
}

// ─── Focus session history ──────────────────────────────────────────────────

function rowToFocusSessionRecord(row: Record<string, unknown>): FocusSessionRecord {
  return {
    id: row.id as string,
    startedAt: row.started_at as string,
    endedAt: row.ended_at as string,
    workedSeconds: row.worked_seconds as number,
    restedSeconds: row.rested_seconds as number,
    plannedWorkMinutes: row.planned_work_minutes as number,
    steps: JSON.parse((row.steps as string) ?? '[]') as FocusStepRecord[],
    completedTaskIds: JSON.parse((row.completed_task_ids as string) ?? '[]') as string[],
  };
}

/**
 * Finished sessions, most recent first.
 *
 * Read wholesale, the same call `dbGetAllPersonNotes` makes: these are a
 * handful of small rows per day at the very most, and Stats wants several
 * different cuts of them at once. Scoping the read to a window would mean a
 * query per section on a screen that already holds the lot.
 */
export function dbGetFocusSessionLog(): FocusSessionRecord[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM focus_session_log ORDER BY ended_at DESC'
  );
  return rows.map(rowToFocusSessionRecord);
}

/**
 * Append a finished session.
 *
 * `INSERT OR REPLACE` rather than a plain insert because the row's id is the
 * session's own: a session restored from SQLite and ended twice (ended, then
 * the same row reconciled and ended again on a later launch) must leave one
 * row, not raise a constraint error inside whatever was ending it.
 */
export function dbPruneFocusSessionLog(cutoffIso: string): number {
  const res = db.runSync('DELETE FROM focus_session_log WHERE ended_at < ?', [cutoffIso]);
  return res.changes ?? 0;
}

export function dbInsertFocusSessionRecord(record: FocusSessionRecord): void {
  db.runSync(
    `INSERT OR REPLACE INTO focus_session_log
       (id, started_at, ended_at, worked_seconds, rested_seconds, planned_work_minutes, steps, completed_task_ids)
     VALUES (?,?,?,?,?,?,?,?)`,
    [
      record.id, record.startedAt, record.endedAt, record.workedSeconds, record.restedSeconds,
      record.plannedWorkMinutes, JSON.stringify(record.steps), JSON.stringify(record.completedTaskIds),
    ]
  );
}

// ─── Unattended ledger ──────────────────────────────────────────────────────

function parseUnattendedRevert(raw: unknown): UnattendedRevert | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<UnattendedRevert>;
    return v && typeof v.before === 'object' && v.before !== null && typeof v.after === 'object' && v.after !== null
      ? { before: v.before, after: v.after }
      : null;
  } catch {
    return null;
  }
}

function rowToUnattendedEntry(row: Record<string, unknown>): UnattendedEntry {
  return {
    id: row.id as string,
    at: row.at as string,
    action: row.action as UnattendedAction,
    kind: (row.kind as GeneratedKind) ?? null,
    title: (row.title as string) ?? '',
    taskId: (row.task_id as string) ?? null,
    count: (row.row_count as number) ?? 1,
    actor: row.actor === 'agent' ? 'agent' : 'app',
    subject: ((row.subject as UnattendedSubject | null) ?? 'task'),
    revert: parseUnattendedRevert(row.revert_json),
    batchId: (row.batch_id as string) ?? null,
    recordId: (row.record_id as string) ?? null,
  };
}

/**
 * The whole ledger, newest first — the same wholesale read
 * `dbGetFocusSessionLog` makes, and for its reason. The table is bounded to 90
 * days by `ledgerCutoff`, the screen groups it by day and offers a per-generator
 * filter over the lot, and both of those want the full set rather than a window
 * per section.
 */
export function dbGetUnattendedLog(): UnattendedEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM unattended_log ORDER BY at DESC'
  );
  return rows.map(rowToUnattendedEntry);
}

/**
 * Append entries.
 *
 * Takes a list rather than a single row because the two sweeps write in bulk:
 * a launch after a week away can expire a dozen windows at once, and that is
 * one transaction rather than a dozen. `INSERT OR REPLACE` for the reason
 * `dbInsertFocusSessionRecord` uses it — an id that somehow arrives twice
 * should leave one row rather than throwing inside an unattended pass.
 */
export function dbInsertUnattendedEntries(entries: readonly UnattendedEntry[]): void {
  if (entries.length === 0) return;
  dbTransaction(() => {
    for (const e of entries) {
      db.runSync(
        `INSERT OR REPLACE INTO unattended_log
           (id, at, action, kind, title, task_id, row_count, actor, subject, revert_json, batch_id, record_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [e.id, e.at, e.action, e.kind, e.title, e.taskId, e.count,
          e.actor === 'agent' ? 'agent' : null, e.subject === 'task' ? null : e.subject,
          e.revert ? JSON.stringify(e.revert) : null, e.batchId ?? null, e.recordId ?? null]
      );
    }
  });
}

export function dbPruneUnattendedLog(cutoffIso: string): number {
  const res = db.runSync('DELETE FROM unattended_log WHERE at < ?', [cutoffIso]);
  return res.changes ?? 0;
}

/** Empties the ledger, for the screen's own "Clear" action. */
export function dbClearUnattendedLog(): void {
  db.runSync('DELETE FROM unattended_log');
}

// ─── Error log ──────────────────────────────────────────────────────────────

export interface ErrorLogRow {
  id: string;
  at: string;
  source: string;
  name: string;
  message: string;
  stack: string;
}

/** Newest first. The table is capped small, so this is the whole thing. */
export function dbGetErrorLog(): ErrorLogRow[] {
  return db.getAllSync<Record<string, unknown>>('SELECT * FROM error_log ORDER BY at DESC').map(r => ({
    id: r.id as string,
    at: r.at as string,
    source: r.source as string,
    name: (r.name as string) ?? '',
    message: (r.message as string) ?? '',
    stack: (r.stack as string) ?? '',
  }));
}

export function dbInsertErrorLog(row: ErrorLogRow): void {
  db.runSync(
    'INSERT OR REPLACE INTO error_log (id, at, source, name, message, stack) VALUES (?,?,?,?,?,?)',
    [row.id, row.at, row.source, row.name, row.message, row.stack]
  );
}

export function dbDeleteErrorLogRows(ids: readonly string[]): void {
  for (const id of ids) db.runSync('DELETE FROM error_log WHERE id = ?', [id]);
}

/** Drops rows older than the cutoff, then everything past the newest `keep`. */
export function dbPruneErrorLog(cutoffIso: string, keep: number): void {
  db.runSync('DELETE FROM error_log WHERE at < ?', [cutoffIso]);
  db.runSync(
    'DELETE FROM error_log WHERE id NOT IN (SELECT id FROM error_log ORDER BY at DESC LIMIT ?)',
    [keep]
  );
}

/**
 * How big the open database is, and how much of that is free pages.
 *
 * Per-table sizes come from the `dbstat` virtual table, which a SQLite build
 * may leave out; without it `tables` is empty and the totals still hold.
 * Indexes are folded into the table they belong to, so the figure answers
 * "how much does this feature cost" rather than "how big is one B-tree".
 */
export function dbStorageStats(): {
  databaseBytes: number;
  freeBytes: number;
  /** Whether freed pages are handed back by `dbReclaimFreePages` (auto_vacuum = INCREMENTAL). */
  autoReclaim: boolean;
  tables: { name: string; bytes: number }[];
} {
  const pageSize = db.getFirstSync<{ page_size: number }>('PRAGMA page_size')?.page_size ?? 4096;
  const pageCount = db.getFirstSync<{ page_count: number }>('PRAGMA page_count')?.page_count ?? 0;
  const freePages = db.getFirstSync<{ freelist_count: number }>('PRAGMA freelist_count')?.freelist_count ?? 0;
  const autoReclaim = db.getFirstSync<{ auto_vacuum: number }>('PRAGMA auto_vacuum')?.auto_vacuum === AUTO_VACUUM_INCREMENTAL;

  const tables: { name: string; bytes: number }[] = [];
  try {
    const owner = new Map<string, string>();
    for (const r of db.getAllSync<{ name: string; tbl_name: string }>('SELECT name, tbl_name FROM sqlite_master')) {
      owner.set(r.name, r.tbl_name);
    }
    const sizes = new Map<string, number>();
    for (const r of db.getAllSync<{ name: string; bytes: number }>(
      'SELECT name, SUM(pgsize) AS bytes FROM dbstat WHERE aggregate = TRUE GROUP BY name'
    )) {
      const table = owner.get(r.name) ?? r.name;
      sizes.set(table, (sizes.get(table) ?? 0) + r.bytes);
    }
    for (const [name, bytes] of sizes) {
      if (!name.startsWith('sqlite_')) tables.push({ name, bytes });
    }
    tables.sort((a, b) => b.bytes - a.bytes);
  } catch (_) {
    // No dbstat in this build: the totals are still right.
  }

  return { databaseBytes: pageSize * pageCount, freeBytes: pageSize * freePages, autoReclaim, tables };
}

/** `PRAGMA auto_vacuum` value for "freed pages wait on the list until asked for". */
const AUTO_VACUUM_INCREMENTAL = 2;

/** About 40 MB of 4 KB pages: enough to keep up with any purge, short enough to be a blink. */
export const RECLAIM_PAGES_PER_RUN = 10_000;

/**
 * Hands free pages back to the device, a bounded slice at a time, and returns
 * how many bytes the file shrank by. A no-op until `dbOptimizeStorage` has
 * switched the file to incremental auto_vacuum, since without it the free list
 * can't be released short of a full VACUUM; and a no-op on the demo database,
 * which is thrown away anyway.
 *
 * Unlike VACUUM this rewrites nothing but the pages it releases, so it is safe
 * as a launch pass after the purges have run. It writes no rows, so the sync
 * stamp triggers don't fire.
 */
export function dbReclaimFreePages(maxPages = RECLAIM_PAGES_PER_RUN): number {
  if (db !== realDb || transactionDepth > 0) return 0;
  const before = dbStorageStats();
  if (!before.autoReclaim || before.freeBytes === 0) return 0;
  db.execSync(`PRAGMA incremental_vacuum(${Math.max(1, Math.floor(maxPages))})`);
  db.execSync('PRAGMA wal_checkpoint(TRUNCATE)');
  return Math.max(0, before.databaseBytes - dbStorageStats().databaseBytes);
}

/**
 * Rewrites the database file so deleted rows stop taking up space (VACUUM),
 * and folds the write-ahead log back into it. Returns the file size before and
 * after. Deleting never shrinks a SQLite file by itself, so every purge in the
 * app (completed tasks, the meal plan, the logs) frees pages inside the file
 * and leaves its size where it was.
 *
 * VACUUM cannot run inside a transaction and holds the database for as long
 * as it takes, so this is only for a person tapping a button, never a launch
 * pass. It writes no rows, so the sync stamp triggers don't fire and nothing
 * here reads as an edit to a peer.
 */
export function dbOptimizeStorage(): { before: number; after: number } {
  if (transactionDepth > 0) throw new Error('Can’t compact the database inside a transaction.');
  const before = dbStorageStats().databaseBytes;
  db.execSync('PRAGMA wal_checkpoint(TRUNCATE)');
  // auto_vacuum on an existing file only takes effect through a VACUUM, so this
  // is the one place it can be switched on: from here on, `dbReclaimFreePages`
  // can hand back what later deletes free, with no further rewrite.
  db.execSync('PRAGMA auto_vacuum = INCREMENTAL');
  db.execSync('VACUUM');
  db.execSync('PRAGMA wal_checkpoint(TRUNCATE)');
  return { before, after: dbStorageStats().databaseBytes };
}

// ─── Groceries ──────────────────────────────────────────────────────────────

function rowToGroceryItem(row: Record<string, unknown>): GroceryItem {
  return {
    id: row.id as string,
    name: row.name as string,
    nameKey: row.name_key as string,
    preferredProductId: (row.preferred_product_id as string) ?? null,
    // The column is still called brand_strict: it predates products, and the
    // migration list here is append-only. Same column/field split as
    // cycle_enabled → chainEnabled on tasks.
    productStrict: Boolean(row.brand_strict),
    aisle: (row.aisle as string) ?? 'Other',
    quantity: (row.quantity as string) ?? null,
    quantityFromRecipe: Boolean(row.quantity_from_recipe),
    note: (row.note as string) ?? '',
    onList: Boolean(row.on_list),
    checked: Boolean(row.checked),
    sortOrder: (row.sort_order as number) ?? 0,
    purchaseCount: (row.purchase_count as number) ?? 0,
    lastAddedAt: (row.last_added_at as string) ?? null,
    lastPurchasedAt: (row.last_purchased_at as string) ?? null,
    purchaseIntervalDays: (row.purchase_interval_days as number | null) ?? null,
    createdAt: row.created_at as string,
    onHandUntil: (row.on_hand_until as string) ?? null,
    sourceRecipeId: (row.source_recipe_id as string) ?? null,
    sourceRecipeTitle: (row.source_recipe_title as string) ?? null,
    recipeSources: parseRecipeSources(row.recipe_sources as string | null),
    choiceGroup: (row.choice_group as string) ?? null,
    isStaple: Boolean(row.is_staple),
    expiresAt: (row.expires_at as string) ?? null,
    frozenAt: (row.frozen_at as string) ?? null,
    openedAt: (row.opened_at as string) ?? null,
    runningLowAt: (row.running_low_at as string) ?? null,
    shelfLifeDays: (row.shelf_life_days as number) ?? null,
    lastPriceMinor: (row.last_price_minor as number) ?? null,
    lastPricedAt: (row.last_priced_at as string) ?? null,
    lastPriceQuantity: (row.last_price_quantity as string) ?? null,
    // Nullable on purpose — see the column's migration note. `?? null` rather
    // than Boolean(), which would flatten the unanswered state into a refusal.
    useUpTask: row.use_up_task === null || row.use_up_task === undefined
      ? null
      : Boolean(row.use_up_task),
    pantryCheckDeclinedAt: (row.pantry_check_declined_at as string) ?? null,
    pantryReviewedAt: (row.pantry_reviewed_at as string) ?? null,
    // `?? 0` covers a row read before the migration landed, which is the same
    // reading as the column default: nobody has answered for it yet.
    usedUpCount: (row.used_up_count as number) ?? 0,
    spoiledCount: (row.spoiled_count as number) ?? 0,
    lastSpoiledAt: (row.last_spoiled_at as string) ?? null,
    varietyOfKey: (row.variety_of_key as string) ?? null,
    ...otherNamesField(row.other_names as string | null),
    ...foodKindsField(row.food_kinds),
    nameFromScan: Boolean(row.name_from_scan),
    priceHistory: parsePriceHistory(row.price_history as string | null),
    nutrition: parseFoodNutrition(row.nutrition as string | null),
    backfillDismissedFields: JSON.parse((row.backfill_dismissed_fields as string) ?? '[]') as string[],
  };
}

function parseOtherNames(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

/** Spread into the row: the key is absent when there are none, so an item that never had one equals its fixture. */
function otherNamesField(raw: string | null): { otherNames?: string[] } {
  const names = parseOtherNames(raw);
  return names.length > 0 ? { otherNames: names } : {};
}

/** Spread into the row: the key is absent when the item was never filed, which is what lets the name's guess apply. */
function foodKindsField(raw: unknown): { foodKinds?: FoodKind[] } {
  const kinds = parseFoodKinds(raw);
  return kinds ? { foodKinds: kinds } : {};
}

/** NULL for none, so a row that never had a name stays byte-identical to one written before the column. */
function serializeOtherNames(names: readonly string[] | undefined): string | null {
  return names && names.length > 0 ? JSON.stringify(names) : null;
}

export function dbGetAllGroceryItems(): GroceryItem[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM grocery_items ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToGroceryItem);
}

export function dbInsertGroceryItem(item: GroceryItem): void {
  db.runSync(
    `INSERT INTO grocery_items
      (id, name, name_key, aisle, quantity, quantity_from_recipe, note, on_list, checked, in_catalog, sort_order,
       purchase_count, last_added_at, last_purchased_at, created_at, on_hand_until,
       source_recipe_id, source_recipe_title, choice_group, is_staple, expires_at, frozen_at, opened_at, running_low_at, shelf_life_days, use_up_task,
       pantry_check_declined_at, pantry_reviewed_at, used_up_count, spoiled_count, last_spoiled_at,
       last_price_minor, last_priced_at, last_price_quantity, preferred_product_id, brand_strict, variety_of_key,
       backfill_dismissed_fields, nutrition, name_from_scan, purchase_interval_days, recipe_sources, other_names, food_kinds)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      item.id, item.name, item.nameKey, item.aisle, item.quantity ?? null, item.quantityFromRecipe ? 1 : 0, item.note,
      item.onList ? 1 : 0, item.checked ? 1 : 0, 1, item.sortOrder,
      item.purchaseCount,
      item.lastAddedAt ?? null, item.lastPurchasedAt ?? null, item.createdAt,
      item.onHandUntil ?? null,
      item.sourceRecipeId ?? null, item.sourceRecipeTitle ?? null,
      item.choiceGroup ?? null, item.isStaple ? 1 : 0,
      item.expiresAt ?? null, item.frozenAt ?? null, item.openedAt ?? null, item.runningLowAt ?? null, item.shelfLifeDays ?? null,
      item.useUpTask === null || item.useUpTask === undefined ? null : item.useUpTask ? 1 : 0,
      item.pantryCheckDeclinedAt ?? null, item.pantryReviewedAt ?? null,
      item.usedUpCount, item.spoiledCount, item.lastSpoiledAt ?? null,
      item.lastPriceMinor ?? null, item.lastPricedAt ?? null, item.lastPriceQuantity ?? null,
      item.preferredProductId ?? null, item.productStrict ? 1 : 0, item.varietyOfKey ?? null,
      JSON.stringify(item.backfillDismissedFields),
      serializeFoodNutrition(item.nutrition),
      item.nameFromScan ? 1 : 0,
      item.purchaseIntervalDays ?? null,
      serializeRecipeSources(item.recipeSources),
      serializeOtherNames(item.otherNames),
      serializeFoodKinds(item.foodKinds),
    ]
  );
}

/**
 * Every column of a catalog row **except the four that mirror its list
 * entries** (`on_list`, `checked`, `sort_order`, `choice_group`), which only
 * `dbSyncGroceryHomeColumns` writes. A row snapshotted for an undo carries the
 * mirror as it stood then, and writing it back here restored a check or a
 * list membership that had changed since, with the entry saying otherwise.
 */
export function dbUpdateGroceryItem(item: GroceryItem): void {
  db.runSync(
    `UPDATE grocery_items SET
       name=?, name_key=?, aisle=?, quantity=?, quantity_from_recipe=?, note=?, in_catalog=?,
       purchase_count=?, last_added_at=?, last_purchased_at=?,
       on_hand_until=?, source_recipe_id=?, source_recipe_title=?, is_staple=?,
       expires_at=?, frozen_at=?, opened_at=?, running_low_at=?, shelf_life_days=?, use_up_task=?,
       pantry_check_declined_at=?, pantry_reviewed_at=?, used_up_count=?, spoiled_count=?, last_spoiled_at=?,
       last_price_minor=?, last_priced_at=?, last_price_quantity=?,
       preferred_product_id=?, brand_strict=?, variety_of_key=?, backfill_dismissed_fields=?, nutrition=?,
       name_from_scan=?, price_history=?, purchase_interval_days=?, recipe_sources=?, other_names=?, food_kinds=?
     WHERE id=?`,
    [
      item.name, item.nameKey, item.aisle, item.quantity ?? null, item.quantityFromRecipe ? 1 : 0, item.note,
      1,
      item.purchaseCount,
      item.lastAddedAt ?? null, item.lastPurchasedAt ?? null,
      item.onHandUntil ?? null,
      item.sourceRecipeId ?? null, item.sourceRecipeTitle ?? null,
      item.isStaple ? 1 : 0,
      item.expiresAt ?? null, item.frozenAt ?? null, item.openedAt ?? null, item.runningLowAt ?? null, item.shelfLifeDays ?? null,
      item.useUpTask === null || item.useUpTask === undefined ? null : item.useUpTask ? 1 : 0,
      item.pantryCheckDeclinedAt ?? null, item.pantryReviewedAt ?? null,
      item.usedUpCount, item.spoiledCount, item.lastSpoiledAt ?? null,
      item.lastPriceMinor ?? null, item.lastPricedAt ?? null, item.lastPriceQuantity ?? null,
      item.preferredProductId ?? null, item.productStrict ? 1 : 0, item.varietyOfKey ?? null,
      JSON.stringify(item.backfillDismissedFields),
      serializeFoodNutrition(item.nutrition),
      item.nameFromScan ? 1 : 0,
      // Written here too, not only by dbFinishGroceryShopping: an undo that
      // puts back a "before" row could otherwise restore every column except
      // the history, leaving the undone price in it for good.
      JSON.stringify(item.priceHistory ?? []),
      item.purchaseIntervalDays ?? null,
      serializeRecipeSources(item.recipeSources),
      serializeOtherNames(item.otherNames),
      serializeFoodKinds(item.foodKinds),
      item.id,
    ]
  );
}

export function dbDeleteGroceryItem(id: string): void {
  // Written out rather than left to a foreign key: expo-sqlite has FK
  // enforcement off, so ON DELETE CASCADE would silently do nothing and leave
  // links pointing at an item that no longer exists. Same reason
  // dbBulkDeleteTasks handles its parent_id children by hand.
  // Every trolley loses it too. Hand-written like the rest of this cascade,
  // and needed for the same reason: an entry naming an item that is gone would
  // keep the row in a list's count for ever.
  db.runSync('DELETE FROM grocery_list_items WHERE item_id = ?', [id]);
  db.runSync('DELETE FROM grocery_item_shops WHERE item_id = ?', [id]);
  // Both directions, because the link is directional: the deleted row can be
  // either half of a pair, and a substitution naming an item that no longer
  // exists is unreadable rather than merely orphaned. The reads shrug such a
  // row off anyway (see substitutesFor), but leaving them would have a name
  // reused later silently inherit a swap nobody made for it.
  db.runSync('DELETE FROM grocery_item_subs WHERE item_id = ? OR sub_item_id = ?', [id, id]);
  // The item's products go with it — a box that isn't a box *of* anything is
  // unreadable, not merely orphaned. The per-store claims those products carry
  // ride along inside grocery_item_shops.unavailable_product_ids, which the
  // first statement above already deleted for this item.
  db.runSync('DELETE FROM grocery_item_products WHERE item_id = ?', [id]);
  // An alias whose meaning is gone means nothing. Unlike the pointers that are
  // left to dangle elsewhere here, this one can't be shrugged off at read time
  // and left in place: the phrase would keep claiming a line, resolve to
  // nothing, and so silently suppress the name match that would have found the
  // right row — a remembered alias outranks every similarity tier.
  db.runSync('DELETE FROM grocery_store_aliases WHERE item_id = ?', [id]);
  db.runSync('DELETE FROM grocery_items WHERE id = ?', [id]);
}

/**
 * Ends a shopping trip: everything in the trolley comes off the list and is
 * recorded as bought. Returns the ids it touched so the store can patch its
 * own array without a re-read.
 *
 * This is an UPDATE and never a DELETE, and the reason isn't only that the
 * catalog is the feature. purchase_count/last_purchased_at *are* the ranking
 * signal behind autocomplete and the catalog ranking — delete the row and the eleventh
 * milk ranks like the typo you made once.
 *
 * `shopId` is optional and null is a real answer, not a missing one: a trip
 * finished without naming a store bumps the item exactly as it always has and
 * writes no link. That's what keeps this additive — picking a store never
 * became a step you have to complete mid-supermarket.
 *
 * `priceById` is the same kind of optional: whatever prices the user bothered
 * to type, in minor units, keyed by item id. An item that isn't in it keeps
 * whatever price it already had — a trip you didn't price is not a trip that
 * says the price has changed.
 */
export function dbFinishGroceryShopping(
  purchasedAt: string,
  shopId: string | null = null,
  expiresAtById: Readonly<Record<string, string>> = {},
  priceById: Readonly<Record<string, number>> = {},
  // The rows this trip is putting straight in the freezer — the finish
  // sheet's toggle (which the scan sheet's own seeds), made about the bag
  // being carried home right now. It overrides
  // the blanket `frozen_at = NULL` below, which is about the *previous* bag.
  // Without it the store's matching in-memory patch was the only record of the
  // freeze, so it survived until the next load and no further (see
  // finishShopping, whose comment has always said this wins).
  frozenIds: ReadonlySet<string> = new Set(),
  // Which list is being finished — null for the one at home. Everything below
  // is scoped to it, so a trip at the Airbnb can't tick off the milk you still
  // need at home.
  //
  // It doubles as the away flag rather than there being a second parameter,
  // because the two could then disagree: "away" is exactly "not the home
  // list", and see `away` below for what that costs a trip.
  listId: string | null = null,
  // What a price was paid for where a receipt said; see finishShopping.
  priceQuantityById: Readonly<Record<string, string>> = {},
  // Exactly these rows were bought, whether or not they're in the trolley: a
  // shop recorded after the fact, for rows the Reminders mirror already took
  // off the list (see reminderRemovals.ts). Null is the ordinary trip, which
  // buys whatever is ticked on `listId`.
  onlyIds: readonly string[] | null = null
): string[] {
  const away = listId !== null;
  if (onlyIds && onlyIds.length === 0) return [];
  const onlyPlaceholders = onlyIds ? onlyIds.map(() => '?').join(',') : '';
  // Joined rather than read off grocery_items' own checked/on_list, because
  // those answer for the home list alone now — see GroceryListEntry.
  const rows = db.getAllSync<{
    id: string;
    quantity: string | null;
    quantity_from_recipe: number | null;
    preferred_product_id: string | null;
    brand_strict: number | null;
    price_history: string | null;
    last_purchased_at: string | null;
    purchase_interval_days: number | null;
    expires_at: string | null;
  }>(
    `SELECT i.id, i.quantity, i.quantity_from_recipe, i.preferred_product_id, i.brand_strict, i.price_history,
            i.last_purchased_at, i.purchase_interval_days, i.expires_at
       FROM grocery_items i
      ${onlyIds
        ? `WHERE i.id IN (${onlyPlaceholders})`
        : `JOIN grocery_list_items e ON e.item_id = i.id
      WHERE e.list_id = ? AND e.checked = 1`}`,
    onlyIds ? [...onlyIds] : [listKey(listId)]
  );
  if (rows.length === 0) return [];
  // What a typed price was paid for. A quantity a recipe wrote ("3 cups") is
  // the cooking amount, not the pack that came home, so a price is recorded
  // against nothing rather than against that: recipeCost divides by this
  // string, and a gallon's price over "3 cups" costs every later recipe wrong.
  // Mirrors pricedQuantityById in useGroceryStore.finishShopping.
  const pricedQuantity = (row: { id: string; quantity: string | null; quantity_from_recipe: number | null }) =>
    priceQuantityById[row.id] ?? (row.quantity_from_recipe ? null : row.quantity ?? null);
  const ids = rows.map(r => r.id);
  const placeholders = ids.map(() => '?').join(',');
  // The trolley empties by the entries going, which is the whole of what an
  // away trip does. A row still in another list's trolley stays in it: buying
  // milk for the rental is not buying the milk you need at home.
  db.runSync(
    `DELETE FROM grocery_list_items WHERE list_id = ? AND checked = 1${onlyIds ? ` AND item_id IN (${placeholders})` : ''}`,
    onlyIds ? [listKey(listId), ...ids] : [listKey(listId)]
  );
  // A pin is for this trip (GroceryListEntry.pinned), so the rows left behind lose theirs.
  // Not for a shop recorded after the fact (`onlyIds`), which isn't this list's trip ending.
  if (!onlyIds) db.runSync('UPDATE grocery_list_items SET pinned = 0 WHERE list_id = ? AND pinned = 1', [listKey(listId)]);
  for (const id of ids) dbSyncGroceryHomeColumns(id);
  if (away) {
    // An away trip is a checklist, not a record. No purchase count, no
    // last-purchased stamp, no use-by day, no price, no store link, and none of
    // the pantry claims a purchase normally refutes. Food carried into a rented
    // kitchen is not evidence about the one at home, and every column skipped
    // here is one that would otherwise still be lying about it a month later.
    // See GroceryList.
    //
    // The quantity goes, typed or recipe-owned, because the shop it was for
    // happened — and so does the recipe credit itself, for the same reason (see
    // GroceryItem.sourceRecipeId).
    db.runSync(
      `UPDATE grocery_items
          SET quantity = NULL,
              quantity_from_recipe = 0,
              source_recipe_id = NULL,
              source_recipe_title = NULL
        WHERE id IN (${placeholders})`,
      ids
    );
    return ids;
  }
  db.runSync(
    `UPDATE grocery_items
        SET in_catalog = 1,
            purchase_count = purchase_count + 1,
            last_purchased_at = ?,
            on_hand_until = NULL,
            frozen_at = NULL,
            opened_at = NULL,
            running_low_at = NULL,
            quantity = NULL,
            quantity_from_recipe = 0,
            source_recipe_id = NULL,
            source_recipe_title = NULL
      WHERE id IN (${placeholders})`,
    [purchasedAt, ...ids]
  );
  // The gap since the last purchase feeds the running average, read off the
  // row as it stood before the UPDATE above restamped last_purchased_at.
  // Mirrored in useGroceryStore.finishShopping's in-memory patch.
  for (const row of rows) {
    const interval = nextPurchaseIntervalDays(row.purchase_interval_days, row.last_purchased_at, purchasedAt);
    if (interval === row.purchase_interval_days) continue;
    db.runSync('UPDATE grocery_items SET purchase_interval_days = ? WHERE id = ?', [interval, row.id]);
  }
  // on_hand_until is *cleared* by a purchase rather than written, and it rides
  // the bulk UPDATE above because null is the same value for every row.
  // frozen_at rides along for the same reason and a related one: the freezer
  // claim was about the bag you had, and a fresh expires_at is stamped per-row
  // below — leaving the claim would suspend the new day the moment it landed. A
  // purchase is evidence probablyHaveReason reads directly (#1770); the only
  // thing it has to say about the column is that buying something refutes an
  // "Out of it" left on it — the same correction a purchase already makes to a
  // shop link's unavailableAt, and the same reason: nobody should have to take
  // that claim back by hand once they've come home with the thing.
  for (const row of rows) {
    // The preferred product's own counter, which is what makes "bought 3
    // times" sayable under one box on an item bought forty times. Only the
    // preferred one: a trip that bought an item with no preference says
    // nothing about which box came home, and inventing an answer here is the
    // same unfalsifiable move ItemShopLink.productId refuses to make.
    //
    // It is not conditional on the item being strict, unlike the shop link
    // below. Naming a product you want is already the statement that you
    // bought that one; being *strict* is an extra claim about stores, and a
    // purchase count has nothing to do with stores.
    if (row.preferred_product_id) {
      // The box's own pantry claims are cleared in the same breath, for the
      // reason the item's are above: the packet you froze, opened or declared
      // yourself out of is not the packet you have just carried home. Its
      // expires_at is cleared rather than re-stamped — a box has no shelf life
      // of its own to stamp from (shelfLifeDays is an item fact), so it falls
      // back to the item's fresh day until something is said about this packet
      // specifically.
      db.runSync(
        `UPDATE grocery_item_products
            SET purchase_count = purchase_count + 1,
                last_purchased_at = ?,
                on_hand_until = NULL,
                expires_at = NULL,
                frozen_at = NULL,
                opened_at = NULL
          WHERE id = ?`,
        [purchasedAt, row.preferred_product_id]
      );
    }
    // A use-by day, unlike the clear above, is per item: it comes off the shelf
    // life of *this* row (see groceryShelfLife.ts), so it can't ride the bulk
    // UPDATE. Only the rows the lexicon recognises get one — a bag of rice is
    // in this trip too and has no day worth naming. Every other row's old day
    // is cleared, for the reason opened_at is: it was the old jar's (an
    // opened pesto's five days), and the jar just carried home is sealed.
    const expires = expiresAtById[row.id] ?? null;
    if (expires !== row.expires_at) {
      db.runSync('UPDATE grocery_items SET expires_at = ? WHERE id = ?', [expires, row.id]);
    }
    // Re-stamped after the blanket clear above, not exempted from it: the claim
    // being written is about this trip's bag, so it wants this trip's instant.
    if (frozenIds.has(row.id)) {
      db.runSync('UPDATE grocery_items SET frozen_at = ? WHERE id = ?', [purchasedAt, row.id]);
    }
    // Only the rows the user actually priced. An absent price leaves the last
    // one standing, stamp and all, rather than clearing it — silence on this
    // trip is not a claim that the old price is wrong.
    const price = priceById[row.id];
    if (price !== undefined) {
      // The rolling window rides the same statement as the price it is a
      // record of, so the two can never disagree about what this trip paid.
      // Read off the row selected above rather than re-queried — the UPDATE
      // that ran before this loop touches neither column.
      const history = appendPriceObservation(
        parsePriceHistory(row.price_history),
        // Stamped with the box the row was asking for, so the run can later
        // answer "what does the one I buy cost" rather than "what does bread
        // cost". Null when the item has no preference, which is the honest
        // record of not knowing which one came home — see PriceObservation.
        {
          minor: price,
          quantity: pricedQuantity(row),
          at: purchasedAt,
          productId: row.preferred_product_id ?? null,
        }
      );
      db.runSync(
        `UPDATE grocery_items
            SET last_price_minor = ?, last_priced_at = ?, last_price_quantity = ?,
                price_history = ?
          WHERE id = ?`,
        [price, purchasedAt, pricedQuantity(row), JSON.stringify(history), row.id]
      );
    }
  }
  if (shopId) {
    for (const row of rows) {
      // Buying it here clears any "they don't have it" on the same row: a
      // purchase refutes the claim outright, and it's the one correction the
      // user should never have to make by hand. The count is left alone — the
      // store did stock it, then didn't, and now does.
      db.runSync(
        `INSERT INTO grocery_item_shops (item_id, shop_id, purchase_count, last_purchased_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(item_id, shop_id)
         DO UPDATE SET purchase_count = purchase_count + 1,
                       last_purchased_at = excluded.last_purchased_at,
                       unavailable_at = NULL,
                       unavailable_product_ids = '{}'`,
        [row.id, shopId, purchasedAt]
      );
      // Which one they had, and only when the row insisted on one. A strict
      // item is a row the user would not have substituted, so a purchase here
      // is real evidence this store carries the box they want; on a row with no
      // rule the same purchase says nothing about which one came home, so
      // nothing is written and the link's product stays whatever it was.
      // Mirrored in useGroceryStore.finishShopping's in-memory patch.
      //
      // Its own statement for the same reason the price below is: "leave the
      // old value alone" and "write this one" can't share an upsert column.
      if (row.brand_strict && row.preferred_product_id) {
        db.runSync(
          'UPDATE grocery_item_shops SET product_id = ? WHERE item_id = ? AND shop_id = ?',
          [row.preferred_product_id, row.id, shopId]
        );
      }
      // A second statement rather than more columns on the upsert above,
      // because "leave the old price alone" and "write this one" can't share a
      // COALESCE: an item with no quantity would pair its new price with the
      // previous trip's quantity string, which is the one pairing this field
      // exists to prevent.
      const price = priceById[row.id];
      if (price !== undefined) {
        // Read back rather than carried down from the SELECT above, because
        // the upsert may have only just minted this link — there was no row to
        // have read a history off when the trip started.
        const existing = db.getFirstSync<{ price_history: string | null }>(
          'SELECT price_history FROM grocery_item_shops WHERE item_id = ? AND shop_id = ?',
          [row.id, shopId]
        );
        const history = appendPriceObservation(
          parsePriceHistory(existing?.price_history ?? null),
          // Same stamp as the item-level run above, and it has to be the same
          // value: the two runs record one purchase, so a caller comparing a
          // store's baseline against the item's must be comparing like boxes.
          {
            minor: price,
            quantity: pricedQuantity(row),
            at: purchasedAt,
            productId: row.preferred_product_id ?? null,
          }
        );
        db.runSync(
          `UPDATE grocery_item_shops
              SET last_price_minor = ?, last_priced_at = ?, last_price_quantity = ?,
                  price_history = ?
            WHERE item_id = ? AND shop_id = ?`,
          [price, purchasedAt, pricedQuantity(row), JSON.stringify(history), row.id, shopId]
        );
      }
    }
  }
  return rows.map(r => r.id);
}

/**
 * Clears the list without buying anything — "I'm not doing this trip after
 * all". Deliberately does not touch purchase_count: nothing was bought, so
 * inflating the ranking signal would teach autocomplete a lie.
 *
 * **Unlists only.** It used to also delete the rows that had never been in the
 * catalog, but the decision of which rows an abandoned trip leaves behind now
 * needs an item's products, subs, shop links and aliases to answer — see
 * `hasUserFacts` — and those live above this layer. `clearList` does the
 * sweep, this returns everything it unlisted.
 */
export function dbClearGroceryList(listId: string | null = null): string[] {
  // Empties one trolley by dropping its entries. A row in another list's
  // trolley stays in it — abandoning the Airbnb trip says nothing about the
  // shopping you still need at home.
  return dbClearGroceryListEntries(listId);
}

// ─── List membership ────────────────────────────────────────────────────────
//
// The source of truth for which lists a row is in. See GroceryListEntry, and
// `homeColumnsFor` below for the mirror that keeps grocery_items' own four
// membership columns answering for the list at home.

/** '' in SQLite, null in TypeScript — see GroceryListEntry. */
function listKey(listId: string | null): string {
  return listId ?? '';
}

function rowToListEntry(row: Record<string, unknown>): GroceryListEntry {
  return {
    itemId: row.item_id as string,
    listId: (row.list_id as string) || null,
    checked: Boolean(row.checked),
    sortOrder: (row.sort_order as number) ?? 0,
    choiceGroup: (row.choice_group as string) ?? null,
    addedAt: (row.added_at as string) ?? '',
    checkedAt: (row.checked_at as string) ?? null,
    pinned: Boolean(row.pinned),
  };
}

export function dbGetAllGroceryListEntries(): GroceryListEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM grocery_list_items');
  return rows.map(rowToListEntry);
}

export function dbSetGroceryListEntry(entry: GroceryListEntry): void {
  db.runSync(
    `INSERT INTO grocery_list_items (item_id, list_id, checked, sort_order, choice_group, added_at, checked_at, pinned)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(item_id, list_id)
     DO UPDATE SET checked = excluded.checked,
                   sort_order = excluded.sort_order,
                   choice_group = excluded.choice_group,
                   checked_at = excluded.checked_at,
                   pinned = excluded.pinned`,
    [
      entry.itemId, listKey(entry.listId), entry.checked ? 1 : 0,
      entry.sortOrder, entry.choiceGroup ?? null, entry.addedAt,
      entry.checked ? entry.checkedAt : null, entry.pinned ? 1 : 0,
    ]
  );
  dbSyncGroceryHomeColumns(entry.itemId);
}

/**
 * Takes one row out of one list's trolley.
 *
 * Deleting the row rather than flagging it is what makes "in this trolley" a
 * question about the entry existing, which is the only reading that stays true
 * when a row is in two trolleys at once.
 */
export function dbDeleteGroceryListEntry(itemId: string, listId: string | null): void {
  db.runSync(
    'DELETE FROM grocery_list_items WHERE item_id = ? AND list_id = ?',
    [itemId, listKey(listId)]
  );
  dbSyncGroceryHomeColumns(itemId);
}

/** Empties one list's trolley. Returns the item ids it held. */
export function dbClearGroceryListEntries(listId: string | null): string[] {
  const rows = db.getAllSync<{ item_id: string }>(
    'SELECT item_id FROM grocery_list_items WHERE list_id = ?',
    [listKey(listId)]
  );
  if (rows.length === 0) return [];
  db.runSync('DELETE FROM grocery_list_items WHERE list_id = ?', [listKey(listId)]);
  for (const row of rows) dbSyncGroceryHomeColumns(row.item_id);
  return rows.map(r => r.item_id);
}

/** Every list loses this row — for an item being deleted outright. */
export function dbDeleteGroceryListEntriesForItem(itemId: string): void {
  db.runSync('DELETE FROM grocery_list_items WHERE item_id = ?', [itemId]);
}

/**
 * Copies the home entry back onto grocery_items' own four membership columns,
 * or clears them when there is no home entry.
 *
 * **The single writer of those columns** (`dbUpdateGroceryItem` leaves them
 * out), which is what stops the mirror drifting from the table it mirrors —
 * every membership write above ends here.
 * They exist at all because they are what every reader written before separate
 * lists means by "on the list", and the home list is the one they meant.
 *
 * `on_list` is the exception and is the *broader* question, "in any trolley":
 * see GroceryItem.onList. It has to be, because the sweep in `clearList` and the
 * catalog prune both read it to decide whether a row is unused, and a row on the
 * Airbnb list is not unused.
 *
 * **Writes only when the columns are wrong, and keeps the row's sync stamp.**
 * Any UPDATE restamps a row as a local change, and the stamp decides which
 * copy wins against a peer's. The tick itself lives on the entry, which syncs
 * on its own, and a peer rebuilds these columns from the entries as they land
 * (`resyncGroceryHomeColumns`), so the item row has nothing new to send. A
 * restamp here made every check-off, every Reminders mirror pass and every
 * finished trip read as an edit of the whole item, and a phone's stale copy of
 * Milk then beat the note just written to it on the iPad.
 */
export function dbSyncGroceryHomeColumns(itemId: string): void {
  const stored = storedHomeColumns(itemId);
  if (!stored) return;
  const want = homeColumnsFor(itemId);
  if (sameHomeColumns(stored, want)) return;
  writeHomeColumns(itemId, want);
  db.runSync('UPDATE grocery_items SET updated_at = ? WHERE id = ?', [stored.updated_at, itemId]);
}

function storedHomeColumns(
  itemId: string
): (HomeColumns & { updated_at: string | null }) | null {
  const row = db.getFirstSync<{
    on_list: number | null; checked: number | null; sort_order: number | null; choice_group: string | null;
    updated_at: string | null;
  }>(
    'SELECT on_list, checked, sort_order, choice_group, updated_at FROM grocery_items WHERE id = ?',
    [itemId]
  );
  if (!row) return null;
  return {
    on_list: row.on_list ? 1 : 0,
    checked: row.checked ? 1 : 0,
    sort_order: row.sort_order ?? 0,
    choice_group: row.choice_group ?? null,
    updated_at: row.updated_at,
  };
}

function sameHomeColumns(a: HomeColumns, b: HomeColumns): boolean {
  return a.on_list === b.on_list && a.checked === b.checked
    && a.sort_order === b.sort_order && a.choice_group === b.choice_group;
}

/** The write itself, which restamps the row like any UPDATE. */
function writeHomeColumns(itemId: string, cols: HomeColumns): void {
  db.runSync(
    'UPDATE grocery_items SET on_list = ?, checked = ?, sort_order = ?, choice_group = ? WHERE id = ?',
    [cols.on_list, cols.checked, cols.sort_order, cols.choice_group, itemId]
  );
}

interface HomeColumns {
  on_list: number;
  checked: number;
  sort_order: number;
  choice_group: string | null;
}

/** What `dbSyncGroceryHomeColumns` writes for `itemId`, read off its entries. */
function homeColumnsFor(itemId: string): HomeColumns {
  const home = db.getFirstSync<{ checked: number; sort_order: number; choice_group: string | null }>(
    "SELECT checked, sort_order, choice_group FROM grocery_list_items WHERE item_id = ? AND list_id = ''",
    [itemId]
  );
  const anywhere = db.getFirstSync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM grocery_list_items WHERE item_id = ?',
    [itemId]
  );
  return {
    on_list: (anywhere?.n ?? 0) > 0 ? 1 : 0,
    checked: home?.checked ? 1 : 0,
    sort_order: home?.sort_order ?? 0,
    choice_group: home?.choice_group ?? null,
  };
}

/**
 * `dbSyncGroceryHomeColumns` for the sync apply: writes only when the stored
 * columns disagree with the entries.
 *
 * A peer's item row arrives carrying the peer's copy of the mirror, and a
 * peer's entry changes what the mirror should be, so neither can be trusted
 * as it lands. **The write-only-when-wrong half is what stops a bounce.** Any
 * UPDATE restamps the row (the stamp trigger), so recomputing every applied
 * row would send each one straight back to the peer as a local change. A row
 * that does need correcting is restamped and does travel back, which is the
 * fold's rule too (see `afterFold`): the peer takes the corrected columns,
 * recomputes them from the same entries, finds them right and writes nothing.
 */
function resyncGroceryHomeColumns(itemId: string): void {
  const stored = storedHomeColumns(itemId);
  if (!stored) return;
  const want = homeColumnsFor(itemId);
  if (sameHomeColumns(stored, want)) return;
  // Restamped, unlike the local write: the correction has to travel back.
  writeHomeColumns(itemId, want);
}

// ─── Grocery lists ──────────────────────────────────────────────────────────
//
// A table for the reason stores got one rather than a settings key: a list is
// referenced by every row currently in its trolley, so it needs an id that
// survives a rename. The home list is the deliberate absence here — see
// GroceryList in types.

function rowToGroceryList(row: Record<string, unknown>): GroceryList {
  return {
    id: row.id as string,
    name: row.name as string,
    sortOrder: (row.sort_order as number) ?? 0,
    createdAt: row.created_at as string,
  };
}

export function dbGetAllGroceryLists(): GroceryList[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM grocery_lists ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToGroceryList);
}

export function dbInsertGroceryList(list: GroceryList): void {
  db.runSync(
    'INSERT INTO grocery_lists (id, name, sort_order, created_at) VALUES (?,?,?,?)',
    [list.id, list.name, list.sortOrder, list.createdAt]
  );
}

export function dbUpdateGroceryList(list: GroceryList): void {
  db.runSync(
    'UPDATE grocery_lists SET name=?, sort_order=? WHERE id=?',
    [list.name, list.sortOrder, list.id]
  );
}

/**
 * Deletes a list and takes its trolley off the list on the way.
 *
 * **Unlisting is not optional and not resolve-or-shrug**, which is the one
 * place grocery's usual dangling-pointer tolerance doesn't apply: a `list_id`
 * naming a list that no longer exists reads as null, and null is the *home*
 * list — so leaving the rows would tip a deleted "Airbnb" trolley straight into
 * the kitchen at home. Same statement `dbClearGroceryList` makes, for the same
 * reason: the trip isn't happening, so its list isn't either. The rows
 * themselves park, exactly as they do everywhere else here.
 */
export function dbDeleteGroceryList(id: string): string[] {
  const cleared = dbClearGroceryListEntries(id);
  db.runSync('DELETE FROM grocery_lists WHERE id = ?', [id]);
  return cleared;
}

/**
 * Which list the Groceries screen is showing, or null for the one at home.
 *
 * A setting rather than a column, like `grocery_group_by` beside it: it says
 * what this device is looking at right now, not anything about a list. It
 * persists rather than being session-only because a vacation outlasts an app
 * launch, and coming back to the home list every morning is the whole thing
 * this feature exists to stop.
 */
export function dbGetGroceryActiveList(): string | null {
  // `||` rather than `??`: clearing it writes an empty string (dbSetSetting
  // takes a string), and '' is the home list just as much as an absent key is.
  return dbGetSetting('grocery_active_list') || null;
}

export function dbSetGroceryActiveList(id: string | null): void {
  dbSetSetting('grocery_active_list', id ?? '');
}

// The aisle order is a JSON string list in `settings`, not a table — the
// inverse of the categories decision, and for the reason that decision gives:
// categories earned a table because they carry schedule fields a string list
// can't hold, whereas an aisle carries a name and a position. Same shape as
// dbGetTagRegistry, including its tolerance for a corrupt value.
export function dbGetGroceryAisleOrder(): string[] | null {
  const val = dbGetSetting('grocery_aisle_order');
  if (!val) return null;
  try {
    const parsed = JSON.parse(val) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

export function dbSetGroceryAisleOrder(order: string[]): void {
  dbSetSetting('grocery_aisle_order', JSON.stringify(order));
}

// The built-in aisles the user has deleted or renamed away. A tombstone list is
// needed because the walk order is repaired against DEFAULT_AISLES at read
// time (see normalizeAisleOrder) — without this, a deleted 'Snacks' is back on
// the next launch and the delete reads as a bug. Same shape and same tolerance
// for a corrupt value as the order itself.
export function dbGetGroceryHiddenAisles(): string[] {
  const val = dbGetSetting('grocery_aisle_hidden');
  if (!val) return [];
  try {
    const parsed = JSON.parse(val) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function dbSetGroceryHiddenAisles(hidden: string[]): void {
  dbSetSetting('grocery_aisle_hidden', JSON.stringify(hidden));
}

// Which aisles hold things that aren't food — "Household", "Medicine &
// Supplements", whatever a person has named theirs. Aisle names are free
// text (see dbGetGroceryAisleOrder), so this can't be inferred from a fixed
// list; it's a flag on the name itself, same shape and same tolerance for a
// corrupt value as the order and hidden set above.
export function dbGetGroceryNonFoodAisles(): string[] {
  const val = dbGetSetting('grocery_aisle_nonfood');
  if (!val) return [];
  try {
    const parsed = JSON.parse(val) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function dbSetGroceryNonFoodAisles(nonFood: string[]): void {
  dbSetSetting('grocery_aisle_nonfood', JSON.stringify(nonFood));
}

// name_key → the aisle the user filed that item under, which is why it lives
// here and not on the row: `clearList` sweeps a row carrying nothing and
// `deleteItem` takes any row at all, and the filing has to outlive either. Same tolerance for a corrupt
// value as the walk order above — a bad blob costs the memory, not the launch.
export function dbGetGroceryAisleOverrides(): Record<string, string> {
  const val = dbGetSetting('grocery_aisle_overrides');
  if (!val) return {};
  try {
    const parsed = JSON.parse(val) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, aisle] of Object.entries(parsed as Record<string, unknown>)) {
      if (key && typeof aisle === 'string' && aisle) out[key] = aisle;
    }
    return out;
  } catch {
    return {};
  }
}

export function dbSetGroceryAisleOverrides(overrides: Record<string, string>): void {
  dbSetSetting('grocery_aisle_overrides', JSON.stringify(overrides));
}

// The list's three ways of grouping unchecked items — see
// buildGroceryRecipeSections and buildGroceryStoreSections. A scalar, so it's
// a settings key like grocery_aisle_order rather than a column; anything but
// 'recipe' or 'store' reads back as 'aisle', which is also what an install
// that predates this setting gets.
export function dbGetGroceryGroupBy(): GroceryGroupBy {
  const stored = dbGetSetting('grocery_group_by');
  return stored === 'recipe' || stored === 'store' ? stored : 'aisle';
}

export function dbSetGroceryGroupBy(groupBy: GroceryGroupBy): void {
  dbSetSetting('grocery_group_by', groupBy);
}

// ─── Grocery stores ─────────────────────────────────────────────────────────
//
// A table rather than a JSON list in `settings` — the opposite call to the
// aisle order, and for the reason that decision gives. An aisle is a name and a
// position, so a string list holds it. A store is referenced by every link row
// it owns, so it needs an id that survives a rename; storing the name in the
// links instead would break every record the moment someone fixed a typo.

function rowToShop(row: Record<string, unknown>): Shop {
  return {
    id: row.id as string,
    name: row.name as string,
    nameKey: row.name_key as string,
    sortOrder: (row.sort_order as number) ?? 0,
    createdAt: row.created_at as string,
    excludeFromSuggestions: Boolean(row.exclude_from_suggestions),
    // Anything unrecognised reads as 'itemized', which is also what a row that
    // predates the column gets: an ordinary receipt is the overwhelming default
    // and the only value that costs nothing to be wrong about (you scan, and it
    // works or it doesn't).
    //
    // Retired 'opaque' rows don't rely on this — the migration above rewrites
    // them to 'none' first, which is the honest answer for a store that prints
    // no names. One can still arrive here from a device that hasn't updated,
    // via sync; it reads as 'itemized' for that session and the next launch's
    // migration settles it.
    receiptStyle: isReceiptStyle(row.receipt_style) ? row.receipt_style : 'itemized',
    // NULL and a blob that won't parse land on the same answer, and it's the
    // permissive one: a store whose scope can't be read sells everything,
    // rather than one whose list has silently become empty. Same
    // resolve-or-shrug the rest of this file applies to a stored JSON value.
    aisles: parseShopAisles(row.aisles),
    // Same parser and the same permissive answer: an order that can't be read
    // is the usual order, never a store whose aisles have all gone missing.
    aisleOrder: parseShopAisles(row.aisle_order),
  };
}

/**
 * `Shop.aisles` out of its column. Null for an unscoped store, and null again
 * for anything that doesn't parse to a non-empty list of strings — an empty
 * array is not a state this feature has (see Shop.aisles), so it normalises to
 * null on the way in rather than being carried around as a second way to say
 * "unscoped".
 *
 * `Shop.aisleOrder` reads through this too, and for it the same null means
 * "walk the usual order".
 */
function parseShopAisles(value: unknown): string[] | null {
  if (typeof value !== 'string' || value === '') return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return null;
    const names = parsed.filter((x): x is string => typeof x === 'string' && x !== '');
    return names.length > 0 ? names : null;
  } catch {
    return null;
  }
}

export function dbGetAllGroceryShops(): Shop[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM grocery_shops ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToShop);
}

export function dbInsertGroceryShop(shop: Shop): void {
  db.runSync(
    'INSERT INTO grocery_shops (id, name, name_key, sort_order, created_at) VALUES (?,?,?,?,?)',
    [shop.id, shop.name, shop.nameKey, shop.sortOrder, shop.createdAt]
  );
}

export function dbUpdateGroceryShop(shop: Shop): void {
  db.runSync(
    'UPDATE grocery_shops SET name=?, name_key=?, sort_order=? WHERE id=?',
    [shop.name, shop.nameKey, shop.sortOrder, shop.id]
  );
}

export function dbSetShopExcludeFromSuggestions(id: string, exclude: boolean): void {
  db.runSync('UPDATE grocery_shops SET exclude_from_suggestions = ? WHERE id = ?', [exclude ? 1 : 0, id]);
}

/**
 * The store's aisle scope. `null` clears it back to "sells everything", and so
 * does an empty list — the two are one state and this is where they're
 * collapsed, so no caller has to remember which it holds.
 */
export function dbSetShopAisles(id: string, aisles: string[] | null): void {
  const value = aisles && aisles.length > 0 ? JSON.stringify(aisles) : null;
  db.runSync('UPDATE grocery_shops SET aisles = ? WHERE id = ?', [value, id]);
}

/**
 * The store's own aisle walk. `null` goes back to the usual order, and so does
 * an empty list, collapsed here for the reason dbSetShopAisles collapses one.
 * Whether an order is worth keeping at all (one that walks the same as the
 * usual order isn't) is `shopAisleOrderToSave`'s call, made in the store
 * before this.
 */
export function dbSetShopAisleOrder(id: string, order: string[] | null): void {
  const value = order && order.length > 0 ? JSON.stringify(order) : null;
  db.runSync('UPDATE grocery_shops SET aisle_order = ? WHERE id = ?', [value, id]);
}

export function dbSetShopReceiptStyle(id: string, style: ReceiptStyle): void {
  db.runSync('UPDATE grocery_shops SET receipt_style = ? WHERE id = ?', [style, id]);
}

/**
 * Deleting a store takes its purchase records with it — a link to a store that
 * doesn't exist is unreadable, not merely orphaned. Same hand-written cascade
 * as dbDeleteGroceryItem, and for the same reason (FKs are off).
 */
export function dbDeleteGroceryShop(id: string): void {
  db.runSync('DELETE FROM grocery_item_shops WHERE shop_id = ?', [id]);
  // The store's remembered phrases go with it. They are claims about how *this
  // printer* abbreviates, so they mean nothing once the store is gone, and
  // leaving them would have a store re-added under a new id inherit nothing
  // while the orphans went on matching against a shop nobody can name.
  db.runSync('DELETE FROM grocery_store_aliases WHERE shop_id = ?', [id]);
  db.runSync('DELETE FROM grocery_shops WHERE id = ?', [id]);
}

function rowToItemShopLink(row: Record<string, unknown>): ItemShopLink {
  return {
    itemId: row.item_id as string,
    shopId: row.shop_id as string,
    purchaseCount: (row.purchase_count as number) ?? 0,
    lastPurchasedAt: (row.last_purchased_at as string) ?? null,
    unavailableAt: (row.unavailable_at as string) ?? null,
    lastPriceMinor: (row.last_price_minor as number) ?? null,
    lastPricedAt: (row.last_priced_at as string) ?? null,
    lastPriceQuantity: (row.last_price_quantity as string) ?? null,
    priceHistory: parsePriceHistory(row.price_history as string | null),
    productId: (row.product_id as string) ?? null,
    unavailableProductIds: parseUnavailableProductIds(row.unavailable_product_ids as string | null),
  };
}

export function dbGetAllItemShopLinks(): ItemShopLink[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM grocery_item_shops');
  return rows.map(rowToItemShopLink);
}

/**
 * Upsert, so the manual "I get this here", the manual "they don't have it" and
 * a finished trip share one path. The whole row is written, `unavailable_at`
 * included — callers pass the link they want to exist, not a patch — so a
 * caller flipping a negative back off does it by passing null, not by hoping
 * the column is left alone.
 */
export function dbSetItemShopLink(link: ItemShopLink): void {
  db.runSync(
    `INSERT INTO grocery_item_shops
       (item_id, shop_id, purchase_count, last_purchased_at, unavailable_at,
        last_price_minor, last_priced_at, last_price_quantity, product_id, unavailable_product_ids,
        price_history)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(item_id, shop_id)
     DO UPDATE SET purchase_count = excluded.purchase_count,
                   last_purchased_at = excluded.last_purchased_at,
                   unavailable_at = excluded.unavailable_at,
                   last_price_minor = excluded.last_price_minor,
                   last_priced_at = excluded.last_priced_at,
                   last_price_quantity = excluded.last_price_quantity,
                   product_id = excluded.product_id,
                   unavailable_product_ids = excluded.unavailable_product_ids,
                   price_history = excluded.price_history`,
    [
      link.itemId,
      link.shopId,
      link.purchaseCount,
      link.lastPurchasedAt ?? null,
      link.unavailableAt ?? null,
      link.lastPriceMinor ?? null,
      link.lastPricedAt ?? null,
      link.lastPriceQuantity ?? null,
      link.productId ?? null,
      JSON.stringify(link.unavailableProductIds ?? {}),
      JSON.stringify(link.priceHistory ?? []),
    ]
  );
}

export function dbDeleteItemShopLink(itemId: string, shopId: string): void {
  db.runSync('DELETE FROM grocery_item_shops WHERE item_id = ? AND shop_id = ?', [itemId, shopId]);
}

// ─── Item products ──────────────────────────────────────────────────────────

function rowToItemProduct(row: Record<string, unknown>): ItemProduct {
  return {
    id: row.id as string,
    itemId: row.item_id as string,
    brand: (row.brand as string) ?? null,
    variant: (row.variant as string) ?? null,
    productKey: row.product_key as string,
    // Anything that isn't one of the two known ratings reads as no opinion —
    // a column written by a newer build, or a hand-edited backup, must not
    // render as a rating this build can't explain.
    rating: row.rating === 'loved' || row.rating === 'fine' || row.rating === 'avoid' ? row.rating : null,
    note: (row.note as string) ?? '',
    purchaseCount: (row.purchase_count as number) ?? 0,
    lastPurchasedAt: (row.last_purchased_at as string) ?? null,
    gtin: (row.gtin as string) ?? null,
    onHandUntil: (row.on_hand_until as string) ?? null,
    expiresAt: (row.expires_at as string) ?? null,
    frozenAt: (row.frozen_at as string) ?? null,
    openedAt: (row.opened_at as string) ?? null,
    nutrition: parseFoodNutrition(row.nutrition as string | null),
    isPortion: Boolean(row.is_portion),
    createdAt: row.created_at as string,
  };
}

export function dbGetAllItemProducts(): ItemProduct[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM grocery_item_products ORDER BY created_at ASC'
  );
  return rows.map(rowToItemProduct);
}

/**
 * Upsert by id, so writing a product and editing its brand, variant, note or
 * rating share one path — the same contract dbSetItemShopLink has: the caller
 * passes the row it wants to exist, not a patch.
 *
 * The UNIQUE index on `(item_id, product_key)` is what refuses a duplicate, so
 * this throws rather than silently merging two boxes into one. The store
 * catches that and matches the existing product instead — see `addProduct`.
 *
 * **`gtin` is deliberately absent from both the insert and the update**, which
 * is the one place this breaks the "the caller passes the row it wants to
 * exist" contract. A barcode is globally unique, so claiming one has to
 * release it from whichever box held it before, and that is two statements
 * rather than a column in an upsert — `dbSetProductGtin` is the only writer.
 * Without the carve-out `mergeItems` would throw: it re-parents the loser's
 * products *before* the cascade deletes them, so for a moment two rows would
 * claim one barcode.
 *
 * **`item_id` is in the update**, because that re-parenting is an upsert of the
 * same id under a new item. Left out, the row stayed attached to the loser and
 * the cascade in `dbDeleteGroceryItem` deleted it: a merge dropped every brand
 * the loser had, with its ratings and nutrition panels.
 */
export function dbSetItemProduct(product: ItemProduct): void {
  db.runSync(
    `INSERT INTO grocery_item_products
       (id, item_id, brand, variant, product_key, rating, note, purchase_count, last_purchased_at,
        on_hand_until, expires_at, frozen_at, opened_at, nutrition, is_portion, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id)
     DO UPDATE SET item_id = excluded.item_id,
                   brand = excluded.brand,
                   variant = excluded.variant,
                   product_key = excluded.product_key,
                   rating = excluded.rating,
                   note = excluded.note,
                   purchase_count = excluded.purchase_count,
                   last_purchased_at = excluded.last_purchased_at,
                   on_hand_until = excluded.on_hand_until,
                   expires_at = excluded.expires_at,
                   frozen_at = excluded.frozen_at,
                   opened_at = excluded.opened_at,
                   nutrition = excluded.nutrition,
                   is_portion = excluded.is_portion`,
    [
      product.id,
      product.itemId,
      product.brand ?? null,
      product.variant ?? null,
      product.productKey,
      product.rating ?? null,
      product.note,
      product.purchaseCount,
      product.lastPurchasedAt ?? null,
      product.onHandUntil ?? null,
      product.expiresAt ?? null,
      product.frozenAt ?? null,
      product.openedAt ?? null,
      serializeFoodNutrition(product.nutrition),
      product.isPortion ? 1 : 0,
      product.createdAt,
    ]
  );
}

/**
 * Points a barcode at one box, taking it off whichever box held it before.
 *
 * Release then claim, in that order, because the partial UNIQUE index on
 * `gtin` means the two can't overlap even for a statement. That ordering is
 * also what makes this safe to call at any point during `mergeItems`, where a
 * folded product adopts the loser's barcode while the loser's row is still
 * there waiting for the cascade.
 *
 * **Two bare statements, no transaction of its own**: both call sites already
 * run inside `dbTransaction`. Wrap a future standalone caller; a run that
 * released without claiming loses a link, which is recoverable.
 *
 * Re-scanning a barcode onto a different box is an ordinary correction, not an
 * error: the latest thing a person confirmed is what the code means, the same
 * rule `dbSetStoreAlias` applies to a phrase.
 */
export function dbSetProductGtin(productId: string, gtin: string): void {
  db.runSync('UPDATE grocery_item_products SET gtin = NULL WHERE gtin = ? AND id != ?', [gtin, productId]);
  db.runSync('UPDATE grocery_item_products SET gtin = ? WHERE id = ?', [gtin, productId]);
}

/**
 * Deleting a product takes every pointer at it with it, in both directions:
 * the item that preferred it goes back to "no opinion", the store links that
 * recorded getting it here forget which one it was, and the per-store "they
 * haven't got this one" claims about it go too.
 *
 * Hand-written like every other cascade here, because FKs are off. The claims
 * live inside a JSON column, so that half is a read-modify-write rather than a
 * DELETE — bounded by how many stores hold a claim about this one product.
 */
export function dbDeleteItemProduct(id: string): void {
  db.runSync('UPDATE grocery_items SET preferred_product_id = NULL WHERE preferred_product_id = ?', [id]);
  db.runSync('UPDATE grocery_item_shops SET product_id = NULL WHERE product_id = ?', [id]);
  const links = db.getAllSync<{ item_id: string; shop_id: string; unavailable_product_ids: string | null }>(
    `SELECT item_id, shop_id, unavailable_product_ids FROM grocery_item_shops
      WHERE unavailable_product_ids LIKE ?`,
    [`%${id}%`]
  );
  for (const link of links) {
    const claims = parseUnavailableProductIds(link.unavailable_product_ids);
    if (claims[id] === undefined) continue;
    delete claims[id];
    db.runSync(
      'UPDATE grocery_item_shops SET unavailable_product_ids = ? WHERE item_id = ? AND shop_id = ?',
      [JSON.stringify(claims), link.item_id, link.shop_id]
    );
  }
  db.runSync('DELETE FROM grocery_item_products WHERE id = ?', [id]);
}

// ─── Store aliases ──────────────────────────────────────────────────────────

function rowToStoreAlias(row: Record<string, unknown>): StoreAlias {
  return {
    id: row.id as string,
    shopId: (row.shop_id as string) ?? '',
    rawKey: row.raw_key as string,
    itemId: row.item_id as string,
    hitCount: (row.hit_count as number) ?? 0,
    createdAt: row.created_at as string,
    lastUsedAt: row.last_used_at as string,
  };
}

export function dbGetAllStoreAliases(): StoreAlias[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM grocery_store_aliases')
    .map(rowToStoreAlias);
}

/**
 * Records a confirmation, creating the alias or bumping the one already there.
 *
 * Upserts on the unique pair rather than on the id, because the caller knows
 * the phrase and the store but not whether this app has seen them together
 * before — and minting a second id for the same pair is exactly what the index
 * exists to refuse. A repeat confirmation bumps the count and the stamp; a
 * confirmation naming a *different* item overwrites the pointer, since the
 * latest thing a person said a phrase means is what it means.
 */
export function dbSetStoreAlias(alias: StoreAlias): void {
  db.runSync(
    `INSERT INTO grocery_store_aliases
       (id, shop_id, raw_key, item_id, hit_count, created_at, last_used_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(shop_id, raw_key) DO UPDATE SET
       item_id = excluded.item_id,
       hit_count = grocery_store_aliases.hit_count + 1,
       last_used_at = excluded.last_used_at`,
    [
      alias.id,
      alias.shopId,
      alias.rawKey,
      alias.itemId,
      alias.hitCount,
      alias.createdAt,
      alias.lastUsedAt,
    ]
  );
}

/** How many barcodes this device has answers for, for the Settings row. */
export function dbCountGtinLookups(): number {
  return db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM gtin_lookups')?.n ?? 0;
}

/**
 * Forgets every cached barcode.
 *
 * The escape hatch for the one thing this cache can get permanently wrong. A
 * *miss* expires on its own after GTIN_MISS_TTL_DAYS, but a **hit is kept for
 * ever** on the reasoning that what a GTIN denotes never changes — which is
 * true of the barcode and not of this app's reading of it. A source that
 * returns an ugly or wrong name, or a parser that mis-reads a field, writes
 * that answer once and there is otherwise no way to ask again.
 *
 * Cheap to use and close to harmless: every row is reconstructible, and the
 * cost of clearing is one request per barcode the next time it is scanned.
 * That asymmetry is why this is a plain button rather than something guarded.
 */
export function dbClearGtinLookups(): void {
  db.runSync('DELETE FROM gtin_lookups');
}

export function dbDeleteStoreAlias(id: string): void {
  db.runSync('DELETE FROM grocery_store_aliases WHERE id = ?', [id]);
}

/**
 * Hands every phrase taught for one item over to another — `mergeItems`, whose
 * cascade would otherwise take the loser's aliases with it. What a receipt
 * prints for cilantro is still what it prints once cilantro and coriander are
 * one row.
 *
 * **No collision handling, and none is possible**: `(shop_id, raw_key)` is
 * unique across the whole table, not per item, so one phrase at one store
 * already means exactly one thing. The loser and the survivor cannot both hold
 * it, and a plain re-point can't violate the index.
 *
 * Not `dbSetStoreAlias`, which upserts on that pair and bumps `hit_count` — it
 * records a *confirmation*, and a merge is not one. Deliberately keyed on
 * `item_id` rather than taking rows, so it can't miss one the store's copy
 * hadn't loaded.
 */
export function dbRepointStoreAliases(fromId: string, intoId: string): void {
  db.runSync('UPDATE grocery_store_aliases SET item_id = ? WHERE item_id = ?', [intoId, fromId]);
}

/**
 * Points one alias row, by id, back at an item — `mergeItems`' undo, which
 * has to move back exactly the aliases the merge moved and nothing else
 * `intoId` has since picked up on its own. `dbRepointStoreAliases` moves
 * everything currently on an id, which is right for the merge itself but too
 * broad for reversing it; `dbSetStoreAlias` upserts on `(shop_id, raw_key)`
 * and bumps `hit_count`, which is right for a confirmation and wrong for
 * restoring one exactly.
 */
export function dbSetStoreAliasItemId(id: string, itemId: string): void {
  db.runSync('UPDATE grocery_store_aliases SET item_id = ? WHERE id = ?', [itemId, id]);
}

// ─── Barcode lookups ────────────────────────────────────────────────────────

function rowToGtinLookup(row: Record<string, unknown>): GtinLookup {
  return {
    gtin: row.gtin as string,
    found: row.found === 1,
    name: (row.name as string) ?? '',
    brand: (row.brand as string) ?? null,
    quantity: (row.quantity as string) ?? null,
    category: (row.category as string) ?? null,
    nutrition: parseFoodNutrition(row.nutrition as string | null),
    source: (row.source as string) ?? '',
    fetchedAt: row.fetched_at as string,
  };
}

/**
 * One cached barcode, or null if it has never been asked.
 *
 * Read one at a time rather than loaded into a store like every other grocery
 * table, and that's the deliberate difference: this is a cache nothing renders,
 * queried on the way to the network at the moment a code is scanned. Holding it
 * in memory would mean carrying every barcode ever seen for the lifetime of the
 * app to save a keyed lookup on a table with a primary key.
 */
export function dbGetGtinLookup(gtin: string): GtinLookup | null {
  const row = db.getFirstSync<Record<string, unknown>>(
    'SELECT * FROM gtin_lookups WHERE gtin = ?',
    [gtin]
  );
  return row ? rowToGtinLookup(row) : null;
}

/**
 * Upsert by GTIN — same contract as `dbSetItemProduct`: the caller passes the
 * row it wants to exist, not a patch. Re-asking a stale miss overwrites it in
 * place, so the table is bounded by distinct barcodes seen rather than by how
 * often they were asked about.
 */
export function dbSetGtinLookup(entry: GtinLookup): void {
  db.runSync(
    `INSERT INTO gtin_lookups (gtin, found, name, brand, quantity, category, nutrition, source, fetched_at)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(gtin) DO UPDATE SET
       found = excluded.found,
       name = excluded.name,
       brand = excluded.brand,
       quantity = excluded.quantity,
       category = excluded.category,
       nutrition = excluded.nutrition,
       source = excluded.source,
       fetched_at = excluded.fetched_at`,
    [
      entry.gtin,
      entry.found ? 1 : 0,
      entry.name,
      entry.brand,
      entry.quantity,
      entry.category,
      serializeFoodNutrition(entry.nutrition),
      entry.source,
      entry.fetchedAt,
    ]
  );
}

// ─── Substitutes ────────────────────────────────────────────────────────────

function rowToItemSubLink(row: Record<string, unknown>): ItemSubLink {
  return {
    itemId: row.item_id as string,
    subItemId: row.sub_item_id as string,
    note: (row.note as string) ?? null,
    createdAt: row.created_at as string,
    ratioFrom: (row.ratio_from as string) ?? null,
    ratioTo: (row.ratio_to as string) ?? null,
    standing: row.standing === 1,
    ...(row.either === 1 ? { either: true } : {}),
  };
}

export function dbGetAllItemSubLinks(): ItemSubLink[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM grocery_item_subs');
  return rows.map(rowToItemSubLink);
}

/**
 * Upsert, so writing a link and editing its note share one path — the caller
 * passes the row it wants to exist, the same contract dbSetItemShopLink has.
 *
 * `created_at` is deliberately part of that: re-linking a pair the user
 * unlinked is a new fact, not a restoration of the old one.
 */
export function dbSetItemSubLink(link: ItemSubLink): void {
  db.runSync(
    `INSERT INTO grocery_item_subs (item_id, sub_item_id, note, created_at, ratio_from, ratio_to, standing, either)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(item_id, sub_item_id)
     DO UPDATE SET note = excluded.note,
                   ratio_from = excluded.ratio_from,
                   ratio_to = excluded.ratio_to,
                   standing = excluded.standing,
                   either = excluded.either`,
    [
      link.itemId,
      link.subItemId,
      link.note ?? null,
      link.createdAt,
      link.ratioFrom ?? null,
      link.ratioTo ?? null,
      link.standing ? 1 : 0,
      link.either ? 1 : 0,
    ]
  );
}

export function dbDeleteItemSubLink(itemId: string, subItemId: string): void {
  db.runSync('DELETE FROM grocery_item_subs WHERE item_id = ? AND sub_item_id = ?', [
    itemId,
    subItemId,
  ]);
}

// ─── Cookbooks ──────────────────────────────────────────────────────────────

function rowToCookbook(row: Record<string, unknown>): Cookbook {
  return {
    id: row.id as string,
    title: row.title as string,
    titleKey: row.title_key as string,
    author: (row.author as string) ?? null,
    sortOrder: (row.sort_order as number) ?? 0,
    createdAt: row.created_at as string,
  };
}

export function dbGetAllCookbooks(): Cookbook[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM cookbooks ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToCookbook);
}

export function dbInsertCookbook(cookbook: Cookbook): void {
  db.runSync(
    'INSERT INTO cookbooks (id, title, title_key, author, sort_order, created_at) VALUES (?,?,?,?,?,?)',
    [cookbook.id, cookbook.title, cookbook.titleKey, cookbook.author ?? null, cookbook.sortOrder, cookbook.createdAt]
  );
}

export function dbUpdateCookbook(cookbook: Cookbook): void {
  db.runSync(
    'UPDATE cookbooks SET title=?, title_key=?, author=?, sort_order=? WHERE id=?',
    [cookbook.title, cookbook.titleKey, cookbook.author ?? null, cookbook.sortOrder, cookbook.id]
  );
}

/**
 * Unlinks the recipes rather than taking them with it — the opposite of
 * `dbDeleteGroceryShop`'s cascade, and for the opposite reason. A purchase
 * record naming a store that doesn't exist is unreadable, but a recipe naming
 * a book that doesn't exist is just a recipe: its mirrored source/author still
 * say where it came from, which is precisely what they're kept for. Same
 * unfile-don't-erase rule `deleteGroup` follows for a stack's history.
 */
export function dbDeleteCookbook(id: string): void {
  db.runSync('UPDATE recipes SET cookbook_id = NULL WHERE cookbook_id = ?', [id]);
  db.runSync('DELETE FROM cookbooks WHERE id = ?', [id]);
}

// ─── Recipes ────────────────────────────────────────────────────────────────

function rowToRecipe(row: Record<string, unknown>): Recipe {
  return {
    id: row.id as string,
    name: row.name as string,
    nameKey: row.name_key as string,
    notes: (row.notes as string) ?? '',
    sourceUrl: (row.source_url as string) ?? null,
    sourceName: (row.source_name as string) ?? null,
    author: (row.author as string) ?? null,
    source: (row.source as string) ?? null,
    sourceType: RECIPE_SOURCE_TYPES.includes(row.source_type as RecipeSourceType)
      ? (row.source_type as RecipeSourceType)
      : null,
    sourcePage: (row.source_page as string) ?? null,
    cookbookId: (row.cookbook_id as string) ?? null,
    servings: (row.servings as number) ?? null,
    servingsMax: (row.servings_max as number) ?? null,
    recipeYield: (row.recipe_yield as string) ?? null,
    cookedWeightG: (row.cooked_weight_g as number) ?? null,
    leftoverKeepDays: (row.leftover_keep_days as number) ?? null,
    ovenTemp: (row.oven_temp as number) ?? null,
    ovenTempUnit: row.oven_temp_unit === 'C' ? 'C' : 'F',
    ovenTempStepId: (row.oven_temp_step_id as string) ?? null,
    imagePath: (row.image_path as string) ?? null,
    // Unrecognised reads as null (untagged), not a guessed value — unlike
    // MealSlot's dinner fallback below, an unset meal type is itself a valid,
    // common answer, so there's no "safest" one to substitute.
    mealType: RECIPE_MEAL_TYPES.includes(row.meal_type as RecipeMealType)
      ? (row.meal_type as RecipeMealType)
      : null,
    tags: parseRecipeTags(row.tags),
    ingredients: parseRecipeIngredients(row.ingredients),
    emptySections: parseEmptySections(row.empty_sections),
    components: parseRecipeComponents(row.components),
    blanks: parseRecipeBlanks(row.blanks),
    prepTasks: parsePrepTasks(row.prep_tasks),
    steps: parseSteps(row.steps),
    emptyStepSections: parseEmptySections(row.empty_step_sections),
    sortOrder: (row.sort_order as number) ?? 0,
    createdAt: row.created_at as string,
    cookCount: (row.cook_count as number) ?? 0,
    lastCookedAt: (row.last_cooked_at as string) ?? null,
    vote: row.vote === 'loved' || row.vote === 'liked' || row.vote === 'never' ? (row.vote as RecipeVote) : null,
    upNext: row.up_next === 1,
    upNextOrder: (row.up_next_order as number) ?? 0,
    estimatedMinutes: (row.estimated_minutes as number) ?? null,
    timerStartedAt: (row.timer_started_at as string) ?? null,
    timerElapsedSeconds: (row.timer_elapsed_seconds as number) ?? 0,
    lastCookMinutes: (row.last_cook_minutes as number) ?? null,
    cookTimeCount: (row.cook_time_count as number) ?? 0,
    totalCookMinutes: (row.total_cook_minutes as number) ?? 0,
    prepMinutes: (row.prep_minutes as number) ?? null,
    prepTimerStartedAt: (row.prep_timer_started_at as string) ?? null,
    prepTimerElapsedSeconds: (row.prep_timer_elapsed_seconds as number) ?? 0,
    lastPrepMinutes: (row.last_prep_minutes as number) ?? null,
    prepTimeCount: (row.prep_time_count as number) ?? 0,
    totalPrepMinutes: (row.total_prep_minutes as number) ?? 0,
    backfillDismissedFields: JSON.parse((row.backfill_dismissed_fields as string) ?? '[]') as string[],
  };
}

export function dbGetAllRecipes(): Recipe[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM recipes ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToRecipe);
}

export function dbInsertRecipe(recipe: Recipe): void {
  db.runSync(
    `INSERT INTO recipes
      (id, name, name_key, notes, source_url, source_name, author, source, source_type, source_page, cookbook_id, servings, servings_max, recipe_yield, cooked_weight_g, leftover_keep_days, image_path, meal_type, tags, ingredients, empty_sections, components, prep_tasks, steps, empty_step_sections, sort_order, created_at, cook_count, last_cooked_at, vote, up_next, up_next_order,
       estimated_minutes, timer_started_at, timer_elapsed_seconds, last_cook_minutes, cook_time_count, total_cook_minutes,
       prep_minutes, prep_timer_started_at, prep_timer_elapsed_seconds, last_prep_minutes, prep_time_count, total_prep_minutes,
       backfill_dismissed_fields, blanks, oven_temp, oven_temp_unit, oven_temp_step_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      recipe.id, recipe.name, recipe.nameKey, recipe.notes, recipe.sourceUrl ?? null,
      recipe.sourceName ?? null, recipe.author ?? null, recipe.source ?? null,
      recipe.sourceType ?? null, recipe.sourcePage ?? null, recipe.cookbookId ?? null,
      recipe.servings ?? null, recipe.servingsMax ?? null, recipe.recipeYield ?? null,
      recipe.cookedWeightG ?? null, recipe.leftoverKeepDays ?? null,
      recipe.imagePath ?? null, recipe.mealType ?? null,
      JSON.stringify(recipe.tags),
      JSON.stringify(recipe.ingredients),
      JSON.stringify(recipe.emptySections),
      JSON.stringify(recipe.components), JSON.stringify(recipe.prepTasks), JSON.stringify(recipe.steps),
      JSON.stringify(recipe.emptyStepSections),
      recipe.sortOrder, recipe.createdAt,
      recipe.cookCount, recipe.lastCookedAt ?? null, recipe.vote ?? null,
      recipe.upNext ? 1 : 0, recipe.upNextOrder,
      recipe.estimatedMinutes ?? null, recipe.timerStartedAt ?? null, recipe.timerElapsedSeconds,
      recipe.lastCookMinutes ?? null, recipe.cookTimeCount, recipe.totalCookMinutes,
      recipe.prepMinutes ?? null, recipe.prepTimerStartedAt ?? null, recipe.prepTimerElapsedSeconds,
      recipe.lastPrepMinutes ?? null, recipe.prepTimeCount, recipe.totalPrepMinutes,
      JSON.stringify(recipe.backfillDismissedFields),
      JSON.stringify(recipe.blanks ?? []),
      recipe.ovenTemp ?? null, recipe.ovenTempUnit ?? 'F', recipe.ovenTempStepId ?? null,
    ]
  );
}

export function dbUpdateRecipe(recipe: Recipe): void {
  db.runSync(
    `UPDATE recipes SET
       name=?, name_key=?, notes=?, source_url=?, source_name=?, author=?, source=?, source_type=?, source_page=?, cookbook_id=?, servings=?, servings_max=?, recipe_yield=?, cooked_weight_g=?, leftover_keep_days=?, image_path=?, meal_type=?, tags=?, ingredients=?, empty_sections=?, components=?, prep_tasks=?, steps=?, empty_step_sections=?,
       sort_order=?, cook_count=?, last_cooked_at=?, vote=?, up_next=?, up_next_order=?,
       estimated_minutes=?, timer_started_at=?, timer_elapsed_seconds=?, last_cook_minutes=?, cook_time_count=?, total_cook_minutes=?,
       prep_minutes=?, prep_timer_started_at=?, prep_timer_elapsed_seconds=?, last_prep_minutes=?, prep_time_count=?, total_prep_minutes=?,
       backfill_dismissed_fields=?, blanks=?, oven_temp=?, oven_temp_unit=?, oven_temp_step_id=?
     WHERE id=?`,
    [
      recipe.name, recipe.nameKey, recipe.notes, recipe.sourceUrl ?? null,
      recipe.sourceName ?? null, recipe.author ?? null, recipe.source ?? null,
      recipe.sourceType ?? null, recipe.sourcePage ?? null, recipe.cookbookId ?? null,
      recipe.servings ?? null, recipe.servingsMax ?? null, recipe.recipeYield ?? null,
      recipe.cookedWeightG ?? null, recipe.leftoverKeepDays ?? null,
      recipe.imagePath ?? null, recipe.mealType ?? null,
      JSON.stringify(recipe.tags),
      JSON.stringify(recipe.ingredients),
      JSON.stringify(recipe.emptySections),
      JSON.stringify(recipe.components), JSON.stringify(recipe.prepTasks), JSON.stringify(recipe.steps),
      JSON.stringify(recipe.emptyStepSections),
      recipe.sortOrder,
      recipe.cookCount, recipe.lastCookedAt ?? null, recipe.vote ?? null,
      recipe.upNext ? 1 : 0, recipe.upNextOrder,
      recipe.estimatedMinutes ?? null, recipe.timerStartedAt ?? null, recipe.timerElapsedSeconds,
      recipe.lastCookMinutes ?? null, recipe.cookTimeCount, recipe.totalCookMinutes,
      recipe.prepMinutes ?? null, recipe.prepTimerStartedAt ?? null, recipe.prepTimerElapsedSeconds,
      recipe.lastPrepMinutes ?? null, recipe.prepTimeCount, recipe.totalPrepMinutes,
      JSON.stringify(recipe.backfillDismissedFields),
      JSON.stringify(recipe.blanks ?? []),
      recipe.ovenTemp ?? null, recipe.ovenTempUnit ?? 'F', recipe.ovenTempStepId ?? null,
      recipe.id,
    ]
  );
}

export function dbDeleteRecipe(id: string): void {
  db.runSync('DELETE FROM recipes WHERE id = ?', [id]);
}

/**
 * Repoints a single recipe's saved image at a new file, or clears it.
 *
 * Narrower than `dbUpdateRecipe` on purpose: this exists for restoring a
 * backup (see DataResetSettings.tsx), where the row's other columns already
 * landed verbatim via `dbReplaceAllData` and only `image_path` needs
 * rewriting — to wherever the image bytes the backup carried actually got
 * written on *this* device, which is never the origin device's own path.
 */
export function dbSetRecipeImagePath(id: string, imagePath: string | null): void {
  db.runSync('UPDATE recipes SET image_path = ? WHERE id = ?', [imagePath, id]);
}

/**
 * Every recipe's saved photo path, by recipe id: for the ids given, or every
 * recipe that has one when `ids` is omitted. What sync reads to know which
 * photos this device holds and which ones a peer's edit or delete just
 * stopped pointing at (`recipeImageSync.ts`, #2704).
 */
export function dbRecipeImagePaths(ids?: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const add = (rows: { id: string; image_path: string }[]) => rows.forEach(r => out.set(r.id, r.image_path));
  if (ids === undefined) {
    add(db.getAllSync<{ id: string; image_path: string }>(
      "SELECT id, image_path FROM recipes WHERE image_path IS NOT NULL AND image_path <> ''"
    ));
    return out;
  }
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    if (chunk.length === 0) continue;
    add(db.getAllSync<{ id: string; image_path: string }>(
      `SELECT id, image_path FROM recipes WHERE image_path IS NOT NULL AND image_path <> '' AND id IN (${chunk.map(() => '?').join(', ')})`,
      chunk
    ));
  }
  return out;
}

/**
 * Every attachment file name any task holds (Task.attachments), each once: the
 * names this device offers to sync and keeps on disk. Read straight off the
 * column so a pass over thousands of tasks needs no row mapping.
 */
export function dbTaskAttachmentNames(): string[] {
  const names = new Set<string>();
  const rows = db.getAllSync<{ attachments: string }>(
    "SELECT attachments FROM tasks WHERE attachments IS NOT NULL AND attachments <> ''"
  );
  for (const row of rows) {
    for (const a of parseTaskAttachments(row.attachments)) names.add(a.name);
  }
  return [...names];
}

// ─── Meal plan ──────────────────────────────────────────────────────────────

/**
 * `itemPicks` only when there is one, so a row that never answered an "either
 * one" pair reads exactly as it did before the column existed.
 */
function itemPicksField(raw: unknown): { itemPicks?: ReturnType<typeof parseItemPicks> } {
  const picks = parseItemPicks(raw);
  return picks.length > 0 ? { itemPicks: picks } : {};
}

function rowToMealPlanEntry(row: Record<string, unknown>): MealPlanEntry {
  return {
    id: row.id as string,
    date: row.date as string,
    // Anything unrecognised reads as dinner rather than being dropped: the
    // column is a bare string, a restored backup can carry anything, and an
    // entry that renders in the wrong slot is recoverable while one that
    // vanishes from the week is not.
    slot: (MEAL_SLOTS as readonly string[]).includes(row.slot as string)
      ? (row.slot as MealSlot)
      : 'dinner',
    recipeId: (row.recipe_id as string) ?? null,
    title: (row.title as string) ?? '',
    sortOrder: (row.sort_order as number) ?? 0,
    createdAt: row.created_at as string,
    cookedAt: (row.cooked_at as string) ?? null,
    leftoverId: (row.leftover_id as string) ?? null,
    recipeChoices: parseRecipeChoices(row.recipe_choices),
    recipeOverrides: parseRecipeOverrides(row.recipe_overrides),
    ...itemPicksField(row.item_picks),
    // Clamped rather than trusted: the column defaults to 1, but a restored
    // backup or a hand-edited row carrying 0 would otherwise render a meal with
    // no quantities at all.
    recipeScale: normalizeScale(row.recipe_scale as number | null),
    // Three-state, so the null has to survive the read rather than collapsing
    // to false the way every other boolean column here does — see
    // MealPlanEntry.cookTask.
    cookTask: row.cook_task === null || row.cook_task === undefined
      ? null
      : Boolean(row.cook_task),
    // Same three-state read, same reason — see MealPlanEntry.shopTask.
    shopTask: row.shop_task === null || row.shop_task === undefined
      ? null
      : Boolean(row.shop_task),
    // And again — see MealPlanEntry.logMeal.
    logMeal: row.log_meal === null || row.log_meal === undefined
      ? null
      : Boolean(row.log_meal),
    // And a fourth time — see MealPlanEntry.thawTask.
    thawTask: row.thaw_task === null || row.thaw_task === undefined
      ? null
      : Boolean(row.thaw_task),
    calendarEventId: (row.calendar_event_id as string | null) ?? null,
    calendarEventExternalId: (row.calendar_event_external_id as string | null) ?? null,
  };
}

/**
 * One entry by id, straight from SQLite.
 *
 * The by-id read the range-scoped store otherwise has no way to do. Completing
 * a "Make X" task has to stamp its meal cooked whatever week the meal plan
 * screen happens to be showing — including never having been opened this
 * launch, which is the common case for a task ticked off on Today — and
 * `entries` holds only the loaded window. See cookTaskFor in useMealPlanStore.
 */
/**
 * One note, mapped off its row.
 *
 * An unrecognised `kind` reads as `note` rather than being dropped, the same
 * call `rowToMealPlanEntry` makes about an unrecognised slot: a note that
 * renders under the wrong heading is recoverable, one that vanishes is not.
 * That includes `food`, a kind that was removed along with meal plan guests:
 * those rows are plain notes now, and an edit writes them back as `note`.
 */
function rowToPersonNote(row: Record<string, unknown>): PersonNote {
  return {
    id: row.id as string,
    personId: row.person_id as string,
    kind: (PERSON_NOTE_KINDS as readonly string[]).includes(row.kind as string)
      ? (row.kind as PersonNoteKind)
      : 'note',
    text: (row.text as string) ?? '',
    createdAt: row.created_at as string,
    relevantOn: (row.relevant_on as string | null) ?? null,
    archivedAt: (row.archived_at as string | null) ?? null,
    sortOrder: (row.sort_order as number) ?? 0,
  };
}

/**
 * Every note, in the order the screens want them.
 *
 * Read wholesale rather than per person: these are short strings and there are
 * as many of them as somebody has bothered to write, which is a different order
 * of magnitude from tasks or grocery rows. Scoping the read would cost a query
 * per person on a screen that already holds them all.
 */
export function dbGetAllPersonNotes(): PersonNote[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM person_notes ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToPersonNote);
}

export function dbInsertPersonNote(note: PersonNote): void {
  db.runSync(
    `INSERT INTO person_notes (id, person_id, kind, text, created_at, relevant_on, archived_at, sort_order)
     VALUES (?,?,?,?,?,?,?,?)`,
    [
      note.id, note.personId, note.kind, note.text, note.createdAt,
      note.relevantOn ?? null, note.archivedAt ?? null, note.sortOrder,
    ]
  );
}

export function dbUpdatePersonNote(note: PersonNote): void {
  db.runSync(
    `UPDATE person_notes SET person_id=?, kind=?, text=?, relevant_on=?, archived_at=?, sort_order=? WHERE id=?`,
    [
      note.personId, note.kind, note.text,
      note.relevantOn ?? null, note.archivedAt ?? null, note.sortOrder, note.id,
    ]
  );
}

export function dbDeletePersonNote(id: string): void {
  db.runSync('DELETE FROM person_notes WHERE id = ?', [id]);
}

/**
 * Every note belonging to one person, for the delete that follows theirs.
 *
 * **Deleting a person does delete their notes**, which is the one place the
 * people layer does not shrug at a dangling pointer. A note is *about* that
 * person and has no meaning without them — unlike a task naming them, which is
 * still a thing you did — so leaving the rows would be keeping a private file
 * on somebody the user asked to be rid of.
 */
export function dbDeletePersonNotesFor(personId: string): void {
  db.runSync('DELETE FROM person_notes WHERE person_id = ?', [personId]);
}

/**
 * One mood entry, mapped off its row.
 *
 * A `mood` outside 1..5 reads as null rather than being clamped or kept: the
 * scale is fixed (see `MoodLevel`), so an out-of-range number is corrupt data
 * rather than an opinion, and putting it into an average is worse than the
 * entry having no mood on it. Its symptoms and note survive either way, which
 * is the same "a row that renders wrong is recoverable, one that vanishes is
 * not" call `rowToPersonNote` makes one field over.
 */
function rowToMoodLog(row: Record<string, unknown>): MoodLog {
  const rawMood = row.mood;
  const mood = typeof rawMood === 'number' && rawMood >= 1 && rawMood <= 5
    ? (Math.round(rawMood) as MoodLevel)
    : null;
  let symptoms: LoggedSymptom[] = [];
  try {
    const parsed = JSON.parse((row.symptoms as string) ?? '[]');
    if (Array.isArray(parsed)) symptoms = parsed as LoggedSymptom[];
  } catch {
    // Same shrug the other JSON columns take: a malformed blob costs the
    // symptoms on one entry, not the entry.
  }
  let contextTags: string[] = [];
  try {
    const parsed = JSON.parse((row.context_tags as string) ?? '[]');
    if (Array.isArray(parsed)) contextTags = parsed as string[];
  } catch {
    // Same shrug as symptoms above.
  }
  return {
    id: row.id as string,
    loggedAt: row.logged_at as string,
    dayKey: row.day_key as string,
    mood,
    symptoms,
    contextTags,
    change: row.mood_change === 'worse' || row.mood_change === 'same' || row.mood_change === 'better' ? row.mood_change : null,
    note: (row.note as string) || null,
  };
}

/**
 * Every mood entry, most recent first.
 *
 * Read wholesale, the same call `dbGetAllPersonNotes` and
 * `dbGetFocusSessionLog` make. These are a handful of small rows a day at the
 * very most, and the insights screen wants several different cuts of the whole
 * history at once — scoping the read to a window would mean a query per
 * section on a screen that already holds the lot, and every correlation on it
 * is defined over "all the days we have".
 */
export function dbGetAllMoodLogs(): MoodLog[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM mood_logs ORDER BY logged_at DESC'
  );
  return rows.map(rowToMoodLog);
}

export function dbInsertMoodLog(log: MoodLog): void {
  db.runSync(
    `INSERT INTO mood_logs (id, logged_at, day_key, mood, symptoms, context_tags, mood_change, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      log.id, log.loggedAt, log.dayKey, log.mood,
      JSON.stringify(log.symptoms), JSON.stringify(log.contextTags), log.change, log.note,
    ]
  );
}

export function dbUpdateMoodLog(log: MoodLog): void {
  db.runSync(
    `UPDATE mood_logs SET logged_at=?, day_key=?, mood=?, symptoms=?, context_tags=?, mood_change=?, note=? WHERE id=?`,
    [
      log.loggedAt, log.dayKey, log.mood,
      JSON.stringify(log.symptoms), JSON.stringify(log.contextTags), log.change, log.note, log.id,
    ]
  );
}

export function dbDeleteMoodLog(id: string): void {
  db.runSync('DELETE FROM mood_logs WHERE id = ?', [id]);
}

function rowToJournalEntry(row: Record<string, unknown>): JournalEntry {
  return {
    id: row.id as string,
    kind: row.kind === 'dream' ? 'dream' : row.kind === 'note' ? 'note' : 'journal',
    loggedAt: row.logged_at as string,
    dayKey: row.day_key as string,
    text: row.text as string,
    openOn: typeof row.open_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.open_on) ? row.open_on : null,
    tags: parseStringList(row.tags),
    personIds: parseStringList(row.person_ids),
    photos: parseStringList(row.photos),
  };
}

/**
 * Every journal and dream entry, most recent first. Read wholesale for the
 * reason `dbGetAllMoodLogs` is: a few short rows a day at most.
 */
export function dbGetAllJournalEntries(): JournalEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM journal_entries ORDER BY logged_at DESC'
  );
  return rows.map(rowToJournalEntry);
}

export function dbInsertJournalEntry(entry: JournalEntry): void {
  db.runSync(
    'INSERT INTO journal_entries (id, kind, logged_at, day_key, text, open_on, tags, person_ids, photos) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      entry.id, entry.kind, entry.loggedAt, entry.dayKey, entry.text, entry.openOn ?? null,
      entry.tags?.length ? JSON.stringify(entry.tags) : null,
      entry.personIds?.length ? JSON.stringify(entry.personIds) : null,
      entry.photos?.length ? JSON.stringify(entry.photos) : null,
    ]
  );
}

/**
 * The words, the tags, the people and the day it opens change: an entry's day
 * is fixed once written, as a mood entry's is. `openOn` only ever clears here
 * (opened early).
 */
export function dbUpdateJournalEntry(entry: JournalEntry): void {
  db.runSync('UPDATE journal_entries SET text=?, open_on=?, tags=?, person_ids=?, photos=? WHERE id=?', [
    entry.text,
    entry.openOn ?? null,
    entry.tags?.length ? JSON.stringify(entry.tags) : null,
    entry.personIds?.length ? JSON.stringify(entry.personIds) : null,
    entry.photos?.length ? JSON.stringify(entry.photos) : null,
    entry.id,
  ]);
}

export function dbDeleteJournalEntry(id: string): void {
  db.runSync('DELETE FROM journal_entries WHERE id = ?', [id]);
}

/**
 * Moves the dreams written on mood entries into `journal_entries`, once.
 *
 * Each dream's new id is derived from its mood entry's (`dream-<id>`), so two
 * devices that each run this before they next sync write the same row rather
 * than one each. A mood entry that held nothing but a dream would be left
 * recording nothing, so it is deleted; the rest keep their mood, symptoms and
 * note. The old `dream` column is left in place and unread: clearing it would
 * restamp every one of those rows as edited now, which is the stale-copy
 * hazard `fillCalendarExternalIds` describes.
 */
function migrateMoodDreams(): void {
  if (dbGetSetting('journal_dream_migration_done') === '1') return;
  try {
    db.runSync(
      `INSERT OR IGNORE INTO journal_entries (id, kind, logged_at, day_key, text)
       SELECT 'dream-' || id, 'dream', logged_at, day_key, TRIM(dream)
       FROM mood_logs WHERE dream IS NOT NULL AND TRIM(dream) <> ''`
    );
    db.runSync(
      `DELETE FROM mood_logs
       WHERE dream IS NOT NULL AND TRIM(dream) <> ''
         AND mood IS NULL
         AND (symptoms IS NULL OR symptoms = '[]')
         AND (context_tags IS NULL OR context_tags = '[]')
         AND (note IS NULL OR TRIM(note) = '')`
    );
  } catch (_) { /* no dream column on this install: nothing to move */ }
  dbSetSetting('journal_dream_migration_done', '1');
}

/** One milestone, mapped off its row. Every column is NOT NULL, so nothing here can drift. */
function rowToMilestone(row: Record<string, unknown>): Milestone {
  return {
    id: row.id as string,
    label: row.label as string,
    date: row.date as string,
    createdAt: row.created_at as string,
  };
}

/**
 * Every milestone, oldest first — the order the Mood screen wants them in,
 * since they read as a timeline rather than a most-recent-first log.
 */
export function dbGetAllMilestones(): Milestone[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM milestones ORDER BY date ASC'
  );
  return rows.map(rowToMilestone);
}

export function dbInsertMilestone(milestone: Milestone): void {
  db.runSync(
    `INSERT INTO milestones (id, label, date, created_at) VALUES (?, ?, ?, ?)`,
    [milestone.id, milestone.label, milestone.date, milestone.createdAt]
  );
}

export function dbUpdateMilestone(milestone: Milestone): void {
  db.runSync(
    `UPDATE milestones SET label=?, date=? WHERE id=?`,
    [milestone.label, milestone.date, milestone.id]
  );
}

export function dbDeleteMilestone(id: string): void {
  db.runSync('DELETE FROM milestones WHERE id = ?', [id]);
}

/** One experiment, mapped off its row. A malformed symptoms column reads as none rather than throwing. */
function rowToExperiment(row: Record<string, unknown>): Experiment {
  let symptoms: string[] = [];
  try {
    const parsed = JSON.parse((row.symptoms as string) ?? '[]');
    if (Array.isArray(parsed)) symptoms = parsed.filter((s): s is string => typeof s === 'string');
  } catch { /* keep none */ }
  return {
    id: row.id as string,
    label: row.label as string,
    // A planned experiment has no days yet and an open-ended one no last day;
    // the columns are NOT NULL, so both are stored as '' (see `dayColumn`).
    startDate: (row.start_date as string) || null,
    endDate: (row.end_date as string) || null,
    days: typeof row.days === 'number' ? row.days : null,
    startedAt: (row.started_at as string | null) ?? null,
    symptoms,
    note: (row.note as string | null) ?? null,
    ...experimentPhotoFields(row),
    createdAt: row.created_at as string,
  };
}

/** The photo columns, each left out when empty so an experiment that tracks none reads as it always did. */
function experimentPhotoFields(row: Record<string, unknown>): Pick<Experiment, 'photoAngles' | 'photos'> {
  let angles: string[] = [];
  try {
    const parsed = JSON.parse((row.photo_angles as string) ?? '[]');
    if (Array.isArray(parsed)) angles = parsed.filter((a): a is string => typeof a === 'string');
  } catch { /* keep none */ }
  const photos = parseExperimentPhotos(row.photos);
  return {
    ...(angles.length > 0 ? { photoAngles: angles } : {}),
    ...(photos.length > 0 ? { photos } : {}),
  };
}

/** Every experiment, by start date, oldest first. */
export function dbGetAllExperiments(): Experiment[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM experiments ORDER BY start_date ASC'
  );
  return rows.map(rowToExperiment);
}

/** A planned or open-ended experiment's missing day, stored as '' because the columns are NOT NULL (SQLite can't relax that with an ALTER). */
const dayColumn = (iso: string | null): string => iso ?? '';

export function dbInsertExperiment(experiment: Experiment): void {
  db.runSync(
    `INSERT INTO experiments (id, label, start_date, end_date, days, started_at, symptoms, note, photo_angles, photos, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      experiment.id, experiment.label, dayColumn(experiment.startDate), dayColumn(experiment.endDate), experiment.days,
      experiment.startedAt, JSON.stringify(experiment.symptoms), experiment.note,
      experiment.photoAngles?.length ? JSON.stringify(experiment.photoAngles) : null,
      serializeExperimentPhotos(experiment.photos), experiment.createdAt,
    ]
  );
}

export function dbUpdateExperiment(experiment: Experiment): void {
  db.runSync(
    `UPDATE experiments SET label=?, start_date=?, end_date=?, days=?, started_at=?, symptoms=?, note=?, photo_angles=?, photos=? WHERE id=?`,
    [
      experiment.label, dayColumn(experiment.startDate), dayColumn(experiment.endDate), experiment.days,
      experiment.startedAt, JSON.stringify(experiment.symptoms), experiment.note,
      experiment.photoAngles?.length ? JSON.stringify(experiment.photoAngles) : null,
      serializeExperimentPhotos(experiment.photos), experiment.id,
    ]
  );
}

export function dbDeleteExperiment(id: string): void {
  db.runSync('DELETE FROM experiments WHERE id = ?', [id]);
}

function rowToCookware(row: Record<string, unknown>): Cookware {
  return {
    id: row.id as string,
    name: row.name as string,
    kind: isCookwareType(row.kind) ? row.kind : null,
    weightG: row.weight_g as number,
    sortOrder: row.sort_order as number,
    createdAt: row.created_at as string,
  };
}

export function dbGetAllCookware(): Cookware[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM cookware ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToCookware);
}

export function dbInsertCookware(item: Cookware): void {
  db.runSync(
    'INSERT INTO cookware (id, name, kind, weight_g, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [item.id, item.name, item.kind, item.weightG, item.sortOrder, item.createdAt]
  );
}

export function dbUpdateCookware(item: Cookware): void {
  db.runSync('UPDATE cookware SET name=?, kind=?, weight_g=?, sort_order=? WHERE id=?', [
    item.name, item.kind, item.weightG, item.sortOrder, item.id,
  ]);
}

export function dbDeleteCookware(id: string): void {
  db.runSync('DELETE FROM cookware WHERE id = ?', [id]);
}

function rowToCopyFlag(row: Record<string, unknown>): CopyFlag {
  return {
    id: row.id as string,
    text: row.text as string,
    screen: row.screen as string,
    note: row.note as string,
    status: row.status === 'resolved' ? 'resolved' : 'open',
    resolution: row.resolution as string,
    createdAt: row.created_at as string,
  };
}

/** Every copy flag, newest first. */
export function dbGetAllCopyFlags(): CopyFlag[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM copy_flags ORDER BY created_at DESC'
  );
  return rows.map(rowToCopyFlag);
}

export function dbInsertCopyFlag(flag: CopyFlag): void {
  db.runSync(
    `INSERT INTO copy_flags (id, text, screen, note, status, resolution, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [flag.id, flag.text, flag.screen, flag.note, flag.status, flag.resolution, flag.createdAt]
  );
}

export function dbUpdateCopyFlag(flag: CopyFlag): void {
  db.runSync(
    `UPDATE copy_flags SET note=?, status=?, resolution=? WHERE id=?`,
    [flag.note, flag.status, flag.resolution, flag.id]
  );
}

export function dbDeleteCopyFlag(id: string): void {
  db.runSync('DELETE FROM copy_flags WHERE id = ?', [id]);
}

// ─── Fasts ───────────────────────────────────────────────────────────────────

function rowToFast(row: Record<string, unknown>): Fast {
  return {
    id: row.id as string,
    startedAt: row.started_at as string,
    endedAt: (row.ended_at as string | null) ?? null,
    goalHours: row.goal_hours as number,
    createdAt: row.created_at as string,
  };
}

export function dbGetAllFasts(): Fast[] {
  return db.getAllSync<Record<string, unknown>>('SELECT * FROM fasts ORDER BY started_at ASC').map(rowToFast);
}

export function dbInsertFast(fast: Fast): void {
  db.runSync(
    'INSERT INTO fasts (id, started_at, ended_at, goal_hours, created_at) VALUES (?, ?, ?, ?, ?)',
    [fast.id, fast.startedAt, fast.endedAt, fast.goalHours, fast.createdAt]
  );
}

export function dbUpdateFast(fast: Fast): void {
  db.runSync(
    'UPDATE fasts SET started_at = ?, ended_at = ?, goal_hours = ? WHERE id = ?',
    [fast.startedAt, fast.endedAt, fast.goalHours, fast.id]
  );
}

export function dbDeleteFast(id: string): void {
  db.runSync('DELETE FROM fasts WHERE id = ?', [id]);
}

// ─── Workouts ────────────────────────────────────────────────────────────────
// See docs/arch/workouts.md. Every reader goes through utils/workoutData.ts, so
// a value this build doesn't understand reads as the nearest one it does.

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

/** `{ parts }` for a row that holds a complex's parts, else nothing, so other rows read exactly as before. */
function partsOf(raw: unknown): { parts: ComplexPart[] } | Record<string, never> {
  const parts = readParts(raw);
  return parts ? { parts } : {};
}

function rowToExercise(row: Record<string, unknown>): Exercise {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: readExerciseKind(row.kind),
    primaryMuscles: readMuscles(row.primary_muscles),
    secondaryMuscles: readMuscles(row.secondary_muscles),
    equipment: readEquipment(row.equipment),
    barKg: numOrNull(row.bar_kg),
    dumbbells: Number(row.dumbbells) === 1 ? 1 : Number(row.dumbbells) === 2 ? 2 : null,
    loadEntry: row.load_entry === 'each' || row.load_entry === 'pair' ? row.load_entry : null,
    bodyweightFraction: readBodyweightFraction(row.bodyweight_fraction),
    notes: String(row.notes ?? ''),
    otherNames: readOtherNames(row.other_names),
    ...partsOf(row.parts),
    archived: Number(row.archived) === 1,
    isCustom: Number(row.is_custom) === 1,
    createdAt: String(row.created_at),
  };
}

export function dbGetAllExercises(): Exercise[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM exercises ORDER BY created_at ASC')
    .map(rowToExercise);
}

/**
 * Writes a custom exercise or an override of a built-in one, new or edited.
 * `name_key` is filled for a custom row only: an override shares its id with
 * the built-in, so two devices renaming one built-in are one row already and
 * need no natural key to meet on.
 *
 * An upsert on the id rather than INSERT OR REPLACE: REPLACE would resolve a
 * clash on the unique name by silently deleting the *other* exercise, the
 * failure naturalKeyFold.ts exists to prevent. A clash throws instead, and the
 * store refuses a taken name before it gets here.
 */
export function dbSaveExercise(e: Exercise): void {
  db.runSync(
    `INSERT INTO exercises
      (id, name, name_key, kind, primary_muscles, secondary_muscles, equipment, bar_kg, dumbbells, load_entry, notes, archived, is_custom, created_at, other_names, bodyweight_fraction, parts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name, name_key = excluded.name_key, kind = excluded.kind,
        primary_muscles = excluded.primary_muscles, secondary_muscles = excluded.secondary_muscles,
        equipment = excluded.equipment, bar_kg = excluded.bar_kg,
        dumbbells = excluded.dumbbells, load_entry = excluded.load_entry, notes = excluded.notes,
        archived = excluded.archived, is_custom = excluded.is_custom, other_names = excluded.other_names,
        bodyweight_fraction = excluded.bodyweight_fraction, parts = excluded.parts`,
    [
      e.id, e.name, e.isCustom ? exerciseNameKey(e.name) : null, e.kind,
      JSON.stringify(e.primaryMuscles), JSON.stringify(e.secondaryMuscles), e.equipment, e.barKg, e.dumbbells, e.loadEntry,
      e.notes, e.archived ? 1 : 0, e.isCustom ? 1 : 0, e.createdAt, JSON.stringify(e.otherNames ?? []),
      e.bodyweightFraction ?? null, e.parts ? JSON.stringify(e.parts) : null,
    ]
  );
}

export function dbDeleteExercise(id: string): void {
  db.runSync('DELETE FROM exercises WHERE id = ?', [id]);
}

function rowToWorkoutRoutine(row: Record<string, unknown>): WorkoutRoutine {
  return {
    id: String(row.id),
    name: String(row.name),
    notes: String(row.notes ?? ''),
    programId: strOrNull(row.program_id),
    sortOrder: Number(row.sort_order ?? 0),
    items: readRoutineItems(row.items),
    createdAt: String(row.created_at),
    groupName: strOrNull(row.group_name),
    archived: row.archived === 1,
    currentVersionId: strOrNull(row.current_version_id),
  };
}

export function dbGetAllWorkoutRoutines(): WorkoutRoutine[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM workout_routines ORDER BY sort_order ASC, created_at ASC')
    .map(rowToWorkoutRoutine);
}

export function dbSaveWorkoutRoutine(r: WorkoutRoutine): void {
  db.runSync(
    `INSERT OR REPLACE INTO workout_routines
      (id, name, notes, program_id, sort_order, items, created_at, group_name, archived, current_version_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      r.id, r.name, r.notes, r.programId, r.sortOrder, JSON.stringify(r.items), r.createdAt, r.groupName, r.archived ? 1 : 0,
      r.currentVersionId ?? null,
    ]
  );
}

export function dbDeleteWorkoutRoutine(id: string): void {
  db.runSync('DELETE FROM workout_routines WHERE id = ?', [id]);
}

function rowToRoutineVersion(row: Record<string, unknown>): WorkoutRoutineVersion {
  return {
    id: String(row.id),
    routineId: String(row.routine_id),
    createdAt: String(row.created_at),
    name: String(row.name),
    notes: String(row.notes ?? ''),
    items: readRoutineItems(row.items),
    source: readRoutineVersionSource(row.source),
    label: strOrNull(row.label),
  };
}

/** Every routine version, oldest first. */
export function dbGetAllRoutineVersions(): WorkoutRoutineVersion[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM workout_routine_versions ORDER BY created_at ASC, id ASC')
    .map(rowToRoutineVersion);
}

export function dbSaveRoutineVersion(v: WorkoutRoutineVersion): void {
  db.runSync(
    `INSERT OR REPLACE INTO workout_routine_versions (id, routine_id, created_at, name, notes, items, source, label)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [v.id, v.routineId, v.createdAt, v.name, v.notes, JSON.stringify(v.items), v.source, v.label]
  );
}

export function dbDeleteRoutineVersion(id: string): void {
  db.runSync('DELETE FROM workout_routine_versions WHERE id = ?', [id]);
}

function rowToProgramVersion(row: Record<string, unknown>): WorkoutProgramVersion {
  return {
    id: String(row.id),
    programId: String(row.program_id),
    createdAt: String(row.created_at),
    name: String(row.name),
    weeks: numOrNull(row.weeks),
    rotation: readIdList(row.rotation),
    scheme: readProgramScheme(row.scheme),
    routineVersionIds: readIdMap(row.routine_versions),
    label: strOrNull(row.label),
  };
}

/** Every program version, oldest first. */
export function dbGetAllProgramVersions(): WorkoutProgramVersion[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM workout_program_versions ORDER BY created_at ASC, id ASC')
    .map(rowToProgramVersion);
}

export function dbSaveProgramVersion(v: WorkoutProgramVersion): void {
  db.runSync(
    `INSERT OR REPLACE INTO workout_program_versions
      (id, program_id, created_at, name, weeks, rotation, scheme, routine_versions, label)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      v.id, v.programId, v.createdAt, v.name, v.weeks, JSON.stringify(v.rotation), v.scheme ?? NO_SCHEME,
      JSON.stringify(v.routineVersionIds), v.label,
    ]
  );
}

export function dbDeleteProgramVersion(id: string): void {
  db.runSync('DELETE FROM workout_program_versions WHERE id = ?', [id]);
}

function rowToGym(row: Record<string, unknown>): Gym {
  const lat = numOrNull(row.latitude);
  const lon = numOrNull(row.longitude);
  const pinned = lat !== null && lon !== null;
  return {
    id: String(row.id),
    name: String(row.name),
    equipment: readEquipmentList(row.equipment),
    dumbbells: cleanRack({ minKg: numOrNull(row.dumbbell_min_kg), maxKg: numOrNull(row.dumbbell_max_kg), stepKg: numOrNull(row.dumbbell_step_kg) }),
    placeText: String(row.place_text ?? ''),
    latitude: pinned ? lat : null,
    longitude: pinned ? lon : null,
    radiusM: Number(row.radius_m ?? 150),
    sortOrder: Number(row.sort_order ?? 0),
    archived: Number(row.archived) === 1,
    createdAt: String(row.created_at),
  };
}

export function dbGetAllGyms(): Gym[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM gyms ORDER BY sort_order ASC, created_at ASC')
    .map(rowToGym);
}

export function dbSaveGym(g: Gym): void {
  db.runSync(
    `INSERT OR REPLACE INTO gyms
      (id, name, equipment, place_text, latitude, longitude, radius_m, sort_order, archived, created_at,
       dumbbell_min_kg, dumbbell_max_kg, dumbbell_step_kg)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [g.id, g.name, JSON.stringify(g.equipment), g.placeText, g.latitude, g.longitude, g.radiusM, g.sortOrder, g.archived ? 1 : 0, g.createdAt,
      g.dumbbells?.minKg ?? null, g.dumbbells?.maxKg ?? null, g.dumbbells?.stepKg ?? null]
  );
}

/** Deletes a gym and what was noted for it. Sessions keep the id, which then reads as no gym. */
export function dbDeleteGym(id: string): void {
  withTransaction(() => {
    db.runSync('DELETE FROM gym_exercises WHERE gym_id = ?', [id]);
    db.runSync('DELETE FROM gyms WHERE id = ?', [id]);
  });
}

function rowToGymExercise(row: Record<string, unknown>): GymExerciseSetting {
  return {
    id: String(row.id),
    gymId: String(row.gym_id),
    exerciseId: String(row.exercise_id),
    notes: String(row.notes ?? ''),
    barKg: numOrNull(row.bar_kg),
    incrementKg: numOrNull(row.increment_kg),
  };
}

export function dbGetAllGymExercises(): GymExerciseSetting[] {
  return db.getAllSync<Record<string, unknown>>('SELECT * FROM gym_exercises').map(rowToGymExercise);
}

export function dbSaveGymExercise(g: GymExerciseSetting): void {
  db.runSync(
    `INSERT OR REPLACE INTO gym_exercises (id, gym_id, exercise_id, notes, bar_kg, increment_kg) VALUES (?, ?, ?, ?, ?, ?)`,
    [g.id, g.gymId, g.exerciseId, g.notes, g.barKg, g.incrementKg]
  );
}

export function dbDeleteGymExercise(id: string): void {
  db.runSync('DELETE FROM gym_exercises WHERE id = ?', [id]);
}

function rowToWorkoutProgram(row: Record<string, unknown>): WorkoutProgram {
  return {
    id: String(row.id),
    name: String(row.name),
    weeks: numOrNull(row.weeks),
    rotation: readIdList(row.rotation),
    scheme: readProgramScheme(row.scheme),
    trainingMaxes: readTrainingMaxes(row.training_maxes),
    startedAt: strOrNull(row.started_at),
    archived: Number(row.archived) === 1,
    createdAt: String(row.created_at),
    currentVersionId: strOrNull(row.current_version_id),
  };
}

export function dbGetAllWorkoutPrograms(): WorkoutProgram[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM workout_programs ORDER BY created_at ASC')
    .map(rowToWorkoutProgram);
}

export function dbSaveWorkoutProgram(p: WorkoutProgram): void {
  db.runSync(
    `INSERT OR REPLACE INTO workout_programs
      (id, name, weeks, rotation, scheme, training_maxes, started_at, archived, created_at, current_version_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      p.id, p.name, p.weeks, JSON.stringify(p.rotation), p.scheme ?? NO_SCHEME, JSON.stringify(p.trainingMaxes),
      p.startedAt, p.archived ? 1 : 0, p.createdAt, p.currentVersionId ?? null,
    ]
  );
}

export function dbDeleteWorkoutProgram(id: string): void {
  db.runSync('DELETE FROM workout_programs WHERE id = ?', [id]);
}

function rowToWorkoutSession(row: Record<string, unknown>): WorkoutSession {
  return {
    id: String(row.id),
    routineId: strOrNull(row.routine_id),
    programId: strOrNull(row.program_id),
    taskId: strOrNull(row.task_id),
    gymId: strOrNull(row.gym_id),
    routineVersionId: strOrNull(row.routine_version_id),
    title: String(row.title),
    startedAt: String(row.started_at),
    endedAt: strOrNull(row.ended_at),
    notes: String(row.notes ?? ''),
    effort: numOrNull(row.effort),
    healthWorkoutId: strOrNull(row.health_workout_id),
    healthWritePending: Number(row.health_write_pending) === 1,
    measuredOnWatch: Number(row.measured_on_watch) === 1,
    timesEdited: Number(row.times_edited) === 1,
    bodyweightKg: numOrNull(row.bodyweight_kg),
    ...restOverridesField(row.rest_overrides),
    ...progressionOverridesField(row.progression_overrides),
    ...repTargetOverridesField(row.rep_target_overrides),
  };
}

/** `progression_overrides` as the spread the row mapper adds: nothing for NULL or JSON that isn't a map of known schemes. */
function progressionOverridesField(raw: unknown): { progressionOverrides?: Record<string, ProgressionScheme> } {
  if (typeof raw !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, ProgressionScheme> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'double' || v === 'linear' || v === 'percent' || v === 'rpe') out[k] = v;
    }
    return Object.keys(out).length > 0 ? { progressionOverrides: out } : {};
  } catch {
    return {};
  }
}

/** `rep_target_overrides` as the spread the row mapper adds: nothing for NULL or JSON that isn't a map of whole-number ranges. */
function repTargetOverridesField(raw: unknown): { repTargetOverrides?: Record<string, { repsMin: number; repsMax: number }> } {
  if (typeof raw !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, { repsMin: number; repsMax: number }> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const lo = (v as { repsMin?: unknown } | null)?.repsMin;
      const hi = (v as { repsMax?: unknown } | null)?.repsMax;
      if (typeof lo === 'number' && typeof hi === 'number' && Number.isInteger(lo) && Number.isInteger(hi) && lo >= 1 && hi >= lo) {
        out[k] = { repsMin: lo, repsMax: hi };
      }
    }
    return Object.keys(out).length > 0 ? { repTargetOverrides: out } : {};
  } catch {
    return {};
  }
}

/** `rest_overrides` as the spread the row mapper adds: nothing for NULL or JSON that isn't a map of whole seconds. */
function restOverridesField(raw: unknown): { restOverrides?: Record<string, number> } {
  if (typeof raw !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.round(v);
    }
    return Object.keys(out).length > 0 ? { restOverrides: out } : {};
  } catch {
    return {};
  }
}

/** Every session, newest first. A few a week is a few hundred rows a year, so this is loaded whole. */
export function dbGetAllWorkoutSessions(): WorkoutSession[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM workout_sessions ORDER BY started_at DESC')
    .map(rowToWorkoutSession);
}

/**
 * One session, read from the database rather than from the store. A Health
 * write re-reads its row with this once HealthKit answers, since the session
 * can be edited or deleted while the write is in flight.
 */
export function dbGetWorkoutSession(id: string): WorkoutSession | null {
  const row = db.getFirstSync<Record<string, unknown>>('SELECT * FROM workout_sessions WHERE id = ?', [id]);
  return row ? rowToWorkoutSession(row) : null;
}

/**
 * Finished sessions waiting for the phone to write them to Health
 * (`healthWritePending`, set on a workout an agent logged over MCP), oldest
 * first. One already holding a Health id is left out even if the flag is set:
 * writing it again would put the workout in Health twice.
 */
export function dbGetPendingHealthWorkoutSessions(): WorkoutSession[] {
  return db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM workout_sessions
        WHERE health_write_pending = 1 AND health_workout_id IS NULL AND ended_at IS NOT NULL
        ORDER BY started_at ASC`
    )
    .map(rowToWorkoutSession);
}

export function dbSaveWorkoutSession(s: WorkoutSession): void {
  db.runSync(
    `INSERT OR REPLACE INTO workout_sessions
      (id, routine_id, program_id, task_id, title, started_at, ended_at, notes, effort, health_workout_id, health_write_pending,
       measured_on_watch, times_edited, gym_id, routine_version_id, rest_overrides, progression_overrides, bodyweight_kg, rep_target_overrides)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      s.id, s.routineId, s.programId, s.taskId, s.title, s.startedAt, s.endedAt, s.notes, s.effort,
      s.healthWorkoutId, s.healthWritePending ? 1 : 0, s.measuredOnWatch ? 1 : 0, s.timesEdited ? 1 : 0, s.gymId ?? null,
      s.routineVersionId ?? null,
      s.restOverrides && Object.keys(s.restOverrides).length > 0 ? JSON.stringify(s.restOverrides) : null,
      s.progressionOverrides && Object.keys(s.progressionOverrides).length > 0 ? JSON.stringify(s.progressionOverrides) : null,
      s.bodyweightKg ?? null,
      s.repTargetOverrides && Object.keys(s.repTargetOverrides).length > 0 ? JSON.stringify(s.repTargetOverrides) : null,
    ]
  );
}

/**
 * Deletes a session and every set in it, in one transaction. Nothing here
 * declares a foreign key, so the cascade is spelled out: a set whose session
 * is gone would otherwise sit in every exercise's history for good.
 */
export function dbDeleteWorkoutSession(id: string): void {
  withTransaction(() => {
    db.runSync('DELETE FROM workout_sets WHERE session_id = ?', [id]);
    db.runSync('DELETE FROM workout_sessions WHERE id = ?', [id]);
  });
}

function rowToWorkoutSet(row: Record<string, unknown>): WorkoutSet {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    exerciseId: String(row.exercise_id),
    position: Number(row.position ?? 0),
    setIndex: Number(row.set_index ?? 0),
    kind: readSetKind(row.kind),
    weightKg: numOrNull(row.weight_kg),
    reps: numOrNull(row.reps),
    durationSeconds: numOrNull(row.duration_seconds),
    distanceM: numOrNull(row.distance_m),
    rpe: numOrNull(row.rpe),
    completedAt: strOrNull(row.completed_at),
    supersetKey: strOrNull(row.superset_key),
    note: strOrNull(row.note),
    ...partsOf(row.parts),
  };
}

const SET_ORDER = 'ORDER BY position ASC, set_index ASC';

/** One session's sets, in the order they are done. */
export function dbGetWorkoutSets(sessionId: string): WorkoutSet[] {
  return db
    .getAllSync<Record<string, unknown>>(`SELECT * FROM workout_sets WHERE session_id = ? ${SET_ORDER}`, [sessionId])
    .map(rowToWorkoutSet);
}

/** Every set ever logged against one exercise, oldest first: its history. */
export function dbGetWorkoutSetsForExercise(exerciseId: string): WorkoutSet[] {
  return db
    .getAllSync<Record<string, unknown>>(
      'SELECT * FROM workout_sets WHERE exercise_id = ? ORDER BY completed_at ASC, set_index ASC',
      [exerciseId]
    )
    .map(rowToWorkoutSet);
}

/**
 * Every set that was done, in every session, oldest first: what the Stats
 * screen's workout read and the records are computed from. A planned set
 * (no `completed_at`) is not a record of anything and is left out. About
 * 5,000 rows a year, read once and held by the caller.
 */
export function dbGetAllDoneWorkoutSets(): WorkoutSet[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM workout_sets WHERE completed_at IS NOT NULL ORDER BY completed_at ASC, set_index ASC')
    .map(rowToWorkoutSet);
}

/** How many sets each session holds, for a history list that doesn't load the sets themselves. */
export function dbCountWorkoutSetsBySession(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of db.getAllSync<{ session_id: string; n: number }>(
    'SELECT session_id, COUNT(*) AS n FROM workout_sets GROUP BY session_id'
  )) {
    out[r.session_id] = r.n;
  }
  return out;
}

/**
 * Weight times reps of every done, non-warm-up set that has both, summed per
 * session and exercise: what a history list adds up into a volume without
 * loading the sets. The exercise stays in the row because only a weighted lift
 * counts, and what kind an exercise is lives in the catalog, not here.
 */
export function dbWorkoutLiftVolumes(): { sessionId: string; exerciseId: string; kilograms: number }[] {
  return db
    .getAllSync<{ session_id: string; exercise_id: string; kg: number }>(
      `SELECT session_id, exercise_id, SUM(weight_kg * reps) AS kg FROM workout_sets
       WHERE completed_at IS NOT NULL AND kind != 'warmup' AND weight_kg IS NOT NULL AND reps IS NOT NULL
       GROUP BY session_id, exercise_id`
    )
    .map(r => ({ sessionId: r.session_id, exerciseId: r.exercise_id, kilograms: r.kg }));
}

/**
 * Every done, non-warm-up set that has reps, summed by session, exercise and
 * weight: what a history list folds into each session's bodyweight volume
 * without loading the sets. Grouped by weight too, because an assisted set's
 * weight is the help it got and the clamp at 0 has to be applied per weight, not
 * per total. The kind lives in the catalog, so the caller keeps only the
 * bodyweight and assisted exercises.
 */
export function dbWorkoutBodyweightSets(): { sessionId: string; exerciseId: string; weightKg: number | null; reps: number }[] {
  return db
    .getAllSync<{ session_id: string; exercise_id: string; weight_kg: number | null; reps: number }>(
      `SELECT session_id, exercise_id, weight_kg, SUM(reps) AS reps FROM workout_sets
       WHERE completed_at IS NOT NULL AND kind != 'warmup' AND reps IS NOT NULL
       GROUP BY session_id, exercise_id, weight_kg`
    )
    .map(r => ({ sessionId: r.session_id, exerciseId: r.exercise_id, weightKg: r.weight_kg, reps: r.reps }));
}

export function dbSaveWorkoutSet(s: WorkoutSet): void {
  db.runSync(
    `INSERT OR REPLACE INTO workout_sets
      (id, session_id, exercise_id, position, set_index, kind, weight_kg, reps, duration_seconds, distance_m, rpe,
       completed_at, superset_key, note, parts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      s.id, s.sessionId, s.exerciseId, s.position, s.setIndex, s.kind, s.weightKg, s.reps, s.durationSeconds,
      s.distanceM, s.rpe, s.completedAt, s.supersetKey, s.note, s.parts ? JSON.stringify(s.parts) : null,
    ]
  );
}

/** Writes several sets in one transaction: a reorder, or the renumbering after a delete. */
export function dbSaveWorkoutSets(sets: readonly WorkoutSet[]): void {
  if (sets.length === 0) return;
  withTransaction(() => {
    for (const s of sets) dbSaveWorkoutSet(s);
  });
}

export function dbDeleteWorkoutSet(id: string): void {
  db.runSync('DELETE FROM workout_sets WHERE id = ?', [id]);
}

function rowToEventPeopleLink(row: Record<string, unknown>): EventPeopleLink {
  let personIds: string[] = [];
  try {
    const parsed = JSON.parse((row.person_ids as string) ?? '[]');
    if (Array.isArray(parsed)) personIds = parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    // A list we can't read is an empty one; the row is pruned or rewritten on its next edit.
  }
  return {
    id: row.id as string,
    eventKey: row.event_key as string,
    eventStart: row.event_start as string,
    eventEnd: row.event_end as string,
    title: (row.title as string) ?? '',
    personIds,
    createdAt: row.created_at as string,
  };
}

export function dbGetAllEventPeopleLinks(): EventPeopleLink[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM event_people_links ORDER BY created_at ASC')
    .map(rowToEventPeopleLink);
}

/** Insert or rewrite one link by id. An UPDATE first, so an existing row keeps its created_at. */
export function dbUpsertEventPeopleLink(link: EventPeopleLink): void {
  const result = db.runSync(
    `UPDATE event_people_links SET event_key=?, event_start=?, event_end=?, title=?, person_ids=? WHERE id=?`,
    [link.eventKey, link.eventStart, link.eventEnd, link.title, JSON.stringify(link.personIds), link.id]
  );
  if (result.changes > 0) return;
  db.runSync(
    `INSERT INTO event_people_links (id, event_key, event_start, event_end, title, person_ids, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [link.id, link.eventKey, link.eventStart, link.eventEnd, link.title, JSON.stringify(link.personIds), link.createdAt]
  );
}

export function dbDeleteEventPeopleLinks(ids: readonly string[]): void {
  for (const id of ids) db.runSync('DELETE FROM event_people_links WHERE id = ?', [id]);
}

const CALENDAR_REQUEST_STATUSES: readonly CalendarRequestStatus[] = ['proposed', 'pending', 'written', 'failed', 'cancelled'];

function rowToCalendarRequest(row: Record<string, unknown>): CalendarRequest {
  const status = row.status as CalendarRequestStatus;
  return {
    id: row.id as string,
    title: (row.title as string) ?? '',
    startAt: row.start_at as string,
    endAt: row.end_at as string,
    allDay: row.all_day === 1,
    location: (row.location as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    // An unknown status from a newer peer is left alone rather than written.
    status: CALENDAR_REQUEST_STATUSES.includes(status) ? status : 'cancelled',
    failureReason: (row.failure_reason as string | null) ?? null,
    eventExternalId: (row.event_external_id as string | null) ?? null,
    resolvedAt: (row.resolved_at as string | null) ?? null,
    createdAt: row.created_at as string,
    // An action this build doesn't know is read as cancelled above's way:
    // left alone rather than guessed at.
    action: row.action === 'update' || row.action === 'delete' ? row.action : 'create',
    targetRequestId: (row.target_request_id as string | null) ?? null,
    changes: parseCalendarRequestChanges(row.changes),
    // A kind from a newer peer reads as an event, which a task_ kind's epoch
    // times make the drain expire rather than write.
    kind: row.kind === 'task_deadline' || row.kind === 'task_alarm' || row.kind === 'new_alarm' ? row.kind : 'event',
    taskId: (row.task_id as string | null) ?? null,
    payload: parseCalendarRequestPayload(row.payload),
  };
}

function parseCalendarRequestPayload(raw: unknown): CalendarRequestPayload | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as CalendarRequestPayload) : null;
  } catch {
    return null;
  }
}

function parseCalendarRequestChanges(raw: unknown): CalendarRequestChanges | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as CalendarRequestChanges) : null;
  } catch {
    return null;
  }
}

export function dbGetAllCalendarRequests(): CalendarRequest[] {
  return db
    .getAllSync<Record<string, unknown>>('SELECT * FROM calendar_requests ORDER BY created_at ASC')
    .map(rowToCalendarRequest);
}

export function dbGetCalendarRequest(id: string): CalendarRequest | null {
  const row = db.getFirstSync<Record<string, unknown>>('SELECT * FROM calendar_requests WHERE id = ?', [id]);
  return row ? rowToCalendarRequest(row) : null;
}

export function dbInsertCalendarRequest(r: CalendarRequest): void {
  db.runSync(
    `INSERT INTO calendar_requests
       (id, title, start_at, end_at, all_day, location, notes, status, failure_reason, event_external_id, resolved_at, created_at,
        action, target_request_id, changes, kind, task_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.id, r.title, r.startAt, r.endAt, r.allDay ? 1 : 0, r.location, r.notes, r.status,
      r.failureReason, r.eventExternalId, r.resolvedAt, r.createdAt,
      r.action ?? 'create', r.targetRequestId ?? null, r.changes ? JSON.stringify(r.changes) : null,
      r.kind ?? 'event', r.taskId ?? null, r.payload ? JSON.stringify(r.payload) : null]
  );
}

/** Moves a request to its outcome. Only the outcome columns: what was asked for never changes. */
export function dbResolveCalendarRequest(
  id: string,
  outcome: Pick<CalendarRequest, 'status' | 'failureReason' | 'eventExternalId' | 'resolvedAt'>
): void {
  db.runSync(
    'UPDATE calendar_requests SET status = ?, failure_reason = ?, event_external_id = ?, resolved_at = ? WHERE id = ?',
    [outcome.status, outcome.failureReason, outcome.eventExternalId, outcome.resolvedAt, id]
  );
}

export function dbDeleteCalendarRequests(ids: readonly string[]): void {
  for (const id of ids) db.runSync('DELETE FROM calendar_requests WHERE id = ?', [id]);
}

/**
 * One dose, mapped off its row.
 *
 * `amount` and `unit` are kept or dropped together — a number with no unit is
 * unreadable ("took 2" of what?) and a unit with no number states nothing — so
 * a row carrying only one of them reads as a dose with no amount, which is a
 * real and ordinary thing to have recorded.
 */
function rowToMedicationLog(row: Record<string, unknown>): MedicationLog {
  const rawAmount = row.amount as number | null;
  const rawUnit = (row.unit as string | null) || null;
  const paired = typeof rawAmount === 'number' && Number.isFinite(rawAmount) && !!rawUnit;
  return {
    id: row.id as string,
    name: row.name as string,
    takenAt: row.taken_at as string,
    dayKey: row.day_key as string,
    amount: paired ? rawAmount : null,
    unit: paired ? rawUnit : null,
    asNeeded: row.as_needed === 1,
    taskId: (row.task_id as string | null) || null,
    note: (row.note as string) || null,
    // Both columns or neither, like amount and unit above.
    ...(typeof row.strength_amount === 'number' && Number.isFinite(row.strength_amount) && row.strength_amount > 0 && row.strength_unit
      ? { strength: { amount: row.strength_amount, unit: row.strength_unit as string } }
      : {}),
  };
}

/** Every refill of every medication's supply (`medication_refills`), oldest first. */
export function dbGetMedicationRefills(): MedicationRefill[] {
  return db
    .getAllSync<{ id: string; medication_key: string; amount: number; at: string }>(
      'SELECT id, medication_key, amount, at FROM medication_refills ORDER BY at'
    )
    .map(r => ({ id: r.id, medicationKey: r.medication_key, amount: Number(r.amount) || 0, at: r.at }));
}

export function dbInsertMedicationRefill(refill: MedicationRefill): void {
  db.runSync(
    'INSERT INTO medication_refills (id, medication_key, amount, at) VALUES (?, ?, ?, ?)',
    [refill.id, refill.medicationKey, refill.amount, refill.at]
  );
}

/** Moves a renamed medication's refills to its new key. */
export function dbRenameMedicationRefills(fromKey: string, toKey: string): void {
  db.runSync('UPDATE medication_refills SET medication_key = ? WHERE medication_key = ?', [toKey, fromKey]);
}

export function dbGetAllMedicationLogs(): MedicationLog[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM medication_logs ORDER BY taken_at DESC'
  );
  return rows.map(rowToMedicationLog);
}

export function dbInsertMedicationLog(log: MedicationLog): void {
  db.runSync(
    `INSERT INTO medication_logs (id, name, taken_at, day_key, amount, unit, as_needed, task_id, note, strength_amount, strength_unit)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [log.id, log.name, log.takenAt, log.dayKey, log.amount, log.unit,
     log.asNeeded ? 1 : 0, log.taskId, log.note, log.strength?.amount ?? null, log.strength?.unit ?? null]
  );
}

export function dbUpdateMedicationLog(log: MedicationLog): void {
  db.runSync(
    `UPDATE medication_logs SET name=?, taken_at=?, day_key=?, amount=?, unit=?, as_needed=?, task_id=?, note=?, strength_amount=?, strength_unit=? WHERE id=?`,
    [log.name, log.takenAt, log.dayKey, log.amount, log.unit,
     log.asNeeded ? 1 : 0, log.taskId, log.note, log.strength?.amount ?? null, log.strength?.unit ?? null, log.id]
  );
}

function rowToCheckIn(row: Record<string, unknown>): CheckIn {
  const answer = row.answer as string | null;
  return {
    id: row.id as string,
    sourceKind: row.source_kind === 'food' ? 'food' : 'medication',
    sourceId: row.source_id as string,
    subject: row.subject as string,
    about: (row.about as string | null) || null,
    dueAt: row.due_at as string,
    dayKey: row.day_key as string,
    answer: answer === 'better' || answer === 'same' || answer === 'worse' ? answer : null,
    answeredAt: (row.answered_at as string | null) || null,
  };
}

export function dbGetAllCheckIns(): CheckIn[] {
  return db.getAllSync<Record<string, unknown>>('SELECT * FROM check_ins ORDER BY due_at DESC').map(rowToCheckIn);
}

export function dbInsertCheckIn(c: CheckIn): void {
  db.runSync(
    `INSERT INTO check_ins (id, source_kind, source_id, subject, about, due_at, day_key, answer, answered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [c.id, c.sourceKind, c.sourceId, c.subject, c.about, c.dueAt, c.dayKey, c.answer, c.answeredAt]
  );
}

export function dbUpdateCheckIn(c: CheckIn): void {
  db.runSync(
    `UPDATE check_ins SET source_id=?, subject=?, about=?, due_at=?, day_key=?, answer=?, answered_at=? WHERE id=?`,
    [c.sourceId, c.subject, c.about, c.dueAt, c.dayKey, c.answer, c.answeredAt, c.id]
  );
}

export function dbDeleteCheckIn(id: string): void {
  db.runSync('DELETE FROM check_ins WHERE id = ?', [id]);
}

export function dbDeleteMedicationLog(id: string): void {
  db.runSync('DELETE FROM medication_logs WHERE id = ?', [id]);
}

/**
 * Drop every dose a given task's completion wrote.
 *
 * One statement rather than a read-then-delete loop because unticking is a
 * single user action and the rows are addressed by exactly this column. A task
 * that recorded no dose deletes nothing, which is the ordinary case.
 */
export function dbDeleteMedicationLogsForTask(taskId: string): void {
  db.runSync('DELETE FROM medication_logs WHERE task_id = ?', [taskId]);
}

function rowToCoinEntry(row: Record<string, unknown>): CoinEntry {
  const kind = row.kind as string;
  return {
    id: row.id as string,
    // An unknown kind (a row from a newer build) reads as a spend, the
    // direction that can't hand out coins nobody earned.
    kind: kind === 'earn' || kind === 'loss' ? kind : 'spend',
    amount: Math.max(0, Math.round(Number(row.amount) || 0)),
    at: row.at as string,
    taskId: (row.task_id as string | null) || null,
    rewardId: (row.reward_id as string | null) || null,
    label: (row.label as string) || '',
    saved: Math.max(0, Math.round(Number(row.saved) || 0)),
    streakBonus: Math.max(0, Math.round(Number(row.streak_bonus) || 0)),
  };
}

export function dbGetAllCoinEntries(): CoinEntry[] {
  return db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM coin_entries ORDER BY at DESC'
  ).map(rowToCoinEntry);
}

/**
 * `INSERT OR REPLACE` because an earn or miss entry's id is derived from the
 * occurrence, so a redo after an undo writes the same row again.
 */
export function dbUpsertCoinEntry(entry: CoinEntry): void {
  db.runSync(
    `INSERT OR REPLACE INTO coin_entries (id, kind, amount, at, task_id, reward_id, label, saved, streak_bonus)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [entry.id, entry.kind, entry.amount, entry.at, entry.taskId, entry.rewardId, entry.label, entry.saved ?? 0, Math.min(entry.amount, entry.streakBonus ?? 0)]
  );
}

export function dbDeleteCoinEntry(id: string): void {
  db.runSync('DELETE FROM coin_entries WHERE id = ?', [id]);
}

function rowToReward(row: Record<string, unknown>): Reward {
  return {
    id: row.id as string,
    title: row.title as string,
    cost: Math.max(1, Math.round(Number(row.cost) || 1)),
    createdAt: row.created_at as string,
    linkUrl: (row.link_url as string | null) || null,
    note: (row.note as string | null) || null,
    oneTime: row.one_time === 1 || !!row.task_id,
    taskId: (row.task_id as string | null) || null,
    priceMinor: row.price_minor == null ? null : Math.max(1, Math.round(Number(row.price_minor)) || 1),
    taxable: row.price_minor != null && row.taxable === 1,
    guardsTaskId: (row.guards_task_id as string | null) || null,
    claimEveryDays: row.claim_every_days == null ? null : Math.max(1, Math.round(Number(row.claim_every_days)) || 1),
    glyph: (row.glyph as string | null) || null,
    foodWords: parseIdList(row.food_words),
  };
}

export function dbGetAllRewards(): Reward[] {
  return db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM rewards ORDER BY cost ASC, created_at ASC'
  ).map(rowToReward);
}

/** Null for none, so a reward without words keeps the column every older row has. */
function foodWordsColumn(words: readonly string[] | undefined): string | null {
  return words && words.length > 0 ? JSON.stringify(words) : null;
}

export function dbInsertReward(reward: Reward): void {
  db.runSync(
    'INSERT INTO rewards (id, title, cost, created_at, link_url, note, one_time, task_id, price_minor, taxable, guards_task_id, claim_every_days, glyph, food_words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [reward.id, reward.title, reward.cost, reward.createdAt, reward.linkUrl, reward.note, reward.oneTime ? 1 : 0, reward.taskId, reward.priceMinor, reward.taxable ? 1 : 0, reward.guardsTaskId, reward.claimEveryDays, reward.glyph, foodWordsColumn(reward.foodWords)]
  );
}

export function dbUpdateReward(reward: Reward): void {
  db.runSync(
    'UPDATE rewards SET title=?, cost=?, link_url=?, note=?, one_time=?, task_id=?, price_minor=?, taxable=?, guards_task_id=?, claim_every_days=?, glyph=?, food_words=? WHERE id=?',
    [reward.title, reward.cost, reward.linkUrl, reward.note, reward.oneTime ? 1 : 0, reward.taskId, reward.priceMinor, reward.taxable ? 1 : 0, reward.guardsTaskId, reward.claimEveryDays, reward.glyph, foodWordsColumn(reward.foodWords), reward.id]
  );
}

export function dbDeleteReward(id: string): void {
  db.runSync('DELETE FROM rewards WHERE id = ?', [id]);
}

function rowToRewardUnlock(row: Record<string, unknown>): RewardUnlock {
  let required: string[] = [];
  try {
    const parsed = JSON.parse((row.required_task_ids as string) || '[]');
    if (Array.isArray(parsed)) required = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    // A blob that won't parse requires nothing, rather than locking the unlock for good.
  }
  return {
    id: row.id as string,
    title: row.title as string,
    glyph: (row.glyph as string | null) || null,
    createdAt: row.created_at as string,
    // 5..100, the stepper's range (MIN_UNLOCK_SHARE in rewardUnlocks.ts, not imported:
    // that module reaches dateUtils, and the db layer stays below it).
    sharePct: Number.isFinite(Number(row.share_pct)) ? Math.min(100, Math.max(5, Math.round(Number(row.share_pct)))) : 60,
    requiredTaskIds: required,
    playMinutes: row.play_minutes == null ? null : Math.max(1, Math.round(Number(row.play_minutes)) || 1),
    freeOnWeekends: row.free_on_weekends === 1,
    freeOnVacation: row.free_on_vacation === 1,
    ignoreAfter: typeof row.ignore_after === 'string' && /^\d{2}:\d{2}$/.test(row.ignore_after) ? row.ignore_after : null,
    ignoreList: parseUnlockIgnoreList(row.ignore_list),
    pendingChange: parseUnlockPendingChange(row.pending_change),
    guardsTaskId: (row.guards_task_id as string | null) || null,
    blockGroupId: (row.block_group_id as string | null) || null,
    pin: (row.pin as string | null) || null,
    playDay: (row.play_day as string | null) || null,
    playUsedMs: Math.max(0, Math.round(Number(row.play_used_ms) || 0)),
    playExtraMs: Math.max(0, Math.round(Number(row.play_extra_ms) || 0)),
    playStartedAt: (row.play_started_at as string | null) || null,
  };
}

/** A stored leave-out list, or null when it is empty or won't parse (nothing is left out). */
function parseUnlockIgnoreList(raw: unknown): UnlockIgnoreList | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof UnlockIgnoreList, unknown>>;
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []);
    const list = { categories: strings(parsed.categories), stackIds: strings(parsed.stackIds), projectIds: strings(parsed.projectIds) };
    return list.categories.length + list.stackIds.length + list.projectIds.length > 0 ? list : null;
  } catch {
    return null;
  }
}

/** A stored pending change, or null when it is empty or won't parse (nothing is waiting). */
function parseUnlockPendingChange(raw: unknown): UnlockPendingChange | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as { from?: unknown; fields?: unknown };
    if (typeof parsed.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.from)) return null;
    if (!parsed.fields || typeof parsed.fields !== 'object') return null;
    return { from: parsed.from, fields: parsed.fields as UnlockPendingChange['fields'] };
  } catch {
    return null;
  }
}

export function dbGetAllRewardUnlocks(): RewardUnlock[] {
  return db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM reward_unlocks ORDER BY created_at ASC'
  ).map(rowToRewardUnlock);
}

/** Insert or rewrite the whole row: an unlock is small and every edit is a whole-row write. */
export function dbUpsertRewardUnlock(unlock: RewardUnlock): void {
  db.runSync(
    `INSERT OR REPLACE INTO reward_unlocks (id, title, glyph, created_at, share_pct, required_task_ids, play_minutes,
       free_on_weekends, free_on_vacation, guards_task_id, pin, play_day, play_used_ms, play_extra_ms, play_started_at, ignore_after, block_group_id, ignore_list, pending_change)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [unlock.id, unlock.title, unlock.glyph, unlock.createdAt, unlock.sharePct, JSON.stringify(unlock.requiredTaskIds),
      unlock.playMinutes, unlock.freeOnWeekends ? 1 : 0, unlock.freeOnVacation ? 1 : 0, unlock.guardsTaskId, unlock.pin,
      unlock.playDay, unlock.playUsedMs, unlock.playExtraMs, unlock.playStartedAt, unlock.ignoreAfter ?? null, unlock.blockGroupId ?? null,
      unlock.ignoreList ? JSON.stringify(unlock.ignoreList) : null,
      unlock.pendingChange ? JSON.stringify(unlock.pendingChange) : null]
  );
}

export function dbDeleteRewardUnlock(id: string): void {
  db.runSync('DELETE FROM reward_unlocks WHERE id = ?', [id]);
}

/**
 * One food log entry, mapped off its row.
 *
 * **A row whose nutrition blob will not parse is dropped**, which is the
 * opposite call `rowToMoodLog` makes one table over and is deliberate: a mood
 * entry with a corrupt mood still has its symptoms and its note, where an entry
 * here with no figures contributes nothing to the only thing the table is read
 * for. Keeping it would put a row on the day view that renders as food eaten
 * and adds nothing to the day's total, which is a total that is quietly wrong.
 * The caller drops the null; see `dbGetFoodLogEntries`.
 *
 * Everything else degrades rather than failing the row: an unrecognised slot
 * reads as none, a bad sample-id blob as none written.
 */
function rowToFoodLogEntry(row: Record<string, unknown>): FoodLogEntry | null {
  const nutrition = parseFoodNutrition(row.nutrition as string | null);
  if (!nutrition) return null;
  const rawSlot = row.slot as string | null;
  let healthSampleIds: string[] = [];
  try {
    const parsed = JSON.parse((row.health_sample_ids as string) ?? '[]');
    if (Array.isArray(parsed)) healthSampleIds = parsed.filter((v): v is string => typeof v === 'string');
  } catch {
    // Same shrug the other JSON columns take. Losing the ids costs the ability
    // to retract this entry's samples, which is worse than losing the entry
    // only if the entry is gone too.
  }
  return {
    id: row.id as string,
    dayKey: row.day_key as string,
    atISO: row.at_iso as string,
    slot: MEAL_SLOTS.find(s => s === rawSlot) ?? null,
    label: row.label as string,
    recipeId: (row.recipe_id as string) || null,
    itemId: (row.item_id as string) || null,
    productId: (row.product_id as string) || null,
    mealPlanEntryId: (row.meal_plan_entry_id as string) || null,
    taskId: (row.task_id as string) || null,
    savedMealId: (row.saved_meal_id as string) || null,
    savedMealName: (row.saved_meal_name as string) || null,
    ...itemPicksField(row.item_picks),
    quantity: (row.quantity as string) ?? '',
    grams: typeof row.grams === 'number' && Number.isFinite(row.grams) ? row.grams : null,
    nutrition,
    // A blob that won't parse reads as none kept, rather than dropping the row
    // the way a bad `nutrition` does: the helping is still whole, and all this
    // costs is the correction, which is where every entry stood before it.
    sourcePanel: parseFoodNutrition(row.source_panel as string | null),
    healthSampleIds,
    healthWritePending: row.health_write_pending === 1,
    healthHeldUntil: (row.health_held_until as string) || null,
    sortOrder: typeof row.sort_order === 'number' ? row.sort_order : 0,
    createdAt: row.created_at as string,
  };
}

/**
 * The entries on a run of logical days, oldest instant first within the range.
 *
 * Scoped to a range rather than read wholesale, which is where this parts
 * company with `dbGetAllMoodLogs`: several rows a day forever is a great many
 * more rows than a mood log accumulates, each carrying a nutrition blob, and
 * every screen that wants them wants one day or one week. The keys sort
 * lexically, so the range is a plain comparison — the same read
 * `dbGetMealPlanEntries` makes over the same key format.
 */
export function dbGetFoodLogEntries(startKey: string, endKey: string): FoodLogEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM food_logs WHERE day_key >= ? AND day_key <= ? ORDER BY at_iso ASC',
    [startKey, endKey]
  );
  return rows.map(rowToFoodLogEntry).filter((e): e is FoodLogEntry => e !== null);
}

/**
 * One entry by id, or null.
 *
 * Exists for the Health retraction rather than for any screen: deleting an
 * entry has to hand its `healthSampleIds` to the delete, and the row may not be
 * in the range the store happens to have loaded — a meal backdated outside the
 * current window is the ordinary case, not an edge one. Reading it back is the
 * difference between retracting those samples and stranding them in somebody's
 * medical record. See `healthFoodSync.ts`.
 */
/** Whether this device's food log holds any entry at all. */
export function dbHasFoodLogEntries(): boolean {
  return db.getFirstSync<{ one: number }>('SELECT 1 AS one FROM food_logs LIMIT 1') !== null;
}

export function dbGetFoodLogEntry(id: string): FoodLogEntry | null {
  const row = db.getFirstSync<Record<string, unknown>>(
    'SELECT * FROM food_logs WHERE id = ?',
    [id]
  );
  return row ? rowToFoodLogEntry(row) : null;
}

/**
 * Entries waiting for the phone to write them to Health (`healthWritePending`),
 * oldest logged first. Read across the whole table rather than a day range,
 * since an agent can log onto any day and the pass has no window to scope to.
 * An entry that already holds sample ids is excluded even if the flag is set:
 * samples are the stronger fact, and writing again would double them.
 */
export function dbGetPendingHealthFoodEntries(): FoodLogEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    `SELECT * FROM food_logs WHERE health_write_pending = 1 AND health_held_until IS NULL AND health_sample_ids = '[]' ORDER BY created_at ASC`
  );
  return rows.map(rowToFoodLogEntry).filter((e): e is FoodLogEntry => e !== null);
}

/** Every entry held back from Health, on any day, oldest first. */
export function dbGetHeldFoodEntries(): FoodLogEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    `SELECT * FROM food_logs WHERE health_held_until IS NOT NULL ORDER BY created_at ASC`
  );
  return rows.map(rowToFoodLogEntry).filter((e): e is FoodLogEntry => e !== null);
}

export function dbInsertFoodLogEntry(entry: FoodLogEntry): void {
  db.runSync(
    `INSERT INTO food_logs (id, day_key, at_iso, slot, label, recipe_id, item_id, product_id,
       meal_plan_entry_id, quantity, grams, nutrition, source_panel, health_sample_ids,
       health_write_pending, sort_order, created_at, task_id, saved_meal_id, saved_meal_name, item_picks,
       health_held_until)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.id, entry.dayKey, entry.atISO, entry.slot, entry.label,
      entry.recipeId, entry.itemId, entry.productId, entry.mealPlanEntryId,
      entry.quantity, entry.grams, serializeFoodNutrition(entry.nutrition),
      serializeFoodNutrition(entry.sourcePanel ?? null),
      JSON.stringify(entry.healthSampleIds), entry.healthWritePending ? 1 : 0,
      entry.sortOrder, entry.createdAt, entry.taskId ?? null,
      entry.savedMealId ?? null, entry.savedMealName ?? null,
      JSON.stringify(entry.itemPicks ?? []), entry.healthHeldUntil ?? null,
    ]
  );
}

export function dbUpdateFoodLogEntry(entry: FoodLogEntry): void {
  db.runSync(
    `UPDATE food_logs SET day_key=?, at_iso=?, slot=?, label=?, recipe_id=?, item_id=?,
       product_id=?, meal_plan_entry_id=?, quantity=?, grams=?, nutrition=?, source_panel=?,
       health_sample_ids=?, health_write_pending=?, sort_order=?, item_picks=?, health_held_until=?
     WHERE id=?`,
    [
      entry.dayKey, entry.atISO, entry.slot, entry.label,
      entry.recipeId, entry.itemId, entry.productId, entry.mealPlanEntryId,
      entry.quantity, entry.grams, serializeFoodNutrition(entry.nutrition),
      serializeFoodNutrition(entry.sourcePanel ?? null),
      JSON.stringify(entry.healthSampleIds), entry.healthWritePending ? 1 : 0,
      entry.sortOrder, JSON.stringify(entry.itemPicks ?? []), entry.healthHeldUntil ?? null, entry.id,
    ]
  );
}

/**
 * Every entry a task's completion wrote, on any day. The range read the screens
 * use can't answer this: un-completing a task from last week has to find the
 * entry dated last week.
 */
export function dbGetFoodLogEntriesForTask(taskId: string): FoodLogEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM food_logs WHERE task_id = ? ORDER BY at_iso ASC',
    [taskId]
  );
  return rows.map(rowToFoodLogEntry).filter((e): e is FoodLogEntry => e !== null);
}

export function dbDeleteFoodLogEntry(id: string): void {
  db.runSync('DELETE FROM food_logs WHERE id = ?', [id]);
}

export function dbBulkDeleteFoodLogEntries(ids: string[]): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (let i = 0; i < ids.length; i += BULK_DELETE_CHUNK_SIZE) {
      const chunk = ids.slice(i, i + BULK_DELETE_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      db.runSync(`DELETE FROM food_logs WHERE id IN (${placeholders})`, chunk);
    }
  });
}

// An entry that changes meal leaves the saved meal it was logged with (a
// "Usual lunch" caption over a dinner row is the one wrong answer), so the
// link is cleared in the same statement exactly when the slot differs. `IS`
// because the slot is nullable. See FoodLogEntry.savedMealId.
const CLEAR_SAVED_MEAL_ON_SLOT_CHANGE = `
  saved_meal_id = CASE WHEN slot IS ? THEN saved_meal_id ELSE NULL END,
  saved_meal_name = CASE WHEN slot IS ? THEN saved_meal_name ELSE NULL END`;

/**
 * `keepSavedMeal` is for a whole saved-meal tray moving together: the foods
 * still sit side by side, so the link stays. A lone entry leaving does not.
 */
export function dbBulkSetFoodLogSlot(ids: string[], slot: MealSlot | null, keepSavedMeal = false): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    for (const id of ids) {
      if (keepSavedMeal) db.runSync('UPDATE food_logs SET slot = ? WHERE id = ?', [slot, id]);
      else db.runSync(`UPDATE food_logs SET ${CLEAR_SAVED_MEAL_ON_SLOT_CHANGE}, slot = ? WHERE id = ?`, [slot, slot, slot, id]);
    }
  });
}

/** Puts back the saved-meal links a slot change cleared, for its undo. */
export function dbRestoreFoodLogSavedMeals(
  links: { id: string; savedMealId: string | null; savedMealName: string | null }[]
): void {
  if (links.length === 0) return;
  withTransaction(() => {
    for (const l of links) {
      db.runSync('UPDATE food_logs SET saved_meal_id = ?, saved_meal_name = ? WHERE id = ?', [l.savedMealId, l.savedMealName, l.id]);
    }
  });
}

/** Persists a drag's result: each entry's new slot (it may have crossed a
 * section boundary) and its new position in the day's one running order. */
export function dbBulkUpdateFoodLogPlacement(
  updates: { id: string; slot: MealSlot | null; sortOrder: number }[]
): void {
  if (updates.length === 0) return;
  withTransaction(() => {
    for (const u of updates) {
      db.runSync(
        `UPDATE food_logs SET ${CLEAR_SAVED_MEAL_ON_SLOT_CHANGE}, slot = ?, sort_order = ? WHERE id = ?`,
        [u.slot, u.slot, u.slot, u.sortOrder, u.id],
      );
    }
  });
}

/**
 * How many entries the log holds in total, across every day.
 *
 * Counted rather than derived from the loaded window, which is the whole
 * reason this exists: the store holds one day at a time, so `entries.length`
 * answers "did you eat anything today" where simplified mode is asking "is
 * there a history here at all". Reading the second off the first would hide
 * the screen, and its months of entries with it, on any day nobody had logged
 * yet. See `screenShown`.
 */
export function dbCountFoodLogEntries(): number {
  const row = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM food_logs');
  return row?.n ?? 0;
}

function savedMealExtraOf(raw: unknown): { extra?: SavedMealItem['extra'] } {
  if (!raw || typeof raw !== 'object') return {};
  const extra: NonNullable<SavedMealItem['extra']> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'number' && Number.isFinite(value)) extra[key] = value;
  }
  return Object.keys(extra).length > 0 ? { extra } : {};
}

/**
 * Reads a saved meal's items back out of its JSON blob, resolve-or-shrug per
 * item the way rowToFoodLogEntry reads a nutrition panel: an item whose
 * nutrition doesn't parse is dropped rather than failing the whole meal, and
 * a meal with nothing left to log after that is dropped too — same as an
 * entry with no figures, there is nothing here a re-log could write.
 */
function rowToSavedMeal(row: Record<string, unknown>): SavedMeal | null {
  let items: SavedMealItem[] = [];
  try {
    const parsed = JSON.parse((row.items as string) ?? '[]');
    if (Array.isArray(parsed)) {
      items = parsed
        .map((raw): SavedMealItem | null => {
          if (!raw || typeof raw !== 'object') return null;
          const r = raw as Record<string, unknown>;
          const label = typeof r.label === 'string' ? r.label : '';
          if (!label) return null;
          const nutrition = parseFoodNutrition(JSON.stringify(r.nutrition ?? null));
          if (!nutrition) return null;
          return {
            label,
            recipeId: typeof r.recipeId === 'string' ? r.recipeId : null,
            itemId: typeof r.itemId === 'string' ? r.itemId : null,
            productId: typeof r.productId === 'string' ? r.productId : null,
            quantity: typeof r.quantity === 'string' ? r.quantity : '',
            grams: typeof r.grams === 'number' && Number.isFinite(r.grams) ? r.grams : null,
            nutrition,
            // Absent on every meal saved before items kept a panel, and a
            // panel that won't parse reads as none kept rather than dropping
            // the item: the helping is still whole, which is the same call
            // rowToFoodLogEntry makes for the entry's own column.
            sourcePanel: parseFoodNutrition(JSON.stringify(r.sourcePanel ?? null)),
            // What the food is made up with (`SavedMealItem.extra`). Only the
            // nutrient keys with a finite figure are kept, and none reads as
            // absent, which is every meal saved before it existed.
            ...savedMealExtraOf(r.extra),
            // The either/or the food is one option of (`SavedMealItem.choice`).
            // Absent on every meal saved before it existed.
            ...(typeof r.choice === 'string' && r.choice.trim() ? { choice: r.choice } : {}),
          };
        })
        .filter((i): i is SavedMealItem => i !== null);
    }
  } catch {
    // Same shrug every other JSON column here takes.
  }
  if (items.length === 0) return null;
  return {
    id: row.id as string,
    name: row.name as string,
    items,
    createdAt: row.created_at as string,
  };
}

/** Every saved meal, newest first — there is no window to page through this one. */
export function dbGetSavedMeals(): SavedMeal[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM saved_meals ORDER BY created_at DESC'
  );
  return rows.map(rowToSavedMeal).filter((m): m is SavedMeal => m !== null);
}

export function dbInsertSavedMeal(meal: SavedMeal): void {
  db.runSync(
    'INSERT INTO saved_meals (id, name, items, created_at) VALUES (?, ?, ?, ?)',
    [meal.id, meal.name, JSON.stringify(meal.items), meal.createdAt]
  );
}

export function dbUpdateSavedMealItems(id: string, items: SavedMealItem[]): void {
  db.runSync('UPDATE saved_meals SET items = ? WHERE id = ?', [JSON.stringify(items), id]);
}

export function dbUpdateSavedMealName(id: string, name: string): void {
  db.runSync('UPDATE saved_meals SET name = ? WHERE id = ?', [name, id]);
}

export function dbDeleteSavedMeal(id: string): void {
  db.runSync('DELETE FROM saved_meals WHERE id = ?', [id]);
}

// ─── Pending estimates (the offline food log queue) ──────────────────────────

/**
 * One queued row back into a `PendingEstimate`, resolve-or-shrug like the
 * other JSON columns here. A `ready` row whose estimate won't parse reads as
 * `waiting` again, so the figures are asked for afresh rather than the meal
 * being lost.
 */
function rowToPendingEstimate(row: Record<string, unknown>): PendingEstimate | null {
  const description = typeof row.description === 'string' ? row.description : '';
  const atISO = typeof row.at_iso === 'string' ? row.at_iso : '';
  if (!description || !atISO) return null;

  let context: PendingEstimate['context'] = [];
  try {
    const parsed = JSON.parse((row.context as string) ?? '[]');
    if (Array.isArray(parsed)) context = parsed;
  } catch {
    // No context is a valid, weaker request.
  }

  let estimate: PendingEstimate['estimate'] = null;
  if (typeof row.estimate === 'string' && row.estimate) {
    try {
      const parsed = JSON.parse(row.estimate);
      if (parsed && typeof parsed === 'object' && parsed.amounts && typeof parsed.label === 'string') estimate = parsed;
    } catch {
      // Falls through to the status check below.
    }
  }

  let status: PendingEstimate['status'] = row.status === 'ready' || row.status === 'failed' ? row.status : 'waiting';
  if (status === 'ready' && !estimate) status = 'waiting';

  return {
    id: row.id as string,
    description,
    slot: (MEAL_SLOTS as readonly string[]).includes(row.slot as string) ? (row.slot as MealSlot) : null,
    atISO,
    mealPlanEntryId: typeof row.meal_plan_entry_id === 'string' ? row.meal_plan_entry_id : null,
    context,
    status,
    estimate: status === 'ready' ? estimate : null,
    estimatedAtISO: status === 'ready' && typeof row.estimated_at === 'string' ? row.estimated_at : null,
    error: typeof row.error === 'string' ? row.error : null,
    createdAt: row.created_at as string,
  };
}

/** Every queued meal, in the order they were eaten. */
export function dbGetPendingEstimates(): PendingEstimate[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM pending_estimates ORDER BY at_iso ASC, created_at ASC'
  );
  return rows.map(rowToPendingEstimate).filter((p): p is PendingEstimate => p !== null);
}

/** Inserts a row, or rewrites it in place when the id is already queued. */
export function dbSavePendingEstimate(p: PendingEstimate): void {
  db.runSync(
    `INSERT OR REPLACE INTO pending_estimates
       (id, description, slot, at_iso, meal_plan_entry_id, context, status, estimate, estimated_at, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      p.id,
      p.description,
      p.slot,
      p.atISO,
      p.mealPlanEntryId,
      JSON.stringify(p.context),
      p.status,
      p.estimate ? JSON.stringify(p.estimate) : null,
      p.estimatedAtISO,
      p.error,
      p.createdAt,
    ]
  );
}

export function dbDeletePendingEstimate(id: string): void {
  db.runSync('DELETE FROM pending_estimates WHERE id = ?', [id]);
}

// ─── Pending recipe estimates ────────────────────────────────────────────────

/**
 * A queued recipe estimate back out of its row. A `ready` row whose estimate
 * won't parse reads as `waiting` again, the call `rowToPendingEstimate` makes.
 */
function rowToPendingRecipeEstimate(row: Record<string, unknown>): PendingRecipeEstimate | null {
  const recipeId = typeof row.recipe_id === 'string' ? row.recipe_id : '';
  const estimateKey = typeof row.estimate_key === 'string' ? row.estimate_key : '';
  const title = typeof row.title === 'string' ? row.title : '';
  if (!recipeId || !estimateKey) return null;

  let lines: string[] = [];
  try {
    const parsed = JSON.parse((row.lines as string) ?? '[]');
    if (Array.isArray(parsed)) lines = parsed.filter((l): l is string => typeof l === 'string');
  } catch {
    // Fall through: no lines cannot be asked about.
  }
  if (lines.length === 0) return null;

  let estimate: PendingRecipeEstimate['estimate'] = null;
  if (typeof row.estimate === 'string' && row.estimate) {
    try {
      const parsed = JSON.parse(row.estimate);
      if (parsed && typeof parsed === 'object' && parsed.amounts && typeof parsed.amounts === 'object') estimate = parsed;
    } catch {
      // Falls through to the status check below.
    }
  }
  let status: PendingRecipeEstimate['status'] = row.status === 'ready' || row.status === 'failed' ? row.status : 'waiting';
  if (status === 'ready' && !estimate) status = 'waiting';

  return {
    recipeId,
    estimateKey,
    title,
    servings: typeof row.servings === 'number' && Number.isFinite(row.servings) ? row.servings : null,
    lines,
    status,
    estimate: status === 'ready' ? estimate : null,
    error: typeof row.error === 'string' ? row.error : null,
    createdAt: row.created_at as string,
  };
}

export function dbGetPendingRecipeEstimates(): PendingRecipeEstimate[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM pending_recipe_estimates ORDER BY created_at ASC');
  return rows.map(rowToPendingRecipeEstimate).filter((p): p is PendingRecipeEstimate => p !== null);
}

/** Inserts a row, or replaces the recipe's existing one. */
export function dbSavePendingRecipeEstimate(p: PendingRecipeEstimate): void {
  db.runSync(
    `INSERT OR REPLACE INTO pending_recipe_estimates
       (recipe_id, estimate_key, title, servings, lines, status, estimate, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      p.recipeId,
      p.estimateKey,
      p.title,
      p.servings,
      JSON.stringify(p.lines),
      p.status,
      p.estimate ? JSON.stringify(p.estimate) : null,
      p.error,
      p.createdAt,
    ]
  );
}

export function dbDeletePendingRecipeEstimate(recipeId: string): void {
  db.runSync('DELETE FROM pending_recipe_estimates WHERE recipe_id = ?', [recipeId]);
}

export function dbGetMealPlanEntry(id: string): MealPlanEntry | null {
  const row = db.getFirstSync<Record<string, unknown>>(
    'SELECT * FROM meal_plan_entries WHERE id = ?',
    [id]
  );
  return row ? rowToMealPlanEntry(row) : null;
}

/**
 * The entries between two `YYYY-MM-DD` day keys, both ends inclusive.
 *
 * Range-scoped rather than a wholesale read on purpose — the screen only ever
 * shows a week, and `enableScreens(false)` means a blurred MealPlanScreen stays
 * mounted and re-renders on every store change (see the note in CLAUDE.md), so
 * the smaller the thing it holds the better. The keys sort lexically, which is
 * the whole reason the day key is stored zero-padded.
 */
export function dbGetMealPlanEntries(startKey: string, endKey: string): MealPlanEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    `SELECT * FROM meal_plan_entries WHERE date >= ? AND date <= ?
     ORDER BY date ASC, sort_order ASC, created_at ASC`,
    [startKey, endKey]
  );
  return rows.map(rowToMealPlanEntry);
}

/**
 * Every entry planned from one recipe, whatever its date.
 *
 * Not range-scoped, unlike `dbGetMealPlanEntries`, because what reads it is a
 * change to the recipe itself (a rename retitles these entries, a delete
 * reconciles their tasks), and the entries that change has to reach are
 * exactly the ones outside the week on screen. The purge horizon bounds it
 * anyway.
 */
export function dbGetMealPlanEntriesForRecipe(recipeId: string): MealPlanEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    `SELECT * FROM meal_plan_entries WHERE recipe_id = ?
     ORDER BY date ASC, sort_order ASC, created_at ASC`,
    [recipeId]
  );
  return rows.map(rowToMealPlanEntry);
}

/**
 * Every entry planned from one leftover, whatever its date.
 *
 * Not range-scoped, for `dbGetMealPlanEntriesForRecipe`'s reason: what reads it
 * is the leftover's own use-up task (`plannedMealRowFor`, #2932), which asks
 * whether any meal is going to eat the container, and that meal is rarely in
 * the week the Meal Plan screen has loaded.
 */
export function dbGetMealPlanEntriesForLeftover(leftoverId: string): MealPlanEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    `SELECT * FROM meal_plan_entries WHERE leftover_id = ?
     ORDER BY date ASC, sort_order ASC, created_at ASC`,
    [leftoverId]
  );
  return rows.map(rowToMealPlanEntry);
}

export function dbInsertMealPlanEntry(entry: MealPlanEntry): void {
  db.runSync(
    `INSERT INTO meal_plan_entries (id, date, slot, recipe_id, title, sort_order, created_at, cooked_at, leftover_id, recipe_choices, recipe_overrides, recipe_scale, cook_task, shop_task, log_meal, calendar_event_id, thaw_task, calendar_event_external_id, item_picks)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      entry.id, entry.date, entry.slot, entry.recipeId ?? null,
      entry.title, entry.sortOrder, entry.createdAt, entry.cookedAt ?? null,
      entry.leftoverId ?? null, JSON.stringify(entry.recipeChoices ?? []),
      JSON.stringify(entry.recipeOverrides ?? []),
      normalizeScale(entry.recipeScale),
      entry.cookTask === null || entry.cookTask === undefined ? null : (entry.cookTask ? 1 : 0),
      entry.shopTask === null || entry.shopTask === undefined ? null : (entry.shopTask ? 1 : 0),
      entry.logMeal === null || entry.logMeal === undefined ? null : (entry.logMeal ? 1 : 0),
      entry.calendarEventId ?? null,
      entry.thawTask === null || entry.thawTask === undefined ? null : (entry.thawTask ? 1 : 0),
      entry.calendarEventExternalId ?? null,
      JSON.stringify(entry.itemPicks ?? []),
    ]
  );
}

export function dbUpdateMealPlanEntry(entry: MealPlanEntry): void {
  db.runSync(
    `UPDATE meal_plan_entries SET date=?, slot=?, recipe_id=?, title=?, sort_order=?, cooked_at=?, leftover_id=?, recipe_choices=?, recipe_overrides=?, recipe_scale=?, cook_task=?, shop_task=?, log_meal=?, calendar_event_id=?, thaw_task=?, calendar_event_external_id=?, item_picks=? WHERE id=?`,
    [
      entry.date, entry.slot, entry.recipeId ?? null, entry.title, entry.sortOrder,
      entry.cookedAt ?? null, entry.leftoverId ?? null,
      JSON.stringify(entry.recipeChoices ?? []), JSON.stringify(entry.recipeOverrides ?? []),
      normalizeScale(entry.recipeScale),
      entry.cookTask === null || entry.cookTask === undefined ? null : (entry.cookTask ? 1 : 0),
      entry.shopTask === null || entry.shopTask === undefined ? null : (entry.shopTask ? 1 : 0),
      entry.logMeal === null || entry.logMeal === undefined ? null : (entry.logMeal ? 1 : 0),
      entry.calendarEventId ?? null,
      entry.thawTask === null || entry.thawTask === undefined ? null : (entry.thawTask ? 1 : 0),
      entry.calendarEventExternalId ?? null,
      JSON.stringify(entry.itemPicks ?? []),
      entry.id,
    ]
  );
}

export function dbDeleteMealPlanEntry(id: string): void {
  db.runSync('DELETE FROM meal_plan_entries WHERE id = ?', [id]);
}

function rowToWeekPoolEntry(row: Record<string, unknown>): WeekPoolEntry {
  return {
    id: row.id as string,
    weekStart: row.week_start as string,
    recipeId: (row.recipe_id as string) ?? null,
    title: (row.title as string) ?? '',
    sortOrder: (row.sort_order as number) ?? 0,
    createdAt: row.created_at as string,
  };
}

/** Every week's pool (the store holds all of them; see `useMealPlanStore.pool`). */
export function dbGetAllWeekPoolEntries(): WeekPoolEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM week_pool_entries ORDER BY week_start ASC, sort_order ASC, created_at ASC'
  );
  return rows.map(rowToWeekPoolEntry);
}

/** One week's pool, in the order the person arranged it. */
export function dbGetWeekPoolEntries(weekStart: string): WeekPoolEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM week_pool_entries WHERE week_start = ? ORDER BY sort_order ASC, created_at ASC',
    [weekStart]
  );
  return rows.map(rowToWeekPoolEntry);
}

/** Every pool meal naming a recipe, whatever its week (a rename or delete has to reach them all). */
export function dbGetWeekPoolEntriesForRecipe(recipeId: string): WeekPoolEntry[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM week_pool_entries WHERE recipe_id = ? ORDER BY week_start ASC, sort_order ASC',
    [recipeId]
  );
  return rows.map(rowToWeekPoolEntry);
}

export function dbGetWeekPoolEntry(id: string): WeekPoolEntry | null {
  const row = db.getFirstSync<Record<string, unknown>>(
    'SELECT * FROM week_pool_entries WHERE id = ?',
    [id]
  );
  return row ? rowToWeekPoolEntry(row) : null;
}

export function dbInsertWeekPoolEntry(entry: WeekPoolEntry): void {
  db.runSync(
    `INSERT OR REPLACE INTO week_pool_entries (id, week_start, recipe_id, title, sort_order, created_at)
     VALUES (?,?,?,?,?,?)`,
    [entry.id, entry.weekStart, entry.recipeId, entry.title, entry.sortOrder, entry.createdAt]
  );
}

export function dbUpdateWeekPoolEntry(id: string, patch: Partial<Pick<WeekPoolEntry, 'weekStart' | 'title' | 'sortOrder'>>): void {
  const sets: string[] = [];
  const vals: (string | number)[] = [];
  if (patch.weekStart !== undefined) { sets.push('week_start = ?'); vals.push(patch.weekStart); }
  if (patch.title !== undefined) { sets.push('title = ?'); vals.push(patch.title); }
  if (patch.sortOrder !== undefined) { sets.push('sort_order = ?'); vals.push(patch.sortOrder); }
  if (sets.length === 0) return;
  db.runSync(`UPDATE week_pool_entries SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
}

export function dbDeleteWeekPoolEntry(id: string): void {
  db.runSync('DELETE FROM week_pool_entries WHERE id = ?', [id]);
}

function rowToMealSkip(row: Record<string, unknown>): MealSkip {
  return {
    id: row.id as string,
    dayKey: row.day_key as string,
    slot: row.slot as MealSlot,
    createdAt: row.created_at as string,
  };
}

/** The skipped meals on or after `fromKey`, oldest first. */
export function dbGetMealSkipsSince(fromKey: string): MealSkip[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM meal_skips WHERE day_key >= ? ORDER BY day_key ASC',
    [fromKey]
  );
  return rows.map(rowToMealSkip);
}

/** The skipped meals from `startKey` to `endKey`, inclusive: the week the Meal plan has on screen. */
export function dbGetMealSkipsInRange(startKey: string, endKey: string): MealSkip[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM meal_skips WHERE day_key >= ? AND day_key <= ? ORDER BY day_key ASC',
    [startKey, endKey]
  );
  return rows.map(rowToMealSkip);
}

/** Replace rather than insert: the id is derived from the day and slot, so a second skip is the same row. */
export function dbInsertMealSkip(skip: MealSkip): void {
  db.runSync(
    'INSERT OR REPLACE INTO meal_skips (id, day_key, slot, created_at) VALUES (?, ?, ?, ?)',
    [skip.id, skip.dayKey, skip.slot, skip.createdAt]
  );
}

export function dbDeleteMealSkip(id: string): void {
  db.runSync('DELETE FROM meal_skips WHERE id = ?', [id]);
}

/** Drops the pool of every week that starts before `beforeKey`, returning how many went. */
export function dbPurgeOldWeekPoolEntries(beforeKey: string): number {
  return db.runSync('DELETE FROM week_pool_entries WHERE week_start < ?', [beforeKey]).changes ?? 0;
}

/**
 * Drops every entry before `beforeKey`, returning how many went.
 *
 * The horizon is not optional and not the user's to turn off (see
 * MEAL_PLAN_RETENTION_DAYS): planned meals are per-event rows, the one growth
 * pattern the whole grocery model was designed around, and nothing else in this
 * feature ever deletes one.
 */
export function dbPurgeOldMealPlanEntries(beforeKey: string): number {
  return db.runSync('DELETE FROM meal_plan_entries WHERE date < ?', [beforeKey]).changes ?? 0;
}

// When "Add week to list" was last used, keyed by the week's start day key —
// a stamp, not a lock, so the week header can say "Added to list on Sunday"
// without that ever blocking a second, deliberate add (someone remembering the
// mushrooms after the fact is a real action, not a mistake to guard against).
// A settings-JSON map like grocery_aisle_order rather than a column on
// anything, since it names a week rather than a row. Bounded the same way
// entries are: useMealPlanStore.purgeOldEntries drops keys past the same
// horizon, so this can't grow forever the way the map that inspired the
// pattern (grocery_aisle_order) doesn't need to.
export function dbGetMealPlanAddedToList(): Record<string, string> {
  const val = dbGetSetting('meal_plan_added_to_list');
  if (!val) return {};
  try {
    const parsed = JSON.parse(val) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export function dbSetMealPlanAddedToList(map: Record<string, string>): void {
  dbSetSetting('meal_plan_added_to_list', JSON.stringify(map));
}

// ─── Leftovers ──────────────────────────────────────────────────────────────

function rowToLeftover(row: Record<string, unknown>): Leftover {
  const finishedAt = (row.finished_at as string) ?? null;
  const outcome = row.outcome as string | null;
  return {
    id: row.id as string,
    title: (row.title as string) ?? '',
    recipeId: (row.recipe_id as string) ?? null,
    sourceEntryId: (row.source_entry_id as string) ?? null,
    storedAt: row.stored_at as string,
    keepUntil: row.keep_until as string,
    finishedAt,
    // The two columns are one fact, so the mapper enforces the invariant the
    // type states rather than trusting a restored backup with it: an outcome
    // with no instant would render as closed out while every "is it live" read
    // said otherwise, and a stamp with no outcome would leave the row unable to
    // say which ending it got. `eaten` is the honest guess for the latter —
    // "tossed" is a claim about waste this row has no evidence for.
    outcome: finishedAt
      ? (outcome === 'tossed' ? 'tossed' : 'eaten')
      : null,
    createdAt: row.created_at as string,
    frozenAt: (row.frozen_at as string) ?? null,
    weightG: (row.weight_g as number) ?? null,
    nutrition: parseFoodNutrition(row.nutrition as string | null),
    useUpTask: row.use_up_task === null || row.use_up_task === undefined
      ? null
      : Boolean(row.use_up_task),
  };
}

/**
 * Every leftover, live and closed out.
 *
 * Wholesale rather than range-scoped, unlike the meal plan: the live set is what
 * the nudge counts and it's bounded by what fits in a fridge, while the closed
 * ones are bounded by LEFTOVER_RETENTION_DAYS. There is no window to scope it
 * *to* — "what's in the fridge right now" isn't a week.
 */
export function dbGetAllLeftovers(): Leftover[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM leftovers ORDER BY keep_until ASC, stored_at ASC'
  );
  return rows.map(rowToLeftover);
}

export function dbInsertLeftover(leftover: Leftover): void {
  db.runSync(
    `INSERT INTO leftovers (id, title, recipe_id, source_entry_id, stored_at, keep_until, finished_at, outcome, created_at, frozen_at, use_up_task, weight_g, nutrition)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      leftover.id, leftover.title, leftover.recipeId ?? null, leftover.sourceEntryId ?? null,
      leftover.storedAt, leftover.keepUntil, leftover.finishedAt ?? null,
      leftover.outcome ?? null, leftover.createdAt, leftover.frozenAt ?? null,
      leftover.useUpTask === null || leftover.useUpTask === undefined ? null : (leftover.useUpTask ? 1 : 0),
      leftover.weightG ?? null,
      serializeFoodNutrition(leftover.nutrition ?? null),
    ]
  );
}

export function dbUpdateLeftover(leftover: Leftover): void {
  db.runSync(
    `UPDATE leftovers SET title=?, recipe_id=?, source_entry_id=?, stored_at=?, keep_until=?, finished_at=?, outcome=?, frozen_at=?, use_up_task=?, weight_g=?, nutrition=? WHERE id=?`,
    [
      leftover.title, leftover.recipeId ?? null, leftover.sourceEntryId ?? null,
      leftover.storedAt, leftover.keepUntil, leftover.finishedAt ?? null,
      leftover.outcome ?? null, leftover.frozenAt ?? null,
      leftover.useUpTask === null || leftover.useUpTask === undefined ? null : (leftover.useUpTask ? 1 : 0),
      leftover.weightG ?? null,
      serializeFoodNutrition(leftover.nutrition ?? null),
      leftover.id,
    ]
  );
}

/**
 * Deletes the row outright.
 *
 * **No cascade onto meal_plan_entries.leftover_id**, and that's the same call
 * recipe_id makes: the entries that ate it keep their captured `title`, so last
 * Tuesday still reads "Leftover chilli" after the container is long gone.
 * Readers resolve-or-shrug.
 */
export function dbDeleteLeftover(id: string): void {
  db.runSync('DELETE FROM leftovers WHERE id = ?', [id]);
}

/**
 * Drops leftovers closed out before `beforeIso`, returning how many went.
 *
 * `finished_at IS NOT NULL` is load-bearing, not a redundant guard next to the
 * comparison — a live row has a null stamp, and a null compares false either
 * way, but spelling it out is what makes it obvious at the call site that an
 * ancient un-closed container survives this. See LEFTOVER_RETENTION_DAYS.
 */
export function dbPurgeOldLeftovers(beforeIso: string): number {
  return db.runSync(
    'DELETE FROM leftovers WHERE finished_at IS NOT NULL AND finished_at < ?',
    [beforeIso]
  ).changes ?? 0;
}

// The store the last trip was finished at, used to preselect the next one. A
// scalar, so it's a settings key like grocery_aisle_order rather than a column
// on anything. Validated against live shops at read time by the store, because
// the shop it names can have been deleted since.
export function dbGetLastShopId(): string | null {
  // `|| null`, not `?? null`: clearing it writes an empty string (dbSetSetting
  // takes a string), and "" is not a shop id.
  return dbGetSetting('grocery_last_shop_id') || null;
}

export function dbSetLastShopId(id: string | null): void {
  dbSetSetting('grocery_last_shop_id', id ?? '');
}

// The trip happening right now — the store you're standing in, and when you
// said so. Two keys rather than one JSON blob, following vacationMode/
// vacationEnd, which is the same shape: a mode plus the stamp that ends it.
// They are only ever written together (startTrip/endTrip), and a read missing
// either half is no trip, so they can't drift into a half-state.
//
// Nothing here decides whether the trip is still live — utils/activeTrip.ts
// does, against the clock, so a trip left running when the app closed is over
// by the time anything asks. Restoring a month-old backup resurrects these two
// rows and that's fine for the same reason.
export function dbGetTripShopId(): string | null {
  return dbGetSetting('grocery_trip_shop_id') || null;
}

export function dbGetTripStartedAt(): string | null {
  return dbGetSetting('grocery_trip_started_at') || null;
}

/**
 * The ceiling for the trip in flight, in minor units, or null for no ceiling.
 *
 * A property of the trip rather than of the list, which is the whole point: a
 * list is what you mean to buy and a trip is one occasion of buying it, so the
 * budget goes out with the shop id and the start time and is cleared with
 * them. Stored beside those two rather than as a column for that reason.
 */
export function dbGetTripBudgetMinor(): number | null {
  const raw = dbGetSetting('grocery_trip_budget_minor');
  if (!raw) return null;
  const n = Number(raw);
  // Anything unreadable reads as no budget, the failure direction
  // `parseRetentionDays` picks for its own garbled value: a ceiling nobody set
  // is the safe wrong answer, where a ceiling invented out of a bad parse
  // would report somebody over a number they never typed.
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export function dbSetTrip(
  shopId: string | null, startedAt: string | null, budgetMinor: number | null = null,
): void {
  dbSetSetting('grocery_trip_shop_id', shopId ?? '');
  dbSetSetting('grocery_trip_started_at', startedAt ?? '');
  dbSetSetting('grocery_trip_budget_minor', budgetMinor === null ? '' : String(budgetMinor));
}

// ─── Projects ───────────────────────────────────────────────────────────────

/**
 * `Task.answerGate` out of its JSON column, or null for anything that isn't
 * one: no gate, a bad write, or a gate with nothing left to open on (which
 * would hide the task for every answer).
 */
function parseAnswerGate(raw: unknown): AnswerGate | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.taskId !== 'string' || !parsed.taskId) return null;
    const answers = parseStringList(JSON.stringify(parsed.answers ?? null));
    return answers.length > 0 ? { taskId: parsed.taskId, answers } : null;
  } catch {
    return null;
  }
}

/** A JSON array of strings, or empty for anything else: a missing column, a bad write. */
function parseStringList(raw: unknown): string[] {
  if (typeof raw !== 'string' || raw === '[]') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** A project's links, keeping only entries with a url. */
function parseProjectLinks(raw: unknown): ProjectLink[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(l => l && typeof l.url === 'string' && l.url.trim())
      .map(l => ({ id: String(l.id ?? l.url), label: typeof l.label === 'string' ? l.label : '', url: l.url }));
  } catch {
    return [];
  }
}

function rowToProject(row: Record<string, unknown>): Project {
  return {
    id: row.id as string,
    title: row.title as string,
    notes: row.notes as string,
    // target_start_date is deliberately not read: the field it backed had one
    // reader in its life and is gone (see Project.deadline). The column stays
    // on the table, unread and never written, the way task_groups.completed_at
    // does — dropping one costs a migration for every install and buys nothing.
    deadline: (row.target_end_date as string) ?? null,
    category: (row.category as string) ?? null,
    defaultTaskCategory: (row.default_task_category as string) ?? null,
    sortOrder: row.sort_order as number,
    archived: Boolean(row.archived),
    archivedAt: (row.archived_at as string) ?? null,
    completed: Boolean(row.completed),
    completedAt: (row.completed_at as string) ?? null,
    ongoing: Boolean(row.ongoing),
    createdAt: row.created_at as string,
    nudgeCadenceDays: (row.nudge_cadence_days as number | null) ?? DEFAULT_NUDGE_CADENCE_DAYS,
    autoSchedule: Boolean(row.auto_schedule),
    nudgeOptIn: Boolean(row.nudge_opt_in),
    weekendSource: Boolean(row.weekend_source),
    reviewDeclinedAt: (row.review_declined_at as string) ?? null,
    reviewedAt: (row.reviewed_at as string) ?? null,
    backfillDismissedFields: JSON.parse((row.backfill_dismissed_fields as string) ?? '[]') as string[],
    awayStart: (row.away_start as string) ?? null,
    awayEnd: (row.away_end as string) ?? null,
    awayPauses: Boolean(row.away_pauses),
    awayPauseDeclinedFor: (row.away_pause_declined_for as string) ?? null,
    awayListId: (row.away_list_id as string) ?? null,
    awayListDeclinedFor: (row.away_list_declined_for as string) ?? null,
    destination: (row.destination as string) ?? null,
    destinationLatitude: (row.destination_latitude as number | null) ?? null,
    destinationLongitude: (row.destination_longitude as number | null) ?? null,
    pausedUntil: (row.paused_until as string) ?? null,
    personIds: parseStringList(row.person_ids),
    links: parseProjectLinks(row.links),
    inOrder: row.in_order === 1,
    hideNextStep: row.hide_next_step === 1,
    groupOnToday: row.group_on_today === 1,
    list: row.is_list === 1,
    boardView: row.board_view === 1,
    eventDate: (row.event_date as string) ?? null,
    taskDefaults: parseTaskFieldDefaults(row.task_defaults),
  };
}

export function dbGetAllProjects(): Project[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM projects ORDER BY sort_order ASC');
  return rows.map(rowToProject);
}

export function dbInsertProject(project: Project): void {
  db.runSync(
    'INSERT INTO projects (id, title, notes, target_end_date, category, default_task_category, sort_order, archived, archived_at, completed, completed_at, ongoing, created_at, nudge_cadence_days, auto_schedule, nudge_opt_in, weekend_source, review_declined_at, reviewed_at, backfill_dismissed_fields, away_start, away_end, away_pauses, away_pause_declined_for, destination, away_list_id, away_list_declined_for, paused_until, person_ids, links, in_order, hide_next_step, event_date, task_defaults, destination_latitude, destination_longitude, group_on_today, is_list, board_view) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      project.id, project.title, project.notes, project.deadline,
      project.category, project.defaultTaskCategory, project.sortOrder, project.archived ? 1 : 0, project.archivedAt,
      project.completed ? 1 : 0, project.completedAt, project.ongoing ? 1 : 0, project.createdAt,
      project.nudgeCadenceDays, project.autoSchedule ? 1 : 0, project.nudgeOptIn ? 1 : 0,
      project.weekendSource ? 1 : 0,
      project.reviewDeclinedAt, project.reviewedAt, JSON.stringify(project.backfillDismissedFields),
      project.awayStart, project.awayEnd,
      project.awayPauses ? 1 : 0, project.awayPauseDeclinedFor, project.destination,
      project.awayListId, project.awayListDeclinedFor, project.pausedUntil,
      JSON.stringify(project.personIds ?? []), JSON.stringify(project.links ?? []), project.inOrder ? 1 : 0, project.hideNextStep ? 1 : 0,
      project.eventDate ?? null,
      serializeTaskFieldDefaults(project.taskDefaults),
      project.destinationLatitude ?? null, project.destinationLongitude ?? null,
      project.groupOnToday ? 1 : 0,
      project.list ? 1 : 0,
      project.boardView ? 1 : 0,
    ]
  );
}

export function dbUpdateProject(project: Project): void {
  db.runSync(
    'UPDATE projects SET title=?, notes=?, target_end_date=?, category=?, default_task_category=?, sort_order=?, archived=?, archived_at=?, completed=?, completed_at=?, ongoing=?, nudge_cadence_days=?, auto_schedule=?, nudge_opt_in=?, weekend_source=?, review_declined_at=?, reviewed_at=?, backfill_dismissed_fields=?, away_start=?, away_end=?, away_pauses=?, away_pause_declined_for=?, destination=?, away_list_id=?, away_list_declined_for=?, paused_until=?, person_ids=?, links=?, in_order=?, hide_next_step=?, event_date=?, task_defaults=?, destination_latitude=?, destination_longitude=?, group_on_today=?, is_list=?, board_view=? WHERE id=?',
    [
      project.title, project.notes, project.deadline,
      project.category, project.defaultTaskCategory, project.sortOrder, project.archived ? 1 : 0, project.archivedAt,
      project.completed ? 1 : 0, project.completedAt, project.ongoing ? 1 : 0,
      project.nudgeCadenceDays, project.autoSchedule ? 1 : 0, project.nudgeOptIn ? 1 : 0,
      project.weekendSource ? 1 : 0,
      project.reviewDeclinedAt, project.reviewedAt, JSON.stringify(project.backfillDismissedFields),
      project.awayStart, project.awayEnd,
      project.awayPauses ? 1 : 0, project.awayPauseDeclinedFor, project.destination,
      project.awayListId, project.awayListDeclinedFor, project.pausedUntil,
      JSON.stringify(project.personIds ?? []), JSON.stringify(project.links ?? []), project.inOrder ? 1 : 0, project.hideNextStep ? 1 : 0,
      project.eventDate ?? null,
      serializeTaskFieldDefaults(project.taskDefaults),
      project.destinationLatitude ?? null, project.destinationLongitude ?? null,
      project.groupOnToday ? 1 : 0,
      project.list ? 1 : 0,
      project.boardView ? 1 : 0,
      project.id,
    ]
  );
}

export function dbDeleteProject(id: string): void {
  db.runSync('DELETE FROM projects WHERE id = ?', [id]);
}

export function dbBatchUpdateProjectSortOrders(updates: { id: string; sortOrder: number }[]): void {
  withTransaction(() => {
    for (const { id, sortOrder } of updates) {
      db.runSync('UPDATE projects SET sort_order = ? WHERE id = ?', [sortOrder, id]);
    }
  });
}

// ─── People ──────────────────────────────────────────────────────────────────

function rowToPerson(row: Record<string, unknown>): Person {
  return {
    id: row.id as string,
    name: row.name as string,
    kind: (row.kind as 'individual' | 'business') || 'individual',
    nickname: (row.nickname as string) ?? '',
    notes: (row.notes as string) ?? '',
    sortOrder: row.sort_order as number,
    archived: Boolean(row.archived),
    archivedAt: (row.archived_at as string) ?? null,
    createdAt: row.created_at as string,
    birthdayMonth: (row.birthday_month as number | null) ?? null,
    birthdayDay: (row.birthday_day as number | null) ?? null,
    birthYear: (row.birth_year as number | null) ?? null,
    birthdayTaskOptOut: Boolean(row.birthday_task_opt_out),
    birthdayGiftTaskOptOut: Boolean(row.birthday_gift_task_opt_out),
    phoneNumber: (row.phone_number as string) ?? null,
    email: (row.email as string) ?? null,
    linkUrl: (row.link_url as string) ?? null,
    cadenceDays: (row.cadence_days as number) ?? 0,
    nudgeOptIn: Boolean(row.nudge_opt_in),
    cadenceSetAt: (row.cadence_set_at as string) ?? null,
    reachOutDeclinedAt: (row.reach_out_declined_at as string) ?? null,
    reachOutOfferDeclinedAt: (row.reach_out_offer_declined_at as string) ?? null,
    askAbout: (row.ask_about as string) ?? '',
    backfillDismissedFields: JSON.parse((row.backfill_dismissed_fields as string) ?? '[]') as string[],
    groupId: (row.group_id as string) ?? null,
    location: (row.location as string) ?? null,
    faxNumber: (row.fax_number as string) ?? null,
    address: (row.address as string) ?? null,
    pinned: Boolean(row.pinned),
    dates: parsePersonDates(row.dates),
  };
}

/** Person.dates off its JSON column, dropping anything that isn't a whole date. */
function parsePersonDates(raw: unknown): PersonDate[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is PersonDate =>
      !!d && typeof d.id === 'string' && typeof d.label === 'string'
      && Number.isInteger(d.month) && Number.isInteger(d.day));
  } catch {
    return [];
  }
}

export function dbGetAllPeople(): Person[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM people ORDER BY sort_order ASC, name ASC');
  return rows.map(rowToPerson);
}

export function dbInsertPerson(person: Person): void {
  db.runSync(
    `INSERT INTO people (
      id, name, kind, nickname, notes, sort_order, archived, archived_at, created_at,
      birthday_month, birthday_day, birth_year, birthday_task_opt_out, birthday_gift_task_opt_out,
      phone_number, email, link_url, cadence_days, nudge_opt_in, cadence_set_at, reach_out_declined_at,
      reach_out_offer_declined_at, ask_about,
      backfill_dismissed_fields, group_id, location, fax_number, address, pinned, dates
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      person.id, person.name, person.kind, person.nickname, person.notes, person.sortOrder,
      person.archived ? 1 : 0, person.archivedAt, person.createdAt,
      person.birthdayMonth, person.birthdayDay, person.birthYear,
      person.birthdayTaskOptOut ? 1 : 0,
      person.birthdayGiftTaskOptOut ? 1 : 0,
      person.phoneNumber, person.email, person.linkUrl,
      person.cadenceDays, person.nudgeOptIn ? 1 : 0, person.cadenceSetAt, person.reachOutDeclinedAt,
      person.reachOutOfferDeclinedAt, person.askAbout,
      JSON.stringify(person.backfillDismissedFields),
      person.groupId,
      person.location,
      person.faxNumber,
      person.address,
      person.pinned ? 1 : 0,
      JSON.stringify(person.dates ?? []),
    ]
  );
}

export function dbUpdatePerson(person: Person): void {
  db.runSync(
    `UPDATE people SET
      name=?, kind=?, nickname=?, notes=?, sort_order=?, archived=?, archived_at=?,
      birthday_month=?, birthday_day=?, birth_year=?, birthday_task_opt_out=?, birthday_gift_task_opt_out=?,
      phone_number=?, email=?, link_url=?, cadence_days=?, nudge_opt_in=?, cadence_set_at=?, reach_out_declined_at=?,
      reach_out_offer_declined_at=?, ask_about=?,
      backfill_dismissed_fields=?, group_id=?, location=?, fax_number=?, address=?, pinned=?, dates=?
    WHERE id=?`,
    [
      person.name, person.kind, person.nickname, person.notes, person.sortOrder,
      person.archived ? 1 : 0, person.archivedAt,
      person.birthdayMonth, person.birthdayDay, person.birthYear,
      person.birthdayTaskOptOut ? 1 : 0,
      person.birthdayGiftTaskOptOut ? 1 : 0,
      person.phoneNumber, person.email, person.linkUrl,
      person.cadenceDays, person.nudgeOptIn ? 1 : 0, person.cadenceSetAt, person.reachOutDeclinedAt,
      person.reachOutOfferDeclinedAt, person.askAbout,
      JSON.stringify(person.backfillDismissedFields),
      person.groupId,
      person.location,
      person.faxNumber,
      person.address,
      person.pinned ? 1 : 0,
      JSON.stringify(person.dates ?? []),
      person.id,
    ]
  );
}

export function dbDeletePerson(id: string): void {
  db.runSync('DELETE FROM people WHERE id = ?', [id]);
}

export function dbBatchUpdatePersonSortOrders(updates: { id: string; sortOrder: number }[]): void {
  withTransaction(() => {
    for (const { id, sortOrder } of updates) {
      db.runSync('UPDATE people SET sort_order = ? WHERE id = ?', [sortOrder, id]);
    }
  });
}

// ─── Person groups ───────────────────────────────────────────────────────────

function rowToPersonGroup(row: Record<string, unknown>): PersonGroup {
  return {
    id: row.id as string,
    name: row.name as string,
    sortOrder: row.sort_order as number,
    createdAt: row.created_at as string,
    catchUpSeparately: row.catch_up_separately === 1,
  };
}

export function dbGetAllPersonGroups(): PersonGroup[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM person_groups ORDER BY sort_order ASC');
  return rows.map(rowToPersonGroup);
}

export function dbInsertPersonGroup(group: PersonGroup): void {
  db.runSync(
    'INSERT INTO person_groups (id, name, sort_order, created_at, catch_up_separately) VALUES (?,?,?,?,?)',
    [group.id, group.name, group.sortOrder, group.createdAt, group.catchUpSeparately ? 1 : 0]
  );
}

export function dbUpdatePersonGroup(group: PersonGroup): void {
  db.runSync(
    'UPDATE person_groups SET name=?, sort_order=?, catch_up_separately=? WHERE id=?',
    [group.name, group.sortOrder, group.catchUpSeparately ? 1 : 0, group.id]
  );
}

export function dbDeletePersonGroup(id: string): void {
  db.runSync('DELETE FROM person_groups WHERE id = ?', [id]);
}

export function dbBatchUpdatePersonGroupSortOrders(updates: { id: string; sortOrder: number }[]): void {
  withTransaction(() => {
    for (const { id, sortOrder } of updates) {
      db.runSync('UPDATE person_groups SET sort_order = ? WHERE id = ?', [sortOrder, id]);
    }
  });
}

// ─── Templates ────────────────────────────────────────────────────────────────

function parseTemplateItems(raw: unknown): TemplateItem[] {
  try {
    const parsed = JSON.parse((raw as string) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeTemplateItem);
  } catch {
    return [];
  }
}

function parseItemGroups(raw: unknown): TemplateItemGroup[] {
  try {
    const parsed = JSON.parse((raw as string) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map((g: Partial<TemplateItemGroup>) => ({
      id: g.id ?? '',
      title: g.title ?? '',
      sortOrder: g.sortOrder ?? 0,
      // Dropped here until now, so a section saved as a checklist came back
      // ordinary after any reload (and was rewritten that way on the next edit).
      ...(g.checklist ? { checklist: true } : {}),
    }));
  } catch {
    return [];
  }
}

function rowToTemplate(row: Record<string, unknown>): TaskTemplate {
  return {
    id: row.id as string,
    name: row.name as string,
    items: parseTemplateItems(row.items),
    itemGroups: parseItemGroups(row.item_groups),
    questions: parseTemplateQuestions(row.questions),
    createdAt: row.created_at as string,
    sortOrder: row.sort_order as number,
    category: (row.category as string) ?? null,
    applyContainer: parseApplyContainer(row.apply_container),
    schedule: parseTemplateSchedule(row.schedule),
    scheduleLastFiredKey: (row.schedule_last_fired_key as string) ?? null,
    anchorsAreAway: Boolean(row.anchors_are_away),
    list: row.is_list === 1,
  };
}

/**
 * Tolerates a null (pre-migration row), malformed JSON, and a frequency from a
 * newer app version — same contract as parseTemplateItems above.
 *
 * A schedule that can't be read comes back null rather than as a repaired
 * default: this is the field that makes the app write tasks unattended, and
 * guessing a frequency for a blob we couldn't parse is how a template starts
 * firing on a day nobody picked. Null means the template still applies fine by
 * hand, which is the safe half of the feature.
 */
function parseTemplateSchedule(raw: unknown): TemplateSchedule | null {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TemplateSchedule>;
    if (!parsed || typeof parsed !== 'object') return null;
    const frequency = parsed.frequency;
    if (frequency !== 'weekly' && frequency !== 'monthly' && frequency !== 'yearly') return null;
    return {
      frequency,
      weekday: typeof parsed.weekday === 'number' ? parsed.weekday : 0,
      monthDay: typeof parsed.monthDay === 'number' ? parsed.monthDay : 1,
      month: typeof parsed.month === 'number' ? parsed.month : 1,
      time: typeof parsed.time === 'string' ? parsed.time : '09:00',
      anchorSpanDays: typeof parsed.anchorSpanDays === 'number' ? parsed.anchorSpanDays : null,
    };
  } catch {
    return null;
  }
}

/** Tolerates a null (pre-migration row), malformed JSON and unknown fields, same as parseTemplateItems above. */
function parseTemplateQuestions(raw: unknown): TemplateQuestion[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeTemplateQuestion) : [];
  } catch {
    return [];
  }
}

/** Tolerates a null (pre-migration row) or an unknown value from a newer app version, same as parseTimeSegments. */
function parseApplyContainer(raw: unknown): TemplateContainer {
  return raw === 'none' || raw === 'project' || raw === 'task' ? raw : 'stack';
}

export function dbGetAllTemplates(): TaskTemplate[] {
  const rows = db.getAllSync<Record<string, unknown>>(
    'SELECT * FROM templates ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map(rowToTemplate);
}

export function dbInsertTemplate(template: TaskTemplate): void {
  db.runSync(
    'INSERT INTO templates (id, name, items, item_groups, questions, created_at, sort_order, category, apply_container, schedule, schedule_last_fired_key, anchors_are_away, is_list) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [template.id, template.name, JSON.stringify(template.items), JSON.stringify(template.itemGroups), JSON.stringify(template.questions), template.createdAt, template.sortOrder, template.category, template.applyContainer, template.schedule ? JSON.stringify(template.schedule) : null, template.scheduleLastFiredKey, template.anchorsAreAway ? 1 : 0, template.list ? 1 : 0]
  );
}

export function dbUpdateTemplate(template: TaskTemplate): void {
  db.runSync(
    'UPDATE templates SET name = ?, items = ?, item_groups = ?, questions = ?, sort_order = ?, category = ?, apply_container = ?, schedule = ?, schedule_last_fired_key = ?, anchors_are_away = ?, is_list = ? WHERE id = ?',
    [template.name, JSON.stringify(template.items), JSON.stringify(template.itemGroups), JSON.stringify(template.questions), template.sortOrder, template.category, template.applyContainer, template.schedule ? JSON.stringify(template.schedule) : null, template.scheduleLastFiredKey, template.anchorsAreAway ? 1 : 0, template.list ? 1 : 0, template.id]
  );
}

export function dbDeleteTemplate(id: string): void {
  db.runSync('DELETE FROM templates WHERE id = ?', [id]);
}

// ─── Template Categories ────────────────────────────────────────────────────

function rowToTemplateCategory(row: Record<string, unknown>): TemplateCategory {
  return {
    id: row.id as string,
    name: row.name as string,
    sortOrder: row.sort_order as number,
  };
}

export function dbGetAllTemplateCategories(): TemplateCategory[] {
  const rows = db.getAllSync<Record<string, unknown>>('SELECT * FROM template_categories ORDER BY sort_order ASC, name ASC');
  return rows.map(rowToTemplateCategory);
}

export function dbInsertTemplateCategory(name: string): TemplateCategory {
  const id = generateId();
  const maxOrder = db.getFirstSync<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM template_categories')?.m ?? 0;
  const sortOrder = maxOrder + 1;
  db.runSync('INSERT INTO template_categories (id, name, sort_order) VALUES (?, ?, ?)', [id, name, sortOrder]);
  return { id, name, sortOrder };
}
