import type { Effort, RecipeSourceType, NutrientKey } from '../types';
import {
  TITLE_MAX_LENGTH,
  GROCERY_NAME_MAX_LENGTH,
  GROCERY_QUANTITY_MAX_LENGTH,
  RECIPE_CHOICE_GROUP_MAX_LENGTH,
  RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH,
  RECIPE_NAME_MAX_LENGTH,
  RECIPE_PAGE_MAX_LENGTH,
  RECIPE_SECTION_MAX_LENGTH,
  RECIPE_SOURCE_MAX_LENGTH,
  RECIPE_SOURCE_TYPES,
  SHOP_NAME_MAX_LENGTH,
  PREP_MAX_LENGTH,
  EXTERNAL_NUTRIENT_KEYS,
  PRINTED_NUTRIENT_KEYS,
} from '../types';
import { groceryNameKey, splitQuantityNote } from '../utils/groceryParse';
import { parsePriceInput } from '../utils/groceryPrice';
import { OTHER_AISLE } from '../utils/groceryAisles';
import {
  clampIdeaCount, dedupeMealIdeas, MAX_MEAL_IDEAS, MIN_MEAL_IDEAS,
  type MealIdea, type RawMealIdea,
} from '../utils/mealIdeas';
import {
  dedupeSuggestedSubstitutes, MAX_SUGGESTED_SUBSTITUTES,
  type RawSuggestedSubstitute, type SuggestedSubstitute,
} from '../utils/substituteSuggestions';
import {
  clampCookAnswer, COOK_QUESTION_MAX_LENGTH, type CookQuestionContext,
} from '../utils/cookQuestions';
import {
  ESTIMATE_REQUEST_MAX_LENGTH, MAX_CONTEXT_FOODS, MAX_ESTIMATE_QUESTIONS, readNutritionEstimate,
  type EstimateContextFood, type NutritionEstimate, type RawNutritionEstimate,
} from '../utils/nutritionEstimate';
import {
  readRecipeNutritionEstimate, type RawRecipeNutritionEstimate, type RecipeNutritionEstimate,
} from '../utils/recipeNutritionEstimate';
import { isUnscaled } from '../utils/recipeScale';
import {
  readSuggestions, suggestibleEstimateMinutes,
  type BackfillSuggestion, type SuggestibleBackfillFieldId, type SuggestionExample, type SuggestionTask,
} from '../utils/backfillSuggest';
import { amountFromPrintedText, type LabelColumn, type LabelReading } from '../utils/labelOcr';
import { NUTRIENT_LABEL } from '../utils/foodNutrition';
import { clampKeepDays } from '../utils/leftovers';
import { cleanOvenTemp, type OvenTempUnit } from '../utils/ovenTemp';
import { useSettingsStore } from '../store/useSettingsStore';
import { isDemoModeActive } from '../utils/demoState';
import { logError } from '../utils/errorLog';
import { getLogicalToday, dayKeyOf } from '../utils/dateUtils';
import type { AiFeatureId, AiModelId } from '../utils/aiFeatures';
import { routeForFeature, type AiRoute } from '../utils/aiRouting';
import { DESCRIBE_MAX_LENGTH, readWorkoutDraft, type DescribeContext, type WorkoutDraft } from '../utils/workoutDraft';
import { canReadTextOnDevice } from '../utils/receiptOcr';
import { cleanModelItemType } from '../utils/scanItemType';
import {
  isOnDeviceReady, runOnDevice, describeOnDeviceError, isOnDeviceErrorMessage,
  type OnDeviceSchema,
} from './onDeviceModel';

const API_URL = 'https://api.anthropic.com/v1/messages';
const REQUEST_TIMEOUT_MS = 15_000;
/**
 * A photo has to be uploaded before the model can start, and then costs a vision
 * prefill on top of the same 2,000-token completion. 15s is comfortable for a
 * paste and routinely isn't for a photo on cellular — and a spurious "timed out"
 * on a shot the user just framed is the worst failure this feature has.
 */
const IMAGE_REQUEST_TIMEOUT_MS = 40_000;
/**
 * Extra headroom per photo beyond the first, when `extractRecipe` is sent more
 * than one (a cookbook recipe photographed across a page turn — see
 * `MAX_RECIPE_PHOTOS`). Smaller than the base budget above because only the
 * upload time compounds with each extra photo; the model startup and vision
 * prefill the base already covers happens once for the whole request.
 */
const ADDITIONAL_IMAGE_TIMEOUT_MS = 15_000;
/**
 * For a text request whose *reply* is long: a whole recipe written back out,
 * with its shopping list, method and prep tasks. The image budget above treats
 * the upload as the slow part, but for these the output dominates, and a
 * reply of a couple of thousand tokens routinely outlasts the ordinary 15s on
 * the larger models. Same figure as the image budget, which already allows for
 * a reply of this size. "Try again" re-sends the identical request, so a
 * window that is too short fails the same way every time.
 */
const LONG_REPLY_TIMEOUT_MS = 40_000;

export interface AnthropicResponse {
  stop_reason?: string;
  content?: Array<{ type: string; name?: string; input?: unknown }>;
}

/**
 * Reads the API key and this feature's enabled/model setting. Throws the same
 * way an absent key already did, so describeAIError has one place to map both
 * to user-facing copy.
 */
export function requireFeature(id: AiFeatureId): { apiKey: string; model: AiModelId } {
  const { anthropicApiKey: apiKey, aiFeatureConfig } = useSettingsStore.getState();
  // The switch is checked before the key, which matters now that a missing key
  // is no longer the end of the road for every feature (see aiRouting.ts).
  // With both off, "add your API key" is the wrong advice: adding one wouldn't
  // turn the feature back on.
  const { enabled, model } = aiFeatureConfig[id];
  if (!enabled) throw new Error('AI feature disabled');
  if (!apiKey) throw new Error('No API key configured. Add your Anthropic API key in Settings.');
  return { apiKey, model };
}

/** A `tool_choice` that makes the model call a tool, which some models refuse. */
function forcesTool(body: Record<string, unknown>): boolean {
  const type = (body.tool_choice as { type?: string } | undefined)?.type;
  return type === 'tool' || type === 'any';
}

/**
 * Models that answered 400 to a forced `tool_choice` this session, so only the
 * first request to one pays for the refusal. Not persisted: a model that learns
 * to accept it again is picked up on the next launch.
 */
const refusesForcedToolChoice = new Set<string>();

/** Forgets what `refusesForcedToolChoice` learned. For tests, which share the module. */
export function forgetToolChoiceRefusals(): void {
  refusesForcedToolChoice.clear();
}

/**
 * The same request with the model left to choose, and the prompt asking for the
 * tool in the forced one's place. Every forced call here offers a single tool,
 * so naming it is what the forcing was for.
 */
function withoutForcedTool(body: Record<string, unknown>): Record<string, unknown> {
  const name = (body.tool_choice as { name?: string } | undefined)?.name;
  const hint = name ? `Respond by calling the ${name} tool.` : 'Respond by calling a tool.';
  const system = typeof body.system === 'string' ? `${body.system}\n${hint}`
    : Array.isArray(body.system) ? [...body.system, { type: 'text', text: hint }]
    : hint;
  return { ...body, tool_choice: { type: 'auto' }, system };
}

/** Anthropic's own sentence from an error body, trimmed to fit a line of copy. */
function refusalReason(detail: string): string {
  try {
    const message = (JSON.parse(detail) as { error?: { message?: unknown } }).error?.message;
    return typeof message === 'string' ? message.trim().replace(/\.$/, '').slice(0, 160) : '';
  } catch {
    return '';
  }
}

/** A 401 and a 429 say everything the status does; a 5xx is Anthropic's, not the request's. */
function isRefusal(status: number): boolean {
  return status !== 401 && status !== 429 && status < 500;
}

/**
 * POSTs to the Messages API with a timeout and flags a max_tokens truncation as
 * an error. `betas` are sent as the `anthropic-beta` header (Ask Claude's MCP
 * connector, `askClaudeChat.ts`).
 */
export async function callAnthropic(
  body: Record<string, unknown>,
  apiKey: string,
  model: AiModelId,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  betas: readonly string[] = [],
): Promise<AnthropicResponse> {
  // The one request every AI feature makes, so the one place demo mode is
  // refused. Entering a demo doesn't reload settings, so the owner's real key
  // is still in memory: the seed's own groceries used to send an aisle
  // request billed to it, and so did anything the person holding the phone
  // tried. Throwing here is the same failure every caller already handles.
  if (isDemoModeActive()) throw new Error('AI features are off in demo mode.');

  const post = async (payload: Record<string, unknown>): Promise<Response> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}),
        },
        // No `temperature` override — Opus 5/Sonnet 5 reject a non-default
        // value, and the tool-forced extraction below doesn't need one.
        body: JSON.stringify({ model, ...payload }),
        // Cast for the reason httpSyncTransport.ts gives: mcp/ typechecks this file
        // against Node's AbortSignal, which disagrees with React Native's.
        signal: controller.signal as unknown as RequestInit['signal'],
      });
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw new Error('Request timed out');
      throw e;
    } finally {
      clearTimeout(timeout);
    }
  };

  const skipForcing = forcesTool(body) && refusesForcedToolChoice.has(model);
  let sent = skipForcing ? withoutForcedTool(body) : body;
  let response = await post(sent);
  // Its reason is only in the body, which `describeAIError` can't show and the
  // thrown message must keep stable, so it rides on the error and in the log.
  let detail = !response.ok && isRefusal(response.status)
    ? await response.text().catch(() => '') : '';

  // Some models answer a forced tool with a 400 naming `tool_choice` (Sonnet 5.5
  // did, which turned every Sonnet-backed feature into "rejected the request").
  // The forcing only guarantees the shape, so ask again without it.
  if (!response.ok && response.status === 400 && forcesTool(sent) && /tool_choice/i.test(detail)) {
    refusesForcedToolChoice.add(model);
    sent = withoutForcedTool(body);
    response = await post(sent);
    detail = !response.ok && isRefusal(response.status)
      ? await response.text().catch(() => '') : '';
  }

  if (!response.ok) {
    if (isRefusal(response.status)) {
      logError('ai', new Error(`API error ${response.status} (${model}): ${detail.slice(0, 500)}`));
    }
    throw Object.assign(new Error(`API error ${response.status}`), { reason: refusalReason(detail) });
  }

  const data = await response.json() as AnthropicResponse;
  if (data.stop_reason === 'max_tokens') throw new Error('Response was truncated');
  return data;
}

/** Maps an Anthropic request failure to copy safe to show a user. */
export function describeAIError(error: unknown, source: string = 'ai'): string {
  const message = error instanceof Error ? error.message : '';
  // The on-device path shares this function, because a caller can't know which
  // engine answered it and shouldn't have to. Its failures are checked first:
  // they aren't network failures, and the fallthrough at the bottom of this
  // function would tell someone with no connection involved to check theirs.
  if (isOnDeviceErrorMessage(message)) return describeOnDeviceError(error);
  if (message === 'No API key' || message.startsWith('No API key configured')) {
    return 'Add your Anthropic API key in Settings.';
  }
  if (message === 'AI feature disabled') return 'This AI feature is turned off in Settings.';
  if (message === 'Request timed out') return 'The request timed out. Try again.';
  if (message === 'API error 401' || message === 'API error 403') return 'Check your API key in Settings.';
  if (message === 'API error 429') return 'Rate limited by Anthropic. Try again in a moment.';
  if (message.startsWith('API error 5')) return 'Anthropic is having issues. Try again shortly.';
  // Any other 4xx is not the key (a bad key is a 401): the request itself was refused.
  if (message.startsWith('API error')) {
    const reason = (error as { reason?: string }).reason;
    return `Anthropic rejected the request${reason ? ` (${reason})` : ''}. Try another model for this feature in Settings.`;
  }
  if (message === 'Response was truncated') return 'The reply was too long to finish. Try again with less in the request, such as a smaller meal or fewer items.';
  if (message === 'No estimate returned') {
    return 'That description could not be read into figures. Try naming the dish and the place.';
  }
  if (message === 'No exercises described') {
    return 'No exercises could be read from that. Name the lifts, for example bench press 3x8, rows 3x10.';
  }
  if (message === 'No food in the photo') {
    return 'No meal could be made out in that photo. Try again closer up, or type what it was.';
  }
  // Neither of these is the network, and the fallthrough below sends
  // somebody to check a connection that was fine. Demo mode refuses every
  // request on purpose (see `callAnthropic`); the other two are a reply that
  // came back with nothing usable in it, or with JSON that didn't parse.
  if (message === 'AI features are off in demo mode.') return 'AI features are off in demo mode.';
  if (message === 'No suggestions returned' || message === 'No answer returned' || error instanceof SyntaxError) {
    return 'Nothing usable came back. Try again.';
  }
  // Only a failed fetch is the connection. React Native's fetch rejects with
  // `TypeError("Network request failed")`; Node's says "fetch failed".
  if (/network request failed|fetch failed|failed to fetch|network connection was lost/i.test(message)) {
    return 'Network request failed. Check your connection.';
  }
  // Anything else is a bug or a shape nobody anticipated. Calling it a network
  // problem sent people to check a connection that was fine, and hid the cause,
  // so say what happened and leave the real error in the log. The console for
  // someone holding the phone, `error_log` for the MCP server, which can't see it.
  console.warn('Unrecognized AI error', error);
  logError(source, error);
  return 'Something went wrong. Try again.';
}

export interface TemplateItemSuggestion {
  title: string;
  notes: string;
}

const MIN_TEMPLATE_SUGGESTIONS = 4;
const MAX_TEMPLATE_SUGGESTIONS = 8;

/**
 * Ask the AI to draft a checklist of tasks for a template, given its name and
 * the tasks it already contains. Returns concrete, de-duplicated task titles
 * (with an optional one-line note and effort bucket) that the user can accept
 * or reject before they're added to the template.
 */
export async function suggestTemplateItems(
  templateName: string,
  existingTitles: string[],
): Promise<TemplateItemSuggestion[]> {
  const { apiKey, model } = requireFeature('templateSuggestions');

  const existingPart = existingTitles.length > 0
    ? `The template already contains these tasks — do NOT repeat or rephrase them:\n${existingTitles.map(t => `- ${t}`).join('\n')}`
    : 'The template is currently empty.';

  const data = await callAnthropic({
    max_tokens: 800,
    tools: [{
      name: 'suggest_tasks',
      description: 'Return a list of suggested tasks for a reusable task template',
      input_schema: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            description: `Between ${MIN_TEMPLATE_SUGGESTIONS} and ${MAX_TEMPLATE_SUGGESTIONS} suggested tasks that fit the template's purpose.`,
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `A short, concrete, actionable task title (under ${TITLE_MAX_LENGTH} characters).`,
                },
                notes: {
                  type: 'string',
                  description: 'An optional one-line clarifying detail, or an empty string if none is needed.',
                },
              },
              required: ['title', 'notes'],
            },
          },
        },
        required: ['tasks'],
      },
    }],
    tool_choice: { type: 'tool', name: 'suggest_tasks' },
    messages: [{
      role: 'user',
      content: [
        `Suggest a checklist of tasks for a reusable task template named "${templateName}".`,
        `Each task should be a concrete, actionable step someone would genuinely want in this checklist. Keep titles short and skip vague filler. Aim for ${MIN_TEMPLATE_SUGGESTIONS}–${MAX_TEMPLATE_SUGGESTIONS} tasks.`,
        existingPart,
      ].join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { tasks?: Array<{ title?: string; notes?: string }> } | undefined;
  if (!input?.tasks) throw new Error('No suggestions returned');

  // Drop blanks and anything that collides (case-insensitively) with an existing
  // item or an earlier suggestion, so the user only sees genuinely new tasks.
  const existingLower = new Set(existingTitles.map(t => t.trim().toLowerCase()));
  const seen = new Set<string>();
  const result: TemplateItemSuggestion[] = [];
  for (const t of input.tasks) {
    const title = (t.title ?? '').trim().slice(0, TITLE_MAX_LENGTH);
    if (!title) continue;
    const key = title.toLowerCase();
    if (existingLower.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push({
      title,
      notes: (t.notes ?? '').trim(),
    });
  }
  return result.slice(0, MAX_TEMPLATE_SUGGESTIONS);
}

export interface ProjectTaskSuggestion {
  title: string;
  notes: string;
}

const MIN_PROJECT_TASK_SUGGESTIONS = 4;
const MAX_PROJECT_TASK_SUGGESTIONS = 8;
/** Existing task titles sent for de-duplication context — a big project's whole history is more than the prompt needs. */
const MAX_PROJECT_EXISTING_TITLES = 30;

/**
 * Ask the AI to draft the tasks a project needs, given its title and notes
 * (the project's description) and what's already in it. Same shape as
 * suggestTemplateItems — concrete, de-duplicated task titles (with an
 * optional one-line note) that the user can accept or reject before they're
 * added to the project.
 */
export async function suggestProjectTasks(
  projectTitle: string,
  projectNotes: string,
  existingTitles: string[],
): Promise<ProjectTaskSuggestion[]> {
  const { apiKey, model } = requireFeature('projectTaskSuggestions');

  const notes = projectNotes.trim();
  const existing = existingTitles.slice(0, MAX_PROJECT_EXISTING_TITLES);
  const existingPart = existing.length > 0
    ? `The project already has these tasks — do NOT repeat or rephrase them:\n${existing.map(t => `- ${t}`).join('\n')}`
    : 'The project has no tasks yet.';

  const data = await callAnthropic({
    max_tokens: 800,
    tools: [{
      name: 'suggest_tasks',
      description: 'Return a list of suggested tasks for a project',
      input_schema: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            description: `Between ${MIN_PROJECT_TASK_SUGGESTIONS} and ${MAX_PROJECT_TASK_SUGGESTIONS} concrete tasks that would move this project forward.`,
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `A short, concrete, actionable task title (under ${TITLE_MAX_LENGTH} characters).`,
                },
                notes: {
                  type: 'string',
                  description: 'An optional one-line clarifying detail, or an empty string if none is needed.',
                },
              },
              required: ['title', 'notes'],
            },
          },
        },
        required: ['tasks'],
      },
    }],
    tool_choice: { type: 'tool', name: 'suggest_tasks' },
    messages: [{
      role: 'user',
      content: [
        `Suggest the concrete tasks needed to complete a project titled "${projectTitle}".`,
        notes ? `Description of the project:\n${notes}` : '',
        `Each task should be a specific, actionable step someone would genuinely do to move this project forward — not a vague phase or milestone. Keep titles short and skip filler. Aim for ${MIN_PROJECT_TASK_SUGGESTIONS}–${MAX_PROJECT_TASK_SUGGESTIONS} tasks.`,
        existingPart,
      ].filter(Boolean).join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { tasks?: Array<{ title?: string; notes?: string }> } | undefined;
  if (!input?.tasks) throw new Error('No suggestions returned');

  // Same de-duplication as suggestTemplateItems: drop blanks, and anything
  // colliding case-insensitively with an existing task or an earlier
  // suggestion.
  const existingLower = new Set(existing.map(t => t.trim().toLowerCase()));
  const seen = new Set<string>();
  const result: ProjectTaskSuggestion[] = [];
  for (const t of input.tasks) {
    const title = (t.title ?? '').trim().slice(0, TITLE_MAX_LENGTH);
    if (!title) continue;
    const key = title.toLowerCase();
    if (existingLower.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push({
      title,
      notes: (t.notes ?? '').trim(),
    });
  }
  return result.slice(0, MAX_PROJECT_TASK_SUGGESTIONS);
}

export interface SubtaskSuggestion {
  title: string;
}

const MIN_SUBTASK_SUGGESTIONS = 3;
const MAX_SUBTASK_SUGGESTIONS = 6;
/** Characters of the task's own notes we'll send along for context. */
const MAX_BREAKDOWN_NOTES_CHARS = 1_000;
/** Characters of the sheet's "what this task means" field we'll send along. */
const MAX_BREAKDOWN_CONTEXT_CHARS = 500;

/**
 * Break a task that keeps getting put off into the steps it's actually made of.
 *
 * Reached from the postpone prompt (see PostponeCheckBanner), so the framing in
 * the prompt is deliberate: the user isn't planning, they're stuck, and the
 * most useful answer is a first step small enough to start right now. Hence
 * "the first step should be something you could do in a couple of minutes" —
 * a breakdown whose first item is still daunting hasn't helped.
 *
 * Returns titles only. The template equivalent asks for notes as well, but a
 * subtask row doesn't render them, so asking would spend tokens on something
 * nothing displays.
 *
 * `context` is what the person typed into the sheet to say what the task
 * actually means ("the reusable grocery bags in the car"). A short title is
 * often ambiguous, and without this the model can only guess at the generic
 * reading, so it is framed as outranking the title rather than as one more note.
 */
export async function suggestSubtasks(
  taskTitle: string,
  taskNotes: string,
  existingTitles: string[],
  context = '',
): Promise<SubtaskSuggestion[]> {
  const { apiKey, model } = requireFeature('taskBreakdown');

  const notes = taskNotes.trim().slice(0, MAX_BREAKDOWN_NOTES_CHARS);
  const meaning = context.trim().slice(0, MAX_BREAKDOWN_CONTEXT_CHARS);
  const existingPart = existingTitles.length > 0
    ? `It already has these steps — do NOT repeat or rephrase them:\n${existingTitles.map(t => `- ${t}`).join('\n')}`
    : 'It has no steps yet.';

  const data = await callAnthropic({
    max_tokens: 600,
    tools: [{
      name: 'suggest_subtasks',
      description: 'Return the concrete steps a task breaks down into',
      input_schema: {
        type: 'object',
        properties: {
          steps: {
            type: 'array',
            description: `Between ${MIN_SUBTASK_SUGGESTIONS} and ${MAX_SUBTASK_SUGGESTIONS} steps, in the order they'd be done.`,
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `A short, concrete step (under ${TITLE_MAX_LENGTH} characters).`,
                },
              },
              required: ['title'],
            },
          },
        },
        required: ['steps'],
      },
    }],
    tool_choice: { type: 'tool', name: 'suggest_subtasks' },
    messages: [{
      role: 'user',
      content: [
        `Break this task into the concrete steps it's actually made of: "${taskTitle}".`,
        notes ? `Notes on the task:\n${notes}` : null,
        meaning ? `What the person means by this task, in their own words. Follow this over your own reading of the title, and make the steps specific to it:\n${meaning}` : null,
        `The person asking has put this task off several times, which usually means it's vaguer or larger than it looks. The first step should be something they could finish in a couple of minutes — a phone number to find, a single email to send, one document to open. Keep every title short and concrete, skip vague filler like "plan" or "research", and aim for ${MIN_SUBTASK_SUGGESTIONS}–${MAX_SUBTASK_SUGGESTIONS} steps.`,
        existingPart,
      ].filter(Boolean).join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { steps?: Array<{ title?: string }> } | undefined;
  if (!input?.steps) throw new Error('No suggestions returned');

  // Same de-duplication as suggestTemplateItems: drop blanks, and anything
  // colliding case-insensitively with an existing subtask or an earlier
  // suggestion.
  const existingLower = new Set(existingTitles.map(t => t.trim().toLowerCase()));
  const seen = new Set<string>();
  const result: SubtaskSuggestion[] = [];
  for (const step of input.steps) {
    const title = (step.title ?? '').trim().slice(0, TITLE_MAX_LENGTH);
    if (!title) continue;
    const key = title.toLowerCase();
    if (existingLower.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push({ title });
  }
  return result.slice(0, MAX_SUBTASK_SUGGESTIONS);
}

/**
 * Values for the field the Backfill screen is currently asking about, for a
 * batch of the tasks in its queue.
 *
 * One request for the whole visible queue rather than one per card, the same
 * call `suggestGroceryAisles` makes and for the same reason: the screen is a
 * fast loop through a long list, and a second of waiting on every card would
 * cost more than the answer saves. What comes back is a suggestion *per task*,
 * which the screen shows as an already-picked chip. Nothing is written here.
 *
 * Two fields, and the reasoning for which is in `backfillSuggest.ts` rather
 * than repeated here. Both answer inside a closed set — the user's own
 * categories, or the effort buckets the card already shows — so the schema
 * constrains the answer and `readSuggestions` refuses anything outside it
 * anyway.
 *
 * The prompt's real content is `examples`: a dozen of the user's own
 * already-answered tasks. Without them this is a model guessing at a generic
 * taxonomy, and "Pay rent" lands in whichever of Home/Money/Admin it happens to
 * like; with them it is matching a pattern the person has already established.
 */
export async function suggestBackfillValues(
  field: SuggestibleBackfillFieldId,
  tasks: SuggestionTask[],
  examples: SuggestionExample[],
  categoryNames: string[] = [],
): Promise<Map<string, BackfillSuggestion>> {
  if (tasks.length === 0) return new Map();
  if (field === 'category' && categoryNames.length === 0) return new Map();
  const { apiKey, model } = requireFeature('backfillSuggestions');

  const isCategory = field === 'category';
  const minutes = suggestibleEstimateMinutes();
  // Numbered from 1 and matched back by position — see readSuggestions on why
  // the index rather than the title is what identifies a task here.
  const taskList = tasks
    .map((t, i) => `${i + 1}. ${t.title}${t.notes ? ` — ${t.notes}` : ''}`)
    .join('\n');
  const examplePart = examples.length > 0
    ? `${isCategory ? 'How I file tasks already' : 'How I have sized tasks already'}:\n${
        examples.map(e => `- "${e.title}" → ${e.value}`).join('\n')}`
    : null;

  const valueProperty = isCategory
    ? {
        category: {
          type: 'string',
          description: `The category it belongs in. Must be exactly one of: ${categoryNames.join(', ')}.`,
        },
      }
    : {
        minutes: {
          type: 'number',
          enum: minutes,
          description: `How long it takes, as one of these durations in minutes: ${minutes.join(', ')}. Pick the closest.`,
        },
      };

  const data = await callAnthropic({
    max_tokens: 1500,
    tools: [{
      name: 'suggest_values',
      description: isCategory
        ? 'Assign each task to the category it belongs in'
        : 'Say roughly how long each task takes',
      input_schema: {
        type: 'object',
        properties: {
          suggestions: {
            type: 'array',
            description: 'One entry per task you can answer for. Leave a task out entirely rather than guessing at one you cannot place.',
            items: {
              type: 'object',
              properties: {
                index: {
                  type: 'integer',
                  description: 'The number the task was given in the list, copied exactly.',
                },
                ...valueProperty,
              },
              required: ['index', isCategory ? 'category' : 'minutes'],
            },
          },
        },
        required: ['suggestions'],
      },
    }],
    tool_choice: { type: 'tool', name: 'suggest_values' },
    messages: [{
      role: 'user',
      content: [
        isCategory
          ? 'File each of these tasks of mine into one of my own categories.'
          : 'Say roughly how long each of these tasks of mine takes, start to finish.',
        isCategory ? `My categories: ${categoryNames.join(', ')}.` : null,
        examplePart,
        isCategory
          ? 'Match how I have been filing things rather than a tidier scheme of your own. If none of my categories is a reasonable fit for a task, leave that task out of your answer instead of forcing it somewhere.'
          : 'Judge the work itself, not how urgent it sounds. If a task is too vague to size honestly, leave it out of your answer instead of guessing.',
        `Tasks:\n${taskList}`,
      ].filter(Boolean).join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { suggestions?: unknown } | undefined;
  if (!input?.suggestions) throw new Error('No suggestions returned');

  return readSuggestions(input.suggestions, field, tasks, categoryNames);
}

// ─── Groceries ──────────────────────────────────────────────────────────────

/** Names per aisle-sort call. A weekly list is well under this; the cap bounds a pathological one. */
const MAX_AISLE_NAMES = 60;
/**
 * Names per *on-device* generation. The whole batch goes to Claude in one
 * request, but the on-device window is roughly 4k tokens for prompt and
 * completion together, and the section list is repeated in the schema on every
 * call — so the full 60 has to be walked in pieces. Small enough to leave room
 * for a long walk order, large enough that a typical Other pile is one pass.
 */
const ON_DEVICE_AISLE_CHUNK = 15;
/**
 * Characters of recipe text we'll send. Roughly a long recipe including method.
 * Exported because `recipePage.ts` has to trim a fetched page to fit it, and a
 * second copy of the number there is one that goes stale.
 */
export const MAX_RECIPE_CHARS = 4_000;
const MAX_RECIPE_ITEMS = 40;
/**
 * Cross-references to other recipes we'll carry back from one page. A cookbook
 * recipe points at one or two of its neighbours; a page claiming six of them is
 * a model reading the index, not the recipe.
 */
const MAX_RECIPE_REFERENCES = 4;
/** The locator, verbatim — "page 45", "p. 212", "opposite". Not a sentence. */
const RECIPE_REFERENCE_MAX_LENGTH = 40;
const MAX_RECIPE_STEPS = 30;
const MAX_RECIPE_PREP_TASKS = 8;
/** Matches PrepTaskSheet's own OFFSET_MIN — a week out is a Task with its own due date, not a recipe prep task. */
const MAX_PREP_DAYS_AHEAD = 7;

/**
 * Case-insensitively resolves a model-supplied aisle to the canonical spelling
 * the app actually renders, or null if it invented one.
 *
 * Same discipline as the category handling above: never trust a returned
 * string as an identifier. An aisle that isn't in the walk order would render
 * its items in an unordered heap at the bottom of the list.
 */
function canonicalAisle(proposed: unknown, availableAisles: string[]): string | null {
  if (typeof proposed !== 'string') return null;
  const trimmed = proposed.trim();
  if (!trimmed) return null;
  return availableAisles.find(a => a.toLowerCase() === trimmed.toLowerCase()) ?? null;
}

/**
 * Files items the offline lexicon didn't recognise into an aisle.
 *
 * Strictly a gap-filler: `aisleForName` handles the common shop with no
 * network and no API key, and everything it misses already has a home in
 * "Other". This just makes that home better. Returns a name → aisle map
 * keyed by the exact strings passed in, so the caller can match them back
 * without re-normalising.
 */
export async function suggestGroceryAisles(
  names: string[],
  availableAisles: string[],
): Promise<Record<string, string>> {
  const wanted = names.map(n => n.trim()).filter(Boolean).slice(0, MAX_AISLE_NAMES);
  if (wanted.length === 0) return {};

  // Routed before the key is demanded, or the on-device path could never be
  // reached: `requireFeature` throws on a missing key, which is exactly the
  // state this feature now has an answer for.
  const route = groceryAisleRoute();
  if (route === 'onDevice') return suggestGroceryAislesOnDevice(wanted, availableAisles);
  const { apiKey, model } = requireFeature('groceryAisles');

  const data = await callAnthropic({
    max_tokens: 1000,
    tools: [{
      name: 'assign_aisles',
      description: 'Assign each grocery item to the supermarket section it belongs in',
      input_schema: {
        type: 'object',
        properties: {
          assignments: {
            type: 'array',
            description: 'One entry per item given, in the same order.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'The item name, copied exactly as given.' },
                aisle: {
                  type: 'string',
                  description: `The section it belongs in. Must be exactly one of: ${availableAisles.join(', ')}.`,
                },
              },
              required: ['name', 'aisle'],
            },
          },
        },
        required: ['assignments'],
      },
    }],
    tool_choice: { type: 'tool', name: 'assign_aisles' },
    messages: [{
      role: 'user',
      content: [
        'Assign each of these grocery items to the supermarket section where a shopper would find it.',
        `Sections available: ${availableAisles.join(', ')}.`,
        'Use "Other" only when an item genuinely fits none of the rest.',
        `Items:\n${wanted.map(n => `- ${n}`).join('\n')}`,
      ].join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { assignments?: Array<{ name?: unknown; aisle?: unknown }> } | undefined;
  if (!input?.assignments) throw new Error('No suggestions returned');

  return matchBackAisles(input.assignments, wanted, availableAisles);
}

/**
 * Which engine answers an aisle sort, read at call time.
 *
 * Availability is asked of the device on every call rather than cached:
 * `notReady` resolves itself while the app is open, and a cached "no" taken at
 * launch would outlive the reason for it.
 */
function groceryAisleRoute(): AiRoute {
  return languageModelRoute('groceryAisles');
}

/** `groceryAisleRoute` for any feature the on-device language model can carry. */
function languageModelRoute(id: AiFeatureId): AiRoute {
  const { anthropicApiKey, aiFeatureConfig, onDeviceAiEnabled } = useSettingsStore.getState();
  const hasApiKey = !!anthropicApiKey;
  const preferOnDevice = aiFeatureConfig[id].preferOnDevice;
  return routeForFeature(id, {
    enabled: aiFeatureConfig[id].enabled,
    hasApiKey,
    onDeviceEnabled: onDeviceAiEnabled,
    // Skipped when a key already wins outright (routeForFeature's rule 2) —
    // not an optimisation for its own sake, but what keeps a plain "has a
    // key, isn't preferring on-device" call from ever resolving the native
    // `todo-foundation-models` bridge at all.
    onDeviceAvailable: hasApiKey && !preferOnDevice ? false : isOnDeviceReady(),
    // Never consulted for this feature, which routes to the language model.
    // Passed because the input describes the install rather than the feature,
    // and a required field is what stops a Vision feature's call site
    // forgetting it.
    visionAvailable: canReadTextOnDevice(),
    preferOnDevice,
  });
}

/**
 * The same job on Apple's on-device model, for an install with no key.
 *
 * Two things differ from the Claude path and both are the model's shape rather
 * than a preference. The aisle is declared as an `enum` over the real sections
 * instead of a described string, because guided generation can constrain the
 * choice outright and a smaller model given a free string will invent
 * "Refrigerated"; and the batch is chunked, because the window is roughly 4k
 * tokens for prompt and completion together and 60 names plus 15 section names
 * plus the reply is not comfortably inside it.
 *
 * `canonicalAisle` still runs over the answer even though the enum should make
 * it impossible to fail — same discipline the rest of this file keeps, and the
 * enum is a constraint on the decoder rather than a guarantee from the model.
 */
async function suggestGroceryAislesOnDevice(
  wanted: string[],
  availableAisles: string[],
): Promise<Record<string, string>> {
  const schema: OnDeviceSchema = {
    name: 'AisleAssignment',
    description: 'One grocery item and the supermarket section it belongs in',
    fields: [
      { name: 'name', type: 'string', description: 'The item name, copied exactly as given.' },
      { name: 'aisle', type: 'enum', choices: availableAisles, description: 'The section it belongs in.' },
    ],
  };

  const out: Record<string, string> = {};
  for (let i = 0; i < wanted.length; i += ON_DEVICE_AISLE_CHUNK) {
    const chunk = wanted.slice(i, i + ON_DEVICE_AISLE_CHUNK);
    const rows = await runOnDevice(
      [
        'Assign each of these grocery items to the supermarket section where a shopper would find it.',
        'Use "Other" only when an item genuinely fits none of the rest.',
        `Items:\n${chunk.map(n => `- ${n}`).join('\n')}`,
      ].join('\n\n'),
      schema,
    );
    Object.assign(out, matchBackAisles(rows, chunk, availableAisles));
  }
  return out;
}

/**
 * Turns whatever a model said into a name → aisle map over the names actually
 * sent. Shared by both paths deliberately: this is the layer that refuses to
 * trust a returned string as an identifier, and two copies of it would be two
 * places for that refusal to drift.
 */
function matchBackAisles(
  assignments: Array<{ name?: unknown; aisle?: unknown }>,
  wanted: string[],
  availableAisles: string[],
): Record<string, string> {
  // Match back against what we actually sent, so a hallucinated item can't
  // enter the result and a renamed one can't silently miss.
  const byLower = new Map(wanted.map(n => [n.toLowerCase(), n]));
  const out: Record<string, string> = {};
  for (const a of assignments) {
    if (typeof a?.name !== 'string') continue;
    const original = byLower.get(a.name.trim().toLowerCase());
    if (!original) continue;
    const aisle = canonicalAisle(a.aisle, availableAisles);
    if (!aisle) continue;
    out[original] = aisle;
  }
  return out;
}

/** The catalog names sent along as vocabulary, so the answer can be a row the person already has. */
const MAX_ITEM_TYPE_CATALOG_NAMES = 60;

/**
 * Names the kind of item a scanned product is ("Ice cream" for "Black Tie
 * Tiramisu" by Jeni's), for the scan sheet to offer as a chip.
 *
 * Returns null for every way this can come up empty: switched off, no engine,
 * a refusal, a reply that isn't a short noun phrase. The caller offers a chip
 * or doesn't, so there is nothing for it to do with an error, and a scan that is
 * waiting on the next barcode is no place for an alert. `cleanModelItemType` is
 * the layer that doesn't believe the reply.
 */
export async function suggestItemType(
  product: { name: string; brand: string | null; category: string | null },
  catalogNames: readonly string[],
): Promise<string | null> {
  const name = product.name.trim();
  if (!name) return null;
  try {
    const route = languageModelRoute('scanItemType');
    if (route === 'unavailable') return null;
    const facts = [
      `Product: ${name}`,
      product.brand ? `Brand: ${product.brand}` : null,
      product.category ? `Database category: ${product.category}` : null,
    ].filter(Boolean).join('\n');
    const instruction =
      'Name what kind of grocery item this is, the way a shopper would write it on a list: ' +
      'one common noun, singular, one to three words, lowercase, with no brand, flavor, size or adjectives ' +
      '(for example "ice cream", "oat milk", "tortilla chips").';
    let raw: unknown;
    if (route === 'onDevice') {
      const rows = await runOnDevice(`${instruction}\n\n${facts}`, {
        name: 'ItemType',
        description: 'The kind of grocery item a product is',
        fields: [{ name: 'type', type: 'string', description: 'One common noun, singular, no brand or flavor.' }],
      });
      raw = rows[0]?.type;
    } else {
      const { apiKey, model } = requireFeature('scanItemType');
      const known = catalogNames.slice(0, MAX_ITEM_TYPE_CATALOG_NAMES);
      const data = await callAnthropic({
        max_tokens: 100,
        tools: [{
          name: 'name_item_type',
          description: 'Name the kind of grocery item a scanned product is',
          input_schema: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                description: 'One common noun, singular, one to three words, no brand, flavor or size.',
              },
            },
            required: ['type'],
          },
        }],
        tool_choice: { type: 'tool', name: 'name_item_type' },
        messages: [{
          role: 'user',
          content: [
            instruction,
            known.length > 0
              ? `If one of these items the shopper already has is the right kind, answer with it exactly: ${known.join(', ')}.`
              : null,
            facts,
          ].filter(Boolean).join('\n\n'),
        }],
      }, apiKey, model);
      raw = (data.content?.find(c => c.type === 'tool_use')?.input as { type?: unknown } | undefined)?.type;
    }
    return cleanModelItemType(raw, product.brand);
  } catch (e) {
    logError('suggestItemType', e);
    return null;
  }
}

export interface RecipeGroceryItem {
  name: string;
  /** Free text ("2 lb", "1 bunch"), or empty when the recipe didn't say. */
  quantity: string;
  aisle: string;
  /**
   * Which component of the recipe this belongs to ("For the cake", "For the
   * frosting"), or null when the source wasn't written in sections. Read
   * straight into RecipeIngredient.section by normalizeIngredient — same
   * field name, so nothing here has to translate it.
   */
  section: string | null;
  /**
   * What to do to it before it's used — "pressed and cubed", "steamed 10
   * min" — read straight into RecipeIngredient.prep by normalizeIngredient.
   * null when the source didn't attach one. This is where the prep clause
   * `sharedRecipeInstructions` tells the model to strip out of `name`/
   * `quantity` is supposed to land, rather than being discarded.
   */
  prep: string | null;
  /**
   * True when the recipe itself marks this line as optional — "(optional)",
   * "if desired", a garnish called out as not required. Read straight into
   * RecipeIngredient.optional by normalizeIngredient, which is why this is a
   * plain boolean rather than the free text the model actually read it off
   * of: `RecipeIngredient.optional` has no field to hold that text, and
   * `sharedRecipeInstructions` asks for the boolean directly rather than
   * having a second layer here infer one from a string. Absent (not just
   * false) for the overwhelming majority of lines — most ingredients aren't
   * optional, and normalizeIngredient already only stores the field when
   * it's true.
   */
  optional?: boolean;
  /**
   * The label shared by the rows that are alternatives of each other ("Red
   * shatta or rose harissa"). Read straight into RecipeIngredient.choiceGroup
   * by normalizeIngredient. The model sets it only on a recipe import
   * (`includeChoices`), one row per option; `splitImportedAlternatives` writes
   * it where the import review splits an "x or y" line the model left whole.
   */
  choiceGroup?: string | null;
  /**
   * True for a staple already on hand rather than something to shop for —
   * water used at a stated amount, most often. Read straight into
   * RecipeIngredient.excludeFromShoppingList by normalizeIngredient. Same
   * "written only when true" rule as `optional` above.
   */
  excludeFromShoppingList?: boolean;
}

/**
 * A choice label held by one row is no choice, which is what happens when the
 * model labels only one option or the dedupe above drops the other. The label is
 * removed rather than the row, so the ingredient still imports.
 */
function dropLoneChoiceGroups(rows: RecipeGroceryItem[]): RecipeGroceryItem[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.choiceGroup) continue;
    const key = row.choiceGroup.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows.map(row => {
    if (!row.choiceGroup || (counts.get(row.choiceGroup.toLowerCase()) ?? 0) > 1) return row;
    const { choiceGroup: _lone, ...rest } = row;
    return rest;
  });
}

/**
 * Same validation `suggestRecipeGroceries` always applied, now shared with
 * extractRecipe and draftMealRecipe. Every caller's `quantity` lands on
 * `RecipeIngredient.quantity`, never on `GroceryItem.quantity` directly — so
 * this clamps to `RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH`, not
 * `GROCERY_QUANTITY_MAX_LENGTH`, which is too tight for the parenthetical
 * source count the schema's own prompt asks the model to append (see
 * `groceryItemsSchema`'s "quantity" description) and used to cut one off
 * mid-unit ("1 packet (1/4 ounce, 7 g)" truncated to "1 packet (1/4 ounce, 7 g").
 */
function parseExtractedItems(
  raw: unknown,
  availableAisles: string[],
): RecipeGroceryItem[] {
  const items = raw as Array<
    {
      name?: unknown; quantity?: unknown; aisle?: unknown; component?: unknown; prep?: unknown;
      optional?: unknown; excludeFromShoppingList?: unknown; choiceGroup?: unknown;
    }
  > | undefined;
  // Not an array, rather than absent: a reply carrying an object or a string
  // here otherwise threw a TypeError in the loop below, which surfaced as
  // "Network request failed".
  if (!Array.isArray(items)) return [];

  const seen = new Set<string>();
  const result: RecipeGroceryItem[] = [];
  for (const item of items) {
    if (typeof item?.name !== 'string') continue;
    const name = item.name.trim().slice(0, GROCERY_NAME_MAX_LENGTH);
    if (!name) continue;
    const section = typeof item.component === 'string' ? item.component.trim() : '';
    // Dedupe on the same key the catalog uses, so two spellings of the same
    // thing don't both get offered. The recipe's own heading is part of the
    // key: "2 cups broth" under one heading and "1/2 cup broth" under another
    // are two lines of the recipe, and keeping only the first lost the second.
    const nameKey = groceryNameKey(name);
    if (!nameKey) continue;
    const key = `${section.toLowerCase()}|${nameKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const amount = splitQuantityNote(typeof item.quantity === 'string' ? item.quantity : '');
    const modelPrep = typeof item.prep === 'string' ? item.prep.trim() : '';
    // A note the model left in the amount ("1 cup (235 ml), well-shaken") is
    // prep that landed in the wrong field; it goes after the model's own prep.
    const prep = [modelPrep, amount.note].filter(Boolean).join(', ');
    result.push({
      name,
      quantity: amount.quantity.slice(0, RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH),
      aisle: canonicalAisle(item.aisle, availableAisles) ?? OTHER_AISLE,
      // The model's field is named "component" (see sharedRecipeInstructions)
      // to keep it unambiguous from the grocery-aisle "section" the same
      // prompt already talks about; it lands on RecipeIngredient.section once
      // normalizeIngredient reads this object.
      section: typeof item.component === 'string' && item.component.trim()
        ? item.component.trim().slice(0, RECIPE_SECTION_MAX_LENGTH)
        : null,
      prep: prep ? prep.slice(0, PREP_MAX_LENGTH) : null,
      // Same "written only when true" rule normalizeIngredient itself keeps
      // for this field — an absent/false model answer just isn't carried.
      ...(item.optional === true && { optional: true }),
      ...(item.excludeFromShoppingList === true && { excludeFromShoppingList: true }),
      ...(typeof item.choiceGroup === 'string' && item.choiceGroup.trim() && {
        choiceGroup: item.choiceGroup.trim().replace(/\s+/g, ' ').slice(0, RECIPE_CHOICE_GROUP_MAX_LENGTH).trim(),
      }),
    });
  }
  return dropLoneChoiceGroups(result.slice(0, MAX_RECIPE_ITEMS));
}

/**
 * One "and there's another recipe for this bit, over there" pointer read off
 * the page — "1 cup salsa verde (page 45)", "serve with the herb oil on p. 12".
 *
 * This is what `Recipe.components` is for (see docs/arch/recipes.md): the
 * referenced dish is a recipe of its own, cooked separately, and linking the
 * two is what stops "salsa verde" being shopped for as a jar while its own
 * tomatillos are shopped for as well.
 *
 * **Deliberately not the same field as an ingredient's `component`.** That one
 * labels a part of *this* recipe's own list ("For the frosting") and lands on
 * `RecipeIngredient.section`; this one names a different recipe entirely. The
 * prompt says so in as many words, because the two words are one keystroke
 * apart in meaning and the model will happily conflate them.
 */
export interface ExtractedRecipeReference {
  /** The referenced recipe's own title, as the page prints it. Never empty. */
  name: string;
  /**
   * Where the page says to find it, in its own words — "page 45", "p. 212".
   * Never empty: see `parseExtractedReferences` for why that's a hard rule.
   */
  reference: string;
}

/**
 * **A reference with no locator is dropped, and that gate is the whole
 * false-positive story.** "Serve with rice" mentions a dish and points nowhere;
 * "serve with the salsa verde on page 45" points somewhere. Without the rule,
 * every closing line of every method becomes a recipe the app pesters you to go
 * photograph. The prompt asks for the same thing, but a prompt is a request and
 * this is the enforcement — same split `parseExtractedItems` makes between
 * asking for an aisle and canonicalising whatever comes back.
 */
function parseExtractedReferences(raw: unknown): ExtractedRecipeReference[] {
  const items = raw as Array<{ name?: unknown; reference?: unknown }> | undefined;
  if (!Array.isArray(items)) return [];

  const seen = new Set<string>();
  const result: ExtractedRecipeReference[] = [];
  for (const item of items) {
    if (typeof item?.name !== 'string' || typeof item?.reference !== 'string') continue;
    const name = item.name.trim().slice(0, RECIPE_NAME_MAX_LENGTH);
    const reference = item.reference.trim().slice(0, RECIPE_REFERENCE_MAX_LENGTH);
    if (!name || !reference) continue;
    // Same key the recipe box files names under, so "Salsa Verde" and "salsa
    // verde" can't both come back as two things to import.
    const key = groceryNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push({ name, reference });
  }
  return result.slice(0, MAX_RECIPE_REFERENCES);
}

/**
 * The shopping-item array schema `extract_recipe` uses, factored out so the
 * invented-meal draft below (#1063) asks for the same shape and reads it back
 * through the same `parseExtractedItems` validator. Two prompts, one schema,
 * one parser — the prompts are what differ, and the shape they have to
 * produce must not.
 */
function groceryItemsSchema(availableAisles: string[], description: string, includeChoices = false) {
  return {
    type: 'array',
    description,
    items: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: `What to buy, as it would be labelled in a shop — "garlic", not "3 cloves garlic, minced". Under ${GROCERY_NAME_MAX_LENGTH} characters.`,
        },
        quantity: {
          type: 'string',
          description: `The recipe's own amount, as written, with any prep instruction moved to the "prep" field instead — "4 cloves", "2 cups", "1 tbsp", "2 tsp" — not a converted purchasable size ("1 bulb" for "4 cloves" is wrong). Abbreviate tablespoon/teaspoon as "tbsp"/"tsp". If the recipe gives a parenthetical source count for the amount — "(from about 2 limes)", "(1 medium onion)" — append it after the amount, e.g. "3 oz (from about 2 limes)". Keep a metric restatement in the amount ("1 cup (235 ml)"). Only the amount belongs here: words like "well-shaken", "room temperature" or "cold is fine" go in "prep", never after the amount. Under ${RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH} characters. Empty string if the recipe does not say.`,
        },
        aisle: {
          type: 'string',
          description: `Where to find it. Must be exactly one of: ${availableAisles.join(', ')}.`,
        },
        component: {
          type: 'string',
          description: 'The recipe\'s own label for the part this ingredient belongs to, e.g. "For the cake" or "For the frosting" — only when the source actually splits its ingredients that way. Empty string otherwise.',
        },
        prep: {
          type: 'string',
          description: `What to do to it before using it, in the recipe's own words — "pressed and cubed", "steamed 10 min", "minced" — the instruction dropped out of "name" and "quantity" above. Under ${PREP_MAX_LENGTH} characters. Empty string when the recipe states no prep for this item.`,
        },
        ...(includeChoices ? {
          choiceGroup: {
            type: 'string',
            description: `Set only on the rows that are alternatives of each other, to one label shared by every option: "Chicken or vegetable stock". Under ${RECIPE_CHOICE_GROUP_MAX_LENGTH} characters. Empty string for every other row.`,
          },
        } : {}),
        optional: {
          type: 'boolean',
          description: 'True when the recipe itself marks this ingredient as optional — "(optional)", "if desired/available", "or leave it out", a garnish called out as not required. False for everything else, including anything you merely think a cook could skip; only the recipe\'s own wording counts.',
        },
        excludeFromShoppingList: {
          type: 'boolean',
          description: 'True for a staple already on hand rather than something to shop for — water used at a stated amount, most often. False for everything else, salt/pepper/cooking oil included: those still sometimes need buying. Still give the line its stated amount; this only keeps it off a shopping list.',
        },
      },
      required: ['name', 'quantity', 'aisle'],
    },
  };
}

export interface ExtractedPrepTask {
  /** Under TITLE_MAX_LENGTH. */
  title: string;
  /** Days before the meal this needs to start. Always negative. */
  offsetDays: number;
}

/** Same validation the shopping list gets, extended to a step's plain text. */
function parseExtractedSteps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const steps: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const text = item.trim();
    if (!text) continue;
    steps.push(text);
  }
  return steps.slice(0, MAX_RECIPE_STEPS);
}

function parseExtractedPrepTasks(raw: unknown): ExtractedPrepTask[] {
  const items = raw as Array<{ title?: unknown; daysAhead?: unknown }> | undefined;
  // Not an array rather than absent, for the reason parseExtractedItems gives.
  if (!Array.isArray(items)) return [];
  const result: ExtractedPrepTask[] = [];
  for (const item of items) {
    if (typeof item?.title !== 'string') continue;
    const title = item.title.trim().slice(0, TITLE_MAX_LENGTH);
    if (!title) continue;
    const daysAhead = typeof item.daysAhead === 'number' && item.daysAhead > 0
      ? Math.round(item.daysAhead)
      : 1;
    result.push({ title, offsetDays: -Math.max(1, Math.min(MAX_PREP_DAYS_AHEAD, daysAhead)) });
  }
  return result.slice(0, MAX_RECIPE_PREP_TASKS);
}

/**
 * The four the Messages API accepts. `recipePhoto.ts` always re-encodes to JPEG,
 * so in practice only the first one is ever produced — the union exists so a
 * caller that already holds a PNG doesn't have to launder it through one.
 */
export type RecipeImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

export interface RecipeImage {
  /** Bare base64 — no `data:` prefix. */
  base64: string;
  mediaType: RecipeImageMediaType;
}

/**
 * Pasted text, or one or more photos of the page(s) it's printed on. Everything
 * past the message body — the tool, the schema, the validation — is identical
 * across all three, which is the whole reason this is one function taking a
 * union rather than two (or three) functions sharing a helper.
 *
 * The array case is a single recipe read off more than one photo — a cookbook
 * page that runs across a page turn, a card photographed front and back — not
 * several unrelated recipes. `extractRecipe` sends every entry as its own image
 * block, in the order given, and asks the model to read them as one continuous
 * source.
 */
export type RecipeSource = string | RecipeImage | RecipeImage[];

export interface ExtractedRecipe {
  /** Empty when the text didn't give one. */
  name: string;
  /** Clamped 1–99; null when not stated. The low end of a range, if given. */
  servings: number | null;
  /** Clamped 1–99; null when the recipe doesn't give a range. Always > servings. */
  servingsMax: number | null;
  /** Null when not stated. */
  prepMinutes: number | null;
  /**
   * What the recipe makes when a serving count doesn't fit — "2 loaves", "3
   * cups", "2 dozen cookies". Independent of servings/servingsMax; a recipe
   * can give both. Null when not stated.
   */
  recipeYield: string | null;
  /**
   * How many days the recipe says its own leftovers keep — "store for up to 4
   * days", "keeps 3-4 days in the fridge" — the low end when a range is
   * given. Clamped the same way `Recipe.leftoverKeepDays` is. Null when the
   * recipe says nothing about storage, which is most recipes; never a guess.
   */
  leftoverKeepDays: number | null;
  /**
   * The oven setting the recipe names — "bake at 350°F", "preheat the oven to
   * 180°C" — in the unit it was written in. When the method sets the oven more
   * than once, the first (the preheat). Null when the recipe doesn't use an
   * oven or names no temperature; never a guess, and never converted.
   */
  ovenTemp: number | null;
  ovenTempUnit: OvenTempUnit;
  /**
   * Which of `steps` first sets the oven, 1-based, when that isn't the first
   * step — a recipe that preheats at step 10. Null when it is the first, when
   * the recipe says "preheat" up front, or when there is no temperature or no
   * method to point into. It indexes the model's own `steps`, so it is only
   * meaningful against them, never against a page's separately-read steps.
   */
  ovenTempStep: number | null;
  ingredients: RecipeGroceryItem[];
  /**
   * Where the source says it's from — the four fields that map onto `Recipe`'s
   * `source`/`author`/`sourcePage`/`sourceType`. All null for the overwhelming
   * majority of pastes, and that's the point: this is provenance the source
   * *states*, never a guess. A cookbook page carries its title on the running
   * head and its number in the corner, which is exactly the same class of fact
   * as a link import's `siteName` and is taken on the same terms (see
   * `referencePageNumber`'s note in `recipeImportComponents.ts`).
   *
   * A link import still prefers the page's own structured metadata over these
   * — markup is a statement, a model's read of body text is an inference — so
   * the sheets fall back to them rather than leading with them.
   */
  sourceTitle: string | null;
  sourceAuthor: string | null;
  sourcePage: string | null;
  sourceType: RecipeSourceType | null;
  /**
   * Other recipes this one tells you to go and make, printed elsewhere in the
   * same book or on the same site. Empty for the overwhelming majority of
   * sources; see `ExtractedRecipeReference`.
   */
  references: ExtractedRecipeReference[];
  /** The method, in order. Empty when `includeMethod` was false or none was found. */
  steps: string[];
  /** Only genuine advance-prep — see extractRecipe's prompt. Empty likewise. */
  prepTasks: ExtractedPrepTask[];
}

/**
 * The paragraphs that don't care where the recipe came from — shop-naming,
 * quantities, which aisle. Shared verbatim by both sources so a photo and a
 * paste can't drift into reading the ingredients differently.
 */
function sharedRecipeInstructions(availableAisles: string[], includeChoices = false): string[] {
  return [
    'Name each shopping item the way a shop would label it, not the way the recipe prepares it — "garlic" rather than "3 cloves garlic, minced". Keep the recipe\'s own quantity and unit as stated, with the prep instruction moved to the "prep" field instead of "name" or "quantity" — "4 cloves" or "3 cloves", not "1 bulb", with "minced" in "prep". Never substitute your own guess at a purchasable equivalent; the recipe\'s stated amount is what the cook actually needs, and a bulb doesn\'t reliably yield a fixed number of cloves. Ignore the method when deciding what goes on the shopping list, with one exception: if the recipe calls for a stated amount of water — in its own ingredient list, or only in the method ("combine 3/4 cup water and the vinegar") — include it as its own line with that amount, and set "excludeFromShoppingList" to true, since nobody needs to buy water. Skip water entirely when no amount is ever stated for it. A water line in the ingredient list is always its own row with its own amount, and is never folded into another line (stock or broth) listed beside it. The same ingredient listed under two headings ("2 cups broth" under one, "1/2 cup broth" under another) is two rows, each with its own amount.',
    `Sections available: ${availableAisles.join(', ')}. Use "Other" only when nothing else fits.`,
    'If the recipe\'s own ingredient list is split into labelled components — "For the cake" / "For the frosting", "For the marinade" / "For the dish" — carry that label into each item\'s "component" field. Leave it empty when the recipe lists everything as one plain list.',
    ...(includeChoices ? [
      'When one line offers a choice between ingredients — "chicken or vegetable stock", "red shatta or rose harissa", "salted or unsalted butter" — return one item for each option, each named in full the way you would name it alone ("chicken stock" and "vegetable stock", not "chicken" and "stock"), each with the line\'s amount, and give all of them the same "choiceGroup" label. Only a genuine either/or counts: a list of things used together ("salt and pepper"), a hedge about amount ("1 cup or so") and a substitution the recipe mentions in passing are not choices.',
    ] : []),
    'Set "optional" to true only when the recipe itself says so — "(optional)", "if desired", "if you have it", a garnish explicitly called not required. Leave it false otherwise, even for an item you\'d personally guess is skippable, like a garnish with nothing next to it saying so.',
    'If the recipe says how long its own leftovers keep — "store in an airtight container for up to 4 days", "keeps 3-4 days in the fridge", "will keep for a week", "store up to 6 months" — put that number of days in "leftoverKeepDays", the low end when a range is given. Convert weeks and longer to days (a week is 7, a month 30, a year 365), so "up to 6 months" is 180. A storage time counts whatever it is stored in (fridge, freezer, pantry); when the recipe gives more than one, use the refrigerator figure. This is about the cooked dish afterward, not a raw ingredient\'s shelf life, a "best served immediately" note, or how long the dish takes to make. 0 when the recipe says nothing about storage, which is most recipes — never estimate one yourself.',
    'If the recipe sets an oven temperature — "preheat the oven to 350°F", "bake at 180°C", "roast at 425 degrees" — put the number in "ovenTemp" and the unit it was written in ("F" or "C") in "ovenTempUnit". Copy the figure exactly; never convert between Fahrenheit and Celsius. When the method sets the oven more than once, use the first, which is the preheat. Gas marks and "a hot oven" are not figures: use 0. 0 when the recipe names no oven temperature, which includes stovetop, grill-only and no-cook recipes; never estimate one yourself.',
  ];
}

/**
 * The paragraph asking which other recipes this one points at. Gated the same
 * way `methodInstructions` is, and for the same reason: `suggestRecipeGroceries`
 * has nowhere to put a component link, so it shouldn't pay for the ask.
 *
 * Separate from `sharedRecipeInstructions` rather than a fourth bullet in it
 * *because* of that gate — everything in there goes out on every call.
 */
function referenceInstructions(): string[] {
  return [
    'A recipe often calls for another recipe printed elsewhere and points you to it: "1 cup salsa verde (page 45)", "serve with the herb oil on p. 12", "uses the pizza dough from page 210". List each of those in "referencedRecipes", with the dish\'s own name and the source\'s own words for where to find it. Two rules: only list one when the source actually points somewhere else for it — "serve with rice" names no recipe and belongs nowhere near this list — and never list a part of this recipe\'s own ingredient list. "For the frosting" is the "component" field above; these are separate recipes with their own pages.',
  ];
}

/**
 * The paragraph asking where the recipe is from. Shared by both sources: a
 * pasted recipe carries a byline as often as a photographed page carries a
 * running head, and neither is any more of a guess than the other.
 *
 * The whole paragraph is about *refusing* to infer. A model asked where a
 * recipe came from will happily answer from taste — it knows which cookbook a
 * dish sounds like — and a plausible book title written into an attribution
 * field is worse than a blank one, because nothing downstream can tell it from
 * a title actually read off the page. Same standard `referencePageNumber`
 * holds a locator to: the source's own words, or nothing.
 */
function sourceInstructions(): string[] {
  return [
    'Separately from the recipe itself, record where it came from — but only from what the source actually shows you. A cookbook or magazine title printed on the running head, the title page, or the masthead goes in "sourceTitle"; a byline naming whose recipe it is goes in "sourceAuthor"; a page number printed on the page goes in "sourcePage"; and "sourceKind" says which kind of thing it is. Leave a field empty rather than working it out: a dish that sounds like a famous cook\'s is not a byline, a book you recognise from its typesetting is still a guess, and the recipe\'s own title is never the book\'s title. Most sources state none of these, and empty is the right answer for every one they don\'t.',
  ];
}

/**
 * The paragraphs asking for the method and any advance-prep tasks — shared by
 * both sources, only included when the caller actually wants them
 * (`suggestRecipeGroceries` doesn't, so it skips these to keep the response
 * shorter).
 */
function methodInstructions(): string[] {
  return [
    'Also pull out the method as an ordered list of separate steps, matching however the recipe itself divides them (numbered steps, one instruction per line or paragraph). Keep the wording close to the source rather than summarizing it, and never invent a step that isn\'t actually there.',
    'Separately, list any "prep tasks": things that genuinely have to be started well ahead of cooking because they need lead time to work — soaking dried beans or lentils overnight, marinating or brining meat overnight, thawing something frozen, letting a dough rest or proof overnight, activating a starter or sourdough the day before. Do NOT list routine same-day steps just because they happen early in the method — chopping vegetables, mixing dry ingredients, bringing something to room temperature for half an hour, preheating the oven. If nothing in the recipe genuinely needs advance lead time, return an empty list. For each one, say roughly how many days ahead it needs to start: 1 for "overnight" or "the night before", more only when the recipe is explicit about needing longer.',
  ];
}

/**
 * Pulls a whole recipe — name, servings, prep time, and the shopping list —
 * out of pasted text or a photo of the page.
 *
 * The one genuinely hard thing here that a parser can't do: recipe
 * ingredients are written for cooking, not for buying ("3 cloves garlic,
 * minced" names a shop item as "garlic", keeping the stated "3 cloves" —
 * never guessing a purchasable size like "1 bulb"), and the method section
 * has to be ignored.
 * `suggestRecipeGroceries` below is a thin wrapper over this — one prompt,
 * one schema, one validator — so GroceryAISheet's "From a recipe" mode keeps
 * working exactly as it did before this existed.
 *
 * A photo changes exactly two things: the message content becomes a block
 * array with the image(s) first (the ordering Anthropic recommends), and the
 * instructions gain a paragraph about page furniture and one about refusing to
 * guess at an illegible shot. The text path still sends a bare string, so its
 * request body is byte-for-byte what it always was.
 *
 * **More than one photo is one recipe read across several images, not several
 * recipes** — a cookbook page that runs across a page turn, most often (see
 * `MAX_RECIPE_PHOTOS`). Every entry becomes its own image block, in the order
 * given, and the prompt asks the model to treat them as one continuous source
 * rather than extracting each on its own.
 *
 * **`includeReferences` gates the cross-references to other recipes** on the
 * same terms as `includeMethod` below: `suggestRecipeGroceries` has nowhere to
 * put a component link, so it doesn't ask for one.
 *
 * **`includeMethod` also decides whether the method/prep-tasks paragraphs and
 * schema fields are sent at all**, not just whether the result is read — a
 * caller with no use for them (`suggestRecipeGroceries`) shouldn't pay for a
 * longer response it's about to throw away. A link import runs this same text
 * path over the fetched page (see `useRecipeImportSource`), so a page with no
 * `schema.org` instructions still gets a model-read method as a fallback —
 * the review sheets prefer the page's own verbatim steps when both exist.
 */
export async function extractRecipe(
  source: RecipeSource,
  availableAisles: string[],
  options: { includeMethod?: boolean; includeReferences?: boolean; includeSource?: boolean; includeChoices?: boolean } = {},
): Promise<ExtractedRecipe> {
  const { includeMethod = true, includeReferences = true, includeSource = true, includeChoices = true } = options;
  const { apiKey, model } = requireFeature('recipeExtraction');

  const empty: ExtractedRecipe = {
    name: '', servings: null, servingsMax: null, prepMinutes: null, recipeYield: null,
    leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStep: null, ingredients: [],
    sourceTitle: null, sourceAuthor: null, sourcePage: null, sourceType: null,
    references: [], steps: [], prepTasks: [],
  };
  // A bare image normalizes to a one-entry array so the rest of this function
  // has exactly two shapes to handle, not three. Filtered for a usable
  // `base64` up front — a degenerate entry (there shouldn't be one, given
  // where these come from) drops out here rather than reaching the request.
  const rawImages = typeof source === 'string' ? null : Array.isArray(source) ? source : [source];
  const images = rawImages ? rawImages.filter(img => !!img.base64) : null;
  const text = typeof source === 'string' ? source.trim().slice(0, MAX_RECIPE_CHARS) : '';
  // Same "nothing in, no network call" guard for both sources.
  if (images ? images.length === 0 : !text) return empty;
  const multiPhoto = !!images && images.length > 1;

  const foundLine = `its shopping list${includeMethod ? ', and its method' : ''}`;
  // Page furniture is junk to the recipe and provenance to the book, so which
  // of the two this asks for depends on whether anyone is collecting the
  // second. Both versions keep it out of the name, ingredients and method —
  // that half was never in question.
  const pageFurniture = includeSource
    ? 'Keep anything that is not part of this recipe out of the recipe: headnotes and stories, photo captions, and text bleeding in from a facing page. Page numbers, running heads and chapter titles are not part of the recipe either, and must never appear in its name, ingredients or method — but they are what says where it came from, so read them into the source fields described below rather than discarding them.'
    : 'Ignore anything on the page that is not part of this recipe: page numbers, running heads, chapter titles, headnotes and stories, photo captions, and text bleeding in from a facing page.';
  const prompt = images
    ? [
        multiPhoto
          ? `These are ${images.length} photos of the same recipe, in reading order — for example a cookbook page and the page it continues onto after a page turn. Read them together as one continuous recipe and extract it: its name, how many it serves (or what it makes, if that's how the source states it — "2 loaves", "3 cups", "2 dozen cookies"), its total prep/cook time, and ${foundLine}.`
          : `This is a photo of a recipe — a cookbook page, a recipe card, a handwritten note, or a screen. Read it and extract the recipe: its name, how many it serves (or what it makes, if that's how the source states it — "2 loaves", "3 cups", "2 dozen cookies"), its total prep/cook time, and ${foundLine}.`,
        multiPhoto
          ? `${pageFurniture} If any single photo shows more than one recipe on the page (for example a facing-page recipe next to the one you were asked to read), ignore the other recipe and extract only the one that continues across the photos you were given — never merge ingredients across recipes. A photo that is mostly or entirely method text with a short or absent ingredient list is still part of the same recipe if it continues the method from an earlier photo; never drop it, or the steps or prep tasks on it, for looking ingredient-light. Ingredient lists are often set in two columns; read down each column rather than across.`
          : `${pageFurniture} If the page shows more than one recipe, extract only the most prominent one — the one whose title and ingredient list are most complete — and never merge ingredients across recipes. Ingredient lists are often set in two columns; read down each column rather than across.`,
        ...sharedRecipeInstructions(availableAisles, includeChoices),
        ...(includeSource ? sourceInstructions() : []),
        ...(includeReferences ? referenceInstructions() : []),
        ...(includeMethod ? methodInstructions() : []),
        `If ${multiPhoto ? 'a photo is' : 'the photo is'} too blurry, too dark, cut off, or otherwise unreadable, return an empty name and an empty item list rather than guessing. Never invent an ingredient, step, or prep task you cannot actually read.`,
      ].join('\n\n')
    : [
        `Extract this recipe: its name, how many it serves (or what it makes, if that's how the source states it — "2 loaves", "3 cups", "2 dozen cookies"), its total prep/cook time, and ${foundLine}.`,
        ...sharedRecipeInstructions(availableAisles, includeChoices),
        ...(includeSource ? sourceInstructions() : []),
        ...(includeReferences ? referenceInstructions() : []),
        ...(includeMethod ? methodInstructions() : []),
        `Recipe:\n${text}`,
      ].join('\n\n');

  const content = images
    ? [
        ...images.map(image => ({
          type: 'image',
          source: { type: 'base64', media_type: image.mediaType, data: image.base64 },
        })),
        { type: 'text', text: prompt },
      ]
    : prompt;

  const data = await callAnthropic({
    // A method with a full page of steps plus any prep tasks needs more room
    // than the shopping-list-only response this used to always be.
    max_tokens: includeMethod ? 3000 : 2000,
    tools: [{
      name: 'extract_recipe',
      description: `Extract a recipe's name, servings, prep time, and shopping list${includeMethod ? ', method, and prep tasks' : ''}`,
      input_schema: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: `The recipe's name/title, if the text gives one. Under ${RECIPE_NAME_MAX_LENGTH} characters. Empty string if not stated.`,
          },
          servings: {
            type: 'integer',
            description: 'How many people this serves, if stated. The low end when a range is given ("serves 4-6" -> 4). 0 if not stated.',
          },
          servingsMax: {
            type: 'integer',
            description: 'The high end of a servings range, if the recipe gives one ("serves 4-6" -> 6). 0 if the recipe states a single number or nothing at all.',
          },
          prepMinutes: {
            type: 'integer',
            description: 'Total prep/cook time in minutes, if stated. 0 if not stated.',
          },
          recipeYield: {
            type: 'string',
            description: `What the recipe makes, when that isn't a plain serving count — "2 loaves", "3 cups", "2 dozen cookies". Independent of servings: give both when the recipe states both ("serves 8" and "makes 2 loaves"). Under ${RECIPE_SOURCE_MAX_LENGTH} characters. Empty string if not stated or if it's just a serving count already captured in "servings".`,
          },
          leftoverKeepDays: {
            type: 'integer',
            description: 'How many days the recipe says its own leftovers keep, if it states this explicitly — the low end when a range is given ("keeps 3-4 days" -> 3). Convert weeks, months and years to days ("up to 6 months" -> 180). When the recipe gives several storage times, use the refrigerator one. 0 if the recipe says nothing about storing leftovers, which is most recipes; never guess a number it doesn\'t give.',
          },
          ovenTemp: {
            type: 'integer',
            description: 'The oven temperature the recipe states, exactly as written ("preheat to 350°F" -> 350, "180°C" -> 180). The first one when the method sets the oven more than once. 0 if the recipe names no oven temperature or only a gas mark; never convert or guess.',
          },
          ovenTempUnit: {
            type: 'string',
            enum: ['F', 'C'],
            description: 'The unit "ovenTemp" was written in. "F" when ovenTemp is 0.',
          },
          ...(includeMethod ? {
            ovenTempStep: {
              type: 'integer',
              description: 'The number, in the "steps" you return, of the step where the oven is first turned on or set, when that is not step 1 (the oven goes on at step 10 -> 10). 0 when the oven comes on in step 1, when the recipe says to preheat before starting, or when ovenTemp is 0.',
            },
          } : {}),
          items: groceryItemsSchema(
            availableAisles,
            'The things a shopper needs to buy for this recipe.',
            includeChoices,
          ),
          ...(includeSource ? {
            sourceTitle: {
              type: 'string',
              description: `The cookbook, magazine or site this recipe is printed in, exactly as the source gives it — "Nothing Fancy", "Bon Appétit", "NYT Cooking". Under ${RECIPE_SOURCE_MAX_LENGTH} characters. This is the book's title, never the recipe's own. Empty string unless the source actually shows it.`,
            },
            sourceAuthor: {
              type: 'string',
              description: `The person credited with the recipe, as the source bylines them — "Alison Roman". Under ${RECIPE_SOURCE_MAX_LENGTH} characters. Empty string unless the source actually names someone; never infer an author from the style of the food.`,
            },
            sourcePage: {
              type: 'string',
              description: `The page number printed on the page — "142", or "112-115" when the recipe runs across a spread. Digits only, no "p." prefix. Under ${RECIPE_PAGE_MAX_LENGTH} characters. Empty string when no page number is visible, and for anything that isn't a printed page.`,
            },
            sourceKind: {
              type: 'string',
              enum: [...RECIPE_SOURCE_TYPES],
              description: 'What kind of source this is, from how it looks and reads: "cookbook" for a book page, "magazine" for a magazine or newspaper spread, "website" for a printed or screenshotted web page, "homeRecipe" for a handwritten card or note, "other" for anything else. Empty string if you genuinely cannot tell.',
            },
          } : {}),
          ...(includeReferences ? {
            referencedRecipes: {
              type: 'array',
              description: 'Other recipes this one tells you to make, printed elsewhere in the same book or site. Empty array when the source points at nothing.',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                    description: `The referenced recipe's own title, as the source prints it — "Salsa verde", not "the salsa". Under ${RECIPE_NAME_MAX_LENGTH} characters.`,
                  },
                  reference: {
                    type: 'string',
                    description: 'Where the source says to find it, in its own words: "page 45", "p. 212", "pages 112-115". Leave the whole entry out if the source names a dish but never says where its recipe is.',
                  },
                },
                required: ['name', 'reference'],
              },
            },
          } : {}),
          ...(includeMethod ? {
            steps: {
              type: 'array',
              description: `The method, as an ordered list of steps in the recipe's own words. Under ${MAX_RECIPE_STEPS} steps. Empty array if no method is given.`,
              items: { type: 'string' },
            },
            prepTasks: {
              type: 'array',
              description: 'Only genuine advance-prep that needs to start well ahead of cooking — never routine same-day prep. Empty array when nothing needs advance lead time.',
              items: {
                type: 'object',
                properties: {
                  title: {
                    type: 'string',
                    description: `What to do, e.g. "Soak the beans overnight". Under ${TITLE_MAX_LENGTH} characters.`,
                  },
                  daysAhead: {
                    type: 'integer',
                    description: 'How many days before cooking this needs to start. 1 for "overnight" or "the night before".',
                  },
                },
                required: ['title', 'daysAhead'],
              },
            },
          } : {}),
        },
        required: ['name', 'items'],
      },
    }],
    tool_choice: { type: 'tool', name: 'extract_recipe' },
    messages: [{ role: 'user', content }],
  }, apiKey, model, images
    ? IMAGE_REQUEST_TIMEOUT_MS + (images.length - 1) * ADDITIONAL_IMAGE_TIMEOUT_MS
    // A pasted or fetched recipe is text, but the reply is the whole recipe.
    : LONG_REPLY_TIMEOUT_MS);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as {
    name?: unknown; servings?: unknown; servingsMax?: unknown; prepMinutes?: unknown; recipeYield?: unknown; items?: unknown;
    leftoverKeepDays?: unknown; ovenTemp?: unknown; ovenTempUnit?: unknown; ovenTempStep?: unknown;
    sourceTitle?: unknown; sourceAuthor?: unknown; sourcePage?: unknown; sourceKind?: unknown;
    referencedRecipes?: unknown; steps?: unknown; prepTasks?: unknown;
  } | undefined;
  if (!input) throw new Error('No suggestions returned');

  const name = typeof input.name === 'string' ? input.name.trim().slice(0, RECIPE_NAME_MAX_LENGTH) : '';
  const servings = typeof input.servings === 'number' && input.servings > 0
    ? Math.max(1, Math.min(99, Math.round(input.servings)))
    : null;
  const rawMax = typeof input.servingsMax === 'number' && input.servingsMax > 0
    ? Math.max(1, Math.min(99, Math.round(input.servingsMax)))
    : null;
  // Only a real range, and only alongside a low end it actually exceeds —
  // same rule useRecipeStore.setServings enforces on manual entry.
  const servingsMax = servings !== null && rawMax !== null && rawMax > servings ? rawMax : null;
  const prepMinutes = typeof input.prepMinutes === 'number' && input.prepMinutes > 0
    ? Math.round(input.prepMinutes)
    : null;
  const recipeYield = typeof input.recipeYield === 'string' && input.recipeYield.trim()
    ? input.recipeYield.trim().slice(0, RECIPE_SOURCE_MAX_LENGTH)
    : null;
  const leftoverKeepDays = typeof input.leftoverKeepDays === 'number' && input.leftoverKeepDays > 0
    ? clampKeepDays(Math.round(input.leftoverKeepDays))
    : null;
  // The unit is read first, since what counts as a plausible setting depends on
  // it, and a figure outside that range is dropped rather than clamped.
  const ovenTempUnit: OvenTempUnit = input.ovenTempUnit === 'C' ? 'C' : 'F';
  const ovenTemp = cleanOvenTemp(input.ovenTemp, ovenTempUnit);
  const steps = includeMethod ? parseExtractedSteps(input.steps) : [];
  // Step 1 is the default, so only a later step is worth keeping, and only one
  // the returned method actually has.
  const ovenTempStep = ovenTemp !== null && typeof input.ovenTempStep === 'number'
    && Number.isInteger(input.ovenTempStep) && input.ovenTempStep >= 2 && input.ovenTempStep <= steps.length
    ? input.ovenTempStep
    : null;

  const sourceTitle = includeSource ? parseExtractedSourceTitle(input.sourceTitle, name) : null;
  const sourceAuthor = includeSource ? sourceField(input.sourceAuthor) : null;
  const sourcePage = includeSource ? parseExtractedSourcePage(input.sourcePage) : null;
  const sourceType = includeSource && RECIPE_SOURCE_TYPES.includes(input.sourceKind as RecipeSourceType)
    ? (input.sourceKind as RecipeSourceType)
    : null;

  return {
    name, servings, servingsMax, prepMinutes, recipeYield, leftoverKeepDays, ovenTemp, ovenTempUnit, ovenTempStep,
    sourceTitle, sourceAuthor, sourcePage, sourceType,
    ingredients: parseExtractedItems(input.items, availableAisles),
    references: includeReferences ? parseExtractedReferences(input.referencedRecipes) : [],
    steps,
    prepTasks: includeMethod ? parseExtractedPrepTasks(input.prepTasks) : [],
  };
}

/** An attribution string as the store would keep it, or null for "not stated". */
function sourceField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, RECIPE_SOURCE_MAX_LENGTH) || null;
}

/**
 * The book's title, refused when it's just the recipe's own title read twice.
 *
 * A page whose running head is the chapter rather than the book ("Weeknight
 * Dinners") gives the model nothing to put here, and the most available string
 * on the page is the dish's own name — so "Chocolate cake, from Chocolate
 * cake" is the shape this fails in. The prompt says not to; this makes it not
 * matter, because an attribution that merely repeats the recipe is worth
 * strictly less than a blank one the user can fill in.
 */
function parseExtractedSourceTitle(value: unknown, recipeName: string): string | null {
  const title = sourceField(value);
  if (!title || !recipeName) return title;
  return groceryNameKey(title) === groceryNameKey(recipeName) ? null : title;
}

/**
 * A printed page number. Kept only when it actually looks like one: a number,
 * a range across a spread, or the roman numerals a front-matter page carries.
 *
 * `Recipe.sourcePage` is free text because some books print "xii", so nothing
 * downstream will reject a bad value — it just renders as "p. see overleaf" in
 * the byline. Same refusal `referencePageNumber` makes for a locator that
 * names no page, applied at the other end of the same pipe.
 */
function parseExtractedSourcePage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Some models restore the "p." the schema asked them to leave off.
  const bare = value.trim().replace(/^(?:pages?|pgs?|p)\.?\s*/i, '').trim();
  if (!/^[0-9ivxlcdm]+(?:\s*[-–—]\s*[0-9ivxlcdm]+)?$/i.test(bare)) return null;
  return bare.replace(/\s*[-–—]\s*/, '-').slice(0, RECIPE_PAGE_MAX_LENGTH);
}

/**
 * Pulls just the shopping items out of a pasted or photographed recipe —
 * GroceryAISheet's "From a recipe" mode, which has no use for the
 * name/servings/prep time, or the method.
 */
export async function suggestRecipeGroceries(
  source: RecipeSource,
  availableAisles: string[],
): Promise<RecipeGroceryItem[]> {
  const extracted = await extractRecipe(source, availableAisles, {
    includeMethod: false,
    includeReferences: false,
    // Nowhere to put an attribution either — same reason the method is off.
    includeSource: false,
    // The grocery list has no either/or for a recipe's choice: two rows would
    // put both options on the list.
    includeChoices: false,
  });
  return extracted.ingredients;
}

// ─── Meal ideas from nothing (#1063) ────────────────────────────────────────

/** Free-text nudge ("something quick", "no pork") — a sentence, not an essay. */
const MAX_MEAL_HINT_CHARS = 200;
/** Planned/recent dinners named in the prompt. A fortnight of context, not a year of it. */
const MAX_MEAL_CONTEXT_TITLES = 20;
/** About-to-expire kitchen items offered as inspiration. A handful, not the whole pantry. */
const MAX_EXPIRING_ITEMS = 8;

/**
 * Invents meal ideas for the empty nights of a week.
 *
 * The one thing this does that nothing else in the app does: it makes up a
 * dish the user doesn't own. `suggestRecipesForEmptyNight` (offline, no key,
 * always available) ranks recipes they already have against what's in their
 * grocery catalog and invents nothing — this is the other half, and it's why
 * the two are kept apart all the way down: ideas from here may only ever be
 * shown *after* that ranking, never instead of it (`mergeMealSuggestions`).
 *
 * Bounds and the case-insensitive dedupe are `suggestTemplateItems`' — asked
 * for in the schema and enforced on the way back by `dedupeMealIdeas`, which
 * also drops anything colliding with a title the caller already knows about.
 *
 * `expiringItems` (`mealIdeas.expiringItemHints`, off `useUpEntries`) is
 * inspiration, not a constraint the model is asked to satisfy — the prompt
 * says so explicitly. Left as a hard requirement, this would do exactly what
 * the offline "Use it up" shelf refuses to (see `useUpRecipes.ts`'s own
 * comment on a wrong suggestion costing more than a missing one): a forced
 * dish is worse than no suggestion at all, so the wording only ever asks for
 * a genuinely good one that happens to use something dying, never a stretch.
 */
export async function suggestMealIdeas(
  plannedTitles: string[],
  recentTitles: string[],
  slotsToFill: number,
  hints?: string,
  expiringItems: readonly string[] = [],
): Promise<MealIdea[]> {
  const { apiKey, model } = requireFeature('mealIdeas');

  const planned = plannedTitles.map(t => t.trim()).filter(Boolean).slice(0, MAX_MEAL_CONTEXT_TITLES);
  const recent = recentTitles.map(t => t.trim()).filter(Boolean).slice(0, MAX_MEAL_CONTEXT_TITLES);
  const expiring = expiringItems.map(t => t.trim()).filter(Boolean).slice(0, MAX_EXPIRING_ITEMS);
  const nudge = (hints ?? '').trim().slice(0, MAX_MEAL_HINT_CHARS);
  const wanted = clampIdeaCount(slotsToFill);

  const plannedPart = planned.length > 0
    ? `Already planned for this week — do NOT repeat or rephrase any of these:\n${planned.map(t => `- ${t}`).join('\n')}`
    : 'Nothing is planned for this week yet.';
  const recentPart = recent.length > 0
    ? `Cooked in the last few weeks — avoid these too, but they are a fair guide to the kind of cooking that gets done here:\n${recent.map(t => `- ${t}`).join('\n')}`
    : 'There is no recent cooking history to go on, so keep the ideas broad and unfussy.';
  const expiringPart = expiring.length > 0
    ? `A few things in the kitchen are close to going bad, for inspiration:\n${expiring.map(t => `- ${t}`).join('\n')}\nIf a genuinely good dish uses one or two of these — even a creative or unexpected use — that's a welcome bonus. But never force one in where it doesn't belong just to use it up, and a dish that ignores this list entirely is completely fine.`
    : '';

  const data = await callAnthropic({
    max_tokens: 800,
    tools: [{
      name: 'suggest_meals',
      description: 'Return a list of meal ideas to fill the empty nights of a week',
      input_schema: {
        type: 'object',
        properties: {
          meals: {
            type: 'array',
            description: `Between ${MIN_MEAL_IDEAS} and ${MAX_MEAL_IDEAS} meal ideas. Aim for ${wanted}.`,
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `The name of one dish, the way someone would say it at the table — "Lemon chicken traybake", not "Chicken" and not "Italian night". Under ${RECIPE_NAME_MAX_LENGTH} characters.`,
                },
                blurb: {
                  type: 'string',
                  description: 'One short line saying what it actually is, so someone who has never made it can tell whether they want it. No marketing language.',
                },
              },
              required: ['title', 'blurb'],
            },
          },
        },
        required: ['meals'],
      },
    }],
    tool_choice: { type: 'tool', name: 'suggest_meals' },
    messages: [{
      role: 'user',
      content: [
        `Suggest ${wanted} dinners for a home cook filling in the empty nights of their week.`,
        'Each one must be a specific, cookable dish a home cook could shop for and make on a weeknight — not a cuisine, not a category, not a theme. Favour everyday cooking over restaurant cooking, and vary the ideas across the set rather than offering the same dish three ways.',
        plannedPart,
        recentPart,
        expiringPart,
        nudge ? `What they asked for: ${nudge}` : '',
      ].filter(Boolean).join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { meals?: RawMealIdea[] } | undefined;
  if (!input?.meals) throw new Error('No suggestions returned');

  return dedupeMealIdeas(input.meals, [...planned, ...recent]);
}

export interface DraftedMealRecipe {
  ingredients: RecipeGroceryItem[];
  /** The method, in order. Empty when the name was too vague to cook at all. */
  steps: string[];
  /** Only genuine advance-prep — see the prompt below for the same rule `extractRecipe` uses. */
  prepTasks: ExtractedPrepTask[];
}

/**
 * Drafts a full recipe for a meal that has no written one — "leftovers" or a
 * just-invented idea turned into something you can actually cook, not just
 * shop for.
 *
 * Deliberately the same ingredient shape, the same aisle clamp and the same
 * `parseExtractedItems`/`parseExtractedSteps`/`parseExtractedPrepTasks`
 * validators as `extractRecipe` (see `groceryItemsSchema`): the difference
 * between reading a recipe and inventing one belongs in the prompt, not in a
 * second output format for the same kind of answer. That's what lets an
 * accepted idea go straight into `addStructuredIngredients`/`addStep`/
 * `addPrepTask` alongside an imported one, and what keeps the two prompts
 * from drifting on what counts as a "prep task" versus routine same-day prep.
 *
 * `servings`/`servingsMax` and `recipeYield` are deliberately not asked for
 * here the way `extractRecipe` asks for them: those fields report what a
 * *written* recipe states, and there's nothing to read — the prompt already
 * tells the model exactly how many to feed, so the caller writes that same
 * number rather than trusting the model to echo it back.
 *
 * No time estimate either, unlike `extractRecipe`'s `prepMinutes` — that one
 * is reading a number the source actually printed; this would be the model
 * guessing at a total for a dish it just made up, which isn't a number worth
 * shipping.
 */
export async function draftMealRecipe(
  mealName: string,
  availableAisles: string[],
  servings: number | null,
): Promise<DraftedMealRecipe> {
  const { apiKey, model } = requireFeature('mealIdeas');

  const empty: DraftedMealRecipe = { ingredients: [], steps: [], prepTasks: [] };
  const name = mealName.trim().slice(0, RECIPE_NAME_MAX_LENGTH);
  // Nothing in, no network call — same guard extractRecipe makes on an empty
  // paste.
  if (!name) return empty;
  const serves = servings && servings > 0 ? Math.min(99, Math.round(servings)) : 4;

  const data = await callAnthropic({
    // A method plus any prep tasks needs more room than the shopping-list-only
    // response this used to always be — same bump extractRecipe makes for
    // includeMethod.
    max_tokens: 2500,
    tools: [{
      name: 'draft_recipe',
      description: 'Draft a full recipe — shopping list and method — for a meal that has no written recipe',
      input_schema: {
        type: 'object',
        properties: {
          items: groceryItemsSchema(
            availableAisles,
            'The things a shopper needs to buy to cook this meal.',
          ),
          steps: {
            type: 'array',
            description: `The method, as an ordered list of separate steps a home cook could actually follow — brief and specific, the way a recipe states them. Under ${MAX_RECIPE_STEPS} steps. Empty array if the name is too vague to cook at all.`,
            items: { type: 'string' },
          },
          prepTasks: {
            type: 'array',
            description: 'Only genuine advance-prep that needs to start well ahead of cooking — never routine same-day prep. Empty array when nothing needs advance lead time.',
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `What to do, e.g. "Soak the beans overnight". Under ${TITLE_MAX_LENGTH} characters.`,
                },
                daysAhead: {
                  type: 'integer',
                  description: 'How many days before cooking this needs to start. 1 for "overnight" or "the night before".',
                },
              },
              required: ['title', 'daysAhead'],
            },
          },
        },
        required: ['items', 'steps'],
      },
    }],
    tool_choice: { type: 'tool', name: 'draft_recipe' },
    messages: [{
      role: 'user',
      content: [
        `Write a full home-cooked recipe for a meal called "${name}". There is no written recipe — draft a straightforward home version of it: what to buy and how to make it.`,
        `Quantities should feed ${serves}. Give the amount in the quantity field, and name each item the way a shop would label it, not the way the dish prepares it — "garlic" rather than "3 cloves garlic, minced". Abbreviate tablespoon/teaspoon as "tbsp"/"tsp".`,
        'Cover what the dish genuinely needs and stop there: the everyday version rather than an elaborate one, no optional garnishes. If the method you write calls for a stated amount of water (boiling pasta, making a brine), include it as its own line with that amount, and set "excludeFromShoppingList" to true, since nobody needs to buy water — skip it entirely if no step needs a specific amount. Include salt, pepper and cooking oil only when the dish actually turns on them.',
        `Sections available: ${availableAisles.join(', ')}. Use "Other" only when nothing else fits.`,
        'Write the method as an ordered list of steps a home cook could actually follow — plain and specific, not padded with commentary.',
        'Separately, list any "prep tasks": things that genuinely have to start well ahead of cooking because they need lead time — soaking dried beans overnight, marinating or brining meat overnight, thawing something frozen, proofing a dough overnight. Do NOT list routine same-day steps just because they happen early in the method — chopping vegetables, mixing dry ingredients, preheating the oven. Return an empty list when nothing needs advance lead time.',
        'If the name is too vague to cook at all, return an empty ingredient list and an empty method rather than guessing at a dish.',
      ].join('\n\n'),
    }],
  }, apiKey, model, LONG_REPLY_TIMEOUT_MS);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as {
    items?: unknown; steps?: unknown; prepTasks?: unknown;
  } | undefined;
  if (!input) throw new Error('No suggestions returned');

  return {
    ingredients: parseExtractedItems(input.items, availableAisles),
    steps: parseExtractedSteps(input.steps),
    prepTasks: parseExtractedPrepTasks(input.prepTasks),
  };
}

// ─── Substitute suggestions (#1578) ─────────────────────────────────────────

/**
 * Proposes what to use instead of a grocery item — the AI half of "what can I
 * use instead?" (#1578). Additive only: `SubstituteSheet`'s offline "from your
 * items" search is a complete answer on its own, and this just puts a
 * best-guess list on top of it when a key is configured.
 *
 * `dedupeSuggestedSubstitutes` is what turns the raw response into offerable
 * rows — dropping anything naming more than one ingredient, capping the
 * count, and dropping whatever `excludedNames` already names (the item
 * itself, and whatever it's already linked to).
 */
export async function suggestSubstitutes(
  itemName: string,
  excludedNames: string[],
): Promise<SuggestedSubstitute[]> {
  const { apiKey, model } = requireFeature('substitutes');

  const name = itemName.trim().slice(0, GROCERY_NAME_MAX_LENGTH);
  if (!name) return [];
  const excluded = excludedNames.map(n => n.trim()).filter(Boolean);

  const data = await callAnthropic({
    max_tokens: 600,
    tools: [{
      name: 'suggest_substitutes',
      description: 'Suggest common grocery items that could stand in for another when it\'s unavailable',
      input_schema: {
        type: 'object',
        properties: {
          substitutes: {
            type: 'array',
            description: `Up to ${MAX_SUGGESTED_SUBSTITUTES} single-item stand-ins for "${name}", best first.`,
            items: {
              type: 'object',
              properties: {
                name: {
                  type: 'string',
                  description: 'A single grocery item, e.g. "Margarine". Never two items joined by "and"/"+"/a slash — a combination is a recipe, not a substitute.',
                },
                ratio_from: {
                  type: 'string',
                  description: `Optional. An amount of "${name}" this conversion is written for, e.g. "1 clove". Omit entirely unless the two really do have a stable, statable ratio.`,
                },
                ratio_to: {
                  type: 'string',
                  description: 'Optional. The equivalent amount of the substitute, e.g. "1/4 tsp". Give both ratio fields or neither.',
                },
              },
              required: ['name'],
            },
          },
        },
        required: ['substitutes'],
      },
    }],
    tool_choice: { type: 'tool', name: 'suggest_substitutes' },
    messages: [{
      role: 'user',
      content: [
        `What could a home cook use instead of "${name}" when it's not available?`,
        'Only genuinely common substitutes an ordinary cook would recognise — not an ingredient list for making it from scratch, and not a stretch.',
        'Each suggestion must be a single grocery item on its own, never a combination of two.',
        'Return each item in lowercase, as though it were appearing in the middle of a sentence — so generic items like "vinegar" stay lowercase, but proper nouns like "Parmigiano-Reggiano" stay capitalized.',
        excluded.length > 0 ? `Already recorded — don't repeat: ${excluded.join(', ')}.` : '',
      ].filter(Boolean).join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { substitutes?: RawSuggestedSubstitute[] } | undefined;
  if (!input?.substitutes) throw new Error('No suggestions returned');

  return dedupeSuggestedSubstitutes(input.substitutes, [name, ...excluded]);
}

/**
 * Answers one question about the step a cook is standing in front of (#2241).
 *
 * The short answer is the whole feature: someone is holding a phone with wet
 * hands, so what comes back is two or three sentences, clamped by
 * `clampCookAnswer` before it reaches the screen. `max_tokens` is a backstop
 * rather than the mechanism — a completion that runs past it means the brevity
 * instruction was ignored, and `callAnthropic` already reads a truncation as an
 * error rather than showing half an instruction.
 *
 * Forced tool use like every other call in this file, even though the payload is
 * prose: it keeps one parse path for all of them, and the schema description is
 * where the rest of these features state their constraints too.
 *
 * What the model may *not* do is the half worth reading. It answers about the
 * method in front of it and declines anything else; it never rewrites the step,
 * and nothing it says is written to the recipe unless the cook presses Keep.
 */
export async function askCookQuestion(
  context: CookQuestionContext,
  question: string,
): Promise<string> {
  const { apiKey, model } = requireFeature('cookHelp');

  const asked = question.trim().slice(0, COOK_QUESTION_MAX_LENGTH);
  if (!asked) throw new Error('No question asked');

  const ingredientLines = context.ingredients.map(i => {
    const amount = i.quantity ? `${i.quantity} ` : '';
    // The swap is named rather than hidden: someone asking why the sauce won't
    // thicken is owed the fact that the milk in front of them is oat milk.
    const swap = i.swappedFrom ? ` (standing in for ${i.swappedFrom})` : '';
    return `- ${amount}${i.name}${swap}`;
  });

  const unitNote = context.unitSystem === 'metric'
    ? 'The cook is reading amounts in metric units.'
    : context.unitSystem === 'us'
      ? 'The cook is reading amounts in US units.'
      : '';

  const data = await callAnthropic({
    max_tokens: 400,
    system: [
      'You are helping someone who is cooking right now, mid-recipe, reading one step off a phone with their hands full.',
      'Answer in at most three short sentences. No preamble, no restating the question, no lists, no markdown.',
      'Answer about this recipe and this step. If the question is about something else, say you can only help with the step on screen.',
      'Use the amounts given, which are what this cook is actually working with: they may be scaled up or down from the recipe as written, and an ingredient may have been swapped for another.',
      'Never rewrite the step or invent an instruction the recipe does not give. If the recipe genuinely does not say, say that, and say what you would do.',
      'For doneness on meat, poultry, fish, eggs or anything else where undercooking is a safety question, give the internal temperature to check for rather than telling the cook it is probably fine.',
    ].join('\n'),
    tools: [{
      name: 'answer_cook_question',
      description: 'Answer a cook\'s question about the recipe step they are working on',
      input_schema: {
        type: 'object',
        properties: {
          answer: {
            type: 'string',
            description: 'At most three short sentences, plain text. Put a genuine break between two parts of an answer on its own line; otherwise one paragraph.',
          },
        },
        required: ['answer'],
      },
    }],
    tool_choice: { type: 'tool', name: 'answer_cook_question' },
    messages: [{
      role: 'user',
      content: [
        `Recipe: ${context.recipeName}`,
        context.componentName ? `This step belongs to a part of the meal: ${context.componentName}` : '',
        isUnscaled(context.scale) ? '' : `The recipe is being cooked at ${context.scale}x the written quantities.`,
        unitNote,
        '',
        `Step ${context.stepNumber} of ${context.stepCount}, which is the step on screen:`,
        context.stepText,
        '',
        context.previousStepText ? `The step before it: ${context.previousStepText}` : '',
        context.nextStepText ? `The step after it: ${context.nextStepText}` : '',
        '',
        ingredientLines.length > 0
          ? `Ingredients, in the amounts this cook is working with:\n${ingredientLines.join('\n')}`
          : '',
        '',
        `The cook asks: ${asked}`,
      ].filter(Boolean).join('\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { answer?: unknown } | undefined;
  const answer = typeof input?.answer === 'string' ? clampCookAnswer(input.answer) : '';
  if (!answer) throw new Error('No answer returned');
  return answer;
}

/**
 * How many lines of one receipt are worth reading. A big weekly shop is around
 * sixty; the cap exists so a photo of a CVS receipt can't spend the whole
 * completion budget on loyalty copy.
 */
const MAX_RECEIPT_LINES = 100;

export interface ReceiptLine {
  /**
   * The line exactly as printed, abbreviations and all ("GV MLK 2% GAL").
   *
   * Kept verbatim and always shown, because the whole review step turns on it:
   * `name` below is the model's reading of this, and the only way anyone can
   * check that reading is against the words on the paper in their hand.
   */
  label: string;
  /**
   * The same line as a shopper would say it — "milk". This is what gets matched
   * against the list, and asking for it here rather than expanding the
   * abbreviations ourselves is deliberate: a receipt's shorthand is
   * store-specific, unbounded and drifts, so an offline lexicon of it would be
   * a guess-machine we'd be maintaining for ever. A vision model is already
   * reading the page and is good at exactly this.
   */
  name: string;
  /** As printed on the line ("1.32 lb", "2"); empty when the line doesn't say. */
  quantity: string;
  /**
   * Minor units, or null when the line's price couldn't be read as one. Parsed
   * with `parsePriceInput` — the same reader a hand-typed price goes through —
   * so a discount line's negative and a garbled "3.4B" are refusals here for
   * exactly the reasons they're refusals there, rather than a second opinion
   * about what a price is.
   */
  priceMinor: number | null;
}

export interface ExtractedReceipt {
  /** The store as printed on the header, empty when it doesn't name one. */
  storeName: string;
  /** Every line the receipt charged for, in printed order. */
  lines: ReceiptLine[];
  /**
   * The printed total in minor units, null when unread.
   *
   * Nothing reconciles against this and nothing should — a receipt's total
   * includes tax, deposits and discounts that never become list rows, so a sum
   * that doesn't match is the normal case rather than a sign the read went
   * wrong. It's here to be *shown*, so someone can tell at a glance whether the
   * photo that was read is the receipt they meant.
   */
  totalMinor: number | null;
  /**
   * The date printed on the receipt, `YYYY-MM-DD`, or null when it wasn't
   * readable. This is when the shop actually happened — most receipts print
   * one, usually in the header or footer — and it's what a scanned trip
   * should be dated with instead of the moment someone got round to scanning
   * it. Read but never trusted outright: `ReceiptImportSheet` is where it's
   * shown and, when it looks implausible, corrected — see
   * `isPlausibleReceiptDate`.
   */
  date: string | null;
}

/**
 * The longest reconstructed receipt sent as text. Mirrors `MAX_RECIPE_CHARS` —
 * a till roll long enough to exceed this is one where the tail is the survey
 * blurb, and a runaway recognition (a photo of a page of prose) should cost a
 * bounded request rather than an unbounded one.
 */
const MAX_RECEIPT_CHARS = 6_000;

/**
 * Reads a store receipt into the store's name and the lines it charged for,
 * from a photo or from text already read off one.
 *
 * This is the "what did I actually buy, and what did it cost" half of a trip,
 * which the app could otherwise only learn by someone typing a price per row
 * into the finish sheet. The receipt already has all of it.
 *
 * **It extracts; it never decides.** Nothing here matches a line to a list row,
 * ticks anything off or names a store id — that's `receiptMatch.ts`, offline
 * and tested, and the user confirms its answers before a single row is
 * written. The split is the same one `extractRecipe` makes, and it matters more
 * here because the thing on the other side of the confirm (`finishShopping`)
 * takes a whole list off in one go.
 *
 * The prompt spends most of its length on what *isn't* an item, because a
 * receipt is mostly not items: totals, tax, tender, change, loyalty numbers,
 * store addresses and a paragraph about a survey. Every one of those read as a
 * line would arrive as an unmatched row for the user to dismiss by hand. That
 * half is identical on both paths — it is about what a receipt *is*, not about
 * how this one arrived.
 *
 * **The text path is the preferred one and the photo is the fallback**, which
 * is the reverse of `extractRecipe`, where a photo of a page is the real
 * source. Vision reads a receipt on device for free, instantly and at the
 * photo's own resolution (`src/utils/receiptOcr.ts`), so what reaches here is
 * usually the printed rows already paired with their prices — and transcription
 * was never the hard part of this feature. What is left is the part a device
 * can't do: knowing that "BNLS SKNLS CHKN BRST" is chicken breast, and that
 * the line under it is a bag fee rather than a thing that was bought.
 * `ReceiptImportSheet` decides which path a scan takes; see `shouldUseOcrText`
 * for when a reading is too thin to be worth sending.
 */
export async function extractReceipt(source: string | RecipeImage): Promise<ExtractedReceipt> {
  const { apiKey, model } = requireFeature('receiptImport');

  const empty: ExtractedReceipt = { storeName: '', lines: [], totalMinor: null, date: null };
  const image = typeof source === 'string' ? null : source;
  const text = typeof source === 'string' ? source.trim().slice(0, MAX_RECEIPT_CHARS) : '';
  // Same "nothing in, no network call" guard the recipe path uses.
  if (image ? !image.base64 : !text) return empty;

  // What the two paths don't share is only ever the first paragraph and the
  // last: what this is, and what to do when it can't be read. Everything
  // between them is about receipts.
  const shared = [
    'The date is when the purchase actually happened, not today\'s date — receipts print it in the header or footer, often next to a time or a transaction number. Give it as YYYY-MM-DD. Leave it empty if the receipt does not print one or it is not legible.',
    'Include only lines that are a thing that was bought. Skip subtotals, totals, tax, tender and change, card and authorization details, loyalty and membership numbers, store address and phone, cashier and register numbers, survey invitations, coupons and discount lines, bag fees, and bottle deposits.',
    'For each item give three things: the line exactly as printed including its abbreviations ("GV MLK 2% GAL"); what it plainly is, named the way a shopper would say it and would write it on a shopping list ("milk"); and the amount the line names if it gives one ("1.32 lb", "2").',
    'The price is the amount that line was charged, which on a weighed line is the total for the weight rather than the price per pound. Give it exactly as printed, with a decimal point and no currency symbol ("3.48").',
    'Receipts abbreviate hard and inconsistently. Read the abbreviation as the product it stands for when you can ("BNLS SKNLS CHKN BRST" is "chicken breast", "SHRP CHDR" is "sharp cheddar"). When a line is genuinely unreadable or you cannot tell what it stands for, copy the printed text into both fields rather than inventing a product.',
  ];

  const prompt = image
    ? [
        'This is a photo of a store receipt. Read it and extract the store\'s name, the date it was printed, and every line it charged for.',
        ...shared,
        'If the photo is too blurry, too dark, cut off, or is not a receipt at all, return an empty store name and an empty line list rather than guessing.',
      ].join('\n\n')
    : [
        'Below is the text of a store receipt, read off a photo of it by on-device text recognition. Extract the store\'s name, the date it was printed, and every line it charged for.',
        'One printed row per line, in the order they were printed. Where an amount was read at the end of a row it is separated from the rest by a tab; a row with no tab is one where nothing was read as a price, which is most of the header and the footer and is occasionally an item whose amount was missed.',
        // The recogniser transcribes rather than interprets, and is told not to
        // language-correct (see the Swift module) precisely so that shorthand
        // arrives intact. The cost of that is character-level noise, which the
        // model is far better placed to see through than a corrector is.
        'The recognition is good but not perfect, and it does not correct what it reads: expect confusions between similar characters (0 and O, 1 and l, 5 and S, rn and m), split or joined words, and the occasional dropped character. Read through that the way you would read a smudged receipt. Do not treat a garbled row as a different product than the one it plainly is.',
        ...shared,
        'If this is not a receipt, or too little of it came through to tell what was bought, return an empty store name and an empty line list rather than guessing.',
        `Receipt:\n${text}`,
      ].join('\n\n');

  const data = await callAnthropic({
    max_tokens: 4000,
    tools: [{
      name: 'extract_receipt',
      description: 'Extract a store receipt\'s store name, purchased lines, and total',
      input_schema: {
        type: 'object',
        properties: {
          storeName: {
            type: 'string',
            description: 'The store\'s name as printed on the receipt, without a branch number or address ("Trader Joe\'s", not "TRADER JOE\'S #453"). Empty string if the receipt does not name one.',
          },
          total: {
            type: 'string',
            description: 'The receipt\'s printed grand total, exactly as printed, with a decimal point and no currency symbol. Empty string if not printed or not readable.',
          },
          date: {
            type: 'string',
            description: 'The date the receipt was printed, as YYYY-MM-DD — when the purchase happened, not today. Empty string if the receipt does not print one or it is not legible.',
          },
          lines: {
            type: 'array',
            description: 'Every line the receipt charged for, in printed order.',
            items: {
              type: 'object',
              properties: {
                label: {
                  type: 'string',
                  description: `The line exactly as printed, abbreviations included. Under ${GROCERY_NAME_MAX_LENGTH} characters.`,
                },
                name: {
                  type: 'string',
                  description: `What the line plainly is, as a shopper would write it on a list — "milk", "chicken breast", "bananas". No brand, no size, no packaging. Under ${GROCERY_NAME_MAX_LENGTH} characters.`,
                },
                quantity: {
                  type: 'string',
                  description: 'The amount the line names, as printed — "1.32 lb", "2", "12 oz". Empty string when the line does not give one.',
                },
                price: {
                  type: 'string',
                  description: 'What this line was charged, exactly as printed, with a decimal point and no currency symbol ("3.48"). Empty string if unreadable.',
                },
              },
              required: ['label', 'name', 'price'],
            },
          },
        },
        required: ['storeName', 'lines'],
      },
    }],
    tool_choice: { type: 'tool', name: 'extract_receipt' },
    messages: [{
      role: 'user',
      // The text path sends a bare string, so its request body is the shape
      // every non-photo extractor in this file already sends — same reasoning
      // as `extractRecipe`'s two content shapes.
      content: image
        ? [
            {
              type: 'image',
              source: { type: 'base64', media_type: image.mediaType, data: image.base64 },
            },
            { type: 'text', text: prompt },
          ]
        : prompt,
    }],
    // The longer window either way. It was image-only, on the reasoning that
    // only an upload is slow, but what a receipt costs is the reply: every
    // line it charged for, written back out. Read on the device first and
    // sent as text, a long receipt's reply outlasted the ordinary window.
  }, apiKey, model, IMAGE_REQUEST_TIMEOUT_MS);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as {
    storeName?: unknown; total?: unknown; date?: unknown; lines?: unknown;
  } | undefined;
  if (!input) throw new Error('No suggestions returned');

  return {
    storeName: typeof input.storeName === 'string'
      ? input.storeName.trim().slice(0, SHOP_NAME_MAX_LENGTH)
      : '',
    totalMinor: typeof input.total === 'string' ? parsePriceInput(input.total) : null,
    date: typeof input.date === 'string' ? parseReceiptDate(input.date) : null,
    lines: parseReceiptLines(input.lines),
  };
}

/**
 * Validates the model's date string into a real `YYYY-MM-DD`, or null.
 *
 * A model can return well-formed-looking nonsense ("2026-13-40"), so the
 * shape check alone isn't enough — this also confirms the string round-trips
 * through a real calendar date before anything downstream trusts it as one.
 */
function parseReceiptDate(raw: string): string | null {
  return parseModelDayKey(raw);
}

/**
 * A model's `YYYY-MM-DD` if it names a day that exists, else null. Shared by
 * the receipt's date and a calendar event's, which are the two places a model
 * hands back a day for the app to file something on.
 *
 * A date that doesn't exist ("2026-02-30") is rolled over by Date rather than
 * refused, so a shape check and a NaN check alone would have filed it on
 * March 2. It's only a real date if it reads back as the day, month and year
 * it was written as.
 */
function parseModelDayKey(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00`);
  const [y, m, d] = trimmed.split('-').map(Number);
  if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) return null;
  return trimmed;
}

/**
 * Validates the model's line array into `ReceiptLine`s.
 *
 * Deliberately *not* deduped, unlike `parseExtractedItems` — a receipt listing
 * milk twice is someone who bought two, each with its own price, and collapsing
 * them would silently drop one of the two numbers this feature exists to
 * capture. Matching is where the second one is dealt with, in front of the user.
 */
function parseReceiptLines(raw: unknown): ReceiptLine[] {
  if (!Array.isArray(raw)) return [];
  const result: ReceiptLine[] = [];
  for (const line of raw) {
    if (typeof line?.label !== 'string' && typeof line?.name !== 'string') continue;
    const label = typeof line.label === 'string'
      ? line.label.trim().slice(0, GROCERY_NAME_MAX_LENGTH)
      : '';
    const name = typeof line.name === 'string'
      ? line.name.trim().slice(0, GROCERY_NAME_MAX_LENGTH)
      : '';
    // A line with neither is nothing to show and nothing to match; a line with
    // only one of the two falls back to the other, since both are readable
    // English to a person holding the receipt.
    if (!label && !name) continue;
    result.push({
      label: label || name,
      name: name || label,
      quantity: typeof line.quantity === 'string'
        ? line.quantity.trim().slice(0, GROCERY_QUANTITY_MAX_LENGTH)
        : '',
      priceMinor: typeof line.price === 'string' ? parsePriceInput(line.price) : null,
    });
  }
  return result.slice(0, MAX_RECEIPT_LINES);
}

const MAX_CALENDAR_EVENTS = 20;
// Mirrors MAX_RECIPE_CHARS — a confirmation page is rarely longer than a
// recipe, and a runaway paste shouldn't balloon the request.
const MAX_CALENDAR_TEXT_CHARS = 6_000;

export interface ExtractedCalendarEvent {
  title: string;
  /** YYYY-MM-DD, or null when no date was legible. */
  date: string | null;
  /** 24-hour HH:MM, or null for an all-day event or one with no time given. */
  time: string | null;
  /** A physical address or venue name. Empty string when there is none. */
  location: string;
  /** A phone number, confirmation number, or prep note. Empty string when there's nothing to add. */
  notes: string;
  /**
   * Where the event ends, when the source says (a calendar file does; the model's
   * reading never does). YYYY-MM-DD, or absent for the start's own day. An
   * all-day event's end here is the last day it covers, not the day after.
   */
  endDate?: string | null;
  /** 24-hour HH:MM the event ends at, or absent when the source gives no end. */
  endTime?: string | null;
}

/**
 * Reads a title, date, time, location and any other worthwhile detail out of
 * pasted confirmation text or a photo of one — a doctor's appointment page,
 * a restaurant reservation, a leg of a travel itinerary.
 *
 * Same split as extractRecipe/extractReceipt: text or a photo resolve to the
 * same prompt shape and the same tool schema, so a paste and a screenshot of
 * the same page read identically. Returns an array, unlike either of those
 * two, because a single page often confirms more than one event — a flight
 * followed by the hotel booked alongside it — and asking again per leg would
 * cost a second screenshot of the same page.
 */
export async function extractCalendarEvents(source: string | RecipeImage): Promise<ExtractedCalendarEvent[]> {
  const { apiKey, model } = requireFeature('calendarImport');

  const image = typeof source === 'string' ? null : source;
  const text = typeof source === 'string' ? source.trim().slice(0, MAX_CALENDAR_TEXT_CHARS) : '';
  // Same "nothing in, no network call" guard extractRecipe/extractReceipt use.
  if (image ? !image.base64 : !text) return [];

  // A ticket or confirmation that gives a date with no year ("Thu, Sep 10")
  // is common — the model has no other way to resolve which year that is, so
  // it needs today's date the same way the offline parseEventText path
  // already gets it via getLogicalToday.
  const today = dayKeyOf(getLogicalToday(useSettingsStore.getState().dayResetTime));

  const eventFields = [
    'For each event give: its title, in a few words a person would recognize on their own calendar ("Dentist appointment", "Flight to Chicago", "Dinner at Marea") — not the page\'s own heading verbatim when that heading is generic ("Appointment Details", "Booking Confirmed").',
    `Its date, as YYYY-MM-DD, and its time as 24-hour HH:MM — only when a specific time is actually stated. Leave the time empty for an all-day event or a date given with no time. Today is ${today}: when a date is given with no year, use the year that makes it the soonest such date on or after today, not a year already passed.`,
    'Its location: a physical address or venue name, exactly as given. Empty string when the event has no physical location (a phone call, a virtual meeting) or none is stated.',
    'Anything else worth keeping, in one short line: a phone number, a confirmation or reservation number, what to bring or do to prepare. Empty string if there is nothing beyond what the other fields already capture.',
  ];
  const prompt = image
    ? [
        'This is a photo of something confirming a scheduled event: an appointment confirmation, a booking, a ticket, a travel itinerary, or an in-app trip/order card showing a booked reservation (flight, bus, train, ride, table). It does not need to say the word "confirmation" or look like a document or email — a compact app screen with a route, a date, and a booked/confirmed status is just as valid a source as a printed page. Read it and extract every distinct event it confirms — a single appointment is one event; an itinerary naming a flight and a hotel is two.',
        ...eventFields,
        'If the photo is too blurry, too dark, or cut off to read, or if it plainly shows no scheduled event at all (a menu, a receipt for goods, an unrelated screenshot), return an empty list rather than guessing. Don\'t withhold a reading just because the source is a small app card rather than a formal document — if it names what, when, and that it\'s booked, that\'s enough.',
      ].join('\n\n')
    : [
        'Read this pasted text and extract every distinct event it confirms — a single appointment is one event; an itinerary naming a flight and a hotel is two.',
        ...eventFields,
        'If nothing here confirms an event, return an empty list rather than guessing.',
        `Text:\n${text}`,
      ].join('\n\n');

  const content = image
    ? [
        { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } },
        { type: 'text', text: prompt },
      ]
    : prompt;

  const data = await callAnthropic({
    max_tokens: 2000,
    tools: [{
      name: 'extract_calendar_events',
      description: 'Extract every event confirmed by this appointment, booking, or itinerary',
      input_schema: {
        type: 'object',
        properties: {
          events: {
            type: 'array',
            description: 'Every distinct event found, in the order they appear.',
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `A short recognizable title for the event. Under ${TITLE_MAX_LENGTH} characters.`,
                },
                date: {
                  type: 'string',
                  description: 'The event\'s date, as YYYY-MM-DD. Empty string if no date is legible.',
                },
                time: {
                  type: 'string',
                  description: 'The event\'s time, as 24-hour HH:MM. Empty string for an all-day event or when no specific time is given.',
                },
                location: {
                  type: 'string',
                  description: 'A physical address or venue name, exactly as given. Empty string if there is none.',
                },
                notes: {
                  type: 'string',
                  description: 'A phone number, confirmation number, or prep instructions, in one short line. Empty string if there is nothing beyond the other fields.',
                },
              },
              required: ['title', 'date', 'time', 'location', 'notes'],
            },
          },
        },
        required: ['events'],
      },
    }],
    tool_choice: { type: 'tool', name: 'extract_calendar_events' },
    messages: [{ role: 'user', content }],
  }, apiKey, model, image ? IMAGE_REQUEST_TIMEOUT_MS : undefined);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { events?: unknown } | undefined;
  if (!input) throw new Error('No suggestions returned');

  return parseExtractedCalendarEvents(input.events);
}

/**
 * Validates the model's date string into a real `YYYY-MM-DD`, or null — the
 * same check parseReceiptDate makes above, and for the same reason: a model
 * can return well-formed-looking nonsense ("2026-13-40", "2026-02-30").
 */
function parseExtractedEventDate(raw: unknown): string | null {
  return typeof raw === 'string' ? parseModelDayKey(raw) : null;
}

/** Validates the model's time string into a real 24-hour `HH:MM`, or null. */
function parseExtractedEventTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${match[2]}`;
}

/**
 * Validates the model's event array into `ExtractedCalendarEvent`s.
 *
 * A title is the one thing every kept event must have — a row with a date
 * and a location but nothing a person recognizes as "what is this" isn't
 * worth showing. Date, time, location and notes are all independently
 * optional; a page that gives a place but never states a time is common
 * (many all-day or "sometime that day" bookings) and shouldn't be dropped
 * for it.
 */
function parseExtractedCalendarEvents(raw: unknown): ExtractedCalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const result: ExtractedCalendarEvent[] = [];
  for (const event of raw) {
    const title = typeof event?.title === 'string' ? event.title.trim().slice(0, TITLE_MAX_LENGTH) : '';
    if (!title) continue;
    result.push({
      title,
      date: parseExtractedEventDate(event.date),
      time: parseExtractedEventTime(event.time),
      location: typeof event.location === 'string' ? event.location.trim() : '',
      notes: typeof event.notes === 'string' ? event.notes.trim() : '',
    });
  }
  return result.slice(0, MAX_CALENDAR_EVENTS);
}

const MAX_IMPORTED_TASKS = 20;
const MAX_TASK_IMPORT_TEXT_CHARS = 6_000;
const MAX_IMPORTED_TASK_NOTES = 500;

export interface ExtractedTask {
  title: string;
  /** YYYY-MM-DD, or null when the source gave no day. */
  date: string | null;
  /** One short line of context (who, where, a number to call). Empty string when there is none. */
  notes: string;
}

/**
 * Reads the things a person has to do out of a screenshot or photo of a
 * message thread, an email, a note or a hand-written list, or out of pasted
 * text of the same.
 *
 * Same split as `extractCalendarEvents`: a photo and a paste resolve to one
 * prompt shape and one tool schema, and an empty source makes no request. It
 * returns candidates and nothing else. `TaskImportSheet` shows every one with a
 * tick, and nothing is written until the person adds them.
 */
export async function extractTasks(source: string | RecipeImage | RecipeImage[]): Promise<ExtractedTask[]> {
  const { apiKey, model } = requireFeature('taskImport');

  const images = typeof source === 'string' ? [] : (Array.isArray(source) ? source : [source]).filter(i => i.base64);
  const image = images.length > 0;
  const text = typeof source === 'string' ? source.trim().slice(0, MAX_TASK_IMPORT_TEXT_CHARS) : '';
  if (!image && !text) return [];

  // A "by Friday" or "Oct 30" with no year has to be resolved against the
  // person's own day, so it goes through the logical today like the calendar
  // reader does.
  const today = dayKeyOf(getLogicalToday(useSettingsStore.getState().dayResetTime));

  const taskRules = [
    'Extract each distinct thing the reader has to do, as a task. Skip things other people said they would do, things already finished, and anything that is only information.',
    'Give each task a short, concrete title that starts with a verb ("Call the dentist to reschedule", "Send Maya the budget spreadsheet"), not the source\'s wording verbatim when that is a whole sentence of chat.',
    `Give its day as YYYY-MM-DD only when the source states or clearly implies one ("Friday", "by the 30th", "tomorrow"). Today is ${today}: resolve a day with no year to the soonest such day on or after today. Leave the day empty when none is given; never invent one.`,
    'Put anything worth keeping in one short notes line: a name, a place, a phone number, an amount. Empty string when there is nothing beyond the title.',
  ];
  const prompt = image
    ? [
        images.length > 1
          ? `These are ${images.length} screenshots or photos, in order, of one source that holds tasks: a message thread, an email, a note, a to-do list or a page of notes. Read them together as one and list every task in them, in the order they appear, once each even where the images overlap.`
          : 'This is a screenshot or photo of something that holds tasks: a message thread, an email, a note, a hand-written or typed to-do list, or a page of notes. Read it and list every task in it, in the order they appear.',
        ...taskRules,
        'If the image is too blurry, dark or cut off to read, or holds no tasks at all, return an empty list rather than guessing.',
      ].join('\n\n')
    : [
        'Read this pasted text, which may be a message, an email, notes or a list, and list every task in it, in the order they appear.',
        ...taskRules,
        'If it holds no tasks, return an empty list rather than guessing.',
        `Text:\n${text}`,
      ].join('\n\n');

  const content = image
    ? [
        ...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.base64 } })),
        { type: 'text', text: prompt },
      ]
    : prompt;

  const data = await callAnthropic({
    max_tokens: 2000,
    tools: [{
      name: 'extract_tasks',
      description: 'List every task the reader has to do, found in this screenshot, photo or text',
      input_schema: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            description: 'Every task found, in the order they appear.',
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: `A short, concrete task title starting with a verb. Under ${TITLE_MAX_LENGTH} characters.`,
                },
                date: {
                  type: 'string',
                  description: 'The day it is due, as YYYY-MM-DD. Empty string when the source gives no day.',
                },
                notes: {
                  type: 'string',
                  description: 'One short line of useful detail (a name, place, number). Empty string if there is none.',
                },
              },
              required: ['title', 'date', 'notes'],
            },
          },
        },
        required: ['tasks'],
      },
    }],
    tool_choice: { type: 'tool', name: 'extract_tasks' },
    messages: [{ role: 'user', content }],
  }, apiKey, model, image ? IMAGE_REQUEST_TIMEOUT_MS + (images.length - 1) * ADDITIONAL_IMAGE_TIMEOUT_MS : undefined);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as { tasks?: unknown } | undefined;
  if (!input) throw new Error('No suggestions returned');

  return parseExtractedTasks(input.tasks);
}

/**
 * Validates the model's task array into `ExtractedTask`s.
 *
 * A repeat of the same title on the same day collapses to the first, since a
 * thread that restates a request would otherwise offer it twice. A title alone
 * is not the key: "Call Sam" on two different days is two tasks.
 */
export function parseExtractedTasks(raw: unknown): ExtractedTask[] {
  if (!Array.isArray(raw)) return [];
  const result: ExtractedTask[] = [];
  const seen = new Set<string>();
  for (const task of raw) {
    const title = typeof task?.title === 'string' ? task.title.trim().slice(0, TITLE_MAX_LENGTH) : '';
    if (!title) continue;
    const date = typeof task.date === 'string' ? parseModelDayKey(task.date) : null;
    const key = `${title.toLowerCase()}|${date ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      title,
      date,
      notes: typeof task.notes === 'string' ? task.notes.trim().slice(0, MAX_IMPORTED_TASK_NOTES) : '',
    });
  }
  return result.slice(0, MAX_IMPORTED_TASKS);
}

/**
 * The nutrients a model-made estimate (a described meal, a whole recipe) must
 * state, shared so the two can't drift apart: the minerals were once added to
 * the label reader and left out of both of these.
 *
 * **Every food nutrient is required.** These were optional, with the prompt
 * asking for "every one you can reasonably approximate", and in practice a
 * restaurant meal came back with calories and macros and no saturated fat, so
 * somebody watching a limit had a day total quietly missing its biggest
 * contributors. An estimate is already labelled as one wherever it's shown
 * (`source: 'estimated'`), so a rough figure costs nothing a missing one
 * doesn't. Water is the exception: it isn't a figure anybody reads off a meal,
 * and a guessed one would land in the day's water.
 */
const ESTIMATE_REQUIRED_KEYS = EXTERNAL_NUTRIENT_KEYS.filter(key => key !== 'waterMl');

const ESTIMATE_AMOUNTS_SCHEMA = {
  type: 'object' as const,
  description: 'Every nutrient listed, each as your best approximation. A rough figure is expected and is better than none; give zero only when the food really contains essentially none (caffeine in a sandwich, cholesterol in a salad with no animal products).',
  properties: {
    calorieKcal: { type: 'number', description: 'Calories (kcal)' },
    fatG: { type: 'number', description: 'Total fat in grams' },
    satFatG: { type: 'number', description: 'Saturated fat in grams' },
    transFatG: { type: 'number', description: 'Trans fat in grams' },
    cholesterolMg: { type: 'number', description: 'Cholesterol in milligrams' },
    carbsG: { type: 'number', description: 'Total carbohydrate in grams' },
    fiberG: { type: 'number', description: 'Dietary fiber in grams' },
    sugarG: { type: 'number', description: 'Total sugars in grams' },
    addedSugarG: { type: 'number', description: 'Added sugars in grams: sugar, syrups and honey added in making it, not the sugar naturally in fruit, milk or vegetables' },
    proteinG: { type: 'number', description: 'Protein in grams' },
    sodiumMg: { type: 'number', description: 'Sodium in milligrams' },
    calciumMg: { type: 'number', description: 'Calcium in milligrams' },
    ironMg: { type: 'number', description: 'Iron in milligrams' },
    potassiumMg: { type: 'number', description: 'Potassium in milligrams' },
    caffeineMg: { type: 'number', description: 'Caffeine in milligrams' },
    alcoholG: { type: 'number', description: 'Alcohol (ethanol) in grams: about 14 for a 12 oz beer, a 5 oz glass of wine or a 1.5 oz shot of spirits. Zero for anything with no alcohol.' },
    waterMl: { type: 'number', description: 'Water in millilitres' },
  },
  required: ESTIMATE_REQUIRED_KEYS,
};

/** A search turn runs several round trips server-side, so it gets longer than a plain call. */
const WEB_SEARCH_TIMEOUT_MS = 60_000;

/**
 * Reads a description of a meal into nutrition figures to confirm (#2426).
 *
 * **Brand lookup is opt-in.** With `aiFeatureConfig.nutritionEstimate.webSearch`
 * on (off by default, billed per search), the request carries Anthropic's
 * server-side web search so a named chain or brand is read off its published
 * page rather than recalled. The result is unchanged in kind: still
 * `estimated`, still confirmed on screen, with `basis: 'published'` and the
 * source in `attribution`.
 *
 * **The case no database answers.** FoodData Central holds branded packaged
 * goods and Open Food Facts holds barcodes; neither holds menus, and eating
 * out is a large share of what anybody needs to log. A model knows roughly
 * what is in a cheeseburger and often knows what a specific chain publishes.
 *
 * **It proposes and stops.** Nothing is written from what this returns until a
 * person confirms it on screen, which is not a nicety: `docs/arch/health-data.md`
 * licenses dietary figures on the argument that one "exists at all only because
 * a person entered it", and an estimate stored unconfirmed breaks exactly that.
 * `readNutritionEstimate` marks every result `estimated` for its whole life.
 *
 * **The model states its own claim rather than having one assumed for it.** A
 * chain's published figures and a guess at a pub burger are different things to
 * put in front of somebody, so `basis` and `confidence` come back in the schema
 * and `describeEstimate` renders them. Asking for them is also what stops the
 * model from quietly presenting the second as the first.
 *
 * **It may ask, and it may not advise.** One or two questions where the answer
 * moves the figures a lot, and no opinion about the food whatsoever — the
 * system prompt says so and `nutritionEstimate.test.ts` asserts the copy on
 * this side of it never slips.
 *
 * **No demo-mode gate, and that was checked rather than assumed.** Neither half
 * of the CLAUDE.md rule applies: nothing here writes fiction somewhere the user
 * can see with the app closed, and no real queue is drained into a database
 * about to be thrown away — the entry this leads to is written through
 * `addEntry`, which lands in whichever database is live. That matches every
 * other feature in this file, none of which is gated either, and it is the same
 * reasoning `onDeviceModel.ts` sets out for its own absent gate. Recorded here
 * so a later reader doesn't add one on the assumption it was forgotten.
 *
 * No `ON_DEVICE_ENGINE` entry, so `routeForFeature` answers `'claude'` or
 * `'unavailable'` and the caller must not render an entry point for the
 * second. This is world knowledge plus judgment, which `aiRouting.ts` rules
 * out for the on-device model on a criterion it calls a measurement rather
 * than a judgement call, and the ~4k shared window would not hold it anyway.
 *
 * **It's also asked to split the total across whatever it named**, when the
 * description names more than one thing — see `NutritionEstimate.breakdown`.
 * A total is one figure to trust or not; the pieces it's made of are each
 * something a person can actually eyeball against what they know.
 *
 * **`context` is the user's own figures, and it is for the meal that is not
 * any one of them.** A description that simply names a food already logged,
 * already scanned or already saved never reaches this call: `foodRecall.ts`
 * offers that food first and hands its stored panel back whole, keeping the
 * source it was recorded under. What is left over is composition — "half my
 * chili recipe with rice" — where the parts are known and the whole is not,
 * and where reasoning from the real figures beats recalling generic ones for
 * the same dish. The result is still marked `estimated`, for the reason
 * `EstimateBasis` sets out at length; `basis: 'own'` is what lets the sentence
 * beside it say where the numbers came from.
 *
 * The extra instructions and the third `basis` value are added to the request
 * only when something was actually offered, and `readNutritionEstimate` is
 * told whether anything was, so a reply claiming `own` against an empty
 * context is demoted rather than believed.
 */
export async function estimateMealNutrition(
  description: string,
  context: readonly EstimateContextFood[] = [],
  /**
   * A photo of the plate, taken from the add sheet's "Photograph your meal".
   * It rides every ask, re-asks included, so an answer refines the meal in the
   * photo rather than a description of it. The same switch as a typed
   * estimate: it is one feature, asked in two ways.
   */
  photo?: RecipeImage,
): Promise<NutritionEstimate> {
  const { apiKey, model } = requireFeature('nutritionEstimate');

  // Capped at the refined length rather than the description's own: the
  // answers ride on the end of it (`refineDescription`).
  const asked = description.trim().slice(0, ESTIMATE_REQUEST_MAX_LENGTH);
  if (!asked && !photo) throw new Error('No estimate returned');

  // Named foods with their figures, for a description that refers to one of
  // them — "half my chili recipe with rice" is the case, and it is the one
  // `foodRecall` cannot answer because no single stored food is what was
  // eaten. The keys are the schema's own, so they need no explaining.
  const offered = context.slice(0, MAX_CONTEXT_FOODS);
  const known = offered
    .map(food => `- "${food.label}" (${food.quantity}): ${JSON.stringify(food.amounts)}`)
    .join('\n');

  const useWebSearch = !!useSettingsStore.getState().aiFeatureConfig.nutritionEstimate.webSearch;

  const ask = (search: boolean) => callAnthropic({
    // The reply is one block of figures for the total plus one per component
    // in the breakdown, each about 300 tokens, so a meal of several items
    // (fried tofu, popcorn with butter, soft serve) outgrew 2000 and came back
    // cut off. A short meal still stops far below the cap.
    max_tokens: search ? 8000 : 6000,
    system: [
      'You estimate what one described meal contains, for somebody writing it down in a food diary.',
      ...(search ? [
        'You may search the web, but only when the description names a specific chain, restaurant or packaged brand whose published nutrition you are not sure of. Prefer the brand\'s own nutrition page. Do not search for a generic dish. When you find figures, use them, set basis to "published" and name the source in attribution. When the search finds nothing usable, estimate as usual with basis "typical". Always finish by calling estimate_meal.',
      ] : []),
      ...(photo ? [
        'A photo of the meal is attached. Work out what is on the plate from it, and judge the portion from the photo, using the plate, the cutlery, a hand or packaging for scale. Words given beside the photo outrank it about what the food is.',
        'Say the portion you judged in quantity as plainly as for a described meal. When the photo cannot settle something that would move the figures a lot (a dressing, what is under a sauce, what a drink is), ask about it.',
        'If the photo shows no food, still call the tool, with an empty label and no amounts.',
      ] : []),
      'Give figures for the whole thing described, as one helping. Do not give per-100g figures.',
      'A line reading "Amount eaten: ..." is the amount the person actually had. Base every figure on exactly that amount and state it in quantity.',
      'Give a figure for every nutrient in the schema, saturated fat, trans fat, cholesterol, added sugars and sodium included. Every one is required: when you are unsure, give your best approximation for a typical version of the food rather than leaving it out. A zero reads as a statement that the food contains essentially none, so use it only when that is true.',
      'When the description names more than one component (separate foods, or an item plus a side), also split the total across a breakdown array, one entry per component named. Each entry states every nutrient for that component, same rule as the total, and for every nutrient the entries must add up to the total. Work the total out from the components rather than the other way round. Skip the breakdown entirely for a single named item, or when you cannot split it sensibly.',
      'Set basis to "published" only when you are recalling figures a specific chain or manufacturer publishes, and name them in attribution. Otherwise set it to "typical" and leave attribution empty.',
      ...(offered.length > 0 ? [
        'You may be given figures the user already has, for foods they have logged before, packages in their kitchen, and recipes they have saved. When the description refers to one of them, reason from those figures rather than recalling generic ones for the same food, including when only part of it was eaten or it was eaten alongside something else.',
        'Set basis to "own" when the figures you return lean on those records, and leave attribution empty for it: they are the user\'s own records rather than anything a manufacturer publishes. Use "published" or "typical" as usual for a meal the records say nothing about.',
        'Do not comment on the records themselves, and do not correct them. They are what the user has measured.',
      ] : []),
      'Set confidence honestly. A named chain item you know is high; a common dish described plainly is medium; anything vague is low.',
      'You may ask at most two questions, and only where the answer would move the figures a lot: the size, whether a side was regular or large, whether a dressing or sauce was on it. Each question needs at least two options to tap. Ask nothing if the description already settles it.',
      'Never comment on the food. No opinion about whether the meal was heavy, healthy, large or small, no suggestion about what to eat instead or later, and no advice of any kind. Return numbers and nothing else.',
    ].join('\n'),
    tools: [{
      name: 'estimate_meal',
      description: 'Estimate the nutrition of one described meal',
      input_schema: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'What to call this in a food diary, e.g. "Cheeseburger and fries, Five Guys"' },
          quantity: { type: 'string', description: 'The amount these figures are for. Always a concrete, checkable amount: a weight or volume, plus a household measure where one fits, e.g. "150 g (about 1/3 block)" or "1 burger and a regular fries (about 450 g)". Never a bare "1 serving". Keep it to one short phrase: never list the components or their calories here, the breakdown carries those. When the description states an amount, use exactly that.' },
          amounts: ESTIMATE_AMOUNTS_SCHEMA,
          basis: {
            type: 'string',
            enum: offered.length > 0 ? ['published', 'typical', 'own'] : ['published', 'typical'],
            description: 'Where the figures come from',
          },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'], description: 'How sure you are' },
          attribution: { type: 'string', description: 'Who publishes them, for basis "published". Empty otherwise.' },
          questions: {
            type: 'array',
            description: `At most ${MAX_ESTIMATE_QUESTIONS} questions, each with at least two options. Empty when the description settles it.`,
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
              },
              required: ['prompt', 'options'],
            },
          },
          breakdown: {
            type: 'array',
            description: 'The total split across the components named in the description, one entry per component. Omit entirely for a single named item, or when it cannot be split sensibly.',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', description: 'The component in your own words, e.g. "salted butter"' },
                amounts: ESTIMATE_AMOUNTS_SCHEMA,
              },
              required: ['label', 'amounts'],
            },
          },
        },
        required: ['label', 'quantity', 'amounts', 'basis', 'confidence'],
      },
    }, ...(search ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2 }] : [])],
    // Forcing the tool would stop the model searching first, so a search run
    // lets it choose and the prompt tells it to finish on estimate_meal.
    tool_choice: search ? { type: 'auto' } : { type: 'tool', name: 'estimate_meal' },
    messages: [{
      role: 'user',
      content: (() => {
        const text = known
          ? `The meal:\n${asked || 'The one in the photo.'}\n\nFigures the user already has:\n${known}`
          : `The meal:\n${asked || 'The one in the photo.'}`;
        return photo
          ? [
            { type: 'image', source: { type: 'base64', media_type: photo.mediaType, data: photo.base64 } },
            { type: 'text', text },
          ]
          : text;
      })(),
    }],
  }, apiKey, model, search ? WEB_SEARCH_TIMEOUT_MS : photo ? IMAGE_REQUEST_TIMEOUT_MS : undefined);

  const estimateCall = (data: AnthropicResponse | null) =>
    data?.content?.find(c => c.type === 'tool_use' && c.name === 'estimate_meal');

  let toolUse: ReturnType<typeof estimateCall>;
  if (useWebSearch) {
    // Search is a bonus, never a reason to lose the estimate: a failed search
    // request, a turn that paused mid-search or one that ended without calling
    // the tool all fall back to the plain forced call.
    toolUse = estimateCall(await ask(true).catch(() => null));
    if (!toolUse) toolUse = estimateCall(await ask(false));
  } else {
    toolUse = estimateCall(await ask(false));
  }
  const estimate = readNutritionEstimate(
    toolUse?.input as RawNutritionEstimate | undefined,
    offered.length > 0,
  );
  // A reply with no figures or no name is refused rather than repaired: an
  // entry nobody could identify, or one carrying no numbers, is worse than
  // telling somebody the description could not be read. A photo says so in
  // its own words, since there was no description to fault.
  if (!estimate) throw new Error(photo && !asked ? 'No food in the photo' : 'No estimate returned');
  return estimate;
}

/** Longest ingredient line this will send, matching a recipe line's own generous cap. */
const RECIPE_ESTIMATE_LINE_MAX_LENGTH = 160;
/** More lines than this and the request is trimmed rather than refused — see `estimateRecipeNutrition`. */
const MAX_RECIPE_ESTIMATE_LINES = 60;

/**
 * Estimates what a whole recipe contains, from its title and ingredient
 * list, for the case `recipeNutrition.ts` correctly declines to total: too
 * many lines with no catalog figures behind them yet. See
 * `recipeNutritionEstimate.ts` for what this may and may not claim — in
 * particular, that it is a proposal shown in the sheet and never written
 * anywhere.
 *
 * `ingredientLines` is the caller's own resolved reading (`NutritionLine`'s
 * `quantity`/`name`/`prep`, already flattened through components and swaps
 * and with staples and excluded lines dropped) rather than the recipe's raw
 * `ingredients`, so the model sees exactly the dish `RecipeNutritionSheet` is
 * asking about rather than re-deriving it.
 */
export async function estimateRecipeNutrition(
  title: string,
  servings: number | null,
  ingredientLines: readonly string[],
): Promise<RecipeNutritionEstimate> {
  const { apiKey, model } = requireFeature('recipeNutritionEstimate');

  const lines = ingredientLines
    .map(line => line.trim().slice(0, RECIPE_ESTIMATE_LINE_MAX_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_RECIPE_ESTIMATE_LINES);
  if (lines.length === 0) throw new Error('No estimate returned');

  const servingsLine = servings
    ? `It makes ${servings} serving${servings === 1 ? '' : 's'}.`
    : "It doesn't say how many servings it makes.";

  const data = await callAnthropic({
    max_tokens: 900,
    system: [
      'You estimate what a whole home-cooked recipe contains, from its ingredient list, for someone whose own grocery data can\'t total it yet.',
      'Give figures for the whole recipe as written — every ingredient line, at the quantity given — not per serving and not per 100g.',
      'Account for cooking loss and waste where it plainly matters: a marinade mostly poured off, water that boils away, a peel or bone that isn\'t eaten. Otherwise assume the ingredients as listed are what ends up in the dish.',
      'Give a figure for every nutrient in the schema, saturated fat, trans fat, cholesterol, added sugars and sodium included. Every one is required: when you are unsure, give your best approximation rather than leaving it out. A zero reads as a statement that the dish contains essentially none, so use it only when that is true.',
      'Set confidence honestly. A short list of plain, easily-quantified ingredients is high; a long or vaguely-quantified list ("a handful of", "to taste") is low.',
      'Never comment on the dish. No opinion about whether it\'s healthy, heavy, large or small, no suggestion about what to change, and no advice of any kind. Return numbers and nothing else.',
    ].join('\n'),
    tools: [{
      name: 'estimate_recipe',
      description: 'Estimate the nutrition of a whole recipe from its ingredient list',
      input_schema: {
        type: 'object',
        properties: {
          amounts: ESTIMATE_AMOUNTS_SCHEMA,
          confidence: { type: 'string', enum: ['high', 'medium', 'low'], description: 'How sure you are' },
        },
        required: ['amounts', 'confidence'],
      },
    }],
    tool_choice: { type: 'tool', name: 'estimate_recipe' },
    messages: [{
      role: 'user',
      content: `${title.trim().slice(0, TITLE_MAX_LENGTH) || 'This recipe'}. ${servingsLine}\n\nIngredients:\n${lines.map(l => `- ${l}`).join('\n')}`,
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const estimate = readRecipeNutritionEstimate(toolUse?.input as RawRecipeNutritionEstimate | undefined);
  if (!estimate) throw new Error('No estimate returned');
  return estimate;
}

/**
 * Whether `estimateRecipeNutrition` is worth offering right now — the same
 * two checks `requireFeature('recipeNutritionEstimate')` makes, surfaced so
 * `RecipeNutritionSheet` can decide whether to show the button at all rather
 * than offering one that will only throw "AI feature disabled" or "no API
 * key" at the person who taps it.
 */
export function recipeNutritionEstimateAvailable(): boolean {
  const { anthropicApiKey, aiFeatureConfig } = useSettingsStore.getState();
  return aiFeatureConfig.recipeNutritionEstimate.enabled && !!anthropicApiKey;
}

/** Whichever basis a column's own heading could state, plus "no heading". */
const LABEL_BASIS_VALUES = ['per100g', 'per100ml', 'perServing', ''] as const;

/**
 * Whether `readLabelPhotoWithAi` is worth calling right now — the same two
 * checks `requireFeature('nutritionLabelPhoto')` makes, surfaced so
 * `NutritionPanelSheet` can decide *before* taking a photo whether there's a
 * fallback to try, rather than attempting one and translating "AI feature
 * disabled" into a message that would puzzle the far larger set of people who
 * have never configured an API key at all. See the doc comment on
 * `readLabelPhotoWithAi` for why that distinction matters here.
 */
export function nutritionLabelPhotoAiAvailable(): boolean {
  const { anthropicApiKey, aiFeatureConfig } = useSettingsStore.getState();
  return aiFeatureConfig.nutritionLabelPhoto.enabled && !!anthropicApiKey;
}

/**
 * Reads a photographed nutrition panel that on-device Vision could not turn
 * into a reading — a curved tub, a steep angle, glare on the plastic wrap.
 * `labelOcr.ts` already handles the panel Vision *can* transcribe; this is
 * for the photos it can't, called only once that path has already returned
 * null (see `NutritionPanelSheet.handlePhoto`).
 *
 * **It transcribes; it does not compute.** Every figure the model returns is
 * the printed text, value and unit together, exactly as the label states it
 * ("7g", "490mg", "<0.5g") — never a number it has converted or derived from
 * a percentage. `amountFromPrintedText` (`labelOcr.ts`) does the actual unit
 * and salt arithmetic, the same tested function an on-device read goes
 * through, for the reason that file's own doc comment gives at the top: a
 * second opinion about units living in a second file is how a figure ends up
 * wrong by a factor nobody notices.
 *
 * Null means "not a panel, or nothing legible" — the same contract
 * `readNutritionLabel` has, so the caller can treat either engine's failure
 * identically. A request failure (no key, the feature switched off, a
 * network error) throws instead, same as every other extractor in this file;
 * `nutritionLabelPhotoAiAvailable` above is what keeps the first two of those
 * from ever being reached from the sheet.
 */
export async function readLabelPhotoWithAi(image: RecipeImage): Promise<LabelReading | null> {
  const { apiKey, model } = requireFeature('nutritionLabelPhoto');
  if (!image.base64) return null;

  const prompt = [
    'This is a photo of a printed nutrition facts panel. It may be on a curved or angled surface, or have glare or reflections across part of it — read through that the way you would hold the package up to the light yourself.',
    'Give each nutrient\'s figure exactly as printed, value and unit together ("7g", "490mg", "<0.5g") — do not convert a unit or compute a figure from a percentage. Leave a field empty if the panel does not print that nutrient at all; only write a figure for one the panel actually states, including one it states as zero.',
    'A panel sometimes prints more than one column of figures side by side, typically "per 100g" and "per serving". Read every column it prints, left to right, and give what that column\'s own heading states — per100g, per100ml, or perServing. Leave a column\'s basis empty only when the panel genuinely does not head it.',
    'The serving line, when printed, states a size ("2 cookies", "1 oz (28g)") — give it verbatim in servingText, and the gram weight separately in servingGrams if it states one in parentheses.',
    'Ignore the %DV column entirely; it is not a figure to report. Ignore "Calories from Fat" — this app has no field for it. Read "Trans Fat", "Cholesterol" and the "Includes Ng Added Sugars" line into their own fields, never into total fat or total sugars.',
    'Read every vitamin and mineral row too, as printed, in the amount column and never the %DV one: calcium, iron, potassium, vitamins A, C, D, E and K, the B vitamins, folate, biotin, magnesium, zinc and the rest. Give the amount with its unit. If a row is printed only in IU, leave it empty rather than converting it: this app does not convert IU.',
    'If the photo does not show a nutrition panel at all, or is too illegible to make out real figures, return an empty columns array rather than guessing.',
  ].join('\n\n');

  const nutrientProperties = Object.fromEntries(PRINTED_NUTRIENT_KEYS.map(key => [key, {
    type: 'string',
    description: `${NUTRIENT_LABEL[key].label}, exactly as printed with its unit. Empty string if the panel does not print this nutrient.`,
  }]));

  const data = await callAnthropic({
    max_tokens: 1500,
    tools: [{
      name: 'read_nutrition_label',
      description: 'Read a photographed nutrition facts panel into its printed figures',
      input_schema: {
        type: 'object',
        properties: {
          servingText: {
            type: 'string',
            description: 'The serving size exactly as printed, e.g. "2 cookies (30g)". Empty string if not printed.',
          },
          servingGrams: {
            type: 'string',
            description: 'The gram weight the serving line states in parentheses, digits only, e.g. "30". Empty string if none is stated.',
          },
          columns: {
            type: 'array',
            description: 'One entry per value column the panel prints, left to right. Empty array if this is not a readable nutrition panel.',
            items: {
              type: 'object',
              properties: {
                basis: {
                  type: 'string',
                  enum: [...LABEL_BASIS_VALUES],
                  description: 'What this column\'s own heading states. Empty string if the column has no stated heading.',
                },
                ...nutrientProperties,
                salt: {
                  type: 'string',
                  description: 'The salt figure, exactly as printed with its unit, for a panel that states salt rather than sodium. Empty string otherwise.',
                },
              },
              required: [...PRINTED_NUTRIENT_KEYS],
            },
          },
        },
        required: ['columns'],
      },
    }],
    tool_choice: { type: 'tool', name: 'read_nutrition_label' },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } },
        { type: 'text', text: prompt },
      ],
    }],
  }, apiKey, model, IMAGE_REQUEST_TIMEOUT_MS);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  const input = toolUse?.input as {
    servingText?: unknown; servingGrams?: unknown; columns?: unknown;
  } | undefined;
  if (!input || !Array.isArray(input.columns)) return null;

  const columns: LabelColumn[] = [];
  for (const raw of input.columns) {
    if (!raw || typeof raw !== 'object') continue;
    const fields = raw as Record<string, unknown>;

    const amounts: Partial<Record<NutrientKey, number>> = {};
    for (const key of PRINTED_NUTRIENT_KEYS) {
      const printed = fields[key];
      if (typeof printed !== 'string') continue;
      const amount = amountFromPrintedText(key, printed);
      if (amount !== null) amounts[key] = amount;
    }
    // Salt fills sodium only when the panel didn't already print sodium
    // directly — same "first reading wins" rule readNutritionLabel applies.
    if (typeof fields.salt === 'string' && amounts.sodiumMg === undefined) {
      const sodiumFromSalt = amountFromPrintedText('salt', fields.salt);
      if (sodiumFromSalt !== null) amounts.sodiumMg = sodiumFromSalt;
    }
    if (Object.keys(amounts).length === 0) continue;

    const basis = typeof fields.basis === 'string'
      && (LABEL_BASIS_VALUES as readonly string[]).includes(fields.basis)
      && fields.basis !== ''
      ? fields.basis as LabelColumn['basis']
      : null;
    columns.push({ basis, amounts });
  }
  if (columns.length === 0) return null;

  const servingText = typeof input.servingText === 'string' && input.servingText.trim()
    ? input.servingText.trim().slice(0, 200)
    : null;
  const servingGramsRaw = typeof input.servingGrams === 'string' ? Number(input.servingGrams.trim()) : NaN;
  const servingGrams = Number.isFinite(servingGramsRaw) && servingGramsRaw > 0 ? servingGramsRaw : null;

  return { servingText, servingGrams, columns };
}

/** Roughly how long one set takes before its rest, for fitting a described length. */
const SECONDS_PER_SET = 40;

export interface DraftWorkoutOptions {
  /** Every exercise on offer, built-in ones included (`activeExercises`): what a named lift is spelled from, and what Claude picks from when asked to. */
  exerciseNames: readonly string[];
  /** The names among them the gym being trained at can't do, so none of them is picked. Empty with no gym. */
  unavailable: readonly string[];
  /** The person's default rest, which is what a described length ("20 minutes") is divided by. */
  restSeconds: number;
  /** The unit a weight with none stated is in, said to the model so it doesn't guess from the numbers. */
  unit: 'kg' | 'lb';
  /** The logical day, for "yesterday" and "last Tuesday". Never the calendar date: the day starts at `dayResetTime`. */
  today: string;
  /** The person's routines and newest workouts (`describeContext`), for a description that leans on them ("my usual workout"). */
  context: DescribeContext;
  /** Names already in the workout or routine being added to, so "another leg exercise" isn't answered with one it has (the store skips repeats). */
  alreadyIn?: readonly string[];
}

const MAX_DRAFT_EXERCISE_NAMES = 1500;

/**
 * Reads a description of a routine, or of a workout the person did, into a
 * `WorkoutDraft` (`src/utils/workoutDraft.ts`), which the sheet shows for
 * confirming before anything is saved.
 *
 * No `ON_DEVICE_ENGINE` entry, so `routeForFeature` answers `'claude'` or
 * `'unavailable'` and the Describe button isn't rendered for the second. The
 * library's names are context and the reply is structured, which is more than
 * Apple's shared ~4k window holds.
 *
 * The model answers with names, never ids: an id it invented would point at
 * nothing or at the wrong exercise, so `matchExerciseName` settles every name
 * afterward, in code. It is asked not to supply a number the description
 * didn't state, and the reader keeps nothing it can't range-check. A routine
 * (and adding to a workout) may ask to be filled out ("and some other upper
 * body stuff", "about 20 minutes"), and then it picks exercises and how many
 * sets; a record of a workout that happened never does.
 */
export async function draftWorkoutFromText(
  description: string,
  mode: 'routine' | 'log',
  options: DraftWorkoutOptions,
): Promise<WorkoutDraft> {
  const { apiKey, model } = requireFeature('workoutDraft');
  const asked = description.trim().slice(0, DESCRIBE_MAX_LENGTH);
  if (!asked) throw new Error('No answer returned');

  const names = [...new Set(options.exerciseNames)].sort().slice(0, MAX_DRAFT_EXERCISE_NAMES);

  const setSchema = {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['warmup', 'working', 'drop', 'amrap'], description: 'warmup: a lighter set before the work. working: the usual set. drop: a lighter set straight after a heavy one. amrap: as many reps as possible, to failure.' },
      reps: { type: 'integer', description: 'Reps, or the bottom of a rep range. Leave out when the description gave none.' },
      repsMax: { type: 'integer', description: 'The top of a rep range, only when the description gave one ("8-12"). Leave out for a single number.' },
      weight: { type: 'number', description: 'The load, in the unit given in weightUnit. Leave out when none was stated or the exercise is bodyweight.' },
      weightUnit: { type: 'string', enum: ['kg', 'lb'], description: 'The unit the description used for this weight. Leave out when it named none.' },
      durationSeconds: { type: 'integer', description: 'For a held or timed set, in seconds.' },
      distanceM: { type: 'number', description: 'For a distance set, in meters. Convert kilometers and miles.' },
      rpe: { type: 'number', description: 'Only when the description gave an RPE or reps in reserve ("RPE 8"; 2 in reserve is RPE 8).' },
    },
  };

  const data = await callAnthropic({
    max_tokens: 3000,
    system: [
      mode === 'routine'
        ? 'You turn a description of a workout routine into a structured plan. It is a plan for later, so ignore any date.'
        : 'You turn a description of a workout somebody already did into a structured record of it.',
      'Write one entry in sets for every set, so "3x5" is three entries, and a warm-up the description names is its own entry with kind warmup.',
      'Never supply a weight, rep count, rest or RPE the description did not state: leave it out rather than estimating it. The description gives the weights in ' + options.unit + ' unless it names the other.',
      'Name each exercise with the spelling in the library list when one clearly is that exercise ("DB incline press" is "Incline dumbbell press"). When none is, use the description\'s own words. Never make an exercise up, and never guess at a different lift to fit the list.',
      'The person may describe it by what they usually do ("my normal workout but only upper body", "push day without dips"). Read that against their routines and recent workouts, given after the description: pick the exercises that fit, and take their sets, reps and weights from there, written as the list writes them. Those numbers count as stated. Only when nothing there fits, return no exercises.',
      'Put anything in the description that is not a lift into notes, in the person\'s own words ("finish with abs", "felt strong"). Do not drop it and do not turn it into an exercise unless it names a lift with sets.',
      ...(mode === 'routine' ? [
        'Usually the description is the whole workout and you add no exercise to it. When it asks you to fill it out ("and some other upper body stuff", "a couple more for legs", "a 20 minute workout", "a push day"), keep every exercise it names and choose the rest yourself, only from the library list, favoring ones in their routines and recent workouts. Never choose one listed as not possible at their gym. For an exercise you chose, and for a named one with no set count, write as many sets entries as fit, with reps and weight only where their routines or recent workouts show them.',
        `When it gives a length, choose enough exercises and sets to fill it: a set and its rest take about ${SECONDS_PER_SET + options.restSeconds} seconds, so 10 minutes is about ${Math.max(1, Math.round(600 / (SECONDS_PER_SET + options.restSeconds)))} sets in all, counting the exercises it named.`,
        'restSeconds is the rest after each set of that exercise, only when the description gave one ("rest 2 min on the big lifts" applies to the big lifts it names). Set supersetWithPrevious when the description pairs an exercise with the one before it ("supersetted with"). Set warmupRamp only when it asks for a ramp or "work up to" without naming the warm-up sets. Set progression only when the description names a scheme: double progression is a rep range to top out then add weight, linear is adding weight every workout, percent is a percent of a max, rpe is going by how hard it felt.',
      ] : [
        `Today is ${options.today}. Give date as YYYY-MM-DD only when the description says when ("yesterday", "last Tuesday", "March 3"). Leave it out for today. Give time as HH:MM in 24-hour time only when stated. durationMinutes only when stated.`,
        'This is a record of what happened, so leave out progression, warmupRamp and restSeconds, and use reps for the reps done.',
      ]),
      ...(options.alreadyIn && options.alreadyIn.length > 0 ? [
        'The description is being added to a workout that already has some exercises, listed after it. Never return one of those: "another leg exercise" means one that is not in that list. Return no exercises rather than repeat one.',
      ] : []),
      'Always finish by calling draft_workout.',
    ].join('\n'),
    tools: [{
      name: 'draft_workout',
      description: 'Return the structured workout',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'A short name for it ("Push day"), from the description. Leave out when it has none.' },
          notes: { type: 'string', description: 'Anything that was not a lift, in the person\'s words.' },
          date: { type: 'string', description: 'YYYY-MM-DD. Only for a workout already done, and only when the description said when.' },
          time: { type: 'string', description: 'HH:MM, 24-hour. Only when the description gave a time.' },
          durationMinutes: { type: 'integer' },
          exercises: {
            type: 'array',
            description: 'In the order given.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                sets: { type: 'array', items: setSchema },
                restSeconds: { type: 'integer' },
                supersetWithPrevious: { type: 'boolean' },
                progression: { type: 'string', enum: ['double', 'linear', 'percent', 'rpe'] },
                warmupRamp: { type: 'boolean' },
              },
              required: ['name', 'sets'],
            },
          },
        },
        required: ['exercises'],
      },
    }],
    tool_choice: { type: 'tool', name: 'draft_workout' },
    messages: [{
      role: 'user',
      content: [
        `Description:\n${asked}`,
        names.length > 0 ? `The person's exercise library:\n${names.join('; ')}` : '',
        options.alreadyIn && options.alreadyIn.length > 0 ? `Already in it:\n${options.alreadyIn.join('; ')}` : '',
        mode === 'routine' && options.unavailable.length > 0 ? `Not possible at their gym:\n${options.unavailable.join('; ')}` : '',
        options.context.routines.length > 0 ? `Their routines:\n${options.context.routines.join('\n')}` : '',
        options.context.workouts.length > 0 ? `Their recent workouts, newest first:\n${options.context.workouts.join('\n')}` : '',
      ].filter(Boolean).join('\n\n'),
    }],
  }, apiKey, model);

  const toolUse = data.content?.find(c => c.type === 'tool_use');
  return readWorkoutDraft(toolUse?.input);
}
