/**
 * The generated SQL is the feature here, so most of these run it for real
 * against an in-memory better-sqlite3 database rather than asserting on
 * strings. A trigger that reads correctly and fires wrongly is exactly the bug
 * this module cannot afford, and it is invisible to a snapshot test.
 *
 * No expo-sqlite mock and no database.ts import: the statements are built from
 * a SyncTable and applied to a table created here, so these tests exercise the
 * SQL itself without dragging in the schema or the stores.
 */
import BetterSqlite3 from 'better-sqlite3';
import {
  KEY_SEPARATOR,
  SYNC_DELETIONS_TABLE,
  SYNC_TRACKED_TABLES,
  SYNCED_SETTING_KEYS,
  SYNC_DEVICE_LOCAL_COLUMNS,
  HEALTH_SYNC_SETTING_KEYS,
  HEALTH_SYNC_TABLES,
  JOURNAL_SYNC_TABLES,
  isSyncedSettingKey,
  isDeviceLocalColumn,
  withoutDeviceLocalColumns,
  TOMBSTONE_RETENTION_DAYS,
  backfillStatements,
  changeTrackingStatements,
  deletionsTableStatements,
  installStatements,
  installSignature,
  rowKeyExpr,
  updatedAtMigrations,
  type SyncTable,
} from '../db/syncTracking';
import { REDACTED_SETTING_KEYS } from '../utils/backup';

const SIMPLE: SyncTable = { name: 'widgets', key: ['id'] };
const COMPOSITE: SyncTable = { name: 'links', key: ['item_id', 'shop_id'] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

function makeDb(): Db {
  const db = new BetterSqlite3(':memory:');
  db.exec(`
    CREATE TABLE widgets (id TEXT PRIMARY KEY NOT NULL, label TEXT, updated_at TEXT);
    CREATE TABLE links (
      item_id TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      PRIMARY KEY (item_id, shop_id)
    );
  `);
  for (const sql of deletionsTableStatements()) db.exec(sql);
  for (const sql of changeTrackingStatements(SIMPLE)) db.exec(sql);
  for (const sql of changeTrackingStatements(COMPOSITE)) db.exec(sql);
  return db;
}

/** A clock that cannot move between statements, for the timing edge cases. */
const FROZEN_NOW = '2024-03-01T09:30:00.000Z';

function frozenClockDb(): Db {
  const db = new BetterSqlite3(':memory:');
  db.exec('CREATE TABLE widgets (id TEXT PRIMARY KEY NOT NULL, label TEXT, updated_at TEXT)');
  for (const sql of deletionsTableStatements()) db.exec(sql);
  for (const sql of changeTrackingStatements(SIMPLE, `'${FROZEN_NOW}'`)) db.exec(sql);
  return db;
}

const stampOf = (db: Db, id: string): string | null =>
  db.prepare('SELECT updated_at FROM widgets WHERE id = ?').get(id)?.updated_at ?? null;

const tombstones = (db: Db): Array<{ table_name: string; row_key: string; deleted_at: string }> =>
  db.prepare(`SELECT * FROM ${SYNC_DELETIONS_TABLE} ORDER BY row_key`).all();

describe('table definitions', () => {
  it('tracks the settings table but travels only allowlisted keys', () => {
    // The table is tracked so preferences can sync; the allowlist is what
    // stops a migration flag riding along and making the receiving device
    // skip that migration permanently.
    expect(SYNC_TRACKED_TABLES.map(t => t.name)).toContain('settings');
    expect(isSyncedSettingKey('themeMode')).toBe(true);
    expect(isSyncedSettingKey('effort_xxs_migration_done')).toBe(false);
  });

  it('travels a device\'s report of its sync switches, never the switches themselves', () => {
    expect(isSyncedSettingKey('syncServerSharing:device-A')).toBe(true);
    expect(isSyncedSettingKey('syncServerJournal')).toBe(false);
    expect(isSyncedSettingKey('syncServerHealthLogs')).toBe(false);
  });

  it('keeps every migration flag and device-local record off the allowlist', () => {
    for (const key of SYNCED_SETTING_KEYS) {
      expect(key.endsWith('_done')).toBe(false);
      expect(key.startsWith('syncCursor:')).toBe(false);
    }
    for (const key of [
      'anthropicApiKey',      // a live billing credential
      'syncDeviceId',         // two devices sharing one id ignore each other
      'appLockEnabled',       // one device must not unlock another
      'calendarIds',          // identifiers for calendars on one device
      'onCallCalendarIds',    // the same ids, picked from those
      'onCallSwapIgnoredCalendarIds', // and the ones set aside
      'remindersImportListId',
      'dailyAgendaEnabled',   // shared, every reminder would fire twice
      'hapticsEnabled',       // a Mac has no haptics
      'mirroringMode',        // how one phone is being driven
      'textSize',             // sized for one screen, a desk monitor is not a phone
      'grocery_trip_shop_id', // what one device is doing right now
      'tabRoutes',            // an iPad's sidebar and a phone's tab bar differ
      'showTabNames',         // how this screen's tab bar looks
      'todayWideLayout',      // how one window lays Today out
      'workMode',             // whether this machine is for work: the phone must not hide its own tasks
      'todayGlanceModes',     // and how much it shows above the first task
      'biostatsChipPin',      // and which tile its Biostats chip says
      'sidebarCollapsed',     // and whether its sidebar is folded
      'reopenLastScreen',     // where this device opens, like the last screen it remembers
      'confirmBeforeDeleting', // how much one device interrupts
    ]) {
      expect(isSyncedSettingKey(key)).toBe(false);
    }
  });

  it('never lets a redacted setting travel', () => {
    for (const key of REDACTED_SETTING_KEYS) {
      expect(isSyncedSettingKey(key)).toBe(false);
    }
  });

  it('gives every tracked table at least one key column', () => {
    for (const t of SYNC_TRACKED_TABLES) {
      expect(t.key.length).toBeGreaterThan(0);
    }
  });

  it('emits one updated_at migration per tracked table', () => {
    const migrations = updatedAtMigrations();
    expect(migrations).toHaveLength(SYNC_TRACKED_TABLES.length);
    expect(migrations).toContain('ALTER TABLE tasks ADD COLUMN updated_at TEXT');
  });

  it('builds a joined row key only for composite keys', () => {
    expect(rowKeyExpr(SIMPLE, 'NEW')).toBe('NEW.id');
    expect(rowKeyExpr(COMPOSITE, 'OLD')).toBe(
      `OLD.item_id || '${KEY_SEPARATOR}' || OLD.shop_id`
    );
  });

  it('creates the deletions table before any trigger that writes to it', () => {
    const statements = installStatements();
    const created = statements.findIndex(s => s.includes(`CREATE TABLE IF NOT EXISTS ${SYNC_DELETIONS_TABLE}`));
    const firstUse = statements.findIndex(s => s.includes(`INSERT OR REPLACE INTO ${SYNC_DELETIONS_TABLE}`));
    expect(created).toBeGreaterThanOrEqual(0);
    expect(firstUse).toBeGreaterThan(created);
  });
});

describe('the health record', () => {
  // Nothing else checks this list, and a table missing from it is not a red
  // build anywhere: it simply starts going to iCloud. So the membership is
  // pinned here, and adding or removing one is a decision this test makes
  // somebody state (App Review 5.1.3(ii); see HEALTH_SYNC_TABLES).
  it('withholds exactly the logs of what a body did, and nothing that is a plan', () => {
    expect([...HEALTH_SYNC_TABLES].sort()).toEqual([
      'check_ins', 'experiments', 'fasts', 'food_logs', 'food_unlogged_days', 'medication_logs', 'medication_refills', 'milestones', 'mood_logs', 'screen_time_days', 'workout_sessions', 'workout_sets',
    ]);
    // Workout plans travel like any other data; only the record is withheld.
    for (const plan of [
      'exercises', 'workout_routines', 'workout_programs', 'workout_routine_versions', 'workout_program_versions', 'saved_meals',
    ]) {
      expect(HEALTH_SYNC_TABLES).not.toContain(plan);
    }
  });

  it('withholds only tables that are tracked at all', () => {
    const tracked = new Set(SYNC_TRACKED_TABLES.map(t => t.name));
    expect([...HEALTH_SYNC_TABLES, ...JOURNAL_SYNC_TABLES].filter(t => !tracked.has(t))).toEqual([]);
  });

  // The health list only withholds a setting from iCloud; a key synced at all
  // must also be on SYNCED_SETTING_KEYS, or it never leaves the device by any
  // route. The sleep goal sat on the health list alone and so never synced.
  it('withholds only settings that are synced at all', () => {
    expect(HEALTH_SYNC_SETTING_KEYS.filter(k => !SYNCED_SETTING_KEYS.includes(k))).toEqual([]);
  });

  it('withholds the figures about a body from iCloud', () => {
    for (const key of ['bodyProfile', 'weightGoal', 'proteinPerWeight', 'activeEnergyBoost', 'waterExerciseBoost']) {
      expect(HEALTH_SYNC_SETTING_KEYS).toContain(key);
    }
  });

  // They name symptoms, as the mood log that is withheld does.
  it('withholds the symptoms the person named', () => {
    for (const key of ['pinnedSymptoms', 'symptomDetails']) {
      expect(HEALTH_SYNC_SETTING_KEYS).toContain(key);
    }
  });
});

describe('stamping', () => {
  it('stamps a row on insert', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'first');
    expect(stampOf(db, 'w1')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('moves the stamp on update', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'first');
    db.prepare("UPDATE widgets SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = 'w1'").run();

    db.prepare('UPDATE widgets SET label = ? WHERE id = ?').run('second', 'w1');

    expect(stampOf(db, 'w1')).not.toBe('2020-01-01T00:00:00.000Z');
  });

  it('keeps an explicitly supplied stamp on insert', () => {
    // This is how the transport applies a peer's row. Restamping it as
    // locally-modified would have the two devices trade it back and forth
    // forever, each seeing the other's write as news.
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label, updated_at) VALUES (?, ?, ?)')
      .run('w1', 'from peer', '2024-05-05T12:00:00.000Z');
    expect(stampOf(db, 'w1')).toBe('2024-05-05T12:00:00.000Z');
  });

  it('keeps an explicitly supplied stamp on update', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'local');

    db.prepare('UPDATE widgets SET label = ?, updated_at = ? WHERE id = ?')
      .run('from peer', '2024-05-05T12:00:00.000Z', 'w1');

    expect(stampOf(db, 'w1')).toBe('2024-05-05T12:00:00.000Z');
  });

  it('stamps composite-keyed rows independently', () => {
    const db = makeDb();
    db.prepare('INSERT INTO links (item_id, shop_id) VALUES (?, ?)').run('i1', 's1');
    db.prepare('INSERT INTO links (item_id, shop_id, updated_at) VALUES (?, ?, ?)')
      .run('i1', 's2', '2020-01-01T00:00:00.000Z');

    const rows = db.prepare('SELECT shop_id, updated_at FROM links ORDER BY shop_id').all();
    expect(rows[0].updated_at).not.toBeNull();
    expect(rows[1].updated_at).toBe('2020-01-01T00:00:00.000Z');
  });

  it('stamps only the row that changed', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label, updated_at) VALUES (?, ?, ?)')
      .run('w1', 'a', '2020-01-01T00:00:00.000Z');
    db.prepare('INSERT INTO widgets (id, label, updated_at) VALUES (?, ?, ?)')
      .run('w2', 'b', '2020-01-01T00:00:00.000Z');

    db.prepare('UPDATE widgets SET label = ? WHERE id = ?').run('changed', 'w1');

    expect(stampOf(db, 'w1')).not.toBe('2020-01-01T00:00:00.000Z');
    expect(stampOf(db, 'w2')).toBe('2020-01-01T00:00:00.000Z');
  });

  it('leaves the stamp alone for a write inside the same millisecond', () => {
    // The deliberate trade that makes the update trigger self-terminating. It
    // is only safe because dbSyncChangesSince's lower bound is inclusive, so a
    // row still reports itself under the cursor it already carries.
    //
    // Uses a frozen clock rather than racing the real one: SQLite keeps 'now'
    // constant within a statement but not across them, so a test that sets the
    // stamp in one statement and writes in the next collides only when the
    // millisecond happens not to roll over between the two.
    const db = frozenClockDb();
    db.prepare('INSERT INTO widgets (id, label, updated_at) VALUES (?, ?, ?)')
      .run('w1', 'a', FROZEN_NOW);

    db.prepare('UPDATE widgets SET label = ? WHERE id = ?').run('b', 'w1');

    expect(stampOf(db, 'w1')).toBe(FROZEN_NOW);
  });

  it('terminates on a same-millisecond write with recursive triggers enabled', () => {
    // The guard clause is what stops this, not the pragma being off by
    // default. With the clock frozen the collision is certain, so this fails
    // if that guard is ever dropped — against the real clock it would only
    // catch the bug on the runs that happened to collide, which is how the
    // first version of this test passed alone and failed in the full suite.
    const db = frozenClockDb();
    db.pragma('recursive_triggers = ON');
    db.prepare('INSERT INTO widgets (id, label, updated_at) VALUES (?, ?, ?)')
      .run('w1', 'a', FROZEN_NOW);

    expect(() => {
      db.prepare('UPDATE widgets SET label = ? WHERE id = ?').run('b', 'w1');
    }).not.toThrow();
    expect(stampOf(db, 'w1')).toBe(FROZEN_NOW);
  });

  it('still stamps a write that lands in a later millisecond', () => {
    // The other half of the guard: a moved clock must restamp, or nothing
    // would ever be reported as changed.
    const db = frozenClockDb();
    db.prepare('INSERT INTO widgets (id, label, updated_at) VALUES (?, ?, ?)')
      .run('w1', 'a', '2020-01-01T00:00:00.000Z');

    db.prepare('UPDATE widgets SET label = ? WHERE id = ?').run('b', 'w1');

    expect(stampOf(db, 'w1')).toBe(FROZEN_NOW);
  });
});

describe('tombstones', () => {
  it('records a deletion', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'a');
    db.prepare('DELETE FROM widgets WHERE id = ?').run('w1');

    expect(tombstones(db)).toEqual([
      expect.objectContaining({ table_name: 'widgets', row_key: 'w1' }),
    ]);
  });

  it('joins a composite key into one row key', () => {
    const db = makeDb();
    db.prepare('INSERT INTO links (item_id, shop_id) VALUES (?, ?)').run('i1', 's1');
    db.prepare('DELETE FROM links WHERE item_id = ?').run('i1');

    expect(tombstones(db)[0]).toMatchObject({
      table_name: 'links',
      row_key: `i1${KEY_SEPARATOR}s1`,
    });
  });

  it('records one tombstone per row of a bulk delete', () => {
    const db = makeDb();
    for (const id of ['w1', 'w2', 'w3']) {
      db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run(id, 'x');
    }
    db.prepare('DELETE FROM widgets').run();

    expect(tombstones(db).map(t => t.row_key)).toEqual(['w1', 'w2', 'w3']);
  });

  it('clears the tombstone when a row is restored under its old id', () => {
    // shake-to-undo and bulkDeleteTasks both restore rows this way. A tombstone
    // surviving the restore would have the next sync delete them again on every
    // device — an undo that works locally and loses the data a minute later.
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'a');
    db.prepare('DELETE FROM widgets WHERE id = ?').run('w1');
    expect(tombstones(db)).toHaveLength(1);

    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'a');

    expect(tombstones(db)).toHaveLength(0);
  });

  it('keeps the latest deletion when a row is deleted, restored and deleted again', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'a');
    db.prepare('DELETE FROM widgets WHERE id = ?').run('w1');
    const first = tombstones(db)[0].deleted_at;

    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('w1', 'a');
    db.prepare("UPDATE " + SYNC_DELETIONS_TABLE + " SET deleted_at = '2020-01-01T00:00:00.000Z'").run();
    db.prepare('DELETE FROM widgets WHERE id = ?').run('w1');

    const rows = tombstones(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].deleted_at).not.toBe('2020-01-01T00:00:00.000Z');
    expect(typeof first).toBe('string');
  });

  it('does not confuse rows of the same id in different tables', () => {
    const db = makeDb();
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('shared', 'a');
    db.prepare('INSERT INTO links (item_id, shop_id) VALUES (?, ?)').run('shared', 's1');
    db.prepare('DELETE FROM widgets WHERE id = ?').run('shared');

    // Restoring the widget must not clear a tombstone belonging to links.
    db.prepare('DELETE FROM links WHERE item_id = ?').run('shared');
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('shared', 'a');

    expect(tombstones(db).map(t => t.table_name)).toEqual(['links']);
  });
});

describe('backfill', () => {
  it('stamps rows that predate tracking, and only those', () => {
    const db = new BetterSqlite3(':memory:');
    db.exec('CREATE TABLE widgets (id TEXT PRIMARY KEY NOT NULL, label TEXT)');
    db.prepare('INSERT INTO widgets (id, label) VALUES (?, ?)').run('old', 'a');

    // The real order: add the column, backfill, then install triggers.
    db.exec('ALTER TABLE widgets ADD COLUMN updated_at TEXT');
    expect(stampOf(db, 'old')).toBeNull();

    db.exec(`UPDATE widgets SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE updated_at IS NULL`);
    const backfilled = stampOf(db, 'old');

    for (const sql of deletionsTableStatements()) db.exec(sql);
    for (const sql of changeTrackingStatements(SIMPLE)) db.exec(sql);

    expect(backfilled).not.toBeNull();
    expect(stampOf(db, 'old')).toBe(backfilled);
  });

  it('emits one backfill per tracked table, all guarded on NULL', () => {
    const statements = backfillStatements();
    expect(statements).toHaveLength(SYNC_TRACKED_TABLES.length);
    for (const sql of statements) {
      expect(sql).toContain('WHERE updated_at IS NULL');
    }
  });
});

// #2950: a calendar event id names a record on one phone.
describe('device-local columns', () => {
  it('keeps a meal\'s calendar event id on the device and nothing else of its row', () => {
    expect(isDeviceLocalColumn('meal_plan_entries', 'calendar_event_id')).toBe(true);
    expect(isDeviceLocalColumn('meal_plan_entries', 'title')).toBe(false);
  });

  it('keeps the server id kept beside each event id on the device too', () => {
    // It names the event this device wrote; a peer holding it could find that
    // event and start rewriting it.
    expect(isDeviceLocalColumn('meal_plan_entries', 'calendar_event_external_id')).toBe(true);
    expect(isDeviceLocalColumn('tasks', 'calendar_event_external_id')).toBe(true);
    expect(isDeviceLocalColumn('tasks', 'time_block_external_id')).toBe(true);
    expect(isDeviceLocalColumn('tasks', 'completion_calendar_event_external_id')).toBe(true);
    expect(withoutDeviceLocalColumns('meal_plan_entries', {
      id: 'm1', calendar_event_id: 'evt', calendar_event_external_id: 'ext',
    })).toEqual({ id: 'm1' });
  });

  it('keeps the app group an unlock blocks on the device', () => {
    expect(isDeviceLocalColumn('reward_unlocks', 'block_group_id')).toBe(true);
    expect(isDeviceLocalColumn('reward_unlocks', 'title')).toBe(false);
    expect(withoutDeviceLocalColumns('reward_unlocks', { id: 'u1', title: 'Games', block_group_id: 'grp' })).toEqual({ id: 'u1', title: 'Games' });
  });

  it('keeps a task\'s three event ids on the device and nothing else of its row', () => {
    expect(isDeviceLocalColumn('tasks', 'calendar_event_id')).toBe(true);
    expect(isDeviceLocalColumn('tasks', 'completion_calendar_event_id')).toBe(true);
    expect(isDeviceLocalColumn('tasks', 'time_block_event_id')).toBe(true);
    // The switches that ask for the events are the task's own and travel.
    expect(isDeviceLocalColumn('tasks', 'deadline_on_calendar')).toBe(false);
    expect(isDeviceLocalColumn('tasks', 'log_completion_to_calendar')).toBe(false);
    expect(isDeviceLocalColumn('tasks', 'title')).toBe(false);
  });

  it('drops them from a row on the way out, and leaves other tables\' rows alone', () => {
    const row = { id: 'm1', title: 'Chili', calendar_event_id: 'evt-local' };
    expect(withoutDeviceLocalColumns('meal_plan_entries', row)).toEqual({ id: 'm1', title: 'Chili' });
    // A copy: the row read out of SQLite isn't mutated under its reader.
    expect(row.calendar_event_id).toBe('evt-local');
    const project = { id: 'p1', name: 'Garden' };
    expect(withoutDeviceLocalColumns('projects', project)).toBe(project);
    expect(withoutDeviceLocalColumns('tasks', {
      id: 't1', title: 'Rent', calendar_event_id: 'a', completion_calendar_event_id: 'b', time_block_event_id: 'c',
    })).toEqual({ id: 't1', title: 'Rent' });
  });

  it('sends a food log entry\'s kept panel, which describes the entry and not the device (#2914)', () => {
    // The per-100 g panel an unfiled database food was measured against. A
    // phone that never saw it would offer only a rename on an entry the other
    // phone can correct, so it travels with the rest of the row.
    expect(isDeviceLocalColumn('food_logs', 'source_panel')).toBe(false);
    const row = { id: 'f1', label: 'Chicken', source_panel: '{"basis":"per100g"}' };
    expect(withoutDeviceLocalColumns('food_logs', row)).toBe(row);
  });

  it('names only tracked tables', () => {
    const tracked = new Set(SYNC_TRACKED_TABLES.map(t => t.name));
    expect(Object.keys(SYNC_DEVICE_LOCAL_COLUMNS).filter(t => !tracked.has(t))).toEqual([]);
  });
});

describe('pruning', () => {
  it('drops tombstones past the retention window and keeps the rest', () => {
    const db = makeDb();
    const insert = db.prepare(
      `INSERT INTO ${SYNC_DELETIONS_TABLE} (table_name, row_key, deleted_at)
       VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?))`
    );
    insert.run('widgets', 'ancient', `-${TOMBSTONE_RETENTION_DAYS + 1} days`);
    insert.run('widgets', 'recent', `-${TOMBSTONE_RETENTION_DAYS - 1} days`);

    db.prepare(
      `DELETE FROM ${SYNC_DELETIONS_TABLE}
        WHERE deleted_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`
    ).run(`-${TOMBSTONE_RETENTION_DAYS} days`);

    expect(tombstones(db).map(t => t.row_key)).toEqual(['recent']);
  });
});

describe('installSignature', () => {
  it('is stable between calls, so an unchanged install is recognised', () => {
    expect(installSignature()).toBe(installSignature());
    expect(installSignature()).toMatch(/^[0-9a-f]{1,8}$/);
  });
});
