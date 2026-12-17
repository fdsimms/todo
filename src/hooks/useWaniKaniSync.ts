import { useEffect } from 'react';
import { useFrankiStore } from '../store/useFrankiStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useWaniKaniStore } from '../store/useWaniKaniStore';

/**
 * Keeps the WaniKani tasks current. Call once from the root component.
 *
 * **dundundun doesn't read WaniKani.** Franki counts the queue and reports it
 * (`FrankiSnapshot.waniKani`), and `useFrankiSync` keeps that read fresh, so
 * this only carries the report across: into `useWaniKaniStore` whenever the
 * Franki read changes or one of the settings the snapshot depends on does.
 *
 * **It re-runs `checkWaniKaniTasks` when what it reads changes**: a new report,
 * or one of its settings. That check reads the store and never fetches, so it
 * is the only place it runs. It lives here rather than in either store
 * because `useTaskStore` already imports `useWaniKaniStore`, so a subscription
 * there reaching back would be an import cycle.
 */
export function useWaniKaniSync(): void {
  useEffect(() => {
    const check = () => useTaskStore.getState().checkWaniKaniTasks();
    const carry = () => useWaniKaniStore.getState().useFranki(useFrankiStore.getState().snapshot?.waniKani ?? null);

    carry();

    const unsubscribeSnapshot = useWaniKaniStore.subscribe((state, prev) => {
      if (state.snapshot !== prev.snapshot) check();
    });
    const unsubscribeFranki = useFrankiStore.subscribe((state, prev) => {
      if (state.snapshot?.waniKani !== prev.snapshot?.waniKani) carry();
    });
    const unsubscribeSettings = useSettingsStore.subscribe((state, prev) => {
      if (
        state.wanikaniReviewThreshold !== prev.wanikaniReviewThreshold ||
        state.wanikaniTaskCategory !== prev.wanikaniTaskCategory ||
        state.wanikaniNotify !== prev.wanikaniNotify ||
        state.wanikaniClientLink !== prev.wanikaniClientLink ||
        state.vacationMode !== prev.vacationMode
      ) {
        check();
      }
      // The snapshot's day and its presence follow these, so it is carried again rather than re-checked.
      if (
        state.initialized !== prev.initialized ||
        state.wanikaniTasks !== prev.wanikaniTasks ||
        state.dayResetTime !== prev.dayResetTime
      ) {
        useWaniKaniStore.getState().clear();
        carry();
      }
      // A different lesson limit or Apprentice cap changes what the tasks decide from the same snapshot.
      if (
        state.wanikaniLessonsPerDay !== prev.wanikaniLessonsPerDay ||
        state.wanikaniApprenticeCap !== prev.wanikaniApprenticeCap
      ) {
        check();
      }
    });

    return () => {
      unsubscribeSnapshot();
      unsubscribeFranki();
      unsubscribeSettings();
    };
  }, []);
}
