/**
 * Tests for src/services/aiSuggestions.ts.
 *
 * All network calls are intercepted via a jest.spyOn on global.fetch —
 * no real API tokens are used or required.
 */

import {
  suggestTemplateItems,
  suggestProjectTasks,
  suggestGroceryAisles,
  suggestRecipeGroceries,
  extractRecipe,
  extractCalendarEvents,
  extractTasks,
  parseExtractedTasks,
  extractReceipt,
  suggestMealIdeas,
  draftMealRecipe,
  suggestSubstitutes,
  suggestSubtasks,
  describeAIError,
  forgetToolChoiceRefusals,
  readLabelPhotoWithAi,
  nutritionLabelPhotoAiAvailable,
  estimateRecipeNutrition,
  recipeNutritionEstimateAvailable,
  estimateMealNutrition,
  draftWorkoutFromText,
} from '../services/aiSuggestions';
import { logError } from '../utils/errorLog';
import { MAX_MEAL_IDEAS } from '../utils/mealIdeas';
import { LEFTOVER_KEEP_DAYS_MAX, RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH, type Task } from '../types';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const TEST_AI_FEATURE_CONFIG = {
  templateSuggestions: { enabled: true, model: 'claude-haiku-5-5' },
  projectTaskSuggestions: { enabled: true, model: 'claude-haiku-5-5' },
  groceryAisles: { enabled: true, model: 'claude-haiku-5-5' },
  recipeExtraction: { enabled: true, model: 'claude-haiku-5-5' },
  mealIdeas: { enabled: true, model: 'claude-haiku-5-5' },
  substitutes: { enabled: true, model: 'claude-haiku-5-5' },
  receiptImport: { enabled: true, model: 'claude-sonnet-5-6' },
  calendarImport: { enabled: true, model: 'claude-sonnet-5-6' },
  taskImport: { enabled: true, model: 'claude-sonnet-5-6' },
  nutritionLabelPhoto: { enabled: true, model: 'claude-sonnet-5-6' },
  recipeNutritionEstimate: { enabled: true, model: 'claude-sonnet-5-6' },
  nutritionEstimate: { enabled: true, model: 'claude-sonnet-5-6' } as { enabled: boolean; model: string; webSearch?: boolean },
  taskBreakdown: { enabled: true, model: 'claude-haiku-5-5' },
  workoutDraft: { enabled: true, model: 'claude-haiku-5-5' },
};

/**
 * Mutable so the routing tests at the bottom can take the key away — every
 * other test in this file wants the default, which is "has a key", and gets it
 * from the `beforeEach` reset below.
 */
let mockSettings: {
  anthropicApiKey: string;
  aiFeatureConfig: typeof TEST_AI_FEATURE_CONFIG;
  onDeviceAiEnabled: boolean;
  dayResetTime: string;
};

const resetMockSettings = () => {
  mockSettings = {
    anthropicApiKey: 'test-key-does-not-hit-network',
    aiFeatureConfig: JSON.parse(JSON.stringify(TEST_AI_FEATURE_CONFIG)),
    onDeviceAiEnabled: true,
    // extractCalendarEvents tells the model today's logical date.
    dayResetTime: '00:00',
  };
};
resetMockSettings();

jest.mock('../utils/errorLog', () => ({ logError: jest.fn() }));
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => mockSettings,
  },
}));

const mockOnDeviceAvailable = jest.fn(() => false);
const mockGenerateOnDevice = jest.fn();

jest.mock('todo-foundation-models', () => ({
  isOnDeviceModelAvailable: () => mockOnDeviceAvailable(),
  onDeviceModelAvailability: () => (mockOnDeviceAvailable() ? 'available' : 'unavailable'),
  generateOnDevice: (prompt: string, schema: unknown) => mockGenerateOnDevice(prompt, schema),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal Task object. */
const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'task-1',
  title: 'Test Task',
  notes: '',
  completed: false,
  completedAt: null,
  missedAt: null,
  autoScheduledAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  seenAt: null,
  dueDate: null,
  deadline: null,
  deadlineOffsetDays: null,
  deadlineMonthDay: null,
  deferUntil: null,
  timeSegments: [],
  windowStart: null,
  windowEnd: null,
  recurrenceType: 'none',
  recurrenceInterval: 1,
  recurrenceDays: [],
  recurrenceMonthDay: null,
  recurrenceMonth: null,
  recurrenceWeekOrdinal: null,
  recurrenceAnchorDay: null,
  recurrenceAnchorDate: null,
  recurrenceEndDate: null,
  recurrenceCount: null,
  recurrenceFromCompletion: false,
  supplyCount: null,
  supplyUnit: null,
  supplyRefillCount: null,
  supplyReorderAt: 1,
  supplyLeadDays: null,
  supplyDeclinedAtCount: null,
  supplyGroceryItemId: null,
  targetCount: null,
  targetUnit: null,
  allowOvershoot: false,
  quotaIntervalMinutes: null,
  quotaReminders: false,
  quotaCountdownSeconds: null,
  quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false,
  quotaPeriod: 'day',
  rotationEnabled: false,
  rotationItems: [],
  rotationLog: [],
  rotationPeriodStart: null,
  rotationLastDone: {},
  rotationPlan: null,
  progressCount: 0,
  tags: [],
  category: null,
  sortOrder: 1,
  pinned: false,
  pinnedOrder: 0,
  postponeCount: 0,
  postponeMuted: false,
  driftingSince: null,
  priority: 0,
  effort: 0,
  estimatedMinutes: null,
  streakCount: 0,
  streakDate: null,
  previousStreakCount: 0,
  previousStreakDate: null,
  priorBestStreak: 0,
  polarity: 'positive',
  slipCount: 0,
  slipDate: null,
  penaltyMinutes: null,
  penaltyCutoffTime: null,
  penaltyFiredAt: null,
  penaltyCreditedAt: null,
  gatesApps: false,
  showStreak: false,
  streakRequiresWindow: false, streakCountsUnits: false, coinsPerTap: false,
  parentId: null,
  groupId: null,
  projectId: null,
  reminderTime: null,
  reminderKind: 'notification',
  reminderOffsetDays: null, reminderTracksVisibility: false, reminderTimeAnchor: 'wallClock', reminderUtcOffsetMinutes: null,
  chainEnabled: false,
  chainIndex: 0,
  chainItems: [],
  chainStepOnSchedule: false,
  followUpTaskEveryN: null,
  followUpTaskTitle: null,
  followUpTaskDraft: null,
  followUpTaskOneAtATime: false, followUpTaskAtEnd: false,
  followUpTaskTally: 0,
  previousFollowUpTaskTally: 0,
  followUpTaskSourceTitle: null,
  followUpTaskSourceId: null,
  vacationPause: false, excludeFromSuggestions: false,
  timerStartedAt: null,
  timedMinutes: null,
  timerElapsedSeconds: 0,
  healthMetric: null,
  healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null, estimateBeforeTiming: null,
  actualMinutes: null,
  previousOccurrenceId: null,
  seriesId: null,
  seriesMonthDays: [],
  seriesRepeatMonths: 1,
  seriesDefaults: null,
  archived: false,
  archivedAt: null,
  linkUrl: null,
  phoneNumber: null,
  emailAddress: null, location: null,
  blockedById: null,
  waitingOnPersonId: null,
  waitingOnPersonSince: null,
  waitingFollowUpDeclinedAt: null,
  deliverableKind: null,
  deliverableValue: null,
  generatedKind: null,
  generatedSourceId: null,
  deadlineOnCalendar: false,
  calendarEventId: null,
  logCompletionToCalendar: false,
  completionCalendarEventId: null,
  timeBlockEventId: null,
  pendingImport: null,
  backfillDismissedFields: [],
  personIds: [],
  ...overrides,
});

/** Wrap a tool-use payload in the shape the Anthropic API returns. */
const toolUseResponse = (toolName: string, input: Record<string, unknown>) => ({
  content: [{ type: 'tool_use', input }],
});

/** Make fetch resolve once with the given body (default: 200 OK). */
function mockFetchOnce(body: object, status = 200) {
  return jest.spyOn(global, 'fetch').mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as Response);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  resetMockSettings();
  forgetToolChoiceRefusals();
  mockOnDeviceAvailable.mockReturnValue(false);
  mockGenerateOnDevice.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

// ============================================================================
// suggestTemplateItems
// ============================================================================


// ============================================================================
// suggestTemplateItems
// ============================================================================

describe('suggestTemplateItems', () => {
  it('throws when no API key is configured', async () => {
    jest.spyOn(
      require('../store/useSettingsStore').useSettingsStore,
      'getState',
    ).mockReturnValueOnce({ anthropicApiKey: '', aiFeatureConfig: TEST_AI_FEATURE_CONFIG });

    await expect(suggestTemplateItems('Vacation prep', [])).rejects.toThrow('No API key');
  });

  it('throws on a non-OK HTTP response', async () => {
    mockFetchOnce({}, 500);
    await expect(suggestTemplateItems('Vacation prep', [])).rejects.toThrow('API error 500');
  });

  it('logs the body of a refused request, since the status alone does not say why', async () => {
    mockFetchOnce({ error: { message: 'max_tokens: too large for this model' } }, 400);
    await expect(suggestTemplateItems('Vacation prep', [])).rejects.toThrow('API error 400');
    expect(logError).toHaveBeenCalledWith(
      'ai',
      expect.objectContaining({ message: expect.stringContaining('max_tokens: too large') }),
    );
  });

  it('puts the reason of a refused request in the copy the person sees', async () => {
    mockFetchOnce({ error: { message: 'max_tokens: too large for this model.' } }, 400);
    const error = await suggestTemplateItems('Vacation prep', []).catch(e => e);
    expect(describeAIError(error)).toBe(
      'Anthropic rejected the request (max_tokens: too large for this model). Try another model for this feature in Settings.',
    );
  });

  describe('a model that refuses a forced tool_choice', () => {
    const refusal = { error: { type: 'invalid_request_error', message: 'tool_choice: type "tool" and "any" are not supported for this model.' } };
    const bodyAt = (spy: jest.SpyInstance, n: number) =>
      JSON.parse((spy.mock.calls[n][1] as RequestInit).body as string);

    it('asks again with the choice left to the model and the tool named in the prompt', async () => {
      const spy = mockFetchOnce(refusal, 400);
      spy.mockResolvedValueOnce({
        ok: true, status: 200,
        json: () => Promise.resolve(toolUseResponse('suggest_tasks', { tasks: [{ title: 'Pack', notes: '' }] })),
      } as Response);
      await expect(suggestTemplateItems('Vacation prep', [])).resolves.toEqual([{ title: 'Pack', notes: '' }]);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(bodyAt(spy, 0).tool_choice).toEqual({ type: 'tool', name: 'suggest_tasks' });
      expect(bodyAt(spy, 1).tool_choice).toEqual({ type: 'auto' });
      expect(bodyAt(spy, 1).system).toContain('Respond by calling the suggest_tasks tool.');
    });

    it('does not spend the refusal again on the next request to that model', async () => {
      const spy = mockFetchOnce(refusal, 400);
      const ok = () => ({
        ok: true, status: 200,
        json: () => Promise.resolve(toolUseResponse('suggest_tasks', { tasks: [{ title: 'Pack', notes: '' }] })),
      } as Response);
      spy.mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok());
      await suggestTemplateItems('Vacation prep', []);
      await suggestTemplateItems('Vacation prep', []);
      expect(spy).toHaveBeenCalledTimes(3);
      expect(bodyAt(spy, 2).tool_choice).toEqual({ type: 'auto' });
    });

    it('stops after one retry', async () => {
      const spy = mockFetchOnce(refusal, 400);
      spy.mockResolvedValueOnce({
        ok: false, status: 400,
        text: () => Promise.resolve(JSON.stringify(refusal)),
      } as Response);
      await expect(suggestTemplateItems('Vacation prep', [])).rejects.toThrow('API error 400');
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  it('does not log a 401, whose status says everything', async () => {
    (logError as jest.Mock).mockClear();
    mockFetchOnce({}, 401);
    await expect(suggestTemplateItems('Vacation prep', [])).rejects.toThrow('API error 401');
    expect(logError).not.toHaveBeenCalled();
  });

  it('throws when the response contains no tool_use block', async () => {
    mockFetchOnce({ content: [{ type: 'text', text: 'hi' }] });
    await expect(suggestTemplateItems('Vacation prep', [])).rejects.toThrow('No suggestions returned');
  });

  it('returns normalized suggestions from the tool payload', async () => {
    mockFetchOnce(toolUseResponse('suggest_tasks', {
      tasks: [
        { title: '  Pack passport  ', notes: 'Check expiry' },
        { title: 'Stop the mail', notes: '' },
      ],
    }));

    const result = await suggestTemplateItems('Vacation prep', []);
    expect(result).toEqual([
      { title: 'Pack passport', notes: 'Check expiry' },
      { title: 'Stop the mail', notes: '' },
    ]);
  });

  it('drops blank titles', async () => {
    mockFetchOnce(toolUseResponse('suggest_tasks', {
      tasks: [
        { title: '   ', notes: 'nothing' },
        { title: 'Water the plants', notes: '' },
      ],
    }));

    const result = await suggestTemplateItems('Home checklist', []);
    expect(result).toEqual([{ title: 'Water the plants', notes: '' }]);
  });

  it('filters out duplicates of existing items and repeated suggestions (case-insensitively)', async () => {
    mockFetchOnce(toolUseResponse('suggest_tasks', {
      tasks: [
        { title: 'Pack Passport', notes: '' }, // dup of existing
        { title: 'Buy sunscreen', notes: '' },
        { title: 'buy sunscreen', notes: '' }, // dup of prior suggestion
      ],
    }));

    const result = await suggestTemplateItems('Vacation prep', ['pack passport']);
    expect(result).toEqual([{ title: 'Buy sunscreen', notes: '' }]);
  });

  it('passes the template name and existing titles to the model', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(toolUseResponse('suggest_tasks', { tasks: [] })),
    } as Response);

    await suggestTemplateItems('Camping trip', ['Pitch the tent']);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Camping trip');
    expect(content).toContain('Pitch the tent');
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'suggest_tasks' });
  });
});

// ============================================================================
// suggestSubtasks
// ============================================================================

describe('suggestSubtasks', () => {
  it('sends what the person said the task means, framed as outranking the title', async () => {
    const fetchSpy = mockFetchOnce(toolUseResponse('suggest_subtasks', { steps: [{ title: 'Empty the trunk' }] }));

    const result = await suggestSubtasks('Clean bags', '', [], '  the grocery bags in the car  ');

    const content = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string).messages[0].content as string;
    expect(content).toContain('What the person means by this task');
    expect(content).toContain('the grocery bags in the car');
    expect(result).toEqual([{ title: 'Empty the trunk' }]);
  });

  it('leaves the line out when nothing was typed', async () => {
    const fetchSpy = mockFetchOnce(toolUseResponse('suggest_subtasks', { steps: [] }));

    await suggestSubtasks('Clean bags', '', [], '   ');

    const content = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string).messages[0].content as string;
    expect(content).not.toContain('What the person means');
  });

  it('drops a drafted step matching one the person already typed', async () => {
    mockFetchOnce(toolUseResponse('suggest_subtasks', { steps: [{ title: 'wash the totes' }, { title: 'Dry them' }] }));

    const result = await suggestSubtasks('Clean bags', '', ['Wash the totes']);

    expect(result).toEqual([{ title: 'Dry them' }]);
  });
});

// ============================================================================
// suggestProjectTasks
// ============================================================================

describe('suggestProjectTasks', () => {
  it('throws when no API key is configured', async () => {
    jest.spyOn(
      require('../store/useSettingsStore').useSettingsStore,
      'getState',
    ).mockReturnValueOnce({ anthropicApiKey: '', aiFeatureConfig: TEST_AI_FEATURE_CONFIG });

    await expect(suggestProjectTasks('Repaint the hallway', '', [])).rejects.toThrow('No API key');
  });

  it('throws on a non-OK HTTP response', async () => {
    mockFetchOnce({}, 500);
    await expect(suggestProjectTasks('Repaint the hallway', '', [])).rejects.toThrow('API error 500');
  });

  it('throws when the response contains no tool_use block', async () => {
    mockFetchOnce({ content: [{ type: 'text', text: 'hi' }] });
    await expect(suggestProjectTasks('Repaint the hallway', '', [])).rejects.toThrow('No suggestions returned');
  });

  it('returns normalized suggestions from the tool payload', async () => {
    mockFetchOnce(toolUseResponse('suggest_tasks', {
      tasks: [
        { title: '  Buy paint  ', notes: 'Match the trim color' },
        { title: 'Move the furniture', notes: '' },
      ],
    }));

    const result = await suggestProjectTasks('Repaint the hallway', '', []);
    expect(result).toEqual([
      { title: 'Buy paint', notes: 'Match the trim color' },
      { title: 'Move the furniture', notes: '' },
    ]);
  });

  it('drops blank titles', async () => {
    mockFetchOnce(toolUseResponse('suggest_tasks', {
      tasks: [
        { title: '   ', notes: 'nothing' },
        { title: 'Sand the walls', notes: '' },
      ],
    }));

    const result = await suggestProjectTasks('Repaint the hallway', '', []);
    expect(result).toEqual([{ title: 'Sand the walls', notes: '' }]);
  });

  it('filters out duplicates of existing tasks and repeated suggestions (case-insensitively)', async () => {
    mockFetchOnce(toolUseResponse('suggest_tasks', {
      tasks: [
        { title: 'Buy Paint', notes: '' }, // dup of existing
        { title: 'Tape the edges', notes: '' },
        { title: 'tape the edges', notes: '' }, // dup of prior suggestion
      ],
    }));

    const result = await suggestProjectTasks('Repaint the hallway', '', ['buy paint']);
    expect(result).toEqual([{ title: 'Tape the edges', notes: '' }]);
  });

  it('passes the project title, notes, and existing titles to the model', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(toolUseResponse('suggest_tasks', { tasks: [] })),
    } as Response);

    await suggestProjectTasks('Repaint the hallway', 'Two coats, satin finish', ['Buy paint']);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Repaint the hallway');
    expect(content).toContain('Two coats, satin finish');
    expect(content).toContain('Buy paint');
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'suggest_tasks' });
  });
});

// ============================================================================
// Shared request behavior (temperature, timeout, truncation)
// ============================================================================

describe('shared Anthropic request handling', () => {
  // Demo mode keeps the owner's real key in memory, so the request itself is
  // where it has to stop.
  it('sends nothing in demo mode', async () => {
    const { setDemoModeActive } = jest.requireActual('../utils/demoState') as typeof import('../utils/demoState');
    const fetchSpy = jest.spyOn(global, 'fetch');
    setDemoModeActive(true);
    try {
      await expect(suggestTemplateItems('Weekly reset', [])).rejects.toThrow('demo mode');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      setDemoModeActive(false);
    }
  });

  it('sends the feature\'s configured model and no temperature override', async () => {
    // No `temperature` — Opus 5 / Sonnet 5 reject a non-default value, and the
    // tool-forced extraction below doesn't need one for determinism.
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(toolUseResponse('suggest_tasks', { tasks: [] })),
    } as Response);

    await suggestTemplateItems('Weekly reset', []);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.temperature).toBeUndefined();
    expect(body.model).toBe(TEST_AI_FEATURE_CONFIG.templateSuggestions.model);
  });

  it('aborts the request after 15s and reports a timeout', async () => {
    jest.useFakeTimers();
    jest.spyOn(global, 'fetch').mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        (init as RequestInit).signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const promise = suggestTemplateItems('Weekly reset', []);
    const assertion = expect(promise).rejects.toThrow('Request timed out');
    await jest.advanceTimersByTimeAsync(15_000);
    await assertion;
  });

  it('throws when the response was truncated at max_tokens', async () => {
    mockFetchOnce({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', input: { tasks: [] } }] });

    await expect(
      suggestTemplateItems('Weekly reset', []),
    ).rejects.toThrow('Response was truncated');
  });
});

// ============================================================================
// describeAIError
// ============================================================================

describe('describeAIError', () => {
  it('points at Settings for a missing API key', () => {
    expect(describeAIError(new Error('No API key'))).toContain('Settings');
  });

  it('names the feature as turned off for a disabled feature', () => {
    expect(describeAIError(new Error('AI feature disabled'))).toContain('turned off');
  });

  it('points at Settings for an unauthorized response', () => {
    expect(describeAIError(new Error('API error 401'))).toContain('API key');
  });

  it('mentions rate limiting for a 429', () => {
    expect(describeAIError(new Error('API error 429'))).toContain('Rate limited');
  });

  it('does not blame the API key for a request Anthropic refused', () => {
    expect(describeAIError(new Error('API error 403'))).toContain('API key');
    for (const status of [400, 404, 413]) {
      const copy = describeAIError(new Error(`API error ${status}`));
      expect(copy).toContain('rejected');
      expect(copy).not.toContain('API key');
    }
  });

  it('mentions Anthropic having issues for a 5xx', () => {
    expect(describeAIError(new Error('API error 503'))).toContain('Anthropic');
  });

  it('mentions timing out for an aborted request', () => {
    expect(describeAIError(new Error('Request timed out'))).toContain('timed out');
  });

  it('mentions truncation for a max_tokens cutoff', () => {
    expect(describeAIError(new Error('Response was truncated'))).toContain('too long');
  });

  it('says demo mode rather than blaming the connection', () => {
    expect(describeAIError(new Error('AI features are off in demo mode.'))).toBe('AI features are off in demo mode.');
  });

  it('says a reply held nothing usable rather than blaming the connection', () => {
    for (const e of [new Error('No suggestions returned'), new Error('No answer returned'), new SyntaxError('Unexpected token')]) {
      expect(describeAIError(e)).toBe('Nothing usable came back. Try again.');
    }
  });

  it('says what to type when a description named no exercises', () => {
    expect(describeAIError(new Error('No exercises described'))).toContain('Name the lifts');
  });

  it('blames the connection for a failed fetch', () => {
    expect(describeAIError(new TypeError('Network request failed'))).toContain('connection');
    expect(describeAIError(new Error('Network request failed'))).toContain('connection');
  });

  it('does not blame the connection for an unrecognized error, and logs it', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(describeAIError(new TypeError("Cannot read property 'x' of undefined")))
        .toBe('Something went wrong. Try again.');
      expect(describeAIError('some string')).toBe('Something went wrong. Try again.');
      expect(warn).toHaveBeenCalledTimes(2);
      expect(logError).toHaveBeenCalledWith('ai', expect.any(TypeError));
      describeAIError(new Error('x'), 'recipe-component-import');
      expect(logError).toHaveBeenLastCalledWith('recipe-component-import', expect.any(Error));
    } finally {
      warn.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// Groceries
// ---------------------------------------------------------------------------

const AISLES = ['Produce', 'Dairy & Eggs', 'Pantry', 'Other'];

describe('suggestGroceryAisles', () => {
  it('maps each name to its aisle', async () => {
    mockFetchOnce(
      toolUseResponse('assign_aisles', {
        assignments: [
          { name: 'nduja', aisle: 'Pantry' },
          { name: 'harissa paste', aisle: 'Pantry' },
        ],
      })
    );
    await expect(suggestGroceryAisles(['nduja', 'harissa paste'], AISLES)).resolves.toEqual({
      nduja: 'Pantry',
      'harissa paste': 'Pantry',
    });
  });

  // Never trust a returned string as an identifier: an aisle outside the walk
  // order would render its items in an unordered heap at the bottom.
  it('drops an aisle the app does not have', async () => {
    mockFetchOnce(
      toolUseResponse('assign_aisles', {
        assignments: [
          { name: 'nduja', aisle: 'Charcuterie' },
          { name: 'kale', aisle: 'Produce' },
        ],
      })
    );
    await expect(suggestGroceryAisles(['nduja', 'kale'], AISLES)).resolves.toEqual({
      kale: 'Produce',
    });
  });

  it('promotes a case-mismatched aisle to the canonical spelling', async () => {
    mockFetchOnce(
      toolUseResponse('assign_aisles', { assignments: [{ name: 'kale', aisle: 'produce' }] })
    );
    await expect(suggestGroceryAisles(['kale'], AISLES)).resolves.toEqual({ kale: 'Produce' });
  });

  it('drops a name it was never given', async () => {
    mockFetchOnce(
      toolUseResponse('assign_aisles', {
        assignments: [
          { name: 'kale', aisle: 'Produce' },
          { name: 'a thing nobody asked about', aisle: 'Produce' },
        ],
      })
    );
    await expect(suggestGroceryAisles(['kale'], AISLES)).resolves.toEqual({ kale: 'Produce' });
  });

  it('matches a name back case-insensitively but returns the original spelling', async () => {
    mockFetchOnce(
      toolUseResponse('assign_aisles', { assignments: [{ name: 'KALE', aisle: 'Produce' }] })
    );
    await expect(suggestGroceryAisles(['Kale'], AISLES)).resolves.toEqual({ Kale: 'Produce' });
  });

  it('does not call the network for an empty list', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(suggestGroceryAisles(['  ', ''], AISLES)).resolves.toEqual({});
    expect(spy).not.toHaveBeenCalled();
  });

  it('surfaces a rate limit through the shared error copy', async () => {
    mockFetchOnce({}, 429);
    await expect(suggestGroceryAisles(['kale'], AISLES)).rejects.toThrow('API error 429');
    expect(describeAIError(new Error('API error 429'))).toBe(
      'Rate limited by Anthropic. Try again in a moment.'
    );
  });
});

// ============================================================================
// suggestGroceryAisles — the on-device route (#2284)
// ============================================================================

describe('suggestGroceryAisles on the on-device model', () => {
  /** No key, model present: the state the whole feature exists for. */
  const noKeyWithModel = () => {
    mockSettings.anthropicApiKey = '';
    mockOnDeviceAvailable.mockReturnValue(true);
  };

  it('answers with no key and no network at all', async () => {
    noKeyWithModel();
    const fetchSpy = jest.spyOn(global, 'fetch');
    mockGenerateOnDevice.mockResolvedValue([
      { name: 'nduja', aisle: 'Pantry' },
      { name: 'kale', aisle: 'Produce' },
    ]);

    await expect(suggestGroceryAisles(['nduja', 'kale'], AISLES)).resolves.toEqual({
      nduja: 'Pantry',
      kale: 'Produce',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // The aisle is an enum over the real walk order rather than a described
  // string: guided generation can constrain the choice outright, and a smaller
  // model handed a free string invents "Refrigerated".
  it('constrains the aisle to the sections the app actually has', async () => {
    noKeyWithModel();
    mockGenerateOnDevice.mockResolvedValue([]);
    await suggestGroceryAisles(['nduja'], AISLES);

    const [, schema] = mockGenerateOnDevice.mock.calls[0];
    const aisleField = schema.fields.find((f: { name: string }) => f.name === 'aisle');
    expect(aisleField.type).toBe('enum');
    expect(aisleField.choices).toEqual(AISLES);
  });

  // Same refusal the Claude path makes, and the reason it's shared code: the
  // enum should make this impossible, but the enum constrains the decoder, it
  // is not a promise from the model.
  it('still drops an aisle the app does not have', async () => {
    noKeyWithModel();
    mockGenerateOnDevice.mockResolvedValue([
      { name: 'nduja', aisle: 'Charcuterie' },
      { name: 'kale', aisle: 'Produce' },
    ]);
    await expect(suggestGroceryAisles(['nduja', 'kale'], AISLES)).resolves.toEqual({
      kale: 'Produce',
    });
  });

  it('still drops a name it was never given', async () => {
    noKeyWithModel();
    mockGenerateOnDevice.mockResolvedValue([
      { name: 'sourdough', aisle: 'Pantry' },
      { name: 'kale', aisle: 'Produce' },
    ]);
    await expect(suggestGroceryAisles(['kale'], AISLES)).resolves.toEqual({ kale: 'Produce' });
  });

  // The window is ~4k tokens for prompt and completion together, so the batch
  // Claude takes in one request has to be walked in pieces.
  it('walks a long list in chunks rather than one oversized prompt', async () => {
    noKeyWithModel();
    const names = Array.from({ length: 32 }, (_, i) => `item ${i}`);
    mockGenerateOnDevice.mockImplementation((prompt: string) => {
      const asked = names.filter(n => prompt.includes(`- ${n}\n`) || prompt.endsWith(`- ${n}`));
      return Promise.resolve(asked.map(n => ({ name: n, aisle: 'Pantry' })));
    });

    const result = await suggestGroceryAisles(names, AISLES);
    expect(Object.keys(result)).toHaveLength(32);
    expect(mockGenerateOnDevice.mock.calls.length).toBeGreaterThan(1);
    for (const [prompt] of mockGenerateOnDevice.mock.calls) {
      expect(prompt.split('\n- ').length - 1).toBeLessThanOrEqual(15);
    }
  });

  it('prefers the key when there is one', async () => {
    mockOnDeviceAvailable.mockReturnValue(true);
    mockFetchOnce(toolUseResponse('assign_aisles', {
      assignments: [{ name: 'kale', aisle: 'Produce' }],
    }));
    await expect(suggestGroceryAisles(['kale'], AISLES)).resolves.toEqual({ kale: 'Produce' });
    expect(mockGenerateOnDevice).not.toHaveBeenCalled();
  });

  // On-device is a floor under the features, never a way past a switch.
  it('does not run when the feature itself is switched off', async () => {
    noKeyWithModel();
    mockSettings.aiFeatureConfig.groceryAisles.enabled = false;
    await expect(suggestGroceryAisles(['kale'], AISLES)).rejects.toThrow('AI feature disabled');
    expect(mockGenerateOnDevice).not.toHaveBeenCalled();
  });

  it('does not run when the on-device switch is off', async () => {
    noKeyWithModel();
    mockSettings.onDeviceAiEnabled = false;
    await expect(suggestGroceryAisles(['kale'], AISLES)).rejects.toThrow('No API key configured');
    expect(mockGenerateOnDevice).not.toHaveBeenCalled();
  });

  it('falls back to the no-key error when the device has no model', async () => {
    mockSettings.anthropicApiKey = '';
    mockOnDeviceAvailable.mockReturnValue(false);
    await expect(suggestGroceryAisles(['kale'], AISLES)).rejects.toThrow('No API key configured');
    expect(mockGenerateOnDevice).not.toHaveBeenCalled();
  });

  // An on-device failure is not a network failure, and the shared error copy
  // must not tell someone to check a connection nothing used.
  it('describes its own failures without mentioning the network', async () => {
    expect(describeAIError(new Error('On-device model unavailable')))
      .toBe('On-device suggestions aren’t available on this device.');
    expect(describeAIError(new Error('On-device model returned malformed output')))
      .toBe('Nothing usable came back. Try again.');
  });

  it('asks for nothing when the list is empty, on either route', async () => {
    noKeyWithModel();
    await expect(suggestGroceryAisles(['  ', ''], AISLES)).resolves.toEqual({});
    expect(mockGenerateOnDevice).not.toHaveBeenCalled();
  });
});

describe('suggestRecipeGroceries', () => {
  it('does not ask for choices, since the grocery list has no either/or for a recipe', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_groceries', { items: [] }));
    await suggestRecipeGroceries('some recipe', AISLES);
    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(JSON.stringify(body)).not.toContain('choiceGroup');
  });

  it('returns items with quantity and aisle', async () => {
    mockFetchOnce(
      toolUseResponse('extract_groceries', {
        items: [
          { name: 'garlic', quantity: '1 bulb', aisle: 'Produce' },
          { name: 'double cream', quantity: '300 ml', aisle: 'Dairy & Eggs' },
        ],
      })
    );
    await expect(suggestRecipeGroceries('some recipe', AISLES)).resolves.toEqual([
      { name: 'garlic', quantity: '1 bulb', aisle: 'Produce', section: null, prep: null },
      { name: 'double cream', quantity: '300 ml', aisle: 'Dairy & Eggs', section: null, prep: null },
    ]);
  });

  it('falls back to Other for an aisle the app does not have', async () => {
    mockFetchOnce(
      toolUseResponse('extract_groceries', {
        items: [{ name: 'nduja', quantity: '', aisle: 'Charcuterie' }],
      })
    );
    const result = await suggestRecipeGroceries('some recipe', AISLES);
    expect(result[0].aisle).toBe('Other');
  });

  // Deduped on the catalog's own key, so two spellings of one thing aren't
  // both offered and then both added.
  it('dedupes on the grocery name key', async () => {
    mockFetchOnce(
      toolUseResponse('extract_groceries', {
        items: [
          { name: 'Garlic', quantity: '1 bulb', aisle: 'Produce' },
          { name: 'garlic', quantity: '2 cloves', aisle: 'Produce' },
        ],
      })
    );
    const result = await suggestRecipeGroceries('some recipe', AISLES);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Garlic');
  });

  it('keeps the same ingredient listed under two headings, and still dedupes within one', async () => {
    mockFetchOnce(
      toolUseResponse('extract_groceries', {
        items: [
          { name: 'vegetable broth', quantity: '2 cups', aisle: 'Pantry', component: 'Hibiscus Flowers' },
          { name: 'water', quantity: '5 cups', aisle: 'Pantry', component: 'Hibiscus Flowers', excludeFromShoppingList: true },
          { name: 'Vegetable broth', quantity: '1/2 cup', aisle: 'Pantry', component: 'Sauce' },
          { name: 'vegetable broth', quantity: '1 cup', aisle: 'Pantry', component: 'Sauce' },
        ],
      })
    );
    const result = await suggestRecipeGroceries('some recipe', AISLES);
    expect(result.map(r => `${r.section}: ${r.name} ${r.quantity}`)).toEqual([
      'Hibiscus Flowers: vegetable broth 2 cups',
      'Hibiscus Flowers: water 5 cups',
      'Sauce: Vegetable broth 1/2 cup',
    ]);
  });

  it('drops blank and non-string names', async () => {
    mockFetchOnce(
      toolUseResponse('extract_groceries', {
        items: [
          { name: '   ', quantity: '', aisle: 'Produce' },
          { name: 42, quantity: '', aisle: 'Produce' },
          { name: 'kale', quantity: '', aisle: 'Produce' },
        ],
      })
    );
    const result = await suggestRecipeGroceries('some recipe', AISLES);
    expect(result.map(r => r.name)).toEqual(['kale']);
  });

  it('coerces a missing quantity to an empty string', async () => {
    mockFetchOnce(
      toolUseResponse('extract_groceries', { items: [{ name: 'kale', aisle: 'Produce' }] })
    );
    const result = await suggestRecipeGroceries('some recipe', AISLES);
    expect(result[0].quantity).toBe('');
  });

  it('does not call the network for empty text', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(suggestRecipeGroceries('   ', AISLES)).resolves.toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('throws when the model returns no tool use', async () => {
    mockFetchOnce({ content: [{ type: 'text' }] });
    await expect(suggestRecipeGroceries('some recipe', AISLES)).rejects.toThrow(
      'No suggestions returned'
    );
  });

  // It never reads .steps/.prepTasks, so it shouldn't pay for a longer
  // response asking the model to produce them either.
  it('does not ask the model for a method or prep tasks', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_groceries', { items: [] }));
    await suggestRecipeGroceries('some recipe', AISLES);

    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content).not.toContain('prep task');
    expect(body.tools[0].input_schema.properties.steps).toBeUndefined();
    expect(body.tools[0].input_schema.properties.prepTasks).toBeUndefined();
  });
});

describe('extractRecipe', () => {
  // The reply is the whole recipe written back out (shopping list, method and
  // prep tasks), which outlasts the ordinary 15s window even though nothing
  // but text was sent.
  it('gives a pasted recipe longer than the ordinary 15s before aborting', async () => {
    jest.useFakeTimers();
    jest.spyOn(global, 'fetch').mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        (init as RequestInit).signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const promise = extractRecipe('some long recipe with its method', AISLES);
    const assertion = expect(promise).rejects.toThrow('Request timed out');

    let settled = false;
    void promise.catch(() => { settled = true; });
    await jest.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(false);

    await jest.advanceTimersByTimeAsync(25_000);
    await assertion;
  });

  it('returns the name, servings, prep time, and shopping list', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Weeknight Chili',
        servings: 4,
        prepMinutes: 45,
        items: [{ name: 'ground beef', quantity: '2 lb', aisle: 'Pantry' }],
      })
    );
    await expect(extractRecipe('some recipe', AISLES)).resolves.toEqual({
      name: 'Weeknight Chili',
      servings: 4,
      servingsMax: null,
      prepMinutes: 45,
      recipeYield: null,
      leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStep: null,
      ingredients: [{ name: 'ground beef', quantity: '2 lb', aisle: 'Pantry', section: null, prep: null }],
      sourceTitle: null,
      sourceAuthor: null,
      sourcePage: null,
      sourceType: null,
      references: [],
      steps: [],
      prepTasks: [],
    });
  });

  it('reads a list field that came back as something other than a list as empty', async () => {
    // A string or an object here used to throw a TypeError in the parse loop,
    // which the sheets reported as "Network request failed".
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Weeknight Chili', items: 'ground beef, beans' })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.name).toBe('Weeknight Chili');
    expect(result.ingredients).toEqual([]);
  });

  it('reads a non-serving yield alongside servings', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Sourdough loaf',
        servings: 8,
        recipeYield: '2 loaves',
        items: [{ name: 'flour', quantity: '1 kg', aisle: 'Pantry' }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.servings).toBe(8);
    expect(result.recipeYield).toBe('2 loaves');
  });

  it('trims and clamps a long recipeYield', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Cookies',
        recipeYield: `  ${'a'.repeat(100)}  `,
        items: [],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.recipeYield).toHaveLength(60);
    expect(result.recipeYield).toBe('a'.repeat(60));
  });

  it('reads an empty recipeYield as null', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        servings: 4,
        recipeYield: '',
        items: [],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.recipeYield).toBeNull();
  });

  it('reads how long the recipe says its leftovers keep, the low end of a range', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Weeknight Chili',
        leftoverKeepDays: 4,
        items: [],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.leftoverKeepDays).toBe(4);
  });

  it('reads the oven temperature in the unit the recipe wrote it in', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Banana Bread', ovenTemp: 180, ovenTempUnit: 'C', items: [] })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ovenTemp).toBe(180);
    expect(result.ovenTempUnit).toBe('C');
  });

  it('keeps the step the oven comes on at only when it is a later step the method has', async () => {
    const steps = ['Mix.', 'Rest.', 'Shape.', 'Heat the oven to 450°F.', 'Bake.'];
    const ask = async (ovenTempStep: number) => {
      mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Bread', ovenTemp: 450, ovenTempUnit: 'F', ovenTempStep, steps, items: [] }));
      return (await extractRecipe('some recipe', AISLES)).ovenTempStep;
    };
    expect(await ask(4)).toBe(4);
    // Step 1 is the default, 0 is "not stated", and 9 is past the end of the method.
    expect(await ask(1)).toBeNull();
    expect(await ask(0)).toBeNull();
    expect(await ask(9)).toBeNull();
  });

  it('reads a zero ovenTemp (none stated) as null, and drops one outside what an oven does', async () => {
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Soup', ovenTemp: 0, ovenTempUnit: 'F', items: [] }));
    expect((await extractRecipe('some recipe', AISLES)).ovenTemp).toBeNull();

    // 350 in Celsius is a Fahrenheit figure the model mislabelled, so it is not kept.
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Soup', ovenTemp: 350, ovenTempUnit: 'C', items: [] }));
    expect((await extractRecipe('some recipe', AISLES)).ovenTemp).toBeNull();
  });

  it('reads a zero leftoverKeepDays (nothing stated) as null', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        leftoverKeepDays: 0,
        items: [],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.leftoverKeepDays).toBeNull();
  });

  it('keeps a months-long storage time as days rather than clamping it to a quarter', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili crisp',
        leftoverKeepDays: 180,
        items: [],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.leftoverKeepDays).toBe(180);
  });

  it('clamps a leftoverKeepDays past the sayable range', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Preserves',
        leftoverKeepDays: 500,
        items: [],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.leftoverKeepDays).toBe(LEFTOVER_KEEP_DAYS_MAX);
  });

  it('reads the cross-references to other recipes off the page', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Carnitas tacos',
        items: [{ name: 'pork shoulder', quantity: '3 lb', aisle: 'Meat & Seafood' }],
        referencedRecipes: [
          { name: '  Salsa verde  ', reference: '  page 45  ' },
          { name: 'Mexican rice', reference: 'p. 112' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.references).toEqual([
      { name: 'Salsa verde', reference: 'page 45' },
      { name: 'Mexican rice', reference: 'p. 112' },
    ]);
  });

  it('drops a reference the model gave no locator for', async () => {
    // "Serve with rice" names a dish and points nowhere. Without this the
    // closing line of every method becomes a recipe to go photograph.
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Carnitas tacos',
        items: [],
        referencedRecipes: [
          { name: 'Rice', reference: '' },
          { name: 'Salsa verde', reference: 'page 45' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.references).toEqual([{ name: 'Salsa verde', reference: 'page 45' }]);
  });

  it('drops an unnamed reference and collapses two spellings of one name', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Carnitas tacos',
        items: [],
        referencedRecipes: [
          { name: '  ', reference: 'page 9' },
          { name: 'Salsa verde', reference: 'page 45' },
          { name: 'SALSA VERDE', reference: 'p. 45' },
          { name: 'Herb oil', reference: 12 },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.references).toEqual([{ name: 'Salsa verde', reference: 'page 45' }]);
  });

  it('caps how many references one page can claim', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Carnitas tacos',
        items: [],
        referencedRecipes: Array.from({ length: 10 }, (_, i) => ({
          name: `Side ${i}`,
          reference: `page ${i + 10}`,
        })),
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.references).toHaveLength(4);
  });

  it('comes back with no references when the model omits the field', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Chili', items: [] })
    );
    await expect(extractRecipe('some recipe', AISLES)).resolves.toMatchObject({ references: [] });
  });

  it('reads the model\'s component field into section', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Layer Cake',
        items: [
          { name: 'flour', quantity: '2 cups', aisle: 'Pantry', component: 'For the cake' },
          { name: 'butter', quantity: '1 cup', aisle: 'Dairy & Eggs', component: '  ' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toEqual([
      { name: 'flour', quantity: '2 cups', aisle: 'Pantry', section: 'For the cake', prep: null },
      { name: 'butter', quantity: '1 cup', aisle: 'Dairy & Eggs', section: null, prep: null },
    ]);
  });

  it('reads the model\'s prep field, clamped to PREP_MAX_LENGTH', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Tempeh Stir-Fry',
        items: [
          { name: 'tempeh', quantity: '1 block', aisle: 'Pantry', prep: 'pressed and cubed' },
          { name: 'garlic', quantity: '2 cloves', aisle: 'Produce', prep: '  ' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toEqual([
      { name: 'tempeh', quantity: '1 block', aisle: 'Pantry', section: null, prep: 'pressed and cubed' },
      { name: 'garlic', quantity: '2 cloves', aisle: 'Produce', section: null, prep: null },
    ]);
  });

  it('keeps a quantity carrying a parenthetical source count, past the grocery quantity cap', async () => {
    // "1 packet (1/4 ounce, 7 g)" is 25 characters — one past
    // GROCERY_QUANTITY_MAX_LENGTH (24), which used to cut it to "1 packet (1/4
    // ounce, 7 g" with the closing paren dropped (#recipe-import-units-cutoff).
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Dinner Rolls',
        items: [
          { name: 'active dry yeast', quantity: '1 packet (1/4 ounce, 7 g)', aisle: 'Pantry' },
          { name: 'unsalted butter', quantity: '1 stick (4 ounces or 115 g)', aisle: 'Dairy & Eggs' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toEqual([
      { name: 'active dry yeast', quantity: '1 packet (1/4 ounce, 7 g)', aisle: 'Pantry', section: null, prep: null },
      { name: 'unsalted butter', quantity: '1 stick (4 ounces or 115 g)', aisle: 'Dairy & Eggs', section: null, prep: null },
    ]);
  });

  it('still clamps an extracted quantity to RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH', async () => {
    const long = 'a'.repeat(RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH + 20);
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Something',
        items: [{ name: 'thing', quantity: long, aisle: 'Pantry' }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients[0].quantity).toHaveLength(RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH);
  });

  it('reads the model\'s optional flag, and only carries it when true', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Weeknight Chili',
        items: [
          { name: 'ground beef', quantity: '2 lb', aisle: 'Pantry', optional: false },
          { name: 'sour cream', quantity: '', aisle: 'Dairy & Eggs', optional: true },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toEqual([
      { name: 'ground beef', quantity: '2 lb', aisle: 'Pantry', section: null, prep: null },
      { name: 'sour cream', quantity: '', aisle: 'Dairy & Eggs', section: null, prep: null, optional: true },
    ]);
  });

  it('asks for one row per option of an either/or, and carries the label they share', async () => {
    const spy = mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Soup',
        items: [
          { name: 'chicken stock', quantity: '4 cups', aisle: 'Pantry', choiceGroup: 'Chicken or vegetable stock' },
          { name: 'vegetable stock', quantity: '4 cups', aisle: 'Pantry', choiceGroup: 'chicken or  vegetable stock' },
          { name: 'salt', quantity: '', aisle: 'Pantry', choiceGroup: '' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients.map(i => i.choiceGroup)).toEqual([
      'Chicken or vegetable stock', 'chicken or vegetable stock', undefined,
    ]);
    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(JSON.stringify(body)).toContain('choiceGroup');
  });

  it('drops a choice label that only one row holds, keeping the row', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Soup',
        items: [{ name: 'chicken stock', quantity: '4 cups', aisle: 'Pantry', choiceGroup: 'Stock' }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toEqual([
      { name: 'chicken stock', quantity: '4 cups', aisle: 'Pantry', section: null, prep: null },
    ]);
  });

  it('reads the model\'s excludeFromShoppingList flag, and only carries it when true', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Pickled Carrots',
        items: [
          { name: 'water', quantity: '3/4 cup', aisle: 'Pantry', excludeFromShoppingList: true },
          { name: 'carrots', quantity: '2', aisle: 'Produce', excludeFromShoppingList: false },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toEqual([
      { name: 'water', quantity: '3/4 cup', aisle: 'Pantry', section: null, prep: null, excludeFromShoppingList: true },
      { name: 'carrots', quantity: '2', aisle: 'Produce', section: null, prep: null },
    ]);
  });

  it('is null for servings and prep time the text did not state', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Chili', servings: 0, prepMinutes: 0, items: [] })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.servings).toBeNull();
    expect(result.servingsMax).toBeNull();
    expect(result.prepMinutes).toBeNull();
  });

  it('clamps servings to 1-99', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Chili', servings: 500, items: [] })
    );
    expect((await extractRecipe('some recipe', AISLES)).servings).toBe(99);
  });

  it('returns a servings range when the model gives a max above the low end', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Chili', servings: 4, servingsMax: 6, items: [] })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.servings).toBe(4);
    expect(result.servingsMax).toBe(6);
  });

  it('drops a servingsMax that does not exceed servings', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Chili', servings: 4, servingsMax: 4, items: [] })
    );
    expect((await extractRecipe('some recipe', AISLES)).servingsMax).toBeNull();
  });

  it('drops a servingsMax when there is no servings low end', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', { name: 'Chili', servings: 0, servingsMax: 6, items: [] })
    );
    expect((await extractRecipe('some recipe', AISLES)).servingsMax).toBeNull();
  });

  it('is an empty name when the text did not give one', async () => {
    mockFetchOnce(toolUseResponse('extract_recipe', { items: [] }));
    expect((await extractRecipe('some recipe', AISLES)).name).toBe('');
  });

  it('validates the shopping list the same way suggestRecipeGroceries does', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        items: [
          { name: 'nduja', quantity: '', aisle: 'Charcuterie' },
          { name: 'Garlic', quantity: '1 bulb', aisle: 'Produce' },
          { name: 'garlic', quantity: '2 cloves', aisle: 'Produce' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.ingredients).toHaveLength(2);
    expect(result.ingredients[0].aisle).toBe('Other');
    expect(result.ingredients[1].name).toBe('Garlic');
  });

  it('does not call the network for empty text', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(extractRecipe('   ', AISLES)).resolves.toEqual({
      name: '', servings: null, servingsMax: null, prepMinutes: null, recipeYield: null,
      leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStep: null, ingredients: [],
      sourceTitle: null, sourceAuthor: null, sourcePage: null, sourceType: null,
      references: [], steps: [], prepTasks: [],
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('throws when the model returns no tool use', async () => {
    mockFetchOnce({ content: [{ type: 'text' }] });
    await expect(extractRecipe('some recipe', AISLES)).rejects.toThrow('No suggestions returned');
  });

  it('extracts the method as an ordered list of steps', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        items: [],
        steps: ['Brown the beef.', 'Add the beans and simmer.'],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.steps).toEqual(['Brown the beef.', 'Add the beans and simmer.']);
  });

  it('drops blank and non-string steps', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili', items: [], steps: ['Brown the beef.', '   ', 42, 'Simmer.'],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.steps).toEqual(['Brown the beef.', 'Simmer.']);
  });

  it('caps steps at 30', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili', items: [], steps: Array.from({ length: 40 }, (_, i) => `Step ${i}`),
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.steps).toHaveLength(30);
  });

  it('extracts prep tasks, turning daysAhead into a negative offsetDays', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        items: [],
        prepTasks: [{ title: 'Soak the beans overnight', daysAhead: 1 }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.prepTasks).toEqual([{ title: 'Soak the beans overnight', offsetDays: -1 }]);
  });

  it('clamps daysAhead to 1-7, and defaults a missing one to 1', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        items: [],
        prepTasks: [
          { title: 'Brine the turkey', daysAhead: 30 },
          { title: 'Defrost the lamb' },
        ],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.prepTasks).toEqual([
      { title: 'Brine the turkey', offsetDays: -7 },
      { title: 'Defrost the lamb', offsetDays: -1 },
    ]);
  });

  it('drops a prep task with no title', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili', items: [], prepTasks: [{ daysAhead: 1 }, { title: '   ', daysAhead: 1 }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.prepTasks).toEqual([]);
  });

  it('caps prep tasks at 8', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili',
        items: [],
        prepTasks: Array.from({ length: 12 }, (_, i) => ({ title: `Task ${i}`, daysAhead: 1 })),
      })
    );
    const result = await extractRecipe('some recipe', AISLES);
    expect(result.prepTasks).toHaveLength(8);
  });

  it('sends pasted text as a bare string, not a content block array', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
    await extractRecipe('some recipe', AISLES);

    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(typeof body.messages[0].content).toBe('string');
    expect(body.messages[0].content).toContain('Recipe:\nsome recipe');
  });

  it('asks for the method and prep tasks by default', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
    await extractRecipe('some recipe', AISLES);

    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content).toContain('prep task');
    expect(body.tools[0].input_schema.properties.steps).toBeDefined();
    expect(body.tools[0].input_schema.properties.prepTasks).toBeDefined();
  });

  it('skips the method and prep-task instructions when includeMethod is false', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
    await extractRecipe('some recipe', AISLES, { includeMethod: false });

    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content).not.toContain('prep task');
    expect(body.tools[0].input_schema.properties.steps).toBeUndefined();
    expect(body.tools[0].input_schema.properties.prepTasks).toBeUndefined();
  });

  it('returns no steps or prep tasks when includeMethod is false, even if the model sends them', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili', items: [], steps: ['Brown the beef.'], prepTasks: [{ title: 'Soak', daysAhead: 1 }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES, { includeMethod: false });
    expect(result.steps).toEqual([]);
    expect(result.prepTasks).toEqual([]);
  });

  it('skips the cross-reference instructions when includeReferences is false', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
    await extractRecipe('some recipe', AISLES, { includeReferences: false });

    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content).not.toContain('referencedRecipes');
    expect(body.tools[0].input_schema.properties.referencedRecipes).toBeUndefined();
  });

  it('returns no references when includeReferences is false, even if the model sends them', async () => {
    mockFetchOnce(
      toolUseResponse('extract_recipe', {
        name: 'Chili', items: [], referencedRecipes: [{ name: 'Salsa verde', reference: 'page 45' }],
      })
    );
    const result = await extractRecipe('some recipe', AISLES, { includeReferences: false });
    expect(result.references).toEqual([]);
  });

  describe('from a photo', () => {
    const PHOTO = { base64: 'QUJD', mediaType: 'image/jpeg' as const };

    it('reads the source off the page it was photographed from', async () => {
      mockFetchOnce(toolUseResponse('extract_recipe', {
        name: 'Weeknight Chili',
        items: [],
        sourceTitle: 'Nothing Fancy',
        sourceAuthor: 'Alison Roman',
        sourcePage: '142',
        sourceKind: 'cookbook',
      }));
      const result = await extractRecipe(PHOTO, AISLES);
      expect(result.sourceTitle).toBe('Nothing Fancy');
      expect(result.sourceAuthor).toBe('Alison Roman');
      expect(result.sourcePage).toBe('142');
      expect(result.sourceType).toBe('cookbook');
    });

    it('asks for the page furniture rather than telling the model to ignore it', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
      await extractRecipe(PHOTO, AISLES);
      const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
      const text = body.messages[0].content[1].text;
      // It still must not reach the recipe itself — that half was never in
      // question, and is what the original "ignore page numbers" line was for.
      expect(text).toContain('must never appear in its name, ingredients or method');
      expect(text).toContain('read them into the source fields');
    });

    it('sends the image block ahead of the text block', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
      await extractRecipe(PHOTO, AISLES);

      const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
      const content = body.messages[0].content;
      expect(Array.isArray(content)).toBe(true);
      expect(content[0]).toEqual({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' },
      });
      expect(content[1].type).toBe('text');
      // The photo prompt, not the paste one — no text was pasted to quote back.
      expect(content[1].text).toContain('This is a photo of a recipe');
      expect(content[1].text).not.toContain('Recipe:\n');
    });

    it('returns the same shape the text path does', async () => {
      mockFetchOnce(
        toolUseResponse('extract_recipe', {
          name: 'Weeknight Chili',
          servings: 4,
          prepMinutes: 45,
          items: [{ name: 'ground beef', quantity: '2 lb', aisle: 'Pantry' }],
        })
      );
      await expect(extractRecipe(PHOTO, AISLES)).resolves.toEqual({
        name: 'Weeknight Chili',
        servings: 4,
        servingsMax: null,
        prepMinutes: 45,
        recipeYield: null,
        leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStep: null,
        ingredients: [{ name: 'ground beef', quantity: '2 lb', aisle: 'Pantry', section: null, prep: null }],
        sourceTitle: null,
        sourceAuthor: null,
        sourcePage: null,
        sourceType: null,
        references: [],
        steps: [],
        prepTasks: [],
      });
    });

    it('runs the shopping list through the same validator', async () => {
      mockFetchOnce(
        toolUseResponse('extract_recipe', {
          name: 'Chili',
          items: [
            { name: 'nduja', quantity: '', aisle: 'Charcuterie' },
            { name: 'Garlic', quantity: '1 bulb', aisle: 'Produce' },
            { name: 'garlic', quantity: '2 cloves', aisle: 'Produce' },
          ],
        })
      );
      const result = await extractRecipe(PHOTO, AISLES);
      expect(result.ingredients).toHaveLength(2);
      expect(result.ingredients[0].aisle).toBe('Other');
    });

    it('does not call the network for an empty image', async () => {
      const spy = jest.spyOn(global, 'fetch');
      await expect(extractRecipe({ base64: '', mediaType: 'image/jpeg' }, AISLES)).resolves.toEqual({
        name: '', servings: null, servingsMax: null, prepMinutes: null, recipeYield: null,
        leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStep: null, ingredients: [],
        sourceTitle: null, sourceAuthor: null, sourcePage: null, sourceType: null,
        references: [], steps: [], prepTasks: [],
      });
      expect(spy).not.toHaveBeenCalled();
    });

    it('extracts steps and prep tasks from a photo too', async () => {
      mockFetchOnce(
        toolUseResponse('extract_recipe', {
          name: 'Chili',
          items: [],
          steps: ['Brown the beef.'],
          prepTasks: [{ title: 'Soak the beans overnight', daysAhead: 1 }],
        })
      );
      const result = await extractRecipe(PHOTO, AISLES);
      expect(result.steps).toEqual(['Brown the beef.']);
      expect(result.prepTasks).toEqual([{ title: 'Soak the beans overnight', offsetDays: -1 }]);
    });

    it('throws when the model returns no tool use', async () => {
      mockFetchOnce({ content: [{ type: 'text' }] });
      await expect(extractRecipe(PHOTO, AISLES)).rejects.toThrow('No suggestions returned');
    });

    it('allows longer than the 15s text timeout before aborting', async () => {
      jest.useFakeTimers();
      jest.spyOn(global, 'fetch').mockImplementation((_url, init) => {
        return new Promise((_resolve, reject) => {
          (init as RequestInit).signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      });

      const promise = extractRecipe(PHOTO, AISLES);
      const assertion = expect(promise).rejects.toThrow('Request timed out');

      // Still in flight where a pasted recipe would already have been abandoned.
      let settled = false;
      void promise.catch(() => { settled = true; });
      await jest.advanceTimersByTimeAsync(15_000);
      expect(settled).toBe(false);

      await jest.advanceTimersByTimeAsync(25_000);
      await assertion;
    });

    it('is accepted by suggestRecipeGroceries too', async () => {
      mockFetchOnce(
        toolUseResponse('extract_recipe', {
          name: 'Chili',
          items: [{ name: 'ground beef', quantity: '2 lb', aisle: 'Pantry' }],
        })
      );
      await expect(suggestRecipeGroceries(PHOTO, AISLES)).resolves.toEqual([
        { name: 'ground beef', quantity: '2 lb', aisle: 'Pantry', section: null, prep: null },
      ]);
    });
  });

  describe('from multiple photos', () => {
    const PAGE_ONE = { base64: 'UGFnZTE=', mediaType: 'image/jpeg' as const };
    const PAGE_TWO = { base64: 'UGFnZTI=', mediaType: 'image/jpeg' as const };

    it('sends every photo as its own image block, in order, ahead of the text block', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
      await extractRecipe([PAGE_ONE, PAGE_TWO], AISLES);

      const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
      const content = body.messages[0].content;
      expect(content).toHaveLength(3);
      expect(content[0]).toEqual({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: 'UGFnZTE=' },
      });
      expect(content[1]).toEqual({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: 'UGFnZTI=' },
      });
      expect(content[2].type).toBe('text');
    });

    it('asks the model to read them as one continuous recipe, in reading order', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
      await extractRecipe([PAGE_ONE, PAGE_TWO], AISLES);

      const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
      const text = body.messages[0].content[2].text;
      expect(text).toContain('2 photos of the same recipe, in reading order');
      expect(text).toContain('page turn');
    });

    it('does not use the multi-photo wording for a single-entry array', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
      await extractRecipe([PAGE_ONE], AISLES);

      const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
      const text = body.messages[0].content[1].text;
      expect(text).toContain('This is a photo of a recipe');
    });

    it('returns the same shape a single photo does', async () => {
      mockFetchOnce(
        toolUseResponse('extract_recipe', {
          name: 'Weeknight Chili',
          items: [{ name: 'ground beef', quantity: '2 lb', aisle: 'Pantry' }],
        })
      );
      const result = await extractRecipe([PAGE_ONE, PAGE_TWO], AISLES);
      expect(result.name).toBe('Weeknight Chili');
      expect(result.ingredients).toEqual([
        { name: 'ground beef', quantity: '2 lb', aisle: 'Pantry', section: null, prep: null },
      ]);
    });

    it('does not call the network when every photo is empty', async () => {
      const spy = jest.spyOn(global, 'fetch');
      await expect(extractRecipe([
        { base64: '', mediaType: 'image/jpeg' },
        { base64: '', mediaType: 'image/jpeg' },
      ], AISLES)).resolves.toEqual({
        name: '', servings: null, servingsMax: null, prepMinutes: null, recipeYield: null,
        leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStep: null, ingredients: [],
        sourceTitle: null, sourceAuthor: null, sourcePage: null, sourceType: null,
        references: [], steps: [], prepTasks: [],
      });
      expect(spy).not.toHaveBeenCalled();
    });

    it('drops an empty entry and reads the rest', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [] }));
      await extractRecipe([PAGE_ONE, { base64: '', mediaType: 'image/jpeg' }], AISLES);

      const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
      // One image plus the text block — the empty entry never reaches the request.
      expect(body.messages[0].content).toHaveLength(2);
    });

    it('allows more time than a single photo before aborting', async () => {
      jest.useFakeTimers();
      jest.spyOn(global, 'fetch').mockImplementation((_url, init) => {
        return new Promise((_resolve, reject) => {
          (init as RequestInit).signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      });

      const promise = extractRecipe([PAGE_ONE, PAGE_TWO], AISLES);
      const assertion = expect(promise).rejects.toThrow('Request timed out');

      // Past the single-photo 40s budget, and still in flight.
      let settled = false;
      void promise.catch(() => { settled = true; });
      await jest.advanceTimersByTimeAsync(40_000);
      expect(settled).toBe(false);

      await jest.advanceTimersByTimeAsync(15_000);
      await assertion;
    });
  });
});

// ============================================================================
// suggestMealIdeas (#1063) — generation, not ranking
// ============================================================================

describe('suggestMealIdeas', () => {
  const ideasResponse = (meals: unknown[]) => toolUseResponse('suggest_meals', { meals });

  it('throws when no API key is configured', async () => {
    jest.spyOn(
      require('../store/useSettingsStore').useSettingsStore,
      'getState',
    ).mockReturnValue({ anthropicApiKey: '', aiFeatureConfig: TEST_AI_FEATURE_CONFIG });

    await expect(suggestMealIdeas([], [], 3)).rejects.toThrow('No API key');
  });

  it('throws without hitting the network when the feature is turned off', async () => {
    jest.spyOn(
      require('../store/useSettingsStore').useSettingsStore,
      'getState',
    ).mockReturnValue({
      anthropicApiKey: 'test-key-does-not-hit-network',
      aiFeatureConfig: { ...TEST_AI_FEATURE_CONFIG, mealIdeas: { enabled: false, model: 'claude-haiku-5-5' } },
    });
    const spy = jest.spyOn(global, 'fetch');

    await expect(suggestMealIdeas([], [], 3)).rejects.toThrow('AI feature disabled');
    expect(spy).not.toHaveBeenCalled();
  });

  it('throws on a non-OK HTTP response', async () => {
    mockFetchOnce({}, 500);
    await expect(suggestMealIdeas([], [], 3)).rejects.toThrow('API error 500');
  });

  it('throws when the response contains no tool_use block', async () => {
    mockFetchOnce({ content: [{ type: 'text', text: 'hi' }] });
    await expect(suggestMealIdeas([], [], 3)).rejects.toThrow('No suggestions returned');
  });

  it('returns titles and blurbs from the tool_use response', async () => {
    mockFetchOnce(ideasResponse([
      { title: 'Lemon chicken traybake', blurb: 'One tray, thighs and potatoes' },
      { title: 'Black bean chilli', blurb: 'Storecupboard, freezes well' },
    ]));
    const result = await suggestMealIdeas([], [], 4);
    expect(result.map(i => i.title)).toEqual(['Lemon chicken traybake', 'Black bean chilli']);
    expect(result[0].blurb).toBe('One tray, thighs and potatoes');
  });

  it('drops an idea colliding case-insensitively with something already planned', async () => {
    mockFetchOnce(ideasResponse([{ title: 'fish PIE' }, { title: 'Chilli' }]));
    const result = await suggestMealIdeas(['Fish pie'], [], 3);
    expect(result.map(i => i.title)).toEqual(['Chilli']);
  });

  it('drops an idea colliding with something cooked recently', async () => {
    mockFetchOnce(ideasResponse([{ title: 'Chilli' }, { title: 'Fish pie' }]));
    const result = await suggestMealIdeas([], ['chilli'], 3);
    expect(result.map(i => i.title)).toEqual(['Fish pie']);
  });

  it('caps the set at MAX_MEAL_IDEAS however many come back', async () => {
    mockFetchOnce(ideasResponse(
      Array.from({ length: 20 }, (_, i) => ({ title: `Dish ${i}` })),
    ));
    const result = await suggestMealIdeas([], [], 20);
    expect(result).toHaveLength(MAX_MEAL_IDEAS);
  });

  it('names what is planned and what was cooked recently in the request', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);

    await suggestMealIdeas(['Fish pie'], ['Chilli'], 3);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Fish pie');
    expect(content).toContain('Chilli');
  });

  it('passes the hint through to the prompt', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);

    await suggestMealIdeas([], [], 3, 'something quick and vegetarian');

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content as string).toContain('something quick and vegetarian');
  });

  it('asks for a count clamped into the MIN/MAX band', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);

    await suggestMealIdeas([], [], 99);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content as string).toContain(`Suggest ${MAX_MEAL_IDEAS} dinners`);
  });

  it('forces the suggest_meals tool', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);

    await suggestMealIdeas([], [], 3);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'suggest_meals' });
  });

  it('names what is about to go bad as inspiration, not a requirement', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);

    await suggestMealIdeas([], [], 3, undefined, ['Spinach — Use by today', 'Mushrooms — 2 days left']);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Spinach — Use by today');
    expect(content).toContain('Mushrooms — 2 days left');
    expect(content).toContain('never force one in');
    expect(content).toContain('completely fine');
  });

  it('adds no expiring-items text when none are given', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);

    await suggestMealIdeas([], [], 3);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content as string).not.toContain('close to going bad');
  });

  it('caps the expiring items named in the prompt', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(ideasResponse([])),
    } as Response);
    const many = Array.from({ length: 20 }, (_, i) => `Item ${i}`);

    await suggestMealIdeas([], [], 3, undefined, many);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Item 0');
    expect(content).not.toContain('Item 19');
  });
});

// ============================================================================
// draftMealRecipe (#1063)
// ============================================================================

describe('draftMealRecipe', () => {
  const AISLES = ['Produce', 'Meat', 'Pantry', 'Other'];
  const recipeResponse = (input: Record<string, unknown>) => toolUseResponse('draft_recipe', {
    items: [], steps: [], prepTasks: [], ...input,
  });
  const EMPTY_DRAFT = { ingredients: [], steps: [], prepTasks: [] };

  it('throws when no API key is configured', async () => {
    jest.spyOn(
      require('../store/useSettingsStore').useSettingsStore,
      'getState',
    ).mockReturnValue({ anthropicApiKey: '', aiFeatureConfig: TEST_AI_FEATURE_CONFIG });

    await expect(draftMealRecipe('Lemon chicken', AISLES, 4)).rejects.toThrow('No API key');
  });

  it('throws without hitting the network when the feature is turned off', async () => {
    jest.spyOn(
      require('../store/useSettingsStore').useSettingsStore,
      'getState',
    ).mockReturnValue({
      anthropicApiKey: 'test-key-does-not-hit-network',
      aiFeatureConfig: { ...TEST_AI_FEATURE_CONFIG, mealIdeas: { enabled: false, model: 'claude-haiku-5-5' } },
    });
    const spy = jest.spyOn(global, 'fetch');

    await expect(draftMealRecipe('Lemon chicken', AISLES, 4)).rejects.toThrow('AI feature disabled');
    expect(spy).not.toHaveBeenCalled();
  });

  it('makes no network call for an empty meal name', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(draftMealRecipe('   ', AISLES, 4)).resolves.toEqual(EMPTY_DRAFT);
    expect(spy).not.toHaveBeenCalled();
  });

  // A whole recipe comes back from one line of text, so the reply is what
  // takes the time, not the request.
  it('allows longer than the ordinary 15s before aborting', async () => {
    jest.useFakeTimers();
    jest.spyOn(global, 'fetch').mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        (init as RequestInit).signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const promise = draftMealRecipe('Lemon chicken', AISLES, 4);
    const assertion = expect(promise).rejects.toThrow('Request timed out');

    let settled = false;
    void promise.catch(() => { settled = true; });
    await jest.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(false);

    await jest.advanceTimersByTimeAsync(25_000);
    await assertion;
  });

  it('returns the drafted shopping list', async () => {
    mockFetchOnce(recipeResponse({
      items: [
        { name: 'chicken thighs', quantity: '1 kg', aisle: 'Meat' },
        { name: 'lemons', quantity: '2', aisle: 'Produce' },
      ],
    }));
    const result = await draftMealRecipe('Lemon chicken', AISLES, 4);
    expect(result.ingredients).toEqual([
      { name: 'chicken thighs', quantity: '1 kg', aisle: 'Meat', section: null, prep: null },
      { name: 'lemons', quantity: '2', aisle: 'Produce', section: null, prep: null },
    ]);
  });

  it('files an invented aisle under Other rather than trusting it', async () => {
    mockFetchOnce(recipeResponse({ items: [{ name: 'lemons', quantity: '2', aisle: 'Citrus Corner' }] }));
    const result = await draftMealRecipe('Lemon chicken', AISLES, 4);
    expect(result.ingredients[0].aisle).toBe('Other');
  });

  it('dedupes two spellings of the same item on the catalog key', async () => {
    mockFetchOnce(recipeResponse({
      items: [
        { name: 'Lemons', quantity: '2', aisle: 'Produce' },
        { name: 'lemons', quantity: '3', aisle: 'Produce' },
      ],
    }));
    const result = await draftMealRecipe('Lemon chicken', AISLES, 4);
    expect(result.ingredients).toHaveLength(1);
  });

  it('returns the method and any prep tasks', async () => {
    mockFetchOnce(recipeResponse({
      steps: ['Sear the chicken thighs.', 'Roast with the lemons at 200C for 30 minutes.'],
      prepTasks: [{ title: 'Marinate the chicken', daysAhead: 1 }],
    }));
    const result = await draftMealRecipe('Lemon chicken', AISLES, 4);
    expect(result.steps).toEqual(['Sear the chicken thighs.', 'Roast with the lemons at 200C for 30 minutes.']);
    expect(result.prepTasks).toEqual([{ title: 'Marinate the chicken', offsetDays: -1 }]);
  });

  it('throws on a non-OK HTTP response', async () => {
    mockFetchOnce({}, 401);
    await expect(draftMealRecipe('Lemon chicken', AISLES, 4)).rejects.toThrow('API error 401');
  });

  it('throws when the response contains no tool_use block', async () => {
    mockFetchOnce({ content: [{ type: 'text', text: 'hi' }] });
    await expect(draftMealRecipe('Lemon chicken', AISLES, 4)).rejects.toThrow('No suggestions returned');
  });

  it('names the meal, the serving count and the available aisles in the request', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(recipeResponse({})),
    } as Response);

    await draftMealRecipe('Lemon chicken', AISLES, 6);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Lemon chicken');
    expect(content).toContain('feed 6');
    expect(content).toContain('Produce');
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'draft_recipe' });
  });

  it('falls back to a four-serving quantity when servings is unknown', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(recipeResponse({})),
    } as Response);

    await draftMealRecipe('Lemon chicken', AISLES, null);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content as string).toContain('feed 4');
  });
});

// ============================================================================
// suggestSubstitutes (#1578)
// ============================================================================

describe('suggestSubstitutes', () => {
  it('throws when no API key is configured', async () => {
    jest.spyOn(require('../store/useSettingsStore').useSettingsStore, 'getState').mockReturnValueOnce({
      anthropicApiKey: '',
      aiFeatureConfig: TEST_AI_FEATURE_CONFIG,
    });
    await expect(suggestSubstitutes('Butter', [])).rejects.toThrow('No API key configured');
  });

  it('throws when the feature is disabled', async () => {
    jest.spyOn(require('../store/useSettingsStore').useSettingsStore, 'getState').mockReturnValueOnce({
      anthropicApiKey: 'test-key-does-not-hit-network',
      aiFeatureConfig: {
        ...TEST_AI_FEATURE_CONFIG,
        substitutes: { enabled: false, model: 'claude-haiku-5-5' },
      },
    });
    const spy = jest.spyOn(global, 'fetch');
    await expect(suggestSubstitutes('Butter', [])).rejects.toThrow('AI feature disabled');
    expect(spy).not.toHaveBeenCalled();
  });

  it('makes no network call for an empty item name', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(suggestSubstitutes('   ', [])).resolves.toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns validated suggestions, ratio and all', async () => {
    mockFetchOnce(
      toolUseResponse('suggest_substitutes', {
        substitutes: [
          { name: 'margarine' },
          { name: 'garlic powder', ratio_from: '1 clove', ratio_to: '1/4 tsp' },
        ],
      })
    );
    await expect(suggestSubstitutes('butter', [])).resolves.toEqual([
      { name: 'margarine', ratioFrom: null, ratioTo: null },
      { name: 'garlic powder', ratioFrom: '1 clove', ratioTo: '1/4 tsp' },
    ]);
  });

  it('drops a suggestion naming two ingredients', async () => {
    mockFetchOnce(
      toolUseResponse('suggest_substitutes', {
        substitutes: [{ name: 'milk + lemon juice' }, { name: 'sour cream' }],
      })
    );
    await expect(suggestSubstitutes('buttermilk', [])).resolves.toEqual([
      { name: 'sour cream', ratioFrom: null, ratioTo: null },
    ]);
  });

  it('excludes the item itself and whatever it already links to', async () => {
    mockFetchOnce(
      toolUseResponse('suggest_substitutes', {
        substitutes: [{ name: 'butter' }, { name: 'margarine' }, { name: 'ghee' }],
      })
    );
    await expect(suggestSubstitutes('butter', ['margarine'])).resolves.toEqual([
      { name: 'ghee', ratioFrom: null, ratioTo: null },
    ]);
  });

  it('throws when the response contains no tool_use block', async () => {
    mockFetchOnce({ content: [{ type: 'text', text: 'hi' }] });
    await expect(suggestSubstitutes('Butter', [])).rejects.toThrow('No suggestions returned');
  });

  it('throws on a non-OK HTTP response', async () => {
    mockFetchOnce({}, 401);
    await expect(suggestSubstitutes('Butter', [])).rejects.toThrow('API error 401');
  });

  it('names the item and excluded names in the request', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(toolUseResponse('suggest_substitutes', { substitutes: [] })),
    } as Response);

    await suggestSubstitutes('Butter', ['Margarine']);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content as string;
    expect(content).toContain('Butter');
    expect(content).toContain('Margarine');
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'suggest_substitutes' });
  });
});

describe('extractRecipe source provenance', () => {
  const AISLES2 = ['Produce', 'Pantry'];

  it('refuses a book title that is just the recipe name read twice', async () => {
    // A page whose running head is the chapter gives the model nothing to put
    // there, and the most available string on the page is the dish's own name.
    mockFetchOnce(toolUseResponse('extract_recipe', {
      name: 'Chocolate cake',
      items: [],
      sourceTitle: '  chocolate  cake ',
    }));
    const result = await extractRecipe('some recipe', AISLES2);
    expect(result.sourceTitle).toBeNull();
  });

  it('strips a "p." the schema asked the model to leave off', async () => {
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'Chili', items: [], sourcePage: 'p. 142' }));
    await expect(extractRecipe('x', AISLES2)).resolves.toMatchObject({ sourcePage: '142' });
  });

  it('keeps a spread as a range and roman numerals as they are', async () => {
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'A', items: [], sourcePage: '112 - 115' }));
    await expect(extractRecipe('x', AISLES2)).resolves.toMatchObject({ sourcePage: '112-115' });
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'B', items: [], sourcePage: 'xii' }));
    await expect(extractRecipe('x', AISLES2)).resolves.toMatchObject({ sourcePage: 'xii' });
  });

  it("refuses a locator that isn't a page number", async () => {
    // Same refusal referencePageNumber makes, at the other end of the pipe.
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'A', items: [], sourcePage: 'see overleaf' }));
    await expect(extractRecipe('x', AISLES2)).resolves.toMatchObject({ sourcePage: null });
  });

  it('refuses a source kind outside the known set', async () => {
    mockFetchOnce(toolUseResponse('extract_recipe', { name: 'A', items: [], sourceKind: 'zine' }));
    await expect(extractRecipe('x', AISLES2)).resolves.toMatchObject({ sourceType: null });
  });

  it('clamps a long title to a byline’s ceiling', async () => {
    mockFetchOnce(toolUseResponse('extract_recipe', {
      name: 'A', items: [], sourceTitle: `  ${'b'.repeat(100)}  `,
    }));
    const result = await extractRecipe('x', AISLES2);
    expect(result.sourceTitle).toHaveLength(60);
  });

  it('neither asks for nor returns a source when the caller has nowhere to put one', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_recipe', {
      name: 'A', items: [], sourceTitle: 'Nothing Fancy',
    }));
    const result = await extractRecipe('x', AISLES2, { includeSource: false });
    expect(result.sourceTitle).toBeNull();
    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.tools[0].input_schema.properties.sourceTitle).toBeUndefined();
  });
});

// ============================================================================
// extractReceipt
// ============================================================================

describe('extractReceipt', () => {
  const PHOTO = { base64: 'QUJD', mediaType: 'image/jpeg' as const };
  const OCR_TEXT = "TRADER JOE'S #453\nGV MLK 2% GAL\t3.48\nBANANAS\t1.29";

  const bodyOf = (spy: jest.SpyInstance) =>
    JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);

  describe('from text read on device', () => {
    it('sends a bare string rather than an image block', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt(OCR_TEXT);

      const content = bodyOf(spy).messages[0].content;
      expect(typeof content).toBe('string');
      expect(content).toContain('read off a photo of it by on-device text recognition');
      expect(content).toContain(`Receipt:\n${OCR_TEXT}`);
    });

    it('explains the tab that separates a row from its price', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt(OCR_TEXT);
      expect(bodyOf(spy).messages[0].content).toContain('separated from the rest by a tab');
    });

    it('warns that the recognition is uncorrected rather than clean', async () => {
      // The recogniser has language correction off on purpose, so shorthand
      // survives — at the cost of character noise the model has to see past.
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt(OCR_TEXT);
      expect(bodyOf(spy).messages[0].content).toContain('it does not correct what it reads');
    });

    it('still says what a receipt is, which is the half both paths share', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt(OCR_TEXT);
      const content = bodyOf(spy).messages[0].content;
      expect(content).toContain('Include only lines that are a thing that was bought');
      expect(content).toContain('BNLS SKNLS CHKN BRST');
    });

    it('reads the store, lines and date back the same way the photo path does', async () => {
      mockFetchOnce(toolUseResponse('extract_receipt', {
        storeName: "Trader Joe's",
        total: '4.77',
        date: '2026-08-30',
        lines: [{ label: 'GV MLK 2% GAL', name: 'milk', quantity: '1', price: '3.48' }],
      }));
      await expect(extractReceipt(OCR_TEXT)).resolves.toEqual({
        storeName: "Trader Joe's",
        totalMinor: 477,
        date: '2026-08-30',
        lines: [{ label: 'GV MLK 2% GAL', name: 'milk', quantity: '1', priceMinor: 348 }],
      });
    });

    it('refuses a date that does not exist rather than rolling it over', async () => {
      // new Date('2026-02-30') is March 2, not an error, so the shape and NaN
      // checks alone filed the trip two days late.
      mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [], date: '2026-02-30' }));
      expect((await extractReceipt(OCR_TEXT)).date).toBeNull();
      mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [], date: '2028-02-29' }));
      expect((await extractReceipt(OCR_TEXT)).date).toBe('2028-02-29');
    });

    it('makes no request at all for an empty reading', async () => {
      const spy = jest.spyOn(global, 'fetch');
      await expect(extractReceipt('   ')).resolves.toEqual({
        storeName: '', lines: [], totalMinor: null, date: null,
      });
      expect(spy).not.toHaveBeenCalled();
    });

    it('caps a runaway reading rather than sending an unbounded request', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt('X'.repeat(9_000));
      const content = bodyOf(spy).messages[0].content as string;
      expect(content).toContain('X'.repeat(6_000));
      expect(content).not.toContain('X'.repeat(6_001));
    });
  });

  describe('from a photo', () => {
    it('still sends the image block ahead of the text block', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt(PHOTO);

      const content = bodyOf(spy).messages[0].content;
      expect(content[0]).toEqual({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' },
      });
      expect(content[1].type).toBe('text');
      // The photo prompt, not the recognised-text one.
      expect(content[1].text).toContain('This is a photo of a store receipt');
      expect(content[1].text).not.toContain('Receipt:\n');
    });

    it('keeps its own refusal, which is about the photo rather than the text', async () => {
      const spy = mockFetchOnce(toolUseResponse('extract_receipt', { storeName: '', lines: [] }));
      await extractReceipt(PHOTO);
      expect(bodyOf(spy).messages[0].content[1].text)
        .toContain('too blurry, too dark, cut off');
    });

    it('makes no request at all for an empty photo', async () => {
      const spy = jest.spyOn(global, 'fetch');
      await expect(extractReceipt({ base64: '', mediaType: 'image/jpeg' })).resolves.toEqual({
        storeName: '', lines: [], totalMinor: null, date: null,
      });
      expect(spy).not.toHaveBeenCalled();
    });
  });
});

// ============================================================================
// readLabelPhotoWithAi / nutritionLabelPhotoAiAvailable
// ============================================================================

describe('extractCalendarEvents', () => {
  it('refuses a date that does not exist rather than rolling it over', async () => {
    // Same check as the receipt's: new Date('2026-02-30') is March 2, so the
    // event would have been drafted two days late.
    mockFetchOnce(toolUseResponse('extract_calendar_events', {
      events: [
        { title: 'Dentist', date: '2026-02-30', time: '', location: '', notes: '' },
        { title: 'Flight', date: '2028-02-29', time: '', location: '', notes: '' },
      ],
    }));
    const events = await extractCalendarEvents('Dentist Feb 30. Flight Feb 29 2028.');
    expect(events.map(e => e.date)).toEqual([null, '2028-02-29']);
  });
});

describe('extractTasks', () => {
  it('reads tasks, refusing a date that does not exist', async () => {
    mockFetchOnce(toolUseResponse('extract_tasks', {
      tasks: [
        { title: 'Call the dentist', date: '2026-10-30', notes: '555-0100' },
        { title: 'Pay the invoice', date: '2026-02-30', notes: '' },
      ],
    }));
    const tasks = await extractTasks('Call the dentist Fri. Pay the invoice.');
    expect(tasks).toEqual([
      { title: 'Call the dentist', date: '2026-10-30', notes: '555-0100' },
      { title: 'Pay the invoice', date: null, notes: '' },
    ]);
  });

  it('makes no request for an empty photo or empty text', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(extractTasks({ base64: '', mediaType: 'image/png' })).resolves.toEqual([]);
    await expect(extractTasks('   ')).resolves.toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('sends the photo and today\'s logical date', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_tasks', { tasks: [] }));
    await extractTasks({ base64: 'AAAA', mediaType: 'image/png' });
    const body = JSON.parse((spy.mock.calls[0]?.[1] as RequestInit).body as string);
    const content = body.messages[0].content as { type: string; text?: string }[];
    expect(content[0].type).toBe('image');
    expect(content[1].text).toMatch(/Today is \d{4}-\d{2}-\d{2}/);
  });

  it('sends every image of a multi-image source, in order, and says so in the prompt', async () => {
    const spy = mockFetchOnce(toolUseResponse('extract_tasks', { tasks: [] }));
    await extractTasks([
      { base64: 'AAAA', mediaType: 'image/jpeg' },
      { base64: '', mediaType: 'image/jpeg' },
      { base64: 'BBBB', mediaType: 'image/jpeg' },
    ]);
    const body = JSON.parse((spy.mock.calls[0]?.[1] as RequestInit).body as string);
    const content = body.messages[0].content as { type: string; text?: string; source?: { data: string } }[];
    expect(content.filter(c => c.type === 'image').map(c => c.source?.data)).toEqual(['AAAA', 'BBBB']);
    expect(content[2].text).toContain('These are 2 screenshots');
  });

  it('throws when the feature is switched off', async () => {
    mockSettings.aiFeatureConfig.taskImport.enabled = false;
    await expect(extractTasks('Buy milk')).rejects.toThrow('AI feature disabled');
  });
});

describe('parseExtractedTasks', () => {
  it('drops blank titles and a repeat of the same title on the same day', () => {
    expect(parseExtractedTasks([
      { title: '  ', date: '', notes: '' },
      { title: 'Call Sam', date: '2026-10-30', notes: '' },
      { title: 'call sam', date: '2026-10-30', notes: 'again' },
      { title: 'Call Sam', date: '2026-11-02', notes: '' },
    ]).map(t => [t.title, t.date])).toEqual([
      ['Call Sam', '2026-10-30'],
      ['Call Sam', '2026-11-02'],
    ]);
  });

  it('answers an empty list for anything that is not an array', () => {
    expect(parseExtractedTasks(undefined)).toEqual([]);
    expect(parseExtractedTasks('tasks')).toEqual([]);
  });

  it('caps the list at 20', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ title: `Task ${i}`, date: '', notes: '' }));
    expect(parseExtractedTasks(many)).toHaveLength(20);
  });
});

describe('nutritionLabelPhotoAiAvailable', () => {
  it('is true with the feature on and a key configured', () => {
    expect(nutritionLabelPhotoAiAvailable()).toBe(true);
  });

  it('is false with no key, even though the feature is on', () => {
    mockSettings.anthropicApiKey = '';
    expect(nutritionLabelPhotoAiAvailable()).toBe(false);
  });

  it('is false with the feature switched off, even with a key', () => {
    mockSettings.aiFeatureConfig.nutritionLabelPhoto.enabled = false;
    expect(nutritionLabelPhotoAiAvailable()).toBe(false);
  });
});

describe('recipeNutritionEstimateAvailable', () => {
  it('is true with the feature on and a key configured', () => {
    expect(recipeNutritionEstimateAvailable()).toBe(true);
  });

  it('is false with no key, even though the feature is on', () => {
    mockSettings.anthropicApiKey = '';
    expect(recipeNutritionEstimateAvailable()).toBe(false);
  });

  it('is false with the feature switched off, even with a key', () => {
    mockSettings.aiFeatureConfig.recipeNutritionEstimate.enabled = false;
    expect(recipeNutritionEstimateAvailable()).toBe(false);
  });
});

describe('estimateRecipeNutrition', () => {
  it('reads a complete reply', async () => {
    mockFetchOnce(toolUseResponse('estimate_recipe', {
      amounts: { calorieKcal: 1800, proteinG: 90 },
      confidence: 'medium',
    }));
    const estimate = await estimateRecipeNutrition('Chili', 4, ['1 lb ground beef', '1 can kidney beans']);
    expect(estimate).toEqual({ amounts: { calorieKcal: 1800, proteinG: 90 }, confidence: 'medium' });
  });

  it('sends the title, servings and ingredient lines in the prompt', async () => {
    const spy = mockFetchOnce(toolUseResponse('estimate_recipe', { amounts: { calorieKcal: 1800 }, confidence: 'low' }));
    await estimateRecipeNutrition('Chili', 4, ['1 lb ground beef', '1 can kidney beans']);
    const body = JSON.parse((spy.mock.calls[0]?.[1] as RequestInit).body as string);
    const prompt = body.messages[0].content as string;
    expect(prompt).toContain('Chili');
    expect(prompt).toContain('It makes 4 servings.');
    expect(prompt).toContain('- 1 lb ground beef');
    expect(prompt).toContain('- 1 can kidney beans');
  });

  it("says the recipe doesn't state servings rather than inventing a count", async () => {
    const spy = mockFetchOnce(toolUseResponse('estimate_recipe', { amounts: { calorieKcal: 1800 }, confidence: 'low' }));
    await estimateRecipeNutrition('Chili', null, ['1 lb ground beef']);
    const body = JSON.parse((spy.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(body.messages[0].content).toContain("It doesn't say how many servings it makes.");
  });

  it('throws with no ingredient lines rather than asking about nothing', async () => {
    await expect(estimateRecipeNutrition('Chili', 4, [])).rejects.toThrow('No estimate returned');
  });

  it('throws when the reply has no usable figures', async () => {
    mockFetchOnce(toolUseResponse('estimate_recipe', { amounts: {}, confidence: 'low' }));
    await expect(estimateRecipeNutrition('Chili', 4, ['1 lb ground beef'])).rejects.toThrow('No estimate returned');
  });

  it('throws when the feature is disabled', async () => {
    mockSettings.aiFeatureConfig.recipeNutritionEstimate.enabled = false;
    await expect(estimateRecipeNutrition('Chili', 4, ['1 lb ground beef'])).rejects.toThrow('AI feature disabled');
  });
});

describe('readLabelPhotoWithAi', () => {
  const PHOTO = { base64: 'QUJD', mediaType: 'image/jpeg' as const };

  const bodyOf = (spy: jest.SpyInstance) =>
    JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);

  it('sends the image block ahead of the text block', async () => {
    const spy = mockFetchOnce(toolUseResponse('read_nutrition_label', { columns: [] }));
    await readLabelPhotoWithAi(PHOTO);

    const content = bodyOf(spy).messages[0].content;
    expect(content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' },
    });
    expect(content[1].type).toBe('text');
    expect(content[1].text).toContain('This is a photo of a printed nutrition facts panel');
  });

  it('does not call the network for an empty image', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(readLabelPhotoWithAi({ base64: '', mediaType: 'image/jpeg' })).resolves.toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('reads a single column of transcribed figures into stored units', async () => {
    mockFetchOnce(toolUseResponse('read_nutrition_label', {
      servingText: '2 cookies (30g)',
      servingGrams: '30',
      columns: [{
        basis: 'perServing',
        calorieKcal: '140', fatG: '6g', satFatG: '2.5g', carbsG: '20g',
        fiberG: '1g', sugarG: '11g', proteinG: '1g', sodiumMg: '105mg',
        caffeineMg: '', waterMl: '', salt: '',
      }],
    }));
    await expect(readLabelPhotoWithAi(PHOTO)).resolves.toEqual({
      servingText: '2 cookies (30g)',
      servingGrams: 30,
      columns: [{
        basis: 'perServing',
        amounts: {
          calorieKcal: 140, fatG: 6, satFatG: 2.5, carbsG: 20,
          fiberG: 1, sugarG: 11, proteinG: 1, sodiumMg: 105,
        },
      }],
    });
  });

  it('converts a transcribed salt figure to sodium when sodium was not printed', async () => {
    mockFetchOnce(toolUseResponse('read_nutrition_label', {
      columns: [{
        basis: '', calorieKcal: '', fatG: '', satFatG: '', carbsG: '',
        fiberG: '', sugarG: '', proteinG: '', sodiumMg: '', caffeineMg: '', waterMl: '',
        salt: '1.2g',
      }],
    }));
    const read = await readLabelPhotoWithAi(PHOTO);
    expect(read?.columns[0].amounts.sodiumMg).toBe(480);
  });

  it('leaves a printed sodium figure alone rather than overwriting it with a salt one', async () => {
    mockFetchOnce(toolUseResponse('read_nutrition_label', {
      columns: [{
        basis: '', calorieKcal: '', fatG: '', satFatG: '', carbsG: '',
        fiberG: '', sugarG: '', proteinG: '', sodiumMg: '105mg', caffeineMg: '', waterMl: '',
        salt: '1.2g',
      }],
    }));
    const read = await readLabelPhotoWithAi(PHOTO);
    expect(read?.columns[0].amounts.sodiumMg).toBe(105);
  });

  it('drops a column that came back with no readable figure at all', async () => {
    mockFetchOnce(toolUseResponse('read_nutrition_label', {
      columns: [
        {
          basis: 'per100g', calorieKcal: '140', fatG: '', satFatG: '', carbsG: '',
          fiberG: '', sugarG: '', proteinG: '', sodiumMg: '', caffeineMg: '', waterMl: '',
        },
        {
          basis: '', calorieKcal: '', fatG: '', satFatG: '', carbsG: '',
          fiberG: '', sugarG: '', proteinG: '', sodiumMg: '', caffeineMg: '', waterMl: '',
        },
      ],
    }));
    const read = await readLabelPhotoWithAi(PHOTO);
    expect(read?.columns).toHaveLength(1);
  });

  it('returns null when the photo is not a readable panel at all', async () => {
    mockFetchOnce(toolUseResponse('read_nutrition_label', { columns: [] }));
    await expect(readLabelPhotoWithAi(PHOTO)).resolves.toBeNull();
  });

  it('throws when the feature is switched off, same as every other extractor', async () => {
    mockSettings.aiFeatureConfig.nutritionLabelPhoto.enabled = false;
    await expect(readLabelPhotoWithAi(PHOTO)).rejects.toThrow('AI feature disabled');
  });

  it('maps a network failure through describeAIError like the rest of the file', async () => {
    mockFetchOnce({}, 500);
    await expect(readLabelPhotoWithAi(PHOTO)).rejects.toThrow('API error 500');
  });
});

describe('estimateMealNutrition web search', () => {
  const ESTIMATE = {
    label: 'Big Mac, McDonald\'s',
    quantity: '1 burger',
    amounts: { calorieKcal: 590 },
    basis: 'published',
    confidence: 'high',
    attribution: 'McDonald\'s',
    questions: [],
  };
  const reply = (input: object) => ({ content: [{ type: 'tool_use', name: 'estimate_meal', input }] });
  const bodyOf = (spy: jest.SpyInstance, call = 0) => JSON.parse(spy.mock.calls[call][1].body as string);

  it('forces the tool and sends no search tool while the switch is off', async () => {
    const spy = mockFetchOnce(reply(ESTIMATE));
    await estimateMealNutrition('Big Mac');
    const body = bodyOf(spy);
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'estimate_meal' });
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(['estimate_meal']);
  });

  it('adds the search tool and lets the model choose when the switch is on', async () => {
    mockSettings.aiFeatureConfig.nutritionEstimate.webSearch = true;
    const spy = mockFetchOnce({
      content: [
        { type: 'server_tool_use', name: 'web_search', input: { query: 'big mac nutrition' } },
        { type: 'tool_use', name: 'estimate_meal', input: ESTIMATE },
      ],
    });
    const result = await estimateMealNutrition('Big Mac');
    const body = bodyOf(spy);
    expect(body.tool_choice).toEqual({ type: 'auto' });
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(['estimate_meal', 'web_search']);
    expect(result.basis).toBe('published');
  });

  it('falls back to the plain forced call when the search turn never calls the tool', async () => {
    mockSettings.aiFeatureConfig.nutritionEstimate.webSearch = true;
    const spy = mockFetchOnce({ stop_reason: 'pause_turn', content: [{ type: 'text', text: 'searching' }] });
    spy.mockResolvedValueOnce({ ok: true, status: 200, json: () => Promise.resolve(reply(ESTIMATE)) } as Response);
    const result = await estimateMealNutrition('Big Mac');
    expect(spy).toHaveBeenCalledTimes(2);
    expect(bodyOf(spy, 1).tool_choice).toEqual({ type: 'tool', name: 'estimate_meal' });
    expect(result.label).toContain('Big Mac');
  });

  it('falls back when the search request itself fails', async () => {
    mockSettings.aiFeatureConfig.nutritionEstimate.webSearch = true;
    const spy = mockFetchOnce({}, 500);
    spy.mockResolvedValueOnce({ ok: true, status: 200, json: () => Promise.resolve(reply(ESTIMATE)) } as Response);
    await expect(estimateMealNutrition('Big Mac')).resolves.toBeDefined();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('estimateMealNutrition with a photo', () => {
  const PHOTO = { base64: 'QUJD', mediaType: 'image/jpeg' as const };
  const reply = (input: object) => ({ content: [{ type: 'tool_use', name: 'estimate_meal', input }] });
  const ESTIMATE = { label: 'Chicken burrito bowl', quantity: '1 large bowl (about 550 g)', amounts: { calorieKcal: 780 }, basis: 'typical', confidence: 'medium', questions: [] };

  it('sends the photo ahead of the text, and asks about the one in the photo when nothing was typed', async () => {
    const spy = mockFetchOnce(reply(ESTIMATE));
    const result = await estimateMealNutrition('', [], PHOTO);
    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    const content = body.messages[0].content;
    expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } });
    expect(content[1]).toEqual({ type: 'text', text: 'The meal:\nThe one in the photo.' });
    expect(body.system).toContain('judge the portion from the photo');
    expect(result.label).toBe('Chicken burrito bowl');
  });

  it('keeps typed words beside the photo', async () => {
    const spy = mockFetchOnce(reply(ESTIMATE));
    await estimateMealNutrition('burrito bowl, no rice', [], PHOTO);
    const content = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string).messages[0].content;
    expect(content[1].text).toBe('The meal:\nburrito bowl, no rice');
  });

  it('says there was no food in the photo when the reply names nothing', async () => {
    mockFetchOnce(reply({ ...ESTIMATE, label: '', amounts: {} }));
    const failure = estimateMealNutrition('', [], PHOTO);
    await expect(failure).rejects.toThrow('No food in the photo');
    expect(describeAIError(new Error('No food in the photo'))).toMatch(/No meal could be made out/);
  });

  it('still refuses an empty description with no photo', async () => {
    await expect(estimateMealNutrition('  ')).rejects.toThrow('No estimate returned');
  });
});

// ============================================================================
// draftWorkoutFromText
// ============================================================================

describe('draftWorkoutFromText', () => {
  const options = {
    exerciseNames: ['Bench press', 'Cable fly', 'Bench press'], unit: 'lb' as const, today: '2026-10-21',
    context: { routines: [], workouts: [] }, unavailable: [] as string[], restSeconds: 90,
  };
  const reply = { title: 'Push', exercises: [{ name: 'Bench press', sets: [{ kind: 'working', reps: 5, weight: 185 }] }] };

  it('reads the reply into a draft, asking for the one tool and sending the library by name', async () => {
    const fetchSpy = mockFetchOnce(toolUseResponse('draft_workout', reply));

    const draft = await draftWorkoutFromText('  bench 3x5 at 185  ', 'routine', options);

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'draft_workout' });
    expect(body.messages[0].content).toContain('bench 3x5 at 185');
    expect(body.messages[0].content).toContain('Bench press; Cable fly');
    expect(body.system).toContain('in lb');
    expect(draft.exercises[0]).toMatchObject({ name: 'Bench press' });
    expect(draft.exercises[0].sets[0]).toMatchObject({ reps: 5, weight: 185 });
  });

  it('tells the model the logical day only when recording a workout that happened', async () => {
    const log = mockFetchOnce(toolUseResponse('draft_workout', reply));
    await draftWorkoutFromText('squats yesterday', 'log', options);
    expect(JSON.parse((log.mock.calls[0][1] as RequestInit).body as string).system).toContain('Today is 2026-10-21');

    const plan = mockFetchOnce(toolUseResponse('draft_workout', reply));
    await draftWorkoutFromText('push day', 'routine', options);
    // The same spy answers both calls, so this one is the latest, not the first.
    expect(JSON.parse((plan.mock.calls[plan.mock.calls.length - 1][1] as RequestInit).body as string).system).not.toContain('Today is');
  });

  it('sends the routines and recent workouts only when there are some', async () => {
    const spy = mockFetchOnce(toolUseResponse('draft_workout', reply));
    await draftWorkoutFromText('my usual but only upper body', 'routine', {
      ...options,
      context: { routines: ['Push A: Bench press 3x5 @ 185 lb'], workouts: ['Full body: Squat 3x5 @ 225 lb'] },
    });
    const content = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string).messages[0].content;
    expect(content).toContain('Their routines:\nPush A: Bench press 3x5 @ 185 lb');
    expect(content).toContain('Their recent workouts, newest first:\nFull body: Squat 3x5 @ 225 lb');

    const bare = mockFetchOnce(toolUseResponse('draft_workout', reply));
    await draftWorkoutFromText('bench 3x5', 'routine', options);
    const plain = JSON.parse((bare.mock.calls[bare.mock.calls.length - 1][1] as RequestInit).body as string).messages[0].content;
    expect(plain).not.toContain('Their routines');
    expect(plain).not.toContain('Their recent workouts');
  });

  it('lets a plan be filled out to a length, never with what the gym lacks, and leaves a record alone', async () => {
    const asked = { ...options, unavailable: ['Cable fly'] };
    const sent = (spy: ReturnType<typeof mockFetchOnce>) =>
      JSON.parse((spy.mock.calls[spy.mock.calls.length - 1][1] as RequestInit).body as string);

    const plan = mockFetchOnce(toolUseResponse('draft_workout', reply));
    await draftWorkoutFromText('pull ups and other upper body stuff, 20 minutes', 'routine', asked);
    expect(sent(plan).system).toContain('choose the rest yourself');
    expect(sent(plan).system).toContain('10 minutes is about 5 sets');
    expect(sent(plan).messages[0].content).toContain('Not possible at their gym:\nCable fly');

    const log = mockFetchOnce(toolUseResponse('draft_workout', reply));
    await draftWorkoutFromText('pull ups yesterday', 'log', asked);
    expect(sent(log).system).not.toContain('choose the rest yourself');
    expect(sent(log).messages[0].content).not.toContain('Not possible at their gym');
  });

  it('says no exercises were described for a reply with none, without a request for a blank description', async () => {
    mockFetchOnce(toolUseResponse('draft_workout', { exercises: [] }));
    await expect(draftWorkoutFromText('hmm', 'routine', options)).rejects.toThrow('No exercises described');
    await expect(draftWorkoutFromText('   ', 'routine', options)).rejects.toThrow('No answer returned');
  });

  it('throws when the feature is switched off', async () => {
    mockSettings.aiFeatureConfig.workoutDraft.enabled = false;
    await expect(draftWorkoutFromText('push day', 'routine', options)).rejects.toThrow('AI feature disabled');
  });
});
