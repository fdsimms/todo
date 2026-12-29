import type { Difficulty, Effort, FollowUpTaskDraft, Priority, Task, TimeOfDay } from '../types';
import { ordinal } from './ordinal';
import { PRIORITY_LABELS } from '../types';
import { effortTimeLabel } from './effort';
import { capitalize } from './capitalize';

/**
 * "Follow-up task" — every Nth completion of a task adds a separate one-off task.
 *
 * See the field notes on `Task.followUpTaskEveryN`. This module owns the rule
 * (when does it fire, what does the added task get called) and its wording, so
 * the editor's caption, the row's value and the store all say the same thing
 * about the same numbers.
 *
 * Pure and parameterised like the other utils here — the store passes the task
 * in rather than this reaching for it.
 */

/**
 * Floor of 2. "Every 1st completion" is every completion, which is a chain
 * with one step, not this — and offering it invites the reading that 1 means
 * "off" when null already does.
 */
export const MIN_FOLLOW_UP_TASK_EVERY_N = 2;
/** Same ceiling `CountStepper` gets everywhere else a small integer is picked. */
export const MAX_FOLLOW_UP_TASK_EVERY_N = 99;

/**
 * Whether this task can carry a follow-up rule at all.
 *
 * Exactly `canHoldSupply`'s rule, for exactly its reason: the tally rides onto
 * the successor a completion spawns (see completeTask), so a task that spawns
 * none has nowhere to carry it. With a floor of 2, a one-off never reaches the
 * second completion the rule needs, and a subtask has no run of its own — so
 * the rule would sit on the row reading as set and could never fire.
 *
 * The editor gates its own row and clears the fields on save; this is the door
 * everything else passes through, and the one place a draft assembled
 * elsewhere (a template, an import, a restored backup) is also checked.
 */
export function canHoldFollowUpTask(
  task: Pick<Task, 'recurrenceType' | 'parentId'>
): boolean {
  return task.recurrenceType !== 'none' && !task.parentId;
}

export interface FollowUpTaskRule {
  everyN: number;
  title: string;
  /** What else the added task looks like, or null for "just the title". */
  draft: FollowUpTaskDraft | null;
}

/**
 * Whether a follow-up rule added this task and it doesn't repeat on its own. It
 * has no next date, but its rule adds another later, so it can still be skipped:
 * the row is removed with nothing recorded.
 */
export function isSkippableFollowUp(
  task: Pick<Task, 'followUpTaskSourceTitle' | 'recurrenceType' | 'completed'>,
): boolean {
  return !!task.followUpTaskSourceTitle && task.recurrenceType === 'none' && !task.completed;
}

/**
 * The rule this task actually has, or null.
 *
 * Both halves are required: a count with no title would add a task with no
 * name, which is a row nobody can act on. Asking here rather than testing the
 * two fields at each call site is what keeps the editor, the store and the
 * caption agreeing on when the rule is live.
 */
export function followUpTaskRule(
  task: Pick<Task, 'followUpTaskEveryN' | 'followUpTaskTitle'> & Partial<Pick<Task, 'followUpTaskDraft'>>
): FollowUpTaskRule | null {
  const everyN = task.followUpTaskEveryN;
  const title = task.followUpTaskTitle?.trim();
  if (everyN === null || everyN < MIN_FOLLOW_UP_TASK_EVERY_N) return null;
  if (!title) return null;
  return { everyN, title, draft: task.followUpTaskDraft ?? null };
}

/**
 * The rule that fires when the repeat runs out, or null.
 *
 * The same added task as `followUpTaskRule`, on a different trigger, so it
 * shares the title and draft and is a separate function rather than a second
 * kind of rule: every reader of the every-Nth rule (the tally, the row's chip,
 * the one-at-a-time check) is about counting, and none of them has anything to
 * say here.
 *
 * Needs an end to exist. A repeat that never ends never fires this, so a rule
 * left set after the end was removed would read as live and could not be; the
 * editor clears it on save for the same reason, and this is the door the store
 * goes through.
 */
export interface FollowUpTaskEndRule {
  title: string;
  draft: FollowUpTaskDraft | null;
}

export function repeatHasEnd(task: Pick<Task, 'recurrenceEndDate' | 'recurrenceCount'>): boolean {
  return !!task.recurrenceEndDate || task.recurrenceCount !== null;
}

export function followUpTaskEndRule(
  task: Pick<Task, 'followUpTaskAtEnd' | 'followUpTaskTitle' | 'recurrenceType' | 'recurrenceEndDate' | 'recurrenceCount'>
    & Partial<Pick<Task, 'followUpTaskDraft'>>
): FollowUpTaskEndRule | null {
  const title = task.followUpTaskTitle?.trim();
  if (!task.followUpTaskAtEnd || !title) return null;
  if (task.recurrenceType === 'none' || !repeatHasEnd(task)) return null;
  return { title, draft: task.followUpTaskDraft ?? null };
}

/**
 * The tally after this completion, and whether it fires.
 *
 * Resets to 0 on the completion that fires rather than counting up forever and
 * testing a modulo: the stored number then reads as "completions since the
 * last follow-up task", which is what the caption promises and what survives the
 * user changing N. A modulo against a lifetime count would silently move the
 * next one when N changed.
 *
 * A tally already at or past N fires too (`>=`, not `===`) — lowering N on a
 * task that has been running should take effect on the next completion rather
 * than waiting for the count to wrap all the way round again.
 */
export function advanceFollowUpTaskTally(tally: number, everyN: number): { tally: number; spawns: boolean } {
  const next = Math.max(0, tally) + 1;
  return next >= everyN ? { tally: 0, spawns: true } : { tally: next, spawns: false };
}

/**
 * Why a spawn that was earned isn't happening, or null for "go ahead".
 *
 * Two reasons, one rule. Both are the rule standing down for a reason that
 * will pass, never the rule being off:
 *
 * - `vacation` — the added task is one vacation hides (`draft.vacationPause`)
 *   and vacation mode is on. Follows `checkScheduledTemplates` and
 *   `checkMealPlanNudge`, which gate the same way and for the same reason: a
 *   route that writes a task with nobody watching, during a deliberate "hide
 *   work from me". Deliberately *not* unconditional on vacation mode, because
 *   what the added task is varies per rule — the same call
 *   `docs/arch/generated-tasks.md` makes for `weather` and `screenTime`, which
 *   don't gate at all ("vacation is exactly when somebody might want it"). The
 *   flag is how each rule answers for itself.
 * - `pending` — the rule is one-at-a-time (`Task.followUpTaskOneAtATime`) and a
 *   row it added is still outstanding. Off by default; see the field note.
 *
 * **Neither consumes the tally**, which is the half worth not re-deriving:
 * `advanceFollowUpTaskTally` resets to 0 on the completion that fires, so a
 * suppressed spawn that still took the reset would silently eat the cycle and
 * put the next one a full N completions away. The caller instead leaves the
 * tally exactly as it was, which — because the advance tests `>=` rather than
 * `===` — means the first completion after the reason passes spawns for real.
 * Same shape as those two nudges declining to record their period key.
 */
export type FollowUpTaskSuppression = 'vacation' | 'pending';

export function followUpTaskSuppressedBy(
  rule: FollowUpTaskRule,
  oneAtATime: boolean,
  onVacation: boolean,
  hasPendingFollowUp: boolean,
): FollowUpTaskSuppression | null {
  if (onVacation && rule.draft?.vacationPause) return 'vacation';
  if (oneAtATime && hasPendingFollowUp) return 'pending';
  return null;
}

/**
 * How many completions are left before the next one, for the editor's caption.
 * Clamped at 1 — a tally that has somehow outrun N still means "the next one".
 */
export function completionsUntilFollowUpTask(tally: number, everyN: number): number {
  return Math.max(1, everyN - Math.max(0, tally));
}

/** The editor row's value, and the only place the count is shown on its own. */
export function followUpTaskSummary(everyN: number | null, atEnd = false): string | undefined {
  if (atEnd) return 'When it ends';
  if (everyN === null || everyN < MIN_FOLLOW_UP_TASK_EVERY_N) return undefined;
  return `Every ${ordinal(everyN)}`;
}

/**
 * The caption under the stepper — the one thing the controls don't already say.
 *
 * Where the added task lands, and nothing else. It used to read the whole rule
 * back ("Adds “X” every 4th completion, due with the next one"), which
 * quoted the title out of the field directly above it and repeated the count
 * out of the stepper beside it, and took two lines at 390pt to do it. The
 * editor now spells the frequency out around the stepper itself ("Every [4th]
 * completion"), so all that's left for a caption is the half nobody can infer:
 * it's due with the *next* occurrence, not stacked onto the completion that
 * triggered it.
 *
 * There is deliberately no branch for a task that doesn't repeat. It used to
 * say the added task would land "on the day it's added" there, which was a
 * promise the mechanism cannot keep: the tally rides onto the successor a
 * completion spawns, so a one-off never reaches the second completion the
 * floor of 2 requires. The rule is now offered only on a repeating task (see
 * the Follow-up task row in TaskEditor, gated exactly as Supply is), so the
 * case this described can no longer be saved.
 */
export function describeFollowUpTaskRule(everyN: number | null, title: string | null, atEnd = false): string {
  if (atEnd) return title?.trim() ? 'Added when the last repeat is done' : 'Name the task to add';
  if (everyN === null || everyN < MIN_FOLLOW_UP_TASK_EVERY_N) return 'No follow-up task';
  if (!title?.trim()) return 'Name the task to add';
  return 'Due the next time this task repeats';
}

/**
 * The draft a newly-opened sheet starts from — every field at "say nothing".
 *
 * Null category and project are the load-bearing pair: they mean "the same as
 * the task that spawns this", so saving a draft that only sets, say, a note
 * still files the added task exactly where it was filed before.
 */
export function emptyFollowUpTaskDraft(): FollowUpTaskDraft {
  return {
    notes: '',
    category: null,
    projectId: null,
    tags: [],
    priority: 0,
    effort: 0,
    difficulty: null,
    estimatedMinutes: null,
    timeSegments: [],
    vacationPause: false,
    subtasks: [],
  };
}

/**
 * Read a stored draft back off its JSON column, field by field.
 *
 * Defaults every field the same way `parseChainItems` does rather than
 * trusting the blob, so a draft written by an older build — or by a restored
 * backup — comes back complete instead of half-undefined. A blob that isn't
 * an object at all is no draft, which reads as "just the title" and is the
 * behaviour every rule had before drafts existed.
 */
export function parseFollowUpTaskDraft(raw: string | null | undefined): FollowUpTaskDraft | null {
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch (_) { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const d = parsed as Partial<FollowUpTaskDraft>;
  const base = emptyFollowUpTaskDraft();
  return {
    notes: typeof d.notes === 'string' ? d.notes : base.notes,
    category: typeof d.category === 'string' ? d.category : null,
    projectId: typeof d.projectId === 'string' ? d.projectId : null,
    tags: Array.isArray(d.tags) ? d.tags.filter((t): t is string => typeof t === 'string') : [],
    priority: isPriority(d.priority) ? d.priority : base.priority,
    effort: isEffort(d.effort) ? d.effort : base.effort,
    difficulty: d.difficulty === 'trivial' || d.difficulty === 'easy' || d.difficulty === 'normal' || d.difficulty === 'hard' ? d.difficulty : null,
    estimatedMinutes: typeof d.estimatedMinutes === 'number' ? d.estimatedMinutes : null,
    timeSegments: Array.isArray(d.timeSegments)
      ? d.timeSegments.filter((t): t is TimeOfDay => TIME_SEGMENTS.includes(t as TimeOfDay))
      : [],
    vacationPause: d.vacationPause === true,
    subtasks: Array.isArray(d.subtasks)
      ? d.subtasks
          .filter((sub): sub is { id: string; title: string } =>
            !!sub && typeof sub === 'object'
            && typeof (sub as { id?: unknown }).id === 'string'
            && typeof (sub as { title?: unknown }).title === 'string')
          .map(sub => ({ id: sub.id, title: sub.title }))
      : [],
  };
}

const DIFFICULTY_LABELS: Record<Difficulty, string> = { trivial: 'Trivial', easy: 'Easy', normal: 'Normal', hard: 'Hard' };

const TIME_SEGMENTS: TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night'];

function isPriority(v: unknown): v is Priority {
  return v === 0 || v === 1 || v === 2 || v === 3 || v === 4;
}

function isEffort(v: unknown): v is Effort {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6;
}

/**
 * Whether a draft says anything at all beyond the title.
 *
 * What decides whether one is *stored*: an untouched draft is written back as
 * null so the row keeps reading as "just the title", rather than as a rule
 * carrying a blob of defaults that would then have to be told apart from a
 * real answer.
 */
export function followUpTaskDraftIsEmpty(draft: FollowUpTaskDraft | null): boolean {
  if (!draft) return true;
  return draft.notes.trim() === ''
    && draft.category === null
    && draft.projectId === null
    && draft.tags.length === 0
    && draft.priority === 0
    && draft.effort === 0
    && (draft.difficulty ?? null) === null
    && draft.estimatedMinutes === null
    && draft.timeSegments.length === 0
    && !draft.vacationPause
    && draft.subtasks.length === 0;
}

/** How many things past the title a draft names, for the count fallback below. */
const DRAFT_NAME_LIMIT = 2;

/**
 * The Details row's value — what the added task will look like, in one line.
 *
 * Names up to two of them and then falls back to a count, the same call
 * `describeSubstitutes` makes and for the same reason: the row renders
 * `numberOfLines={1}`, so a third name truncates mid-word at 390pt.
 *
 * Category and project arrive already resolved to their display names — this
 * module is pure and holds no store, and the emoji on a category label lives
 * on the category row rather than on the id the draft stores.
 */
export function describeFollowUpTaskDraft(
  draft: FollowUpTaskDraft | null,
  categoryName: string | null,
  projectName: string | null,
): string | undefined {
  if (!draft || followUpTaskDraftIsEmpty(draft)) return undefined;
  const parts: string[] = [];
  if (draft.category && categoryName) parts.push(categoryName);
  if (draft.projectId && projectName) parts.push(projectName);
  if (draft.priority > 0) parts.push(PRIORITY_LABELS[draft.priority]);
  if (draft.estimatedMinutes !== null) parts.push(`${draft.estimatedMinutes} min`);
  else if (draft.effort > 0) parts.push(effortTimeLabel(draft.effort, ''));
  if (draft.difficulty) parts.push(DIFFICULTY_LABELS[draft.difficulty]);
  if (draft.tags.length > 0) parts.push(draft.tags.length === 1 ? '1 tag' : `${draft.tags.length} tags`);
  if (draft.subtasks.length > 0) {
    parts.push(draft.subtasks.length === 1 ? '1 subtask' : `${draft.subtasks.length} subtasks`);
  }
  if (draft.timeSegments.length > 0) parts.push(capitalize(draft.timeSegments[0]));
  if (draft.vacationPause) parts.push('Vacation pause');
  if (draft.notes.trim()) parts.push('Notes');
  if (parts.length === 0) return undefined;
  if (parts.length <= DRAFT_NAME_LIMIT) return parts.join('\n');
  return `${parts.length} details`;
}


/**
 * The row holding the follow-up rule that wrote `task`, now.
 *
 * `followUpTaskSourceId` names the successor that was live when the follow-up
 * landed, and goes stale once that row is completed in turn. Each completion's
 * successor points back at it through `previousOccurrenceId`, so the walk
 * steps forward along those until it reaches a row still open. A follow-up
 * task points back the same way, which is why rows carrying
 * `followUpTaskSourceTitle` are passed over. Null when the chain ends (the
 * rule's task stopped repeating, or a purge took a link).
 */
export function liveFollowUpSource(
  task: Pick<Task, 'followUpTaskSourceId'>,
  tasks: readonly Task[],
): Task | null {
  if (!task.followUpTaskSourceId) return null;
  let row = tasks.find(t => t.id === task.followUpTaskSourceId);
  for (let steps = 0; row && row.completed && steps < 1000; steps++) {
    const prev: Task = row;
    row = tasks.find(t => t.previousOccurrenceId === prev.id && !t.followUpTaskSourceTitle);
  }
  return row && !row.completed && followUpTaskRule(row) ? row : null;
}

/**
 * Whether an edit to this task has later tasks to reach: a follow-up task whose
 * rule is still live, so the next one it adds could start from the edit. The
 * counterpart of `hasLaterRows` for a row that repeats nothing itself.
 */
export function hasFollowUpSource(
  task: Pick<Task, 'followUpTaskSourceId'>,
  tasks: readonly Task[],
): boolean {
  return liveFollowUpSource(task, tasks) !== null;
}

/**
 * The fields of a follow-up task that its rule's draft also holds. An edit to
 * one of these is a question about the tasks added later; an edit to anything
 * else (title, link, date) is about this row alone, and asking would offer a
 * reach the draft has no place for.
 */
export const FOLLOW_UP_DRAFT_FIELDS = [
  'notes', 'category', 'projectId', 'tags', 'priority', 'effort',
  'difficulty', 'estimatedMinutes', 'timeSegments', 'vacationPause',
] as const satisfies readonly (keyof Task)[];

type DraftFieldValues = Partial<Pick<Task, typeof FOLLOW_UP_DRAFT_FIELDS[number]>>;

/** Whether `after` differs from `before` in a field the rule's draft holds. */
export function followUpDraftFieldsChanged(before: DraftFieldValues, after: DraftFieldValues): boolean {
  return FOLLOW_UP_DRAFT_FIELDS.some(key => key in after && !sameDraftValue(before[key], after[key]));
}

/** Null and undefined are one answer for the optional fields (difficulty). */
function sameDraftValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * The rule's draft after the person said "this and future tasks" about an edit
 * to one follow-up task, or null when nothing in the edit belongs to a draft.
 *
 * Only the fields the edit changed are written, so the rest of the draft stands.
 * Category and project hold null for "wherever the task that adds it lives"
 * (see FollowUpTaskDraft), so a destination that is the parent's own is stored
 * as that null and keeps following the parent. A task moved to no category and
 * no project writes nothing for them: a draft has no "none" to say it, and the
 * drag's offer to a generator makes the same call.
 */
export function followUpDraftAfterEdit(
  before: DraftFieldValues,
  after: DraftFieldValues,
  source: Task,
): FollowUpTaskDraft | null {
  const next: FollowUpTaskDraft = { ...(source.followUpTaskDraft ?? emptyFollowUpTaskDraft()) };
  let changed = false;
  const take = <K extends keyof FollowUpTaskDraft>(key: K, value: FollowUpTaskDraft[K]) => {
    if (sameDraftValue(next[key], value)) return;
    next[key] = value;
    changed = true;
  };
  const edited = (key: typeof FOLLOW_UP_DRAFT_FIELDS[number]) =>
    key in after && !sameDraftValue(before[key], after[key]);

  if (edited('notes')) take('notes', after.notes ?? '');
  if (edited('category') && after.category) {
    take('category', after.category === source.category ? null : after.category);
  }
  if (edited('projectId') && after.projectId) {
    take('projectId', after.projectId === source.projectId ? null : after.projectId);
  }
  if (edited('tags')) take('tags', after.tags ?? []);
  if (edited('priority')) take('priority', after.priority ?? 0);
  if (edited('effort')) take('effort', after.effort ?? 0);
  if (edited('difficulty')) take('difficulty', after.difficulty ?? null);
  if (edited('estimatedMinutes')) take('estimatedMinutes', after.estimatedMinutes ?? null);
  if (edited('timeSegments')) take('timeSegments', after.timeSegments ?? []);
  if (edited('vacationPause')) take('vacationPause', after.vacationPause ?? false);
  return changed ? next : null;
}
