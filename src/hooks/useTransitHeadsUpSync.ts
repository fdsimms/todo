import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useTransitStore } from '../store/useTransitStore';
import { scheduleTransitHeadsUp } from '../utils/notifications';

// The same floor `useDailyAgendaSync` uses: a bulk write touches the task
// array many times in a row and only the settled result is worth scheduling.
const DEBOUNCE_MS = 300;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSoon(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void scheduleTransitHeadsUp(useTaskStore.getState().tasks);
  }, DEBOUNCE_MS);
}

/**
 * Keeps the pending evening subway heads-up matching tomorrow's trips and the
 * MTA's latest planned work. Call once from the root component.
 *
 * Its text is worked out when it is scheduled, so it has to be rebuilt
 * whenever what it reads changes: the "Leave for" tasks (an event added or
 * moved), the feed snapshot (the only place the MTA's answer arrives, and the
 * trigger that matters most, since the app can't read it again before the
 * notice fires), and the settings. Coming to the foreground rebuilds it too,
 * because an app iOS keeps alive for days would otherwise fire a notice and
 * never schedule the next one.
 *
 * It lives in `src/hooks/` beside `useTravelTaskSync` for the same reason:
 * `useTaskStore` already imports the transit store, so a subscription inside
 * either that reached back into the task store would be an import cycle.
 */
export function useTransitHeadsUpSync(): void {
  useEffect(() => {
    const unsubscribeTasks = useTaskStore.subscribe((state, prev) => {
      if (state.tasks !== prev.tasks) scheduleSoon();
    });
    const unsubscribeTransit = useTransitStore.subscribe((state, prev) => {
      if (state.snapshot !== prev.snapshot) scheduleSoon();
    });
    const unsubscribeSettings = useSettingsStore.subscribe((state, prev) => {
      if (
        state.transitHeadsUp !== prev.transitHeadsUp ||
        state.transitHeadsUpTime !== prev.transitHeadsUpTime ||
        state.transitHeadsUpMorningOnly !== prev.transitHeadsUpMorningOnly ||
        state.transitAlerts !== prev.transitAlerts ||
        state.transitLines !== prev.transitLines ||
        state.dayResetTime !== prev.dayResetTime ||
        state.quietHoursStart !== prev.quietHoursStart ||
        state.quietHoursEnd !== prev.quietHoursEnd ||
        state.use24HourTime !== prev.use24HourTime
      ) {
        scheduleSoon();
      }
    });
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') scheduleSoon();
    });

    return () => {
      unsubscribeTasks();
      unsubscribeTransit();
      unsubscribeSettings();
      subscription.remove();
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    };
  }, []);
}
