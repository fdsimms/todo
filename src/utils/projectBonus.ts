import type { CoinEntry, Project, Task } from '../types';
import { useRewardStore } from '../store/useRewardStore';
import { isOpenEnded } from './listMode';

/**
 * The coin bonus for completing a project, as the task store and the MCP replica
 * both pay it. The rule is `projectBonusFor` (`rewards.ts`); this is the one
 * place that decides which projects qualify and which tasks count, so the app
 * and Claude can't disagree about it.
 *
 * Never for an ongoing project or a list (`isOpenEnded`): those have no finish
 * line, and every other "you're done" path already refuses them.
 */
export function payProjectBonus(
  project: Pick<Project, 'id' | 'title' | 'ongoing' | 'list'>,
  tasks: readonly Pick<Task, 'id' | 'projectId'>[],
): CoinEntry | null {
  if (isOpenEnded(project)) return null;
  const ids = new Set(tasks.filter(t => t.projectId === project.id).map(t => t.id));
  return useRewardStore.getState().recordProjectBonus(project.id, ids, `Project complete: ${project.title}`, new Date().toISOString());
}

/**
 * Whether the task just completed was the last one its project was waiting on,
 * for the "complete projects when their tasks are done" setting. Never an
 * ongoing project or a list: a running list has no finish line.
 */
export function finishesProject(
  project: Pick<Project, 'completed' | 'archived' | 'ongoing' | 'list'>,
  progress: { done: number; total: number },
): boolean {
  return progress.total > 0 && progress.done === progress.total
    && !project.completed && !project.archived && !isOpenEnded(project);
}

/**
 * Whether this task's completion is what completed the project, so reopening
 * the task reopens the project with it. The setting stamps the project with the
 * task's own completion time, which is how they are told apart from a project
 * the person marked complete themselves: that one stays complete.
 */
export function completedByTask(
  project: Pick<Project, 'completed' | 'completedAt'>,
  task: Pick<Task, 'completedAt'>,
): boolean {
  return project.completed && task.completedAt !== null && project.completedAt === task.completedAt;
}

/** Reopening a project takes its bonus back. Returns what was removed, for an undo to write again. */
export function takeBackProjectBonus(projectId: string): CoinEntry[] {
  return useRewardStore.getState().takeBackProjectBonus(projectId);
}
