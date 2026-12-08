import { create } from 'zustand';
import { fetchRecordmendations, type RecordmendationsProblem } from '../services/recordmendations';
import { isDemoModeActive } from '../utils/demoState';
import { createRefreshGuard } from '../utils/refreshGuard';
import { RECORDMENDATIONS_KEY_SECURE_KEY, loadSecureKey, saveSecureKey } from '../utils/secureApiKey';
import type { RecordmendationsSnapshot } from '../utils/recordmendationsTasks';
import { useSettingsStore } from './useSettingsStore';

/**
 * The last read of the person's Recordmendations server, held in memory:
 * `useFrankiStore`'s shape, for its reason. It is another app's answer, not
 * this app's data, so there is no table. `checkRecordmendationsTasks`
 * (`useTaskStore.ts`) reads whatever is here and never fetches; this store
 * owns getting it here, and `useRecordmendationsSync` owns when.
 *
 * The key itself is never held here, only whether there is one. It is read
 * out of the keychain at each fetch.
 */

interface RecordmendationsState {
  snapshot: RecordmendationsSnapshot | null;
  /** Why the last read failed, or null after one that worked. */
  problem: RecordmendationsProblem | null;
  /** The server's own sentence about the failure, when it gave one. */
  problemDetail: string | null;
  hasToken: boolean;
  refreshing: boolean;
  /** Reads whether a key is saved. Called once from `useRecordmendationsSync`. */
  initialize: () => Promise<void>;
  /** Saves a key (an empty one removes it) and reads with it. Reports whether it stuck. */
  setToken: (token: string) => Promise<boolean>;
  /** Reads the server if the snapshot is stale or `force` is set, and nothing else is already reading. */
  refresh: (force?: boolean) => Promise<void>;
  /** Forgets the snapshot, and drops a read in flight. */
  clear: () => void;
}

/** How old a snapshot may be before the next trigger replaces it: Franki's figure. */
export const RECORDMENDATIONS_SNAPSHOT_STALE_MS = 5 * 60 * 1000;

const snapshotGuard = createRefreshGuard();

function isSnapshotStale(snapshot: RecordmendationsSnapshot | null): boolean {
  if (!snapshot) return true;
  const fetchedAt = Date.parse(snapshot.fetchedAt);
  if (Number.isNaN(fetchedAt)) return true;
  return Date.now() - fetchedAt >= RECORDMENDATIONS_SNAPSHOT_STALE_MS;
}

export const useRecordmendationsStore = create<RecordmendationsState>((set, get) => ({
  snapshot: null,
  problem: null,
  problemDetail: null,
  hasToken: false,
  refreshing: false,

  async initialize() {
    if (isDemoModeActive()) return;
    const token = await loadSecureKey(RECORDMENDATIONS_KEY_SECURE_KEY);
    set({ hasToken: !!token });
  },

  async setToken(token: string) {
    const trimmed = token.trim();
    // Readable while locked: the background run reads it (backgroundRefresh.ts).
    const saved = await saveSecureKey(RECORDMENDATIONS_KEY_SECURE_KEY, trimmed, { readableWhileLocked: true });
    if (!saved) return false;
    snapshotGuard.invalidate();
    set({ hasToken: !!trimmed, problem: null, problemDetail: null, snapshot: null, refreshing: false });
    if (trimmed) void get().refresh(true);
    return true;
  },

  async refresh(force = false) {
    if (isDemoModeActive()) return;
    if (get().refreshing) return;
    if (!useSettingsStore.getState().recordmendationsTasks) return;
    if (!force && !isSnapshotStale(get().snapshot)) return;
    set({ refreshing: true });
    const guard = snapshotGuard.begin();
    try {
      const token = await loadSecureKey(RECORDMENDATIONS_KEY_SECURE_KEY);
      if (!snapshotGuard.isCurrent(guard)) return;
      if (!token) {
        set({ hasToken: false });
        return;
      }
      const result = await fetchRecordmendations(token);
      if (!result) return;
      if (!snapshotGuard.isCurrent(guard)) return;
      if (!result.ok) {
        // A refused key's snapshot is no longer anybody's to act on. Any other
        // failure keeps the last read, WaniKani's call.
        set(result.problem === 'unauthorized'
          ? { problem: result.problem, problemDetail: result.detail, snapshot: null }
          : { problem: result.problem, problemDetail: result.detail });
        return;
      }
      set({ snapshot: result.snapshot, problem: null, problemDetail: null, hasToken: true });
    } finally {
      if (snapshotGuard.isCurrent(guard)) set({ refreshing: false });
    }
  },

  clear() {
    snapshotGuard.invalidate();
    set({ snapshot: null, problem: null, problemDetail: null, refreshing: false });
  },
}));
