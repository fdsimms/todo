import type { Task } from '../types';
import { useProjectStore } from '../store/useProjectStore';
import { useTaskStore } from '../store/useTaskStore';
import type { NamedRow } from './siriNames';
import { displayTitleFor } from './visibilityUtils';
import { isNegativeTask } from './negativeHabits';
import { isProjectLocked } from '../store/useProjectLockStore';

/**
 * The open tasks a spoken name can mean, for Siri and for the check-off
 * Reminders list, so the two act on the same rows.
 */
export type TaskRow = NamedRow & { task: Task };

export function taskRows(): TaskRow[] {
  const store = useTaskStore.getState();
  const onToday = new Set(store.visibleTasks().map(t => t.id));
  const projects = new Map(useProjectStore.getState().projects.map(p => [p.id, p.title]));
  return store.tasks
    .filter(t => !t.completed && !t.archived && !t.parentId && !isNegativeTask(t) && !isProjectLocked(t.projectId))
    .map(task => ({
      id: task.id,
      name: displayTitleFor(task),
      detail: (task.projectId ? projects.get(task.projectId) : null) ?? task.category,
      near: onToday.has(task.id),
      task,
    }));
}
