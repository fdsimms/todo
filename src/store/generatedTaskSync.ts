import type { CoinEntry, Task, TaskDraft } from '../types';
import {
  generatedTaskCountOf,
  generatorPausedForVacation,
  hasAnyGeneratedTask,
  latestCompletedTaskIdFor,
  liveGeneratedTask,
  liveUseUpTaskCount,
  nextGeneratedTaskId,
  type GeneratedKind,
} from '../utils/generatedTasks';
import { dbTaskWasDeleted } from '../db/database';
import { derivedId, spawnSeed } from '../utils/syncIds';
import { useRewardStore } from './useRewardStore';
import { useSettingsStore } from './useSettingsStore';
import { useTaskStore } from './useTaskStore';
import { useUnattendedStore } from './useUnattendedStore';

/**
 * The write half of the generated-task mechanism — the reconcile every
 * generator used to keep its own copy of.
 *
 * `src/utils/generatedTasks.ts` holds the pure half (the kinds, the registry,
 * the opt-out precedence, the "is there one already" lookups) and stays
 * testable without a store. This module is what actually creates, updates and
 * deletes rows, so it lives in `src/store/` next to the three stores that call
 * it — `useMealPlanStore`, `useGroceryStore` and `useLeftoverStore`, each of
 * which had a `reconcile*Task` / `drop*Task` pair that differed only in which
 * field it read and which settings it looked up.
 *
 * The shape all three had, and the one written here once:
 *
 * 1. Not wanted → delete the live task if there is one, quietly, and stop.
 * 2. Wanted, one exists → rewrite the source-owned fields, but only if they
 *    have actually drifted.
 * 3. Wanted, none exists → create it.
 *
 * The caller supplies the parts that are genuinely its own: whether the source
 * wants a task at all, which fields the source owns, and the draft to create.
 * Nothing about a meal, a grocery item or a leftover is known here.
 */

/**
 * Deleting a generated task the app no longer wants, without arming
 * shake-to-undo and without writing the source's opt-out.
 *
 * `deleteTask` records an undoable action, which is right when a person deletes
 * a task and wrong here: this delete is a consequence of a meal being moved or
 * a leftover being eaten, and there is no undo in the kitchen for it to belong
 * to. A delete the user didn't just perform, sitting under their next shake, is
 * the same failure the completed-task purge avoids by not going through
 * `bulkDeleteTasks`.
 *
 * And `deleteTask` stamps the opt-out as though the person had swiped the task
 * away. Only a person's delete may answer "never": a reason that reverses by
 * itself (an item frozen, then thawed) must not leave one behind. Every caller
 * here is the app, so it always skips it; that used to be an option most
 * callers didn't pass.
 */
export function deleteGeneratedTaskQuietly(taskId: string): void {
  const store = useTaskStore.getState();
  // Read before the delete, because after it there is nothing left to name.
  // This is the single choke point for both delete paths — the `!wanted` branch
  // of reconcileGeneratedTask and dropGeneratedTask — so recording here covers
  // every generated row the app takes back.
  const going = store.tasks.find(t => t.id === taskId);
  // ignoreUnlockLock: the app is tidying up a generated task whose reason has gone,
  // which must not wait on a lock (see deleteTask).
  store.deleteTask(taskId, { skipGeneratedOptOut: true, ignoreUnlockLock: true });
  store.setLastAction(null);
  if (going) useUnattendedStore.getState().recordGenerated('cleared', going);
}

/**
 * Mark a generated task as done-for-the-person: the thing it asks for has
 * happened, so the row reads ready, and the tick (with its coins) is theirs
 * unless the app is allowed to take it for them. This is what a sweep does in
 * place of deleting the row when the reason the task existed was satisfied
 * rather than withdrawn. A no-op on a row that is already marked.
 *
 * **It also asks the row to complete itself, when the person did the thing.**
 * `requestAutoComplete` refuses unless they are in the app and this is not a
 * launch or background catch-up, so a task satisfied while nobody was looking
 * (Siri, another device, Health overnight) stays ready for them to tick. A row
 * already marked is never asked again: the mark means a pass saw it earlier.
 *
 * `skipPostponeCount` for `reconcileGeneratedTask`'s reason: this is the app
 * writing, not the person moving the task.
 */
export function markGeneratedReady(task: Pick<Task, 'id' | 'generatedReadyAt' | 'completed'>): void {
  if (task.completed || task.generatedReadyAt) return;
  const store = useTaskStore.getState();
  store.updateTask(
    task.id,
    { generatedReadyAt: new Date().toISOString() },
    { skipPostponeCount: true },
  );
  store.requestAutoComplete([task.id]);
}

/**
 * Bring a kind's ready marks into line with a sweep's verdict: the `ready` rows
 * (their reason satisfied) are marked, and any other live row of the kind that
 * still carries a mark loses it, because what made it ready no longer holds (a
 * log entry deleted, an item bought and then used up again).
 */
export function settleReadyMarks(live: readonly Task[], ready: readonly Task[], retracts = true): void {
  ready.forEach(markGeneratedReady);
  // See ReconcileGeneratedOptions.retracts: only a write on this device may
  // take a mark off.
  if (!retracts) return;
  const { updateTask } = useTaskStore.getState();
  live
    .filter(task => task.generatedReadyAt && !ready.includes(task))
    .forEach(task => updateTask(task.id, { generatedReadyAt: null }, { skipPostponeCount: true }));
}

export interface ReconcileGeneratedOptions {
  kind: GeneratedKind;
  /** The row this task is projected from; null for a generator with no source. */
  sourceId: string | null;
  /** The caller's answer to "should this source have a task", already decided. */
  wanted: boolean;
  /**
   * The fields the source owns, for an existing task that has drifted — or
   * null when nothing has changed, which is how a caller says "leave it alone".
   *
   * Passing null rather than writing unconditionally is worth the awkwardness:
   * a reconcile runs on every mutation of its source, several of which (a
   * recipe scale change, a re-sort within a slot, a rename the task doesn't
   * chase) change nothing the task shows. A no-op write would still hit SQLite,
   * still replace the object in the store, and still re-render every list
   * holding it.
   */
  drift: (existing: Task) => Partial<Task> | null;
  /** The full draft for a task that doesn't exist yet, back-pointer included. */
  draft: () => Partial<TaskDraft>;
  /**
   * Whether a *finished* task for this source blocks a new one.
   *
   * `true` for cook tasks and false for the rest, and the difference is the
   * generator's meaning rather than an inconsistency to iron out — see
   * `hasAnyGeneratedTask`. A meal is one event; a grocery item and a leftover
   * are rows that come round again.
   */
  blocksOnFinished?: boolean;
  /**
   * A deleted row with the id this create would use blocks it, as a finished
   * one does under `blocksOnFinished`. For the day-keyed kinds whose
   * swipe-away "no" is only a day mark on the device it was swiped on
   * (`calendarReview`, `moodLog` and the rest; see `writeGeneratedOptOut`):
   * the other device's mark is its own, so its first pass of the day wrote
   * the row again under the same derived id, newer than the deletion, and the
   * swiped task came back on both. The deletion record (`dbTaskWasDeleted`)
   * is the evidence both devices share.
   *
   * Only for a kind whose source id never wants the same row twice: a kind
   * whose app-side delete reverses by itself (an item frozen, then thawed)
   * must not set it, or that quiet delete would become a permanent "no".
   */
  blocksOnDeleted?: boolean;
  /**
   * The shared ceiling grocery and leftover use-up tasks draw from (#1675) —
   * omitted by `mealCook` and `mealPlanNudge`, which have no flooding problem
   * of their own (see `isUseUpKind`). `null`/omitted is unlimited.
   *
   * A source declined a slot here isn't suppressed the way `wanted: false`
   * is — it still qualifies, and the next reconcile that finds room (the
   * source's own next mutation, or the use-up sweep) creates it. The sweep is
   * `useGroceryStore.reconcileAllUseUpTasks`, run by the catch-up passes and on
   * foreground, and it covers grocery items as well as leftovers: before it,
   * a grocery item's only reconcile was an edit to its own row, so one turned
   * away here could wait for ever (#2924).
   * This deliberately never evicts an existing task to free a slot for a more
   * urgent one: once a task is showing, it stays showing, so the cap only
   * ever decides who claims a slot that's genuinely open. A caller that wants
   * its most urgent sources to win a scarce slot has to reconcile them in
   * urgency order itself (see `useUpSweepOrder`, which queues both kinds
   * soonest use-by day first, and `finishShopping`, which does the same for
   * the items one trip re-dates).
   */
  useUpCap?: number | null;
  /**
   * What the task asks for has been done (the water was drunk, the goal
   * reached), as against the source going away or being switched off.
   *
   * With `wanted: false` the live row is marked ready instead of deleted. With
   * `wanted: true` (a task that stays until it is ticked) it is marked ready
   * while this holds and has the mark taken off when it stops holding, so a
   * deleted food entry doesn't leave a row saying the goal is met.
   */
  satisfied?: boolean;
  /**
   * Whether this reconcile may take something back: delete a live row as no
   * longer wanted, or clear its ready mark. Default `true`.
   *
   * `false` for a pass over the food log that no write on this device set
   * off (a launch, a foreground, the day tick). The food log, and the targets
   * and limits it is read against, never travel over iCloud, so another
   * device's view of today can be empty or partial while the task rows sync
   * everywhere: a "no longer wanted" or "no longer met" read there is missing
   * data, not news, and acting on it deleted or un-readied the phone's rows
   * (`src/utils/waterQuotaProgress.ts` has the same rule for the water task).
   * Creating, retitling and marking ready on what this device does see stay
   * allowed; a write on this device is what may retract.
   */
  retracts?: boolean;
}

/**
 * Bring this source's generated task into line with the source.
 *
 * **A delete here writes no opt-out.** Deleting through
 * `useTaskStore.deleteTask` normally stamps `false` on whatever the task was
 * generated from, which is right for a delete the *user* performs and wrong for
 * one the app performs. Step 1 below used to rely on the source having already
 * said no (the setting is off, the date was cleared, the leftover was eaten),
 * so that writing "no" onto it was a no-op. That held until a reason that
 * reverses by itself came along: freezing an item made it unwanted until it
 * thawed, and the stamp turned that into a permanent "never", so the use-up
 * task never came back. A reconcile answers "does the source want a task right
 * now", and only a person's delete may answer "never", which is why
 * `deleteGeneratedTaskQuietly` never writes one.
 */
export function reconcileGeneratedTask(options: ReconcileGeneratedOptions): void {
  const { kind, sourceId, wanted, drift, draft, blocksOnFinished = false, blocksOnDeleted = false, useUpCap = null, satisfied = false, retracts = true } = options;
  const { tasks, addTask, updateTask } = useTaskStore.getState();
  const existing = liveGeneratedTask(tasks, kind, sourceId);

  if (!wanted) {
    // Only the live one goes. A completed generated task is a record of a thing
    // that was done, and the source changing its mind is not a claim it wasn't.
    if (existing) {
      if (satisfied) markGeneratedReady(existing);
      else if (retracts) deleteGeneratedTaskQuietly(existing.id);
    }
    return;
  }

  if (existing) {
    // Not satisfied (any more): a food entry deleted, a total back under the
    // goal. What made the row ready no longer holds, so it stops saying so.
    const unready = retracts && !satisfied && existing.generatedReadyAt ? { generatedReadyAt: null } : null;
    const drifted = drift(existing);
    const updates = drifted || unready ? { ...drifted, ...unready } : null;
    // skipPostponeCount: this row's date is the source's date, not a schedule
    // the user picked for the task — dragging Tuesday's dinner to Friday moves
    // this row with it, and a fresher bag moving a use-by date out is not the
    // user ducking anything. See utils/postpone.ts.
    if (updates) updateTask(existing.id, updates, { skipPostponeCount: true });
    if (satisfied) markGeneratedReady(existing);
    return;
  }

  // Nothing new while vacation mode is on, for the kinds that answer yes to it
  // (see GeneratedKindSpec.pausedOnVacation). Deliberately here rather than at
  // the top: the two branches above still run, so an existing row still drifts
  // with its source and still goes when the source stops wanting it. Only
  // *creating* stops, which is what "don't invent work while I'm away" means —
  // gating the whole function would instead freeze rows the source has already
  // finished with, and gating `wanted` would delete a row on the way into
  // vacation and write it again on the way out.
  //
  // The pass-level guards in useTaskStore are not made redundant by this: they
  // also stop a pass recording the period key for a day it declined, which is
  // what lets the trigger fire for real once vacation ends.
  if (generatorPausedForVacation(kind, useSettingsStore.getState().vacationMode)) return;
  if (blocksOnFinished && hasAnyGeneratedTask(tasks, kind, sourceId)) return;
  if (useUpCap !== null && liveUseUpTaskCount(tasks) >= useUpCap) return;
  // Derived rather than random for a sourced generator (#1751): two devices
  // that each reconcile the same source before ever syncing must land on the
  // same id, or the ordinary merge keeps both as separate rows instead of
  // collapsing them into one. An unsourced generator (none exist yet) has
  // nothing to derive from, so it falls back to addTask's own random id.
  //
  // A generator whose deleted row stays deleted takes the plain count, so a
  // tombstone on it reads as the person's deletion; the rest step past ids
  // already spent here, so a purge on one device can't move it off the other
  // device's index (nextGeneratedTaskId).
  const id = sourceId === null
    ? undefined
    : blocksOnDeleted
      ? derivedId(spawnSeed.generated(kind, sourceId, generatedTaskCountOf(tasks, kind, sourceId)))
      : nextGeneratedTaskId(tasks, kind, sourceId, dbTaskWasDeleted);
  if (blocksOnDeleted && id !== undefined && dbTaskWasDeleted(id)) return;
  // skipCategoryDefault: this draft's category is the source's own dedicated
  // setting, already resolved and possibly deliberately null — not an
  // unanswered field that should fall back to the unrelated
  // newTaskDefaults.category the way a fresh editor draft's null would (#1724).
  //
  // skipTitleRules, for the same reason one step further: "Use up spinach" is
  // a title the app wrote, so a rule matching a word in it would be filing a
  // task against a phrase nobody typed — and each generator already has its
  // own "File them under" setting saying where its tasks go.
  const created = addTask(draft(), id, { skipCategoryDefault: true, skipTitleRules: true });
  // Where a generator's create is recorded, and deliberately here rather than
  // in each of the twenty passes: it is the path nearly all of them take to a
  // new row, and the three branches above have already ruled out every
  // reconcile that changes nothing. A ledger entry means a task genuinely
  // appeared, which is what makes the table history rather than a trace log.
  // The two that write through addTask directly (the meal slot pass and the
  // weekly meal-plan nudge, both in useTaskStore.ts) record their own; this
  // note used to say there were none, and those two went unrecorded.
  useUnattendedStore.getState().recordGenerated('created', created);
}

/**
 * Drop this source's live generated task, without deciding anything.
 *
 * Separate from `reconcileGeneratedTask` because the callers are answering a
 * different question: the source is *gone* (a meal removed, a grocery item
 * deleted, a leftover eaten), so there is nothing to reconcile against and a
 * live "Use up spinach" pointing at a row the user has just forgotten is a
 * chore about nothing.
 *
 * **It writes no opt-out, which is what "without deciding anything" means.**
 * For the original callers that was true by accident rather than by
 * construction — they run after the source row is gone, so the write landed on
 * a row that no longer existed and did nothing. `projectReview` is the first
 * caller whose source outlives its task (a project stops being quiet, the task
 * goes, the project stays), and there the accident stops holding: the write
 * would stamp the project as declined for the day on the strength of the app's
 * own tidying up, and suppress tomorrow's offer. Only a delete the *user*
 * performs is an instruction to the source.
 */
export function dropGeneratedTask(
  kind: GeneratedKind,
  sourceId: string | null,
  opts: { satisfied?: boolean } = {}
): void {
  const existing = liveGeneratedTask(useTaskStore.getState().tasks, kind, sourceId);
  if (!existing) return;
  // Satisfied rather than withdrawn: the person did the thing, so the row is
  // theirs to tick. See markGeneratedReady.
  if (opts.satisfied) markGeneratedReady(existing);
  else deleteGeneratedTaskQuietly(existing.id);
}

/**
 * Food that went in the bin used nothing up, so the coins its "Use up" task
 * paid at the tick come back. The tick pays first (`completeTask` can't know
 * the answer yet), so this runs wherever food is recorded as thrown out: the
 * use-up prompt, the Kitchen screen, the disposal banner. Same `takeBackTask`
 * an unticked completion uses, which removes only that task's entry and is a
 * no-op when no such completion exists. Returns what it removed so an undo can
 * put it back.
 */
export function forfeitUseUpCoins(kind: GeneratedKind, sourceId: string): CoinEntry[] {
  const taskId = latestCompletedTaskIdFor(useTaskStore.getState().tasks, kind, sourceId);
  return taskId ? useRewardStore.getState().takeBackTask(taskId) : [];
}

/** The undo of `forfeitUseUpCoins`: writes back what it returned. */
export function restoreUseUpCoins(entries: readonly CoinEntry[]): void {
  if (entries.length > 0) useRewardStore.getState().restoreEntries(entries);
}
