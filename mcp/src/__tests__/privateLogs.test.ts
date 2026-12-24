/**
 * Taking the health logs or the journal off the server, end to end: a phone's
 * own database, the server's replica and the payload store, trading payloads
 * through the real sync loop.
 *
 * The case that matters is the first one. Every DELETE here writes a deletion
 * record by trigger, and a record that got out would delete the entries on
 * every phone, which is the one thing the button promises not to do.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { ShimDatabase } from '../expoSqliteShim';
import type { SyncTransport } from '../../../src/utils/syncEngine';
import { runSync } from '../../../src/utils/syncEngine';
import { HEALTH_SYNC_TABLES, PRIVATE_LOG_GROUPS, serverSharingKey, SYNC_TRACKED_TABLES, type PrivateLogKind } from '../../../src/db/syncTracking';
import type { HeldRow } from '../../../src/utils/serverLogs';
import { createPrivateLogs, isPrivateLogKind, payloadMarks, payloadWithout } from '../privateLogs';
import { createSyncGate } from '../syncGate';
import { openSyncStore, type SyncStore } from '../syncStore';

let mockPath = ':memory:';
let mockLast: ShimDatabase;

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mockLast = require('../expoSqliteShim').openShimDatabase(mockPath);
    return mockLast;
  },
}));

type DatabaseModule = typeof import('../../../src/db/database');

interface Peer {
  db: DatabaseModule;
  raw: ShimDatabase;
  id: string;
  /** One sync with the store, holding back the groups named. */
  sync: (holdBack?: PrivateLogKind[]) => Promise<void>;
  titles: (table: string, column: string) => string[];
}

let dir: string;
let store: SyncStore;
let server: Peer;
let phone: Peer;
let clearPreviews: jest.Mock;
let now: Date;

function open(file: string): Peer {
  mockPath = join(dir, file);
  let db!: DatabaseModule;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    db = require('../../../src/db/database');
  });
  const raw = mockLast;
  db.initDatabase();
  const sync = async (holdBack: PrivateLogKind[] = []) => {
    const groups = holdBack.map(k => PRIVATE_LOG_GROUPS[k]);
    const transport: SyncTransport = {
      name: 'server',
      sendsImages: false,
      push: async payload => { store.push(payload); },
      pull: async since => store.pull(since),
      ...(groups.length > 0
        ? { withhold: { tables: groups.flatMap(g => g.tables), settingKeys: groups.flatMap(g => g.settingKeys), sendsDeletions: true } }
        : {}),
    };
    const result = await runSync(transport, {
      deviceId: db.dbGetDeviceId,
      isSyncable: db.isSyncableDatabase,
      changesSince: db.dbSyncChangesSince,
      apply: db.dbApplySyncChanges,
      getCursor: db.dbGetSyncCursor,
      setCursor: db.dbSetSyncCursor,
    });
    if (result.status !== 'ok') throw new Error(result.reason);
  };
  return {
    db, raw, id: db.dbGetDeviceId(), sync,
    titles: (table, column) => raw.getAllSync<{ v: string }>(`SELECT ${column} AS v FROM ${table} ORDER BY 1`).map(r => r.v),
  };
}

const logMood = (peer: Peer, id: string, note: string) =>
  peer.raw.runSync("INSERT INTO mood_logs (id, logged_at, day_key, mood, note) VALUES (?, '2026-12-01T12:00:00.000Z', '2026-12-01', 3, ?)", [id, note]);
const write = (peer: Peer, id: string, text: string) =>
  peer.raw.runSync("INSERT INTO journal_entries (id, kind, logged_at, day_key, text) VALUES (?, 'journal', '2026-12-01T12:00:00.000Z', '2026-12-01', ?)", [id, text]);
const addTask = (peer: Peer, id: string, title: string) =>
  peer.raw.runSync("INSERT INTO tasks (id, title, created_at) VALUES (?, ?, '2026-12-01T12:00:00.000Z')", [id, title]);
const report = (peer: Peer, healthLogs: boolean, journal: boolean, id = peer.id) =>
  peer.db.dbSetSetting(serverSharingKey(id), JSON.stringify({ healthLogs, journal }));

const logs = () => createPrivateLogs({
  db: server.raw,
  store,
  replica: {
    sync: async () => { await server.sync(); return { problem: null } as never; },
    refresh: () => {},
    serverSharingReports: () => server.raw
      .getAllSync<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key LIKE 'syncServerSharing:%'")
      .map(r => ({ deviceId: r.key.slice('syncServerSharing:'.length), ...JSON.parse(r.value) })),
  },
  gate: createSyncGate(async () => {}, 0),
  clearPreviews,
  now: () => now,
});

/** A check, then the removal it was for. */
async function removeAll(kind: PrivateLogKind = 'healthLogs'): Promise<HeldRow[]> {
  const check = await logs().check(kind, phone.id);
  if (check.status !== 'held') throw new Error(`Nothing to remove: ${check.status}`);
  expect(await logs().remove(kind, phone.id, check.token)).toEqual({ status: 'removed' });
  return check.rows;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'private-logs-'));
  store = openSyncStore(join(dir, 'payloads.db'));
  server = open('server.db');
  phone = open('phone.db');
  clearPreviews = jest.fn();
  now = new Date();
  logMood(phone, 'm1', 'slept badly');
  write(phone, 'j1', 'a long day');
  addTask(phone, 't1', 'Buy milk');
  phone.db.dbSetSetting('nutritionLimits', '{"caffeine":200}');
  phone.db.dbSetSetting('dayResetTime', '05:00');
  report(phone, true, true);
  await phone.sync();
  await server.sync();
  report(phone, false, false);
  await phone.sync(['healthLogs', 'journal']);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('removing a group from the server', () => {
  it('leaves every entry on the phone, however often the two sync afterwards', async () => {
    expect(server.titles('mood_logs', 'note')).toEqual(['slept badly']);
    await removeAll();
    expect(server.titles('mood_logs', 'note')).toEqual([]);

    for (let i = 0; i < 3; i++) {
      await server.sync();
      await phone.sync(['healthLogs', 'journal']);
    }
    expect(phone.titles('mood_logs', 'note')).toEqual(['slept badly']);
    expect(phone.db.dbGetSetting('nutritionLimits')).toBe('{"caffeine":200}');
    expect(server.titles('mood_logs', 'note')).toEqual([]);
  });

  it('leaves no deletion record behind for any table in either group', async () => {
    await removeAll('healthLogs');
    await removeAll('journal');
    expect(server.raw.getAllSync('SELECT * FROM sync_deletions')).toEqual([]);
  });

  it('takes only its own group, and nothing else', async () => {
    await removeAll('healthLogs');
    expect(server.titles('journal_entries', 'text')).toEqual(['a long day']);
    expect(server.titles('tasks', 'title')).toEqual(['Buy milk']);
    expect(server.db.dbGetSetting('nutritionLimits')).toBeNull();
    expect(server.db.dbGetSetting('dayResetTime')).toBe('05:00');
    expect(clearPreviews).toHaveBeenCalledTimes(1);
  });

  it('takes them out of the stored payloads too, so a device joining later gets everything but them', async () => {
    await removeAll('healthLogs');
    await removeAll('journal');
    const later = open('later.db');
    await later.sync();
    expect(later.titles('tasks', 'title')).toEqual(['Buy milk']);
    expect(later.titles('mood_logs', 'note')).toEqual([]);
    expect(later.titles('journal_entries', 'text')).toEqual([]);
  });

  it('leaves none of the text in the files themselves', async () => {
    const onDisk = () => readdirSync(dir)
      .filter(f => !f.startsWith('phone'))
      .filter(f => /slept badly|a long day/.test(readFileSync(join(dir, f), 'latin1')));
    expect(onDisk()).not.toEqual([]);
    await removeAll('healthLogs');
    await removeAll('journal');
    expect(onDisk()).toEqual([]);
  });

  it('sends everything again when the switch comes back on', async () => {
    await removeAll('healthLogs');
    // What `markNothingSent` and `settleHealthLogResend` do on the phone.
    phone.db.dbSetSyncCursor('server:push', '1970-01-01T00:00:00.000Z');
    await phone.sync(['journal']);
    await server.sync();
    expect(server.titles('mood_logs', 'note')).toEqual(['slept badly']);
  });

  it('keeps a real deletion waiting there for a phone that has not heard of it', async () => {
    logMood(phone, 'm2', 'fine');
    await phone.sync();
    await server.sync();
    server.raw.runSync("DELETE FROM mood_logs WHERE id = 'm2'");
    await removeAll('healthLogs');
    await phone.sync(['healthLogs', 'journal']);
    expect(phone.titles('mood_logs', 'id')).toEqual(['m1']);
  });
});

describe('checking first', () => {
  it('lists what is there, which the phone counts against its own', async () => {
    logMood(server, 'm9', 'logged by Claude');
    const check = await logs().check('healthLogs', phone.id);
    if (check.status !== 'held') throw new Error(check.status);
    expect(check.rows.map(([table, key]) => `${table} ${key}`)).toEqual(['mood_logs m1', 'mood_logs m9', 'settings nutritionLimits']);

    // On the phone as soon as it syncs, which it does before it asks.
    expect(phone.db.dbCountRowsNotHeld(check.rows)).toBe(1);
    await phone.sync(['healthLogs', 'journal']);
    expect(phone.db.dbCountRowsNotHeld(check.rows)).toBe(0);
  });

  it('refuses to remove anything but the rows it listed', async () => {
    const check = await logs().check('healthLogs', phone.id);
    if (check.status !== 'held') throw new Error(check.status);
    logMood(server, 'm9', 'logged by Claude');
    expect(await logs().remove('healthLogs', phone.id, check.token)).toEqual({ status: 'changed' });
    expect(server.titles('mood_logs', 'id')).toEqual(['m1', 'm9']);
  });

  it('says there is nothing once it has gone', async () => {
    await removeAll();
    expect(await logs().check('healthLogs', phone.id)).toEqual({ status: 'none' });
  });

  it('still offers a payload whose rows were deleted since', async () => {
    phone.raw.runSync("DELETE FROM journal_entries WHERE id = 'j1'");
    await phone.sync(['healthLogs', 'journal']);
    const check = await logs().check('journal', phone.id);
    expect(check).toMatchObject({ status: 'held', rows: [] });
  });
});

describe('another device that still sends them', () => {
  const tablet = 'tablet-1';
  beforeEach(async () => {
    report(phone, true, false, tablet);
    await phone.sync(['healthLogs', 'journal']);
    store.push(JSON.stringify({ format: 1, deviceId: tablet, since: null, until: '', tables: {}, deletions: [] }));
  });

  it('stops the removal, and says when it last synced', async () => {
    const answer = await logs().check('healthLogs', phone.id);
    expect(answer).toEqual({ status: 'shared', lastSyncedAt: expect.stringMatching(/^\d{4}-/) });
    expect(await logs().remove('healthLogs', phone.id, 'any')).toEqual(answer);
    expect(server.titles('mood_logs', 'id')).toEqual(['m1']);
  });

  it('stops only the group it sends', async () => {
    expect((await logs().check('journal', phone.id)).status).toBe('held');
  });

  it('stops counting once it has not synced for two weeks, since a phone that is gone never says so', async () => {
    now = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
    expect((await logs().check('healthLogs', phone.id)).status).toBe('held');
  });

  it('is never the device that is asking', async () => {
    expect((await logs().check('healthLogs', tablet)).status).toBe('held');
  });
});

describe('what the server says it holds', () => {
  it('answers for each group', async () => {
    expect(logs().holds()).toEqual({ healthLogs: true, journal: true });
    await removeAll('journal');
    expect(logs().holds()).toEqual({ healthLogs: true, journal: false });
  });

  it('counts what has arrived and not been read into the replica yet', async () => {
    await removeAll('journal');
    write(phone, 'j2', 'another day');
    await phone.sync(['healthLogs']);
    expect(server.titles('journal_entries', 'id')).toEqual([]);
    expect(logs().holds().journal).toBe(true);
  });
});

describe('payloads', () => {
  it('are left exactly as they were when they hold none of the group', () => {
    const payload = JSON.stringify({ tables: { tasks: [{ id: 't', title: '"mood_logs":[{ "key":"nutritionLimits"' }] }, deletions: [] });
    expect(payloadMarks('healthLogs').some(mark => payload.includes(mark))).toBe(false);
    expect(payloadWithout('healthLogs', payload)).toBe(payload);
  });

  it('keep their deletions and everything beside the group', () => {
    const payload = { format: 1, tables: { mood_logs: [{ id: 'm' }], tasks: [{ id: 't' }], settings: [{ key: 'nutritionLimits' }, { key: 'dayResetTime' }] }, deletions: [{ table: 'mood_logs', rowKey: 'x', deletedAt: 'd' }] };
    expect(JSON.parse(payloadWithout('healthLogs', JSON.stringify(payload)))).toEqual({
      ...payload, tables: { tasks: [{ id: 't' }], settings: [{ key: 'dayResetTime' }] },
    });
  });

  it('are found for every table and setting a phone holds back', () => {
    for (const kind of ['healthLogs', 'journal'] as const) {
      const { tables, settingKeys } = PRIVATE_LOG_GROUPS[kind];
      for (const name of tables) {
        expect(SYNC_TRACKED_TABLES.some(t => t.name === name)).toBe(true);
        expect(payloadMarks(kind).some(m => JSON.stringify({ tables: { [name]: [{ id: 'a' }] } }).includes(m))).toBe(true);
      }
      for (const key of settingKeys) {
        expect(payloadMarks(kind).some(m => JSON.stringify({ tables: { settings: [{ key, value: '1' }] } }).includes(m))).toBe(true);
      }
    }
    expect(PRIVATE_LOG_GROUPS.healthLogs.tables).toBe(HEALTH_SYNC_TABLES);
  });
});

it('knows its two groups by name and nothing else', () => {
  expect(isPrivateLogKind('journal')).toBe(true);
  expect(isPrivateLogKind('constructor')).toBe(false);
  expect(isPrivateLogKind(undefined)).toBe(false);
});
