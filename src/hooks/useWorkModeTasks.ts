import { useMemo } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import { filterByWorkMode, workModeActive } from '../utils/workMode';
import type { Task } from '../types';

/**
 * `tasks` narrowed to what Work mode shows on this device (`utils/workMode.ts`). For a
 * screen that reads the whole task array rather than a store lens selector, which
 * filter inside `useTaskStore`; the sibling of `useWithoutLockedTasks`, and used the
 * same way, around it. Returns the same array while Work mode is off, so a memo keyed
 * on it doesn't recompute.
 *
 * Not for a screen of finished history (Stats) or one that exists to fill in missing
 * details (Backfill): hiding those would only make the totals wrong.
 */
export function useWorkModeTasks(tasks: Task[]): Task[] {
  const workMode = useSettingsStore(s => s.workMode);
  return useMemo(() => {
    if (!workModeActive(workMode)) return tasks;
    // A subtask follows its top-level task, so the lookup has to hold every row.
    const byId = new Map(tasks.map(t => [t.id, t] as const));
    return filterByWorkMode(tasks, workMode, byId);
  }, [tasks, workMode]);
}
