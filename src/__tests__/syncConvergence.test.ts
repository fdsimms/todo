/**
 * Two real devices, one iCloud: the sync loop end to end.
 *
 * Every other sync test exercises one half — the merge rules, the loop against
 * a fake local, or one database applying a hand-built payload. None of them
 * can show the failure people actually notice, which is what two databases
 * look like after they have traded payloads for a while: a task that exists
 * twice, a deletion that comes back, a row that never arrives. So this loads
 * database.ts twice, each copy over its own in-memory SQLite, and runs the
 * real `runSync` between them through a transport that behaves like the
 * CloudKit bridge (an append-only list of payloads, a change token that is a
 * position in it, and every device's own payloads handed back to it).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockOpened: any[] = [];

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BS = require('better-sqlite3');
    const raw = new BS(':memory:');
    mockOpened.push(raw);
    return {
      execSync(sql: string) {
        raw.exec(sql);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      runSync(sql: string, params: any[] = []) {
        return raw.prepare(sql).run(...params);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getAllSync<T>(sql: string, params: any[] = []): T[] {
        return raw.prepare(sql).all(...params) as T[];
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getFirstSync<T>(sql: string, params: any[] = []): T | null {
        return (raw.prepare(sql).get(...params) as T) ?? null;
      },
      withTransactionSync(fn: () => void) {
        raw.exec('BEGIN');
        try {
          fn();
          raw.exec('COMMIT');
        } catch (e) {
          raw.exec('ROLLBACK');
          throw e;
        }
      },
    };
  },
}));

import type { SyncLocal, SyncTransport } from '../utils/syncEngine';
import { joinAfterErasing, runSync } from '../utils/syncEngine';
import { HEALTH_SYNC_TABLES, JOURNAL_SYNC_TABLES } from '../db/syncTracking';
import { derivedId, spawnSeed } from '../utils/syncIds';

type DatabaseModule = typeof import('../db/database');

interface Device {
  name: string;
  db: DatabaseModule;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any;
  local: SyncLocal;
}

/** Tables the apply keeps for itself, which no store reads. */
const SYNC_BOOKKEEPING = new Set(['sync_deletions', 'sync_received', 'sync_aliases']);

/** Every table's rows as text, so two dumps say which tables a write changed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function dumpTables(raw: any): Map<string, string> {
  const names = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[])
    .map(r => r.name)
    .filter(n => !SYNC_BOOKKEEPING.has(n));
  return new Map(names.map(n => [n, JSON.stringify(raw.prepare(`SELECT * FROM "${n}" ORDER BY rowid`).all())]));
}

/** How many applies the check below has looked at, so it can't pass by never running. */
let appliesChecked = 0;

/**
 * `dbApplySyncChanges`, held to what its report says it wrote (#4267): the
 * reload after a sync re-reads only the stores whose tables the report names,
 * so a table the apply changed without naming is a store left stale. Wrapped
 * around every apply in this file, since these scenarios are the ones that
 * reach the writes past the payload's own tables (a fold, a session's sets,
 * an item's on-list mirror).
 */
function applyChecked(db: DatabaseModule, raw: unknown): SyncLocal['apply'] {
  return (payload, transport) => {
    const before = dumpTables(raw);
    const report = db.dbApplySyncChanges(payload, transport);
    const after = dumpTables(raw);
    appliesChecked++;
    const changed = [...after.keys()].filter(n => after.get(n) !== before.get(n));
    // A fold says "everything" instead of listing tables, and is believed.
    if (!report.folded) {
      expect({ unreported: changed.filter(n => !report.changedTables.includes(n)) }).toEqual({ unreported: [] });
      if (changed.includes('settings')) {
        const keysOf = (dump: string) => new Map((JSON.parse(dump) as { key: string }[]).map(r => [r.key, JSON.stringify(r)]));
        const was = keysOf(before.get('settings') ?? '[]');
        const now = keysOf(after.get('settings') ?? '[]');
        const changedKeys = [...new Set([...was.keys(), ...now.keys()])].filter(k => was.get(k) !== now.get(k));
        expect({ unreported: changedKeys.filter(k => !report.changedSettingKeys.includes(k)) }).toEqual({ unreported: [] });
      }
    }
    return report;
  };
}

afterAll(() => {
  expect(appliesChecked).toBeGreaterThan(20);
});

/** A fresh install: its own database file, initialized the way App.tsx does. */
function newDevice(name: string): Device {
  let db!: DatabaseModule;
  mockOpened = [];
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    db = require('../db/database');
  });
  db.initDatabase();
  // The first handle opened is the real database (the demo one opens lazily).
  const raw = mockOpened[0];
  const local: SyncLocal = {
    deviceId: db.dbGetDeviceId,
    isSyncable: db.isSyncableDatabase,
    changesSince: db.dbSyncChangesSince,
    apply: applyChecked(db, raw),
    getCursor: db.dbGetSyncCursor,
    setCursor: db.dbSetSyncCursor,
  };
  return { name, db, raw, local };
}

/** The CloudKit bridge as the app sees it: append-only, every record returned. */
function fakeICloud(): SyncTransport & { records: string[] } {
  const records: string[] = [];
  return {
    name: 'cloudkit',
    records,
    async push(payload: string) {
      records.push(payload);
    },
    async pull(since: string | null) {
      const from = since === null ? 0 : Number(since);
      return { payloads: records.slice(from), cursor: String(records.length) };
    },
  };
}

/**
 * Lets SQLite's clock move on, so the next write's stamp is strictly later
 * than the last one's. The triggers stamp with the database's own 'now' and
 * the push window is read on that same clock, so the test writes no stamps of
 * its own: a hand-written one outside the window would never be sent.
 */
function later(): void {
  const until = Date.now() + 3;
  while (Date.now() < until) { /* spin: a few milliseconds */ }
}

function addTask(d: Device, id: string, title: string, extra: Record<string, unknown> = {}): void {
  later();
  const cols = { id, title, created_at: '2026-10-01T00:00:00.000Z', ...extra };
  const names = Object.keys(cols);
  d.raw.prepare(
    `INSERT INTO tasks (${names.map(n => `"${n}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
  ).run(...Object.values(cols));
}

function editTask(d: Device, id: string, fields: Record<string, unknown>): void {
  later();
  d.raw.prepare(
    `UPDATE tasks SET ${Object.keys(fields).map(c => `"${c}" = ?`).join(', ')} WHERE id = ?`
  ).run(...Object.values(fields), id);
}

function deleteTask(d: Device, id: string): void {
  later();
  d.raw.prepare('DELETE FROM tasks WHERE id = ?').run(id);
}

function tasks(d: Device): Array<{ id: string; title: string }> {
  return d.raw.prepare('SELECT id, title FROM tasks ORDER BY id').all();
}

function titles(d: Device): string[] {
  return tasks(d).map(t => t.title).sort();
}

async function sync(cloud: SyncTransport, ...devices: Device[]): Promise<void> {
  for (const d of devices) {
    later();
    const result = await runSync(cloud, d.local);
    expect(result.status).toBe('ok');
  }
}

/** Every device syncs a few times over, the way the foreground timer does. */
async function settle(cloud: SyncTransport, ...devices: Device[]): Promise<void> {
  for (let i = 0; i < 3; i++) await sync(cloud, ...devices);
}

describe('two devices through iCloud', () => {
  it('turning sync on with tasks on one device copies them once', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    addTask(phone, 'b', 'Call mum');

    await settle(cloud, phone, mac);

    expect(titles(phone)).toEqual(['Call mum', 'Pay rent']);
    expect(titles(mac)).toEqual(['Call mum', 'Pay rent']);
  });

  it('the same tasks on both devices (a restored backup) stay one copy each', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    addTask(phone, 'a', 'Pay rent');
    addTask(phone, 'b', 'Call mum');
    const mac = newDevice('mac');
    const backup = phone.db.dbExportTables();
    mac.db.dbReplaceAllData(backup);

    await settle(cloud, phone, mac);

    expect(titles(phone)).toEqual(['Call mum', 'Pay rent']);
    expect(titles(mac)).toEqual(['Call mum', 'Pay rent']);
  });

  it('settling repeatedly never sends a row back and forth', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    await settle(cloud, phone, mac);
    const after = cloud.records.length;

    await settle(cloud, phone, mac);

    expect(cloud.records.length).toBe(after);
  });

  it('edits and deletions on either side converge', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    addTask(phone, 'b', 'Call mum');
    addTask(phone, 'c', 'Water plants');
    await settle(cloud, phone, mac);

    editTask(mac, 'a', { title: 'Pay rent (Oct)' });
    deleteTask(phone, 'b');
    addTask(mac, 'd', 'Book flights');
    await settle(cloud, phone, mac);

    expect(titles(phone)).toEqual(['Book flights', 'Pay rent (Oct)', 'Water plants']);
    expect(tasks(mac)).toEqual(tasks(phone));
  });

  it('a reinstalled device rebuilds from the whole history without duplicates or resurrections', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    addTask(phone, 'b', 'Call mum');
    await settle(cloud, phone, mac);
    deleteTask(mac, 'b');
    editTask(phone, 'a', { title: 'Pay rent (Oct)' });
    await settle(cloud, phone, mac);

    const fresh = newDevice('new phone');
    await settle(cloud, fresh, mac);

    expect(titles(fresh)).toEqual(['Pay rent (Oct)']);
    expect(tasks(mac)).toEqual(tasks(fresh));
  });

  it('a deletion that reaches a device before the row it deletes still holds', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    const ipad = newDevice('ipad');
    // The iPad makes a task offline. The Mac hears of it some other way (the
    // sync server, say) and deletes it; its deletion reaches iCloud before the
    // iPad's own push of the row does.
    addTask(ipad, 'x', 'Offline idea');
    const ipadPush = ipad.db.dbSyncChangesSince(null);
    mac.db.dbApplySyncChanges({ format: 1, deviceId: 'relay', ...ipadPush });
    deleteTask(mac, 'x');
    await sync(cloud, mac);
    await sync(cloud, ipad);

    await settle(cloud, phone, mac, ipad);

    expect(titles(phone)).toEqual([]);
    expect(titles(mac)).toEqual([]);
    expect(titles(ipad)).toEqual([]);
  });

  it('sync turned off and back on resumes without re-adding anything', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    await settle(cloud, phone, mac);
    // Off for a while: both sides keep working.
    addTask(phone, 'b', 'Call mum');
    deleteTask(mac, 'a');
    await settle(cloud, phone, mac);

    expect(titles(phone)).toEqual(['Call mum']);
    expect(tasks(mac)).toEqual(tasks(phone));
  });
});


/**
 * The CloudKit bridge with deletion, the way its change feed reports one: a
 * record removed after a device's position is listed in `removed`, and is no
 * longer handed out as a payload.
 */
function compactingICloud(compactAfter: number) {
  const log: Array<{ kind: 'save'; id: string; payload: string } | { kind: 'delete'; id: string }> = [];
  const live = new Map<string, string>();
  let next = 0;
  // Runs once after the next pull returns, standing in for another device
  // pushing while this one is between its pull and its compaction.
  let afterPull: (() => void) | null = null;
  const cloud: SyncTransport & {
    live: Map<string, string>;
    removedIds: string[];
    afterNextPull(fn: () => void): void;
  } = {
    name: 'cloudkit',
    compactAfter,
    live,
    removedIds: [],
    afterNextPull(fn) { afterPull = fn; },
    async push(payload: string) {
      const id = `rec-${next++}`;
      live.set(id, payload);
      log.push({ kind: 'save', id, payload });
    },
    async pull(since: string | null) {
      const from = since === null ? 0 : Number(since);
      const payloads: string[] = [];
      const ids: string[] = [];
      const removed: string[] = [];
      for (const entry of log.slice(from)) {
        if (entry.kind === 'delete') removed.push(entry.id);
        else if (live.has(entry.id)) {
          payloads.push(entry.payload);
          ids.push(entry.id);
        }
      }
      const cursor = String(log.length);
      const hook = afterPull;
      afterPull = null;
      hook?.();
      return { payloads, ids, removed, cursor };
    },
    async removeHistory(ids: string[]) {
      for (const id of ids) {
        if (!live.delete(id)) continue;
        log.push({ kind: 'delete', id });
        cloud.removedIds.push(id);
      }
    },
  };
  return cloud;
}

/** A daily target's count on one device. */
function countOf(d: Device, id: string): number {
  return d.db.dbGetAllTasks().find(t => t.id === id)!.progressCount;
}

/** One unit logged the way `logQuotaUnit` writes it: the tap's row, then the task row. */
function tap(d: Device, id: string): void {
  later();
  const task = d.db.dbGetAllTasks().find(t => t.id === id)!;
  const at = new Date().toISOString();
  d.db.dbTransaction(() => {
    d.db.dbLogQuotaTap(id, at, 0);
    d.db.dbUpdateTask({ ...task, progressCount: task.progressCount + 1, quotaTapTimes: [...(task.quotaTapTimes ?? []), at] }, task);
  });
}

/** One unit taken back the way `unlogQuotaUnit` writes it. */
function untap(d: Device, id: string): void {
  later();
  const task = d.db.dbGetAllTasks().find(t => t.id === id)!;
  d.db.dbTransaction(() => {
    d.db.dbUndoQuotaTap(id, new Date().toISOString(), 0);
    d.db.dbUpdateTask({ ...task, progressCount: task.progressCount - 1, quotaTapTimes: (task.quotaTapTimes ?? []).slice(0, -1) }, task);
  });
}

describe('a daily target logged on two devices apart', () => {
  it('counts every tap, not the last device\'s count', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const watch = newDevice('watch');
    addTask(phone, 'w', 'Water', { target_count: 8, progress_count: 1 });
    await settle(cloud, phone, watch);

    tap(phone, 'w');
    tap(watch, 'w');
    tap(watch, 'w');
    await settle(cloud, phone, watch);

    expect(countOf(phone, 'w')).toBe(4);
    expect(countOf(watch, 'w')).toBe(4);
  });

  it('an undo takes back one tap, however many devices undo it', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const watch = newDevice('watch');
    addTask(phone, 'w', 'Water', { target_count: 8 });
    await settle(cloud, phone, watch);
    tap(phone, 'w');
    tap(phone, 'w');
    await settle(cloud, phone, watch);

    // Both take back the same (latest) tap while apart, and the watch logs another.
    untap(phone, 'w');
    untap(watch, 'w');
    tap(watch, 'w');
    await settle(cloud, phone, watch);

    expect(countOf(phone, 'w')).toBe(2);
    expect(countOf(watch, 'w')).toBe(2);
  });

  it('a count set outright (a new day) starts over, and later taps add to it', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const watch = newDevice('watch');
    addTask(phone, 'w', 'Water', { target_count: 8 });
    await settle(cloud, phone, watch);
    tap(phone, 'w');
    tap(watch, 'w');
    await settle(cloud, phone, watch);
    expect(countOf(phone, 'w')).toBe(2);

    later();
    const task = phone.db.dbGetAllTasks().find(t => t.id === 'w')!;
    phone.db.dbUpdateTask({ ...task, progressCount: 0, quotaTapTimes: [] }, task);
    tap(watch, 'w');
    await settle(cloud, phone, watch);

    expect(countOf(phone, 'w')).toBe(1);
    expect(countOf(watch, 'w')).toBe(1);
  });
});

/** One column of one row on one device. */
function valueOf(d: Device, table: string, id: string, column: string): unknown {
  return (d.raw.prepare(`SELECT "${column}" AS v FROM "${table}" WHERE id = ?`).get(id) as { v: unknown }).v;
}

/** A raw edit of any table, the way a store's write reaches the database: the tally triggers record it. */
function editRow(d: Device, table: string, id: string, fields: Record<string, unknown>): void {
  later();
  d.raw.prepare(
    `UPDATE "${table}" SET ${Object.keys(fields).map(c => `"${c}" = ?`).join(', ')} WHERE id = ?`
  ).run(...Object.values(fields), id);
}

describe('running counts changed on two devices apart', () => {
  it('adds both devices\' changes to a count kept for no period', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 't', 'Vitamins', { postpone_count: 2, supply_count: 30 });
    later();
    phone.raw.prepare("INSERT INTO recipes (id, name, name_key, created_at, cook_count) VALUES ('r', 'Dal', 'dal', '2026-10-01T00:00:00.000Z', 3)").run();
    await settle(cloud, phone, mac);

    editRow(phone, 'tasks', 't', { postpone_count: 3, supply_count: 29 });
    editRow(mac, 'tasks', 't', { postpone_count: 3, supply_count: 29 });
    editRow(phone, 'recipes', 'r', { cook_count: 4 });
    editRow(mac, 'recipes', 'r', { cook_count: 4 });
    await settle(cloud, phone, mac);

    for (const d of [phone, mac]) {
      expect(valueOf(d, 'tasks', 't', 'postpone_count')).toBe(4);
      expect(valueOf(d, 'tasks', 't', 'supply_count')).toBe(28);
      expect(valueOf(d, 'recipes', 'r', 'cook_count')).toBe(5);
    }
  });

  it('counts both devices\' first slips of a day from the same zero', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const watch = newDevice('watch');
    addTask(phone, 'h', 'No snacks', { slip_count: 2, slip_date: '2026-12-02' });
    await settle(cloud, phone, watch);

    editRow(phone, 'tasks', 'h', { slip_count: 1, slip_date: '2026-12-03' });
    editRow(watch, 'tasks', 'h', { slip_count: 1, slip_date: '2026-12-03' });
    editRow(watch, 'tasks', 'h', { slip_count: 2 });
    await settle(cloud, phone, watch);

    for (const d of [phone, watch]) {
      expect(valueOf(d, 'tasks', 'h', 'slip_count')).toBe(3);
      expect(valueOf(d, 'tasks', 'h', 'slip_date')).toBe('2026-12-03');
    }
  });

  it('keeps a count set to none, and a recount does not restamp the row', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 't', 'Vitamins', { supply_count: 30 });
    await settle(cloud, phone, mac);

    editRow(phone, 'tasks', 't', { supply_count: null });
    await settle(cloud, phone, mac);
    expect(valueOf(mac, 'tasks', 't', 'supply_count')).toBeNull();
    const stamp = valueOf(mac, 'tasks', 't', 'updated_at');
    await settle(cloud, phone, mac);
    expect(valueOf(mac, 'tasks', 't', 'updated_at')).toBe(stamp);
  });
});

describe('a device erased to join, so the phone stays the source', () => {
  async function eraseAndJoin(cloud: SyncTransport, d: Device): Promise<string> {
    later();
    const result = await joinAfterErasing(cloud, d.local, () => d.db.dbEraseForSyncJoin());
    return result.status;
  }

  it('counts only what a person entered as data of its own', () => {
    const mac = newDevice('mac');
    mac.db.dbSetSetting('theme', 'dark');
    expect(mac.db.dbHasOwnSyncData()).toBe(false);

    addTask(mac, 'm', 'Mac task');
    expect(mac.db.dbHasOwnSyncData()).toBe(true);
  });

  it('takes only the phone\'s data and sends the phone nothing, settings included', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    addTask(phone, 'a', 'Pay rent');
    phone.db.dbSetSetting('theme', 'phone-theme');
    await settle(cloud, phone);

    const mac = newDevice('mac');
    addTask(mac, 'm', 'Mac task');
    later();
    // Changed after the phone's, so it would win if it were sent.
    mac.db.dbSetSetting('theme', 'mac-theme');
    mac.db.dbSetSetting('anthropicApiKey', 'mac-key');

    expect(await eraseAndJoin(cloud, mac)).toBe('joined');
    await settle(cloud, phone, mac);

    expect(titles(phone)).toEqual(['Pay rent']);
    expect(titles(mac)).toEqual(['Pay rent']);
    expect(phone.db.dbGetSetting('theme')).toBe('phone-theme');
    expect(mac.db.dbGetSetting('theme')).toBe('phone-theme');
    // This device's own: a credential stays, and so does every migration flag,
    // since the rows arriving are already migrated.
    expect(mac.db.dbGetSetting('anthropicApiKey')).toBe('mac-key');
    expect(mac.db.dbGetSetting('effort_xxs_migration_done')).not.toBeNull();
  });

  it('leaves no deletion behind on a device that had synced, and gets back what only it wrote', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    addTask(mac, 'm', 'Written on the Mac');
    await settle(cloud, phone, mac);

    expect(await eraseAndJoin(cloud, mac)).toBe('joined');
    await settle(cloud, phone, mac);

    expect(titles(phone)).toEqual(['Pay rent', 'Written on the Mac']);
    expect(tasks(mac)).toEqual(tasks(phone));
  });

  it('hands back the deadline events the erased tasks held, so they can be deleted', () => {
    const mac = newDevice('mac');
    addTask(mac, 'm', 'Mac task', { calendar_event_id: 'ev-1', calendar_event_external_id: 'ext-1' });
    addTask(mac, 'n', 'No event');

    const erased = mac.db.dbEraseForSyncJoin();

    expect(erased.removedTaskEvents).toEqual([{ eventId: 'ev-1', externalId: 'ext-1' }]);
    expect(erased.removedMealEvents).toEqual([]);
    expect(titles(mac)).toEqual([]);
  });

  it('sends one deletion only: its own sharing report under the id it gave up', () => {
    const mac = newDevice('mac');
    const oldId = mac.db.dbGetDeviceId();
    mac.db.dbSetSetting(`syncServerSharing:${oldId}`, '{"healthLogs":false,"journal":false}');
    mac.db.dbSetSetting('syncServerSharing:phone', '{"healthLogs":true,"journal":false}');
    addTask(mac, 'm', 'Mac task');

    mac.db.dbEraseForSyncJoin();

    const deletions = mac.db.dbSyncChangesSince(null).deletions.map(d => d.rowKey);
    expect(deletions).toEqual([`syncServerSharing:${oldId}`]);
    expect(mac.db.dbGetDeviceId()).not.toBe(oldId);
  });

  it('erases nothing when the phone has not synced yet', async () => {
    const cloud = fakeICloud();
    const mac = newDevice('mac');
    addTask(mac, 'm', 'Mac task');

    expect(await eraseAndJoin(cloud, mac)).toBe('nothing-to-join');
    expect(titles(mac)).toEqual(['Mac task']);
  });
});

describe('compacting the history behind a snapshot', () => {
  /** Edits a task enough times on `d` to push past the threshold. */
  async function churn(cloud: SyncTransport, d: Device, others: Device[], times: number) {
    for (let i = 0; i < times; i++) {
      editTask(d, 'a', { title: `Pay rent ${i}` });
      await sync(cloud, d, ...others);
    }
  }

  it('shrinks the store, and a new device rebuilds the same state from what is left', async () => {
    const cloud = compactingICloud(6);
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    addTask(phone, 'b', 'Call mum');
    addTask(mac, 'c', 'Water plants');
    await settle(cloud, phone, mac);
    deleteTask(mac, 'c');
    await churn(cloud, phone, [mac], 10);
    await settle(cloud, phone, mac);

    expect(cloud.removedIds.length).toBeGreaterThan(0);
    const fresh = newDevice('new phone');
    await settle(cloud, fresh);

    expect(tasks(fresh)).toEqual(tasks(phone));
    expect(tasks(mac)).toEqual(tasks(phone));
    expect(titles(fresh)).toEqual(['Call mum', 'Pay rent 9']);
  });

  it('keeps a deletion for a device that was away while the history was compacted', async () => {
    const cloud = compactingICloud(4);
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    const ipad = newDevice('ipad');
    addTask(phone, 'a', 'Pay rent');
    addTask(phone, 'b', 'Call mum');
    await settle(cloud, phone, mac, ipad);
    // The iPad goes quiet. The task is deleted and the history compacted.
    deleteTask(mac, 'b');
    await churn(cloud, phone, [mac], 8);
    await settle(cloud, phone, mac);
    expect(cloud.removedIds.length).toBeGreaterThan(0);

    await settle(cloud, ipad);

    expect(titles(ipad)).toEqual(['Pay rent 7']);
  });

  it('never deletes a payload another device pushed after this one last pulled', async () => {
    const cloud = compactingICloud(4);
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    await settle(cloud, phone, mac);
    await churn(cloud, phone, [], 3);
    // The Mac's edit lands between the phone's pull and its compaction.
    cloud.afterNextPull(() => {
      addTask(mac, 'late', 'Book flights');
      const changes = mac.db.dbSyncChangesSince(mac.db.dbGetSyncCursor('cloudkit:push'));
      void cloud.push(JSON.stringify({ format: 1, deviceId: mac.local.deviceId(), ...changes }));
    });
    editTask(phone, 'a', { title: 'Pay rent (final)' });
    await sync(cloud, phone);
    expect(cloud.removedIds.length).toBeGreaterThan(0);

    const fresh = newDevice('new phone');
    await settle(cloud, fresh);

    expect(titles(fresh)).toContain('Book flights');
  });

  it('never deletes a payload it could only partly read, so a newer device still gets all of it', async () => {
    const cloud = compactingICloud(4);
    const phone = newDevice('phone');
    addTask(phone, 'a', 'Pay rent');
    await sync(cloud, phone);
    // A peer on a newer build sends a table this one doesn't have.
    await cloud.push(JSON.stringify({
      format: 1, deviceId: 'newer-build', since: null, until: '2026-10-19T00:00:00.000Z',
      tables: { future_things: [{ id: 'f1', updated_at: '2026-10-19T00:00:00.000Z' }] }, deletions: [],
    }));
    const newerPayloadId = [...cloud.live.keys()].at(-1)!;
    await churn(cloud, phone, [], 6);

    expect(cloud.removedIds.length).toBeGreaterThan(0);
    expect(cloud.live.has(newerPayloadId)).toBe(true);
  });

  it('two devices compacting the same history lose nothing', async () => {
    const cloud = compactingICloud(3);
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    addTask(mac, 'm', 'Mac only');
    await settle(cloud, phone, mac);
    for (let i = 0; i < 6; i++) {
      editTask(phone, 'a', { title: `Pay rent ${i}` });
      editTask(mac, 'm', { title: `Mac only ${i}` });
      await sync(cloud, phone, mac);
    }
    await settle(cloud, phone, mac);

    const fresh = newDevice('new phone');
    await settle(cloud, fresh);

    expect(titles(fresh)).toEqual(['Mac only 5', 'Pay rent 5']);
    expect(tasks(mac)).toEqual(tasks(phone));
  });
});

describe('a table whose key contains the key separator', () => {
  // gym_exercises ids are `gymId|exerciseId` (gymExerciseId), and the sync
  // layer joins a composite key with the same '|'. Splitting a single-column
  // key bound two values to one placeholder, which threw, rolled the whole
  // apply back and left the receiving device unable to sync past that payload.
  const saveGymExercise = (d: Device, id: string, notes: string): void => {
    later();
    d.raw.prepare(
      'INSERT OR REPLACE INTO gym_exercises (id, gym_id, exercise_id, notes) VALUES (?, ?, ?, ?)'
    ).run(id, id.split('|')[0], id.split('|')[1], notes);
  };
  const gymExercises = (d: Device): Array<{ id: string; notes: string }> =>
    d.raw.prepare('SELECT id, notes FROM gym_exercises ORDER BY id').all();

  it('a per-gym exercise row reaches the other device and its deletion follows', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addTask(phone, 'a', 'Pay rent');
    saveGymExercise(phone, 'g1|e1', 'Use the left rack');

    await settle(cloud, phone, mac);

    expect(gymExercises(mac)).toEqual([{ id: 'g1|e1', notes: 'Use the left rack' }]);
    expect(titles(mac)).toEqual(['Pay rent']);

    later();
    phone.raw.prepare('DELETE FROM gym_exercises WHERE id = ?').run('g1|e1');
    await settle(cloud, phone, mac);

    expect(gymExercises(mac)).toEqual([]);
  });

  it('restoring a backup that holds one succeeds', () => {
    const phone = newDevice('phone');
    saveGymExercise(phone, 'g1|e1', 'Use the left rack');
    const mac = newDevice('mac');

    mac.db.dbReplaceAllData(phone.db.dbExportTables());

    expect(gymExercises(mac)).toEqual([{ id: 'g1|e1', notes: 'Use the left rack' }]);
  });
});

describe('a category renamed on the losing side of a duplicate fold', () => {
  // Two devices each make "Gym" offline. The smaller id survives a fold, so the
  // mac (cat-a) folds the phone's (cat-z) away when it first hears of it.
  const addCategory = (d: Device, id: string, name: string): void => {
    later();
    d.raw.prepare('INSERT INTO categories (id, name, sort_order) VALUES (?, ?, 1)').run(id, name);
  };
  const editCategory = (d: Device, id: string, fields: Record<string, unknown>): void => {
    later();
    d.raw.prepare(
      `UPDATE categories SET ${Object.keys(fields).map(c => `"${c}" = ?`).join(', ')} WHERE id = ?`
    ).run(...Object.values(fields), id);
  };
  const categoryNames = (d: Device): string[] =>
    d.raw.prepare('SELECT name FROM categories ORDER BY name').all().map((r: { name: string }) => r.name);

  it('keeps both on both devices when the phone renames its copy before it hears of the fold', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addCategory(phone, 'cat-z', 'Gym');
    addCategory(mac, 'cat-a', 'Gym');

    await sync(cloud, phone);
    await sync(cloud, mac); // folds cat-z into cat-a
    expect(categoryNames(mac)).toEqual(['Gym']);

    editCategory(phone, 'cat-z', { name: 'Home' }); // before the phone has heard of the fold
    await settle(cloud, phone, mac);

    // The rename was lost on the mac while the phone kept both. Now both do.
    expect(categoryNames(phone)).toEqual(['Gym', 'Home']);
    expect(categoryNames(mac)).toEqual(['Gym', 'Home']);
  });

  it('still absorbs a stale copy of the loser, even after the survivor has been renamed', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addCategory(phone, 'cat-z', 'Gym');
    addCategory(mac, 'cat-a', 'Gym');

    await sync(cloud, phone);
    await sync(cloud, mac);
    editCategory(mac, 'cat-a', { name: 'Work' }); // the survivor is renamed
    editCategory(phone, 'cat-z', { sort_order: 5 }); // the loser is edited, name unchanged
    await sync(cloud, phone);
    await sync(cloud, mac);

    // Not brought back as a second "Gym": nothing about the loser's identity changed.
    expect(categoryNames(mac)).toEqual(['Work']);
  });

  it('leaves two devices that agree on one name as one', async () => {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const mac = newDevice('mac');
    addCategory(phone, 'cat-z', 'Gym');
    addCategory(mac, 'cat-a', 'Gym');

    await settle(cloud, phone, mac);

    expect(categoryNames(phone)).toEqual(['Gym']);
    expect(categoryNames(mac)).toEqual(['Gym']);
  });
});


/**
 * A laptop away for days comes back. Its day-rollover passes write synced rows
 * stamped "now", and the merge keeps the latest stamp, so passes run on its
 * stale copy before it has heard from the phone beat what the phone did in the
 * meantime. That is why they wait for a sync first (src/utils/catchUpSync.ts).
 * The rollover here is a stand-in for the real passes: every open row due
 * before today is moved to today, which is what the expiry sweep does to it.
 */
describe('a device back after days away', () => {
  const TODAY = '2026-12-02T17:00:00.000Z';

  function rollOverStale(d: Device): void {
    const stale = d.raw.prepare('SELECT id FROM tasks WHERE completed = 0 AND due_date < ?').all(TODAY) as { id: string }[];
    for (const { id } of stale) editTask(d, id, { due_date: TODAY });
  }

  function openIds(d: Device): string[] {
    return (d.raw.prepare('SELECT id FROM tasks WHERE completed = 0 ORDER BY id').all() as { id: string }[]).map(r => r.id);
  }

  async function phoneMovesOnWithoutTheLaptop() {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const laptop = newDevice('laptop');
    addTask(phone, 'x', 'Drink water', { due_date: '2026-11-23T17:00:00.000Z' });
    await settle(cloud, phone, laptop);
    // The days the laptop was away: the phone finished x and the one after it.
    editTask(phone, 'x', { completed: 1, completed_at: '2026-11-23T22:00:00.000Z' });
    addTask(phone, 'x1', 'Drink water', { due_date: '2026-11-24T17:00:00.000Z', completed: 1, completed_at: '2026-11-24T22:00:00.000Z' });
    addTask(phone, 'x2', 'Drink water', { due_date: TODAY });
    await sync(cloud, phone);
    return { cloud, phone, laptop };
  }

  it('pulling before its catch-up leaves one open occurrence on both devices', async () => {
    const { cloud, phone, laptop } = await phoneMovesOnWithoutTheLaptop();

    await sync(cloud, laptop);
    rollOverStale(laptop);
    await settle(cloud, phone, laptop);

    expect(openIds(phone)).toEqual(['x2']);
    expect(openIds(laptop)).toEqual(['x2']);
  });

  it('running its catch-up first reopens what the phone finished', async () => {
    const { cloud, phone, laptop } = await phoneMovesOnWithoutTheLaptop();

    rollOverStale(laptop);
    await settle(cloud, phone, laptop);

    expect(openIds(phone)).toEqual(['x', 'x2']);
  });
});

/**
 * A tablet offline overnight ends yesterday from its own old copy, while the
 * phone did things to it the tablet hasn't heard of. What a person did wins,
 * and the tablet's guess at the day fills in only what nobody touched.
 */
describe('a target whose day is ended by a device that was offline', () => {
  // Loaded here and not at the top: they open the settings store's own database.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { dayKeyOf } = require('../utils/dateUtils') as typeof import('../utils/dateUtils');
  const { planQuotaRollover } = require('../utils/quotaRollover') as typeof import('../utils/quotaRollover');
  const { buildCompletion } = require('../utils/taskCompletion') as typeof import('../utils/taskCompletion');
  /* eslint-enable @typescript-eslint/no-require-imports */

  const at = (days: number, hour: number): Date => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const nextId = derivedId(spawnSeed.occurrence('w'));

  const row = (d: Device, id: string) => d.db.dbGetAllTasks().find(t => t.id === id)!;

  /** What the store's `applyQuotaPlan` writes. */
  function endDay(d: Device): void {
    later();
    const tasks = d.db.dbGetAllTasks();
    const { closed, spawned } = planQuotaRollover(tasks);
    d.db.dbWriteQuotaRollover(closed, spawned.filter(s => !tasks.some(t => t.id === s.id)));
    for (const c of closed) d.db.dbCarryQuotaStreak(c, derivedId(spawnSeed.occurrence(c.id)));
  }

  /** The last tap of the day meets the target, as `completeTask` writes it. */
  function finish(d: Device, when: Date): void {
    later();
    const task = row(d, 'w');
    const { completed, nextTask } = buildCompletion(
      { ...task, progressCount: task.targetCount! - 1 }, { completedAt: when.toISOString() },
      { dayResetTime: '00:00', vacationMode: false, now: when, allTasks: [task], subtasks: [] },
    )!;
    d.db.dbTransaction(() => { d.db.dbUpdateTask(completed, task); d.db.dbInsertTask(nextTask!); });
  }

  async function pair(extra: Record<string, unknown> = {}) {
    const cloud = fakeICloud();
    const phone = newDevice('phone');
    const tablet = newDevice('tablet');
    addTask(phone, 'w', 'Drink water', {
      target_count: 3, due_date: at(-1, 12).toISOString(), recurrence_type: 'daily', recurrence_interval: 1,
      streak_count: 5, streak_date: at(-2, 0).toISOString(), prior_best_streak: 5, ...extra,
    });
    await settle(cloud, phone, tablet);
    return { cloud, phone, tablet };
  }

  const summary = (d: Device, id: string) => {
    const { completed, progressCount, streakCount, streakDate } = row(d, id);
    return { completed, progressCount, streakCount, streakDate: streakDate && dayKeyOf(new Date(streakDate)) };
  };

  it('leaves one the phone finished as it was finished', async () => {
    const { cloud, phone, tablet } = await pair();
    tap(phone, 'w');
    tap(phone, 'w');
    finish(phone, at(-1, 20));
    await sync(cloud, phone);
    endDay(tablet);
    expect(summary(tablet, 'w')).toMatchObject({ completed: true, progressCount: 0, streakCount: 0 });
    await settle(cloud, tablet, phone);

    for (const d of [phone, tablet]) {
      expect(summary(d, 'w')).toEqual({ completed: true, progressCount: 3, streakCount: 6, streakDate: dayKeyOf(at(-1, 0)) });
      expect(row(d, 'w').completedAt).toBe(at(-1, 20).toISOString());
      expect(summary(d, nextId)).toEqual({ completed: false, progressCount: 0, streakCount: 6, streakDate: dayKeyOf(at(-1, 0)) });
    }
  });

  it("keeps the new day's taps made on the offline device, on the streak the phone kept", async () => {
    const { cloud, phone, tablet } = await pair();
    finish(phone, at(-1, 20));
    await sync(cloud, phone);
    endDay(tablet);
    tap(tablet, nextId);
    expect(summary(tablet, nextId)).toMatchObject({ progressCount: 1, streakCount: 0 });
    await settle(cloud, tablet, phone);

    for (const d of [phone, tablet]) {
      expect(summary(d, nextId)).toEqual({ completed: false, progressCount: 1, streakCount: 6, streakDate: dayKeyOf(at(-1, 0)) });
      expect(row(d, nextId).priorBestStreak).toBe(row(d, 'w').priorBestStreak);
    }
  });

  it('counts the taps on one left short, once the day is closed again', async () => {
    const { cloud, phone, tablet } = await pair();
    tap(phone, 'w');
    tap(phone, 'w');
    await sync(cloud, phone);
    endDay(tablet);
    await settle(cloud, tablet, phone);
    endDay(tablet);
    endDay(phone);
    await settle(cloud, tablet, phone);

    for (const d of [phone, tablet]) {
      expect(summary(d, 'w')).toEqual({ completed: true, progressCount: 2, streakCount: 0, streakDate: null });
      expect(row(d, 'w').previousStreakCount).toBe(5);
      expect(d.db.dbGetAllTasks()).toHaveLength(2);
    }
  });

  it('adds the units it had not heard of to a total that carries on', async () => {
    const { cloud, phone, tablet } = await pair({ streak_counts_units: 1, quota_period: 'week', due_date: at(-7, 12).toISOString() });
    const unit = (d: Device): void => {
      later();
      const task = row(d, 'w');
      const now = new Date().toISOString();
      d.db.dbTransaction(() => {
        d.db.dbLogQuotaTap('w', now, 1);
        d.db.dbUpdateTask({ ...task, progressCount: task.progressCount + 1, streakCount: task.streakCount + 1, quotaTapTimes: [...(task.quotaTapTimes ?? []), now] }, task);
      });
    };
    unit(phone);
    unit(phone);
    await sync(cloud, phone);
    endDay(tablet);
    await settle(cloud, tablet, phone);
    endDay(tablet);
    endDay(phone);
    await settle(cloud, tablet, phone);

    for (const d of [phone, tablet]) {
      expect(summary(d, 'w')).toMatchObject({ completed: true, progressCount: 2, streakCount: 7 });
      expect(summary(d, nextId)).toMatchObject({ completed: false, progressCount: 0, streakCount: 7 });
    }
  });

  it("still ends the day on a device that didn't, when nothing else happened", async () => {
    const { cloud, phone, tablet } = await pair();
    const since = new Date().toISOString();
    expect(tablet.db.dbHasLocalChangesSince(since)).toBe(false);
    endDay(tablet);
    expect(tablet.db.dbHasLocalChangesSince(since)).toBe(true);
    await settle(cloud, tablet, phone);

    for (const d of [phone, tablet]) {
      expect(summary(d, 'w')).toMatchObject({ completed: true, progressCount: 0, streakCount: 0 });
      expect(summary(d, nextId)).toMatchObject({ completed: false, progressCount: 0, streakCount: 0 });
    }
  });

  it('keeps every tap when a sweep ends a day that counts past its target', async () => {
    const { cloud, phone, tablet } = await pair({ allow_overshoot: 1 });
    for (let i = 0; i < 5; i++) tap(phone, 'w');
    await sync(cloud, phone);
    for (const d of [phone, tablet]) {
      later();
      const task = row(d, 'w');
      d.db.dbClosingDay(() => d.db.dbUpdateTask({ ...task, completed: true, completedAt: at(-1, 23).toISOString(), streakCount: 6 }, task));
    }
    await settle(cloud, phone, tablet);

    for (const d of [phone, tablet]) expect(summary(d, 'w')).toMatchObject({ completed: true, progressCount: 5, streakCount: 6 });
  });
});

describe('entries sent to the sync server before they were held back from it', () => {
  const heldBack = { tables: [...HEALTH_SYNC_TABLES, ...JOURNAL_SYNC_TABLES], settingKeys: [] };

  function addMood(d: Device, id: string, note: string): void {
    later();
    d.raw.prepare("INSERT INTO mood_logs (id, logged_at, day_key, mood, note, symptoms, context_tags) VALUES (?, '2026-10-01T12:00:00.000Z', '2026-10-01', 3, ?, '[]', '[]')").run(id, note);
  }
  const moods = (d: Device): string[] => (d.raw.prepare('SELECT id FROM mood_logs ORDER BY id').all() as { id: string }[]).map(r => r.id);

  it('are deleted there when they are deleted here, and nothing newer is sent', async () => {
    const store = fakeICloud();
    const phone = newDevice('phone');
    const server = newDevice('server');
    addMood(phone, 'm1', 'Sent, then deleted');
    addMood(phone, 'm2', 'Sent, and kept');
    await settle(store, phone, server);
    expect(moods(server)).toEqual(['m1', 'm2']);

    const sent = store.records.length;
    const held: SyncTransport = { ...store, withhold: { ...heldBack, sendsDeletions: true } };
    addMood(phone, 'm3', 'Written while held back');
    later();
    phone.raw.prepare("UPDATE mood_logs SET note = 'Edited while held back' WHERE id = 'm2'").run();
    phone.raw.prepare("DELETE FROM mood_logs WHERE id = 'm1'").run();
    await sync(held, phone);
    await sync(store, server);

    expect(moods(phone)).toEqual(['m2', 'm3']);
    expect(moods(server)).toEqual(['m2']);
    const after = store.records.slice(sent).map(r => JSON.parse(r));
    expect(after).toHaveLength(1);
    expect(after[0].deletions).toEqual([{ table: 'mood_logs', rowKey: 'm1', deletedAt: expect.any(String) }]);
    expect(after[0].tables.mood_logs).toBeUndefined();
  });

  it('say nothing about it where deletions are held back too, as on iCloud', async () => {
    const store = fakeICloud();
    const phone = newDevice('phone');
    addMood(phone, 'm1', 'Never sent');
    addTask(phone, 'a', 'Pay rent');
    const icloud: SyncTransport = { ...store, withhold: heldBack };
    await sync(icloud, phone);
    later();
    phone.raw.prepare("DELETE FROM mood_logs WHERE id = 'm1'").run();
    await sync(icloud, phone);
    expect(store.records.join()).not.toMatch(/mood_logs|m1/);
  });
});
