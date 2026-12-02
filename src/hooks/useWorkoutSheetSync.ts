import { useEffect } from 'react';
import { AppState } from 'react-native';
import { flushWorkoutSheet, refreshWorkoutSheetWaiting } from '../services/workoutSheet';
import { useSettingsStore } from '../store/useSettingsStore';
import { useWorkoutSheetStore } from '../store/useWorkoutSheetStore';

/**
 * Retries the workouts waiting to go to the trainer's sheet: at launch, each
 * time the app comes to the front, and when something the send depends on
 * changes (the switch, the address, a token being saved). Call once from the
 * root component. The first attempt at a workout is made when it finishes
 * (`queueWorkoutSheet`); this is only the retry, for a send that failed or a
 * workout finished with no signal.
 */
export function useWorkoutSheetSync(): void {
  useEffect(() => {
    const flush = () => {
      if (useSettingsStore.getState().initialized) void flushWorkoutSheet();
    };

    void useWorkoutSheetStore.getState().initialize().then(() => {
      refreshWorkoutSheetWaiting();
      flush();
    });

    const unsubscribeSettings = useSettingsStore.subscribe((state, prev) => {
      if (
        state.initialized !== prev.initialized ||
        state.workoutSheetEnabled !== prev.workoutSheetEnabled ||
        state.workoutSheetUrl !== prev.workoutSheetUrl
      ) {
        flush();
      }
    });
    const unsubscribeToken = useWorkoutSheetStore.subscribe((state, prev) => {
      if (state.hasToken && !prev.hasToken) flush();
    });
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') flush();
    });

    return () => {
      unsubscribeSettings();
      unsubscribeToken();
      subscription.remove();
    };
  }, []);
}
