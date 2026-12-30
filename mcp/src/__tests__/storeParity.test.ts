/**
 * The app's task store and this server write the same rows for the same action.
 *
 * The server can't run `useTaskStore` in Node, so `replica.ts` has its own copy of what completing,
 * missing, skipping, reopening, archiving and deleting a task write, and of deleting or renaming a
 * category or tag. A record added to one side and forgotten on the other shows up as nothing on
 * screen: coins not paid, a dose not logged, a meal not marked cooked. So this runs each action
 * through both, on the same copy of the demo data, and compares every table.
 *
 * What differs on purpose is in `DELIBERATE`, each with its reason, and an entry nothing needs any
 * more fails too. When a comparison fails: put the write in a function both sides call (`src/utils`),
 * or add the missing half. Only a difference somebody decided on goes in the list, or one waiting for
 * a decision, marked "Open question".
 */
import { mkdtempSync, copyFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Task } from '../../../src/types';
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';

// ---- the two sides ----------------------------------------------------------

/** What `openDatabaseSync` hands out: the app's database first, then the server's copy of it. */
let mockHandle: ShimDatabase;
jest.mock('expo-sqlite', () => ({ openDatabaseSync: () => mockHandle, deleteDatabaseSync: () => {} }));

/** Every store as it is made, so each case can start from the same memory as well as the same rows. */
const mockStores: { getState: () => object; getInitialState: () => object; setState: (state: object, replace: true) => void }[] = [];
jest.mock('zustand', () => {
  const zustand = jest.requireActual('zustand');
  const make = (init: unknown) => { const store = zustand.create(init); mockStores.push(store); return store; };
  return { ...zustand, create: (init?: unknown) => (init ? make(init) : make) };
});

// What the app's store reaches on the phone and this test has no use for: notifications, alarms, the
// calendar, Health, and the stores that read them. The server loads none of these.
jest.mock('../../../src/utils/notifications', () => new Proxy({ __esModule: true } as Record<string | symbol, unknown>, {
  get: (made, name) => (name in made ? made[name] : (made[name] = jest.fn(() => Promise.resolve()))),
}));
jest.mock('../../../src/utils/checkInRecording', () => ({ cancelCheckInFor: jest.fn() }));
jest.mock('../../../src/utils/alarmSoundDevice', () => ({
  pickSoundFile: jest.fn(), installImportedSound: jest.fn().mockResolvedValue(false), removeImportedSound: jest.fn(),
}));
jest.mock('../../../src/utils/alarmSchedule', () => ({
  syncAlarmToDevice: jest.fn().mockResolvedValue(false), removeAlarmFromDevice: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../src/utils/calendarSync', () => ({ deleteCalendarEvent: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../../src/utils/deadlineCalendarSync', () => ({
  syncDeadlineEvent: jest.fn().mockResolvedValue({ eventId: null, externalId: null }),
}));
jest.mock('../../../src/utils/healthBridge', () => ({ healthBridge: () => null, isHealthSupported: () => false }));
jest.mock('../../../src/store/useCalendarStore', () => ({
  useCalendarStore: { getState: () => ({ events: [], pastEvents: [], gridEvents: [], loaded: false }), subscribe: jest.fn() },
}));
jest.mock('../../../src/store/useWeatherStore', () => ({
  useWeatherStore: { getState: () => ({ snapshot: null, snapshotDayKey: null, refreshing: false }) },
}));
jest.mock('../../../src/store/useScreenTimeStore', () => ({
  useScreenTimeStore: { getState: () => ({ crossings: [], refreshing: false, consume: () => {} }) },
}));
jest.mock('../../../src/store/useHealthStore', () => ({
  useHealthStore: { getState: () => ({ today: null, history: null, refreshing: false }) },
}));

// ---- what runs --------------------------------------------------------------

/** A Tuesday afternoon, so the day's tasks are due and none of tomorrow's are. */
const NOW = new Date(2026, 11, 22, 15, 0, 0);
/** A minute later than the data was made, so an id minted by an action can be told from one in the data. */
const ACTION_AT = new Date(NOW.getTime() + 60_000);

const isToday = (t: Task): boolean => t.dueDate !== null && new Date(t.dueDate).toDateString() === NOW.toDateString();

interface Subject { name: string; answer?: string }
/** A row for each kind of task that writes something of its own. The demo's first open row that fits is used. */
const FROM_THE_DEMO: (Subject & { pick: (t: Task) => boolean })[] = [
  { name: 'a one-off', pick: t => t.recurrenceType === 'none' && t.generatedKind === null && t.dueDate !== null && !t.pinned },
  { name: 'a repeat with a streak', pick: t => t.recurrenceType === 'weekly' && t.streakCount > 0 && t.targetCount === null && isToday(t) },
  { name: 'a repeat not due yet', pick: t => t.recurrenceType === 'weekly' && t.previousOccurrenceId !== null && !isToday(t) },
  { name: 'a repeat of every few hours, still locked', pick: t => t.recurrenceType === 'hours' && t.deferUntil !== null },
  { name: 'a repeat that ends', pick: t => t.recurrenceCount !== null },
  { name: 'a chain', pick: t => t.chainEnabled && t.generatedKind === null },
  { name: 'a daily target', pick: t => t.quotaPeriod === 'day' && t.coinsPerTap },
  { name: 'a weekly target', pick: t => t.quotaPeriod === 'week' && t.streakCountsUnits },
  { name: 'a rotation', pick: t => t.rotationEnabled },
  { name: 'a repeat that adds another task', pick: t => t.followUpTaskEveryN !== null },
  { name: 'one date of a set', pick: t => t.seriesId !== null },
  { name: 'the first step of a meal', pick: t => t.generatedKind === 'mealSlot' && isToday(t) && t.chainIndex === 0 },
  { name: 'a meal on a later day', pick: t => t.generatedKind === 'mealSlot' && !isToday(t) && t.chainItems.length === 1 },
  { name: 'a meal to log', pick: t => t.generatedKind === 'mealLogNudge' },
  { name: 'a mission', pick: t => t.mission != null },
  { name: 'a record task', pick: t => t.generatedKind === 'weighIn' },
  { name: 'a medication with extras', pick: t => (t.medicationExtras ?? []).length > 0 },
  { name: 'a saved meal', pick: t => t.logSavedMealId != null },
  { name: 'a supply', pick: t => t.supplyCount !== null && isToday(t) },
  { name: 'an order for a supply', pick: t => t.generatedKind === 'supplyReorder', answer: '30' },
  { name: 'a catch-up', pick: t => t.generatedKind === 'reachOut', answer: 'Had lunch' },
  { name: 'a question', pick: t => t.deliverableKind === 'choice' && t.deliverableValue === null, answer: 'Yes' },
  { name: 'a block offer', pick: t => t.generatedKind === 'blockOffer' },
];

/** And the ones it has no instance of, made through the store's own actions. */
const MADE_HERE: (Subject & { make: (store: () => TaskStore) => string })[] = [
  {
    name: 'a repeat of every few hours',
    make: store => store().addTask({ title: 'Take ibuprofen', recurrenceType: 'hours', recurrenceInterval: 6, recurrenceFromCompletion: true, medicationName: 'Ibuprofen', medicationAmount: 200, medicationUnit: 'mg' }).id,
  },
  {
    name: 'the last step of a meal',
    make: store => {
      const first = store().tasks.find(t => t.generatedKind === 'mealSlot' && isToday(t) && t.chainItems.length === 2 && !t.completed)!;
      store().completeTask(first.id);
      return store().tasks.find(t => t.previousOccurrenceId === first.id)!.id;
    },
  },
  {
    name: 'a record task already answered',
    make: store => {
      const log = store().tasks.find(t => t.generatedKind === 'moodLog' && !t.completed)!;
      store().updateTask(log.id, { generatedReadyAt: NOW.toISOString() });
      return log.id;
    },
  },
  {
    name: 'the last task of a project',
    make: store => store().addTask({ title: 'Hang the last shelf', projectId: projectStore().createProject('Shelves').id }).id,
  },
  {
    name: 'the dates of a trip',
    make: store => store().addTask({ title: 'Pick a day to leave', projectId: projectStore().createProject('Lisbon').id, deliverableKind: 'date', deliverableSetsAway: true }).id,
    answer: '2027-02-03',
  },
  {
    name: 'a task with a bounty',
    make: store => {
      const { id } = store().addTask({ title: 'Clear the attic', dueDate: NOW.toISOString() });
      store().postBounty(id);
      return id;
    },
  },
  {
    name: 'a task being timed',
    make: store => {
      const { id } = store().addTask({ title: 'Sort the photos' });
      store().startTimer(id);
      return id;
    },
  },
  {
    name: 'a repeat with a checklist',
    make: store => {
      const { id } = store().addTask({ title: 'Close the kitchen', dueDate: NOW.toISOString(), recurrenceType: 'daily' });
      store().completeTask(store().addSubtask(id, 'Wipe the counters').id);
      store().addSubtask(id, 'Start the dishwasher');
      return id;
    },
  },
  {
    name: 'a task another waits on',
    make: store => {
      const { id } = store().addTask({ title: 'Get the keys' });
      store().addTask({ title: 'Move the boxes', blockedById: id });
      return id;
    },
  },
];

/** Every place that names a category or a tag, pointed at one of each: a rename or a delete has to reach them all. */
const NAMED = { category: 'Home', tag: 'upkeep' };
function nameEverywhere(store: () => TaskStore): void {
  const { category, tag } = NAMED;
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useTaskGroupStore } = require('../../../src/store/useTaskGroupStore') as typeof import('../../../src/store/useTaskGroupStore');
  const { useTemplateStore } = require('../../../src/store/useTemplateStore') as typeof import('../../../src/store/useTemplateStore');
  const { useUnlockStore } = require('../../../src/store/useUnlockStore') as typeof import('../../../src/store/useUnlockStore');
  const { setGeneratedCategory } = require('../../../src/store/useCategoryStore') as typeof import('../../../src/store/useCategoryStore');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const s = settingsStore();
  const filed = <R extends object>(rules: R[]): R[] => rules.map((rule, i) => (i === 0 ? { ...rule, category } : rule));
  s.setTitleRules(s.titleRules.map((rule, i) => (i === 0 ? { ...rule, category, tags: [tag] } : rule)));
  s.setWeatherRules(filed(s.weatherRules));
  s.setScreenTimeRules(filed(s.screenTimeRules));
  s.setBlockOfferRules(filed(s.blockOfferRules));
  s.setHealthRules(filed(s.healthRules));
  s.setEventRules(filed(s.eventRules));
  const capture = { title: 'Chores', enabled: false, listId: null, confirmedListId: null, deleteAfterImport: false };
  s.setReminderCaptures([
    { ...capture, id: 'by-category', filing: { kind: 'category', category } }, { ...capture, id: 'by-tag', filing: { kind: 'tag', tag } },
  ]);
  s.setNewTaskDefaults({ category });
  s.setCalendarEventCategory(category);
  s.setCollapsedCategories([category]);
  s.setGeneratedTaskExtras('birthday', { tags: [tag], timeSegments: [], deliverableKind: null, deliverableOptions: [] });
  setGeneratedCategory('pantryCheck', category);
  projectStore().updateProject(projectStore().createProject('Repairs').id, { defaultTaskCategory: category });
  const groups = useTaskGroupStore.getState();
  groups.updateGroup(groups.createGroup('Filters', category).id, { tags: [tag] });
  const templates = useTemplateStore.getState();
  templates.addItem(templates.addTemplate('Spring cleaning').id, { title: 'Wash the windows', category, tags: [tag] });
  const [unlock] = useUnlockStore.getState().unlocks;
  useUnlockStore.getState().updateUnlock(unlock.id, { ignoreList: { categories: [category], stackIds: [], projectIds: [] } }, false);
  store().updateTask(store().addTask({ title: 'Bleed the radiators', recurrenceType: 'yearly' }).id, { seriesDefaults: { category, tags: [tag] } });
}

type TaskStore = ReturnType<typeof import('../../../src/store/useTaskStore').useTaskStore.getState>;
type Replica = ReturnType<typeof import('../replica').openReplica>;

/** The same action on each side. A server that refuses what the app does nothing for writes the same: nothing. */
interface Action {
  app: (store: TaskStore, id: string, answer: string | null) => void;
  mcp: (replica: Replica, id: string, answer: string | null) => void;
}
const REOPEN: Action = { app: (s, id) => s.uncompleteTask(id), mcp: (r, id) => { r.reopenTask(id); } };
const ON_A_TASK: Record<string, Action> = {
  complete: {
    app: (s, id, answer) => s.completeTask(id, { deliverableValue: answer }),
    mcp: (r, id, answer) => { r.completeTask(id, { deliverableValue: answer }); },
  },
  miss: { app: (s, id) => s.markMissed(id), mcp: (r, id) => { r.markMissed(id); } },
  'done by someone else': { app: (s, id) => s.completeTask(id, { byOther: true }), mcp: (r, id) => { r.markDoneByOther(id); } },
  skip: { app: (s, id) => s.skipNextRecurrence(id, { wholeChain: true }), mcp: (r, id) => { r.skipOccurrence(id); } },
  archive: { app: (s, id) => s.archiveTask(id), mcp: (r, id) => { r.setTaskArchived(id, true); } },
  delete: { app: (s, id) => s.deleteTask(id), mcp: (r, id) => { r.deleteTask(id); } },
};
/** Each of these is reopened afterwards, on both sides, and compared again. */
const THEN_REOPENED = ['complete', 'miss', 'done by someone else'];
const ON_A_CATEGORY: Record<string, Action> = {
  delete: { app: (s, name) => s.deleteCategory(name), mcp: (r, name) => { r.deleteCategory(name, null); } },
  rename: { app: (s, name) => { s.renameCategory(name, 'Zed'); }, mcp: (r, name) => { r.renameCategory(name, 'Zed'); } },
};
const ON_A_TAG: Record<string, Action> = {
  delete: { app: (s, tag) => s.deleteTag(tag), mcp: (r, tag) => { r.deleteTag(tag); } },
  rename: { app: (s, tag) => { s.renameTag(tag, 'zed'); }, mcp: (r, tag) => { r.renameTag(tag, 'zed'); } },
};
const SLIP: Action = { app: (s, id) => s.logSlip(id), mcp: (r, id) => { r.logSlip(id); } };

interface Case { id: string; answer: string | null; steps: { label: string; run: Action }[] }

// ---- reading what an action wrote -------------------------------------------

type Row = Record<string, unknown>;
/** What an action wrote, by table and key: a new row, only the changed columns of one there before, or null for a deleted one. */
type Written = Map<string, Row | null>;

/** Bookkeeping of the write itself, from SQLite's own clock and dice. */
const notCompared = (table: string): string[] => ['updated_at', 'deleted_at', ...(table === 'tally_changes' ? ['id', 'at'] : [])];
const minted = new RegExp(`\\b${ACTION_AT.getTime().toString(36)}[a-z0-9]{1,7}\\b`, 'g');

/** JSON as the app reads it: a key left out, null or false is the same setting. */
function readJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(readJson);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
    .filter(([, v]) => v !== null && v !== false).map(([k, v]) => [k, readJson(v)]));
}
function readRow(table: string, row: Row): Row {
  const skipped = notCompared(table);
  return Object.fromEntries(Object.entries(row).filter(([column]) => !skipped.includes(column)).map(([column, value]) => {
    if (typeof value !== 'string') return [column, value];
    const text = value.replace(minted, '<new id>');
    if (!/^[[{]/.test(text)) return [column, text];
    try { return [column, JSON.stringify(readJson(JSON.parse(text)))]; } catch { return [column, text]; }
  }));
}

interface Table { name: string; key: string[]; now: string; was: string }
/** One query a side, which is what keeps this quick: the rows of `mine` that `theirs` hasn't, or has differently. */
function changedRows(name: string, columns: string[], key: string[], mine: string, theirs: string): string {
  const differs = columns.map(c => `mine."${c}" IS NOT theirs."${c}"`).join(' OR ');
  return `SELECT mine.* FROM ${mine}."${name}" mine LEFT JOIN ${theirs}."${name}" theirs ON ${key.map(k => `mine."${k}" = theirs."${k}"`).join(' AND ')} WHERE ${differs}`;
}
const tablesOf = (db: ShimDatabase): Table[] =>
  db.getAllSync<{ name: string }>("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .map(({ name }) => {
      const info = db.getAllSync<{ name: string; pk: number }>(`PRAGMA main.table_info("${name}")`);
      const columns = info.map(c => c.name);
      const key = info.filter(c => c.pk > 0).map(c => c.name);
      if (key.length === 0) throw new Error(`${name} has no primary key to compare its rows by.`);
      return { name, key, now: changedRows(name, columns, key, 'main', 'before'), was: changedRows(name, columns, key, 'before', 'main') };
    });

/** What `db` holds that the data both sides started from (attached as `before`) doesn't. */
function writtenSince(db: ShimDatabase, tables: Table[]): Written {
  const written: Written = new Map();
  for (const { name, key, now: nowSql, was: wasSql } of tables) {
    const now = db.getAllSync<Row>(nowSql);
    const gone = db.getAllSync<Row>(wasSql);
    if (now.length === 0 && gone.length === 0) continue;
    const keyOf = (row: Row): string => key.map(k => String(row[k])).join('/');
    const before = new Map(gone.map(row => [keyOf(row), row]));
    const rows = now.map(row => ({ row, read: readRow(name, row) })).sort((a, b) => (JSON.stringify(a.read) < JSON.stringify(b.read) ? -1 : 1));
    let fresh = 0;
    for (const { row, read } of rows) {
      const old = before.get(keyOf(row));
      before.delete(keyOf(row));
      const was = old && readRow(name, old);
      const changed = was ? Object.fromEntries(Object.entries(read).filter(([column, value]) => value !== was[column])) : read;
      if (Object.keys(changed).length === 0) continue;
      const known = key.every(k => k in read) && !keyOf(read).includes('<new id>');
      const label = known ? keyOf(row) : `new row ${++fresh}`;
      written.set(`${name} ${label}`, changed);
    }
    for (const deleted of before.keys()) written.set(`${name} ${deleted}`, null);
  }
  return written;
}

// ---- running both sides -----------------------------------------------------

interface Outcome { written: Written; refused: string | null }
const outcomes = { app: new Map<string, Outcome>(), mcp: new Map<string, Outcome>() };
const cases: Case[] = [];
let dir: string;

/** Runs a case's steps one after another, reading what stands after each. The app says no by doing nothing, the server by throwing. */
function runSteps(side: 'app' | 'mcp', c: Case, db: ShimDatabase, tables: Table[], step: (run: Action) => void): void {
  let refused: string | null = null;
  for (const { label, run } of c.steps) {
    try {
      step(run);
    } catch (e) {
      if (side === 'app') throw e;
      refused = e instanceof Error ? e.message : String(e);
    }
    outcomes[side].set(label, { written: writtenSince(db, tables), refused });
  }
}

/* eslint-disable @typescript-eslint/no-require-imports */
let settingsStore: typeof import('../../../src/store/useSettingsStore').useSettingsStore.getState;
let projectStore: typeof import('../../../src/store/useProjectStore').useProjectStore.getState;

beforeAll(() => {
  jest.useFakeTimers({ now: NOW });
  dir = mkdtempSync(join(tmpdir(), 'store-parity-'));
  const before = join(dir, 'before.db');
  const attach = `ATTACH DATABASE '${before}' AS before`;

  // The app, on the demo data.
  const appDb = mockHandle = openShimDatabase(':memory:');
  const store = (require('../../../src/store/useTaskStore') as typeof import('../../../src/store/useTaskStore')).useTaskStore.getState;
  settingsStore = (require('../../../src/store/useSettingsStore') as typeof import('../../../src/store/useSettingsStore')).useSettingsStore.getState;
  projectStore = (require('../../../src/store/useProjectStore') as typeof import('../../../src/store/useProjectStore')).useProjectStore.getState;
  const { reloadAfterDataReplaced } = require('../../../src/store/useDemoStore') as typeof import('../../../src/store/useDemoStore');
  const { setDemoModeActive } = require('../../../src/utils/demoState') as typeof import('../../../src/utils/demoState');
  store().initialize();
  // The generators stay out of the way while the data is made, as they do in demo mode itself.
  setDemoModeActive(true);
  (require('../../../src/utils/demoSeed') as typeof import('../../../src/utils/demoSeed')).seedDemoData();
  nameEverywhere(store);
  settingsStore().setRewardsEnabled(true);
  settingsStore().setAutoCompleteProjectsOnDone(true);
  const made = new Map(MADE_HERE.map(({ name, make }) => [name, make(store)]));
  setDemoModeActive(false);
  reloadAfterDataReplaced();
  appDb.execSync(`VACUUM INTO '${before}'`);
  appDb.execSync(attach);
  copyFileSync(before, join(dir, 'mcp.db'));

  jest.setSystemTime(ACTION_AT);
  cases.push(...casesFrom(store().tasks, made, store().allCategories(), store().allTags()));
  const appTables = tablesOf(appDb);
  const memory = new Map(mockStores.map(made => [made, made.getState()]));
  for (const c of cases) {
    appDb.execSync('BEGIN');
    runSteps('app', c, appDb, appTables, run => run.app(store(), c.id, c.answer));
    mockStores.forEach(made => made.setState(memory.get(made) ?? made.getInitialState(), true));
    appDb.execSync('ROLLBACK');
  }

  // The server, on its own copy, with modules of its own: it never loads the task store.
  jest.resetModules();
  const mcpDb = mockHandle = openShimDatabase(join(dir, 'mcp.db'));
  const replica = (require('../replica') as typeof import('../replica')).openReplica(':memory:');
  replica.refresh();
  mcpDb.execSync(attach);
  const mcpTables = tablesOf(mcpDb);
  for (const c of cases) {
    // What a preview does: the real write, inside a transaction that is thrown away.
    replica.dryRun(() => runSteps('mcp', c, mcpDb, mcpTables, run => run.mcp(replica, c.id, c.answer)));
  }
}, 120_000);
/* eslint-enable @typescript-eslint/no-require-imports */

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function casesFrom(tasks: Task[], made: Map<string, string>, categories: string[], tags: string[]): Case[] {
  const of = (action: string, row: string, id: string, run: Action, answer: string | null = null): Case =>
    ({ id, answer, steps: [{ label: `${action}: ${row}`, run }] });
  const open = tasks.filter(t => !t.completed && !t.archived && !t.parentId);
  const idOf = (name: string, pick: (t: Task) => boolean): string => {
    const task = open.find(pick);
    if (!task) throw new Error(`The demo has no open task for "${name}". Point its pick at another row, or make one in MADE_HERE.`);
    return task.id;
  };
  const subjects = [
    ...FROM_THE_DEMO.map(s => ({ ...s, id: idOf(s.name, s.pick) })),
    ...MADE_HERE.map(s => ({ ...s, id: made.get(s.name)! })),
  ];
  const onTasks = subjects.flatMap(({ name, id, answer }) => Object.entries(ON_A_TASK).map(([action, run]) => {
    const c = of(action, name, id, run, answer ?? null);
    if (THEN_REOPENED.includes(action)) c.steps.push({ label: `${action}, then reopen: ${name}`, run: REOPEN });
    return c;
  }));
  const habits = open.filter(t => t.polarity === 'negative').map(t => of('slip', t.title, t.id, SLIP));
  const named = (kind: string, names: string[], actions: Record<string, Action>): Case[] =>
    names.flatMap(name => Object.entries(actions).map(([action, run]) => of(`${action} a ${kind}`, name, name, run)));
  return [...onTasks, ...habits, ...named('category', categories, ON_A_CATEGORY), ...named('tag', tags, ON_A_TAG)];
}

// ---- comparing --------------------------------------------------------------

/** One line for each row the two sides left different, or one for all of them when the server refused. */
function differences(label: string): string[] {
  const app = outcomes.app.get(label)!;
  const mcp = outcomes.mcp.get(label)!;
  const found: string[] = [];
  const keys: string[] = [];
  for (const key of new Set([...app.written.keys(), ...mcp.written.keys()])) {
    const a = app.written.get(key);
    const m = mcp.written.get(key);
    if (JSON.stringify(a) === JSON.stringify(m)) continue;
    keys.push(key);
    if (a && m) {
      const said = (row: Row, k: string): string => (k in row ? JSON.stringify(row[k]) : 'unchanged');
      const columns = [...new Set([...Object.keys(a), ...Object.keys(m)])].filter(k => a[k] !== m[k]).map(k => `${k} is ${said(a, k)} in the app, ${said(m, k)} from the server`);
      found.push(`${label} | ${key} | ${columns.join('; ')}`);
    } else {
      const side = a !== undefined ? 'only the app' : 'only the server';
      const row = (a ?? m) as Row | null;
      // A new row is sixty columns of mostly nothing; a changed one is only what changed.
      const shown = row && Object.fromEntries(Object.entries(row).filter(([, v]) => !('id' in row) || !(v === null || v === 0 || v === '' || v === '[]')));
      found.push(`${label} | ${key} | ${side} ${shown ? `writes ${JSON.stringify(shown)}` : 'deletes it'}`);
    }
  }
  if (mcp.refused && found.length > 0) return [`${label} | the server refuses ("${mcp.refused}"), and the app doesn't: ${keys.join(', ')}`];
  return found;
}

/**
 * What differs and is meant to, or is still to be decided. `where` is matched against the line a
 * difference prints as, so name the action, the row and the table as closely as the reason goes.
 */
const DELIBERATE: { where: RegExp; why: string }[] = [
  {
    where: /^miss(, then reopen)?: a repeat (not due yet|of every few hours, still locked) \| the server refuses/,
    why: 'The app moves a repeat that has not come round yet on to its next date without a word. A tool that says "missed" must not do that.',
  },
  {
    where: /^delete: .* \| the server refuses \(".*" was written by the app/,
    why: 'Deleting a task the app wrote also tells its source not to write it again, which only the phone does.',
  },
  {
    where: /^slip: No snacking after dinner \| the server refuses/,
    why: 'This habit has a penalty, an app block only the phone can set.',
  },
  {
    where: /^(complete|done by someone else), then reopen: (the last step of a meal|a meal on a later day) \| the server refuses \("That completion marked a meal/,
    why: 'set_meal_cooked with cooked: false is the tool that takes a cooked meal back, and it reopens the task too.',
  },
  {
    where: /^complete: a saved meal \| food_logs .* health_write_pending is 0 in the app, 1 from the server$/,
    why: 'The phone writes food to Apple Health as it logs it. The server marks it for the phone to write.',
  },
  {
    where: /^(complete|complete, then reopen): a saved meal \| (sync_deletions|tasks|unattended_log) .* only the app/,
    why: "The phone checks the day's nutrition tasks again as soon as food is logged. After a write here, it does when it syncs.",
  },
  {
    where: /^miss(, then reopen)?: an order for a supply \| (tasks|unattended_log) .* only the app writes/,
    why: 'The phone asks again for a supply still to be ordered as soon as the task closes. After a write here, it does when it syncs.',
  },
  {
    where: /^complete, then reopen: a medication with extras \| settings medication_registered \|/,
    why: 'Two names added at the same moment, in either order. The list is sorted wherever it is shown.',
  },
  {
    where: /^(complete|complete, then reopen|done by someone else): a record task already answered \| the server refuses/,
    why: 'Open question: the app checks off a mood, journal or weigh-in task once its entry exists. The server says to record the entry even then.',
  },
];

const unexplained = (label: string): string[] => differences(label).filter(line => !DELIBERATE.some(d => d.where.test(line)));
const labelsOf = (action: string): string[] => cases.flatMap(c => c.steps.map(s => s.label)).filter(label => label.startsWith(`${action}: `));

it.each([
  ...Object.keys(ON_A_TASK), ...THEN_REOPENED.map(action => `${action}, then reopen`), 'slip',
  ...Object.keys(ON_A_CATEGORY).map(action => `${action} a category`), ...Object.keys(ON_A_TAG).map(action => `${action} a tag`),
])('%s: the server writes what the app writes', action => {
  const labels = labelsOf(action);
  expect(labels.some(label => outcomes.app.get(label)!.written.size > 0)).toBe(true);
  expect(labels.flatMap(unexplained)).toEqual([]);
});

it('has no difference listed that is gone', () => {
  const lines = cases.flatMap(c => c.steps).flatMap(({ label }) => differences(label));
  expect(DELIBERATE.filter(d => !lines.some(line => d.where.test(line))).map(d => String(d.where))).toEqual([]);
});
