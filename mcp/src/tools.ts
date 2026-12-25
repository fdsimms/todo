/**
 * The read-only tool surface.
 *
 * Every handler takes a `Replica` and returns plain data. Nothing here knows
 * that MCP exists — `server.ts` is where these become tools with an SDK and a
 * socket around them, and it is the only file in the package that cannot run in
 * the repo's jest. That split is the same one `syncEngine.ts` makes against
 * CloudKit, for the same reason: the part that is expensive to get right should
 * not live behind a build.
 *
 * **The lenses are the app's, not the schema's.** `list_tasks` offers Today,
 * Later, Unscheduled and Inbox because those are what the app shows and what
 * the user will ask about, and they are computed by `isTaskVisible` and
 * `isUnscheduledTask` rather than reimplemented from `due_date`. A server that
 * answered "what's on today" with `WHERE due_date = date('now')` would disagree
 * with the phone in every case the visibility model exists to handle: a
 * deferred task, a time-of-day segment that has not opened, a task held by a
 * blocker, a `dayResetTime` that is not midnight.
 */
import { categoryColorOf } from '../../src/utils/sectionColor';
import { format } from 'date-fns/format';
import type { FoodLogEntry, GroceryItem, GroceryListEntry, MedicationLog, MoodLog, Project, SectionColor, Task, TaskTemplate } from '../../src/types';
import type { AnswerEdit, MedicationSettingsView, Replica } from './replica';
import { describeTemplateChanges, resolveRef, templateToPlan, templateVersion, templateWarnings, type TemplatePatch, type TemplatePlan } from './templatePlan';
import { linkAppLabel } from '../../src/constants/linkApps';
import { experimentStatus } from '../../src/utils/experiments';
import { isRotationTask } from '../../src/utils/rotation';
import { followUpTaskDraftIsEmpty, liveFollowUpSource } from '../../src/utils/followUpTask';
import { groceryNameKey } from '../../src/utils/groceryParse';
import { roundToHalf } from '../../src/utils/produceServings';
import { MEAL_SLOTS } from '../../src/types';
import { entryNovaGroup, processingMix } from '../../src/utils/processingStats';
import * as negativeHabits from '../../src/utils/negativeHabits';
import { checkTemplateLibrary, type LibraryCheck } from './templateLibrary';
import { proratedFrom } from '../../src/utils/quotaSchedule';
import { textMatchesQuery } from '../../src/utils/moodHistory';
import { programProgress } from '../../src/utils/workoutProgram';
import { medicationsFor, type MedicationDose } from '../../src/utils/medicationLog';
import {
  describeDeadlineRule,
  describeHealthTarget,
  describeReminderRule,
  describeRepeat,
  describeRotation,
  describeSupplyFields,
  hasRelativeDeadline,
  type DeadlineRule,
  type HealthTargetInput,
  type ReminderRule,
  type RepeatInput,
  type SupplyInput,
  type TaskFieldsInput,
  type TimedInput,
} from './taskFields';
import { hasCountedTarget, serializeTasks, type SerializedTask } from './serialize';
import { localDateInput } from './timeZone';
import { deletedBy, missingTaskMessage } from './missingTask';
import { updateGroceryItem } from './groceryTools';
import { pastAtFrom } from './logTools';
// Pure over the rows it is handed (types only), so safe to import for its
// value where awayDates, which reaches the settings store, is not.

/** The four sub-views of TodayScreen, plus the everything case. */
export const TASK_VIEWS = ['today', 'later', 'unscheduled', 'inbox', 'all', 'archived'] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

/**
 * A cap, because a tool result is somebody's context. 50 is roughly what the
 * Today list holds before the user themselves would call it unmanageable, and
 * the response says when it truncated rather than silently ending.
 */
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export interface ListTasksInput {
  view?: TaskView;
  /** Category name, matched exactly — it is a stored string, not a fuzzy label. */
  category?: string;
  tag?: string;
  projectId?: string;
  /** Only tasks with a counted target: 'day' or 'week' for that period, 'any' for both. A rotation is not one. */
  target?: 'any' | 'day' | 'week';
  /** Off by default: a completed task is history, and history is a long list. */
  includeCompleted?: boolean;
  limit?: number;
}

export interface ListTasksResult {
  view: TaskView;
  tasks: SerializedTask[];
  /** How many matched before the cap. Equal to `tasks.length` when nothing was cut. */
  matched: number;
}

function isTopLevel(task: Task): boolean {
  // Subtasks are tasks with a parent, and every top-level selector in the app
  // filters them out. A list that mixed them in would double-count the work.
  return !task.parentId;
}

/** The parts of a follow-up rule's saved task that are set, as `get_task` shows them. */
export interface FollowUpDraftView {
  notes?: string;
  category?: string;
  projectId?: string;
  tags?: string[];
  priority?: number;
  estimatedMinutes?: number;
  subtasks?: string[];
}

function followUpDraftOf(task: Task): { draft?: FollowUpDraftView } {
  const d = task.followUpTaskDraft;
  if (!d || followUpTaskDraftIsEmpty(d)) return {};
  const draft: FollowUpDraftView = {
    ...(d.notes ? { notes: d.notes } : {}),
    ...(d.category ? { category: d.category } : {}),
    ...(d.projectId ? { projectId: d.projectId } : {}),
    ...(d.tags.length > 0 ? { tags: d.tags } : {}),
    ...(d.priority ? { priority: d.priority } : {}),
    ...(d.estimatedMinutes != null ? { estimatedMinutes: d.estimatedMinutes } : {}),
    ...(d.subtasks.length > 0 ? { subtasks: d.subtasks.map(s => s.title) } : {}),
  };
  return Object.keys(draft).length > 0 ? { draft } : {};
}

export function listTasks(replica: Replica, input: ListTasksInput = {}): ListTasksResult {
  const view = input.view ?? 'today';
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);

  const matched = replica
    .tasks()
    .filter(isTopLevel)
    // Archived is "out of every list" in the app (CLAUDE.md, "Projects"); an
    // open archived row would otherwise fall through the other lenses into later.
    // The archived view is the Archived screen, which lists only those.
    .filter(t => (view === 'archived' ? t.archived : !t.archived))
    .filter(t => (input.includeCompleted ? true : !t.completed))
    .filter(t => (input.category ? t.category === input.category : true))
    .filter(t => (input.tag ? t.tags.includes(input.tag) : true))
    .filter(t => (input.projectId ? t.projectId === input.projectId : true))
    .filter(t => {
      if (!input.target) return true;
      if (!hasCountedTarget(t)) return false;
      return input.target === 'any' || (t.quotaPeriod === 'week' ? 'week' : 'day') === input.target;
    })
    .filter(t => matchesView(replica, t, view));

  return {
    view,
    matched: matched.length,
    tasks: serializeTasks(replica, matched.slice(0, limit)),
  };
}

/**
 * Today / Later / Unscheduled / Inbox are disjoint lenses over one set, exactly
 * as `TodayScreen` treats them, each the app's own selector. They are not a
 * partition: a task held back, hidden by vacation or a paused project, an
 * undated project step, or an expired one is on none of them (the overview
 * counts those as `hidden`). Later used to be "everything else", which listed
 * all of those as scheduled for later.
 */
function matchesView(replica: Replica, task: Task, view: TaskView): boolean {
  switch (view) {
    case 'today':
      return replica.isVisible(task);
    case 'later':
      return replica.isDeferred(task);
    case 'unscheduled':
      return replica.isUnscheduled(task);
    case 'inbox':
      return replica.isInbox(task);
    case 'all':
    case 'archived':
      return true;
  }
}

export interface SearchTasksInput {
  query: string;
  limit?: number;
  /**
   * Only tasks whose title, notes or project name hold every word of the
   * query, in the app's order. Fuzzy ranking always returns its nearest
   * matches, so without this a phrase nothing contains still comes back with
   * thousands of rows and no way to tell that none of them is it.
   */
  exact?: boolean;
}

export interface SearchTasksResult {
  query: string;
  tasks: SerializedTask[];
  matched: number;
}

export function searchTasks(replica: Replica, input: SearchTasksInput): SearchTasksResult {
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const all = replica.search(input.query);
  const hits = input.exact
    // The title as written and as the row shows it: mid-chain the row (and the
    // fuzzy match) reads the live step's.
    ? all.filter(h => textMatchesQuery(
      [h.task.title, replica.displayTitle(h.task), h.task.notes ?? '', h.projectName ?? ''].join('\n'),
      input.query,
    ))
    : all;

  return {
    query: input.query,
    matched: hits.length,
    tasks: serializeTasks(replica, hits.slice(0, limit).map(h => h.task)),
  };
}

export interface ChainStepDetail {
  title: string;
  estimatedMinutes?: number;
  asks?: string;
  answerSchedulesNextStep?: boolean;
  notes?: string;
  link?: string;
  medication?: { name: string; amount?: number; unit?: string };
}

export interface GetTaskResult {
  task: SerializedTask;
  /** The task's own subtasks, in stored order. */
  subtasks: SerializedTask[];
  /** Every step, when the task is a chain, so the shape is visible at once. */
  chain?: { index: number; steps: ChainStepDetail[]; stepsFollowSchedule?: boolean };
  /** The repeat rule, in the shape `create_task` and `update_task` take it. */
  repeat?: RepeatInput;
  /**
   * A count to reach per day or week, and how far today's (or this week's) has
   * got. `followsWaterTarget` (`Task.followWaterTarget`) means the count is the
   * food log's water goal divided by what one unit logs, worked out by the app
   * each day: update_task refuses to set it.
   */
  target?: { count: number; per: 'day' | 'week'; done: number; unit?: string; allowOvershoot?: boolean; coinsPerTap?: true; alwaysVisible?: true; restAfterLog?: true; timePerUnit?: number; everyMinutes?: number; remind?: true; onlyAtPlaces?: string[]; followsWaterTarget?: true; rampUp?: { add: number; every: number; upTo?: number; hitsSoFar: number } };
  /** A countdown the task runs once started, in minutes. */
  timed?: TimedInput;
  /** The members of a rotation, and which this week's picks have covered. */
  rotation?: { target?: { count: number; done: number }; members: { title: string; doneThisWeek: boolean; timesPerWeek?: number; lastDone?: string }[] };
  /** Configuration only: the server cannot read Apple Health, so it never says whether the target is reached. */
  healthTarget?: HealthTargetInput;
  /** A stock that counts down as the repeating task is completed; `groceryItem` is the catalog row it reorders (`supplyGroceryItemId`), where it is linked to one. */
  supply?: SupplyInput & { groceryItem?: { id: string; name: string } };
  /** HH:MM the deadline closes at on its day; absent for a deadline that covers the whole day. */
  deadlineTime?: string;
  /** The deadline is recomputed from the date on every occurrence by this rule (read-only; a `deadline` written by update_task replaces it with a fixed date). */
  deadlineRule?: DeadlineRule;
  /** The reminder is placed by this rule rather than at a fixed time (read-only). */
  reminderRule?: ReminderRule;
  /** Left out of the app's suggested pins and focus queues (`excludeFromSuggestions`); still visible and still pinnable by hand. */
  excludeFromSuggestions?: true;
  /** A completion outside the task's own time window counts as done but does not extend the streak (`streakRequiresWindow`). */
  streakRequiresWindow?: true;
  /** A weekly target's streak totals every unit logged instead of weeks in a row (`streakCountsUnits`). */
  streakCountsUnits?: true;
  /**
   * Read-only, deliberately: a gate or penalty blocks apps on the phone, so
   * only the person sets one. (`medication` below is writable: it makes
   * completing the task record a dose, which `reopen_task` takes back.)
   */
  gatesApps?: true;
  /** Failing this task blocks the apps the person picked in Settings. Read-only here: only the person sets or changes it. */
  penalty?: { minutes: number; cutoffTime?: string; chargedAt?: string; creditedAt?: string };
  medication?: { name: string; amount?: number; unit?: string; also?: { name: string; amount?: number; unit?: string }[] };
  /** What is attached to the task, by kind and name; the files stay on the phone. */
  attachments?: { kind: 'photo' | 'file'; title: string }[];
  /** A reminder that rings on arriving at, or leaving, one of the person's saved places. Set on the phone. */
  remindAtPlace?: { place: string; on: 'arrive' | 'leave' };
  /** "HH:MM" bounds: shown from `start`, expired after `end`. */
  window?: { start?: string; end?: string };
  /** Present only for a "don't do this" habit, which is never completed. */
  habit?: 'avoid';
  /** Slips a day this habit absorbs before one resets its streak. Absent means none. */
  slipAllowance?: number;
  /**
   * The tasks still holding this one back: `blockedById` and `blockedByIds`,
   * read through the app's `liveBlockersOf`, so a finished, archived or
   * deleted blocker is not listed (it holds nothing).
   */
  waitsOn?: { id: string; title: string }[];
  /** Shown only for these answers to that task's question; `answered` is what it got, once it has. */
  onlyIfAnswer?: { taskId: string; question: string; answers: string[]; answered?: string };
  /** "Every Nth completion, add this task." */
  followUp?: {
    everyN?: number;
    atEnd?: boolean;
    title: string;
    oneAtATime?: boolean;
    completionsSoFar?: number;
    /**
     * What the person set up on the phone for the task it adds, only the parts
     * set. Read-only here, and kept when update_task changes the rule: only
     * followUp.notes and followUp.estimatedMinutes are written from this side.
     */
    draft?: FollowUpDraftView;
  };
  /**
   * Set on a task a repeating task's follow-up rule added. `ruleLive` is whether
   * that rule is still there to take an edit: update_task's futureFollowUps only
   * does anything when it is.
   */
  addedByFollowUp?: { title: string; ruleLive: boolean };
  project?: { id: string; title: string };
  /** Somebody this task is waiting on. A person, as opposed to `waitsOn`, which is other tasks. */
  waitingOnPerson?: { personId: string; name?: string; since?: string; followUpOn?: string };
  /** Where to reach or find what the task is about. */
  contact?: TaskContact;
  /** The app's own run count for a habit: days in a row, and the last day it was kept. */
  streak?: { days: number; lastDay?: string };
  /** What completing this task also writes elsewhere, so completing it is not a surprise. */
  onCompletion?: {
    logsMedication?: { name: string; amount?: number; unit?: string };
    /** The medicines it records beside logsMedication, when it is taken together with others. */
    alsoLogsMedication?: { name: string; amount?: number; unit?: string }[];
    logsHealth?: { metric: string; amount?: number };
    logsMealSlot?: string;
    /** True when the slot above is picked from the time of day at completion (`logMealSlotByTime`). */
    logsMealSlotByTime?: boolean;
    /** The saved meal's id, when completing the task logs it straight away (`logSavedMealId`). */
    logsSavedMealId?: string;
    /** How many times that saved meal is logged (`logSavedMealServings`), when not once. */
    logsSavedMealServings?: number;
  };
  /**
   * The workout routine the task is for (`workoutRoutineId`): the row offers
   * Start workout, and finishing that workout on the phone completes the task.
   * `name` is absent when the routine has since been deleted. A task linked
   * to a program instead carries `programId`, and `next` is the routine its
   * Start workout would open now (derived from the program's sessions).
   */
  workout?: { routineId?: string; programId?: string; name?: string; next?: string };
  /** The experiment the row offers to start (`experimentId`), with its status ("planned" shows Start, otherwise View experiment); `deleted` when it is not found, which the row shows as "Experiment not found". */
  experiment?: { id: string; label?: string; status?: string; deleted?: true };
  /** The template the row offers to run (`templateId`); `deleted` when it no longer exists, which the row shows as "Template deleted". */
  template?: { id: string; name?: string; deleted?: true };
  /** A countdown (`minutes`) or an Apple Health reading (`healthTarget`) the task reads as ready at; `measuredMinutes` is how long it actually took. */
  timer?: { minutes: number };
  measuredMinutes?: number;
  /** How often it has been pushed to a later day, and since when. `muted` means the person asked not to be nudged about it. */
  postponed?: { count: number; since?: string; muted?: boolean };
  /** Slips logged against a "don't do this" habit on `day`. */
  slips?: { count: number; day: string };
  /** The app's own sentence on a live coin bounty: what it is worth and what moving the task again costs. */
  bounty?: { summary: string; pushes: number };
  /** When the app put a date on this task unasked (a quiet project's drip). */
  autoScheduledAt?: string;
  /**
   * When a task that is not on Today will surface. Absent when it is visible,
   * and absent when nothing hidden it is a moment: an undated task, one held
   * back by a blocker, a finished one. `getVisibleAt` answers "now" for those,
   * which reads as a delay that is about to end and changes on every call, so
   * only a moment still ahead is reported.
   * The date is what `getVisibleAt` returns, which is the earliest moment it
   * surfaces rather than its due date — the two differ whenever a defer, a time
   * segment or a category schedule is what is holding it.
   */
  hiddenUntil?: string;
  /**
   * Why a task that is not on Today is hidden, when the reason is not a moment
   * `hiddenUntil` can name: vacation mode (its own `vacationPause`, or a
   * category set to hide on vacation), a paused project, a closed time window,
   * or an undated project step. Each reads as lost without this.
   */
  hiddenReason?: string;
}

/**
 * The per-task state `get_task` adds for a task that has been singled out, and
 * that a list row has no room for. Each block appears only when the task
 * actually has it, so an ordinary task adds nothing.
 */
function taskExtras(replica: Replica, task: Task): Partial<GetTaskResult> {
  const out: Partial<GetTaskResult> = {};

  if (task.waitingOnPersonId) {
    const person = replica.people().find(p => p.id === task.waitingOnPersonId);
    out.waitingOnPerson = {
      personId: task.waitingOnPersonId,
      ...(person ? { name: person.name } : {}),
      ...(task.waitingOnPersonSince ? { since: task.waitingOnPersonSince } : {}),
      ...(task.followUpOn ? { followUpOn: task.followUpOn } : {}),
    };
  }

  const contact = taskContact(replica, task);
  if (contact) out.contact = contact;

  if ((task.streakCount ?? 0) > 0) {
    out.streak = { days: task.streakCount, ...(task.streakDate ? { lastDay: task.streakDate } : {}) };
  }

  const onCompletion: NonNullable<GetTaskResult['onCompletion']> = {};
  // What completing records, as completion resolves it: a chain step with a
  // medicine of its own records that one alone, in place of the task's.
  const [mainDose, ...extraDoses] = medicationsFor(task);
  if (mainDose) {
    const asOut = (d: MedicationDose) => ({
      name: d.name,
      ...(d.amount != null ? { amount: d.amount } : {}),
      ...(d.unit ? { unit: d.unit } : {}),
    });
    onCompletion.logsMedication = asOut(mainDose);
    if (extraDoses.length) onCompletion.alsoLogsMedication = extraDoses.map(asOut);
  }
  if (task.logHealthMetric) {
    onCompletion.logsHealth = {
      metric: task.logHealthMetric,
      ...(task.logHealthAmount != null ? { amount: task.logHealthAmount } : {}),
    };
  }
  if (task.logMealSlot) onCompletion.logsMealSlot = task.logMealSlot;
  if (task.logMealSlot && task.logMealSlotByTime) onCompletion.logsMealSlotByTime = true;
  if (task.logSavedMealId) onCompletion.logsSavedMealId = task.logSavedMealId;
  if (task.logSavedMealId && task.logSavedMealServings && task.logSavedMealServings !== 1) {
    onCompletion.logsSavedMealServings = task.logSavedMealServings;
  }
  if (Object.keys(onCompletion).length > 0) out.onCompletion = onCompletion;

  if (task.workoutProgramId) {
    const program = replica.workoutPrograms().find(p => p.id === task.workoutProgramId);
    const routines = replica.workoutRoutines();
    const nextId = program ? programProgress(program, replica.workoutSessions('0000-01-01', '9999-12-31'), routines).nextRoutineId : null;
    const next = nextId ? routines.find(r => r.id === nextId)?.name : undefined;
    out.workout = { programId: task.workoutProgramId, ...(program ? { name: program.name } : {}), ...(next ? { next } : {}) };
  } else if (task.workoutRoutineId) {
    const routine = replica.workoutRoutines().find(r => r.id === task.workoutRoutineId);
    out.workout = { routineId: task.workoutRoutineId, ...(routine ? { name: routine.name } : {}) };
  }
  if (task.templateId) {
    const template = replica.templates().find(t => t.id === task.templateId);
    out.template = template ? { id: template.id, name: template.name } : { id: task.templateId, deleted: true };
  }
  if (task.experimentId) {
    const experiment = replica.experiments().find(e => e.id === task.experimentId);
    out.experiment = experiment
      ? { id: experiment.id, label: experiment.label, status: experimentStatus(experiment, replica.todayKey()) }
      : { id: task.experimentId, deleted: true };
  }
  if (task.timedMinutes != null) out.timer = { minutes: task.timedMinutes };
  if (task.actualMinutes != null) out.measuredMinutes = task.actualMinutes;

  if ((task.postponeCount ?? 0) > 0 || task.postponeMuted) {
    out.postponed = {
      count: task.postponeCount ?? 0,
      ...(task.driftingSince ? { since: task.driftingSince } : {}),
      ...(task.postponeMuted ? { muted: true } : {}),
    };
  }

  if ((task.slipCount ?? 0) > 0 && task.slipDate) out.slips = { count: task.slipCount, day: task.slipDate };
  const bounty = replica.describeBounty(task);
  if (bounty) out.bounty = { summary: bounty, pushes: task.bountyPushes ?? 0 };

  if (task.autoScheduledAt) out.autoScheduledAt = task.autoScheduledAt;

  return out;
}

/** What `get_task` answers for an id the replica doesn't hold. */
export interface TaskNotFound {
  error: string;
  /** Present when the id left a tombstone here: why a device's copy may never arrive. */
  deleted?: {
    deletedAt: string;
    /** When a device's deletion reached this server. Absent for one made here. */
    arrivedAt?: string;
    by: string;
  };
}

export interface TaskContact { link?: string; linkName?: string; phone?: string; email?: string; location?: string }

/** A task's link, phone, email and place, or undefined when it has none. One shape for get_task and a project's steps. */
export function taskContact(replica: Replica, task: Task): TaskContact | undefined {
  const name = task.linkUrl ? linkAppLabel(task.linkUrl, replica.savedLinks()) : undefined;
  const contact: TaskContact = {
    ...(task.linkUrl ? { link: task.linkUrl } : {}),
    // What the app calls the link ("Spotify", or a name the person saved), when it has a name for it.
    ...(name !== undefined && name !== task.linkUrl ? { linkName: name } : {}),
    ...(task.phoneNumber ? { phone: task.phoneNumber } : {}),
    ...(task.emailAddress ? { email: task.emailAddress } : {}),
    ...(task.location ? { location: task.location } : {}),
  };
  return Object.keys(contact).length > 0 ? contact : undefined;
}

/**
 * Tells a task that was deleted from one that never arrived. A device still
 * showing a task the replica lacks is either not sending it or sending a copy
 * the apply refuses because a deletion here is newer (`remoteDeletionWins`),
 * and only the tombstone says which.
 */
export function taskNotFound(replica: Replica, id: string): TaskNotFound {
  const tombstone = replica.taskTombstone(id);
  const error = missingTaskMessage(id, tombstone);
  if (!tombstone) return { error };
  return {
    error,
    deleted: {
      deletedAt: tombstone.deletedAt,
      ...(tombstone.receivedAt ? { arrivedAt: tombstone.receivedAt } : {}),
      by: deletedBy(tombstone),
    },
  };
}

export function getTask(replica: Replica, id: string): GetTaskResult | null {
  const task = replica.taskById(id);
  if (!task) return null;

  const steps = task.chainItems ?? [];
  const project = task.projectId ? replica.projects().find(p => p.id === task.projectId) : null;
  const visible = replica.isVisible(task);
  const surfacesAt = visible ? null : replica.visibleAt(task);

  return {
    task: serializeTasks(replica, [task])[0],
    subtasks: serializeTasks(
      replica,
      replica.tasks().filter(t => t.parentId === task.id)
    ),
    chain: steps.length > 1
      ? {
          index: task.chainIndex ?? 0,
          steps: steps.map(s => ({
            title: s.title,
            ...(s.estimatedMinutes != null ? { estimatedMinutes: s.estimatedMinutes } : {}),
            ...(s.deliverableKind ? { asks: s.deliverableKind } : {}),
            ...(s.deliverableDatesNextStep ? { answerSchedulesNextStep: true } : {}),
            ...(s.notes ? { notes: s.notes } : {}),
            ...(s.linkUrl ? { link: s.linkUrl } : {}),
            ...(s.medicationName ? { medication: { name: s.medicationName, ...(s.medicationAmount != null ? { amount: s.medicationAmount } : {}), ...(s.medicationUnit ? { unit: s.medicationUnit } : {}) } } : {}),
          })),
          ...(task.chainStepOnSchedule ? { stepsFollowSchedule: true } : {}),
        }
      : undefined,
    repeat: describeRepeat(task) ?? undefined,
    target: hasCountedTarget(task)
      ? {
          count: task.targetCount!,
          per: task.quotaPeriod === 'week' ? 'week' : 'day',
          // A first week scaled to the days that were left in it; next week's
          // occurrence goes back to this.
          ...(proratedFrom(task) !== null ? { fullCount: proratedFrom(task) } : {}),
          done: task.progressCount ?? 0,
          // When each unit this period was logged, so a count the person doesn't
          // remember making can be traced to a tap. Absent on units logged before
          // the times were kept.
          ...(task.quotaTapTimes?.length ? { loggedAt: task.quotaTapTimes } : {}),
          ...(task.targetUnit ? { unit: task.targetUnit } : {}),
          ...(task.allowOvershoot ? { allowOvershoot: true } : {}),
          ...(task.coinsPerTap ? { coinsPerTap: true as const } : {}),
          ...(task.quotaAlwaysVisible ? { alwaysVisible: true as const } : {}),
          ...(task.quotaRestAfterLog ? { restAfterLog: true as const } : {}),
          // On a target the countdown is per unit, so it is shown here and not as `timed`.
          ...(task.timedMinutes != null && task.timedMinutes > 0 ? { timePerUnit: task.timedMinutes } : {}),
          // A cadence's count is worked out from the window, so the cadence is the
          // setting and the count only its result: say which one the person set.
          ...(task.quotaIntervalMinutes != null ? { everyMinutes: task.quotaIntervalMinutes } : {}),
          ...(task.quotaReminders ? { remind: true as const } : {}),
          ...(task.quotaReminders && task.quotaCountdownSeconds ? { countdownSeconds: task.quotaCountdownSeconds } : {}),
          ...(task.quotaReminders && (task.quotaPlaceIds?.length ?? 0) > 0 ? { onlyAtPlaces: replica.savedPlaceNames(task.quotaPlaceIds!) } : {}),
          ...(task.followWaterTarget ? { followsWaterTarget: true as const } : {}),
          ...(task.quotaRampStep
            ? {
                rampUp: {
                  add: task.quotaRampStep,
                  every: task.quotaRampEvery ?? 1,
                  ...(task.quotaRampGoal != null ? { upTo: task.quotaRampGoal } : {}),
                  hitsSoFar: task.quotaRampHits ?? 0,
                },
              }
            : {}),
        }
      : undefined,
    timed: !hasCountedTarget(task) && task.timedMinutes != null && task.timedMinutes > 0 ? { minutes: task.timedMinutes } : undefined,
    rotation: describeRotation(task, new Set(isRotationTask(task) ? replica.rotationDoneIds(task) : [])) ?? undefined,
    healthTarget: describeHealthTarget(task) ?? undefined,
    supply: (() => {
      const supply = describeSupplyFields(task);
      if (!supply) return undefined;
      // Named rather than left as an id, since the id means nothing without
      // list_grocery_items; a row since deleted is left out, as everywhere a
      // cross-row pointer dangles.
      const item = task.supplyGroceryItemId ? replica.groceryItems().find(i => i.id === task.supplyGroceryItemId) : undefined;
      return { ...supply, ...(item ? { groceryItem: { id: item.id, name: item.name } } : {}) };
    })(),
    deadlineTime: task.deadlineTime ?? undefined,
    deadlineRule: describeDeadlineRule(task) ?? undefined,
    reminderRule: describeReminderRule(task) ?? undefined,
    excludeFromSuggestions: task.excludeFromSuggestions ? true : undefined,
    streakRequiresWindow: task.streakRequiresWindow ? true : undefined,
    streakCountsUnits: task.streakCountsUnits ? true : undefined,
    gatesApps: task.gatesApps ? true : undefined,
    penalty: task.penaltyMinutes != null
      ? {
          minutes: task.penaltyMinutes,
          ...(task.penaltyCutoffTime ? { cutoffTime: task.penaltyCutoffTime } : {}),
          ...(task.penaltyFiredAt ? { chargedAt: task.penaltyFiredAt } : {}),
          ...(task.penaltyCreditedAt ? { creditedAt: task.penaltyCreditedAt } : {}),
        }
      : undefined,
    medication: task.medicationName?.trim()
      ? {
          name: task.medicationName.trim(),
          ...(task.medicationAmount != null ? { amount: task.medicationAmount } : {}),
          ...(task.medicationUnit ? { unit: task.medicationUnit } : {}),
          ...(task.medicationExtras?.length
            ? {
                also: task.medicationExtras.map(e => ({
                  name: e.name,
                  ...(e.amount != null ? { amount: e.amount } : {}),
                  ...(e.unit ? { unit: e.unit } : {}),
                })),
              }
            : {}),
        }
      : undefined,
    // What is attached, by kind and name. The files themselves live on the
    // phone and never reach this server, so this is all there is to read.
    attachments: task.attachments?.length
      ? task.attachments.map(a => ({ kind: a.kind, title: a.title }))
      : undefined,
    remindAtPlace: task.reminderPlaceId
      ? { place: replica.savedPlaceNames([task.reminderPlaceId])[0] ?? 'a saved place', on: task.reminderPlaceOn === 'leave' ? 'leave' : 'arrive' }
      : undefined,
    // Today's times, with a bound that follows the sun resolved for today, and
    // the anchor itself as `startFollows`/`endFollows` so it can be read back.
    window: task.windowStart || task.windowEnd
      ? (() => {
          const today = replica.windowToday(task);
          return {
            ...(today.start ? { start: today.start } : {}),
            ...(today.end ? { end: today.end } : {}),
            ...(task.windowStartSun ? { startFollows: task.windowStartSun } : {}),
            ...(task.windowEndSun ? { endFollows: task.windowEndSun } : {}),
          };
        })()
      : undefined,
    habit: task.polarity === 'negative' ? 'avoid' : undefined,
    slipAllowance: task.polarity === 'negative' && negativeHabits.slipAllowanceOf(task) > 0 ? negativeHabits.slipAllowanceOf(task) : undefined,
    waitsOn: (() => {
      const live = replica.liveBlockers(task);
      return live.length > 0 ? live.map(b => ({ id: b.id, title: replica.displayTitle(b) })) : undefined;
    })(),
    onlyIfAnswer: task.answerGate
      ? (() => {
          const q = replica.taskById(task.answerGate.taskId);
          return {
            taskId: task.answerGate.taskId,
            question: q ? replica.displayTitle(q) : '(deleted task)',
            answers: task.answerGate.answers,
            ...(q?.completed && q.deliverableValue != null ? { answered: q.deliverableValue } : {}),
          };
        })()
      : undefined,
    followUp: task.followUpTaskAtEnd && task.followUpTaskTitle
      ? { atEnd: true, title: task.followUpTaskTitle, ...followUpDraftOf(task) }
      : task.followUpTaskEveryN != null && task.followUpTaskTitle
      ? {
          everyN: task.followUpTaskEveryN,
          title: task.followUpTaskTitle,
          ...(task.followUpTaskOneAtATime ? { oneAtATime: true } : {}),
          completionsSoFar: task.followUpTaskTally ?? 0,
          ...followUpDraftOf(task),
        }
      : undefined,
    addedByFollowUp: task.followUpTaskSourceTitle
      ? { title: task.followUpTaskSourceTitle, ruleLive: liveFollowUpSource(task, replica.tasks()) !== null }
      : undefined,
    project: project ? { id: project.id, title: project.title } : undefined,
    ...taskExtras(replica, task),
    hiddenUntil: surfacesAt && surfacesAt.getTime() > Date.now() ? surfacesAt.toISOString() : undefined,
    hiddenReason: visible ? undefined : hiddenReasonOf(replica, task),
  };
}

/**
 * Why a task is off Today when no moment explains it, in the order
 * `isVisibleApartFromVacation` checks: vacation, a paused project (whose end
 * `hiddenUntil` gives, but not why), a closed window, an undated project step.
 * Waiting on a task or a person and a branch not taken have their own fields
 * (`blocked`, `waitsOn`, `notNeeded`), so they are left to those.
 */
function hiddenReasonOf(replica: Replica, task: Task): string | undefined {
  const v = replica.lib().visibility;
  if (replica.isHiddenForVacation(task)) return 'hidden while vacation mode is on';
  if (v.isInPausedProject(task)) return 'its project is paused';
  if (v.isTaskExpired(task)) return 'its time window has closed';
  if (task.projectId && !task.dueDate) return 'an undated project step, which lives on its project rather than Today';
  return undefined;
}

export interface SerializedProject {
  id: string;
  title: string;
  notes?: string;
  deadline?: string;
  /** The project category it is filed under on the Projects screen. */
  category?: string;
  /** Members finished, by the app's own reckoning. */
  done: number;
  /** Members in total. One per *series*, not one per row. */
  total: number;
  /** `total - done`, stated rather than left to be worked out. */
  outstanding: number;
}

export interface SerializedCategory {
  name: string;
  /** Open top-level tasks filed under it. */
  openTasks: number;
  /** A few of them, so what belongs here can be judged from more than the name. */
  examples?: string[];
  emoji?: string;
  /** One of the app's own icons, where it has one in place of an emoji. */
  icon?: string;
  /** The color of its heading on Today. */
  color: SectionColor;
  /** The days (0 = Sunday) and hours its tasks show, where it has a schedule. */
  schedule?: { days: number[]; start: string | null; end: string | null };
  hideOnVacation?: true;
  excludeFromSuggestions?: true;
  /** The time of day new tasks in it start in. */
  defaultTimeSegments?: string[];
}

/**
 * The person's task categories, in their own order, for choosing where a new
 * task goes: create_task and the project tools refuse a task with none, and a
 * name that isn't one of these unless it's flagged as new.
 */
export function listCategories(replica: Replica): SerializedCategory[] {
  const open = replica.tasks().filter(t => !t.parentId && !t.completed && !t.archived);
  return replica.categories().map(c => {
    const mine = open.filter(t => t.category === c.name);
    const examples = mine.slice(0, 3).map(t => replica.displayTitle(t));
    return {
      name: c.name,
      openTasks: mine.length,
      ...(examples.length > 0 ? { examples } : {}),
      ...(c.emoji ? { emoji: c.emoji } : {}),
      ...(c.icon ? { icon: c.icon } : {}),
      color: categoryColorOf(c),
      ...(c.scheduleDays ? { schedule: { days: c.scheduleDays, start: c.scheduleStart, end: c.scheduleEnd } } : {}),
      ...(c.hideOnVacation ? { hideOnVacation: true as const } : {}),
      ...(c.excludeFromSuggestions ? { excludeFromSuggestions: true as const } : {}),
      ...((c.defaultTimeSegments ?? []).length > 0 ? { defaultTimeSegments: c.defaultTimeSegments } : {}),
    };
  });
}

export function listProjects(replica: Replica): SerializedProject[] {
  // Archiving is an explicit "keep this, out of my way", so an archived project
  // is not part of the answer to "what am I working on".
  return replica.projects().filter((p: Project) => !p.archived).map((p: Project) => {
    // The app's own progress read. A plain count of incomplete rows was what
    // this reported before, and it disagrees with the app on every project
    // holding a recurring member: each completion leaves a tombstone, so the
    // denominator grew for ever and a project of five habits worked daily for a
    // month read as hundreds of members.
    const { done, total } = replica.projectProgress(p.id);
    return {
      id: p.id,
      title: p.title,
      notes: p.notes || undefined,
      deadline: p.deadline ?? undefined,
      category: p.category ?? undefined,
      ...awayFields(replica, p),
      done,
      total,
      outstanding: total - done,
    };
  });
}

/**
 * A project's away span and destination as every project read shows them
 * (docs/arch/away-dates.md). `awayEnd` comes through the app's own reader,
 * which drops an end with no start or on or before it, so a half-set span is
 * reported the way the phone reads it rather than as the two raw columns.
 */
export function awayFields(replica: Replica, p: Project): { awayStart?: string; awayEnd?: string; destination?: string } {
  const span = replica.awaySpan(p);
  if (!span) return {};
  return {
    awayStart: p.awayStart!,
    ...(span.end && p.awayEnd ? { awayEnd: p.awayEnd } : {}),
    ...(p.destination ? { destination: p.destination } : {}),
  };
}

export interface SerializedGroceryItem {
  id: string;
  name: string;
  quantity?: string;
  aisle?: string;
  /** In the trolley of the list asked about (the home list unless a listId was given), as opposed to sitting in the catalog. */
  onList: boolean;
  /** Checked off on that list. */
  checked?: boolean;
  /** Pinned for the trip being planned on that list. The phone's Pinned filter shows only these. */
  pinned?: boolean;
}

/**
 * One row's projection, shared by the list and by every write that reports what
 * it did. Separate so a write cannot describe an item differently from the way
 * a read does a moment later.
 *
 * **Membership and the tick are one list's, read off its entry.** Every grocery
 * tool acts on one list (the one at home unless a `listId` names another), so
 * that is the list a read has to describe. `GroceryItem.onList` is the broader
 * "in any trolley" flag, so a row only on a trip's list read as on the list and
 * then couldn't be checked off; `GroceryItem.checked` is only a mirror of the
 * home entry.
 */
export function serializeGroceryItem(i: GroceryItem, home: GroceryListEntry | undefined): SerializedGroceryItem {
  return {
    id: i.id,
    name: i.name,
    quantity: i.quantity || undefined,
    aisle: i.aisle || undefined,
    onList: home !== undefined,
    checked: home?.checked ? true : undefined,
    pinned: home?.pinned ? true : undefined,
  };
}

/** The home list's entries, by item id. */
function homeEntries(replica: Replica, listId: string | null = null): Map<string, GroceryListEntry> {
  const out = new Map<string, GroceryListEntry>();
  for (const e of replica.groceryListEntries()) if (e.listId === listId) out.set(e.itemId, e);
  return out;
}

function serializeWithHome(replica: Replica, item: GroceryItem, listId: string | null = null): SerializedGroceryItem {
  return serializeGroceryItem(item, homeEntries(replica, listId).get(item.id));
}

/**
 * The home list, or with `onListOnly: false` the whole catalog. A `query`
 * searches the catalog by name (the app's own `groceryNameKey` substring match,
 * so "egg" finds "Just Egg"), because a name asked for is nearly never meant to
 * be limited to what is on the list; `onListOnly: true` narrows it back.
 */
export function listGroceryItems(
  replica: Replica,
  input: {
    onListOnly?: boolean;
    query?: string;
    /** A separate list's id; the list at home when omitted. */
    listId?: string | null;
  } = {}
): SerializedGroceryItem[] {
  const home = homeEntries(replica, input.listId ?? null);
  const key = input.query ? groceryNameKey(input.query) : '';
  const wholeCatalog = input.onListOnly === false || (key !== '' && input.onListOnly !== true);
  let wanted = wholeCatalog ? replica.groceryItems() : replica.groceryItems().filter((i: GroceryItem) => home.has(i.id));
  if (key) wanted = wanted.filter((i: GroceryItem) => groceryNameKey(i.name).includes(key));
  return wanted.map(i => serializeGroceryItem(i, home.get(i.id)));
}

// ---------------------------------------------------------------------------
// The logs: food, mood, medication.
//
// All three are day-keyed, all three grow without bound, and none of them has a
// useful "everything" answer — so they share one range convention rather than
// three. `days` counts back from the logical today (`todayKey`, so a read at 1am
// under a 2am dayResetTime gets the day the user would name), and an explicit
// `from`/`to` overrides it.
//
// The fourth thing a caller will ask for is weight, and it is deliberately not
// here: it lives in Apple Health and the app stores no copy, so a replica over
// SQLite has nothing to read. docs/arch/mcp-server.md says so at more length,
// because "no weight tool" otherwise reads as an oversight rather than as the
// health model working.
// ---------------------------------------------------------------------------

export const DEFAULT_LOG_DAYS = 7;
export const MAX_LOG_DAYS = 365;

export interface LogRangeInput {
  /** Days back from today, inclusive of today. Ignored when `from` is given. */
  days?: number;
  /** `YYYY-MM-DD`. */
  from?: string;
  /** `YYYY-MM-DD`. Defaults to today when `from` is given without it. */
  to?: string;
}

export interface DayRange {
  from: string;
  to: string;
}

export function resolveRange(replica: Replica, input: LogRangeInput = {}): DayRange {
  const today = replica.todayKey();
  if (input.from) return { from: input.from, to: input.to ?? today };

  const days = Math.min(Math.max(input.days ?? DEFAULT_LOG_DAYS, 1), MAX_LOG_DAYS);
  // `days: 1` is today alone, so the shift is one less than the count.
  return { from: replica.shiftDayKey(today, -(days - 1)), to: today };
}

export interface SerializedFoodEntry {
  id: string;
  dayKey: string;
  at: string;
  /** breakfast / lunch / dinner / snack, or absent for something eaten outside a meal. */
  slot?: string;
  label: string;
  quantity?: string;
  grams?: number;
  recipeId?: string;
  /**
   * This entry's own figures, by nutrient (calorieKcal, sodiumMg and so on). A
   * nutrient the entry did not state is absent rather than zero. They are what
   * the day's totals add up, so reading them is how to tell which entry a
   * surprising total came from.
   */
  amounts?: Record<string, number>;
  /**
   * The food's NOVA processing group (1 unprocessed, 2 culinary ingredient, 3
   * processed, 4 ultra-processed), only when a barcode source stated it or the
   * person set it. Absent means unclassified, not group 1.
   */
  nova?: number;
  /**
   * True when the entry was written to Apple Health. Only the phone can change
   * or delete one: refresh_dish_entry, update_food_entry and delete_food_entry
   * refuse it. Absent otherwise.
   */
  inAppleHealth?: true;
  /**
   * True while the entry is held back from Apple Health (logged before it was
   * eaten). It counts in the day's totals; the person confirms it on the phone,
   * or the phone writes it when `heldUntil` passes. A held entry has no
   * `inAppleHealth`, and can still be corrected or deleted from here.
   */
  heldFromAppleHealth?: true;
  /** When a held entry is written to Health if it is not confirmed. */
  heldUntil?: string;
  /**
   * What an estimated meal's total was made of, one line per thing it named.
   * Absent for an entry that was measured or that the model did not split.
   * The lines are the same estimate split apart and add up to the entry's own
   * figures, so they are never a second source to sum beside them.
   */
  breakdown?: { label: string; amounts: Record<string, number> }[];
}

export interface FoodLogResult {
  range: DayRange;
  /**
   * Present only when a query narrowed the entries. `totals`, `produce` and
   * `processing` below then cover just the matches, not the days, so they are
   * not a day's intake: use the query to find an entry, not to read a total.
   */
  filteredBy?: { query: string; matched: number; inRange: number };
  entries: SerializedFoodEntry[];
  /** Days in the range the person marked as not fully logged. Absent when none. */
  notFullyLogged?: string[];
  /**
   * Summed nutrients over the range, and how many entries stated each one.
   * A nutrient nobody logged is absent rather than zero, which is the whole
   * point: a day logged thinly is a hole, not a small number.
   */
  totals: { total: Record<string, number>; reported: Record<string, number>; entries: number };
  /**
   * Servings of vegetables and fruit per logged day, an estimate from food
   * names and weights: servings are 80 g, and beans count once a day. Rounded to
   * the nearest half. `unmeasured` is how many entries that day could not be
   * weighed, or only in part, so a low figure with entries unmeasured means
   * "could not tell", not "ate little". A food not named as produce counts as
   * none.
   */
  produce: { dayKey: string; vegetable: number; fruit: number; unmeasured: number }[];
  /**
   * How much of the range's logged calories came from each NOVA group, over only
   * the entries that carry a group, and how much of the log that covers. Absent
   * when no entry with calories carries one. `ultraProcessedShare` is group 4's
   * share of the classified calories, and `coverage` is the classified share of
   * all logged calories: always report the two together, since a share over a
   * small coverage says little. A group comes from a barcode source or the
   * person, never from a food's name, so an unclassified entry is not group 1.
   */
  processing?: {
    kcalByGroup: Record<string, number>;
    entries: number;
    entriesClassified: number;
    ultraProcessedShare: number;
    coverage: number;
  };
  /** The daily targets the person set, by nutrient. Nothing here is a recommendation. */
  targets: Record<string, number>;
  /** The targeted nutrients the person marked Stay under: a ceiling, not a goal. */
  limits: string[];
}

export interface FoodLogInput extends LogRangeInput {
  /** Only entries whose name (or saved meal's) contains every word of this. */
  query?: string;
}

/** Whether `text` holds every word of `query`, ignoring case: the match `list_food_log`'s query uses. */
function matchesEveryWord(text: string, query: string): boolean {
  const hay = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}

/** The range a food log listing covers, and the entries in it a `query` kept. */
function foodLogSelection(replica: Replica, input: FoodLogInput) {
  const range = resolveRange(replica, input);
  const inRange: FoodLogEntry[] = replica.foodLogEntries(range.from, range.to);
  const query = input.query?.trim();
  const entries = query
    ? inRange.filter((e: FoodLogEntry) => matchesEveryWord(`${e.label} ${e.savedMealName ?? ''}`, query))
    : inRange;
  return { range, inRange, query, entries };
}

/** Everything a food log listing says apart from the entries themselves, shared by both shapes. */
function foodLogSummary(replica: Replica, sel: ReturnType<typeof foodLogSelection>): Omit<FoodLogResult, 'entries'> {
  const { range, inRange, query, entries } = sel;
  const totals = replica.foodTotals(entries);

  const produce = replica.foodProduce(entries).map(day => ({
    dayKey: day.dayKey,
    vegetable: roundToHalf(day.vegetable),
    fruit: roundToHalf(day.fruit),
    unmeasured: day.unmeasured,
  }));

  // Guarded like the entries' amounts below: a stubbed row may carry no panel.
  const mix = processingMix(entries.filter((e: FoodLogEntry) => e.nutrition), { startKey: range.from, endKey: range.to, todayKey: range.to });

  const notFullyLogged = replica.unloggedFoodDays().filter(day => day >= range.from && day <= range.to);

  return {
    range,
    ...(notFullyLogged.length > 0 ? { notFullyLogged } : {}),
    ...(query ? { filteredBy: { query, matched: entries.length, inRange: inRange.length } } : {}),
    totals: {
      total: totals.total as Record<string, number>,
      reported: totals.reported as Record<string, number>,
      entries: totals.entries,
    },
    produce,
    ...(mix
      ? {
        processing: {
          kcalByGroup: Object.fromEntries(Object.entries(mix.kcalByGroup).map(([g, kcal]) => [g, Math.round(kcal)])),
          entries: mix.entries,
          entriesClassified: mix.entriesClassified,
          ultraProcessedShare: Math.round(mix.ultraProcessedShare * 100) / 100,
          coverage: Math.round(mix.coverage * 100) / 100,
        },
      }
      : {}),
    // The figures the person set to read a day's totals against; absent for a nutrient with none.
    targets: replica.nutritionTargets(),
    // Which of those are limits to stay under rather than figures to reach.
    limits: replica.nutritionLimits(),
  };
}

export function listFoodLog(replica: Replica, input: FoodLogInput = {}): FoodLogResult {
  const sel = foodLogSelection(replica, input);
  const { range, filteredBy, ...rest } = foodLogSummary(replica, sel);
  return {
    range,
    ...(filteredBy ? { filteredBy } : {}),
    entries: sel.entries.map((e: FoodLogEntry) => ({
      id: e.id,
      dayKey: e.dayKey,
      at: e.atISO,
      slot: e.slot ?? undefined,
      label: e.label,
      quantity: e.quantity || undefined,
      grams: e.grams ?? undefined,
      recipeId: e.recipeId ?? undefined,
      savedMeal: e.savedMealName ?? undefined,
      amounts: e.nutrition?.amounts && Object.keys(e.nutrition.amounts).length > 0 ? (e.nutrition.amounts as Record<string, number>) : undefined,
      inAppleHealth: e.healthSampleIds?.length > 0 ? true : undefined,
      heldFromAppleHealth: e.healthHeldUntil ? true : undefined,
      heldUntil: e.healthHeldUntil ?? undefined,
      breakdown: e.nutrition?.breakdown?.length ? e.nutrition.breakdown : undefined,
      nova: (e.nutrition ? entryNovaGroup(e) : null) ?? undefined,
    })),
    ...rest,
  };
}

/** One meal of one day, as `list_food_log` with `byMeal` lists it. */
export interface FoodLogMeal {
  dayKey: string;
  slot: string;
  /** What was logged in it, in the order it was eaten, each name once. */
  foods: string[];
  /** The meal's calories, summed from the entries that stated them. Absent when none did. */
  kcal?: number;
  /** How many of its entries stated no calories, so a low kcal can be read as partly unknown. */
  noKcal?: number;
}

export type FoodLogByMealResult = Omit<FoodLogResult, 'entries'> & {
  /**
   * Each day's meals, breakfast to snack. Only entries filed under a meal and
   * eaten as one (`countsAsMealLog`: water and nutrient-only rows such as a
   * supplement are left out); `unfiled` counts the rest per day.
   */
  meals: FoodLogMeal[];
  unfiled: { dayKey: string; entries: number }[];
};

/**
 * The food log grouped by meal: what someone ate at each meal of each day,
 * without the per-entry figures that make a week of the full listing too large
 * to read in one call. The totals, produce, processing, targets and limits are
 * the full listing's own. Entry ids are not here, so finding one to correct is
 * still the full listing (with `query`).
 */
export function listFoodLogByMeal(replica: Replica, input: FoodLogInput = {}): FoodLogByMealResult {
  const sel = foodLogSelection(replica, input);
  // Lazily: mealLogCoverage reaches the meal plan utils and through them the
  // database, which this module's own importers (and their tests) don't load.
  // The app's own test of "is this a meal", so the grouping can't disagree with
  // the strip or the log nudge about what counts.
  const { countsAsMealLog } = require('../../src/utils/mealLogCoverage') as typeof import('../../src/utils/mealLogCoverage');
  const order = new Map<string, number>(MEAL_SLOTS.map((slot, i) => [slot, i]));
  const meals = new Map<string, FoodLogMeal>();
  const unfiled = new Map<string, number>();
  const sorted = [...sel.entries].sort((a: FoodLogEntry, b: FoodLogEntry) => a.atISO.localeCompare(b.atISO));
  for (const e of sorted as FoodLogEntry[]) {
    if (!countsAsMealLog(e)) {
      unfiled.set(e.dayKey, (unfiled.get(e.dayKey) ?? 0) + 1);
      continue;
    }
    const key = `${e.dayKey}#${e.slot}`;
    const meal = meals.get(key) ?? { dayKey: e.dayKey, slot: e.slot as string, foods: [] };
    const name = e.label.trim();
    if (name && !meal.foods.includes(name)) meal.foods.push(name);
    const kcal = e.nutrition?.amounts?.calorieKcal;
    if (typeof kcal === 'number') meal.kcal = Math.round((meal.kcal ?? 0) + kcal);
    else meal.noKcal = (meal.noKcal ?? 0) + 1;
    meals.set(key, meal);
  }
  return {
    ...foodLogSummary(replica, sel),
    meals: [...meals.values()].sort((a, b) =>
      a.dayKey.localeCompare(b.dayKey) || (order.get(a.slot) ?? 9) - (order.get(b.slot) ?? 9)),
    unfiled: [...unfiled.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dayKey, n]) => ({ dayKey, entries: n })),
  };
}

export interface SerializedMoodLog {
  id: string;
  dayKey: string;
  loggedAt: string;
  /** 1 to 5. Absent when the check-in recorded only symptoms. */
  mood?: number;
  /** How it felt against the previous check-in, when they said: worse, same or better. */
  change?: 'worse' | 'same' | 'better';
  /** `severity` is 1 mild, 2 moderate or 3 severe. `rating` (1 to 10) is there only for a symptom they rated on the slider, and `severity` already follows it. */
  symptoms?: { name: string; severity: string; rating?: number }[];
  contextTags?: string[];
  note?: string;
}

export function listMoodLogs(
  replica: Replica,
  input: LogRangeInput = {}
): { range: DayRange; logs: SerializedMoodLog[]; symptomDetails?: ReturnType<Replica['symptomDetails']> } {
  const range = resolveRange(replica, input);
  const details = replica.symptomDetails();

  return {
    range,
    // The start date, see-a-doctor-by date and note the person gave a symptom
    // as a whole, whatever the range: they describe the symptom, not a day.
    ...(details.length ? { symptomDetails: details } : {}),
    logs: replica.moodLogs(range.from, range.to).map((log: MoodLog) => ({
      id: log.id,
      dayKey: log.dayKey,
      loggedAt: log.loggedAt,
      mood: log.mood ?? undefined,
      change: log.change ?? undefined,
      symptoms: log.symptoms.length
        ? log.symptoms.map(s => ({ name: s.name, severity: String(s.severity), ...(s.rating ? { rating: s.rating } : {}) }))
        : undefined,
      contextTags: log.contextTags.length ? log.contextTags : undefined,
      note: log.note ?? undefined,
    })),
  };
}

export interface SerializedMedicationLog {
  id: string;
  dayKey: string;
  takenAt: string;
  name: string;
  /** The app's own one-line rendering: name, dose, and whether it was as-needed. */
  summary: string;
  amount?: number;
  unit?: string;
  asNeeded?: boolean;
  /** "Ashwagandha 80 mg, L-theanine 200 mg": the ingredients outside the nutrient list this dose took, per the supplement's label. */
  otherIngredients?: string;
  /** A follow-up the person asked the app to make after this dose: when it is due and how they answered (null until they do). */
  checkIn?: { dueAt: string; answer: 'better' | 'same' | 'worse' | null };
}

export interface SerializedTemplate {
  id: string;
  name: string;
  category?: string;
  container: string;
  items: number;
  groups?: string[];
  /** Choice questions by name, since those are the ones an item can be gated on. */
  questions?: { name: string; kind: string; options?: string[] }[];
  scheduled?: string;
  anchorsAreAway?: boolean;
  /** A run that makes a project makes a list. */
  list?: boolean;
}

/**
 * Templates, shallow.
 *
 * Exists as much for writing as for reading: `create_template` can nest one
 * template inside another by name, and a caller cannot name what it cannot see.
 * Item *contents* are left out on purpose — a list of twenty templates with
 * every field of every item is most of a database, and what a caller needs from
 * this is the name to reference and the questions it could condition on.
 */
export function listTemplates(replica: Replica): SerializedTemplate[] {
  return replica.templates().map(t => ({
    id: t.id,
    name: t.name,
    category: t.category ?? undefined,
    container: t.applyContainer,
    items: t.items.length,
    groups: t.itemGroups.length ? t.itemGroups.map(g => g.title) : undefined,
    questions: t.questions.length
      ? t.questions.map(q => ({
          name: q.name,
          kind: q.kind,
          options: q.options.length ? q.options : undefined,
        }))
      : undefined,
    scheduled: t.schedule ? t.schedule.frequency : undefined,
    anchorsAreAway: t.anchorsAreAway ? true : undefined,
    list: t.list ? true : undefined,
  }));
}

export interface CreateTemplateResult {
  id: string;
  name: string;
  items: number;
  groups: number;
  questions: number;
  scheduled: boolean;
  /** What get_template would now report, for a follow-up edit's expectedVersion. */
  version: string;
  /** Legal but probably unintended (templateWarnings). Fix them or tell the person why not. */
  warnings?: string[];
  /** update_template only: what the edit changed, in plain words. */
  changes?: string[];
}

function templateResult(replica: Replica, built: TaskTemplate): CreateTemplateResult {
  const warnings = templateWarnings(built, replica.categories().map(c => c.name));
  return {
    id: built.id,
    name: built.name,
    items: built.items.length,
    groups: built.itemGroups.length,
    questions: built.questions.length,
    scheduled: built.schedule !== null,
    version: templateVersion(built),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/**
 * Build a whole template from one plan.
 *
 * The validation is `validateTemplatePlan` and it runs inside
 * `replica.createTemplate`, which throws with every problem at once rather than
 * writing a partial template. That is the shape worth keeping: a half-built
 * template is worse than none, because it looks finished in the user's list.
 */
export function createTemplate(replica: Replica, plan: TemplatePlan): CreateTemplateResult {
  return templateResult(replica, replica.createTemplate(plan));
}

/**
 * Create a task, and hand back what it actually became.
 *
 * The result is the serialized task rather than an id, because the app fills
 * things the caller did not ask for — a category from `newTaskDefaults`, a
 * time-of-day segment from that category, a title the rules rewrote — and a
 * caller that cannot see those cannot tell the user what it made.
 */
/**
 * The fields that file a task somewhere, so `create_task`'s `inbox` refuses them:
 * each takes it out of the Inbox (`isInboxTask`) onto another list.
 */
const INBOX_FILING_FIELDS = [
  'category', 'newCategory', 'projectId', 'parentId', 'tags', 'dueDate', 'dueDaysFromEvent', 'dueEndOfMonthAfterEvent',
  'deadline', 'deadlineDaysFromEvent', 'deadlineEndOfMonthAfterEvent', 'deadlineRule', 'deadlineTime', 'deferUntil',
  'timeSegments', 'window', 'reminderTime', 'reminderRule', 'priority', 'waitsOn', 'habit', 'weatherWait',
] as const;

/** The filing fields `input` names with a value that files it (an empty list, null, 0 and habit "do" don't). */
export function inboxFilingFields(input: Record<string, unknown>): string[] {
  return INBOX_FILING_FIELDS.filter(k => {
    const v = input[k];
    if (v === undefined || v === null || v === false || v === 0) return false;
    if (Array.isArray(v)) return v.length > 0;
    return !(k === 'habit' && v === 'do');
  });
}

export function createTask(replica: Replica, input: TaskFieldsInput & { parentId?: string | null; inbox?: boolean }): GetTaskResult {
  const { parentId, inbox, ...fields } = input;
  if (inbox) {
    const filing = inboxFilingFields(input as Record<string, unknown>);
    if (filing.length > 0) {
      throw new Error(`inbox puts the task in the Inbox, which holds only tasks nothing has filed yet, so it can't also take ${filing.join(', ')}. Leave ${filing.length === 1 ? 'it' : 'them'} out, or create the task without inbox.`);
    }
  }
  if (parentId && !replica.taskById(parentId)) throw new Error(`${replica.missingTask(parentId)} So it can't take a subtask.`);
  const patch = replica.taskPatch(fields, null, !!parentId, { inbox });
  const task = replica.createTask({ ...patch, ...(parentId ? { parentId } : {}) }, { inbox });
  // The app's own default for a weekly target set up midweek: fewer that first
  // week (see firstWeekPatch). Only on create; an existing weekly target's
  // week is already running.
  if (fields.target?.per === 'week' && fields.target.firstWeek !== 'full') replica.scaleFirstWeek(task.id);
  return getTask(replica, task.id)!;
}

export interface UpdateTaskResult extends GetTaskResult {
  /**
   * How many later dates of the same dated series took the edit too. The app's
   * editor applies a content edit to "this and later dates" by default, and
   * this does the same, so a caller should say so rather than report one task.
   */
  alsoUpdatedLaterDates?: number;
  /**
   * Set when the task's deadline was worked out from its date by a rule
   * (`deadlineRule` on get_task) and this edit wrote a fixed deadline, which
   * drops the rule the way the editor's "Fixed date" does. Said rather than
   * left to be noticed, since the rule would otherwise have kept recomputing
   * the deadline on every occurrence.
   */
  deadlineRuleCleared?: string;
  /**
   * The title of the repeating task whose follow-up rule took this edit too,
   * set only when `futureFollowUps` was passed and the rule was live. Said so a
   * caller can tell the person the next follow-up task will start from it.
   */
  followUpRuleUpdated?: string;
}

/**
 * Edit a task. Only the fields named change; `null` clears a field that can be
 * empty. The result is the task in full, the same shape `get_task` returns, so
 * a caller can check what the rules made of the edit.
 */
export function updateTask(
  replica: Replica,
  id: string,
  input: TaskFieldsInput,
  options?: { futureFollowUps?: boolean },
): UpdateTaskResult {
  const current = replica.taskById(id);
  if (!current) throw new Error(replica.missingTask(id));
  const patch = replica.taskPatch(input, current, !!current.parentId);
  if (Object.keys(patch).length === 0) throw new Error('Nothing to change: name at least one field.');
  const ruleCleared = hasRelativeDeadline(current) && 'deadline' in patch && patch.deadlineOffsetDays === null && patch.deadlineMonthDay === null;
  // A weekly target set up partway through a week gets the app's smaller first
  // week, as createTask gives one. create_task takes no target (it is set here
  // on the new task), so this is where a new target starts, not only an edit.
  const startsWeeklyTarget = input.target?.per === 'week' && input.target.firstWeek !== 'full' && current.targetCount == null;
  const { alsoUpdated, followUpRule } = replica.updateTask(id, patch, options);
  if (startsWeeklyTarget) replica.scaleFirstWeek(id);
  return {
    ...getTask(replica, id)!,
    ...(alsoUpdated > 0 ? { alsoUpdatedLaterDates: alsoUpdated } : {}),
    ...(followUpRule ? { followUpRuleUpdated: followUpRule.after.title } : {}),
    ...(ruleCleared
      ? {
          deadlineRuleCleared: patch.deadline
            ? 'The deadline used to be worked out from the date on every occurrence; it is now the fixed date given, and later occurrences will not get one unless the rule is set again in the app.'
            : 'The deadline used to be worked out from the date on every occurrence; clearing it also dropped that rule, so later occurrences get no deadline either.',
        }
      : {}),
  };
}

export interface CompleteTaskResult {
  completed: SerializedTask;
  /**
   * What the completion produced, in words rather than as rows.
   *
   * A completion is the one write here whose visible effect is mostly on
   * *other* rows: a recurring task reappears on its next date, a chain moves
   * to its next step, a dated series lays out next month, and every Nth
   * practice earns a separate task. A caller told only "completed: true"
   * would report that a daily task is done for good.
   */
  spawned: string[];
  /** The successor, where one was created, so a caller can say when it lands. */
  nextTask: SerializedTask | null;
  /** True when the task named a medication and a dose was recorded. */
  loggedDose: boolean;
}

/**
 * Complete a task, and say what that did beyond the row itself.
 *
 * The refusals are the interesting half and both are deliberate: a task that
 * cannot be completed (a negative habit, a recurrence not yet due) says so
 * rather than being quietly ignored the way the store's early `return` does,
 * and a task that asks a question with no answer given is sent back for one
 * (see `deliverableAsk.ts`).
 */
export function completeTask(
  replica: Replica,
  id: string,
  options?: { deliverableValue?: string | null; completedAt?: string; why?: string; revisitIf?: string },
): CompleteTaskResult {
  const { why, revisitIf, ...rest } = options ?? {};
  // A bare date is the day at local noon, as set_completion_date reads one, not
  // UTC midnight (the evening before in New York), and a time later than now is
  // refused: it was stored as written, and a recurring task's next occurrence
  // was then dated off a completion in the future.
  const completedAt = rest.completedAt ? pastAtFrom(rest.completedAt).toISOString() : undefined;
  // Reasoning only means something next to an answer; `in` keeps the
  // "was an answer sent at all" test the refusal makes intact.
  const result = replica.completeTask(id, options === undefined ? undefined : {
    ...rest,
    ...(completedAt !== undefined ? { completedAt } : {}),
    ...(why !== undefined || revisitIf !== undefined
      ? { deliverableReasoning: { why: why ?? null, revisitIf: revisitIf ?? null } }
      : {}),
  });
  const spawned: string[] = [];
  if (result.nextTask) {
    const when = result.nextTask.dueDate
      ? `due ${replica.dayKeyOf(result.nextTask.dueDate)}`
      : 'with no date';
    spawned.push(`The next occurrence was created, ${when}.`);
  }
  if (result.followUpTask) {
    spawned.push(`This completion earned the follow-up task "${result.followUpTask.title}".`);
  }
  if (result.rolledOver.length > 0) {
    spawned.push(`The last date of the series was completed, so the next set of ${result.rolledOver.length} was created.`);
  }
  if (result.loggedDose) spawned.push('A dose was recorded in the medication log.');
  if (result.loggedMeal) {
    spawned.push(`"${result.loggedMeal.name}" was logged in the food log${result.loggedMeal.foods > 1 ? ` (${result.loggedMeal.foods} foods)` : ''}.`);
  }
  if (result.unloggedMeal) {
    spawned.push(`Its saved meal "${result.unloggedMeal.name}" was not logged, because one of its foods is an either/or. Ask which they had, then log it with log_saved_meal (id ${result.unloggedMeal.id}).`);
  }
  if (result.supplyOrder) {
    const { title, ordered } = result.supplyOrder;
    spawned.push(ordered !== null
      ? `${ordered} are on order for "${title}". They count as in stock once the person says they arrived.`
      : `No number was given, so nothing is on order for "${title}", and the app won't ask again until its supply changes.`);
  }
  if (result.caughtUpWith.length > 0) spawned.push(`It was added to the history of ${result.caughtUpWith.join(' and ')}.`);
  if (result.awayDates) {
    const { project, awayStart, awayEnd } = result.awayDates;
    spawned.push(`The answer set the Leaving date of "${project}" to ${replica.dayKeyOf(awayStart)}${awayEnd ? `, and Coming back to ${replica.dayKeyOf(awayEnd)}` : ''}.`);
  }
  if (result.projectCompleted !== null) spawned.push(`That was the last task in "${result.projectCompleted}", so the project was marked complete.`);
  return {
    completed: serializeTasks(replica, [result.completed])[0],
    spawned,
    nextTask: result.nextTask ? serializeTasks(replica, [result.nextTask])[0] : null,
    loggedDose: result.loggedDose,
  };
}

/**
 * Close a task as done by somebody else. The person has to have said so: it
 * leaves no coins and no streak change, so claiming it on their behalf would
 * quietly write a record of something nobody told you about.
 */
export function markDoneByOther(replica: Replica, id: string): CompleteTaskResult {
  const result = replica.markDoneByOther(id);
  const spawned = ['Recorded as done by someone else: no coins, and its streak was left as it was.'];
  if (result.nextTask) {
    const when = result.nextTask.dueDate ? `due ${replica.dayKeyOf(result.nextTask.dueDate)}` : 'with no date';
    spawned.push(`The next occurrence was created, ${when}.`);
  }
  return {
    completed: serializeTasks(replica, [result.completed])[0],
    spawned,
    nextTask: result.nextTask ? serializeTasks(replica, [result.nextTask])[0] : null,
    loggedDose: false,
  };
}

/**
 * Move a task to a date, or clear its date.
 *
 * The result is the whole task because the field that changed is not
 * predictable from the request: pushing a recurring task out writes
 * `deferUntil` and leaves `dueDate` alone, which is the opposite of what a
 * caller would assume from asking for a date. See `Replica.deferTask`.
 */
export interface GroceryWriteResult {
  item: SerializedGroceryItem;
  /**
   * What actually happened, in words.
   *
   * An add is three different events wearing one name — a shelf item minted, a
   * known one put back in the trolley, a name already in the trolley touched —
   * and a caller told only "ok" would report the wrong one. It matters most in
   * the case that looks like a no-op: re-adding something already on the list
   * deliberately leaves its tick alone, and that is worth saying rather than
   * letting it read as a failed write.
   */
  outcome: string;
}

export function addGroceryItem(
  replica: Replica,
  name: string,
  opts?: { quantity?: string | null; note?: string | null; listId?: string | null; inCart?: boolean; catalogOnly?: boolean; kindOf?: string | null },
): GroceryWriteResult {
  const { inCart, catalogOnly, kindOf, ...addOpts } = opts ?? {};
  // A catalog row on no list, for something the person wants known (a kind of
  // salt) without it being something to buy. Not the pantry add either, which
  // would say they have it.
  if (catalogOnly) {
    if (inCart) throw new Error('catalogOnly puts nothing on a list, so it cannot be combined with inCart.');
    if (addOpts.quantity || addOpts.note || addOpts.listId) {
      throw new Error('catalogOnly puts nothing on a list, so quantity, note and list have nothing to attach to. Leave them out, or leave catalogOnly out to put the item on a list.');
    }
    const { item: created, isNew } = replica.createCatalogItem(name);
    // The same write update_grocery_item makes, so a kind filed here is
    // recorded and undone exactly as one filed there.
    const kinded = kindOf !== undefined ? updateGroceryItem(replica, { id: created.id, kindOf }) : null;
    const item = replica.groceryItems().find(i => i.id === created.id) ?? created;
    const base = isNew
      ? `Added "${item.name}" to the catalog, filed under ${item.aisle}. It is on no list and not marked as in the pantry.`
      : `"${item.name}" was already in the catalog, so it was left as it was.`;
    const kind = kinded && kinded.changed.length > 0 ? ` It is now ${kinded.changed.join(', ')}.` : '';
    return { item: serializeWithHome(replica, item, null), outcome: base + kind };
  }
  if (kindOf !== undefined) throw new Error('kindOf is only taken with catalogOnly. For an item on the list, set it with update_grocery_item.');
  const { item, isNew, wasOnList } = replica.addGroceryItem(name, addOpts);
  // Something that came home without being listed: the same two writes the
  // app's "Add to cart" makes (`addToCartMany`), so the trip can record it and
  // it gets a price row. Ticks a row already on the list too, which is the one
  // case a plain add leaves alone.
  if (inCart) {
    const ticked = replica.setGroceryChecked(item.id, true, addOpts.listId ?? null);
    const how = isNew
      ? `Added "${item.name}" to the list, filed under ${item.aisle}, and checked it off.`
      : wasOnList
        ? `"${item.name}" was already on the list, so it was checked off.`
        : `"${item.name}" was already in the catalog, so it went back on the list with the aisle and history it already had, and was checked off.`;
    return { item: serializeWithHome(replica, ticked, addOpts.listId ?? null), outcome: how };
  }
  const outcome = isNew
    ? `Added "${item.name}" to the list, filed under ${item.aisle}.`
    : wasOnList
      ? `"${item.name}" was already on the list, so nothing moved. Its tick and its place in the aisle order are untouched.`
      : `"${item.name}" was already in the catalog, so it went back on the list with the aisle and history it already had.`;
  return { item: serializeWithHome(replica, item, opts?.listId ?? null), outcome };
}

export function setGroceryChecked(replica: Replica, id: string, checked: boolean, listId: string | null = null): GroceryWriteResult {
  const item = replica.setGroceryChecked(id, checked, listId);
  return {
    item: serializeWithHome(replica, item, listId),
    outcome: checked ? `Checked "${item.name}" off.` : `Un-checked "${item.name}".`,
  };
}

export function setGroceryPinned(replica: Replica, id: string, pinned: boolean, listId: string | null = null): GroceryWriteResult {
  const item = replica.setGroceryPinned(id, pinned, listId);
  return {
    item: serializeWithHome(replica, item, listId),
    outcome: pinned ? `Pinned "${item.name}" for this trip.` : `Unpinned "${item.name}".`,
  };
}

export function removeFromGroceryList(replica: Replica, id: string, listId: string | null = null): GroceryWriteResult {
  const item = replica.removeFromGroceryList(id, listId);
  return {
    item: serializeWithHome(replica, item, listId),
    // Worth saying, because "remove" reads as a delete and this is not one.
    outcome: `Took "${item.name}" off the list. It stays in the catalog with everything recorded on it, so adding it again brings its aisle and history back.`,
  };
}

export function deferTask(replica: Replica, id: string, date: string | null): SerializedTask {
  const parsed = date === null ? null : new Date(localDateInput(date));
  if (parsed !== null && Number.isNaN(parsed.getTime())) {
    throw new Error(`"${date}" is not a date I can read. Use an ISO date like 2026-03-14.`);
  }
  return serializeTasks(replica, [replica.deferTask(id, parsed)])[0];
}

/** Correct an answer already recorded, or the reasoning given with it. The result is the task as get_task shows it. */
export function updateAnswer(replica: Replica, id: string, edit: AnswerEdit): GetTaskResult {
  if (edit.answer === undefined && edit.why === undefined && edit.revisitIf === undefined) {
    throw new Error('Nothing to change: give answer, why or revisitIf.');
  }
  replica.updateAnswer(id, edit);
  return getTask(replica, id)!;
}

export function archiveTask(replica: Replica, id: string, archived: boolean): SerializedTask & { archived: boolean } {
  const task = replica.setTaskArchived(id, archived);
  return { ...serializeTasks(replica, [task])[0], archived: task.archived };
}

export function listMedicationLogs(
  replica: Replica,
  input: LogRangeInput = {}
): { range: DayRange; logs: SerializedMedicationLog[]; limitsAndSupply: MedicationSettingsView[] } {
  const range = resolveRange(replica, input);

  return {
    range,
    // The limits and supply counts the person set, whatever the range: they
    // are standing settings, not entries in it.
    limitsAndSupply: replica.medicationSettings(),
    logs: replica.medicationLogs(range.from, range.to).map((log: MedicationLog) => ({
      id: log.id,
      dayKey: log.dayKey,
      takenAt: log.takenAt,
      name: log.name,
      summary: replica.medicationSummary(log),
      amount: log.amount ?? undefined,
      unit: log.unit ?? undefined,
      ...(log.strength ? { eachContained: `${log.strength.amount} ${log.strength.unit}` } : {}),
      asNeeded: log.asNeeded ? true : undefined,
      otherIngredients: replica.medicationIngredients(log) ?? undefined,
      checkIn: replica.medicationCheckIn(log) ?? undefined,
    })),
  };
}

/** Every template checked at once (templateLibrary.ts). Read-only. */
export function templateLibraryCheck(replica: Replica): LibraryCheck {
  return checkTemplateLibrary(replica.templates(), replica.categories().map(c => c.name));
}

/** One template as the plan that would recreate it, or null when none matches. */
export function getTemplate(replica: Replica, ref: string) {
  const found = resolveRef(ref, replica.templates());
  if (found.length > 1) throw new Error(`"${ref}" names ${found.length} templates. Use an id.`);
  return found[0] ? { ...templateToPlan(found[0]), version: templateVersion(found[0]) } : null;
}

/**
 * Apply an edit to a template. See `Replica.updateTemplate` for the rules.
 * `changes` is what the preview an edit is confirmed from shows the person.
 */
export function updateTemplate(replica: Replica, ref: string, patch: TemplatePatch, expectedVersion?: string): CreateTemplateResult {
  const found = resolveRef(ref, replica.templates());
  const before = found.length === 1 ? found[0] : undefined;
  const built = replica.updateTemplate(ref, patch, expectedVersion);
  const changes = before ? describeTemplateChanges(before, built) : [];
  return { ...templateResult(replica, built), changes: changes.length > 0 ? changes : ['Nothing would change.'] };
}

export interface DeleteTemplateResult {
  deleted: { id: string; name: string; items: number };
  /** Templates that nested it. Each now has an item whose reference is broken. */
  nestedIn: string[];
  /** Open tasks that run it from their row (`templateId`). Each now shows "Template deleted" until the link is removed or points at another template. */
  linkedTasks: { id: string; title: string }[];
}

/** Delete a template. Not undoable from here, so the write tool previews it first. */
export function deleteTemplate(replica: Replica, ref: string): DeleteTemplateResult {
  const found = replica.templates().find(t => t.id === ref || t.name === ref);
  const linkedTasks = found
    ? replica.tasks()
        .filter(t => t.templateId === found.id && !t.completed && !t.archived)
        .map(t => ({ id: t.id, title: t.title }))
    : [];
  const { template, nestedIn } = replica.deleteTemplate(ref);
  return { deleted: { id: template.id, name: template.name, items: template.items.length }, nestedIn, linkedTasks };
}

/** The templates in their new order, as the template list shows them. */
export function reorderTemplates(replica: Replica, ids: string[]): { id: string; name: string }[] {
  return replica.reorderTemplates(ids).map(t => ({ id: t.id, name: t.name }));
}

export interface ReopenTaskResult {
  task: ReturnType<typeof serializeTasks>[number];
  /** What the reopen took back with it, in words. */
  tookBack: string[];
}

/** Reopen a completed task. The refusals (device state it cannot undo) come from the replica. */
export function reopenTask(replica: Replica, id: string): ReopenTaskResult {
  const { task, removed, foodRemoved, projectReopened } = replica.reopenTask(id);
  const tookBack: string[] = [];
  const top = removed.filter(r => !r.parentId);
  if (top.length > 0) tookBack.push(`Removed the ${top.length === 1 ? 'occurrence' : `${top.length} occurrences`} its completion created.`);
  if (foodRemoved.length > 0) tookBack.push(`Removed the food its completion logged: ${foodRemoved.join(', ')}.`);
  if (projectReopened !== null) tookBack.push(`Reopened the project "${projectReopened}", which its completion had finished.`);
  return { task: serializeTasks(replica, [task])[0], tookBack };
}

export interface ApplyTemplateInput {
  runName?: string;
  startDate?: string;
  endDate?: string;
  answers?: Record<string, string>;
  include?: string[];
  leaveOut?: string[];
  projectId?: string;
  draft?: boolean;
}

export interface ApplyTemplateResult {
  created: {
    id: string;
    title: string;
    dueDate?: string;
    deferUntil?: string;
    deadline?: string;
    reminderTime?: string;
    subtasks?: string[];
  }[];
  /** What the run put them in, when the template makes a stack, project or parent task. */
  container?: { kind: string; id: string; name: string };
  /** Offered items the run did not create, with why. Their itemIds go in include. */
  leftOut?: { itemId: string; title: string; why: string }[];
  /** Blanks that had no value and were dropped from the text. Answer them, or set runName for {run}. */
  unfilledBlanks?: string[];
  /** Nested templates that no longer exist, so nothing came from them. */
  brokenRefs?: string[];
}

/** A bare YYYY-MM-DD as that local day. Never via toISOString, which is UTC. */
function localDay(value: string | undefined, field: string): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`${field} must be YYYY-MM-DD.`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Run a template. See `Replica.applyTemplate`. */
export function applyTemplate(replica: Replica, ref: string, input: ApplyTemplateInput): ApplyTemplateResult {
  const start = localDay(input.startDate, 'startDate');
  const end = localDay(input.endDate, 'endDate');
  if (start && end && end < start) throw new Error('endDate is before startDate.');
  const result = replica.applyTemplate(ref, {
    runName: input.runName,
    start,
    end,
    answers: input.answers,
    include: input.include,
    leaveOut: input.leaveOut,
    projectId: input.projectId,
    draft: input.draft,
  });
  // The preview of a run is this result with its ids removed, so it says
  // everything a person would check before saying yes: the dates, what each
  // task carries, and what the run is about to skip.
  const all = replica.tasks();
  return {
    created: result.tasks.map(t => {
      const subtasks = all.filter(x => x.parentId === t.id).map(x => x.title);
      return {
        id: t.id,
        title: t.title,
        // The person's own day (the process runs in their zone, timeZone.ts),
        // never cut out of the UTC string: noon there is the day before in UTC
        // anywhere past UTC+12.
        ...(t.dueDate ? { dueDate: format(new Date(t.dueDate), 'yyyy-MM-dd') } : {}),
        ...(t.deferUntil ? { deferUntil: format(new Date(t.deferUntil), 'yyyy-MM-dd') } : {}),
        ...(t.deadline ? { deadline: format(new Date(t.deadline), 'yyyy-MM-dd') } : {}),
        ...(t.reminderTime ? { reminderTime: t.reminderTime } : {}),
        ...(subtasks.length > 0 ? { subtasks } : {}),
      };
    }),
    ...(result.container ? { container: result.container } : {}),
    ...(result.leftOut.length > 0 ? { leftOut: result.leftOut } : {}),
    ...(result.unfilledBlanks.length > 0 ? { unfilledBlanks: result.unfilledBlanks } : {}),
    ...(result.brokenRefs.length > 0 ? { brokenRefs: result.brokenRefs } : {}),
  };
}
