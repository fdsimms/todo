import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { drainSharedCalendarFiles } from '../utils/sharedCalendarFiles';
import { resetToToday } from '../navigation/navigationRef';

/**
 * Picks up the calendar files the share extension saved (`targets/todo-share/`),
 * at launch and each time the app returns to the foreground, which is when a
 * share made in another app lands. The events go to `useSharedEventStore` and
 * Today opens the first in the event card; this lands on Today so there is a
 * screen to do it.
 */
export function useSharedCalendarFiles(): void {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;

    const refresh = async (): Promise<void> => {
      if ((await drainSharedCalendarFiles()) > 0) resetToToday();
    };

    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, []);
}
