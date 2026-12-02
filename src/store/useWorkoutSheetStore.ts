import { create } from 'zustand';
import type { WorkoutSheetProblem } from '../services/workoutSheet';
import { WORKOUT_SHEET_TOKEN_SECURE_KEY, loadSecureKey, saveSecureKey } from '../utils/secureApiKey';
import { isDemoModeActive } from '../utils/demoState';

/**
 * What Settings shows about sending workouts to a sheet: whether a token is
 * saved, how many workouts are waiting, and why the last send failed. Memory
 * only. The waiting list itself is a device-local setting
 * (`workoutSheetPending`) and the token never leaves the keychain; this holds
 * neither, only what the screen reads. `src/services/workoutSheet.ts` owns
 * sending, and `useWorkoutSheetSync` owns when.
 */

interface WorkoutSheetState {
  hasToken: boolean;
  waiting: number;
  /** Why the last send failed, or null after one that worked. */
  problem: WorkoutSheetProblem | null;
  problemDetail: string | null;
  lastSentAt: string | null;
  initialize: () => Promise<void>;
  /** Saves a token (an empty one removes it). Reports whether it stuck. */
  setToken: (token: string) => Promise<boolean>;
  setHasToken: (has: boolean) => void;
  setWaiting: (count: number) => void;
  setProblem: (problem: WorkoutSheetProblem, detail: string | null) => void;
  sent: (at: string) => void;
}

export const useWorkoutSheetStore = create<WorkoutSheetState>((set) => ({
  hasToken: false,
  waiting: 0,
  problem: null,
  problemDetail: null,
  lastSentAt: null,

  async initialize() {
    if (isDemoModeActive()) return;
    set({ hasToken: !!(await loadSecureKey(WORKOUT_SHEET_TOKEN_SECURE_KEY)) });
  },

  async setToken(token: string) {
    const trimmed = token.trim();
    const saved = await saveSecureKey(WORKOUT_SHEET_TOKEN_SECURE_KEY, trimmed, { readableWhileLocked: true });
    if (!saved) return false;
    set({ hasToken: !!trimmed, problem: null, problemDetail: null });
    return true;
  },

  setHasToken: has => set({ hasToken: has }),
  setWaiting: count => set({ waiting: count }),
  setProblem: (problem, detail) => set({ problem, problemDetail: detail }),
  sent: at => set({ problem: null, problemDetail: null, lastSentAt: at }),
}));
