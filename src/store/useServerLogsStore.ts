/**
 * Taking the health logs or the journal back off the sync server, once their
 * switch in Settings is off. What is said to the person is in
 * `utils/serverLogs`; what the server does is mcp/src/privateLogs.ts.
 *
 * Its own store rather than more of `useSyncStore`: nothing here runs on its
 * own or belongs to a sync, and only the two rows in Sync settings read it.
 */
import { create } from 'zustand';
import { dbCountRowsNotHeld, dbGetDeviceId } from '../db/database';
import type { PrivateLogKind, ServerSharing } from '../db/syncTracking';
import { isDemoModeActive } from '../utils/demoState';
import {
  checkServerLogs, fetchHeldLogs, isHttpSyncConfigured, removeServerLogs, type HttpSyncConfig,
} from '../utils/httpSyncTransport';
import { loadSecureKey, SYNC_TOKEN_SECURE_KEY } from '../utils/secureApiKey';
import { REMOVAL_CHANGED, STILL_SYNCING, stillSharedMessage } from '../utils/serverLogs';
import { markNothingSent, syncAndWait, useSyncStore } from './useSyncStore';

/** How long a removal waits for the sync before it. */
export const SYNC_BEFORE_REMOVAL_MS = 60_000;

/** What a tap on the row leads to. `confirm` has something to delete and what it would cost. */
export type RemovalAsk =
  | { status: 'confirm'; onlyThere: number; token: string }
  | { status: 'none' }
  | { status: 'refused'; reason: string };

export type RemovalOutcome = { status: 'removed' } | { status: 'refused'; reason: string };

interface ServerLogsState {
  /**
   * What the server says it holds. Null until it has answered, and with a
   * server too old to be asked, which can't remove anything either.
   */
  held: ServerSharing | null;
  /** The group being checked or removed. */
  busy: PrivateLogKind | null;
  refresh: () => Promise<void>;
  /** Syncs, then asks the server what it would delete. Deletes nothing. */
  ask: (kind: PrivateLogKind) => Promise<RemovalAsk>;
  /** Deletes what `ask` was told about, and only that. */
  remove: (kind: PrivateLogKind, token: string) => Promise<RemovalOutcome>;
}

async function serverConfig(): Promise<HttpSyncConfig | null> {
  if (isDemoModeActive()) return null;
  const config = { url: useSyncStore.getState().serverUrl, token: await loadSecureKey(SYNC_TOKEN_SECURE_KEY) };
  return isHttpSyncConfigured(config) ? config : null;
}

const reasonOf = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'The sync server did not respond.');

const NO_SERVER = 'No sync server is set up.';

export const useServerLogsStore = create<ServerLogsState>((set, get) => {
  /** Runs `work` unless one is running already, which a second tap would otherwise start beside it. */
  const once = async <T extends { status: string }>(
    kind: PrivateLogKind, work: (config: HttpSyncConfig) => Promise<T>
  ): Promise<T | { status: 'refused'; reason: string }> => {
    if (get().busy) return { status: 'refused', reason: STILL_SYNCING };
    set({ busy: kind });
    try {
      const config = await serverConfig();
      if (!config) return { status: 'refused', reason: NO_SERVER };
      return await work(config);
    } catch (e) {
      return { status: 'refused', reason: reasonOf(e) };
    } finally {
      set({ busy: null });
    }
  };

  const nothingThere = (kind: PrivateLogKind): void => {
    markNothingSent(kind);
    const { held } = get();
    if (held) set({ held: { ...held, [kind]: false } });
  };

  return {
    held: null,
    busy: null,

    refresh: async () => {
      const config = await serverConfig();
      if (!config) {
        set({ held: null });
        return;
      }
      try {
        const held = await fetchHeldLogs(config);
        // The address can change while the old server is answering.
        if (config.url !== useSyncStore.getState().serverUrl) return;
        set({ held });
        if (held && !held.healthLogs) markNothingSent('healthLogs');
        if (held && !held.journal) markNothingSent('journal');
      } catch {
        // Offline, or a server from before it could be asked. The rows only
        // offer what the server has said it can do, and a failing sync has its
        // own line on this screen.
        set({ held: null });
      }
    },

    ask: kind => once<RemovalAsk>(kind, async config => {
      // So what is only on the server comes here first, and so no run that
      // started with the switch on is still sending. One that won't finish
      // could put the entries back after they were removed.
      if (!await syncAndWait(SYNC_BEFORE_REMOVAL_MS)) return { status: 'refused', reason: STILL_SYNCING };
      const check = await checkServerLogs(config, kind, dbGetDeviceId());
      if (check.status === 'shared') return { status: 'refused', reason: stillSharedMessage(kind, check.lastSyncedAt) };
      if (check.status === 'none') {
        nothingThere(kind);
        return { status: 'none' };
      }
      return { status: 'confirm', onlyThere: dbCountRowsNotHeld(check.rows), token: check.token };
    }),

    remove: (kind, token) => once<RemovalOutcome>(kind, async config => {
      const removal = await removeServerLogs(config, kind, dbGetDeviceId(), token);
      if (removal.status === 'shared') return { status: 'refused', reason: stillSharedMessage(kind, removal.lastSyncedAt) };
      if (removal.status === 'changed') return { status: 'refused', reason: REMOVAL_CHANGED };
      nothingThere(kind);
      return { status: 'removed' };
    }),
  };
});
