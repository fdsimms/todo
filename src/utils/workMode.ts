import type { Task } from '../types';

/**
 * Work mode: a device-local switch that narrows every task list on this device to
 * the categories and projects the person picked, so a work laptop does not show
 * the dentist. It is never synced (`SYNCED_SETTING_KEYS` is an allowlist and does
 * not name it), because "this machine is for work" is a fact about the machine.
 *
 * **One predicate for every reader.** `matchesWorkMode` is the only place the
 * rule lives. The task store's lens selectors call it, so Today, Later,
 * Unscheduled, Inbox and their badges agree; the reminder scheduler calls it, so
 * a task that is hidden does not ping; and any list that takes a raw task array
 * (search, a category page, the widget) filters through `filterByWorkMode`.
 *
 * The rule, in the order it is decided:
 * - Off, or nothing picked: every task matches. Picking nothing narrows nothing,
 *   because "on, and everything filed is hidden" is not a state anyone wants.
 * - A subtask follows its top-level task, since a subtask carries no category or
 *   project of its own.
 * - A task filed under nothing (no category and no project, which includes every
 *   Inbox task) always matches: it has not been called personal.
 * - Otherwise it matches when its category is picked OR its project is picked. A
 *   task in a picked project still shows under an unpicked category.
 */
export interface WorkMode {
  enabled: boolean;
  /** Category names, which is how `Task.category` refers to a category. */
  categories: string[];
  /** Project ids. */
  projectIds: string[];
}

export const DEFAULT_WORK_MODE: WorkMode = { enabled: false, categories: [], projectIds: [] };

/** Whether anything is picked, which is what lets Work mode be switched on. */
export function workModeHasPicks(mode: WorkMode): boolean {
  return mode.categories.length > 0 || mode.projectIds.length > 0;
}

/** Whether Work mode is narrowing anything right now. */
export function workModeActive(mode: WorkMode): boolean {
  return mode.enabled && workModeHasPicks(mode);
}

/**
 * Whether a task shows under Work mode. `byId` resolves a subtask to its top-level
 * task; omit it where only top-level tasks are ever passed (the store lenses).
 */
export function matchesWorkMode(
  task: Task,
  mode: WorkMode,
  byId?: ReadonlyMap<string, Task>,
): boolean {
  if (!workModeActive(mode)) return true;
  let root = task;
  // A parent chain is one level deep today; the guard keeps a bad row from looping.
  for (let hops = 0; root.parentId && hops < 8; hops++) {
    const parent = byId?.get(root.parentId);
    if (!parent) return true;
    root = parent;
  }
  if (root.parentId) return true;
  if (root.category == null && root.projectId == null) return true;
  if (root.category != null && mode.categories.includes(root.category)) return true;
  if (root.projectId != null && mode.projectIds.includes(root.projectId)) return true;
  return false;
}

/** Narrows a list, handing back the same array when Work mode is not narrowing. */
export function filterByWorkMode<T extends Task>(
  tasks: T[],
  mode: WorkMode,
  byId?: ReadonlyMap<string, Task>,
): T[] {
  if (!workModeActive(mode)) return tasks;
  return tasks.filter(t => matchesWorkMode(t, mode, byId));
}

/** Reads the stored value back, dropping anything that is not the right shape. */
export function parseWorkMode(raw: string | null): WorkMode {
  if (!raw) return DEFAULT_WORK_MODE;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkMode> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_WORK_MODE;
    const strings = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    return {
      enabled: parsed.enabled === true,
      categories: strings(parsed.categories),
      projectIds: strings(parsed.projectIds),
    };
  } catch {
    return DEFAULT_WORK_MODE;
  }
}

/** Adds or removes one value from a pick list, in the order it was picked. */
export function togglePick(picks: readonly string[], value: string): string[] {
  return picks.includes(value) ? picks.filter(p => p !== value) : [...picks, value];
}

/**
 * The category a new task should start with while Work mode is on: the default one
 * when it is picked or when there is none (an unfiled task always shows), otherwise
 * the first picked category, so a task added from quick add does not disappear.
 */
export function workModeCategory(category: string | null, mode: WorkMode): string | null {
  if (!workModeActive(mode) || category === null) return category;
  if (mode.categories.includes(category) || mode.categories.length === 0) return category;
  return mode.categories[0];
}

/** Whether a category's own list row shows: only the picked ones while Work mode narrows. */
export function categoryInWorkMode(name: string, mode: WorkMode): boolean {
  return !workModeActive(mode) || mode.categories.includes(name);
}

/** A project's list row shows when it is picked, or filed under a picked category. */
export function projectInWorkMode(project: { id: string; category?: string | null }, mode: WorkMode): boolean {
  if (!workModeActive(mode)) return true;
  return mode.projectIds.includes(project.id) || (!!project.category && mode.categories.includes(project.category));
}

/**
 * A drag on a list narrowed by Work mode hands back only the rows on screen. Lays
 * them into the slots those rows already hold in the full order, so the hidden ones
 * keep their places (the same rule as `reorderProjects`).
 */
export function reorderWithinFull(full: readonly string[], reordered: readonly string[]): string[] {
  const moving = new Set(reordered);
  const queue = reordered.filter(k => full.includes(k));
  return full.map(k => (moving.has(k) ? queue.shift()! : k));
}
