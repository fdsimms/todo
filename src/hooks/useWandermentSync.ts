import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useTaskStore } from '../store/useTaskStore';
import { useWandermentStore } from '../store/useWandermentStore';

const INTERVAL_MS = 10 * 60 * 1000;
/** A run of edits or check-offs is sent once, after it settles. */
const SETTLE_MS = 5_000;

/** Keeps Wanderment in step while connected: on launch, on coming to the front, on an interval and after tasks change. */
export function useWandermentSync(): void {
  useEffect(() => {
    const sync = () => void useWandermentStore.getState().sync();
    void useWandermentStore.getState().initialize().then(sync);

    let settle: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = useTaskStore.subscribe((state, prev) => {
      if (state.tasks === prev.tasks || !useWandermentStore.getState().connected) return;
      if (settle) clearTimeout(settle);
      settle = setTimeout(sync, SETTLE_MS);
    });
    const interval = setInterval(() => { if (AppState.currentState === 'active') sync(); }, INTERVAL_MS);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') sync(); });

    return () => {
      unsubscribe();
      subscription.remove();
      clearInterval(interval);
      if (settle) clearTimeout(settle);
    };
  }, []);
}
