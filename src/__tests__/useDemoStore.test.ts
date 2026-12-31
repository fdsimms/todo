/**
 * Demo mode swaps the whole SQLite data source out from under the stores, so
 * what needs proving here is containment: while it's on, nothing reads or
 * writes the user's real database, and turning it off puts everything back
 * exactly as it was.
 *
 * expo-sqlite is mocked with better-sqlite3 keyed BY DATABASE NAME (unlike
 * database.test.ts, which only ever needs one), so 'todo.db' and 'demo.db'
 * are genuinely separate stores and a leak between them would show up as a
 * real test failure rather than being papered over by a shared handle.
 */
import { hasKeptCharge } from '../utils/keptCharge';
import { addMonths } from 'date-fns/addMonths';
import { isWandermentLink } from '../utils/wandermentSync';
import { auditCatalog } from '../utils/catalogAudit';
import { listItemFinder } from '../utils/listMode';
import { splitIngredientAnd } from '../utils/recipeUtils';
import { addDays } from 'date-fns/addDays';
import { subDays } from 'date-fns/subDays';
import { useAlarmStore } from '../store/useAlarmStore';
import { useDemoStore } from '../store/useDemoStore';
import { bestStreakOf, isStreakAtRecord } from '../utils/streakRecord';
import { isCleanToday, isFailedToday } from '../utils/negativeHabits';
import { MIN_ROTATION_ITEMS, plannedRotationItem, rotationTargetTotal } from '../utils/rotation';
import { LENS_SETTING_KEYS, useTaskStore } from '../store/useTaskStore';
import { useNfcKeyStore } from '../store/useNfcKeyStore';
import { useAppGroupStore } from '../store/useAppGroupStore';
import { useFastStore } from '../store/useFastStore';
import { readSavedLinks } from '../utils/savedLinks';
import { useCategoryStore } from '../store/useCategoryStore';
import { usePersonStore } from '../store/usePersonStore';
import { personUndated, personWaiting } from '../utils/personHistory';
import { usePersonGroupStore } from '../store/usePersonGroupStore';
import { useProjectStore, projectDecisions, projectProgress, projectAnswerTallies, describeAnswerTally } from '../store/useProjectStore';
import { nextPullCandidate } from '../utils/projectPull';
import { useProjectCategoryStore } from '../store/useProjectCategoryStore';
import { projectCardCaption } from '../utils/projectList';
import { isHeldBack, isQuotaOnPace, isTaskDeferred, isTaskNotNeeded, isTaskVisible } from '../utils/visibilityUtils';
import { isDraft } from '../utils/projectPause';
import { proratedFrom } from '../utils/quotaSchedule';
import { isMorningCheckInCandidate } from '../utils/morningCheckIn';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { calibrationFrom, MIN_CALIBRATION_SAMPLES } from '../utils/estimateCalibration';
import { useFocusStore } from '../store/useFocusStore';
import { useUnattendedStore } from '../store/useUnattendedStore';
import { readAgentNotes } from '../utils/agentNotes';
import { isFocusRunning } from '../utils/focusPlan';
import { itemsOnList } from '../utils/groceryLists';
import { cartBudgetStanding, describeCartTotal, estimateCartTotal } from '../utils/groceryPrice';
import { OTHER_AISLE } from '../utils/groceryAisles';
import { shopWalkOrder } from '../utils/groceryShops';
import { useGroceryStore } from '../store/useGroceryStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { isNutrientOnlyEntry } from '../utils/nutrientLog';
import { supplementDoseIdOf } from '../utils/supplementDose';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { usePendingEstimateStore } from '../store/usePendingEstimateStore';
import { currentEstimateFactor, describeFoodLogEntry, estimateParts, foodLogEntryEdit, foodLogTotals, recallAmount, scalePanelToAmount, wholeEstimate } from '../utils/foodLog';
import { foodLastAmounts, helpingAgain, recentUnlinkedHelpings } from '../utils/foodLogRecents';
import { alcoholGramsOf } from '../utils/alcohol';
import { isWaterEntry } from '../utils/waterLog';
import { foodDayInputs, foodKeyNames, hasNutritionData, nutrientAverages, nutritionCounts, produceAverage, sourceMix } from '../utils/nutritionStats';
import { packageHelping } from '../utils/scanPortion';
import { targetedNutrients } from '../utils/nutritionTargets';
import { NUTRIENT_KEYS } from '../types';
import { useTemplateStore } from '../store/useTemplateStore';
import { extractPlaceholders, declaresRunPlaceholder } from '../utils/templateUtils';
import { awaySpanOf, awayStatus, awayNights, nextAwayProject } from '../utils/awayDates';
import { pantryEntries } from '../utils/grocerySuggest';
import { substituteQuantity, substitutesFor } from '../utils/itemSubs';
import { standingSwapMap } from '../utils/standingSwaps';
import { eitherPairsInUse } from '../utils/itemEither';
import { annotateSteps, stepIngredientLines } from '../utils/stepIngredients';
import { coveringVariety, varietyIndex } from '../utils/itemVarieties';
import { normalizeGtin } from '../utils/gtin';
import { nutritionFor } from '../utils/foodNutrition';
import { servingsPerPackage } from '../utils/scanPortion';
import { classifyPlanned, plannedIngredientsForRecipe } from '../utils/mealPlanGroceries';
import { activeComponents, activeIngredients, entryResolution, flattenRecipeIngredients, recipeMap } from '../utils/recipeComponents';
import { catalogMatchSummary, matchIngredientsToCatalog } from '../utils/ingredientCatalogMatch';
import { cookSteps, stepsFromNotes } from '../utils/cookMode';
import type { Recipe } from '../types';
import { kitchenEvents, kitchenHistoryDays } from '../utils/kitchenHistory';
import { mealSlotSourceId, parseMealSlotSource } from '../utils/mealSlotTasks';
import type { MealSlot } from '../types';
import {
  countLikelyInPantry,
  pantryCoverageFacts,
  recipeFacts,
  pantryCoverageForRecipe,
  scoreRecipeAgainstCatalog,
} from '../utils/recipeUtils';
import { taskKindOf } from '../utils/taskKinds';
import { apportionedMinutes, timerSegments } from '../utils/timerSegments';
import { followUpTaskDraftIsEmpty, followUpTaskEndRule, followUpTaskRule } from '../utils/followUpTask';
import { isDialable } from '../utils/phone';
import { resolveTitleRules, titleRuleBacklog } from '../utils/titleRules';
import { useRecipeStore } from '../store/useRecipeStore';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { useSharedLinkStore } from '../store/useSharedLinkStore';
import { sharedLinkLabel } from '../utils/sharedRecipeLinks';
import { liveReminderRemovals } from '../utils/reminderRemovals';
import { useReminderRemovalStore } from '../store/useReminderRemovalStore';
import { isRepeatingTimer, isStepTimerRunning, parseStepDurations, stepDurationOffers, stepTimerRemaining } from '../utils/stepTimers';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useMealSkipStore } from '../store/useMealSkipStore';
import { usePersonNoteStore } from '../store/usePersonNoteStore';
import { useMoodStore } from '../store/useMoodStore';
import { useAgentSuggestionStore } from '../store/useAgentSuggestionStore';
import { useMilestoneStore } from '../store/useMilestoneStore';
import { useExperimentStore } from '../store/useExperimentStore';
import { experimentResult, experimentSummary } from '../utils/experiments';
import { useCookwareStore } from '../store/useCookwareStore';
import { effectiveCookwareType } from '../utils/cookware';
import { useJournalStore } from '../store/useJournalStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { useCheckInStore } from '../store/useCheckInStore';
import { frequencyTrend, medicationFor, milestoneOffers } from '../utils/medicationLog';
import { limitStatus, prefsFor, supplyRemaining } from '../utils/medicationSettings';
import { canClaimReward, isBountyLive } from '../utils/rewards';
import { useRewardStore } from '../store/useRewardStore';
import { useUnlockStore } from '../store/useUnlockStore';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useGymStore } from '../store/useGymStore';
import { lastTimeSplit } from '../utils/lastTimeGym';
import { catalogExercise } from '../utils/exerciseCatalog';
import { linkFor } from '../constants/linkApps';
import { buildMoodDays, contextTagMoodContrasts, describeNutrientInsight, lowMoodRun, foodMoodContrasts, foodPairedDays, symptomFoodContrasts, milestoneMoodContrast, moodCompletionInsight, nutrientInsight, screenTimeMoodContrasts, symptomMoodContrasts, taskContrastTitles, taskMoodContrasts, trainingDayMoodContrast, MIN_PAIRED_DAYS } from '../utils/moodInsights';
import { analyzeExercise, recordSessions, trainingDays } from '../utils/workoutRecords';
import { currentProgram, programProgress } from '../utils/workoutProgram';
import { programHistory, routineHistory } from '../utils/routineVersions';
import { loadContextFor, proposeNext, schemeFor } from '../utils/workoutProgression';
import { daysBetween } from '../utils/exerciseChart';
import { contextTagVocabulary, severityForRating, symptomVocabulary } from '../utils/moodLog';
import { MOOD_LOG_TITLE, MOOD_NUDGE_TITLE, moodLogSourceId, moodNudgeNotes, wantsMoodNudge } from '../utils/moodTasks';
import { followedWaterTaskDoneOn, WATER_SHORTFALL_NOTES, waterShortfallTitle } from '../utils/waterShortfallTasks';
import { isMissed, isRealCompletion, mostMissed } from '../utils/missed';
import { goalDirection } from '../utils/weightGoal';
import { lookBacks } from '../utils/moodHistory';
import { daysReachingWordGoal, diaryEntries, entriesOfKind, journalStats, onThisDay } from '../utils/journal';
import { parseJournalMarkdown } from '../utils/journalMarkdown';
import { isStaleNote } from '../utils/personNotes';
import { personBackfillFieldCounts, PERSON_BACKFILL_FIELDS } from '../utils/peopleBackfill';
import { itemBackfillFieldCounts, ITEM_BACKFILL_FIELDS } from '../utils/itemBackfill';
import { recipeBackfillFieldCounts, RECIPE_BACKFILL_FIELDS } from '../utils/recipeBackfill';
import { taskYearRange, timeTogetherInRange } from '../utils/peopleStats';
import { PERSON_NOTE_KINDS } from '../types';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { symptomDetailFor } from '../utils/symptomDetails';
import { useTransitStore } from '../store/useTransitStore';
import { shouldNudgePostpone, DEFAULT_POSTPONE_THRESHOLD, driftingTasks } from '../utils/postpone';
import { dbGetScreenTimeDays, dbRuleMarkSpent, initDatabase, isUsingDemoDatabase } from '../db/database';
import { dayKeyOf, dayKeyToDate, getCurrentDayStart, getDeadlineFromOffset, getLogicalToday } from '../utils/dateUtils';
import { eventTaskRuleIdOf } from '../utils/eventTasks';
import { TRAVEL_LEAD_MINUTES_DEFAULT, travelDisruptionNote, travelSourceOf, travelSourceStart } from '../utils/travelTasks';
import { openLeavePrep } from '../utils/leavePrep';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { countPlannedSlots, MEAL_PLAN_NUDGE_SLOT_COUNT } from '../utils/mealPlanNudge';
import { RECIPE_MEAL_TYPES, LEFTOVER_KEEP_DAYS_DEFAULT } from '../types';
import { freshnessOf, isLiveLeftover, needsAttention, suggestableLeftovers } from '../utils/leftovers';
import { liveExpiresAt, openShelfLifeDaysFor } from '../utils/groceryShelfLife';
import {
  cookingWindow,
  hasCookingData,
  leftoverHistoryIn,
  mealCookCounts,
  mostCookedRecipes,
} from '../utils/cookingStats';
import { buildTodayProjectBands } from '../utils/todayProjectBands';
import { buildKitchenSections, kitchenFacts, FREEZER_SECTION, kitchenInventory, useUpEntries } from '../utils/kitchenInventory';
import { useUpRecipes } from '../utils/useUpRecipes';
import { recipeIndex } from '../utils/mealPlan';
import { journalEntryLink, sealedEntries } from '../utils/journal';
import { collectPlannedIngredients } from '../utils/mealPlanGroceries';
import { probablyHaveReason } from '../utils/grocerySuggest';
import { describeDisposalHistory, wantsShelfLifePrompt } from '../utils/itemDisposal';
import { projectQuietDays, wantedProjectReviews } from '../utils/projectReviewTasks';
import { upcomingWeekend } from '../utils/weekendTasks';
import { wantedPantryChecks } from '../utils/pantryCheckTasks';
import { backfillAreaOf } from '../utils/backfillTasks';
import { backfillFieldCounts } from '../utils/fieldBackfill';
import { buildPantryReviewDeck } from '../utils/pantryReview';
import { MIN_PANTRY_REVIEW_CARDS, stalePantryReviewTasks } from '../utils/pantryReviewTasks';
import { mealShortfallRows, staleMealShortfallTasks } from '../utils/mealShortfallTasks';
import { staleMealLogNudgeTasks } from '../utils/mealLogNudgeTasks';
import { staleMealThawTasks } from '../utils/mealThawTasks';
import {
  describePlannedSlot,
  describeSlotLog,
  loggedMealSlotKeys,
  mealDayCoverage,
  unloggedPlannedSlots,
} from '../utils/mealLogCoverage';
import {
  canHoldSupply,
  describeSupply,
  describeSupplyStock,
  suppliesStockedFrom,
  supplyReorderReason,
  describeSupplyOnOrder,
  wantedSupplyReorders,
} from '../utils/supply';
import { findProjectStalls } from '../utils/projectPull';
import { planTrip, summarizeTrip, describeShopCoverage } from '../utils/shoppingTrip';
import {
  cheapestShopFor,
  describePriceStanding,
  describeShopPrices,
  pricedSince,
  priceStandingFor,
  shopPricesFor,
} from '../utils/groceryPrice';
import { recipeCostFacts, estimateRecipeCost } from '../utils/recipeCost';
import {
  describeRecipeNutrition,
  perServing,
  recipeNutrition,
  recipeNutritionLines,
} from '../utils/recipeNutrition';
import { PAN_OIL_SHARE } from '../utils/panOil';
import { weighableLine } from '../utils/ingredientGrams';
import { lineWeightText, panelForLine } from '../utils/lineWeight';
import { asksOnCompletion, chainStepDatedByAnswer, formatTaskDeliverable } from '../utils/deliverables';
import { tripMarkerFor, describeTripMarker } from '../utils/activeTrip';
import { buildDayBuckets, canProject, dayDetail, dayRows } from '../utils/calendarMonth';
import { buildDayAgenda } from '../utils/calendarAgenda';
import { buildDayLoads, describeDayLoad, weightFor } from '../utils/dayLoad';
import {
  buildLookAhead,
  describeLookAheadLead,
  describeLookAheadLoad,
} from '../utils/lookAhead';
import { buildCalendarGrid } from '../utils/calendarGrid';
import { aliasItemIdFor } from '../utils/storeAliases';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockDbs: Map<string, any>;
// A pristine post-initDatabase database, captured once below. Every database
// the mock opens starts from this rather than from an empty file.
let mockSchemaSnapshot: Buffer | null = null;
// Set by the "survives a failed delete" test to reproduce what the device
// actually does when the file can't be removed — deleteDatabaseSync throws
// if the database is still open, and never removes -wal/-shm sidecars.
let mockDeleteThrows = false;

// useFoodLogStore cancels a deleted meal's check-in, which reaches the notification module.
jest.mock('../utils/checkInRecording', () => ({ cancelCheckInFor: jest.fn() }));
jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const BS = require('better-sqlite3');
  mockDbs = new Map();

  // better-sqlite3 recompiles the SQL on every prepare(), and this suite
  // replays the same few hundred statements — the whole schema, then the
  // whole demo seed — once per test. Compiling them again each time was most
  // of the suite's runtime, so each database keeps its own compiled copy.
  // Keyed on the raw handle rather than the name, so a database dropped from
  // mockDbs and reopened starts from an empty cache rather than inheriting
  // statements bound to the handle it replaced.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stmtCaches = new WeakMap<any, Map<string, any>>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stmt = (db: any, sql: string) => {
    let cache = stmtCaches.get(db);
    if (!cache) { cache = new Map(); stmtCaches.set(db, cache); }
    let prepared = cache.get(sql);
    // A statement that won't compile is left uncached, so the throw stays
    // identical to an uncached prepare's.
    if (!prepared) { prepared = db.prepare(sql); cache.set(sql, prepared); }
    return prepared;
  };

  const handleFor = (name: string) => {
    // Resolved per call, not captured: deleting a database and then using a
    // handle to it again has to come back empty rather than throwing, the
    // same as reopening a deleted file on device would.
    const raw = () => {
      if (!mockDbs.has(name)) {
        mockDbs.set(name, new BS(mockSchemaSnapshot ?? ':memory:'));
      }
      return mockDbs.get(name);
    };
    return {
      execSync(sql: string) {
        raw().exec(sql);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      runSync(sql: string, params: any[] = []) {
        const db = raw();
        stmt(db, sql).run(...params);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getAllSync<T>(sql: string, params: any[] = []): T[] {
        const db = raw();
        return stmt(db, sql).all(...params) as T[];
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getFirstSync<T>(sql: string, params: any[] = []): T | null {
        const db = raw();
        return (stmt(db, sql).get(...params) as T) ?? null;
      },
      withTransactionSync(fn: () => void) {
        raw().transaction(fn)();
      },
      closeSync() {
        // Left open on purpose: deleteDatabaseSync below is what discards the
        // demo data, and closing an in-memory better-sqlite3 handle the mock
        // may hand out again would break the next open.
      },
    };
  };

  return {
    openDatabaseSync: (name: string) => handleFor(name),
    deleteDatabaseSync: (name: string) => {
      if (mockDeleteThrows) throw new Error('DeleteDatabaseException');
      mockDbs.delete(name);
    },
  };
});

// Same as useTaskStore.test.ts: stubbed to keep react-native out of the
// module graph. Reminder hygiene across the swap comes free — initialize()
// already reschedules from whichever task list it just loaded.
jest.mock('../utils/notifications', () => ({
  rescheduleAllPlaceReminders: jest.fn(() => Promise.resolve()),
  scheduleTaskReminder: jest.fn(),
  scheduleFastGoal: jest.fn(() => Promise.resolve()),
  cancelFastGoal: jest.fn(() => Promise.resolve()),
  cancelTaskReminder: jest.fn(),
  scheduleQuotaNudges: jest.fn(),
  cancelQuotaNudges: jest.fn(),
  rescheduleAllReminders: jest.fn(),
  // Reached through useTaskStore.initialize, which fans out to useFocusStore.
  scheduleFocusStepAlarm: jest.fn().mockResolvedValue(undefined),
  cancelFocusStepAlarm: jest.fn().mockResolvedValue(undefined),
  scheduleFocusMeetingHeadsUp: jest.fn().mockResolvedValue(undefined),
  cancelFocusMeetingHeadsUp: jest.fn().mockResolvedValue(undefined),
  // The demo seed starts a trip (demoSeed.ts), which goes through
  // useGroceryStore's real startTrip/endTrip.
  scheduleTripReminder: jest.fn(),
  cancelTripReminder: jest.fn(),
  // The seed starts a step timer, and the demo swap re-arms/cancels them
  // either side of it.
  scheduleStepAlarm: jest.fn().mockResolvedValue(undefined),
  cancelStepAlarm: jest.fn().mockResolvedValue(undefined),
  scheduleCompletionTimer: jest.fn().mockResolvedValue(undefined),
  cancelCompletionTimer: jest.fn().mockResolvedValue(undefined),
}));

// Same reason: useTaskStore.ts reaches calendarSync.ts (real react-native
// import) both directly (deleteCalendarEvent) and via deadlineCalendarSync.ts
// (syncDeadlineEvent).
// The native alarm bridge doesn't load under Jest, and demo mode puts nothing
// on the device anyway (syncAlarmToDevice).
jest.mock('../utils/alarmSoundDevice', () => ({
  pickSoundFile: jest.fn().mockResolvedValue({ status: 'canceled' }),
  installImportedSound: jest.fn().mockResolvedValue(false),
  removeImportedSound: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../utils/alarmSchedule', () => ({
  syncAlarmToDevice: jest.fn().mockResolvedValue(false),
  removeAlarmFromDevice: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../utils/calendarSync', () => ({
  deleteCalendarEvent: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../utils/deadlineCalendarSync', () => ({
  syncDeadlineEvent: jest.fn().mockResolvedValue({ eventId: null, externalId: null }),
}));
// And the same again for the time-block half (#1492), which reaches the
// calendar store for a window of events to fit a block into — that one imports
// AppState directly.
jest.mock('../store/useCalendarStore', () => ({
  // subscribe: useEventPeopleStore follows the calendar to read server ids.
  useCalendarStore: { getState: () => ({ events: [], pastEvents: [], gridEvents: [], loaded: false }), subscribe: jest.fn() },
}));
// And the same again for the weather store, which also imports AppState
// directly — checkWeatherTasks reads its snapshot but demo mode seeds its
// weather task by hand (see demoSeed.ts), so an empty snapshot here is never
// actually read.
jest.mock('../store/useWeatherStore', () => ({
  useWeatherStore: { getState: () => ({ snapshot: null, snapshotDayKey: null, refreshing: false }) },
}));

// Same reason as the weather store above: it reaches react-native at module
// scope for its own AppState sync, and nothing here exercises it — the demo's
// screen-time task is seeded directly, since the generator refuses to run in
// demo mode at all.
jest.mock('../store/useScreenTimeStore', () => ({
  useScreenTimeStore: { getState: () => ({ crossings: [], refreshing: false, consume: () => {} }) },
}));

// And the third of them, for the identical reason: react-native at module scope
// for its own AppState sync, and nothing here reads it — the demo's health task
// is seeded directly, since both the bridge and the pass refuse in demo mode.
jest.mock('../store/useHealthStore', () => ({
  useHealthStore: { getState: () => ({ today: null, history: null, refreshing: false }) },
}));

// healthCompletionSync.ts (reached via useTaskStore.ts, for the water-logging
// write path) imports healthBridge.ts directly rather than through
// useHealthStore, so the mock above doesn't cover it — same react-native
// module-scope problem, a different module path to it.
jest.mock('../utils/healthBridge', () => ({
  healthBridge: () => null,
  isHealthSupported: () => false,
}));

// ---------------------------------------------------------------------------

function realDbTaskTitles(): string[] {
  return (mockDbs.get('todo.db').prepare('SELECT title FROM tasks').all() as { title: string }[])
    .map(r => r.title);
}

beforeAll(() => {
  // initDatabase() adds ~260 columns to an empty database one ALTER TABLE at a
  // time, each one rewriting the schema, and this suite builds a database per
  // test. Against a database that already has those columns the migration pass
  // skips every one of them, so the schema is built once here and every
  // database the mock opens afterwards is restored from it: initDatabase still
  // runs in full on each, it just has nothing left to add. Captured straight
  // from initDatabase with no store involved, so what is restored is exactly a
  // freshly initialized database and nothing else.
  mockDbs.clear();
  initDatabase();
  mockSchemaSnapshot = mockDbs.get('todo.db').serialize();
  mockDbs.clear();
});

// A database built from scratch, then demo mode entered against it — the same
// order App.tsx starts in. The seed blocks below assert what one run of the
// seed produced and share a single one, so this is also what a test that
// *changes* what it read asks for rather than leaving the next test to find it
// (see the nested blocks in the groceries one).
function freshDemo(): void {
  if (useDemoStore.getState().active) useDemoStore.getState().exitDemoMode();
  mockDbs.clear();
  useTaskStore.getState().initialize();
  useDemoStore.getState().enterDemoMode();
}

describe('demo mode', () => {
  // Scoped to this block rather than the file: these tests are about the swap
  // itself, so each one needs both databases as they are at a cold launch. The
  // seed blocks below are about what one seed contains, and re-running it per
  // test was the bulk of this suite's runtime.
  beforeEach(() => {
    mockDeleteThrows = false;
    if (useDemoStore.getState().active) useDemoStore.getState().exitDemoMode();
    mockDbs.clear();
    useTaskStore.getState().initialize();
  });

  it('holds a transit snapshot only for the demo, clearing it on both edges', () => {
    useTransitStore.setState({ snapshot: { fetchedAt: new Date().toISOString(), alerts: [] } });
    useDemoStore.getState().enterDemoMode();
    // The real read is gone and the demo's own is in its place.
    expect(useTransitStore.getState().snapshot?.alerts.map(a => a.id)).toEqual(['demo-l-local']);
    useDemoStore.getState().exitDemoMode();
    expect(useTransitStore.getState().snapshot).toBeNull();
  });

  it('replaces the real task list and restores it on exit', () => {
    useTaskStore.getState().addTask({ title: 'Real private task', category: 'Finance' });
    const realTasks = useTaskStore.getState().tasks.map(t => t.title);
    expect(realTasks).toEqual(['Real private task']);

    useDemoStore.getState().enterDemoMode();

    const demoTitles = useTaskStore.getState().tasks.map(t => t.title);
    expect(useDemoStore.getState().active).toBe(true);
    expect(isUsingDemoDatabase()).toBe(true);
    expect(demoTitles.length).toBeGreaterThan(10);
    expect(demoTitles).not.toContain('Real private task');

    useDemoStore.getState().exitDemoMode();

    expect(useDemoStore.getState().active).toBe(false);
    expect(isUsingDemoDatabase()).toBe(false);
    expect(useTaskStore.getState().tasks.map(t => t.title)).toEqual(realTasks);
  });

  // An undo closure holds row snapshots and writes them back by id, so it only
  // means anything against the database it was captured from. Carried across
  // the swap it does exactly what demo mode exists to prevent, in both
  // directions, and every db call keeps succeeding while it happens.
  it('drops the undo history in both directions, so no closure outlives its database', () => {
    useTaskStore.getState().addTask({ title: 'Real private task', category: 'Finance' });
    const realId = useTaskStore.getState().tasks[0].id;
    useTaskStore.getState().deleteTask(realId);
    expect(useTaskStore.getState().lastAction?.label).toBe('Task deleted');

    useDemoStore.getState().enterDemoMode();

    // Nothing armed inside the demo, so a shake here can't write the real row
    // into the scratch database.
    expect(useTaskStore.getState().lastAction).toBeNull();
    expect(useTaskStore.getState().undoStack).toHaveLength(0);
    expect(useTaskStore.getState().redoStack).toHaveLength(0);
    expect(useGroceryStore.getState().undoStack).toHaveLength(0);
    expect(useMealPlanStore.getState().undoStack).toHaveLength(0);
    expect(useLeftoverStore.getState().undoStack).toHaveLength(0);

    // And a delete performed inside the demo doesn't follow the user out.
    const demoId = useTaskStore.getState().tasks[0].id;
    useTaskStore.getState().deleteTask(demoId);
    expect(useTaskStore.getState().undoStack).toHaveLength(1);

    useDemoStore.getState().exitDemoMode();

    expect(useTaskStore.getState().lastAction).toBeNull();
    expect(useTaskStore.getState().undoStack).toHaveLength(0);
    expect(useGroceryStore.getState().undoStack).toHaveLength(0);
  });

  it('drops the people stores\' undo history too', () => {
    // They keep the same kind of history, and a person deleted inside the demo
    // could otherwise be undone into the real database.
    useDemoStore.getState().enterDemoMode();
    usePersonStore.setState({ undoStack: [{ label: 'x', undo: () => {}, redo: () => {} } as never] });
    usePersonGroupStore.setState({ undoStack: [{ label: 'x', undo: () => {}, redo: () => {} } as never] });

    useDemoStore.getState().exitDemoMode();

    expect(usePersonStore.getState().undoStack).toHaveLength(0);
    expect(usePersonGroupStore.getState().undoStack).toHaveLength(0);
  });

  it('drops the mood and medication logs\' and the recipes\' undo history too', () => {
    useDemoStore.getState().enterDemoMode();
    useRecipeStore.setState({ undoStack: [{ label: 'x', undo: () => {}, redo: () => {} } as never] });
    useMoodStore.setState({ undoStack: [{ label: 'x', undo: () => {}, redo: () => {} } as never] });
    useMedicationStore.setState({ undoStack: [{ label: 'x', undo: () => {}, redo: () => {} } as never] });

    useDemoStore.getState().exitDemoMode();

    expect(useMoodStore.getState().undoStack).toHaveLength(0);
    expect(useMedicationStore.getState().undoStack).toHaveLength(0);
    expect(useRecipeStore.getState().undoStack).toHaveLength(0);
  });

  it('hides real categories, tags, projects and stacks too, not just tasks', () => {
    useTaskStore.getState().addCategory('Therapy');
    useTaskStore.getState().addTag('confidential');
    useProjectStore.getState().createProject('Divorce paperwork');
    useTaskGroupStore.getState().createGroup('Medications', null);

    useDemoStore.getState().enterDemoMode();

    expect(useCategoryStore.getState().categories.map(c => c.name)).not.toContain('Therapy');
    expect(useTaskStore.getState().tagRegistry).not.toContain('confidential');
    expect(useProjectStore.getState().projects.map(p => p.title)).not.toContain('Divorce paperwork');
    expect(useTaskGroupStore.getState().groups.map(g => g.title)).not.toContain('Medications');

    // ...and they're all still there afterwards.
    useDemoStore.getState().exitDemoMode();
    expect(useCategoryStore.getState().categories.map(c => c.name)).toContain('Therapy');
    expect(useTaskStore.getState().tagRegistry).toContain('confidential');
    expect(useProjectStore.getState().projects.map(p => p.title)).toContain('Divorce paperwork');
    expect(useTaskGroupStore.getState().groups.map(g => g.title)).toContain('Medications');
  });

  it('writes nothing to the real database while demo mode is on', () => {
    useTaskStore.getState().addTask({ title: 'Real private task' });
    const before = realDbTaskTitles();

    useDemoStore.getState().enterDemoMode();
    // Everything a user might do during a demo, aimed at the real db if the
    // swap were incomplete.
    useTaskStore.getState().addTask({ title: 'Added during the demo' });
    const first = useTaskStore.getState().tasks[0];
    useTaskStore.getState().updateTask(first.id, { title: 'Renamed during the demo' });
    useTaskStore.getState().completeTask(useTaskStore.getState().tasks[1].id);
    useTaskStore.getState().addCategory('Made up in the demo');

    expect(realDbTaskTitles()).toEqual(before);

    useDemoStore.getState().exitDemoMode();
    expect(realDbTaskTitles()).toEqual(before);
    expect(useTaskStore.getState().tasks.map(t => t.title)).toEqual(before);
  });

  it('discards the demo database, so a second demo starts clean', () => {
    useDemoStore.getState().enterDemoMode();
    const seeded = useTaskStore.getState().tasks.length;
    useTaskStore.getState().addTask({ title: 'Scribbled in the first demo' });
    useDemoStore.getState().exitDemoMode();

    useDemoStore.getState().enterDemoMode();
    expect(useTaskStore.getState().tasks.map(t => t.title))
      .not.toContain('Scribbled in the first demo');
    expect(useTaskStore.getState().tasks.length).toBe(seeded);
    useDemoStore.getState().exitDemoMode();
  });

  it('starts clean even when the demo file survives being deleted', () => {
    mockDeleteThrows = true;

    useDemoStore.getState().enterDemoMode();
    const seeded = useTaskStore.getState().tasks.length;
    useTaskStore.getState().addTask({ title: 'Scribbled in the first demo' });
    useDemoStore.getState().exitDemoMode();

    // The file is still sitting there with the first demo's rows in it, so
    // entering again has to wipe it rather than assume it's gone.
    useDemoStore.getState().enterDemoMode();
    expect(useTaskStore.getState().tasks.map(t => t.title))
      .not.toContain('Scribbled in the first demo');
    expect(useTaskStore.getState().tasks.length).toBe(seeded);

    // And a failed delete must never strand the app on the demo database.
    useDemoStore.getState().exitDemoMode();
    expect(isUsingDemoDatabase()).toBe(false);
    expect(useTaskStore.getState().tasks).toEqual([]);
  });

  it('ignores a repeated enter or exit rather than reseeding or double-swapping', () => {
    useDemoStore.getState().enterDemoMode();
    const seeded = useTaskStore.getState().tasks.length;
    useDemoStore.getState().enterDemoMode();
    expect(useTaskStore.getState().tasks.length).toBe(seeded);

    useDemoStore.getState().exitDemoMode();
    useDemoStore.getState().exitDemoMode();
    expect(isUsingDemoDatabase()).toBe(false);
  });

  it('seeds something into every view the app has', () => {
    useDemoStore.getState().enterDemoMode();
    const s = useTaskStore.getState();

    expect(s.visibleTasks().length).toBeGreaterThan(0);   // Today
    expect(s.deferredTasks().length).toBeGreaterThan(0);  // Later
    expect(s.unscheduledTasks().length).toBeGreaterThan(0);
    expect(s.inboxTasks().length).toBeGreaterThan(0);
    expect(s.completedTasks().length).toBeGreaterThan(0); // Logbook / Stats
    expect(useProjectStore.getState().projects.length).toBeGreaterThan(0);
    expect(useTaskGroupStore.getState().groups.length).toBeGreaterThan(0);
    // A stack with enough tasks on one future day to fold into a row on Later.
    const poconos = useTaskGroupStore.getState().groups.find(g => g.title === 'Pack for Poconos');
    expect(s.deferredTasks().filter(t => t.groupId === poconos?.id).length).toBeGreaterThanOrEqual(3);
    expect(useCategoryStore.getState().categories.length).toBeGreaterThan(0);
    expect(useCategoryStore.getState().categories.find(c => c.name === 'Errands')?.color).toBe('purple');
    expect(useCategoryStore.getState().categories.find(c => c.name === 'Work')).toMatchObject({ icon: 'briefcase', emoji: null });
    expect(s.tagRegistry.length).toBeGreaterThan(0);

    useDemoStore.getState().exitDemoMode();
  });

  // The Stats section says nothing below MIN_CALIBRATION_SAMPLES, so seeding
  // four timed tasks would look identical to seeding none. Asserting the
  // derived read rather than the row count is what pins that.
  it('seeds notes for Claude, so the Settings rows have something to show', () => {
    useDemoStore.getState().enterDemoMode();
    expect(readAgentNotes().map(n => n.text)).toContain('Errands happen on Saturdays.');
    useDemoStore.getState().exitDemoMode();
    expect(readAgentNotes()).toEqual([]);
  });

  it('seeds enough timed history for a calibration to exist', () => {
    useDemoStore.getState().enterDemoMode();
    const calibration = calibrationFrom(useTaskStore.getState().tasks);
    expect(calibration).not.toBeNull();
    expect(calibration!.samples).toBeGreaterThanOrEqual(MIN_CALIBRATION_SAMPLES);
    useDemoStore.getState().exitDemoMode();
  });
  // A running collection (no finish line, never nudged) is an ordinary project.
  // Its members are undated, which is what keeps them off Today and out of
  // Inbox without any code of their own.
  it('seeds a task from a Wanderment trip', () => {
    useDemoStore.getState().enterDemoMode();
    expect(useTaskStore.getState().tasks.some(t => isWandermentLink(t.linkUrl))).toBe(true);
  });

  it('seeds running collections, with undated members', () => {
    useDemoStore.getState().enterDemoMode();
    const projects = useProjectStore.getState().projects;
    const tasks = useTaskStore.getState().tasks;

    const lists = projects.filter(p => p.ongoing && !p.nudgeOptIn);
    expect(lists.length).toBeGreaterThanOrEqual(2);
    // And ordinary projects still exist, or the demo would say every project
    // is a running collection.
    expect(projects.some(p => !p.ongoing)).toBe(true);

    for (const list of lists) {
      const members = tasks.filter(t => t.projectId === list.id);
      expect(members.length).toBeGreaterThan(0);
      expect(members.every(t => t.dueDate === null && t.deferUntil === null)).toBe(true);
      // The property the whole design rests on: an undated project task is
      // absent from Today, Inbox and Unscheduled with no special-casing.
      expect(members.every(t => !isTaskVisible(t))).toBe(true);
    }

    useDemoStore.getState().exitDemoMode();
  });

  // Opt-in per task, not per project. A project where every task demanded an
  // answer would be a form, so the demo has to show one task carrying a
  // question and the rest not.
  it('seeds exactly one collection task that records an answer', () => {
    useDemoStore.getState().enterDemoMode();
    const projects = useProjectStore.getState().projects;
    const tasks = useTaskStore.getState().tasks;

    const listIds = new Set(projects.filter(p => p.ongoing && !p.nudgeOptIn).map(p => p.id));
    const members = tasks.filter(t => t.projectId && listIds.has(t.projectId));
    const answered = members.filter(t => t.deliverableValue !== null);

    expect(answered).toHaveLength(1);
    expect(answered[0].deliverableValue).toBeTruthy();
    // The rest are plain: no question, nothing to answer on completion.
    expect(members.filter(t => t.deliverableKind !== null)).toHaveLength(1);

    useDemoStore.getState().exitDemoMode();
  });

  // Every other pinned row in the seed is a single task, so nothing else
  // would catch a later edit that dropped the pinGroup call or unpinned a
  // member — the stack editor's pin-all button would read as untested.
  it('seeds a stack pinned as a whole, via pinGroup rather than a lone pinned task', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();
    const { groups } = useTaskGroupStore.getState();

    const supplements = groups.find(g => g.title === 'Supplements');
    expect(supplements).toBeDefined();
    const members = tasks.filter(t => t.groupId === supplements!.id && !t.completed);
    expect(members.length).toBeGreaterThan(0);
    expect(members.every(t => t.pinned)).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a daily task that pins every occurrence, and whose successor arrives pinned', () => {
    useDemoStore.getState().enterDemoMode();
    const plan = useTaskStore.getState().tasks.find(t => t.title === 'Plan tomorrow' && !t.completed);
    expect(plan).toBeDefined();
    expect(plan!.pinned).toBe(true);
    expect(plan!.pinEachOccurrence).toBe(true);

    useTaskStore.getState().completeTask(plan!.id);
    const successor = useTaskStore.getState().tasks.find(t => t.title === 'Plan tomorrow' && !t.completed);
    expect(successor).toBeDefined();
    expect(successor!.id).not.toBe(plan!.id);
    expect(successor!.pinned).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // A focus session shows nothing at all until one is running: the bar on
  // Today, the session screen, splitting a long task across stretches and the
  // breaks between them are every one of them invisible on an idle app. What
  // this asserts is the *shape* the plan builder made of the two seeded tasks,
  // not just that a session exists, since a queue that produced one flat
  // stretch would demo none of it.
  it('starts no focus session on its own', () => {
    useDemoStore.getState().enterDemoMode();
    expect(useFocusStore.getState().session).toBeNull();
    useDemoStore.getState().exitDemoMode();
  });

  // The Stats focus sections are invisible until sessions have actually been
  // finished, and both of them read a window — so a seed landing everything on
  // one day would demo the rows and leave the chart a single bar. What this
  // asserts is that spread, and that the numbers are not a perfect score:
  // stretches running exactly to plan and every break taken would show two
  // rows that look like placeholders.
  it('seeds finished focus sessions across several days, with imperfect numbers', () => {
    useDemoStore.getState().enterDemoMode();
    const { history } = useFocusStore.getState();

    expect(history.length).toBeGreaterThan(1);
    expect(history.every(r => r.workedSeconds > 0)).toBe(true);

    // More than one distinct day, so the 7-day chart has a shape.
    const days = new Set(history.map(r => r.endedAt.slice(0, 10)));
    expect(days.size).toBeGreaterThan(1);

    const steps = history.flatMap(r => r.steps);
    const work = steps.filter(s => s.kind === 'work');
    const rests = steps.filter(s => s.kind === 'rest');

    // Enough work stretches to clear focusAccuracy's own sample floor, and
    // running under their planned length rather than exactly to it.
    expect(work.length).toBeGreaterThanOrEqual(3);
    const planned = work.reduce((t, s) => t + s.plannedMinutes * 60, 0);
    const actual = work.reduce((t, s) => t + s.actualSeconds, 0);
    expect(actual).toBeLessThan(planned);

    // The plans reached breaks, and they were not all taken.
    expect(rests.length).toBeGreaterThan(0);
    expect(rests.some(s => s.actualSeconds < 30)).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // The relationship can now be set from either end, so what has to exist in
  // the seed is a live pair: one task carrying the pointer and one that shows
  // as the thing it's waiting on.
  // The personal best needs two runs' worth of history to say anything, so a
  // seed with only a live streak reads as a feature that isn't there.
  it('seeds a streak that has overtaken its own record, and one that hasn’t', () => {
    useDemoStore.getState().enterDemoMode();
    const s = useTaskStore.getState();

    const ahead = s.tasks.find(t => t.title === 'Ten minutes of quiet');
    expect(isStreakAtRecord(ahead!)).toBe(true);
    // On the row rather than only in the editor, since the chip is the one
    // place the record state is visible without tapping in.
    expect(ahead?.showStreak).toBe(true);

    const behind = s.tasks.find(t => t.title === 'Morning standup');
    expect(isStreakAtRecord(behind!)).toBe(false);
    expect(bestStreakOf(behind!)).toBeGreaterThan(behind!.streakCount);

    useDemoStore.getState().exitDemoMode();
  });

  // Without a recurring task left dangling on a past day, the morning
  // check-in sheet has nothing to show and the demo reads as not having the
  // feature at all.
  it('seeds a recurring task still sitting on yesterday, for the morning check-in to pick up', () => {
    useDemoStore.getState().enterDemoMode();
    const s = useTaskStore.getState();

    const floss = s.tasks.find(t => t.title === 'Floss');
    expect(floss).toBeDefined();
    expect(floss?.recurrenceType).toBe('daily');
    expect(floss?.completed).toBe(false);
    expect(
      isMorningCheckInCandidate(floss!, useSettingsStore.getState().dayResetTime)
    ).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // Both states, because either alone reads as half a feature: clean is where
  // the row sits almost always, and broken is the only way to see what the tap
  // does — and it isn't a state the seed can reach by tapping.
  it('seeds a negative habit in both its clean and its broken state', () => {
    useDemoStore.getState().enterDemoMode();
    const s = useTaskStore.getState();

    const clean = s.tasks.find(t => t.title === 'No phone in bed');
    expect(clean?.polarity).toBe('negative');
    expect(clean?.streakCount).toBeGreaterThan(0);
    expect(isCleanToday(clean!, getCurrentDayStart())).toBe(true);
    // On by default for this polarity — the run is the only feedback the row
    // ever gives, since it is never completed.
    expect(clean?.showStreak).toBe(true);

    const broken = s.tasks.find(t => t.title === 'No snacking after dinner');
    expect(broken?.polarity).toBe('negative');
    expect(isCleanToday(broken!, getCurrentDayStart())).toBe(false);
    expect(broken?.streakCount).toBe(0);

    // A slip inside the allowance: counted, not failed, streak intact.
    const allowed = s.tasks.find(t => t.title === 'Sweets only twice a day');
    expect(allowed?.slipAllowance).toBe(2);
    expect(isCleanToday(allowed!, getCurrentDayStart())).toBe(false);
    expect(isFailedToday(allowed!, getCurrentDayStart())).toBe(false);
    expect(allowed?.streakCount).toBeGreaterThan(0);

    // Neither is ever completed, which is the whole shape of the polarity.
    expect(clean?.completed).toBe(false);
    expect(broken?.completed).toBe(false);

    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a Work mode pick and leaves it off', () => {
    useDemoStore.getState().enterDemoMode();

    const { workMode } = useSettingsStore.getState();
    expect(workMode.categories).toEqual(['Work']);
    expect(workMode.enabled).toBe(false);
  });

  it('seeds both sides of the apps-blocked penalty, with the feature switched on', () => {
    useDemoStore.getState().enterDemoMode();

    // Off by default, so without this the seeded costs would be configuration
    // nobody can see: the editor row only exists while the feature is on.
    expect(useSettingsStore.getState().penaltyShieldEnabled).toBe(true);

    const s = useTaskStore.getState();
    // Fails by a time passing, and holds the apps until it's done either way —
    // the two directions of the same feature, on one task, because they
    // compose: the gate ends when the walk does, the penalty runs on past it.
    const walk = s.tasks.find(t => t.title === 'Morning walk');
    expect(walk?.penaltyMinutes).toBe(120);
    expect(walk?.penaltyCutoffTime).toBe('08:00');
    expect(walk?.gatesApps).toBe(true);
    expect(useSettingsStore.getState().gateShieldEnabled).toBe(true);
    // And a key tag to lock the same apps with, enrolled but not locking.
    expect(useNfcKeyStore.getState().keys.map(k => k.name)).toEqual(['Desk tag']);
    expect(useNfcKeyStore.getState().locked).toBe(false);
    expect(useAppGroupStore.getState().groups.map(g => g.name)).toEqual(['Social', 'Distractions']);
    expect(useAppGroupStore.getState().groups[1].members).toHaveLength(2);
    expect(useAppGroupStore.getState().schedules.map(s => s.name)).toEqual(['Wind down']);
    // The schedule holds two groups, so the multi-group picker has something to show.
    expect(useAppGroupStore.getState().schedules[0].groupIds).toHaveLength(2);
    // Fails on a tap — no cutoff, because a slip is the failure itself.
    const slip = s.tasks.find(t => t.title === 'No snacking after dinner');
    expect(slip?.penaltyMinutes).toBe(60);
    expect(slip?.penaltyCutoffTime).toBeNull();

    // Nothing has been charged in a fresh demo — the seed shows what a cost
    // looks like, not somebody already serving one.
    expect(walk?.penaltyFiredAt).toBeNull();
    expect(useSettingsStore.getState().penaltyShieldUntil).toBeNull();

    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a task held back by another', () => {
    useDemoStore.getState().enterDemoMode();
    const s = useTaskStore.getState();

    const waiter = s.tasks.find(t => t.title === 'Return the router');
    const blocker = s.tasks.find(t => t.title === 'Cancel the internet plan');
    expect(waiter?.blockedById).toBe(blocker!.id);
    expect(s.waitingTasks().map(t => t.id)).toContain(waiter!.id);
    expect(s.blockedTasksOf(blocker!.id).map(t => t.id)).toEqual([waiter!.id]);

    // And one that waits for a whole repeating series, not its first occurrence.
    const party = s.tasks.find(t => t.title === 'Book the pool party');
    const swim = s.tasks.find(t => t.title === 'Swim class');
    expect(party?.blockedById).toBe(swim!.id);
    expect(party?.waitForSeriesEnd).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // The Archived screen had nothing in it, so the demo showed an empty state
  // for a feature that works. Recurring and backdated, because both are what
  // its row renders — the paused schedule and when it was paused.
  it('seeds an archived recurring task', () => {
    useDemoStore.getState().enterDemoMode();
    const s = useTaskStore.getState();

    const archived = s.archivedTasks();
    expect(archived.map(t => t.title)).toContain('Swim before work');

    const swim = archived.find(t => t.title === 'Swim before work')!;
    expect(swim.recurrenceType).not.toBe('none');
    expect(swim.archivedAt).not.toBeNull();
    // Out of the daily lists entirely — that's what archiving is for.
    expect(s.visibleTasks().map(t => t.id)).not.toContain(swim.id);

    useDemoStore.getState().exitDemoMode();
  });

  // #1255: a task with nothing seeded carrying streakRequiresWindow reads as
  // a feature the app doesn't have, so one recurring habit that already has a
  // window (timeSegments) and an established streak opts in.
  it('seeds a habit whose streak requires on-time completion', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const standup = tasks.find(t => t.title === 'Morning standup');
    expect(standup?.streakRequiresWindow).toBe(true);
    expect(standup?.timeSegments).toEqual(['morning']);
    expect(standup?.streakCount).toBeGreaterThan(0);

    useDemoStore.getState().exitDemoMode();
  });

  // Nothing seeded carrying excludeFromSuggestions reads as a feature the app
  // doesn't have — one open-ended, low-priority task opts out of suggested
  // pins and focus sessions.
  it('seeds a task that opts out of suggestions', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const reading = tasks.find(t => t.title === 'Read a chapter of the Le Guin');
    expect(reading?.excludeFromSuggestions).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // Nothing seeded waiting on weather reads as a feature the app doesn't have.
  it('seeds a task waiting for a lighter day', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();
    const drawer = tasks.find(t => t.title === 'Sort out the junk drawer');
    expect(drawer?.slotIn).toBe(true);
    expect(drawer?.slotWaitingSince).not.toBeNull();
    expect(drawer?.deferUntil).not.toBeNull();
    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a task waiting for a sunny day', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const books = tasks.find(t => t.title === 'Leave books on the curb');
    expect(books?.weatherWait).toBe('sunny');
    expect(books?.deferUntil).not.toBeNull();

    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a repeating task that moves off holidays', () => {
    useDemoStore.getState().enterDemoMode();
    const trash = useTaskStore.getState().tasks.filter(t => t.title === 'Take out the trash' && !t.completed);
    expect(trash).toHaveLength(1);
    expect(trash[0].recurrenceHolidays).toBe('move');
    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a task that reminds on arriving at a saved place', () => {
    useDemoStore.getState().enterDemoMode();
    const task = useTaskStore.getState().tasks.find(t => t.title === 'Take the recycling out');
    expect(task?.reminderPlaceId).toBeTruthy();
    expect(task?.reminderPlaceOn).toBe('arrive');
    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a saved link, and a task that opens it', () => {
    useDemoStore.getState().enterDemoMode();
    const task = useTaskStore.getState().tasks.find(t => t.title === 'Check this week\'s timesheet');
    expect(task?.linkUrl).toBe('https://example.com/payroll');
    expect(readSavedLinks().map(l => l.url)).toContain(task?.linkUrl);
    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a running fast, so the Food log opens with the fasting card', () => {
    useDemoStore.getState().enterDemoMode();
    const running = useFastStore.getState().fasts.filter(f => f.endedAt === null);
    expect(running).toHaveLength(1);
    expect(running[0].goalHours).toBe(16);
    expect(useFastStore.getState().fasts.filter(f => f.endedAt !== null)).toHaveLength(1);
    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a time window that closes at sunset, with a location of its own', () => {
    useDemoStore.getState().enterDemoMode();
    const walk = useTaskStore.getState().tasks.find(t => t.title === 'Walk the dog before dark');
    expect(walk?.windowEndSun).toBe('sunset');
    expect(walk?.windowEnd).toMatch(/^\d{2}:\d{2}$/);
    expect(useSettingsStore.getState().sunLocation).toEqual({ latitude: 40.68, longitude: -73.94 });
    useDemoStore.getState().exitDemoMode();
  });

  // Same reasoning: nothing seeded carrying logCompletionToCalendar reads as
  // a feature the app doesn't have.
  it('seeds a task that logs its completion to the calendar', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const roadmap = tasks.find(t => t.title === 'Send the Q3 roadmap to Priya');
    expect(roadmap?.logCompletionToCalendar).toBe(true);
    expect(roadmap?.deadlineTime).toBe('17:00');

    useDemoStore.getState().exitDemoMode();
  });

  // The month grid's one distinctive mark is a dot for an occurrence that has
  // no row yet, and only a fixed-schedule recurrence with a due date produces
  // one (see canProject). Nothing else in the seed asserts that combination
  // exists, so a later edit that made every repeat complete-anchored would
  // empty the calendar of the only thing it does that a list can't.
  it('seeds a repeat the calendar can project onto days it has no row for', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const projectable = tasks.filter(t => canProject(t));
    expect(projectable.length).toBeGreaterThan(0);

    const grid = buildCalendarGrid(new Date(), 0);
    // Through next month's grid too: late in a month this one has no days left to project onto.
    const next = buildCalendarGrid(addMonths(new Date(), 1), 0);
    const buckets = buildDayBuckets(tasks, { from: grid[0], to: next[next.length - 1] });
    expect([...buckets.values()].some(b => b.projectedOnly)).toBe(true);
    // And the three date signals a cell can colour are all represented.
    const kinds = new Set([...buckets.values()].flatMap(b => b.dots.map(d => d.kind)));
    expect([...kinds].sort()).toEqual(['deadline', 'defer', 'due']);

    useDemoStore.getState().exitDemoMode();
  });

  // Demo mode reads no calendar (the real one would leak into it), so the
  // calendar's agenda shows only tasks with a time. A seed with none would
  // show a calendar with nothing on any day.
  it('seeds a task with a time for the calendar agenda to list today', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const today = new Date();
    const key = dayKeyOf(today);
    const buckets = buildDayBuckets(tasks, { from: today, to: today });
    const rows = dayRows(dayDetail(buckets.get(key), new Map(tasks.map(t => [t.id, t]))));
    const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const agenda = buildDayAgenda({ mergeDuplicates: false, dayStart, tasks: rows, events: [] });
    expect(agenda.items.some(i => i.kind === 'task')).toBe(true);
    // And the line under it, leading to the rest of the day's tasks.
    expect(agenda.untimed.length).toBeGreaterThan(0);

    useDemoStore.getState().exitDemoMode();
  });

  // The cue only ever marks the heavy end, so a seed where no day is heavy
  // shows a calendar that looks exactly like one without the feature.
  it('seeds a day heavy enough for the grid to say so', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const grid = buildCalendarGrid(new Date(), 0);
    const buckets = buildDayBuckets(tasks, { from: grid[0], to: grid[grid.length - 1] });
    const loads = buildDayLoads(grid, buckets, { taskById: new Map(tasks.map(t => [t.id, t])) });

    const marked = [...loads.values()].filter(l => weightFor(l) !== null);
    expect(marked.length).toBeGreaterThan(0);
    // Ahead of today specifically: the cue is for the day you're about to
    // schedule onto, and a seed where only today is heavy shows half of it.
    const ahead = marked.filter(l => l.key > dayKeyOf(new Date()));
    expect(ahead.length).toBeGreaterThan(0);
    // And one of them can say how much, rather than only shading a cell —
    // the sentence needs rows that carry an estimate between them.
    expect(ahead.some(l => describeDayLoad(l).length > 0)).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // Look ahead is a window, so a seed that stops at the edge of one shows a
  // sheet with nothing distinctive in it — no far side, and nothing to judge
  // a deadline against.
  it('seeds a window Look ahead can actually read', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const today = getCurrentDayStart();
    const la = buildLookAhead(tasks, { cutoff: addDays(today, 14), now: today });

    // The window itself has work in it, priced and unpriced both, so the lead
    // and its "at least" qualifier each have something to say.
    expect(la.totals.taskCount).toBeGreaterThan(0);
    expect(la.totals.minutes).toBeGreaterThan(0);
    expect(describeLookAheadLead(la)).toContain('land');
    expect(describeLookAheadLoad(la)).not.toEqual([]);
    // Recurrences project into it, so the day captions have a reason to exist.
    expect(la.totals.projected).toBeGreaterThan(0);

    // And something lands past the cutoff, so setting a return date fills the
    // one bucket nothing else in the app can show.
    const away = buildLookAhead(tasks, {
      cutoff: addDays(today, 14),
      awayEnd: addDays(today, 21),
      now: today,
    });
    expect(away.away.length).toBeGreaterThan(0);
    // A deadline among them, which is the half that can actually be missed.
    expect(away.away.some(e => e.kind === 'deadline')).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  // The editor's Kind picker offers four shapes; a picker naming a kind demo
  // mode has no example of reads as a feature the app doesn't really have.
  it('seeds one task of every kind the Kind picker offers', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    expect(tasks.map(t => taskKindOf(t)).filter(k => k === 'chain').length).toBeGreaterThan(0);
    expect(tasks.map(t => taskKindOf(t)).filter(k => k === 'timed').length).toBeGreaterThan(0);
    expect(tasks.map(t => taskKindOf(t)).filter(k => k === 'target').length).toBeGreaterThan(0);
    expect(tasks.map(t => taskKindOf(t)).filter(k => k === 'task').length).toBeGreaterThan(0);

    // Part-done, so the row's meter shows a meter rather than an empty bar.
    const target = tasks.find(t => taskKindOf(t) === 'target')!;
    expect(target.progressCount).toBeGreaterThan(0);
    expect(target.progressCount).toBeLessThan(target.targetCount!);
    // A target always repeats — it resets by spawning its next occurrence.
    expect(target.recurrenceType).not.toBe('none');
  });

  it('seeds a daily target that pays coins on every tap', () => {
    useDemoStore.getState().enterDemoMode();
    const perTap = useTaskStore.getState().tasks.find(t => t.coinsPerTap);
    expect(perTap).toBeDefined();
    expect(perTap!.targetCount).not.toBeNull();
  });

  it('seeds a daily target paced by an interval, nudges and all', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const paced = tasks.find(t => t.quotaIntervalMinutes !== null);
    expect(paced).toBeDefined();
    // The window is what the interval divides, so a seeded cadence without one
    // would be spacing itself across whatever active hours happened to be set.
    expect(paced!.windowStart).not.toBeNull();
    expect(paced!.windowEnd).not.toBeNull();
    // The nudge is the whole reason this kind exists — a cadence you have to
    // keep checking the app for is the thing it's meant to replace.
    expect(paced!.quotaReminders).toBe(true);
    expect(paced!.quotaCountdownSeconds).toBe(20);
    // Behind and short of its count: the state it spends the day in, and the
    // one it closes out in without that being a miss.
    expect(paced!.progressCount).toBeGreaterThan(0);
    expect(paced!.progressCount).toBeLessThan(paced!.targetCount!);
  });

  it('seeds a water target that follows the food log, finished at the seeded target', () => {
    useDemoStore.getState().enterDemoMode();
    const followed = useTaskStore.getState().tasks.filter(t => t.followWaterTarget);
    expect(followed.length).toBeGreaterThan(0);
    followed.forEach(t => expect(t.logHealthMetric).toBe('waterMl'));
    // 2,000ml was the water target when today's row was finished, in 250ml
    // glasses; the target rose afterwards (see seedFoodLog's water), which is
    // what the shortfall task is for. A finished row keeps the count it was
    // finished against, and the sync is what finished it.
    const finished = followed.find(t => t.completed);
    expect(finished).toBeDefined();
    expect(finished!.targetCount).toBe(8);
    expect(finished!.progressCount).toBe(8);
  });

  it('seeds a daily target with a countdown per unit', () => {
    useDemoStore.getState().enterDemoMode();
    const sit = useTaskStore.getState().tasks.find(t => t.title === 'Meditate');
    expect(sit).toBeDefined();
    expect(sit!.targetCount).toBe(3);
    expect(sit!.timedMinutes).toBe(10);
  });

  it('seeds a daily target that stays visible on pace, on pace', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    // By title rather than by the flag: the weekly target below sets it too,
    // and this test is about the daily one.
    const alwaysVisible = tasks.find(t => t.title === 'Stretch');
    expect(alwaysVisible).toBeDefined();
    expect(alwaysVisible!.quotaAlwaysVisible).toBe(true);
    // On pace (fully met, in fact) is the whole point being demonstrated —
    // an ordinary target in this state would be hidden.
    expect(alwaysVisible!.progressCount).toBe(alwaysVisible!.targetCount);
    expect(isQuotaOnPace(alwaysVisible!)).toBe(true);
    expect(isTaskVisible(alwaysVisible!)).toBe(true);
  });

  it('seeds a target that ramps up', () => {
    useDemoStore.getState().enterDemoMode();
    const pushUps = useTaskStore.getState().tasks.find(t => t.title === 'Push-ups');
    expect(pushUps).toBeDefined();
    expect(pushUps!.targetCount).toBe(10);
    expect(pushUps!.quotaRampStep).toBe(2);
    expect(pushUps!.quotaRampEvery).toBe(3);
    expect(pushUps!.quotaRampGoal).toBe(30);
  });

  // The same counting mechanism over a week — "three times a week, any days".
  // Invisible as a capability unless something is actually using it, and a
  // 0/3 would be indistinguishable from an unstarted daily target.
  it('seeds a weekly target partway through its week', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const weekly = tasks.find(t => t.title === 'Go for a run');
    expect(weekly).toBeDefined();
    expect(weekly!.quotaPeriod).toBe('week');
    expect(weekly!.targetCount).toBe(3);
    expect(weekly!.allowOvershoot).toBe(true);
    expect(weekly!.progressCount).toBeGreaterThan(0);
    expect(weekly!.progressCount).toBeLessThan(weekly!.targetCount!);
    // Weekly recurrence, matching the period: on a daily repeat the rollover
    // would spawn a fresh 0/3 every morning and the target could never be met.
    expect(weekly!.recurrenceType).toBe('weekly');
    // Whichever day the demo is entered on, the row is actually on screen.
    expect(isTaskVisible(weekly!)).toBe(true);
  });

  // A weekly target set up midweek asks for fewer that first week, and keeps
  // the full count for the next. Invisible unless a row is actually scaled.
  it('seeds a weekly target scaled down for its first week', () => {
    useDemoStore.getState().enterDemoMode();
    const scaled = useTaskStore.getState().tasks.find(t => t.title === 'Strength workout');
    expect(scaled).toBeDefined();
    expect(scaled!.targetCount).toBe(2);
    expect(proratedFrom(scaled!)).toBe(4);
    expect(scaled!.quotaStartedAt).not.toBeNull();
    expect(isTaskVisible(scaled!)).toBe(true);
    // Rests for the day after a log instead of staying up all week.
    expect(scaled!.quotaRestAfterLog).toBe(true);
  });

  // A rotation is the one shape a plain weekly target can't express: it knows
  // *which* of the set are still outstanding. Like the weekly target above it
  // is invisible until something has been logged against it, so the seed has
  // to leave a week in progress rather than an untouched set.
  it('seeds a rotation partway through its week', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const rotation = tasks.find(t => t.rotationEnabled && t.title === 'Language podcast')!;
    expect(rotation).toBeDefined();
    expect(rotation.rotationItems.length).toBeGreaterThanOrEqual(MIN_ROTATION_ITEMS);
    // The count is the set's size, never typed.
    expect(rotation.targetCount).toBe(rotation.rotationItems.length);
    expect(rotation.quotaPeriod).toBe('week');
    expect(rotation.recurrenceType).toBe('weekly');
    // Some of the set covered, some still standing — the state the feature is
    // only legible in.
    expect(rotation.progressCount).toBeGreaterThan(0);
    expect(rotation.progressCount).toBeLessThan(rotation.targetCount!);
    expect(rotation.rotationLog).toHaveLength(rotation.progressCount);
    // The ledger is stamped, so it reads as this week's rather than a stale one.
    expect(rotation.rotationPeriodStart).toBeTruthy();
    // Every logged member names a member the set actually holds.
    const ids = new Set(rotation.rotationItems.map(r => r.id));
    rotation.rotationLog.forEach(entry => expect(ids.has(entry.itemId)).toBe(true));
    // And the memory that outlives the period was written too.
    expect(Object.keys(rotation.rotationLastDone)).toHaveLength(rotation.progressCount);
    expect(isTaskVisible(rotation)).toBe(true);
  });

  // A member can be asked for more than once a week, and a day can be planned.
  // Neither shows until the seed holds one of each.
  it('seeds a rotation with a per-member count and a plan for today', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const workouts = tasks.find(t => t.rotationEnabled && t.title === 'Workouts')!;
    expect(workouts).toBeDefined();
    expect(workouts.rotationItems.some(r => (r.perWeek ?? 1) > 1)).toBe(true);
    expect(workouts.targetCount).toBe(rotationTargetTotal(workouts.rotationItems));
    expect(workouts.progressCount).toBe(1);
    expect(plannedRotationItem(workouts, getCurrentDayStart())?.title).toBe('Peloton ride');
  });

  // A rotation member can stand for a workout, and only the seed shows it.
  it('seeds a rotation whose members start a program and a routine', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();
    const exercise = tasks.find(t => t.rotationEnabled && t.title === 'Exercise routine')!;
    expect(exercise).toBeDefined();
    expect(exercise.rotationItems.some(r => !!r.workoutProgramId)).toBe(true);
    expect(exercise.rotationItems.some(r => !!r.workoutRoutineId)).toBe(true);
    expect(exercise.targetCount).toBe(rotationTargetTotal(exercise.rotationItems));
  });

  // A timed task can hand its countdown out to its subtasks, and one that
  // hasn't reads exactly like every timed task did before that was possible.
  it('seeds a timed task with its countdown split across its subtasks', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const timed = tasks.filter(t => !t.parentId && taskKindOf(t) === 'timed');
    const apportioned = timed
      .map(t => ({ task: t, subtasks: tasks.filter(s => s.parentId === t.id) }))
      .find(({ subtasks }) => apportionedMinutes(subtasks) !== null)!;

    expect(apportioned).toBeDefined();
    expect(timerSegments(apportioned.subtasks).length).toBeGreaterThan(1);
    // The task's own duration is the sum of the stretches, not a second number.
    expect(apportioned.task.timedMinutes).toBe(apportionedMinutes(apportioned.subtasks));
  });

  // A blank is invisible until a template declares one, so a demo with no
  // `{name}` in it says the app can't do this at all.
  it('seeds a task that runs a template later', () => {
    useDemoStore.getState().enterDemoMode();
    const task = useTaskStore.getState().tasks.find(t => t.title === 'Run the trip prep for Lisbon');
    expect(task?.templateId).toBeTruthy();
    expect(useTemplateStore.getState().templates.some(t => t.id === task?.templateId)).toBe(true);
  });

  it('seeds a template whose items declare blanks, including the run one', () => {
    useDemoStore.getState().enterDemoMode();
    const templates = useTemplateStore.getState().templates;

    expect(templates.length).toBeGreaterThan(0);
    const withBlanks = templates.filter(t => extractPlaceholders(t.items).length > 0);
    expect(withBlanks.length).toBeGreaterThan(0);
    // One blank asked for once and used by several items is the point of them.
    const shared = extractPlaceholders(withBlanks[0].items)[0];
    expect(withBlanks[0].items.filter(i => i.title.includes(`{${shared}}`)).length).toBeGreaterThan(1);
    expect(templates.some(t => declaresRunPlaceholder(t.items))).toBe(true);
  });

  // A template that applies itself is invisible until one carries a schedule —
  // every other template's Applies itself row reads "Never", which is what a
  // capability nobody switched on looks like (#1781).
  it('seeds a template that applies itself on a schedule', () => {
    useDemoStore.getState().enterDemoMode();
    const templates = useTemplateStore.getState().templates;

    const scheduled = templates.find(t => t.schedule !== null)!;
    expect(scheduled).toBeDefined();
    expect(scheduled.schedule?.frequency).toBe('weekly');
    // It has to have something to create, or the schedule demonstrates nothing.
    expect(scheduled.items.length).toBeGreaterThan(0);
    // And it lands in a container, so a run reads as one thing rather than
    // four loose tasks appearing unattended.
    expect(scheduled.applyContainer).not.toBe('none');
  });

  it('seeds template items that wait on another, count a target, and carry a phone number', () => {
    useDemoStore.getState().enterDemoMode();
    const items = useTemplateStore.getState().templates.flatMap(t => t.items);
    const waiting = items.find(i => (i.blockedByItemIds ?? []).length > 0)!;
    expect(items.some(i => i.id === waiting.blockedByItemIds![0])).toBe(true);
    expect(items.some(i => i.targetCount != null)).toBe(true);
    expect(items.some(i => !!i.phoneNumber)).toBe(true);
  });

  it('seeds a template item with a location', () => {
    useDemoStore.getState().enterDemoMode();
    const items = useTemplateStore.getState().templates.flatMap(t => t.items);
    expect(items.some(i => !!i.location)).toBe(true);
  });

  // A template that asks nothing looks exactly like an app that can't ask, and
  // every kind of question is invisible until one is declared — so the seed
  // needs a count read off the dates, a choice that decides an item, and a
  // people question, which has neither of those (no blank, no authored set).
  it('seeds a template that asks all three question kinds, and an item conditioned on the choice', () => {
    useDemoStore.getState().enterDemoMode();
    const templates = useTemplateStore.getState().templates;

    const asking = templates.find(t => t.questions.length > 0)!;
    expect(asking).toBeDefined();

    // A number read off the two anchor dates, so a trip's length is answered by
    // picking its dates rather than typed.
    const counted = asking.questions.find(q => q.kind === 'number' && q.fromDates !== 'none')!;
    expect(counted).toBeDefined();
    // Used in a title, and used again through the arithmetic form.
    expect(asking.items.some(i => i.title.includes(`{${counted.name}}`))).toBe(true);
    expect(asking.items.some(i => i.title.includes(`{${counted.name} /`))).toBe(true);

    // And a choice with an item riding on it.
    const choice = asking.questions.find(q => q.kind === 'choice')!;
    expect(choice.options.length).toBeGreaterThan(1);
    const conditioned = asking.items.filter(i => i.conditions.length > 0);
    expect(conditioned.length).toBeGreaterThan(0);
    expect(conditioned[0].conditions[0].questionId).toBe(choice.id);
    expect(choice.options).toEqual(expect.arrayContaining(conditioned[0].conditions[0].values));

    // An item with its own text for one answer of that choice.
    const varied = asking.items.filter(i => i.variants.length > 0);
    expect(varied.length).toBeGreaterThan(0);
    expect(varied[0].variants[0].questionId).toBe(choice.id);
    expect(choice.options).toContain(varied[0].variants[0].answer);

    // A choice that takes several answers, and one that asks for the forecast.
    expect(choice.multiple).toBe(true);
    expect(asking.questions.some(q => q.kind === 'choice' && q.showForecast)).toBe(true);

    // And an item that decides its own tick from that forecast.
    expect(asking.items.filter(i => i.weatherGear).map(i => i.weatherGear)).toEqual(['rainy', 'cold']);

    // And a people question — no name to fill a blank with, no options, no
    // default: normalizeTemplateQuestion forces all three empty for this kind.
    const who = asking.questions.find(q => q.kind === 'people')!;
    expect(who).toBeDefined();
    expect(who.name).toBe('');
    expect(who.defaultValue).toBe('');
  });

  // A decision task is invisible as a *capability* until something asks a
  // question, and the answer only exists on a completed row — so the seed
  // needs both halves for the feature to read as one that exists.
  it('seeds a decision task, live and answered', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();
    const asking = tasks.filter(t => asksOnCompletion(t));

    expect(asking.length).toBeGreaterThan(0);
    // One still outstanding, so its checkbox carries the "?".
    expect(asking.some(t => !t.completed)).toBe(true);
    // And one already answered, so the Logbook shows what an answer looks like.
    const answered = asking.find(t => t.completed && t.deliverableValue !== null)!;
    expect(answered).toBeDefined();
    expect(formatTaskDeliverable(answered)).toBeTruthy();
  });

  it('seeds a task that asks which of your people', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();
    expect(tasks.some(t => !t.completed && t.deliverableKind === 'people')).toBe(true);
  });

  // The one thing only a chain can do with an answer. Invisible from the rows
  // above: a decision task shows the question, not that the answer is about to
  // schedule something.
  it('seeds a chain step whose date answer places the next step', () => {
    useDemoStore.getState().enterDemoMode();
    const { tasks } = useTaskStore.getState();

    const chained = tasks.find(t => t.chainEnabled && t.chainItems.some(c => c.deliverableDatesNextStep))!;
    expect(chained).toBeDefined();
    // Live on the asking step, so the demo tap actually runs the feature.
    expect(chained.completed).toBe(false);
    expect(chainStepDatedByAnswer(chained)).not.toBeNull();
  });

  // A template item can declare the same question (#1471), and that half is
  // invisible on the task rows above — nothing says a template carried it.
  it('seeds a template item that asks on completion', () => {
    useDemoStore.getState().enterDemoMode();
    const items = useTemplateStore.getState().templates.flatMap(t => t.items);

    expect(items.some(i => i.deliverableKind !== null)).toBe(true);
  });

  it('seeds a task that adds a follow-up task when its repeat ends', () => {
    useDemoStore.getState().enterDemoMode();
    const atEnd = useTaskStore.getState().tasks.filter(t => followUpTaskEndRule(t) !== null);
    expect(atEnd.length).toBeGreaterThan(0);
    expect(atEnd[0].followUpTaskEveryN).toBeNull();
  });

  // A rule nothing has a row for reads as a field that does nothing.
  it('seeds a task that adds a follow-up task every Nth completion', () => {
    useDemoStore.getState().enterDemoMode();
    const withRule = useTaskStore.getState().tasks.filter(t => followUpTaskRule(t) !== null);

    expect(withRule.length).toBeGreaterThan(0);
    // Partway through the cycle, so the editor's caption describes a rule in
    // progress rather than one nobody has started.
    const rule = followUpTaskRule(withRule[0])!;
    expect(withRule[0].followUpTaskTally).toBeGreaterThan(0);
    expect(withRule[0].followUpTaskTally).toBeLessThan(rule.everyN);
    // The tally only advances on a completion that advances the schedule, so a
    // rule on a one-off task could never reach its count.
    expect(withRule[0].recurrenceType).not.toBe('none');
  });

  // Both are invisible until the rule fires, and off is what every rule
  // already looks like — so a seed that leaves them off shows neither.
  it('seeds a follow-up task rule that stands down on vacation and keeps one at a time', () => {
    useDemoStore.getState().enterDemoMode();
    const withRule = useTaskStore.getState().tasks.filter(t => followUpTaskRule(t) !== null);

    expect(withRule.some(t => t.followUpTaskDraft?.vacationPause === true)).toBe(true);
    expect(withRule.some(t => t.followUpTaskOneAtATime)).toBe(true);
  });

  // A rule that only names its follow-up task reads as a rule that can only name
  // it — the Details row says "just the title" and nothing hints otherwise.
  it('seeds a follow-up task rule that says what the added task looks like', () => {
    useDemoStore.getState().enterDemoMode();
    const withDraft = useTaskStore.getState().tasks
      .map(t => followUpTaskRule(t))
      .filter((r): r is NonNullable<typeof r> => r !== null && r.draft !== null);

    expect(withDraft.length).toBeGreaterThan(0);
    const draft = withDraft[0].draft!;
    expect(followUpTaskDraftIsEmpty(draft)).toBe(false);
    // The two that are invisible until the task exists, so a seed is the only
    // way anyone sees they can be set at all.
    expect(draft.subtasks.length).toBeGreaterThan(0);
    expect(draft.notes).not.toBe('');
  });

  // A follow-up task that already resolves to a live parent, so the demo
  // shows TaskEditor's "Follow-up frequency" shortcut (Task.followUpTaskSourceId)
  // and not just the rule that will one day add one.
  it('seeds a follow-up task whose source id resolves to the live parent', () => {
    useDemoStore.getState().enterDemoMode();
    const tasks = useTaskStore.getState().tasks;
    const spawned = tasks.find(t => t.followUpTaskSourceId !== null);

    expect(spawned).toBeDefined();
    const parent = tasks.find(t => t.id === spawned!.followUpTaskSourceId);
    expect(parent).toBeDefined();
    expect(followUpTaskRule(parent!)).not.toBeNull();
    expect(spawned!.followUpTaskSourceTitle).toBe(parent!.title);
  });

  // No number on any task means no call/text button anywhere in the demo.
  it('seeds a task carrying a phone number', () => {
    useDemoStore.getState().enterDemoMode();
    const withPhone = useTaskStore.getState().tasks.filter(t => isDialable(t.phoneNumber));

    expect(withPhone.length).toBeGreaterThan(0);
  });

  // Same reasoning: no location on any task means the editor's Location row
  // always reads empty in the demo.
  it('seeds a task carrying a location', () => {
    useDemoStore.getState().enterDemoMode();
    const withLocation = useTaskStore.getState().tasks.filter(t => !!t.location);

    expect(withLocation.length).toBeGreaterThan(0);
  });

  it('seeds a task with a completion timer', () => {
    useDemoStore.getState().enterDemoMode();
    const withTimer = useTaskStore.getState().tasks.filter(t => t.completionTimerMinutes !== null);

    expect(withTimer.length).toBeGreaterThan(0);
  });

  it('seeds the completion timer with a note explaining what it is for', () => {
    useDemoStore.getState().enterDemoMode();
    const withNote = useTaskStore.getState().tasks.filter(t => t.completionTimerNote !== null);

    expect(withNote.length).toBeGreaterThan(0);
  });

  it('seeds a reminder that keeps ringing until the task is completed', () => {
    useDemoStore.getState().enterDemoMode();
    const persistent = useTaskStore.getState().tasks.filter(t => t.reminderKind === 'persistent');

    expect(persistent.length).toBeGreaterThan(0);
    // A reminder kind only means anything with a time attached to it.
    expect(persistent.every(t => t.reminderTime !== null)).toBe(true);
  });

  it('seeds an alarm of its own, with a mission', () => {
    useDemoStore.getState().enterDemoMode();
    const alarms = useAlarmStore.getState().alarms;

    expect(alarms.some(a => a.mission?.kind === 'pushups' && a.repeatDays.length > 0)).toBe(true);
    expect(alarms.some(a => a.soundPool.join() === 'chime,rise' && a.sound !== null)).toBe(true);
    expect(alarms.some(a => a.message?.text === 'Bring the passport' && a.message.date !== null)).toBe(true);
    // A daily alarm with nothing to do at the ring, which Skip today applies to.
    expect(alarms.some(a => a.repeatDays.length === 7 && a.mission === null)).toBe(true);
    expect(useTaskStore.getState().tasks.some(t => t.alarmLink === 'next')).toBe(true);
  });

  it('seeds an alarm that takes pushups to check off', () => {
    useDemoStore.getState().enterDemoMode();
    const pushups = useTaskStore.getState().tasks.filter(t => t.mission);

    expect(pushups.length).toBeGreaterThan(0);
    expect(pushups.every(t => t.reminderKind === 'persistent')).toBe(true);
    expect(pushups.some(t => t.alarmSound === 'rise')).toBe(true);
  });

  it('seeds a reminder set as "N days before due" rather than a fixed instant', () => {
    useDemoStore.getState().enterDemoMode();
    const relative = useTaskStore.getState().tasks.filter(t => t.reminderOffsetDays !== null);

    expect(relative.length).toBeGreaterThan(0);
    // Only meaningful with both a due date and a reminder time to anchor.
    expect(relative.every(t => t.dueDate !== null && t.reminderTime !== null)).toBe(true);
  });

  it('seeds a reminder that tracks when the task becomes visible, rather than a fixed instant or an offset', () => {
    useDemoStore.getState().enterDemoMode();
    const tracking = useTaskStore.getState().tasks.filter(t => t.reminderTracksVisibility);

    expect(tracking.length).toBeGreaterThan(0);
    // Only meaningful with something to become visible from, and a reminder
    // time to have been resolved against it.
    expect(tracking.every(t => (t.deferUntil !== null || t.timeSegments.length > 0) && t.reminderTime !== null)).toBe(true);
  });

  // A title rule is invisible until something has actually been filed by one,
  // so proving the rule exists isn't enough — what this pins is that the
  // seeded task got its category, tag and effort from the rule and not from
  // its own draft, which is the whole of what the feature does.
  it('seeds a title rule, and a task the rule filed', () => {
    useDemoStore.getState().enterDemoMode();

    const rules = useSettingsStore.getState().titleRules;
    expect(rules.length).toBeGreaterThan(0);
    const rule = rules[0];
    expect(rule.enabled).toBe(true);
    expect(rule.keywords).toContain('expense');

    const filed = useTaskStore.getState().tasks.find(t => t.title === 'Expense the client lunch');
    expect(filed).toBeDefined();
    expect(resolveTitleRules(filed!.title, rules)).not.toBeNull();
    expect(filed!.category).toBe(rule.category);
    expect(filed!.tags).toEqual(rule.tags);
    expect(filed!.effort).toBe(rule.effort);
  });

  // The Search screen shows its recents list only when there is one, so an
  // unseeded demo opens Search onto the bare "Find any task" prompt and the
  // feature reads as missing. Newest first, so the last one pushed leads.
  it('seeds recent searches', () => {
    useDemoStore.getState().enterDemoMode();

    const recents = useSettingsStore.getState().recentSearches;
    expect(recents.length).toBeGreaterThan(0);
    expect(recents).toContain('dentist');
    expect(recents[0]).toBe('passport');
  });

  // Same proof as the rule above, for the field a rule fills that isn't
  // category/tags/effort — a link is invisible on a row until something
  // opens it, so what this pins is that the seeded task's linkUrl came from
  // the rule rather than from its own draft.
  it('seeds a title rule that fills a link, and a task it filed', () => {
    useDemoStore.getState().enterDemoMode();

    const rules = useSettingsStore.getState().titleRules;
    const rule = rules.find(r => r.linkUrl !== null);
    expect(rule).toBeDefined();
    expect(rule!.keywords).toContain('ynab');

    const filed = useTaskStore.getState().tasks.find(t => t.title.toLowerCase().includes('ynab'));
    expect(filed).toBeDefined();
    expect(filed!.linkUrl).toBe(rule!.linkUrl);
  });

  it('leaves a backlog for a rule written in demo mode to offer to file', () => {
    useDemoStore.getState().enterDemoMode();

    const written = {
      ...useSettingsStore.getState().titleRules[0],
      id: 'demo-rule-invoice',
      keywords: ['invoice'],
      category: 'Work',
    };
    const backlog = titleRuleBacklog(useTaskStore.getState().tasks, written);
    expect(backlog.length).toBeGreaterThan(1);
    expect(backlog.every(e => e.task.title.toLowerCase().startsWith('invoice'))).toBe(true);
  });

  // The Decisions block on a project's screen has nothing to render unless a
  // project actually holds an answered decision, so without this the feature
  // reads as one the app doesn't have.
  it('seeds a project holding answered decisions', () => {
    useDemoStore.getState().enterDemoMode();

    const kitchen = useProjectStore.getState().projects.find(p => p.title === 'Kitchen refresh');
    expect(kitchen).toBeDefined();

    const decisions = projectDecisions(kitchen!.id, useTaskStore.getState().tasks);
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every(t => formatTaskDeliverable(t) !== null)).toBe(true);
  });

  // The project screen captions each row with its own date (TaskItem.showDate),
  // which renders nothing at all on a project whose steps are undated.
  it('dates the project steps that are still open', () => {
    useDemoStore.getState().enterDemoMode();

    const kitchen = useProjectStore.getState().projects.find(p => p.title === 'Kitchen refresh');
    const open = useTaskStore.getState().tasks.filter(t => t.projectId === kitchen?.id && !t.completed);

    expect(open.length).toBeGreaterThan(0);
    expect(open.every(t => t.dueDate !== null || t.deferUntil !== null)).toBe(true);
    // One of each, so both readings of the chip are on screen: a due date, and
    // a task that isn't there yet.
    expect(open.some(t => t.dueDate !== null)).toBe(true);
    expect(open.some(t => t.deferUntil !== null)).toBe(true);
  });

  // The project screen's "Stack" FAB item builds a stack whose members carry
  // both a groupId and the project's id — otherwise that combination ships
  // untested. Without a row like this, a stack member reads as an ordinary
  // project task with no stack header anywhere else in the app.
  it('seeds a stack whose members also belong to a project', () => {
    useDemoStore.getState().enterDemoMode();

    const kitchen = useProjectStore.getState().projects.find(p => p.title === 'Kitchen refresh');
    expect(kitchen).toBeDefined();

    const quotes = useTaskGroupStore.getState().groups.find(g => g.title === 'Contractor quotes');
    expect(quotes).toBeDefined();

    const members = useTaskStore.getState().tasks.filter(t => t.groupId === quotes!.id);
    expect(members.length).toBeGreaterThan(0);
    expect(members.every(t => t.projectId === kitchen!.id)).toBe(true);
  });

  it('seeds a section marked done on a project page', () => {
    useDemoStore.getState().enterDemoMode();
    const cooking = useTaskGroupStore.getState().groups.find(g => g.title === 'Cooking gear');
    expect(cooking?.done).toBe(true);
  });

  // The only stack in the seed with no members at all. Every other screen
  // finds a stack through its children, so without one homed on a project
  // there's nothing in demo mode that shows a stack can be empty.
  it('seeds a project drawn as a board, with sections for its columns', () => {
    useDemoStore.getState().enterDemoMode();

    const camping = useProjectStore.getState().projects.find(p => p.title === 'Camping kit');
    expect(camping?.boardView).toBe(true);
    const sections = useTaskGroupStore.getState().groups.filter(g => g.projectId === camping!.id);
    expect(sections.length).toBeGreaterThanOrEqual(2);
  });

  it('seeds a project grouped on Today, with a stack in its band', () => {
    useDemoStore.getState().enterDemoMode();

    const kitchen = useProjectStore.getState().projects.find(p => p.title === 'Kitchen refresh');
    expect(kitchen?.groupOnToday).toBe(true);

    const visible = useTaskStore.getState().visibleTasks();
    const groups = useTaskGroupStore.getState().groups
      .map(group => ({ group, children: visible.filter(t => t.groupId === group.id) }))
      .filter(g => g.children.length > 0);
    const { bands } = buildTodayProjectBands(visible, groups, useProjectStore.getState().projects);
    const band = bands.find(b => b.project.id === kitchen!.id);
    expect(band?.items.some(i => i.type === 'group' && i.group.title === 'Contractor quotes')).toBe(true);
  });

  it('seeds an empty stack homed on a project', () => {
    useDemoStore.getState().enterDemoMode();

    const kitchen = useProjectStore.getState().projects.find(p => p.title === 'Kitchen refresh');
    expect(kitchen).toBeDefined();

    const appliances = useTaskGroupStore.getState().groups.find(g => g.title === 'Appliance decisions');
    expect(appliances?.projectId).toBe(kitchen!.id);
    expect(useTaskStore.getState().tasks.filter(t => t.groupId === appliances!.id)).toHaveLength(0);
  });

  it('seeds RSVPs counted on the project page, and invitations waiting on two tasks', () => {
    useDemoStore.getState().enterDemoMode();
    const party = useProjectStore.getState().projects.find(p => p.title === "Maya's birthday party");
    expect(party).toBeDefined();
    const tasks = useTaskStore.getState().tasks;
    expect(projectAnswerTallies(party!.id, tasks).map(describeAnswerTally)).toEqual(['2 Yes, 1 No, 1 Maybe, 1 waiting']);
    // Lee's Maybe is recorded on a row still open, in a Guests checklist.
    const lee = tasks.find(t => t.title === 'Lee' && t.projectId === party!.id);
    expect(lee?.completed).toBe(false);
    expect(lee?.deliverableValue).toBe('Maybe');
    expect(useTaskGroupStore.getState().groups.find(g => g.id === lee?.groupId)?.checklist).toBe(true);
    const invites = tasks.find(t => t.title === 'Send the invitations');
    expect(invites?.blockedByIds).toHaveLength(1);
    expect(isHeldBack(invites!)).toBe(true);
    expect(party!.personIds).toHaveLength(1);
    // A decision with a branch each side: the tent is live, the hall isn't needed.
    const tent = tasks.find(t => t.title === 'Rent a tent')!;
    const hall = tasks.find(t => t.title === 'Book the community hall')!;
    expect(tent.answerGate?.answers).toEqual(['Outdoors']);
    expect(isHeldBack(tent)).toBe(false);
    expect(isTaskNotNeeded(hall)).toBe(true);
    // The decision keeps its reasoning beside the answer.
    expect(tasks.find(t => t.title === 'Indoors or outdoors?' && t.completed)?.deliverableRevisitIf).toBe('The forecast says rain');
    // The party is the event its card counts down to, a week ahead of the deadline.
    expect(projectCardCaption(party!, false, 'active')?.text).toBe('Event in 31 days');
  });

  it('seeds a checklist section, project links, and a project worked in order', () => {
    useDemoStore.getState().enterDemoMode();
    const projects = useProjectStore.getState().projects;
    const lisbon = projects.find(p => p.title === 'Lisbon, with Mia')!;
    const packing = useTaskGroupStore.getState().groups.find(g => g.title === 'Packing' && g.projectId === lisbon.id);
    expect(packing?.checklist).toBe(true);
    expect(lisbon.links).toHaveLength(1);
    const remodel = projects.find(p => p.title === 'Kitchen remodel')!;
    expect(remodel.inOrder).toBe(true);
    expect(nextPullCandidate(remodel, useTaskStore.getState().tasks)?.title).toBe('Get quotes from contractors');
  });

  it('fills both lists on Gideon’s page: something waiting on him and an undated task naming him', () => {
    useDemoStore.getState().enterDemoMode();
    const gideon = usePersonStore.getState().people.find(p => p.name.startsWith('Gideon'))!;
    const tasks = useTaskStore.getState().tasks;
    expect(personWaiting(tasks, gideon.id).length).toBeGreaterThan(0);
    expect(personUndated(tasks.filter(t => t.personIds.includes(gideon.id)), gideon.id).map(e => e.title))
      .toContain('Return Gideon’s drill');
  });

  it('seeds a wait with its own follow-up day, not a due date', () => {
    useDemoStore.getState().enterDemoMode();
    const cake = useTaskStore.getState().tasks.find(t => t.title === 'Hear back about the cake order');
    expect(cake?.waitingOnPersonId).not.toBeNull();
    expect(cake?.followUpOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(cake?.dueDate).toBeNull();
  });

  it('seeds a paused project whose tasks are held off Today', () => {
    useDemoStore.getState().enterDemoMode();
    const garden = useProjectStore.getState().projects.find(p => p.title === 'Garden');
    expect(garden?.pausedUntil).not.toBeNull();
    const members = useTaskStore.getState().tasks.filter(t => t.projectId === garden?.id);
    expect(members.length).toBeGreaterThan(0);
    expect(members.some(t => isTaskVisible(t))).toBe(false);
  });

  it('seeds a project as a draft whose dated tasks are held off every list', () => {
    useDemoStore.getState().enterDemoMode();
    const party = useProjectStore.getState().projects.find(p => p.title === 'Housewarming party');
    expect(party && isDraft(party)).toBe(true);
    const members = useTaskStore.getState().tasks.filter(t => t.projectId === party?.id);
    expect(members.some(t => t.dueDate !== null)).toBe(true);
    expect(members.some(t => isTaskVisible(t) || isTaskDeferred(t))).toBe(false);
  });

  it('seeds a reference-list project excluded from every nudge', () => {
    // A checklist project like Gift ideas has nothing but undated tasks —
    // exactly what would otherwise read as "gone quiet" — so the seed only
    // demonstrates the opt-out (Project.nudgeOptIn) if it's really off here.
    useDemoStore.getState().enterDemoMode();

    const giftIdeas = useProjectStore.getState().projects.find(p => p.title === 'Gift ideas');
    expect(giftIdeas?.nudgeOptIn).toBe(false);

    const members = useTaskStore.getState().tasks.filter(t => t.projectId === giftIdeas?.id);
    expect(members.length).toBeGreaterThan(0);
    expect(members.every(t => !t.dueDate)).toBe(true);
  });

  it('seeds a running list that never offers to mark itself complete', () => {
    // Gift ideas doubles as the demo instance of Project.ongoing — a list
    // nobody expects to reach a finish line, unlike Kitchen refresh above.
    useDemoStore.getState().enterDemoMode();

    const giftIdeas = useProjectStore.getState().projects.find(p => p.title === 'Gift ideas');
    expect(giftIdeas?.ongoing).toBe(true);
  });

  it('seeds a list project whose section is a list because its project is', () => {
    useDemoStore.getState().enterDemoMode();

    const wishList = useProjectStore.getState().projects.find(p => p.title === 'Wish list');
    expect(wishList?.list).toBe(true);
    const books = useTaskGroupStore.getState().groups.find(g => g.projectId === wishList?.id);
    // Not the section's own flag: the project makes it a list.
    expect(books?.checklist).toBeFalsy();
    const isItem = listItemFinder(useTaskGroupStore.getState().groups, useProjectStore.getState().projects);
    const items = useTaskStore.getState().tasks.filter(t => t.groupId === books?.id);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every(isItem)).toBe(true);
    expect(items.some(t => t.linkUrl)).toBe(true);
    // Items aren't stamped with a category, so nothing repeats down the list.
    expect(items.every(t => !t.category)).toBe(true);
  });

  it('seeds a completed project, separate from archived', () => {
    useDemoStore.getState().enterDemoMode();

    const hallway = useProjectStore.getState().projects.find(p => p.title === 'Repaint the hallway');
    expect(hallway?.completed).toBe(true);
    expect(hallway?.archived).toBe(false);
  });

  it('seeds a project with every task done but not yet marked complete', () => {
    useDemoStore.getState().enterDemoMode();

    const gate = useProjectStore.getState().projects.find(p => p.title === 'Fix the back gate');
    expect(gate?.completed).toBe(false);
    expect(gate?.archived).toBe(false);

    const progress = projectProgress(gate!.id, useTaskStore.getState().tasks);
    expect(progress.total).toBeGreaterThan(0);
    expect(progress.done).toBe(progress.total);
  });

  it('seeds project categories, with projects filed under them and outside them', () => {
    // The Projects screen is built around category sections, so a board where
    // every project is uncategorized renders as a flat list and the grouping
    // reads as a feature the app hasn't got. Both branches of
    // groupProjectsByCategory need something in them: the uncategorized run
    // that leads with no header, and the named sections under theirs.
    useDemoStore.getState().enterDemoMode();

    const categories = useProjectCategoryStore.getState().categories.map(c => c.name);
    expect(categories.length).toBeGreaterThan(1);

    const projects = useProjectStore.getState().projects;
    expect(projects.some(p => p.category !== null)).toBe(true);
    expect(projects.some(p => p.category === null)).toBe(true);
    // Every category a project claims is one that exists in the pool — a
    // dangling name renders a section header for a category the picker can't
    // offer.
    projects.forEach(p => {
      if (p.category !== null) expect(categories).toContain(p.category);
    });
  });

  it('seeds a project carrying a deadline', () => {
    // The one date a project has, and the "By Oct 10" line on its card. With
    // none seeded that line never renders and the field reads as absent.
    useDemoStore.getState().enterDemoMode();
    expect(useProjectStore.getState().projects.some(p => p.deadline !== null)).toBe(true);
  });

  it('seeds an archived project and a project carrying notes', () => {
    // Two empty surfaces otherwise: the Projects screen's Archived filter, and
    // the notes row that heads a project's own screen.
    useDemoStore.getState().enterDemoMode();

    const projects = useProjectStore.getState().projects;
    expect(projects.some(p => p.archived)).toBe(true);
    expect(projects.some(p => p.notes.trim() !== '')).toBe(true);
  });

  it('seeds a task that has been pushed enough times to trip the postpone check', () => {
    // Invisible until something has a history: a fresh demo database has none,
    // so without a stamped count the date picker never shows the prompt and the
    // feature reads as one the app doesn't have.
    useDemoStore.getState().enterDemoMode();

    const pushed = useTaskStore.getState().tasks.filter(t => t.postponeCount > 0);
    expect(pushed.length).toBeGreaterThan(0);
    expect(
      pushed.some(t => shouldNudgePostpone(t, true, DEFAULT_POSTPONE_THRESHOLD)),
    ).toBe(true);

    useDemoStore.getState().exitDemoMode();
  });

  it('seeds enough drift for the Drift screen to be a list, dated', () => {
    // Same reasoning one step on: a screen with one row doesn't show that it
    // ranks, and a row with no driftingSince doesn't show the "first put off"
    // line that is half of what the screen adds over the count alone.
    useDemoStore.getState().enterDemoMode();

    const drifting = driftingTasks(
      useTaskStore.getState().tasks,
      DEFAULT_POSTPONE_THRESHOLD,
    );
    expect(drifting.length).toBeGreaterThan(1);
    expect(drifting.every(e => e.since !== null)).toBe(true);
    // Worst first.
    expect(drifting[0].count).toBeGreaterThanOrEqual(drifting[1].count);

    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a yearly task pinned to a month of its own', () => {
    // recurrenceMonth is otherwise invisible until a task actually uses it.
    useDemoStore.getState().enterDemoMode();

    const passport = useTaskStore.getState().tasks.find(t => t.title === 'Renew passport');
    expect(passport).toBeDefined();
    expect(passport?.recurrenceType).toBe('yearly');
    expect(passport?.recurrenceMonth).toBe(4);

    useDemoStore.getState().exitDemoMode();
  });
});

/**
 * The demo is what someone handed the phone actually sees, so a capability
 * with no seeded row reads as one the app doesn't have. These pin the
 * features that are otherwise invisible — a composed recipe, an either/or
 * group, a per-store link, a container in the fridge — rather than re-testing
 * the stores, which have their own suites.
 */
describe('demo seed — people', () => {
  // One seed for the whole block: every test here reads what the seed
  // produced, and none of them writes.
  beforeAll(freshDemo);
  afterAll(() => {
    useDemoStore.getState().exitDemoMode();
  });

  it('seeds a short, hand-added list rather than an address book', () => {
    const people = usePersonStore.getState().people;
    expect(people.length).toBeGreaterThan(0);
    // Small on purpose: a long list is the cold thing the feature is built to
    // avoid, so this guards the shape rather than an exact count.
    expect(people.length).toBeLessThanOrEqual(6);
  });

  it('seeds somebody with no birthday, which is how most people are added', () => {
    const people = usePersonStore.getState().people;
    expect(people.some(p => p.birthdayMonth === null && p.birthdayDay === null)).toBe(true);
  });

  it('seeds one birth year, so the field reads as present without implying everybody needs one', () => {
    const people = usePersonStore.getState().people;
    expect(people.some(p => p.birthYear !== null)).toBe(true);
  });

  it('seeds a nickname, which is otherwise invisible', () => {
    expect(usePersonStore.getState().people.some(p => p.nickname !== '')).toBe(true);
  });

  it('seeds a group that catches up separately', () => {
    expect(usePersonGroupStore.getState().groups.some(g => g.catchUpSeparately)).toBe(true);
  });

  it('seeds a location, which is otherwise invisible', () => {
    expect(usePersonStore.getState().people.some(p => p.location !== null)).toBe(true);
  });

  it('seeds an email address, which is otherwise invisible', () => {
    // The row's mail button and the editor's Email field only show once
    // somebody has one. One person rather than everybody, for the birth
    // year's reason.
    const withEmail = usePersonStore.getState().people.filter(p => p.email !== null);
    expect(withEmail).toHaveLength(1);
    expect(withEmail[0].email).toContain('@');
  });

  // A business with no seeded row reads as a feature the app doesn't have —
  // see docs/arch/people.md, "Businesses don't get check-ins".
  it('seeds a business, with no cadence and a two-word name a first-word mention should not answer to', () => {
    const business = usePersonStore.getState().people.find(p => p.kind === 'business');
    expect(business).toBeDefined();
    expect(business!.name.trim().split(/\s+/).length).toBeGreaterThan(1);
    expect(business!.nudgeOptIn).toBe(false);
    expect(business!.cadenceDays).toBe(0);
    const linked = useTaskStore.getState().tasks.some(t => t.personIds.includes(business!.id));
    expect(linked).toBe(true);
  });

  // Off is the default the whole feature rests on, so the seed has to show it
  // as the default rather than as a thing nobody uses: most people carry no
  // cadence at all, and exactly one is opted in so the generator is visible.
  it('leaves almost everybody with no cadence, which is the default', () => {
    const people = usePersonStore.getState().people;
    const optedIn = people.filter(p => p.nudgeOptIn);
    expect(optedIn).toHaveLength(1);
    expect(people.filter(p => !p.nudgeOptIn).every(p => p.cadenceDays === 0)).toBe(true);
  });

  it('an opted-in person has a real cadence behind the opt-in', () => {
    const optedIn = usePersonStore.getState().people.find(p => p.nudgeOptIn)!;
    expect(optedIn.cadenceDays).toBeGreaterThan(0);
  });

  // A PersonGroup with no seeded row reads as a feature the app doesn't
  // have, the same reasoning every other row in this file exists for.
  it('seeds a group with a couple of people in it, sharing one name', () => {
    const groups = usePersonGroupStore.getState().groups;
    expect(groups.length).toBeGreaterThan(0);
    const people = usePersonStore.getState().people;
    const members = people.filter(p => p.groupId === groups[0].id);
    expect(members.length).toBeGreaterThanOrEqual(2);
  });

  it('seeds a task tagging the group by name instead of naming each member', () => {
    const groups = usePersonGroupStore.getState().groups;
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.some(t => t.title.includes(`@${groups[0].name}`))).toBe(true);
  });

  // The Backfill screen's People pool has nothing to walk unless somebody in
  // the seed is short of one of its three fields, and a screen showing "set for
  // everyone" three times reads as a screen that does nothing. The gaps are
  // already there for their own reasons — most people carry no cadence (the
  // test above), and a birthday is optional — so this pins them rather than
  // asking the seed for anything new.
  it('leaves each backfillable person field with somebody to fill it in for', () => {
    const counts = personBackfillFieldCounts(usePersonStore.getState().people);
    for (const field of PERSON_BACKFILL_FIELDS) {
      expect(counts[field.id]).toBeGreaterThan(0);
    }
  });

  // Same reasoning as the person pool above, for the Items pool: a few items
  // already declare a variety or a substitute (see demoSeed's own
  // setVarietyOfKey/linkItemSub calls), but the catalog is large enough that
  // plenty are still missing either — this pins that rather than seeding
  // anything new.
  it('leaves each backfillable item field with something to fill it in for', () => {
    const { items, itemSubs, itemProducts } = useGroceryStore.getState();
    const counts = itemBackfillFieldCounts(items, itemSubs, [], itemProducts);
    for (const field of ITEM_BACKFILL_FIELDS) {
      expect(counts[field.id]).toBeGreaterThan(0);
    }
  });

  // Same reasoning again for the Recipes pool. The seed's recipes already vary
  // in what they declare — some carry a serving count and a cook time, others
  // do not — so this pins that spread rather than asking for anything new.
  it('leaves each backfillable recipe field with something to fill it in for', () => {
    const counts = recipeBackfillFieldCounts(useRecipeStore.getState().recipes);
    for (const field of RECIPE_BACKFILL_FIELDS) {
      expect(counts[field.id]).toBeGreaterThan(0);
    }
  });

  // Rule 7 in one row: the clock decides when to speak, the note decides what
  // it says. Seeding the plain "Catch up with X" would show the generator but
  // not the thing that keeps it warm.
  it('puts a real catch-up task on the list, worded from the note', () => {
    const reachOuts = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'reachOut');
    expect(reachOuts).toHaveLength(1);
    expect(reachOuts[0].title).toMatch(/^Ask /);
    // Same rule the birthday task follows: the app's own row must not enter a
    // history meant to hold what you actually did together.
    expect(reachOuts[0].personIds).toEqual([]);
    // And it carries the number, so the row is one tap from actually doing it.
    expect(reachOuts[0].phoneNumber).not.toBeNull();
  });

  // The generator is invisible until a birthday is close enough to fire, so
  // without a near birthday the seed would show the feature as absent.
  it('puts a real birthday task on the list', () => {
    const birthdayTasks = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'birthday');
    expect(birthdayTasks.length).toBeGreaterThan(0);
    // The birthday itself rides the deadline; the due date is only when to look.
    expect(birthdayTasks[0].deadline).not.toBeNull();
    // And it names nobody, so the app's own row can't enter a history meant to
    // hold what you actually did together.
    expect(birthdayTasks[0].personIds).toEqual([]);
  });

  // Same reason as the birthday above: a date's task only exists once the date
  // is near, so the seed puts one inside the window.
  it('puts a task for a person\'s other date on the list', () => {
    const dateTasks = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'personDate');
    expect(dateTasks.map(t => t.title)).toEqual(['Tess: Anniversary']);
    expect(dateTasks[0].deadline).not.toBeNull();
    expect(dateTasks[0].personIds).toEqual([]);
  });

  // The Activity screen is empty until something the app did unattended has
  // been recorded, and a feature with no row in the seed reads as one the app
  // doesn't have. Seeded by the real generators rather than by hand: the seed
  // already runs checkBirthdayTasks and checkReachOutTasks against the scratch
  // database, so these are genuine entries about genuine writes, which is a
  // stronger thing to show than a hand-written row would be.
  it('records what its own generators did in the unattended ledger', () => {
    const entries = useUnattendedStore.getState().entries;
    expect(entries.length).toBeGreaterThan(0);
    // Every entry names what wrote it. An unattributed row is the exact
    // unaccountability the ledger exists to end.
    expect(entries.every(e => e.kind !== null || e.action !== 'created')).toBe(true);
    expect(entries.some(e => e.kind === 'birthday' && e.action === 'created')).toBe(true);
    // The mood check-in is written straight through addTask and records itself
    // the way the store's own direct writes do; the water shortfall is a real
    // pass (syncWaterQuotaTasks) run against the seeded log, so its entry is
    // the generator's own.
    expect(entries.some(e => e.kind === 'moodLog' && e.action === 'created')).toBe(true);
    expect(entries.some(e => e.kind === 'waterShortfall' && e.action === 'created')).toBe(true);
  });

  // This generator ships off, so it's written by hand rather than through
  // checkBirthdayGiftTasks — a demo relying on the real setting would show the
  // feature only to people who had already found it.
  it('puts a real birthday-gift task on the list, sharing the reminder\'s source year', () => {
    const giftTasks = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'birthdayGift');
    expect(giftTasks).toHaveLength(1);
    expect(giftTasks[0].title).toMatch(/^Get /);
    expect(giftTasks[0].personIds).toEqual([]);
    const birthdayTask = useTaskStore.getState().tasks
      .find(t => t.generatedKind === 'birthday' && t.generatedSourceId === giftTasks[0].generatedSourceId);
    expect(birthdayTask).toBeDefined();
  });

  it('seeds tasks that name people, both planned and already done', () => {
    const tasks = useTaskStore.getState().tasks.filter(t => t.personIds.length > 0 && !t.generatedKind);
    expect(tasks.some(t => !t.completed)).toBe(true);
    expect(tasks.some(t => t.completed)).toBe(true);
  });

  // The task-row half of the same feature: tapping Call there only stamps when
  // the row names exactly one person, so the seed needs a row that does.
  it('seeds a task you can tap Call on that names exactly one person', () => {
    const tasks = useTaskStore.getState().tasks;
    const callable = tasks.filter(t => t.phoneNumber && t.personIds.length === 1 && !t.completed);
    expect(callable.length).toBeGreaterThan(0);
  });

  // And the refusal beside it: a number with nobody in the people list named is
  // exactly the case that must not guess at somebody.
  it('seeds a task with a number and nobody named, which stamps nothing', () => {
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.some(t => t.phoneNumber && t.personIds.length === 0)).toBe(true);
  });

  // What a confirmed tap on Call leaves behind (#2046) — an ordinary completed
  // task, which is the whole design. The prompt that writes it can't be seeded:
  // it's a transient stamp waiting on a tap, not a row.
  it('seeds a call that was added to somebody\'s history', () => {
    const called = useTaskStore.getState().tasks.find(t => t.title === 'Called Mom');
    expect(called).toBeDefined();
    expect(called!.completed).toBe(true);
    expect(called!.personIds).toHaveLength(1);
  });

  // The seeded reach-out nudge measures against the *newest* entry, so a call
  // seeded ahead of the backdated coffee would silence it.
  it('keeps the seeded call behind the coffee, so the reach-out nudge still fires', () => {
    const tasks = useTaskStore.getState().tasks;
    const called = tasks.find(t => t.title === 'Called Mom')!;
    const coffee = tasks.find(t => t.title === 'Coffee with Mom')!;
    expect(Date.parse(called.completedAt!)).toBeLessThan(Date.parse(coffee.completedAt!));
  });

  it('seeds a task naming more than one person, which a single field could not hold', () => {
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.some(t => t.personIds.length > 1)).toBe(true);
  });

  // It hides from Today the way a blocked task does, so the Waiting screen's
  // person sections have something to show.
  it('seeds a task waiting on somebody', () => {
    const waiting = useTaskStore.getState().tasks.filter(t => t.waitingOnPersonId !== null);
    expect(waiting.length).toBeGreaterThan(0);
    const person = usePersonStore.getState().people.find(p => p.id === waiting[0].waitingOnPersonId);
    expect(person).toBeDefined();
    expect(person!.archived).toBe(false);
  });

  // This generator ships off too, so it's written by hand rather than through
  // checkWaitingFollowUpTasks — same reason the birthday-gift task above is.
  it('puts a real waiting-follow-up task on the list, naming the wait it points at', () => {
    const followUps = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'waitingFollowUp');
    expect(followUps).toHaveLength(1);
    expect(followUps[0].title).toMatch(/^Follow up with /);
    expect(followUps[0].personIds).toEqual([]);
    const waitingTask = useTaskStore.getState().tasks
      .find(t => t.id === followUps[0].generatedSourceId);
    expect(waitingTask?.waitingOnPersonId).not.toBeNull();
  });

  // Already falls out of the existing seed with no new rows: the completed
  // "Coffee with Mom". A regression guard rather than new demo content.
  // Asked of the year the coffee falls in, not today's: it is 20 days back, so
  // until January 21 that is last year, and Stats has nothing to say yet.
  it('has a year in review to show, from the existing seed alone', () => {
    const { tasks } = useTaskStore.getState();
    const coffee = tasks.find(t => t.title === 'Coffee with Mom')!;
    const { startIso, endIso } = taskYearRange(new Date(coffee.completedAt!));
    expect(timeTogetherInRange(tasks, startIso, endIso)).toBeGreaterThan(0);
  });

  it('seeds a note of every kind, since each one lands somewhere different', () => {
    const notes = usePersonNoteStore.getState().notes;
    for (const kind of PERSON_NOTE_KINDS) {
      expect(notes.some(n => n.kind === kind)).toBe(true);
    }
  });

  // The whole point of having written them down in March.
  it("carries the gift ideas onto the birthday task they were written for", () => {
    const notes = usePersonNoteStore.getState().notes;
    const gift = notes.find(n => n.kind === 'gift')!;
    const task = useTaskStore.getState().tasks
      .find(t => t.generatedKind === 'birthday' && t.generatedSourceId?.startsWith(gift.personId));
    expect(task).toBeDefined();
    expect(task!.notes).toContain(gift.text);
    // And onto the gift task too — one names the day, the other is the
    // shopping trip, and the ideas are useful sitting on either.
    const giftTask = useTaskStore.getState().tasks
      .find(t => t.generatedKind === 'birthdayGift' && t.generatedSourceId?.startsWith(gift.personId));
    expect(giftTask).toBeDefined();
    expect(giftTask!.notes).toContain(gift.text);
  });

  it('seeds a dated note and one whose day has passed, which render differently', () => {
    const today = getCurrentDayStart();
    const dated = usePersonNoteStore.getState().notes.filter(n => n.relevantOn !== null);
    expect(dated.some(n => !isStaleNote(n, today))).toBe(true);
    expect(dated.some(n => isStaleNote(n, today))).toBe(true);
  });

  it('seeds enough mood history for the insights to actually say something', () => {
    // The length is the feature, not padding: moodInsights refuses to compare
    // anything below MIN_PAIRED_DAYS, so a shorter seed would render every
    // card on the Mood screen as "keep logging" — which reads as an app that
    // can't do the thing it says it does.
    const logs = useMoodStore.getState().logs;
    const days = buildMoodDays(logs, useTaskStore.getState().tasks, '00:00');
    const insight = moodCompletionInsight(days);
    expect(insight.dayCount).toBeGreaterThanOrEqual(MIN_PAIRED_DAYS);
  });

  it('seeds a symptom with a start date, a note and a see-a-doctor-by day', () => {
    const detail = symptomDetailFor(useSettingsStore.getState().symptomDetails, 'Headache');
    expect(detail?.startedOn).toBeTruthy();
    expect(detail?.seeDoctorBy).toBeTruthy();
    expect(detail?.note).toBeTruthy();
  });

  it('seeds some answers to "since your last entry", in more than one direction', () => {
    const answers = new Set(useMoodStore.getState().logs.map(l => l.change).filter(Boolean));
    expect(answers.size).toBeGreaterThan(1);
  });

  it('seeds symptoms, at more than one severity and on more than one day', () => {
    const logs = useMoodStore.getState().logs;
    expect(symptomVocabulary(logs).length).toBeGreaterThan(1);
    const severities = new Set(logs.flatMap(l => l.symptoms.map(s => s.severity)));
    expect(severities.size).toBeGreaterThan(1);
  });

  it('seeds a symptom rated on the slider, pinned, with a rating on more than one day', () => {
    expect(useSettingsStore.getState().pinnedSymptoms).toEqual(['Brain fog']);
    const rated = useMoodStore.getState().logs.flatMap(l => l.symptoms).filter(s => s.rating !== undefined);
    expect(rated.length).toBeGreaterThan(1);
    expect(new Set(rated.map(s => s.rating)).size).toBeGreaterThan(1);
    // Every rated symptom carries the severity its rating falls in, so the three-level reads agree.
    expect(rated.every(s => s.name === 'Brain fog' && s.severity === severityForRating(s.rating as number))).toBe(true);
  });

  it('seeds a low patch, so the symptom contrast has something to report', () => {
    // A flat history averages out to "no clear pattern", which is honest of
    // the code and useless as a demo of what the code is for.
    const days = buildMoodDays(useMoodStore.getState().logs, [], '00:00');
    expect(symptomMoodContrasts(days).length).toBeGreaterThan(0);
  });

  it('seeds phone use, so Mood with screen time has something to report', () => {
    // The card needs ten paired days with a reading and three on each side of
    // each amount, and it is hidden while the switch is off.
    expect(useSettingsStore.getState().screenTimeUsage).toBe(true);
    const days = buildMoodDays(useMoodStore.getState().logs, [], '00:00', [], null, [], dbGetScreenTimeDays());
    expect(screenTimeMoodContrasts(days).length).toBe(2);
  });

  it('seeds notes from further back, so the Looking back card has something to show', () => {
    const logs = useMoodStore.getState().logs;
    expect(lookBacks(logs, dayKeyOf(getCurrentDayStart())).length).toBeGreaterThan(0);
  });

  it('seeds loose notes, so the Notes screen has something to show', () => {
    const notes = entriesOfKind(useJournalStore.getState().entries, 'note');
    expect(notes.length).toBeGreaterThanOrEqual(2);
    // Not a day's page: the mood screens never read them.
    expect(diaryEntries(useJournalStore.getState().entries).some(e => e.kind === 'note')).toBe(false);
  });

  it('seeds journal entries and a couple of dreams, so both screens have something to show', () => {
    const entries = useJournalStore.getState().entries;
    const month = dayKeyOf(getCurrentDayStart()).slice(0, 7);
    expect(journalStats(entriesOfKind(entries, 'journal'), month).dayCount).toBeGreaterThanOrEqual(2);
    expect(journalStats(entriesOfKind(entries, 'dream'), month).dayCount).toBeGreaterThanOrEqual(2);
    // One uses the light formatting, so demo mode shows it drawn.
    expect(entries.some(e => parseJournalMarkdown(e.text).some(b => b.type === 'bullet'))).toBe(true);
    expect(entries.some(e => parseJournalMarkdown(e.text).some(b => b.spans.some(s => s.spoiler !== undefined)))).toBe(true);
    // And one day written in several snippets, which the screen draws as one page.
    const perDay = new Map<string, number>();
    entriesOfKind(entries, 'journal').forEach(e => perDay.set(e.dayKey, (perDay.get(e.dayKey) ?? 0) + 1));
    expect(Math.max(...perDay.values())).toBeGreaterThanOrEqual(3);
  });

  it('seeds journal tags, a person link, a page from a year ago and a custom prompt', () => {
    const entries = useJournalStore.getState().entries;
    expect(entries.some(e => (e.tags ?? []).includes('work'))).toBe(true);
    expect(entries.some(e => (e.personIds ?? []).length > 0)).toBe(true);
    expect(onThisDay(entries, 'journal', dayKeyOf(getCurrentDayStart())).length).toBeGreaterThan(0);
    expect(useSettingsStore.getState().journalCustomPrompts.length).toBeGreaterThan(0);
  });

  it('seeds context tags, so the Mood screen has something to show for the feature', () => {
    const logs = useMoodStore.getState().logs;
    expect(contextTagVocabulary(logs).length).toBeGreaterThan(0);
    const days = buildMoodDays(logs, [], '00:00');
    expect(contextTagMoodContrasts(days).length).toBeGreaterThan(0);
  });

  it('seeds a repeated task finished on some logged days and not others', () => {
    // The app's answer to medication tracking is a repeating task plus the
    // contrast (see taskMoodContrasts), and it is invisible until something has
    // actually been repeated across the days the mood log covers — so with no
    // seeded row the card never draws and the capability reads as missing.
    const tasks = useTaskStore.getState().tasks;
    const days = buildMoodDays(useMoodStore.getState().logs, tasks, '00:00');
    const rows = taskMoodContrasts(days);
    expect(rows.length).toBeGreaterThan(0);
    const titles = taskContrastTitles(tasks);
    expect(rows.map(r => titles.get(r.label))).toContain('Take the vitamin D');
  });

  it('seeds savings for the goal and an unlock', () => {
    const settings = useSettingsStore.getState();
    // The goal is saved for with a share set aside, and the earnings split.
    expect(settings.rewardGoalPlan?.rewardId).toBe(settings.rewardGoalId);
    expect(useRewardStore.getState().savings()).toBeGreaterThan(0);
    expect(useRewardStore.getState().entries.some(e => (e.saved ?? 0) > 0)).toBe(true);
    const [unlock] = useUnlockStore.getState().unlocks;
    expect(unlock).toMatchObject({ title: 'Switch', sharePct: 60, playMinutes: 120, pin: '4817', ignoreAfter: '20:30' });
    expect(unlock.guardsTaskId).not.toBeNull();
    expect(unlock.blockGroupId).toBe('default');
    expect(unlock.ignoreList).toEqual({ categories: ['Ideas'], stackIds: [], projectIds: [] });
  });

  it('seeds coins and rewards switched on, with every kind of entry', () => {
    // Off by default, so without this the Rewards screen is only a switch.
    expect(useSettingsStore.getState().rewardsEnabled).toBe(true);
    const { entries, rewards } = useRewardStore.getState();
    expect(new Set(entries.map(e => e.kind))).toEqual(new Set(['earn', 'loss', 'spend']));
    const balance = useRewardStore.getState().balance();
    const gutters = useTaskStore.getState().tasks.find(t => t.title === 'Clear the gutters' && !t.completed)!;
    const keptAt = subDays(new Date(), 1);
    expect(hasKeptCharge(entries, gutters.id, keptAt, useSettingsStore.getState().dayResetTime)).toBe(true);
    // One reward affordable now, the rest still being saved for.
    expect(rewards.filter(r => canClaimReward(balance, r.cost))).toHaveLength(1);
    expect(rewards.length).toBeGreaterThan(1);
    // Every optional field, a goal, and a wish list feeding the screen.
    expect(rewards.some(r => r.linkUrl && r.note)).toBe(true);
    expect(rewards.some(r => r.oneTime && !r.taskId)).toBe(true);
    expect(rewards.some(r => r.claimEveryDays === 7)).toBe(true);
    expect(rewards.some(r => r.glyph)).toBe(true);
    // A reward that logging a food asks about, and no ask left over from the seed's own meals.
    expect(rewards.some(r => r.foodWords.includes('croissant'))).toBe(true);
    expect(useFoodLogStore.getState().justLogged).toBeNull();
    // The finished hallway project paid its bonus on top of its tasks.
    expect(entries.some(e => e.label === 'Project complete: Repaint the hallway' && e.amount > 0)).toBe(true);
    expect(rewards.some(r => r.priceMinor !== null && r.taxable)).toBe(true);
    expect(useSettingsStore.getState().rewardSalesTaxPercent).not.toBeNull();
    const listId = useSettingsStore.getState().rewardListProjectId;
    const list = useProjectStore.getState().projects.find(p => p.id === listId);
    expect(list?.list).toBe(true);
    const fromList = rewards.find(r => r.taskId);
    expect(useTaskStore.getState().tasks.find(t => t.id === fromList?.taskId)?.projectId).toBe(listId);
    expect(rewards.some(r => r.id === useSettingsStore.getState().rewardGoalId)).toBe(true);
    // A reward guarding an avoid habit.
    const guard = rewards.find(r => r.guardsTaskId);
    expect(useTaskStore.getState().tasks.find(t => t.id === guard?.guardsTaskId)?.polarity).toBe('negative');
    // A bounty, on a task that has already been put off.
    const bounty = useTaskStore.getState().tasks.find(t => isBountyLive(t));
    expect(bounty?.title).toBe('Clear the gutters');
    expect(bounty?.bountyPushes).toBe(0);
    expect(bounty?.postponeCount).toBeGreaterThan(0);

    // A quick task rated hard, which the time estimate alone would pay a coin.
    const dreaded = useTaskStore.getState().tasks.find(t => t.title === 'Call the dentist about the crown');
    expect(dreaded?.difficulty).toBe('hard');

    // And one rated trivial, which earns nothing.
    const chore = useTaskStore.getState().tasks.find(t => t.title === 'Water the desk plant');
    expect(chore?.difficulty).toBe('trivial');
  });

  // Versions are invisible until a routine has been changed after a workout,
  // so the seed changes one partway through its history.
  it('seeds a routine with two versions, workouts on each, and a named version', () => {
    const { routines, routineVersions, sessions } = useWorkoutStore.getState();
    const upper = routines.find(r => r.name === 'Upper A')!;
    const history = routineHistory(upper, routineVersions, sessions);
    expect(history.map(e => e.number)).toEqual([2, 1]);
    expect(history[0]).toMatchObject({ current: true, version: { label: 'With a drop set' } });
    expect(history.every(e => e.sessions.length > 0)).toBe(true);
    // Dated before the workouts, not on the day the demo was opened.
    expect(history[1].from < history[1].sessions[0].startedAt).toBe(true);
    // And the program around it has two versions, a block each.
    const { programs, programVersions } = useWorkoutStore.getState();
    const blocks = programHistory(programs[0], programVersions, routines, routineVersions, sessions);
    expect(blocks.map(b => [b.number, b.version.weeks])).toEqual([[2, 8], [1, 6]]);
    expect(blocks.every(b => b.workouts > 0)).toBe(true);
  });

  it('seeds a program of workouts switched on, with sets, a custom exercise and notes on a built-in', () => {
    // Off by default, so without this the Workouts screen isn't even in the menu.
    expect(useSettingsStore.getState().workoutsEnabled).toBe(true);
    const { sessions, routines, programs, exercises, setCounts } = useWorkoutStore.getState();
    expect(sessions.length).toBe(13);
    expect(sessions.every(s => s.endedAt !== null && s.routineId !== null)).toBe(true);
    expect(sessions.every(s => (setCounts[s.id] ?? 0) > 0)).toBe(true);
    const program = programs.find(p => p.name === 'Upper / Lower')!;
    const inProgram = routines.filter(r => r.programId === program.id);
    expect(program.rotation).toEqual(inProgram.map(r => r.id));
    expect(inProgram.every(r => r.programId === program.id && r.items.length > 0)).toBe(true);
    // A group, and a routine put away, so the Routines tab shows both.
    expect(inProgram.every(r => r.groupName === 'Gym')).toBe(true);
    // An empty group, so the tab shows the dashed tile.
    expect(useWorkoutStore.getState().routineGroups).toContain('Home');
    expect(routines.find(r => r.name === 'Hotel bodyweight')).toMatchObject({ groupName: 'Travel', archived: true });
    // A superset, so the routine shape shows its pairing.
    expect(routines.some(r => r.items.filter(i => i.supersetKey === 'a').length === 2)).toBe(true);
    // An exercise with an alternate for a gym that lacks its equipment.
    expect(routines.some(r => r.items.some(i => i.alternateId === 'lib:dumbbell-bench-press'))).toBe(true);
    const custom = exercises.find(e => e.isCustom);
    expect(custom?.name).toBe('Landmine row');
    expect(catalogExercise(exercises, 'lib:barbell-bench-press')?.notes).toBe('Pause each rep on the chest.');
    expect(catalogExercise(exercises, 'lib:dumbbell-curl')).toMatchObject({ loadEntry: 'pair', dumbbells: null });
    // A built-in with another name the person gave it, so the feature has a row to show.
    expect(catalogExercise(exercises, 'lib:barbell-bench-press')?.otherNames).toEqual(['Flat bench']);
    // The custom exercise has history, so it reads as one in use.
    const sets = sessions.flatMap(s => useWorkoutStore.getState().loadSets(s.id));
    expect(sets.some(s => s.exerciseId === custom?.id)).toBe(true);
    expect(sets.some(s => s.kind === 'warmup')).toBe(true);
    // A complex with a routine of its own, so starting it lays out its rounds.
    const eagles = exercises.find(e => e.name === 'Eagles');
    expect(eagles).toMatchObject({ kind: 'complex', isCustom: true });
    expect(eagles?.parts?.map(p => p.exerciseId)).toEqual(['lib:goblet-squat', 'lib:farmers-carry', 'lib:goblet-squat']);
    expect(routines.some(r => r.name === 'Eagles' && r.items[0].exerciseId === eagles?.id)).toBe(true);
  });

  it('seeds two gyms with different equipment and a note each, and files the sessions under them', () => {
    const { gyms, settings } = useGymStore.getState();
    expect(gyms.map(g => g.name)).toEqual(['Home gym', 'Planet Fitness']);
    expect(gyms[0].equipment).not.toContain('cable');
    expect(gyms[1].equipment).toContain('cable');
    expect(gyms[1].equipment).toContain('leg_press');
    expect(gyms.every(g => g.latitude === null)).toBe(true);
    expect(gyms[0].dumbbells).toEqual({ minKg: 2, maxKg: 24, stepKg: 2 });
    expect(gyms[1].dumbbells).toBeNull();
    expect(settings.find(s => s.barKg === 15)?.exerciseId).toBe('lib:back-squat');
    expect(settings.find(s => s.incrementKg === 5)?.exerciseId).toBe('lib:triceps-pushdown');
    expect(settings.map(s => s.notes)).toEqual(expect.arrayContaining(['Rope attachment on the top pulley.', 'Safety bars at hole 4.']));
    const { sessions } = useWorkoutStore.getState();
    expect(new Set(sessions.map(s => s.gymId))).toEqual(new Set(gyms.map(g => g.id)));
  });

  it('seeds a pulldown at both gyms so the other gym\'s last time shows beside this gym\'s', () => {
    const { sessions } = useWorkoutStore.getState();
    const { gyms } = useGymStore.getState();
    const planet = gyms.find(g => g.name === 'Planet Fitness')!;
    const split = lastTimeSplit(useWorkoutStore.getState().exerciseHistory('lib:lat-pulldown'), sessions, gyms, null, planet.id);
    expect(split.previous.map(s => s.weightKg)).toEqual([59, 59]);
    expect(split.elsewhere?.sets.map(s => s.weightKg)).toEqual([54, 54]);
    expect(split.elsewhere?.gymName).toBe('Home gym');
  });

  it('seeds weeks of bench history that climb, with the latest session setting a record', () => {
    const { sessions, exercises } = useWorkoutStore.getState();
    const dayResetTime = useSettingsStore.getState().dayResetTime;
    const bench = 'lib:barbell-bench-press';
    const kind = catalogExercise(exercises, bench)!.kind;
    const analysis = analyzeExercise(bench, kind, useWorkoutStore.getState().exerciseHistory(bench), recordSessions(sessions, dayResetTime));
    // A line to draw: seven sessions over six weeks, rising.
    expect(analysis.points.length).toBe(7);
    const first = analysis.points[0];
    const last = analysis.points[analysis.points.length - 1];
    expect(last.e1rm!).toBeGreaterThan(first.e1rm!);
    expect(daysBetween(first.dayKey, last.dayKey)).toBeGreaterThanOrEqual(35);
    // The latest session is a personal best, announced against the ones before it.
    const latest = analysis.events.filter(e => e.sessionId === last.sessionId).map(e => e.type);
    expect(latest).toContain('e1rm');
    expect(latest).toContain('weight');
    // And the flat week in the middle (the same load twice running) sets no record, which is what a tie is.
    const flat = analysis.points[3];
    expect(flat.e1rm).toBe(analysis.points[2].e1rm);
    expect(analysis.events.some(e => e.type === 'e1rm' && e.sessionId === flat.sessionId)).toBe(false);
  });

  // The capability is invisible until a workout carries a body weight and bodyweight sets, so one does.
  it('seeds a workout with a body weight and bodyweight sets, counted apart from the lifted volume', () => {
    const { sessions, bodyweightVolumeKgBySession, volumeKgBySession } = useWorkoutStore.getState();
    const stamped = sessions.filter(s => !!s.bodyweightKg);
    expect(stamped).toHaveLength(1);
    const id = stamped[0].id;
    // 78 kg x (pull-ups 1 x 15 reps + push-ups 0.64 x 27 reps)
    expect(bodyweightVolumeKgBySession[id]).toBeCloseTo(78 * (15 + 0.64 * 27), 6);
    expect(volumeKgBySession[id]).toBeGreaterThan(0);
    // The other workouts have no body weight, so no bodyweight figure.
    expect(Object.keys(bodyweightVolumeKgBySession)).toEqual([id]);
  });

  it('seeds enough logged days around the training days for mood on training days to show', () => {
    const { sessions } = useWorkoutStore.getState();
    const dayResetTime = useSettingsStore.getState().dayResetTime;
    const days = buildMoodDays(useMoodStore.getState().logs, useTaskStore.getState().tasks, dayResetTime);
    const contrast = trainingDayMoodContrast(days, trainingDays(sessions, dayResetTime));
    expect(contrast).not.toBeNull();
    expect(contrast!.withDays).toBeGreaterThanOrEqual(3);
    expect(contrast!.withoutDays).toBeGreaterThanOrEqual(3);
  });

  it('seeds a repeating task linked to a program, due today, and one linked to a routine', () => {
    const { routines, programs, sessions } = useWorkoutStore.getState();
    const open = useTaskStore.getState().tasks.filter(t => !t.completed);
    const lift = open.find(t => !!t.workoutProgramId);
    expect(lift).toBeDefined();
    expect(lift!.recurrenceType).toBe('weekly');
    expect(lift!.workoutRoutineId ?? null).toBeNull();
    expect(programs.some(p => p.id === lift!.workoutProgramId)).toBe(true);
    expect(isTaskVisible(lift!)).toBe(true);
    const legDay = open.find(t => !!t.workoutRoutineId);
    expect(legDay).toBeDefined();
    expect(legDay!.workoutProgramId ?? null).toBeNull();
    expect(routines.some(r => r.id === legDay!.workoutRoutineId)).toBe(true);
    // Every logged workout is finished with only its done sets: a routine's
    // planned rows never outlive the session that laid them out.
    const sets = sessions.flatMap(s => useWorkoutStore.getState().loadSets(s.id));
    expect(sets.every(s => s.completedAt !== null)).toBe(true);
    expect(useWorkoutStore.getState().liveSession()).toBeNull();
  });

  it('seeds a program from the library whose next workout shows a suggestion today', () => {
    const { routines, programs, sessions, exercises } = useWorkoutStore.getState();
    const program = programs.find(p => p.name === 'Upper / Lower')!;
    // Two programs are in use, and the one the person follows is the current one.
    expect(programs.filter(p => !p.archived).length).toBe(2);
    expect(currentProgram(programs, useSettingsStore.getState().currentProgramId)).toBe(program);
    expect(program.rotation.map(id => routines.find(r => r.id === id)?.name)).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
    // Where it is comes from its sessions: the last one was an upper day.
    const progress = programProgress(program, sessions, routines);
    expect(progress.sessionsDone).toBeGreaterThan(0);
    const next = routines.find(r => r.id === progress.nextRoutineId)!;
    expect(next.name).toBe('Lower A');
    // Its first exercise warms up with a ramp, and has a suggestion to go up.
    const item = next.items[0];
    expect(item).toMatchObject({ exerciseId: 'lib:back-squat', warmupRamp: true });
    const settings = useSettingsStore.getState();
    const info = catalogExercise(exercises, item.exerciseId)!;
    const proposal = proposeNext({
      exerciseId: item.exerciseId, kind: info.kind, item, scheme: schemeFor(item, program),
      history: useWorkoutStore.getState().exerciseHistory(item.exerciseId), sessions, exceptSessionId: null,
      load: loadContextFor(info, settings.plateInventory, settings.workoutUnit, item),
    });
    expect(proposal).toMatchObject({ move: 'up', lastKg: 80 });
    expect(proposal!.sets[0].weightKg).toBe(85);
  });

  it('seeds routines whose sets are not all alike, so the set table has rows of each kind', () => {
    const kinds = new Set(useWorkoutStore.getState().routines.flatMap(r => r.items.flatMap(i => i.targets.map(t => t.kind))));
    expect([...kinds].sort()).toEqual(['amrap', 'drop', 'warmup', 'working']);
  });

  it('seeds both halves of the medication log, so neither reads as missing', () => {
    // The scheduled half has to come from a task completion or the feature
    // reads as a second list you type the tablets into again; the as-needed
    // half has to exist or it reads as a duplicate of the task list. See
    // docs/arch/mood-log.md.
    const logs = useMedicationStore.getState().logs;
    expect(logs.some(l => l.taskId !== null && !l.asNeeded)).toBe(true);
    expect(logs.some(l => l.taskId === null && l.asNeeded)).toBe(true);
    // And a dose the task stated, rather than a bare "took it".
    expect(logs.some(l => l.taskId !== null && l.amount !== null)).toBe(true);
    // And one archived medication, so the Archived section has a row.
    expect(useMedicationStore.getState().archived).toEqual(['amoxicillin']);
    // And one added by name with no doses, so the list shows that state too.
    expect(useMedicationStore.getState().registered).toEqual(['Allergy tablets']);
    expect(logs.some(l => l.name === 'Allergy tablets')).toBe(false);
  });

  it('seeds an answered check-in on an as-needed dose, so the feature has a row', () => {
    const checkIn = useCheckInStore.getState().checkIns.find(c => c.sourceKind === 'medication');
    expect(checkIn).toMatchObject({ subject: 'Ibuprofen', about: 'headache', answer: 'better' });
    expect(useMedicationStore.getState().logs.some(l => l.id === checkIn!.sourceId)).toBe(true);
  });

  it('seeds an hours-recurrence task, hidden behind its own deferUntil', () => {
    // "Take naproxen" was completed a few hours before seeding — the
    // interesting state is the successor still sitting hidden, not the
    // completed row, which is why the assertion is on the spawned task
    // rather than the one that was ticked off.
    const completed = useTaskStore.getState().tasks.find(t => t.title === 'Take naproxen' && t.completed);
    expect(completed).toBeDefined();
    const next = useTaskStore.getState().tasks
      .find(t => t.previousOccurrenceId === completed!.id && !t.completed);
    expect(next).toBeDefined();
    expect(next!.recurrenceType).toBe('hours');
    expect(next!.recurrenceInterval).toBe(8);
    expect(next!.dueDate).toBeNull();
    expect(next!.deferUntil).not.toBeNull();
    expect(new Date(next!.deferUntil!).getTime()).toBeGreaterThan(Date.now());
    expect(isTaskVisible(next!)).toBe(false);
  });

  it('seeds a chain whose steps record different doses', () => {
    // Without per-step values one chain logs the morning dose again at night,
    // so a demo with only a single-dose task shows none of what this is for.
    const chained = useTaskStore.getState().tasks.find(t => t.title === 'Pills');
    expect(chained).toBeDefined();
    const names = chained!.chainItems.map(c => c.medicationName);
    expect(names.filter(Boolean)).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
    // And medicationFor resolves the live step rather than the task.
    expect(medicationFor(chained!)).toMatchObject({ name: 'Levothyroxine', unit: 'mcg' });
  });

  it('seeds a chain step carrying its own link', () => {
    // Task.linkUrl rides onto every successor, so without a per-step value
    // this step's link button would open whatever the task-level Link field
    // carried at every other step too.
    const chained = useTaskStore.getState().tasks.find(t => t.title === 'Morning routine');
    expect(chained).toBeDefined();
    const stretchStep = chained!.chainItems[1];
    expect(stretchStep.title).toBe('Stretch for five minutes');
    expect(stretchStep.linkUrl).toBe('youtube://');
    // And linkFor resolves the live step's link only while it's the active one.
    expect(linkFor({ ...chained!, chainIndex: 1 })).toBe('youtube://');
    expect(linkFor({ ...chained!, chainIndex: 0 })).not.toBe('youtube://');
  });

  it('seeds a plain task that logs to the food log on completion', () => {
    const logTask = useTaskStore.getState().tasks.find(t => t.title === 'Log breakfast');
    expect(logTask).toBeDefined();
    expect(logTask!.logMealSlot).toBe('breakfast');
  });

  it('seeds a task that names a saved meal and logs it on completion', () => {
    const task = useTaskStore.getState().tasks.find(t => t.title === 'Have my usual breakfast');
    expect(task).toBeDefined();
    expect(task!.logMealSlot).toBe('breakfast');
    const meal = useSavedMealsStore.getState().meals.find(m => m.name === 'Usual breakfast');
    expect(task!.logSavedMealId).toBe(meal!.id);
    expect(task!.logSavedMealServings).toBe(2);
  });

  it('seeds a saved meal with an either/or, and a task that logs it', () => {
    const meal = useSavedMealsStore.getState().meals.find(m => m.name === 'Breakfast dairy');
    expect(meal).toBeDefined();
    expect(meal?.items.map(i => i.choice)).toEqual(['Dairy', 'Dairy']);
    const task = useTaskStore.getState().tasks.find(t => t.title === 'Have my breakfast dairy');
    expect(task?.logSavedMealId).toBe(meal?.id);
  });

  it('seeds a measured dose the row can step', () => {
    const task = useTaskStore.getState().tasks.find(t => t.title === '1 scoop psyllium husk');
    expect(task).toBeDefined();
    expect(task!.medicationAmount).toBe(6);
    expect(task!.medicationUnit).toBe('g');
  });

  it('seeds a limit and a supply on an as-needed medication', () => {
    const { logs, refills, settings } = useMedicationStore.getState();
    const { limit, supply } = prefsFor(settings, 'Ibuprofen');
    expect(limit).toMatchObject({ minHours: 6, maxPer24h: 3, maxAmount24h: { amount: 1200, unit: 'mg' }, maxDose: { amount: 400, unit: 'mg' } });
    // And two usual strengths, the first being the default.
    expect(prefsFor(settings, 'Ibuprofen').usualDoses).toEqual([{ amount: 400, unit: 'mg' }, { amount: 200, unit: 'mg' }]);
    expect(prefsFor(settings, 'Ibuprofen').instructions).toMatch(/every 6 hours as needed/);
    expect(limitStatus(logs, 'Ibuprofen', limit, new Date()).inLast24h).toBe(0);
    expect(supplyRemaining(logs, refills, 'Ibuprofen', supply)).toBe(9);
  });

  it('seeds a task that records the usual amount, read through the capsule strength', () => {
    const { logs, settings } = useMedicationStore.getState();
    expect(prefsFor(settings, 'Vitamin D').usualDoses).toEqual([{ amount: 1, unit: 'capsule' }]);
    expect(prefsFor(settings, 'Vitamin D').strength).toEqual({ amount: 125, unit: 'mcg' });
    const doses = logs.filter(l => l.name === 'Vitamin D' && l.taskId);
    expect(doses.length).toBeGreaterThan(0);
    for (const d of doses) {
      expect([d.amount, d.unit, d.strength]).toEqual([1, 'capsule', { amount: 125, unit: 'mcg' }]);
    }
  });

  it('seeds a supplement with its label typed in, whose doses reach the food log', () => {
    const { logs, settings } = useMedicationStore.getState();
    const panel = prefsFor(settings, 'Multivitamin').nutrition;
    expect(panel).toMatchObject({ servingAmount: 1, servingUnit: 'tablet' });
    expect(panel!.amounts.magnesiumMg).toBe(50);
    expect(prefsFor(settings, 'Multivitamin').schedule).toEqual({ kind: 'interval', everyDays: 1 });
    const doses = logs.filter(l => l.name === 'Multivitamin');
    expect(doses.length).toBeGreaterThanOrEqual(3);

    // One entry per dose, each linked to it, none of them a meal.
    const entries = useFoodLogStore.getState().recentEntries('0000-01-01', '9999-12-31')
      .filter(e => e.label === 'Multivitamin');
    expect(entries).toHaveLength(doses.length);
    expect(new Set(entries.map(supplementDoseIdOf))).toEqual(new Set(doses.map(d => d.id)));
    expect(entries.every(e => e.slot === null && isNutrientOnlyEntry(e))).toBe(true);
    expect(entries[0].nutrition.amounts.vitaminDMcg).toBe(25);
  });

  it('seeds a task that records two medicines taken together', () => {
    const iron = useTaskStore.getState().tasks.find(t => t.title === 'Iron' && t.medicationName);
    expect(iron?.medicationName).toBe('Iron');
    expect(iron?.medicationExtras).toEqual([{ name: 'Vitamin C', amount: 500, unit: 'mg' }]);
  });

  it('seeds a supplement of herbs only, which shows on its doses and adds nothing to the food log', () => {
    const { logs, settings } = useMedicationStore.getState();
    const panel = prefsFor(settings, 'Stress Relief').nutrition;
    expect(panel?.others?.map(o => o.name)).toContain('L-theanine');
    expect(logs.filter(l => l.name === 'Stress Relief').length).toBeGreaterThanOrEqual(2);
    const entries = useFoodLogStore.getState().recentEntries('0000-01-01', '9999-12-31')
      .filter(e => e.label === 'Stress Relief');
    expect(entries).toHaveLength(0);
  });

  it('seeds the Inbox suggestions: an event, a deadline, an alarm and a new alarm, each task kind for a task that exists', () => {
    const rows = useAgentSuggestionStore.getState().requests;
    expect(rows.filter(r => r.status === 'proposed').map(r => r.kind ?? 'event').sort())
      .toEqual(['event', 'new_alarm', 'task_alarm', 'task_deadline']);
    const tasks = useTaskStore.getState().tasks;
    for (const r of rows.filter(x => x.kind === 'task_alarm' || x.kind === 'task_deadline')) {
      expect(tasks.some(t => t.id === r.taskId)).toBe(true);
    }
  });

  it('seeds a medication started recently enough to offer a milestone', () => {
    const logs = useMedicationStore.getState().logs;
    const labels = useMilestoneStore.getState().milestones.map(m => m.label);
    const offers = milestoneOffers(logs, labels, [], dayKeyOf(new Date()));
    expect(offers.map(o => o.name)).toContain('Melatonin');
  });

  it('seeds a taper: a daily chain whose steps each record a smaller dose', () => {
    const template = useTemplateStore.getState().templates.find(t => t.name === 'Prednisone taper');
    expect(template).toBeDefined();
    const item = template!.items[0];
    expect(item.recurrenceType).toBe('daily');
    expect(item.chainStepOnSchedule).toBe(true);
    expect(item.recurrenceCount).toBe(item.chainItems.length);
    const doses = item.chainItems.map(c => c.medicationAmount);
    expect(doses[0]).toBeGreaterThan(doses[doses.length - 1]!);
    expect(new Set(item.chainItems.map(c => c.medicationName))).toEqual(new Set(['Prednisone']));
  });

  it('seeds enough as-needed doses for the frequency card to draw', () => {
    // frequencyTrend needs the log to have been running for both of its
    // fortnights and MIN_TREND_DOSES across them, so a seed that only covered
    // the recent window would show the card to nobody.
    const logs = useMedicationStore.getState().logs;
    const trend = frequencyTrend(logs, 'ibuprofen', dayKeyOf(new Date()), 14);
    expect(trend).not.toBeNull();
  });

  it('seeds cookware with empty weights so weighing a dish with its pot has something to pick', () => {
    const cookware = useCookwareStore.getState().cookware;
    expect(cookware.length).toBeGreaterThan(0);
    expect(cookware.every(c => c.weightG > 0)).toBe(true);
    expect(cookware.some(c => c.name === 'Dinner plate')).toBe(true);
    // Every type the sheet groups by has at least one piece to show.
    expect(new Set(cookware.map(c => effectiveCookwareType(c)))).toEqual(new Set(['Pots', 'Pans', 'Baking', 'Bowls', 'Plates', 'Glasses']));
  });

  it('seeds a milestone with enough days on each side for the before/after card to draw', () => {
    // A capability with nothing to show reads as one the app does not have —
    // same reasoning as the low patch and the repeated task above, one level
    // down for the milestone feature specifically.
    const milestones = useMilestoneStore.getState().milestones;
    expect(milestones.length).toBeGreaterThan(0);
    const days = buildMoodDays(useMoodStore.getState().logs, [], '00:00');
    const contrast = milestoneMoodContrast(days, dayKeyOf(new Date(milestones[0].date)));
    expect(contrast).not.toBeNull();
  });

  it('seeds a running experiment with comparisons to draw, and a finished one with a result line', () => {
    const logs = useMoodStore.getState().logs;
    const todayKey = dayKeyOf(new Date());
    const results = useExperimentStore.getState().experiments.map(e => experimentResult(e, logs, todayKey));
    const running = results.find(r => r.status === 'running');
    expect(running?.mood).not.toBeNull();
    expect(running?.picked.some(p => p.comparable)).toBe(true);
    const finished = results.find(r => r.status === 'finished');
    expect(finished && experimentSummary(finished)).toMatch(/^Mood .* Poor sleep on/);
  });

  it('seeds an experiment that tracks photos, with its angles', () => {
    const tracked = useExperimentStore.getState().experiments.find(e => e.photoAngles?.length);
    expect(tracked?.photoAngles).toEqual(['Hairline', 'Crown']);
  });

  it('seeds a planned experiment, with no days and no comparison, and the open task that starts it', () => {
    const planned = useExperimentStore.getState().experiments.filter(e => e.startDate === null);
    expect(planned).toHaveLength(1);
    expect(planned[0].days).toBe(28);
    const result = experimentResult(planned[0], useMoodStore.getState().logs, dayKeyOf(new Date()));
    expect(result.status).toBe('planned');
    expect(result.mood).toBeNull();
    const starter = useTaskStore.getState().tasks.find(t => t.experimentId === planned[0].id);
    expect(starter && !starter.completed).toBe(true);
  });

  it('seeds a couple of nutrition targets, so the totals read against something', () => {
    // A target is invisible until something reads against it. Two rather than
    // ten: somebody watching what they eat watches a couple of numbers, and
    // ten set would suggest the app expects that.
    const targets = useSettingsStore.getState().nutritionTargets;
    expect(targetedNutrients(targets).length).toBeGreaterThan(0);
    expect(targets.calorieKcal).toBeGreaterThan(0);
    expect(targetedNutrients(targets).length).toBeLessThan(NUTRIENT_KEYS.length);
  });

  it('seeds a note to your future self, sealed, with its reminder', () => {
    const today = dayKeyOf(getCurrentDayStart());
    const sealed = sealedEntries(useJournalStore.getState().entries, today);
    expect(sealed).toHaveLength(1);
    expect(useTaskStore.getState().tasks.some(t => t.linkUrl === journalEntryLink(sealed[0].id) && !t.completed)).toBe(true);
  });

  it('seeds a meal marked skipped, so the meal strip shows the state', () => {
    const today = dayKeyOf(getLogicalToday());
    expect(useMealSkipStore.getState().isSkipped(today, 'breakfast')).toBe(true);
  });

  it('seeds a planned meal with a one-off replacement, shopped for as replaced', () => {
    // MealPlanEntry.recipeOverrides is invisible until something uses it: the
    // Sunday roast buys a bag of frozen potatoes instead of making the dish.
    const entries = useMealPlanStore.getState().entries;
    // A replacement, not a blank's fill, which rides on the same list.
    const replaced = entries.find(e => e.recipeOverrides.some(o => o.replacement));
    expect(replaced).toBeTruthy();
    expect(replaced!.recipeOverrides[0].replacement?.name).toBe('frozen roast potatoes');
    const recipes = useRecipeStore.getState().recipes;
    const byId = new Map(recipes.map(r => [r.id, r]));
    const range = { startKey: replaced!.date, endKey: replaced!.date };
    const keys = collectPlannedIngredients([replaced!], byId, range).map(l => l.nameKey);
    expect(keys).toContain('frozen roast potatoes');
    // ...and the dish it replaced contributes nothing, while the same meal without it does.
    const roasties = recipes.find(r => r.name === 'Roast potatoes');
    const plain = collectPlannedIngredients([{ ...replaced!, recipeOverrides: [] }], byId, range).map(l => l.nameKey);
    const roastLine = roasties?.ingredients[0]?.nameKey;
    if (roastLine) {
      expect(plain).toContain(roastLine);
      expect(keys).not.toContain(roastLine);
    }
  });

  it('seeds a meal that has opted out of being logged', () => {
    // The per-meal answer is invisible until something uses it, and a night
    // out is exactly the meal somebody declines: the app has no idea what was
    // on the plate, so counting it would be fiction.
    const declined = useMealPlanStore.getState().entries.filter(e => e.logMeal === false);
    expect(declined.length).toBeGreaterThan(0);
  });

  it('leaves every other planned meal to the setting, and logs none of them itself', () => {
    // The offer exists without the seed having taken it: nothing here writes a
    // food log entry on somebody's behalf, which is the rule the whole prompt
    // is built around.
    const entries = useMealPlanStore.getState().entries;
    expect(entries.some(e => e.logMeal === null)).toBe(true);
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    for (const e of useFoodLogStore.getState().entries) {
      expect(e.mealPlanEntryId).toBeNull();
    }
  });

  it('seeds a day of eating, so the food log reads as a feature the app has', () => {
    // Yesterday rather than today: a day with entries is what shows the totals
    // and the meal sections, and leaving today empty means the empty state is
    // the first thing a demo meets.
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    const entries = useFoodLogStore.getState().entries;
    expect(entries.length).toBeGreaterThan(1);
    expect(entries.every(e => e.dayKey === yesterdayKey)).toBe(true);
  });

  it('seeds one lunch held from Apple Health, with no samples written', () => {
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    const held = useFoodLogStore.getState().entries.filter(e => e.healthHeldUntil);
    expect(held).toHaveLength(1);
    expect(held[0].slot).toBe('lunch');
    expect(held[0].healthSampleIds).toEqual([]);
    expect(new Date(held[0].healthHeldUntil as string).getTime()).toBeGreaterThan(Date.now());
  });

  it('seeds a beverage logged by volume against a panel with no density of its own', () => {
    // Sparkling water's panel states its figures per 100g with no portions and
    // no serving weight — an ordinary barcode label for a drink — and is
    // logged as "355 ml", which only resolves through
    // `scalePanelToAmount`'s beverage density fallback. Without a row here,
    // that fallback is a rule nobody using the demo would ever see fire.
    const item = useGroceryStore.getState().items.find(i => i.name === 'Sparkling water');
    expect(item).toBeDefined();
    expect(item?.nutrition?.basis).toBe('per100g');
    expect(item?.nutrition?.servingGrams).toBeNull();
    expect(item?.nutrition?.portions).toEqual([]);

    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const logged = useFoodLogStore.getState().windowEntries.find(e => e.itemId === item?.id);
    expect(logged).toBeDefined();
    expect(logged?.quantity).toBe('355 ml');
    expect(logged?.grams).toBe(355);
  });

  it('seeds a saved meal, so "log it again" reads as a feature the app has', () => {
    const meals = useSavedMealsStore.getState().meals;
    expect(meals.length).toBeGreaterThan(0);
    const meal = meals.find(m => m.name === 'Usual breakfast');
    expect(meal).toBeDefined();
    expect(meal?.items.length).toBeGreaterThan(0);
    expect(meal?.items.every(i => Object.keys(i.nutrition.amounts).length > 0)).toBe(true);
  });

  it('seeds a meal waiting for a connection, so the offline queue reads as a feature the app has', () => {
    const pending = usePendingEstimateStore.getState().pending;
    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe('waiting');
    expect(pending[0].estimate).toBeNull();
  });

  it('seeds a food that is in the catalog only because it was eaten', () => {
    // What filing a food-database result leaves behind, and the one artifact of
    // that path there is to look at: an off-list catalog row carrying a
    // database's own panel, with log entries pointing at it. Every other food
    // in the seed got there by being bought, so without this the path reads as
    // an app that makes you search again every time.
    const item = useGroceryStore.getState().items.find(i => i.name === 'Greek yogurt');
    expect(item).toBeDefined();
    expect(item?.onList).toBe(false);
    expect(item?.nutrition?.source).toBe('fdc');

    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const filed = useFoodLogStore.getState().windowEntries.filter(e => e.itemId === item?.id);
    expect(filed.length).toBeGreaterThan(0);
  });

  it('seeds an unfiled database food that can still be corrected (#2914)', () => {
    // Linked to nothing, so without the panel it kept the row menu would offer
    // only a rename. With it, Edit reopens on the database's own figures.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    // The per-100 g one: the seeded beer keeps a per-100 ml panel of its own.
    const unfiled = useFoodLogStore.getState().windowEntries.find(e => e.sourcePanel?.basis === 'per100g');
    expect(unfiled).toBeDefined();
    expect(unfiled?.itemId).toBeNull();
    expect(unfiled?.productId).toBeNull();
    expect(unfiled?.recipeId).toBeNull();
    expect(unfiled?.sourcePanel?.basis).toBe('per100g');
    const plan = foodLogEntryEdit(unfiled!);
    expect(plan).not.toBeNull();
    // And the amount it reopens on still measures against what it kept.
    expect(scalePanelToAmount(unfiled!.sourcePanel!, plan!.amount, null)).not.toBeNull();
  });

  it('seeds foods with no row, so the picker has earlier helpings to offer again (#2914)', () => {
    // The unfiled database food and the estimate are the two rows above the
    // picker's list; with neither in the seed, "Log the same again" never shows.
    const window = cookingWindow(getLogicalToday(), 90);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const helpings = recentUnlinkedHelpings(useFoodLogStore.getState().windowEntries);
    expect(helpings.some(e => e.nutrition.source === 'estimated')).toBe(true);
    const unfiled = helpings.find(e => e.sourcePanel);
    expect(unfiled).toBeDefined();
    // Logged again, it keeps the panel, so the copy can be corrected too.
    expect(helpingAgain(unfiled!).sourcePanel).toEqual(unfiled!.sourcePanel);
  });

  it('seeds a food eaten before, so picking it again opens on the amount it was logged in', () => {
    // The picker fills in a food's last amount (#2915). Greek yogurt is logged
    // against its own row, so its amount has to read back and still measure
    // against the panel it has now, or the demo shows an empty field.
    const item = useGroceryStore.getState().items.find(i => i.name === 'Greek yogurt');
    const panel = item ? nutritionFor(item) : null;
    expect(panel).not.toBeNull();
    const window = cookingWindow(getLogicalToday(), 90);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const last = foodLastAmounts(useFoodLogStore.getState().windowEntries).get(`i:${item!.id}`);
    expect(last).toBeTruthy();
    expect(recallAmount(last, { kind: 'food', panel: panel!, name: item!.name })).not.toBeNull();
  });

  it('seeds a package weight on a boxed food, so a scan can offer the whole package', () => {
    const { itemProducts } = useGroceryStore.getState();
    const box = itemProducts.find(p => p.variant === 'seeded sourdough');
    expect(box?.nutrition?.packageGrams).toBe(680);
    expect(servingsPerPackage(box!.nutrition!, null)).toBe(13.6);
  });

  it('seeds the three minerals, fully on one food and partly on another', () => {
    // A capability with no seeded row reads as one the app hasn't got, and
    // these are exactly the fields that are invisible until something fills
    // them. Both halves matter: an enriched loaf states the whole mineral
    // block, and yogurt states two thirds of it, which is what stops the
    // panel reading as all-or-nothing. Iron absent from the yogurt is the
    // absent-is-not-zero rule showing through on a real food.
    const items = useGroceryStore.getState().items;
    const bread = items.find(i => i.name === 'Bread');
    expect(bread?.nutrition?.amounts).toMatchObject({
      calciumMg: 150, ironMg: 3.6, potassiumMg: 115,
    });

    const yogurt = items.find(i => i.name === 'Greek yogurt');
    expect(yogurt?.nutrition?.amounts.calciumMg).toBe(110);
    expect(yogurt?.nutrition?.amounts.potassiumMg).toBe(141);
    expect(yogurt?.nutrition?.amounts.ironMg).toBeUndefined();
  });

  it('seeds several days, since one day averages to itself', () => {
    // The Stats read averages over days, so a single seeded day gives a section
    // that can only ever say "1 of 30" — a feature that reads as broken rather
    // than as unused.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const counts = nutritionCounts(useFoodLogStore.getState().windowEntries, new Set(), window);
    expect(counts.daysLogged).toBeGreaterThan(2);
    expect(hasNutritionData(counts)).toBe(true);
  });

  it('seeds enough overlap for the food and mood logs to actually be read together', () => {
    // The join is the whole feature, and it is invisible below MIN_PAIRED_DAYS
    // of days that were both logged for mood and logged past one meal. A seed
    // shorter than that leaves the two cards off the Mood screen entirely,
    // which reads as an app that cannot do this rather than as one nobody has
    // used yet — the same call `seedMoodLog`'s own length makes.
    const window = cookingWindow(getLogicalToday(), 90);
    useFoodLogStore.getState().loadInsightWindow(window.startKey, window.endKey);
    const days = buildMoodDays(
      useMoodStore.getState().logs,
      useTaskStore.getState().tasks,
      '00:00',
      [],
      null,
      foodDayInputs(useFoodLogStore.getState().insightEntries, new Set()),
    );
    expect(foodPairedDays(days).length).toBeGreaterThanOrEqual(MIN_PAIRED_DAYS);
    // Something sayable on both cards, rather than a pair of empty ones.
    expect(describeNutrientInsight(nutrientInsight(days, 'calorieKcal', 'mood'))).toBeTruthy();
    expect(foodMoodContrasts(days).length).toBeGreaterThan(0);
  });

  it('seeds a symptom against a food, without making it look like a proof', () => {
    // The most loaded read in the app, so the seed has to show it working and
    // must not show it as a clean sweep — see the coffee note in demoSeed.
    const window = cookingWindow(getLogicalToday(), 90);
    useFoodLogStore.getState().loadInsightWindow(window.startKey, window.endKey);
    const days = buildMoodDays(
      useMoodStore.getState().logs,
      useTaskStore.getState().tasks,
      '00:00',
      [],
      null,
      foodDayInputs(useFoodLogStore.getState().insightEntries, new Set()),
    );
    const rows = symptomFoodContrasts(days, 'headache');
    // Rows are keyed by what a food is (the seeded coffee is the Coffee
    // catalog row), so they are named the way the symptom page names them.
    const names = foodKeyNames(useFoodLogStore.getState().insightEntries, {
      items: new Map(useGroceryStore.getState().items.map(i => [i.id, i.name])),
    });
    const coffee = rows.find(r => names.get(r.label) === 'Coffee');
    expect(coffee).toBeDefined();
    // Present on both sides, so neither group is the empty one.
    expect(coffee!.withHits).toBeGreaterThan(0);
    expect(coffee!.withoutHits).toBeGreaterThan(0);
    // And not every day it was drunk, which is what would read as a proof.
    expect(coffee!.rateWith).toBeLessThan(1);
  });

  it('seeds the one food that states caffeine, and it still cannot clear the coverage rule', () => {
    // Deliberate, and the reason caffeine is not a NUTRIENT_INSIGHT_KEY: one
    // entry of three carrying a figure is the ordinary case, and a day's total
    // built from it would not be a measurement.
    const window = cookingWindow(getLogicalToday(), 90);
    useFoodLogStore.getState().loadInsightWindow(window.startKey, window.endKey);
    const entries = useFoodLogStore.getState().insightEntries;
    expect(entries.some(e => e.nutrition.amounts.caffeineMg !== undefined)).toBe(true);
    const rows = foodDayInputs(entries, new Set());
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(r => r.nutrients.caffeineMg === undefined)).toBe(true);
  });

  it('seeds a ragged log, so the two day counts are different numbers', () => {
    // An honest log has days somebody stopped after breakfast, and that is the
    // whole reason days-logged and days-logged-past-one-meal are reported apart.
    // A seed where every day was complete would hide the distinction.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const counts = nutritionCounts(useFoodLogStore.getState().windowEntries, new Set(), window);
    expect(counts.daysComplete).toBeGreaterThan(0);
    expect(counts.daysComplete < counts.daysLogged).toBe(true);
  });

  /**
   * Water is carved out of the three rules below, and it is one carve-out
   * rather than three coincidences: they are rules about *food*, and a water
   * row is the one entry that is not any.
   *
   * It states a volume somebody typed, so there is no panel to recompute it
   * from and nothing to drift; it is filed against no item, so "unfiled means
   * estimated" is not about it; and it sits on today on purpose, because the
   * stepper it belongs to is what the food log opens onto. That last one keeps
   * the rule it looks like it breaks: `nutrientAverages` drops today itself,
   * and `foodDayInputs` refuses a day logged this thinly, so no average ever
   * sees it.
   */
  const seededFood = () => useFoodLogStore.getState().windowEntries.filter(e => !isWaterEntry(e) && !isNutrientOnlyEntry(e));

  it('seeds a day marked as not fully logged', () => {
    expect(useFoodLogStore.getState().unloggedDays.size).toBe(1);
  });

  it('leaves today out of the seeded food log, so nothing averages a partial day', () => {
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const todayKey = dayKeyOf(getCurrentDayStart());
    expect(seededFood().some(e => e.dayKey === todayKey)).toBe(false);
  });

  it('seeds vegetables and fruit, so the servings rows have something to count', () => {
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const average = produceAverage(useFoodLogStore.getState().windowEntries, new Set(), window);
    expect(average).not.toBeNull();
    // 85 g of spinach on every seeded lunch, a banana on alternate ones.
    expect(average!.vegetable).toBeGreaterThan(0.5);
    expect(average!.fruit).toBeGreaterThan(0);
  });

  it('seeds today\'s water, since the stepper is what the day view opens onto', () => {
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const todayKey = dayKeyOf(getCurrentDayStart());
    const water = useFoodLogStore.getState().windowEntries.filter(isWaterEntry);
    expect(water).toHaveLength(1);
    expect(water[0].dayKey).toBe(todayKey);
    // Short of the target that now stands, so the bar under the stepper says
    // something. It did reach the target the day's water task was finished
    // against; the shortfall test below is about the rise since.
    expect(water[0].nutrition.amounts.waterMl).toBeGreaterThan(0);
    expect(water[0].nutrition.amounts.waterMl).toBeLessThan(
      useSettingsStore.getState().nutritionTargets.waterMl as number,
    );
  });

  it('seeds the water still owed once the target rose, through the generator itself', () => {
    // Not a row written by hand: syncWaterQuotaTasks runs against the seeded
    // log and writes it, which is why it is the one generated row in the seed
    // with a ledger entry the generator made.
    const todayKey = dayKeyOf(getCurrentDayStart());
    const shortfalls = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'waterShortfall');
    expect(shortfalls).toHaveLength(1);
    const [owed] = shortfalls;
    expect(owed.completed).toBe(false);
    expect(owed.generatedSourceId).toBe(todayKey);
    expect(owed.notes).toBe(WATER_SHORTFALL_NOTES);
    expect(owed.logHealthMetric).toBe('waterMl');
    // The gap between the day's water and the target it now has, in whole
    // steps of the stepper: 2,500ml set, 2,000ml logged.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const water = useFoodLogStore.getState().windowEntries.filter(isWaterEntry);
    const settings = useSettingsStore.getState();
    expect(owed.logHealthAmount).toBe((settings.nutritionTargets.waterMl as number) - water[0].nutrition.amounts.waterMl!);
    expect(owed.title).toBe(waterShortfallTitle(owed.logHealthAmount!, settings.waterUnit));
    // The daily task it follows on from was finished today, which is the one
    // condition the generator has.
    expect(followedWaterTaskDoneOn(useTaskStore.getState().tasks, todayKey)).toBe(true);
    expect(settings.waterShortfallTasks).toBe(true);
    expect(settings.waterShortfallTaskCategory).toBe(owed.category);
  });

  it('seeds enough of a log for an average to be worth reading', () => {
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const rows = nutrientAverages(useFoodLogStore.getState().windowEntries, new Set(), window);
    const calories = rows.find(r => r.key === 'calorieKcal');
    expect(calories).toBeDefined();
    expect(calories!.days).toBeGreaterThan(1);
  });

  it('measures every seeded entry rather than typing its numbers in', () => {
    // An entry whose figures were hand-written could drift from what the same
    // amount of the same food actually works out to, which is the one thing a
    // demo of this feature must not show. Read over the whole window rather
    // than one day, so a seeded day added later can't slip past this.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const items = useGroceryStore.getState().items;
    const products = useGroceryStore.getState().itemProducts;
    let checked = 0;
    for (const e of seededFood()) {
      // A cooked dish is measured from its ingredients rather than from any one
      // panel, and carries a recipe instead of an item. Its own arithmetic is
      // pinned by the source assertion below.
      if (e.recipeId) continue;
      // A database food nobody filed is measured against the panel it kept,
      // which is the same arithmetic against a panel the entry carries itself.
      if (!e.itemId && e.sourcePanel) {
        const rebuilt = scalePanelToAmount(e.sourcePanel, e.quantity, null, undefined, e.label)?.nutrition;
        expect(rebuilt?.amounts).toEqual(e.nutrition.amounts);
        checked += 1;
        continue;
      }
      // An estimate has no source to recompute it from, which is the whole
      // reason it is marked. What is assertable about it is the marker, and
      // the case below does that.
      if (!e.itemId) { expect(e.nutrition.source).toBe('estimated'); continue; }
      const item = items.find(i => i.id === e.itemId);
      const product = products.find(p => p.id === e.productId);
      const panel = nutritionFor(item, product);
      expect(panel).not.toBeNull();
      // A scanned entry is measured in the panel's own servings, since that is
      // the only amount a label states; a catalog food is measured against its
      // portion table. Two paths, both arithmetic rather than typing.
      const rebuilt = e.productId
        ? packageHelping(panel!, 1, e.quantity)
        : scalePanelToAmount(panel!, e.quantity, null, undefined, item?.name ?? null)?.nutrition;
      expect(rebuilt?.amounts).toEqual(e.nutrition.amounts);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('seeds foods with a processing group, so Stats has a share to show', () => {
    // Loads its own window: `windowEntries` is empty until a test does, and CI
    // runs the suite randomized, so an earlier test can't be relied on to have.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const entries = useFoodLogStore.getState().windowEntries;
    const groups = new Set(entries.map(e => e.nutrition.novaGroup).filter(Boolean));
    expect(groups.has(4)).toBe(true);
    expect(groups.size).toBeGreaterThan(1);
    expect(entries.some(e => !e.nutrition.novaGroup)).toBe(true);
  });

  it('seeds a meal eaten out, so the estimated marker has something to render on', () => {
    // The marker shows on the row through describeFoodLogEntry and is counted
    // apart by sourceMix on Stats. Neither reader says anything on a seed where
    // every entry came from a panel, so the feature reads as one the app hasn't
    // got. It carries no item and no recipe, which is what an estimate is.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    // The unfiled database food is linked to nothing either, and is told
    // apart by the panel it kept rather than by a marker.
    const eatenOut = seededFood().filter(e => !e.itemId && !e.recipeId && !e.sourcePanel);
    expect(eatenOut.length).toBeGreaterThan(0);
    expect(eatenOut[0].nutrition.source).toBe('estimated');
    expect(describeFoodLogEntry(eatenOut[0])).toContain('Estimated');
    // Absent stays absent: a short list is the ordinary case, not a thin seed.
    expect(eatenOut[0].nutrition.amounts.fiberG).toBeUndefined();
    // And it is the row "Change amount" is offered on (#2914), standing at
    // the whole until the amount is changed.
    expect(wholeEstimate(eatenOut[0])).not.toBeNull();
    expect(currentEstimateFactor(eatenOut[0])).toBe(1);
    // The split the estimate showed is kept on the entry, and adds up to it.
    const lines = eatenOut[0].nutrition.breakdown ?? [];
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.reduce((sum, l) => sum + (l.amounts.calorieKcal ?? 0), 0))
      .toBe(eatenOut[0].nutrition.amounts.calorieKcal);
  });

  it('seeds an estimated meal whose parts can each be changed (Change amount, By part)', () => {
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const byPart = seededFood().find(e => estimateParts(e) !== null);
    expect(byPart).toBeDefined();
    expect(estimateParts(byPart!)!.map(p => p.grams)).toEqual([113, 136]);
  });

  it('seeds figures from more than one source, so the provenance stat has content', () => {
    // A dish estimated from its ingredients and a food read off a database are
    // two different claims, and "where the figures came from" reading as a row
    // with one number in it is a feature the app appears not to have.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const mix = sourceMix(useFoodLogStore.getState().windowEntries, window);
    expect(mix.estimated).toBeGreaterThan(0);
    expect(mix.database).toBeGreaterThan(0);
    expect(mix.fromRecipe).toBeGreaterThan(0);
  });

  it('seeds one entry that came off a barcode, carrying that box’s own figures', () => {
    // The point of a scan is that a specific loaf states its own label where
    // the catalog row can only state an average, so the entry has to carry the
    // box's panel rather than the item's, or the feature reads as the picker again.
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    const scanned = useFoodLogStore.getState().entries.filter(e => e.productId);
    expect(scanned.length).toBe(1);
    const product = useGroceryStore.getState().itemProducts
      .find(p => p.id === scanned[0].productId);
    expect(product?.gtin).toBeTruthy();
    expect(product?.nutrition).toBeTruthy();
  });

  it('seeds a cooked dish logged by what the plate weighed', () => {
    // The accurate way to log a dish, and invisible in demo mode without an
    // entry that used it: a weight, against a recipe whose finished dish was
    // weighed.
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const dish = useFoodLogStore.getState().windowEntries.find(e => e.recipeId);
    expect(dish?.grams).toBeGreaterThan(0);
    expect(dish?.quantity).toMatch(/ g$/);
    const recipe = useRecipeStore.getState().recipes.find(r => r.id === dish?.recipeId);
    expect(recipe?.cookedWeightG).not.toBeNull();
  });

  it('seeds a day whose totals do not all speak for every entry', () => {
    // A US label declares a short list, so a real day has fibre on some entries
    // and not others. Without that the coverage clause never renders.
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    // Foods only: the seeded multivitamin states vitamins and no calories, and is not a meal.
    const totals = foodLogTotals(useFoodLogStore.getState().entries.filter(e => !isNutrientOnlyEntry(e)));
    expect(totals.reported.calorieKcal).toBe(totals.entries);
    expect(totals.reported.fiberG).toBeGreaterThan(0);
    expect(totals.reported.fiberG! < totals.entries).toBe(true);
  });

  it('seeds drinks with their alcohol stated, so the day total can show drinks', () => {
    const window = cookingWindow(getLogicalToday(), 30);
    useFoodLogStore.getState().loadWindow(window.startKey, window.endKey);
    const drinks = seededFood().filter(e => alcoholGramsOf(e.nutrition) > 0);
    expect(drinks.map(e => e.label)).toEqual(['Lager', 'Lager', 'Lager', 'Lager', 'Lager']);
    // A bottle of the beer the barcode panel describes: 355 ml of 5% is 14 g.
    expect(drinks.every(e => Math.round(alcoholGramsOf(e.nutrition)) === 14)).toBe(true);
  });

  it('writes no health samples from a seeded entry', () => {
    // Demo mode swaps the database, so a seeded meal is fiction. Nothing here
    // may put it into a medical record, and today nothing writes to Health at
    // all — this pins that so the guard is added with the write, not after it.
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    for (const e of useFoodLogStore.getState().entries) {
      expect(e.healthSampleIds).toEqual([]);
    }
  });

  it('leaves today unlogged, so the check-in is still worth answering', () => {
    const todayKey = dayKeyOf(getCurrentDayStart());
    expect(useMoodStore.getState().logs.some(l => l.dayKey === todayKey)).toBe(false);
  });

  it('seeds the check-in the mood log asks for today, linked to the sheet that answers it', () => {
    // checkMoodTasks refuses in demo mode, so the row is laid down by hand as
    // the row it would have written: today's, open, and pointing at the sheet.
    const todayKey = dayKeyOf(getCurrentDayStart());
    const checkIns = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'moodLog');
    expect(checkIns).toHaveLength(1);
    const [checkIn] = checkIns;
    expect(checkIn.title).toBe(MOOD_LOG_TITLE);
    expect(checkIn.completed).toBe(false);
    expect(checkIn.generatedSourceId).toBe(moodLogSourceId(todayKey, null));
    expect(checkIn.linkUrl).toBe('dundundun://mood?log=1');
    expect(isTaskVisible(checkIn)).toBe(true);
    const settings = useSettingsStore.getState();
    expect(settings.moodLogTasks).toBe(true);
    expect(settings.moodLogTaskCategory).toBe(checkIn.category);
    // Stamped as the pass stamps it, so the slot reads as decided.
    expect(settings.moodLogLastDayKey).toBe(checkIn.generatedSourceId);
  });

  it('seeds the nudge on the day its own rule fired, done once the log turned', () => {
    // Placed by wantsMoodNudge over the seeded log rather than by hand, so the
    // task, its notes and the history it points at cannot disagree. Not live:
    // today is unlogged, so no run ends today, and a nudge dated today would
    // claim a run the log does not show.
    const nudges = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'moodNudge');
    expect(nudges).toHaveLength(1);
    const [nudge] = nudges;
    expect(nudge.title).toBe(MOOD_NUDGE_TITLE);
    expect(nudge.completed).toBe(true);
    expect(isMissed(nudge)).toBe(false);
    const settings = useSettingsStore.getState();
    const days = buildMoodDays(useMoodStore.getState().logs, [], settings.dayResetTime);
    const firedOn = nudge.generatedSourceId!;
    expect(wantsMoodNudge(days, firedOn, settings.moodNudgeAfterDays, null)).toBe(true);
    const run = lowMoodRun(days, firedOn);
    expect(run).toBeGreaterThanOrEqual(settings.moodNudgeAfterDays);
    expect(nudge.notes).toBe(moodNudgeNotes(run));
    // The day before, the rule said no: this is the first day it fired, not a
    // later one in the same run.
    const dayBefore = dayKeyOf(subDays(dayKeyToDate(firedOn), 1));
    expect(wantsMoodNudge(days, dayBefore, settings.moodNudgeAfterDays, null)).toBe(false);
    expect(settings.moodNudgeTasks).toBe(true);
    expect(settings.moodNudgeLastDayKey).toBe(firedOn);
    // Completed after it was asked, and before today.
    expect(Date.parse(nudge.completedAt!)).toBeGreaterThan(Date.parse(nudge.dueDate!));
    expect(dayKeyOf(new Date(nudge.completedAt!)) < dayKeyOf(getCurrentDayStart())).toBe(true);
  });

  it('seeds a task given several dates, as a series', () => {
    // N real rows sharing a seriesId, each a one-off on its own day, and no
    // recurrence rule on any of them (see the Series note in CLAUDE.md).
    const rows = useTaskStore.getState().tasks.filter(t => t.seriesId !== null && !t.parentId);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(new Set(rows.map(t => t.seriesId)).size).toBe(1);
    expect(new Set(rows.map(t => t.title)).size).toBe(1);
    expect(new Set(rows.map(t => dayKeyOf(new Date(t.dueDate!)))).size).toBe(rows.length);
    rows.forEach(t => expect(t.recurrenceType).toBe('none'));
    expect(useTaskStore.getState().seriesRowsOf(rows[0].seriesId!)).toHaveLength(rows.length);
  });

  it('seeds a missed occurrence of a repeating task, and the occurrence after it', () => {
    // A miss is a completed row with missedAt set, which is what the Logbook's
    // Missed label and the Stats "most missed" card read; nothing else in the
    // seed produces one.
    const { tasks } = useTaskStore.getState();
    const missed = tasks.filter(isMissed);
    expect(missed).toHaveLength(1);
    const [miss] = missed;
    expect(miss.completed).toBe(true);
    expect(miss.recurrenceType).not.toBe('none');
    expect(mostMissed(tasks).map(g => g.title)).toEqual([miss.title]);
    // The successor markMissed spawned, on the schedule's next day.
    const next = tasks.find(t => t.previousOccurrenceId === miss.id);
    expect(next).toBeDefined();
    expect(next!.completed).toBe(false);
    expect(Date.parse(next!.dueDate!)).toBeGreaterThan(Date.parse(miss.dueDate!));
  });

  it('seeds an occurrence somebody else did, which is not a completion of the user\'s', () => {
    const { tasks } = useTaskStore.getState();
    const other = tasks.filter(t => t.doneByOtherAt);
    expect(other).toHaveLength(1);
    expect(other[0].completed).toBe(true);
    expect(isRealCompletion(other[0])).toBe(false);
    expect(tasks.find(t => t.previousOccurrenceId === other[0].id)?.completed).toBe(false);
  });

  it('seeds a monthly repeat on the second Tuesday', () => {
    // recurrenceWeekOrdinal is invisible until a task uses it, and a
    // day-of-month rule cannot say "second Tuesday".
    const meeting = useTaskStore.getState().tasks.find(t => t.recurrenceWeekOrdinal !== null);
    expect(meeting).toBeDefined();
    expect(meeting!.recurrenceType).toBe('monthly');
    expect(meeting!.recurrenceWeekOrdinal).toBe(2);
    expect(meeting!.recurrenceDays).toEqual([2]);
    expect(meeting!.recurrenceMonthDay).toBeNull();
    // Sitting on the grid's own cell: a Tuesday in the second week, today or
    // ahead.
    const due = new Date(meeting!.dueDate!);
    expect(due.getDay()).toBe(2);
    expect(due.getDate()).toBeGreaterThanOrEqual(8);
    expect(due.getDate()).toBeLessThanOrEqual(14);
    expect(dayKeyOf(due) >= dayKeyOf(getCurrentDayStart())).toBe(true);
  });

  it('seeds a deadline measured from the due date rather than fixed', () => {
    // deadlineOffsetDays, which is what makes the deadline carry onto each
    // occurrence; the row's own deadline agrees with it.
    const rent = useTaskStore.getState().tasks.find(t => t.deadlineOffsetDays !== null && !t.completed);
    expect(rent).toBeDefined();
    expect(rent!.recurrenceType).not.toBe('none');
    expect(rent!.deadline).toBe(
      getDeadlineFromOffset(new Date(rent!.dueDate!), rent!.deadlineOffsetDays!).toISOString(),
    );
    // After the due date, which the sign allows ("due the 1st, has to clear by
    // the 5th").
    expect(rent!.deadlineOffsetDays).toBeLessThan(0);
  });

  it('seeds a category with hours, hidden on vacation, and a default time of day', () => {
    const cat = useCategoryStore.getState().categories.find(c => c.scheduleDays !== null);
    expect(cat).toBeDefined();
    expect(cat!.scheduleDays!.length).toBeGreaterThan(0);
    expect(cat!.scheduleStart).toMatch(/^\d\d:\d\d$/);
    expect(cat!.scheduleEnd).toMatch(/^\d\d:\d\d$/);
    expect(cat!.hideOnVacation).toBe(true);
    expect(cat!.defaultTimeSegments).toEqual(['morning']);
    // And a task in it, which took its time of day from the category default
    // rather than naming one, the way a task typed into quick add would.
    const shift = useTaskStore.getState().tasks.find(t => t.category === cat!.name && !t.completed);
    expect(shift).toBeDefined();
    expect(shift!.timeSegments).toEqual(['morning']);
    // One category with hours, not a demo where every list is gated.
    expect(useCategoryStore.getState().categories.filter(c => c.scheduleDays !== null)).toHaveLength(1);
  });

});

describe('demo seed — groceries, recipes, meals and the fridge', () => {
  // One seed for the whole block, as above. The three tests here that do
  // write sit in blocks of their own that rebuild it afterwards.
  beforeAll(freshDemo);
  afterAll(() => {
    useDemoStore.getState().exitDemoMode();
  });

  // The card on Groceries asking which of a list cleared in Reminders was
  // bought. Both starting states, and every row still live, so the card shows.
  it('seeds a list cleared in Reminders, waiting to be marked as bought', () => {
    const live = liveReminderRemovals(
      useReminderRemovalStore.getState().removals,
      useGroceryStore.getState().items,
      new Date()
    );
    expect(live).toHaveLength(4);
    expect(live.filter(r => r.inCart)).toHaveLength(3);
  });

  it('seeds every catalog-match state a recipe line can be in', () => {
    // The row badge and the "N of M in your grocery catalog" count are invisible
    // until a line is in each state, so without one of each the whole matching
    // feature reads as one the app doesn't have. Two of the three fall out of
    // the seed as written: the stir-fry's rice and garlic are catalog rows
    // outright, and the salmon's own fillets are the ordinary case of an
    // ingredient nobody has catalogued. The suggested one is placed on purpose
    // — the oats' "yogurt" against a catalog row called Greek yogurt — because
    // the near-miss that used to supply it for free ("2 chicken breasts"
    // against Chicken breast) is one the catalog now resolves by itself.
    const recipes = useRecipeStore.getState().recipes;
    const items = useGroceryStore.getState().items;
    const lines = recipes.flatMap(r => r.ingredients.map(i => i.name));
    const matches = matchIngredientsToCatalog(lines, items, new Date());
    const summary = catalogMatchSummary(matches);

    expect(summary.linked).toBeGreaterThan(0);
    expect(summary.suggested).toBeGreaterThan(0);
    expect(summary.unknown).toBeGreaterThan(0);

    // Pinned by name as well as counted, so a reworded seed line can't quietly
    // keep this passing by putting some *other* line into the suggested state.
    const byName = new Map(lines.map((name, i) => [name, matches[i]]));
    expect(byName.get('yogurt')?.kind).toBe('suggested');
    expect(byName.get('yogurt')?.suggestedName).toBe('Greek yogurt');
    expect(byName.get('rice')?.kind).toBe('linked');
    expect(byName.get('salmon fillets')?.kind).toBe('unknown');
    // A singular against a plural row is the catalog's own business now, so
    // the seed's two of those read as linked rather than as work to do.
    expect(byName.get('chicken breasts')?.kind).toBe('linked');
    expect(byName.get('chicken breasts')?.item?.name).toBe('Chicken breast');
    // Lemons is a bare CATALOG name nothing else in the seed ever touches, so
    // without its own quantity fact clearList sweeps it — same mechanism that
    // drops Cheddar and Coriander, documented where the clear itself runs.
    // Pinned here so a future edit that removes that fact fails loudly instead
    // of quietly turning the salmon's own "lemon" line unplaceable.
    expect(byName.get('lemon')?.kind).toBe('linked');
    expect(byName.get('lemon')?.reason).toBe('plural');
    expect(byName.get('lemon')?.item?.name).toBe('Lemons');
  });

  // The "is avocado oil a kind of neutral oil?" offer in RecipeIngredientSheet
  // (RecipeIngredient.example, see splitExample / itemVarieties.ts) is only
  // visible from inside that one ingredient's sheet, so without a seeded
  // "such as" line it reads as a feature the app doesn't have.
  it('seeds a "such as" ingredient clause parsed into an example', () => {
    const recipes = useRecipeStore.getState().recipes;
    const oilLine = recipes
      .flatMap(r => r.ingredients)
      .find(i => i.nameKey === 'neutral oil');

    expect(oilLine?.example).toBe('avocado oil');
  });

  it('seeds a second shopping list, left inactive', () => {
    const { items, lists, listEntries, activeListId } = useGroceryStore.getState();

    // Invisible until something uses it: with only "Groceries" on file the
    // switcher is a chevron beside a title that never changes.
    const airbnb = lists.find(l => l.name === 'Airbnb');
    expect(airbnb).toBeDefined();
    expect(listEntries.filter(e => e.listId === airbnb!.id).length).toBeGreaterThan(0);

    // The demo's own shop is at home, so the screen opens there and the away
    // list is something you find rather than something you land in.
    expect(activeListId).toBeNull();
    expect(listEntries.filter(e => e.listId === null).length).toBeGreaterThan(0);

    // And at least one row is in both trolleys at once, which is the thing a
    // single list_id column could not express and the reason the join table
    // exists — see GroceryListEntry.
    const home = new Set(listEntries.filter(e => e.listId === null).map(e => e.itemId));
    const away = listEntries.filter(e => e.listId === airbnb!.id).map(e => e.itemId);
    expect(away.some(id => home.has(id))).toBe(true);

    // And no trip is started by entering demo mode.
    expect(useGroceryStore.getState().tripShopId).toBeNull();
  });

  it('seeds pins on the home list for the pin filter to show', () => {
    const { listEntries } = useGroceryStore.getState();
    expect(listEntries.filter(e => e.listId === null && e.pinned && !e.checked)).toHaveLength(2);
  });

  it('seeds a grocery catalog bigger than the list, with no trip started', () => {
    const { items, itemShops, itemProducts, listEntries } = useGroceryStore.getState();
    // The home list — every count below is about the trolley the demo's own
    // trip is shopping, not about both lists at once.
    const onList = itemsOnList(items, listEntries, null);

    expect(onList.length).toBeGreaterThan(5);
    // Not on the list right now — which is exactly what the catalog reads.
    expect(items.filter(i => !i.onList).length).toBeGreaterThan(0);
    // Mid-trip: something already in the trolley, so the finish sheet has work.
    expect(onList.some(i => i.checked)).toBe(true);
    expect(items.some(i => i.quantity)).toBe(true);
    expect(items.some(i => i.note)).toBe(true);
    // A product preference — invisible until a row carries one, so without a
    // seeded instance the feature reads as one the app doesn't have. It has to
    // sit beside the name rather than in it: the row is still plain "cottage
    // cheese" to a recipe and to its own purchase history.
    const preferred = items.find(i => i.preferredProductId);
    expect(preferred).toBeDefined();
    const preferredProduct = itemProducts.find(p => p.id === preferred!.preferredProductId)!;
    expect(preferredProduct).toBeDefined();
    expect(preferred!.nameKey).not.toContain(preferredProduct.brand!.toLowerCase());
    // ...brand and variant together, which is the pairing the caption exists to
    // compose ("Good Culture low fat"), and the brandless case beside it, which
    // is ordinary for a store's own label.
    expect(itemProducts.some(p => p.brand && p.variant)).toBe(true);
    expect(itemProducts.some(p => !p.brand && p.variant)).toBe(true);
    // ...an item with several boxes on record, which is the whole shape the
    // remodel exists for: a pair of strings could hold only the first.
    const counts = new Map<string, number>();
    for (const p of itemProducts) counts.set(p.itemId, (counts.get(p.itemId) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBeGreaterThan(1);
    // ...and a box carrying the barcode that names it. Invisible without a
    // camera, so an unseeded link reads as a feature the app hasn't got — and
    // it has to be on a row whose name shares nothing with the box's own
    // words, since that is the case name matching cannot cover.
    const scanned = itemProducts.find(p => p.gtin);
    expect(scanned).toBeDefined();
    expect(normalizeGtin(scanned!.gtin!)).toBe(scanned!.gtin);
    const scannedItem = items.find(i => i.id === scanned!.itemId)!;
    expect(scannedItem.nameKey).not.toContain(scanned!.brand!.toLowerCase());
    expect(useGroceryStore.getState().gtinItemFor(scanned!.gtin)).toBe(scannedItem.id);
    // ...carrying the nutrition panel that barcode's own lookup fetched, which
    // is the half a scan used to throw away. It arrives by the real route —
    // seedGroceries writes the cache row and `linkScannedGtins` transfers it —
    // so this pins the transfer and not just the presence of some figures.
    const panel = nutritionFor(scannedItem, scanned);
    expect(panel).not.toBeNull();
    expect(panel!.basis).toBe('per100g');
    // A manufacturer's label rather than a guess: FoodNutrition.source decides
    // what a reader is allowed to claim about these numbers.
    expect(panel!.source).toBe('fdc');
    expect(panel!.amounts.calorieKcal).toBeGreaterThan(0);
    expect(panel!.amounts.sodiumMg).toBeGreaterThan(0);
    // ...and the keys the label never declared stay absent rather than
    // arriving as a confident zero. See FoodNutrition.amounts.
    expect('caffeineMg' in panel!.amounts).toBe(false);
    // ...and the one portion the loaf states, which is what lets a recipe
    // line written as "2 slices" become a weight at all. See FoodPortion.
    expect(panel!.portions).toEqual([{ amount: 1, label: 'slice', grams: 45 }]);
    // ...and, on a different box, a panel somebody typed off the tag rather
    // than fetched. The bakery loaf has no barcode either database knows, so
    // without a manual path it would be permanently un-loggable — and without
    // one of each in the seed, `source`'s whole reason for existing has
    // nothing showing it.
    const typed = itemProducts.find(p => p.nutrition?.source === 'manual');
    expect(typed).toBeDefined();
    expect(typed!.gtin).toBeNull();
    expect(typed!.nutrition!.basis).toBe('perServing');
    expect(typed!.nutrition!.servingGrams).toBeGreaterThan(0);
    // A bakery tag prints no gram weight per stated portion, so this one has
    // no portion table, which is the honest shape rather than a thin seed.
    expect(typed!.nutrition!.portions).toEqual([]);
    expect(typed!.nutrition!.sourceId).toBeNull();
    // ...and a rating, on a box that isn't the preferred one — "the one I
    // avoid" and "the one I want" being the same row would read as a bug.
    const avoided = itemProducts.find(p => p.rating === 'avoid');
    expect(avoided).toBeDefined();
    expect(items.find(i => i.id === avoided!.itemId)!.preferredProductId).not.toBe(avoided!.id);
    // ...and the middle answer, with its reason in the note.
    const shrugged = itemProducts.find(p => p.rating === 'fine');
    expect(shrugged).toBeDefined();
    expect(shrugged!.note).not.toBe('');
    // ...and two boxes of one item in two different places, which is what the
    // per-box pantry columns exist for. A frozen one and an on-hand one on the
    // same item: with one slot per item the app could only have called both of
    // them frozen.
    const frozenBox = itemProducts.find(p => p.frozenAt && !p.isPortion);
    expect(frozenBox).toBeDefined();
    const sibling = itemProducts.find(
      p => p.itemId === frozenBox!.itemId && p.id !== frozenBox!.id && p.onHandUntil
    );
    expect(sibling).toBeDefined();
    // The item itself stays out of it — a claim about one loaf is not a claim
    // about the row every recipe and every list reads.
    expect(items.find(i => i.id === frozenBox!.itemId)!.frozenAt).toBeNull();
    // ...and the rule that makes a product reach store coverage, plus the claim
    // it reads. A strict item nobody has ruled a store out for would filter
    // nothing, so the switch would look inert.
    const strict = items.find(i => i.productStrict);
    expect(strict).toBeDefined();
    expect(itemShops.some(
      l => l.itemId === strict!.id && l.unavailableProductIds[strict!.preferredProductId!]
    )).toBe(true);
    // ...while another store is left unmarked, which is what shows that not
    // having ruled a shop out still counts as it having the item.
    expect(itemShops.some(
      l => l.itemId === strict!.id && !l.unavailableProductIds[strict!.preferredProductId!]
    )).toBe(true);
    // Spread purchase counts, not a flat list of ones — the ranking signal.
    expect(Math.max(...items.map(i => i.purchaseCount))).toBeGreaterThan(1);
    // Attributed to the recipe that put it there.
    expect(items.some(i => i.sourceRecipeId)).toBe(true);
    // The pantry override, both directions.
    const now = Date.now();
    expect(items.some(i => i.onHandUntil && Date.parse(i.onHandUntil) > now)).toBe(true);
    expect(items.some(i => i.onHandUntil && Date.parse(i.onHandUntil) < now)).toBe(true);
    // Salt and pepper — always on hand, grouped away from "Need to buy" when
    // a recipe's ingredients get added to the list.
    expect(items.some(i => i.isStaple)).toBe(true);
    // …and so the Pantry view has a pantry to browse — showing *both* kinds of
    // reason, which it couldn't before #1770. A trip used to stamp an assertion
    // onto everything it bought, so every seeded row read as one and the demo
    // could only ever show corrections. A purchase is read back in its own
    // words now, and a row created this instant sits inside the flat window,
    // so the evidence line seeds like anything else.
    const pantry = pantryEntries(items, new Date(), []);
    expect(pantry.length).toBeGreaterThan(5);
    expect(pantry.some(e => e.asserted)).toBe(true);
    expect(pantry.some(e => !e.asserted && e.reason.startsWith('last bought '))).toBe(true);
    // Added straight to the pantry: never on a list and never bought — what
    // the pantry sheet's add field makes.
    expect(
      items.some(i => !i.onList && i.purchaseCount === 0 && !i.lastAddedAt)
    ).toBe(true);
    // Milk carries a price at the shop the seed names; Bananas is checked but
    // left unpriced. No trip is running, so there is no trip clock to read.
    const milk = onList.find(i => i.name === 'Milk')!;
    const bananas = onList.find(i => i.name === 'Bananas')!;
    expect(milk.checked).toBe(true);
    expect(bananas.checked).toBe(true);
  });

  it('seeds a recipe page waiting to be imported from the share sheet', () => {
    // The share extension leaves no trace until something has been shared to
    // it, so with an empty queue the Recipes screen is indistinguishable from a
    // build that can't be shared to at all — the exact case demo mode exists
    // to avoid.
    const { pendingUrls } = useSharedLinkStore.getState();
    expect(pendingUrls.length).toBeGreaterThanOrEqual(1);
    // Canonicalised on the way in, so the banner offers something the import
    // will actually accept rather than failing on the tap that opens it.
    expect(pendingUrls[0]).toMatch(/^https:\/\//);
    expect(sharedLinkLabel(pendingUrls[0])).toBe('cooking.nytimes.com');
    // Queued, not imported: it must not already be in the recipe box, or the
    // banner is offering work that's been done.
    const label = sharedLinkLabel(pendingUrls[0]);
    expect(useRecipeStore.getState().recipes.some(r => r.sourceUrl?.includes(label))).toBe(false);
  });

  it('seeds a paused cooking step timer, and starts no timer on its own', () => {
    // The footer stack in cook mode and the row's own controls are invisible
    // with an empty stack, so a demo without one reads as a build that can't
    // hold a step timer at all. It is paused so entering demo mode starts no
    // clock.
    const timers = useStepTimerStore.getState().timers;
    expect(timers.length).toBeGreaterThanOrEqual(1);
    expect(timers.some(isStepTimerRunning)).toBe(false);
    expect(useRecipeStore.getState().recipes.some(r => r.timerStartedAt)).toBe(false);
    const [timer] = timers;
    if (timer.kind !== 'recipe') throw new Error('expected a recipe step timer');
    expect(stepTimerRemaining(timer)).toBeGreaterThan(0);
    // Attached to a step of a recipe that really has one, and named so the row
    // reads without resolving anything.
    const recipe = useRecipeStore.getState().recipeById(timer.recipeId);
    expect(recipe?.steps.some(step => step.id === timer.stepId)).toBe(true);
    expect(timer.recipeName).toBe(recipe?.name);
    expect(timer.stepLabel).toMatch(/^Step \d+ of \d+$/);
    // And by a few of the step's own words, which is what tells two rows apart.
    const step = recipe?.steps.find(s => s.id === timer.stepId);
    expect(timer.stepExcerpt).toBeTruthy();
    expect(step?.text.replace(/\s+/g, ' ')).toContain(timer.stepExcerpt!.replace(/…$/, ''));
  });

  it('seeds a paused repeating step timer on a step that says "every"', () => {
    // Cook mode's count ("1 of 3") and the row without +1m exist only for a
    // timer that repeats, so a demo with none reads as a build that rings once.
    const repeating = useStepTimerStore.getState().timers.filter(isRepeatingTimer);
    expect(repeating).toHaveLength(1);
    const [timer] = repeating;
    expect(isStepTimerRunning(timer)).toBe(false);
    const recipe = useRecipeStore.getState().recipeById(timer.recipeId);
    const step = recipe?.steps.find(s => s.id === timer.stepId);
    expect(stepDurationOffers(step!).some(offer => offer.every && offer.seconds === timer.durationSeconds)).toBe(true);
    expect(timer.repeatTarget).toBe(3);
    expect(timer.stepExcerpt).toBe('…adding a splash of water every 10 minutes');
  });

  it('seeds a step whose timer length was set by hand, and steps that read theirs from the text', () => {
    const steps = useRecipeStore.getState().recipes.flatMap(r => r.steps);

    // The case RecipeStep.timerSeconds exists for: a sentence with no time in it.
    const explicit = steps.find(step => step.timerSeconds != null);
    expect(explicit).toBeDefined();
    expect(parseStepDurations(explicit!.text)).toEqual([]);
    expect(stepDurationOffers(explicit!).map(offer => offer.seconds)).toEqual([explicit!.timerSeconds]);

    // And the ordinary case, which is most of the box: the number is already
    // written down, so cook mode offers it without anyone having set a field.
    const parsed = steps.filter(step => step.timerSeconds == null && parseStepDurations(step.text).length > 0);
    expect(parsed.length).toBeGreaterThanOrEqual(2);
  });

  it('seeds a note kept on a step, so cook mode\'s answers aren\'t invisible without a key', () => {
    const steps = useRecipeStore.getState().recipes.flatMap(r => r.steps);
    const noted = steps.filter(step => !!step.note);

    // One is the point: a note is what keeping an answer leaves behind, and the
    // asking itself needs an API key nobody handed a demo phone.
    expect(noted).toHaveLength(1);
    expect(noted[0].note!.length).toBeGreaterThan(20);
  });

  it('seeds an either/or on the list, from a recipe choice left for the shelf', () => {
    const { items } = useGroceryStore.getState();
    const grouped = items.filter(i => i.onList && i.choiceGroup);

    // Two rows, one group: without this the grocery half of either/or reads as
    // a feature the app doesn't have (#1572).
    expect(grouped.length).toBeGreaterThanOrEqual(2);
    expect(new Set(grouped.map(i => i.choiceGroup)).size).toBe(1);

    // An opaque id, not the recipe's label — a grocery row renders no heading
    // for a group (see GroceryItem.choiceGroup).
    expect(grouped[0].choiceGroup).not.toContain('Chile');

    // It came off a recipe whose ingredients are alternatives, which is the
    // whole path: the recipe poses the question and the shelf answers it.
    expect(grouped.every(i => i.sourceRecipeId)).toBe(true);
    const source = useRecipeStore.getState().recipes.find(r => r.id === grouped[0].sourceRecipeId);
    expect(source!.ingredients.filter(i => i.choiceGroup).length).toBeGreaterThanOrEqual(2);

    // Each option is its own clean catalog name, never one row called
    // "serrano or jalapeño".
    expect(grouped.every(i => !/\bor\b/.test(i.nameKey))).toBe(true);
  });

  it('seeds a line the recipe screen offers to split into two with "and"', () => {
    // Invisible without a seeded instance: the offer only appears on a line
    // still written as "salt and pepper".
    const lines = useRecipeStore.getState().recipes.flatMap(r => r.ingredients);
    const andLine = lines.find(i => /\band\b/.test(i.name) && splitIngredientAnd(i) !== null);
    expect(andLine).toBeDefined();
    expect(andLine!.choiceGroup).toBeNull();
  });

  it('seeds an optional ingredient, unticked by default when its recipe goes on the list', () => {
    // Invisible without a seeded instance, same as the either/or case above:
    // nothing infers "this is a garnish" from the text of a recipe.
    const recipes = useRecipeStore.getState().recipes;
    const optionalLine = recipes.flatMap(r => r.ingredients).find(i => i.optional);
    expect(optionalLine).toBeDefined();
    expect(optionalLine!.purpose).toBeTruthy();

    const owner = recipes.find(r => r.ingredients.some(i => i.id === optionalLine!.id))!;
    const planned = plannedIngredientsForRecipe(owner);
    const plannedLine = planned.find(p => p.nameKey === optionalLine!.nameKey);
    expect(plannedLine?.optional).toBe(true);

    const classified = classifyPlanned(planned, useGroceryStore.getState().items, new Date(), [], null, []);
    const row = classified.find(r => r.nameKey === optionalLine!.nameKey);
    expect(row?.optional).toBe(true);
    expect(row?.category).toBe('needToBuy');
  });

  it('seeds an ingredient excluded from its recipe\'s nutrition total', () => {
    // Invisible without a seeded instance, same as the optional case above:
    // nothing infers "this line doesn't move the total" from the text of a
    // recipe.
    const recipes = useRecipeStore.getState().recipes;
    const excludedLine = recipes.flatMap(r => r.ingredients).find(i => i.excludeFromNutrition);
    expect(excludedLine).toBeDefined();

    const owner = recipes.find(r => r.ingredients.some(i => i.id === excludedLine!.id))!;
    const { items, itemProducts } = useGroceryStore.getState();
    const lines = recipeNutritionLines(owner, items, itemProducts);
    expect(lines.some(l => l.id === excludedLine!.id)).toBe(false);
  });

  it('seeds an oil cooked in a pan, counted at part of its written amount', () => {
    // The rule reads the recipe's steps, so a seed with no method would leave
    // the feature unreachable in demo mode.
    const { recipes } = useRecipeStore.getState();
    const owner = recipes.find(r => r.ingredients.some(i => i.nameKey === 'olive oil') && r.steps.length > 0)!;
    expect(owner).toBeDefined();
    const { items, itemProducts } = useGroceryStore.getState();
    const oil = recipeNutritionLines(owner, items, itemProducts).find(l => l.name.toLowerCase() === 'olive oil');
    expect(oil?.share).toBe(PAN_OIL_SHARE);
  });

  it('seeds a staple ingredient kept off the shopping list', () => {
    // Invisible without a seeded instance, same as the two cases above:
    // nothing infers "this is a staple, not something to buy" from a plain
    // ingredient line.
    const recipes = useRecipeStore.getState().recipes;
    const staple = recipes.flatMap(r => r.ingredients).find(i => i.excludeFromShoppingList);
    expect(staple).toBeDefined();

    const owner = recipes.find(r => r.ingredients.some(i => i.id === staple!.id))!;
    const planned = plannedIngredientsForRecipe(owner);
    expect(planned.some(p => p.nameKey === staple!.nameKey)).toBe(false);
  });

  it('seeds substitutes in both directions', () => {
    const { items, itemSubs } = useGroceryStore.getState();

    // Nothing infers one of these, so a demo with none reads as an app that
    // hasn't got the feature — they're invisible until something is linked.
    const butter = items.find(i => i.name === 'Butter');
    const margarine = items.find(i => i.nameKey === 'margarine');
    expect(butter && margarine).toBeTruthy();

    // Butter's "either one" partner (vegan butter) is its own seeded case, below.
    const oneWay = substitutesFor(butter!.id, itemSubs, items).filter(s => !s.link.either);
    expect(oneWay.map(s => s.item.id)).toEqual([margarine!.id]);
    // The asymmetric case, and the caveat that stands in for a per-recipe scope.
    expect(oneWay[0].isMutual).toBe(false);
    expect(oneWay[0].link.note).toBeTruthy();
    expect(substitutesFor(margarine!.id, itemSubs, items)).toEqual([]);

    // ...and the symmetric one, which is two rows rather than a flag.
    const milk = items.find(i => i.name === 'Milk')!;
    const mutual = substitutesFor(milk.id, itemSubs, items);
    expect(mutual).toHaveLength(1);
    expect(mutual[0].isMutual).toBe(true);
    expect(substitutesFor(mutual[0].item.id, itemSubs, items)[0].item.id).toBe(milk.id);

    // A sub link is a user fact, so hasUserFacts keeps both stand-ins through
    // the seed's own clearList on the way past — neither row is swept.
    expect(items.some(i => i.id === margarine!.id)).toBe(true);
    expect(items.some(i => i.id === mutual[0].item.id)).toBe(true);
  });

  it('seeds a standing swap, and one line that opts out of it (#1571)', () => {
    // The one substitute setting that changes what lands in the trolley, so a
    // demo without one shows half the feature — and the per-line opt-out is
    // otherwise a toggle nobody ever sees.
    const { items, itemSubs } = useGroceryStore.getState();
    const milk = items.find(i => i.name === 'Milk')!;
    const oatMilk = items.find(i => i.nameKey === 'oat milk')!;

    const swaps = standingSwapMap(itemSubs, items);
    expect(swaps.get('milk')).toMatchObject({ to: expect.objectContaining({ id: oatMilk.id }) });
    // The both-ways reverse row is never standing, or the pair swaps into
    // itself and standingSwaps drops both.
    expect(itemSubs.find(l => l.itemId === oatMilk.id && l.subItemId === milk.id)?.standing)
      .toBe(false);

    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const oats = recipes.find(r => r.name === 'Overnight oats')!;
    const swapped = flattenRecipeIngredients(oats, recipesById, undefined, swaps)
      .find(f => f.swappedFrom)!;
    expect(swapped.ingredient.nameKey).toBe('oat milk');
    // The recipe's own word for the line, as written — "1 cup milk".
    expect(swapped.swappedFrom).toBe('milk');
    // Read time only: the recipe still says what it said.
    expect(oats.ingredients.some(i => i.nameKey === 'milk')).toBe(true);

    // ...and the line that said no.
    const mash = recipes.find(r => r.name === 'Mashed potatoes')!;
    const mashLines = flattenRecipeIngredients(mash, recipesById, undefined, swaps);
    expect(mashLines.some(f => f.ingredient.nameKey === 'milk')).toBe(true);
    expect(mashLines.every(f => f.swappedFrom === null)).toBe(true);
  });

  it('seeds an either-one pair, answered for one meal and open for another', () => {
    const { items, itemSubs } = useGroceryStore.getState();
    const butter = items.find(i => i.nameKey === 'butter')!;
    const vegan = items.find(i => i.nameKey === 'vegan butter')!;
    // Written both ways, and never together with an always rule.
    expect(itemSubs.filter(l => l.either).map(l => `${l.itemId}>${l.subItemId}`).sort())
      .toEqual([`${butter.id}>${vegan.id}`, `${vegan.id}>${butter.id}`].sort());
    expect(itemSubs.filter(l => l.either).every(l => !l.standing)).toBe(true);

    const entries = useMealPlanStore.getState().entries;
    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const swaps = standingSwapMap(itemSubs, items);
    // Every planned meal with this title: the steak is on the plan more than once.
    const pairsOf = (title: string) => entries.filter(e => e.title === title).map(entry =>
      eitherPairsInUse(flattenRecipeIngredients(recipesById.get(entry.recipeId!)!, recipesById, entryResolution(entry), swaps)));
    expect(pairsOf('Seared steak with potatoes').flat().map(p => p.use)).toContain('vegan butter');
    expect(pairsOf('Carrot cake with cream cheese frosting').flat().map(p => p.use)).toEqual([null]);
  });

  it('seeds an item with another name', () => {
    const { items } = useGroceryStore.getState();
    expect(items.find(i => i.nameKey === 'scallions')?.otherNames).toEqual(['Green onions']);
  });

  it('seeds a used recipe with an amount, so its nutrition counts part of the batch', () => {
    const recipes = useRecipeStore.getState().recipes;
    const salmon = recipes.find(r => r.components.some(c => c.amountUsed));
    expect(salmon?.components.find(c => c.amountUsed)?.amountUsed).toBe('1/2');
  });

  it('seeds a recipe with blanks, a cooking that filled them and one still to fill, and a hand-filed food type', () => {
    const bowl = useRecipeStore.getState().recipes.find(r => r.blanks.length > 0)!;
    expect(bowl.blanks.map(b => [b.label, b.kind, b.max])).toEqual([
      ['Grain', 'grain', 1], ['Protein', 'protein', 1], ['Vegetables', 'vegetable', null], ['Sauce', 'sauce', 2], ['Crunch', 'nuts', null],
    ]);
    const meals = useMealPlanStore.getState().entries.filter(e => e.recipeId === bowl.id);
    const filled = meals.find(e => e.recipeOverrides.some(o => o.fill));
    expect(filled?.cookedAt).toBeTruthy();
    const veg = bowl.blanks.find(b => b.label === 'Vegetables')!;
    expect(filled!.recipeOverrides.find(o => o.targetId === veg.id)?.fill?.map(l => [l.name, l.quantity]))
      .toEqual([['broccoli', '1 cup'], ['carrots', '1 cup']]);
    expect(meals.some(e => !e.cookedAt && e.recipeOverrides.length === 0)).toBe(true);
    // An optional line, picked on the cooking that filled the blanks.
    const lemon = bowl.ingredients.find(i => i.optional);
    expect(lemon?.name).toBe('lemon');
    expect(filled!.recipeChoices).toEqual([lemon!.id]);

    const quorn = useGroceryStore.getState().items.find(i => i.nameKey === 'quorn pieces');
    expect(quorn?.foodKinds).toEqual(['protein']);
  });

  it('seeds a variety declaration, covering the generic name end to end', () => {
    // The one vertical relation in the catalog, invisible until something
    // declares one — and on hand, so a line naming plain "onion" actually
    // reads as covered rather than the declaration sitting inert.
    const { items } = useGroceryStore.getState();
    const white = items.find(i => i.nameKey === 'white onion');
    expect(white).toBeTruthy();
    expect(white!.varietyOfKey).toBe('onion');

    // The declaration and the on-hand claim are user facts, so the row
    // survives the seed's own clearList on the way past.
    const covering = coveringVariety(varietyIndex(items).get('onion'), new Date());
    expect(covering?.id).toBe(white!.id);

    // And a generic ask resolves to it: classifyPlanned re-files the line
    // under the variety's own row, provenance noted.
    const row = classifyPlanned(
      [{ name: 'onion', nameKey: 'onion', quantity: '1', aisle: null, source: 'Tue Ragù' }],
      items,
      new Date(), [], null, []
    )[0];
    expect(row.nameKey).toBe('white onion');
    expect(row.category).toBe('probablyHave');
    expect(row.swappedFrom).toBe('onion');
  });

  // Rebuilds the seed on the way out, because the merge at the end of this one
  // really does delete the Coriander row and the rest of the block reads the
  // catalog. An afterEach rather than a beforeEach: a nested block runs where
  // it is declared, not last, so starting clean would still leave the write
  // behind for everything below.
  describe('tidy catalog', () => {
    afterEach(freshDemo);

    it('seeds a brand in a name and one thing under two names for the audit to find', () => {
      const { items, itemProducts } = useGroceryStore.getState();
      const found = auditCatalog(items, itemProducts);
      expect(found.some(f => f.kind === 'brand_in_name' && f.items[0].name === 'Chobani Greek yogurt')).toBe(true);
      expect(
        found.some(f => f.kind === 'same_words' && f.items.map(i => i.name).sort().join('|') === 'Ginger powder|Ground ginger')
      ).toBe(true);
    });
  });

  describe('cilantro and coriander, and merging them', () => {
    afterEach(freshDemo);

    it('seeds cilantro and coriander as two catalog rows, ready to merge (#1570)', () => {
      const { items, mergeItems } = useGroceryStore.getState();
      const cilantro = items.find(i => i.nameKey === 'cilantro');
      const coriander = items.find(i => i.nameKey === 'coriander');
      expect(cilantro && coriander).toBeTruthy();

      // Cilantro has a real purchase behind it; Coriander is on the list,
      // typed fresh, with none — the exact split the issue that added merging
      // describes, and why the seed leaves the two unmerged rather than
      // demonstrating the fix itself.
      expect(cilantro!.purchaseCount).toBeGreaterThan(0);
      expect(coriander!.onList).toBe(true);
      expect(coriander!.purchaseCount).toBe(0);

      // And the feature actually resolves the pair, end to end.
      expect(mergeItems(coriander!.id, cilantro!.id)).toBe(true);
      const survivor = useGroceryStore.getState().itemById(cilantro!.id)!;
      expect(survivor.onList).toBe(true);
      expect(useGroceryStore.getState().itemById(coriander!.id)).toBeNull();
    });
  });

  it('seeds a ratio that actually converts a real recipe line (#1573)', () => {
    // The issue's own motivating example, run end to end against a real
    // seeded recipe rather than a synthetic fixture — "2 cloves garlic" is a
    // line that exists in the demo today, not one invented for the test.
    const { items, itemSubs } = useGroceryStore.getState();
    const garlic = items.find(i => i.name === 'Garlic')!;
    const garlicPowder = items.find(i => i.nameKey === 'garlic powder')!;
    expect(garlicPowder).toBeTruthy();

    const link = substitutesFor(garlic.id, itemSubs, items)[0];
    expect(link).toMatchObject({
      item: expect.objectContaining({ id: garlicPowder.id }),
      link: expect.objectContaining({ ratioFrom: '1 clove', ratioTo: '1/4 tsp' }),
    });

    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const salmon = recipes.find(r => r.name === 'Lemon garlic salmon')!;
    const garlicLine = flattenRecipeIngredients(salmon, recipesById).find(
      f => f.ingredient.nameKey === 'garlic'
    )!;
    expect(garlicLine.ingredient.quantity).toBe('2 cloves');

    expect(
      substituteQuantity(garlicLine.ingredient.quantity, link.link.ratioFrom!, link.link.ratioTo!)
    ).toEqual({ text: '1/2 tsp', converted: true });
  });

  it('seeds a component placed above its parent’s own lines, and every list reads it there', () => {
    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const steak = recipes.find(r => r.name === 'Seared steak')
      ?? recipes.find(r => r.notes.includes('salt the steak'))!;
    const placed = steak.components.filter(c => !c.choiceGroup && c.placement);
    expect(placed).toHaveLength(1);

    const flat = flattenRecipeIngredients(steak, recipesById);
    const firstOwn = flat.findIndex(f => f.depth === 0);
    // The salad's lines come first, then the steak's own.
    expect(firstOwn).toBeGreaterThan(0);
    expect(flat.slice(0, firstOwn).every(f => f.depth === 1)).toBe(true);
  });

  it('seeds a substitute that actually captions a row, without moving it', () => {
    // A link on its own says nothing — the caption needs the original wanted
    // and the substitute on hand — so the seed has to arrange both halves or
    // the read ships invisible.
    const { items, itemSubs } = useGroceryStore.getState();
    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const usesButter = recipes.find(r =>
      flattenRecipeIngredients(r, recipesById).some(f => f.ingredient.nameKey === 'butter')
    );
    expect(usesButter).toBeTruthy();

    const rows = classifyPlanned(
      plannedIngredientsForRecipe(usesButter!, recipesById),
      items,
      new Date(),
      itemSubs, null, []
    );
    const butterRow = rows.find(r => r.nameKey === 'butter')!;

    expect(butterRow.reason).toBe('you have margarine');
    // The whole safety argument: it still has to be bought.
    expect(butterRow.category).toBe('needToBuy');
  });

  it('counts that same substitute-covered butter toward "what can I make" (#1568)', () => {
    // Same link, same state as the caption test above — the same Butter →
    // Margarine facts are what #1568's readers count toward, no new seed
    // writes needed for this capability to already be visible.
    const { items, itemSubs } = useGroceryStore.getState();
    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const usesButter = recipes.find(r =>
      flattenRecipeIngredients(r, recipesById).some(f => f.ingredient.nameKey === 'butter')
    )!;

    const count = countLikelyInPantry(usesButter, items, new Date(), [], recipesById, itemSubs);
    expect(count?.viaSubstitute).toBeGreaterThanOrEqual(1);

    const coverage = pantryCoverageForRecipe(usesButter, items, new Date(), [], recipesById, itemSubs);
    expect(coverage.viaSubstitute).toBeGreaterThanOrEqual(1);
    expect(recipeFacts(usesButter, count).join(' ')).toContain('with a substitute');
    expect(pantryCoverageFacts(coverage).join(' ')).toContain('with a substitute');

    // Never a free ride to a higher score than the same recipe would earn if
    // butter itself were genuinely fresh — the fully-stocked read still wins.
    const scoreWithSub = scoreRecipeAgainstCatalog(usesButter, items, new Date(), [], recipesById, itemSubs);
    const scoreWithoutSub = scoreRecipeAgainstCatalog(usesButter, items, new Date(), [], recipesById);
    expect(scoreWithSub).toBeGreaterThanOrEqual(scoreWithoutSub);
  });

  it('seeds stores, per-store links and an edited walk order', () => {
    const { shops, itemShops, aisleOrder, hiddenAisles, nonFoodAisles, items, listEntries } = useGroceryStore.getState();

    // Household holds Paper towels etc. — flagged non-food so it stays out of
    // the nutrition backfill queue and the food log's own suggestions.
    expect(nonFoodAisles).toContain('Household');

    expect(shops.length).toBeGreaterThanOrEqual(3);
    // "It has everything, but don't send me there".
    expect(shops.some(s => s.excludeFromSuggestions)).toBe(true);
    // And the other half: a store that sells only some aisles, so the finish
    // sheet has something to stop asking about. It carries a real range rather
    // than an empty one, which would just be "sells everything" again.
    const scoped = shops.find(s => s.aisles !== null);
    expect(scoped).toBeDefined();
    expect(scoped!.aisles!.length).toBeGreaterThan(0);
    // And it's a shop with a record, not a bare name.
    expect(itemShops.some(l => l.shopId === scoped!.id && l.purchaseCount > 0)).toBe(true);
    // A store whose receipt isn't worth photographing, so the receipt sheet's
    // refusal has somewhere to show itself.
    expect(shops.some(s => s.receiptStyle === 'none')).toBe(true);
    // All three link kinds: observed on a trip, asserted by hand, and the
    // negative claim — "they don't stock it", which is invisible in the app
    // until something carries it.
    expect(itemShops.some(l => l.purchaseCount > 0)).toBe(true);
    expect(itemShops.some(l => l.purchaseCount === 0 && !l.unavailableAt)).toBe(true);
    expect(itemShops.some(l => l.unavailableAt)).toBe(true);
    // A section the user added, one they deleted, and a moved built-in.
    expect(aisleOrder).toContain('Bulk bins');
    expect(hiddenAisles).toContain('Personal Care');
    expect(aisleOrder).not.toContain('Personal Care');
    expect(items.some(i => i.aisle === 'Bulk bins')).toBe(true);
    expect(aisleOrder.indexOf('Frozen')).toBeGreaterThan(aisleOrder.indexOf('Pantry'));

    // And a store that walks its own order (#2938), the one the seeded trip is
    // at, so the list and the Aisles tab both show it. Frozen right after
    // Produce there, where the usual order has it last.
    const own = shops.filter(s => s.aisleOrder !== null);
    expect(own).toHaveLength(1);
    const walk = shopWalkOrder(own[0].aisleOrder, aisleOrder);
    expect(walk.indexOf('Frozen')).toBe(walk.indexOf('Produce') + 1);
    expect(walk).not.toEqual(aisleOrder);
    expect(useGroceryStore.getState().activeShop()).toBeNull();

    // A pile in "Other" the offline lexicon couldn't place, which is what the
    // "Sort N into aisles" action at the foot of the list is offered for. With
    // none, that entry point never renders in demo mode and aisle sorting
    // reads as a feature the app hasn't got — on-device, Claude or otherwise.
    expect(items.filter(i => i.aisle === OTHER_AISLE).length).toBeGreaterThan(0);

    // …and enough of them on the seeded list for ShoppingTripSheet to open
    // with a real pre-selected suggestion rather than an empty one — that's
    // exactly what it reads off summarizeTrip([], plan).suggestion, and a
    // seed that shopped its whole list clean would read as a feature the app
    // hasn't got.
    // The home list only, the same scope ShoppingTripSheet plans over: the
    // demo's away list holds shopping for a kitchen this trip isn't for.
    const plan = planTrip(itemsOnList(items, listEntries, null), itemShops, shops);
    expect(plan.coverage.length).toBeGreaterThanOrEqual(2);
    const [head, second] = summarizeTrip([], plan).suggestion;
    expect(head?.shop.name).toBe("Trader Joe's");
    expect(describeShopCoverage(head!, plan.itemIds.length)).toMatch(/seen here/);
    // A worthwhile second stop too — Costco covers what Trader Joe's can't.
    expect(second?.shop.name).toBe('Costco');
    const alreadyAtHead = new Set(head!.itemIds);
    const nameOf = new Map(items.map(i => [i.id, i.name]));
    const adds = second!.itemIds
      .filter(id => !alreadyAtHead.has(id))
      .map(id => nameOf.get(id) ?? 'an item');
    expect(adds.sort()).toEqual(['Cottage cheese', 'Peanut butter', 'Tortillas'].sort());
  });

  // A store's own receipt shorthand, remembered: the "remembered" tier of the
  // receipt matcher has nothing to show without one. Store-specific, which is
  // what separates it from the store-less barcode aliases the scans leave.
  it('seeds a remembered receipt line at a store', () => {
    const { storeAliases, shops, items } = useGroceryStore.getState();
    const traderJoes = shops.find(s => s.name === "Trader Joe's")!;
    const spinach = items.find(i => i.name === 'Spinach')!;

    expect(storeAliases.some(a => a.shopId === traderJoes.id)).toBe(true);
    expect(aliasItemIdFor(storeAliases, traderJoes.id, 'ORG BABY SPINACH')).toBe(spinach.id);
  });

  it('seeds prices, including one item priced at two stores', () => {
    const { items, itemShops, shops } = useGroceryStore.getState();

    // Both halves of the split: a price on the item, and prices per store.
    expect(items.some(i => i.lastPriceMinor !== null)).toBe(true);
    expect(itemShops.some(l => l.lastPriceMinor !== null)).toBe(true);
    // A price is never left without the quantity it was for.
    for (const item of items.filter(i => i.lastPriceMinor !== null)) {
      expect(item.lastPricedAt).not.toBeNull();
    }

    // A trip with no store named prices the item and no link — the same split
    // purchaseCount already has, one field over.
    const noStore = items.filter(
      i => i.lastPriceMinor !== null && !itemShops.some(l => l.itemId === i.id && l.lastPriceMinor !== null)
    );
    expect(noStore.length).toBeGreaterThan(0);

    // And the comparison the per-store half exists for. Without an item priced
    // at two stores, "cheapest at X" is a feature the demo can't show.
    const compared = items.filter(i => cheapestShopFor(i.id, itemShops, shops) !== null);
    expect(compared.length).toBeGreaterThan(0);

    // The per-unit half needs more than that: two prices for *different*
    // quantities, where the bigger number is the better deal. Seeded on Rice —
    // $7.99 for 5 lb at Costco against $2.49 for 1 lb at Trader Joe's.
    const rice = items.find(i => i.nameKey === 'rice')!;
    const ricePrices = shopPricesFor(rice.id, itemShops, shops);
    expect(ricePrices.map(p => p.quantity)).toEqual(['1 lb', '5 lb']);
    expect(cheapestShopFor(rice.id, itemShops, shops)?.shop.name).toBe('Costco');
    expect(describeShopPrices(ricePrices, '$', 'x').join('\n')).toContain('≈$1.60/lb');

    // The run this feeds: Rice's last (Trader Joe's) price reads as more than
    // usual once its own cheaper Costco price is in the mix, which is exactly
    // what the per-store comparison above already knows and this now says in
    // words on the item sheet.
    const standing = priceStandingFor(rice, null, itemShops);
    expect(standing).toBe('high');
    expect(describePriceStanding(standing)).toBe('More than usual');
  });

  it('seeds a recipe whose cost estimate actually clears the coverage floor', () => {
    // Without this, recipeCost.ts's estimateRecipeCost — the feature #1672
    // added — has no row in the demo that ever answers: most recipes here
    // are priced too thinly to clear the coverage floor, which is realistic
    // but would make the whole capability invisible to anyone handed the
    // phone. Mashed potatoes clears it on its own two priced, measurable
    // lines (potatoes by the pound, milk by the cup) against its one
    // unpriced one (butter, by the tablespoon — priced by weight instead,
    // so it's honestly uncovered rather than guessed).
    const { items } = useGroceryStore.getState();
    const mash = useRecipeStore.getState().recipes.find(r => r.name === 'Mashed potatoes')!;
    const estimate = estimateRecipeCost(mash, items);
    expect(estimate).not.toBeNull();
    expect(estimate!.totalMinor).toBeGreaterThan(0);
    expect(recipeCostFacts(estimate, '$', new Date())[0]).toMatch(/^≈ \$\d+\.\d{2}/);
  });

  it('seeds a recipe whose nutrition estimate actually answers', () => {
    // Same reasoning as the cost estimate above, and the same dish. Without a
    // recipe that clears the floor, the whole rollup reads as a feature the
    // app hasn't got to anyone handed the phone. Mashed potatoes answers on
    // all three of its non-staple lines: potatoes by the pound need only a
    // panel, while butter by the tablespoon and milk by the cup reach grams
    // through the portion tables seeded beside them.
    const { items, itemProducts } = useGroceryStore.getState();
    const mash = useRecipeStore.getState().recipes.find(r => r.name === 'Mashed potatoes')!;
    const read = recipeNutrition(mash, items, itemProducts)!;
    expect(read).not.toBeNull();
    expect(read.covered).toBe(read.lines);
    // Salt is a staple and drops out of both sides of the fraction.
    expect(read.lines).toBe(3);
    expect(read.total.calorieKcal).toBeGreaterThan(0);

    // Fibre is reported by the potatoes alone, so it stays unknown rather than
    // arriving as a confident total off one food in three. This is the
    // per-nutrient floor doing its job on real seeded data.
    expect(read.reported.fiberG).toBe(1);
    expect(read.total.fiberG).toBeUndefined();

    // The recipe says it serves four, so the summary leads per serving.
    expect(perServing(read)).not.toBeNull();
    expect(describeRecipeNutrition(read)).toMatch(/^≈ \d+ cal, \d+g protein per serving$/);
  });

  it('seeds both gaps the recipe nutrition sheet offers to fill', () => {
    // The sheet's two remedies are only reachable from a line in the right
    // state, so a seed with neither reads as a sheet that lists problems and
    // does nothing about them. One of each, on real seeded recipes.
    const { items, itemProducts } = useGroceryStore.getState();
    const recipes = useRecipeStore.getState().recipes;
    const byName = (name: string) => recipes.find(r => r.name === name)!;

    // A catalog row with no figures at all: the "find this food / type in a
    // label" pair. Rolled oats is bought often enough to survive clearList.
    const oats = recipeNutritionLines(byName('Overnight oats'), items, itemProducts)
      .find(l => l.name.toLowerCase().includes('oats'))!;
    expect(oats.state).toBe('noPanel');
    expect(oats.item).not.toBeNull();

    // Figures with no portion table, against a line written in tablespoons:
    // the "weigh it" row, and the offer has to survive its own probe. Roast
    // potatoes' own oil line moved to "neutral oil, such as avocado oil" for
    // the "such as" clause example (see addIngredientsFromText there), so the
    // plain olive-oil line this case needs now lives on the salad instead.
    const oil = recipeNutritionLines(byName('Simple green salad'), items, itemProducts)
      .find(l => l.name.toLowerCase().includes('olive oil'))!;
    expect(oil.state).toBe('unmeasured');
    expect(weighableLine(oil.quantity, oil.prep, oil.nutrition!, oil.item!.name))
      .toEqual({ label: 'tbsp', amount: 3, text: '3 tbsp' });
  });

  it('seeds a gap neither remedy on the recipe page can close', () => {
    // A third shape of "unmeasured": figures on file, but the recipe line
    // never named an amount at all ("Bread", for serving) rather than one
    // `weighableLine` could resolve with a single weighing. Neither of
    // RecipeNutritionSheet's two remedies applies, which is exactly the gap
    // FoodLogEntrySheet's "Anything else?" section exists to ask about
    // instead, at log time rather than once on the recipe. Without a line in
    // this state, that section reads as dead code no seeded recipe ever
    // reaches.
    const { items, itemProducts } = useGroceryStore.getState();
    const soup = useRecipeStore.getState().recipes.find(r => r.name === 'Weeknight vegetable soup')!;
    // Optional lines included, as the food log's own read of a dish is (an
    // amount typed there is what picks one).
    const bread = recipeNutritionLines(soup, items, itemProducts, undefined, { withOptional: true }).find(l => l.name.toLowerCase() === 'bread')!;
    expect(bread.state).toBe('unmeasured');
    expect(bread.quantity).toBe('');
    expect(weighableLine(bread.quantity, bread.prep, bread.nutrition!, bread.item!.name)).toBeNull();
  });

  it('seeds recipe lines that get a weight beside their cups and spoons', () => {
    // The recipe page puts "≈14 g" under a "1 tbsp" line whenever the food's
    // own portion table can say so (lineWeight.ts). Without a seeded line in
    // that state the caption never appears in the demo.
    const { items, itemProducts } = useGroceryStore.getState();
    const byKey = new Map(items.map(i => [i.nameKey, i]));
    const productsById = new Map(itemProducts.map(p => [p.id, p]));
    const weighed = useRecipeStore.getState().recipes.flatMap(r => r.ingredients.map(ing => ({
      recipe: r.name,
      name: ing.name,
      quantity: ing.quantity,
      weight: lineWeightText(ing.quantity, ing.prep, panelForLine(ing.nameKey, byKey, productsById), 'metric'),
    }))).filter(l => l.weight !== null);
    expect(weighed).toContainEqual(
      { recipe: 'Mashed potatoes', name: 'butter', quantity: '4 tbsp', weight: '≈57 g' },
    );
  });

  it('seeds a self-weighed portion beside a stated one, marked custom', () => {
    // Without a `custom` row in the seed, a portion someone weighed
    // themselves and a portion the source stated read identically — the
    // field FoodPortion.custom exists for has nothing showing it. Potatoes
    // carries one of each: FDC's own diced cup, and a medium-potato weight
    // nobody but the seed's imagined user ever measured.
    const potatoes = useGroceryStore.getState().items.find(i => i.nameKey === 'potatoes')!;
    expect(potatoes.nutrition!.portions).toEqual([
      { amount: 1, label: 'cup, diced', grams: 150 },
      { amount: 1, label: 'medium potato', grams: 173, custom: true },
    ]);
  });

  it('seeds a food with a saved weight of one piece', () => {
    const lemons = useGroceryStore.getState().items.find(i => i.name === 'Lemons')!;
    expect(lemons.nutrition!.portions).toEqual([{ amount: 1, label: 'piece', grams: 58, custom: true }]);
  });

  it('seeds a raw panel with a cooked ratio, so a cooked weight can be logged against it', () => {
    // Without one in the seed, the raw/cooked unit is a feature nothing shows.
    const rice = useGroceryStore.getState().items.find(i => i.nameKey === 'rice')!;
    expect(rice.nutrition!.cooking).toEqual({ panelState: 'raw', cookedPerRaw: 2.8 });
    const logged = scalePanelToAmount(rice.nutrition!, '280 g cooked', null);
    expect(logged?.grams).toBe(100);
    expect(logged?.nutrition.amounts.calorieKcal).toBe(365);
  });

  it('seeds rows that have something to say once a trip starts at Trader Joe\'s', () => {
    const { items, itemShops, shops, itemSubs, itemProducts } = useGroceryStore.getState();

    // No trip is started by entering demo mode, so the markers are read
    // against the shop a trip would be at.
    expect(useGroceryStore.getState().activeShop()).toBeNull();
    const trip = shops.find(s => s.name === "Trader Joe's");
    expect(trip).toBeDefined();

    const markers = items
      .filter(i => i.onList)
      .map(i => tripMarkerFor(i, itemShops, shops, trip!, itemSubs, items, itemProducts))
      .filter((m): m is NonNullable<typeof m> => !!m);

    // The three kinds this seed can honestly produce: the store's own negative
    // claim, an item on record at exactly one other store, and a store the user
    // has said hasn't got their product. Without a row carrying one, the whole
    // feature is a banner and nothing else.
    expect(markers.some(m => m.kind === 'unavailable')).toBe(true);
    expect(markers.some(m => m.kind === 'only')).toBe(true);
    expect(markers.some(m => m.kind === 'withoutProduct')).toBe(true);
    // ...and that one carries the next box worth reaching for, which is the
    // whole reason the seed gives cottage cheese a second product. Without it
    // the caption is a refusal with no way forward, and the feature reads as
    // one the app doesn't have.
    expect(markers.some(m => m.kind === 'withoutProduct' && m.alternativeProduct)).toBe(true);
    // ...and most of the list still says nothing, which is the point.
    expect(markers.length).toBeLessThan(items.filter(i => i.onList).length);
  });

  // Rebuilt on the way out for the same reason as the merge above: the swap at
  // the end is a real write to the grocery list the rest of the block reads.
  describe('the shelf substitute, and swapping to it', () => {
    afterEach(freshDemo);

    it('seeds a shelf substitute on the unavailable row, tappable to swap (#1567)', () => {
      const { items, itemShops, shops, itemSubs } = useGroceryStore.getState();
      const trip = shops.find(s => s.name === "Trader Joe's")!;

      const tortillas = items.find(i => i.name === 'Tortillas')!;
      const cornTortillas = items.find(i => i.nameKey === 'corn tortillas')!;
      expect(cornTortillas).toBeTruthy();

      const marker = tripMarkerFor(tortillas, itemShops, shops, trip, itemSubs, items)!;
      expect(marker.kind).toBe('unavailable');
      expect(marker.substitute?.id).toBe(cornTortillas.id);
      expect(describeTripMarker(marker)).toBe('Not here, try Corn tortillas');

      // Tapping the caption is a real swap: the substitute lands on the list
      // carrying Tortillas off it.
      useGroceryStore.getState().swapForSubstitute(tortillas.id, cornTortillas.id);
      const after = useGroceryStore.getState().items;
      expect(after.find(i => i.id === tortillas.id)?.onList).toBe(false);
      expect(after.find(i => i.id === cornTortillas.id)?.onList).toBe(true);
    });
  });

  it('seeds a recipe of every meal type, with the composed ones composed', () => {
    const { recipes } = useRecipeStore.getState();

    // The box groups by meal type, so a missing type reads as a missing section.
    RECIPE_MEAL_TYPES.forEach(type => {
      expect(recipes.some(r => r.mealType === type)).toBe(true);
    });

    // One recipe used inside two others — the whole point of a reference.
    const componentCounts = new Map<string, number>();
    recipes.forEach(r =>
      r.components.forEach(c => componentCounts.set(c.recipeId, (componentCounts.get(c.recipeId) ?? 0) + 1))
    );
    expect(Math.max(0, ...componentCounts.values())).toBeGreaterThan(1);

    // Either/or at both levels, and never as one line reading "a or b".
    expect(recipes.some(r => r.components.filter(c => c.choiceGroup).length >= 2)).toBe(true);
    expect(recipes.some(r => r.ingredients.filter(i => i.choiceGroup).length >= 2)).toBe(true);
    expect(recipes.every(r => r.ingredients.every(i => !/\bor\b/.test(i.name)))).toBe(true);

    // A row two recipes want shows each recipe's own amount.
    const scallions = useGroceryStore.getState().itemByNameKey('scallion');
    expect(scallions?.recipeSources?.map(r => r.title)).toEqual(['Weeknight chicken stir-fry', 'Weeknight vegetable soup']);

    // A choice group crossing the two lists: the stir-fry's own rice line and
    // its Steamed rice component share one label, and the ingredient — not
    // the component — is what an unresolved read still buys by default.
    const stirFry = recipes.find(r => r.name === 'Weeknight chicken stir-fry')!;
    const riceIngredient = stirFry.ingredients.find(i => i.choiceGroup === 'Rice');
    expect(riceIngredient).toBeTruthy();
    expect(stirFry.components.some(c => c.choiceGroup === 'Rice')).toBe(true);
    expect(activeIngredients(stirFry).some(i => i.id === riceIngredient!.id)).toBe(true);
    expect(activeComponents(stirFry).some(c => c.choiceGroup === 'Rice')).toBe(false);

    // A step tied to one side of the Chile either/or: cook mode drops it under
    // the default serrano pick and reads it once the jalapeno is chosen.
    const jalapeno = stirFry.ingredients.find(i => i.name === 'jalapeno')!;
    const conditional = stirFry.steps.find(st => st.onlyWhen?.includes(jalapeno.id));
    expect(conditional).toBeTruthy();
    const withoutPick = cookSteps(stirFry, recipeMap(recipes)).map(st => st.id);
    const withJalapeno = cookSteps(stirFry, recipeMap(recipes), { chosen: [jalapeno.id] }).map(st => st.id);
    expect(withoutPick).not.toContain(conditional!.id);
    expect(withJalapeno).toContain(conditional!.id);

    // The ingredient-line detail the parser splits out, and the editor's labels.
    // The sectioned recipe carries a method too: cook mode's ingredient panel
    // heads its lines by section, and a recipe with no steps and no notes has
    // no cook mode to show that in.
    const sectioned = recipes.filter(r => r.ingredients.some(i => i.section));
    expect(sectioned.length).toBeGreaterThan(0);
    expect(sectioned.some(r => r.steps.length > 0 || r.notes)).toBe(true);
    expect(recipes.some(r => r.ingredients.some(i => i.prep))).toBe(true);
    expect(recipes.some(r => r.ingredients.some(i => i.purpose))).toBe(true);
    // A heading declared ahead of anything filed under it — see Recipe.emptySections.
    expect(recipes.some(r => r.emptySections.length > 0)).toBe(true);
  });

  it('seeds a written method, and one left in notes for cook mode to fall back to', () => {
    const { recipes } = useRecipeStore.getState();
    const byId = recipeMap(recipes);

    // Structured steps (Recipe.steps), including on the recipe that's mid-cook,
    // so cook mode opens there with a step timer waiting.
    expect(recipes.some(r => r.steps.length > 1)).toBe(true);

    // A recipe whose method is still a notes blob, which is what cook mode's
    // fallback reads — and it's a composed one, so the same cook also shows a
    // component's own steps attributed to it.
    const fromNotes = recipes.find(r => r.steps.length === 0 && stepsFromNotes(r.notes).length > 1);
    expect(fromNotes).toBeDefined();
    const method = cookSteps(fromNotes!, byId);
    expect(method.some(s => s.fromNotes && s.whole)).toBe(true);
    expect(method.some(s => !s.fromNotes && !s.whole)).toBe(true);

    // A method grouped into "For the sauce"/"For the tofu"-style headings
    // (RecipeStep.section) — the carrot cake carries this on the same two
    // headings its ingredient list already uses, so cook mode opens each
    // heading where the matching steps start.
    const sectioned = recipes.find(r => r.steps.some(s => s.section));
    expect(sectioned).toBeDefined();
    const sectionedMethod = cookSteps(sectioned!, byId);
    expect(sectionedMethod.filter(s => s.section).length).toBeGreaterThan(1);
  });

  it('seeds a method whose steps carry their own amounts and a swap', () => {
    // The inline annotation (stepIngredients.ts) is derived rather than stored,
    // so it only shows where a seeded method happens to name a seeded line —
    // which is exactly how it reads as a feature the app doesn't have if the
    // seed's prose drifts away from its ingredient lists.
    const { items, itemSubs } = useGroceryStore.getState();
    const swaps = standingSwapMap(itemSubs, items);
    const { recipes } = useRecipeStore.getState();
    const recipesById = recipeMap(recipes);

    const read = (recipe: Recipe) => annotateSteps(
      recipe.steps.map(s => ({ id: s.id, text: s.text, recipeId: recipe.id })),
      stepIngredientLines(
        flattenRecipeIngredients(recipe, recipesById, undefined, swaps),
        1,
        'asWritten',
      ),
    );
    const notes = (recipe: Recipe) => [...read(recipe).values()]
      .flat()
      .flatMap(seg => (seg.kind === 'ingredient' ? [seg.note] : []));

    // The substitution half: this recipe's milk line reads as oat milk, and its
    // first step names milk.
    expect(notes(recipes.find(r => r.name === 'Overnight oats')!))
      .toContain('oat milk instead, 1 cup');

    // The amount half, on the one recipe holding "brown sugar" and "sugar" as
    // separate lines: the whisking step's "brown sugar" takes the longest match,
    // and the frosting step's plain "sugar" goes to the line actually called
    // that rather than to the alias the brown sugar line also offers.
    const cake = notes(recipes.find(r => r.name.startsWith('Carrot cake'))!);
    expect(cake).toContain('200 g');
    expect(cake).toContain('400 g');
    expect(cake).toContain('250 g');

    // The shorter name a method actually uses, and the amount it spends over
    // two steps: the line is "2 chicken breasts" and both steps say "chicken".
    const stirFry = notes(recipes.find(r => r.name.includes('stir-fry'))!);
    expect(stirFry.filter(note => note === '2 in total')).toHaveLength(2);

    // And the refusal, on the method that reads "salt the steak on both sides":
    // an ingredient name used as a verb never takes an amount.
    const steak = recipes.find(r => r.name === 'Seared steak')
      ?? recipes.find(r => r.notes.includes('salt the steak'))!;
    const steakSteps = cookSteps(steak, recipesById).filter(s => s.whole);
    const salted = annotateSteps(
      steakSteps.map(s => ({ id: s.id, text: s.text, recipeId: s.recipe.id })),
      stepIngredientLines(
        flattenRecipeIngredients(steak, recipesById, undefined, swaps),
        1,
        'asWritten',
      ),
    );
    expect([...salted.values()].flat().some(
      seg => seg.kind === 'ingredient' && seg.text.toLowerCase() === 'salt'
    )).toBe(false);
  });

  it('seeds recipe duration, cook history, attribution and a live timer', () => {
    const { recipes } = useRecipeStore.getState();

    expect(recipes.some(r => r.tags.length > 1)).toBe(true);
    // A real dietary tag, not just a cooking-style one — recipe tags cover
    // both kinds and the filter row should have a genuine example of each.
    expect(recipes.some(r => r.tags.includes('vegetarian'))).toBe(true);
    expect(recipes.some(r => r.estimatedMinutes && r.prepMinutes)).toBe(true);
    expect(recipes.some(r => r.servings && r.servingsMax)).toBe(true);
    expect(recipes.some(r => r.recipeYield)).toBe(true);
    // One dish that has been weighed, so logging a plate of it by weight is
    // something demo mode can actually show. See Recipe.cookedWeightG.
    expect(recipes.some(r => r.cookedWeightG !== null)).toBe(true);
    // Both ends of the leftovers dial — one dish that keeps longer than the
    // standard window and one that keeps less — plus the many that say nothing.
    expect(recipes.some(r => (r.leftoverKeepDays ?? 0) > LEFTOVER_KEEP_DAYS_DEFAULT)).toBe(true);
    expect(recipes.some(r => r.leftoverKeepDays !== null && r.leftoverKeepDays < LEFTOVER_KEEP_DAYS_DEFAULT)).toBe(true);
    expect(recipes.some(r => r.leftoverKeepDays === null)).toBe(true);
    // An oven temperature in each unit, for cook mode's Preheat oven line.
    expect(recipes.some(r => r.ovenTemp !== null && r.ovenTempUnit === 'F')).toBe(true);
    expect(recipes.some(r => r.ovenTemp !== null && r.ovenTempUnit === 'C')).toBe(true);
    expect(recipes.some(r => r.prepTasks.some(p => p.reminderOffsetMinutes !== null))).toBe(true);
    expect(recipes.some(r => r.cookCount > 1 && r.lastCookedAt)).toBe(true);
    // Two sides of the vote — a loved dish and a cooked-twice one decided
    // against — so the box's "Loved first" sort has something to show.
    expect(recipes.some(r => r.vote === 'loved')).toBe(true);
    expect(recipes.some(r => r.vote === 'never')).toBe(true);
    // The Up Next shelf: two recipes nobody's cooked or voted on yet, in a
    // hand-picked order rather than creation order.
    const upNext = useRecipeStore.getState().upNextRecipes();
    expect(upNext.map(r => r.name)).toEqual(['Weeknight vegetable soup', 'Brown sugar shortbread']);
    expect(upNext.every(r => r.cookCount === 0 && r.vote === null)).toBe(true);
    // All three attribution shapes — a URL, a byline, and a cookbook page.
    expect(recipes.some(r => r.sourceUrl)).toBe(true);
    expect(recipes.some(r => r.author && r.source)).toBe(true);
    expect(recipes.some(r => r.sourceType === 'cookbook' && r.sourcePage)).toBe(true);
    // A real book on the shelf, with two recipes out of it on different pages —
    // one linked recipe is indistinguishable from the free text it replaced, so
    // the shared row is the part worth seeding.
    const cookbooks = useRecipeStore.getState().cookbooks;
    expect(cookbooks.length).toBeGreaterThan(0);
    const shared = cookbooks.find(c => recipes.filter(r => r.cookbookId === c.id).length > 1);
    expect(shared).toBeTruthy();
    const fromBook = recipes.filter(r => r.cookbookId === shared!.id);
    // Mirrored down onto every recipe, which is what keeps describeAttribution
    // and the search tier reading plain strings.
    expect(fromBook.every(r => r.source === shared!.title && r.author === shared!.author)).toBe(true);
    expect(new Set(fromBook.map(r => r.sourcePage)).size).toBe(fromBook.length);
    // Two books can each hold a recipe of the same name.
    const shortbreads = recipes.filter(r => r.nameKey === 'brown sugar shortbread');
    expect(shortbreads).toHaveLength(2);
    expect(new Set(shortbreads.map(r => r.cookbookId)).size).toBe(2);
    // What a link import leaves behind, all on one recipe: the address, the
    // site, the byline, and the method read off the page's own markup.
    expect(recipes.some(r =>
      r.sourceType === 'website' && r.sourceUrl && r.source && r.author && r.steps.length > 0,
    )).toBe(true);
  });

  it('leaves the suggestion sheet a fridge to offer, minus the container the week already eats', () => {
    const { leftovers } = useLeftoverStore.getState();
    const { entries } = useMealPlanStore.getState();
    const plannedIds = entries.map(e => e.leftoverId).filter((id): id is string => !!id);

    expect(plannedIds.length).toBeGreaterThan(0);
    const offered = suggestableLeftovers(leftovers, plannedIds);
    // Containers to fill a night with, and the one already planned isn't
    // among them — both halves of the rule, on data the seed already had.
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.some(l => plannedIds.includes(l.id))).toBe(false);
  });

  it('seeds a plan with history, a scaled meal, a picked side and a doubled-up night', () => {
    const { entries } = useMealPlanStore.getState();

    expect(entries.length).toBeGreaterThan(10);
    expect(entries.some(e => e.cookedAt)).toBe(true);
    expect(entries.some(e => !e.cookedAt)).toBe(true);
    // Free text is a first-class answer, so is a recipe, so is a leftover.
    expect(entries.some(e => e.recipeId)).toBe(true);
    expect(entries.some(e => !e.recipeId && !e.leftoverId)).toBe(true);
    expect(entries.some(e => e.leftoverId)).toBe(true);
    expect(entries.some(e => e.recipeScale !== 1)).toBe(true);
    expect(entries.some(e => e.recipeChoices.length > 0)).toBe(true);
    // Every slot, and two things on one of them.
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(slot => {
      expect(entries.some(e => e.slot === slot)).toBe(true);
    });
    const perSlot = new Map<string, number>();
    entries.forEach(e => {
      const key = `${e.date}|${e.slot}`;
      perSlot.set(key, (perSlot.get(key) ?? 0) + 1);
    });
    expect(Math.max(...perSlot.values())).toBeGreaterThan(1);
    // "Added to list on X" on the week header.
    expect(Object.keys(useMealPlanStore.getState().addedToListAt).length).toBeGreaterThan(0);

    // The suggestion shelf has to have a night to land on, and the run
    // deliberately ends on one: a day still ahead, holding a meal, with its
    // dinner still open. A fortnight where every dinner is spoken for shows
    // that surface only in the one state it isn't for.
    const todayKey = dayKeyOf(new Date());
    const ahead = new Set(entries.filter(e => e.date > todayKey).map(e => e.date));
    const dinners = new Set(entries.filter(e => e.slot === 'dinner').map(e => e.date));
    expect([...ahead].some(date => !dinners.has(date))).toBe(true);
  });

  it('sets a household size that starts a newly planned recipe scaled, and moved nothing seeded (#2910)', () => {
    expect(useSettingsStore.getState().householdServings).toBe(4);
    // Set after the plan was seeded, so the one scaled night is still the
    // steak dinner someone scaled by hand.
    const { entries } = useMealPlanStore.getState();
    expect(entries.filter(e => e.recipeScale !== 1)).toHaveLength(1);

    const forTwo = useRecipeStore.getState().recipes.find(r => r.servings === 2 && r.servingsMax == null)!;
    // A month out, beyond the loaded fortnight, so no seeded night moves.
    const planned = useMealPlanStore.getState().planMeal({
      date: dayKeyOf(addDays(new Date(), 30)), slot: 'dinner', recipeId: forTwo.id, title: forTwo.name,
    })!;
    expect(planned.recipeScale).toBe(2);
    useMealPlanStore.getState().removeEntry(planned.id);
  });

  it('leaves two meals waiting in this week\'s pool, with no day or meal', () => {
    const pool = useMealPlanStore.getState().pool;
    expect(pool).toHaveLength(2);
    expect(new Set(pool.map(e => e.weekStart)).size).toBe(1);
    expect(pool.every(e => e.recipeId !== null)).toBe(true);
  });

  describe('taking a removed meal\'s shopping off the list', () => {
    afterEach(freshDemo);

    it('offers the stir-fry rows once tonight\'s stir-fry comes off the plan (#2912)', () => {
      // The seed shops the stir-fry through addFromPlan, so its rows carry the
      // recipe's credit, and tonight is the one night still wanting them.
      const store = useMealPlanStore.getState();
      const todayKey = dayKeyOf(getLogicalToday());
      const tonight = store.entries.find(e =>
        e.date === todayKey && e.slot === 'dinner' && e.recipeId && !e.cookedAt
        && useGroceryStore.getState().items.some(i => i.sourceRecipeId === e.recipeId))!;
      expect(tonight).toBeDefined();
      // Still planned, so nothing is offered.
      expect(store.listRowsLeftBy([tonight])).toEqual([]);

      store.removeEntry(tonight.id);
      const rows = useMealPlanStore.getState().listRowsLeftBy([tonight]);

      expect(rows.map(r => r.name)).toEqual(expect.arrayContaining(['Chicken breast', 'Soy sauce']));
    });
  });

  // And again: marking tonight cooked is a real write, and the rest of the
  // block reads the meal plan.
  describe('the recap tonight\'s dinner raises when it is cooked', () => {
    afterEach(freshDemo);

    it('leaves no post-cook recap standing, but sets tonight up to raise one', () => {
      // The recap is the app's answer to a tap you just made, so it can't be
      // seeded — the past nights the seed marks cooked would otherwise drop demo
      // mode straight into a sheet about a dinner eight days ago. What *can* be
      // checked is the claim the seed comment makes: that cooking tonight's
      // dinner raises one, which is the only honest way to see this in the demo.
      expect(useMealPlanStore.getState().cookRecap).toBeNull();

      const tonight = useMealPlanStore.getState().entries.find(
        e => e.title === 'Weeknight chicken stir-fry' && !e.cookedAt
      );
      expect(tonight).toBeDefined();

      useMealPlanStore.getState().setCooked(tonight!.id, true);

      // Worth showing because the stir-fry calls for rice and the seeded pantry
      // claims you have rice — the sheet's pantry section can only ever take away
      // a claim the app is already making, so that overlap is what makes it
      // demonstrable rather than an empty section.
      expect(useMealPlanStore.getState().cookRecap).toMatchObject({
        recipeName: 'Weeknight chicken stir-fry',
        canLogLeftovers: true,
      });

      // And the rating section has something to ask, which is the other half of
      // the sheet being demonstrable: the seed rates the salmon and deliberately
      // leaves tonight's dish unrated.
      const stirFry = useRecipeStore.getState().recipes.find(
        r => r.name === 'Weeknight chicken stir-fry'
      );
      expect(stirFry?.vote).toBeNull();
    });
  });

  it('seeds meal tasks as chains, and a meal that deliberately has none', () => {
    const { entries } = useMealPlanStore.getState();
    const { tasks } = useTaskStore.getState();
    const todayKey = dayKeyOf(getCurrentDayStart());

    const mealTasks = tasks.filter(t => t.generatedKind === 'mealSlot');
    expect(mealTasks.length).toBeGreaterThan(0);
    // Each is keyed by the day and the slot it asks about, not by a meal —
    // which is what lets one exist for a slot nobody has answered.
    mealTasks.forEach(task => {
      const source = parseMealSlotSource(task.generatedSourceId);
      expect(source).not.toBeNull();
      expect(source!.dayKey >= todayKey).toBe(true);
    });
    // A week's worth, not just today's: the days ahead are what show a planned
    // meal saying "Make X" before its day, and an unplanned one honestly saying
    // it hasn't been decided. Both states in one screen is the seed's job.
    const days = new Set(mealTasks.map(t => parseMealSlotSource(t.generatedSourceId)!.dayKey));
    expect(days.size).toBeGreaterThan(1);
    // No slot gates its task behind a time-of-day segment any more, so a
    // meal task is visible on Today at any time of day, dinner included.
    expect(mealTasks.every(t => t.timeSegments.length === 0)).toBe(true);

    // Today's answered slots step through cooking and then eating, so the chain
    // is visible in the seed rather than only on a day nobody has planned.
    const dinner = mealTasks.find(
      t => t.generatedSourceId === mealSlotSourceId(todayKey, 'dinner')
    )!;
    expect(dinner.chainEnabled).toBe(true);
    expect(dinner.chainItems.map(c => c.title))
      .toEqual(['Make Weeknight chicken stir-fry', 'Eat Weeknight chicken stir-fry']);
    // Make X's estimate is the recipe's own prep + cook time (stirFry: 15 + 20).
    expect(dinner.chainItems.map(c => c.estimatedMinutes)).toEqual([35, null]);
    // Answered with a recipe, so its link opens that rather than the day.
    const stirFry = useRecipeStore.getState().recipes.find(r => r.name === 'Weeknight chicken stir-fry')!;
    expect(dinner.linkUrl).toMatch(new RegExp('^dundundun://recipe\\?id=' + stirFry.id + '&entry='));

    // The per-meal opt-out is invisible unless something uses it — today's
    // lunch is the meal that says no, and so has no task and renders as a
    // context row instead.
    expect(entries.some(e => e.cookTask === false)).toBe(true);
    expect(entries.some(e => e.cookTask === null)).toBe(true);
    expect(mealTasks.some(t => t.generatedSourceId === mealSlotSourceId(todayKey, 'lunch')))
      .toBe(false);
  });

  it('seeds a quiet project and the review task the app writes about it', () => {
    const { tasks } = useTaskStore.getState();
    const { projects } = useProjectStore.getState();

    const garage = projects.find(p => p.title === 'Garage shelving');
    expect(garage).toBeDefined();
    // Opted in and past its cadence: the state the feature exists for, and the
    // one that is otherwise invisible everywhere, since an undated project
    // task appears in no list at all.
    expect(garage!.nudgeOptIn).toBe(true);
    expect(garage!.nudgeCadenceDays).toBeGreaterThan(0);

    const review = tasks.find(t => t.generatedKind === 'projectReview');
    expect(review).toBeDefined();
    expect(review!.title).toBe('Review Garage shelving');
    expect(review!.generatedSourceId).toBe(garage!.id);
    // Tapping it opens the pull sheet on this project alone.
    expect(review!.linkUrl).toBe(`dundundun://projects?pull=${garage!.id}`);
    // Filed, not loose — an uncategorized generated task renders above every
    // section, which is exactly where the banner this replaced used to sit.
    expect(review!.category).toBe('Projects');
    // And never inside the project it describes: that would be a dated member,
    // which is what makes a project *not* quiet (see projectReviewTasks.ts).
    expect(review!.projectId).toBeNull();
  });

  it('makes that project read as genuinely quiet, not quiet for zero days', () => {
    const { tasks } = useTaskStore.getState();
    const { projects } = useProjectStore.getState();
    const garage = projects.find(p => p.title === 'Garage shelving')!;

    const members = tasks.filter(t => t.projectId === garage.id);
    // Nothing live in it carries a date — one dated member and the project is
    // not quiet at all.
    expect(members.filter(t => !t.completed).every(t => t.dueDate === null && t.deferUntil === null)).toBe(true);
    // The chip reads off the last completion, so the demo needs one with some
    // age on it or the row says "Quiet 0 days" and demonstrates nothing.
    expect(projectQuietDays(garage, members)).toBeGreaterThan(14);

    // And the real rule agrees it's quiet — otherwise the seeded task would be
    // swept away by the first foreground as describing a project that isn't
    // stalled, and the demo would show the feature for exactly as long as
    // nobody backgrounded the app.
    const stalls = findProjectStalls(projects, tasks, 'nudge');
    expect(wantedProjectReviews(stalls).map(w => w.projectId)).toContain(garage.id);
  });

  it('seeds a pantry guess that has run out, and the check the app writes about it', () => {
    const { tasks } = useTaskStore.getState();
    const { items } = useGroceryStore.getState();
    const oats = items.find(i => i.name === 'Rolled oats')!;

    // The row has to be past the cadence gate, or the generator would rightly
    // refuse to ask about a window it made up.
    expect(oats.purchaseCount).toBeGreaterThanOrEqual(3);
    // And its guess has to have actually run out — an item still inside its
    // window is the state this feature has nothing to say about.
    expect(probablyHaveReason(oats, new Date(), [])).toBeNull();

    const check = tasks.find(t => t.generatedKind === 'pantryCheck');
    expect(check).toBeDefined();
    expect(check!.title).toBe('Check if you still have Rolled oats');
    expect(check!.generatedSourceId).toBe(oats.id);
    // Tapping it opens that item's own sheet, on the Pantry pills.
    expect(check!.linkUrl).toBe(`dundundun://kitchen?item=grocery-${oats.id}`);
    expect(check!.category).toBe('Groceries');

    // And the real rule agrees, so the first foreground sweep doesn't clear the
    // seeded row as describing an item that wants nothing.
    expect(wantedPantryChecks(items, tasks, new Date(), []).map(w => w.itemId)).toContain(oats.id);
  });

  it('seeds the bulk form of the same question, and a deck with something in it', () => {
    const { tasks } = useTaskStore.getState();
    const { items, itemProducts } = useGroceryStore.getState();

    const review = tasks.find(t => t.generatedKind === 'pantryReview');
    expect(review).toBeDefined();
    expect(review!.title).toBe("Review what’s in the pantry");
    // Tapping it lands on the Pantry screen with the deck already up.
    expect(review!.linkUrl).toBe('dundundun://kitchen?review=1');
    expect(review!.category).toBe('Groceries');

    // The row would be a promise the deck couldn't keep if the demo catalog had
    // nothing in doubt — and a deck under the threshold is one the generator
    // itself would never have offered.
    const deck = buildPantryReviewDeck(items, new Date(), itemProducts);
    expect(deck.cards.length).toBeGreaterThanOrEqual(MIN_PANTRY_REVIEW_CARDS);
    // Answering is what the deck is for, so at least one card has to be a row
    // whose answer would actually change something the app believes.
    expect(deck.cards.some(c => c.doubt !== 'asserted')).toBe(true);

    // And the stale pass agrees, so the first foreground sweep doesn't clear
    // the seeded row as describing a cupboard nobody needs to look at.
    expect(stalePantryReviewTasks(tasks, deck)).toEqual([]);
  });

  it('seeds the Backfill offer, over a task pool that has cards waiting', () => {
    const { tasks } = useTaskStore.getState();
    const row = tasks.find(t => t.generatedKind === 'backfill');
    expect(row).toBeDefined();
    expect(row!.title).toBe('Fill in missing task details');
    expect(row!.linkUrl).toBe('dundundun://backfill?area=task');
    expect(backfillAreaOf(row!)).toBe('task');
    // Not stale: the pool the row names has something to fill in, so the first
    // foreground sweep leaves it alone rather than reading it as ready.
    const counts = backfillFieldCounts(tasks, useCategoryStore.getState().categories);
    expect(Object.values(counts).reduce((n, c) => n + c, 0)).toBeGreaterThan(0);
  });

  it('seeds a meal the kitchen cannot make, and the task that says so', () => {
    const { tasks } = useTaskStore.getState();
    const { items, itemSubs } = useGroceryStore.getState();
    const recipes = useRecipeStore.getState().recipes;
    const recipesById = new Map(recipes.map(r => [r.id, r]));
    const entries = useMealPlanStore.getState().entries;
    const todayKey = dayKeyOf(new Date());

    const shop = tasks.find(t => t.generatedKind === 'mealShortfall');
    expect(shop).toBeDefined();
    expect(shop!.title).toContain('Lemon garlic salmon');
    expect(shop!.category).toBe('Meal Plan');

    // It speaks for a real night, and one that is genuinely short: the catalog
    // seeded above has no row at all for salmon fillets or asparagus, and
    // butter is explicitly marked out of.
    const night = entries.find(e => e.id === shop!.generatedSourceId);
    expect(night).toBeDefined();
    const missing = mealShortfallRows(
      night!, recipesById, items, itemSubs, standingSwapMap(itemSubs, items), new Date()
    );
    expect(missing!.map(r => r.name.toLowerCase())).toEqual(
      expect.arrayContaining(['salmon fillets', 'asparagus'])
    );

    // And the real rule agrees, so the first foreground sweep doesn't clear the
    // seeded row — the same standard the pantry check above is held to.
    //
    // Judged on the *stale* pass rather than on wantedMealShortfalls, which is
    // the distinction the cap makes: today's three meals are sooner and win the
    // three slots, and losing that contest is deliberately not a reason to
    // delete a row that already exists. Asserting the want would be asserting
    // the cap, which is not what keeps this row alive.
    expect(
      staleMealShortfallTasks(
        tasks, entries, recipesById, items, itemSubs, standingSwapMap(itemSubs, items),
        todayKey, new Date()
      )
    ).toEqual([]);
  });

  // #2926: tomorrow's lunch is the chili that's in the freezer.
  it('seeds a meal that needs something from the freezer, and the task that says so', () => {
    const { tasks } = useTaskStore.getState();
    const { items, itemSubs, itemProducts } = useGroceryStore.getState();
    const recipesById = new Map(useRecipeStore.getState().recipes.map(r => [r.id, r]));
    const entries = useMealPlanStore.getState().entries;
    const todayKey = dayKeyOf(getCurrentDayStart());

    const thaw = tasks.find(t => t.generatedKind === 'mealThaw');
    expect(thaw).toBeDefined();
    expect(thaw!.title).toMatch(/^Take Beef chili out of the freezer \(\w+ Lunch\)$/);
    expect(thaw!.category).toBe('Meal Plan');
    const lunch = entries.find(e => e.id === thaw!.generatedSourceId);
    expect(lunch!.date).toBe(dayKeyOf(addDays(getCurrentDayStart(), 1)));
    expect(useLeftoverStore.getState().leftovers.find(l => l.id === lunch!.leftoverId)!.frozenAt).toBeTruthy();

    // And the real rule agrees, so the first foreground sweep leaves it alone.
    expect(
      staleMealThawTasks(
        tasks, entries, recipesById, useLeftoverStore.getState().leftovers, items, itemSubs,
        standingSwapMap(itemSubs, items), todayKey, new Date(), itemProducts
      )
    ).toEqual([]);
  });

  it('seeds a planned meal with nothing logged, and the task that asks about it', () => {
    const { tasks } = useTaskStore.getState();
    const entries = useMealPlanStore.getState().entries;
    const todayKey = dayKeyOf(new Date());

    const nudge = tasks.find(t => t.generatedKind === 'mealLogNudge');
    expect(nudge).toBeDefined();
    expect(nudge!.title).toContain('Weeknight chicken stir-fry');
    expect(nudge!.category).toBe('Meal Plan');

    // It speaks for a real night that was actually cooked, one day back —
    // inside the lookback window — and genuinely has nothing logged against
    // it anywhere in the seed.
    const night = entries.find(e => e.id === nudge!.generatedSourceId);
    expect(night).toBeDefined();
    expect(night!.cookedAt).toBeTruthy();
    const yesterdayKey = dayKeyOf(subDays(getCurrentDayStart(), 1));
    expect(night!.date).toBe(yesterdayKey);
    useFoodLogStore.getState().loadRange(yesterdayKey, yesterdayKey);
    expect(
      useFoodLogStore.getState().entries.some(e => e.mealPlanEntryId === night!.id)
    ).toBe(false);

    // And the real rule agrees, so the first foreground sweep doesn't clear
    // the seeded row — the same standard the shortfall task above is held to.
    const dayEntries = useFoodLogStore.getState().entries;
    const logged = {
      entryIds: new Set(
        dayEntries.map(e => e.mealPlanEntryId).filter((id): id is string => id !== null)
      ),
      // The slot reading too, which is the one that decides this now — the
      // seeded night has to be a meal with *nothing* in its slot, not merely
      // one no food log row happens to name (see `mealLogCoverage.ts`).
      slotKeys: loggedMealSlotKeys(dayEntries),
    };
    expect(staleMealLogNudgeTasks(tasks, entries, logged, todayKey)).toEqual([]);
  });

  it('seeds a planned meal the food log can see was logged, and a day it can offer to log', () => {
    const entries = useMealPlanStore.getState().entries;
    const todayKey = dayKeyOf(getCurrentDayStart());

    // The meal plan's half of the join: a planned night whose slot has food in
    // it, so its row carries "Logged N cal" rather than looking untouched.
    // The link is the slot, not `mealPlanEntryId` — nothing in the seed logs
    // through a meal's own offer, which is exactly the gap this closes.
    const tacoNight = entries.find(e => e.title === 'Chicken tacos');
    expect(tacoNight).toBeDefined();
    useFoodLogStore.getState().loadRange(tacoNight!.date, tacoNight!.date);
    const tacoDay = useFoodLogStore.getState().entries;
    expect(tacoDay.some(e => e.mealPlanEntryId === tacoNight!.id)).toBe(false);
    const coverage = mealDayCoverage(entries, tacoDay, tacoNight!.date);
    expect(describeSlotLog(coverage.get(tacoNight!.slot))).toMatch(/^Logged/);

    // And the food log's half: today is planned and unlogged, so the day view
    // has meals to offer. Water is in the day and carries no slot, which is
    // the one row that must not count as a meal.
    useFoodLogStore.getState().loadRange(todayKey, todayKey);
    const today = useFoodLogStore.getState().entries;
    expect(today.some(e => e.slot === null)).toBe(true);
    const open = unloggedPlannedSlots(entries, today, todayKey);
    expect(open.length).toBeGreaterThan(0);
    expect(describePlannedSlot(open[0])).toContain(': ');
  });

  it('seeds the daily task to review tomorrow\'s calendar', () => {
    const { tasks } = useTaskStore.getState();

    const review = tasks.find(t => t.generatedKind === 'calendarReview');
    expect(review).toBeDefined();
    expect(review!.title).toBe('Review tomorrow’s calendar');
    // Filed under the day's own events category — this generator has no
    // category setting of its own (see GeneratedKindSpec.categorized).
    expect(review!.category).toBe('Calendar Events');
    expect(useSettingsStore.getState().calendarEventCategory).toBe('Calendar Events');
    expect(review!.generatedSourceId).toBe(dayKeyOf(addDays(getCurrentDayStart(), 1)));
  });

  it('seeds a trip template whose anchors are days away', () => {
    // Invisible until a template says so: without it the apply sheet asks for
    // a start and an end date, and a run's return date lands on the deadline.
    const tpl = useTemplateStore.getState().templates.find(t => t.name === 'Trip prep');
    expect(tpl).toBeDefined();
    expect(tpl!.anchorsAreAway).toBe(true);
    expect(tpl!.applyContainer).toBe('project');
  });

  it('seeds a template item that turns into a checklist of your medicines', () => {
    const tpl = useTemplateStore.getState().templates.find(t => t.name === 'Trip prep');
    expect(tpl!.items.some(i => i.medicationChecklist === true)).toBe(true);
  });

  it('seeds a trip carrying away dates', () => {
    // The span is invisible until a project has one: with no trip seeded, the
    // editor's two rows read as a feature the app doesn't have.
    const { projects } = useProjectStore.getState();
    const trip = projects.find(p => p.awayStart !== null);
    expect(trip).toBeDefined();
    expect(trip!.title).toBe('Lisbon, with Mia');

    const span = awaySpanOf(trip!)!;
    expect(span).not.toBeNull();
    expect(span.end).not.toBeNull();
    expect(awayNights(span)).toBe(7);

    // Ahead of today, so the card shows the countdown rather than the away
    // state, and so nextAwayProject has something live to find.
    expect(awayStatus(span, new Date())!.phase).toBe('before');
    // Nominated to drive vacation mode, and inert until the departure arrives:
    // a demo session must never open with half its tasks hidden.
    expect(trip!.awayPauses).toBe(true);
    // Somewhere to go, which is what makes the destination row visible. It is
    // never looked up: the switch is off by default and geocodePlace refuses
    // in demo mode regardless.
    expect(trip!.destination).toBe('Lisbon');
    expect(useSettingsStore.getState().destinationForecastEnabled).toBe(false);
    // Where it is, so sun-timed windows follow the trip on those days.
    expect([trip!.destinationLatitude, trip!.destinationLongitude]).toEqual([38.72, -9.14]);
    // And it buys from the away list, the other half of a nomination that is
    // invisible without one. Inert for awayPauses' reason: the trip is ahead,
    // so the demo opens on Groceries rather than on somebody else's trolley.
    const airbnb = useGroceryStore.getState().lists.find(l => l.name === 'Airbnb');
    expect(airbnb).toBeDefined();
    expect(trip!.awayListId).toBe(airbnb!.id);
    expect(useGroceryStore.getState().activeListId).toBeNull();
    expect(nextAwayProject(projects, new Date())!.project.id).toBe(trip!.id);
  });

  it('seeds the bare-weekend nudge and the project it quotes', () => {
    const { tasks } = useTaskStore.getState();
    const { projects } = useProjectStore.getState();

    // Both halves, since either alone reads as a different feature.
    // Project.weekendSource is invisible until something quotes it, which is
    // exactly the sort of capability the seed exists to make visible.
    const source = projects.find(p => p.weekendSource);
    expect(source).toBeDefined();
    expect(source!.title).toBe('Day trips');

    const nudge = tasks.find(t => t.generatedKind === 'weekendNudge');
    expect(nudge).toBeDefined();
    expect(nudge!.title).toBe('Make plans for the weekend');
    expect(nudge!.category).toBe('Personal');
    expect(useSettingsStore.getState().weekendNudgeTaskCategory).toBe('Personal');
    // It names the nominated project and links to the pull sheet scoped to it.
    expect(nudge!.notes).toContain('Day trips');
    expect(nudge!.linkUrl).toBe(`dundundun://projects?pull=${source!.id}`);
    // The source id is the weekend's Saturday, not the day it was raised on.
    expect(nudge!.generatedSourceId).toBe(upcomingWeekend(getCurrentDayStart()).saturdayKey);
  });

  it('seeds a project default task category and the task that picks it up', () => {
    const { tasks } = useTaskStore.getState();
    const { projects } = useProjectStore.getState();

    // Invisible the same way weekendSource is until something reads it — here,
    // the task added straight to the project below.
    const kitchenRemodel = projects.find(p => p.defaultTaskCategory === 'Home');
    expect(kitchenRemodel).toBeDefined();
    expect(kitchenRemodel!.title).toBe('Kitchen remodel');

    const quotes = tasks.find(t => t.title === 'Get quotes from contractors');
    expect(quotes).toBeDefined();
    expect(quotes!.projectId).toBe(kitchenRemodel!.id);
    expect(quotes!.category).toBe('Home');
  });

  it('seeds project task defaults and a task that starts with them', () => {
    const { tasks } = useTaskStore.getState();
    const gift = useProjectStore.getState().projects.find(p => p.title === 'Gift ideas');
    expect(gift?.taskDefaults).toEqual({ priority: 0, difficulty: 'easy', effort: 2, showStreak: null, vacationPause: null, excludeFromSuggestions: true });
    const dad = tasks.find(t => t.title === 'Something for Dad’s birthday');
    expect(dad).toBeDefined();
    expect(dad!.difficulty).toBe('easy');
    expect(dad!.estimatedMinutes).toBe(15);
    // "No priority" is an answer, so Backfill has nothing to ask about it.
    expect(dad!.priority).toBe(0);
    expect(dad!.backfillDismissedFields).toContain('priority');
    expect(dad!.excludeFromSuggestions).toBe(true);
    expect(useSettingsStore.getState().generatedTaskDefaults.birthdayGift).toEqual({ priority: 2, difficulty: null, effort: 3, showStreak: null, vacationPause: null, excludeFromSuggestions: null });
    expect(useSettingsStore.getState().generatedTaskExtras.birthday).toEqual({ tags: ['people'], timeSegments: [], deliverableKind: 'yesno', deliverableOptions: [], reminderTime: '09:00' });
  });

  it('seeds a weather task and the rules alongside it', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const rules = settings.weatherRules;
    expect(rules.length).toBe(3);
    const sunscreenRule = rules.find(r => r.condition === 'sunny');
    expect(sunscreenRule).toBeDefined();

    const weatherTask = tasks.find(t => t.generatedSourceId?.startsWith(dayKeyOf(getCurrentDayStart())) && t.generatedKind === 'weather');
    expect(weatherTask).toBeDefined();
    // The rule's own words lead, and the window the app worked out follows —
    // a seed showing the bare instruction would read as a feature that can't
    // say when the weather is.
    expect(weatherTask!.title).toBe(`${sunscreenRule!.title} (sun 11am to 5pm)`);
    expect(weatherTask!.category).toBe('Weather');
    expect(settings.weatherTaskCategory).toBe('Weather');
    expect(weatherTask!.generatedSourceId).toBe(`${dayKeyOf(getCurrentDayStart())}#${sunscreenRule!.id}`);
    // Only the rule that fired is marked considered for today — the other two
    // are still askable on whatever day their own condition shows up.
    const todayKey = dayKeyOf(getCurrentDayStart());
    expect(dbRuleMarkSpent('weather', sunscreenRule!.id, 'fired', todayKey)).toBe(true);
    rules.filter(r => r.id !== sunscreenRule!.id).forEach(r => {
      expect(dbRuleMarkSpent('weather', r.id, 'fired', todayKey)).toBe(false);
    });
  });

  // The day-ahead half is invisible until something uses it, so the seed shows
  // one: a row for tomorrow's weather, saying so, dated tomorrow.
  it('seeds tomorrow\'s weather task too', () => {
    const { tasks } = useTaskStore.getState();
    const rules = useSettingsStore.getState().weatherRules;
    const tomorrowKey = dayKeyOf(addDays(getCurrentDayStart(), 1));

    const rainRule = rules.find(r => r.condition === 'rainy');
    expect(rainRule).toBeDefined();
    expect(dbRuleMarkSpent('weather', rainRule!.id, 'ahead', tomorrowKey)).toBe(true);

    const ahead = tasks.find(t => t.generatedKind === 'weather' && t.generatedSourceId === `${tomorrowKey}#${rainRule!.id}`);
    expect(ahead).toBeDefined();
    expect(ahead!.title).toBe(`${rainRule!.title} (rain 8am to 12pm tomorrow)`);
    expect(dayKeyOf(new Date(ahead!.dueDate!))).toBe(tomorrowKey);
  });

  it('seeds an unaccepted block offer and its rule', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const [rule] = settings.blockOfferRules;
    expect(rule).toBeDefined();
    expect(dbRuleMarkSpent('blockOffer', rule.id, 'fired', dayKeyOf(getCurrentDayStart()))).toBe(true);
    expect(settings.blockOfferTaskCategory).toBe('Screen Time');

    const task = tasks.find(t => t.generatedKind === 'blockOffer');
    expect(task).toBeDefined();
    expect(task!.title).toBe(`${rule.title} (10 coins)`);
    expect(task!.generatedSourceId).toBe(`${dayKeyOf(getCurrentDayStart())}#${rule.id}`);
    expect(task!.generatedReadyAt).toBeFalsy();
  });

  it('seeds a screen time task and the rules alongside it', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const rules = settings.screenTimeRules;
    expect(rules.length).toBeGreaterThan(1);

    const task = tasks.find(t => t.generatedKind === 'screenTime');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Screen Time');
    expect(settings.screenTimeTaskCategory).toBe('Screen Time');

    const firedRule = rules.find(r => r.title === task!.title);
    expect(firedRule).toBeDefined();
    expect(task!.generatedSourceId).toBe(`${dayKeyOf(getCurrentDayStart())}#${firedRule!.id}`);
    // Only the rule that fired is spent for today — the others are still
    // askable if their own threshold is crossed later on.
    const todayKey = dayKeyOf(getCurrentDayStart());
    expect(dbRuleMarkSpent('screenTime', firedRule!.id, 'fired', todayKey)).toBe(true);
    rules.filter(r => r.id !== firedRule!.id).forEach(r => {
      expect(dbRuleMarkSpent('screenTime', r.id, 'fired', todayKey)).toBe(false);
    });
  });

  it('seeds a speed bump rule that repeats, a looser one for weekends and a break reminder', () => {
    const [rule, weekend, eyeRest, ...rest] = useSettingsStore.getState().speedBumpRules;
    expect(rest).toEqual([]);
    expect(eyeRest).toMatchObject({ title: 'Eye rest', thresholdMinutes: 20, repeatEveryMinutes: 20, maxTimes: 6, remindOnly: true, enabled: true });
    expect(rule).toMatchObject({ title: 'Wind down after Social', thresholdMinutes: 45, repeatEveryMinutes: 30, maxTimes: 3, blockMinutes: 15, days: [1, 2, 3, 4, 5], enabled: true });
    expect(weekend).toMatchObject({ title: 'Weekend wind down', thresholdMinutes: 90, days: [0, 6], enabled: true });
    expect(useSettingsStore.getState().speedBumpWarnMinutes).toBe(5);
    expect(useSettingsStore.getState().speedBumpResetHours).toBe(6);
  });

  it('seeds a health rule whose task logs a dose when completed', () => {
    const rule = useSettingsStore.getState().healthRules.find(r => r.medicationName);
    expect(rule).toMatchObject({ medicationName: 'Salt tablet', medicationAmount: 1, medicationUnit: 'tablet' });
  });

  it('seeds an event task and the rules alongside it', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const rules = settings.eventRules;
    expect(rules.length).toBeGreaterThan(0);

    const task = tasks.find(t => t.generatedKind === 'eventTask');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Calendar');
    expect(settings.eventTaskCategory).toBe('Calendar');

    // The row is one a rule wrote, so its title is the rule's and its source
    // id parses back to that rule — the shape checkEventTasks writes, reached
    // without touching EventKit.
    const firedRule = rules.find(r => r.title === task!.title);
    expect(firedRule).toBeDefined();
    expect(eventTaskRuleIdOf(task!)).toBe(firedRule!.id);

    // Nothing is marked handled: the demo never ran the sweep, and a seeded
    // mark would be a claim about an occurrence that does not exist.
    expect(settings.eventTaskHandled).toEqual({});

    // One rule fires after its event ends and stands down when another is booked.
    expect(rules.some(r => r.afterEvent === true && r.skipIfUpcoming === true)).toBe(true);
  });

  it('seeds a leave-by task with its reminder and an MTA note', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const task = tasks.find(t => t.generatedKind === 'travel');
    expect(task).toBeDefined();
    expect(task!.title).toBe('Leave for Dentist');
    expect(task!.category).toBe('Leave By');
    expect(settings.travelTaskCategory).toBe('Leave By');
    expect(settings.transitLines).toEqual(['L']);
    expect(settings.transitAlerts).toBe(true);
    expect(settings.transitHeadsUp).toBe(true);
    expect(settings.transitHeadsUpTime).toBe('21:00');

    // The row's note line is derived from a held snapshot, which exists only in
    // memory: it is seeded for the demo and cleared again on the way out.
    const note = travelDisruptionNote(
      task!, useTransitStore.getState().snapshot, settings.transitLines, Date.now(), Number.POSITIVE_INFINITY);
    expect(note).toBe('L running local');

    // A prep task tied to leaving, listed on the Leave row while it is open.
    const tiedRule = settings.eventRules.find(r => r.beforeLeaving === true);
    expect(tiedRule).toBeDefined();
    const open = openLeavePrep(task!, tasks, settings.eventRules);
    expect(open.map(t => t.title)).toEqual([tiedRule!.title]);

    // The reminder is the event's start less the default lead, and the row
    // expires at the start: the two fields the sweep writes, reached without
    // touching EventKit.
    expect(task!.reminderTime).not.toBeNull();
    expect(task!.windowEnd).toBe('15:00');
    const startMs = travelSourceStart(travelSourceOf(task!)!);
    expect(startMs).not.toBeNull();
    expect(Date.parse(task!.reminderTime!)).toBe(startMs! - TRAVEL_LEAD_MINUTES_DEFAULT * 60 * 1000);

    // Nothing is marked handled, for the event task's reason.
    expect(settings.travelTaskHandled).toEqual({});
  });

  it('seeds a wake-up task for an early event tomorrow, pointing at the alarms', () => {
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'wakeUp');
    expect(task).toBeDefined();
    expect(task!.title).toMatch(/^Wake up at /);
    expect(task!.alarmLink).toBe('next');
    expect(useSettingsStore.getState().wakeUpTaskCategory).toBe('Leave By');
    // Nothing is marked handled or applied, for the travel task's reason.
    expect(useSettingsStore.getState().wakeUpTaskHandled).toEqual({});
  });

  it('seeds a health task and the rules alongside it', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const rules = settings.healthRules;
    expect(rules.length).toBeGreaterThan(1);

    const task = tasks.find(t => t.generatedKind === 'health');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Health');
    expect(settings.healthTaskCategory).toBe('Health');

    const firedRule = rules.find(r => r.title === task!.title);
    expect(firedRule).toBeDefined();
    expect(task!.generatedSourceId).toBe(`${dayKeyOf(getCurrentDayStart())}#${firedRule!.id}`);
    const todayKey = dayKeyOf(getCurrentDayStart());
    expect(dbRuleMarkSpent('health', firedRule!.id, 'fired', todayKey)).toBe(true);
    rules.filter(r => r.id !== firedRule!.id).forEach(r => {
      expect(dbRuleMarkSpent('health', r.id, 'fired', todayKey)).toBe(false);
    });
  });

  it('seeds a WaniKani reviews task, with the switch left off so nothing reads', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const task = tasks.find(t => t.generatedKind === 'wanikani');
    expect(task).toBeDefined();
    expect(task!.title).toBe('WaniKani: 24 reviews');
    expect(task!.generatedSourceId).toBe(`reviews:${dayKeyOf(getCurrentDayStart())}T09`);
    expect(task!.linkUrl).toBe('https://www.wanikani.com/subjects/review');
    expect(task!.category).toBe('Study');
    expect(settings.wanikaniTaskCategory).toBe('Study');
    expect(settings.wanikaniTasks).toBe(false);
  });

  it('seeds a Franki Read & Listen task for each language, with the switch left off so nothing reads', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();
    const today = dayKeyOf(getCurrentDayStart());

    const franki = tasks.filter(t => t.generatedKind === 'franki' && t.generatedSourceId?.startsWith('read:'));
    expect(franki.map(t => t.title).sort()).toEqual(['Read in Polish', 'Read in Thai']);
    expect(franki.map(t => t.generatedSourceId).sort()).toEqual([`read:${today}:pl`, `read:${today}:th`]);
    for (const task of franki) {
      expect(task.linkUrl).toBe(`franki://read?language=${task.generatedSourceId?.split(':').pop()}`);
      expect(task.category).toBe('Study');
    }
    expect(settings.frankiTaskCategory).toBe('Study');
    expect(settings.frankiTasks).toBe(false);
  });

  it('seeds a Recordmendations listen task and a pick task, with the switch left off so nothing reads', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();
    const today = dayKeyOf(getCurrentDayStart());

    const rec = tasks.filter(t => t.generatedKind === 'recordmendations');
    expect(rec.map(t => t.title).sort()).toEqual(['Line up an album for Maya', 'Recordmendations: In Rainbows by Radiohead']);
    expect(rec.map(t => t.generatedSourceId).sort()).toEqual([`listen:${today}:demo-friends`, `pick:${today}:demo-us`]);
    for (const task of rec) {
      expect(task.category).toBe('Personal');
    }
    expect(rec.find(t => t.generatedSourceId?.startsWith('listen:'))!.linkUrl).toBe('https://open.spotify.com/search/Radiohead%20In%20Rainbows');
    expect(rec.find(t => t.generatedSourceId?.startsWith('pick:'))!.linkUrl).toBe('recordmendations://');
    expect(settings.recordmendationsTaskCategory).toBe('Personal');
    expect(settings.recordmendationsTasks).toBe(false);
  });

  it('seeds a Franki cram practice task, opening the cram', () => {
    const today = dayKeyOf(getCurrentDayStart());
    const cram = useTaskStore.getState().tasks.filter(t => t.generatedKind === 'franki' && t.generatedSourceId?.startsWith('cram:'));
    expect(cram.map(t => t.title)).toEqual(['Practice for Thai lesson (in 3 days)']);
    expect(cram[0].generatedSourceId).toMatch(new RegExp(`^cram:${today}:thai-lesson-`));
    expect(cram[0].linkUrl).toMatch(/^franki:\/\/cram\?id=thai-lesson-/);
  });

  it('seeds a Stay under limit, shown on Today, and a warning for it', () => {
    const settings = useSettingsStore.getState();
    expect(settings.nutritionLimits).toEqual(['satFatG']);
    expect(settings.nutritionTargets.satFatG).toBeGreaterThan(0);
    expect(settings.limitsTodayShown).toBe(true);
    expect(settings.goalsTodayShown).toBe(true);
    // Real step counts must not reach a demo: Health stays off in the seed.
    expect(settings.healthTodayShown).toBe(false);
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'limitWarning');
    expect(task?.category).toBe('Health');
    expect(task?.generatedSourceId).toBe('satFatG');
    expect(task?.polarity).toBe('negative');
  });

  it('seeds an Aim for task for a nutrient goal', () => {
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'goalTarget');
    expect(task?.category).toBe('Health');
    expect(task?.generatedSourceId).toBe(`proteinG|${dayKeyOf(getCurrentDayStart())}`);
    expect(useSettingsStore.getState().goalTargetTaskCategory).toBe('Health');
  });

  it('turns on the meal plan produce line', () => {
    expect(useSettingsStore.getState().mealProduceCheck).toBe(true);
  });

  it('seeds a snack suggestion under the Health category', () => {
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'snackNudge');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Health');
    expect(useSettingsStore.getState().snackNudgeTaskCategory).toBe('Health');
    expect(task!.generatedSourceId).toBe(dayKeyOf(getCurrentDayStart()));
  });

  it('seeds a produce suggestion under the Health category', () => {
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'produceNudge');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Health');
    expect(useSettingsStore.getState().produceNudgeTaskCategory).toBe('Health');
    expect(task!.generatedSourceId).toBe(dayKeyOf(getCurrentDayStart()));
  });

  it('seeds a produce restock task under the Groceries category', () => {
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'produceFloor');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Groceries');
    expect(useSettingsStore.getState().produceFloorTaskCategory).toBe('Groceries');
  });

  it('seeds a weigh-in request, and no weight behind it', () => {
    const { tasks } = useTaskStore.getState();
    const settings = useSettingsStore.getState();

    const task = tasks.find(t => t.generatedKind === 'weighIn');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Health');
    expect(settings.weighInTaskCategory).toBe('Health');
    expect(task!.generatedSourceId).toBe(dayKeyOf(getCurrentDayStart()));
    // The link is the point of the row: ticking a request off records nothing,
    // and unlike a mood entry the number cannot be reconstructed later.
    expect(task!.linkUrl).toBe('dundundun://weight?log=1');
    // Health is the record and this app stores no weights, so there is nothing
    // a seed could put behind this row. Its notes must therefore never claim a
    // reading — inventing one would be a number about a body inside a fiction.
    expect(task!.notes).not.toMatch(/\d+(\.\d+)?\s*(kg|lb)/i);
  });

  it('seeds a blood pressure request, and no reading behind it', () => {
    const task = useTaskStore.getState().tasks.find(t => t.generatedKind === 'bloodPressureLog');
    expect(task).toBeDefined();
    expect(task!.category).toBe('Health');
    expect(useSettingsStore.getState().bloodPressureTaskCategory).toBe('Health');
    expect(task!.generatedSourceId).toBe(dayKeyOf(getCurrentDayStart()));
    expect(task!.linkUrl).toBe('dundundun://bloodpressure?log=1');
    // Health is the record, so the notes must never claim a reading.
    expect(task!.notes).not.toMatch(/\d+\s*\/\s*\d+/);
  });

  it('seeds a weight goal and a sleep goal, and no reading behind either', () => {
    // Both typed in and kept in settings, which is what lets a demo carry them:
    // Health is the record for readings and the demo has none, so each goal is
    // drawn with nothing against it.
    const settings = useSettingsStore.getState();
    const goal = settings.weightGoal;
    expect(goal).not.toBeNull();
    expect(goalDirection(goal!)).toBe('lose');
    expect(goal!.rateKgPerWeek).toBeGreaterThan(0);
    expect(goal!.startDayKey < dayKeyOf(getCurrentDayStart())).toBe(true);
    expect(settings.sleepGoalMinutes).toBe(450);
  });

  it('seeds a journal word goal that some of the seeded days reach', () => {
    const goal = useSettingsStore.getState().journalWordGoal;
    expect(goal).toBe(25);
    const entries = useJournalStore.getState().entries.filter(e => e.kind === 'journal' && !e.openOn);
    const reached = daysReachingWordGoal(entries, goal!);
    expect(reached).toBeGreaterThan(0);
    expect(reached).toBeLessThan(new Set(entries.map(e => e.dayKey)).size);
  });

  it('seeds a health-target task, the fifth kind', () => {
    const task = useTaskStore.getState().tasks.find(t => t.healthMetric === 'steps');
    expect(task).toBeDefined();
    expect(task!.healthTarget).toBe(8000);
    // The kind is derived, never stored, so this is also the assertion that the
    // pair reads back as the shape it is meant to be.
    expect(taskKindOf(task!)).toBe('health');
  });

  it('seeds a health-target task that reads one of the Activity rings', () => {
    const task = useTaskStore.getState().tasks.find(t => t.healthMetric === 'standHours');
    expect(task).toBeDefined();
    expect(task!.healthTarget).toBe(12);
    // Follows the ring's own goal, so the demo shows the option exists.
    expect(task!.healthFollowGoal).toBe(true);
    expect(taskKindOf(task!)).toBe('health');
  });

  it('seeds no health reading, because a demo may never show one', () => {
    // The seed can show the *shape* of the feature — a task somebody's rule
    // wrote — but not a reading, which would be a real person's numbers in
    // front of a fiction. healthReadEnabled stays off in the demo database, so
    // the Today row and the Mood card have nothing to draw.
    expect(useSettingsStore.getState().healthReadEnabled).toBe(false);
  });

  it('leaves that item free of a use-by date, so it carries one task and not two', () => {
    const { items } = useGroceryStore.getState();
    const oats = items.find(i => i.name === 'Rolled oats')!;

    // The shelf-life lexicon deliberately doesn't know rolled oats. If it did,
    // the back-dated trips would have stamped a use-by date three weeks past,
    // and the demo would open with a "Use up" task arguing with the check.
    expect(oats.expiresAt).toBeNull();
  });

  it('seeds a supply that is running low, and the order the app wrote about it', () => {
    const { tasks } = useTaskStore.getState();

    const filter = tasks.find(t => t.title === 'Change the water filter')!;
    expect(filter).toBeDefined();
    // A supply only counts down by riding onto a successor, so it has to be on
    // a repeating task or it would sit at its starting number for ever.
    expect(canHoldSupply(filter)).toBe(true);
    expect(filter.supplyCount).toBe(2);
    expect(filter.supplyUnit).toBe('filters');
    expect(filter.supplyRefillCount).toBe(6);

    // And the real rule agrees it wants ordering, so the first foreground
    // sweep doesn't clear the seeded row as describing a supply that's fine.
    expect(supplyReorderReason(filter)).not.toBeNull();

    const order = tasks.find(t => t.generatedKind === 'supplyReorder')!;
    expect(order).toBeDefined();
    expect(order.title).toBe('Order more filters');
    expect(order.generatedSourceId).toBe(filter.id);
    // Filed under the generator's own "File them under" category — see
    // GeneratedKindSpec.categorized.
    expect(order.category).toBe('Supplies');
    // Completing it asks how many arrived — the answer is what puts the count
    // back up, so without the question the supply could only ever fall.
    expect(order.deliverableKind).toBe('number');
    // And it carries the day the last filter runs out, plus the link to buy
    // one, both inherited from the task it speaks for.
    expect(order.deadline).not.toBeNull();
    expect(order.linkUrl).toBe(filter.linkUrl);
  });

  it('seeds the linked half of the bridge, which writes no task at all', () => {
    const { tasks } = useTaskStore.getState();
    const { items } = useGroceryStore.getState();

    const tablets = items.find(i => i.name === 'Dishwasher pods')!;
    const dishwasher = tasks.find(t => t.title === 'Run the dishwasher')!;
    expect(dishwasher.supplyGroceryItemId).toBe(tablets.id);

    // Low enough to be asking, and the answer is the shopping list rather than
    // a row on Today — a task saying "buy X" beside a list line saying "buy X"
    // is one errand and two nags.
    expect(supplyReorderReason(dishwasher)).not.toBeNull();
    expect(tablets.runningLowAt).not.toBeNull();
    expect(tablets.onList).toBe(true);
    expect(wantedSupplyReorders(tasks).map(w => w.taskId)).not.toContain(dishwasher.id);

    // And the grocery side can say why that row is there.
    expect(describeSupplyStock(suppliesStockedFrom(tablets.id, tasks)))
      .toBe('Stocked for “Run the dishwasher”');
  });

  it('seeds a healthy supply too, so the chip is not only ever a warning', () => {
    const { tasks } = useTaskStore.getState();
    const lenses = tasks.find(t => t.title === 'Swap contact lenses')!;
    expect(lenses.supplyCount).toBe(9);
    expect(describeSupply(lenses)).toBe('9 pairs left');
    // Nowhere near asking for anything — this row is the at-rest state.
    expect(supplyReorderReason(lenses)).toBeNull();
  });

  it('seeds a supply with an order on its way, which asks for nothing more', () => {
    const { tasks } = useTaskStore.getState();
    const pills = tasks.find(t => t.title === 'Take allergy pill')!;
    expect(describeSupply(pills)).toBe('3 pills left');
    expect(describeSupplyOnOrder(pills)).toBe('30 pills on order');
    expect(supplyReorderReason(pills)).toBeNull();
  });

  it('seeds the weekly meal-plan nudge as a stack of seven day tasks', () => {
    const { tasks } = useTaskStore.getState();
    const { groups } = useTaskGroupStore.getState();

    const nudgeTasks = tasks.filter(t => t.generatedKind === 'mealPlanNudge');
    expect(nudgeTasks).toHaveLength(7);

    // All in one stack, ordered down the week.
    const groupIds = new Set(nudgeTasks.map(t => t.groupId));
    expect(groupIds.size).toBe(1);
    const group = groups.find(g => g.id === nudgeTasks[0].groupId);
    expect(group).toBeDefined();
    expect(group!.title).toBe("Plan this week’s meals");
    // A stack that arrives unattended opens itself; nothing else would show
    // the seven rows this feature is.
    expect(group!.collapsed).toBe(false);

    // Seven consecutive days, each carrying its own day key and a link that
    // opens the meal plan on it.
    const dayKeys = nudgeTasks
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(t => t.generatedSourceId!);
    expect(new Set(dayKeys).size).toBe(7);
    dayKeys.forEach((key, i) => {
      expect(key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (i > 0) {
        expect(differenceInCalendarDays(dayKeyToDate(key), dayKeyToDate(dayKeys[i - 1]))).toBe(1);
      }
    });
    nudgeTasks.forEach(t => {
      expect(t.linkUrl).toBe(`dundundun://mealplan?date=${t.generatedSourceId}`);
    });
  });

  it('seeds one nudge day already planned end to end, so the ready state shows', () => {
    // The counter and its full state are invisible until a day has all three
    // meals on it — today's own row, planned end to end by the seed above.
    // The nudge's target week is this week (#1730), the same one that seed
    // already fleshes out, so nothing extra is planted here for it.
    const { entries } = useMealPlanStore.getState();
    const { tasks } = useTaskStore.getState();

    const counts = tasks
      .filter(t => t.generatedKind === 'mealPlanNudge')
      .map(t => countPlannedSlots(entries, t.generatedSourceId!));

    expect(counts.filter(c => c === MEAL_PLAN_NUDGE_SLOT_COUNT)).toHaveLength(1);
    // ...and a spread either side of it, so the counter reads as a range
    // rather than as an on/off badge.
    expect(counts.some(c => c > 0 && c < MEAL_PLAN_NUDGE_SLOT_COUNT)).toBe(true);
  });

  it('seeds today with meals on both sides of the fold', () => {
    const { entries } = useMealPlanStore.getState();
    const { tasks } = useTaskStore.getState();
    const todayKey = dayKeyOf(getCurrentDayStart());
    const todayEntries = entries.filter(e => e.date === todayKey && !e.cookedAt);

    // Half of today's meals are a task in the list; the other half have no
    // task and are the ones that render as context rows (see dayContextRows).
    // A seed where every meal had a cook task would show only one of the two.
    const hasMealTask = (e: { date: string; slot: MealSlot }) =>
      tasks.some(t =>
        t.generatedKind === 'mealSlot'
        && t.generatedSourceId === mealSlotSourceId(e.date, e.slot)
        && !t.completed);
    expect(todayEntries.some(hasMealTask)).toBe(true);
    expect(todayEntries.some(e => !hasMealTask(e))).toBe(true);

    // And they land in a category rather than loose above every section —
    // which is the arrangement the fold is worth having. The names are the
    // ones a fresh install gets (see GeneratedKindSpec.defaultCategory).
    expect(useSettingsStore.getState().mealCookTaskCategory).toBe('Meal Plan');
    expect(useSettingsStore.getState().leftoverUseUpTaskCategory).toBe('Leftovers');
    expect(useCategoryStore.getState().categories.map(c => c.name))
      .toEqual(expect.arrayContaining(['Meal Plan', 'Leftovers']));
  });

  it('seeds use-by dates, and one item opted in to a use-up task', () => {
    const { items } = useGroceryStore.getState();
    const { tasks } = useTaskStore.getState();

    // The finished trips date whatever the shelf-life lexicon recognises, and
    // leave the store-cupboard rows alone.
    expect(items.filter(i => i.expiresAt).length).toBeGreaterThan(1);
    expect(items.find(i => i.nameKey === 'rice')!.expiresAt).toBeNull();

    // The per-item opt-in, which is the only thing that can produce a task
    // while the setting is off — as it is by default, demo included.
    const optedIn = items.find(i => i.useUpTask === true)!;
    expect(optedIn).toBeDefined();
    expect(optedIn.expiresAt).not.toBeNull();

    const useUpTasks = tasks.filter(t => t.generatedKind === 'groceryUseUp');
    expect(useUpTasks).toHaveLength(1);
    expect(useUpTasks[0].generatedSourceId).toBe(optedIn.id);
    expect(useUpTasks[0].title).toBe(`Use up ${optedIn.name}`);
    // Dated off the use-by day rather than off today, with the day itself
    // carried as the deadline.
    expect(useUpTasks[0].deadline).not.toBeNull();
    // Opens straight to the item's own row in the kitchen view.
    expect(useUpTasks[0].linkUrl).toBe(`dundundun://kitchen?item=grocery-${optedIn.id}`);
  });

  it('seeds a remembered shelf life that has not been activated yet', () => {
    const { items } = useGroceryStore.getState();

    // Cheddar isn't in the shelf-life lexicon and hasn't been bought in this
    // seed, so the correction is recorded but there's nothing to count down
    // from — only a real purchase turns it into an expiresAt.
    const cheddar = items.find(i => i.nameKey === 'cheddar')!;
    expect(cheddar.shelfLifeDays).not.toBeNull();
    expect(cheddar.expiresAt).toBeNull();
  });

  it('seeds one pack split between the freezer and the shelf', () => {
    // "Freeze some" (#2925): the grocery-side twin of the split cooking below.
    // One portion in the freezer while the rest of the same item stays out on
    // its own clock, which a named box couldn't say about two halves of one
    // unbranded pack.
    const { items, itemProducts } = useGroceryStore.getState();
    const portion = itemProducts.find(p => p.isPortion);
    expect(portion).toBeDefined();
    expect(portion!.frozenAt).not.toBeNull();
    const item = items.find(i => i.id === portion!.itemId)!;
    expect(item.frozenAt).toBeNull();
    expect(item.expiresAt).not.toBeNull();
    // Never a product anybody picks: not the preference, not a brand.
    expect(item.preferredProductId).not.toBe(portion!.id);
    expect(portion!.brand).toBeNull();

    // Two rows for one food on the Pantry screen, one under the freezer.
    const rows = kitchenInventory(items, [], new Date(), itemProducts).filter(e => e.title === item.name);
    expect(rows.map(r => r.section)).toEqual(expect.arrayContaining([FREEZER_SECTION, item.aisle]));
    expect(rows.find(r => r.section === FREEZER_SECTION)!.productName).toBe('Portion');
  });

  it('seeds a hand-logged container that carries its own figures', () => {
    // What the fridge block in "What did you eat?" logs with. A container with
    // no figures there reads as a feature that can't log one.
    const curry = useLeftoverStore.getState().leftovers.find(l => l.title === 'Massaman curry');
    expect(curry?.recipeId).toBeNull();
    expect(curry?.nutrition?.amounts.calorieKcal).toBe(720);
  });

  it('seeds one cooking split between the fridge and the freezer', () => {
    const { leftovers } = useLeftoverStore.getState();

    // The log sheet's "Both": two containers of one dish, put away together,
    // one counting down and one not. Invisible until something uses it — a
    // fridge with no such pair reads as an app that can't split a batch.
    const frozenOnLog = leftovers.filter(l => l.frozenAt === l.storedAt);
    expect(frozenOnLog.length).toBeGreaterThan(0);
    const twin = leftovers.find(l =>
      frozenOnLog.some(f => f.title === l.title && f.storedAt === l.storedAt && !l.frozenAt)
    );
    expect(twin).toBeDefined();
  });

  it('seeds a kitchen that answers the merged question — pantry and fridge on one ladder', () => {
    const { items } = useGroceryStore.getState();
    const { leftovers } = useLeftoverStore.getState();
    const entries = kitchenInventory(items, leftovers, new Date());

    // Both halves in one list, which is the whole capability (#1670): with
    // only one of them seeded the merge reads as a feature the app doesn't
    // have rather than one nobody has used yet.
    expect(entries.some(e => e.kind === 'grocery')).toBe(true);
    expect(entries.some(e => e.kind === 'leftover')).toBe(true);

    // A perishable and a container, both counting down through the same
    // ladder — the spinach going off and the chilli going off are the fact
    // the merged read exists to put side by side.
    const dying = useUpEntries(entries);
    expect(dying.some(e => e.kind === 'grocery')).toBe(true);
    expect(dying.some(e => e.kind === 'leftover')).toBe(true);
    // …and a pantry row with nothing counting down at all, which is most of a
    // kitchen and has to read as ignorance rather than as freshness.
    expect(entries.some(e => e.kind === 'grocery' && e.freshness === null)).toBe(true);

    // Most urgent first, and everything on a clock ahead of everything that
    // isn't — the ranking a one-line consumer needs.
    const dated = entries.filter(e => e.useBy !== null);
    expect(entries.slice(0, dated.length)).toEqual(dated);
    expect([...dated].sort((a, b) => a.useBy!.localeCompare(b.useBy!))).toEqual(dated);
    expect(kitchenFacts(entries).join(' ')).toContain('to use up');
  });

  it('seeds a fridge covering every freshness state and both endings', () => {
    const { leftovers } = useLeftoverStore.getState();
    const live = leftovers.filter(isLiveLeftover);

    expect(new Set(live.map(l => freshnessOf(l)))).toEqual(
      new Set(['fresh', 'soon', 'due', 'over'])
    );
    // Logged off a cooked meal, and logged by hand with no recipe behind it.
    expect(live.some(l => l.recipeId && l.sourceEntryId)).toBe(true);
    expect(live.some(l => !l.recipeId)).toBe(true);
    // "We ate it" and "it went off" are the two things the feature tells apart.
    expect(leftovers.some(l => l.outcome === 'eaten')).toBe(true);
    expect(leftovers.some(l => l.outcome === 'tossed')).toBe(true);
    // One container weighed on the way in, and its recipe weighed too — a
    // container weight is measured against the dish's own, so seeding one
    // without the other would show a number nothing can use.
    const weighed = live.find(l => l.weightG !== null);
    expect(weighed).toBeDefined();
    const dish = useRecipeStore.getState().recipes.find(r => r.id === weighed!.recipeId);
    expect(dish?.cookedWeightG).not.toBeNull();
  });

  it("fills every row of Stats' cooking section", () => {
    // The seed already holds the rows; this asserts the *read* over them lands
    // non-empty, since a section that renders nothing in demo mode reads as a
    // feature the app doesn't have.
    const window = cookingWindow(getCurrentDayStart(), 30);
    const counts = mealCookCounts(useMealPlanStore.getState().entries, window);
    const history = leftoverHistoryIn(useLeftoverStore.getState().leftovers, window);
    const cooked = mostCookedRecipes(useRecipeStore.getState().recipes);

    expect(hasCookingData(counts, history, cooked)).toBe(true);
    // A fraction, not a clean sweep — the point of the row is that some planned
    // nights didn't get cooked.
    expect(counts.plannedCooked).toBeGreaterThan(0);
    expect(counts.plannedCooked).toBeLessThan(counts.planned);
    expect(counts.daysCooked).toBeGreaterThan(0);
    // Both endings, so the row reads "n eaten" and "n thrown out" rather than half of it.
    expect(history.eaten).toBeGreaterThan(0);
    expect(history.tossed).toBeGreaterThan(0);
    // And a leaderboard that actually ranks rather than a single row.
    expect(cooked.length).toBeGreaterThan(1);
    expect(cooked[0].count).toBeGreaterThan(1);
  });

  it("fills the Logbook's cooking lens, every row treatment included", () => {
    // Reads the loaded window rather than refreshCookHistory, which goes
    // straight to SQLite — the seed's cooked nights are all inside it, and this
    // is about the rows existing, not about the store's snapshot plumbing.
    const events = kitchenEvents(
      useMealPlanStore.getState().entries,
      useLeftoverStore.getState().leftovers,
      useRecipeStore.getState().recipes
    );

    // Several days, or the day sections read as one block with a heading.
    expect(kitchenHistoryDays(events).length).toBeGreaterThan(2);
    // Both kinds of row, since the lens exists to put them in one chronology.
    expect(events.some(e => e.kind === 'cooked')).toBe(true);
    expect(events.some(e => e.kind === 'leftover')).toBe(true);
    // Both endings, which are two different glyphs on the row.
    expect(events.some(e => e.outcome === 'eaten')).toBe(true);
    expect(events.some(e => e.outcome === 'tossed')).toBe(true);
    // A row that opens its recipe, and one that can't — a free-text meal
    // ("Takeout curry") has nowhere to go and shows no chevron.
    expect(events.some(e => e.kind === 'cooked' && e.recipeId)).toBe(true);
    expect(events.some(e => e.kind === 'cooked' && !e.recipeId)).toBe(true);
    // The scale clause, which is silent at 1× and so invisible without a night
    // that was cooked for a crowd.
    expect(events.some(e => e.scale !== 1)).toBe(true);
  });

  it('seeds an opened jar whose countdown is dated from the opening', () => {
    const { items } = useGroceryStore.getState();
    const opened = items.filter(i => i.openedAt);
    expect(opened.length).toBeGreaterThan(0);

    // The point of the second lexicon: a jar addToPantry left dateless comes
    // away from the opening with a real countdown.
    const dated = opened.find(i => openShelfLifeDaysFor(i.name) !== null);
    expect(dated).toBeDefined();
    expect(dated!.expiresAt).not.toBeNull();

    // And one opened by a cooking rather than by hand, which is what dates it
    // to that night rather than to the moment the demo was seeded.
    const today = dayKeyOf(new Date());
    expect(opened.some(i => dayKeyOf(new Date(i.openedAt!)) < today)).toBe(true);
  });

  it('seeds something running low, which is what puts it on the list', () => {
    const { items } = useGroceryStore.getState();
    const low = items.filter(i => i.runningLowAt);
    expect(low.length).toBeGreaterThan(0);
    // The one pantry state that reaches into onList.
    expect(low.every(i => i.onList)).toBe(true);
    // Still had, which is the whole distinction from "Out of it".
    expect(probablyHaveReason(low[0], new Date(), [])).toBe('running low');
  });

  it('seeds a row with a record of going bad, and no banner up to say so', () => {
    const { items } = useGroceryStore.getState();
    const spoiled = items.filter(i => i.spoiledCount > 0);
    expect(spoiled.length).toBeGreaterThan(0);

    // The reader is the point — a count nobody sees is the state #1363 found
    // the fridge's own outcomes in.
    const history = describeDisposalHistory(spoiled[0], new Date());
    expect(history).toContain('Went bad');
    expect(history).toContain('of');

    // Answered often enough to be the case the shelf-life offer exists for,
    // which is what makes the seeded row worth having.
    expect(wantsShelfLifePrompt(spoiled[0])).toBe(true);

    // But not left on screen: a banner is a reaction to a tap, and a demo that
    // boots with one is asserting a tap nobody made.
    expect(useGroceryStore.getState().disposalOffer).toBeNull();

    // Evidence, never arithmetic. Nothing in the record moved the day.
    expect(spoiled[0].shelfLifeDays).toBeNull();
  });

  it('seeds a kitchen where something dying has a recipe that would use it', () => {
    const { items } = useGroceryStore.getState();
    const { leftovers } = useLeftoverStore.getState();
    const { recipes } = useRecipeStore.getState();

    const dying = useUpEntries(kitchenInventory(items, leftovers, new Date()));
    expect(dying.length).toBeGreaterThan(0);

    // Without this the Pantry screen's suggestion block never renders in the
    // demo, and a feature with no row in the seed reads as one the app hasn't
    // got.
    const suggestions = useUpRecipes(dying, recipes);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].uses.length).toBeGreaterThan(0);
  });

  it('seeds a recipe whose blanks use up something dying', () => {
    // A blank takes any dying food of its kind (useUpRecipes), which is
    // invisible until a dying item meets a recipe with one.
    const { items } = useGroceryStore.getState();
    const { leftovers } = useLeftoverStore.getState();
    const { recipes } = useRecipeStore.getState();
    const dying = useUpEntries(kitchenInventory(items, leftovers, new Date()));
    const bowl = useUpRecipes(dying, recipes, items).find(s => s.recipe.blanks.length > 0);
    expect(bowl?.uses.map(u => u.title)).toEqual(expect.arrayContaining(['Spinach', 'Red bell pepper']));
  });

  it('seeds a freezer with both halves of the kitchen in it', () => {
    const { items } = useGroceryStore.getState();
    const { leftovers } = useLeftoverStore.getState();

    const frozenItems = items.filter(i => i.frozenAt);
    const frozenContainers = leftovers.filter(l => l.frozenAt);
    expect(frozenItems.length).toBeGreaterThan(0);
    expect(frozenContainers.length).toBeGreaterThan(0);

    // The case the feature was built for: something the shelf-life lexicon
    // gave a short date to, whose date is kept on the row and simply not read.
    const dated = frozenItems.find(i => i.expiresAt);
    expect(dated).toBeDefined();
    expect(liveExpiresAt(dated!)).toBeNull();

    // ...and something that never had a date, which is what most of a freezer
    // is. Without it the section reads as a place perishables hide.
    expect(frozenItems.some(i => !i.expiresAt)).toBe(true);

    // Both kinds land under the one heading in the Pantry screen.
    const sections = buildKitchenSections(
      kitchenInventory(items, leftovers, new Date()),
      useGroceryStore.getState().aisleOrder,
    );
    const freezer = sections.find(s => s.section === FREEZER_SECTION);
    expect(freezer).toBeDefined();
    expect(new Set(freezer!.data.map(e => e.kind))).toEqual(new Set(['grocery', 'leftover']));

    // And nothing in it is nagging: a frozen row is never something to use up.
    expect(useUpEntries(kitchenInventory(items, leftovers, new Date()))
      .some(e => e.section === FREEZER_SECTION)).toBe(false);
  });

  it('seeds a use-up task for every live leftover in "soon", "due" or "over"', () => {
    const { leftovers } = useLeftoverStore.getState();
    const { tasks } = useTaskStore.getState();
    // On by default (leftoverUseUpTasks), unlike the grocery equivalent — the
    // demo has to actually show the feature working, not just the leftover
    // rows that could trigger it.
    expect(useSettingsStore.getState().leftoverUseUpTasks).toBe(true);

    // needsAttention, not `freshnessOf(l) !== 'fresh'`: those were the same
    // question until the freezer, and the seeded frozen chilli is the case that
    // separates them — it's weeks past its keep-until, so freshnessOf still
    // says 'over', but nothing is counting down and no task is wanted.
    const urgent = leftovers.filter(l => needsAttention(l));
    expect(urgent.length).toBeGreaterThan(0);

    const useUpTasks = tasks.filter(t => t.generatedKind === 'leftoverUseUp');
    expect(useUpTasks.length).toBe(urgent.length);
    useUpTasks.forEach(task => {
      const leftover = leftovers.find(l => l.id === task.generatedSourceId);
      expect(leftover).toBeDefined();
      expect(task.title).toBe(`Use up ${leftover!.title}`);
      expect(dayKeyOf(new Date(task.deadline!))).toBe(leftover!.keepUntil);
      // Same kitchen link shape the grocery use-up tasks carry, opening
      // straight to this leftover's own row.
      expect(task.linkUrl).toBe(`dundundun://kitchen?item=leftover-${leftover!.id}`);
    });
    // The frozen one gets no task however far past its stored day it is, which
    // is the whole reason the seed carries it.
    const frozen = leftovers.find(l => isLiveLeftover(l) && l.frozenAt);
    expect(frozen).toBeDefined();
    expect(freshnessOf(frozen!)).toBe('over');
    expect(useUpTasks.some(t => t.generatedSourceId === frozen!.id)).toBe(false);

    // The fresh one — furthest from its keep-until day — gets no task.
    const fresh = leftovers.find(l => isLiveLeftover(l) && freshnessOf(l) === 'fresh');
    expect(fresh).toBeDefined();
    expect(tasks.some(t => t.generatedSourceId === fresh!.id)).toBe(false);
  });
});

describe('demo seed — with the groceries area turned off', () => {
  // One seed again, this one taken with the setting already off, since what
  // the block asserts is what the seed leaves out. Spelled out rather than
  // calling freshDemo, because where the setting is written matters: leaving
  // demo mode reloads settings from the real database, so a write before that
  // is discarded and the seed runs with the kitchen switched back on.
  beforeAll(() => {
    if (useDemoStore.getState().active) useDemoStore.getState().exitDemoMode();
    mockDbs.clear();
    useTaskStore.getState().initialize();
    useSettingsStore.setState({ kitchenEnabled: false });
    useDemoStore.getState().enterDemoMode();
  });
  afterAll(() => {
    useDemoStore.getState().exitDemoMode();
    useSettingsStore.setState({ kitchenEnabled: true });
  });

  it('seeds no groceries, recipes, meals or leftovers', () => {
    expect(useGroceryStore.getState().items).toHaveLength(0);
    expect(useRecipeStore.getState().recipes).toHaveLength(0);
    expect(useMealPlanStore.getState().entries).toHaveLength(0);
    expect(useLeftoverStore.getState().leftovers).toHaveLength(0);
  });

  it('still seeds the tasks, which are the rest of the demo', () => {
    // The gate has to take the kitchen block and nothing else with it — a
    // seed that bailed early would leave an empty app rather than a task app.
    expect(useTaskStore.getState().tasks.length).toBeGreaterThan(0);
  });

  it('spawns no cook tasks, so Today has nothing pointing at a hidden screen', () => {
    expect(useTaskStore.getState().tasks.some(t => t.generatedKind === 'mealCook')).toBe(false);
  });
});

describe('lens cache settings', () => {
  // The list lenses keep their answers per the settings in LENS_SETTING_KEYS
  // and nothing else from the settings store, so a gate that reads a setting
  // not listed there would go on showing its old answer after that setting
  // changed. This runs every lens over the demo data, which uses most of what
  // a task can carry, and names any setting they read that the cache ignores.
  it('reads no setting the lens cache is not keyed on', () => {
    freshDemo();
    const real = useSettingsStore.getState();
    const read = new Set<string>();
    const spy = jest.spyOn(useSettingsStore, 'getState').mockImplementation(() => new Proxy(real, {
      get(target, key) {
        if (typeof key === 'string') read.add(key);
        return target[key as keyof typeof target];
      },
    }));
    try {
      // A new array, so every lens computes rather than answering from its cache.
      useTaskStore.setState(s => ({ tasks: [...s.tasks] }));
      const lenses = useTaskStore.getState();
      lenses.visibleTasks();
      lenses.upcomingTodayTasks();
      lenses.inboxTasks();
      lenses.unscheduledTasks();
      lenses.waitingTasks();
      lenses.deferredTasks();
      lenses.expiredTasks();
      lenses.slotWaitingTasks();
      lenses.vacationHiddenTasks();
      lenses.pinnedTasks();
    } finally {
      spy.mockRestore();
    }
    // Guards the trace: with nothing read, the check below would pass against nothing.
    expect(read.has('dayResetTime')).toBe(true);
    const keyed: readonly string[] = LENS_SETTING_KEYS;
    expect([...read].filter(key => !keyed.includes(key))).toEqual([]);
  });

  it('keeps a lens through a settings write the gates do not read, and drops it for one they do', () => {
    freshDemo();
    const before = useTaskStore.getState().visibleTasks();
    useSettingsStore.setState({ collapsedCategories: [...useSettingsStore.getState().collapsedCategories, 'Somewhere'] });
    expect(useTaskStore.getState().visibleTasks()).toBe(before);
    useSettingsStore.setState({ vacationMode: !useSettingsStore.getState().vacationMode });
    expect(useTaskStore.getState().visibleTasks()).not.toBe(before);
  });
});
