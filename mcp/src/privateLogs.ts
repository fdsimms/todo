/**
 * Taking the health logs or the journal off this server when the person asks,
 * from the phone, with that group's switch off (Settings › Data & reset › Sync).
 *
 * The server holds them twice: the replica's own rows, which is what an agent
 * reads, and the payloads they arrived in, kept 90 days for a device catching
 * up. Both go, with any write preview that quotes one, and four rules keep that from costing anybody data:
 *
 * - **No deletion record is left.** Every DELETE writes a tombstone by trigger,
 *   and one that stayed would go out with the replica's next push and delete
 *   the entries on every phone. They are taken back in the same transaction.
 * - **Nothing else syncs meanwhile** (`SyncGate.exclusive`). A run already going
 *   could have read the rows, and would put them back.
 * - **What is removed is what the person was told about.** `check` lists the
 *   rows, the phone compares them with its own and says what only the server
 *   has, and `remove` refuses when they are no longer the same rows: an agent
 *   may have logged something in between that no phone has yet.
 * - **A payload keeps its place in the store** (`SyncStore.rewrite`), so no
 *   device's cursor moves. Its deletions stay, since those name no entry's
 *   content and a phone may still be waiting for them.
 *
 * SQL here rather than on the replica or in `database.ts`: the phone loads that
 * file, and a delete that no other device hears about must not be there to call.
 */
import { createHash } from 'crypto';
import {
  CURSOR_KEY_PREFIX,
  PRIVATE_LOG_GROUPS,
  SYNC_DELETIONS_TABLE,
  SYNC_RECEIVED_TABLE,
  SYNC_TRACKED_TABLES,
  rowKeyExpr,
  type PrivateLogKind,
  type ServerSharing,
} from '../../src/db/syncTracking';
import { HTTP_SYNC_SOURCE } from '../../src/utils/httpSyncTransport';
import { SHARING_DEVICE_DAYS, type HeldRow, type LogCheck, type LogRemoval, type StillShared } from '../../src/utils/serverLogs';
import type { SyncChangeSet } from '../../src/utils/syncMerge';
import type { ShimDatabase } from './expoSqliteShim';
import type { Replica } from './replica';
import type { SyncGate } from './syncGate';
import type { SyncStore } from './syncStore';

export interface PrivateLogs {
  /** Whether the server holds anything of each group. Cheap: the phone asks when its Sync settings open. */
  holds(): ServerSharing;
  check(kind: PrivateLogKind, deviceId: string): Promise<LogCheck>;
  remove(kind: PrivateLogKind, deviceId: string, token: string): Promise<LogRemoval>;
}

interface Deps {
  /** The replica's own handle, the one `database.ts` holds. */
  db: ShimDatabase;
  store: Pick<SyncStore, 'latestSeq' | 'holdsAny' | 'lastArrival' | 'rewrite'>;
  replica: Pick<Replica, 'sync' | 'refresh' | 'serverSharingReports'>;
  gate: Pick<SyncGate, 'exclusive'>;
  /** Drops the write previews, which can quote an entry for a day after it (`ConfirmTokens.clear`). */
  clearPreviews: () => void;
  now?: () => Date;
}

/** A pull brings one page, so a replica that is behind needs several. */
const MAX_CATCH_UP_RUNS = 50;

export function isPrivateLogKind(value: unknown): value is PrivateLogKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PRIVATE_LOG_GROUPS, value);
}

/** The group's tables with the SQL for each row's key, spelled as a tombstone spells it (`rowKeyExpr`). */
function tablesOf(kind: PrivateLogKind): { name: string; key: string }[] {
  return PRIVATE_LOG_GROUPS[kind].tables.map(name => {
    const table = SYNC_TRACKED_TABLES.find(t => t.name === name);
    if (!table) throw new Error(`${name} is not a synced table.`);
    return { name, key: rowKeyExpr(table) };
  });
}

/**
 * Text only a payload carrying one of the group's rows contains. Matched
 * against the stored JSON, where a quote inside somebody's own words is
 * escaped, so nothing they typed can look like one.
 */
export function payloadMarks(kind: PrivateLogKind): string[] {
  const { tables, settingKeys } = PRIVATE_LOG_GROUPS[kind];
  return [...tables.map(t => `"${t}":[{`), ...settingKeys.map(k => `"key":"${k}"`)];
}

/** One stored payload without the group's rows. Everything else in it, deletions included, stays. */
export function payloadWithout(kind: PrivateLogKind, payload: string): string {
  const { tables, settingKeys } = PRIVATE_LOG_GROUPS[kind];
  const parsed = JSON.parse(payload) as SyncChangeSet;
  const kept: SyncChangeSet['tables'] = {};
  let dropped = false;
  for (const [name, rows] of Object.entries(parsed.tables ?? {})) {
    if (tables.includes(name)) {
      dropped = true;
      continue;
    }
    kept[name] = name === 'settings' ? rows.filter(r => !settingKeys.includes(String(r.key))) : rows;
    if (kept[name].length !== rows.length) dropped = true;
  }
  return dropped ? JSON.stringify({ ...parsed, tables: kept }) : payload;
}

export function createPrivateLogs({ db, store, replica, gate, clearPreviews, now = () => new Date() }: Deps): PrivateLogs {
  const placeholders = (values: readonly string[]) => values.map(() => '?').join(', ');

  const heldRows = (kind: PrivateLogKind): HeldRow[] => {
    const rows: HeldRow[] = [];
    const add = (table: string, found: { key: string; updated_at: string | null }[]) => {
      for (const r of found) rows.push([table, r.key, r.updated_at]);
    };
    for (const { name, key } of tablesOf(kind)) {
      add(name, db.getAllSync(`SELECT ${key} AS key, updated_at FROM "${name}" ORDER BY 1`));
    }
    const { settingKeys } = PRIVATE_LOG_GROUPS[kind];
    if (settingKeys.length > 0) {
      add('settings', db.getAllSync(`SELECT key, updated_at FROM settings WHERE key IN (${placeholders(settingKeys)}) ORDER BY key`, [...settingKeys]));
    }
    return rows;
  };

  const tokenFor = (rows: readonly HeldRow[]): string => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

  /** The newest payload the replica has read, which is behind the store until something asks it a question. */
  const readUpTo = (): number => {
    const pulled = db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [`${CURSOR_KEY_PREFIX}${HTTP_SYNC_SOURCE}:pull`]);
    return Number(pulled?.value ?? 0) || 0;
  };

  /** Everything in the store applied to the replica, and everything the replica wrote sent to it. */
  const catchUp = async (): Promise<void> => {
    for (let run = 0; run < MAX_CATCH_UP_RUNS; run++) {
      const summary = await replica.sync();
      // No store to sync with: what the replica has is all there is.
      if (summary === null) return;
      if (summary.problem !== null) throw new Error(summary.problem);
      if (readUpTo() >= store.latestSeq()) return;
    }
    throw new Error('The server is still catching up with what your devices sent.');
  };

  /** The device that still sends the group and synced most recently, or null. The one asking has its switch off. */
  const stillShared = (kind: PrivateLogKind, asking: string): StillShared | null => {
    const since = new Date(now().getTime() - SHARING_DEVICE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const last = replica.serverSharingReports()
      .filter(r => r[kind] && r.deviceId !== asking)
      .map(r => store.lastArrival(`"deviceId":${JSON.stringify(r.deviceId)}`, since))
      .filter((at): at is string => at !== null)
      .sort()
      .pop();
    return last ? { status: 'shared', lastSyncedAt: last } : null;
  };

  const forgetRows = (kind: PrivateLogKind): void => {
    const { settingKeys } = PRIVATE_LOG_GROUPS[kind];
    const targets = [
      ...tablesOf(kind).map(t => ({ ...t, where: '1 = 1', values: [] as string[] })),
      ...(settingKeys.length > 0
        ? [{ name: 'settings', key: 'key', where: `key IN (${placeholders(settingKeys)})`, values: [...settingKeys] }]
        : []),
    ];
    const secureDelete = db.getFirstSync<{ secure_delete: number }>('PRAGMA secure_delete')?.secure_delete ?? 0;
    db.execSync('PRAGMA secure_delete = ON');
    try {
      db.withTransactionSync(() => {
        for (const { name, key, where, values } of targets) {
          const keys = JSON.stringify(
            db.getAllSync<{ key: string }>(`SELECT ${key} AS key FROM "${name}" WHERE ${where}`, values).map(r => r.key)
          );
          db.runSync(`DELETE FROM "${name}" WHERE ${where}`, values);
          // The trigger's tombstones for exactly these rows. One already there
          // for another row is a real deletion, and a phone may be owed it.
          for (const record of [SYNC_DELETIONS_TABLE, SYNC_RECEIVED_TABLE]) {
            db.runSync(`DELETE FROM ${record} WHERE table_name = ? AND row_key IN (SELECT value FROM json_each(?))`, [name, keys]);
          }
        }
      });
      // The log beside the file still holds the rows until this.
      db.getAllSync('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      db.execSync(`PRAGMA secure_delete = ${secureDelete}`);
    }
  };

  return {
    holds() {
      const any = (kind: PrivateLogKind): boolean => {
        const { tables, settingKeys } = PRIVATE_LOG_GROUPS[kind];
        return tables.some(t => db.getFirstSync(`SELECT 1 AS present FROM "${t}" LIMIT 1`) !== null)
          || (settingKeys.length > 0
            && db.getFirstSync(`SELECT 1 AS present FROM settings WHERE key IN (${placeholders(settingKeys)}) LIMIT 1`, [...settingKeys]) !== null)
          // Sent, and not read into the replica yet.
          || store.holdsAny(payloadMarks(kind), readUpTo());
      };
      return { healthLogs: any('healthLogs'), journal: any('journal') };
    },

    check: (kind, deviceId) => gate.exclusive(async (): Promise<LogCheck> => {
      await catchUp();
      const shared = stillShared(kind, deviceId);
      if (shared) return shared;
      const rows = heldRows(kind);
      // A payload can outlive its rows: an entry deleted since is gone from
      // the replica, and what it said is still in the payload that brought it.
      if (rows.length === 0 && !store.holdsAny(payloadMarks(kind))) return { status: 'none' };
      return { status: 'held', rows, token: tokenFor(rows) };
    }),

    remove: (kind, deviceId, token) => gate.exclusive(async (): Promise<LogRemoval> => {
      await catchUp();
      const shared = stillShared(kind, deviceId);
      if (shared) return shared;
      if (tokenFor(heldRows(kind)) !== token) return { status: 'changed' };
      // Nothing below awaits, so nothing can sync between the two. The payloads
      // first: stopped halfway, the rows are still here, `holds` still says so,
      // and asking again finishes it.
      store.rewrite(payloadMarks(kind), payload => payloadWithout(kind, payload));
      forgetRows(kind);
      clearPreviews();
      replica.refresh();
      return { status: 'removed' };
    }),
  };
}
