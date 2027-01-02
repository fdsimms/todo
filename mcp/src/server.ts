/**
 * The MCP server: SDK wiring, an HTTP listener, and nothing else.
 *
 * **Every decision worth testing lives somewhere other than this file.** The
 * lenses are in tools.ts, the projection in serialize.ts, the token check in
 * auth.ts, the db layer in replica.ts, and all four run under the repo's own
 * jest. What is left here is the part that cannot: the SDK's transport, an
 * Express app, and the mapping between the two. It is the one file in `mcp/`
 * excluded from the root `tsc --noEmit` (see the root tsconfig.json), because
 * it is the one file importing packages that only exist in `mcp/node_modules`.
 *
 * Keep it that way. A conditional that ends up in here is a conditional nothing
 * in CI is looking at.
 *
 * Transport is Streamable HTTP rather than stdio because the destination is a
 * hosted server that Claude reaches over the internet — a stdio server is
 * launched as a subprocess by a desktop client and can never be reached from a
 * phone. docs/arch/mcp-server.md has the reasoning.
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import { McpServer, type RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import type { OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import {
  CustomOAuthError,
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidRequestError,
  InvalidTargetError,
  InvalidTokenError,
  type OAuthError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';

import { authorize, bearerToken, scopeFor, type AuthScope } from './auth';
import { clientAddress, onFly } from './clientAddress';
import { oauthConfigProblem, openOAuthStore, redirectProblem, OAuthRefusal, SCOPE_READ, SCOPE_WRITE, type OAuthClient, type OAuthStore } from './oauth';
import { installExpoSqliteShim, openReplica, type Replica } from './replica';
import { openSyncStore, DEFAULT_RETENTION_DAYS, type SyncStore } from './syncStore';
import { pcStatus, PcStatusRefusal } from './pcStatus';
import { createPrivateLogs, isPrivateLogKind, type PrivateLogs } from './privateLogs';
import type { ShimDatabase } from './expoSqliteShim';
import type { PrivateLogKind } from '../../src/db/syncTracking';
import { createSyncGate, READ_WAIT_MS, WRITE_WAIT_MS, type SyncGate } from './syncGate';
import { createTimingLog, noteWait, MAX_TIMINGS } from './timings';
import {
  DEFAULT_LOG_DAYS,
  MAX_LOG_DAYS,
  TASK_VIEWS,
  getTask,
  taskNotFound,
  listFoodLog,
  listFoodLogByMeal,
  listGroceryItems,
  listMedicationLogs,
  listMoodLogs,
  createTask,
  updateTask,
  createTemplate,
  applyTemplate,
  deleteTemplate,
  getTemplate,
  reopenTask,
  updateTemplate,
  templateLibraryCheck,
  completeTask,
  markDoneByOther,
  updateAnswer,
  deferTask,
  archiveTask,
  addGroceryItem,
  setGroceryChecked,
  setGroceryPinned,
  removeFromGroceryList,
  listProjects,
  listCategories,
  listTasks,
  listTemplates,
  searchTasks,
} from './tools';
import {
  DELIVERABLE_KINDS,
  REPEAT_EVERY,
  STEP_QUESTION_KINDS,
  TIME_SEGMENTS,
  type RepeatEvery,
  type TaskFieldsInput,
} from './taskFields';
import type { DeliverableKind, ExerciseEquipment, ExerciseKind, MealSlot, MuscleGroup, SectionColor, TimeOfDay } from '../../src/types';
import { assignToStack, createStack, deleteStack, listStacks, updateStack } from './stackTools';
import { claimReward, createReward, createUnlock, deleteReward, deleteUnlock, getRewards, markMissed, setBounty, setKeptUndone, setRewardGoal, setSlip, setUnlockPlay, unclaimReward, updateReward, updateUnlock } from './rewardTools';
import { addProjectSteps, createProject, deleteProject, getProject, nextInProject, saveProjectAsTemplate, saveProjectCategory, startFreshProject, updateProject, type CreateProjectInput, type ProjectPlanStepInput } from './projectTools';
import { addChoiceToList, addIngredientsToList, clearGroceryList, createGroceryList, deleteGroceryItem, deleteGroceryList, finishGroceryTrip, getGroceryItem, grocerySetup, importReceipt, markUnavailable, matchReceipt, catalogAudit, listBrands, mergeGroceryItems, mergeGroceryItemsMany, updateGroceryItems, renameBrand, renameBrands, renameGroceryList, resolveList, saveAisle, saveGroceryBox, saveStore, setNutritionPanels, setShoppingTrip, settleChoice, swapForSubstitute, updateGroceryItem, updateStore } from './groceryTools';
import { PANTRY_FILTERS, addToPantry, answerPantryReview, getPantryItem, listPantry, logLeftover, pantryReview, deleteLeftover, splitLeftover, updateLeftover, updatePantryBox, updatePantryItem, useUpRecipes } from './pantryTools';
import { deleteCookbook, listCookbooks, logCookTime, mergeCookbooks, updateCookbook } from './recipeTools';
import { lintRecipes } from './recipeLint';
import { DEFAULT_PLAN_DAYS, MAX_PLAN_DAYS, MEAL_SLOTS as KITCHEN_MEAL_SLOTS, addToWeekPool, copyMeals, getRecipe, listMealPlan, listRecipes, placePoolMeal, planMeal, removeMeal, removePoolMeal, saveMealAsRecipe, setMealCooked, setMealSkipped, updateMeal } from './kitchenTools';
import { DEFAULT_BIRTHDAY_DAYS, MAX_BIRTHDAY_DAYS, addPersonHistory, addPersonNote, createPerson, deletePerson, deletePersonNote, savePersonGroup, updatePerson, updatePersonNote, getPerson, listPeople, upcomingBirthdays } from './peopleTools';
import { appLinks, appSiteAssociation, appUrlForOpenPath, openPage } from './appLinks';
import { ANCHORS, CONTAINERS, QUESTION_KINDS, QUESTION_SOURCES, SCHEDULE_FREQUENCIES } from './templatePlan';
import { DEFAULT_AGENDA_DAYS, DEFAULT_HISTORY_DAYS, DEFAULT_MIN_PUSHES, DEFAULT_STALE_DAYS, MAX_AGENDA_DAYS, completionHistory, getAgenda, getOverview, reviewTasks } from './insightTools';
import { DEFAULT_HELP_LIMIT, appHelp } from './helpTools';
import { DEFAULT_SUGGESTION_LIMIT, unusedFeatures } from './adoptionTools';
import { SERVER_INSTRUCTIONS } from './instructions';
import { annotationsFor } from './toolAnnotations';
import { unknownArgsProblem } from './unknownArgs';
import { createConfirmTokens, describeEffects, pinNow, previewAgain, withBatchId, type ConfirmTokens } from './confirmWrites';
import { confirmByElicitation } from './elicitConfirm';
import type { AgentLedgerEntry } from './agentLedger';
import { PROMPTS } from './prompts';
import { SKILLS, SKILLS_BY_NAME, skillCatalog, skillDocument, skillUri } from './skills';
import { forget, remember } from './memoryTools';
import { deleteRule, listAutomations, saveRule, setAutomation, RULE_TYPES } from './automationTools';
import { createCategory, deleteCategory, updateCategory } from './categoryTools';
import { REORDER_KINDS, reorder } from './reorderTools';
import { cancelCalendarRequest, changeCalendarEvent, listCalendarRequests, proposeAlarm, proposeTaskDeviceAction, requestCalendarEvent, WEEKDAYS } from './calendarTools';
import { markFoodDay, ESTIMATE_KEY_LIST, NUTRIENT_KEY_LIST, atFrom, pastAtFrom, deleteSavedMeal, duplicateFoodEntry, listSavedMeals, logRecipe, logSavedMeal, moveFoodEntry, saveMeal, saveMealFromEntries, setNutritionTargets, renameMedication, renameMoodTag, setMedicationArchived, addMedication, removeMedication, setMedicationProfile, setMedicationLimit, setMedicationSupply, logFood, logMedication, setSupplementNutrients, logMood, setSymptomDetails, logWater, updateRecipe, patchRecipe, deleteRecipe, updateFoodEntry, refreshDishEntry, deleteFoodEntry, updateMoodLog, deleteMoodLog, updateMedicationLog, deleteMedicationLog, saveRecipe } from './logTools';
import { listErrors, MAX_ERRORS } from './errorTools';
import { storageReport } from './storageTools';
import { DEFAULT_PATTERN_DAYS, focusHistory, habitPatterns, moodInsights } from './patternTools';
import { addMilestone, deleteMilestone, listMilestones, updateMilestone } from './milestoneTools';
import { addExperiment, deleteExperiment, listExperiments, planExperiment, startExperiment, stopExperiment, updateExperiment } from './experimentTools';
import { addCookware, deleteCookware, listCookware, updateCookware } from './cookwareTools';
import { listCopyFlags, resolveCopyFlag } from './copyFlagTools';
import { AUDIT_BATCH_MAX, auditFindings, closeAuditFindings, createAuditStore, listAudits, nextAuditBatch, recordAudit, type AuditStore } from './contentAudits';
import { DEFAULT_FAST_LIMIT, MAX_FAST_LIMIT, listFasts } from './fastTools';
import {
  DEFAULT_EXERCISE_LIMIT, MAX_EXERCISE_LIMIT, deleteGym, deleteProgram, deleteRoutine, deleteRoutineGroup, deleteWorkout, exerciseHistory, listExercises, createExercise, updateExercise,
  listWorkouts, logWorkout, nextWorkout, routineHistoryOut, restoreRoutineVersionOut, copyRoutineVersionOut, mergeRoutinesOut,
  programHistoryOut, restoreProgramVersionOut, saveGym, saveProgram, saveRoutine, saveRoutineGroup, updateWorkout, scaleWorkoutWeights,
} from './workoutTools';
import { EXERCISE_EQUIPMENT, EXERCISE_KINDS, MUSCLE_GROUPS } from '../../src/utils/workoutData';
import { deleteJournalEntry, listJournalEntries, logJournalEntry, searchJournalEntries, updateJournalEntry } from './journalTools';
import { setVacationMode } from './vacationTools';
import { withLogSyncNote } from './logSync';
import { getSettings, updateSettings } from './settingsTools';
import { SETTINGS_SPEC } from './settingsSpec';
import { MAX_DELETE, deleteTag, deleteTasks, duplicateTask, renameTag, setCompletionDate, setTaskDates, skipOccurrence, unlogTargetUnit } from './taskTools';
import { MAX_BATCH, MAX_QUICK_ADD, batchUpdateTasks, planDay, quickAdd, rebalanceWeek, type BatchChange } from './agentTools';
import { SERVER_ICONS } from './serverIcon';
import { SECTION_COLORS } from '../../src/utils/sectionColor';
import { CATEGORY_ICONS } from '../../src/utils/categoryIcons';
import type { BeatIconName } from '../../src/utils/beatIcon';
import { HELD_RELEASE_WORDS } from '../../src/utils/foodHold';
import { ESTIMATE_FIELD_MAX_LENGTH } from '../../src/utils/nutritionEstimate';
import { generateId } from '../../src/utils/id';

const COOKWARE_TYPE = z.enum(['Pots', 'Pans', 'Baking', 'Bowls', 'Mixing bowls', 'Plates', 'Glasses', 'Other']);

/** `YYYY-MM-DD`, the shape every day-keyed table stores and sorts on. */
// A rotation member: a name, or a name with how many times a week.
const rotationMemberSchema = z.union([
  z.string().min(1),
  z.object({
    title: z.string().min(1),
    timesPerWeek: z.number().int().min(1).max(7).optional(),
    workoutRoutineId: z.string().nullable().optional().describe('A routine from list_workouts this member starts from its pill; finishing it logs the member. null removes the link.'),
    workoutProgramId: z.string().nullable().optional().describe('A program whose next routine this member starts. A member names a routine or a program, not both. null removes the link.'),
  }),
]);
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD.');

const logRange = {
  days: z.number().int().positive().max(MAX_LOG_DAYS).optional(),
  from: dayKey.optional(),
  to: dayKey.optional(),
};

const PORT = Number(process.env.PORT ?? 8787);

/**
 * How long a replica may answer without re-syncing.
 *
 * Ten seconds is long enough to cover the run of tool calls a model makes to
 * answer one question, and short enough that a person who just ticked something
 * off on their phone and turned to Claude sees it.
 */
const SYNC_THROTTLE_MS = 10_000;

/**
 * Each replica's sync gate (syncGate.ts). Kept outside `buildMcpServer` because
 * that runs once per HTTP request (the transport is stateless): state inside
 * it started every request at zero, so every tool call synced and the
 * throttle above never applied.
 */
const syncGateByReplica = new WeakMap<Replica, SyncGate>();

/**
 * Each replica's outstanding preview tokens (confirmWrites.ts). Module scope for
 * the sync gate's reason: a preview and its confirm arrive as two requests,
 * and this file builds a fresh server for each.
 */
const confirmTokensByReplica = new WeakMap<Replica, ConfirmTokens>();

/** Each replica's content audit records (contentAudits.ts): the server's own bookkeeping, apart from the replica. */
const auditStoreByReplica = new WeakMap<Replica, AuditStore>();

function auditStoreFor(replica: Replica): AuditStore {
  let store = auditStoreByReplica.get(replica);
  if (!store) {
    store = createAuditStore(process.env.AUDIT_STORE_PATH ?? ':memory:');
    auditStoreByReplica.set(replica, store);
  }
  return store;
}

function confirmTokensFor(replica: Replica): ConfirmTokens {
  let tokens = confirmTokensByReplica.get(replica);
  if (!tokens) {
    tokens = createConfirmTokens(Date.now, process.env.CONFIRM_STORE_PATH ?? ':memory:');
    confirmTokensByReplica.set(replica, tokens);
  }
  return tokens;
}

/**
 * The "when it happened" fields of write tools, those that default to now
 * (`happenedAt`). The write guard fills each one the caller left out with the
 * moment of the preview (`pinNow`, confirmWrites.ts), so a confirm given after
 * a delay writes the time and day the preview showed rather than its own.
 * `happenedAt.test.ts` fails on a "Default now" field written without it.
 */
const HAPPENED_AT = new WeakSet<z.ZodTypeAny>();

function happenedAt(description: string): z.ZodOptional<z.ZodString> {
  const schema = z.string().optional().describe(description);
  HAPPENED_AT.add(schema);
  return schema;
}

/**
 * Said on every write tool, after its own description. Short on purpose: the
 * full flow is in the server instructions and in preview_change, and a
 * paragraph repeated on 158 tools was a quarter of the whole tools/list.
 */
const CONFIRM_NOTE = 'Returns a preview: nothing changes until confirm_change.';

/** A tool result's JSON back as a value, or undefined when it is not JSON. */
function parseToolText(out: { content: { type: string; text?: string }[] }): unknown {
  const text = out.content.find(c => c.type === 'text')?.text;
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A preview's result without ids or links: everything it created was rolled
 * back, so an id in it names nothing, and a model holding one would try to
 * use it.
 */
function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIds);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        // `applied` too: the write inside a preview ran, so a tool reporting on
        // itself says it applied, and that is exactly what did not happen.
        .filter(([k]) => !['id', 'openInApp', 'taskId', 'applied', 'note'].includes(k))
        .map(([k, v]) => [k, withoutIds(v)]),
    );
  }
  return value;
}

/** The most rows of a list a preview's details show. `willDo` is what the person is asked about, so details only has to let the agent sanity-check it. */
const PREVIEW_LIST_CAP = 8;
const PREVIEW_DETAILS_MAX_CHARS = 4000;

/**
 * A preview's result cut down: a write whose result is a whole list (an add to
 * a 60-item wish list answers with all 60) made every preview slow to send and
 * to read. Long arrays keep their first rows and say how many were left out,
 * and a result still large after that is replaced by a note.
 */
function cappedDetails(value: unknown): unknown {
  const cut = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const rows = v.slice(0, PREVIEW_LIST_CAP).map(cut);
      return v.length > PREVIEW_LIST_CAP ? [...rows, `and ${v.length - PREVIEW_LIST_CAP} more not shown`] : rows;
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, cut(x)]));
    return v;
  };
  const out = cut(value);
  return JSON.stringify(out).length > PREVIEW_DETAILS_MAX_CHARS ? 'Too long to show here. willDo lists the change.' : out;
}

function syncGateFor(replica: Replica): SyncGate {
  let gate = syncGateByReplica.get(replica);
  if (!gate) {
    gate = createSyncGate(
      () => replica.sync(),
      SYNC_THROTTLE_MS,
      Date.now,
      e => console.error('Replica sync failed; answering from the database as it stands', e),
      READ_WAIT_MS,
      () => console.error(`Replica sync still running after ${READ_WAIT_MS / 1000}s; answering from the database as it stands`),
      WRITE_WAIT_MS,
      () => console.error(`Push after a write still running after ${WRITE_WAIT_MS / 1000}s; answering, the push carries on`)
    );
    syncGateByReplica.set(replica, gate);
  }
  return gate;
}

/**
 * Compact rather than indented. The reader is a model, which needs no
 * whitespace to follow nesting, and indentation was a fifth or more of every
 * result: tokens spent on spaces in a list of fifty tasks are tasks that did not
 * fit in the same context.
 */
function json(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] };
}

/**
 * Write tools are registered per request, only for a caller that presented the
 * write token.
 *
 * Cheap to do here because the transport is stateless, so this runs once per
 * request with that request's scope already known — and stronger than a check
 * inside each handler: a read-scoped caller does not see the write tools in
 * `tools/list` at all, so there is nothing for a model to try and be refused.
 */
/**
 * Where an `openInApp` link points, from PUBLIC_URL, or null on a server with no
 * public address (a laptop), where there is nothing for a phone to open.
 */
const LINKS = appLinks(process.env.PUBLIC_URL);

/**
 * Set MCP_LOG_TIMING=1 to log how long each tool call spends waiting on the sync
 * and running its handler, to see which of the two a slow call is paying for.
 */
const LOG_TIMING = !!process.env.MCP_LOG_TIMING;

/** Every tool call's timing, for `recent_timings`. Module scope: the server is rebuilt per request. */
const timingLog = createTimingLog(undefined, undefined, process.env.TIMINGS_STORE_PATH ?? ':memory:');

/** `result` with a link that opens its subject in the app, when there is one. */
function withLink<T extends object>(result: T, link: string | undefined): T | (T & { openInApp: string }) {
  return link ? { ...result, openInApp: link } : result;
}

export function buildMcpServer(replica: Replica, scope: AuthScope = 'read'): McpServer {
  const server = new McpServer({ name: 'dundundun', version: '0.1.0', icons: SERVER_ICONS }, { instructions: SERVER_INSTRUCTIONS });

  // Every tool gets its title and read/write hints from one table
  // (toolAnnotations.ts) rather than an argument at each of thirty call sites.
  // Applied on the way through `server.tool` so a tool added below picks them
  // up with no change here, and one missing from the table claims nothing.
  const register = server.tool.bind(server) as (...args: unknown[]) => RegisteredTool;
  (server as unknown as { tool: (...args: unknown[]) => RegisteredTool }).tool = (...args: unknown[]) => {
    // Time the handler (the last argument) under the tool's name; recent_timings reads the result.
    const handler = args[args.length - 1];
    if (typeof handler === 'function' && args[0] !== 'recent_timings') {
      const name = String(args[0]);
      args[args.length - 1] = (...a: unknown[]) => timingLog.time(name, async () => handler(...a));
    }
    const tool = register(...args);
    const annotations = annotationsFor(String(args[0]));
    if (Object.keys(annotations).length > 0) tool.update({ annotations, title: annotations.title });
    return tool;
  };

  // Refuse an argument the tool doesn't take instead of dropping it. The SDK
  // parses arguments in this one (private) method, so it is the only place that
  // sees both what was sent and what survived. check-mcp-boot.js calls a
  // tool with one, so an SDK upgrade that renames the method fails CI.
  type Validate = (tool: { inputSchema?: { shape?: object } }, args: unknown, name: string) => Promise<unknown>;
  const sdk = server as unknown as { validateToolInput: Validate };
  const validate = sdk.validateToolInput.bind(server);
  sdk.validateToolInput = async (tool, args, name) => {
    const parsed = await validate(tool, args, name);
    const problem = unknownArgsProblem(name, args, parsed, Object.keys(tool.inputSchema?.shape ?? {}));
    if (problem) throw new Error(problem);
    return parsed;
  };

  // Every handler refreshes first. The replica caches reads for the length of a
  // request so the blocker registry does not re-read the task table once per
  // blocked task; that cache must not outlive the request, or a sync landing
  // between two calls is invisible to the second one.
  //
  // A sync is attempted first, throttled, so a question asked after the phone
  // changed something gets the new answer. Throttled rather than every call
  // because a model reads several tools in a row to answer one question, and
  // three round trips to the payload store inside one thought is latency spent
  // on nothing: nothing can have changed in the second between them that the
  // next question will not pick up. syncGate.ts owns the throttle, the queue
  // that keeps two runs from overlapping, and swallowing a failed sync.
  const gate = syncGateFor(replica);

  const withFresh = async <T>(fn: () => T): Promise<T> => {
    const start = Date.now();
    await gate.fresh();
    const synced = Date.now();
    noteWait('sync', synced - start);
    replica.refresh();
    const result = fn();
    if (LOG_TIMING) console.error(`[timing] read: sync wait ${synced - start}ms, refresh+handler ${Date.now() - synced}ms`);
    return result;
  };

  /**
   * A write, then a push, ignoring the throttle.
   *
   * The throttle is about not spending a round trip per *read*, and a write is
   * the opposite case: `withFresh` syncs before the tool runs, so a write
   * performed inside one has missed its own push and would sit in the replica
   * until something else happened to call a tool. That is up to ten seconds of
   * a template that exists on the server and nowhere else, which to the person
   * who asked for it is indistinguishable from the call having failed.
   */
  const withWrite = async <T>(fn: () => T): Promise<T> => {
    const start = Date.now();
    // Pulled first, for the preview and the confirmed write alike. A confirm can
    // arrive many minutes after its preview, and a whole-row write built from
    // replica state older than the phone's gets a newer stamp than the phone's
    // edit to another field of that row, so it won the next merge and undid it.
    await gate.fresh();
    noteWait('sync', Date.now() - start);
    replica.refresh();
    // Previewing (see confirmWrites.ts): the same write, measured and rolled
    // back, and nothing pushed, since nothing changed.
    if (previewing) {
      const { result, effects } = replica.dryRun(fn);
      previewing.push(...effects);
      if (LOG_TIMING) console.error(`[timing] preview: ${Date.now() - start}ms`);
      return result;
    }
    // One confirmed write is one batch in Activity (UnattendedEntry.batchId).
    const batchId = generateId();
    confirmedBatches?.push(batchId);
    const result = replica.withBatch(batchId, fn);
    const written = Date.now();
    const push = await gate.afterWrite();
    noteWait('push', Date.now() - written);
    if (LOG_TIMING) console.error(`[timing] write: handler ${written - start}ms, push wait ${Date.now() - written}ms`);
    // The write is saved in the replica either way; say so rather than let the
    // caller read a slow or failed push as a failed write and send it again.
    if (push !== 'sent' && result && typeof result === 'object' && !Array.isArray(result)) {
      return push === 'pending'
        ? { ...result, pushPending: 'Saved here. Sending it to the phone is taking longer than usual and carries on in the background. Do not repeat the change.' } as T
        : { ...result, pushFailed: 'Saved here, but sending it to the phone failed, so the phone does not have it yet. The next sync tries again. Tell the person, and do not repeat the change.' } as T;
    }
    return result;
  };

  /** Set while a write tool is previewing; collects what the write would record in Activity. */
  let previewing: AgentLedgerEntry[] | null = null;
  /** Set while confirm_change runs; collects the Activity batch ids the write made, for `withBatchId`. */
  let confirmedBatches: string[] | null = null;

  server.tool(
    'get_settings',
    "The person's settings that can be changed from here, grouped as in Settings, each with its value and what it does: when the day starts and its parts, task defaults, what is switched on (the kitchen, simplified mode, rewards), how a focus session plans its stretches and breaks, the kitchen's units and what it does after cooking, and each automation's own timing.",
    {},
    async () => json(await withFresh(() => getSettings(replica)))
  );

  server.tool(
    'list_tasks',
    "Tasks in one of the app's own lenses: today (visible now), later (deferred or not yet due), unscheduled, inbox, all, or archived (put away with archive_task, as the Archived screen lists them; every other view leaves those out). target narrows to tasks with a counted target (\"3 a week\"), and each such task carries its target briefly, including whether it is alwaysVisible. Tasks come in the app's own manual order (each list's drag order, then oldest created first), not by date; matched is how many there are, and limit cuts from the end of that order, so with includeCompleted the newest completions can fall past it. For history by date, use completion_history.",
    {
      view: z.enum(TASK_VIEWS).optional(),
      target: z.enum(['any', 'day', 'week']).optional(),
      category: z.string().optional(),
      tag: z.string().optional(),
      projectId: z.string().optional(),
      includeCompleted: z.boolean().optional(),
      limit: z.number().int().positive().optional(),
    },
    async input => json(await withFresh(() => listTasks(replica, input)))
  );

  server.tool(
    'search_tasks',
    'Fuzzy search across task titles, notes and project names, ranked the way the app ranks its own search. Fuzzy matching always returns its nearest matches, even when no task holds the words, so for a known title or phrase pass exact: true, which keeps only tasks whose title, notes or project name contain every word of the query (any order, ignoring case); matched 0 then means there is none.',
    {
      query: z.string().min(1),
      limit: z.number().int().positive().optional(),
      exact: z.boolean().optional().describe('Only tasks containing every word of the query. Default false.'),
    },
    async input => json(await withFresh(() => searchTasks(replica, input)))
  );

  server.tool(
    'get_task',
    'One task in full: its subtasks, its chain steps, its project, and why it is not on Today if it is not (hiddenUntil for a moment it will surface at, hiddenReason for one held by vacation mode or a paused project, an expired one, or an undated project step). Also the rules behind a deadline or reminder that is recomputed each occurrence, and whether a water target follows the food log\'s goal. For an id that isn\'t here, says whether it was deleted (when, and whether by a device or through this server), which is why a task a device still shows may never arrive.',
    { id: z.string().min(1) },
    async ({ id }) => {
      // The tombstone is read in the same fresh read as the task, so a deletion
      // that just synced in can't fall between the two.
      const result = await withFresh(() => getTask(replica, id) ?? taskNotFound(replica, id));
      return json('error' in result ? result : withLink(result, LINKS?.task(id)));
    }
  );

  server.tool(
    'list_categories',
    'The task categories, in the user\'s own order, each with how many open tasks it holds and a few of them as examples. Every task you create needs one of these (or a new one, flagged with newCategory), so check here first and pick the one the task belongs under.',
    {},
    async () => json(await withFresh(() => listCategories(replica)))
  );

  server.tool('list_projects', "Active projects and how far through each one is. The counts are the app's own: a recurring member counts once however many times it has recurred, and a dated series counts once rather than once per date.", {}, async () =>
    json(await withFresh(() => listProjects(replica)))
  );

  server.tool(
    'list_grocery_items',
    'The home grocery list, with whether each item is checked off there. Pass list to read a separate list (a trip\'s, say) instead. Pass onListOnly: false for the whole catalog, or query to find items by name across the whole catalog ("egg" finds "Just Egg"; add onListOnly: true to search only what is on the list). Without query or onListOnly: false, an item that is not on the list is not shown, so an empty result is not proof the catalog lacks it.',
    {
      onListOnly: z.boolean().optional(),
      query: z.string().optional().describe('Part of an item name. Searches the whole catalog unless onListOnly is true.'),
      list: z.string().optional().describe('A separate list by name or id (see grocery_setup). The list at home when omitted.'),
    },
    async ({ list, ...input }) => json(await withFresh(() => listGroceryItems(replica, { ...input, listId: resolveList(replica, list)?.id ?? null })))
  );

  server.tool(
    'grocery_setup',
    "The grocery setup: the aisles, the stores (with their receipt style), and the lists (the list at home and any separate ones, with item counts). Start here before filing an item in an aisle, linking a store or using a separate list.",
    {},
    async () => json(await withFresh(() => grocerySetup(replica)))
  );

  server.tool(
    'list_brands',
    "Every brand in the catalog once, with how many variants carry it, the items it appears under, and (only when there is more than one) the spellings in use with their counts. A brand has no record of its own, so this is read off the variants: use it to find 'Quest' and 'QUEST' before rename_brand.",
    {},
    async () => json({ brands: await withFresh(() => listBrands(replica)) })
  );

  server.tool(
    'catalog_audit',
    "Catalog names that look wrong, in one call: a brand where the generic should be (\"tofurky\", \"CeraVe Moisturizing Cream\"), a name copied off a package or shouted in capitals, a size left in the name, rows that use the same words (\"ground ginger\" and \"ginger powder\"), and, only when asked for, pairs that may be a kind of one another (\"onion\" and \"white onion\"). Each finding names the rows, says why and how sure it is, and says which tool fixes it. It writes nothing and decides nothing: a pair the person has already linked (an other name, a kind) is not shown. Fix with update_grocery_item (rename, kindOf), merge_grocery_items or save_grocery_box.",
    {
      kinds: z
        .array(z.enum(['brand_in_name', 'package_title', 'all_caps', 'size_in_name', 'same_words', 'maybe_kind_of']))
        .optional()
        .describe('Only these kinds. Without it, everything except maybe_kind_of.'),
    },
    async input => json(await withFresh(() => catalogAudit(replica, input)))
  );

  server.tool(
    'get_grocery_item',
    "Everything recorded about one grocery item: aisle, quantity, note, last price, variants (each a brand and variant, listed as `boxes` with an id), the stores it comes from, substitutes, the lists it is on, the names receipts print for it, and its nutrition panel (and each variant's) with its source, when it has one. Read the panel before set_nutrition_panel, which replaces it. Takes an id from list_grocery_items or a name. For its pantry state use get_pantry_item.",
    { id: z.string().optional(), name: z.string().optional() },
    async input => {
      try {
        return json(await withFresh(() => getGroceryItem(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read that item.' });
      }
    }
  );

  const receiptLineRead = z.object({
    label: z.string().min(1).describe('The line exactly as printed, abbreviations and all.'),
    name: z.string().min(1).describe('The same line as a shopper would say it ("milk"). This is what gets matched.'),
    quantity: z.string().optional(),
    priceMinor: z.number().int().positive().nullable().optional().describe('The price in minor units (cents). Null or omitted when the line has none.'),
  });

  server.tool(
    'match_receipt',
    "Read a receipt against the catalog, with the app's own matching. You read the receipt (photo or text) and pass its lines here; this server cannot see images. Names this store printed before are matched first (remembered), then exact, likely and weak matches. scope list reads lines against what is on a list (a shopping trip), catalog against everything (the pantry). Writes nothing: show the person what you are unsure of, then call import_receipt with decisions.",
    {
      store: z.string().optional().describe('The store name printed at the top. Matched to the stores in grocery_setup.'),
      scope: z.enum(['list', 'catalog']).optional(),
      list: z.string().optional().describe('For scope list: a separate list. The list at home when omitted.'),
      lines: z.array(receiptLineRead).min(1).max(100),
    },
    async ({ lines, ...rest }) => {
      try {
        return json(await withFresh(() => matchReceipt(replica, { ...rest, lines })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not match that receipt.' });
      }
    }
  );

  server.tool(
    'list_pantry',
    "What is in the kitchen: the pantry (groceries the app has a reason to think are on hand), the fridge (leftovers) and the freezer, each with the app's reason, use-by day and how fresh it is. Use filter: use_up for what is at or near its use-by day. The list is only what the app has a reason to believe, so an item missing from it may still be on a shelf: use get_pantry_item or ask the person. There are no quantities, on purpose.",
    {
      query: z.string().optional().describe('Matches a name, brand or section.'),
      filter: z.enum(PANTRY_FILTERS).optional(),
      limit: z.number().int().positive().optional(),
    },
    async input => json(await withFresh(() => listPantry(replica, input)))
  );

  server.tool(
    'get_pantry_item',
    "Everything the app records about one item's place in the kitchen: whether it counts as on hand and why, its use-by day, opened and frozen state, shelf life, running-low and staple flags, purchase history, how often it went to waste, and its variants (brands, packages, frozen portions). A status of unknown means the app has no opinion, which is not the same as out. Takes an id from list_grocery_items or list_pantry, or a name.",
    { id: z.string().optional(), name: z.string().optional() },
    async input => {
      try {
        return json(await withFresh(() => getPantryItem(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read that item.' });
      }
    }
  );

  server.tool(
    'pantry_review',
    "The pantry review deck the app deals: items whose 'you probably have it' is a guess that has lapsed or an answer that is old, at most 20. Ask the person about each one and record what they say with answer_pantry_review. Never answer on their behalf.",
    {},
    async () => json(await withFresh(() => pantryReview(replica)))
  );

  server.tool(
    'use_up_recipes',
    "What is at or past its use-by day, and the recipes that would use some of it, the one using the most first. Groceries only, not leftovers.",
    {},
    async () => json(await withFresh(() => useUpRecipes(replica)))
  );

  server.tool(
    'list_cookbooks',
    'The person\'s cookbooks, with how many saved recipes each holds.',
    {},
    async () => json(await withFresh(() => listCookbooks(replica)))
  );

  server.tool(
    'list_saved_meals',
    'The person\'s saved meals: foods they log together under one name ("Usual breakfast"), to log again in one go with log_saved_meal. Each food comes with the figures it logs now (a catalog item, product or recipe is measured again at its saved amount, so a corrected panel shows here), and the meal\'s total.',
    {},
    async () => json(await withFresh(() => listSavedMeals(replica)))
  );

  server.tool(
    'list_food_log',
    'Logged food over a range of days, with summed nutrients and, in produce, an estimate of vegetable and fruit servings per day: 80 g servings, beans count once a day, rounded to the nearest half. It is read from food names and weights, so a food not named as produce counts as none, and unmeasured is how many entries that day hold produce that could not be weighed and is not counted (the weighed parts of an estimated meal still count). Say it is an estimate, and say when unmeasured is above zero. A nutrient nobody logged is absent rather than zero. Each entry carries its own figures as amounts (a nutrient it did not state is absent), so a surprising total can be traced to the entry behind it, and inAppleHealth: true when it was written to Apple Health, which refresh_dish_entry, update_food_entry and delete_food_entry refuse and only the phone can change. An entry the person described and the app estimated may carry a breakdown, the same estimate split across what it named (for example the beer and the pretzel); it adds up to the entry\'s own figures, so do not add it to the totals again. notFullyLogged lists days in the range the person marked as not fully logged on their phone: what is there was eaten, but not all of what was, so leave those days out of any average or comparison. Defaults to the last 7 days; a long range is large, so pass query to look for one food, or byMeal for what was eaten at each meal, instead of reading it all. Empty unless the person has turned on Include health logs for the sync server on their phone, so an empty result is not evidence that nothing was logged.',
    {
      ...logRange,
      query: z.string().min(1).optional().describe('Only entries whose name contains every word of this ("baked beans"). Use it to find an entry to copy or correct without reading the whole range; the totals then cover only the matches.'),
      byMeal: z.boolean().optional().describe('Group by meal instead of listing entries: meals holds, per day and meal, the food names and the meal\'s calories (kcal, with noKcal counting entries that stated none), and unfiled counts entries outside a meal (supplements, water, food logged with no meal). Leaves out entry ids and per-entry figures, so a week fits in one call. Use it for "what did I eat" or to read eating patterns; use the full listing to find an entry to correct.'),
    },
    async ({ byMeal, ...input }) => json(await withFresh(() => withLogSyncNote(replica, 'healthLogs',
      byMeal ? listFoodLogByMeal(replica, input) : listFoodLog(replica, input))))
  );

  server.tool(
    'list_calendar_requests',
    'Events you asked the phone to add with request_calendar_event, and task suggestions from propose_task_device_action, newest first, and what happened to each: proposed (a card in their Inbox waiting for their tap), pending (approved or sent straight through, waiting for the phone to sync), written (done), failed (with the reason), or cancelled (skipped, or taken back). Also whether any device is set to add events. Answered requests are kept for 30 days. This is not their calendar: the server still cannot see it.',
    { status: z.enum(['proposed', 'pending', 'written', 'failed', 'cancelled']).optional() },
    async input => json(await withFresh(() => listCalendarRequests(replica, input)))
  );

  server.tool(
    'list_journal_entries',
    'Journal entries, dreams and notes the person wrote, over a range of days, newest first. kind narrows to one ("journal", "dream" or "note"; a note is loose writing like lyrics or ideas, not about its day). Defaults to the last 7 days. Empty unless the person has turned on Include journal, dreams and notes for the sync server on their phone (its own switch, separate from health logs), so an empty result is not evidence that nothing was written; if they want you to see it, tell them where the switch is. Quote or summarize only what they ask about; never interpret a dream or read meaning into an entry. ||words|| is a spoiler they chose to hide: don\'t quote it back unless they ask.',
    {
      ...logRange,
      kind: z.enum(['journal', 'dream', 'note']).optional(),
      tag: z.string().min(1).optional().describe('Only entries carrying this tag (a label the person typed).'),
      personId: z.string().min(1).optional().describe('Only entries about this person, by id from list_people.'),
    },
    async input => json(await withFresh(() => withLogSyncNote(replica, 'journal', listJournalEntries(replica, input))))
  );

  server.tool(
    'search_journal_entries',
    'Find journal entries, dreams and notes containing every word of a query, across everything written unless from/to narrow it. Use this instead of listing a long range to look for a word. Newest first, at most 50; total says how many matched. Same switch and same rules as list_journal_entries: quote only what the person asks about and never interpret an entry.',
    {
      query: z.string().min(1),
      kind: z.enum(['journal', 'dream', 'note']).optional(),
      tag: z.string().min(1).optional(),
      personId: z.string().min(1).optional(),
      from: dayKey.optional(),
      to: dayKey.optional(),
      limit: z.number().int().positive().max(50).optional(),
    },
    async input => json(await withFresh(() => withLogSyncNote(replica, 'journal', searchJournalEntries(replica, input))))
  );

  server.tool(
    'list_mood_logs',
    'Mood check-ins over a range of days: the 1 to 5 rating, any symptoms and their severity (and a 1 to 10 rating where they gave one), context tags and notes. Defaults to the last 7 days. Empty unless the person has turned on Include health logs for the sync server on their phone, so an empty result is not evidence that nothing was logged.',
    logRange,
    async input => json(await withFresh(() => withLogSyncNote(replica, 'healthLogs', listMoodLogs(replica, input))))
  );

  server.tool(
    'list_medication_logs',
    'Doses recorded over a range of days, including as-needed ones, plus the limit and supply the person set for each medication (limitsAndSupply: their own limit, how many doses in the last 24 hours, the total against a limit on an amount, when the next is within it, and how many are left; also whether they take it as needed, their usual amount, and medicines added with no dose yet). Each dose of a supplement whose label lists herbs, amino acids or omega-3s carries otherIngredients ("Ashwagandha 80 mg, L-theanine 200 mg"), worked out from the label as it stands now; those are never in the food log. A limit is the person\'s own, never a prescription; say it that way. Defaults to the last 7 days. Empty unless the person has turned on Include health logs for the sync server on their phone, so an empty result is not evidence that nothing was logged.',
    logRange,
    async input => json(await withFresh(() => withLogSyncNote(replica, 'healthLogs', listMedicationLogs(replica, input))))
  );

  server.tool(
    'list_cookware',
    'The pots, pans, lids and tubs the person has weighed empty, each with its empty weight in grams and the type it is listed under. Use it when they tell you what a dish weighed with its pot on: subtract the saved pot yourself, because a recipe\'s cookedWeightG is the food alone.',
    {},
    async () => json(await withFresh(() => listCookware(replica)))
  );

  server.tool(
    'list_milestones',
    'The days something changed in the person\'s life that they have marked on the mood log ("Started sertraline", "New job"), each with its date. mood_insights reads mood before and after each one, under its own minimum-days rules; a start and a later stop are two milestones and are never paired. Empty unless the person has turned on Include health logs for the sync server on their phone.',
    {},
    async () => json(await withFresh(() => withLogSyncNote(replica, 'healthLogs', listMilestones(replica))))
  );

  server.tool(
    'list_experiments',
    'Changes the person is trying for a set stretch of days ("No caffeine after noon" for 4 weeks), each with its days, how far along it is, and their mood and symptoms during it against the same number of days just before it: the same read the phone\'s experiment page shows, under its minimum-days rules. Symptoms they picked in advance are under watched; the rest are apart because one can differ by chance. A difference never shows the experiment caused it. Empty unless the person has turned on Include health logs for the sync server on their phone.',
    { firstCheckInOnly: z.boolean().optional().describe('Read each day from its earliest check-in that has a mood, so mornings are compared with mornings. Check-ins with no mood are left out. Default false: every check-in counts.') },
    async input => json(await withFresh(() => withLogSyncNote(replica, 'healthLogs', listExperiments(replica, input))))
  );

  server.tool(
    'list_copy_flags',
    'Lines of on-screen copy the person long-pressed in the app to mark as needing a manual pass, each with the exact text, the screen it was on, their note and a find command to run in the source checkout (it lists the matching strings with file and line). Open flags by default. This is how copy fixes are requested: run the find command, rewrite the copy, then call resolve_copy_flag. Temporary dev tooling.',
    { status: z.enum(['open', 'resolved', 'all']).optional().describe('Default open.') },
    async input => json(await withFresh(() => listCopyFlags(replica, input)))
  );

  server.tool(
    'list_fasts',
    `The fast running now, if any, and the most recent ones that ended, newest first (${DEFAULT_FAST_LIMIT} unless limit says more). Each has its start, its end, its goal in hours, how long it ran and when the goal was reached. Fasts are part of the health record: empty unless the person has turned on Include health logs for the sync server, so an empty result is not evidence they never fast. Report lengths as they are; never grade a fast or call one broken.`,
    { limit: z.number().int().positive().max(MAX_FAST_LIMIT).optional() },
    async input => json(await withFresh(() => listFasts(replica, input)))
  );

  server.tool(
    'list_exercises',
    `The exercises the person can log: the app's built-in library (ids starting lib:) merged with exercises they made (custom: true) and their own names and notes on built-in ones (changedByYou: true). Each has its kind (what a set records: weight_reps, bodyweight_reps, assisted_reps, duration, distance, weight_distance), equipment, the muscles it trains as a primary mover and as a helper, and a one-line cue. query matches a name, a muscle or the equipment ("dumbbell chest"); muscle and equipment narrow it. Archived exercises are left out unless includeArchived. At most ${DEFAULT_EXERCISE_LIMIT} unless limit says more; total says how many matched. The Workouts area may be switched off in the app (get_overview's features); do not walk the person through it if so.`,
    {
      query: z.string().optional(),
      muscle: z.enum(MUSCLE_GROUPS as [string, ...string[]]).optional(),
      equipment: z.enum(EXERCISE_EQUIPMENT as [string, ...string[]]).optional(),
      includeArchived: z.boolean().optional(),
      limit: z.number().int().positive().max(MAX_EXERCISE_LIMIT).optional(),
    },
    async input => json(await withFresh(() => listExercises(replica, input as Parameters<typeof listExercises>[1])))
  );

  server.tool(
    'list_workouts',
    'Workouts the person logged over a range of days, newest first, each with its exercises and sets (weights in kg, whatever unit the phone shows; done: false is a set laid out but not done), plus their routines (planned sets per exercise), programs and gyms (where they train, the equipment each has and a note for an exercise there). Defaults to the last 7 days. Workout history is part of the health record: it is empty unless the person has turned on Include health logs for the sync server on their phone, so an empty result is not evidence that they did not train. Routines and programs are plans and arrive either way. Report what was logged. Never estimate calories from sets. A workout\'s bodyweightKg is the phone\'s own stamp for its estimated bodyweight volume; never work anything else out from body weight.',
    logRange,
    async input => json(await withFresh(() => withLogSyncNote(replica, 'healthLogs', listWorkouts(replica, input))))
  );

  server.tool(
    'routine_history',
    'One routine\'s versions, newest first: the plan each held (its exercises and planned sets, weights in kg), when it was in use, how many finished workouts were done on it, and what it changed from the one before, in the phone\'s words. A version is what was trained on: a change saved before any workout on the current version amends it, and one saved after starts a new one. list_workouts gives each routine\'s current version and each workout the version it was done on. Read-only: restore_routine_version goes back to one, copy_routine_version makes a routine of one, and merge_routines folds a hand-made copy into one history. Workout counts arrive only with Include health logs on, so a version with none is not evidence that nobody trained on it. Report the figures side by side; never call one version better than another.',
    { routineId: z.string().min(1).describe('A routine from list_workouts.') },
    async input => {
      try {
        return json(await withFresh(() => routineHistoryOut(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read the routine history.' });
      }
    }
  );

  server.tool(
    'exercise_history',
    'One exercise\'s history: its personal records, the trend of its estimated 1RM, and the sets of the last session that did it. Take the id from list_exercises. The estimated 1RM is a calculation (Epley, from each session\'s best set of 10 reps or fewer), not a lift the person did: always call it estimated, and never present it as a number they lifted. Records are the heaviest weight, the best set at each rep count, and the most volume in a session; a first session sets no records, and warm-ups never count. Weights are kg, whatever unit the phone shows; a bodyweight exercise\'s volume is its reps and is never multiplied by a body weight. Never work anything out relative to body weight. Workout history is part of the health record: it is empty unless the person has turned on Include health logs for the sync server, so an empty history is not evidence that they did not train.',
    { exerciseId: z.string().min(1).describe('From list_exercises.') },
    async input => json(await withFresh(() => exerciseHistory(replica, input)))
  );

  server.tool(
    'next_workout',
    'The next workout and the load proposed for each exercise in it, in one call: a program\'s next routine (worked out from the workouts finished in it, so the week and the next routine are never set by hand), or a routine named directly. With neither, the current program (list_workouts marks it isCurrent; the only program in use counts, and with several and none picked it asks you to name one). Each weight and reps exercise carries the proposal workout mode shows ("Up 2.5 kg because every set last time reached 8"), from its routine\'s progression or the program\'s scheme: rep range, linear (at least 10% lighter after 3 short workouts in a row: the nearest load the plates make at or under 90%), percent of a training max (a wave by week), or RPE. weightKg is kilograms; headline and reason are the phone\'s words in its own unit. A proposal is a suggestion the person confirms on the phone: never write it into a routine or log it as done. A percentage program that has just finished a cycle carries trainingMaxRaises, a proposal too. Workout history arrives only with Include health logs on; without it, loads that move on from history are missing.',
    {
      programId: z.string().min(1).optional().describe('A program from list_workouts, for its next routine.'),
      routineId: z.string().min(1).optional().describe('A routine from list_workouts, for its own exercises.'),
    },
    async input => {
      try {
        return json(await withFresh(() => nextWorkout(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read the next workout.' });
      }
    }
  );

  server.tool(
    'program_history',
    'One program\'s versions, newest first: each block\'s rotation (with the version each routine started and ended the block on), length, progression scheme, how many finished workouts were done in it, and what it changed from the one before. A change to the rotation, length or scheme saved after a workout in the current version starts a new one; training maxes are not versioned. Workout counts need Include health logs. Report figures side by side; never call one block better than another.',
    { programId: z.string().min(1).describe('A program from list_workouts.') },
    async input => {
      try {
        return json(await withFresh(() => programHistoryOut(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read the program history.' });
      }
    }
  );

  server.tool(
    'focus_history',
    `Finished focus sessions over a range of days (default ${DEFAULT_LOG_DAYS}, up to ${MAX_LOG_DAYS}), as the Stats screen reads them: worked and rested minutes, how work stretches ran against their planned length (only once there are enough), how many offered breaks were taken, and each session's steps with the task behind each. History only: a session in progress lives on the phone and does not sync, so this cannot say what the person is working through right now, or start, pause or advance a session. Ask them.`,
    logRange,
    async input => json(await withFresh(() => focusHistory(replica, input)))
  );

  server.tool(
    'list_errors',
    'Unexpected failures the phone recorded (an AI request, an import, or a file or photo pick that failed in a way nobody anticipated), newest first, one row per failure with times when it repeated, each with where it was caught, the error name, a trimmed message and the top of its stack. Use it to work out why a feature the person says is not working failed. Read-only. Empty means none were recorded, and a failure the phone only showed as an alert without logging it is not here either, so ask the person for the exact wording of the alert.',
    {
      source: z.string().optional().describe('Only errors caught in one place, e.g. "recipe-component-import".'),
      limit: z.number().int().positive().max(MAX_ERRORS).optional(),
    },
    async input => json(await withFresh(() => listErrors(replica, input)))
  );

  server.tool(
    'recent_timings',
    `How long recent tool calls on this server took and where the time went: for each call its total, the wait on the sync before a read, the wait on the push after a write, and the handler itself, plus the average and slowest per tool. Use it when the person says tool calls feel slow. Covers the last ${MAX_TIMINGS} calls, from before a restart too. Read-only.`,
    {
      tool: z.string().optional().describe('Only calls of one tool, e.g. "list_tasks".'),
      limit: z.number().int().positive().max(MAX_TIMINGS).optional(),
    },
    async input => json(timingLog.recent(input))
  );

  server.tool(
    'storage_report',
    'How much task data the person has stored: open tasks, completed copies of repeating tasks still kept (with the oldest), their completed-task retention window, and the largest areas of this server\'s copy by size. Use it when they ask why the app is large or how to shrink it. The phone\'s own file size does not sync, so the exact figure is in Settings › Data & reset › Storage on the phone, where they can also compact it. Read-only; never delete tasks or change the retention window to save space unless they ask.',
    {},
    async () => json(await withFresh(() => storageReport(replica)))
  );


  server.tool(
    'list_templates',
    'Stored task templates: name, category, how many items, the item groups, and the questions a run asks. Use this to find a template to nest inside another.',
    {},
    async () => json(await withFresh(() => listTemplates(replica)))
  );

  server.tool(
    'template_library_check',
    'Check every template at once. Per template: problems a run mishandles now (a nested template that no longer exists, a condition on a deleted question, a wait on an item that is gone) and warnings (a {blank} no question fills, a question nothing uses, settings a run drops). Across templates: runs of items copied into several templates (worth moving into one template and nesting it), and pairs of templates that are near-copies (worth merging into one with a choice question). It changes nothing: each finding says what an update_template would do, and the person approves that edit.',
    {},
    async () => json(await withFresh(() => templateLibraryCheck(replica)))
  );

  server.tool(
    'get_template',
    'One template in full, in the same shape create_template and update_template take: its items (each with an id), item groups (keyed by id), questions, schedule and container, plus its version. Read it before editing a template, since update_template changes only what you name, and pass the version back as expectedVersion. Handing back what it returns unchanged keeps the template exactly as it is.',
    { template: z.string().describe('A template id, or its exact name when that names only one (list_templates).') },
    async ({ template }) => {
      const found = await withFresh(() => getTemplate(replica, template));
      return json(found ?? { error: `No template with id or name "${template}".` });
    }
  );

  server.tool(
    'get_project',
    'One project in full: its details, every open task in the project\'s own order (with each one\'s checklist and what it waits on), the most recently finished, and every decision: each question a task asked on completion, with its answer and when it was given. Use it before suggesting what to do next on a project, or before re-scoping one.',
    { id: z.string().min(1) },
    async ({ id }) => {
      const result = await withFresh(() => getProject(replica, id));
      return result ? json(withLink(result, LINKS?.project(id))) : json({ error: `No project with id ${id}.` });
    }
  );

  server.tool(
    'next_in_project',
    "The next unchecked checklist item in one project step, without the rest of the project. With no step given, the step is the first open one, in the project's own order, that is not waiting on anything. Returns the step, the item (null when its checklist is finished or it has none) and how many items are checked. Use get_project when you need more than that.",
    {
      project: z.string().min(1).describe('A project id (list_projects).'),
      step: z.string().optional().describe('A step of that project by task id, from get_project. Leave out for the current step.'),
    },
    async ({ project, step }) => {
      const result = await withFresh(() => nextInProject(replica, project, step));
      return result ? json(withLink(result, LINKS?.project(project))) : json({ error: `No project with id ${project}.` });
    }
  );

  server.tool(
    'list_stacks',
    'Stacks: named groups of tasks that sit together on Today, each with its category and its open tasks in order. A stack is only a label, so every task in it keeps its own schedule, streak and logging. A task shows which stack it is in as stackId.',
    {},
    async () => json({ stacks: await withFresh(() => listStacks(replica)) })
  );

  server.tool(
    'get_rewards',
    "The coin economy: whether rewards are on, the balance, the reward being saved for and how far along it is, every reward on the list (cost, whether the balance covers it now, how many coins short, when it was last claimed), the tasks with a live coin bounty, and the latest coin history (what earned, what was lost, what was spent, and how much of each went to or came from savings). While they save for a goal with a share set aside (savings), other rewards are paid from spending money and affordable/shortBy read off that. unlocks lists what today's work opens (no coins involved): locked or open, how far along, and the day's play time; an unlock's code is never shown. Read it before claiming or pricing anything. A balance can be below zero. When enabled is false the person has rewards switched off, so do not bring them up.",
    { historyLimit: z.number().int().min(0).max(100).optional().describe('How many history entries, newest first. Default 15.') },
    async input => json(await withFresh(() => getRewards(replica, input)))
  );

  server.tool(
    'list_recipes',
    'Recipes, alphabetically, 50 to a page (matched says how many there are; offset takes the next page). query matches the name, a tag or an ingredient ("spinach"). A row says noSteps or noIngredients when the recipe has none. To find recipes with something left blank use missing, or mealType "none" for the ones with no meal type; to find formatting problems inside recipes use lint_recipes.',
    {
      query: z.string().optional(),
      mealType: z.enum(['breakfast', 'lunch', 'dinner', 'side', 'condiment', 'snack', 'dessert', 'beverage', 'none']).optional(),
      upNext: z.boolean().optional().describe('Only the recipes on the "Up next" shelf.'),
      missing: z.enum(['steps', 'ingredients', 'servings', 'minutes', 'mealType']).optional().describe('Only recipes with this field empty.'),
      limit: z.number().int().positive().optional(),
      offset: z.number().int().min(0).optional().describe('Rows to skip, to read past the first 50.'),
    },
    async input => json(await withFresh(() => listRecipes(replica, input)))
  );

  server.tool(
    'lint_recipes',
    'Formatting problems across the recipes, in one call: an ingredient amount that holds a note or prep ("1 cup, melted", "1 cup shredded (about 5"), a size or metric in parentheses, an "or" alternative, an unclosed parenthesis; a source link with tracking parameters; a recipe with no steps or no ingredients; the "New recipe" placeholder. Each finding quotes the text and numbers the ingredient the way get_recipe and patch_recipe do. Reads only; fix with patch_recipe (replaceIngredient, with expect). Style choices (fractions, tbsp or tablespoon, title case) are not flagged.',
    {
      id: z.string().min(1).optional().describe('One recipe. Omit to check every recipe.'),
      codes: z.array(z.enum(['quantity-unclosed-paren', 'quantity-parenthetical', 'quantity-note', 'quantity-alternative', 'source-tracking-url', 'no-steps', 'no-ingredients', 'placeholder-name'])).optional().describe('Only these checks.'),
    },
    async input => json(await withFresh(() => lintRecipes(replica.recipes(), input)))
  );

  server.tool(
    'get_recipe',
    'One recipe in full: ingredients (with sections and either/or groups: lines sharing oneOf are alternatives), steps, notes and source.',
    { id: z.string().min(1) },
    async ({ id }) => {
      const result = await withFresh(() => getRecipe(replica, id));
      return result ? json(withLink(result, LINKS?.recipe(id))) : json({ error: `No recipe with id ${id}.` });
    }
  );

  // Content audits (contentAudits.ts): judgment checklists, a batch at a time, remembered per item.
  const audits = auditStoreFor(replica);
  server.tool(
    'list_audits',
    'The content audits there are: checklists you work through by reading recipes, templates or grocery items, for what needs judgment (lint_recipes, template_library_check and catalog_audit cover the rest). For each: its checks, how many items are checked against the current checks and how many are due (never checked, edited since, or a check changed since), its open findings, its last run (when, by whom, how many items and findings), and byMonth, the share of items with findings each recent month. Run one with next_audit_batch.',
    {},
    async () => json(await withFresh(() => listAudits(replica, audits)))
  );

  server.tool(
    'next_audit_batch',
    `The next items due for an audit (list_audits names them), with its checks. Each item has its content (what get_recipe or get_template shows, or a grocery item's name, aisle, quantity and note), why it's due, the checks due on it, and its itemId and contentHash, which record_audit needs back. Judge each item against each check due on it; a finding is something you're confident is wrong, not a matter of taste. Then call record_audit with every item you checked, passed or not, before fixing anything.`,
    {
      audit: z.string().min(1),
      limit: z.number().int().min(1).max(AUDIT_BATCH_MAX).optional().describe('Default 10.'),
    },
    async input => {
      try {
        return json(await withFresh(() => nextAuditBatch(replica, audits, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read that audit.' });
      }
    }
  );

  server.tool(
    'audit_findings',
    'What the audits found that nobody has acted on yet, oldest first: each finding\'s id, audit, check, item (id and name), problem and suggested fix, when and by whom. Show them to the person; fix one with the item\'s own write tool once they agree, then close it with close_audit_findings.',
    {
      audit: z.string().min(1).optional().describe('Only this audit\'s.'),
      limit: z.number().int().min(1).max(200).optional().describe('Default 50.'),
    },
    async input => {
      try {
        return json(auditFindings(audits, input));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not list the findings.' });
      }
    }
  );

  server.tool(
    'list_meal_plan',
    `Meals planned over a range of days. Defaults to the ${DEFAULT_PLAN_DAYS} days from today. pool lists the meals chosen for those weeks with no day yet (the app's "Recipe pool" card); they are not on the plan until place_pool_meal gives them a day. skipped lists the meals the person marked skipped (set_meal_skipped); food logged in the same meal outranks a skip.`,
    {
      from: dayKey.optional(),
      to: dayKey.optional(),
      days: z.number().int().positive().max(MAX_PLAN_DAYS).optional(),
    },
    async input => {
      try {
        return json(await withFresh(() => listMealPlan(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read the meal plan.' });
      }
    }
  );

  server.tool(
    'list_people',
    "The people the user keeps up with, in their own order. Don't rank or sort them by how recently they were seen, and say when you last saw someone as a date, not a count of days: the app keeps those out on purpose.",
    {},
    async () => json(await withFresh(() => listPeople(replica)))
  );

  server.tool(
    'get_person',
    'One person: contact details, birthday, what to ask them about, gift ideas, other notes, and what you did together (newest first).',
    { id: z.string().min(1) },
    async ({ id }) => {
      const result = await withFresh(() => getPerson(replica, id));
      return result ? json(withLink(result, LINKS?.person(id))) : json({ error: `No person with id ${id}.` });
    }
  );

  server.tool(
    'upcoming_birthdays',
    `Birthdays and the other dates saved on people (an anniversary, the day they met) in the next N days (default ${DEFAULT_BIRTHDAY_DAYS}), soonest first. occasion says which: "Birthday" or the date's own name.`,
    { days: z.number().int().positive().max(MAX_BIRTHDAY_DAYS).optional() },
    async ({ days }) => json(await withFresh(() => upcomingBirthdays(replica, days)))
  );

  server.tool(
    'get_overview',
    "Start here. The person's time zone and logical today (their day can start after midnight), how many tasks are in each of Today, Later, Unscheduled and Inbox and how many are overdue, their categories (with any hours a category is limited to), most-used tags, active projects, which areas of the app are switched off, whether the phone is sending the health logs and the journal here (logSync), and whether you can write.",
    {},
    async () => json(await withFresh(() => getOverview(replica, scope)))
  );

  server.tool(
    'get_agenda',
    `The coming days as the app sees them, from today (default ${DEFAULT_AGENDA_DAYS} days, up to ${MAX_AGENDA_DAYS}): each day's tasks, repeats expected that day that have no task yet, estimated minutes, the app's own "busy"/"full" cue, trip days, what is carried over from before today, and deadlines that will not fit in the time left. The server cannot see the calendar, so meetings are unknown.`,
    { days: z.number().int().positive().max(MAX_AGENDA_DAYS).optional() },
    async input => json(await withFresh(() => getAgenda(replica, input)))
  );

  server.tool(
    'completion_history',
    `What got done over a range of days (default the last ${DEFAULT_HISTORY_DAYS}): completed tasks newest first, and a summary by day, weekday, hour of the day, category, project and tag, with estimated minutes, deadlines met, and how many occurrences were missed rather than done. Use it for reviews ("what did I get done this week"), patterns ("when do I actually do my workouts") and progress. Filter by category, projectId or tag.`,
    {
      ...logRange,
      category: z.string().optional(),
      projectId: z.string().optional(),
      tag: z.string().optional(),
      limit: z.number().int().positive().max(500).optional().describe('How many tasks to list. The summary always covers all of them.'),
    },
    async input => {
      try {
        return json(await withFresh(() => completionHistory(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not read the history.' });
      }
    }
  );

  server.tool(
    'review_tasks',
    `Things in the list worth a second look, for a cleanup or weekly review: overdue tasks (oldest first), Inbox items left untriaged over a week, Unscheduled tasks older than staleDays (default ${DEFAULT_STALE_DAYS}), open tasks that look like duplicates, active projects with nothing finished in three weeks, open tasks pushed to a later day at least minPushes times (default ${DEFAULT_MIN_PUSHES}, most pushed first, each with its postponed.since and blockers; the stuck ones, even when never overdue), and the repeating tasks missed most often. It lists, it does not judge: ask the person what they want done with any of it before changing anything.`,
    { staleDays: z.number().int().positive().max(3650).optional(), minPushes: z.number().int().positive().max(100).optional() },
    async input => json(await withFresh(() => reviewTasks(replica, input)))
  );

  server.tool(
    'app_help',
    `How the app works, in the app's own words. Pass the person's question or a few keywords ("repeat every other week", "day start", "pin"). Returns matching Settings rows with the path to tap to reach each, and dated release notes describing the features (a later note supersedes an earlier one). Use it before explaining a feature or pointing someone at a setting, rather than guessing. Bug-fix notes are left out unless includeFixes is true. Returns up to ${DEFAULT_HELP_LIMIT} of each by default.`,
    {
      query: z.string().min(1),
      limit: z.number().int().positive().max(40).optional(),
      includeFixes: z.boolean().optional(),
    },
    async input => json(await withFresh(() => appHelp(replica, input)))
  );

  server.tool(
    'unused_features',
    `App features this person's own data suggests they would get something from and are not using: for example many open tasks and no time estimates, or several projects and no templates. Each suggestion carries what was seen, what the feature does, and the Settings path when it is a setting. Raise a few at a time (default ${DEFAULT_SUGGESTION_LIMIT}) as options, never as a fault. If the person declines one, offer to remember that, naming its id, and it will not come up again. Features in areas they have switched off are never suggested. Pass since (a date) to see only features that shipped from then on, for "what is new that I have not tried"; each carries its ship date.`,
    {
      limit: z.number().int().positive().max(20).optional(),
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
        .describe('YYYY-MM-DD. Only features that shipped on or after this day, newest first: use it for "what is new that I have not tried". Covers the features that have a recorded ship date, not every patch note.'),
    },
    async input => json(await withFresh(() => unusedFeatures(replica, input)))
  );

  server.tool(
    'habit_patterns',
    `How each repeating task and habit is going over the last N days (default ${DEFAULT_PATTERN_DAYS}): its streak, a daily or weekly target and whether it is on pace, how often it was done or missed, the hours it actually gets done in, and where that disagrees with the part of the day it is set to. Also the overall rhythm of when things get done, and how timed work compares with its estimates. Each pattern needs a minimum number of completions before it is reported.`,
    { days: z.number().int().min(7).max(730).optional() },
    async input => json(await withFresh(() => habitPatterns(replica, input)))
  );

  server.tool(
    'mood_insights',
    "The Insights screen's findings: mood against what got done, by category, by repeating task, by symptom, by context tag, by food, on days they finished a workout (when Workouts is on and workout history reaches this server; otherwise absent), by time of day, and before and after each milestone the person marked. Every comparison is held to the app's minimum number of days and reports both sides' day counts. They are associations, never causes; read the rules field and stay inside it when explaining. Empty unless health logs reach this server.",
    { firstCheckInOnly: z.boolean().optional().describe('Read the before and after of each milestone from each day\'s earliest check-in that has a mood, so mornings are compared with mornings. Only the milestones change. Default false.') },
    async input => json(await withFresh(() => moodInsights(replica, input)))
  );

  server.tool(
    'list_automations',
    "Everything that adds tasks on its own: each automation (birthdays, weather, calendar events, Health, Screen Time, meal and pantry tasks, and the rest), whether it is on, what it does, what it needs on the phone, what each new task of its kind starts with (taskSettings), and which fields the automation writes itself (setByApp). Also every rule the person wrote for the ones that take rules, plus title rules, which file a new task by a word in its title. Use it before suggesting or changing an automation.",
    {},
    async () => json(await withFresh(() => listAutomations(replica)))
  );

  server.tool(
    'plan_day',
    "Proposes an order and a time for each task on today's list, fitted between startAt and endAt (default: now, or the start of their active hours, until the end of their active hours) and around busy blocks you pass in. Pinned first, then anything with a deadline today, then priority. It never places a task before the app would show it or past its time window, and lists what does not fit. The server cannot see the calendar: ask the person about meetings, or read them with a calendar tool, and pass them as busy. Writes nothing; apply what they agree to with batch_update_tasks.",
    {
      startAt: z.string().optional().describe('HH:MM, 24-hour.'),
      endAt: z.string().optional().describe('HH:MM, 24-hour.'),
      busy: z.array(z.object({ start: z.string(), end: z.string(), label: z.string().optional() })).optional()
        .describe('Times already taken today, HH:MM.'),
    },
    async input => {
      try {
        return json(await withFresh(() => planDay(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not plan the day.' });
      }
    }
  );

  server.tool(
    'rebalance_week',
    'Proposes moves that bring each heavy day in the coming days (default 7) under the app\'s "busy" line: for today, the app\'s own Lighten today plan; for later days, the biggest movable tasks to the lightest later day that keeps them before their deadline. Lists what it would leave in place and why (pinned, running, on a streak, due before a deadline). Writes nothing; apply the moves the person agrees to with batch_update_tasks using action "defer".',
    { days: z.number().int().min(2).max(21).optional() },
    async input => json(await withFresh(() => rebalanceWeek(replica, input)))
  );

  if (scope === 'write') {
    // Every write tool previews before it writes (confirmWrites.ts). Applied
    // on the way through `server.tool`, as the annotations are, so a write
    // tool added to registerWriteTools cannot skip it.
    const tokens = confirmTokensFor(replica);
    const plain = server.tool.bind(server) as (...args: unknown[]) => RegisteredTool;
    type WriteCallback = (args: Record<string, unknown>, extra: unknown) => Promise<{ content: { type: 'text'; text: string }[] }>;
    const writes = new Map<string, { shape: Record<string, z.ZodTypeAny>; cb: WriteCallback; pinned: string[] }>();
    const pinnedKeys = (shape: Record<string, z.ZodTypeAny>) => Object.keys(shape).filter(k => HAPPENED_AT.has(shape[k]));
    /** The dry run, shared by a write called without apply and by preview_change. */
    const preview = async (name: string, request: Record<string, unknown>, cb: WriteCallback, extra: unknown) => {
      previewing = [];
      let out: Awaited<ReturnType<typeof cb>>;
      let effects: AgentLedgerEntry[];
      try {
        out = await cb({ ...request, apply: true }, extra);
      } finally {
        effects = previewing ?? [];
        previewing = null;
      }
      const details = parseToolText(out);
      if (details && typeof details === 'object' && 'error' in details) return out;
      const described = describeEffects(effects, replica.dayKeyOf, {
        project: id => replica.projects().find(p => p.id === id)?.title,
        // A task the preview made is gone again by now, so its name comes from the effect that made it.
        task: id => replica.taskById(id)?.title ?? effects.find(e => e.taskId === id)?.title,
        stack: id => replica.stacks().find(g => g.id === id)?.title,
        savedMeal: id => replica.savedMeals().find(m => m.id === id)?.name,
      });
      const willDo = described.length > 0 ? described : ['Nothing in the app would change.'];
      return json({
        preview: true,
        willDo,
        ...(details !== undefined ? { details: cappedDetails(withoutIds(details)) } : {}),
        confirmToken: tokens.issue(name, request, willDo),
        next: 'Nothing has changed yet. Tell the person, in plain words, what willDo says, and wait for a yes. Then call confirm_change with this confirmToken and willDo repeated exactly. No other arguments.',
      });
    };
    const guarded = (
      name: string,
      description: string,
      shape: Record<string, z.ZodTypeAny>,
      cb: WriteCallback,
    ) => {
      const pinned = pinnedKeys(shape);
      writes.set(name, { shape, cb, pinned });
      // A tool's own `apply` (batch_update_tasks and a few more) is the guard's
      // job here, so it is not offered: the schema has no apply, confirmToken
      // or willDo, and a call that still sends them has them ignored.
      const { apply: _own, ...visible } = shape;
      return plain(
        name,
        `${description} ${CONFIRM_NOTE}`,
        visible,
        async (args: Record<string, unknown>, extra: unknown) => {
          const { apply: _a, confirmToken: _c, willDo: _w, ...given } = args;
          const request = pinNow(given, pinned, new Date().toISOString());
          const previewed = await preview(name, request, cb, extra);
          return confirmByElicitation(server.server, tokens, previewed, () => cb({ ...request, apply: true }, extra));
        },
      );
    };
    (server as unknown as { tool: unknown }).tool = guarded;
    registerWriteTools(server, replica, withWrite);
    (server as unknown as { tool: typeof plain }).tool = plain;

    // An audit's own records, outside the guard: they are the server's bookkeeping in their own file,
    // never the replica, so there is nothing for a preview to show or Activity to list
    // (docs/arch/mcp-server.md, "Content audits"). Still write-scoped: the read credential buys no writing.
    const auditStore = auditStoreFor(replica);
    server.tool(
      'record_audit',
      'Saves which items you checked for an audit, from next_audit_batch: every item passed or not, with the findings on each. checkedBy is who did the checking (your model\'s name, or "user"). Call it right after checking a batch, before fixing anything: an item edited since next_audit_batch read it is refused, with the reason. Leave out a finding the person has already dismissed. Findings are listed by audit_findings. This changes only the audit records on the server, nothing in the app, so it needs no preview.',
      {
        audit: z.string().min(1),
        checked: z.array(z.object({
          itemId: z.string().min(1).describe('As next_audit_batch gave it.'),
          contentHash: z.string().min(1).describe('As next_audit_batch gave it.'),
          findings: z.array(z.object({
            check: z.string().min(1).describe('The id of the check that failed.'),
            problem: z.string().min(1).describe('What\'s wrong, in a sentence the person will read.'),
            suggestion: z.string().optional().describe('The fix you\'d make.'),
          })).optional().describe('Empty or left out when it passed every check due on it.'),
        })).max(AUDIT_BATCH_MAX),
        checkedBy: z.string(),
      },
      async input => {
        try {
          return json(await withFresh(() => recordAudit(replica, auditStore, input)));
        } catch (e) {
          return json({ error: e instanceof Error ? e.message : 'Could not record that audit.' });
        }
      }
    );

    server.tool(
      'close_audit_findings',
      'Closes audit findings once the person has decided: "fixed" (the change was made) or "dismissed" (not a problem after all). This changes only the audit records on the server, nothing in the app, so it needs no preview.',
      {
        findingIds: z.array(z.number().int()).min(1),
        how: z.enum(['fixed', 'dismissed']),
      },
      async input => {
        try {
          return json(closeAuditFindings(auditStore, input));
        } catch (e) {
          return json({ error: e instanceof Error ? e.message : 'Could not close those findings.' });
        }
      }
    );
    // The preview as its own read-only tool (annotations: toolAnnotations.ts),
    // so looking at a change does not ask for the approval the change does.
    server.tool(
      'preview_change',
      'Shows what a write tool would change, in plain words, without changing anything. Pass the write tool\'s name and the arguments you would give it (no apply). Returns willDo and a confirmToken. Write willDo in your reply to the person (not only in a tool call) and wait for their yes: never call confirm_change straight after this. Then call confirm_change with the confirmToken and willDo repeated exactly.',
      {
        tool: z.string().describe('The name of a write tool, such as update_task or complete_task.'),
        arguments: z.record(z.unknown()).optional().describe('The arguments you would pass that tool.'),
      },
      async ({ tool, arguments: raw }, extra: unknown) => {
        const target = writes.get(tool);
        if (!target) return json({ error: `${tool} is not a write tool here. Preview one of: ${[...writes.keys()].sort().join(', ')}.` });
        const { apply: _a, confirmToken: _c, willDo: _w, ...given } = (raw ?? {}) as Record<string, unknown>;
        const parsed = z.object(target.shape).safeParse(given);
        if (!parsed.success) return json({ error: `Those are not valid arguments for ${tool}: ${parsed.error.issues.map(i => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; ')}` });
        const unknown = unknownArgsProblem(tool, given, parsed.data, Object.keys(target.shape));
        if (unknown) return json({ error: unknown });
        return preview(tool, pinNow(parsed.data as Record<string, unknown>, target.pinned, new Date().toISOString()), target.cb, extra);
      },
    );
    server.tool(
      'confirm_change',
      'Makes the change a preview described, after the person has said yes. Pass the confirmToken from preview_change and its willDo lines exactly; nothing else, because the server kept the request. Refused if the token is spent or willDo differs from the preview. A token more than 15 minutes old writes nothing: the same request is previewed again and returned with a new confirmToken, and sameAsBefore says whether the person\'s yes still covers it.',
      {
        confirmToken: z.string().describe('From preview_change.'),
        willDo: z.array(z.string()).describe("The preview's willDo lines, exactly."),
      },
      async ({ confirmToken, willDo }, extra: unknown) => {
        const taken = tokens.take(confirmToken, willDo);
        if (!taken.ok && taken.expired) {
          // Run the kept request's dry run again (its time was pinned at the
          // first preview), so the agent need not rebuild the call: previewAgain
          // says whether the person's yes still covers what it would do now.
          const target = writes.get(taken.expired.tool);
          if (!target) return json({ error: taken.reason });
          const fresh = await preview(taken.expired.tool, taken.expired.args, target.cb, extra);
          const text = fresh.content.find(c => c.type === 'text')?.text ?? '';
          return json(previewAgain(text, taken.expired.summary));
        }
        if (!taken.ok) return json({ error: taken.reason });
        const target = writes.get(taken.tool);
        if (!target) return json({ error: `${taken.tool} is no longer available. Preview again.` });
        // The batch id rides on the result so the app can undo exactly this
        // request (its Ask Claude sheet, through revertBatch).
        confirmedBatches = [];
        let out: Awaited<ReturnType<WriteCallback>>;
        let batches: string[];
        try {
          out = await target.cb({ ...taken.args, apply: true }, extra);
        } finally {
          batches = confirmedBatches ?? [];
          confirmedBatches = null;
        }
        return { ...out, content: out.content.map(c => (c.type === 'text' ? { ...c, text: withBatchId(c.text, batches) } : c)) };
      },
    );
  }

  // Prompts are scripts over the tools (prompts.ts). Registered for every
  // caller: a read-scoped one can still review, and each script says to ask
  // before changing anything, which is all a write-scoped one needs.
  for (const prompt of PROMPTS) {
    const argsSchema = Object.fromEntries((prompt.args ?? []).map(arg => [
      arg.name,
      arg.required ? z.string().describe(arg.description) : z.string().optional().describe(arg.description),
    ]));
    server.registerPrompt(prompt.name, { title: prompt.title, description: prompt.description, argsSchema }, (args: Record<string, string | undefined>) => ({
      messages: [{ role: 'user' as const, content: { type: 'text' as const, text: prompt.text(args ?? {}) } }],
    }));
  }

  // Skills (skills.ts): the longer routines, as skill:// resources for a client that lists them and
  // through get_dundundun_skill for one that doesn't. Like the prompts, registered for every caller.
  for (const skill of SKILLS) {
    server.registerResource(skill.name, skillUri(skill.name), { title: skill.name, description: skill.description, mimeType: 'text/markdown' }, async uri => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: skillDocument(skill) }],
    }));
  }

  server.tool(
    'get_dundundun_skill',
    `This app's guides. Without a name, lists them. For an area, what its fields mean and what never to do there: tasks-and-schedules, projects-and-trips, kitchen-and-recipes, workouts, coins-and-rewards, app-help-and-setup. For a routine, the order of the calls: meal-plan-to-grocery-list, recipe-import, receipt-to-pantry, food-and-mood-logging. Read the one that fits before you start; it writes nothing.`,
    { name: z.string().optional() },
    async ({ name }) => {
      if (name === undefined) return { content: [{ type: 'text' as const, text: skillCatalog() }] };
      const skill = SKILLS_BY_NAME.get(name);
      if (!skill) return { isError: true, content: [{ type: 'text' as const, text: `There is no guide called "${name}". The guides are:\n${skillCatalog()}` }] };
      return { content: [{ type: 'text' as const, text: skillDocument(skill) }] };
    }
  );

  return server;
}

/**
 * The zod mirror of `TemplatePlan`.
 *
 * Deliberately not generated from the TypeScript: what the model needs is the
 * `.describe()` on each field, and those are documentation rather than types.
 * The two are kept in step by `templatePlan.test.ts` exercising the same shapes.
 */
const conditionSchema = z.object({
  question: z.string().describe('The name of a choice or number question defined in this plan.'),
  values: z.array(z.string()).min(1).optional().describe('A choice question: which of its options switch this item on. Any one of them is enough.'),
  min: z.number().optional().describe('A number question: the item is ticked when the answer is at least this. "More than 4 days" is min 5.'),
  max: z.number().optional().describe('A number question: the item is ticked when the answer is at most this. Give min, max or both.'),
});

const variantSchema = z.object({
  question: z.string().describe('The name of a choice question defined in this plan.'),
  answer: z.string().describe('One of that question\'s options.'),
  title: z.string().optional().describe('Replaces the item\'s title for this answer. Omit to keep it.'),
  notes: z.string().optional().describe('Replaces the item\'s notes for this answer. Omit to keep them.'),
});

const itemSchema = z.object({
  id: z.string().optional().describe('Update only: the id of an item this template already has (get_template). It starts from the stored item and the other fields here change it.'),
  title: z.string().min(1).optional().describe('Required, except when id names an item that already has one.'),
  notes: z.string().optional(),
  optional: z.boolean().optional().describe('Starts unticked in a run. A condition replaces this rather than stacking with it.'),
  anchor: z.enum(ANCHORS as unknown as [string, ...string[]]).optional().describe('Which anchor date the offsets below count from.'),
  dueOffsetDays: z.number().int().nullable().optional(),
  deferOffsetDays: z.number().int().nullable().optional(),
  deadlineOffsetDays: z.number().int().nullable().optional(),
  deadlineTime: z.string().nullable().optional().describe('HH:MM (24-hour) the deadline closes at on its day. Needs deadlineOffsetDays; dropped without one.'),
  windowStart: z.string().nullable().optional().describe('HH:MM.'),
  windowEnd: z.string().nullable().optional().describe('HH:MM.'),
  windowStartSun: z.string().nullable().optional()
    .describe('Makes the window start follow the sun: "sunrise", "sunset", or either with a minutes offset of up to 180 ("sunset-30"). Needs windowStart beside it, the clock time to fall back to (roughly that event\'s time now).'),
  windowEndSun: z.string().nullable().optional()
    .describe('The same for the window end ("sunset" for "before dark"). Needs windowEnd beside it.'),
  reminderOffsetMinutes: z.number().int().nullable().optional(),
  timeSegments: z.array(z.enum(TIME_SEGMENTS as unknown as [TimeOfDay, ...TimeOfDay[]])).optional(),
  tags: z.array(z.string()).optional(),
  category: z.string().nullable().optional(),
  priority: z.number().int().min(0).max(4).optional(),
  effort: z.number().int().min(0).max(6).optional(),
  difficulty: z.enum(['trivial', 'easy', 'normal', 'hard']).optional(),
  estimatedMinutes: z.number().int().positive().nullable().optional(),
  recurrenceType: z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly', 'hours']).optional(),
  recurrenceInterval: z.number().int().positive().optional(),
  recurrenceDays: z.array(z.number().int().min(0).max(6)).optional(),
  recurrenceMonthDay: z.number().int().min(1).max(31).nullable().optional(),
  recurrenceMonth: z.number().int().min(1).max(12).nullable().optional().describe('Yearly: the month, 1 to 12.'),
  recurrenceCount: z.number().int().positive().nullable().optional().describe('Stop repeating after this many occurrences.'),
  recurrenceFromCompletion: z.boolean().optional(),
  recurrenceHolidays: z.enum(['skip', 'move']).nullable().optional()
    .describe('An occurrence the rule lands on a holiday: "skip" leaves it out, "move" puts it on the next day. Holidays are the set and days off chosen in Settings. Null or absent: it happens anyway.'),
  recurrenceWeekOrdinal: z.number().int().min(-1).max(4).refine(n => n !== 0).nullable().optional()
    .describe('Monthly only: "the 2nd Tuesday" is 2 with recurrenceDays [2]; -1 is the last. Not with recurrenceMonthDay.'),
  targetCount: z.number().int().min(2).nullable().optional().describe('A counted target: done N times a day (or a week with quotaPeriod). null for an ordinary task.'),
  targetUnit: z.string().nullable().optional().describe('What the target counts, e.g. "glasses".'),
  quotaPeriod: z.enum(['day', 'week']).optional().describe('What targetCount is per. Default day.'),
  allowOvershoot: z.boolean().optional().describe('With a target: let it be logged past the target.'),
  coinsPerTap: z.boolean().optional().describe('With a target: pay coins on every tap instead of when the target is reached.'),
  quotaRampStep: z.number().int().min(1).max(20).nullable().optional().describe('With a plain target: raise targetCount by this much each time the ramp steps. null or absent: no ramp.'),
  quotaRampEvery: z.number().int().min(1).max(60).nullable().optional().describe('With quotaRampStep: how many days (weeks, for a weekly target) the target has to be met before each increase. Default 1.'),
  quotaRampGoal: z.number().int().min(2).max(99).nullable().optional().describe('With quotaRampStep: the count to stop at. null: climb to 99.'),
  quotaReminders: z.boolean().optional().describe('With a target: remind as each unit falls due.'),
  chainStepOnSchedule: z.boolean().optional().describe('On a repeating chain: each step waits for the next repeat instead of following straight away.'),
  phoneNumber: z.string().nullable().optional(),
  emailAddress: z.string().nullable().optional(),
  waitsOn: z.array(z.string()).optional().describe('Keys of other items in this plan that must be done first. The task waits on the tasks they become; an item not ticked in a run is dropped from the list.'),
  polarity: z.enum(['positive', 'negative']).optional().describe('negative makes it a habit of not doing something.'),
  linkUrl: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  weatherWait: z.enum(['sunny', 'rainy', 'snowy', 'cold', 'hot']).nullable().optional().describe('Hold the task until the next day with this forecast. Only for a one-off item.'),
  slotIn: z.boolean().nullable().optional().describe('If the day is full: true makes the task wait for a day that is not busy, false keeps its date even in a category set to wait, null follows the category.'),
  pinEachOccurrence: z.boolean().optional(),
  weatherGear: z.enum(['sunny', 'rainy', 'snowy', 'cold', 'hot']).nullable().optional().describe('The weather this packing item is for (umbrella rainy, coat cold, sunscreen sunny; rainy counts snow, cold is a high of 45°F or below, hot 85°F or above). It starts unchecked only when the destination forecast covers every day of the run and none has that weather; if the forecast can\'t be checked it starts checked. Used instead of optional. Unattended runs always check it. null clears it.'),
  medicationChecklist: z.boolean().optional().describe('When the template runs, add one subtask per medication the person currently takes (their medication log, archived medicines left out) after the item\'s own subtasks. Turn it on for an item like "Medications"; the list is read at run time, never stored.'),
  chain: z.object({
    steps: z.array(z.object({
      title: z.string().min(1),
      estimatedMinutes: z.number().int().positive().nullable().optional(),
      asks: z.enum(['text', 'date', 'number', 'yesno']).nullable().optional().describe('A question this step asks when ticked.'),
      answerSchedulesNextStep: z.boolean().optional().describe('With asks "date": the answer dates the next step.'),
      notes: z.string().nullable().optional().describe('A note for this step alone, shown on the task while the step is current. null clears it; leave it out to keep the current one.'),
      link: z.string().nullable().optional().describe('What this step\'s link button opens: a web address or an app scheme like "youtube://". null clears it; leave it out to keep the current one.'),
      medication: z.object({
        name: z.string().describe('Use the spelling list_medication_logs already has.'),
        amount: z.number().positive().nullable().optional(),
        unit: z.string().nullable().optional().describe('E.g. "mg". Give it with amount, or neither.'),
      }).nullable().optional().describe('Completing this step records a dose of this medicine in the medication log ("morning pills" / "evening pills" steps each log their own). Replaces the task\'s own medication while this step is current. null clears it; leave it out to keep the current one.'),
    })).min(2),
  }).nullable().optional().describe('Steps done one after another, each appearing when the one before is done. On a repeating item the whole chain starts over on the schedule. null removes it.'),
  rotation: z.object({ members: z.array(rotationMemberSchema).min(2) }).nullable().optional()
    .describe('Named things done each week in any order, each once unless it says timesPerWeek. Not with a chain. null removes it.'),
  deliverableSetsAway: z.boolean().optional().describe('Update-only detail of a date question: its answer sets the away dates.'),
  vacationPause: z.boolean().optional(),
  excludeFromSuggestions: z.boolean().optional(),
  subtasks: z.array(z.object({ id: z.string(), title: z.string() })).optional(),
  groupKey: z.string().nullable().optional().describe('The key of a group defined in this plan. null takes the item out of its group.'),
  conditions: z.array(conditionSchema).optional()
    .describe('Which answers to the run\'s questions tick this item by default. Values in one entry are alternatives; separate entries must all match, or any one with conditionsMatch "any". A choice question takes values, a number question min and/or max (inclusive); text and people questions can\'t be named, and an unanswered question matches nothing. An item with no match stays in the run unticked. Replaces optional.'),
  conditionsMatch: z.enum(['all', 'any']).optional().describe('How several conditions on this item combine: "all" (the default) needs every one to match, "any" needs just one, so a passport for "flying or international" is one item with two conditions and conditionsMatch "any". Does nothing with fewer than two conditions.'),
  variants: z.array(variantSchema).optional().describe('A different title and/or notes for particular answers of a choice question ("Pack 4 shirts" or "Pack 8"); any other answer uses the item\'s own text. Blanks work in it. With update_template, replaces the item\'s whole list.'),
  key: z.string().optional().describe('Your own handle for this item, so another item\'s onlyIfAnswer can name it.'),
  deliverableKind: z.enum(DELIVERABLE_KINDS as unknown as [DeliverableKind, ...DeliverableKind[]]).nullable().optional()
    .describe('A question the task asks when completed: text, date, number, yesno or choice.'),
  deliverableOptions: z.array(z.string()).optional().describe('For a choice question: the options, at least two.'),
  onlyIfAnswer: z.object({
    item: z.string().describe('The key of an item in this plan that asks a Yes/No or choice question.'),
    answers: z.array(z.string()).min(1),
  }).nullable().optional()
    .describe('A branch decided after the template is applied: the task waits for that item\'s question to be answered, then shows only for these answers and is not needed for any other. Unlike conditions, which decide what is ticked when the template is applied. null removes it.'),
  refTemplate: z.string().optional().describe('An existing template id, or its name when unique, to nest here.'),
});

/**
 * The blank syntax an item's title, notes, location, subtasks and chain steps
 * understand, written once for both template tools. The rules are
 * templateUtils.ts's (tested); this is only the words a client reads.
 */
const BLANK_SYNTAX = ' Text can hold {blanks} that a run fills in: {name} is a question\'s answer; {days + 1} does one sum (one operator and a number: + - * /) and rounds a fraction up; {days + 1 max 7} caps the count at 7; {laundry access = Yes ? days / 2 : days + 1} picks one of two counts by a choice answer (the question\'s name on the left, one of its options after =). A blank answer drops the token. An item can also carry variants: its own title and/or notes for particular answers of a choice question.';

const containerSchema = z.enum(CONTAINERS as unknown as [string, ...string[]]).optional()
  .describe('What a run puts the tasks in: none, a stack, a project, or one task with subtasks.');
const anchorsAreAwaySchema = z.boolean().optional().describe('Whether the anchor dates mean a period away from home.');
const templateListSchema = z.boolean().optional().describe('With container project: the project a run makes is a list (items to check off, never nudged or offered as complete).');
const groupsSchema = z.array(z.object({
  key: z.string().min(1).describe('Your own handle for this group, used by an item groupKey. To keep an existing group when updating, use its id.'),
  title: z.string().min(1),
  checklist: z.boolean().optional().describe('Run into a project, the section is a checklist.'),
})).optional();
const questionsSchema = z.array(z.object({
  name: z.string().optional().describe('The {blank} this fills in item titles, notes, location, subtask titles and chain step titles, ignoring case; an unanswered blank is dropped. Omit for a people question. A title can do one sum on it: `{name + 1}`, `{name - 2}`, `{name * 2}` or `{name / 2}` (a literal number, fractions round up, never below 0), so a name like `days-2` is refused.'),
  key: z.string().optional().describe('For a question with no name (a people question, or a choice that only decides what is ticked): a handle conditions can name it by. get_template returns the question\'s id here; keep it to keep the question.'),
  prompt: z.string(),
  kind: z.enum(QUESTION_KINDS as unknown as [string, ...string[]]),
  options: z.array(z.string()).optional().describe('Required for a choice, at least two. The first is the default.'),
  defaultValue: z.string().optional(),
  fromDates: z.enum(QUESTION_SOURCES as unknown as [string, ...string[]]).optional()
    .describe('A number question can take its answer off the anchor dates. nights is end minus start (the 3rd to the 10th is 7); days counts both end days (8). A typed answer wins over the dates. An item can be conditioned on a number with min/max ("only if days > 5" is min 6).'),
  multiple: z.boolean().optional().describe('A choice question only: a run may pick several answers, and a condition or variant applies when any picked one matches. A title shows them joined with ", ". Starts on the first option, and one pick always stays.'),
  fromOnCall: z.boolean().optional().describe('A choice question with a Yes and a No option, one answer only: on the phone it starts on Yes when the run\'s dates overlap an on-call shift. Over MCP there is no calendar, so a run starts on the first option unless it passes an answer.'),
  showForecast: z.boolean().optional().describe('A choice question only: the apply sheet shows the destination forecast for the run\'s dates under it. It never answers the question or ticks anything. Needs a destination, dates and the Destination forecast setting.'),
})).optional();
const scheduleSchema = z.object({
  frequency: z.enum(SCHEDULE_FREQUENCIES as unknown as [string, ...string[]]),
  weekday: z.number().int().min(0).max(6).optional(),
  monthDay: z.number().int().min(1).max(31).optional(),
  month: z.number().int().min(1).max(12).optional().describe('Yearly: the month, 1 to 12 (January is 1).'),
  time: z.string().optional().describe('HH:MM.'),
  anchorSpanDays: z.number().int().nullable().optional(),
}).nullable().optional();

/**
 * The task fields create_task and update_task share, described for a caller
 * that has never seen the app. The rules behind them (which combinations are
 * allowed, what a change clears) are taskFields.ts's, which is tested; this is
 * only the shape and the words.
 */
const isoDateTime = z.string().nullable().optional();
const taskFieldsShape = {
  notes: z.string().optional(),
  category: z.string().nullable().optional().describe('A category name from list_categories. Required for a new top-level task unless its project has a default one. A name that isn\'t theirs is refused unless newCategory.'),
  newCategory: z.boolean().optional().describe('Create category as new, only when none fits; tell the user.'),
  tags: z.array(z.string()).optional(),
  projectId: z.string().nullable().optional().describe('File it in a project (see list_projects), or null to take it out.'),
  dueDate: isoDateTime.describe('YYYY-MM-DD (their time zone) or an ISO date-time: the day it is for. On a repeating task this moves the schedule; defer_task moves one occurrence.'),
  deferUntil: isoDateTime.describe('YYYY-MM-DD or an ISO date-time. Hides the task until then.'),
  deadline: isoDateTime.describe('ISO date-time. Shown on the task; does not hide or move it.'),
  deadlineTime: z.string().nullable().optional()
    .describe('HH:MM (24-hour) the deadline closes on its day; late from that minute. null: the whole day. Needs deadline or deadlineRule.'),
  reminderTime: isoDateTime.describe('ISO date-time of a reminder.'),
  timeSegments: z.array(z.enum(TIME_SEGMENTS as unknown as [TimeOfDay, ...TimeOfDay[]])).optional()
    .describe('The part of the day it shows up in. Usually one.'),
  priority: z.number().int().min(0).max(4).optional().describe('0 none, 1 low, 2 medium, 3 high, 4 urgent.'),
  effort: z.number().int().min(0).max(6).optional(),
  difficulty: z.enum(['trivial', 'easy', 'normal', 'hard']).nullable().optional()
    .describe('How hard it is to make yourself do, apart from its length. Scales its coins: hard doubles, easy halves, trivial none.'),
  estimatedMinutes: z.number().int().positive().nullable().optional(),
  weatherWait: z.enum(['sunny', 'rainy', 'snowy', 'cold', 'hot']).nullable().optional()
    .describe('Hold a one-off task until the first day in the next two weeks with this forecast ("books on the curb on the next sunny day"). The phone moves it, so it may stay on Today until the next sync. Not for a repeating task, chain, set of dates or subtask. null stops waiting.'),
  pinned: z.boolean().optional().describe('Pin it to the top of Today.'),
  pinEachOccurrence: z.boolean().optional().describe('Repeating tasks: each occurrence it spawns starts pinned.'),
  mission: z.object({ kind: z.literal('pushups'), count: z.number().int().min(1).max(200) }).nullable().optional()
    .describe('Something to do on the phone before checking it off: { kind: "pushups", count }, counted by the Face ID camera (or the proximity sensor). With an alarm reminder the alarm keeps ringing every 30 seconds until it is done. A task with one cannot be completed over MCP. null removes it.'),
  alarmLink: z.literal('next').nullable().optional()
    .describe('"next" points the task at the phone\'s alarms, like the editor\'s Alarm row set to Tomorrow\'s alarm ("Set alarm for morning"): its row shows whichever alarm rings first tomorrow. Alarms live only on the phone, so one can\'t be named. null removes the link. propose_alarm suggests a new alarm.'),
  alarmLinkLeavesOpen: z.boolean().optional()
    .describe('With alarmLink: true leaves the task open once the alarm is set. Default false: the task checks itself off.'),
  deliverableKind: z.enum(DELIVERABLE_KINDS as unknown as [DeliverableKind, ...DeliverableKind[]]).nullable().optional()
    .describe('Makes completing this task ask for an answer of that kind, recorded on the row.'),
  deliverableOptions: z.array(z.string()).optional()
    .describe("The options a 'choice' question offers, e.g. ['Yes', 'No', 'Maybe']. Ignored for other kinds."),
  repeat: z.object({
    every: z.enum(REPEAT_EVERY as unknown as [RepeatEvery, ...RepeatEvery[]])
      .describe('"never" removes a repeat. "hours" is "every N hours after it was done".'),
    interval: z.number().int().optional().describe('Every N of the unit. Default 1. 1 to 99.'),
    weekdays: z.array(z.number().int()).optional().describe('Weekly only: which days, 0 = Sunday to 6 = Saturday. E.g. [1, 3] for Mondays and Wednesdays.'),
    monthDay: z.number().int().optional().describe('Monthly or yearly: day of the month, 1 to 31, or -1 for the last day. Omit to use the due date\'s day.'),
    nthWeekday: z.object({
      ordinal: z.number().int().describe('1 to 4, or -1 for the last.'),
      weekday: z.number().int().describe('0 = Sunday to 6 = Saturday.'),
    }).optional().describe('Monthly only, instead of monthDay: "the 2nd Tuesday" is { ordinal: 2, weekday: 2 }.'),
    month: z.number().int().optional().describe('Yearly only: 1 to 12. Omit to use the due date\'s month.'),
    fromCompletion: z.boolean().optional()
      .describe('Count the next one from when it was done rather than on a fixed schedule. Defaults to true for daily and hourly, as the app does, false otherwise.'),
    endDate: z.string().nullable().optional().describe('ISO date: stop repeating after this.'),
    count: z.number().int().nullable().optional().describe('Stop after this many more times, this one included. Give endDate or count, not both.'),
    holidays: z.enum(['skip', 'move']).nullable().optional()
      .describe('An occurrence on a holiday (as set in the app\'s Settings): "skip" leaves it out, "move" puts it on the next day. Omit to keep it. Not for hourly.'),
  }).optional().describe('How it repeats; replaces the whole rule. The first occurrence is dueDate, so set dueDate to the first matching day.'),
  chain: z.object({
    steps: z.array(z.object({
      title: z.string(),
      estimatedMinutes: z.number().int().positive().nullable().optional(),
      asks: z.enum(STEP_QUESTION_KINDS as unknown as [string, ...string[]]).nullable().optional()
        .describe('Completing this step asks for an answer of this kind.'),
      answerSchedulesNextStep: z.boolean().optional()
        .describe('With asks: "date", the answer becomes the next step\'s date ("Book haircut" answered with the appointment puts "Get haircut" on that day).'),
      notes: z.string().nullable().optional().describe('A note shown while this step is current. null clears; omit to keep.'),
      link: z.string().nullable().optional().describe('This step\'s link: a web address or app scheme ("youtube://"). null clears; omit to keep.'),
      medication: z.object({
        name: z.string().describe('Use the spelling list_medication_logs already has.'),
        amount: z.number().positive().nullable().optional(),
        unit: z.string().nullable().optional().describe('E.g. "mg". Give it with amount, or neither.'),
      }).nullable().optional().describe('Completing this step logs a dose of this medicine, in place of the task\'s own while the step is current. null clears; omit to keep.'),
    })).describe('At least two. One task that becomes each step in turn: completing a step brings up the next.'),
    stepsFollowSchedule: z.boolean().optional()
      .describe('On a repeating chain: each step waits for the next date on the schedule, instead of coming up as soon as the last one is done.'),
  }).nullable().optional()
    .describe('Steps done in turn, each appearing when the one before is done; a repeating task restarts the chain on its schedule. Not subtasks (a checklist done together). null removes it.'),
  target: z.object({
    count: z.number().int().optional().describe('2 to 99. Omit it with everyMinutes: the app works the count out from the cadence and the time window.'),
    per: z.enum(['day', 'week']),
    unit: z.string().nullable().optional().describe('E.g. "glasses". Optional.'),
    everyMinutes: z.number().int().nullable().optional()
      .describe('Per day only: one unit every N minutes (5 to 240) across the task\'s window, or the person\'s active hours ("look away every 20 minutes" with window 09:00 to 18:00). The count follows the window, so set it in the same call. Not with allowOvershoot or rampUp. null: a plain count.'),
    remind: z.boolean().optional()
      .describe('Per day, count 2 or more: notify as each unit falls due (it reaches the Apple Watch). A few are scheduled ahead, the rest as the app is opened.'),
    countdownSeconds: z.number().int().nullable().optional()
      .describe('With remind: tapping a notification opens a countdown card of this many seconds (5 to 300) over whatever the person is doing. For the 20/20/20 rule use everyMinutes 20, remind true and countdownSeconds 20. null: none.'),
    onlyAtPlaces: z.array(z.string()).nullable().optional()
      .describe('With remind: notify only at these saved places, by name (each needs a map pin). Checked when the app is opened, never in the background, so notifications stop within about 2 hours of leaving. [] or null: anywhere.'),
    allowOvershoot: z.boolean().optional().describe('Per day only: keep counting past the target.'),
    coinsPerTap: z.boolean().optional().describe('Pay each tap its share of the coins instead of all at the target (same total). Omit to leave as is.'),
    restAfterLog: z.boolean().optional().describe('Weekly only: once a log puts it on pace, hide it for the rest of that day only, instead of until its next unit falls due (which can be days). Ignored with alwaysVisible. Omit to leave as is.'),
    timePerUnit: z.number().int().min(1).max(180).nullable().optional().describe('A countdown per unit, 1 to 180 minutes (30 for reading in chunks), restarting at each log; never blocks logging early. Use instead of timed, which a target cannot have. null removes it. Omit to leave as is.'),
    alwaysVisible: z.boolean().optional().describe('Keep it on Today all day (weekly: all week) instead of hiding while on pace; pacing still runs. How to keep a rotation up. Omit to leave as is.'),
    rampUp: z.object({
      add: z.number().int().describe('How much to add to the count each time, 1 to 20.'),
      every: z.number().int().describe('How many days (weeks, for a weekly target) the target has to be met before each increase, 1 to 60.'),
      upTo: z.number().int().nullable().optional().describe('The count to stop at, above the current count and at most 99. Omit to climb to 99.'),
    }).nullable().optional()
      .describe('Raise the count as it keeps being met ("10 push-ups a day, add 2 after every 3 days I hit it, up to 30"). A missed day neither counts nor resets. Not with allowOvershoot. null turns it off.'),
    firstWeek: z.enum(['fewer', 'full']).optional()
      .describe('When a weekly target is first set: "fewer" (default) scales the first week to the days left (3 a week set on Thursday asks for 2); "full" asks the whole count.'),
  }).nullable().optional()
    .describe('Done several times: "water 8 times a day", "run 3 times a week". Makes the task repeat daily or weekly if it did not. null removes it.'),
  timed: z.object({
    minutes: z.number().int().optional().describe('1 to 1440.'),
    seconds: z.number().int().optional().describe('For a countdown under a minute, e.g. 45. Use this or minutes, not both.'),
  }).nullable().optional()
    .describe('A countdown run once started ("stretch for 15 minutes"); sets estimate and effort unless named. Not for a subtask. null removes it.'),
  rotation: z.object({
    members: z.array(rotationMemberSchema).describe('At least two different members, in order: a name, or { title, timesPerWeek (1 to 7), workoutRoutineId or workoutProgramId } (a workout member\'s pill starts it, and finishing logs it). A bare name keeps its count and workout.'),
  }).nullable().optional()
    .describe('A set done each week in any order ("three runs and a bike ride"). Each member once a week unless timesPerWeek; the target is their sum. A task with no repeat becomes weekly. Re-sending a name keeps its history. null removes it.'),
  healthTarget: z.object({
    metric: z.enum(['steps', 'sleepHours', 'exerciseMinutes', 'activeEnergyKcal', 'standHours']),
    target: z.number().int().optional().describe('In the metric\'s own unit. Defaults to the app\'s starting value: 8000 steps, 8 hours, 30 minutes, 500 kcal, 12 hours.'),
    followGoal: z.boolean().optional().describe('exerciseMinutes, activeEnergyKcal and standHours only: use the goal set in Fitness instead of target.'),
  }).nullable().optional()
    .describe('Ready to check off once Apple Health reaches a number today. Only sets it up: it can\'t be read from here, so never say whether it was reached. Never completes the task. null removes it.'),
  supply: z.object({
    count: z.number().int().describe('How many are left now, 0 to 999. 0 means it has run out.'),
    unit: z.string().nullable().optional().describe('E.g. "filters".'),
    refillCount: z.number().int().nullable().optional().describe('How many arrive per restock.'),
    reorderAt: z.number().int().optional().describe('Offer to reorder when this many are left. At least 1; default 1.'),
    leadDays: z.number().int().nullable().optional().describe('Days a delivery takes, 0 to 365.'),
  }).nullable().optional()
    .describe('Stock that drops by one per completion ("12 filters left") and asks to reorder when low. Needs a repeat; not for a subtask. null removes it.'),
  window: z.object({
    start: z.string().nullable().optional().describe('"HH:MM" (24-hour) it shows from, or "sunrise"/"sunset" with an offset up to 180 minutes ("sunset-30"), which moves with the sun.'),
    end: z.string().nullable().optional().describe('"HH:MM" after which it counts as missed. On an "avoid" habit, the day counts clean from then if no slip was logged ("no snacking until 5pm" is "17:00"). Or sunrise/sunset as for start ("sunset" for "before dark").'),
  }).nullable().optional().describe('A time of day to do it in. null removes it.'),
  habit: z.enum(['do', 'avoid']).optional()
    .describe('"avoid": a habit of NOT doing something ("no phone in bed"), never completed; its streak counts days held off. window.end counts a day clean at a time; log_slip records a slip. Plain tasks only, not a chain or target.'),
  slipAllowance: z.number().int().min(1).max(20).nullable().optional()
    .describe('Avoid habits: slips a day that are counted but leave the streak alone and cost nothing; the next one resets it. null: the first slip resets it.'),
  dueDaysFromEvent: z.number().int().optional()
    .describe('Instead of dueDate: days from the project\'s event date, negative for before (-60 for "60 days before"). Becomes a plain date; moving the event with moveTasks moves it.'),
  deadlineDaysFromEvent: z.number().int().optional()
    .describe('Instead of deadline: days from the project\'s event date, as dueDaysFromEvent.'),
  dueEndOfMonthAfterEvent: z.number().int().min(0).optional()
    .describe('Instead of dueDate: the last day of the month N after the event\'s (0 its own month).'),
  deadlineEndOfMonthAfterEvent: z.number().int().min(0).optional()
    .describe('Instead of deadline: as dueEndOfMonthAfterEvent.'),
  waitsOn: z.array(z.string()).optional()
    .describe('Ids of tasks this one waits on: it stays hidden until they are all done. [] clears it.'),
  waitForSeriesEnd: z.boolean().optional()
    .describe('With waitsOn on a repeating task: keep waiting until its last repeat is done, not just the next one. A task that repeats with no end never releases this one.'),
  onlyIfAnswer: z.object({
    taskId: z.string().describe('A task that asks a Yes/No or pick-one question when completed.'),
    answers: z.array(z.string()).min(1).describe('The answers that show this task, spelled as the question offers them.'),
  }).nullable().optional()
    .describe('A branch: waits for that answer, then shows only for these answers; any other marks it not needed (off every list and out of the project\'s count), as does waiting only on not-needed tasks. null removes it.'),
  followUp: z.object({
    everyN: z.number().int().optional().describe('2 to 99. Give this or atEnd.'),
    atEnd: z.boolean().optional().describe('Add the task once, when the repeat ends instead of every Nth time. The repeat needs a count or end date.'),
    title: z.string(),
    notes: z.string().optional(),
    estimatedMinutes: z.number().int().positive().nullable().optional(),
    oneAtATime: z.boolean().optional().describe('Don\'t add another while the last one is still open.'),
  }).nullable().optional()
    .describe('Repeating tasks only: every Nth completion also adds a separate task ("Replace running shoes" every 4th run), or with atEnd once when the repeat ends. null removes it.'),
  personIds: z.array(z.string()).optional()
    .describe('People it is about or with, by id from list_people; it shows on their page. [] clears.'),
  linkUrl: z.string().nullable().optional().describe('A web address or app link the task row opens. Tracking parameters (utm_*, fbclid and the like) are removed from a web address. null clears it.'),
  phoneNumber: z.string().nullable().optional().describe('A number the task row can call, as written. null clears it.'),
  emailAddress: z.string().nullable().optional().describe('An address the task row can email. null clears it.'),
  location: z.string().nullable().optional().describe('The place it happens, as free text. null clears it.'),
  vacationPause: z.boolean().optional()
    .describe('Hide it, keeping its streak, while vacation mode is on.'),
  slotIn: z.boolean().nullable().optional()
    .describe('On a full day: true lets the phone hold it for a lighter one (one waiting task still shows each day, longest wait first, at most slotInMaxWaitDays, default 3, never past its deadline); false keeps its date despite its category; null follows the category. Only a dated task that is not a daily repeat or target, every-N-hours, a meter, weather wait or timed reminder.'),
  templateId: z.string().nullable().optional()
    .describe('A template (list_templates) the row offers to run ("Run <name>"), for one whose questions can\'t be answered yet: the person answers on the phone, and running it checks the task off. null removes it.'),
  experimentId: z.string().nullable().optional()
    .describe('A planned experiment (list_experiments). The row offers "Start <label>", which starts it today and checks the task off; a plain check-off asks first. With waitsOn, trials start one at a time. null removes it. plan_experiment makes the experiment and this task in one step.'),
  workoutRoutineId: z.string().nullable().optional()
    .describe('A routine (list_workouts; save_routine). The row offers Start workout, and finishing it completes the task (completing the task never logs one). Clears workoutProgramId. null removes it.'),
  workoutProgramId: z.string().nullable().optional()
    .describe('A program (list_workouts; save_program) instead of a routine: the row starts its next routine, and finishing it completes the task. Clears workoutRoutineId. null removes it.'),
  medication: z.object({
    name: z.string().describe('Use the spelling list_medication_logs already has.'),
    amount: z.number().nullable().optional(),
    unit: z.string().nullable().optional().describe('E.g. "mg".'),
    also: z.array(z.object({
      name: z.string().describe('Use the spelling list_medication_logs already has.'),
      amount: z.number().nullable().optional(),
      unit: z.string().nullable().optional().describe('E.g. "mg".'),
    })).max(4).optional()
      .describe('More medicines taken with it ("Iron + Vitamin C"), each dosed on completion and taken back on reopen. Replaces the list; [] clears. Not with a target.'),
  }).nullable().optional()
    .describe('Completing it logs a dose of this medicine ("take vitamin D"); reopen_task undoes it. null stops it.'),
  logsMeal: z.object({
    slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'other']).describe('other: outside any meal. It cannot go with byTime.'),
    savedMealId: z.string().nullable().optional().describe('A saved meal id (list_saved_meals) to log straight away. Leave it out and the phone asks what was eaten.'),
    byTime: z.boolean().optional().describe('Choose the meal from the time of day it is completed instead, with slot as the fallback.'),
    servings: z.number().positive().max(20).optional().describe('With savedMealId: how many times the saved meal is logged when the task is completed, e.g. 2 or 1.5. Default 1. The row steps it in halves.'),
  }).nullable().optional()
    .describe('Completing it logs to the food log under this meal; reopen_task undoes it. Replaces the whole setting (name the saved meal again to keep it). null stops it, e.g. before using medication instead.'),
  deadlineRule: z.object({
    daysBeforeDate: z.number().int().optional(),
    daysAfterDate: z.number().int().optional(),
    dayOfMonth: z.union([z.number().int(), z.literal('last')]).optional().describe('Monthly repeats only: a day of the date\'s own month.'),
  }).nullable().optional()
    .describe('A deadline worked out from the date on every occurrence, instead of a fixed deadline: give one of the three. Needs a date. null drops the rule and the deadline.'),
  reminderRule: z.object({
    daysBeforeDate: z.number().int().optional().describe('0 for the day itself.'),
    at: z.string().optional().describe('With daysBeforeDate: "HH:MM". Defaults to the time of the reminder it already has.'),
    whenItSurfaces: z.literal(true).optional().describe('Remind the moment it comes back into view (off a defer, or when its time of day opens).'),
  }).nullable().optional()
    .describe('A reminder placed by rule on every occurrence instead of at a fixed time. A reminderTime given on its own replaces a rule. null drops the rule and the reminder.'),
};

/**
 * The task fields a nested task takes (a project step, a batch update): the
 * plain ones. The parts that are a whole object of their own (a repeat rule, a
 * target, a chain...) are about 30 KB of schema, and nesting them
 * repeated that in every tool that holds a task. They are set with update_task,
 * which takes the full set. The nested objects are `.strict()` so naming one
 * of them is an error that says so, never a field quietly dropped.
 */
const {
  repeat: _repeat, target: _target, chain: _chain, rotation: _rotation, followUp: _followUp,
  supply: _supply, healthTarget: _healthTarget, timed: _timed, reminderRule: _reminderRule,
  deadlineRule: _deadlineRule, onlyIfAnswer: _onlyIfAnswer, medication: _medication, logsMeal: _logsMeal,
  ...coreTaskFieldsShape
} = taskFieldsShape;
const ADVANCED_TASK_FIELDS_NOTE = 'Repeat, target, chain, rotation, follow-up, supply, health target, timed, reminder and deadline rules, medication, logsMeal and onlyIfAnswer are not accepted here; set them with update_task.';
/**
 * create_task takes the plain fields too: the advanced ones are set with
 * update_task on the new task, so their 20 KB of schema is sent once rather
 * than with both tools. They stay in its schema as bare names so a call that
 * sends one is refused with what to do, since a tool's top level drops a field
 * it doesn't list without a word.
 */
const ADVANCED_TASK_FIELD_NAMES = Object.keys(taskFieldsShape).filter(k => !(k in coreTaskFieldsShape));
const refusedAdvancedTaskFields = Object.fromEntries(ADVANCED_TASK_FIELD_NAMES.map(k => [k, z.unknown().optional()]));

/** What one variant (a brand and variant pair) can change, shared by save_grocery_box and the `variants` of update_grocery_item. */
const GROCERY_BOX_EDIT = {
  boxId: z.string().optional(),
  brand: z.string().nullable().optional(),
  variant: z.string().nullable().optional(),
  note: z.string().optional(),
  rating: z.enum(['loved', 'fine', 'avoid']).nullable().optional().describe('How it was: loved (Loved it), fine (It was fine) or avoid (Never again); null clears it. Put the reason in note ("too sweet"). Rate a variant only once the person has tried it, never from what they bought.'),
  gtin: z.string().optional().describe('The barcode printed on the package, digits only or as scanned. A scan of it then lands on this variant. A code belongs to one variant at a time: it moves here from whichever variant held it. A store\'s own by-weight code is refused.'),
  delete: z.boolean().optional(),
};

/** What one catalog edit can change, shared by update_grocery_item and update_grocery_items. */
const GROCERY_ITEM_EDIT = {
  id: z.string().optional(),
  name: z.string().optional().describe('The item by name, when you have no id.'),
  rename: z.string().min(1).optional().describe('A new name. Refused if another item has it; merge_grocery_items joins two items that are the same thing.'),
  aisle: z.string().optional(),
  quantity: z.string().nullable().optional(),
  note: z.string().optional(),
  priceMinor: z.number().int().positive().nullable().optional().describe('The last price in minor units (cents), or null to clear. Paired with the current quantity.'),
  priceStore: z.string().optional().describe('With priceMinor: the store it was seen at, which also updates that store\'s link if it has one.'),
  kindOf: z.string().nullable().optional().describe('The generic this item is a kind of ("white onion" is a kind of "onion"), or null.'),
  foodType: z.array(z.enum(['vegetable', 'fruit', 'legume', 'grain', 'protein', 'dairy', 'nuts', 'sauce', 'herb'])).nullable().optional().describe('What kind of food it is, which decides which of a recipe\'s blanks it can fill ("tofurky" is protein). Replaces the list; [] means it fills none; null goes back to the app\'s guess from the name. get_grocery_item shows the guess with foodTypeGuessed.'),
  alsoCalled: z.array(z.string()).optional().describe('Replaces the item\'s other names ("kombu" on dashima): the same thing under another word, unlike kindOf. A recipe line using one resolves to this item. [] clears them. A name another item already uses is refused and said so in the result.'),
  preferredBoxId: z.string().nullable().optional().describe('The id of a variant (a `boxes` id from get_grocery_item), or null for none.'),
  onlyPreferredBrand: z.boolean().optional(),
  linkStores: z.array(z.string()).optional().describe('Stores it can be bought at, by name or id.'),
  unlinkStores: z.array(z.string()).optional(),
  addSubstitutes: z.array(z.object({
    name: z.string().optional(), itemId: z.string().optional(),
    note: z.string().nullable().optional(),
    ratioFrom: z.string().nullable().optional().describe('With ratioTo: "1 cup butter" = "3/4 cup oil".'),
    ratioTo: z.string().nullable().optional(),
    standing: z.boolean().optional().describe('Always use this instead, in recipes.'),
    either: z.boolean().optional().describe('The two are interchangeable and each cooking says which was used (written both ways, and not together with standing). Recipes asking for either one hold their nutrition, shopping and pantry use until update_meal picks which; give picks there.'),
    bothWays: z.boolean().optional(),
  })).optional(),
  removeSubstitutes: z.array(z.string()).optional().describe('Substitute items to remove, by name or id.'),
  variants: z.array(z.object(GROCERY_BOX_EDIT)).max(20).optional().describe('Variants (a brand and variant pair) to add, edit or delete on this item, applied after any rename, so renaming "Tums" to "antacid" can keep "Tums" as a brand in the same call. Each entry is what save_grocery_box takes: omit boxId to add one, pass boxId to edit it, delete: true to remove it.'),
};

function registerWriteTools(
  server: McpServer,
  replica: Replica,
  withWrite: <T>(fn: () => T) => Promise<T>
): void {
  server.tool(
    'create_task',
    "Add a task with the plain fields: dates, category, tags, project, priority, a reminder, a time window, blockers it waits on, a habit of not doing something and the rest. To make it repeat, a chain of steps, a daily or weekly target, a countdown (timed), a weekly rotation, an Apple Health target, a supply, a follow-up, a medication or meal it logs, or a branch on an answer, create it and then set those with update_task on its id, in the person's same request. It needs a category (see list_categories) unless its project has a default one, or inbox is true; the app's other defaults apply (its time-of-day segment, title rules), and an invalid combination is refused with every problem listed. The result is the task in full, as get_task shows it, so check it says what you meant.",
    {
      title: z.string().min(1),
      ...coreTaskFieldsShape,
      parentId: z.string().nullable().optional().describe('Makes this a subtask (a checklist item) of that task.'),
      inbox: z.boolean().optional().describe("Put it in the Inbox, untriaged, for the person to file and date themselves: for something they asked to see there, or a step left for them to do whenever they choose. Takes no category, date, tags, project, time of day, window, reminder, priority or blocker, and the new-task defaults and title rules aren't applied; notes, a link and an estimate are fine."),
      ...refusedAdvancedTaskFields,
    },
    async input => {
      const sent = ADVANCED_TASK_FIELD_NAMES.filter(k => (input as Record<string, unknown>)[k] !== undefined);
      if (sent.length > 0) {
        return json({ error: `create_task does not take ${sent.join(', ')}. Create the task without ${sent.length === 1 ? 'it' : 'them'}, then set ${sent.length === 1 ? 'it' : 'them'} with update_task on the new task's id.` });
      }
      try {
        const result = await withWrite(() => createTask(replica, input as Parameters<typeof createTask>[1]));
        return json(withLink(result, LINKS?.task(result.task.id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not create the task.' });
      }
    }
  );

  server.tool(
    'update_task',
    'Edit a task. Only the fields you name change; null clears one that can be empty, and repeat, chain, target, timed, rotation, healthTarget, supply, window and followUp each replace that whole part. Uses the same rules as editing in the app: changing the repeat re-anchors the schedule, and on a task with several dates the content edit also applies to its later dates (the result says how many). A deadline written to a task whose deadline is worked out from its date (deadlineRule on get_task) replaces that rule with the fixed date, and the result says so. A target on a task that follows the food log\'s water goal (followsWaterTarget) is refused, since the app sets that count each day. Completed and archived tasks are refused. A checklist item is a task of its own: pass its id, from get_task\'s subtasks. To move one occurrence of a repeating task, use defer_task instead of dueDate.',
    {
      id: z.string().min(1),
      title: z.string().optional(),
      ...taskFieldsShape,
      futureFollowUps: z.boolean().optional().describe('Only for a follow-up task (get_task shows addedByFollowUp with ruleLive true): also write the fields you changed into the repeating task\'s follow-up rule, so the ones added later start from them. The app asks this as "This task / This and future tasks", so ask the person which they mean; leave it out for this task only.'),
    },
    async ({ id, futureFollowUps, ...input }) => {
      try {
        return json(withLink(await withWrite(() => updateTask(replica, id, input as TaskFieldsInput, futureFollowUps ? { futureFollowUps } : undefined)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not update the task.' });
      }
    }
  );

  // The fields create_recipe and update_recipe share.
  const recipeFields = {
    ingredients: z.array(z.object({
      text: z.string().min(1),
      section: z.string().nullable().optional(),
      alternativeGroup: z.string().nullable().optional(),
      optional: z.boolean().optional().describe('True for a line a cook may leave out ("crusty bread, for serving"): a planned meal shops for it and counts it only when the meal includes it (update_meal\'s optional). Omit to leave a kept line\'s answer alone; false makes it required again.'),
      excludeFromNutrition: z.boolean().optional().describe('True leaves this line out of the recipe\'s nutrition total, for flavoring taken out before eating (kombu, a bay leaf) or a garnish. Omit to leave a kept line\'s answer alone; false counts it again.'),
    })).optional(),
    steps: z.array(z.object({
      text: z.string().min(1),
      section: z.string().nullable().optional(),
      timerSeconds: z.number().int().nullable().optional().describe('Only when the sentence does not say how long (cook mode reads "for 10 minutes" itself).'),
      note: z.string().nullable().optional().describe('The cook\'s own note on this step.'),
      onlyWith: z.array(z.string()).nullable().optional().describe('Names of this recipe\'s own either/or options (an ingredient line or a used recipe in an alternativeGroup) the step applies to; cook mode skips it when another option is picked. Omit to leave a kept step as it is; null clears it.'),
    })).optional(),
    servings: z.number().int().positive().nullable().optional(),
    servingsMax: z.number().int().positive().nullable().optional().describe('The top of a range: "serves 4-6" is servings 4, servingsMax 6.'),
    recipeYield: z.string().nullable().optional().describe('What it makes when a person-count does not fit: "3 cups", "2 dozen cookies".'),
    estimatedMinutes: z.number().int().positive().nullable().optional().describe('Total time, start to table.'),
    prepMinutes: z.number().int().positive().nullable().optional().describe('Hands-on prep time.'),
    mealType: z.enum(['breakfast', 'lunch', 'dinner', 'side', 'condiment', 'snack', 'dessert', 'beverage']).nullable().optional(),
    tags: z.array(z.string()).optional(),
    sourceUrl: z.string().nullable().optional(),
    sourcePage: z.string().nullable().optional().describe('The page in its cookbook, as printed.'),
    author: z.string().nullable().optional().describe('Who wrote it, for a recipe not in a cookbook (a book\'s recipes take the book\'s author).'),
    notes: z.string().optional(),
    vote: z.enum(['loved', 'liked', 'never']).nullable().optional().describe('The person\'s own rating. Set it only on their word.'),
    upNext: z.boolean().optional().describe('On the Up next shelf.'),
    leftoverKeepDays: z.number().int().nullable().optional().describe('Days its leftovers keep, 0 to 365; null for the app default.'),
    cookedWeightG: z.number().int().nullable().optional().describe('What the whole finished dish weighs in grams, as written (1 to 50000; null clears). Counts a used recipe\'s ingredients in whole, so a composed recipe\'s weight includes its parts. Logging a plate divides by it.'),
    ovenTemp: z.number().int().nullable().optional().describe('The oven temperature it is cooked at, exactly as the recipe writes it (150 to 600 in F, 70 to 320 in C; null clears). Cook mode lists it as "Preheat oven" on the mise en place screen, converted to the reader\'s units. One figure for the whole dish; a recipe that changes the heat keeps that in its steps.'),
    ovenTempUnit: z.enum(['F', 'C']).optional().describe('The unit ovenTemp is written in. Omit to keep the recipe\'s current unit (F for a new one).'),
    ovenTempStep: z.number().int().nullable().optional().describe('For a recipe that turns the oven on partway through: the 1-based place of that step in its steps (counted after any steps sent in this call). Cook mode then shows the Preheat oven line as "At step N" and a reminder on that step instead of asking to preheat before starting. null or 1 means before cooking starts. Needs an ovenTemp.'),
    components: z.array(z.object({
      recipeId: z.string().min(1),
      choiceGroup: z.string().nullable().optional(),
      amountUsed: z.string().max(24).nullable().optional().describe('How much of that recipe\'s batch goes into this one: "1 tbsp", "2 fillets", or "1/4" for a quarter of the batch. Nutrition counts only this much; without it the whole batch counts. Omit to leave an existing amount alone, null to clear it.'),
    })).optional().describe('Other saved recipes used inside this one (the crust, the sauce), replacing the list. Ones sharing a choiceGroup are alternatives: one is cooked.'),
    blanks: z.array(z.object({
      label: z.string().optional().describe('The heading it reads under ("Vegetables", "Something crunchy"). Defaults to the kind\'s own name.'),
      kind: z.enum(['vegetable', 'fruit', 'legume', 'grain', 'protein', 'dairy', 'nuts', 'sauce', 'herb']).nullable().optional().describe('The kind of food that fills it from the kitchen. Null (or left out) for a blank filled only from suggestions, which then needs a label.'),
      pick: z.union([z.enum(['one', 'any']), z.number().int().min(1).max(6)]).optional().describe('How many things may fill it: "one", "any" (the default), or up to a number.'),
      amount: z.string().max(60).optional().describe('The whole amount the picks share ("2 cups"); split evenly across what is picked.'),
      suggestions: z.array(z.string()).optional().describe('Names offered every time whether or not they are in the kitchen ("feta", "goat cheese").'),
      neverOffer: z.array(z.string()).optional().describe('Names this blank must never offer, even from the kitchen ("baguette" for a grain bowl). Left out keeps the blank\'s current list; [] clears it.'),
    })).optional().describe('For a dish made from what is around (a grain bowl, a frittata): blanks filled from the kitchen each time it is cooked, replacing the list. A blank contributes nothing to shopping or nutrition until a meal fills it (update_meal\'s fills). Use one instead of a long list of optional lines.'),
    prepTasks: z.array(z.object({
      title: z.string().min(1),
      offsetDays: z.number().int().optional().describe('Days before the meal, -7 to 1 (default -1, the day before).'),
      reminderOffsetMinutes: z.number().int().nullable().optional().describe('Minutes before the task is due to remind, 0 to 1440; null for none.'),
    })).optional().describe('Tasks the app writes ahead of a planned meal of it ("soak the beans"), replacing the list.'),
  };

  server.tool(
    'create_recipe',
    'Save a recipe to the app: from a page, a photo, or a conversation. Give ingredients as the lines a recipe prints ("2 cloves garlic, minced"), one per entry; the app reads the amount, the name and the prep out of each. Put a heading in section ("For the sauce"), and give lines that are alternatives ("serrano or jalapeño") the same alternativeGroup, one line each, never one line with "or". Refused if a recipe with that name is already in that cookbook. The result counts the ingredient lines the app could read.',
    {
      name: z.string().min(1),
      cookbook: z.string().nullable().optional().describe('A cookbook by title. Created if there is none by that name.'),
      ...recipeFields,
    },
    async input => {
      try {
        return json(await withWrite(() => saveRecipe(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the recipe.' });
      }
    }
  );

  server.tool(
    'update_recipe',
    'Change a saved recipe (ids from list_recipes). Only what you name changes. ingredients, steps, components and prepTasks each replace the whole list, so send the full set, in the same form as create_recipe (one line per ingredient, alternatives sharing an alternativeGroup); a step whose text is unchanged keeps its timer, note and the cook questions asked about it. cookbook moves it to another book by title (made if new), or null takes it out of one; a move clears a page that belonged to the old book. When two books share a title, naming the title of the book the recipe is in keeps it there, and naming a shared title for any other recipe is refused until one book is renamed. A rename or move is refused if that cookbook already has a recipe of that name; planned meals made from it are retitled. For a small edit (one step, one note, one ingredient) use patch_recipe instead: this tool rewrites whole lists. An ingredient line that is still wanted (same name, heading, prep and purpose) keeps its row, so the choices planned meals made still point at it.',
    {
      id: z.string().min(1),
      name: z.string().min(1).optional(),
      cookbook: z.string().nullable().optional(),
      ...recipeFields,
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateRecipe(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the recipe.' });
      }
    }
  );

  server.tool(
    'patch_recipe',
    'Make small edits to a saved recipe without resending its lists (update_recipe replaces whole lists, so a small edit means resending every line). Give changes in order; each applies to the recipe as the earlier ones left it, and all land or none do. Steps and ingredients are numbered from 1 in the order get_recipe lists them. op is setStepNote (step, note; null clears), setStepOnlyWith (step, onlyWith: names of the recipe\'s either/or options; null clears), insertStep (at, text, optional section, note, onlyWith), replaceStep (step, text; keeps its timer, note and cook questions), removeStep (step), insertIngredient (at, text as printed, optional section and alternativeGroup), replaceIngredient (ingredient, text; keeps its id and group unless alternativeGroup is given), setIngredientNutrition (ingredient, excludeFromNutrition: true leaves the line out of the recipe\'s nutrition total, false counts it again), removeIngredient (ingredient). insertIngredient and replaceIngredient also take excludeFromNutrition. at is the position the new line takes, 1 to the length + 1. Pass expect (a snippet the line must contain) on every change to an existing line: a number read from an older copy of the recipe is refused instead of editing the wrong line.',
    {
      id: z.string().min(1),
      changes: z.array(z.object({
        op: z.enum(['setStepNote', 'setStepOnlyWith', 'insertStep', 'replaceStep', 'removeStep', 'insertIngredient', 'replaceIngredient', 'setIngredientNutrition', 'removeIngredient']),
        step: z.number().int().positive().optional(),
        ingredient: z.number().int().positive().optional(),
        at: z.number().int().positive().optional(),
        expect: z.string().optional(),
        text: z.string().optional(),
        section: z.string().nullable().optional(),
        note: z.string().nullable().optional(),
        onlyWith: z.array(z.string()).nullable().optional(),
        alternativeGroup: z.string().nullable().optional(),
        excludeFromNutrition: z.boolean().optional(),
        cookedInPan: z.boolean().optional().describe('setIngredientNutrition on a cooking fat (oil, butter, ghee): true counts only part of it toward nutrition because some stays in the pan; false counts all of it. Without an answer the recipe steps decide.'),
      })).min(1).max(50),
    },
    async ({ id, changes }) => {
      try {
        return json(await withWrite(() => patchRecipe(replica, id, changes)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not edit the recipe.' });
      }
    }
  );

  server.tool(
    'update_cookbook',
    'Rename a cookbook or change its author. Every recipe in it takes the new title and author. Refused when another book already has that title and author; merge_cookbooks joins two copies of one book.',
    {
      id: z.string().min(1),
      title: z.string().min(1).optional().describe('Leave out to keep the title.'),
      author: z.string().nullable().optional().describe('Leave out to keep the author; null to clear it.'),
    },
    async ({ id, title, author }) => {
      try {
        return json(await withWrite(() => updateCookbook(replica, id, title, author)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that cookbook.' });
      }
    }
  );

  server.tool(
    'merge_cookbooks',
    'Two entries that are the same book, made one: every recipe in mergeId moves to keepId, and mergeId is gone. Not undoable from here.',
    { keepId: z.string().min(1), mergeId: z.string().min(1) },
    async ({ keepId, mergeId }) => {
      try {
        return json(await withWrite(() => mergeCookbooks(replica, keepId, mergeId)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not merge those cookbooks.' });
      }
    }
  );

  server.tool(
    'delete_cookbook',
    'Delete a cookbook. Its recipes stay, no longer in a book but still naming it as their source. Not undoable from here; merge_cookbooks is the way to fold a duplicate into the real one.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteCookbook(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that cookbook.' });
      }
    }
  );

  server.tool(
    'log_cook_time',
    'Record how long cooking a recipe took, timed on the person\'s own clock: the same record the recipe\'s cook timer keeps ("took 32m last time"), which also fills in its time the first time.',
    { id: z.string().min(1), minutes: z.number().int().positive() },
    async ({ id, minutes }) => {
      try {
        return json(await withWrite(() => logCookTime(replica, id, minutes)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that.' });
      }
    }
  );

  server.tool(
    'delete_recipe',
    'Delete a saved recipe. Not undoable from here. Planned meals made from it keep their title but no longer link to a recipe. Prefer update_recipe when the person only wants it changed.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteRecipe(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the recipe.' });
      }
    }
  );

  /** The parts of an estimated meal. The app reads each one as it reads the total, and drops what it cannot. */
  const breakdownSchema = z
    .array(z.object({ label: z.string().min(1).describe(`At most ${ESTIMATE_FIELD_MAX_LENGTH} characters.`), amounts: z.record(z.number().nonnegative()) }))
    .max(12)
    .describe('The total split across what the description named, one line per thing, each with its own amounts. For every nutrient the lines must add up to the total. Skip for a single item.');

  server.tool(
    'log_food',
    `Log something the person ate, with your estimate of its nutrition for the whole amount eaten. Amounts are keyed ${ESTIMATE_KEY_LIST.join(', ')}; leave out any you cannot estimate (absent is not zero). Vitamins and minerals are not estimated: a supplement's come from its label (set_supplement_nutrients). The preview's details give the figures as the app read them: show the person, and confirm once they agree, since the app never stores an estimate nobody looked at. When the description names more than one thing (a drink, a pretzel and a dessert), also give a breakdown: one line per thing, each with its own amounts, adding up to the total for every nutrient (a breakdown that does not add up is refused). It is kept on the entry so the person can see what each part contributed; skip it for a single item. The entry is marked as estimated. It is not in Apple Health when this returns: the phone writes it there the next time the app is opened, if Health writing is on there, so never say it is already in Health. It is held by default: it counts in their day but is not written to Health until they confirm it on the phone, or ${HELD_RELEASE_WORDS} passes. Pass hold: false only when the person says it is already eaten and the amount is final.`,
    {
      label: z.string().min(1).describe(`The entry's name, at most ${ESTIMATE_FIELD_MAX_LENGTH} characters; a longer one is refused. Put the detail of a meal with parts in breakdown.`),
      quantity: z.string().optional().describe('How much, as a number and one unit word, optionally "of" and one food: "1 piece", "2 slices", "1 bowl of pho". The phone asks "how many" from this when the person changes the amount, so keep sizes, weights and brand words out of it (they go in label). Default "1 serving".'),
      amounts: z.record(z.number().nonnegative()),
      breakdown: breakdownSchema.optional(),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).nullable().optional(),
      at: happenedAt('When it was eaten: an ISO date-time, or YYYY-MM-DD. Default now.'),
      hold: z.boolean().optional().describe('Defaults to true: hold it back from Apple Health until the person confirms it on the phone or an hour passes. Pass false only for food already eaten with a final amount.'),
      apply: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => logFood(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that.' });
      }
    }
  );

  server.tool(
    'log_recipe',
    'Log a helping of one of the person\'s saved recipes, with the figures worked out from the recipe as it is now, as logging a dish in the app does. Give grams for what is on the plate (their weighed portion minus the bowl, from list_cookware), measured against the dish\'s cooked weight, or servings for how many helpings. Use this rather than log_food whenever the food is a recipe they have saved (list_recipes has the id; list_food_log with a query shows whether they have logged it before): its nutrition is the recipe\'s own, not your estimate. The entry is marked as estimated and keeps its link to the recipe, so refresh_dish_entry can work it out again later. Refused, with the reason, when the recipe has no cooked weight (for grams), an either/or pair nobody has answered, or too few ingredients with known nutrition; log_food with an estimate is the fallback. For a food already in the log at another amount, duplicate_food_entry.',
    {
      recipeId: z.string().min(1),
      grams: z.number().positive().optional().describe('The weight of the helping on the plate, bowl already subtracted. Give this or servings.'),
      servings: z.number().positive().optional().describe('How many helpings of the recipe, e.g. 1 or 0.5. Give this or grams.'),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).nullable().optional(),
      at: happenedAt('When it was eaten: an ISO date-time, or YYYY-MM-DD for noon that day. Default now.'),
    },
    async ({ recipeId, grams, servings, slot, at }) => {
      try {
        return json(await withWrite(() => logRecipe(replica, { recipeId, grams, servings, slot, at })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that recipe.' });
      }
    }
  );

  server.tool(
    'move_food_entry',
    'Move a food log entry to another day or time (it was logged on the wrong day). The entry is rewritten at the new moment and gets a new id, as moving one in the app does. Refused once the entry is in Apple Health, since only the phone can take the old sample back out; and for water, which log_water records a day at a time.',
    {
      id: z.string().min(1),
      at: z.string().min(1).describe('The new moment: an ISO date-time, or YYYY-MM-DD for noon that day.'),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).nullable().optional().describe('The meal it goes under. Leave out to keep the original\'s; null files it under none.'),
    },
    async ({ id, at, slot }) => {
      try {
        return json(await withWrite(() => moveFoodEntry(replica, id, at, slot)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not move that entry.' });
      }
    }
  );

  server.tool(
    'duplicate_food_entry',
    'Log the same food again ("had the same lunch today"): a copy of an entry at another moment, default now. The original stays. For "the same food, a different amount" give grams (or quantity, e.g. "2 servings") and the copy is re-measured from the food\'s own database or catalog record, exactly as changing the amount in the app does, so the nutrients are scaled for the new amount rather than copied. That works for a measured entry (list_food_log shows grams and a database-style label); an estimated entry has no record to measure against, so it can only be copied as it is. Leave both out to copy at the original amount.',
    {
      id: z.string().min(1),
      at: happenedAt('An ISO date-time, or YYYY-MM-DD for noon that day. Default now.'),
      grams: z.number().positive().optional().describe('Weight of the new helping in grams. Give this or quantity.'),
      quantity: z.string().min(1).optional().describe('The new amount as the app\'s amount field takes it, e.g. "2 servings" or "1 slice". Give this or grams.'),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).nullable().optional().describe('The meal it goes under. Leave out to keep the original\'s; null files it under none.'),
    },
    async ({ id, at, grams, quantity, slot }) => {
      try {
        return json(await withWrite(() => duplicateFoodEntry(replica, id, at, { grams, quantity }, slot)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that again.' });
      }
    }
  );

  server.tool(
    'save_meal_from_entries',
    'Save logged food entries together as a meal, to log the same combination again later in one go.',
    { name: z.string().min(1), entryIds: z.array(z.string().min(1)).min(1) },
    async ({ name, entryIds }) => {
      try {
        return json(await withWrite(() => saveMealFromEntries(replica, name, entryIds)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that meal.' });
      }
    }
  );

  server.tool(
    'save_meal',
    'Save foods as a meal to log again in one go, without logging them first, or with id replace a saved meal\'s foods (its name stays). Each food is one of: a catalog item at an amount (item, an id or name from list_grocery_items, with boxId for one of its brands, and quantity as the food log takes it: "2 tsp", "57 g", "2 cup", "1 serving"); a recipe (recipeId, quantity in servings, default 1); or a described food (label, quantity and amounts, marked as estimated). A catalog item or recipe is measured from its own figures, now and every time the meal is logged, so a corrected panel reaches the meal; an amount its panel cannot measure is refused with the reason. extra adds figures to a catalog item that its panel knows nothing about, for what it is made up with, e.g. extra: { waterMl: 240 } for the cup of water a spoonful of broth base goes into. A food stating only water is refused: water is the day\'s own entry (log_water). The result lists each food\'s figures and the total.',
    {
      id: z.string().optional().describe('A saved meal id (list_saved_meals): replace its foods. Leave out to make a new meal.'),
      name: z.string().optional().describe('The new meal\'s name. Only without id.'),
      foods: z.array(z.object({
        item: z.string().optional().describe('A catalog item id or name.'),
        boxId: z.string().optional().describe('One of the item\'s brands (get_grocery_item lists them as boxes).'),
        recipeId: z.string().optional().describe('A saved recipe, instead of item.'),
        quantity: z.string().optional().describe(`The amount, e.g. "2 tsp", "57 g", "2 cup", "1 serving". For a described food, at most ${ESTIMATE_FIELD_MAX_LENGTH} characters.`),
        label: z.string().optional().describe(`The name it logs under. Defaults to the item (and brand) or recipe name; required for a described food, and at most ${ESTIMATE_FIELD_MAX_LENGTH} characters there.`),
        amounts: z.record(z.number()).optional().describe(`A described food\'s figures for the whole amount, keyed ${ESTIMATE_KEY_LIST.join(', ')}.`),
        extra: z.record(z.number()).optional().describe('Figures added to a catalog item\'s own, for what it is made up with (waterMl for the water it is stirred into).'),
        choice: z.string().optional().describe('Makes this food one option of an either/or: foods sharing a choice name ("Broth") are alternatives, and logging the meal logs only the one that was had. At least two foods need the name for it to be a choice.'),
      })).min(1),
    },
    async input => {
      try {
        return json(await withWrite(() => saveMeal(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that meal.' });
      }
    }
  );

  server.tool(
    'log_saved_meal',
    'Log every food in a saved meal at once, at one moment and meal. Each food becomes its own food log entry. A meal with a choice in it (a food marked choice in list_saved_meals) needs picks naming which option was had; it is refused without them, never defaulted, so ask the person which one.',
    {
      id: z.string().min(1),
      picks: z.record(z.string()).optional().describe('For a meal with choices: each choice\'s name to the label of the option that was had, e.g. { "Broth": "Chicken stock" }. Only the picked food is logged.'),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).nullable().optional(),
      at: happenedAt('An ISO date-time, or YYYY-MM-DD for noon that day. Default now.'),
    },
    async ({ id, slot, at, picks }) => {
      try {
        return json(await withWrite(() => logSavedMeal(replica, id, slot, at, picks)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that meal.' });
      }
    }
  );

  server.tool(
    'delete_saved_meal',
    'Delete a saved meal. What it logged before stays in the food log.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteSavedMeal(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that saved meal.' });
      }
    }
  );

  server.tool(
    'set_nutrition_targets',
    `Set or clear (null) the daily figures the food log reads a day's totals against, keyed ${NUTRIENT_KEY_LIST.join(', ')} (waterMl is the water goal). Set only figures the person gives you: the app ships with no targets and never suggests one, so do not propose a number of your own. list_food_log shows the current ones. Refused while Include health logs is off on the phone, since the copy here may be out of date.`,
    { targets: z.record(z.number().nullable()) },
    async ({ targets }) => {
      try {
        return json(await withWrite(() => setNutritionTargets(replica, targets)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set those targets.' });
      }
    }
  );

  server.tool(
    'mark_food_day',
    'Mark a day of the food log as not fully logged ("I didn\'t log dinner yesterday"), which the app calls "Didn\'t log everything", or count it again with fullyLogged: true. A marked day keeps its entries and is left out of nutrition averages and comparisons. Use it only when the person says they left something out or that a marked day is complete; never guess it from low totals. If they say what they ate, offer log_food instead.',
    {
      day: z.string().describe('The day, YYYY-MM-DD, in their time zone.'),
      fullyLogged: z.boolean().describe('false: something eaten that day is missing from the log. true: count the day again.'),
    },
    async input => {
      try {
        return json(await withWrite(() => markFoodDay(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not mark that day.' });
      }
    }
  );

  server.tool(
    'log_water',
    'Log water the person drank. The app keeps one water entry a day and steps it up a glass at a time, so this adds onto today\'s entry (or the day named by at) rather than adding a row per glass; use it instead of log_food for water. Give the amount as ml or flOz. The result gives the day\'s total so far in the unit the person counts water in. Not in Apple Health yet: the phone writes it there the next time the app is opened, if Health writing is on there.',
    {
      ml: z.number().positive().optional().describe('Millilitres drunk. Give this or flOz.'),
      flOz: z.number().positive().optional().describe('Fluid ounces drunk. Give this or ml.'),
      at: happenedAt('When: an ISO date-time, or YYYY-MM-DD. Default now.'),
    },
    async input => {
      try {
        return json(await withWrite(() => logWater(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that.' });
      }
    }
  );

  server.tool(
    'log_mood',
    'Record a mood check-in: a rating from 1 (low) to 5 (great), and/or change (worse, same or better than their previous check-in, only when they say so; it is not the rating and never worked out from two ratings), and/or symptoms with a severity of 1 (mild) to 3 (severe) or, for a symptom they rate closely, a rating of 1 to 10, context tags ("work", "poor sleep"), and a short note. Dreams and longer writing go in the journal (log_journal_entry). Leave the rating out when the person gave none; an unrated check-in is not a 3. Symptoms and tags are matched to the spellings already in their log. Log only what they told you, never an inference about how they seem.',
    {
      mood: z.number().int().min(1).max(5).nullable().optional(),
      change: z.enum(['worse', 'same', 'better']).nullable().optional(),
      symptoms: z.array(z.object({ name: z.string().min(1), severity: z.number().int().min(1).max(3).optional(), rating: z.number().int().min(1).max(10).optional().describe('1 to 10, for a symptom they rate on the check-in slider. Sets the severity as well (1-3 mild, 4-6 moderate, 7-10 severe), so give a rating or a severity, not both. Leave the symptom out for "none right now".') })).optional(),
      contextTags: z.array(z.string().min(1)).optional(),
      note: z.string().nullable().optional(),
      at: happenedAt('An ISO date-time, or YYYY-MM-DD for a day gone by. Default now.'),
    },
    async input => {
      try {
        return json(await withWrite(() => logMood(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not record that.' });
      }
    }
  );

  server.tool(
    'log_medication',
    'Record a dose taken: the medication, the amount and unit together (or neither), whether it was as-needed, and when. The name is matched to the spelling already in their log, but never folded into a different medicine or strength. If the medicine has a nutrient panel (set_supplement_nutrients), the dose also adds those nutrients to that day\'s food log.',
    {
      name: z.string().min(1),
      amount: z.number().positive().nullable().optional(),
      unit: z.string().nullable().optional(),
      asNeeded: z.boolean().optional(),
      note: z.string().nullable().optional(),
      at: happenedAt('When it was taken: an ISO date-time, or YYYY-MM-DD. Default now.'),
    },
    async input => {
      try {
        return json(await withWrite(() => logMedication(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not record that dose.' });
      }
    }
  );

  server.tool(
    'request_calendar_event',
    'Ask the person\'s phone to add an event to their calendar. The server cannot reach the calendar, so this queues the event and the one device they chose in Settings adds it the next time it syncs; until then it is not on the calendar, so say it is queued, not added. If they have turned on Ask before adding, the event waits as a card in their Inbox for their tap instead (the result says so). Refused when no device is set to add them (get_overview features.calendarRequests). Give start as YYYY-MM-DD for an all-day event (end is then the last day, default the same day), or YYYY-MM-DDTHH:MM in their time zone for a timed one (end defaults to an hour later). Nothing here can change or delete an event once it is added.',
    {
      title: z.string().min(1),
      start: z.string().min(1).describe('YYYY-MM-DD for all day, or YYYY-MM-DDTHH:MM in their time zone.'),
      end: z.string().optional().describe('All day: the last day, YYYY-MM-DD. Timed: YYYY-MM-DDTHH:MM. Default: same day, or an hour after start.'),
      location: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => requestCalendarEvent(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not queue that event.' });
      }
    }
  );

  server.tool(
    'propose_task_device_action',
    'Suggest, never set, something only their phone can do for a task: put its deadline on their calendar, or ring an alarm for it. update_task cannot do either. This puts a card in their Inbox; nothing changes until they tap it, so say it is suggested, not done. A deadline suggestion needs a task that has a deadline (set one with update_task first). An alarm needs at, YYYY-MM-DDTHH:MM in their time zone and ahead of now; ring \'persistent\' repeats every 5 minutes until the task is done. An alarm rings as a system alarm only on phones that support it, and otherwise becomes a plain reminder, which the card says. Ask before suggesting one the person did not mention.',
    {
      taskId: z.string().min(1),
      action: z.enum(['deadline_on_calendar', 'alarm']),
      at: z.string().optional().describe('Alarm only: YYYY-MM-DDTHH:MM in their time zone.'),
      ring: z.enum(['alarm', 'persistent']).optional().describe('Alarm only. Default alarm: rings once.'),
    },
    async input => {
      try {
        return json(await withWrite(() => proposeTaskDeviceAction(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not suggest that.' });
      }
    }
  );

  server.tool(
    'propose_alarm',
    'Suggest, never set, a new alarm that offers a saved focus session when they turn it off: a sheet then shows the tasks picked at that moment and they tap Start. Alarms and saved focus sessions live only on their phone, so this puts a card in their Inbox and nothing exists until they tap it; say it is suggested, not set. It cannot change an alarm they already have. time is HH:MM, 24-hour, in their time zone; days repeats it (omit to ring once). focusName names the session: one they already have under that name is used as it is, otherwise a new one is made from focusTasksFrom (category, project or tag) with focusValue, and focusMinutes (15 to 480, omit for no limit). Omit focusName for a plain alarm. It rings as a system alarm only on phones that support it, and the card fails with that reason otherwise. Ask before suggesting one the person did not mention.',
    {
      time: z.string().describe('HH:MM, 24-hour, in their time zone.'),
      days: z.array(z.enum(WEEKDAYS)).optional().describe('Weekdays it repeats on. Omit to ring once.'),
      label: z.string().optional().describe('The alarm\'s name, e.g. "Start work".'),
      focusName: z.string().optional().describe('The saved focus session to offer, e.g. "Deep work". Reused as it is if they have one by this name.'),
      focusTasksFrom: z.enum(['category', 'project', 'tag']).optional().describe('Only for a new session: what it draws tasks from. Omit for any task.'),
      focusValue: z.string().optional().describe('With focusTasksFrom: the category name, project title or id, or tag.'),
      focusMinutes: z.number().optional().describe('Only for a new session: time available, 15 to 480. Omit for no limit.'),
    },
    async input => {
      try {
        return json(await withWrite(() => proposeAlarm(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not suggest that.' });
      }
    }
  );

  server.tool(
    'cancel_calendar_request',
    'Take back a calendar request that is still pending, or a suggestion still waiting in their Inbox, so the phone never adds it. One already on the calendar can only be removed by the person, in their calendar app.',
    { id: z.string().min(1).describe('The id from list_calendar_requests or request_calendar_event.') },
    async input => {
      try {
        return json(await withWrite(() => cancelCalendarRequest(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not cancel that request.' });
      }
    }
  );

  const entryId = z.string().min(1).describe('The id from the matching list tool.');
  const dayNote = ' It cannot move an entry to another day; for a wrong date, delete it and log it again.';

  server.tool(
    'update_food_entry',
    'Correct a food log entry: its name, its meal slot, and its amount. Two kinds of entry take an amount differently, so check list_food_log first. An entry that was estimated takes quantity and amounts (amounts replaces every figure, so give the full set; the old breakdown is dropped, since its lines would no longer add up, so give a new breakdown with it when the meal has parts). An entry measured against a food\'s own label or database record (it has grams and a database-style label) takes grams, or quantity such as "2 servings", and its nutrients are re-measured from that record, as changing the amount in the app does; do not restate its amounts. A dish logged from a recipe is worked out again from its recipe with refresh_dish_entry (or changed in the app); an entry whose record is gone is changed in the app. One already written to Apple Health is changed only on the phone. To log a different amount as a new entry instead of changing this one, use duplicate_food_entry with grams.' + dayNote,
    {
      id: entryId,
      label: z.string().min(1).optional(),
      quantity: z.string().optional().describe('Estimated entry: the amount in words. Measured entry: the new amount to re-measure ("2 servings").'),
      grams: z.number().positive().optional().describe('Measured entry only: the new weight in grams. The nutrients are re-scaled from its food record.'),
      amounts: z.record(z.number().nonnegative()).optional(),
      breakdown: breakdownSchema.optional(),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).nullable().optional(),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateFoodEntry(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not correct that entry.' });
      }
    }
  );

  server.tool(
    'refresh_dish_entry',
    'Work a dish logged from a recipe out again from the recipe as it is now, at the amount it was logged with (1 serving stays 1 serving). Use it after correcting a recipe, its ingredients or an ingredient\'s nutrition, since an entry keeps the figures from when it was logged. The entry keeps its time, slot and link to the plan; only its figures change, and the result says what they were and are. Refused for an entry written to Apple Health, one with extra lines added to it, and one whose recipe is gone. A food or an estimate is corrected with update_food_entry instead.',
    { id: entryId },
    async ({ id }) => {
      try {
        return json(await withWrite(() => refreshDishEntry(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not refresh that entry.' });
      }
    }
  );

  server.tool(
    'delete_food_entry',
    'Delete a food log entry. Not undoable from here. Refused for an entry already written to Apple Health, which only the phone can remove.',
    { id: entryId },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteFoodEntry(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that entry.' });
      }
    }
  );

  server.tool(
    'update_mood_log',
    'Correct a mood check-in. Only what you name changes; symptoms and contextTags replace the whole list, and null clears the rating, the change or the note. A check-in cannot be left empty: delete it instead.' + dayNote,
    {
      id: entryId,
      mood: z.number().int().min(1).max(5).nullable().optional(),
      change: z.enum(['worse', 'same', 'better']).nullable().optional(),
      symptoms: z.array(z.object({ name: z.string().min(1), severity: z.number().int().min(1).max(3).optional(), rating: z.number().int().min(1).max(10).optional().describe('1 to 10, for a symptom they rate on the check-in slider. Sets the severity as well (1-3 mild, 4-6 moderate, 7-10 severe), so give a rating or a severity, not both. Leave the symptom out for "none right now".') })).optional(),
      contextTags: z.array(z.string().min(1)).optional(),
      note: z.string().nullable().optional(),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateMoodLog(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not correct that check-in.' });
      }
    }
  );

  server.tool(
    'delete_mood_log',
    'Delete a mood check-in. Not undoable from here.',
    { id: entryId },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteMoodLog(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that check-in.' });
      }
    }
  );

  server.tool(
    'update_medication_log',
    'Correct a recorded dose: the medication, the amount and unit together (or neither), whether it was as-needed, or the note. The name is matched to the spelling already in their log, never folded into a different medicine or strength.' + dayNote,
    {
      id: entryId,
      name: z.string().min(1).optional(),
      amount: z.number().positive().nullable().optional(),
      unit: z.string().nullable().optional(),
      asNeeded: z.boolean().optional(),
      note: z.string().nullable().optional(),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateMedicationLog(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not correct that dose.' });
      }
    }
  );

  server.tool(
    'delete_medication_log',
    'Delete a recorded dose. Not undoable from here. A dose recorded by completing a task leaves the task completed; reopen the task instead to take both back.',
    { id: entryId },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteMedicationLog(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that dose.' });
      }
    }
  );

  server.tool(
    'log_journal_entry',
    'Write down a journal entry, a dream or a note (lyrics, ideas, anything loose) for the person, in their words. A dream files under the day they woke. Write only what they gave you to write; never compose an entry for them.',
    {
      kind: z.enum(['journal', 'dream', 'note']),
      text: z.string().min(1).max(5000),
      at: happenedAt('An ISO date-time, or YYYY-MM-DD for a day gone by. Default now.'),
      tags: z.array(z.string().min(1)).max(8).optional().describe('Labels, only ones the person named. Never invent tags to describe what an entry means.'),
      personIds: z.array(z.string().min(1)).optional().describe('People it is about, by id from list_people, only when the person said so.'),
    },
    async input => {
      try {
        return json(await withWrite(() => logJournalEntry(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not write that down.' });
      }
    }
  );

  server.tool(
    'update_journal_entry',
    'Replace the text, the tags or the people of a journal or dream entry, by its id from list_journal_entries. What you leave out stays as it was; tags and personIds replace the whole list. It cannot move an entry to another day; for a wrong date, delete it and write it again.',
    {
      id: z.string().min(1),
      text: z.string().min(1).max(5000).optional(),
      tags: z.array(z.string().min(1)).max(8).optional(),
      personIds: z.array(z.string().min(1)).optional(),
    },
    async ({ id, ...change }) => {
      try {
        return json(await withWrite(() => updateJournalEntry(replica, id, change)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the entry.' });
      }
    }
  );

  server.tool(
    'delete_journal_entry',
    'Delete a journal or dream entry by its id from list_journal_entries. It cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteJournalEntry(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the entry.' });
      }
    }
  );

  server.tool(
    'add_milestone',
    'Mark the day something changed in the person\'s life ("Started sertraline", "New job", "Moved house"), for the mood log to read mood before and after it. Only what they tell you, in their words; the date defaults to today. Record a start and a later stop as two milestones, and never say one caused a change in mood.',
    {
      label: z.string().min(1).max(200).describe('What changed, in a few words.'),
      date: dayKey.optional().describe('The day it happened, YYYY-MM-DD. Default today.'),
    },
    async input => {
      try {
        return json(await withWrite(() => addMilestone(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the milestone.' });
      }
    }
  );

  server.tool(
    'resolve_copy_flag',
    'Close a copy flag, by its id from list_copy_flags, once the copy has been changed in the source. Say what it became, or why it was left as it is. Temporary dev tooling.',
    {
      id: z.string().min(1),
      resolution: z.string().min(1).max(500).describe('What the copy was changed to, or why it was left.'),
    },
    async ({ id, resolution }) => {
      try {
        return json(await withWrite(() => resolveCopyFlag(replica, id, resolution)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not resolve the flag.' });
      }
    }
  );

  server.tool(
    'add_experiment',
    'Start an experiment: a change the person will try for a set stretch of days, which the mood log compares with the same number of days just before it. Only what they tell you, in their words. Give endDate or days (default 28); startDate defaults to today. When they do not know the start day yet (a prescription still to arrive, a referral to wait for), pass planned: true with no dates: it waits as "planned", compared with nothing, until start_experiment. symptoms are the ones they expect it to change; use the names they already log (list_mood_logs shows them).',
    {
      label: z.string().min(1).max(200).describe('What they are trying, in a few words.'),
      startDate: dayKey.optional().describe('The first day, YYYY-MM-DD. Default today.'),
      endDate: dayKey.optional().describe('The last day, YYYY-MM-DD, included.'),
      days: z.number().int().min(1).max(365).optional().describe('How many days it lasts, counting the first. Used when endDate is not given. Default 28. For a planned one, the length it gets when started.'),
      planned: z.boolean().optional().describe('No dates yet: it waits as "planned" and is compared with nothing until start_experiment. Leave startDate and endDate out.'),
      symptoms: z.array(z.string().min(1).max(60)).max(20).optional().describe('Symptoms to watch, as the person names them.'),
      expected: z.string().min(1).max(300).optional().describe('What they expect it to change, in their words.'),
      photoAngles: z.array(z.string().min(1).max(24)).max(6).optional().describe('What they photograph for it, e.g. "Hairline", "Front". One series of photos per name, taken on the phone. The list given replaces the old one.'),
    },
    async input => {
      try {
        return json(await withWrite(() => addExperiment(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not start the experiment.' });
      }
    }
  );

  server.tool(
    'update_experiment',
    'Change an experiment by its id from list_experiments: its name, first or last day, the symptoms it watches (the list given replaces the old one) or what is expected (null clears it), or the angles they photograph for it (photoAngles, replaced as a list), or the planned length (days) of one not started, or startedAt, the time on its first day it really began (null forgets it). Entries logged on the first day before startedAt count as neither before nor during. Only what you name changes. To end one early, set endDate to today, or stop_experiment. A planned one is started with start_experiment, not by giving it a startDate.',
    {
      id: z.string().min(1),
      label: z.string().min(1).max(200).optional(),
      startDate: dayKey.optional().describe('YYYY-MM-DD.'),
      endDate: dayKey.optional().describe('YYYY-MM-DD, the last day, included.'),
      symptoms: z.array(z.string().min(1).max(60)).max(20).optional(),
      expected: z.string().max(300).nullable().optional(),
      photoAngles: z.array(z.string().min(1).max(24)).max(6).optional().describe('What they photograph for it, e.g. "Hairline", "Front". One series of photos per name, taken on the phone. The list given replaces the old one.'),
      days: z.number().int().min(1).max(365).optional().describe('The planned length of one not started yet.'),
      startedAt: z.string().max(40).nullable().optional().describe('When it really began, YYYY-MM-DDTHH:MM in the person\'s time zone, on its first day. null forgets it.'),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateExperiment(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the experiment.' });
      }
    }
  );

  server.tool(
    'start_experiment',
    'Start a planned experiment (add_experiment with planned: true): sets its first day to today, or to an earlier startDate for "I actually started 3 days ago", and begins the comparison against the same number of days before that real start. Its length is the planned one unless you give days; days: null runs it with no end until stop_experiment. Open tasks that start it (experimentId) are checked off too, as tapping Start on their row does; pass completeStartTasks: false to leave them. A start day in the future is refused: leave it planned until the day it really begins.',
    {
      id: z.string().min(1).describe('From list_experiments, a planned one.'),
      startDate: dayKey.optional().describe('The first day, YYYY-MM-DD, today or earlier. Default today.'),
      days: z.number().int().min(1).max(365).nullable().optional().describe('Length for this run, counting the first day. Default the planned length. null: no end, until stop_experiment.'),
      completeStartTasks: z.boolean().optional().describe('Check off the open tasks that start it. Default true.'),
    },
    async input => {
      try {
        return json(await withWrite(() => startExperiment(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not start the experiment.' });
      }
    }
  );

  server.tool(
    'stop_experiment',
    'End a started experiment: its last day becomes endDate (default today). For one with no end it fixes the comparison window at the days it actually ran, which the minimum-days rules then judge like any other, so one stopped after a few days may show no comparison. Not for a planned one, which has nothing to stop.',
    {
      id: z.string().min(1).describe('From list_experiments.'),
      endDate: dayKey.optional().describe('The last day, YYYY-MM-DD, included. Default today.'),
    },
    async input => {
      try {
        return json(await withWrite(() => stopExperiment(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not stop the experiment.' });
      }
    }
  );

  server.tool(
    'plan_experiment',
    'Plan an experiment and the task that starts it, in one step: a planned experiment (no dates, compared with nothing) and a top-level task with "Start <label>" on its row, linked by experimentId. Use it after a visit, when they know what they will try and which symptoms to watch but not yet when each will begin (prescriptions, deliveries, referrals). The task takes create_task\'s fields (a category is required), can be undated, deferred or dated, and can wait on other tasks (waitsOn), so a project with one such step per change starts them one at a time. title defaults to "Start <label>". Tapping Start on the phone starts the experiment today and checks the task off; a plain check-off never starts it.',
    {
      label: z.string().min(1).max(200).describe('What they will try, in a few words.'),
      days: z.number().int().min(1).max(365).optional().describe('How long it will run, counting the first day. Default 28.'),
      symptoms: z.array(z.string().min(1).max(60)).max(20).optional().describe('Symptoms to watch, as the person names them.'),
      expected: z.string().min(1).max(300).optional().describe('What they expect it to change, in their words.'),
      photoAngles: z.array(z.string().min(1).max(24)).max(6).optional().describe('What they photograph for it, e.g. "Hairline", "Front". One series of photos per name, taken on the phone. The list given replaces the old one.'),
      task: z.object({ title: z.string().min(1).optional(), ...coreTaskFieldsShape }).strict()
        .describe('The start task: category, and optionally projectId, dueDate or deferUntil, waitsOn, notes, tags. experimentId is set for you.'),
    },
    async input => {
      try {
        return json(await withWrite(() => planExperiment(replica, input as Parameters<typeof planExperiment>[1])));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not plan the experiment.' });
      }
    }
  );

  server.tool(
    'delete_experiment',
    'Delete an experiment by its id from list_experiments. The mood and symptom entries are untouched; only the experiment goes, and it cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteExperiment(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the experiment.' });
      }
    }
  );

  server.tool(
    'update_milestone',
    'Change a milestone\'s label or date, by its id from list_milestones. Only what you name changes.',
    {
      id: z.string().min(1),
      label: z.string().min(1).max(200).optional(),
      date: dayKey.optional().describe('YYYY-MM-DD.'),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateMilestone(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the milestone.' });
      }
    }
  );

  server.tool(
    'delete_milestone',
    'Delete a milestone by its id from list_milestones. A milestone is a fact about one day, so a wrong one is corrected or deleted; there is no archive, and it cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteMilestone(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the milestone.' });
      }
    }
  );

  server.tool(
    'add_cookware',
    'Save a pot, pan, lid or tub with what it weighs empty, in grams. Only a weight they gave you; never estimate one.',
    {
      name: z.string().min(1).max(40).describe('What it is called, e.g. "Dutch oven".'),
      weightG: z.number().positive().max(50000).describe('Its empty weight in grams.'),
      type: COOKWARE_TYPE.optional().describe('Which section it is listed under. Leave out to let the phone read it from the name.'),
    },
    async input => {
      try {
        return json(await withWrite(() => addCookware(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the cookware.' });
      }
    }
  );

  server.tool(
    'update_cookware',
    'Rename a piece of cookware, change its empty weight or the type it is listed under (null goes back to reading it from the name), by its id from list_cookware. Only what you name changes. Recipes already weighed keep their weight.',
    {
      id: z.string().min(1),
      name: z.string().min(1).max(40).optional(),
      weightG: z.number().positive().max(50000).optional(),
      type: COOKWARE_TYPE.nullable().optional(),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateCookware(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the cookware.' });
      }
    }
  );

  server.tool(
    'delete_cookware',
    'Delete a piece of cookware by its id from list_cookware. Recipes already weighed keep their weight, and it cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteCookware(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the cookware.' });
      }
    }
  );

  server.tool(
    'set_vacation_mode',
    'Turn vacation mode on or off, as the switch in Settings does. On, it hides every task marked for vacation pause and every category set to hide on vacation, everywhere, and protects their streaks; nothing else moves. Off, it brings them back, forgives the protected streaks and scales weekly targets to the days of the week that were not vacation, as the app does. With on: true, until (YYYY-MM-DD, after today) is the day it turns itself off; with the mode already on, until only moves that day, and null clears it. With on: true and from (YYYY-MM-DD, after today), it plans the vacation instead, as Settings\' Start date does: the mode turns itself on that day (and off on until, which must be after from), and nothing is hidden before then. With a vacation planned and the mode off, on: false cancels the plan. The result says what it hides. get_overview reports the mode, a planned vacation, and, when a trip switched it on, which one: turning it off during that trip counts as declining it for the trip.',
    {
      on: z.boolean(),
      until: dayKey.nullable().optional().describe('With on: true. The day it turns itself off, YYYY-MM-DD, after today (after from, when from is given). null clears an end date already set. Leave out to keep it on until it is turned off.'),
      from: dayKey.optional().describe('With on: true, while the mode is off. The day it turns itself on, YYYY-MM-DD, after today. Leave out to turn it on now.'),
    },
    async input => {
      try {
        return json(await withWrite(() => setVacationMode(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change vacation mode.' });
      }
    }
  );

  server.tool(
    'set_automation',
    'Turn an automation on or off, choose the category its tasks file under (its "File them under" setting, shown as category in list_automations), and/or change what each new task of its kind starts with (taskSettings). Pass any of the three. category: null files its tasks under none, which puts them in the loose block at the top of Today; prefer a real category. taskSettings only fills fields the automation itself leaves alone (setByApp in list_automations names the ones it writes, which can\'t be changed), applies to tasks it adds from now on, and leaves tasks already added as they are. Applies on every synced device. Say what it will do (its "does" line) and anything it needs on the phone before turning it on.',
    {
      kind: z.string().min(1),
      on: z.boolean().optional(),
      category: z.string().nullable().optional().describe('A task category by name, from list_categories. It must already exist (create_category makes one); null for none.'),
      taskSettings: z.object({
        priority: z.number().int().min(0).max(4).nullable().optional().describe('0 none, 1 low to 4 urgent; 0 is an answer ("no priority, don\'t ask"), null clears it.'),
        effort: z.number().int().min(0).max(6).nullable().optional().describe('An estimate bucket 1-6, or 0 for "no estimate, don\'t ask"; null clears it.'),
        difficulty: z.enum(['easy', 'normal', 'hard']).nullable().optional().describe('Only read when rewards are on.'),
        skipInSuggestions: z.boolean().nullable().optional(),
        tags: z.array(z.string()).nullable().optional().describe('Added to every new task of this kind. Replaces the list; null or [] clears it.'),
        timeOfDay: z.enum(['morning', 'afternoon', 'evening', 'night']).nullable().optional().describe('Keeps these tasks off Today until that part of the day.'),
        remindAt: z.string().nullable().optional().describe('A 24-hour time like "09:00": send a notification then on the day the task appears (none if it appears after that time). Only birthdays, birthday gifts, thaw reminders and use-up tasks offer it; null turns it off.'),
        askOnCompletion: z.object({
          kind: z.enum(['text', 'date', 'dateRange', 'people', 'number', 'yesno', 'choice']),
          options: z.array(z.string()).optional().describe('For choice: at least two.'),
        }).nullable().optional().describe('A question to answer when one of these tasks is completed; null for none.'),
      }).optional().describe('Fields left out stay as they are; null clears one.'),
    },
    async ({ kind, on, category, taskSettings }) => {
      try {
        return json(await withWrite(() => setAutomation(replica, kind, { on, category, taskSettings: taskSettings as Parameters<typeof setAutomation>[2]['taskSettings'] })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that automation.' });
      }
    }
  );

  server.tool(
    'delete_category',
    'Delete a task category. Its tasks and stacks move to moveTo (a category from list_categories), or with uncategorize: true they are left with none, which puts them in the loose block at the top of Today. A category holding open tasks is refused until you choose one. Every automation, rule, project default and follow-up that filed under it, and the calendar-events section if it was filed there, is re-pointed to moveTo (or to none) so nothing keeps naming a deleted category. This cannot be undone from here, and Activity lists it as a record. Prefer moveTo, and preview first: the preview names every automation affected.',
    {
      name: z.string().min(1).describe('The category to delete, by name from list_categories.'),
      moveTo: z.string().nullable().optional().describe('The category its tasks and stacks go to.'),
      uncategorize: z.boolean().optional().describe('Leave its tasks with no category instead of moving them.'),
    },
    async ({ name, moveTo, uncategorize }) => {
      try {
        return json(await withWrite(() => deleteCategory(replica, { name, moveTo, uncategorize })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that category.' });
      }
    }
  );

  server.tool(
    'save_rule',
    'Add a rule, or change one by passing its id from list_automations (only the fields you give change). title: file a new task by a word in its title ("pay" → Bills, high priority). weather: add a task when the forecast is sunny, rainy, snowy, cold or hot. event: add a task ahead of a calendar event whose title has one of these words. health: add a task when an Apple Health reading is under (or over) a number by a given hour. screenTime: add a task after this many minutes in the watched apps. blockOffer: offer a task each day that starts a block of the rule\'s app group for a set number of minutes and pays a fixed number of coins once the block has run to its end (needs Rewards on; the person checks the task off to collect; the group is chosen on the phone). The app checks every rule the way its own rule sheets do; the result is the rule as saved, and says when a value was adjusted. The matching automation must be on for a rule to fire.',
    {
      type: z.enum(RULE_TYPES as unknown as [string, ...string[]]),
      rule: z.object({
        id: z.string().optional(),
        enabled: z.boolean().optional(),
        title: z.string().optional().describe('The task the rule adds (all but title rules).'),
        estimatedMinutes: z.number().int().positive().nullable().optional(),
        category: z.string().optional().describe('Files the task it adds under this category (all but title rules).'),
        medicationName: z.string().nullable().optional().describe('Completing the task it adds logs a dose of this medication (all but title rules). Use a name from list_medication_logs so it joins that medication\'s history. null clears it.'),
        medicationAmount: z.number().positive().nullable().optional().describe('The dose amount, with medicationUnit. Leave both out to log the medication\'s usual amount.'),
        medicationUnit: z.string().nullable().optional().describe('The dose unit, e.g. mg, with medicationAmount.'),
        logMealSlot: z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'other']).nullable().optional().describe('Completing the task it adds logs to the food log under this meal (other: outside any meal) (all but title rules). With no logSavedMealId the phone asks what was eaten. null clears it and the two fields below.'),
        logSavedMealId: z.string().nullable().optional().describe('With logMealSlot: a saved meal id (list_saved_meals) to log straight away.'),
        logMealSlotByTime: z.boolean().optional().describe('With logMealSlot: choose the meal from the time of day it is completed instead.'),
        keywords: z.array(z.string()).optional().describe('title: words that trigger it, 3+ letters each.'),
        match: z.enum(['startsWith', 'contains']).optional().describe('title: where the word must be.'),
        fileUnder: z.string().nullable().optional().describe('title: the category a matching task is filed under.'),
        projectId: z.string().nullable().optional().describe('title: the project a matching task goes in.'),
        tags: z.array(z.string()).optional().describe('title: tags to add.'),
        priority: z.number().int().min(0).max(4).optional().describe('title: 0 (none) to 4 (urgent).'),
        linkUrl: z.string().nullable().optional().describe('title: a link to attach.'),
        stripKeyword: z.boolean().optional().describe('title: remove the word from the title.'),
        condition: z.enum(['sunny', 'rainy', 'snowy', 'cold', 'hot']).optional().describe('weather.'),
        matches: z.array(z.string()).optional().describe('event: 1 to 6 words or phrases looked for in event titles.'),
        leadDays: z.number().int().min(0).max(14).optional().describe('event: days before the event to add the task. Ignored when afterEvent or beforeLeaving is true.'),
        afterEvent: z.boolean().optional().describe('event: add the task once the event has ended instead of ahead of it, on the day it ended. Use it for a follow-up like booking the next appointment.'),
        beforeLeaving: z.boolean().optional().describe('event: the task has to be done before leaving. It is added on the day of the event, the event\'s Leave for task lists it while it is open, and ticking that one asks first. Needs a location on the event. Ignored when afterEvent is true.'),
        skipIfUpcoming: z.boolean().optional().describe('event, with afterEvent: add nothing while another event that matches is still ahead on the calendar (up to 6 months out).'),
        metric: z.enum(['steps', 'sleepHours', 'exerciseMinutes', 'sodiumMg', 'proteinG', 'satFatG', 'fiberG', 'sugarG', 'caffeineMg', 'waterMl', 'calorieKcal']).optional().describe('health.'),
        threshold: z.number().optional().describe('health: in the metric\'s own unit.'),
        direction: z.enum(['under', 'over']).optional().describe('health: which side of the threshold fires it. Each metric has a usual one.'),
        checkpointHour: z.number().int().min(0).max(23).optional().describe('health: the hour of the day it is judged from.'),
        minutes: z.number().int().min(15).max(720).optional().describe('blockOffer: how long the block lasts.'),
        coins: z.number().int().min(1).max(500).optional().describe('blockOffer: coins paid when the finished block\'s task is checked off. A new rule starts at 60 minutes and 10 coins.'),
        thresholdMinutes: z.number().int().min(5).max(480).optional().describe('screenTime: minutes of use across the rule\'s app group that fire it. A rule\'s groupId is set on the phone and is kept when you edit the rule.'),
      }),
    },
    async ({ type, rule }) => {
      try {
        // A title rule's own field for its category is `category`, which every
        // other rule uses for the task it adds; the tool names them apart.
        const { fileUnder, ...rest } = rule;
        const fields = type === 'title' && fileUnder !== undefined ? { ...rest, category: fileUnder } : rest;
        return json(await withWrite(() => saveRule(replica, type as never, fields)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that rule.' });
      }
    }
  );

  server.tool(
    'delete_rule',
    'Delete a rule by its type and id from list_automations. To stop one firing but keep it, save it with enabled: false instead.',
    { type: z.enum(RULE_TYPES as unknown as [string, ...string[]]), id: z.string().min(1) },
    async ({ type, id }) => {
      try {
        return json(await withWrite(() => deleteRule(replica, type as never, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that rule.' });
      }
    }
  );

  server.tool(
    'remember',
    'Keep a note the person wants you to remember in every conversation ("errands happen on Saturdays", "never schedule anything after 6pm"). It is saved in their app, where they can read, edit and remove it (Settings › Data & reset › Sync › Notes for Claude), and get_overview returns all of them. Use it when they say to remember something, or offer to when they state a lasting preference. One idea per note, in their words.',
    { text: z.string().min(1).max(500) },
    async ({ text }) => {
      try {
        return json(await withWrite(() => remember(replica, text)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that note.' });
      }
    }
  );

  server.tool(
    'forget',
    'Remove one of the notes get_overview lists under notesForClaude, by id. Use it when the person says a note is no longer true.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => forget(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not remove that note.' });
      }
    }
  );

  server.tool(
    'batch_update_tasks',
    `Edit, complete or reschedule up to ${MAX_BATCH} tasks in one call. The preview's details have a row per task saying exactly what would change (field by field, before and after). If any change would be refused, the whole batch is refused before anything is written, and that row says why. "defer" moves one occurrence of a repeating task without moving its schedule, the same as defer_task. "complete" on a task that asks a question needs deliverableValue (or null to skip the question). ${ADVANCED_TASK_FIELDS_NOTE}`,
    {
      changes: z.array(z.discriminatedUnion('action', [
        z.object({ id: z.string().min(1), action: z.literal('update'), fields: z.object({ title: z.string().optional(), ...coreTaskFieldsShape }).strict() }),
        z.object({ id: z.string().min(1), action: z.literal('complete'), deliverableValue: z.string().nullable().optional() }),
        z.object({ id: z.string().min(1), action: z.literal('defer'), date: z.string().nullable().describe('YYYY-MM-DD, or null to clear the date.') }),
      ])).min(1).max(MAX_BATCH),
      apply: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => batchUpdateTasks(replica, input as { changes: BatchChange[]; apply?: boolean })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not apply the batch.' });
      }
    }
  );

  server.tool(
    'quick_add',
    `Add up to ${MAX_QUICK_ADD} tasks from lines of text, each read with the app's own quick-add grammar: "Pay rent tomorrow 5pm #home !high ^easy ~30m +Moving". Dates and repeats ("every other Monday"), #category or #tag, !priority, ^difficulty (trivial, easy, normal, hard), +project, an estimate (~30m) and a date that can wait ("~fri": Friday, or later if that day is full) are read out of the title; anything that matches nothing stays in the title and the row says so. Start a line with "remind me" to set a reminder at its time. Bullets and numbering are ignored, so a pasted list works. Every task lands in a category, so a line needs #category unless a +project's default, one of the person's title rules or their new-task default supplies one; a line with none comes back as a problem and nothing is added until it has one. The preview's details show how each line reads.`,
    {
      lines: z.array(z.string()).min(1),
      apply: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => quickAdd(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add those.' });
      }
    }
  );

  server.tool(
    'create_template',
    'Create a task template: its items, item groups, the questions a run asks, an optional firing schedule, and references to other templates. Everything is created in one call; an invalid plan creates nothing and reports every problem at once. A valid plan can still come back with warnings: things the template will do that were probably not meant (a {blank} no question fills, a reminder with no due date, a category that does not exist yet). Fix them, or tell the person why they stay. Every {word in braces} in a title or notes is a blank: declare a question with that name for each one, or a scheduled run and apply_template drop it.' + BLANK_SYNTAX,
    {
      name: z.string().min(1),
      category: z.string().nullable().optional(),
      container: containerSchema,
      anchorsAreAway: anchorsAreAwaySchema,
      list: templateListSchema,
      groups: groupsSchema,
      questions: questionsSchema,
      schedule: scheduleSchema,
      items: z.array(itemSchema).min(1),
    },
    async input => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return json(await withWrite(() => createTemplate(replica, input as any)));
      } catch (e) {
        // The validator's whole point is reporting every problem at once, so
        // the message is handed back rather than collapsed into "failed".
        return json({ error: e instanceof Error ? e.message : 'Could not create the template.' });
      }
    }
  );

  server.tool(
    'update_template',
    'Edit a template. Only what you name changes: name, category (null clears), container, anchorsAreAway, list, schedule (null removes it). groups, questions and items each replace their whole list when given, because items point at the other two, so send the full list. Keep an existing item by passing its id from get_template: { id } alone leaves it exactly as it is, and other fields written with the id change just those. An item with no id is new, and one left out is removed. A group is kept by using its id as its key; a question by keeping its name (or, for one with no name, its key). Checked in full first: an invalid edit changes nothing and reports every problem at once, and nesting a template inside itself is refused. Pass expectedVersion from get_template so an edit made against an old read is refused instead of undoing changes made since. The result lists the changes, which the preview shows the person, and any warnings.' + BLANK_SYNTAX,
    {
      template: z.string().describe('A template id, or its exact name when that names only one (list_templates).'),
      name: z.string().min(1).optional(),
      category: z.string().nullable().optional(),
      container: containerSchema,
      anchorsAreAway: anchorsAreAwaySchema,
      list: templateListSchema,
      groups: groupsSchema,
      questions: questionsSchema,
      schedule: scheduleSchema,
      items: z.array(itemSchema).min(1).optional(),
      expectedVersion: z.string().optional().describe('The version get_template returned. The edit is refused if the template has changed since.'),
    },
    async ({ template, expectedVersion, ...patch }) => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return json(await withWrite(() => updateTemplate(replica, template, patch as any, expectedVersion)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not update the template.' });
      }
    }
  );

  server.tool(
    'apply_template',
    "Run a template: create the tasks it describes, with dates counted from startDate and endDate. Does what the app's apply sheet does with its defaults plus what you give: which items are on follows the answers (a conditioned item is on or off by the answer, an optional one starts off), questions you do not answer take their default, and runName is what puts the tasks in the template's stack, project or parent task. Read the template with get_template first for its question names, item ids and container. include / leaveOut take item ids to switch on or off. projectId runs it into an existing project instead. People questions are not answered here. The preview lists each task with its dates and subtasks, the items left out and why (leftOut, with itemIds for include), blanks left empty (unfilledBlanks), and nested templates that no longer exist (brokenRefs): check those before confirming. Reminders and calendar events for the new tasks are set up by the phone. If the person cannot answer its questions yet (a packing list before the trip is decided), do not guess the answers: link the template to a task with templateId instead (create_task or update_task), and they run it from that task's row when they are ready.",
    {
      template: z.string().describe('A template id, or its exact name when that names only one (list_templates).'),
      runName: z.string().optional().describe('Names the run, e.g. "Lisbon trip". Needed for the template to create its stack, project or parent task; without it the tasks are loose, except that a template with item groups that would make a project still makes one, named after the template.'),
      startDate: z.string().optional().describe('YYYY-MM-DD: the anchor items count their start offsets from. For a trip, the first day away.'),
      endDate: z.string().optional().describe('YYYY-MM-DD: the end anchor. For a trip, the last day away.'),
      answers: z.record(z.string()).optional().describe('Answers by question name, e.g. { "trip": "Work", "nights": "7" }. A number question left out is read off the dates. A question that allows several answers takes them joined with commas, e.g. "Outdoors, Camping".'),
      include: z.array(z.string()).optional().describe('Item ids to switch on (e.g. an optional item). A nested template\'s own item id switches on everything inside it.'),
      leaveOut: z.array(z.string()).optional().describe('Item ids to switch off. A nested template\'s own item id switches off everything inside it.'),
      projectId: z.string().optional().describe('An existing project to put the tasks in.'),
      draft: z.boolean().optional().describe('Create the run\'s project as a draft, its tasks held off every list until it is marked ready. Only for a named run whose container is a project.'),
    },
    async ({ template, ...input }) => {
      try {
        return json(await withWrite(() => applyTemplate(replica, template, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not run the template.' });
      }
    }
  );

  server.tool(
    'delete_template',
    'Delete a template. Templates have no archive, so this cannot be undone from here. Templates that nest it keep an item whose reference is now broken; the result names them. Open tasks that run it from their row (templateId) keep the link and show "Template deleted"; the result lists them as linkedTasks, so tell the person and offer to point them at another template or clear the link with update_task. Prefer update_template when the person only wants it changed.',
    { template: z.string().describe('A template id, or its exact name when that names only one (list_templates).') },
    async ({ template }) => {
      try {
        return json(await withWrite(() => deleteTemplate(replica, template)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the template.' });
      }
    }
  );

  server.tool(
    'complete_task',
    "Complete a task. A recurring one spawns its next occurrence, a chain advances one step, and a dated series lays out its next set, so the result says what was created rather than only that the row is done. A task that asks a question on completion is refused unless deliverableValue is given, including explicitly null to complete it without an answer. Check get_task's onCompletion first and tell the person what else completing it writes (a medication, Health or meal entry). A task that names a saved meal logs it; spawned says when it could not.",
    {
      id: z.string().min(1),
      deliverableValue: z.string().nullable().optional()
        .describe('The answer, for a task that asks one. Null completes it without an answer. Omitting it on a task that asks is refused.'),
      completedAt: happenedAt('ISO date-time, for recording something done earlier. Defaults to now.'),
      why: z.string().optional().describe('With an answer: why it was chosen, in a sentence. Shown under the answer in the project\'s Decisions.'),
      revisitIf: z.string().optional().describe('With an answer: what would reopen the decision ("the guest list goes over 25").'),
    },
    async ({ id, ...rest }) => {
      try {
        // 'deliverableValue' in options is what the refusal tests, so the key
        // has to survive only when the caller actually sent it. Zod drops an
        // omitted optional rather than setting it undefined, so this holds.
        const result = await withWrite(() => completeTask(replica, id, rest));
        // The next occurrence or step, where the completion made one: that is the
        // task still on the list.
        return json(withLink(result, LINKS?.task(result.nextTask?.id ?? id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not complete the task.' });
      }
    }
  );

  server.tool(
    'mark_done_by_other',
    "Close a task as done by somebody else (a partner did the dishes). Only when the person says so. The occurrence is completed and a repeating task's next one is created, but it earns no coins, its streak is neither advanced nor broken, and no dose is logged. The last step of a planned meal still marks the meal cooked. Works on a one-off task too. It shows as done by someone else in the Logbook and is left out of the person's own stats. A repeat that is not due yet is refused. reopen_task puts it back, or set_meal_cooked with cooked: false after a meal.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        const result = await withWrite(() => markDoneByOther(replica, id));
        return json(withLink(result, LINKS?.task(result.nextTask?.id ?? id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not mark the task done by someone else.' });
      }
    }
  );

  server.tool(
    'reopen_task',
    "Reopen a completed or missed task: it goes back on the list as outstanding, its streak and daily-target count go back to what they were, the coins and any dose or food its completion recorded are taken back, a project it finished reopens, and the next occurrence the completion created is removed (unless that one was completed since). Use it when something was completed by mistake. Refused, with the reason, when the completion left something only the phone can undo: a calendar event, a screen-time credit, food already in Apple Health or a meal marked cooked.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        const result = await withWrite(() => reopenTask(replica, id));
        return json(withLink(result, LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not reopen the task.' });
      }
    }
  );

  server.tool(
    'update_answer',
    'Correct the answer a completed task recorded, or add or change the reasoning given with it: why it was chosen, and what would reopen it. Also how a "Maybe" is saved on a task that is still open, since complete_task refuses one. Only the fields given change; null clears one. Clearing the answer clears its reasoning. Nothing is completed or reopened.',
    {
      id: z.string().min(1),
      answer: z.string().nullable().optional(),
      why: z.string().nullable().optional(),
      revisitIf: z.string().nullable().optional(),
    },
    async ({ id, ...edit }) => {
      try {
        return json(await withWrite(() => updateAnswer(replica, id, edit)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the answer.' });
      }
    }
  );

  server.tool(
    'defer_task',
    'Move a task to a date, or clear its date with null. Pushing a recurring task out hides it until then without moving the schedule the rest of its occurrences come from; pulling one forward moves its date. The result is the whole task, since which field changed depends on which of those happened. Leave one with weatherWait or slotIn to the phone, which moves it itself (change that field with update_task instead), and tell the person first when get_task shows a penalty or a bounty: moving it can cost them.',
    {
      id: z.string().min(1),
      date: z.string().nullable().describe('ISO date-time, or null to leave the task with no date.'),
    },
    async ({ id, date }) => {
      try {
        return json(withLink(await withWrite(() => deferTask(replica, id, date)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not reschedule the task.' });
      }
    }
  );

  server.tool(
    'archive_task',
    'Archive a task, taking it off every list and out of its project, or restore one with archived: false. Prefer this to delete_task when the person only wants it out of the way: an archived task keeps its history and can always be restored here or in the app (list_tasks with view archived lists them). Archiving unpins it; restoring a repeating task starts its streak over, as the app does.',
    {
      id: z.string().min(1),
      archived: z.boolean().optional().describe('false restores an archived task. Defaults to true.'),
    },
    async ({ id, archived }) => {
      try {
        return json(await withWrite(() => archiveTask(replica, id, archived ?? true)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not archive the task.' });
      }
    }
  );

  server.tool(
    'update_settings',
    `Change settings, as the Settings screen does, by name from get_settings: ${Object.keys(SETTINGS_SPEC).join(', ')}. Every value is checked before any is stored, and the app's own limits apply (the result says when one was adjusted). Only on the person's word: these change how the whole app behaves.`,
    {
      changes: z.record(z.unknown()).describe('Setting names to their new values, e.g. { "dayResetTime": "04:00", "weekStartsOn": 1 }.'),
    },
    async ({ changes }) => {
      try {
        return json(await withWrite(() => updateSettings(replica, changes)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the settings.' });
      }
    }
  );

  server.tool(
    'set_supplement_nutrients',
    'Set what one serving of a supplement contains, from its label, or clear it with clear: true. Every dose of that medicine recorded afterwards (here or on the phone) adds those vitamins and minerals to the day\'s food log, and the phone writes them to Apple Health if that is on; earlier doses keep what they added. servingAmount and servingUnit are the serving the label\'s figures are for (serving size 2 tablets: 2 and "tablet"); a dose recorded in that unit counts that many servings and any other dose counts one. amounts are keyed by nutrient name, each in the unit its name states (vitaminDMcg is micrograms, magnesiumMg milligrams). Leave out any nutrient the label does not list: a blank is unknown, and a 0 says the label stated none. otherIngredients is for what the label lists that is not one of those nutrients (ashwagandha, L-theanine, saffron, EPA/DHA): each is a name, an amount and a unit (mg, mcg, g or IU) per serving. They show with each dose in the app and are never added to the food log or Apple Health. A supplement with only such ingredients is fine. Only from a label the person gave you, never estimated. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    {
      name: z.string().min(1),
      servingAmount: z.number().positive().optional(),
      servingUnit: z.string().optional().describe('tablet, capsule, drop, spray, ml or g.'),
      amounts: z.record(z.number()).optional().describe(`Nutrient names to amounts. Names: ${NUTRIENT_KEY_LIST.join(', ')}. May be left out when otherIngredients is given.`),
      otherIngredients: z.array(z.object({
        name: z.string().min(1).describe('As the label names it, e.g. "Ashwagandha root/leaf extract".'),
        amount: z.number().positive(),
        unit: z.enum(['mg', 'mcg', 'g', 'IU']),
      })).max(12).optional(),
      clear: z.literal(true).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => setSupplementNutrients(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set the nutrients.' });
      }
    }
  );

  server.tool(
    'archive_medication',
    'Move a medicine out of "what you take" on the Medication screen (it stops being offered), or bring it back with archived: false. No dose is deleted. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    { name: z.string().min(1), archived: z.boolean().optional().describe('Default true.') },
    async ({ name, archived }) => {
      try {
        return json(await withWrite(() => setMedicationArchived(replica, name, archived ?? true)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not archive it.' });
      }
    }
  );

  server.tool(
    'add_medication',
    'Add a medicine to the person\'s list by name, before any dose is recorded, as Add medication does on the Medications screen. It stays listed with no doses, and one that is archived is brought back. Use it when they say they take, or are about to start, something; record actual doses with log_medication. Nothing is added twice: a name already listed (in any capitalization) changes nothing. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    { name: z.string().min(1) },
    async ({ name }) => {
      try {
        return json(await withWrite(() => addMedication(replica, name)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add it.' });
      }
    }
  );

  server.tool(
    'set_medication_limit',
    'Set the limit the person gave for a listed medicine, as its page does, or clear it with clear: true. Any of: minHours (fewest hours between two doses), maxPer24h (most doses in any 24 hours), maxAmount24h ({amount, unit}, e.g. 1200 and "mg": the most of one unit in any 24 hours, for a label stated as a total; only doses recorded in that unit are added up), maxDose ({amount, unit}, e.g. 2 and "tablet": the most in a single dose, for a label that says "do not exceed 2 tablets" at once). A cap you leave out keeps its current value; null removes it. It is the person\'s own limit, never a prescription and never yours to work out: set it only from figures they gave you, copied from the label or what their doctor told them, and say back what you set. The phone asks before recording a dose that goes past it, and only doses recorded after you set it are judged. The "tell me when it is OK again" notification is a switch on the phone and is left as it is. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    {
      name: z.string().min(1),
      clear: z.literal(true).optional(),
      minHours: z.number().positive().max(72).nullable().optional(),
      maxPer24h: z.number().int().min(1).max(99).nullable().optional(),
      maxAmount24h: z.object({ amount: z.number().positive(), unit: z.string() }).nullable().optional(),
      maxDose: z.object({ amount: z.number().positive(), unit: z.string() }).nullable().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => setMedicationLimit(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set the limit.' });
      }
    }
  );

  server.tool(
    'set_medication_supply',
    'Set how many of a listed medicine the person has, as the Left field on its page does, or stop tracking it with clear: true. count is how many they have right now, in unit (a countable unit such as tablet or capsule, or "dose", the default); what is left afterwards is that count less the doses recorded from now on, so it goes down on its own and a deleted dose puts one back. refillCount prefills the refill prompt and reorderAt is the count the phone offers a refill task at. Leave a field out to keep it. A scheduled task that records the medicine keeps its own supply, which this does not touch. Only from a count the person gave you. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    {
      name: z.string().min(1),
      clear: z.literal(true).optional(),
      count: z.number().min(0).optional(),
      unit: z.string().optional().describe('dose, or a countable unit such as tablet, capsule, drop or spray.'),
      refillCount: z.number().positive().nullable().optional(),
      reorderAt: z.number().int().min(1).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => setMedicationSupply(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set the supply.' });
      }
    }
  );

  server.tool(
    'delete_medication',
    'Take a medicine off the list, with its limit and supply, as Remove on its page does. Only one with no recorded doses: doses are the person\'s record, so a medicine that has any is refused (delete_medication_log removes a dose; archive_medication moves it out of "what you take"). Use it to put right an add_medication. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    { name: z.string().min(1) },
    async ({ name }) => {
      try {
        return json(await withWrite(() => removeMedication(replica, name)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not remove it.' });
      }
    }
  );

  server.tool(
    'set_medication_profile',
    'Set how a listed medicine is taken and the amounts usually taken, as its page does. asNeeded: true for taken as needed (the Medications screen then offers a button that records another dose), false for on a schedule, null to go back to reading it off the recorded doses. usualAmounts is the whole list (e.g. [{amount: 400, unit: "mg"}, {amount: 200, unit: "mg"}], at most 6): the first is what a new dose starts from and what the round button records before any dose exists, and all of them are quick picks when recording a dose; [] clears them. strength is what one capsule, tablet, puff or drop contains (a dose of "1 capsule" then reads as 125 mcg and counts toward a limit in mcg). schedule sets the days a regular medicine is taken: { everyDays: 2 } is every other day (counted from the last dose, so a late dose moves the next one), { weekdays: [1, 3, 5] } is Monday, Wednesday and Friday (0 is Sunday); null clears it. The app shows where it stands (due today, taken today, next day) and list_medication_logs reports it as schedule and scheduleStatus. It does not create a task or a reminder. instructions is the wording from the label or the doctor as free text (see its own description). A field left out is unchanged. Only from what the person told you. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    {
      name: z.string().min(1),
      asNeeded: z.boolean().nullable().optional(),
      schedule: z.union([
        z.object({ everyDays: z.number().int().min(1).max(30) }),
        z.object({ weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
        z.null(),
      ]).optional(),
      usualAmounts: z.array(z.object({ amount: z.number().positive(), unit: z.string() })).max(6).optional(),
      instructions: z.string().nullable().optional()
        .describe('How the person was told to take it, copied from their label or their doctor\'s words, e.g. "Take 1 tablet by mouth once as needed for headache". Shown on its page and in the dose sheet and nothing else: it does not set a limit, a schedule or an amount, so set those with their own fields. Up to 500 characters; null or "" clears it.'),
      strength: z.object({ amount: z.number().positive(), unit: z.string() }).nullable().optional()
        .describe('What one capsule, tablet, puff or drop contains, e.g. {amount: 125, unit: "mcg"}; null clears it. Doses recorded in a counted unit after this carry it, so "1 capsule" reads as 125 mcg; earlier doses keep what they were stamped with.'),
    },
    async input => {
      try {
        return json(await withWrite(() => setMedicationProfile(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set it.' });
      }
    }
  );

  server.tool(
    'rename_medication',
    'Rename a medicine on every dose, and in its limit, supply, archive state and the tasks and templates that record it, as the Rename on its page in the app does. If `to` is already another medicine, the two are combined (that one keeps its own limit and supply): use it to turn "Ibuprofen 200" and "Ibuprofen 400" into one "Ibuprofen". Doses keep their own amounts. fillAmount and fillUnit (together) record an amount on the doses that have none, e.g. 200 and mg when the old name carried the strength. Only on the person\'s word: it changes their record of what they took. Refused while Include health logs is off on the phone, since the copy here may be out of date.',
    {
      from: z.string().min(1),
      to: z.string().min(1),
      fillAmount: z.number().positive().optional(),
      fillUnit: z.string().optional(),
    },
    async ({ from, to, fillAmount, fillUnit }) => {
      try {
        return json(await withWrite(() => renameMedication(replica, from, to, { amount: fillAmount, unit: fillUnit })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not rename it.' });
      }
    }
  );

  server.tool(
    'set_symptom_details',
    'Set what the person says about a symptom as a whole, as the sheet on its page does: startedOn (the day it began), seeDoctorBy (the day they mean to have it looked at, which is theirs to choose, never one you work out) resolvedOn (the day they say it went away, which stops its reminders) and note (where it is, what sets it off, what they tried). All YYYY-MM-DD for the dates. A field left out is kept and null clears it. The symptom has to be one already in the log (list_mood_logs lists them, and returns these details as symptomDetails). Refused while Include health logs is off on the phone, since the details here may be out of date. Only what they tell you: if they do not know when it started, leave startedOn out rather than guessing, and a check-in\'s own note is separate (log_mood).',
    {
      name: z.string().min(1),
      startedOn: dayKey.nullable().optional(),
      seeDoctorBy: dayKey.nullable().optional(),
      resolvedOn: dayKey.nullable().optional(),
      note: z.string().max(500).nullable().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => setSymptomDetails(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the symptom details.' });
      }
    }
  );

  server.tool(
    'rename_mood_tag',
    'Correct a mood context tag ("work stress", "slept badly") on every check-in that has it, as the app\'s rename does: a typo otherwise sits in the suggestions for good.',
    { from: z.string().min(1), to: z.string().min(1) },
    async ({ from, to }) => {
      try {
        return json(await withWrite(() => renameMoodTag(replica, from, to)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not rename the tag.' });
      }
    }
  );

  server.tool(
    'change_calendar_event',
    "Change, or remove (delete: true), an event that request_calendar_event added (requestId from list_calendar_requests; it has to have been written). Only events this server asked for: nothing the person put on their calendar can be reached. Like a new request, the phone set to add them does it the next time it syncs; check list_calendar_requests for the outcome. A new start with no end keeps the event's length.",
    {
      requestId: z.string().min(1),
      delete: z.literal(true).optional(),
      title: z.string().optional(),
      start: z.string().optional().describe('YYYY-MM-DD for all day, or YYYY-MM-DDTHH:MM.'),
      end: z.string().optional(),
      location: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => changeCalendarEvent(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not ask for the change.' });
      }
    }
  );

  server.tool(
    'delete_task',
    `Delete tasks for good, with their checklists, or single checklist items, as the app's delete does: gone from every list, the Logbook and Stats. Only when the person asks for a delete; archive_task is the gentler way to put something away. Up to ${MAX_DELETE} a call, so clearing old Logbook entries is one call. A task the app wrote itself (generatedBy on get_task) is refused: delete those in the app. Each deletion can be restored from the app's Activity screen.`,
    {
      ids: z.array(z.string().min(1)).min(1).describe('Task ids, or checklist item ids.'),
    },
    async ({ ids }) => {
      try {
        return json(await withWrite(() => deleteTasks(replica, ids)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete.' });
      }
    }
  );

  server.tool(
    'skip_occurrence',
    "Skip this occurrence of a repeating task: it moves to its next date with nothing completed, nothing marked missed and its streak untouched, as the app's Skip does. On a chain it skips this step and every one after it, and the next date starts at step one (a chain with a date for each step skips just this step). Use mark_missed when the person says they missed it, and defer_task to do it later instead.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(withLink(await withWrite(() => skipOccurrence(replica, id)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not skip it.' });
      }
    }
  );

  server.tool(
    'unlog_target_unit',
    "Take back the latest unit logged on a daily or weekly target (\"Read 1/5\" becomes 0/5), as the meter's undo does in the app. Only when the person says a tap was a mistake. get_task's target.loggedAt says when each unit was logged. The unit's coins and dose are taken back with it, and a streak that counts units falls by one. One unit per call; a finished target is reopened with reopen_task instead.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(withLink(await withWrite(() => unlogTargetUnit(replica, id)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not take back the unit.' });
      }
    }
  );

  server.tool(
    'reorder',
    "Put a list in a hand-sorted order. kind says which: tasks (ids, plus exactly one list: projectId for a project's open steps, parentId for a task's checklist, stackId for a stack's tasks, or pinned: true for the Pinned block on Today), templates (ids), projects (ids and/or categories, the project category names), categories (names: Today's sections), people (ids; only on the person's say, the order is theirs), aisles (names: the walk order, Other last), stores_and_lists (stores and/or lists, by name) and up_next (recipe ids on the Up next shelf). The ones named go first, in the order given, and the rest keep their order after them. A project's steps swap the places they already hold, so reordering a project does not move them on Today.",
    {
      kind: z.enum(REORDER_KINDS),
      ids: z.array(z.string().min(1)).optional().describe('tasks, templates, projects, people, up_next: ids, first to last.'),
      names: z.array(z.string().min(1)).optional().describe('categories, aisles: names, first to last.'),
      projectId: z.string().optional().describe('tasks: reorder this project\'s open steps.'),
      parentId: z.string().optional().describe('tasks: the task whose checklist to reorder.'),
      stackId: z.string().optional().describe('tasks: reorder this stack\'s tasks.'),
      pinned: z.literal(true).optional().describe('tasks: reorder the Pinned block on Today.'),
      categories: z.array(z.string().min(1)).optional().describe('projects: project category names, first to last.'),
      stores: z.array(z.string().min(1)).optional().describe('stores_and_lists: store names, first to last.'),
      lists: z.array(z.string().min(1)).optional().describe('stores_and_lists: separate grocery list names, first to last.'),
    },
    async input => {
      try {
        return json(await withWrite(() => reorder(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not reorder.' });
      }
    }
  );

  server.tool(
    'set_task_dates',
    "Put one task on several dates (\"walk the dog on the 10th and the 15th\"), change that set of dates, or take it back to one. The task becomes one row per date, done separately; a set does not repeat by rule, so forming one drops any repeat on the task. monthly: true brings the same days round again each month once all of them are done. Dates already done stay as history. To move a single date, use defer_task.",
    {
      id: z.string().min(1),
      dates: z.array(z.string()).min(1).describe('YYYY-MM-DD, the whole set as it should be.'),
      monthly: z.boolean().optional(),
    },
    async ({ id, dates, monthly }) => {
      try {
        return json(withLink(await withWrite(() => setTaskDates(replica, id, dates, monthly ?? false)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set the dates.' });
      }
    }
  );

  server.tool(
    'duplicate_task',
    "Copy a task with its checklist, as the app's Duplicate does: every setting comes along, and its progress (completion, streak, timer, answer) starts over. The copy is a new task you can then edit with update_task.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        const result = await withWrite(() => duplicateTask(replica, id));
        return json(withLink(result, LINKS?.task(result.task.id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not copy the task.' });
      }
    }
  );

  server.tool(
    'rename_tag',
    'Rename a tag everywhere it is used, as the Tags screen\'s Rename does: every task that has it (finished ones included), the tag list, stacks, templates, title rules and Reminders captures. Renaming onto a tag that already exists merges the two, and they can\'t be separated again, so check with the person first when `to` is already a tag. The result says whether it merged.',
    { tag: z.string().min(1), to: z.string().min(1) },
    async ({ tag, to }) => {
      try {
        return json(await withWrite(() => renameTag(replica, tag, to)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not rename the tag.' });
      }
    }
  );

  server.tool(
    'delete_tag',
    'Delete a tag: take it off every task that has it and out of the tag list, as the Tags screen does. The tasks themselves stay, and stacks, follow-ups, title rules and automations stop adding it. To take a tag off some tasks only, use batch_update_tasks with their tags.',
    { tag: z.string().min(1) },
    async ({ tag }) => {
      try {
        return json(await withWrite(() => deleteTag(replica, tag)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the tag.' });
      }
    }
  );

  server.tool(
    'set_completion_date',
    "Correct when a completed task was done (\"I actually did that yesterday\"), as the Logbook's date edit does. Moves it in the Logbook and Stats; the next occurrence of a repeating task stays where it is.",
    {
      id: z.string().min(1),
      date: z.string().describe('YYYY-MM-DD (noon that day) or an ISO date-time. Not in the future.'),
    },
    async ({ id, date }) => {
      try {
        const at = pastAtFrom(date).toISOString();
        return json(withLink(await withWrite(() => setCompletionDate(replica, id, at)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the date.' });
      }
    }
  );

  server.tool(
    'add_grocery_item',
    "Put something on the home grocery list, or on a separate list with list. Pass inCart for something already bought and not on the list (an incidental), so it counts in this trip. A name the user has bought before re-lists the shelf item they already have, keeping its aisle, its history and its pantry state, rather than creating a second one. Singular and plural resolve to the same item. The result says which of those happened. Pass catalogOnly to create the item without listing it.",
    {
      name: z.string().min(1).describe('What to add. A leading amount is split off, so "2 gal milk" files milk with a quantity of 2 gal.'),
      quantity: z.string().nullable().optional().describe('Stated separately instead of being parsed out of the name.'),
      note: z.string().nullable().optional(),
      list: z.string().optional().describe('A separate list by name or id (see grocery_setup). The list at home when omitted.'),
      inCart: z.boolean().optional().describe("True when it is already bought: the person grabbed it at the store without it being on the list, or got it instead of something the store did not have. It is put on the list already checked off, so the trip records it as bought. Ticks it even if it was already on the list. Leave it out for something still to buy."),
      catalogOnly: z.boolean().optional().describe("True to create the catalog item without putting it on any list, for something the person wants the app to know (a kind of salt, with kindOf) rather than something to buy. It is not marked as in the pantry either. An item already in the catalog is left as it is. Not combinable with inCart, quantity, note or list."),
      kindOf: z.string().nullable().optional().describe('With catalogOnly: the generic this item is a kind of ("fine sea salt" is a kind of "salt"), as update_grocery_item\'s kindOf, so one call creates and files it. Applied even to an item that already exists. Refused without catalogOnly.'),
    },
    async ({ name, list, ...rest }) => {
      try {
        return json(withLink(await withWrite(() => addGroceryItem(replica, name, { ...rest, listId: resolveList(replica, list)?.id ?? null })), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add that.' });
      }
    }
  );

  server.tool(
    'check_off_grocery_item',
    'Check something off on the home grocery list, or un-check it with checked: false. Takes the item id from list_grocery_items. Checking off one option of an either/or ("apples or pears") takes the other options off that list, as in the app.',
    { id: z.string().min(1), checked: z.boolean().optional().describe('Defaults to true.'), list: z.string().optional().describe('A separate list by name or id (see grocery_setup). The list at home when omitted.'), },
    async ({ id, checked, list }) => {
      try {
        return json(withLink(await withWrite(() => setGroceryChecked(replica, id, checked ?? true, resolveList(replica, list)?.id ?? null)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not check that off.' });
      }
    }
  );

  server.tool(
    'pin_grocery_item',
    'Pin something on the home grocery list for the trip being planned, or unpin it with pinned: false. The phone has a Pinned filter that shows only pinned rows, so pinning is how to narrow a list to what one trip is for. A pin changes nothing else, and finishing a shop clears every pin on that list. Takes the item id from list_grocery_items, which reports pinned rows.',
    { id: z.string().min(1), pinned: z.boolean().optional().describe('Defaults to true.'), list: z.string().optional().describe('A separate list by name or id (see grocery_setup). The list at home when omitted.'), },
    async ({ id, pinned, list }) => {
      try {
        return json(withLink(await withWrite(() => setGroceryPinned(replica, id, pinned ?? true, resolveList(replica, list)?.id ?? null)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not pin that.' });
      }
    }
  );

  server.tool(
    'remove_from_grocery_list',
    'Take something off the home grocery list without deleting it. The shelf item stays in the catalog with its aisle, purchase history, prices and substitutes, so adding it again brings all of that back. delete_grocery_item is the tool that deletes one, only when asked.',
    { id: z.string().min(1), list: z.string().optional().describe('A separate list by name or id (see grocery_setup). The list at home when omitted.'), },
    async ({ id, list }) => {
      try {
        return json(withLink(await withWrite(() => removeFromGroceryList(replica, id, resolveList(replica, list)?.id ?? null)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not remove that.' });
      }
    }
  );

  const pantryItemShape = {
    id: z.string().optional().describe('From list_grocery_items, list_pantry or get_pantry_item. Give this or name.'),
    name: z.string().optional().describe('The item by name, singular or plural. Must already be in the catalog.'),
    status: z.enum(['have', 'out', 'clear']).optional().describe("have: 'Got it', on hand for the item's usual window. out: 'Out of it', which also clears its use-by, opened and frozen state. clear: forget what was said and go back to the app's own guess."),
    outcome: z.enum(['usedUp', 'spoiled']).optional().describe('With status out: how it went. spoiled is recorded as waste and used to suggest a shelf life; use usedUp when it was finished.'),
    staple: z.boolean().optional().describe("'Always have it': never expires. An 'out' said later still counts, until the next purchase."),
    frozen: z.boolean().optional().describe('Into the freezer, which pauses its use-by countdown. Out of it restarts a fresh shelf life from today.'),
    freezeSome: z.boolean().optional().describe('Freeze part of it as a separate frozen portion and leave the rest where it is.'),
    opened: z.boolean().optional().describe('Opened a jar or bag. Moves its use-by day to the opened shelf life when the app knows one for it.'),
    runningLow: z.boolean().optional().describe('True also puts it on the home grocery list unless addToList is false. False never takes it off.'),
    addToList: z.boolean().optional().describe('With runningLow true: false marks it as running low without putting it on the grocery list. Ask the person when they only said it is running low; running low does not always mean they want to restock.'),
    expiresAt: dayKey.nullable().optional().describe('Use-by day, or null to clear.'),
    shelfLifeDays: z.number().int().min(0).nullable().optional().describe('How long this item keeps once bought or thawed. Used for the next purchase, not the current use-by day.'),
    useUpTask: z.boolean().nullable().optional().describe("true or false forces the 'Use up X' task on or off for this item, null follows the setting. The phone creates or drops the task itself the next time it syncs."),
  };

  server.tool(
    'update_pantry_item',
    "Change what the kitchen holds of one grocery item: mark it on hand or out, staple, frozen, opened, running low, its use-by day or shelf life. Several fields can be set in one call and are applied in the order listed. The rules are the app's own (thawing restarts the shelf life, opening can shorten the use-by day, out clears everything about the last box). Only do what the person said: marking something out or on hand replaces a guess with a claim. The result lists what changed.",
    pantryItemShape,
    async input => {
      try {
        return json(withLink(await withWrite(() => updatePantryItem(replica, input)), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that.' });
      }
    }
  );

  server.tool(
    'update_pantry_box',
    "The same as update_pantry_item for one package of an item: a brand or variant, or its frozen portion. Ids are the `boxes` of get_pantry_item or the boxId of a list_pantry row. Marking a frozen portion out deletes it.",
    {
      id: z.string().min(1),
      status: z.enum(['have', 'out', 'clear']).optional(),
      frozen: z.boolean().optional(),
      opened: z.boolean().optional(),
    },
    async ({ id, ...change }) => {
      try {
        return json(withLink(await withWrite(() => updatePantryBox(replica, id, change)), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that package.' });
      }
    }
  );

  server.tool(
    'add_to_pantry',
    "Say the person has these ('I have flour'). A name the catalog knows is marked on hand and keeps everything else; a new one becomes a catalog item that is NOT on the shopping list. A leading amount is dropped, since the app keeps no quantities. Use add_grocery_item to buy something instead.",
    { names: z.array(z.string().min(1)).min(1).max(50) },
    async ({ names }) => {
      try {
        return json(withLink(await withWrite(() => addToPantry(replica, names)), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add those.' });
      }
    }
  );

  server.tool(
    'answer_pantry_review',
    "Record the person's answers to cards from pantry_review: have (still on hand), low (running low, which also puts it on the home list unless that answer sets addToList to false) or out. Every answer marks the card reviewed so it is not dealt again for a week. Only record what the person actually said.",
    { answers: z.array(z.object({ id: z.string().min(1), answer: z.enum(['have', 'low', 'out']), addToList: z.boolean().optional().describe('Only for low: false skips the grocery list.') })).min(1).max(20) },
    async ({ answers }) => {
      try {
        return json(withLink(await withWrite(() => answerPantryReview(replica, answers)), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not record those answers.' });
      }
    }
  );

  server.tool(
    'update_leftover',
    "Change a container of cooked food (leftoverId of a list_pantry row): rename it, say when it was put away (its keep-for window moves with it), record what it weighs, record what the whole container contains (nutrition, so the food log can log it from the fridge with real figures), freeze or thaw it (thawing restarts its fridge clock), finish it as eaten or tossed, reopen one that was finished (finished: null), or set how many days it keeps from the day it was stored. Eating one on the phone offers to log the meal; that offer does not happen here, so log_food separately if asked.",
    {
      id: z.string().min(1),
      title: z.string().min(1).optional(),
      storedAt: z.string().optional().describe('When it was put away: an ISO date-time, or YYYY-MM-DD for noon that day.'),
      weightG: z.number().positive().nullable().optional().describe('What the container holds, in grams; null for unweighed.'),
      nutrition: z.object({
        amounts: z.record(z.number()).describe(`The whole container's figures, keyed ${NUTRIENT_KEY_LIST.join(', ')}. Leave out what is unknown: absent is not zero.`),
        estimated: z.boolean().optional().describe('True (the default) when the figures are an estimate rather than read off a label.'),
      }).nullable().optional().describe('What the whole container contains, so logging it from the fridge writes real figures; null clears them. Not needed for one made from a recipe. Read list_pantry first: this replaces any figures it shows.'),
      frozen: z.boolean().optional(),
      finished: z.enum(['eaten', 'tossed']).nullable().optional(),
      keepDays: z.number().int().positive().max(365).optional(),
    },
    async ({ id, storedAt, ...change }) => {
      try {
        return json(withLink(await withWrite(() => updateLeftover(replica, id, { ...change, ...(storedAt !== undefined ? { storedAt: atFrom(storedAt) } : {}) })), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that leftover.' });
      }
    }
  );

  server.tool(
    'split_leftover',
    'Split a container across the freezer line ("froze half the chili"): a second container of the same dish, put away when the first was, on the other side of the line. The original stays as it is.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(withLink(await withWrite(() => splitLeftover(replica, id)), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not split that leftover.' });
      }
    }
  );

  server.tool(
    'delete_leftover',
    'Delete a leftover logged by mistake. Not undoable from here. A container that was eaten or thrown out is finished with update_leftover instead, which keeps it in the waste record.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteLeftover(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that leftover.' });
      }
    }
  );

  server.tool(
    'update_grocery_item',
    "Edit a grocery item in the catalog (id from list_grocery_items, or its name): rename it, move it to another aisle, set its quantity, note or last price, mark it a kind of another item, choose its preferred brand, link it to stores, or add or remove substitutes. Several fields per call. Aisles must be ones that exist (grocery_setup). Filing an aisle is remembered for the name, as it is in the app. Activity can undo changes to the item's own fields; a rename and store or substitute changes are recorded but not undoable. Brands themselves are save_grocery_box.",
    GROCERY_ITEM_EDIT,
    async input => {
      try {
        return json(withLink(await withWrite(() => updateGroceryItem(replica, input)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that item.' });
      }
    }
  );

  server.tool(
    'update_grocery_items',
    "Edit several grocery items in the catalog under one preview and one confirmation: each entry is what update_grocery_item takes (an id or name, then rename, aisle, kindOf and the rest), up to 50. They apply in order, each seeing the ones before it, so a name freed by one can be taken by the next. The preview runs the whole sequence and rolls it back, so a clean preview means the apply will not stop partway; a refusal names the entry it came from. Use it for a tidy-up such as renaming and refiling the rows catalog_audit lists.",
    { items: z.array(z.object(GROCERY_ITEM_EDIT)).min(1).max(50) },
    async ({ items }) => {
      try {
        return json(await withWrite(() => updateGroceryItems(replica, items)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change those items.' });
      }
    }
  );

  server.tool(
    'save_grocery_box',
    "Add, edit or delete a variant of a grocery item: one brand and variant pair, such as Miss Vickie's + spicy ketchup, which carries its own barcode and nutrition panel. Omit boxId to add one (needs a brand or a variant name; the first variant becomes the preferred one). Pass boxId (the variant's id from get_grocery_item) to edit it, or delete: true to remove it, which also clears it as a preference and from stores' claims. Rate one only when the person says they have tried it: buying is not liking. A frozen portion is not editable here (update_pantry_box).",
    {
      id: z.string().optional(),
      name: z.string().optional().describe('The item by name, when you have no id.'),
      ...GROCERY_BOX_EDIT,
    },
    async ({ id, name, ...input }) => {
      try {
        return json(withLink(await withWrite(() => saveGroceryBox(replica, { id, name }, input as never)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that brand.' });
      }
    }
  );

  server.tool(
    'save_store',
    "Add a store, or rename one or set how its receipts read. store is an existing store's name or id to change; omit it (and pass name) to add a new one. receiptStyle itemized is an ordinary receipt, none is a store whose receipts are not worth reading. update_store deletes one or sets its aisles.",
    {
      store: z.string().optional(),
      name: z.string().optional(),
      receiptStyle: z.enum(['itemized', 'none']).optional(),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => saveStore(replica, input)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that store.' });
      }
    }
  );

  server.tool(
    'add_ingredients_to_list',
    "Put a recipe's ingredients (recipeId, optionally scaled), or every planned meal's between from and to (default the coming week), on a grocery list, as the app's Add to list sheets do. Ingredients the app thinks are needed go on; ones it thinks are on hand, staples you keep, and optional ones are left off and listed in leftOff, so ask the person and pass include with the names they want. exclude drops ones the default would add. What is already in the cart is skipped, and a recipe amount tops up one already on the list. Preview first: it shows every row.",
    {
      recipeId: z.string().optional(),
      scale: z.number().optional().describe('With recipeId: 0.5 halves it, 2 doubles it.'),
      from: z.string().optional().describe('YYYY-MM-DD. Without recipeId: the first day of planned meals. Default today.'),
      to: z.string().optional().describe('YYYY-MM-DD. Default six days after from.'),
      include: z.array(z.string()).optional(),
      exclude: z.array(z.string()).optional(),
      list: z.string().optional().describe('A separate list by name or id. The list at home when omitted.'),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => addIngredientsToList(replica, input)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the ingredients.' });
      }
    }
  );

  server.tool(
    'add_choice_to_list',
    'Put an either/or on a grocery list ("butter or margarine", "apples or pears"): each option is its own row, and checking one off in the app takes the rest off. settle_choice decides it from here.',
    {
      options: z.array(z.object({ name: z.string().min(1), quantity: z.string().nullable().optional() })).min(2),
      list: z.string().optional(),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => addChoiceToList(replica, input)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the choice.' });
      }
    }
  );

  server.tool(
    'settle_choice',
    'Decide an either/or on a list: keep the option named and take the others off, as checking one off does. keepAll: true ends the choice and keeps every option as an ordinary row.',
    {
      item: z.string().min(1).describe('One option, by name or id.'),
      keepAll: z.boolean().optional(),
      list: z.string().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => settleChoice(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not settle the choice.' });
      }
    }
  );

  server.tool(
    'swap_for_substitute',
    "Swap an item on a list for one of its substitutes (get_grocery_item lists them), as the app's swap does: the substitute takes its place, with the amount converted where the link has a ratio, and the item comes off the list but stays in the catalog.",
    {
      item: z.string().min(1),
      substitute: z.string().min(1),
      list: z.string().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => swapForSubstitute(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not swap.' });
      }
    }
  );

  server.tool(
    'clear_grocery_list',
    "Empty a grocery list, as the app's Clear list does: everything comes off it, items with history stay in the catalog, and ones with nothing recorded about them are deleted. Ends a shopping trip. To record a shop, use finish_grocery_trip instead. Only on the person's word.",
    { list: z.string().optional() },
    async input => {
      try {
        return json(await withWrite(() => clearGroceryList(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not clear the list.' });
      }
    }
  );

  server.tool(
    'set_shopping_trip',
    'Start a shopping trip at a store (store, optionally budget), change the budget of the trip in progress (budget alone, null for none), or end it (end: true) without recording anything. grocery_setup shows the trip. finish_grocery_trip records what was bought.',
    {
      store: z.string().optional(),
      budget: z.number().nullable().optional().describe('In the person\'s currency, e.g. 80 or 79.50.'),
      end: z.literal(true).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => setShoppingTrip(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the trip.' });
      }
    }
  );

  server.tool(
    'mark_unavailable',
    "Note that a store doesn't carry an item, or (brandOnly) the item's preferred brand, as the app's \"not at this store\" does. unavailable: false takes the claim back.",
    {
      item: z.string().min(1),
      store: z.string().min(1),
      unavailable: z.boolean().optional().describe('Default true.'),
      brandOnly: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => markUnavailable(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not mark it.' });
      }
    }
  );

  server.tool(
    'set_nutrition_panel',
    `Set what grocery items are made of (their nutrition panels), as the app's panel editor does: one item or a whole recipe's worth in one call, with one preview and one approval. Each entry is an item, or one of its brands (boxId), and a panel; panel null removes it. Figures are keyed ${NUTRIENT_KEY_LIST.join(', ')}, per 100g, per 100ml (a drink), or per serving. Leave out any the label does not state: absent is unknown, not zero. All or none: every panel is checked and every item found before the first write. An item not in the catalog is refused unless its entry says create: true, which adds a bare catalog row (on no list, not in the pantry). Set estimated when the figures are yours rather than read off a label. For a food weighed raw and cooked (rice, pasta, meat), send cooking with the ratio the person gave or weighed; never guess one. Recipes and the food log read it; a recipe counts a line written in a volume or a count only when the item has a portion weighing it, so send portions too. Each entry replaces that item's figures, so read get_grocery_item first for any that may already have some. Portions merge by label, so an old one stays beside a new one: an existing "cup" and your "cup, packed" that disagree on density stop the app weighing any volume. The result lists the figures replaced (with their source) and the portions the item will have, so check both in the preview; overwrite a wrong portion by sending its exact label.`,
    {
      panels: z.array(z.object({
        item: z.string().min(1),
        boxId: z.string().optional().describe('A brand of the item (an id from get_grocery_item): set its panel instead of the item\'s.'),
        create: z.boolean().optional(),
        panel: z.object({
          basis: z.enum(['per100g', 'per100ml', 'perServing']),
          amounts: z.record(z.number()),
          servingGrams: z.number().nullable().optional(),
          servingText: z.string().nullable().optional().describe('As the label prints it: "1 cup (240ml)".'),
          estimated: z.boolean().optional(),
          novaGroup: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullable().optional().describe('NOVA processing group, 1 unprocessed to 4 ultra-processed. Omit to keep the current one; null clears it. Only set what you know, never a guess from the name.'),
          packageGrams: z.number().nullable().optional().describe('What the whole package weighs in grams, as the label prints it. Omit to keep the current one; null clears it. Leave out for a pack sold by volume.'),
          cooking: z.object({ panelState: z.enum(['raw', 'cooked']), cookedPerRaw: z.number() }).nullable().optional().describe('Which state the figures describe and cooked grams per raw gram (white rice about 2.8, raw chicken about 0.75). Lets a log amount like "100 g cooked" be converted. Omit to keep the current one; null clears it. Only set a ratio the person gave or weighed.'),
          portions: z.array(z.object({
            label: z.string().min(1),
            grams: z.number(),
            amount: z.number().optional(),
          })).optional().describe('What an amount of this food weighs ("tbsp" 13.5, "cup, shredded" 113), so a recipe line in tablespoons or cloves can be counted. Merged into the existing table by label; omit to leave it alone.'),
        }).nullable(),
      })).min(1).max(60),
    },
    async input => {
      try {
        return json(await withWrite(() => setNutritionPanels(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set the panels.' });
      }
    }
  );

  server.tool(
    'save_aisle',
    'Add an aisle to the walk order, rename one (newName: every item, remembered filing and store order follows), delete one (its items move to Other), or mark one non-food (cleaning, toiletries: left out of the pantry and nutrition). Other cannot be renamed or deleted. Only on the person\'s word: the aisles are their walk round the shop.',
    {
      name: z.string().min(1),
      newName: z.string().optional(),
      delete: z.literal(true).optional(),
      nonFood: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => saveAisle(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the aisle.' });
      }
    }
  );

  server.tool(
    'update_store',
    "Change a store's own settings: leave it out of the app's store suggestions, say which aisles it has, set its own walk order (aisleOrder; null follows the usual one), or delete it (delete: true), which takes its item links, the prices recorded there and its receipt names with it. Add or rename a store with save_store.",
    {
      store: z.string().min(1),
      delete: z.literal(true).optional(),
      excludeFromSuggestions: z.boolean().optional(),
      aisles: z.array(z.string()).nullable().optional().describe('The aisles this store has; null for all of them.'),
      aisleOrder: z.array(z.string()).nullable().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => updateStore(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the store.' });
      }
    }
  );

  server.tool(
    'merge_grocery_items',
    "Merge one grocery item into another when they are the same thing under two names (\"cilantro\" into \"coriander\"), as the app's merge does: purchase history, brands, store links and prices, substitutes, receipt names, list entries, recipe lines and supply tasks move to the one kept, and the other is gone. Cannot be undone from Activity, so only on the person's word, and preview first. Pass from and into for one merge, or merges (up to 50) to do several under one confirmation: they apply in order, each seeing the ones before it, and the preview shows every one and any refusal.",
    {
      from: z.string().min(1).optional().describe('The item that goes, by name or id.'),
      into: z.string().min(1).optional().describe('The item kept.'),
      merges: z.array(z.object({ from: z.string().min(1), into: z.string().min(1) })).min(1).max(50).optional(),
    },
    async ({ from, into, merges }) => {
      try {
        if (merges) {
          if (from !== undefined || into !== undefined) return json({ error: 'Pass either from and into, or merges, not both.' });
          return json(await withWrite(() => mergeGroceryItemsMany(replica, merges)));
        }
        if (!from || !into) return json({ error: 'Pass from and into, or a merges list.' });
        return json(await withWrite(() => mergeGroceryItems(replica, { from, into })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not merge.' });
      }
    }
  );

  server.tool(
    'delete_grocery_item',
    "Delete a grocery item from the catalog for good: its brands, store links, substitutes, receipt names, prices and purchase history all go with it. Prefer remove_from_grocery_list, which only takes it off the list. The preview lists what goes. Recipes that name it keep working, since they match by name. Activity can restore it, with all of that, while nothing has re-created it. Only when the person asks to delete it.",
    { id: z.string().optional(), name: z.string().optional() },
    async input => {
      try {
        return json(await withWrite(() => deleteGroceryItem(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that item.' });
      }
    }
  );

  server.tool(
    'create_grocery_list',
    "Create a separate grocery list, for a trip away. The list at home is not created or deleted. Items go on it with add_grocery_item's list. A separate list records almost nothing when finished (no purchase counts, prices or use-by days), by the app's rule.",
    { name: z.string().min(1) },
    async ({ name }) => {
      try {
        return json(await withWrite(() => createGroceryList(replica, name)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not create that list.' });
      }
    }
  );

  server.tool(
    'rename_brand',
    "Write one spelling of a brand onto every variant that carries it, whichever way it is spelled now (from is matched ignoring case and punctuation). Renaming to a different brand re-keys those variants, and is refused when an item would end up with two variants of the same brand and variant name; merge or rename those first. Not undoable from here. Pass from and to for one brand, or renames (up to 50) to do several under one confirmation: they apply in order, each seeing the ones before it, and the preview shows every one and any refusal.",
    {
      from: z.string().min(1).optional(),
      to: z.string().min(1).optional(),
      renames: z.array(z.object({ from: z.string().min(1), to: z.string().min(1) })).min(1).max(50).optional(),
    },
    async ({ from, to, renames }) => {
      try {
        if (renames) {
          if (from !== undefined || to !== undefined) return json({ error: 'Pass either from and to, or renames, not both.' });
          return json(await withWrite(() => renameBrands(replica, renames)));
        }
        if (!from || !to) return json({ error: 'Pass from and to, or a renames list.' });
        return json(await withWrite(() => renameBrand(replica, { from, to })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not rename that brand.' });
      }
    }
  );

  server.tool(
    'update_grocery_list',
    'Rename a separate grocery list (by name or id). The name is the only thing about a list that can change.',
    { list: z.string().min(1), name: z.string().min(1) },
    async ({ list, name }) => {
      try {
        return json(await withWrite(() => renameGroceryList(replica, list, name)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not rename that list.' });
      }
    }
  );

  server.tool(
    'delete_grocery_list',
    'Delete a separate grocery list. Its items are taken off it and stay in the catalog. The list at home cannot be deleted. Not undoable from here.',
    { list: z.string().min(1) },
    async ({ list }) => {
      try {
        return json(await withWrite(() => deleteGroceryList(replica, list)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that list.' });
      }
    }
  );

  server.tool(
    'finish_grocery_trip',
    "Finish a shopping trip: everything checked off on the list is recorded as bought and leaves it (purchase counts, last purchased, use-by days from the shelf-life table, prices, and the store link when store is given). Only what is checked off is finished. For a separate list it records only that the items left. date is the day of the trip (YYYY-MM-DD), today when omitted. prices and frozen are by item name.",
    {
      list: z.string().optional().describe('A separate list. The list at home when omitted.'),
      store: z.string().optional(),
      date: dayKey.optional(),
      prices: z.array(z.object({ name: z.string(), priceMinor: z.number().int().positive() })).optional(),
      frozen: z.array(z.string()).optional().describe('Items going straight into the freezer.'),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => finishGroceryTrip(replica, input)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not finish that trip.' });
      }
    }
  );

  server.tool(
    'import_receipt',
    "Do what the app's receipt flow does, from a receipt you read (use match_receipt first, and show the person lines you are unsure of). context shopping (default): each line is put on the list if it is not there, checked off, and the trip is finished with the prices (finish: false only checks them off); finishing records everything checked off on the list, including items checked off before this receipt. context pantry: the lines are marked on hand, a repeat purchase clears the old package's opened, frozen and running-low state, and prices are noted; no purchase is recorded. Each line needs an itemId (a match) or a name (which finds or creates the item). The text printed on a line is remembered as this store's name for the item. The preview lists every line.",
    {
      context: z.enum(['shopping', 'pantry']).optional(),
      list: z.string().optional().describe('Shopping on a separate list. The list at home when omitted.'),
      store: z.string().optional(),
      date: dayKey.optional().describe('The date printed on the receipt. Today when omitted.'),
      finish: z.boolean().optional(),
      lines: z.array(z.object({
        label: z.string().min(1).describe('As printed.'),
        itemId: z.string().optional(),
        name: z.string().optional(),
        quantity: z.string().nullable().optional(),
        priceMinor: z.number().int().positive().nullable().optional(),
        frozen: z.boolean().optional().describe('Going straight into the freezer.'),
        rememberAlias: z.boolean().optional().describe('Remember the printed text as this store\'s name for the item. Default true for an existing item.'),
      })).min(1).max(100),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => importReceipt(replica, input)), LINKS?.groceries()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not import that receipt.' });
      }
    }
  );

  server.tool(
    'log_leftover',
    "Log a container of cooked food that is now in the fridge, or in the freezer with frozen: true. keepDays is how long it keeps in the fridge (3 by default). It appears in list_pantry with a leftoverId. This does not link it to a recipe or a planned meal, and is not a food log entry: use log_food for what someone ate.",
    {
      title: z.string().min(1),
      keepDays: z.number().int().min(1).max(365).optional(),
      frozen: z.boolean().optional(),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => logLeftover(replica, input)), LINKS?.pantry()));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log that leftover.' });
      }
    }
  );

  const planStep = z.object({
    title: z.string().min(1),
    ...coreTaskFieldsShape,
    subtasks: z.array(z.string()).optional().describe('A checklist under this step.'),
    after: z.array(z.number().int().min(0)).optional()
      .describe('Positions (from 0) of earlier steps in this plan that must be done first. The step stays hidden until they are.'),
    holdsBack: z.array(z.string()).optional()
      .describe('Ids of tasks already in the app that must wait for this step, added to what they already wait on. For a step that goes ahead of one that is already there.'),
    onlyIfAnswerTo: z.object({
      step: z.number().int().min(0).describe('Position (from 0) of an earlier step in this plan that asks a Yes/No or pick-one question.'),
      answers: z.array(z.string()).min(1),
    }).optional()
      .describe('onlyIfAnswer for a question in this same plan, which has no id yet.'),
  }).strict();

  server.tool(
    'create_project',
    'Create a project and its whole plan in one go: the project, its steps (each a task: dates, estimates, tags and the rest), each step\'s checklist, and which steps wait on earlier ones. Everything is checked first and written together, so a problem creates nothing and lists every issue. Scope it with the user before calling: agree on the steps, their order and what blocks what, then create it once. ongoing: true is for a running collection with no finish line (gift ideas, questions for the doctor). ' + ADVANCED_TASK_FIELDS_NOTE + ' The result is the project as get_project shows it.',
    {
      title: z.string().min(1),
      notes: z.string().optional(),
      deadline: z.string().nullable().optional().describe('ISO date to finish by. Shown on the project; schedules nothing.'),
      eventDate: z.string().nullable().optional().describe('ISO date of the day the project is for: the wedding, the move, the party. Separate from the deadline, since work happens on both sides of it. Steps can be dated from it with dueDaysFromEvent.'),
      category: z.string().nullable().optional().describe('A project category, for grouping on the Projects page.'),
      defaultTaskCategory: z.string().nullable().optional().describe('A task category (from list_categories) every step gets unless it names its own. Without it, every step needs its own category.'),
      newCategory: z.boolean().optional().describe('Create defaultTaskCategory as a new category.'),
      ongoing: z.boolean().optional().describe('No finish line: finishing its last task does not offer to complete it, and it is never nudged. For a running collection like gift ideas or questions for the doctor.'),
      list: z.boolean().optional().describe('A list: steps are items to check off (a wish list, gift ideas, a bucket list) rather than tasks to schedule. It counts items instead of showing progress, is never nudged or offered as complete, and opens items in a shorter editor. Usually wanted with no dates on the steps.'),
      draft: z.boolean().optional().describe('Start it as a draft: its steps, dated ones too, stay off every list until it is marked ready (update_project draft: false). For a plan the person is still working out.'),
      steps: z.array(planStep).optional(),
    },
    async input => {
      try {
        const result = await withWrite(() => createProject(replica, input as CreateProjectInput));
        return json(withLink(result, LINKS?.project(result.project.id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not create the project.' });
      }
    }
  );

  server.tool(
    'add_project_steps',
    'Add several steps to a project that already exists, in one go: each a task, with its checklist and what it waits on. "after" names earlier steps in this same batch by position; "waitsOn" names tasks already in the app by id, and "holdsBack" names those that must wait for the new step. Everything is checked first and written together, so a problem adds nothing and lists every issue. ' + ADVANCED_TASK_FIELDS_NOTE + ' The result is the project as get_project shows it, plus the ids of the steps added (archive_task takes any of them back).',
    {
      projectId: z.string().min(1),
      steps: z.array(planStep).min(1),
    },
    async ({ projectId, steps }) => {
      try {
        return json(await withWrite(() => addProjectSteps(replica, projectId, steps as ProjectPlanStepInput[])));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the steps.' });
      }
    }
  );

  server.tool(
    'update_project',
    'Change a project: rename it, edit its notes, deadline or event date, set or clear its away dates and destination, re-file it, pause it until a day, set who it is with, its links, whether its steps go in order, whether its page is a board, and how it nudges, mark it complete, or archive it. Its tasks are not touched unless moveTasks asks for them to follow a new event date; add steps with add_project_steps and edit them with update_task. The away dates are what the app\'s scheduled vacation mode and away grocery list run on, where the person has turned those on for the project (get_project shows pausesTasksWhileAway), so setting them is what schedules those.',
    {
      id: z.string().min(1),
      title: z.string().optional(),
      notes: z.string().optional(),
      deadline: z.string().nullable().optional(),
      eventDate: z.string().nullable().optional().describe('The day the project is for. Changing it leaves the tasks where they are unless moveTasks is set.'),
      awayStart: z.string().nullable().optional().describe('YYYY-MM-DD: the day the person leaves, for a project that is a trip. Moving it moves an existing awayEnd by the same number of days. null clears the whole span, the destination, and the vacation mode and grocery list nominations that hang off it.'),
      awayEnd: z.string().nullable().optional().describe('YYYY-MM-DD: the day they are back. Needs awayStart (given now or already set) and has to fall after it; null leaves a departure with no return yet.'),
      destination: z.string().nullable().optional().describe('Where the trip is going, free text. Needs away dates; null clears it.'),
      moveTasks: z.boolean().optional().describe('With a new eventDate: move the project\'s dated tasks by the same number of days, as the app offers when the date is changed there. Ask the user first. Pinned, urgent and some other tasks are left in place and listed under notMoved.'),
      moveTasksFrom: z.string().optional().describe('Move the dated tasks after the event date has already been changed: the old event date. They move by the days from it to the event date now.'),
      category: z.string().nullable().optional(),
      defaultTaskCategory: z.string().nullable().optional(),
      newCategory: z.boolean().optional().describe('Create defaultTaskCategory as a new category.'),
      taskDefaults: z.object({
        priority: z.number().int().min(0).max(4).nullable().optional().describe('0 means no priority on purpose, so the backfill screen stops asking. Null means ask.'),
        difficulty: z.enum(['easy', 'normal', 'hard']).nullable().optional(),
        effort: z.number().int().min(0).max(6).nullable().optional().describe('The time estimate bucket, 1 (5 minutes or less) to 6 (over 5.5 hours). 0 means no estimate on purpose, so the backfill screen stops asking. Null means ask.'),
        showStreak: z.boolean().nullable().optional().describe('true shows the streak chip on every repeating task, false leaves it off on purpose so the backfill screen stops asking. Null means ask.'),
        vacationPause: z.boolean().nullable().optional().describe('true pauses every repeating task during vacation mode, false leaves it off on purpose so the backfill screen stops asking. Null means ask.'),
        excludeFromSuggestions: z.boolean().nullable().optional().describe('true keeps every task out of suggested pins and focus sessions, false leaves it in on purpose so the backfill screen stops asking. Null means ask.'),
        slotIn: z.boolean().nullable().optional().describe('If the day is full: true makes every new task wait for a day that is not busy, false keeps their dates even in a category set to wait. Null means no default.'),
      }).nullable().optional().describe('Priority, difficulty, time estimate, streak chip, vacation pause, skip-in-suggestions and if-the-day-is-full every new task in the project starts with, so a list like a wish list never reaches backfill. Null clears them. Existing tasks are not changed.'),
      completed: z.boolean().optional(),
      archived: z.boolean().optional(),
      archiveRemaining: z.boolean().optional().describe('With completed: true or archived: true, archive its open tasks too, as the app offers when a project is finished or archived with tasks left. Without it they stay on the person\'s lists. Ask the person first.'),
      pausedUntil: z.string().nullable().optional().describe('Pause it until a day (YYYY-MM-DD, after today): its tasks are held off every list until then, as "park the garden for winter". null resumes it now.'),
      draft: z.boolean().optional().describe('true makes it a draft: its tasks, dated ones too, are held off every list and it gets no nudges until it is marked ready, for a project still being set up. false marks it ready. Not with pausedUntil.'),
      inOrder: z.boolean().optional().describe('Work the steps in page order: the app offers only the first open one.'),
      ongoing: z.boolean().optional().describe('Never finished: finishing its last task does not offer to complete it.'),
      list: z.boolean().optional().describe('Make it a list (items to check off, never nudged or offered as complete) or a task project again. Changes nothing else: no task, nudge or ongoing setting is touched, so it is safe to try.'),
      personIds: z.array(z.string()).optional().describe('People it is with or for, by id from list_people. Replaces the list.'),
      links: z.array(z.object({ label: z.string().optional(), url: z.string() })).optional().describe('Links kept with it (the booking, the shared doc), in order. Replaces the list; [] clears it.'),
      nudgeCadenceDays: z.number().int().optional().describe('Days of quiet before the app offers its next task. 0 never offers.'),
      autoSchedule: z.boolean().optional().describe('When it runs dry, date its next task automatically instead of offering it.'),
      nudgeOptIn: z.boolean().optional().describe('false keeps it out of every nudge, the Pull from projects sheet included.'),
      weekendSource: z.boolean().optional().describe('Somewhere the weekend nudge looks for something to do when a weekend is bare.'),
      hideNextStep: z.boolean().optional().describe('Leave the "Next:" line off its card on the Projects screen.'),
      groupOnToday: z.boolean().optional().describe('Today shows its tasks and stacks for the day together under its name, at the top below the pinned tasks, instead of in their categories. A trip with a packing list is the usual case. Display only: it changes nothing about what is due.'),
      boardView: z.boolean().optional().describe('The project page shows a column for the tasks in no section and one per section, with tasks dragged between them, instead of one list. Display only: sections and order are the same either way.'),
    },
    async ({ id, moveTasks, moveTasksFrom, archiveRemaining, ...patch }) => {
      try {
        return json(withLink(await withWrite(() => updateProject(replica, id, patch, { moveTasks, moveTasksFrom, archiveRemaining })), LINKS?.project(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not update the project.' });
      }
    }
  );

  server.tool(
    'create_stack',
    'Make a stack, optionally filing tasks in it straight away. A stack owns its members\' category, so every task filed in it moves to the stack\'s category (the result lists each change). With taskIds and no category, the tasks\' shared category is used; if they are in different ones, pass category (from list_categories). Use it to group tasks that are done together but must keep separate schedules, streaks or logging, which subtasks would not.',
    {
      title: z.string().min(1),
      category: z.string().nullable().optional().describe('A task category (from list_categories) the stack and its members are filed under. null makes a stack that leaves its members\' categories alone.'),
      taskIds: z.array(z.string().min(1)).optional().describe('Open top-level tasks to file in the new stack.'),
      projectId: z.string().optional().describe('Make it a section on this project\'s page. Its tasks keep their own projects; file them in the project with update_task.'),
    },
    async input => {
      try {
        return json(await withWrite(() => createStack(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not create the stack.' });
      }
    }
  );

  server.tool(
    'assign_to_stack',
    'File open tasks in an existing stack (list_stacks), or take them out of whatever stack they are in with stackId null. Only the live task moves, not its finished occurrences. Filing a task moves it to the stack\'s category, which can change when it shows (the result lists each change); taking it out leaves the category as it is. Checked in full first, so a bad id moves nothing. Subtasks, completed and archived tasks are refused.',
    {
      stackId: z.string().min(1).nullable().describe('The stack to file the tasks in, or null to take them out of their stacks.'),
      taskIds: z.array(z.string().min(1)).min(1),
    },
    async ({ stackId, taskIds }) => {
      try {
        return json(await withWrite(() => assignToStack(replica, stackId, taskIds)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not file the tasks.' });
      }
    }
  );

  server.tool(
    'update_stack',
    "Change a stack, as its editor does: title, notes, tags, which project page shows it as a section (projectId), whether it is a list (its members are items to check off rather than tasks to schedule), or its category. A stack owns its members' category, so a new category re-files every open task in it (the result lists each move; finished ones keep theirs). To reorder its tasks use reorder with kind tasks and stackId.",
    {
      id: z.string().min(1),
      title: z.string().optional(),
      notes: z.string().optional(),
      tags: z.array(z.string()).optional(),
      category: z.string().nullable().optional().describe('A category from list_categories, or null for none.'),
      projectId: z.string().nullable().optional().describe('The project whose page shows it as a section. Its tasks keep their own projects.'),
      list: z.boolean().optional().describe('A section on a project page: true makes its tasks list items, false keeps them tasks. In a list project every section is a list unless set false here.'),
      hideNextStep: z.boolean().optional().describe('Leave the "Next:" task off its collapsed header.'),
    },
    async ({ id, ...input }) => {
      try {
        return json(await withWrite(() => updateStack(replica, id, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the stack.' });
      }
    }
  );

  server.tool(
    'delete_stack',
    "Delete a stack. Its tasks are taken out of it and keep their category, unless deleteTasks is true, which deletes its open tasks too (finished occurrences are only taken out: they are history). Ask the person which they want. Restorable from Activity.",
    {
      id: z.string().min(1),
      deleteTasks: z.boolean().optional(),
    },
    async ({ id, deleteTasks }) => {
      try {
        return json(await withWrite(() => deleteStack(replica, id, deleteTasks ?? false)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the stack.' });
      }
    }
  );

  server.tool(
    'create_category',
    "Add a task category with nothing in it, optionally with its emoji or icon, color, schedule, vacation and suggestion settings and default time of day. Use it when an automation or rule should file under a section that doesn't exist yet: set_automation and save_rule need the category to exist first. A name an existing category already has (any capitalization) is refused. A task can still create one with newCategory when it needs one to file into; say so to the person either way.",
    {
      name: z.string().min(1),
      emoji: z.string().nullable().optional(),
      icon: z.enum(CATEGORY_ICONS.map(e => e.icon) as [BeatIconName, ...BeatIconName[]]).nullable().optional().describe('One of the app\'s own icons, in place of an emoji.'),
      color: z.enum(SECTION_COLORS as unknown as [SectionColor, ...SectionColor[]]).optional().describe('The color of its heading on Today. The app gives each category one until it is picked.'),
      schedule: z.object({
        days: z.array(z.number().int()).describe('0 = Sunday to 6 = Saturday.'),
        start: z.string().describe('"HH:MM", 24-hour.'),
        end: z.string().describe('"HH:MM", 24-hour.'),
      }).nullable().optional(),
      hideOnVacation: z.boolean().optional(),
      excludeFromSuggestions: z.boolean().optional(),
      excludeFromNewTasksBanner: z.boolean().optional(),
      slotIn: z.boolean().optional().describe('If the day is full: true makes this category\'s dated tasks wait for a day that is not busy, unless a task says otherwise (its own slotIn). Covers the tasks already in it.'),
      defaultTimeSegments: z.array(z.enum(TIME_SEGMENTS as unknown as [TimeOfDay, ...TimeOfDay[]])).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => createCategory(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not create the category.' });
      }
    }
  );

  server.tool(
    'update_category',
    "Rename a task category, change its settings, or both. A rename reaches everywhere it is named, as the app's rename does: its tasks and stacks, project defaults, templates, automations and rules. Settings: an emoji or one of the app's icons (setting one clears the other), the color of its heading on Today, a schedule (the days and hours its tasks show; null removes it), hiding it on vacation, leaving it out of suggestions and of the new-tasks banner, and the time of day new tasks in it start in. To merge two categories, use delete_category with moveTo.",
    {
      name: z.string().min(1).describe('The category, from list_categories.'),
      newName: z.string().optional(),
      emoji: z.string().nullable().optional(),
      icon: z.enum(CATEGORY_ICONS.map(e => e.icon) as [BeatIconName, ...BeatIconName[]]).nullable().optional().describe('One of the app\'s own icons, in place of an emoji.'),
      color: z.enum(SECTION_COLORS as unknown as [SectionColor, ...SectionColor[]]).optional().describe('The color of its heading on Today. The app gives each category one until it is picked.'),
      schedule: z.object({
        days: z.array(z.number().int()).describe('0 = Sunday to 6 = Saturday.'),
        start: z.string().describe('"HH:MM", 24-hour.'),
        end: z.string().describe('"HH:MM", 24-hour.'),
      }).nullable().optional(),
      hideOnVacation: z.boolean().optional(),
      excludeFromSuggestions: z.boolean().optional(),
      excludeFromNewTasksBanner: z.boolean().optional(),
      slotIn: z.boolean().optional().describe('If the day is full: true makes this category\'s dated tasks wait for a day that is not busy, unless a task says otherwise (its own slotIn). Covers the tasks already in it.'),
      defaultTimeSegments: z.array(z.enum(TIME_SEGMENTS as unknown as [TimeOfDay, ...TimeOfDay[]])).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => updateCategory(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the category.' });
      }
    }
  );

  server.tool(
    'delete_project',
    "Delete a project. Its tasks are left in no project, unless deleteTasks is true, which deletes them too (a task the app wrote is only taken out). Stacks shown on its page stay, in no project. Only when the person asks for a delete: archiving (update_project archived: true) keeps it. Ask whether its tasks should go with it. Restorable from Activity.",
    {
      id: z.string().min(1),
      deleteTasks: z.boolean().optional(),
    },
    async ({ id, deleteTasks }) => {
      try {
        return json(await withWrite(() => deleteProject(replica, id, deleteTasks ?? false)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the project.' });
      }
    }
  );

  server.tool(
    'save_project_category',
    "Add a project category (a section of the Projects screen, filed with update_project's category), rename one, or delete one (its projects are left in none).",
    {
      name: z.string().min(1),
      newName: z.string().optional(),
      delete: z.literal(true).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => saveProjectCategory(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the project category.' });
      }
    }
  );

  server.tool(
    'start_fresh_project',
    "Make a new copy of a project for doing it again (next year's party, the next trip), as the app's Start fresh does: the same tasks, checklists, sections, blockers and settings, every task open and every date cleared (a repeating task starts today). The original is left as it is.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        const result = await withWrite(() => startFreshProject(replica, id));
        return json(withLink(result, LINKS?.project(result.project.id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not copy the project.' });
      }
    }
  );

  server.tool(
    'save_project_as_template',
    "Save a project as a template, as the app's Save as template does: its tasks, checklists and sections, with each dated task placed as days from the project's own date (the trip's departure, the event date, or the deadline), so applying it later asks for one date.",
    {
      id: z.string().min(1),
      name: z.string().optional().describe('Defaults to the project\'s title.'),
    },
    async ({ id, name }) => {
      try {
        return json(await withWrite(() => saveProjectAsTemplate(replica, id, name)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the template.' });
      }
    }
  );

  server.tool(
    'create_reward',
    "Add a reward the person can spend coins on, such as a treat or a night off. Ask them for the cost, or offer one based on how often they want it (get_rewards shows the balance and history to judge the pace). A reward is a note to themselves: claiming one unlocks nothing in the app. oneTime makes it disappear once claimed. Refused while rewards are switched off.",
    {
      title: z.string().min(1),
      cost: z.number().int().min(1).optional().describe('Coins, a whole number. Give this or price.'),
      price: z.number().positive().optional().describe('Dollars, like 4.5, for a reward that costs money. Converted to coins at the person\'s own rate (their weekly earning over their weekly reward budget), and repriced as their earning changes. Refused until they have set a weekly budget.'),
      taxable: z.boolean().optional().describe('With price: add the person\'s own sales tax rate to it before it becomes coins. Refused until they have set a rate in Rewards.'),
      note: z.string().nullable().optional().describe('A line of context, e.g. "the Thai place on 5th".'),
      link: z.string().nullable().optional().describe('A URL to open for it.'),
      oneTime: z.boolean().optional().describe('Claimed once, then gone from the list.'),
      guardsHabitId: z.string().min(1).optional().describe('A "don\'t do this" habit (task id) this reward is the honest way to have, e.g. "No dessert unless claimed" for a dessert. A slip logged on it claims this reward, or costs the balance up to its price when it falls short. Not on a oneTime reward.'),
      glyph: z.string().max(16).optional().describe('One emoji drawn on the reward\'s tile, like "☕" for a coffee. Leave it out for the gift icon.'),
      claimEveryDays: z.number().int().min(1).max(720).optional().describe('Limit claims to once per this many days: 7 for a week, 30 for a month. A claim inside the limit is refused until the days are up. Not on a oneTime reward.'),
      foodWords: z.array(z.string().min(1).max(40)).max(30).optional().describe('Foods that, logged in the app\'s food log, ask the person whether to claim this reward: whole words or phrases matched in the food\'s name, plural or not, case and accents aside ("brownie" asks for "Fudge brownies"; "pie" does not ask for "Pierogi"). E.g. ["brownie", "cookie", "ice cream"] for a dessert. The app only asks; nothing is claimed without the person\'s tap. A word on another reward is refused. Not on a oneTime reward.'),
    },
    async input => {
      try {
        return json(await withWrite(() => createReward(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the reward.' });
      }
    }
  );

  server.tool(
    'update_reward',
    "Change a reward's title, cost, note, link, one-time flag, guarded habit or food words (ids from get_rewards). Coins already spent on it stay spent, and changing the cost never changes what was paid. A reward made from a wish-list item is refused: its title, note and link are the item's, so edit the item instead.",
    {
      id: z.string().min(1),
      title: z.string().min(1).optional(),
      cost: z.number().int().min(1).optional().describe('Coins. Makes the reward coin-priced, dropping any dollar price.'),
      price: z.number().positive().nullable().optional().describe('Dollars. Null drops the dollar price and keeps the current coin cost.'),
      taxable: z.boolean().optional().describe('Add (or stop adding) the person\'s sales tax to a dollar-priced reward, as on create_reward. Repriced at once.'),
      note: z.string().nullable().optional(),
      link: z.string().nullable().optional(),
      oneTime: z.boolean().optional(),
      guardsHabitId: z.string().min(1).nullable().optional().describe('The "don\'t do this" habit this reward guards, as on create_reward. Null unlinks it.'),
      claimEveryDays: z.number().int().min(1).max(720).nullable().optional().describe('Limit claims to once per this many days, as on create_reward. Null removes the limit.'),
      glyph: z.string().max(16).nullable().optional().describe('The emoji on the reward\'s tile, as on create_reward. Null removes it.'),
      foodWords: z.array(z.string().min(1).max(40)).max(30).optional().describe('Foods that ask about this reward when logged, as on create_reward. Replaces the whole list, so pass every word to keep (get_rewards shows the current ones); [] clears it.'),
    },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateReward(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the reward.' });
      }
    }
  );

  const unlockFieldsShape = {
    glyph: z.string().max(16).nullable().optional().describe('One emoji drawn on the unlock\'s card, like "🎮". Null removes it.'),
    unlocksAtPct: z.number().int().min(5).max(100).optional().describe('The share of today\'s work (counted in coins) that opens it. Default 60.'),
    alsoNeedsTaskIds: z.array(z.string().min(1)).optional().describe('Open tasks that also have to be done first, on the days they are due (any repeat of one counts). Replaces the list; [] clears it.'),
    playMinutes: z.number().int().min(1).max(720).nullable().optional().describe('Minutes of play a day once open, with a timer and a notice when it is used up. Null for no limit and no timer. Default 120.'),
    freeOnWeekends: z.boolean().optional().describe('Open all day on Saturday and Sunday with no work.'),
    freeOnVacation: z.boolean().optional().describe('Open all day while vacation mode is on.'),
    ignoreTasksStartingAfter: z.string().regex(/^\d{1,2}:\d{2}$/).nullable().optional().describe('"HH:MM". Tasks whose time window starts at or after it do not count toward the share, done or not (a bedtime routine). Null counts everything. Setting or moving it earlier while the unlock is locked counts from tomorrow.'),
    leaveOut: z.object({
      categories: z.array(z.string().min(1)).optional().describe('Category names (list_categories).'),
      stackIds: z.array(z.string().min(1)).optional().describe('Stack ids (list_stacks).'),
      projectIds: z.array(z.string().min(1)).optional().describe('Project ids (list_projects).'),
    }).nullable().optional().describe('Places whose tasks do not count toward the share, done or not (an evening stack, a hobby category). Replaces the whole list; null or {} clears it. Adding to it while the unlock is locked counts from tomorrow, not today.'),
    linkedHabitId: z.string().min(1).nullable().optional().describe('An "Avoid this" habit (task id) for doing it while it is locked. A slip logged on it while the unlock is open asks first. One link per habit. Null unlinks it.'),
  };

  server.tool(
    'create_unlock',
    "Add an unlock: something that opens once a share of the day's work is done (counted in coins), such as an hour of a game. It costs no coins and never touches the balance or the savings. Only when the person asks. A code (like a parental controls PIN) can only be set on their phone; never ask them for one. Refused while rewards are switched off.",
    { title: z.string().min(1), ...unlockFieldsShape },
    async input => {
      try {
        return json(await withWrite(() => createUnlock(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the unlock.' });
      }
    }
  );

  server.tool(
    'update_unlock',
    "Change an unlock (ids from get_rewards' unlocks). Only the fields given change; its code and today's timer are left as they are. While an unlock is locked (status 'locked'), a change that makes it easier to open is saved but only counts from tomorrow, so it can't open today's lock: a lower unlocksAtPct, a dropped alsoNeedsTaskIds task, weekend/vacation opening switched on, a cutoff set or moved earlier, more places added to leaveOut, or its linked habit removed. The result's startsCounting says what is waiting and from when; tell the person it starts tomorrow. Everything else in the same call counts now. Don't suggest a way to make it count today.",
    { id: z.string().min(1), title: z.string().min(1).optional(), ...unlockFieldsShape },
    async ({ id, ...patch }) => {
      try {
        return json(await withWrite(() => updateUnlock(replica, id, patch)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the unlock.' });
      }
    }
  );

  server.tool(
    'delete_unlock',
    "Delete an unlock (ids from get_rewards' unlocks), with its timer and code. No coins move. Only on the person's say-so, and refused while it is locked.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteUnlock(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the unlock.' });
      }
    }
  );

  server.tool(
    'set_unlock_play',
    "Start, stop, or add minutes to an unlock's play timer for today, the same as the buttons on its card. start is refused while it is locked (the error says how much work is left) or today's time is used up; add gives more time today (default 15 minutes). The phone shows the timer and rings when it is used up once it syncs. Only when the person says they are starting or stopping.",
    {
      id: z.string().min(1),
      action: z.enum(['start', 'stop', 'add']),
      minutes: z.number().int().min(1).max(240).optional().describe('For add: how many minutes. Default 15.'),
    },
    async ({ id, action, minutes }) => {
      try {
        return json(await withWrite(() => setUnlockPlay(replica, id, action, minutes)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the play timer.' });
      }
    }
  );

  server.tool(
    'delete_reward',
    "Delete a reward from the list (ids from get_rewards). Coins already spent on it stay spent. Only on the person's say-so.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteReward(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the reward.' });
      }
    }
  );

  server.tool(
    'claim_reward',
    "Spend coins on a reward (ids from get_rewards): the same as tapping Claim in the app. Only when the person says they want it now; never claim a reward to be helpful, because it spends coins they earned over days. Refused when the balance is short or a one-time reward was already claimed. While they are saving for a goal (get_rewards' savings), any other reward is paid from spending money; one that would need some of the goal's savings is refused unless useSavings is true, so ask them first and say how many coins it takes from the goal. A wish-list reward also checks its list item off, with no extra coins (the result says which). The result carries a claimId; unclaim_reward takes it back, and reopens that item too.",
    {
      id: z.string().min(1),
      useSavings: z.boolean().optional().describe('Take what spending money cannot cover from the savings for their goal. Only after they agree to it.'),
    },
    async ({ id, useSavings }) => {
      try {
        return json(await withWrite(() => claimReward(replica, id, useSavings ?? false)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not claim the reward.' });
      }
    }
  );

  server.tool(
    'unclaim_reward',
    "Take back a claim by its claimId (from claim_reward, or an id from get_rewards history where kind is spend): the coins go back and a one-time reward returns to the list.",
    { claimId: z.string().min(1) },
    async ({ claimId }) => {
      try {
        return json(await withWrite(() => unclaimReward(replica, claimId)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not take back the claim.' });
      }
    }
  );

  server.tool(
    'set_reward_goal',
    "Choose the reward the person is saving for (an id from get_rewards), or null to stop saving for any. Pass sharePct (1 to 100), or byDate (YYYY-MM-DD) to work the share out from their earning rate, to set that share of every coin earned aside for it, the way the app's goal sheet does: other rewards are then paid from what's left (spending money), so a small treat doesn't set the goal back. Calling it again for the same goal with a new share keeps what is saved. A new plan starts with their balance in it unless putBalanceIn is false. Without either, the goal just reads off the whole balance. Stopping, or choosing another goal, returns the savings to spending money; no coins move. Ask before choosing a share for them.",
    {
      id: z.string().min(1).nullable(),
      sharePct: z.number().int().min(1).max(100).optional().describe('The share of every coin earned set aside for the goal.'),
      byDate: z.string().optional().describe('YYYY-MM-DD they want it by. Works out sharePct from their earning rate when sharePct is not given.'),
      putBalanceIn: z.boolean().optional().describe('For a new plan: start the savings with their current balance. Default true.'),
    },
    async ({ id, sharePct, byDate, putBalanceIn }) => {
      try {
        return json(await withWrite(() => setRewardGoal(replica, id, { sharePct, byDate, putBalanceIn })));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not set the goal.' });
      }
    }
  );

  server.tool(
    'set_bounty',
    "Post extra coins on a task the person has been putting off (posted: true), or withdraw the live one (posted: false). Only when they ask: a bounty is theirs to set. It is worth the most when posted and loses value each time the task is moved, so a task is never worth more for having waited. One per occurrence, a few live at once (get_rewards shows the limit), and withdrawing it cannot be undone for that occurrence. Refused while rewards are off.",
    { taskId: z.string().min(1), posted: z.boolean() },
    async ({ taskId, posted }) => {
      try {
        return json(await withWrite(() => setBounty(replica, taskId, posted)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the bounty.' });
      }
    }
  );

  server.tool(
    'mark_missed',
    "Mark a task, or an occurrence of a repeating task, as missed. Only when the person says they missed it or gave up on it: the app never decides that for them, and an overdue task costs nothing until they say so. A repeat breaks its streak and gets its next occurrence; a one-off just closes, with no successor. It costs coins when rewards are on (the result says how many). A repeat that is not due yet is refused, and so is a planned meal's task before its day. reopen_task puts it back and returns the coins.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        const result = await withWrite(() => markMissed(replica, id));
        return json(withLink(result, LINKS?.task(result.nextTask?.id ?? id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not mark the task missed.' });
      }
    }
  );

  server.tool(
    'keep_undone_task',
    "Take coins for a task the person says they didn't do, and leave it open to do later, as \"Didn't do it, keep it\" does in the app. Only when they ask for that: an undone task costs nothing on its own, and mark_missed is for closing the occurrence instead. At most once per task per day, costing what a miss does and more for days in a row. Refused while rewards are off, and for a task not due yet. undo_keep_undone_task returns today's coins.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(withLink(await withWrite(() => setKeptUndone(replica, id, true)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not take the coins.' });
      }
    }
  );

  server.tool(
    'undo_keep_undone_task',
    "Return the coins keep_undone_task (or the app's \"Didn't do it, keep it\") took for a task today. Only today's can be returned.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(withLink(await withWrite(() => setKeptUndone(replica, id, false)), LINKS?.task(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not return the coins.' });
      }
    }
  );

  server.tool(
    'log_slip',
    "Record that the person did the thing a \"don't do this\" habit is about, today. Only when they tell you they did. It resets the streak and costs coins when rewards are on, unless the habit has a slip allowance and today is still inside it: then the slip is counted and nothing else changes. On a habit a reward guards (get_rewards' guardsHabitId), a slip the balance covers claims that reward instead and leaves the streak alone (the result's claimed has the claimId for unclaim_reward), and one it doesn't costs the balance up to the reward's price, never below zero. A habit with a penalty is refused, because the slip also charges an app block that only the phone can set. undo_slip takes back today's latest slip and its coins.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => setSlip(replica, id, true)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log the slip.' });
      }
    }
  );

  server.tool(
    'undo_slip',
    "Take back today's latest slip on a \"don't do this\" habit: the streak goes back to what it was and the slip's coins are returned. Only today's slips can be undone.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => setSlip(replica, id, false)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not undo the slip.' });
      }
    }
  );

  server.tool(
    'plan_meal',
    'Put a meal on the plan: a recipe (recipeId), a leftover in the fridge (leftoverId, from list_pantry\'s leftovers), or just a title ("Takeout"). The app scales a recipe to the household size it is set to. Planning a recipe takes it off Up next, as the app does. Planning a leftover does not mark it finished.',
    {
      date: dayKey,
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]),
      recipeId: z.string().nullable().optional(),
      leftoverId: z.string().nullable().optional(),
      title: z.string().optional().describe('Needed when there is no recipe; otherwise the recipe\'s name is used.'),
    },
    async input => {
      try {
        const result = await withWrite(() => planMeal(replica, input));
        return json(withLink(result, LINKS?.mealPlan(result.date)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not plan the meal.' });
      }
    }
  );

  server.tool(
    'add_to_week_pool',
    'Choose a meal for a week without picking its day or meal yet (the app\'s "Recipe pool" card). week is any day in that week. A recipe (recipeId) or just a title. Choosing a recipe takes it off Up next, as planning it does. The meal counts toward that week\'s shopping, cost and nutrition in the app, but is not on the plan until place_pool_meal.',
    {
      week: dayKey,
      recipeId: z.string().nullable().optional(),
      title: z.string().optional().describe('Needed when there is no recipe; otherwise the recipe\'s name is used.'),
    },
    async input => {
      try {
        return json(await withWrite(() => addToWeekPool(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the meal to the week.' });
      }
    }
  );

  server.tool(
    'place_pool_meal',
    'Give a meal waiting in a week\'s pool (ids from list_meal_plan\'s pool) a day and meal. It leaves the pool and is planned there.',
    {
      id: z.string().min(1),
      date: dayKey,
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]),
    },
    async input => {
      try {
        const result = await withWrite(() => placePoolMeal(replica, input));
        return json(withLink(result, LINKS?.mealPlan(result.date)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not place the meal.' });
      }
    }
  );

  server.tool(
    'delete_pool_meal',
    'Take a meal out of a week\'s pool without planning it (ids from list_meal_plan\'s pool).',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => removePoolMeal(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not remove the meal.' });
      }
    }
  );

  server.tool(
    'update_meal',
    "Change a planned meal (ids from list_meal_plan): move it to another date or slot, swap what it is (recipeId, or recipeId: null with a title for a typed meal), rename a typed one, set a recipe's scale (0.5 halves it, 2 doubles it), answer its either/or questions (choices, by the group and option names list_meal_plan shows; the option Not needed leaves an ingredient group off the meal's shopping), say which of two interchangeable items it used (picks, for a pair marked either one: nutrition waits for the answer, and the app asks the person when it logs the meal if you haven't), use something else for this one cooking only (replacements: each names a line or used recipe of the recipe, and either what this meal uses instead, as an ingredient is printed, or null to leave it out; the list replaces the meal's earlier replacements and [] goes back to the recipe as written; shopping, cost and cooking follow it and the recipe is never edited), or say whether this meal gets a shopping task, a thaw task or the offer to log it (null hands the choice back to the setting). A leftover night is not swapped here. Whether a meal gets a cook task is set on the phone, which writes or removes that task as it is changed. The phone catches up the meal's task and calendar event the next time it opens.",
    {
      id: z.string().min(1),
      date: dayKey.optional(),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).optional(),
      title: z.string().optional(),
      scale: z.number().positive().optional(),
      recipeId: z.string().nullable().optional(),
      choices: z.array(z.object({ group: z.string().min(1), option: z.string().min(1) })).optional(),
      picks: z.array(z.object({ use: z.string().min(1).describe('The item this cooking used, by name ("Vegan butter"), from a pair set as either one. It covers every recipe in the meal; naming the other item of the pair changes the answer.') })).optional().describe('Which of two interchangeable items this cooking used. list_meal_plan shows each pair under items, and used is null until answered.'),
      replacements: z.array(z.object({
        replace: z.string().min(1),
        in: z.string().optional().describe('The recipe the line or used recipe is on, only when the same name is on two.'),
        with: z.string().nullable().describe('What this meal uses instead, as an ingredient is printed ("8 oz vegan fish fillets"), or null to leave it out.'),
        note: z.string().nullable().optional().describe('The one thing worth saying about the swap, shown beside it.'),
      })).optional(),
      fills: z.array(z.object({
        blank: z.string().min(1).describe('The blank\'s label, as list_meal_plan shows it.'),
        with: z.array(z.string()).describe('What fills it this time, by name. Prefer what list_meal_plan lists under inKitchen, most urgent first. [] empties it.'),
      })).optional().describe('What fills the recipe\'s blanks for this cooking. The blank\'s amount is shared evenly; shopping, nutrition and cook mode follow it. Blanks not named keep their fill.'),
      optional: z.array(z.string()).optional().describe('The recipe\'s optional lines this meal includes ("crusty bread"), by name, replacing the set; list_meal_plan shows them. Only an included one is shopped for and counted. [] includes none.'),
      shopTask: z.boolean().nullable().optional(),
      thawTask: z.boolean().nullable().optional(),
      logMeal: z.boolean().nullable().optional(),
    },
    async ({ id, ...patch }) => {
      try {
        const result = await withWrite(() => updateMeal(replica, id, patch));
        return json(withLink(result, LINKS?.mealPlan(result.date)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the meal.' });
      }
    }
  );

  server.tool(
    'delete_meal',
    'Take a meal off the plan. Not undoable from here. A meal marked cooked is refused: it is history and feeds the cooking stats.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => removeMeal(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not remove the meal.' });
      }
    }
  );

  server.tool(
    'set_meal_cooked',
    'Mark a planned meal cooked, as its checkbox on the plan does: it counts toward the recipe\'s cooking history, marks the packages it was made from opened (only ones the app already thinks the person has), and completes the meal\'s task on Today. cooked: false takes the mark back and reopens that task; the recipe\'s count and the opened packages stay. The phone\'s questions after a cooking (what got used up, whether there are leftovers) are not asked from here, so ask the person yourself if it matters. When the result says unanswered, the meal has an either/or pair: ask which they used, and record it with update_meal\'s picks.',
    { id: z.string().min(1), cooked: z.boolean() },
    async ({ id, cooked }) => {
      try {
        return json(await withWrite(() => setMealCooked(replica, id, cooked)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that meal.' });
      }
    }
  );

  server.tool(
    'set_meal_skipped',
    'Mark one meal of one day skipped, or not, as Skip on the meal strip at the top of Today does. Only when the person says they skipped it. A skip earns no coins, stops the "Log this meal?" nudge for that meal, and leaves anything planned for it on the plan. skipped: false takes it back.',
    { date: dayKey, slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]), skipped: z.boolean() },
    async input => {
      try {
        return json(await withWrite(() => setMealSkipped(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that meal.' });
      }
    }
  );

  server.tool(
    'save_meal_as_recipe',
    'Turn a typed meal on the plan ("Tacos") into a saved recipe: the one already called that, or a new empty one, with the meal pointed at it.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => saveMealAsRecipe(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save that meal as a recipe.' });
      }
    }
  );

  server.tool(
    'copy_meals',
    'Copy planned meals, as the plan\'s copy offers do. fromWeek and toWeek (any day in each) copy a whole week into one with nothing planned yet; add slot to copy just that meal of each day into a week with none of it planned. mealId and dates put one meal on other days too, in the same slot, skipping a day that already has it. Leftover nights never copy, and a copy is unmarked as cooked.',
    {
      fromWeek: dayKey.optional(),
      toWeek: dayKey.optional(),
      slot: z.enum(KITCHEN_MEAL_SLOTS as unknown as [MealSlot, ...MealSlot[]]).optional(),
      mealId: z.string().min(1).optional(),
      dates: z.array(dayKey).optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => copyMeals(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not copy those meals.' });
      }
    }
  );

  const personShape = {
    nickname: z.string().optional().describe('What to call them instead of their name. Several can be listed, separated by commas, and each is something they can be tagged by ("@cardiologist"); the first is the one shown.'),
    kind: z.enum(['individual', 'business']).optional(),
    notes: z.string().optional(),
    askAbout: z.string().optional().describe('Something to ask them about next time.'),
    birthday: z.object({
      month: z.number().int().min(1).max(12),
      day: z.number().int().min(1).max(31),
      year: z.number().int().nullable().optional().describe('Leave out when unknown. The app never works an age out from it.'),
    }).nullable().optional().describe('null clears it.'),
    phoneNumber: z.string().nullable().optional(),
    faxNumber: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    linkUrl: z.string().nullable().optional(),
    location: z.string().nullable().optional().describe('Where they live, as free text ("Austin, TX"). The app uses it to find people when planning a trip. null clears it.'),
    address: z.string().nullable().optional().describe('Their street address as free text, lines separated by newlines ("123 Main St\\nAustin, TX 78701"). Separate from location, which is just the town used for trip planning. null clears it.'),
    groupId: z.string().nullable().optional().describe('The group they are listed under (save_person_group makes one), or null for none.'),
    archived: z.boolean().optional().describe('Take them off the list but keep everything about them. false brings them back.'),
    pinned: z.boolean().optional().describe('true holds them at the top of the People list, above the people and business sections. false unpins.'),
    birthdayTaskOptOut: z.boolean().optional().describe('true: the app writes no birthday task for them.'),
    birthdayGiftTaskOptOut: z.boolean().optional().describe('true: the app writes no birthday gift task for them.'),
    dates: z.array(z.object({
      label: z.string().min(1).describe('What the day is: "Anniversary", "Day we met", "Started new job".'),
      month: z.number().int().min(1).max(12),
      day: z.number().int().min(1).max(31),
      year: z.number().int().nullable().optional().describe('Required when yearly is false.'),
      yearly: z.boolean().optional().describe('Comes round every year (the default). false: it happens once, in year.'),
      remind: z.boolean().optional().describe('A task a few days before it, like a birthday (the default). false: no task.'),
    })).optional().describe('Their dates besides the birthday. Replaces the whole list; [] clears it.'),
  };
  const PEOPLE_RULE = ' Nothing here sets how often to reach out or turns on nudges for someone: the app never scores anyone, and a rhythm with someone is the person\'s own choice.';

  server.tool(
    'create_person',
    'Add someone the user keeps up with.' + PEOPLE_RULE,
    { name: z.string().min(1), ...personShape },
    async input => {
      try {
        const person = await withWrite(() => createPerson(replica, input));
        return json(withLink(person, LINKS?.person(person.id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add that person.' });
      }
    }
  );

  server.tool(
    'update_person',
    'Change who someone is: only the fields you name change, and null clears one that can be empty.' + PEOPLE_RULE,
    { id: z.string().min(1), name: z.string().min(1).optional(), ...personShape },
    async ({ id, ...fields }) => {
      try {
        const person = await withWrite(() => updatePerson(replica, id, fields));
        return json(withLink(person, LINKS?.person(id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change that person.' });
      }
    }
  );

  server.tool(
    'delete_person',
    "Delete someone, as the app's delete does: the notes and gift ideas about them go too; tasks that name them stay and stop showing their name. Only when the person asks for a delete: update_person with archived: true keeps them. Restorable from Activity.",
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deletePerson(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete that person.' });
      }
    }
  );

  server.tool(
    'save_person_group',
    'Add a group to list people under ("Family", "Book club"), rename one (newName), delete one (its people are left in none), or set whether its members are caught up with one at a time (catchUpSeparately). File someone in a group with update_person\'s groupId.',
    {
      name: z.string().min(1),
      newName: z.string().optional(),
      delete: z.literal(true).optional(),
      catchUpSeparately: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => savePersonGroup(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the group.' });
      }
    }
  );

  server.tool(
    'add_person_note',
    'Write something down about someone: a gift idea (kind gift), or anything else, including what they like or cannot eat (kind note). about is the day a note is about ("starts the new job in September"), left out for one that is always true. Write only what the person told you.',
    {
      personId: z.string().min(1),
      kind: z.enum(['note', 'gift']),
      text: z.string().min(1),
      about: z.string().nullable().optional().describe('YYYY-MM-DD.'),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => addPersonNote(replica, input)), LINKS?.person(input.personId)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add the note.' });
      }
    }
  );

  server.tool(
    'update_person_note',
    'Change a note or gift idea about someone (ids from get_person): its text, its kind, the day it is about, or archived: true to keep it but file it away (a gift already given).',
    {
      id: z.string().min(1),
      text: z.string().optional(),
      kind: z.enum(['note', 'gift']).optional(),
      about: z.string().nullable().optional(),
      archived: z.boolean().optional(),
    },
    async ({ id, ...input }) => {
      try {
        return json(await withWrite(() => updatePersonNote(replica, id, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the note.' });
      }
    }
  );

  server.tool(
    'delete_person_note',
    'Delete a note or gift idea about someone (ids from get_person).',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deletePersonNote(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the note.' });
      }
    }
  );

  server.tool(
    'add_person_history',
    'Record something the user did with one or more people ("Coffee with Sam", "Called Mom"), on a day that has already happened. This is how the app keeps history with someone: create_person and update_person only ever touch who someone is.',
    {
      personIds: z.array(z.string().min(1)).min(1),
      title: z.string().min(1),
      date: happenedAt('ISO date or date-time it happened. Defaults to now.'),
    },
    async input => {
      try {
        return json(withLink(await withWrite(() => addPersonHistory(replica, input)), LINKS?.person(input.personIds[0])));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not add that to their history.' });
      }
    }
  );

  // ---- workouts ----

  // A complex's part, on the exercise (a target) or on a logged round (what it came to).
  const partInput = z.object({
    exerciseId: z.string().min(1).describe('From list_exercises. Never a complex.'),
    weightKg: z.number().min(0).max(1000).nullable().optional().describe('In kg. On a logged round only.'),
    reps: z.number().int().min(0).max(1000).nullable().optional(),
    durationSeconds: z.number().int().min(0).max(36000).nullable().optional(),
    distanceM: z.number().min(0).max(1000000).nullable().optional().describe('Meters.'),
  });

  server.tool(
    'create_exercise',
    'Make a custom exercise for one the library does not have, so a workout or routine that uses it can be logged or saved. Search list_exercises first, including by the person\'s own wording (a query matches other names too), and ask before making one: a duplicate of a built-in splits its history. kind is what a set records. A name or other name another exercise already goes by is refused.',
    {
      name: z.string().min(1).max(80),
      kind: z.enum(EXERCISE_KINDS as [ExerciseKind, ...ExerciseKind[]]).describe('What a set records: weight_reps, bodyweight_reps, assisted_reps, duration, distance or weight_distance. complex is a trainer\'s combination done in order as one round (12 squats, a carry, 12 more squats): give parts, and its muscles and equipment come from them.'),
      equipment: z.enum(EXERCISE_EQUIPMENT as [ExerciseEquipment, ...ExerciseEquipment[]]),
      primaryMuscles: z.array(z.enum(MUSCLE_GROUPS as [MuscleGroup, ...MuscleGroup[]])).max(MUSCLE_GROUPS.length).describe('The muscles it mainly trains. May be empty when unsure.'),
      secondaryMuscles: z.array(z.enum(MUSCLE_GROUPS as [MuscleGroup, ...MuscleGroup[]])).max(MUSCLE_GROUPS.length).optional(),
      otherNames: z.array(z.string().min(1).max(80)).max(10).optional().describe('Other names the person calls it.'),
      notes: z.string().max(2000).optional(),
      bodyweightFraction: z.number().min(0).max(1).nullable().optional().describe('Bodyweight or assisted exercises only: the share of the person\'s body weight it moves, 0 to 1 (a push-up is about 0.64, a pull-up 1). Only if they said; absent counts the whole body. 0 counts nothing.'),
      parts: z.array(partInput).min(2).max(8).optional().describe('A complex only: its parts in the order they are done, each an exercise id (never a complex) and the reps, durationSeconds or distanceM one round asks of it. No weights: a weight is written on each logged round.'),
    },
    async input => {
      try {
        return json(await withWrite(() => createExercise(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not make the exercise.' });
      }
    }
  );

  server.tool(
    'update_exercise',
    'Correct an exercise by its id from list_exercises: a custom one (one create_exercise or the person made) in full; a built-in only in the person\'s own words for it (name, otherNames, notes), its bodyweightFraction and whether it is archived, since what the movement is belongs to the library. Fields left out stay. archived: true takes it out of the pickers and the list with its history kept (an exercise is never deleted); false brings it back. A kind can\'t change once sets are logged against it. Only what the person asked for.',
    {
      id: z.string().min(1).describe('From list_exercises.'),
      name: z.string().min(1).max(80).optional(),
      kind: z.enum(EXERCISE_KINDS as [ExerciseKind, ...ExerciseKind[]]).optional().describe('Custom exercises only, and only before any set is logged.'),
      equipment: z.enum(EXERCISE_EQUIPMENT as [ExerciseEquipment, ...ExerciseEquipment[]]).optional().describe('Custom exercises only.'),
      primaryMuscles: z.array(z.enum(MUSCLE_GROUPS as [MuscleGroup, ...MuscleGroup[]])).max(MUSCLE_GROUPS.length).optional().describe('Custom exercises only. Replaces the list.'),
      secondaryMuscles: z.array(z.enum(MUSCLE_GROUPS as [MuscleGroup, ...MuscleGroup[]])).max(MUSCLE_GROUPS.length).optional().describe('Custom exercises only. Replaces the list.'),
      otherNames: z.array(z.string().min(1).max(80)).max(10).optional().describe('Replaces the list.'),
      notes: z.string().max(2000).optional(),
      archived: z.boolean().optional(),
      parts: z.array(partInput).min(2).max(8).optional().describe('A complex only. Replaces its parts; rounds already logged keep what they recorded.'),
      bodyweightFraction: z.number().min(0).max(1).nullable().optional().describe('The share of the person\'s body weight a bodyweight or assisted exercise moves, 0 to 1, for the phone\'s estimated bodyweight volume; null goes back to the usual one. Allowed on a built-in. Only if they said.'),
    },
    async ({ id, ...input }) => {
      try {
        return json(await withWrite(() => updateExercise(replica, id, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the exercise.' });
      }
    }
  );

  const routineSet = z.object({
    kind: z.enum(['warmup', 'working', 'drop', 'amrap']).optional().describe('Default working. amrap is a set taken to failure, shown in the app as "To failure" with an F.'),
    repsMin: z.number().int().min(0).max(1000).nullable().optional(),
    repsMax: z.number().int().min(0).max(1000).nullable().optional().describe('With repsMin, a range ("6 to 8"); alone, a fixed count.'),
    weightKg: z.number().positive().max(1000).nullable().optional().describe('A target weight in kg. Leave it out and the workout starts from the weight last lifted.'),
    durationSeconds: z.number().int().positive().max(36000).nullable().optional().describe('For a hold or a timed set.'),
    distanceM: z.number().positive().max(1000000).nullable().optional(),
    rpe: z.number().min(1).max(10).nullable().optional(),
    pctOfTm: z.number().positive().max(200).nullable().optional().describe('Percent of a training max, for a percentage program.'),
  });
  const loggedSet = z.object({
    kind: z.enum(['warmup', 'working', 'drop', 'amrap']).optional().describe('Default working. amrap is a set taken to failure, shown in the app as "To failure" with an F.'),
    weightKg: z.number().min(0).max(1000).nullable().optional().describe('In kg, whatever unit the person said; convert pounds.'),
    reps: z.number().int().min(0).max(1000).nullable().optional(),
    durationSeconds: z.number().int().min(0).max(36000).nullable().optional(),
    distanceM: z.number().min(0).max(1000000).nullable().optional(),
    rpe: z.number().min(1).max(10).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
    parts: z.array(partInput).min(2).max(8).nullable().optional().describe('A complex only: what each part came to this round, one entry per part of the exercise (its parts from list_exercises), in the same order. The set\'s own weightKg and reps stay empty. weightKg is in kg.'),
  });
  const loggedExercises = z.array(z.object({
    exerciseId: z.string().min(1).describe('From list_exercises.'),
    sets: z.array(loggedSet).min(1).max(50),
    supersetWithPrevious: z.boolean().optional().describe('Done with the exercise before it as a superset: set by set, back to back.'),
  })).min(1).max(40);

  server.tool(
    'save_routine',
    'Create a workout routine (no id) or change one (id from list_workouts). A routine is a plan: a name and its exercises in order, each with its planned sets (kind, a rep range, an optional target weight in kg, for one dumbbell), its rest in seconds, whether it is a superset with the exercise before it, whether it warms up with a ramp, and the progression scheme the person chose. A progression is how workout mode proposes the next load (next_workout reads the proposal); it is a suggestion the person accepts on the phone and nothing applies it unasked. Exercise ids come from list_exercises. exercises replaces the whole list when given; fields left out stay. To put a routine on the schedule, create or update a task with workoutRoutineId.',
    {
      id: z.string().min(1).optional().describe('A routine id from list_workouts, to change it. Leave out to create one.'),
      name: z.string().min(1).max(80).optional().describe('Required to create one.'),
      notes: z.string().max(2000).optional(),
      group: z.string().max(80).nullable().optional().describe('The heading the routine is listed under on the Routines tab (routineGroups in list_workouts). A new name makes the group; null takes the routine out of its group. Leave out to keep it where it is.'),
      archived: z.boolean().optional().describe('true puts the routine away under Archived (still startable, out of the list and the pickers); false restores it. Deleting is delete_routine.'),
      exercises: z.array(z.object({
        exerciseId: z.string().min(1).describe('From list_exercises.'),
        sets: z.array(routineSet).min(1).max(20),
        restSeconds: z.number().int().min(0).max(600).nullable().optional().describe('Rest after each set. Leave out for the person\'s default; 0 for none.'),
        supersetWithPrevious: z.boolean().optional().describe('Done with the exercise before it as a superset: set by set, back to back, resting after the last.'),
        progression: z.enum(['double', 'linear', 'percent', 'rpe']).nullable().optional().describe('double: add weight once every set reaches the top of the range. linear: add weight after each completed workout. percent: sets from a training max. rpe: by how hard the top set felt. Leave out to follow the program\'s scheme.'),
        alternateId: z.string().nullable().optional().describe('The exercise to do instead when the gym the person is at cannot do this one (a goblet squat for a barbell squat). Workout mode offers it first, ahead of its own suggestions. Null or absent for none.'),
        warmupRamp: z.boolean().optional().describe('Warm up with sets at about 40, 60 and 80% of the working weight, worked out when the workout starts, in place of warm-up sets of its own. Weight and reps exercises only.'),
      })).max(30).optional().describe('Replaces every exercise when given.'),
    },
    async input => {
      try {
        return json(await withWrite(() => saveRoutine(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the routine.' });
      }
    }
  );

  server.tool(
    'save_routine_group',
    'Make an empty group of routines (name), or rename one (name, renameTo; routineGroups in list_workouts lists them). A group is a heading on the person\'s Routines tab. File a routine under it with save_routine and group. Renaming changes it on every routine in it, and a name another group already has joins the two.',
    { name: z.string().min(1).max(80), renameTo: z.string().min(1).max(80).optional() },
    async input => {
      try {
        return json(await withWrite(() => saveRoutineGroup(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the group.' });
      }
    }
  );

  server.tool(
    'delete_routine_group',
    'Delete a routine group by its name (routineGroups in list_workouts). Its routines stay, in no group; nothing else is removed.',
    { name: z.string().min(1) },
    async ({ name }) => {
      try {
        return json(await withWrite(() => deleteRoutineGroup(replica, name)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the group.' });
      }
    }
  );

  server.tool(
    'delete_routine',
    'Delete a workout routine by its id from list_workouts. Workouts already logged from it keep their history; tasks linked to it stop offering it. It cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteRoutine(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the routine.' });
      }
    }
  );

  const versionArg = z.number().int().positive().describe('The version number routine_history or program_history gives.');

  server.tool(
    'restore_routine_version',
    'Make an older version of a routine current again. Its plan is saved as the newest version, so nothing in History is rewritten and the version that was current stays there. Take the number from routine_history. Refused for the version that is already current. What the phone\'s Restore then Save does; confirm with the person first, since the plan they train next changes.',
    { routineId: z.string().min(1).describe('A routine from list_workouts.'), version: versionArg },
    async input => {
      try {
        return json(await withWrite(() => restoreRoutineVersionOut(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not restore the version.' });
      }
    }
  );

  server.tool(
    'copy_routine_version',
    'Make a routine of its own from one version of a routine, named "{routine} (version N)". The routine it came from is unchanged. Take the number from routine_history.',
    { routineId: z.string().min(1).describe('A routine from list_workouts.'), version: versionArg },
    async input => {
      try {
        return json(await withWrite(() => copyRoutineVersionOut(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not copy the version.' });
      }
    }
  );

  server.tool(
    'merge_routines',
    'Fold one routine (fromId) into another (intoId) as its earlier history, for a copy the person made by hand to start a new version ("Day One" and "Day One v2"). fromId\'s versions and workouts move to intoId, each workout keeping the version it was done on; its place in any program and its open tasks move too; then fromId is deleted. intoId\'s plan is unchanged. Refused while a workout from fromId is in progress. It cannot be undone from here, so confirm with the person which routine is kept first.',
    {
      fromId: z.string().min(1).describe('The routine that becomes earlier history and is deleted.'),
      intoId: z.string().min(1).describe('The routine that is kept.'),
    },
    async input => {
      try {
        return json(await withWrite(() => mergeRoutinesOut(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not merge the routines.' });
      }
    }
  );

  server.tool(
    'restore_program_version',
    'Make an older version of a program current again: its rotation, length and progression are saved as the newest version, so nothing in History is rewritten. A routine deleted since is left out of the rotation, and training maxes are unchanged. Take the number from program_history. Refused for the version that is already current. Confirm with the person first.',
    { programId: z.string().min(1).describe('A program from list_workouts.'), version: versionArg },
    async input => {
      try {
        return json(await withWrite(() => restoreProgramVersionOut(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not restore the version.' });
      }
    }
  );

  server.tool(
    'save_gym',
    'Create a gym (no id) or change one (id from list_workouts). A gym is a place the person trains and the equipment it has (any of the equipment values list_exercises shows, such as barbell, dumbbell, cable, smith_machine, leg_press, leg_curl, chest_press_machine, treadmill or rowing_machine; machine and cardio_machine mean any strength or cardio machine, so use them only when the person says so and not as a stand-in for a machine they named; bodyweight and other need nothing). During a workout the phone flags an exercise the gym can\'t do and proposes a replacement from what the gym has; nothing is swapped unasked. exerciseNotes sets, per exercise, the note shown at this gym (seat positions, which rack; an empty string clears it), the bar weight and the load step in kg. Only write equipment the person told you the gym has: an empty list means nothing is known, which the phone treats as everything being available. The same goes for dumbbells (lightest, heaviest and step): write it only from what they said, since a missing range means any weight is allowed. The default gym (isDefault in list_workouts) is where a workout starts when the phone\'s location doesn\'t name a gym; with none, it is the gym last used. Where a gym is can only be set on the phone. Fields left out stay; equipment replaces the whole list when given.',
    {
      id: z.string().min(1).optional().describe('A gym id from list_workouts, to change it. Leave out to create one.'),
      name: z.string().min(1).max(80).optional().describe('Required to create one.'),
      equipment: z.array(z.enum(EXERCISE_EQUIPMENT.filter(e => e !== 'bodyweight' && e !== 'other') as [ExerciseEquipment, ...ExerciseEquipment[]])).max(EXERCISE_EQUIPMENT.length).optional().describe('Replaces the whole list when given.'),
      dumbbells: z.object({
        minKg: z.number().positive().max(150).describe('The lightest dumbbell, in kg.'),
        maxKg: z.number().positive().max(150).describe('The heaviest dumbbell, in kg.'),
        stepKg: z.number().positive().max(25).describe('The gap between neighbouring dumbbells, in kg.'),
      }).nullable().optional().describe('The dumbbells the gym has, in kg of one dumbbell (45 lb is 20.412). Suggested weights at this gym land on them and stop at the heaviest. Only when the person told you the range; null clears it; leave out to keep it.'),
      placeText: z.string().max(200).optional().describe('An address or place name, shown under the gym. It does not set where the gym is.'),
      isDefault: z.boolean().optional().describe('true makes this the default gym, which replaces any other; false clears it if this gym is the default. Leave out to keep it.'),
      exerciseNotes: z.array(z.object({
        exerciseId: z.string().min(1).describe('From list_exercises.'),
        notes: z.string().max(500).optional().describe('The note shown under the exercise at this gym. Empty clears it; leave out to keep it.'),
        barKg: z.number().positive().max(100).nullable().optional().describe('The bar\'s weight in kg at this gym, where it isn\'t the usual one. null clears it.'),
        incrementKg: z.number().positive().max(50).nullable().optional().describe('How much one step of the load adds at this gym, in kg (a stack\'s pin, a pair of plates). null clears it.'),
      })).max(50).optional().describe('Per-exercise settings at this gym. Only what is given changes.'),
    },
    async input => {
      try {
        return json(await withWrite(() => saveGym(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the gym.' });
      }
    }
  );

  server.tool(
    'delete_gym',
    'Delete a gym by its id from list_workouts, with the exercise notes kept for it. Workouts done there keep their history. It cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteGym(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the gym.' });
      }
    }
  );

  server.tool(
    'save_program',
    'Create a workout program (no id) or change one (id from list_workouts). A program is routines done in turn (routineIds, in order; a routine may come round more than once), the scheme its exercises move on by when their routine does not choose one (double: rep range, linear, percent of a training max, rpe; or null for none, so the person sets every weight themselves), how many passes through the rotation make a cycle (weeks; null for open-ended), and training maxes in kg for a percentage scheme. Make the routines first with save_routine. Fields left out stay; routineIds and trainingMaxes replace the whole list when given. Which week it is and which routine is next are worked out from finished workouts, never set. Never raise a training max the person did not agree to. When a cycle has ended and they agree to the raised maxes next_workout lists, send the new trainingMaxes with startNextCycle: true in one call, as the phone\'s "Start next cycle" does. To put it on the schedule, create or update a task with workoutProgramId. With several programs, ask which the person is following and set isCurrent on it; list_workouts marks the current one.',
    {
      id: z.string().min(1).optional().describe('A program id from list_workouts, to change it. Leave out to create one.'),
      name: z.string().min(1).max(80).optional().describe('Required to create one.'),
      routineIds: z.array(z.string().min(1)).max(30).optional().describe('Routine ids from list_workouts, in the order they come round.'),
      scheme: z.enum(['double', 'linear', 'percent', 'rpe']).nullable().optional().describe('Default double for a new program. null for none: the phone proposes no loads except for exercises whose routine chooses a progression.'),
      weeks: z.number().int().min(1).max(52).nullable().optional().describe('Passes through the rotation in a cycle. null for open-ended.'),
      trainingMaxes: z.array(z.object({
        exerciseId: z.string().min(1).describe('From list_exercises.'),
        kg: z.number().positive().max(1000).describe('In kg, whatever unit the person said; convert pounds.'),
      })).max(30).optional().describe('For a percentage scheme: the weight its sets are percentages of. Replaces them all when given.'),
      isCurrent: z.boolean().optional().describe('true makes this the current program: the one next_workout, "my workout" and the phone\'s Start default to when several are in use. false clears that if it is the current one. Only worth setting with two or more programs; a single program is current without it.'),
      startNextCycle: z.literal(true).optional().describe('Needs id. Counts the program\'s weeks again from the new cycle\'s first workout (now, when none is done yet), which is what the phone\'s "Start next cycle" does after a cycle ends. Use it with the raised trainingMaxes once the person agrees; without it the cycle stays finished and the phone offers the raise again.'),
    },
    async input => {
      try {
        return json(await withWrite(() => saveProgram(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not save the program.' });
      }
    }
  );

  server.tool(
    'delete_program',
    'Delete a workout program by its id from list_workouts. Its routines stay, as routines on their own, and workouts logged from it keep their history; tasks linked to it stop offering it. It cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteProgram(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the program.' });
      }
    }
  );

  server.tool(
    'log_workout',
    'Record a workout the person did and told you about, after the fact: when it started, how long it took if they said, and each exercise with the sets they did (weights in kg; convert pounds, and a dumbbell weight is one dumbbell\'s, so halve a pair total). Log only what they described. Never fill in sets, weights or reps they did not give, never log a workout that has not happened, and never log one to stand for a task being done. It does not complete any task: if the workout was a scheduled one, complete_task does that separately, and only if they ask. A workout in progress on the phone is the phone\'s; this never starts or finishes one. Workout history syncs to the phone only with Include health logs on. If the person\'s phone saves workouts to Apple Health, it writes this one there on its next foreground, as long as it ended in the last week. One logged with no duration waits for one: a duration added later with update_workout, within that week, gets it written. A workout already starting in the same minute is refused with its id, so a retried call never logs it twice.',
    {
      title: z.string().min(1).max(80).optional().describe('Default the routine\'s name, or "Workout".'),
      routineId: z.string().min(1).nullable().optional().describe('The routine it followed, from list_workouts.'),
      startedAt: z.string().min(1).describe('When it started: an ISO date-time, or YYYY-MM-DD for a day gone by.'),
      durationMinutes: z.number().positive().max(1440).nullable().optional().describe('How long it took, only if they said.'),
      notes: z.string().max(2000).optional(),
      effort: z.number().int().min(1).max(10).nullable().optional().describe('How hard it felt, 1 to 10, only as they rated it.'),
      bodyweightKg: z.number().min(20).max(300).nullable().optional().describe('Their body weight in kg that day (convert pounds), only if they said. It lets the phone show an estimated bodyweight volume for pull-ups, push-ups and the like; without it the workout has none.'),
      exercises: loggedExercises,
    },
    async input => {
      try {
        return json(await withWrite(() => logWorkout(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not log the workout.' });
      }
    }
  );

  server.tool(
    'update_workout',
    'Correct a finished workout by its id from list_workouts: its title, notes, effort, start or length, or its sets (exercises replaces every set when given; weights in kg). In a set, a field left out keeps that set\'s value (matched by position within its exercise) and null clears it, so resend only what changed: a weight fixed this way keeps the set\'s note, RPE and kind. Only what the person tells you was wrong. A workout still in progress on the phone is refused, and so is a new start or length for one marked inAppleHealth, which only the phone can correct.',
    {
      id: z.string().min(1),
      title: z.string().min(1).max(80).optional(),
      notes: z.string().max(2000).optional(),
      effort: z.number().int().min(1).max(10).nullable().optional(),
      startedAt: z.string().min(1).optional().describe('An ISO date-time, or YYYY-MM-DD to move it to that day at the time it started. Keeps the length it had unless durationMinutes is given.'),
      durationMinutes: z.number().min(0).max(1440).nullable().optional(),
      bodyweightKg: z.number().min(20).max(300).nullable().optional().describe('Their body weight in kg (convert pounds), only if they said; null clears it.'),
      exercises: loggedExercises.optional(),
    },
    async ({ id, ...input }) => {
      try {
        return json(await withWrite(() => updateWorkout(replica, id, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the workout.' });
      }
    }
  );

  server.tool(
    'scale_workout_weights',
    'Multiply the weights of chosen exercises across many finished workouts in one call: for a fix that would otherwise be one update_workout per workout, such as an import that stored a pair of dumbbells as one weight (factor 0.5 for those exercises) or weights logged in the wrong unit. The preview says how many workouts and sets it would change and over which days, with one example, and its details list each workout. Only the exercises named change; every other set, and everything else about the changed sets (reps, type, note, superset, when it was done), is kept. Defaults to the last 365 days; pass days or from/to to narrow it. A workout still in progress on the phone is skipped. Weights stay in kg and one dumbbell is one dumbbell: check list_exercises for how many an exercise is held in before halving.',
    {
      exerciseIds: z.array(z.string().min(1)).min(1).max(60).describe('From list_exercises.'),
      factor: z.number().positive().max(10).describe('What each weight is multiplied by: 0.5 halves it, 2 doubles it. Not 1.'),
      ...logRange,
      apply: z.boolean().optional(),
    },
    async input => {
      try {
        return json(await withWrite(() => scaleWorkoutWeights(replica, input)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not change the weights.' });
      }
    }
  );

  server.tool(
    'delete_workout',
    'Delete a finished workout and its sets by its id from list_workouts, when the person says it should not be there. A task it completed stays completed. A workout still in progress on the phone is refused; only the person can end it there. One marked inAppleHealth is refused too: only the phone can take it back out of Health. It cannot be restored from here.',
    { id: z.string().min(1) },
    async ({ id }) => {
      try {
        return json(await withWrite(() => deleteWorkout(replica, id)));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : 'Could not delete the workout.' });
      }
    }
  );
}

/**
 * Reads a JSON body. Goes on a route after the middleware that checks its token,
 * never on the app, so a stranger's body is refused unread.
 *
 * Payloads are whole change sets, so the default 100kb limit is too small for a
 * device catching up after a long offline stretch.
 */
const parseBody = express.json({ limit: '32mb' });

/**
 * The routes `httpSyncTransport` speaks to.
 *
 * Push and pull are deliberately dumb, and deliberately not versioned: the
 * payload is opaque and the cursor is the store's own, so there is nothing here
 * for a schema change to break. See syncStore.ts. The `/sync/logs` ones are the
 * person taking their health logs or journal off this server (privateLogs.ts).
 */
function mountSyncStore(app: express.Express, store: SyncStore, logs: PrivateLogs): void {
  const guard = (req: Request, res: Response, next: NextFunction): void => {
    const verdict = authorize(req.header('authorization'), process.env.SYNC_AUTH_TOKEN);
    if (verdict.ok) return next();
    if (verdict.challenge) res.set('WWW-Authenticate', verdict.challenge);
    res.status(401).json({ error: verdict.reason });
  };

  app.post('/sync/push', guard, parseBody, (req: Request, res: Response) => {
    const payload = (req.body as { payload?: unknown } | undefined)?.payload;
    if (typeof payload !== 'string' || payload === '') {
      res.status(400).json({ error: 'Expected a non-empty string payload.' });
      return;
    }

    store.push(payload);
    res.status(204).end();
  });

  app.get('/sync/pull', guard, (req: Request, res: Response) => {
    const since = typeof req.query.since === 'string' ? req.query.since : null;
    res.json(store.pull(since));
  });

  app.get('/sync/logs', guard, (_req: Request, res: Response) => {
    res.json(logs.holds());
  });

  const logsRoute = (path: string, answer: (kind: PrivateLogKind, deviceId: string, token: string) => Promise<unknown>): void => {
    app.post(path, guard, parseBody, async (req: Request, res: Response) => {
      const { kind, deviceId, token } = (req.body ?? {}) as Record<string, unknown>;
      if (!isPrivateLogKind(kind) || typeof deviceId !== 'string') {
        res.status(400).json({ error: 'Expected a kind and a deviceId.' });
        return;
      }
      try {
        res.json(await answer(kind, deviceId, typeof token === 'string' ? token : ''));
      } catch (e) {
        console.error(`${path} failed`, e);
        res.status(500).json({ error: 'Could not do that.' });
      }
    });
  };
  logsRoute('/sync/logs/check', (kind, deviceId) => logs.check(kind, deviceId));
  logsRoute('/sync/logs/remove', (kind, deviceId, token) => logs.remove(kind, deviceId, token));

  // Once at boot rather than on a timer: the horizon is 90 days, so a process
  // that restarts monthly still prunes often enough, and a cron nobody can see
  // is a worse way to lose data than a restart somebody can.
  const pruned = store.prune(DEFAULT_RETENTION_DAYS);
  if (pruned > 0) console.error(`sync store: pruned ${pruned} payloads past ${DEFAULT_RETENTION_DAYS} days`);
}


/** An OAuthRefusal as the SDK error class the token endpoint reports. */
function sdkError(e: unknown): unknown {
  if (!(e instanceof OAuthRefusal)) return e;
  const byCode: Record<OAuthRefusal['code'], new (message: string) => OAuthError> = {
    invalid_grant: InvalidGrantError,
    invalid_token: InvalidTokenError,
    invalid_request: InvalidRequestError,
    invalid_target: InvalidTargetError,
    invalid_client_metadata: InvalidClientMetadataError,
    // The one code the SDK has no class for (RFC 7591).
    invalid_redirect_uri: class extends CustomOAuthError {
      constructor(message: string) { super('invalid_redirect_uri', message); }
    },
  };
  return new byCode[e.code](e.message);
}

const rethrown = <T>(fn: () => T): Promise<T> => {
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(sdkError(e));
  }
};

/** oauth.ts's store as the SDK's provider. Mapping only; the rules are there. */
function oauthProvider(store: OAuthStore): OAuthServerProvider {
  const asClient = (c: OAuthClientInformationFull) => c as unknown as OAuthClient;
  return {
    clientsStore: {
      getClient: id => store.getClient(id) as OAuthClientInformationFull | undefined,
      registerClient: client => rethrown(() => store.registerClient(client as never) as unknown as OAuthClientInformationFull),
    },
    async authorize(client, params, res) {
      // The page posts to /oauth/approve, which checks the password.
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
      res.setHeader('X-Frame-Options', 'DENY');
      // Answered here rather than thrown: the SDK sends a thrown error on to the redirect.
      const problem = redirectProblem(params.redirectUri);
      if (problem) {
        res.status(400).type('text').send(problem);
        return;
      }
      res.type('html').send(
        store.approvalPage({
          client: asClient(client),
          redirectUri: params.redirectUri,
          codeChallenge: params.codeChallenge,
          state: params.state,
          resource: params.resource,
        })
      );
    },
    challengeForAuthorizationCode: (client, code) => rethrown(() => store.challengeForAuthorizationCode(asClient(client), code)),
    exchangeAuthorizationCode: (client, code, _verifier, redirectUri, resource) =>
      rethrown(() => store.exchangeAuthorizationCode(asClient(client), code, redirectUri, resource)),
    exchangeRefreshToken: (client, refreshToken, scopes, resource) =>
      rethrown(() => store.exchangeRefreshToken(asClient(client), refreshToken, scopes, resource)),
    verifyAccessToken: token => rethrown(() => store.verifyAccessToken(token)),
    revokeToken: (client, request) => rethrown(() => store.revokeToken(asClient(client), request.token)),
  };
}

/**
 * Mounts OAuth when it is configured, and returns the store for /mcp to check
 * tokens against, or null when the chat connector is off.
 */
function mountOAuth(app: express.Express): { store: OAuthStore; resourceMetadataUrl: string } | null {
  const problem = oauthConfigProblem(process.env.MCP_OAUTH_PASSWORD, process.env.PUBLIC_URL);
  if (problem) {
    console.error(problem);
    return null;
  }
  const base = new URL(process.env.PUBLIC_URL!);
  const resource = new URL('/mcp', base);
  const store = openOAuthStore(process.env.OAUTH_STORE_PATH ?? ':memory:', {
    password: process.env.MCP_OAUTH_PASSWORD!,
    writesEnabled: !!process.env.MCP_WRITE_TOKEN,
    resource,
  });
  if (!process.env.OAUTH_STORE_PATH) console.error('OAUTH_STORE_PATH is unset: chat connections will not survive a restart.');

  // Every sign-in limit counts per caller, the SDK's own included: its default
  // key is `req.ip`, which on Fly is one address for everybody (clientAddress.ts).
  const isFly = onFly();
  const perClient = {
    keyGenerator: (req: Request): string => ipKeyGenerator(clientAddress(req.header('fly-client-ip'), req.ip, isFly)),
  };

  app.use(
    mcpAuthRouter({
      provider: oauthProvider(store),
      issuerUrl: base,
      resourceServerUrl: resource,
      scopesSupported: [SCOPE_READ, SCOPE_WRITE],
      resourceName: 'dundundun',
      // Never expire a registered client's secret: the chat would have to be
      // reconnected by hand every 30 days for no gain, since the password is
      // what actually guards the door.
      clientRegistrationOptions: { clientSecretExpirySeconds: 0, rateLimit: perClient },
      authorizationOptions: { rateLimit: perClient },
      tokenOptions: { rateLimit: perClient },
      revocationOptions: { rateLimit: perClient },
    })
  );

  // The password form. Rate limited hard, since it is the one thing a guesser
  // can aim at. Wrong passwords are also counted across every caller, inside
  // the store, where the right one is let through whatever the count.
  app.post(
    '/oauth/approve',
    rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, ...perClient }),
    express.urlencoded({ extended: false }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
      res.setHeader('X-Frame-Options', 'DENY');
      const result = store.approve(req.body ?? {});
      if (result.ok) {
        res.redirect(302, result.redirect);
      } else if (result.pending) {
        res.status(result.status).type('html').send(store.approvalPage(result.pending, result.error));
      } else {
        res.status(result.status).type('text').send(result.error);
      }
    }
  );

  console.error(`Claude chat connector: add ${resource.href} as a custom connector.`);
  return { store, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource) };
}

async function main(): Promise<void> {
  const dbPath = process.env.TODO_DB_PATH;
  if (!dbPath) {
    console.error('Set TODO_DB_PATH to the todo.db this server should serve. See mcp/README.md.');
    process.exit(1);
  }

  // Order is load-bearing: the shim has to be in the module cache before
  // anything requires the db layer. replica.ts says why at length.
  installExpoSqliteShim(dbPath);
  const replica = openReplica(dbPath);

  const app = express();
  // One proxy in front, so `req.ip` is what it says rather than its own address.
  // On Fly that still isn't the caller (the last X-Forwarded-For entry is the
  // app's own address), so what limits by caller asks clientAddress.ts instead.
  app.set('trust proxy', 1);
  // No body parser here. A body is parsed per route, after its token is checked
  // (see `parseBody`): parsed first, one 30 MB request from anybody took more
  // memory than the machine has. `check-mcp-boot.js` checks the order.

  // Two services, one process, two tokens. They deploy together and share the
  // auth seam, which is why they are one package; they are addressed to
  // different callers (Claude vs the user's own devices) and so must not share
  // a secret. Handing the phone's token to a model, or the reverse, is the one
  // mistake a single token would make easy.
  if (process.env.SYNC_STORE_PATH) {
    const store = openSyncStore(process.env.SYNC_STORE_PATH);
    // The shim's one handle, which the replica is already on.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const db = (require('expo-sqlite') as { openDatabaseSync(name: string): ShimDatabase }).openDatabaseSync('todo.db');
    mountSyncStore(app, store, createPrivateLogs({
      db, store, replica, gate: syncGateFor(replica), clearPreviews: () => confirmTokensFor(replica).clear(),
    }));
  }

  // The PC lock's one question (pcStatus.ts): is this unlock open? Its own token,
  // a third secret, because the Windows script that holds it buys one yes or no
  // and must not be able to read tasks or sync. Unset means the route refuses.
  // Answers from a fresh sync, throttled like every read.
  app.get('/pc/status', async (req: Request, res: Response) => {
    const verdict = authorize(req.header('authorization'), process.env.PC_STATUS_TOKEN);
    if (!verdict.ok) {
      if (verdict.challenge) res.set('WWW-Authenticate', verdict.challenge);
      res.status(401).json({ error: verdict.reason });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    try {
      await syncGateFor(replica).fresh();
      replica.refresh();
      res.json(pcStatus(replica, typeof req.query.unlock === 'string' ? req.query.unlock : ''));
    } catch (e) {
      if (e instanceof PcStatusRefusal) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      console.error('pc status failed', e);
      res.status(500).json({ error: 'Could not work out the unlock.' });
    }
  });

  // The two routes universal links need (see appLinks.ts). Apple fetches the
  // association file itself, through its CDN, and wants it as plain JSON with
  // no redirect; the fly.toml https redirect is fine, since Apple asks over https.
  app.get('/.well-known/apple-app-site-association', (_req: Request, res: Response) => {
    const body = appSiteAssociation(process.env.APPLE_TEAM_ID, process.env.APP_BUNDLE_ID ?? 'com.fdsimms.dundundun');
    if (!body) {
      res.status(404).json({ error: 'APPLE_TEAM_ID is unset, so this server associates with no app.' });
      return;
    }
    res.type('application/json').send(JSON.stringify(body));
  });
  // Reached only when the app didn't catch the link: a desktop, or a phone
  // without the associated build.
  app.get('/open/:path', (req: Request, res: Response) => {
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    const appUrl = appUrlForOpenPath(String(req.params.path), query);
    if (!appUrl) {
      res.status(404).type('text').send('Not a link this app opens.');
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    res.type('html').send(openPage(appUrl));
  });

  const oauth = mountOAuth(app);

  // The static tokens first (Claude Code, curl), then an OAuth access token
  // (the chat connector). A token that is neither gets the challenge that
  // points an OAuth client at the metadata, when OAuth is on.
  const scopeOf = (authorization: string | undefined): AuthScope | null => {
    const fixed = scopeFor(authorization, process.env.MCP_AUTH_TOKEN, process.env.MCP_WRITE_TOKEN);
    if (fixed || !oauth) return fixed;
    const token = bearerToken(authorization);
    if (!token) return null;
    try {
      const verified = oauth.store.verifyAccessToken(token);
      return verified.scopes.includes(SCOPE_WRITE) && process.env.MCP_WRITE_TOKEN ? 'write' : 'read';
    } catch {
      return null;
    }
  };

  const mcpGuard = (req: Request, res: Response, next: NextFunction): void => {
    const scope = scopeOf(req.header('authorization'));
    if (scope === null) {
      if (oauth) {
        res.set('WWW-Authenticate', `Bearer resource_metadata="${oauth.resourceMetadataUrl}"`);
        res.status(401).json({ error: 'Not authorized.' });
        return;
      }
      const verdict = authorize(req.header('authorization'), process.env.MCP_AUTH_TOKEN);
      if (verdict.challenge) res.set('WWW-Authenticate', verdict.challenge);
      res.status(401).json({ error: verdict.reason });
      return;
    }
    res.locals.scope = scope;
    next();
  };

  // One message per request. The current MCP protocol has no batches (the SDK's
  // spec types for 2025-11-25 define a single message only), but its transport
  // still takes an array for older clients and starts every call in it at once, on
  // the one server `buildMcpServer` makes. A preview is state on that server
  // (`previewing`), so two calls side by side would share it.
  const oneMessage = (req: Request, res: Response, next: NextFunction): void => {
    if (Array.isArray(req.body)) {
      res.status(400).json({ jsonrpc: '2.0', error: { code: -32600, message: 'Send one message per request. This server does not take batches.' }, id: null });
      return;
    }
    next();
  };

  app.post('/mcp', mcpGuard, parseBody, oneMessage, async (req: Request, res: Response) => {
    // Stateless: a transport per request, so there is no session table to
    // outlive a restart and nothing to clean up when a client goes away. No
    // tool, read or write, depends on anything from an earlier request, so
    // there is no continuity to lose.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => void transport.close());

    await buildMcpServer(replica, res.locals.scope as AuthScope).connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  app.listen(PORT, () => {
    console.error(`todo MCP server on :${PORT}, serving ${replica.path}`);
    if (!process.env.MCP_AUTH_TOKEN) {
      console.error(
        process.env.MCP_WRITE_TOKEN
          ? 'MCP_AUTH_TOKEN is unset: only callers presenting MCP_WRITE_TOKEN will be served.'
          : 'MCP_AUTH_TOKEN is unset: every MCP request will be refused.'
      );
    }
    if (!process.env.MCP_WRITE_TOKEN) console.error('MCP_WRITE_TOKEN is unset: this server is read-only.');
    if (!process.env.SYNC_STORE_PATH) {
      console.error('SYNC_STORE_PATH is unset: the sync store is not mounted, so the replica cannot be a peer.');
    } else if (!process.env.SYNC_AUTH_TOKEN) {
      console.error('SYNC_AUTH_TOKEN is unset: every sync request will be refused.');
    }
  });
}

if (require.main === module) {
  main().catch(e => {
    console.error(e);
    process.exit(1);
  });
}
