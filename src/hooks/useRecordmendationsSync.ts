import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRecordmendationsStore } from '../store/useRecordmendationsStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';

/** How often an open, foregrounded app reads the server again: Franki's figure. */
const FOREGROUND_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Keeps the Recordmendations tasks current. Call once from the root component.
 * `useFrankiSync`'s two jobs, for its reasons: it keeps the read fresh (on
 * mount, when a setting the read depends on changes, on coming to the
 * foreground, and on an interval while the app is in front), and it re-runs
 * `checkRecordmendationsTasks` when what that check reads changes. The check
 * reads the store and never fetches.
 */
export function useRecordmendationsSync(): void {
  useEffect(() => {
    const check = () => useTaskStore.getState().checkRecordmendationsTasks();
    const refresh = (force = false) => {
      const s = useSettingsStore.getState();
      if (s.initialized && s.recordmendationsTasks) void useRecordmendationsStore.getState().refresh(force);
    };

    void useRecordmendationsStore.getState().initialize();

    const unsubscribeSnapshot = useRecordmendationsStore.subscribe((state, prev) => {
      if (state.snapshot !== prev.snapshot) check();
    });
    const unsubscribeSettings = useSettingsStore.subscribe((state, prev) => {
      if (
        state.recordmendationsTaskCategory !== prev.recordmendationsTaskCategory ||
        state.vacationMode !== prev.vacationMode
      ) {
        check();
      }
      // A new address is a new server to read.
      if (
        state.initialized !== prev.initialized ||
        state.recordmendationsTasks !== prev.recordmendationsTasks ||
        state.recordmendationsServer !== prev.recordmendationsServer
      ) {
        if (state.recordmendationsTasks) refresh(true);
        else useRecordmendationsStore.getState().clear();
      }
    });

    refresh();

    let interval: ReturnType<typeof setInterval> | null = null;
    const startInterval = () => {
      if (interval === null) interval = setInterval(() => refresh(), FOREGROUND_REFRESH_INTERVAL_MS);
    };
    const stopInterval = () => {
      if (interval !== null) clearInterval(interval);
      interval = null;
    };
    if (AppState.currentState === 'active') startInterval();

    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refresh();
        startInterval();
      } else {
        stopInterval();
      }
    });

    return () => {
      unsubscribeSnapshot();
      unsubscribeSettings();
      subscription.remove();
      stopInterval();
    };
  }, []);
}
