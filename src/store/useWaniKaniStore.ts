import { create } from 'zustand';
import { isDemoModeActive } from '../utils/demoState';
import type { FrankiWaniKani } from '../utils/frankiTasks';
import { snapshotFromFranki, type WaniKaniSnapshot } from '../utils/wanikaniTasks';
import { useSettingsStore } from './useSettingsStore';

/**
 * WaniKani's queue as the tasks read it, held in memory: `useTransitStore`'s
 * shape, for its reason. dundundun has no connection to WaniKani of its own;
 * Franki counts the queue (words it studies itself already left out) and
 * reports it, and `useFrankiStore` reads that report. `useFranki` turns the
 * report into a snapshot, and `useWaniKaniSync` and the background run call
 * it whenever the Franki read changes. `checkWaniKaniTasks` (`useTaskStore.ts`)
 * reads whatever is here and never fetches.
 */

interface WaniKaniState {
  snapshot: WaniKaniSnapshot | null;
  /** Takes Franki's last WaniKani report (null when it has none), and keeps the snapshot it was already holding when nothing changed. */
  useFranki: (report: FrankiWaniKani | null) => void;
  /** Forgets the snapshot. */
  clear: () => void;
}

export const useWaniKaniStore = create<WaniKaniState>((set, get) => ({
  snapshot: null,

  useFranki(report) {
    if (isDemoModeActive()) return;
    const settings = useSettingsStore.getState();
    if (!settings.wanikaniTasks || !report) {
      if (get().snapshot !== null) set({ snapshot: null });
      return;
    }
    const next = snapshotFromFranki(report, settings.dayResetTime);
    const before = get().snapshot;
    // The same report again is the same snapshot, so a Franki read that learned nothing new re-runs no check.
    if (before && before.fetchedAt === next.fetchedAt && before.dayKey === next.dayKey) return;
    set({ snapshot: next });
  },

  clear() {
    set({ snapshot: null });
  },
}));
