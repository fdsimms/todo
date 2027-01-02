/**
 * Every write an agent makes, recorded in the app's Activity ledger.
 *
 * The ledger (`unattended_log`) is where the phone answers "where did this
 * come from": it already holds what the app's own passes wrote, and it syncs.
 * An agent's writes land on the phone the same way the generators' do, by
 * themselves and with nobody looking at the app, so they belong in the same
 * place, under the name "Claude", with a way back for the ones about a task
 * (`src/utils/agentRevert.ts` decides when one is still offered).
 *
 * A wrapper over the replica rather than a line in each write, so a write
 * cannot be added without being recorded: every method named here is the
 * replica's own, called unchanged, and its entry is written after it returns.
 * A write that throws records nothing, which is right, since nothing changed.
 *
 * **The effect, as the ledger's rules ask** (see `UnattendedEntry`): an edit
 * records the fields it changed, before and after, and no other part of the
 * task; a completion records the completion and not the next occurrence it
 * spawned. A ledger write that fails is swallowed for the reason the app's own
 * store swallows one: a lost line on a screen must not turn into a write that
 * looks failed to the agent and is retried.
 */
import type { Task, UnattendedEntry, UnattendedRevert, UnattendedSubject, WorkoutRoutine, WorkoutSession, WorkoutSet } from '../../src/types';
import type { ProjectPlanStep, Replica } from './replica';
import { describeSchedule } from '../../src/utils/medicationSchedule';
import { PROJECT_REVERT_FIELDS, deletedPersonRevert, deletedProjectRevert, deletedStackRevert } from '../../src/utils/agentRecordRevert';
import { deletedTaskRevert } from '../../src/utils/agentRevert';
import { catalogRevertOf, catalogSnapshot, deletedItemRevert } from '../../src/utils/agentCatalogRevert';
import { leftoverSnapshot, pantryRevertOf, pantrySnapshot, type PantryItemSnapshot } from '../../src/utils/agentPantryRevert';
import { catalogExercise, exerciseName } from '../../src/utils/exerciseCatalog';
import { diffPrograms, diffRoutines, summarizeDiff, summarizeProgramDiff } from '../../src/utils/routineVersions';
import { EQUIPMENT_LABELS } from '../../src/utils/workoutData';

export interface AgentLedgerEntry {
  action: UnattendedEntry['action'];
  subject: UnattendedSubject;
  /**
   * Stored, and it goes to iCloud with the rest of the Activity log. An entry about a health or journal
   * record is titled by kind ('Medication', 'Food log'), never by its name: the tables it is about are withheld from
   * iCloud (`HEALTH_SYNC_TABLES`). The name belongs in `note`. `privateLedgerTitles.test.ts` checks it.
   */
  title: string;
  taskId: string | null;
  /** The row an entry about something other than a task is about. See `UnattendedEntry.recordId`. */
  recordId?: string | null;
  count?: number;
  /** What the preview says for this effect, when the action and fields alone read too vaguely. Not recorded. */
  note?: string;
  /** Appended to whatever the preview says for this effect, for a fact the fields can't carry. Not recorded. */
  suffix?: string;
  revert?: UnattendedRevert | null;
}

/** How a rule list is named on the Activity screen, matching the rule sheets' titles. */
const RULE_LIST_LABEL: Record<string, string> = {
  title: 'Title',
  weather: 'Weather',
  event: 'Event',
  health: 'Health',
  screenTime: 'Screen time',
  blockOffer: 'Block for coins',
};

type LooseRule = Record<string, unknown> & { id?: string };

const HEALTH_METRIC_LABEL: Record<string, string> = {
  steps: 'steps', sleepHours: 'hours of sleep', exerciseMinutes: 'exercise minutes', sodiumMg: 'sodium (mg)',
  proteinG: 'protein (g)', satFatG: 'saturated fat (g)', fiberG: 'fiber (g)', sugarG: 'sugar (g)',
  caffeineMg: 'caffeine (mg)', waterMl: 'water (mL)', calorieKcal: 'calories',
};

function hourLabel(h: number): string {
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}

/** One rule in the words its sheet would use: when it fires, then what it adds. */
export function describeRule(type: string, rule: LooseRule): string {
  const extras = [rule.category && `category ${rule.category}`, typeof rule.estimatedMinutes === 'number' && `${rule.estimatedMinutes} min`,
    typeof rule.medicationName === 'string' && rule.medicationName && `logs a dose of ${rule.medicationName}`,
    typeof rule.logMealSlot === 'string' && rule.logMealSlot && 'logs to the food log'].filter(Boolean).join(', ');
  const adds = `${typeof rule.title === 'string' && rule.title ? `add the task "${rule.title}"` : 'add a task'}${extras ? ` (${extras})` : ''}`;
  const off = rule.enabled === false ? ' (off)' : '';
  switch (type) {
    case 'health': {
      const metric = HEALTH_METRIC_LABEL[String(rule.metric)] ?? String(rule.metric);
      // An under rule asks whether the day has reached a number by an hour; an
      // over rule fires the moment it's passed, from that hour on, so "by 12 AM"
      // read as though it were only checked at midnight.
      const over = rule.direction === 'over';
      const hour = typeof rule.checkpointHour !== 'number' ? ''
        : !over ? ` by ${hourLabel(rule.checkpointHour)}`
        : rule.checkpointHour === 0 ? ' at any point in the day'
        : ` from ${hourLabel(rule.checkpointHour)} on`;
      return `when ${metric} is ${rule.direction ?? 'under'} ${rule.threshold}${hour}, ${adds}${off}`;
    }
    case 'weather': return `when the forecast is ${rule.condition}, ${adds}${off}`;
    case 'screenTime': return `after ${rule.thresholdMinutes} minutes in the watched apps, ${adds}${off}`;
    case 'blockOffer': return `each day, offer a ${rule.minutes}-minute block for ${rule.coins} coins, ${adds}${off}`;
    case 'event': {
      const words = Array.isArray(rule.matches) ? rule.matches.map(m => `"${m}"`).join(', ') : '';
      const when = rule.afterEvent ? 'after' : rule.beforeLeaving ? 'before leaving for' : `${rule.leadDays ?? 0} day(s) before`;
      return `${when} an event titled ${words}, ${adds}${off}`;
    }
    case 'title': {
      const words = Array.isArray(rule.keywords) ? rule.keywords.map(k => `"${k}"`).join(', ') : '';
      const filed = [
        rule.category && `category ${rule.category}`,
        rule.projectId && 'a project',
        Array.isArray(rule.tags) && rule.tags.length > 0 && `tags ${rule.tags.join(', ')}`,
        typeof rule.priority === 'number' && rule.priority > 0 && `priority ${rule.priority}`,
        typeof rule.effort === 'number' && rule.effort > 0 && `effort ${rule.effort}`,
        rule.linkUrl && 'a link',
        rule.stripKeyword && 'the word removed from the title',
      ].filter(Boolean).join(', ');
      return `when a task title ${rule.match === 'startsWith' ? 'starts with' : 'contains'} ${words}${filed ? `, file it under ${filed}` : ''}${off}`;
    }
    default: return `${String(rule.title ?? rule.id ?? 'rule')}${off}`;
  }
}

/** Fields that are the app's own bookkeeping, not something a person set. */
const isBookkeeping = (key: string) => key.startsWith('last');

/** What a rule-list write did, one clause per rule added, removed or changed. */
export function describeRuleListChange(type: string, before: readonly LooseRule[], after: readonly LooseRule[]): string {
  const label = RULE_LIST_LABEL[type] ?? type;
  const byId = new Map(before.map(r => [r.id, r]));
  const clauses: string[] = [];
  for (const r of after) {
    const old = byId.get(r.id);
    byId.delete(r.id);
    if (!old) { clauses.push(`Add a ${label} rule: ${describeRule(type, r)}`); continue; }
    const changed = Object.keys(r).filter(k => !isBookkeeping(k) && !same(old[k], r[k]));
    if (changed.length === 0) continue;
    const parts = changed.map(k => `${k} from ${same(old[k], null) ? 'none' : JSON.stringify(old[k])} to ${same(r[k], null) ? 'none' : JSON.stringify(r[k])}`);
    clauses.push(`Change a ${label} rule (${describeRule(type, r)}): ${parts.join(', ')}`);
  }
  for (const r of byId.values()) clauses.push(`Delete a ${label} rule: ${describeRule(type, r)}`);
  return clauses.length > 0 ? clauses.join('; ') : `Save the ${label} rules with no change`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const humanize = (k: string) => k.replace(/([A-Z])/g, ' $1').toLowerCase();
const clockOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const snippet = (text: string) => (text.length <= 30 ? `"${text}"` : `"${text.slice(0, 30)}..."`);

/**
 * What a patch changes, by field, for a preview line: a short value is shown,
 * a list gives its length, anything longer just names the field. With `before`,
 * a value is shown against what it replaces.
 */
export function describePatch(patch: object, before?: object | null): string {
  const was = (before ?? {}) as Record<string, unknown>;
  // `apply` is how confirmWrites runs a handler, not a field a handler's
  // spread arguments change.
  return Object.entries(patch as Record<string, unknown>).filter(([k, v]) => k !== 'apply' && v !== undefined).map(([k, v]) => {
    const name = humanize(k);
    const old = was[k];
    if (Array.isArray(v)) return Array.isArray(old) ? `${name} from ${old.length} to ${v.length}` : `${name} replaced (${v.length})`;
    if (v === null) return `${name} cleared`;
    if (typeof v === 'string') {
      if (v.length > 40) return `${name} changed`;
      return typeof old === 'string' && old.length <= 40 ? `${name} from "${old}" to "${v}"` : `${name} to "${v}"`;
    }
    if (typeof v === 'number' || typeof v === 'boolean') return old === undefined || old === null ? `${name} to ${v}` : `${name} from ${String(old)} to ${v}`;
    return `${name} changed`;
  }).join('; ');
}

/** The small edits of a `patch_recipe` call, by kind, for a preview line. */
function describeRecipeOps(ops: readonly { op: string; step?: number; ingredient?: number; at?: number }[]): string {
  return ops.map(o => {
    switch (o.op) {
      case 'setStepNote': return `set the note on step ${o.step}`;
      case 'setStepOnlyWith': return `set which option step ${o.step} applies to`;
      case 'insertStep': return `add a step at ${o.at}`;
      case 'replaceStep': return `reword step ${o.step}`;
      case 'removeStep': return `remove step ${o.step}`;
      case 'insertIngredient': return `add an ingredient at ${o.at}`;
      case 'replaceIngredient': return `change ingredient ${o.ingredient}`;
      case 'setIngredientNutrition': return `set whether ingredient ${o.ingredient} counts toward nutrition`;
      case 'removeIngredient': return `remove ingredient ${o.ingredient}`;
      default: return o.op;
    }
  }).join('; ');
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** The fields of a patch that differ from what is there, so a preview names only what would change. */
function realChanges<T extends object>(patch: T, before: object): Partial<T> {
  const was = before as Record<string, unknown>;
  return Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && !same(was[k], v))) as Partial<T>;
}

/** Up to three names and how many more, for a line about several exercises. */
const namesOf = (names: readonly string[]) =>
  names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;

/** What an edit to a routine changed, its plan in History's own words (`summarizeDiff`). Empty when nothing did. */
function routineChanges(replica: Replica, before: WorkoutRoutine, after: WorkoutRoutine): string[] {
  const rows = replica.exercises();
  // Superset keys are made afresh on every save, so only whether there is one counts.
  const plan = (r: WorkoutRoutine) => r.items.map(i => ({ ...i, supersetKey: Boolean(i.supersetKey) }));
  const summary = summarizeDiff(diffRoutines(before, after, replica.defaultRestSeconds()), id => exerciseName(rows, id), 'kg', () => 1, 20)
    ?? (same(plan(before), plan(after)) ? null : 'details of its planned sets changed');
  return [
    ...(summary ? [summary] : []),
    ...(before.name !== after.name ? [`renamed to "${after.name}"`] : []),
    ...((before.groupName ?? null) === (after.groupName ?? null) ? [] : [after.groupName ? `moved to the group "${after.groupName}"` : `taken out of the group "${before.groupName}"`]),
    ...(before.archived === after.archived ? [] : [after.archived ? 'archived' : 'restored from the archive']),
  ];
}

/** A set as its figures, for a line that shows one against another. */
const setText = (st: WorkoutSet): string => [
  st.weightKg !== null && `${st.weightKg} kg`,
  st.reps !== null && `${st.reps} reps`,
  st.durationSeconds !== null && `${st.durationSeconds} seconds`,
  st.distanceM !== null && `${st.distanceM} m`,
].filter(Boolean).join(' × ') || 'no figures';

/** How many of a workout's sets a correction changes, with the first one's old and new figures. Null when none do. */
function setChanges(replica: Replica, before: readonly WorkoutSet[], after: readonly WorkoutSet[]): string | null {
  const content = (st: WorkoutSet) => [st.exerciseId, st.kind, st.weightKg, st.reps, st.durationSeconds, st.distanceM, st.rpe, st.note || null, st.parts ?? null, Boolean(st.supersetKey)];
  const changed = after.filter((st, i) => before[i] && !same(content(before[i]), content(st)));
  const first = changed[0];
  const was = first && before[after.indexOf(first)];
  const nameOf = (st: WorkoutSet) => exerciseName(replica.exercises(), st.exerciseId);
  const example = !first || !was ? ''
    : was.exerciseId !== first.exerciseId ? ` (${nameOf(was)} ${setText(was)} to ${nameOf(first)} ${setText(first)})`
      : setText(was) !== setText(first) ? ` (${nameOf(first)} ${setText(was)} to ${setText(first)})` : '';
  const parts = [
    ...(before.length !== after.length ? [`sets from ${before.length} to ${after.length}`] : []),
    ...(changed.length > 0 ? [`${changed.length} of its ${plural(before.length, 'set')} changed${example}`] : []),
  ];
  return parts.length > 0 ? parts.join(', ') : null;
}

/** The fields that differ between two versions of a task, before and after. Null when nothing did. */
export function taskRevert(before: Task, after: Task): UnattendedRevert | null {
  const b = before as unknown as Record<string, unknown>;
  const a = after as unknown as Record<string, unknown>;
  const out: UnattendedRevert = { before: {}, after: {} };
  for (const key of Object.keys(a)) {
    if (same(b[key], a[key])) continue;
    out.before[key] = b[key] ?? null;
    out.after[key] = a[key] ?? null;
  }
  // The blockers are one list split across two fields (blockerFields), so a
  // change to either keeps both: the preview reads the whole list from them,
  // and an unchanged first blocker would otherwise drop out of its "waits on".
  if ('blockedById' in out.after || 'blockedByIds' in out.after) {
    for (const key of ['blockedById', 'blockedByIds']) {
      out.before[key] = b[key] ?? null;
      out.after[key] = a[key] ?? null;
    }
  }
  return Object.keys(out.after).length > 0 ? out : null;
}

/** `taskRevert` for a project, over only the fields a restore can write back (`PROJECT_REVERT_FIELDS`). */
export function projectRevert(before: Record<string, unknown>, after: Record<string, unknown>): UnattendedRevert | null {
  const out: UnattendedRevert = { before: {}, after: {} };
  for (const key of PROJECT_REVERT_FIELDS) {
    if (same(before[key], after[key])) continue;
    out.before[key] = before[key] ?? null;
    out.after[key] = after[key] ?? null;
  }
  return Object.keys(out.after).length > 0 ? out : null;
}

export function toLedgerEntries(
  entries: readonly AgentLedgerEntry[],
  newId: () => string,
  now = new Date(),
  batchId: string | null = null,
): UnattendedEntry[] {
  const at = now.toISOString();
  return entries.map(e => ({
    id: newId(),
    at,
    action: e.action,
    kind: null,
    title: e.title,
    taskId: e.taskId,
    recordId: e.recordId ?? null,
    count: e.count ?? 1,
    actor: 'agent',
    subject: e.subject,
    revert: e.revert ?? null,
    batchId,
  }));
}

export function withAgentLedger(replica: Replica, record: (entries: AgentLedgerEntry[]) => void): Replica {
  /** An item's pantry state, as the revert compares it: its fields, its boxes, and whether it is on the list at home. */
  const pantryState = (itemId: string): PantryItemSnapshot | null => {
    const item = replica.groceryItems().find(i => i.id === itemId);
    if (!item) return null;
    return pantrySnapshot(
      item,
      replica.itemProducts().filter(p => p.itemId === itemId),
      replica.groceryListEntries().some(e => e.itemId === itemId && e.listId === null),
    );
  };
  const listLabel = (listId: string | null): string => (listId === null ? 'the home list' : `the list "${replica.groceryLists().find(l => l.id === listId)?.name ?? 'unknown'}"`);
  const pantryRevert = (before: PantryItemSnapshot | null, after: PantryItemSnapshot | null) =>
    before && after ? pantryRevertOf(before, after) : null;

  const log = (entry: AgentLedgerEntry) => {
    try {
      record([entry]);
    } catch {
      // See the header.
    }
  };
  const snapshot = (id: string): Task | null => replica.taskById(id);

  /** The tasks new project steps are to hold back, as they are before: each is an edit of its own, with its own undo. */
  const heldBefore = (steps: readonly ProjectPlanStep[]): Task[] =>
    [...new Set(steps.flatMap(s => s.holdsBack ?? []))].map(snapshot).filter((t): t is Task => t !== null);
  const logHeld = (held: readonly Task[]): void => {
    for (const before of held) {
      const after = snapshot(before.id);
      if (after) log({ action: 'edited', subject: 'task', title: after.title, taskId: after.id, revert: taskRevert(before, after) });
    }
  };

  return {
    ...replica,

    createTask(draft, options) {
      const task = replica.createTask(draft, options);
      const details = [
        options?.inbox && 'in the Inbox',
        task.dueDate && `on ${replica.dayKeyOf(task.dueDate)}`,
        task.category && `in ${task.category}`,
        task.recurrenceType !== 'none' && `repeating ${task.recurrenceType}`,
        task.projectId && `in the project "${replica.projects().find(p => p.id === task.projectId)?.title ?? 'a project'}"`,
      ].filter(Boolean).join(', ');
      log({ action: 'created', subject: 'task', title: task.title, taskId: task.id, note: `Create the task "${task.title}"${details ? ` (${details})` : ''}` });
      return task;
    },

    updateTask(id, patch, options) {
      const before = snapshot(id);
      const result = replica.updateTask(id, patch, options);
      if (before) {
        log({
          action: 'edited', subject: 'task', title: result.task.title, taskId: id, revert: taskRevert(before, result.task),
          suffix: result.alsoUpdated > 0 ? ` (also applies to ${plural(result.alsoUpdated, 'later date')})` : undefined,
        });
      }
      // The rule is its own row with its own revert, so undoing the task from
      // Activity doesn't leave future follow-up tasks on the undone change.
      if (result.followUpRule) {
        const { before: ruleBefore, after: ruleAfter } = result.followUpRule;
        log({
          action: 'edited', subject: 'task', title: ruleAfter.title, taskId: ruleAfter.id, revert: taskRevert(ruleBefore, ruleAfter),
          note: `Change the follow-up task "${result.task.title}" that "${ruleAfter.title}" adds`,
        });
      }
      return result;
    },

    deferTask(id, date) {
      const before = snapshot(id);
      const moved = replica.deferTask(id, date);
      if (before) log({ action: 'moved', subject: 'task', title: moved.title, taskId: id, revert: taskRevert(before, moved) });
      return moved;
    },

    completeTask(id, options) {
      const result = replica.completeTask(id, options);
      const c = result.completed;
      const parts = [
        result.nextTask ? `creates the next one${result.nextTask.dueDate ? ` for ${replica.dayKeyOf(result.nextTask.dueDate)}` : ''}` : null,
        result.loggedDose ? `records a dose of ${result.loggedDoses.join(' and ')}` : null,
        result.loggedMeal ? `logs "${result.loggedMeal.name}" in the food log` : null,
        result.supplyOrder && result.supplyOrder.ordered !== null ? `puts ${result.supplyOrder.ordered} on order for "${result.supplyOrder.title}"` : null,
        result.caughtUpWith.length > 0 ? `adds it to the history of ${result.caughtUpWith.join(' and ')}` : null,
        result.awayDates ? `sets the Leaving date of "${result.awayDates.project}" to ${replica.dayKeyOf(result.awayDates.awayStart)}${result.awayDates.awayEnd ? ` and Coming back to ${replica.dayKeyOf(result.awayDates.awayEnd)}` : ''}` : null,
        result.projectCompleted !== null ? `marks "${result.projectCompleted}" complete` : null,
        result.followUpTask ? `adds the follow-up "${result.followUpTask.title}"` : null,
        result.rolledOver.length > 0 ? `starts the next set of dates (${plural(result.rolledOver.length, 'task')})` : null,
        c.deliverableValue !== undefined && c.deliverableValue !== null && c.deliverableValue !== '' ? `records the answer ${snippet(String(c.deliverableValue))}` : null,
      ].filter(Boolean);
      log({ action: 'completed', subject: 'task', title: c.title, taskId: id, note: `Complete "${c.title}"${parts.length ? `; it ${parts.join(', ')}` : ''}` });
      return result;
    },

    // Its own note, reverted like a completion: reopening is the way back.
    markDoneByOther(id) {
      const result = replica.markDoneByOther(id);
      log({ action: 'completed', subject: 'task', title: result.completed.title, taskId: id, note: `Mark "${result.completed.title}" done by someone else, with no coins and no change to its streak` });
      return result;
    },

    reopenTask(id) {
      const result = replica.reopenTask(id);
      log({
        action: 'edited', subject: 'task', title: result.task.title, taskId: id,
        note: `Reopen "${result.task.title}"${result.removed.length ? `, and remove the ${result.removed.length === 1 ? 'task' : 'tasks'} its completion created` : ''}${result.foodRemoved.length ? `, and remove the food it logged (${result.foodRemoved.join(', ')})` : ''}${result.projectReopened !== null ? `, and reopen the project "${result.projectReopened}"` : ''}`,
      });
      return result;
    },

    updateAnswer(id, answerEdit) {
      const before = snapshot(id);
      const task = replica.updateAnswer(id, answerEdit);
      if (before) log({ action: 'edited', subject: 'task', title: task.title, taskId: id, revert: taskRevert(before, task) });
      return task;
    },

    setTaskArchived(id, archived) {
      const before = snapshot(id);
      const task = replica.setTaskArchived(id, archived);
      if (before) log({ action: archived ? 'cleared' : 'edited', subject: 'task', title: task.title, taskId: id, revert: taskRevert(before, task), note: archived ? `Archive "${task.title}"` : `Bring "${task.title}" back from the archive` });
      return task;
    },

    // A delete carries the rows it took, so Activity can put them back
    // (agentRevert.ts, `restoreDeletedTask`): the only undo a delete has.
    deleteTask(id) {
      const deleted = replica.deleteTask(id);
      const items = deleted.subtasks.length;
      const parent = deleted.task.parentId ? replica.taskById(deleted.task.parentId)?.title : undefined;
      const entryDay = deleted.task.completedAt ?? deleted.task.dueDate;
      const what = parent !== undefined ? `the checklist item "${deleted.task.title}" of "${parent}"`
        : deleted.task.completedAt && entryDay ? `the ${replica.dayKeyOf(entryDay)} entry of "${deleted.task.title}"`
          : `"${deleted.task.title}"`;
      log({
        action: 'cleared', subject: 'task', title: deleted.task.title, taskId: id,
        note: `Delete ${what}${items > 0 ? ` and its ${items} checklist ${items === 1 ? 'item' : 'items'}` : ''}. It can be restored from Activity.`,
        revert: deletedTaskRevert(deleted),
      });
      return deleted;
    },

    skipOccurrence(id) {
      const before = snapshot(id);
      const checked = replica.tasks().filter(t => t.parentId === id && t.completed).length;
      const task = replica.skipOccurrence(id);
      // Undoing this entry puts the task back but not its subtasks, so the preview names them.
      const when = (task.dueDate ? `; the next is on ${replica.dayKeyOf(task.dueDate)}` : '')
        + (checked > 0 ? `; ${checked} checked subtask${checked === 1 ? '' : 's'} unchecked` : '');
      log({ action: 'moved', subject: 'task', title: task.title, taskId: id, note: `Skip this occurrence of "${task.title}"${when}`, revert: before ? taskRevert(before, task) : null });
      return task;
    },

    unlogTargetUnit(id) {
      const before = snapshot(id);
      const task = replica.unlogTargetUnit(id);
      log({ action: 'edited', subject: 'task', title: task.title, taskId: id, note: `Take back a logged unit of "${task.title}" (${task.progressCount}/${task.targetCount})`, revert: before ? taskRevert(before, task) : null });
      return task;
    },

    reorderTasks(scope, ids) {
      const changed = replica.reorderTasks(scope, ids);
      for (const { before, after } of changed) {
        log({ action: 'moved', subject: 'task', title: after.title, taskId: after.id, note: `Move "${after.title}" in the order`, revert: taskRevert(before, after) });
      }
      return changed;
    },

    // The anchor is an edit, each date added a created row and each dropped
    // one a delete with its snapshot, so undoing the call puts all of it back.
    setTaskDates(id, dates, monthly) {
      const before = snapshot(id);
      const result = replica.setTaskDates(id, dates, monthly);
      if (before) log({ action: 'edited', subject: 'task', title: result.task.title, taskId: id, revert: taskRevert(before, result.task) });
      for (const task of result.added) {
        log({ action: 'created', subject: 'task', title: task.title, taskId: task.id, note: `Add "${task.title}" on ${task.dueDate ? replica.dayKeyOf(task.dueDate) : 'no date'}` });
      }
      for (const task of result.removed) {
        log({
          action: 'cleared', subject: 'task', title: task.title, taskId: task.id,
          note: `Delete the ${task.dueDate ? replica.dayKeyOf(task.dueDate) : 'undated'} date of "${task.title}"`,
          revert: deletedTaskRevert({ task, subtasks: [] }),
        });
      }
      return result;
    },

    duplicateTask(id) {
      const copy = replica.duplicateTask(id);
      log({ action: 'created', subject: 'task', title: copy.title, taskId: copy.id, note: `Make a copy of "${copy.title}"` });
      return copy;
    },

    deleteTag(tag) {
      const changed = replica.deleteTag(tag);
      for (const { before, after } of changed) {
        log({ action: 'edited', subject: 'task', title: after.title, taskId: after.id, note: `Remove the tag "${tag}" from "${after.title}"`, revert: taskRevert(before, after) });
      }
      if (changed.length === 0) log({ action: 'edited', subject: 'task', title: tag, taskId: null, note: `Delete the unused tag "${tag}"` });
      return changed;
    },

    renameTag(tag, newName) {
      const result = replica.renameTag(tag, newName);
      for (const { before, after } of result.changed) {
        log({ action: 'edited', subject: 'task', title: after.title, taskId: after.id, note: `Rename the tag "${result.from}" to "${result.to}" on "${after.title}"`, revert: taskRevert(before, after) });
      }
      if (result.changed.length === 0) log({ action: 'edited', subject: 'task', title: result.to, taskId: null, note: `Rename the unused tag "${result.from}" to "${result.to}"` });
      return result;
    },

    setCompletedAt(id, at) {
      const before = snapshot(id);
      const task = replica.setCompletedAt(id, at);
      log({ action: 'edited', subject: 'task', title: task.title, taskId: id, note: `Change when "${task.title}" was done to ${replica.dayKeyOf(task.completedAt!)}`, revert: before ? taskRevert(before, task) : null });
      return task;
    },

    addProjectSteps(projectId, steps) {
      const held = heldBefore(steps);
      const created = replica.addProjectSteps(projectId, steps);
      const project = replica.projects().find(p => p.id === projectId)?.title ?? 'the project';
      for (const task of created) {
        if (!task.parentId) log({ action: 'created', subject: 'task', title: task.title, taskId: task.id, note: `Add "${task.title}" to the project "${project}"${task.dueDate ? ` on ${replica.dayKeyOf(task.dueDate)}` : ''}` });
      }
      logHeld(held);
      return created;
    },

    moveProjectTasks(projectId, from, to) {
      const before = new Map(replica.tasks().filter(t => t.projectId === projectId).map(t => [t.id, t]));
      const move = replica.moveProjectTasks(projectId, from, to);
      for (const task of move.moved) {
        const was = before.get(task.id);
        if (was) log({ action: 'moved', subject: 'task', title: task.title, taskId: task.id, revert: taskRevert(was, task) });
      }
      return move;
    },

    createProjectPlan(plan) {
      const held = heldBefore(plan.steps);
      const result = replica.createProjectPlan(plan);
      const top = result.tasks.filter(t => !t.parentId).length;
      const subs = result.tasks.length - top;
      const p = result.project;
      const extra = [
        `${plural(top, 'task')}${subs > 0 ? ` and ${plural(subs, 'checklist item')}` : ''}`,
        plan.draft === true ? 'a draft, so its tasks stay hidden until it is marked ready' : null,
        p.deadline ? `deadline ${replica.dayKeyOf(p.deadline)}` : null,
        p.eventDate ? `event on ${replica.dayKeyOf(p.eventDate)}` : null,
      ].filter(Boolean).join(', ');
      log({ action: 'created', subject: 'project', title: p.title, taskId: null, count: 1 + result.tasks.length, note: `Create the project "${p.title}" with ${extra}` });
      logHeld(held);
      return result;
    },

    updateProject(id, patch) {
      const before = replica.projects().find(p => p.id === id) ?? null;
      const project = replica.updateProject(id, patch);
      // A completion is a state change with no restore (the fields below cannot
      // reopen it), so only a plain edit carries a revert.
      const dayish = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? replica.dayKeyOf(v) : v ?? 'no date');
      const parts = Object.entries(patch as Record<string, unknown>).filter(([k, v]) => v !== undefined && k !== 'newCategory').map(([k, v]) => {
        if (k === 'draft') return v ? 'make it a draft (its tasks and reminders are hidden)' : 'mark it ready (its tasks appear)';
        if (k === 'awayStart') return `away from ${dayish(v)}`;
        if (k === 'awayEnd') return `away until ${dayish(v)}`;
        if (k === 'pausedUntil') return v ? `held back until ${dayish(v)}` : 'no longer held back';
        if (k === 'completed') return v ? 'mark it finished' : 'reopen it';
        if (k === 'archived') return v ? 'archive it' : 'bring it back from the archive';
        if (k === 'deadline' || k === 'eventDate') return `${humanize(k)} ${dayish(v)}`;
        return describePatch({ [k]: v }, before);
      });
      const away = 'awayStart' in patch || 'awayEnd' in patch ? ' (vacation mode and the away grocery list follow the away dates, where they are turned on)' : '';
      log({
        action: patch.completed ? 'completed' : 'edited',
        subject: 'project',
        title: project.title,
        taskId: null,
        recordId: id,
        note: `Change the project "${before?.title ?? project.title}": ${parts.join('; ')}${away}`,
        revert: before && !patch.completed
          ? projectRevert(before as unknown as Record<string, unknown>, project as unknown as Record<string, unknown>)
          : null,
      });
      return project;
    },

    createStack(title, category, projectId) {
      const stack = replica.createStack(title, category, projectId);
      log({ action: 'created', subject: 'stack', title: stack.title, taskId: null, note: `Create the stack "${stack.title}"${stack.category ? ` under ${stack.category}` : ''}` });
      return stack;
    },

    // The stack's own fields are a record; each member it re-filed is a task
    // edit with its way back.
    updateStack(id, patch) {
      const before = replica.stacks().find(g => g.id === id);
      const result = replica.updateStack(id, patch);
      const changes = describePatch(patch, before);
      if (changes) {
        log({
          action: 'edited', subject: 'stack', title: result.stack.title, taskId: null, recordId: id,
          note: `Change the stack "${before?.title ?? result.stack.title}": ${changes}${result.moved.length > 0 ? ` (re-files ${plural(result.moved.length, 'open task')})` : ''}`,
        });
      }
      for (const { before: b, after } of result.moved) {
        log({ action: 'edited', subject: 'task', title: after.title, taskId: after.id, note: `Move "${after.title}" to the stack's category, ${after.category ?? 'none'}`, revert: taskRevert(b, after) });
      }
      return result;
    },

    deleteStack(id, cascade) {
      const snapshot = replica.deleteStack(id, cascade);
      const n = snapshot.deleted.filter(t => !t.parentId).length;
      log({
        action: 'cleared', subject: 'stack', title: snapshot.stack.title, taskId: null, recordId: id,
        note: `Delete the stack "${snapshot.stack.title}"${n > 0 ? ` and ${n} ${n === 1 ? 'task' : 'tasks'} in it` : ''}${snapshot.unfiledTaskIds.length > 0 ? `, taking ${snapshot.unfiledTaskIds.length} out of it` : ''}. It can be restored from Activity.`,
        revert: deletedStackRevert(snapshot),
      });
      return snapshot;
    },

    renameCategory(name, newName) {
      const result = replica.renameCategory(name, newName);
      log({ action: 'edited', subject: 'category', title: result.to, taskId: null, note: `Rename the category "${result.from}" to "${result.to}", everywhere it is used` });
      return result;
    },

    createCategory(name) {
      const category = replica.createCategory(name);
      log({ action: 'created', subject: 'category', title: category.name, taskId: null, note: `Create the category "${category.name}"` });
      return category;
    },

    updateCategorySettings(name, patch) {
      const category = replica.updateCategorySettings(name, patch);
      log({ action: 'edited', subject: 'category', title: category.name, taskId: null, note: `Change the category "${category.name}": ${describePatch(patch)}` });
      return category;
    },

    reorderCategories(names) {
      const order = replica.reorderCategories(names);
      log({ action: 'moved', subject: 'category', title: 'Categories', taskId: null, note: `Put the categories in this order: ${order.join(', ')}` });
      return order;
    },

    deleteProject(id, cascade) {
      const snapshot = replica.deleteProject(id, cascade);
      const n = snapshot.deleted.filter(t => !t.parentId).length;
      log({
        action: 'cleared', subject: 'project', title: snapshot.project.title, taskId: null, recordId: id,
        note: `Delete the project "${snapshot.project.title}"${n > 0 ? ` and ${n} of its ${n === 1 ? 'task' : 'tasks'}` : ''}${snapshot.unfiledTaskIds.length > 0 ? `, leaving ${snapshot.unfiledTaskIds.length} ${snapshot.unfiledTaskIds.length === 1 ? 'task' : 'tasks'} in no project` : ''}. It can be restored from Activity.`,
        revert: deletedProjectRevert(snapshot),
      });
      return snapshot;
    },

    saveProjectCategory(name, change) {
      const result = replica.saveProjectCategory(name, change);
      const note = change.delete
        ? `Delete the project category "${name}"${result.projectsAffected > 0 ? `, leaving ${result.projectsAffected} ${result.projectsAffected === 1 ? 'project' : 'projects'} in none` : ''}`
        : change.newName !== undefined ? `Rename the project category "${name}" to "${result.name}"` : `Add the project category "${result.name}"`;
      log({ action: change.delete ? 'cleared' : change.newName !== undefined ? 'edited' : 'created', subject: 'project', title: result.name ?? name, taskId: null, note });
      return result;
    },

    reorderProjects(ids, categories) {
      replica.reorderProjects(ids, categories);
      const nameOf = (pid: string) => replica.projects().find(x => x.id === pid)?.title ?? 'a project';
      const parts = [ids.length > 0 ? `the projects (${ids.map(nameOf).join(', ')})` : null, categories?.length ? `the project categories (${categories.join(', ')})` : null].filter(Boolean);
      log({ action: 'moved', subject: 'project', title: 'Projects', taskId: null, note: `Put ${parts.join(' and ')} in that order` });
    },

    startFreshProject(id) {
      const result = replica.startFreshProject(id);
      log({ action: 'created', subject: 'project', title: result.project.title, taskId: null, recordId: result.project.id, count: 1 + result.tasks.length, note: `Start "${result.project.title}" fresh: a new project with its ${result.tasks.length} ${result.tasks.length === 1 ? 'task' : 'tasks'}, every date cleared` });
      return result;
    },

    saveProjectAsTemplate(id, name) {
      const template = replica.saveProjectAsTemplate(id, name);
      log({ action: 'created', subject: 'template', title: template.name, taskId: null, note: `Save the project as the template "${template.name}" (${template.items.length} ${template.items.length === 1 ? 'task' : 'tasks'})` });
      return template;
    },

    // An edit to the task, so the Activity screen can offer the way back: the
    // revert carries groupId, sortOrder and the category the stack imposed.
    setTaskStack(taskId, stackId) {
      const before = snapshot(taskId);
      const task = replica.setTaskStack(taskId, stackId);
      if (before) {
        const stackName = (sid: string | null | undefined) => (sid ? replica.stacks().find(g => g.id === sid)?.title ?? 'a stack' : null);
        const to = stackName(stackId);
        const moved = before.category !== task.category ? `, moving it from ${before.category ?? 'no category'} to ${task.category ?? 'no category'}` : '';
        const note = to ? `File "${task.title}" in the stack "${to}"${moved}` : `Take "${task.title}" out of the stack "${stackName(before.groupId) ?? 'it was in'}"${moved}`;
        log({ action: 'edited', subject: 'task', title: task.title, taskId, revert: taskRevert(before, task), note });
      }
      return task;
    },

    // The rewards writes are record-only like a stack's: a reward or a claim has
    // no task to revert to, and the way back is the paired tool (unclaim_reward,
    // delete_reward) or the Rewards screen. Each says what it did in its note.
    addReward(title, cost, details) {
      const reward = replica.addReward(title, cost, details);
      log({ action: 'created', subject: 'reward', title: reward.title, taskId: null, note: `Add the reward "${reward.title}" for ${reward.cost} coins` });
      return reward;
    },

    updateReward(id, patch) {
      const before = replica.rewardState().rewards.find(r => r.id === id);
      const reward = replica.updateReward(id, patch);
      const cost = before && before.cost !== reward.cost ? `, now ${reward.cost} coins (was ${before.cost})` : '';
      log({ action: 'edited', subject: 'reward', title: reward.title, taskId: null, note: `Change the reward "${before?.title ?? reward.title}"${cost}` });
      return reward;
    },

    deleteReward(id) {
      const reward = replica.deleteReward(id);
      log({ action: 'cleared', subject: 'reward', title: reward.title, taskId: null, note: `Delete the reward "${reward.title}". Coins already spent on it stay spent.` });
      return reward;
    },

    claimReward(id, useSavings) {
      const wish = replica.rewardState().rewards.find(r => r.id === id)?.taskId;
      const entry = replica.claimReward(id, useSavings);
      log({ action: 'created', subject: 'reward', title: entry.label, taskId: null, note: `Claim "${entry.label}", spending ${entry.amount} coins${wish ? ' and checking the item off the wish list' : ''}` });
      return entry;
    },

    unclaimReward(entryId) {
      const entry = replica.unclaimReward(entryId);
      log({ action: 'cleared', subject: 'reward', title: entry.label, taskId: null, note: `Take back the claim on "${entry.label}", returning ${entry.amount} coins` });
      return entry;
    },

    setRewardGoal(id, plan) {
      const reward = replica.setRewardGoal(id, plan);
      const share = reward ? replica.settings().rewardGoalPlan : null;
      const setAside = share && share.rewardId === reward?.id && (plan?.sharePct !== undefined || plan?.byDate !== undefined)
        ? `, setting aside ${share.sharePct}% of what they earn`
        : '';
      log({ action: 'edited', subject: 'reward', title: reward?.title ?? 'Saving goal', taskId: null, note: reward ? `Save for "${reward.title}"${setAside}` : 'Stop saving for a reward' });
      return reward;
    },

    // An unlock moves no coins; the way back is the paired tool or the Rewards
    // screen, as for a reward, and each note says what was done.
    createUnlock(input) {
      const unlock = replica.createUnlock(input);
      log({ action: 'created', subject: 'reward', title: unlock.title, taskId: null, note: `Add the unlock "${unlock.title}", opening at ${unlock.sharePct}% of the day's work` });
      return unlock;
    },

    updateUnlock(id, patch) {
      const unlock = replica.updateUnlock(id, patch);
      log({ action: 'edited', subject: 'reward', title: unlock.title, taskId: null, note: `Change the unlock "${unlock.title}"` });
      return unlock;
    },

    deleteUnlock(id) {
      const unlock = replica.deleteUnlock(id);
      log({ action: 'cleared', subject: 'reward', title: unlock.title, taskId: null, note: `Delete the unlock "${unlock.title}"` });
      return unlock;
    },

    unlockPlay(id, action, minutes) {
      const unlock = replica.unlockPlay(id, action, minutes);
      const what = action === 'start' ? 'Start' : action === 'stop' ? 'Stop' : `Add ${minutes ?? 15} minutes to`;
      log({ action: 'edited', subject: 'reward', title: unlock.title, taskId: null, note: `${what} today's play time for "${unlock.title}"` });
      return unlock;
    },

    // A bounty is a field on the task, so it carries the revert an edit does.
    postBounty(id) {
      const before = snapshot(id);
      const task = replica.postBounty(id);
      log({ action: 'edited', subject: 'task', title: task.title, taskId: id, note: `Post a coin bounty on "${task.title}"`, revert: before ? taskRevert(before, task) : null });
      return task;
    },

    withdrawBounty(id) {
      const before = snapshot(id);
      const task = replica.withdrawBounty(id);
      log({ action: 'edited', subject: 'task', title: task.title, taskId: id, note: `Withdraw the coin bounty on "${task.title}". It cannot be posted again on this occurrence.` });
      return task;
    },

    // Its own action, but reverted like a completion: reopening is its way back,
    // and uncompleteTask removes the row's miss entry along with the successor.
    markMissed(id) {
      const result = replica.markMissed(id);
      log({ action: 'missed', subject: 'task', title: result.completed.title, taskId: id, note: `Mark "${result.completed.title}" missed, which breaks its streak and may cost coins` });
      return result;
    },

    keepUndone(id) {
      const result = replica.keepUndone(id);
      log({ action: 'edited', subject: 'task', title: result.task.title, taskId: id, note: `Take ${result.coins} coins for not doing "${result.task.title}", which stays open` });
      return result;
    },

    undoKeepUndone(id) {
      const result = replica.undoKeepUndone(id);
      log({ action: 'edited', subject: 'task', title: result.task.title, taskId: id, note: `Return the ${result.coins} coins taken for not doing "${result.task.title}"` });
      return result;
    },

    logSlip(id) {
      const result = replica.logSlip(id);
      const { task, claim } = result;
      // A slip a guarding reward's claim stood in for changed nothing on the
      // habit, so it is recorded as the claim it was.
      if (claim) log({ action: 'created', subject: 'reward', title: claim.label, taskId: null, note: `Claim "${claim.label}" for a slip on "${task.title}", spending ${claim.amount} coins` });
      else log({ action: 'edited', subject: 'task', title: task.title, taskId: id, note: `Log a slip on "${task.title}", which resets its streak and may cost coins` });
      return result;
    },

    undoSlip(id) {
      const task = replica.undoSlip(id);
      log({ action: 'edited', subject: 'task', title: task.title, taskId: id, note: `Take back today's latest slip on "${task.title}"` });
      return task;
    },

    createTemplate(plan) {
      const template = replica.createTemplate(plan);
      const bits = [plural(template.items.length, 'task'), template.questions.length > 0 ? plural(template.questions.length, 'question') : null, template.schedule ? 'runs on a schedule' : null].filter(Boolean).join(', ');
      log({ action: 'created', subject: 'template', title: template.name, taskId: null, note: `Create the template "${template.name}" (${bits})` });
      return template;
    },

    updateTemplate(id, patch, expectedVersion) {
      const was = replica.templates().find(t => t.id === id);
      const template = replica.updateTemplate(id, patch, expectedVersion);
      const shown = { ...(patch as Record<string, unknown>) };
      if ('schedule' in shown) shown.schedule = shown.schedule === null ? null : 'set';
      log({ action: 'edited', subject: 'template', title: template.name, taskId: null, note: `Change the template "${was?.name ?? template.name}": ${describePatch(shown, was)}` });
      return template;
    },

    applyTemplate(ref, run) {
      const result = replica.applyTemplate(ref, run);
      const templateName = replica.templates().find(t => t.id === ref || t.name === ref)?.name ?? ref;
      const name = result.container ? ` into "${result.container.name}"` : '';
      log({
        action: 'created', subject: 'task', title: result.tasks[0]?.title ?? ref, taskId: null, count: result.tasks.length,
        note: `Run the template "${templateName}", creating ${result.tasks.length} ${result.tasks.length === 1 ? 'task' : 'tasks'}${name}`,
      });
      return result;
    },

    deleteTemplate(id) {
      const result = replica.deleteTemplate(id);
      const used = result.nestedIn.length > 0 ? `; it was used inside ${result.nestedIn.map(x => `"${x}"`).join(', ')}` : '';
      log({ action: 'cleared', subject: 'template', title: result.template.name, taskId: null, note: `Delete the template "${result.template.name}" (${plural(result.template.items.length, 'task')})${used}. It cannot be restored from here.` });
      return result;
    },

    reorderTemplates(ids) {
      const ordered = replica.reorderTemplates(ids);
      const nameOf = (tid: string) => replica.templates().find(t => t.id === tid)?.name ?? 'a template';
      log({ action: 'moved', subject: 'template', title: `${ordered.length} templates`, taskId: null, note: `Put the templates in this order: ${ids.map(nameOf).join(', ')}` });
      return ordered;
    },

    updateFoodEntry(id, patch) {
      const was = replica.foodLogEntries('0000-01-01', '9999-12-31').find(e => e.id === id) ?? null;
      const entry = replica.updateFoodEntry(id, patch);
      // A re-measured amount is said as the amount and what it came to, not as
      // a bare "grams to 23": the calories are the check on the new figure.
      const remeasured = was != null && was.nutrition.source !== 'estimated' && (patch.grams !== undefined || patch.quantity !== undefined);
      if (remeasured) {
        const { grams: _grams, quantity: _quantity, ...rest } = patch;
        const others = describePatch(rest, was);
        const kcal = (e: { nutrition: { amounts: { calorieKcal?: number } } }) => e.nutrition.amounts.calorieKcal;
        const from = kcal(was), to = kcal(entry);
        const cal = to === undefined ? '' : from === undefined ? ` (${to} kcal)` : ` (${from} to ${to} kcal)`;
        log({ action: 'edited', subject: 'food', title: 'Food log', taskId: null, note: `Change the amount of "${entry.label}" in the food log on ${entry.dayKey} from ${was.quantity || 'its logged amount'} to ${entry.quantity}${cal}${others ? `; ${others}` : ''}` });
        return entry;
      }
      log({ action: 'edited', subject: 'food', title: 'Food log', taskId: null, note: `Correct the food log entry "${entry.label}" from ${entry.dayKey}: ${describePatch(patch, was)}` });
      return entry;
    },

    deleteFoodEntry(id) {
      const entry = replica.deleteFoodEntry(id);
      log({ action: 'cleared', subject: 'food', title: 'Food log', taskId: null, note: `Delete "${entry.label}"${entry.quantity ? ` (${entry.quantity})` : ''} from the food log on ${entry.dayKey}` });
      return entry;
    },

    moveFoodEntry(id, at, slot) {
      const result = replica.moveFoodEntry(id, at, slot);
      log({ action: 'moved', subject: 'food', title: 'Food log', taskId: null, recordId: result.to.id, note: `Move "${result.to.label}" in the food log from ${result.from.dayKey} to ${result.to.dayKey}${slot === undefined ? '' : slot ? ` for ${slot}` : ', outside any meal'}` });
      return result;
    },

    duplicateFoodEntry(id, at, amount, slot) {
      const entry = replica.duplicateFoodEntry(id, at, amount, slot);
      const kcal = entry.nutrition.amounts.calorieKcal;
      const asAmount = amount ? ` at ${entry.quantity}${kcal !== undefined ? ` (${kcal} kcal)` : ''}` : '';
      log({ action: 'created', subject: 'food', title: 'Food log', taskId: null, recordId: entry.id, note: `Copy "${entry.label}" in the food log to ${entry.dayKey}${entry.slot ? ` for ${entry.slot}` : ''}${asAmount}` });
      return entry;
    },

    saveMealFromEntries(name, entryIds) {
      const meal = replica.saveMealFromEntries(name, entryIds);
      log({ action: 'created', subject: 'food', title: 'Saved meal', taskId: null, note: `Save "${meal.name}" as a meal of ${meal.items.length} foods, to log again in one tap` });
      return meal;
    },

    saveMeal(input) {
      const result = replica.saveMeal(input);
      const { meal } = result;
      const foods = `${meal.items.length} ${meal.items.length === 1 ? 'food' : 'foods'}`;
      log({
        action: result.created ? 'created' : 'edited',
        subject: 'food', title: 'Saved meal', taskId: null,
        note: result.created
          ? `Save "${meal.name}" as a meal of ${foods}, to log again in one tap`
          : `Replace the foods in the saved meal "${meal.name}" with ${foods}`,
      });
      return result;
    },

    logRecipe(input) {
      const entry = replica.logRecipe(input);
      const kcal = entry.nutrition.amounts.calorieKcal;
      log({ action: 'created', subject: 'food', title: 'Food log', taskId: null, recordId: entry.id, note: `Log "${entry.label}" (${entry.quantity}${kcal !== undefined ? `, ${kcal} kcal` : ''}) from its recipe${entry.slot ? ` for ${entry.slot}` : ''} on ${entry.dayKey}, marked as estimated` });
      return entry;
    },

    logSavedMeal(id, slot, at, picks) {
      const entries = replica.logSavedMeal(id, slot, at, picks);
      for (const entry of entries) log({ action: 'created', subject: 'food', title: 'Food log', taskId: null, recordId: entry.id, note: `Log "${entry.label}"${entry.quantity ? ` (${entry.quantity})` : ''} from a saved meal${entry.slot ? ` for ${entry.slot}` : ''} on ${entry.dayKey}` });
      return entries;
    },

    deleteSavedMeal(id) {
      const meal = replica.deleteSavedMeal(id);
      log({ action: 'cleared', subject: 'food', title: 'Saved meal', taskId: null, note: `Delete the saved meal "${meal.name}". The food it logged before stays in the log.` });
      return meal;
    },

    setNutritionTargets(changes) {
      const targets = replica.setNutritionTargets(changes);
      const said = Object.entries(changes).map(([k, v]) => (v === null ? `clear ${k}` : `${k} ${v}`)).join(', ');
      // Titled by what it is rather than by the figures, which say something about a body.
      log({ action: 'edited', subject: 'food', title: 'Food log targets', taskId: null, note: `Set the food log's daily targets: ${said}` });
      return targets;
    },

    updateMoodLog(id, patch) {
      const entry = replica.updateMoodLog(id, patch);
      log({ action: 'edited', subject: 'mood', title: entry.dayKey, taskId: null, note: `Correct the mood check-in from ${entry.dayKey}: ${describePatch(patch)}` });
      return entry;
    },

    deleteMoodLog(id) {
      const entry = replica.deleteMoodLog(id);
      log({ action: 'cleared', subject: 'mood', title: entry.dayKey, taskId: null, note: `Delete the mood check-in from ${entry.dayKey}${entry.mood !== null ? ` (mood ${entry.mood})` : ''}` });
      return entry;
    },

    setMedicationArchived(name, archived) {
      const spelled = replica.setMedicationArchived(name, archived);
      log({ action: 'edited', subject: 'medication', title: 'Medication', taskId: null, note: archived ? `Archive ${spelled || name}: it leaves "what you take", and no dose is deleted` : `Bring ${spelled || name} back from the archive` });
      return spelled;
    },

    addMedication(name) {
      const out = replica.addMedication(name);
      if (out.added) log({ action: 'created', subject: 'medication', title: 'Medication', taskId: null, note: `Add ${out.name} to the medication list, with no doses` });
      return out;
    },

    setMedicationLimit(name, limit) {
      const out = replica.setMedicationLimit(name, limit);
      log({ action: 'edited', subject: 'medication', title: 'Medication', taskId: null, note: out.limit ? `Set the limit for ${out.medicine}: ${out.limit.toLowerCase()}` : `Clear the limit for ${out.medicine}` });
      return out;
    },

    setMedicationSupply(name, supply) {
      const out = replica.setMedicationSupply(name, supply);
      log({ action: 'edited', subject: 'medication', title: 'Medication', taskId: null, note: out.left ? `Set the supply for ${out.medicine}: ${out.left}` : `Stop tracking the supply for ${out.medicine}` });
      return out;
    },

    removeMedication(name) {
      const spelled = replica.removeMedication(name);
      log({ action: 'cleared', subject: 'medication', title: 'Medication', taskId: null, note: `Remove ${spelled} from the medication list (it had no doses), with its limit and supply` });
      return spelled;
    },

    setMedicationProfile(name, profile) {
      const spelled = replica.setMedicationProfile(name, profile);
      const said = [
        profile.asNeeded === undefined ? null : profile.asNeeded === null ? 'taken as needed or not, read from the doses' : profile.asNeeded ? 'taken as needed' : 'taken on a schedule',
        profile.usualDoses === undefined ? null : profile.usualDoses.length > 0 ? `usual amounts ${profile.usualDoses.map(d => `${d.amount} ${d.unit}`).join(', ')}` : 'usual amounts cleared',
        profile.strength === undefined ? null : profile.strength ? `each capsule or tablet contains ${profile.strength.amount} ${profile.strength.unit}` : 'strength cleared',
        profile.schedule === undefined ? null : profile.schedule ? `days ${describeSchedule(profile.schedule).toLowerCase()}` : 'days cleared',
        profile.instructions === undefined ? null : profile.instructions ? `instructions "${profile.instructions}"` : 'instructions cleared',
      ].filter(Boolean).join(', ');
      log({ action: 'edited', subject: 'medication', title: 'Medication', taskId: null, note: `Set ${spelled}: ${said}` });
      return spelled;
    },

    renameMoodTag(from, to) {
      const count = replica.renameMoodTag(from, to);
      log({ action: 'edited', subject: 'mood', title: 'Mood log', taskId: null, note: `Rename the context tag "${from}" to "${to}" on ${count} mood ${count === 1 ? 'check-in' : 'check-ins'}` });
      return count;
    },

    setSymptomDetail(name, patch) {
      const saved = replica.setSymptomDetail(name, patch);
      const said = [
        patch.startedOn === undefined ? null : patch.startedOn ? `started ${patch.startedOn}` : 'start date cleared',
        patch.seeDoctorBy === undefined ? null : patch.seeDoctorBy ? `see a doctor by ${patch.seeDoctorBy}` : 'see-a-doctor-by date cleared',
        patch.resolvedOn === undefined ? null : patch.resolvedOn ? `went away ${patch.resolvedOn}` : 'went-away date cleared',
        patch.note === undefined ? null : patch.note ? 'note changed' : 'note cleared',
      ].filter(Boolean).join(', ');
      log({ action: 'edited', subject: 'mood', title: 'Symptom details', taskId: null, note: `Set the ${name} symptom's details: ${said}` });
      return saved;
    },

    updateMedicationLog(id, patch) {
      const entry = replica.updateMedicationLog(id, patch);
      log({ action: 'edited', subject: 'medication', title: 'Medication dose', taskId: null, note: `Correct the ${entry.name} dose from ${entry.dayKey}: ${describePatch(patch)}` });
      return entry;
    },

    deleteMedicationLog(id) {
      const entry = replica.deleteMedicationLog(id);
      log({ action: 'cleared', subject: 'medication', title: 'Medication dose', taskId: null, note: `Delete the ${entry.name} dose${entry.amount !== null ? ` (${entry.amount}${entry.unit ? ` ${entry.unit}` : ''})` : ''} from ${entry.dayKey} at ${clockOf(entry.takenAt)}` });
      return entry;
    },

    updateMeal(id, patch) {
      const before = replica.mealPlan('0000-01-01', '9999-12-31').find(e => e.id === id);
      const entry = replica.updateMeal(id, patch);
      const where = before && (before.date !== entry.date || before.slot !== entry.slot)
        ? `Move "${entry.title}" from ${before.slot} on ${before.date} to ${entry.slot} on ${entry.date}`
        : `Change the planned meal "${entry.title}"`;
      const rest = describePatch({ ...patch, date: undefined, slot: undefined, choices: undefined, replacements: undefined }, before);
      const choices = patch.choices && patch.choices.length > 0 ? `${plural(patch.choices.length, 'either/or answer')}` : '';
      const replaced = patch.replacements === undefined ? '' : patch.replacements.length === 0 ? 'one-off replacements cleared' : `${plural(patch.replacements.length, 'one-off replacement')}`;
      const detail = [rest, choices, replaced].filter(Boolean).join('; ');
      log({ action: 'moved', subject: 'meal', title: entry.title, taskId: null, note: detail ? `${where}${where.startsWith('Move') ? ', and change' : ':'} ${detail}` : where });
      return entry;
    },

    removeMeal(id) {
      const entry = replica.removeMeal(id);
      log({ action: 'cleared', subject: 'meal', title: entry.title, taskId: null, note: `Remove "${entry.title}" from ${entry.date}'s ${entry.slot}` });
      return entry;
    },

    setMealSkipped(dayKey, slot, skipped) {
      const skip = replica.setMealSkipped(dayKey, slot, skipped);
      // 'edited' with no recordId: a 'created' meal with one is read as a
      // planned meal the Activity screen can remove (agentRecordPlan), and a
      // skip is not one. The way back is set_meal_skipped the other way.
      log({
        action: 'edited',
        subject: 'meal',
        title: `${slot} on ${dayKey}`,
        taskId: null,
        note: `Mark ${slot} on ${dayKey} ${skipped ? 'skipped' : 'not skipped'}`,
      });
      return skip;
    },

    setMealCooked(id, cooked) {
      const result = replica.setMealCooked(id, cooked);
      const title = result.entry.title;
      if ('opened' in result) {
        const parts = [
          result.opened.length ? `marks ${result.opened.join(', ')} opened` : null,
          result.tasksCompleted.length ? `completes ${result.tasksCompleted.map(t => `"${t}"`).join(', ')}` : null,
        ].filter(Boolean);
        log({ action: 'completed', subject: 'meal', title, taskId: null, note: `Mark "${title}" cooked${parts.length ? `; it ${parts.join(' and ')}` : ''}` });
      } else {
        log({ action: 'edited', subject: 'meal', title, taskId: null, note: `Mark "${title}" not cooked${result.tasksReopened.length ? `, reopening ${result.tasksReopened.map(t => `"${t}"`).join(', ')}` : ''}` });
      }
      return result;
    },

    saveMealAsRecipe(id) {
      const result = replica.saveMealAsRecipe(id);
      if (result.created) log({ action: 'created', subject: 'recipe', title: result.recipe.name, taskId: null });
      log({ action: 'edited', subject: 'meal', title: result.entry.title, taskId: null, note: `Point the meal on ${result.entry.date} at the recipe "${result.recipe.name}"` });
      return result;
    },

    copyMealWeek(fromDay, toDay, slot) {
      const created = replica.copyMealWeek(fromDay, toDay, slot);
      // One entry per meal, as planning one records, so each can be taken back on its own.
      for (const entry of created) log({ action: 'created', subject: 'meal', title: entry.title, taskId: null, recordId: entry.id, note: `Plan "${entry.title}" for ${entry.slot} on ${entry.date}` });
      return created;
    },

    copyMealTo(id, dates) {
      const result = replica.copyMealTo(id, dates);
      for (const entry of result.copied) log({ action: 'created', subject: 'meal', title: entry.title, taskId: null, recordId: entry.id, note: `Plan "${entry.title}" for ${entry.slot} on ${entry.date}` });
      return result;
    },

    createPerson(fields) {
      const person = replica.createPerson(fields);
      log({ action: 'created', subject: 'person', title: person.name, taskId: null, note: `Add ${person.name} to your people` });
      return person;
    },

    updatePerson(id, fields) {
      const was = replica.people().find(x => x.id === id) ?? null;
      const person = replica.updatePerson(id, fields);
      log({ action: 'edited', subject: 'person', title: person.name, taskId: null, note: `Change ${was?.name ?? person.name}'s details: ${describePatch(fields)}` });
      return person;
    },

    deletePerson(id) {
      const deleted = replica.deletePerson(id);
      const n = deleted.notes.length;
      log({
        action: 'cleared', subject: 'person', title: deleted.person.name, taskId: null, recordId: id,
        note: `Delete ${deleted.person.name}${n > 0 ? ` and the ${n} ${n === 1 ? 'note' : 'notes'} about them` : ''}. Tasks naming them stay. It can be restored from Activity.`,
        revert: deletedPersonRevert(deleted),
      });
      return deleted;
    },

    reorderPeople(ids) {
      replica.reorderPeople(ids);
      const nameOf = (pid: string) => replica.people().find(x => x.id === pid)?.name ?? 'someone';
      log({ action: 'moved', subject: 'person', title: 'People', taskId: null, note: `Put your people in this order: ${ids.map(nameOf).join(', ')}` });
    },

    savePersonGroup(name, change) {
      const result = replica.savePersonGroup(name, change);
      const note = change.delete
        ? `Delete the group "${name}"${result.members > 0 ? `, leaving its ${result.members} ${result.members === 1 ? 'person' : 'people'} in no group` : ''}`
        : change.newName !== undefined ? `Rename the group "${name}" to "${result.group?.name}"`
          : `${result.members === 0 && change.catchUpSeparately === undefined ? 'Add' : 'Change'} the group "${result.group?.name ?? name}"`;
      log({ action: change.delete ? 'cleared' : 'edited', subject: 'person', title: result.group?.name ?? name, taskId: null, note });
      return result;
    },

    // Titled by the person, never by the note: a note is somebody's private
    // detail, and the Activity list is about the app.
    addPersonNote(personId, kind, text, relevantOn) {
      const note = replica.addPersonNote(personId, kind, text, relevantOn);
      const who = replica.people().find(p => p.id === personId)?.name ?? 'someone';
      log({ action: 'created', subject: 'person', title: who, taskId: null, note: `Add a ${kind === 'gift' ? 'gift idea' : 'note'} for ${who}` });
      return note;
    },

    updatePersonNote(id, patch) {
      const note = replica.updatePersonNote(id, patch);
      const who = replica.people().find(p => p.id === note.personId)?.name ?? 'someone';
      log({ action: 'edited', subject: 'person', title: who, taskId: null, note: `Change the ${note.kind === 'gift' ? 'gift idea' : 'note'} ${snippet(note.text)} for ${who}` });
      return note;
    },

    deletePersonNote(id) {
      const note = replica.deletePersonNote(id);
      const who = replica.people().find(p => p.id === note.personId)?.name ?? 'someone';
      log({ action: 'cleared', subject: 'person', title: who, taskId: null, note: `Delete the ${note.kind === 'gift' ? 'gift idea' : 'note'} ${snippet(note.text)} for ${who}` });
      return note;
    },

    updateRecipe(id, patch) {
      const was = replica.recipes().find(r => r.id === id) ?? null;
      const recipe = replica.updateRecipe(id, patch);
      log({ action: 'edited', subject: 'recipe', title: recipe.name, taskId: null, note: `Change the recipe "${was?.name ?? recipe.name}": ${describePatch(patch, was)}${was && was.name !== recipe.name ? ' (planned meals using it are retitled)' : ''}` });
      return recipe;
    },

    patchRecipe(id, ops) {
      const recipe = replica.patchRecipe(id, ops);
      log({ action: 'edited', subject: 'recipe', title: recipe.name, taskId: null, note: `Change the recipe "${recipe.name}": ${describeRecipeOps(ops)}` });
      return recipe;
    },

    deleteRecipe(id) {
      const result = replica.deleteRecipe(id);
      log({ action: 'cleared', subject: 'recipe', title: result.recipe.name, taskId: null, note: `Delete the recipe "${result.recipe.name}"${result.plannedMeals > 0 ? `; ${plural(result.plannedMeals, 'planned meal')} keep their title but lose the link` : ''}. It cannot be restored from here.` });
      return result;
    },

    renameCookbook(id, title, author) {
      const before = replica.cookbookSummaries().find(c => c.id === id);
      const book = replica.renameCookbook(id, title, author);
      log({ action: 'edited', subject: 'recipe', title: book.title, taskId: null, note: `Rename the cookbook "${before?.title ?? book.title}" to "${book.title}"${book.author ? ` by ${book.author}` : ''}, on every recipe in it` });
      return book;
    },

    mergeCookbooks(survivorId, loserId) {
      const result = replica.mergeCookbooks(survivorId, loserId);
      log({ action: 'edited', subject: 'recipe', title: result.survivor.title, taskId: null, count: result.recipesMoved, note: `Merge the cookbook "${result.merged.title}" into "${result.survivor.title}": its recipes move over, and "${result.merged.title}" is gone. It cannot be undone from here.` });
      return result;
    },

    deleteCookbook(id) {
      const result = replica.deleteCookbook(id);
      log({ action: 'cleared', subject: 'recipe', title: result.cookbook.title, taskId: null, note: `Delete the cookbook "${result.cookbook.title}": its ${result.recipesUnlinked} recipes stay, no longer in a book. It cannot be restored from here.` });
      return result;
    },

    reorderUpNext(ids) {
      const shelf = replica.reorderUpNext(ids);
      log({ action: 'edited', subject: 'recipe', title: 'Up next', taskId: null, count: shelf.length, note: 'Reorder the Up next shelf' });
      return shelf;
    },

    logCookTime(id, minutes) {
      const recipe = replica.logCookTime(id, minutes);
      log({ action: 'edited', subject: 'recipe', title: recipe.name, taskId: null, note: `Log ${minutes} minutes of cooking for "${recipe.name}"` });
      return recipe;
    },

    addGroceryItem(name, opts) {
      const priorAmounts = new Map(replica.groceryItems().map(i => [i.id, i.quantity]));
      const outcome = replica.addGroceryItem(name, opts);
      if (outcome.wasOnList && priorAmounts.get(outcome.item.id) !== outcome.item.quantity) {
        log({ action: 'edited', subject: 'catalog', title: outcome.item.name, taskId: null, recordId: outcome.item.id, note: `Change the amount of "${outcome.item.name}" on ${listLabel(opts?.listId ?? null)} from ${priorAmounts.get(outcome.item.id) || 'none'} to ${outcome.item.quantity || 'none'}` });
      }
      if (!outcome.wasOnList) {
        // Undoing an add takes the item off the list at home, so one made on a
        // separate list is recorded without that undo.
        if ((opts?.listId ?? null) === null) log({ action: 'created', subject: 'grocery', title: outcome.item.name, taskId: null, recordId: outcome.item.id });
        else log({ action: 'created', subject: 'catalog', title: outcome.item.name, taskId: null, recordId: outcome.item.id, note: `Put "${outcome.item.name}" on ${listLabel(opts?.listId ?? null)}` });
      }
      return outcome;
    },

    setGroceryChecked(id, checked, listId = null) {
      const onList = (lid: string | null) => new Set(replica.groceryListEntries().filter(e => e.listId === lid).map(e => e.itemId));
      const listed = onList(listId);
      const item = replica.setGroceryChecked(id, checked, listId);
      const gone = [...listed].filter(x => !onList(listId).has(x) && x !== id).map(x => replica.groceryItems().find(i => i.id === x)?.name ?? 'an item');
      const alsoOff = gone.length > 0 ? `, and take ${gone.map(g => `"${g}"`).join(', ')} off the list (the other options of its either/or)` : '';
      if (listId === null) log({ action: checked ? 'completed' : 'edited', subject: 'grocery', title: item.name, taskId: null, recordId: item.id, ...(alsoOff ? { note: `${checked ? 'Check off' : 'Uncheck'} "${item.name}" on the grocery list${alsoOff}` } : {}) });
      else log({ action: 'edited', subject: 'catalog', title: item.name, taskId: null, recordId: item.id, note: `${checked ? 'Check off' : 'Uncheck'} "${item.name}" on ${listLabel(listId)}${alsoOff}` });
      return item;
    },

    setGroceryPinned(id, pinned, listId = null) {
      const item = replica.setGroceryPinned(id, pinned, listId);
      log({ action: 'edited', subject: listId === null ? 'grocery' : 'catalog', title: item.name, taskId: null, recordId: item.id, note: `${pinned ? 'Pin' : 'Unpin'} "${item.name}" on ${listId === null ? 'the grocery list' : listLabel(listId)}` });
      return item;
    },

    removeFromGroceryList(id, listId = null) {
      const item = replica.removeFromGroceryList(id, listId);
      if (listId === null) log({ action: 'cleared', subject: 'grocery', title: item.name, taskId: null, recordId: item.id });
      else log({ action: 'cleared', subject: 'catalog', title: item.name, taskId: null, recordId: item.id, note: `Take "${item.name}" off ${listLabel(listId)}` });
      return item;
    },

    updateGroceryItem(id, change) {
      const before = replica.groceryItems().find(i => i.id === id);
      const beforeSnap = before ? catalogSnapshot(before, replica.aisleOverrides()) : null;
      const outcome = replica.updateGroceryItem(id, change);
      if (outcome.changed.length > 0) {
        const afterSnap = catalogSnapshot(outcome.item, replica.aisleOverrides());
        log({
          action: 'edited', subject: 'catalog', title: outcome.item.name, taskId: null, recordId: outcome.item.id,
          revert: outcome.reversible && beforeSnap ? catalogRevertOf(beforeSnap, afterSnap) : null,
          note: `Change "${outcome.item.name}" in the catalog: ${outcome.changed.join(', ')}`,
        });
      }
      return outcome;
    },

    saveGroceryBox(itemId, input) {
      const item = replica.groceryItems().find(i => i.id === itemId);
      const old = input.boxId ? replica.itemProducts().find(x => x.id === input.boxId) : undefined;
      const box = replica.saveGroceryBox(itemId, input);
      const verb = input.delete ? 'Delete a variant of' : input.boxId ? 'Change a variant of' : 'Add a variant to';
      const shown = box ?? old;
      log({ action: 'edited', subject: 'catalog', title: item?.name ?? 'item', taskId: null, recordId: itemId, note: `${verb} "${item?.name ?? 'an item'}"${shown ? `: ${[shown.brand, shown.variant].filter(Boolean).join(' ')}` : ''}` });
      return box;
    },

    saveShop(input) {
      const shop = replica.saveShop(input);
      log({ action: input.id ? 'edited' : 'created', subject: 'catalog', title: shop.name, taskId: null, recordId: shop.id, note: input.id ? `Change the store "${shop.name}"` : `Add the store "${shop.name}"` });
      return shop;
    },

    // A row put on the list at home is a 'grocery' entry, undone by taking it
    // back off; anything else is a 'catalog' record, as addGroceryItem does.
    addPlannedToList(rows, listId) {
      const result = replica.addPlannedToList(rows, listId);
      for (const item of result.added) {
        if (listId === null) log({ action: 'created', subject: 'grocery', title: item.name, taskId: null, recordId: item.id, ...(item.quantity ? { note: `Put "${item.name}" (${item.quantity}) on the grocery list` } : {}) });
        else log({ action: 'created', subject: 'catalog', title: item.name, taskId: null, recordId: item.id, note: `Put "${item.name}"${item.quantity ? ` (${item.quantity})` : ''} on ${listLabel(listId)}` });
      }
      for (const item of result.toppedUp) {
        log({ action: 'edited', subject: 'catalog', title: item.name, taskId: null, note: `Raise the amount of "${item.name}" on ${listLabel(listId)} to ${item.quantity}` });
      }
      return result;
    },

    addChoiceToList(options, listId) {
      const added = replica.addChoiceToList(options, listId);
      log({ action: 'created', subject: 'catalog', title: added.map(i => i.name).join(' or '), taskId: null, note: `Put "${added.map(i => i.name).join('" or "')}" on ${listLabel(listId)} as an either/or` });
      return added;
    },

    settleChoice(itemId, listId, keepAll) {
      const result = replica.settleChoice(itemId, listId, keepAll);
      const note = keepAll
        ? `Keep every option of the either/or on ${listLabel(listId)}: ${result.kept.map(i => i.name).join(', ')}`
        : `Get "${result.kept[0]?.name}" and take ${result.removed.map(i => `"${i.name}"`).join(', ')} off ${listLabel(listId)}`;
      log({ action: 'edited', subject: 'catalog', title: result.kept[0]?.name ?? 'Either/or', taskId: null, note });
      return result;
    },

    swapForSubstitute(itemId, subItemId, listId) {
      const result = replica.swapForSubstitute(itemId, subItemId, listId);
      log({ action: 'edited', subject: 'catalog', title: result.added.name, taskId: null, note: `Swap "${result.removed.name}" for "${result.added.name}" on ${listLabel(listId)}` });
      return result;
    },

    clearGroceryList(listId) {
      const result = replica.clearGroceryList(listId);
      log({
        action: 'cleared', subject: 'catalog', title: 'Grocery list', taskId: null,
        note: `Clear ${listLabel(listId)} (${result.cleared} ${result.cleared === 1 ? 'item' : 'items'})${result.deleted.length > 0 ? `, deleting ${result.deleted.map(d => replica.groceryItems().find(i => i.id === d)?.name ?? d).map(d => `"${d}"`).join(', ')} outright (nothing recorded on ${result.deleted.length === 1 ? 'it' : 'them'})` : ''}. It cannot be restored from here.`,
      });
      return result;
    },

    setTrip(change) {
      const trip = replica.setTrip(change);
      const money = (m: number | null) => (m == null ? 'no budget' : `a budget of ${(m / 100).toFixed(2)}`);
      const note = 'end' in change ? 'End the shopping trip'
        : 'shopId' in change ? `Start a shopping trip at ${trip.shop?.name ?? 'the store'}, with ${money(trip.budgetMinor)}`
          : `Set the trip's budget to ${money(trip.budgetMinor)}`;
      log({ action: 'edited', subject: 'catalog', title: trip.shop?.name ?? 'Shopping trip', taskId: null, note });
      return trip;
    },

    setItemUnavailable(itemId, shopId, unavailable, brandOnly) {
      replica.setItemUnavailable(itemId, shopId, unavailable, brandOnly);
      const item = replica.groceryItems().find(i => i.id === itemId);
      const shop = replica.shops().find(sh => sh.id === shopId);
      log({ action: 'edited', subject: 'catalog', title: item?.name ?? 'Item', taskId: null, note: `Mark ${brandOnly ? `the preferred brand of "${item?.name}"` : `"${item?.name}"`} ${unavailable ? 'unavailable' : 'available again'} at ${shop?.name ?? 'the store'}` });
    },

    setNutritionPanel(itemId, boxId, panel) {
      replica.setNutritionPanel(itemId, boxId, panel);
      const item = replica.groceryItems().find(i => i.id === itemId);
      log({ action: 'edited', subject: 'catalog', title: item?.name ?? 'Item', taskId: null, note: `${panel ? 'Set' : 'Remove'} the nutrition panel of ${boxId ? 'a brand of ' : ''}"${item?.name}"` });
    },

    saveAisle(name, change) {
      const result = replica.saveAisle(name, change);
      const note = change.delete ? `Delete the aisle "${name}", moving ${result.itemsMoved} ${result.itemsMoved === 1 ? 'item' : 'items'} to Other`
        : change.newName !== undefined ? `Rename the aisle "${name}" to "${result.aisle}"${result.itemsMoved ? `, refiling ${result.itemsMoved} ${result.itemsMoved === 1 ? 'item' : 'items'}` : ''}`
          : change.nonFood !== undefined ? `Mark the aisle "${result.aisle}" as ${change.nonFood ? 'non-food' : 'food'}`
            : `Add the aisle "${result.aisle}"`;
      log({ action: change.delete ? 'cleared' : 'edited', subject: 'catalog', title: result.aisle ?? name, taskId: null, note });
      return result;
    },

    reorderAisles(names) {
      const order = replica.reorderAisles(names);
      log({ action: 'moved', subject: 'catalog', title: 'Aisles', taskId: null, note: `Put the aisles in this order: ${order.join(', ')}` });
      return order;
    },

    deleteShop(id) {
      const shop = replica.deleteShop(id);
      log({ action: 'cleared', subject: 'catalog', title: shop.name, taskId: null, recordId: id, note: `Delete the store "${shop.name}", with its item links, prices there and receipt names. It cannot be restored from here.` });
      return shop;
    },

    updateShopSettings(id, patch) {
      const shop = replica.updateShopSettings(id, patch);
      log({ action: 'edited', subject: 'catalog', title: shop.name, taskId: null, recordId: id, note: `Change the store "${shop.name}": ${describePatch(patch)}` });
      return shop;
    },

    reorderShops(ids) {
      replica.reorderShops(ids);
      const nameOf = (sid: string) => replica.shops().find(x => x.id === sid)?.name ?? 'a store';
      log({ action: 'moved', subject: 'catalog', title: 'Stores', taskId: null, note: `Put the stores in this order: ${ids.map(nameOf).join(', ')}` });
    },

    reorderGroceryLists(ids) {
      replica.reorderGroceryLists(ids);
      const nameOf = (lid: string) => replica.groceryLists().find(x => x.id === lid)?.name ?? 'a list';
      log({ action: 'moved', subject: 'catalog', title: 'Lists', taskId: null, note: `Put the separate grocery lists in this order: ${ids.map(nameOf).join(', ')}` });
    },

    mergeGroceryItems(fromId, intoId) {
      const result = replica.mergeGroceryItems(fromId, intoId);
      log({ action: 'edited', subject: 'catalog', title: result.merged.name, taskId: null, note: `Merge "${result.from.name}" into "${result.merged.name}": its history, brands, store links, substitutes, receipt names and recipe lines move over, and "${result.from.name}" is gone. It cannot be undone from here.` });
      return result;
    },

    deleteGroceryItem(id) {
      const snapshot = replica.deleteGroceryItem(id);
      log({
        action: 'cleared', subject: 'catalog', title: snapshot.item.name, taskId: null, recordId: id, revert: deletedItemRevert(snapshot),
        note: `Delete "${snapshot.item.name}" from the grocery catalog, with its ${snapshot.boxes.length} variants, ${snapshot.shopLinks.length} store links, ${snapshot.subLinks.length} substitutes and ${snapshot.aliases.length} receipt names`,
      });
      return snapshot;
    },

    createGroceryList(name) {
      const list = replica.createGroceryList(name);
      log({ action: 'created', subject: 'catalog', title: list.name, taskId: null, recordId: list.id, note: `Create the grocery list "${list.name}"` });
      return list;
    },

    renameBrand(from, to) {
      const result = replica.renameBrand(from, to);
      if (result.renamed > 0) {
        log({ action: 'edited', subject: 'catalog', title: to.trim(), taskId: null, note: `Rename the brand "${from.trim()}" to "${to.trim()}" on ${result.renamed} variants` });
      }
      return result;
    },

    renameGroceryList(id, name) {
      const list = replica.renameGroceryList(id, name);
      log({ action: 'edited', subject: 'catalog', title: list.name, taskId: null, recordId: list.id, note: `Rename a grocery list to "${list.name}"` });
      return list;
    },

    deleteGroceryList(id) {
      const result = replica.deleteGroceryList(id);
      log({ action: 'cleared', subject: 'catalog', title: result.list.name, taskId: null, recordId: id, note: `Delete the grocery list "${result.list.name}", taking ${result.unlisted} items off it (the items stay in the catalog)` });
      return result;
    },

    finishGroceryTrip(input) {
      const result = replica.finishGroceryTrip(input);
      const shopName = replica.shops().find(x => x.id === (result.shopId ?? input.shopId))?.name;
      const names = result.finished.map(f => replica.groceryItems().find(i => i.id === f)?.name ?? f);
      const extras = [Object.keys(input.priceById ?? {}).length > 0 ? 'prices recorded' : null, (input.frozenIds ?? []).length > 0 ? `${plural(input.frozenIds!.length, 'item')} marked frozen` : null].filter(Boolean);
      log({
        action: 'completed', subject: 'catalog', title: listLabel(input.listId), taskId: null, count: result.finished.length,
        note: `Finish the shopping trip on ${listLabel(input.listId)}${shopName ? ` at ${shopName}` : ''} on ${replica.dayKeyOf(input.purchasedAt)}: ${names.join(', ')} (${plural(result.finished.length, 'item')}) bought${extras.length ? `; ${extras.join(', ')}` : ''}${result.away ? ' (a separate list records only that they left it)' : ''}. It cannot be undone from here.`,
      });
      return result;
    },

    importReceipt(input) {
      const result = replica.importReceipt(input);
      const shopName = replica.shops().find(x => x.id === (result.shopId ?? input.shopId))?.name;
      const created = result.lines.filter(l => l.created).length;
      const aliases = result.lines.filter(l => l.aliasRemembered).length;
      const total = result.lines.reduce((sum, l) => sum + (l.priceMinor ?? 0), 0);
      const detail = [created > 0 ? `${plural(created, 'new item')} added to the catalog` : null, aliases > 0 ? `${plural(aliases, 'receipt name')} remembered` : null, total > 0 ? `total ${(total / 100).toFixed(2)}` : null].filter(Boolean);
      log({ action: 'completed', subject: 'catalog', title: 'Receipt', taskId: null, count: result.lines.length, note: `Import a receipt${shopName ? ` from ${shopName}` : ''} of ${plural(result.lines.length, 'line')} dated ${replica.dayKeyOf(input.purchasedAt)} ${input.context === 'pantry' ? 'into the pantry' : `as a trip on ${listLabel(input.listId)}`}${result.finished.length ? `, finishing ${plural(result.finished.length, 'item')}` : ''}${detail.length ? `; ${detail.join(', ')}` : ''}. It cannot be undone from here.` });
      return result;
    },

    updatePantryItem(id, change) {
      const before = pantryState(id);
      const outcome = replica.updatePantryItem(id, change);
      if (outcome.changed.length > 0) {
        log({ action: 'edited', subject: 'pantry', title: outcome.item.name, taskId: null, recordId: outcome.item.id, revert: pantryRevert(before, pantryState(id)), note: `Change "${outcome.item.name}" in the pantry: ${outcome.changed.join(', ')}` });
      }
      return outcome;
    },

    updatePantryBox(id, change) {
      const itemId = replica.itemProducts().find(p => p.id === id)?.itemId;
      const before = itemId ? pantryState(itemId) : null;
      const outcome = replica.updatePantryBox(id, change);
      if (outcome.changed.length > 0) {
        log({ action: 'edited', subject: 'pantry', title: outcome.item.name, taskId: null, recordId: outcome.item.id, revert: pantryRevert(before, pantryState(outcome.item.id)), note: `Change a package of "${outcome.item.name}" in the pantry: ${outcome.changed.join(', ')}` });
      }
      return outcome;
    },

    createCatalogItem(name) {
      const out = replica.createCatalogItem(name);
      if (out.isNew) log({ action: 'created', subject: 'catalog', title: out.item.name, taskId: null, note: `Add "${out.item.name}" to the catalog, on no list and not in the pantry` });
      return out;
    },

    addToPantry(names) {
      // One snapshot per item, taken before the call: a name may match an
      // existing row (whose before is its row) or make one (whose before is a
      // row nobody had said anything about).
      const known = new Map(replica.groceryItems().map(i => [i.id, pantryState(i.id)]));
      const added = replica.addToPantry(names);
      for (const { item, isNew } of added) {
        const after = pantryState(item.id);
        // A row this call made had nothing said about it before: the same
        // fields with no "Got it" and no boxes.
        const before = isNew && after ? { ...after, item: { ...after.item, onHandUntil: null }, boxes: [] } : known.get(item.id) ?? null;
        log({ action: 'edited', subject: 'pantry', title: item.name, taskId: null, recordId: item.id, revert: pantryRevert(before, after), note: `${isNew ? 'Add' : 'Mark'} "${item.name}" ${isNew ? 'to' : 'as on hand in'} the pantry` });
      }
      return added;
    },

    answerPantryReview(id, answer, opts) {
      const before = pantryState(id);
      const item = replica.answerPantryReview(id, answer, opts);
      const what = answer === 'have' ? 'still on hand' : answer === 'low' ? 'running low' : 'out of it';
      log({ action: 'edited', subject: 'pantry', title: item.name, taskId: null, recordId: item.id, revert: pantryRevert(before, pantryState(id)), note: `Answer the pantry review for "${item.name}": ${what}` });
      return item;
    },

    updateLeftover(id, change) {
      const prior = replica.leftovers().find(l => l.id === id);
      const row = replica.updateLeftover(id, change);
      log({ action: 'edited', subject: 'pantry', title: row.title, taskId: null, recordId: row.id, revert: prior ? pantryRevertOf(leftoverSnapshot(prior), leftoverSnapshot(row)) : null, note: `Change the leftover "${prior?.title ?? row.title}": ${describePatch(change, prior)}` });
      return row;
    },

    splitLeftover(id) {
      const result = replica.splitLeftover(id);
      log({ action: 'created', subject: 'pantry', title: result.split.title, taskId: null, recordId: result.split.id, note: `Split "${result.original.title}", putting half ${result.split.frozenAt ? 'in the freezer' : 'in the fridge'}` });
      return result;
    },

    deleteLeftover(id) {
      const row = replica.deleteLeftover(id);
      log({ action: 'cleared', subject: 'pantry', title: row.title, taskId: null, note: `Delete the leftover "${row.title}". It cannot be restored from here.` });
      return row;
    },

    createLeftover(draft) {
      const row = replica.createLeftover(draft);
      if (row) log({ action: 'created', subject: 'pantry', title: row.title, taskId: null, recordId: row.id, note: `Log "${row.title}" as a leftover${row.frozenAt ? ' in the freezer' : ''}` });
      return row;
    },

    planMeal(draft) {
      const entry = replica.planMeal(draft);
      log({ action: 'created', subject: 'meal', title: entry.title, taskId: null, recordId: entry.id, note: `Plan "${entry.title}" for ${entry.slot} on ${entry.date}` });
      return entry;
    },

    createRecipe(input) {
      const recipe = replica.createRecipe(input);
      // Blanks named only when there are some, so the line for an ordinary
      // recipe reads as it always has; leaving them out of a preview hid
      // the half of a "no-recipe recipe" the person is approving.
      const blanks = recipe.blanks?.length ? `, ${plural(recipe.blanks.length, 'blank')}` : '';
      log({ action: 'created', subject: 'recipe', title: recipe.name, taskId: null, note: `Create the recipe "${recipe.name}" (${plural(recipe.ingredients.length, 'ingredient')}${blanks}, ${plural(recipe.steps.length, 'step')})` });
      return recipe;
    },

    logFood(input) {
      const entry = replica.logFood(input);
      log({ action: 'created', subject: 'food', title: 'Food log', taskId: null, recordId: entry.id, note: `Log "${entry.label}"${entry.quantity ? ` (${entry.quantity})` : ''}${entry.slot ? ` for ${entry.slot}` : ''} on ${entry.dayKey}, marked as estimated` });
      return entry;
    },

    setFoodDayUnlogged(dayKey, unlogged) {
      const changed = replica.setFoodDayUnlogged(dayKey, unlogged);
      if (changed) {
        log({ action: 'edited', subject: 'food', title: 'Food log', taskId: null, recordId: dayKey, note: unlogged ? `Mark ${dayKey} as not fully logged` : `Count ${dayKey} in averages again` });
      }
      return changed;
    },

    logWater(input) {
      const outcome = replica.logWater(input);
      // Stepping the day's row is an edit of a record the person already has;
      // the first glass (or a second row beside one Health holds) is a new one.
      const total = `${outcome.dayTotalMl} mL`;
      const note = outcome.how === 'stepped' ? `Add water to ${outcome.entry.dayKey}'s entry; the day's total becomes ${total}`
        : outcome.how === 'added' ? `Log water on ${outcome.entry.dayKey} as a second entry (the first is already in Apple Health); the day's total becomes ${total}`
          : `Log water on ${outcome.entry.dayKey}; the day's total becomes ${total}`;
      log({ action: outcome.how === 'stepped' ? 'edited' : 'created', subject: 'food', title: 'Food log', taskId: null, recordId: outcome.entry.id, note });
      return outcome;
    },

    // Named for what it is and not for what it says: a rating or a symptom in
    // the Activity list would put somebody's health on a screen about the app.
    logMood(input) {
      const entry = replica.logMood(input);
      log({ action: 'created', subject: 'mood', title: 'Mood check-in', taskId: null, recordId: entry.id, note: `Record a mood check-in for ${entry.dayKey}${entry.mood !== null ? `: mood ${entry.mood}` : ''}${entry.symptoms.length > 0 ? `, ${plural(entry.symptoms.length, 'symptom')}` : ''}` });
      return entry;
    },

    // A journal entry or dream is the most personal thing the app holds, so,
    // as for a mood entry, the record names the kind and the day, never the words.
    addJournalEntry(kind, text, at, meta) {
      const entry = replica.addJournalEntry(kind, text, at, meta);
      const noun = entry.kind === 'dream' ? 'dream' : entry.kind === 'note' ? 'note' : 'journal entry';
      log({ action: 'created', subject: 'journal', title: entry.kind === 'dream' ? 'Dream' : entry.kind === 'note' ? 'Note' : 'Journal entry', taskId: null, recordId: entry.id, note: `Write a ${noun} for ${entry.dayKey}` });
      return entry;
    },

    updateJournalEntry(id, change) {
      const entry = replica.updateJournalEntry(id, change);
      const noun = entry.kind === 'dream' ? 'dream' : entry.kind === 'note' ? 'note' : 'journal entry';
      log({ action: 'edited', subject: 'journal', title: entry.kind === 'dream' ? 'Dream' : entry.kind === 'note' ? 'Note' : 'Journal entry', taskId: null, recordId: entry.id, note: `Change the ${noun} from ${entry.dayKey}` });
      return entry;
    },

    deleteJournalEntry(id) {
      const entry = replica.deleteJournalEntry(id);
      const noun = entry.kind === 'dream' ? 'dream' : entry.kind === 'note' ? 'note' : 'journal entry';
      log({ action: 'cleared', subject: 'journal', title: entry.kind === 'dream' ? 'Dream' : entry.kind === 'note' ? 'Note' : 'Journal entry', taskId: null, recordId: entry.id, note: `Delete the ${noun} from ${entry.dayKey}. It cannot be restored from here.` });
      return entry;
    },

    // A milestone's label is health content as often as not ("Started
    // sertraline"), so the recorded title is the kind, as a mood entry's is.
    // The preview still names it: that is for the person, before the write.
    addMilestone(label, date) {
      const milestone = replica.addMilestone(label, date);
      log({ action: 'created', subject: 'milestone', title: 'Milestone', taskId: null, recordId: milestone.id, note: `Add the milestone "${milestone.label}" on ${replica.logicalDayKeyOf(milestone.date)}` });
      return milestone;
    },

    updateMilestone(id, patch) {
      const before = replica.milestones().find(m => m.id === id);
      const milestone = replica.updateMilestone(id, patch);
      const changes = [
        ...(before && before.label !== milestone.label ? [`label from "${before.label}" to "${milestone.label}"`] : []),
        ...(before && before.date !== milestone.date ? [`date from ${replica.logicalDayKeyOf(before.date)} to ${replica.logicalDayKeyOf(milestone.date)}`] : []),
      ];
      log({ action: 'edited', subject: 'milestone', title: 'Milestone', taskId: null, recordId: milestone.id, note: changes.length ? `Change the milestone "${before!.label}": ${changes.join('; ')}` : `Leave the milestone "${milestone.label}" as it is` });
      return milestone;
    },

    deleteMilestone(id) {
      const milestone = replica.deleteMilestone(id);
      log({ action: 'cleared', subject: 'milestone', title: 'Milestone', taskId: null, recordId: milestone.id, note: `Delete the milestone "${milestone.label}" (${replica.logicalDayKeyOf(milestone.date)}). It cannot be restored from here.` });
      return milestone;
    },

    // An experiment's label and symptoms are health content, so the recorded
    // title is the kind, as a milestone's is. The preview names it.
    addExperiment(draft) {
      const experiment = replica.addExperiment(draft);
      const when = experiment.startDate
        ? `${replica.logicalDayKeyOf(experiment.startDate)} ${experiment.endDate ? `to ${replica.logicalDayKeyOf(experiment.endDate)}` : 'with no end'}`
        : `planned, no start day yet${experiment.days ? ` (${experiment.days} days)` : ''}`;
      log({ action: 'created', subject: 'experiment', title: 'Experiment', taskId: null, recordId: experiment.id, note: `${experiment.startDate ? 'Start' : 'Plan'} the experiment "${experiment.label}", ${when}` });
      return experiment;
    },

    startExperiment(id, start) {
      const experiment = replica.startExperiment(id, start);
      log({ action: 'edited', subject: 'experiment', title: 'Experiment', taskId: null, recordId: experiment.id, note: `Start the planned experiment "${experiment.label}" on ${replica.logicalDayKeyOf(experiment.startDate!)}, ${experiment.endDate ? `ending ${replica.logicalDayKeyOf(experiment.endDate)}` : 'with no end until it is stopped'}` });
      return experiment;
    },

    stopExperiment(id, endDate) {
      const experiment = replica.stopExperiment(id, endDate);
      log({ action: 'edited', subject: 'experiment', title: 'Experiment', taskId: null, recordId: experiment.id, note: `Stop the experiment "${experiment.label}" on ${replica.logicalDayKeyOf(experiment.endDate!)}` });
      return experiment;
    },

    updateExperiment(id, patch) {
      const before = replica.experiments().find(e => e.id === id);
      const experiment = replica.updateExperiment(id, patch);
      const day = (iso: string | null) => (iso ? replica.logicalDayKeyOf(iso) : 'none');
      const changes = [
        ...(before && before.label !== experiment.label ? [`name from "${before.label}" to "${experiment.label}"`] : []),
        ...(before && before.startDate !== experiment.startDate ? [`first day from ${day(before.startDate)} to ${day(experiment.startDate)}`] : []),
        ...(before && before.endDate !== experiment.endDate ? [`last day from ${day(before.endDate)} to ${day(experiment.endDate)}`] : []),
        ...(before && before.startedAt !== experiment.startedAt ? [experiment.startedAt ? 'the time it started' : 'forget the time it started'] : []),
        ...(before && before.days !== experiment.days ? [`planned length from ${before.days ?? 'none'} to ${experiment.days ?? 'none'} days`] : []),
        ...(before && before.symptoms.join('\n') !== experiment.symptoms.join('\n') ? [`symptoms to watch to ${experiment.symptoms.length ? experiment.symptoms.join(', ') : 'none'}`] : []),
        ...(before && before.note !== experiment.note ? ['what is expected'] : []),
      ];
      log({ action: 'edited', subject: 'experiment', title: 'Experiment', taskId: null, recordId: experiment.id, note: changes.length ? `Change the experiment "${before!.label}": ${changes.join('; ')}` : `Leave the experiment "${experiment.label}" as it is` })
      return experiment;
    },

    deleteExperiment(id) {
      const experiment = replica.deleteExperiment(id);
      log({ action: 'cleared', subject: 'experiment', title: 'Experiment', taskId: null, recordId: experiment.id, note: `Delete the experiment "${experiment.label}". The mood log is untouched. It cannot be restored from here.` });
      return experiment;
    },

    // Routines are plans, named by their own names. A workout is health
    // content, so the recorded title is the kind, as a mood entry's is; the
    // preview names it, for the person, before the write.
    saveRoutine(input) {
      const before = input.id ? replica.workoutRoutines().find(r => r.id === input.id) ?? null : null;
      const routine = replica.saveRoutine(input);
      if (before) {
        const changes = routineChanges(replica, before, routine);
        if (changes.length > 0) log({ action: 'edited', subject: 'routine', title: routine.name, taskId: null, recordId: routine.id, note: `Change the routine "${before.name}": ${changes.join('; ')}` });
        return routine;
      }
      const exercises = `${plural(routine.items.length, 'exercise')}${routine.groupName ? `, in ${routine.groupName}` : ''}${routine.archived ? ', archived' : ''}`;
      log({ action: 'created', subject: 'routine', title: routine.name, taskId: null, recordId: routine.id, note: `Add the routine "${routine.name}" (${exercises})` });
      return routine;
    },

    deleteRoutine(id) {
      const routine = replica.deleteRoutine(id);
      log({ action: 'cleared', subject: 'routine', title: routine.name, taskId: null, recordId: routine.id, note: `Delete the routine "${routine.name}". Workouts logged from it keep their history. It cannot be restored from here.` });
      return routine;
    },

    restoreRoutineVersion(routineId, version) {
      const routine = replica.restoreRoutineVersion(routineId, version);
      log({ action: 'edited', subject: 'routine', title: routine.name, taskId: null, recordId: routine.id, note: `Make version ${version} of the routine "${routine.name}" current again, as its newest version` });
      return routine;
    },

    copyRoutineVersion(routineId, version) {
      const routine = replica.copyRoutineVersion(routineId, version);
      log({ action: 'created', subject: 'routine', title: routine.name, taskId: null, recordId: routine.id, note: `Copy version ${version} into a new routine, "${routine.name}"` });
      return routine;
    },

    mergeRoutines(fromId, intoId) {
      const result = replica.mergeRoutines(fromId, intoId);
      log({ action: 'edited', subject: 'routine', title: result.into.name, taskId: null, recordId: result.into.id, note: `Merge the routine "${result.from.name}" into "${result.into.name}" as its earlier history. Its workouts, its place in any program and its open tasks move over, and "${result.from.name}" is deleted. It cannot be undone from here.` });
      return result;
    },

    restoreProgramVersion(programId, version) {
      const program = replica.restoreProgramVersion(programId, version);
      log({ action: 'edited', subject: 'program', title: program.name, taskId: null, recordId: program.id, note: `Make version ${version} of the program "${program.name}" current again, as its newest version` });
      return program;
    },

    saveRoutineGroup(name, renameTo) {
      const isGroup = (n: string) => (g: string) => g.trim().toLowerCase() === n.trim().toLowerCase();
      // A name another group already has joins the two, which "rename" wouldn't say.
      const joins = renameTo !== undefined && !isGroup(name)(renameTo) && replica.routineGroups().some(isGroup(renameTo));
      const result = replica.saveRoutineGroup(name, renameTo);
      log(renameTo === undefined
        ? { action: 'created', subject: 'routine', title: result, taskId: null, recordId: result, note: `Add the routine group "${result}"` }
        : { action: 'edited', subject: 'routine', title: result, taskId: null, recordId: result, note: joins ? `Move the routines in the group "${name}" to "${result}", and remove "${name}"` : `Rename the routine group "${name}" to "${result}"` });
      return result;
    },

    deleteRoutineGroup(name) {
      const held = replica.deleteRoutineGroup(name);
      log({ action: 'cleared', subject: 'routine', title: name, taskId: null, recordId: name, note: `Delete the routine group "${name}". Its ${held === 1 ? 'routine stays' : `${held} routines stay`}, in no group.` });
      return held;
    },

    // An exercise is named by its own name, like a gym.
    addExercise(input) {
      const exercise = replica.addExercise(input);
      log({ action: 'created', subject: 'exercise', title: exercise.name, taskId: null, recordId: exercise.id, note: `Add the exercise "${exercise.name}"` });
      return exercise;
    },

    updateExercise(id, patch) {
      const before = catalogExercise(replica.exercises(), id);
      const exercise = replica.updateExercise(id, patch);
      const { archived, ...fields } = realChanges(patch, before ?? {});
      const changes = [
        ...(Object.keys(fields).length > 0 ? [describePatch(fields, before)] : []),
        ...(archived === undefined ? [] : [archived ? 'archived' : 'restored from the archive']),
      ].join('; ');
      if (changes) log({ action: 'edited', subject: 'exercise', title: exercise.name, taskId: null, recordId: exercise.id, note: `Change the exercise "${before?.name ?? exercise.name}": ${changes}` });
      return exercise;
    },

    // A gym is a plan like a routine, named by its own name.
    saveGym(input) {
      const before = input.id ? replica.gyms().find(g => g.id === input.id) ?? null : null;
      const defaultBefore = replica.defaultGymId();
      const settingsBefore = before ? replica.gymExercises().filter(g => g.gymId === before.id) : [];
      const gym = replica.saveGym(input);
      const defaultNow = replica.defaultGymId();
      const other = replica.gyms().find(g => g.id === defaultBefore)?.name;
      const rows = replica.exercises();
      // The exercises whose note, bar or load step at this gym came out different.
      const setting = (list: ReturnType<Replica['gymExercises']>, id: string) => {
        const row = list.find(g => g.exerciseId === id);
        return [row?.notes || null, row?.barKg ?? null, row?.incrementKg ?? null];
      };
      const settingsNow = replica.gymExercises().filter(g => g.gymId === gym.id);
      const noted = [...new Set((input.exerciseNotes ?? []).map(n => n.exerciseId))]
        .filter(id => !same(setting(settingsBefore, id), setting(settingsNow, id)));
      const extras = [
        ...(noted.length > 0 ? [`settings for ${namesOf(noted.map(id => exerciseName(rows, id)))}`] : []),
        ...(defaultNow === gym.id && defaultBefore !== gym.id ? [`made the default gym${other ? ` in place of "${other}"` : ''}`] : []),
        ...(defaultBefore === gym.id && defaultNow !== gym.id ? ['no longer the default gym'] : []),
      ];
      const rack = gym.dumbbells ? `dumbbells ${gym.dumbbells.minKg} to ${gym.dumbbells.maxKg} kg, ${gym.dumbbells.stepKg} kg apart` : 'dumbbells cleared';
      if (before) {
        const labels = (from: typeof gym.equipment, without: typeof gym.equipment) => from.filter(e => !without.includes(e)).map(e => EQUIPMENT_LABELS[e]);
        const added = labels(gym.equipment, before.equipment);
        const removed = labels(before.equipment, gym.equipment);
        const changes = [
          ...(before.name !== gym.name ? [`renamed to "${gym.name}"`] : []),
          ...(added.length > 0 ? [`equipment added: ${added.join(', ')}`] : []),
          ...(removed.length > 0 ? [`equipment removed: ${removed.join(', ')}`] : []),
          ...(same(before.dumbbells, gym.dumbbells) ? [] : [rack]),
          ...(before.placeText === gym.placeText ? [] : [gym.placeText ? `place to "${gym.placeText}"` : 'place cleared']),
          ...extras,
        ];
        if (changes.length > 0) log({ action: 'edited', subject: 'gym', title: gym.name, taskId: null, recordId: gym.id, note: `Change the gym "${before.name}": ${changes.join('; ')}` });
        return gym;
      }
      const details = [`${plural(gym.equipment.length, 'kind')} of equipment`, ...(gym.dumbbells ? [rack] : []), ...extras].join('; ');
      log({ action: 'created', subject: 'gym', title: gym.name, taskId: null, recordId: gym.id, note: `Add the gym "${gym.name}" (${details})` });
      return gym;
    },

    deleteGym(id) {
      const gym = replica.deleteGym(id);
      log({ action: 'cleared', subject: 'gym', title: gym.name, taskId: null, recordId: gym.id, note: `Delete the gym "${gym.name}" and its exercise notes. Workouts done there keep their history. It cannot be restored from here.` });
      return gym;
    },

    // A program is a plan like a routine, named by its own name.
    saveProgram(input) {
      const before = input.id ? replica.workoutPrograms().find(p => p.id === input.id) ?? null : null;
      const program = replica.saveProgram(input);
      const rows = replica.exercises();
      const maxes = `training maxes set to ${program.trainingMaxes.map(t => `${exerciseName(rows, t.exerciseId)} ${t.kg} kg`).join(', ') || 'none'}`;
      if (before) {
        const routineName = (id: string) => replica.workoutRoutines().find(r => r.id === id)?.name ?? 'a deleted routine';
        const structure = summarizeProgramDiff(diffPrograms(before, program), routineName);
        const changes = [
          ...(structure ? [structure] : []),
          ...(before.name !== program.name ? [`renamed to "${program.name}"`] : []),
          ...(same(before.trainingMaxes, program.trainingMaxes) ? [] : [maxes]),
          ...(before.startedAt === program.startedAt || !program.startedAt ? [] : [`its weeks counted again from ${replica.logicalDayKeyOf(program.startedAt)}`]),
        ];
        if (changes.length > 0) log({ action: 'edited', subject: 'program', title: program.name, taskId: null, recordId: program.id, note: `Change the program "${before.name}": ${changes.join('; ')}` });
        return program;
      }
      const details = [plural(program.rotation.length, 'routine'), ...(program.weeks ? [plural(program.weeks, 'week')] : []), ...(program.trainingMaxes.length > 0 ? [maxes] : [])].join('; ');
      log({ action: 'created', subject: 'program', title: program.name, taskId: null, recordId: program.id, note: `Add the program "${program.name}" (${details})` });
      return program;
    },

    // Which program Start and next_workout default to: its own entry, since it
    // is a setting rather than the program, and it takes it from another one.
    setCurrentProgramId(id) {
      const before = replica.currentProgramId();
      replica.setCurrentProgramId(id);
      if (before === id) return;
      const nameOf = (programId: string | null) => replica.workoutPrograms().find(p => p.id === programId)?.name;
      const program = nameOf(id ?? before) ?? 'Program';
      const other = nameOf(before);
      log({
        action: 'edited', subject: 'program', title: program, taskId: null, recordId: id ?? before,
        note: id === null ? `Stop "${program}" being the current program` : `Make "${program}" the current program${other ? ` in place of "${other}"` : ''}`,
      });
    },

    deleteProgram(id) {
      const program = replica.deleteProgram(id);
      log({ action: 'cleared', subject: 'program', title: program.name, taskId: null, recordId: program.id, note: `Delete the program "${program.name}". Its routines stay, and workouts logged from it keep their history. It cannot be restored from here.` });
      return program;
    },

    logWorkout(input) {
      const result = replica.logWorkout(input);
      const n = result.sets.length;
      log({ action: 'created', subject: 'workout', title: 'Workout', taskId: null, recordId: result.session.id, note: `Log the workout "${result.session.title}" on ${replica.logicalDayKeyOf(result.session.startedAt)} with ${n} ${n === 1 ? 'set' : 'sets'}` });
      return result;
    },

    updateWorkout(id, patch) {
      const before = replica.workoutSession(id);
      const setsBefore = patch.sets ? replica.workoutSets(id) : [];
      const result = replica.updateWorkout(id, patch);
      if (!before) return result;
      const after = result.session;
      const minutes = (w: WorkoutSession) => (w.endedAt ? Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60_000) : 0);
      const sets = patch.sets ? setChanges(replica, setsBefore, result.sets) : null;
      const changes = [
        ...(before.title !== after.title ? [`renamed to "${after.title}"`] : []),
        ...(before.startedAt !== after.startedAt ? [`moved to ${replica.logicalDayKeyOf(after.startedAt)} at ${clockOf(after.startedAt)}`] : []),
        ...(minutes(before) !== minutes(after) ? [`length from ${minutes(before)} to ${plural(minutes(after), 'minute')}`] : []),
        ...(sets ? [sets] : []),
        ...(before.notes !== after.notes ? [after.notes ? 'notes changed' : 'notes cleared'] : []),
        ...(before.effort !== after.effort ? [`effort from ${before.effort ?? 'none'} to ${after.effort ?? 'none'}`] : []),
        ...((before.bodyweightKg ?? null) !== (after.bodyweightKg ?? null) ? [`body weight from ${before.bodyweightKg ?? 'none'} to ${after.bodyweightKg ?? 'none'} (kg)`] : []),
      ];
      if (changes.length > 0) log({ action: 'edited', subject: 'workout', title: 'Workout', taskId: null, recordId: id, note: `Change the workout "${before.title}" on ${replica.logicalDayKeyOf(before.startedAt)}: ${changes.join('; ')}` });
      return result;
    },

    // One request over many workouts is one entry with one line, since the
    // person has to read it and the confirm has to repeat it.
    replaceWorkoutSets(changes, note) {
      replica.replaceWorkoutSets(changes, note);
      if (changes.length > 0) log({ action: 'edited', subject: 'workout', title: 'Workout', taskId: null, recordId: null, count: changes.length, note });
    },

    deleteWorkout(id) {
      const result = replica.deleteWorkout(id);
      log({ action: 'cleared', subject: 'workout', title: 'Workout', taskId: null, recordId: id, note: `Delete the workout "${result.session.title}" from ${replica.logicalDayKeyOf(result.session.startedAt)} and its ${result.sets.length} ${result.sets.length === 1 ? 'set' : 'sets'}. It cannot be restored from here.` });
      return result;
    },

    addCookware(name, weightG, kind) {
      const item = replica.addCookware(name, weightG, kind);
      log({ action: 'created', subject: 'cookware', title: item.name, taskId: null, recordId: item.id, note: `Add the cookware "${item.name}" at ${item.weightG} g empty${item.kind ? ` under ${item.kind}` : ''}` });
      return item;
    },

    updateCookware(id, patch) {
      const before = replica.cookware().find(c => c.id === id);
      const item = replica.updateCookware(id, patch);
      const changes = [
        ...(before && before.name !== item.name ? [`name from "${before.name}" to "${item.name}"`] : []),
        ...(before && before.weightG !== item.weightG ? [`empty weight from ${before.weightG} g to ${item.weightG} g`] : []),
        ...(before && before.kind !== item.kind ? [`type from ${before.kind ?? 'read from the name'} to ${item.kind ?? 'read from the name'}`] : []),
      ];
      log({ action: 'edited', subject: 'cookware', title: item.name, taskId: null, recordId: item.id, note: changes.length ? `Change the cookware "${before!.name}": ${changes.join('; ')}` : `Leave the cookware "${item.name}" as it is` });
      return item;
    },

    deleteCookware(id) {
      const item = replica.deleteCookware(id);
      log({ action: 'cleared', subject: 'cookware', title: item.name, taskId: null, recordId: item.id, note: `Delete the cookware "${item.name}" (${item.weightG} g empty). It cannot be restored from here.` });
      return item;
    },

    applySettings(changes) {
      const result = replica.applySettings(changes);
      const show = (v: unknown) => (v === null || v === undefined ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v));
      for (const { key, before, after } of result) {
        if (same(before, after)) continue;
        log({ action: 'edited', subject: 'automation', title: key, taskId: null, note: `Change the setting "${humanize(key)}" from ${show(before)} to ${show(after)}` });
      }
      return result;
    },

    setVacationMode(on, until) {
      const outcome = replica.setVacationMode(on, until);
      const day = until ? ` until ${replica.logicalDayKeyOf(until.toISOString())}` : '';
      const hides = `${outcome.hiddenTasks} ${outcome.hiddenTasks === 1 ? 'task' : 'tasks'}${outcome.hiddenCategories.length ? ` and the ${outcome.hiddenCategories.length === 1 ? 'category' : 'categories'} ${outcome.hiddenCategories.join(', ')}` : ''}`;
      const note = outcome.endOnly
        ? `Set vacation mode to turn itself off${day || ' never'}; it stays on, hiding ${hides}`
        : on
          ? `Turn vacation mode on${day}, hiding ${hides}`
          : `Turn vacation mode off, bringing back ${hides}${outcome.forgivenStreaks ? ` and forgiving ${outcome.forgivenStreaks} protected ${outcome.forgivenStreaks === 1 ? 'streak' : 'streaks'}` : ''}`;
      log({ action: 'edited', subject: 'setting', title: outcome.endOnly ? 'Vacation end date changed' : `Vacation mode turned ${on ? 'on' : 'off'}`, taskId: null, note });
      return outcome;
    },

    logMedication(input) {
      const entry = replica.logMedication(input);
      log({ action: 'created', subject: 'medication', title: 'Medication dose', taskId: null, recordId: entry.id, note: `Record ${entry.amount !== null ? `${entry.amount}${entry.unit ? ` ${entry.unit}` : ''} of ` : 'a dose of '}${entry.name} on ${entry.dayKey} at ${clockOf(entry.takenAt)}` });
      return entry;
    },

    // A request, not an event: the preview says the phone adds it, because
    // nothing here can, and the entry is what the phone's Activity screen shows
    // for the event once it lands.
    requestCalendarEvent(input) {
      const request = replica.requestCalendarEvent(input);
      const when = request.allDay ? `${replica.dayKeyOf(request.startAt)}, all day`
        : replica.dayKeyOf(request.startAt) === replica.dayKeyOf(request.endAt) ? `${replica.dayKeyOf(request.startAt)}, ${clockOf(request.startAt)} to ${clockOf(request.endAt)}`
          : `${replica.dayKeyOf(request.startAt)} ${clockOf(request.startAt)} to ${replica.dayKeyOf(request.endAt)} ${clockOf(request.endAt)}`;
      const ask = request.status === 'proposed'
        ? `Suggest adding "${request.title}" to the calendar, for the person to accept in their Inbox`
        : `Ask the phone to add "${request.title}" to the calendar the next time it syncs`;
      log({ action: 'created', subject: 'event', title: request.title, taskId: null, recordId: request.id, note: `${ask}: ${when}${request.location ? `, at ${request.location}` : ''}` });
      return request;
    },

    // A card for the person to accept, so the entry says "suggest" and its
    // undo is taking the card back while it is still one.
    proposeTaskAction(input) {
      const request = replica.proposeTaskAction(input);
      const what = input.kind === 'task_deadline'
        ? 'put its deadline on the calendar'
        : `ring ${input.ringKind === 'persistent' ? 'repeating alarms' : 'an alarm'} at ${replica.dayKeyOf(input.alarmAt!)} ${clockOf(input.alarmAt!)}`;
      log({ action: 'created', subject: 'event', title: request.title, taskId: null, recordId: request.id, note: `Suggest, for the person to accept in their Inbox, to ${what} for "${request.title}"` });
      return request;
    },

    // The same kind of card: a new alarm for the person to accept, so the
    // entry says "suggest" and its undo is taking the card back.
    proposeAlarm(input) {
      const request = replica.proposeAlarm(input);
      const focus = input.savedFocus ? ` that offers the focus session "${input.savedFocus.name}"` : '';
      log({ action: 'created', subject: 'event', title: request.title, taskId: null, recordId: request.id, note: `Suggest, for the person to accept in their Inbox, a new alarm at ${String(input.hour).padStart(2, '0')}:${String(input.minute).padStart(2, '0')}${focus}` });
      return request;
    },

    requestCalendarChange(targetId, change) {
      const request = replica.requestCalendarChange(targetId, change);
      const target = replica.calendarRequests().find(r => r.id === targetId);
      log({
        action: 'created', subject: 'event', title: request.title, taskId: null, recordId: request.id,
        note: 'delete' in change
          ? `Ask the phone to remove "${target?.title ?? request.title}" from the calendar the next time it syncs`
          : `Ask the phone to change "${target?.title ?? request.title}" on the calendar the next time it syncs: ${describePatch((change as { changes: object }).changes, target)}`,
      });
      return request;
    },

    cancelCalendarRequest(id) {
      const request = replica.cancelCalendarRequest(id);
      log({
        action: 'cleared', subject: 'event', title: request.title, taskId: null, recordId: request.id,
        note: `Cancel the request to add "${request.title}" to the calendar`,
      });
      return request;
    },

    // The whole list, before and after: a rule list is one stored blob, so a
    // restore writes the old blob back and "still how the agent left it" is a
    // comparison of two lists.
    setRuleList(type, rules) {
      const before = replica.ruleLists()[type];
      replica.setRuleList(type, rules);
      log({
        action: 'edited',
        subject: 'automation',
        title: `${RULE_LIST_LABEL[type]} rules`,
        note: describeRuleListChange(type, before as unknown as LooseRule[], replica.ruleLists()[type] as unknown as LooseRule[]),
        taskId: null,
        recordId: type,
        revert: { before: { rules: before }, after: { rules: replica.ruleLists()[type] } },
      });
    },

    setGeneratorEnabled(key, on) {
      replica.setGeneratorEnabled(key, on);
      const spec = replica.lib().generatedTasks.GENERATED_KIND_LIST.find(s => s.enabledKey === key);
      log({ action: 'edited', subject: 'automation', title: `${spec?.label ?? key} turned ${on ? 'on' : 'off'}`, taskId: null, note: `Turn the "${spec?.label ?? key}" automation ${on ? 'on, so it can add tasks on its own' : 'off, so it stops adding tasks'}` });
    },

    setGeneratorCategory(kind, category) {
      replica.setGeneratorCategory(kind, category);
      const spec = replica.lib().generatedTasks.GENERATED_KIND_LIST.find(x => x.kind === kind);
      log({
        action: 'edited', subject: 'automation', title: `${spec?.label ?? kind} files under ${category ?? 'no category'}`,
        taskId: null, recordId: kind,
        note: category ? `Make the "${spec?.label ?? kind}" automation file its tasks under ${category}` : `Make the "${spec?.label ?? kind}" automation file its tasks under no category, so they sit in the uncategorized block at the top of Today`,
      });
    },

    deleteCategory(name, moveTo) {
      const result = replica.deleteCategory(name, moveTo);
      log({
        action: 'cleared', subject: 'category', title: name, taskId: null,
        note: `Delete the category "${name}"${result.tasksMoved > 0 || result.stacksMoved > 0 ? `, moving ${[result.tasksMoved > 0 ? plural(result.tasksMoved, 'task') : null, result.stacksMoved > 0 ? plural(result.stacksMoved, 'stack') : null].filter(Boolean).join(' and ')} to ${moveTo ?? 'no category'}` : ''}${result.automationsRepointed.length > 0 ? `, re-pointing the automations ${result.automationsRepointed.join(', ')} to ${moveTo ?? 'no category'}` : ''}${result.calendarEventsRepointed ? `, and re-pointing Today's calendar events section to ${moveTo ?? 'no category'}` : ''}. It cannot be restored from here.`,
      });
      return result;
    },

    writeAgentNotes(notes) {
      const before = new Set(replica.agentNotes().map(n => n.text));
      replica.writeAgentNotes(notes);
      const after = new Set(notes.map(n => n.text));
      for (const text of after) if (!before.has(text)) log({ action: 'created', subject: 'note', title: text, taskId: null });
      for (const text of before) if (!after.has(text)) log({ action: 'cleared', subject: 'note', title: text, taskId: null });
    },

    addPersonHistory(personIds, title, at) {
      const task = replica.addPersonHistory(personIds, title, at);
      const who = personIds.map(pid => replica.people().find(x => x.id === pid)?.name).filter(Boolean).join(' and ');
      log({ action: 'created', subject: 'person', title: task.title, taskId: task.id, note: `Record "${task.title}" in ${who ? `${who}'s` : 'their'} history on ${replica.dayKeyOf(at.toISOString())}` });
      return task;
    },
  };
}
