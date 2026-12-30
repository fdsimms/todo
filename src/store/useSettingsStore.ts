import type { DistanceUnit } from '../utils/distanceUnit';
import { parsePaneWidth } from '../utils/frameWidth';
import { parseCalendarColors, withCalendarColor } from '../utils/calendarColors';
import { cleanPinnedSymptoms, parsePinnedSymptoms } from '../utils/pinnedSymptoms';
import { cleanSymptomDetails, parseSymptomDetails, withSymptomDetail, type SymptomDetail, type SymptomDetailPatch } from '../utils/symptomDetails';
import { NO_MOOD_CONTEXT_SOURCES, parseMoodContextSources, parseMoodEventTags, type MoodContextSources, type MoodEventTag } from '../utils/moodContextSources';
import { DEFAULT_WORK_MODE, parseWorkMode, type WorkMode } from '../utils/workMode';
import { DEFAULT_GLANCE_MODES, parseGlanceModes, type GlanceId, type GlanceMode, type GlanceModes } from '../utils/glanceStrip';
import { parseTaskTypeFilters, type TaskTypeFilter } from '../utils/taskTypeFilter';
import { create } from 'zustand';
import {
  dbClearRuleMarks, dbGetAllSettings, dbGetDeviceId, dbGetRuleBodies, dbGetSetting, dbRuleListStarted,
  dbSaveRuleList, dbSeedRuleList, dbSetSetting, type RuleListName,
} from '../db/database';
import { shouldDefaultMirroringOn } from '../utils/mirroringDefault';
import { deviceIsMac } from '../utils/deviceKind';
import type { ThemeMode } from '../theme';
import type { WeightUnit } from '../utils/weightLog';
import type { DumbbellEntry } from '../utils/dumbbellLoad';
import type { WaterUnit } from '../utils/waterLog';
import { normalizeStandardDrinkGrams, setDisplayDrinkGrams } from '../utils/alcohol';
import type { PlateInventory } from '../types';
import { DEFAULT_PLATE_INVENTORY, clampRestSeconds, normalizePlateInventory, parsePlateInventory, parseRestSeconds, DEFAULT_REST_SECONDS } from '../utils/workoutData';
import { getLogicalToday } from '../utils/dateUtils';
import {
  autoCalorieTargetKcal,
  parseWeightGoal,
  serializeWeightGoal,
  type WeightGoal,
} from '../utils/weightGoal';
import { parseSleepGoal } from '../utils/sleepLog';
import { parseMaxHeartRate } from '../utils/heartRateZones';
import { parseWorkoutBodyweightKg } from '../utils/workoutBodyweight';
import { parseJournalWordGoal, parseJournalCustomPrompts, cleanJournalPrompts } from '../utils/journal';
import {
  parseWaterExerciseBoost,
  serializeWaterExerciseBoost,
  type WaterExerciseBoost,
} from '../utils/waterExerciseBoost';
import {
  parseActiveEnergyBoost,
  serializeActiveEnergyBoost,
  type ActiveEnergyBoost,
} from '../utils/activeEnergyBoost';
import {
  parseProteinPerWeight,
  proteinTargetFromWeight,
  serializeProteinPerWeight,
  type ProteinPerWeight,
} from '../utils/proteinPerWeight';
import {
  EMPTY_BODY_PROFILE,
  parseBodyProfile,
  serializeBodyProfile,
  type BodyProfile,
} from '../utils/energyBudget';
import { DEFAULT_WEIGH_IN_EVERY_DAYS, clampWeighInEveryDays } from '../utils/weightTasks';
import { DEFAULT_BLOOD_PRESSURE_EVERY_DAYS, clampBloodPressureEveryDays } from '../utils/bloodPressureTasks';
import {
  DEFAULT_SNACK_NUDGE_FROM_HOUR,
  DEFAULT_SNACK_NUDGE_SHARE_PERCENT,
  clampSnackNudgeFromHour,
  clampSnackNudgeSharePercent,
} from '../utils/snackNudgeTasks';
import {
  DEFAULT_PRODUCE_NUDGE_FROM_HOUR,
  DEFAULT_PRODUCE_NUDGE_GOAL,
  clampProduceNudgeFromHour,
  clampProduceNudgeGoal,
} from '../utils/produceNudgeTasks';
import { DEFAULT_PRODUCE_FLOOR, clampProduceFloor } from '../utils/produceFloorTasks';
import { DEFAULT_TEXT_SIZE, parseTextSize } from '../utils/textSize';
import { DEFAULT_APP_FONT, isAppFont, pickRandomAppFont, type AppFont } from '../theme/fonts';
import { parseGeneratorEstimates, type GeneratorEstimates } from '../utils/ruleEstimate';
import type { SortOption, RecipeSortOption, ProjectSortOption, Priority, Effort, Difficulty, GeneratedKind, GeneratedTaskExtras, TaskFieldDefaults, MealSlot, TimeOfDay, TitleRule, WeatherRule, EventTaskRule, ScreenTimeRule, SpeedBumpRule, BlockOfferRule, HealthRule, NutrientKey, ReminderCapture } from '../types';
import { clampStepGoal, parseStepGoal } from '../utils/stepGoal';
import { clampShortNightMinutes, parseShortNightMinutes, SHORT_NIGHT_MINUTES_DEFAULT } from '../utils/shortNight';
import { parseLeftoverOptOuts, serializeLeftoverOptOuts } from '../utils/leftoverOptOut';
import { parseHealthRowKeys, serializeHealthRowKeys, type HealthRowKey } from '../utils/dayContextRows';
import { shownFromStored } from '../utils/biostatsWidget';
import {
  parseNutritionTargets,
  serializeNutritionTargets,
  parseFoodLogPinnedNutrients,
  serializeFoodLogPinnedNutrients,
  DEFAULT_FOOD_LOG_PINNED_NUTRIENTS,
  parseHealthWriteNutrients,
  serializeHealthWriteNutrients,
  DEFAULT_HEALTH_WRITE_NUTRIENTS,
  parseNutritionLimits,
  serializeNutritionLimits,
  clampLimitWarnPercent,
  DEFAULT_LIMIT_WARN_PERCENT,
  type NutritionTargets,
} from '../utils/nutritionTargets';
import { parseAutoSlips } from '../utils/limitWarningTasks';
import {
  BACKFILL_THRESHOLD_DEFAULT,
  clampBackfillThreshold,
  parseBackfillLastDayKeys,
  type BackfillArea,
  type BackfillLastDayKeys,
} from '../utils/backfillTasks';
import {
  DEFAULT_CURRENCY_SYMBOL,
  CURRENCY_SYMBOL_MAX_LENGTH,
  MEAL_SLOTS,
  GROCERY_USE_UP_LEAD_DAYS_DEFAULT,
  WEEKEND_NUDGE_LEAD_DAYS_DEFAULT,
  WEEKEND_NUDGE_LEAD_DAYS_MAX,
  WEEKEND_NUDGE_LEAD_DAYS_MIN,
  WEEKEND_NUDGE_PLAN_THRESHOLD_DEFAULT,
  WEEKEND_NUDGE_PLAN_THRESHOLD_MAX,
  WEEKEND_NUDGE_PLAN_THRESHOLD_MIN,
  GROCERY_USE_UP_LEAD_DAYS_MAX,
  GROCERY_USE_UP_LEAD_DAYS_MIN,
  MEAL_SHORTFALL_LEAD_DAYS_DEFAULT,
  MEAL_SHORTFALL_LEAD_DAYS_MAX,
  MEAL_SHORTFALL_LEAD_DAYS_MIN,
  USE_UP_TASK_CAP_MAX,
  USE_UP_TASK_CAP_MIN,
} from '../types';
import {
  DEFAULT_BIRTHDAY_LEAD_DAYS,
  DEFAULT_BIRTHDAY_GIFT_LEAD_DAYS,
  clampBirthdayLeadDays,
  clampBirthdayGiftLeadDays,
  parseBirthdayLeadDays,
  parseBirthdayGiftLeadDays,
} from '../utils/birthdayTasks';
import { DEFAULT_MEAL_SLOTS_ENABLED } from '../utils/mealSlotTasks';
import { parseRetentionDays, type RetentionDays } from '../utils/retention';
import { addRecentSearch, parseRecentSearches } from '../utils/recentSearches';
import { bumpChipUses, parseChipUses, type ChipUses } from '../utils/chipUses';
import { addRecentScreen, parseRecentScreens, parseTabRoutes, setTabSlot, clearTabSlot, DEFAULT_TAB_ROUTES, EMPTY_MENU_ARRANGEMENT, parseMenuArrangement, type MenuArrangement } from '../utils/navHubs';
import { parseExpiredTaskGrace, serializeExpiredTaskGrace, type ExpiredTaskGraceDays } from '../utils/expiredTaskGrace';
import { DEFAULT_APP_LOCK_GRACE_SECONDS, parseGraceSeconds } from '../utils/appLock';
import { API_KEY_SECURE_KEY, ensureReadableWhileLocked, FDC_KEY_SECURE_KEY, GO_UPC_KEY_SECURE_KEY, loadAnthropicApiKey, loadSecureKey, saveAnthropicApiKey, saveLockedReadableKey } from '../utils/secureApiKey';
import {
  AI_FEATURE_IDS, currentAiModelId, defaultAiFeatureConfig,
  type AiFeatureConfig, type AiFeatureConfigMap, type AiFeatureId,
} from '../utils/aiFeatures';
import {
  DEFAULT_MEAL_PLAN_NUDGE_TIME, DEFAULT_MEAL_PLAN_NUDGE_WEEKDAY, MEAL_PLAN_NUDGE_SLOTS,
} from '../utils/mealPlanNudge';
import { DEFAULT_POSTPONE_THRESHOLD, parsePostponeThreshold } from '../utils/postpone';
import { DEFAULT_SLOT_IN_MAX_WAIT_DAYS, parseSlotInMaxWaitDays } from '../utils/slotIn';
import { DEFAULT_BOUNTY_LIMIT, parseBountyLimit, parseSalesTaxPercent, parseWeeklyBudget } from '../utils/rewards';
import { parseGoalPlan, serializeGoalPlan, type GoalPlan } from '../utils/rewardSavings';
import {
  FOCUS_DEFAULTS,
  parseFocusDefaultWorkMinutes,
  parseFocusLongRestEvery,
  parseFocusLongRestMinutes,
  parseFocusRestAfterMinutes,
  parseFocusRestAfterTasks,
  parseFocusRestMinutes,
  parseFocusWorkCapMinutes,
  serializeOptionalCount,
} from '../utils/focusSettings';
import { UNIT_SYSTEMS, type UnitSystem } from '../utils/unitConvert';
import { parseCookTextSize, type CookTextSize } from '../utils/cookMode';
import { MAX_HOUSEHOLD_SERVINGS } from '../utils/recipeScale';
import { parseTitleRules } from '../utils/titleRules';
import { parseGeneratedTaskDefaults, hasTaskFieldDefaults } from '../utils/taskFieldDefaults';
import { hasGeneratedTaskExtras, parseGeneratedTaskExtras } from '../utils/generatedTaskSettings';
import { parseWeatherRules, defaultWeatherRules, clearWeatherMarksOnEdit } from '../utils/weatherTasks';
import { parseSunLocation, roundSunLocation, type SunLocation } from '../utils/sunTimes';
import { parseCustomHolidays, parseHolidaySet, type HolidaySet } from '../utils/holidays';
import {
  parseEventRules,
  defaultEventRules,
  parseHandledEventTasks,
  pruneHandledEventTasks,
  type HandledEventTasks,
} from '../utils/eventTasks';
import {
  clampArriveEarlyMinutes,
  clampLeaveWindowMinutes,
  clampTravelLeadMinutes,
  LEAVE_WINDOW_MINUTES_DEFAULT,
  clampTravelWalkUnder,
  parseTravelLeadByCalendar,
  parseTravelOffCalendars,
  parseTravelEventPrefs,
  type TravelEventPref,
  type TravelEventPrefs,
  TRAVEL_LEAD_MINUTES_DEFAULT,
  TRAVEL_MODES,
  type TravelLeadByCalendar,
  type TravelMode,
} from '../utils/travelTasks';
import {
  WAKE_UP_DEFAULT_GET_READY_MINUTES,
  WAKE_UP_DEFAULT_USUAL_MINUTES,
  clampWakeUpMinutes,
  parseWakeUpAlarmIds,
} from '../utils/wakeUpTasks';
import { parseTransitLines } from '../utils/transitAlerts';
import { TRANSIT_HEADS_UP_TIME_DEFAULT, parseHeadsUpTime } from '../utils/transitHeadsUp';
import {
  WANIKANI_APPRENTICE_CAP_DEFAULT,
  WANIKANI_INITIAL_REVIEW_STATE,
  WANIKANI_REVIEW_THRESHOLD_DEFAULT,
  clampWaniKaniApprenticeCap,
  clampWaniKaniLessonsPerDay,
  clampWaniKaniReviewThreshold,
  parseWaniKaniReviewState,
  type WaniKaniReviewState,
} from '../utils/wanikaniTasks';
import {
  clampFrankiGoalMinutes,
  parseFrankiReadSpent,
  type FrankiReadSpent,
  parseFrankiCramSpent,
  type FrankiCramSpent,
  clampFrankiReviewThreshold,
  FRANKI_REVIEW_MODE_DEFAULT,
  FRANKI_REVIEW_THRESHOLD_DEFAULT,
  parseFrankiReviewMode,
  type FrankiReviewMode,
} from '../utils/frankiTasks';
import { REVIEW_WAVE_INITIAL_STATE, parseReviewWaveState, type ReviewWaveState } from '../utils/reviewQueue';
import { parseScreenTimeRules, defaultScreenTimeRules } from '../utils/screenTimeRules';
import { parseBlockOfferRules } from '../utils/blockOfferTasks';
import { clampBumpReset, clampBumpWarn, parseBumpReset, parseBumpWarn, parseSpeedBumpRules, serializeSpeedBumpRules } from '../utils/speedBump';
import { parseHealthRules, defaultHealthRules, clearMarksOnRuleEdit } from '../utils/healthRules';
import { parseReminderCaptures, serializeReminderCaptures } from '../utils/reminderCaptures';
import { cleanWords, parseOnCallWords } from '../utils/onCall';
import {
  DEFAULT_MOOD_NUDGE_AFTER_DAYS, MOOD_NUDGE_AFTER_DAYS_MAX, MOOD_NUDGE_AFTER_DAYS_MIN,
} from '../utils/moodTasks';
import type { LastTipShown } from '../utils/tips';
import { keepUnchanged } from '../utils/structuralSharing';

export type PatchNoteQaStatus = 'pass' | 'fail';

// Which day a week starts on, in date-fns' numbering (0 = Sunday, 1 = Monday).
// Only these two are offered — the rest of date-fns' range exists for locales
// the app doesn't otherwise support, and a seven-way picker for a setting two
// answers cover is a worse row.
export type WeekStart = 0 | 1;

/**
 * Which bottom corner the add button rests in — a reach preference, not a
 * layout direction. Only the add affordances move: the app's other
 * left-anchored decisions (the drawer's edge swipe, a row's leading checkbox,
 * swipe directions) are deliberate and stay put, so this is not an RTL flag.
 *
 * Read by Fab.tsx (the screen button and its menu) and DemoBanner.tsx, which
 * parks itself in whichever corner the button isn't using.
 */
export type FabHand = 'right' | 'left';

/**
 * How Today is laid out on a window wide enough for two panes (`twoPaneFor`).
 * `'board'` deals its sections into columns across the window and opens a task
 * in a pane beside them; `'list'` keeps one column of one-line rows beside a pane
 * that shows the rest of the day. A phone, and any window below two panes, has
 * neither: it is the list it always was. See docs/arch/wide-layout.md, "Today's
 * board".
 */
export type TodayWideLayout = 'board' | 'list';

/**
 * Which app a directions button opens (an event's or a task's location). iOS
 * has no default-maps setting that a link can follow, so a link always opens
 * Apple Maps unless the app asks for another. Each value builds a universal
 * `https://` link (`directionsUrl` in `maps.ts`), which opens that app when it
 * is installed and its website when it isn't, so no URL scheme has to be
 * declared or checked. Device-local: which apps are installed is a fact about
 * one phone.
 */
export type MapsApp = 'apple' | 'google' | 'waze';
const MAPS_APPS: readonly MapsApp[] = ['apple', 'google', 'waze'];

/**
 * Whether Today shows the day's meals at all (#1402, #1571).
 *
 * Two shapes came before this. `block` was a bold caption over a tray of meal
 * rows above every task — it read as though meal planning were the point of the
 * Today screen. `strip` shrank that to one line of what was left to eat, which
 * fixed the height and kept the glance but was still a fixed row above the
 * list.
 *
 * `inline` is what's left, and it's the default: a meal with no cook task
 * behind it becomes a `ContextRow` *in* the list, filed under the same category
 * the cook tasks use, so the day's food sits together and the top of the screen
 * is a task. Only meals with nowhere else to appear are drawn — a leftover, a
 * takeaway, a dinner typed by hand — because a recipe-backed meal is already a
 * "Make X" row further down.
 *
 * Both retired values read forward to `inline`. That's a shape someone may have
 * picked on purpose in `block`'s case, and taking it away is deliberate: the
 * block is a second answer to a question the list now answers, and keeping it
 * would mean maintaining a meal-planner panel on the task screen for the sake
 * of not changing an install's appearance once.
 *
 * `off` is for someone who plans meals and doesn't want them on Today at all;
 * with cook tasks on (see `mealCookTasks`) the meals that are *work* still
 * reach the list, so this isn't the same as turning the feature off.
 *
 * `top` is the meal strip (`MealStrip`), and it is not the retired `strip`
 * come back: that one sat above the list *beside* the meal tasks, a second
 * answer to the same question. This one *replaces* them. While it's on,
 * `checkMealSlotTasks` writes no meal tasks and drops the open ones, and the
 * strip carries everything they did: what each meal is (logged, planned or
 * not chosen), the menu that logs, plans or marks one eaten, and the coins
 * (`syncMealStripCoins`). It's for someone who doesn't plan ahead and was
 * ticking Choose, Prepare and Eat in one go after eating. A new stored value
 * rather than reusing `strip`, so an old install's leftover row can't switch
 * its meal tasks off.
 */
export type MealsOnToday = 'inline' | 'top' | 'off';

const MEALS_ON_TODAY: MealsOnToday[] = ['inline', 'off'];

/**
 * What a *new* task starts with, applied by `newTaskFromDraft`
 * (`src/store/useTaskStore.ts`) — the one place a Task's defaults are
 * spelled out — so `addTask` and the dated-series builder (`addTaskSeries`/
 * `applyTaskDates`) both pick these up automatically rather than needing
 * their own copy. Every field here is a *fallback*: it only fills in a draft
 * that left the field unspecified (`null`/`undefined`), never one that named
 * a value explicitly — so typing "tmrw" in quick-add still wins over
 * `destination`, and an explicit priority pick still wins over `priority`.
 *
 * `destination` is the one field with no `Task` column behind it — it only
 * decides what quick-add pre-fills its due date to before the user types
 * anything (see QuickAddModal's `visible` effect), which is what actually
 * files the task into Today, Inbox, or Unscheduled.
 */
export interface NewTaskDefaults {
  category: string | null;
  priority: Priority | null;
  effort: Effort | null;
  // Only read when rewards are on, like the editor's own Difficulty row, since
  // nothing but the coin rules reads a difficulty.
  difficulty: Difficulty | null;
  timeSegment: TimeOfDay | null;
  destination: 'today' | 'inbox' | 'unscheduled';
  openEditorAfterQuickAdd: boolean;
  // Quick add stays open after filing a task, ready for the next one, instead
  // of closing. Set from the sheet's own "Add another" toggle rather than a
  // Settings row: it's a mode you turn on for a burst of capture and off after,
  // so it belongs where you're standing when you want it. Persisted all the
  // same, so someone who works this way doesn't re-arm it every time.
  //
  // Takes precedence over openEditorAfterQuickAdd above, which would close the
  // sheet to hand off to the full editor — the opposite of what this asks for.
  keepOpenAfterQuickAdd: boolean;
}

// Preserves today's actual behavior exactly: newTaskFromDraft already
// defaulted category/priority/effort/timeSegments to null/0/0/[] on its own,
// and quick-add already pre-filled Today's due date and just filed the task
// without opening the editor. A fresh install must see no change until it
// opts into something different.
const DEFAULT_NEW_TASK_DEFAULTS: NewTaskDefaults = {
  category: null,
  priority: null,
  effort: null,
  difficulty: null,
  timeSegment: null,
  destination: 'today',
  openEditorAfterQuickAdd: false,
  keepOpenAfterQuickAdd: false,
};

interface SettingsStore {
  dayResetTime: string;   // "HH:MM" — when the logical day flips (default midnight "00:00")
  morningStart: string;   // "HH:MM" — when morning begins (default "06:00")
  afternoonStart: string; // "HH:MM" — when afternoon begins (default "12:00")
  eveningStart: string;   // "HH:MM" — when evening begins (default "18:00")
  nightStart: string;     // "HH:MM" — when night begins (default "21:00")
  // The hours you're actually awake and able to chip away at a quota task —
  // the span its expected-by-now pace ramps across (see quotaExpectedByNow).
  // Deliberately separate from morningStart, which is when morning-segment
  // tasks unhide and can legitimately sit hours before you get up, and from
  // dayResetTime, which decides which calendar day a task belongs to.
  activeHoursStart: string; // "HH:MM" (default "08:00")
  activeHoursEnd: string;   // "HH:MM" (default "22:00")
  // "Don't buzz me between X and Y" for scheduleTaskReminder/scheduleTimerAlarm
  // (src/utils/notifications.ts). Both null = off, which is the default — an
  // existing install keeps buzzing exactly as before until the user opts in.
  // Deliberately its own pair rather than reusing activeHoursStart/activeHoursEnd
  // above: those are the span daily-target pacing ramps across (see the comment
  // on them), an unrelated concept that happens to share the "HH:MM" shape —
  // someone awake at 2am doing something else entirely still doesn't want a
  // task reminder going off. Set together via setQuietHours so a half-set
  // window (a start with no end) is unrepresentable.
  quietHoursStart: string | null; // "HH:MM"
  quietHoursEnd: string | null;   // "HH:MM"
  themeMode: ThemeMode;
  /**
   * The app's own text size, a multiplier over the system's (`textSize.ts`). Device-local: a size
   * picked for a Mac window is wrong on a phone.
   */
  textSize: number;
  appFont: AppFont; // typeface for the whole app — see src/theme/fonts.ts
  // Pick a new appFont from appFontPool at random every cold start, instead of
  // keeping whatever was last selected. See pickRandomAppFont in
  // src/theme/fonts.ts and its call in initialize() below, which makes the
  // pick only when it is told the load is a cold start.
  appFontRandomize: boolean;
  // The fonts eligible for appFontRandomize's pick. Kept out of
  // DEFAULT_SETTINGS/resetToDefaults for the same mechanical reason
  // newTaskDefaults is (String(value) doesn't round-trip an array).
  appFontPool: AppFont[];
  use24HourTime: boolean; // render clock times as "17:30" rather than "5:30 PM"
  weekStartsOn: WeekStart;
  fabHand: FabHand;
  mapsApp: MapsApp;
  // Whether typing an event's location asks Apple Maps for matching places
  // (src/services/placeSearch.ts). Off by default: it sends what is typed to
  // Apple, needs no key, and runs as you type rather than on a tap, which is
  // the case CLAUDE.md's Data flow rule says ships behind its own switch.
  // Device-local, like the other network opt-ins.
  placeSuggestionsEnabled: boolean;
  hapticsEnabled: boolean;
  // The accelerometer-driven "shake to undo" gesture (src/utils/useShakeToUndo.ts).
  // On by default, like hapticsEnabled, so an existing install keeps the
  // behavior it already had. Off skips the Accelerometer subscription
  // entirely rather than gating at the callback, so turning it off actually
  // stops the sensor from running.
  shakeToUndoEnabled: boolean;
  // Whether finishing the last task on Today plays three notes with the All
  // clear beat (src/utils/beatSound.ts). Off by default: the haptic carries the
  // moment on its own, and a sound nobody asked for is the fastest way to get
  // one muted. Device-local, like hapticsEnabled.
  beatSoundEnabled: boolean;
  // Whether each counted pushup of a mission plays a note
  // (src/utils/pushupNotes.ts). Off by default and device-local, for the
  // reasons beatSoundEnabled is.
  pushupSoundEnabled: boolean;
  // Whether a workout's rest running out plays two notes (src/utils/restChime.ts)
  // with the app in front. On by default, unlike beatSoundEnabled: a rest is
  // something the person is standing there waiting on, and the sound follows
  // the silent switch unless headphones are connected. Device-local, like
  // hapticsEnabled.
  restChimeEnabled: boolean;
  // Whether a simple "delete this?" confirmation (recipe, template, tag,
  // category, leftover, grocery item/aisle/shop, clearing a list, …) shows an
  // Alert before firing — see src/utils/confirmDelete.ts, the one place that
  // reads this. On by default, like shakeToUndoEnabled. Deliberately doesn't
  // touch a dialog that's asking *which* delete to perform (a recurring
  // task's series-vs-occurrence, a non-empty stack/project's cascade) — those
  // are a choice, not confirmation friction, and stay unconditional.
  confirmBeforeDeleting: boolean;
  // Today's sort & filter, persisted so they survive a cold launch. They're
  // view state rather than a preference — nothing in Settings shows them — but
  // they live here because losing your sort on every launch is the one thing
  // that made the sheet feel broken. Safe to persist the *filters* (which hide
  // tasks, unlike sort) only because TodayScreen always shows the active count
  // as a badge on the sort button and swaps in a "No tasks match these
  // filters" empty state; without both of those this would be a trap.
  sortOption: SortOption;
  filterPriorities: Priority[];
  filterEfforts: Effort[];
  // Narrows Today, Later, Unscheduled and Inbox to these kinds of task (and
  // repeating ones). Persisted for the reasons filterPriorities is: the sheet
  // badge and the empty state say a filter is on.
  filterTypes: TaskTypeFilter[];
  // Whether Today/Later/Unscheduled/Inbox are narrowed to tasks with a
  // reminder set — the "easy way to see all tasks with alarms" ask (#1739),
  // answered as a fourth SortFilterSheet filter rather than a new screen: the
  // four view-modes already cover every non-completed, non-archived task
  // between them, so flipping through them with this on is a real answer to
  // "which of my tasks have one", not a partial one. Same persisted-view-state
  // reasoning as filterPriorities/filterEfforts above.
  // Recipes' own sort & filter, same persisted-view-state reasoning as
  // sortOption/filterPriorities/filterEfforts above — RecipeSortFilterSheet is
  // the recipe box's counterpart to Today's SortFilterSheet. 'default' keeps
  // the box's original loved-first order, and lovedOnly off keeps
  // every recipe visible, so an install that predates this reads unchanged.
  recipeSortOption: RecipeSortOption;
  recipeLovedOnly: boolean;
  // The Projects screen's order ('manual' by default, the hand-dragged one),
  // chosen in its "..." menu. Kept across launches like the recipe box's.
  projectSortOption: ProjectSortOption;
  // One summary notification each morning. Off by default — an app that
  // starts notifying you daily because you installed it is the reason people
  // turn notifications off wholesale.
  dailyAgendaEnabled: boolean;
  dailyAgendaTime: string; // "HH:MM"
  // Read the agenda out loud when its notification is tapped. Off by default,
  // and more firmly than the row above it: sound starting on its own from a
  // tap is a bigger thing to do unasked than a notification is, so this is a
  // deliberate second answer rather than something dailyAgendaEnabled implies.
  dailyAgendaSpoken: boolean;
  // The backstop for a trip left running — one notification, two hours after
  // it started, in case the persistent trip bar isn't enough because the app
  // isn't open to show it. Off by default, same reasoning as dailyAgendaEnabled.
  tripReminderEnabled: boolean;
  // Whether iOS may run the app's maintenance passes while it's closed — the
  // generators, the notification top-up and the widget snapshot. On by default,
  // because it changes *when* already-opted-into work happens rather than
  // whether it happens: every generator behind it has its own switch, and all
  // of this already runs unattended at launch. Off, the app is exactly what it
  // was before — everything waits for the next time it's opened.
  backgroundRefreshEnabled: boolean;
  // Lives in the device keychain, not the settings table — see
  // src/utils/secureApiKey.ts. It's held here in memory like any other setting,
  // but it arrives a tick late: initialize() is synchronous and the keychain
  // isn't, so initializeSecrets() fills it in (and migrates the old plaintext
  // row) right after. Everything that reads it already treats '' as "AI is off".
  anthropicApiKey: string;
  /**
   * Keys for the two barcode sources that need one. Both optional, and both
   * simply drop their source out of the lookup chain when absent — which is the
   * state every install starts in, since Open Food Facts needs no key and is
   * what makes scanning work out of the box.
   *
   * FoodData Central is free but keyed, so it ranks first when present: a
   * government dataset of US branded foods is a better first answer than a
   * crowd-maintained one where both know a product. Go-UPC is paid and ranks
   * last, after both free sources have said they don't know.
   */
  fdcApiKey: string;
  goUpcApiKey: string;
  // Per-feature on/off + model choice for every place the app calls out to
  // Anthropic (see src/utils/aiFeatures.ts and src/services/aiSuggestions.ts).
  // Kept out of DEFAULT_SETTINGS/resetToDefaults for the same reason as
  // patchNotesQaStatus: it's an object, and String(value) doesn't round-trip
  // one. "Reset settings" also has no business quietly re-enabling a feature
  // someone turned off or changing which model they pay for.
  aiFeatureConfig: AiFeatureConfigMap;
  // Whether Apple's on-device model may answer the AI features it can carry
  // (src/utils/aiRouting.ts) when there's no Anthropic key. One switch rather
  // than a per-feature one, and deliberately not a value inside
  // aiFeatureConfig: that map's `model` is a picker labelled by Claude model
  // name, and a non-Claude sentinel in it would read as a lie in the UI and in
  // Settings search, which maps over the same list.
  //
  // Defaults on, for the same reason productLookupEnabled does: a suggestion
  // that needs a switch found before it can ever appear reads as a feature the
  // app doesn't have. It costs nothing to leave on — no key, no request, no
  // data leaving the device — so the switch is here for someone who'd rather
  // the app didn't run a model at all, not as a consent gate.
  onDeviceAiEnabled: boolean;
  // Face ID (or the device passcode) in front of the whole app. Both of these
  // stay out of DEFAULT_SETTINGS: "reset settings" must not be a way to turn
  // someone's lock off.
  appLockEnabled: boolean;
  appLockGraceSeconds: number; // how long backgrounded before it re-locks
  journalLockEnabled: boolean; // an extra Face ID before the journal and dreams are shown
  vacationMode: boolean;
  vacationStart: string | null;
  vacationEnd: string | null; // optional ISO date — vacation mode auto-turns-off once this passes
  /**
   * A day vacation mode is set to turn itself on, or null. Cleared once it has
   * fired and when vacation mode is switched on any other way, so it only ever
   * describes a vacation that hasn't started. `vacationEnd` may be set beside it
   * while the mode is still off: the pass that fires this hands it on.
   * See checkScheduledVacation in useTaskStore.
   */
  vacationScheduledStart: string | null;
  // When vacation mode last turned off (ISO instant). State, not a preference:
  // the morning check-in skips tasks whose day fell before it, since vacation
  // hid them and nobody could have done them. Null until a vacation has ended.
  vacationEndedAt: string | null;
  /**
   * The project whose away dates switched vacation mode on, or null when a
   * person did it themselves.
   *
   * The pass may only turn off what it turned on — same rule as
   * `dropGeneratedTask` versus an opt-out write, where the app's own tidying
   * never overwrites a decision somebody made. It is also how a manual switch
   * *off* mid-trip is detected: vacation mode being off while this still names
   * a project can only mean it was turned off since the pass armed it. See
   * checkAwayVacation in useTaskStore.
   */
  vacationDrivenBy: string | null;
  /**
   * The project whose away list is the one currently being shown, or null.
   *
   * `vacationDrivenBy` one feature over, with the same job and the same rule:
   * the pass may only switch back a list it switched to, and a mismatch
   * between this and `activeListId` is how a switch made by hand mid-trip is
   * detected. See checkAwayGroceryList in useGroceryStore.
   *
   * Not synced, because the list it points into is not: which trolley a device
   * is showing is that device's business (see `grocery_active_list` in
   * `syncTracking.ts`), and a pointer that outlived the value it points at
   * would have one phone switching another one's list back.
   */
  activeListDrivenBy: string | null;
  /**
   * Whether a trip's destination may be looked up and its forecast fetched.
   *
   * Its own switch, off by default, on `productLookupEnabled`'s precedent and
   * for its reason: both calls are keyless, so "no key, no traffic" is not the
   * privacy answer here the way it is for everything gated behind the user's
   * own Anthropic key. This one sends a place name the user typed to a third
   * party, which is a thing to opt into rather than a thing to discover.
   */
  destinationForecastEnabled: boolean;
  // How long a task with a closed time window sits in the Expired section
  // before sweepExpiredTasks deletes it. null = Never (keep forever, the old
  // `false`), 0 = Immediately (delete on window close, the old `true`), or a
  // positive day count as a grace period. See src/utils/expiredTaskGrace.ts —
  // still persisted under the 'autoRemoveExpiredTasks' settings key, so the
  // legacy 'true'/'false' values migrate on read rather than needing a new one.
  autoRemoveExpiredTasks: ExpiredTaskGraceDays;
  /**
   * Whether a project marks itself complete once every task in it is done.
   *
   * It used to *archive* instead, under the key it is still persisted beneath
   * (see initialize's read-time migration). That predated Project.completed and
   * disagreed with every affordance a person taps for the same moment, all of
   * which mark the project completed — so with the setting on, a finished
   * project skipped the Completed list entirely. Archiving stays a separate,
   * later decision, the same as it is for a project finished by hand.
   */
  autoCompleteProjectsOnDone: boolean;
  /**
   * Whether the date picker speaks up when you go to push a task you've already
   * pushed postponeCheckThreshold times. See src/utils/postpone.ts.
   *
   * Defaults ON, unlike most opt-in features here, and the `!== 'false'` read
   * below is what makes an install that predates it start switched on. It earns
   * that: it can't say anything until the user has pushed the same task three
   * times, it only ever appears in a sheet they opened deliberately, and it
   * never blocks the reschedule. Defaulting it off would mean nobody met it.
   */
  postponeCheckEnabled: boolean;
  /** How many pushes before it says something. */
  postponeCheckThreshold: number;
  /**
   * Days a task set to wait for a lighter day may wait before it shows up
   * whatever the day holds. See src/utils/slotIn.ts.
   */
  slotInMaxWaitDays: number;
  /**
   * Focus sessions — the run of work stretches and breaks a queue of tasks is
   * turned into (see src/utils/focusPlan.ts). Defaults are a classic pomodoro;
   * `focusSettings.ts` says why each one is what it is.
   */
  // Longest a single work stretch runs. A task estimated longer is split into
  // equal parts, so "2 hours" becomes several stretches with breaks between
  // them rather than one two-hour block wearing a countdown.
  focusWorkCapMinutes: number;
  // The stretch a task with no estimate at all gets.
  focusDefaultWorkMinutes: number;
  // Break after this many tasks are finished. null = don't count tasks.
  focusRestAfterTasks: number | null;
  // Break after this much work has accumulated. null = don't count minutes.
  // Both triggers run at once and whichever fires first inserts the break;
  // with both off the plan holds no breaks, which is a legitimate ask.
  focusRestAfterMinutes: number | null;
  focusRestMinutes: number;
  // Every Nth break is a long one. null = every break is a short one.
  focusLongRestEvery: number | null;
  focusLongRestMinutes: number;
  // Block the apps chosen in Settings for as long as a focus session is
  // actually running (iOS Screen Time — see src/utils/focusShield.ts).
  //
  // Ships off, like every other feature here that wants an OS permission the
  // app doesn't already hold: turning it on is what triggers the authorization
  // sheet, and blocking somebody out of their own apps is not a thing to start
  // doing unasked. Which apps is not stored here — the picked set lives in the
  // App Group as opaque tokens, because iOS never tells the app what they are.
  focusShieldEnabled: boolean;
  // Block those same apps for a while when a task is failed — a positive task
  // left undone past its cutoff, or a slip logged against a negative one. See
  // src/utils/penaltyShield.ts for what counts as failing.
  //
  // Ships off for the reason the focus shield does, with one more on top of
  // it: this is the only feature in the app that does something to somebody
  // because they fell short, so it has to be asked for rather than discovered.
  // Which apps is not a separate choice — the native side stores one selection
  // and the focus shield already names it, so this blocks the same set rather
  // than pretending to a second one it has nowhere to keep.
  penaltyShieldEnabled: boolean;
  // Deny deleting apps for as long as any block is up (Screen Time's
  // `denyAppRemoval`, device-wide). Off by default: it is strict and it reaches
  // every app, not only the blocked ones. Written by the arbiter on each
  // reconcile (src/utils/appShield.ts), so the block, not this flag, decides when.
  blockAppRemoval: boolean;
  // Coins for completing tasks, lost for misses and slips, spent on rewards
  // you define (src/utils/rewards.ts). Off by default and asked for on the
  // Rewards screen: a score is a thing this app otherwise refuses to keep, so
  // nobody should find one running that they didn't switch on.
  rewardsEnabled: boolean;
  // The reward you're saving for, shown as progress on the Rewards screen's
  // balance card. A reward id, or null. One goal rather than a flag per reward
  // because "saving for" means picking one thing over the others.
  rewardGoalId: string | null;
  // How the goal is saved for: the share of every coin earned set aside for it,
  // and since when (see src/utils/rewardSavings.ts). Null, or a plan for some
  // other reward, means no savings: the whole balance counts toward the goal.
  rewardGoalPlan: GoalPlan | null;
  // The list project whose items can be priced as rewards (your wish list).
  // A project id, or null for none. One list, chosen on the Rewards screen.
  rewardListProjectId: string | null;
  // How many bounties can be posted at once (see "Bounties" in
  // src/utils/rewards.ts). Few on purpose: a bounty on every task is just a
  // bigger base rate.
  bountyLimit: number;
  // What you'd spend on rewards in a week, in minor units (cents), or null for
  // unset. Divides the weekly earning rate into the coins-per-dollar exchange
  // rate that prices dollar-priced rewards (see `coinsPerDollar` in
  // src/utils/rewards.ts).
  rewardWeeklyBudgetMinor: number | null;
  // Sales tax rate in percent, added to a taxable dollar-priced reward. Null
  // is unset: nothing is taxed. See `priceWithTax` in src/utils/rewards.ts.
  rewardSalesTaxPercent: number | null;
  // Keep those same apps blocked while a task marked as a gate is outstanding.
  // The other direction from the penalty: not what failing costs afterwards,
  // but what has to happen before the apps unblock at all. See
  // src/utils/appGate.ts, including why this can't lock anybody out.
  //
  // Its own switch rather than riding on the penalty's, because wanting one is
  // no reason to want the other: a consequence you serve and a precondition you
  // clear are different bargains to make with yourself.
  gateShieldEnabled: boolean;
  // When the current penalty block runs out, or null when none is being
  // served. An instant rather than a duration because it has to survive the app
  // being killed and mean the same thing on the way back, and in settings
  // rather than on a task because several failures fold into one block (see
  // extendShieldUntil) and the block outlives the row that bought it.
  penaltyShieldUntil: string | null;
  // What earned the block being served — a task's title — or null when none is.
  // Kept beside the instant rather than derived: the row that caused it may be
  // completed, edited or gone by the time the shield screen asks, and a block
  // that cannot say what it was for is the thing the screen exists to fix.
  penaltyShieldReason: string | null;
  // How long completed tasks are kept before a startup purge deletes them.
  // null = forever, and forever is the default: nothing about an existing
  // install changes until the user picks a window in Settings. See
  // src/utils/retention.ts for what a purge may take.
  completedRetentionDays: RetentionDays;
  // Pre-fills the Remind Me field when a task is given a specific clock time
  // (its `windowStart`) — see TaskEditor's `applyDefaultReminderLead`. null =
  // off, the default, so an existing install gets no reminders it didn't ask
  // for. Deliberately doesn't engage for a bare due date or a time-of-day
  // segment (morning/afternoon/evening): neither pins down an actual clock
  // time, and "30 minutes before the day reset" is not a useful reminder.
  defaultReminderLeadMinutes: number | null;
  hideCategories: boolean; // Today's "Hide categories" display option, in Sort & Filter
  hideGroceryRecipeNames: boolean; // the "For “recipe”" line under a grocery row
  /**
   * Trims quick add's chip toolbar and the task editor's open-by-default rows
   * down to Date / Time of day / Repeat. Rendering only — see
   * `src/utils/simpleTaskForm.ts` for what it does and doesn't touch. Off by
   * default: it's a preference, not a fix, so an install that upgrades into it
   * sees exactly the form it had.
   */
  simpleTaskForm: boolean;
  /**
   * Simplified mode — takes the app down to an ordinary todo/kitchen app by
   * hiding roughly thirty capabilities at once (chains, quotas, focus
   * sessions, barcode scanning, product variants, …). Rendering only, and a
   * feature already in use is never taken away; `src/utils/simpleMode.ts`
   * holds the list and both rules.
   *
   * Off by default, same call `simpleTaskForm` and `hideHelpText` make: an
   * install that upgrades into it sees the app it already had.
   *
   * Distinct from `simpleTaskForm`, which only *demotes* rows within the two
   * task forms and hides nothing. They compose — this one removes a row
   * outright, that one decides whether a surviving row starts on show.
   */
  simpleMode: boolean;
  /**
   * Hides the explanatory line under Settings rows/sections and the one-liner
   * inside an expanded editor field (CollapsibleField/EditorRow's `hint`) —
   * everywhere a control already says its own name and the text underneath is
   * only elaborating. Off by default: an install that upgrades into this sees
   * exactly the hints it already had.
   */
  hideHelpText: boolean;
  /**
   * Whether the app is being used through iPhone Mirroring on a Mac, where a
   * pointer stands in for a finger and the phone can't be shaken. On, every
   * swipeable row shows its swipe actions as buttons (SwipeActionButtons),
   * the UndoBar offers every undoable action rather than only the destructive
   * ones (shake-to-undo, the route to the rest, is out of reach), and Return
   * on a task title (quick add, the editor, a row's rename) accepts the
   * suggestion found in it, and the hardware-keyboard shortcuts in
   * `keyShortcuts.ts` are on (`useKeyShortcuts`). Off by default and device-local: it describes how
   * this phone is being held, not a preference another device should inherit.
   */
  mirroringMode: boolean;
  /**
   * Today's layout on a wide window (`TodayWideLayout`). Device-local, like
   * `tabRoutes`: it describes how this window is laid out, and a Mac on a desk and
   * an iPad on a lap are different shapes.
   */
  todayWideLayout: TodayWideLayout;
  /**
   * How each card at the top of Today shows: a chip in the glance strip that opens
   * it, the card always open, or not at all (`GlanceMode`). Device-local, for
   * `todayWideLayout`'s reason: it is how this screen is laid out, and a phone and
   * an iPad may want different amounts above the first task.
   */
  todayGlanceModes: GlanceModes;
  /**
   * Work mode (`src/utils/workMode.ts`): narrows every task list on this device to the
   * categories and projects picked, and stops reminders for the rest. Device-local and
   * deliberately absent from `SYNCED_SETTING_KEYS`: "this machine is for work" is a fact
   * about the machine, and syncing it would hide the phone's tasks too. Replaced as a
   * whole on every change, so a shallow-equality read sees the new identity.
   */
  workMode: WorkMode;
  /**
   * The id of the Biostats tile the chip says ("limit-sodium", "health-steps"), or
   * null to let the chip pick by urgency (`biostatsCollapsed`). Set by a long press
   * on a tile. Device-local, with `todayGlanceModes`: it is how this screen's chip is
   * laid out.
   */
  biostatsChipPin: string | null;
  /**
   * Whether the sidebar is folded to its icon rail (`SIDEBAR_RAIL_WIDTH`) instead
   * of its full width. Only means anything while a sidebar shows. Device-local,
   * for `todayWideLayout`'s reason.
   */
  sidebarCollapsed: boolean;
  /**
   * The widths a dragged edge sets on a wide window (`PaneDivider`): the open
   * sidebar, the list pane beside an open page, and the task pane beside
   * Today's board. Null until dragged, and after a double-click resets one,
   * meaning the window decides (`WidePrefs`, `frameWidth.ts`). Stored as
   * dragged and clamped where it is used, so a window resized afterwards
   * squeezes the pane rather than the page. Device-local, for
   * `sidebarCollapsed`'s reason: a width picked for a monitor is wrong on an iPad.
   */
  sidebarWidth: number | null;
  listPaneWidth: number | null;
  boardPaneWidth: number | null;
  /**
   * Whether a tip may surface itself as a banner on a hub screen (`TipHost`).
   * Off means the app never volunteers one; the Tips screen still lists every
   * one of them, since turning off interruptions isn't the same as saying you
   * don't want the documentation.
   *
   * Deliberately not folded into `hideHelpText` above, which is about the line
   * *under a control you are already looking at*. Someone who finds those
   * redundant hasn't thereby said they know the app has a meal plan.
   */
  tipsEnabled: boolean;
  /**
   * The first-run questions were answered or skipped on this device
   * (`src/utils/firstRun.ts`). Progress rather than a preference, so a settings
   * reset leaves it alone, and not synced: it is a fact about this install.
   */
  firstRunDone: boolean;
  /**
   * Tip ids already dismissed or marked read. Progress rather than a
   * preference, so it stays out of DEFAULT_SETTINGS/resetToDefaults for the
   * same reason patchNotesQaStatus does: "reset settings" replaying sixty tips
   * at someone is not what they asked for. `resetTips` is the explicit way
   * back, and it lives on the Tips screen where its effect is visible.
   */
  seenTips: string[];
  /**
   * The tip last put on screen, and the logical day it happened on. This is
   * the whole of the once-a-day rate limit — see `chooseTip` in
   * src/utils/tips.ts for why the limit is app-wide rather than per screen.
   */
  lastTipShown: LastTipShown | null;
  // Live Activity (Lock Screen / Dynamic Island) for a running task timer or
  // recipe cook/prep timer — see src/utils/liveActivity.ts. iOS 17+ only, a
  // no-op everywhere else. Defaults on, like hapticsEnabled/shakeToUndoEnabled
  // above, so an install that predates the setting keeps the behavior it
  // already had once this ships.
  timerLiveActivity: boolean;
  // Same idea as timerLiveActivity, for an active shopping trip
  // (tripShopId/tripStartedAt in useGroceryStore.ts) — see
  // src/utils/tripLiveActivity.ts. iOS 17+ only, defaults on.
  tripLiveActivity: boolean;
  // Same idea again, for the next "Leave for X" event (a live travel task) —
  // see src/utils/leaveLiveActivity.ts. Rides on travelTasks: nothing starts
  // while that is off. iOS 17+ only, defaults on.
  leaveLiveActivity: boolean;
  // The in-app counterpart: a dismissible banner in the last 30 minutes before
  // leaving, since the Live Activity doesn't show while the app is open — see
  // src/utils/leaveBanner.ts. Rides on travelTasks. Device-local, defaults on.
  leaveBanner: boolean;
  // How long before leaving that activity may start. Device-local, like the
  // switch above. Clamped by clampLeaveWindowMinutes.
  leaveWindowMinutes: number;
  // The countdown to the next repeating alarm, with a Skip today button — see
  // src/utils/alarmLiveActivity.ts. Device-local like the others (alarms are
  // device-only). iOS 17+ only, defaults on.
  alarmLiveActivity: boolean;
  // Same idea again, for the focus session in flight (useFocusStore.ts) — see
  // src/utils/focusLiveActivity.ts. iOS 17+ only, defaults on.
  focusLiveActivity: boolean;
  // Hides the countdown clock everywhere a focus session shows one — the big
  // clock and progress bar in FocusSessionSheet, the strip on Today
  // (FocusBar), and the Lock Screen / Dynamic Island Live Activity. The step
  // still runs on the same clock underneath (the chime, the over-run, "step 3
  // of 9") — this only stops a number from being the thing on screen, for
  // someone who finds watching a countdown add pressure to the work rather
  // than help it. Off by default, like every other display preference here.
  focusHideTimers: boolean;
  // Master switch for breaks in a focus session. Off keeps the trigger and length
  // values stored but plans none, so turning it back on restores them. On by default.
  focusBreaksEnabled: boolean;
  // Whether the app shows the groceries / recipes / meal plan trio at all —
  // one switch for all three because they aren't separable: a meal plan entry
  // points at a recipe by id, and a recipe reaches the grocery catalog by
  // nameKey (RecipeToListSheet, scoreRecipeAgainstCatalog, classifyPlanned).
  // Two of the three switched off individually would leave the third half
  // working, which is the state this setting exists to prevent.
  //
  // It hides UI and suppresses background behaviour; it never deletes a row or
  // rewrites another setting. Everything downstream — mealsOnToday, the meal
  // plan nudge, the grocery leg of the Reminders import, the three kitchen AI
  // features — is gated by *reading* this alongside its own setting, so
  // turning the area back on restores exactly what was there. Writing those
  // settings off instead would quietly destroy the user's configuration of a
  // feature they only meant to put away.
  //
  // Defaults on, read `!== 'false'` like hapticsEnabled, so an existing
  // install is unchanged. Deliberately kept out of DEFAULT_SETTINGS — see the
  // note there.
  kitchenEnabled: boolean;
  mealsOnToday: MealsOnToday;
  // Which units recipe and grocery amounts are *shown* in — see
  // src/utils/unitConvert.ts. Display only: the quantity stored on the recipe
  // or the grocery row is never rewritten, and an editable field always shows
  // what's stored. Defaults to 'asWritten', so an install upgrading into this
  // reads exactly as it did.
  unitSystem: UnitSystem;
  // How big cook mode draws the step's sentence. Changed from cook mode's own
  // header, since that is where someone propping up a phone notices it.
  cookTextSize: CookTextSize;
  // How many people a planned recipe usually feeds (#2910), which planMeal
  // turns into the new meal's starting scale through the recipe's own servings
  // (see householdScale in src/utils/recipeScale.ts). 0 means not set, and is
  // the default, so a meal keeps starting as written until somebody says
  // otherwise. A starting point only: every meal's own servings stepper still
  // changes it, and nothing already planned is touched when this changes.
  householdServings: number;
  // The symbol grocery prices are shown with. Cosmetic and nothing else: every
  // price is stored as minor units of whatever the user shops in, and there is
  // no second currency and no conversion — see src/utils/groceryPrice.ts. A
  // fixed short list rather than free text or a locale lookup, because the
  // point is to render a number correctly, not to know about money.
  currencySymbol: string;
  // The meal-task generator's on/off, covering every meal of every day — see
  // mealSlotsEnabled below for which meals, and src/utils/mealSlotTasks.ts for
  // what each task says.
  //
  // Still named for the cook tasks it was introduced for (#1402): the key is
  // kept rather than migrated, because renaming it would rewrite a preference
  // people have already set for nothing a person can see. Same call the rest of
  // the generators' keys make.
  mealCookTasks: boolean;
  // Which category a meal task files itself under, by name, or null for none.
  //
  // Worth a setting rather than a constant because of where an uncategorized
  // task actually renders: makeCategoryGroups puts loose tasks in a
  // header-less block at the *top* of Today, above every category section. For
  // anyone who files their tasks, cook tasks left uncategorized would pile up
  // exactly where the old meals block used to sit — which is the thing this
  // whole change is undoing. Naming a category moves them into the day.
  //
  // Applied when the task is created and never re-applied: filing it somewhere
  // else afterwards is the user's call, and reconciling only ever rewrites the
  // three fields the meal owns. Stored by name, like Task.category and
  // newTaskDefaults.category; a name that no longer exists resolves to no
  // category, same as any other stale category reference here.
  mealCookTaskCategory: string | null;
  /**
   * Which meals of the day get a task — the set `checkMealSlotTasks` lays down
   * one row each morning for. Empty is a valid answer and means "none".
   *
   * This is what turned cook tasks from a projection of the *meal plan* into a
   * projection of the *day*: a cook task could only exist where a meal already
   * did, so the slot you hadn't answered was the one the list said nothing
   * about. Naming the meals you actually eat is the only thing the app can't
   * work out for itself — it knows what you planned, never what you skip.
   *
   * Snack is off by default and the other three are on: a day isn't
   * incomplete for want of one — the same call MEAL_PLAN_NUDGE_SLOTS makes
   * when it counts a day out of three.
   */
  mealSlotsEnabled: MealSlot[];
  /**
   * The last day `checkMealSlotTasks` has written meal tasks through, or null
   * for "never run".
   *
   * **A high-water mark, and it is this generator's entire opt-out.** Its source
   * id names a square on the calendar rather than a row, so there is nowhere to
   * write a per-source "no" the way a meal, a grocery item or a leftover carries
   * one — and a growing (kind, sourceId) suppression record is the shape
   * generatedTasks.ts forbids, because nothing prunes it.
   *
   * A mark solves it with one string. The pass only ever writes days *after*
   * the mark, so a day it has covered is never revisited: delete next
   * Thursday's lunch task and it stays deleted, because Thursday is behind the
   * mark. It also means each launch does one day's work rather than
   * re-deciding the whole window — the mark advances to the far end of the
   * horizon on the first run, then by a day at a time.
   *
   * **Deliberately never rewound.** Rewinding is the one thing that would
   * resurrect a row the user deleted, which is why turning a meal *on* backfills
   * only that meal's slots (`backfillMealSlotTasks`) instead of clearing this
   * and letting the pass rewrite the window.
   */
  mealSlotTasksWrittenThroughDayKey: string | null;
  /**
   * A remembered time estimate per meal-slot chain step type, keyed by the
   * step's own id (`${slot}-${key}`, e.g. `breakfast-choose`) — see
   * `activeMealSlotStepId` in `src/utils/mealSlotTasks.ts`. Choosing and
   * eating a given meal take about the same time every day, so once the
   * backfill wizard has been told how long "Choose breakfast" takes, every
   * later "Choose breakfast" is created already carrying that value instead
   * of asking again; only a recipe-backed "Make X" step has its own evidence
   * (the recipe's time) and never reads this map.
   *
   * Learned data, not a preference — kept out of DEFAULT_SETTINGS/
   * resetToDefaults for the same reason as patchNotesQaStatus.
   */
  mealSlotStepEstimates: Record<string, number>;
  // Whether marking a meal cooked opens the post-cook sheet at all — see
  // CookRecap. Defaults on, and the sheet is already gated section by section
  // on having something to ask (a rating it hasn't got, a fridge that could
  // gain a container, pantry lines it can name), so this is the switch for
  // someone who wants a tick to be only a tick.
  cookRecapEnabled: boolean;
  // Whether that sheet's restock half appears: the ingredients this meal used
  // that aren't on the list, and the button that adds them — see CookRecap and
  // restockRows. Defaults on: it is already gated on the app being able to name
  // known items missing from the list (see #1481), so this is a toggle for
  // someone who never shops from a recipe, not a fix for a bad default.
  restockOfferEnabled: boolean;
  // Meals that skip that sheet's "Anything left over?" row ("Don't ask again"):
  // recipe ids, and titles for a meal with no recipe. See leftoverOptOut.ts.
  leftoverPromptOptOuts: string[];
  // Whether marking an item "Running low" by hand also puts it on the grocery list.
  // Defaults on, which is how the mark has always behaved; off makes it a note
  // about the pantry only. The supply sweep and a purchase ignore it, since a
  // supply running low is a request to reorder. See `setRunningLow`.
  runningLowAddsToList: boolean;
  // Whether a scanned barcode may be looked up against Open Food Facts to find
  // out what it is — see src/services/productLookup.ts.
  //
  // **The one setting in the app that governs sending data to a service the
  // user has no account with.** Every other network feature here runs on an
  // Anthropic key they pasted themselves, so "no key, no traffic" has always
  // been the whole privacy answer; a barcode lookup needs no key, so it needs
  // a switch instead. What leaves the device is one barcode at a time, with no
  // identifier attached and nothing about the rest of the list, but a barcode
  // is still a thing you bought, and that's worth being able to decline.
  //
  // Defaults on, because a scanner that can't identify anything until someone
  // finds a switch is a scanner that reads as broken. Cached answers are still
  // used while it's off — those were already paid for, and re-asking is
  // exactly what the switch refuses.
  productLookupEnabled: boolean;
  // Whether a grocery item with a use-by date gets a "Use up X" task a few days
  // before it. Off by default and deliberately so: this is the one feature here
  // that can put rows on a task list off the back of a shopping trip, and a
  // task list that fills itself with food is the one people would turn off
  // altogether. Nothing is backfilled when it goes on, either — only trips
  // finished and dates set from then on spawn anything. The per-item override
  // and the rules for which items qualify live in src/utils/groceryExpiry.ts.
  groceryUseUpTasks: boolean;
  // How many days before the use-by date the task falls due. See
  // GROCERY_USE_UP_LEAD_DAYS_DEFAULT for why one and not zero.
  groceryUseUpLeadDays: number;
  // Which category a use-up task files itself under, by name, or null for none
  // — the same setting mealCookTaskCategory is, for the same reason: loose
  // tasks render above every category section on Today, which is not where
  // food belongs. Applied when the task is created and never re-applied.
  groceryUseUpTaskCategory: string | null;
  // Whether a leftover about to go bad gets a "Use up X" task. On by default
  // — unlike groceryUseUpTasks, this one has no lead-time gap between logging
  // a leftover and it mattering, so it's meant to be automatic: the trigger
  // is needsAttention() itself (soon/due/over while still live), not a
  // separate lead-days setting. The per-leftover override and the rules for
  // which leftovers qualify live in src/utils/leftoverTasks.ts.
  leftoverUseUpTasks: boolean;
  // Which category a leftover's use-up task files itself under, by name, or
  // null for none — same setting as groceryUseUpTaskCategory, for the same
  // reason: loose tasks render above every category section on Today.
  leftoverUseUpTaskCategory: string | null;
  // The shared ceiling grocery and leftover use-up tasks draw from together
  // (#1675) — null (the default) is unlimited. The two generators are
  // independent producers of the same kind of row, so a well-stocked kitchen
  // with both on can put an unbounded pile of "Use up X" tasks on the list at
  // once; this caps the pile without turning either generator off. A source
  // that's declined a slot isn't suppressed — see reconcileGeneratedTask's
  // useUpCap.
  useUpTaskCap: number | null;
  // Pulling tasks out of the Reminders app and into the Inbox — the app's voice
  // capture story, since Siri needs no app name to add a reminder. Off by
  // default and never inferred: importing *deletes* the reminder, so it only
  // ever runs against a list the user picked and confirmed by name and count.
  // That's what the third field is for — it holds the list the confirmation was
  // given for, so changing list re-asks rather than swallowing a fresh backlog.
  remindersImportEnabled: boolean;
  remindersImportListId: string | null;
  remindersImportConfirmedListId: string | null;
  // Whether an imported reminder is deleted from the Reminders app. On by
  // default, and on is the mode the whole feature was built around: the delete
  // is what stops a capture being imported twice. Off turns it into a one-way
  // mirror — the list keeps its contents, and a name index over the existing
  // tasks stands in for the delete (see remindersImport.ts). Kept per
  // destination because the two lists are used differently: a dictation inbox
  // wants emptying, a shared grocery list usually doesn't.
  remindersImportDelete: boolean;
  // A second Reminders list, drained into the grocery list instead of the
  // Inbox — which is what makes "Hey Siri, add milk to my Groceries list"
  // land somewhere useful. Must never be the same list as the one above; the
  // picker enforces that (see reminderListOptions' excludeId).
  groceryImportEnabled: boolean;
  groceryImportListId: string | null;
  groceryImportConfirmedListId: string | null;
  /** remindersImportDelete's twin, for the grocery list. Same default, same rules. */
  groceryImportDelete: boolean;
  // Whether that grocery list is a two-way mirror rather than an inbox: rows
  // added here are written back as reminders, checking off either side checks
  // off the other, and a delete on either side removes the other. Off by
  // default, and it *replaces* the one-way drain for that list rather than
  // running alongside it — see drainTargets in remindersImportSync.ts.
  //
  // Mutually exclusive with groceryImportDelete, which the setter enforces
  // rather than leaving to the UI: the reminder is the mirror, so deleting it
  // the moment it's read leaves nothing to mirror and every row would be
  // written back out on the next pass, for ever.
  groceryImportTwoWay: boolean;
  // Whether a reminder that was checked off in Reminders and then deleted is
  // recorded as bought without asking (`reminderRemovals.ts`). On by default,
  // since checking an item off is the signal; turn it off to have the
  // "Cleared in Reminders" card ask about every removal. Only rows that
  // were in the cart count; a row deleted unchecked is still asked about.
  // Device-local, like the rest of the `groceryImport*` family.
  groceryImportAutoBought: boolean;
  // Whether the schedule an import parses out of a reminder — its due date,
  // repeat, and alarm — waits on the Inbox row as a suggestion the user taps
  // to accept, or is simply applied. On by default: applying is what takes a
  // capture out of the Inbox and onto Today, and a voice note nobody has read
  // yet is exactly the thing that should not schedule itself.
  remindersImportReview: boolean;
  // Any number of further Reminders lists, each filed somewhere of its own —
  // "add grilled cheese to my Food list", "add the sourdough book to my Wish
  // List". One JSON row holding a list rather than four flat keys per
  // destination, because this is an open set the user builds: see
  // ReminderCapture, and utils/reminderCaptures.ts for every rule about them.
  //
  // They are all *task* destinations. A dictated title is a complete record for
  // a task and for a grocery row and for nothing else here, which is why the
  // food arm stamps Task.logMealSlot and lets the tick raise the food log's own
  // prompt rather than writing a FoodLogEntry nobody has confirmed.
  reminderCaptures: ReminderCapture[];
  // Reading the device calendar, so the app knows what else is on a day. Off by
  // default and never inferred: turning it on prompts for calendar access,
  // which nothing else in the app has ever asked for.
  //
  // "Google Calendar" is what most people mean by this, and a Google account
  // added under iOS Settings › Calendar › Accounts is exactly what these ids
  // point at — but they're plain EventKit calendars and the app never checks
  // which service is behind one. See #1495.
  //
  // Read-only: nothing writes an event. The two fields are separate because
  // they fail differently — a calendar that's been deleted from the device
  // leaves its id here harmlessly, while the switch is the user's answer about
  // the feature as a whole and shouldn't be flipped by a calendar going away.
  calendarReadEnabled: boolean;
  calendarIds: string[];
  // A subset of calendarIds to leave out of the read while vacationMode is
  // on — a work calendar you want gone for the trip without un-picking it
  // for good. Ignored entirely while vacation mode is off, so turning
  // vacation off hands every calendar straight back with nothing to redo.
  vacationHiddenCalendarIds: string[];
  // A color the person picked for a calendar, keyed by EventKit calendar id,
  // used in place of the color the device gives it (src/utils/calendarColors.ts).
  // Device-only like `calendarIds`, since the ids name calendars on one phone.
  calendarColors: Record<string, string>;
  // On call (src/utils/onCall.ts): an event is on call when its calendar is in
  // `onCallCalendarIds` or its title holds one of `onCallWords`, and either alone
  // is enough. Both stay empty until the user sets one, which is what leaves the
  // feature off. The ids are EventKit's, so like `calendarIds` they stay on the
  // device (not synced, not in a backup restored onto another phone); a calendar
  // here that isn't also in `calendarIds` is never read, so the Settings row only
  // offers the read ones.
  onCallCalendarIds: string[];
  onCallWords: string[];
  // Which category the day's events file under on Today, by name — the fourth
  // instance of the "File them under" setting the three generated-task kinds
  // already have (see mealCookTaskCategory), and the whole of how events reach
  // the list (#1571). Events used to be a fixed strip above it; as rows in a
  // category they inherit that section's position, its collapse and its focus,
  // so none of that had to be built for them.
  //
  // Stored by name like every other category reference here. It is *not*
  // nullable-means-off: null means the category hasn't been chosen yet, and
  // `ensureCalendarEventCategory` fills it in with a real, renameable category
  // the first time the read is turned on. Nothing shows events when it's null,
  // which is also what happens if the user deletes the category — a section
  // that doesn't exist has nowhere to put them, and picking another (or
  // re-creating it by name) brings them straight back.
  calendarEventCategory: string | null;
  // Which category sections on Today are folded shut, by name. Persisted, and
  // that's the change: this used to be a `useState` in TodayScreen alongside
  // the focus filter, so a category collapsed to get it out of the way was
  // back open on the next cold start. A collapse is a preference about the
  // shape of the list — unlike focus, which is a momentary "just this one for
  // a minute" and stays session-only.
  //
  // Names, so it needs what every other name reference here needs: a rename
  // carries the collapse with it and a delete drops it (see renameCategory /
  // deleteCategory in useTaskStore). Anything those two miss — a restored
  // backup naming categories this device never had — is inert rather than
  // wrong: a name with no category behind it has no header to fold, so it
  // costs a string until that name exists again, which is when the user would
  // want it honoured anyway.
  collapsedCategories: string[];
  // Which meal-type sections the recipe box's "Group" view has folded shut —
  // the recipe-box counterpart of `collapsedCategories` above, same reasoning
  // for persisting it (a collapse is a preference about the shape of the
  // list, not a momentary thing to forget on cold start). Keyed by
  // `recipeSectionKey()` (a RecipeMealType, or `'untagged'`) rather than a
  // display title, since — unlike a task category — that set is fixed by the
  // type and never renamed, so there's nothing to reconcile against on load
  // the way `collapsedCategories` has to be.
  collapsedRecipeSections: string[];
  // Which grocery list groups — aisles, or recipes when grouped that way —
  // are folded shut. Same reasoning as `collapsedCategories` (a collapse is a
  // preference about the shape of the list) and the same key shape as the
  // list's own `ListRow` headers (`aisle:<name>` / `recipe:<id | 'none'>`),
  // so a rename or delete has one string to reconcile rather than a second
  // encoding of "which group". Aisle renames/deletes are reconciled the way
  // `renameCategory`/`deleteCategory` reconcile `collapsedCategories` — see
  // `renameAisle`/`deleteAisle` in useGroceryStore. A deleted recipe's key is
  // left to go unused, same as an unused name in `collapsedCategories`.
  collapsedGroceryGroups: string[];
  // The last few queries run on the Search screen, newest first, offered back
  // while the field is empty. Device-local on purpose — see the note in
  // src/utils/recentSearches.ts for why this one isn't in SYNCED_SETTING_KEYS.
  recentSearches: string[];
  // How often each category, tag and project was chosen from quick add, which
  // orders its "#" and "+" keyboard chips. Device-local on purpose; see
  // src/utils/chipUses.ts.
  chipUses: ChipUses;
  // Whether a reminder landing inside a meeting gets pushed to the meeting's
  // end (#1491). A refinement of calendarReadEnabled, not a separate read —
  // it does nothing while that's off, and defaults on once it's turned on so
  // the behavior the issue asked for is what a fresh enable gets, with an
  // escape hatch for anyone who'd rather see the reminder fire where it was
  // set and dismiss it themselves.
  reminderMeetingNudgeEnabled: boolean;
  // Whether a person's own screen offers past calendar events whose title
  // mentions them as history (#2053). A refinement of calendarReadEnabled the
  // same way the row above is, and it exists as its own switch because it is a
  // genuinely new *read*: the window the app already holds is forward-looking,
  // and this fetches a quarter of the past on demand. Somebody who turned
  // calendar reading on to be told whether today has room did not thereby ask
  // for their past to be matched against their friends' names.
  //
  // Defaults on once calendar reading is, because it is a pull surface behind
  // two deliberate acts — see docs/arch/people.md — and shows nothing at all
  // until a name actually matches.
  calendarPeopleHistory: boolean;
  // Draw one block for an event several calendars carry (mergeCalendarEvents.ts).
  // Display only: nothing on any calendar changes. Defaults on, so a missing row
  // reads as on.
  mergeDuplicateEvents: boolean;
  // Which calendar a task's deadline is mirrored onto as an all-day event
  // (#1493), separate from `calendarIds` — those are what's *read*, this is
  // the one place the app *writes*. Null means the write is off: there is no
  // separate "deadline calendar enabled" boolean, because a calendar to
  // write into is exactly what turns the feature on — the per-task "Add to
  // calendar" toggle in the editor has nothing to offer without one, the
  // same way `calendarReadEnabled` follows `calendarIds` in `CalendarSettings`.
  deadlineCalendarId: string | null;
  // Which calendar a task's completion is logged onto as a silent,
  // point-in-time event, separate from `deadlineCalendarId` above. Not
  // because a different person reads it (unlike `mealCalendarId`) — it's the
  // same shape of setting for a different question: a deadline event answers
  // "when is this due" and a completion event answers "when did I finish
  // this", two different facts about a task that a user may want recorded on
  // either calendar, both, or neither. Null means off, same "the calendar to
  // write into is the switch" reasoning as `deadlineCalendarId`.
  completionCalendarId: string | null;
  // Which calendar the week's planned meals are mirrored onto as all-day
  // events (#1494). Null means off, and off is the default — same shape as
  // `deadlineCalendarId` above and for the same reason: a calendar to write
  // into is exactly what turns the feature on, so a second "meal calendar
  // enabled" boolean would only ever be able to disagree with it.
  //
  // Separate from `deadlineCalendarId` rather than one "write to" calendar
  // for the whole app, because the two answer to different people: a
  // deadline is yours, while the point of this one is the household who
  // shares it. Writing both into one calendar would put your work deadlines
  // on the family fridge.
  mealCalendarId: string | null;
  // Which device writes the calendar events an agent asks for over the MCP
  // server (src/utils/calendarRequestDrain.ts): a device id, or null for none.
  // Synced, so choosing this device switches whichever one held it off, and
  // the server can refuse a request nobody would write.
  calendarRequestDeviceId: string | null;
  // Which device judges Health rules (checkHealthTasks): a device id, or null
  // until the first phone that reads Health takes it. Synced, so one phone
  // judges and the other leaves its rules alone: HealthKit can't say whether
  // a reading holds the whole day, and a phone without the Watch's data reads
  // a partial step count as a shortfall.
  healthRulesDeviceId: string | null;
  // The calendar those events go into on this device. Device-local, like the
  // three above. Only read while `calendarRequestDeviceId` names this device.
  calendarRequestCalendarId: string | null;
  // Whether the events an agent asks for wait for a tap in the Inbox before
  // anything is written. Synced (see `SYNCED_SETTING_KEYS`). Off for anyone who
  // had a writer device before this existed, so nothing changes under them;
  // turned on the first time a device is chosen to write them.
  calendarRequestAsksFirst: boolean;

  // Whether this app may read Apple Health.
  //
  // A read switch beside `calendarReadEnabled` above and answering the same
  // question about a different framework: nothing is written, and the app only
  // ever looks. What it does *not* have is a permission field beside it, and
  // that is not an omission — HealthKit deliberately refuses to say whether a
  // read was allowed, so "you said no" and "there is nothing recorded" are one
  // state with no way back. This flag is therefore the user's whole answer
  // about the feature: off means nothing is read, on means the app asks and
  // renders whatever comes back, including nothing. See
  // `modules/todo-health-bridge/index.ts`.
  healthReadEnabled: boolean;

  // Whether this app may write anything to Health at all: a nutrient sample
  // when a task that opted in (Task.logHealthMetric) completes, and a
  // body-mass sample when somebody logs a weight on the Weight screen. A
  // separate switch from healthReadEnabled above on purpose: read and write are
  // two different permissions to give, asked for separately (see
  // `modules/todo-health-bridge/index.ts`), and someone who only wants the
  // steps row on Today has no reason to also be asked about writing anything.
  //
  // One switch covering both writes rather than one per type, because what it
  // answers is "may this app put samples in my Health record" — a question
  // asked once. Which *types* it may write is Health's own question, answered
  // in Health's own sheet and reported per type by
  // `healthWriteAuthorizationStatus`, so a second app-level switch would only
  // add a way to be refused twice for the same reason.
  healthWriteEnabled: boolean;

  /**
   * Whether the person has already been told that Health is refusing the meals
   * this app tries to write, with nothing having gone in since.
   *
   * Bookkeeping rather than a preference, which is why no screen offers it. A
   * refused write is invisible by construction: the food log entry saves either
   * way, so the only sign is a meal that never reaches Health. Somebody who
   * turned "Log to Health" on and never granted sharing in Health's own sheet
   * loses every meal silently, and Settings' nutrition-write row only helps a
   * person who already suspects something.
   *
   * So the notice fires once rather than per meal, and a successful write
   * clears this so a *later* breakage is surfaced again instead of being
   * swallowed by having complained once years ago.
   */
  healthFoodWriteRefusalSeen: boolean;

  /**
   * Whether saving a finished workout also writes it to Health as a strength
   * workout (docs/arch/health-data.md, "The fourth write"). Off by default, and
   * a second switch under `healthWriteEnabled` rather than riding it: an
   * install that already logs meals to Health must not start writing workouts
   * because the Workouts area was turned on. Both have to be on, and so does
   * `workoutsEnabled`, since the row is shown only inside that area. Device-local
   * like `healthWriteEnabled`: it answers what this phone may put in Health.
   */
  workoutHealthWrite: boolean;
  /**
   * Send each finished workout to a Google Sheet, through the Apps Script
   * web app at `workoutSheetUrl` (`src/services/workoutSheet.ts`). Off by
   * default and device-local: it says what this phone may send somewhere, and
   * the address is half the credential (the token is in the keychain).
   */
  workoutSheetEnabled: boolean;
  workoutSheetUrl: string;
  /**
   * `healthFoodWriteRefusalSeen` for workouts: the person has been told once
   * that Health is refusing the workouts this app writes, and nothing has gone
   * in since. Its own flag because workout sharing is allowed or refused apart
   * from nutrition, so one refusal must not swallow the other's notice.
   */
  healthWorkoutWriteRefusalSeen: boolean;

  // Whether a weight is shown and typed in kilograms or pounds.
  //
  // Its own setting rather than a read of `unitSystem`, which is the recipe
  // one: that carries 'asWritten', which means "however the recipe put it" and
  // has no answer for a number coming out of HealthKit. Kilograms by default
  // because that is what Health stores and what the bridge hands back, so it is
  // the answer that involves no conversion; the Weight screen puts the choice
  // in reach rather than burying it, since somebody who wants pounds wants them
  // immediately.
  weightUnit: WeightUnit;

  /**
   * Millilitres or fluid ounces, for the two places a volume of water is
   * stepped: the food log's own card and a task's "log to Health" amount.
   *
   * **Stored in ml either way**, the same split `weightUnit` keeps — this
   * decides what a stepper displays and steps in, never what `waterMl` holds.
   * A second conversion in a second place is how a figure lands wrong.
   *
   * A setting rather than the local state `TaskEditor` used to hold, because
   * the card is pressed several times a day and a preference that resets every
   * time the screen mounts is one nobody can actually have. Water is the one
   * nutrient worth this: nobody asks for a stepper in fluid ounces of sodium.
   */
  waterUnit: WaterUnit;

  /**
   * How many grams of alcohol the food log counts as one drink: 14 (US), 10
   * (Australia) or 8 (UK). Display only, like `waterUnit`: the log stores grams
   * of ethanol, so changing it re-reads every entry in the new size and
   * rewrites nothing. Apple Health is always told in US drinks.
   */
  standardDrinkGrams: number;

  /**
   * The Workouts area (docs/arch/workouts.md). Off by default, since a large
   * area nobody asked for is clutter; while off, its screen leaves the menu and
   * the tab bar. Kept out of DEFAULT_SETTINGS for kitchenEnabled's reason:
   * "reset appearance and formatting" is not a request to add or remove a
   * whole feature area.
   */
  workoutsEnabled: boolean;
  /**
   * The Writing area: Journal, Dreams and Notes (the `writing` hub). On by
   * default, read `!== 'false'` like kitchenEnabled, so an existing install is
   * unchanged. While off, the hub leaves the menu, the tab bar and the find
   * field, and the journal and dream reminders stand down (`WRITING_KINDS`,
   * their own switches kept as they were). Entries stay, search still finds
   * what was written, and the Journal section of Settings stays (the screens'
   * gear rows land on it). Kept out of DEFAULT_SETTINGS for
   * kitchenEnabled's reason.
   */
  writingEnabled: boolean;
  /**
   * Kilograms or pounds, for every weight the Workouts area shows and steps.
   * **Stored in kg either way**, the split `weightUnit` keeps: this decides
   * what a screen displays, never what a set's `weightKg` holds.
   */
  workoutUnit: WeightUnit;
  /**
   * Meters or feet, for every distance the Workouts area shows and steps (a carry,
   * a sled push). **Stored in meters either way**, the split `workoutUnit` keeps.
   */
  workoutDistanceUnit: DistanceUnit;
  /**
   * The body weight, in kilograms, a workout is stamped with when Apple Health
   * has no recent weigh-in (or reading it is off), typed by the person; null for
   * none. It feeds only the estimated bodyweight volume
   * (`WorkoutSession.bodyweightKg`, docs/arch/workouts.md, "Bodyweight volume,
   * as built") and nothing else. A weigh-in from Health outranks it.
   */
  workoutBodyweightKg: number | null;
  /** How a weight is typed for an exercise held in two dumbbells (`src/utils/dumbbellLoad.ts`). */
  dumbbellEntry: DumbbellEntry;
  /**
   * The gym a workout starts at before the phone's position says otherwise
   * (`startingGymId`, utils/gyms.ts). Null means the gym last used. Kept out of
   * DEFAULT_SETTINGS for `plateInventory`'s reason: it names a row the person
   * made, which a reset of appearance and formatting must not forget.
   */
  defaultGymId: string | null;
  /**
   * The program "my workout" and the Workouts screen's Start default to, when
   * several are in use (`currentProgram`, utils/workoutProgram.ts). Null means
   * none picked, which is also right with one program. A pointer that is read,
   * never trusted: an archived or deleted program is passed over. Kept out of
   * DEFAULT_SETTINGS for `defaultGymId`'s reason.
   */
  currentProgramId: string | null;
  /**
   * The bars and plates the person has, in kg, for working a load out as
   * plates. Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical
   * reason (an object can't round-trip through String()).
   */
  plateInventory: PlateInventory;
  /** The rest a set gets when its routine doesn't say, in seconds. */
  defaultRestSeconds: number;
  // The workout's Live Activity: the set you're on and the rest, on the Lock
  // Screen and in the Dynamic Island — see src/utils/workoutLiveActivity.ts.
  // timerLiveActivity's shape: iOS 17+ only, device-local, defaults on, and
  // shown only inside the Workouts area.
  workoutLiveActivity: boolean;
  // Start and end photos on an exercise's page, fetched from free-exercise-db
  // (src/utils/exerciseImages.ts). A request nobody made by a tap, so it has
  // its own switch and ships off, productLookupEnabled's reasoning inverted.
  exerciseImagesEnabled: boolean;

  /**
   * Which day facts the mood log may offer as pre-picked context tags
   * (`moodDayContext.ts`). Every one is off until turned on.
   */
  moodContextSources: MoodContextSources;
  /**
   * Calendar keyword -> mood tag rules ("therapy" picks Therapy). Kept out of
   * DEFAULT_SETTINGS for the reason eventRules is: String() can't round-trip
   * an array.
   */
  moodEventTags: MoodEventTag[];

  /**
   * Symptoms rated on a 0 to 10 slider in the mood check-in instead of a
   * Mild/Moderate/Severe tap (`pinnedSymptoms.ts`). Synced with the health
   * record (`HEALTH_SYNC_SETTING_KEYS`). Kept out of DEFAULT_SETTINGS for the
   * reason eventRules is: String() can't round-trip an array.
   */
  pinnedSymptoms: string[];

  /**
   * The start date and note a person gave a symptom as a whole
   * (`symptomDetails.ts`). Synced with the health record
   * (`HEALTH_SYNC_SETTING_KEYS`). Kept out of DEFAULT_SETTINGS for the reason
   * eventRules is: String() can't round-trip an array.
   */
  symptomDetails: SymptomDetail[];

  /**
   * A weight to reach, the rate to reach it at, and the weight it was set
   * from — see src/utils/weightGoal.ts. Null until somebody sets one, which is
   * the shipping state.
   *
   * **Here rather than in Apple Health because it is not a measurement.**
   * HealthKit has nowhere to put a goal, and the weights this is read against
   * stay Health's own. It derives nothing on its own: no task fires off it,
   * reaching it completes nothing, and nothing outside the Weight screen and
   * its sheet reads it.
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * nutritionTargets is: it's an object, and String(value) doesn't round-trip
   * one. Resetting settings must not silently discard somebody's goal anyway.
   */
  weightGoal: WeightGoal | null;

  /**
   * Hours asleep a day is read against on the Sleep screen, in minutes, or
   * null with no goal. Typed in, never proposed: see src/utils/sleepLog.ts.
   * It feeds nothing but that screen (no rule, no task), so changing it moves
   * a line on a chart and a count under it.
   */
  sleepGoalMinutes: number | null;
  /**
   * The maximum heart rate a workout's zones are shares of, typed by the
   * person, or null to use 220 minus the age from the calorie budget's year
   * of birth (src/utils/heartRateZones.ts, `resolveMaxHeartRate`). It
   * partitions what Health recorded and feeds nothing else: no rule, no task.
   */
  maxHeartRate: number | null;
  /** Words a journal day is read against, or null for no goal. */
  journalWordGoal: number | null;
  /** The person's own writing prompts, offered before the built-in ones. */
  journalCustomPrompts: string[];

  /**
   * A minutes-of-exercise threshold and a millilitre amount: on a day today's
   * `exerciseMinutes` reading clears the threshold, the Food log's water card
   * reads against `nutritionTargets.waterMl` plus this amount instead of the
   * stored target itself — see `src/utils/waterExerciseBoost.ts`. Null until
   * somebody sets one, which is the shipping state.
   *
   * Both numbers are typed in, same discipline `weightGoal` above keeps: the
   * app proposes neither the threshold nor the amount, and nothing here ever
   * writes into `nutritionTargets.waterMl` itself, so the stored target a
   * person set never silently drifts.
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * weightGoal is: it's an object, and String(value) doesn't round-trip one.
   */
  waterExerciseBoost: WaterExerciseBoost | null;

  /**
   * A baseline of active calories an ordinary day already involves: on a day
   * today's `activeEnergyKcal` reading runs past it, the Food log's calorie
   * total reads against `nutritionTargets.calorieKcal` plus the excess instead
   * of the stored target itself — see `src/utils/activeEnergyBoost.ts`. Null
   * until somebody sets one, which is the shipping state.
   *
   * The sibling of `waterExerciseBoost` above in every respect that matters:
   * the number is typed in, the app proposes it only behind a button somebody
   * presses, and nothing here ever writes into `nutritionTargets.calorieKcal`
   * itself.
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * weightGoal is: it's an object, and String(value) doesn't round-trip one.
   */
  activeEnergyBoost: ActiveEnergyBoost | null;

  /**
   * Grams of protein per pound (or kilogram) of the latest weigh-in, which
   * `syncProteinToWeight` keeps `nutritionTargets.proteinG` equal to — see
   * `src/utils/proteinPerWeight.ts`. Null until somebody turns it on, which is
   * the shipping state.
   *
   * Unlike the two boosts above this one does write the stored target, the way
   * the weight goal writes the calorie figure, and for the same reason: the
   * target has many readers and one of them (the MCP replica) cannot see a
   * weight at all.
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * weightGoal is: it's an object, and String(value) doesn't round-trip one.
   */
  proteinPerWeight: ProteinPerWeight | null;

  /**
   * Height, year of birth, sex and activity level: the inputs the calorie
   * estimate needs (src/utils/energyBudget.ts). The one other reader is the
   * heart-rate zones, which take 220 minus the age from the year of birth when
   * no maximum is typed (`resolveMaxHeartRate` in src/utils/heartRateZones.ts).
   *
   * Synced with the health record (`SYNCED_SETTING_KEYS` and
   * `HEALTH_SYNC_SETTING_KEYS`): to a sync server once the person has said
   * the health logs may go there, never to iCloud. It used to stay on the
   * device it was typed on only because it was never listed, which let the
   * same workout's zones come out differently on two devices.
   *
   * **Every field ships empty and nothing fills one in.** An absent height is
   * absent rather than average, which is the whole of that module's discipline
   * about defaults; the one field that isn't nullable (`activity`) starts at
   * the bottom of its ladder so an untouched profile produces the smallest
   * estimate its other fields support rather than a middle guess.
   *
   * An object, so out of DEFAULT_SETTINGS for the same reason as above.
   */
  bodyProfile: BodyProfile;

  // Whether Apple Health's readings (steps, active calories, rings) show in the
  // Biostats widget at the top of Today. Reading Health and showing it on Today
  // are two answers, so this is its own switch: off says "read Health, but not
  // onto my list". It replaced `healthCategory`, when the readings filed under
  // a category; an install that still holds that key reads as on until the
  // switch is written (see `loadShown`).
  healthTodayShown: boolean;
  // The steps row's goal, or null for none (the default). Apple Health holds no
  // step goal an app can read, so this is typed in; see `src/utils/stepGoal.ts`.
  stepGoal: number | null;
  // Whether "Lighten today" says Apple Health recorded a short night, and how
  // short that is, in minutes. On at 6 hours by default: the note shipped that
  // way before it was a setting. See `src/utils/shortNight.ts`.
  shortNightNoteEnabled: boolean;
  shortNightMinutes: number;
  // Health readings left off Today's rows. Hidden list, so none is off by default.
  healthTodayHidden: HealthRowKey[];

  // The `health` generator: whether it runs, where its tasks file, and the
  // rules themselves. Separate from `healthReadEnabled` above because they are
  // two different permissions to give — "you may read Health" and "you may
  // write tasks from it" — and the pass requires both.
  //
  // `healthTaskCategory` is its own setting rather than a reuse of
  // `healthTodayShown`. Turning off the readings on Today means "don't show my
  // step count", which is not the same instruction as "don't add health
  // tasks", and one setting could not tell those apart.
  healthTasks: boolean;
  healthTaskCategory: string | null;
  healthRules: HealthRule[];
  // Whether a project that has gone quiet gets a "Review X" task (see
  // src/utils/projectReviewTasks.ts). Defaults ON, unlike the other opt-in
  // generators: this replaced the quiet-projects banner rather than adding a
  // surface, so an install upgrading into it would otherwise lose the feature
  // silently. The real gate is per-project and unchanged — Project.nudgeOptIn
  // and nudgeCadenceDays, both of which still default to "never ask" — so
  // nobody who hadn't opted a project in sees anything new either way.
  projectReviewTasks: boolean;
  // Which category a review task files itself under, by name, or null for
  // none — same setting as the other generators' for the same reason: loose
  // tasks render above every category section on Today, which is the position
  // this change exists to give back to real work.
  projectReviewTaskCategory: string | null;
  // Whether a person with a birthday on file gets a task a few days before it
  // (see src/utils/birthdayTasks.ts). Defaults ON, like projectReviewTasks and
  // unlike the opt-in generators below: the real gate is per-person and is
  // simply whether a birthday has been entered at all, so an install with no
  // people in it sees nothing either way. Entering somebody's birthday is
  // itself the request to be reminded of it.
  birthdayTasks: boolean;
  // How many days before the birthday the task lands. The row carries the
  // birthday itself as its `deadline`, so this only moves when it *surfaces* —
  // long enough to buy a card, short enough not to sit around. Zero is allowed
  // and means "on the day".
  birthdayLeadDays: number;
  // Which category a birthday task files itself under, by name, or null for
  // none — same setting as the other generators' for the same reason.
  birthdayTaskCategory: string | null;
  // Whether a person with a birthday on file also gets a task to get them a
  // gift (see src/utils/birthdayTasks.ts). Defaults OFF, unlike birthdayTasks
  // just above it: that one's gate is a fact entered before this feature
  // existed, and shipping this one on would double every current birthday's
  // task count for a want nobody had actually stated. Same "ask first" call
  // pantryCheckTasks makes below.
  birthdayGiftTasks: boolean;
  // How many days before the birthday the gift task lands — its own setting,
  // separate from birthdayLeadDays, because buying or shipping something
  // usually needs more notice than a card does.
  birthdayGiftLeadDays: number;
  // Which category a birthday-gift task files itself under, by name, or null
  // for none — same setting as the other generators' for the same reason.
  birthdayGiftTaskCategory: string | null;
  // Whether a person whose cadence has run out gets a "Catch up with X" task
  // (see src/utils/reachOutTasks.ts). Ships ON, like birthdayTasks: the real
  // gate is per person and defaults to off, so an install where nobody has been
  // opted in sees nothing either way.
  reachOutTasks: boolean;
  reachOutTaskCategory: string | null;
  // Whether a task waiting on somebody, waited on long enough, gets a "Follow
  // up with X about Y" task (see src/utils/waitingFollowUpTasks.ts). Defaults
  // OFF, for pantryCheckTasks' reason: this adds a surface nobody asked for,
  // where reachOutTasks/birthdayTasks each replaced or reused a recorded
  // intent (an opted-in person, a birthday on file) that already existed.
  waitingFollowUpTasks: boolean;
  waitingFollowUpTaskCategory: string | null;
  // Whether an item the app has stopped being sure about gets a "Check if you
  // still have X" task (see src/utils/pantryCheckTasks.ts). Defaults OFF,
  // unlike projectReviewTasks above: that one replaced a banner that was
  // already on screen, whereas this adds a surface that wasn't there before,
  // and a generator writing rows nobody asked for has to be asked for. Nothing
  // about an existing install changes until it's switched on.
  pantryCheckTasks: boolean;
  // Which category a pantry check files itself under, by name, or null for
  // none — same setting as the other generators' for the same reason.
  pantryCheckTaskCategory: string | null;
  // Whether a cupboard the app is unsure about in several places at once gets
  // one "Review what's in the pantry" task, opening the swipe deck (see
  // src/utils/pantryReviewTasks.ts). Defaults OFF for pantryCheckTasks' reason
  // directly above: it adds a surface rather than replacing one.
  //
  // Deliberately independent of pantryCheckTasks rather than a mode of it. The
  // two are the same question at two sizes and the generator suppresses the
  // drip while a review row is live, but somebody who wants neither, either, or
  // only the bulk one all have an answer here.
  pantryReviewTasks: boolean;
  // Which category the review task files itself under, by name, or null for
  // none. Its own key rather than a share of pantryCheckTaskCategory — see
  // GeneratedKindSpec.categorized for pantryReview.
  pantryReviewTaskCategory: string | null;
  // Idempotency state, not a preference — the day key `checkPantryReviewTasks`
  // last *considered* the offer on, whatever the outcome, exactly as
  // calendarReviewLastDayKey works and for the identical reason: this generator
  // has no source row to stamp a decline onto (see writeGeneratedOptOut), so
  // without it a swiped-away row would come straight back on the next
  // foreground sweep. It carries the cadence too, since the check reads it as
  // "how long since the last offer" rather than testing it for existence — see
  // PANTRY_REVIEW_CADENCE_DAYS.
  pantryReviewLastDayKey: string | null;
  // The logical day key the "Lighten this day" flow (DeloadSheet) was last
  // applied on — stamped by deloadTasks' caller, not by deloadTasks itself,
  // since deload moves also fire from LookAheadSheet for a day that isn't
  // today. Read by TaskItem to show the sleep-shortfall "Keep today light"
  // task as ready to complete once the day it named has actually been
  // lightened, the same "nudge, not a lock" treatment isHealthTargetReady
  // gets — see healthTaskLinkUrl/DELOAD_LINK_URL in utils/healthRules.ts.
  lastDeloadAppliedDayKey: string | null;
  // Whether a planned meal the kitchen can't currently make gets a "Shop for
  // Tue ragu" task (see src/utils/mealShortfallTasks.ts). Defaults OFF, for
  // pantryCheckTasks' reason above and one of its own: this generator reads a
  // plan the user may well be keeping loosely, and a half-filled week answered
  // with shopping rows is the fastest way to have the whole thing switched off.
  mealShortfallTasks: boolean;

  // Whether finishing a planned meal, or a leftover, offers to log what was
  // eaten — the auto-computed prompt for a recipe-backed meal, the search
  // sheet for anything else (see src/utils/mealLog.ts, offerMealLog in
  // useTaskStore.ts). Defaults ON, unlike the generators above, and the
  // reason is that this one cannot surprise anybody: either shape is a
  // dismissable ask rather than a written record, so there is nothing here a
  // person could be shown that they didn't already just do.
  mealLogPrompt: boolean;
  // Off by default: a line under a planned day on the meal plan naming lunches
  // and dinners whose recipes list no vegetables or fruit, with produce on
  // hand to add. See src/utils/mealProduceCheck.ts.
  mealProduceCheck: boolean;

  /**
   * A daily figure to aim at, per nutrient — see src/utils/nutritionTargets.ts.
   *
   * **Ships empty and has no defaults of any kind.** The app has no business
   * having an opinion on what somebody should eat, so nothing is suggested,
   * nothing is computed from a body, and a nutrient with no entry here simply
   * has no target. A "recommended" figure sitting in a field nobody chose is
   * exactly how an app acquires an opinion it was never given.
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * newTaskDefaults and aiFeatureConfig are: it's an object, and String(value)
   * doesn't round-trip one.
   */
  nutritionTargets: NutritionTargets;

  /**
   * Which nutrients the Food log's totals card shows before "Show every
   * nutrient" is tapped — see src/utils/nutritionTargets.ts.
   *
   * **Defaults to calories and protein**, matching what the card always
   * showed before this was a choice, so an install that predates the setting
   * reads exactly as it did. An empty array is a real, distinct choice ("show
   * nothing until I ask") rather than "unset" — `parseFoodLogPinnedNutrients`
   * only falls back to the default when the setting was never written at all.
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * nutritionTargets is: it's an array, and String(value) doesn't round-trip
   * one — and a settings reset must not silently discard which nutrients
   * someone chose to see every day.
   */
  foodLogPinnedNutrients: NutrientKey[];

  /**
   * The nutrients whose target is a ceiling ("Stay under") rather than a
   * figure to reach — see the Limits section of src/utils/nutritionTargets.ts.
   * Empty by default, so every target reads the way it always did until
   * somebody says otherwise. Kept out of DEFAULT_SETTINGS/resetToDefaults for
   * foodLogPinnedNutrients' reason.
   */
  nutritionLimits: NutrientKey[];
  /**
   * The share of a limit, as a percent, at which a day reads as close to it:
   * the bar turns orange, Today's row says so, and the limit warning task can
   * appear. One number for all three so they never disagree about "close".
   */
  limitWarnPercent: number;
  /**
   * Whether the Biostats widget at the top of Today has a row per limit ("Sat
   * fat 9 of 16g, 7g left"). Off by default; the Nutrition sheet's "Show on
   * Today" sets it. It replaced `limitsTodayCategory` (see `loadShown`). See
   * `limitContextRows`.
   */
  limitsTodayShown: boolean;
  // Limits left off Today's rows. A hidden list rather than a shown one, so a
  // nutrient set to Stay under later appears there until it's turned off.
  limitsTodayHidden: NutrientKey[];
  // Whether the widget has rows for nutrient targets that are not Stay under,
  // and the ones left off. Replaced `goalsTodayCategory`.
  goalsTodayShown: boolean;
  goalsTodayHidden: NutrientKey[];
  // Opt-in, off by default: a task the first time a day's food log passes
  // limitWarnPercent of a limit. See src/utils/limitWarningTasks.ts.
  limitWarningTasks: boolean;
  limitWarningTaskCategory: string | null;
  // The limits whose task was deleted: none is written back for them until the
  // nutrient is set to Stay under again (setNutritionLimits clears it).
  limitWarningDeclined: NutrientKey[];
  // Per limit, the logical day the app last logged a slip on itself, so a
  // deleted entry can take back that slip and never one the person logged.
  limitWarningAutoSlips: Partial<Record<NutrientKey, string>>;
  // Opt-in, off by default: an "Aim for" task each day per nutrient goal. See
  // src/utils/goalTargetTasks.ts.
  goalTargetTasks: boolean;
  goalTargetTaskCategory: string | null;
  // The goals switched off, by the switch in Settings or by deleting the task.
  goalTargetDeclined: NutrientKey[];

  /**
   * Which of the nutrients a logged meal is allowed to write to
   * Health — see src/utils/healthFoodSync.ts.
   *
   * **Defaults to all of them**, matching what this file always wrote before
   * which ones to write became a choice, so an install that predates the
   * setting keeps writing exactly what it always did. An empty array is a
   * real, distinct choice ("write nothing a meal states") rather than
   * "unset" — `parseHealthWriteNutrients` only falls back to the default when
   * the setting was never written at all. Read only by `logFoodEntryToHealth`;
   * it has no bearing on the two other writes (`Task.logHealthMetric`, which
   * already names one nutrient per task, and a recorded weight, which isn't a
   * nutrient at all).
   *
   * Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
   * foodLogPinnedNutrients is: it's an array, and String(value) doesn't
   * round-trip one — and a settings reset must not silently widen back out
   * which nutrients someone chose to keep out of their Health record.
   */
  healthWriteNutrients: NutrientKey[];
  // Whether the food log's entry sheet stays open after Add, ready for the
  // next food, instead of closing. Set from the sheet's own "Add another"
  // toggle rather than a Settings row, same reasoning keepOpenAfterQuickAdd
  // gives for the task quick-add sheet: it's a mode you turn on for a burst
  // of logging (a plate with four things on it) and off after, so it belongs
  // where you're standing when you want it. Persisted all the same, so
  // someone who logs this way doesn't re-arm it every time.
  keepOpenAfterFoodLog: boolean;
  // How many days ahead of a meal its shop is raised. See
  // MEAL_SHORTFALL_LEAD_DAYS_DEFAULT for why two and not one.
  mealShortfallLeadDays: number;
  // Which category a shopping task files itself under, by name, or null for
  // none — same setting as the other generators' for the same reason.
  mealShortfallTaskCategory: string | null;
  // Whether a planned meal with nothing logged a few days later gets a "Log
  // X" task (see src/utils/mealLogNudgeTasks.ts). Defaults OFF, for
  // mealShortfallTasks' own reason: it adds a surface — a task on Today —
  // rather than replacing one, so an install that has never asked for it
  // should see nothing new appear.
  mealLogNudgeTasks: boolean;
  // Which category a log-nudge task files itself under, by name, or null for
  // none — same setting as the other generators' for the same reason.
  mealLogNudgeTaskCategory: string | null;
  // Whether a meal planned for today or tomorrow that uses something only on
  // hand frozen gets a "Take X out of the freezer" task (see
  // src/utils/mealThawTasks.ts, #2926). Defaults OFF, for mealShortfallTasks'
  // own reason: it adds a surface rather than replacing one.
  mealThawTasks: boolean;
  // Which category a freezer task files itself under, by name, or null for
  // none — same setting as the other generators' for the same reason.
  mealThawTaskCategory: string | null;
  // Whether a recurring task running low on its supply gets an "Order more X"
  // task (see src/utils/supply.ts). Defaults ON, unlike pantryCheckTasks above,
  // and the difference is who asked: a pantry check is projected from a catalog
  // of hundreds nobody opted in row by row, where a supply exists only because
  // somebody typed a count into the editor. Turning the count on *is* the
  // opt-in, so a second switch defaulting off would mean filling in the feature
  // and then being told nothing. An install with no supplies sees nothing
  // either way.
  supplyReorderTasks: boolean;
  // Which category a supply reorder task files itself under, by name, or null
  // for none — same setting shape as the other generators'.
  supplyReorderTaskCategory: string | null;
  //
  // Whether a task appears once a day to review tomorrow's calendar (see
  // src/utils/calendarReviewTasks.ts). Defaults OFF, the pantryCheckTasks
  // reading rather than projectReviewTasks': this adds a surface nobody had
  // before, so a generator writing rows unasked has to be asked for.
  calendarReviewTasks: boolean;
  // Which category a calendar review task files itself under, by name, or
  // null for none — same setting shape as the other generators'.
  calendarReviewTaskCategory: string | null;
  // Idempotency state, not a preference — the day key (tomorrow's, as of the
  // most recent check) `checkCalendarReviewTasks` has already decided about,
  // whatever the outcome. Read only by that check, which compares it against
  // tomorrow's actual day key rather than testing it for existence, so it
  // "expires" the moment the day turns (same idiom as
  // mealPlanNudgeLastFiredWeekKey). Without this a task swiped away would come
  // straight back on the very next foreground sweep: calendarReview has no
  // source row to stamp a decline onto (see writeGeneratedOptOut), so this is
  // the only thing standing between a delete and an immediate recreate.
  calendarReviewLastDayKey: string | null;
  // Which part of the day the task is held back until, or null to show it as
  // soon as it's due (the behavior before this setting existed). Single value
  // rather than TimeOfDay[] like Task.timeSegments carries — the picker is a
  // choice between parts of the day, the same shape NewTaskDefaults.timeSegment
  // already uses, not a set several can be true in at once.
  calendarReviewTimeSegment: TimeOfDay | null;
  // Whether a task offers to add the people and place an upcoming event's
  // title names (see src/utils/eventDetailTasks.ts). Defaults OFF for
  // calendarReviewTasks' reason: it adds a surface nobody had before.
  eventDetailsTasks: boolean;
  eventDetailsTaskCategory: string | null;
  // "Find someone to swap" tasks for events that run into on call (src/utils/onCallSwapTasks.ts).
  // On by default: it only acts once on call is set up and an event clashes.
  onCallSwapTasks: boolean;
  onCallSwapTaskCategory: string | null;
  // Calendars whose events never get a swap task (a work calendar full of
  // meetings). EventKit ids, so device-only like `calendarIds`.
  onCallSwapIgnoredCalendarIds: string[];
  // The saved place (id in the synced `savedPlaces`) that counts as home for the
  // swap tasks: an event there, or a video call, is not one to swap for. Null is
  // no home chosen. Read through `eventIsAtHome` (utils/onCall.ts), which also
  // answers "not at home" for a place that was removed.
  onCallSwapHomePlaceId: string | null;
  // calendarReviewLastDayKey's job for this generator: the logical day key the
  // check last decided about, spent before it looks at the events, so a task
  // swiped away stays gone until the next day. State, not a preference.
  eventDetailsLastDayKey: string | null;
  // The occurrences the person tapped Skip on, keyed by `eventOccurrenceKey`
  // and valued by the occurrence's end so it prunes itself, eventTaskHandled's
  // shape. State, device-local like the other handled records.
  eventDetailsSkipped: HandledEventTasks;
  // Whether a weather rule that matches today gets its task (see
  // src/utils/weatherTasks.ts). Defaults OFF for the same reason
  // calendarReviewTasks does: it adds a surface nobody had before, and it's
  // the one generator that also wants a location fix, which is not something
  // to start reading without being asked.
  weatherTasks: boolean;
  // Which category a weather task files itself under, by name, or null for
  // none — same setting shape as the other generators'.
  weatherTaskCategory: string | null;
  // The rules themselves — "on a sunny day, add a task to put on sunscreen".
  // Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
  // titleRules is: it's an array, and String(value) doesn't round-trip one.
  // Each rule has its own day marks (`rule_day_marks`, a synced table of their
  // own so two devices spending marks don't overwrite each other's), so unlike
  // calendarReviewTasks this generator needs no ...LastDayKey field here.
  // setWeatherRules clears a deleted or re-asked rule's marks.
  weatherRules: WeatherRule[];
  // Whether a calendar event matching a rule gets its task (see
  // src/utils/eventTasks.ts). Off for the reason weatherTasks is: it adds a
  // surface nobody had. It also reads nothing new — the calendar window is
  // already read for Today's own event rows — so unlike weather there is no
  // fresh permission behind this switch, only whether the rules run.
  eventTasks: boolean;
  // Which category an event task files itself under, by name, or null for
  // none — same setting shape as the other generators'.
  eventTaskCategory: string | null;
  // The rules themselves — "when an event says flight, add a task to pack".
  // Kept out of DEFAULT_SETTINGS/resetToDefaults for the mechanical reason
  // weatherRules is: it's an array, and String(value) doesn't round-trip one.
  eventRules: EventTaskRule[];
  // How long each generator's task takes, for the generators with no rule of
  // their own to hold it. Written back from a generated task's estimate, never
  // set here directly; see ruleEstimate.ts. Kept out of DEFAULT_SETTINGS for
  // the reason eventRules is: it's an object, and String(value) loses it.
  generatorEstimates: GeneratorEstimates;
  // What the event generator has already written a task for, or considered and
  // answered — keyed by `${eventId}|${eventStart}#${ruleId}`, valued by the
  // occurrence's end instant so it prunes itself. This is the one rule
  // generator whose mark isn't one per rule per day: weather/screenTime/health
  // each ask one question a day (`rule_day_marks`), where a rule here is
  // asked about every event in a fourteen-day window at once. See
  // `HandledEventTasks` in eventTasks.ts for why a bounded record is allowed
  // where generatedTasks.ts rules out a generic one.
  eventTaskHandled: HandledEventTasks;
  // Whether an event with a location gets a "Leave for X" task (see
  // src/utils/travelTasks.ts). Off for the reason eventTasks is, and like it
  // reads nothing new: the calendar window it matches against is already read.
  travelTasks: boolean;
  travelTaskCategory: string | null;
  // Minutes before an event's start that its reminder fires. The user's own
  // travel time, typed rather than worked out, and the fallback when
  // travelEstimates is on — see travelTasks.ts for when a routing service is
  // asked. Clamped by clampTravelLeadMinutes.
  travelLeadMinutes: number;
  // How early to arrive, added to that lead for every event that has no pick of
  // its own in the event sheet (TravelEventPref.arriveEarlyMinutes). 0 is on
  // time; clamped by clampArriveEarlyMinutes.
  travelArriveEarlyMinutes: number;
  // "HH:MM": a "Leave for" row whose leave-by time is earlier than this is
  // written pinned (leaveIsBeforePinCutoff). null is off.
  travelPinBeforeTime: string | null;
  // Per-calendar overrides of that lead, by EventKit calendar id: "events on
  // Work get 45 minutes". Holds only the calendars someone set; the rest use
  // travelLeadMinutes. See TravelLeadByCalendar.
  travelLeadByCalendar: TravelLeadByCalendar;
  // Calendars, by EventKit id, whose events get no "Leave for" task. Holds only
  // the ones turned off, so a calendar added later is on. See travelCalendarEvents.
  travelOffCalendars: string[];
  // Per-event mode and arrival overrides set in the event sheet, by calendar
  // event id. See TravelEventPref.
  travelEventPrefs: TravelEventPrefs;
  // Whether a "Leave for X" reminder uses Apple Maps' estimate of the trip from
  // where the phone is, instead of travelLeadMinutes (which stays the fallback
  // for any event without one). Off by default: it sends the event's address
  // and the phone's position to Apple (src/services/travelTime.ts).
  travelEstimates: boolean;
  // Also asks Apple Maps for the other two ways of getting there, so a row can
  // list them side by side. On by default, but only acts once travelEstimates is
  // on (its opt-in); each mode is one more request per event.
  travelCompareModes: boolean;
  // How that estimate travels.
  travelMode: TravelMode;
  // Walk instead of travelMode when Apple Maps puts the walk at this many
  // minutes or fewer, for an event with no mode of its own. 0 is off. Costs a
  // second request for an event whose walk is longer. See travelWalkUnderFor.
  travelWalkUnderMinutes: number;
  // The saved place (id in the `savedPlaces` setting) the estimated trip starts
  // from, or null for where the phone is. Read through travelOriginFor, which
  // also answers null for a place that was removed or has no map pin.
  travelOriginPlaceId: string | null;
  // Where sunrise and sunset are worked out for, for a time window that follows
  // the sun (Task.windowStartSun). Rounded to about a kilometer, set only from
  // a tap, and null until then: a sun anchor needs one to resolve.
  sunLocation: SunLocation | null;
  // Which public holidays a recurring task set to skip or move off them
  // treats as holidays, plus the user's own days off (YYYY-MM-DD keys). Both
  // sync: a task skips the same days on every device. See src/utils/holidays.ts.
  holidaySet: HolidaySet;
  customHolidays: string[];
  // eventTaskHandled's shape and reason, keyed by occurrence alone since there
  // is one rule. Written by checkTravelTasks, never by anything a person taps.
  travelTaskHandled: HandledEventTasks;
  // The wake-up task (src/utils/wakeUpTasks.ts): tomorrow's first timed event
  // needs an earlier wake-up than `wakeUpUsualMinutes`, so a task says when to
  // be up and the device's alarm is set for it. Minutes after midnight and a
  // number of minutes, both typed, clamped on read and write.
  wakeUpTasks: boolean;
  wakeUpTaskCategory: string | null;
  wakeUpUsualMinutes: number;
  wakeUpGetReadyMinutes: number;
  // travelTaskHandled's shape and reason (device-local, not synced).
  wakeUpTaskHandled: HandledEventTasks;
  // The alarms this device has already set for a wake-up task, by
  // `wakeAlarmKey`, so an alarm the person then changed or deleted is not set
  // again on the next sweep. Device-local like the alarms themselves.
  wakeUpAlarmApplied: HandledEventTasks;
  // What this device set for each wake-up task, by source id: an alarm id for a
  // one-off it added, or `override:<id>` for a repeating alarm it moved for
  // one morning. Lets a moved or cancelled event take its alarm back down
  // (wakeUpAlarm.ts). Device-local, and an entry whose alarm is gone is dropped.
  wakeUpAlarmIds: Record<string, string>;
  // Whether the MTA subway alerts feed is read to add a note to a travel task.
  // Its own switch, off by default, because it is the one part of the feature
  // that reaches the network: no key stands in front of it the way one does
  // for the Anthropic calls, the reason productLookupEnabled has its own.
  transitAlerts: boolean;
  // The subway lines the user rides, as transitAlerts.ts's TRANSIT_LINES keys.
  // An alert on any other line is never reported. Kept out of the reset path's
  // String() round trip the way the other arrays here are.
  transitLines: string[];
  // The evening notice about tomorrow's planned subway work on those lines
  // (src/utils/transitHeadsUp.ts). Its own switch under transitAlerts, off by
  // default, and device-local like the daily agenda: synced, two phones would
  // each send it.
  transitHeadsUp: boolean;
  // "HH:MM" the notice is sent, 21:00 unless changed.
  transitHeadsUpTime: string;
  // Only events starting before noon count, for someone whose evening trips
  // aren't the ones a reroute catches out.
  transitHeadsUpMorningOnly: boolean;
  // Whether a Screen Time rule the OS reports crossed gets its task (see
  // src/utils/screenTimeRules.ts). Off for the same reason weatherTasks is,
  // with one more on top: it wants a Screen Time authorization the app doesn't
  // hold, and asking for one unprompted is not something a generator does.
  screenTimeTasks: boolean;
  // Whether this phone records daily phone use for Mood Insights, as a ladder of
  // usage thresholds over the apps chosen under the reserved `usage` group
  // (src/utils/screenTimeUsage.ts). The switch is device-local, so not in the
  // synced list: the monitor and its Screen Time authorization belong to this
  // phone. The readings it records sync with the health record.
  screenTimeUsage: boolean;
  // Which category a screen-time task files itself under, by name, or null.
  screenTimeTaskCategory: string | null;
  // The rules themselves — "after 30 minutes on these apps, add a task". Kept
  // out of DEFAULT_SETTINGS for the same mechanical reason weatherRules is,
  // and each carries its own idempotency mark the same way.
  screenTimeRules: ScreenTimeRule[];
  // Whether a block-offer rule writes its daily task (see
  // src/utils/blockOfferTasks.ts). Off by default for screenTimeTasks's reason:
  // it wants Screen Time access, and it means nothing with Rewards off.
  blockOfferTasks: boolean;
  // Which category a block-offer task files itself under, by name, or null.
  blockOfferTaskCategory: string | null;
  // The rules — "block these apps for an hour, earn 10 coins". No shipped
  // defaults: a coin amount is the person's call. Out of DEFAULT_SETTINGS for
  // weatherRules's reason.
  blockOfferRules: BlockOfferRule[];
  // Speed bumps: a short block the monitor raises when a group's use today
  // passes a threshold (src/utils/speedBump.ts). No shipped defaults, and
  // armed whether or not Screen Time tasks are on.
  speedBumpRules: SpeedBumpRule[];
  // Minutes before a speed bump block that a notification warns of it; 0 is off.
  speedBumpWarnMinutes: number;
  // Hours between the use count starting over for every speed bump; 0 is once a day.
  speedBumpResetHours: number;
  // The daily "log how you're feeling" task (see src/utils/moodTasks.ts). Off
  // by default, the same call pantryCheck and birthdayGift make: it adds a
  // surface nobody had, and there is no recorded intent to point at — nobody
  // has a mood log until they start one.
  moodLogTasks: boolean;
  // Which category the daily check-in files itself under, by name, or null.
  moodLogTaskCategory: string | null;
  // The last logical day this generator considered. Its idempotency mark, in
  // the position calendarReviewLastDayKey holds and for the identical reason:
  // the source is a day key rather than a row, so there is nothing to stamp a
  // decline onto, and without this a swiped-away check-in would come straight
  // back on the next foreground.
  moodLogLastDayKey: string | null;
  // The logical day the morning check-in sheet was last shown, or null if
  // never. Same reading as moodLogLastDayKey/pantryReviewLastDayKey above —
  // shown, not answered, so dismissing it without resolving every row still
  // counts as today's showing and it doesn't reappear until tomorrow.
  morningCheckInLastDayKey: string | null;
  // The logical day the All clear beat last played, or null if never. It plays
  // once a day (`shouldPlayBeat` in src/utils/allClear.ts), so it stays a
  // reward rather than noise. Device-local.
  beatLastDayKey: string | null;
  // Which part(s) of the day the check-in is held back until. An empty list
  // shows it as soon as the pass writes it (the behavior, and the default,
  // before this setting existed) rather than "any time" being the better
  // default on its own terms: the generator has shipped for a while showing
  // the task first thing, and a default that moved it would change the day
  // for everyone already using it. Answering in the evening is one tap away.
  //
  // One or more segments instead hold back a task per segment — morning,
  // evening, and so on — with only the current one ever live: checkMoodTasks
  // clears an earlier segment's unanswered task the moment the next one's
  // threshold arrives. See moodTasks.ts's header for the shape this gives
  // the generated task's sourceId.
  //
  // moodNudge deliberately gets no counterpart. It asks about the week rather
  // than the day and fires at most once a week, so holding it until a part of
  // the day buys nothing.
  moodLogTimeSegments: TimeOfDay[];
  // The journal and dream reminders (src/utils/journalTasks.ts), the mood
  // check-in's four fields over the journal and three over the dream log.
  // Off by default for moodLogTasks' reason. journalLogTimeSegments is
  // moodLogTimeSegments' shape (empty = one any-time task a day; one or more =
  // a task per part of the day), and the dream reminder has none: it is once a
  // day by design.
  journalLogTasks: boolean;
  journalLogTaskCategory: string | null;
  journalLogLastDayKey: string | null;
  journalLogTimeSegments: TimeOfDay[];
  dreamLogTasks: boolean;
  dreamLogTaskCategory: string | null;
  // Tasks a symptom's details ask for (symptomTasks.ts): the day to see a
  // doctor by, the day before it, and a check-in every few days until then.
  symptomTasks: boolean;
  symptomTaskCategory: string | null;
  dreamLogLastDayKey: string | null;
  // The WaniKani reviews and lessons tasks (src/utils/wanikaniTasks.ts). Off by
  // default, and inert without Franki's report (useWaniKaniStore): dundundun
  // has no WaniKani connection, so the counts come from the Franki server.
  // The threshold is how many reviews have to be waiting; lessons per day null
  // means no lessons task; the Apprentice cap null means no cap. The review
  // state and the lessons day mark are this device's own and never sync.
  wanikaniTasks: boolean;
  wanikaniTaskCategory: string | null;
  wanikaniReviewThreshold: number;
  wanikaniLessonsPerDay: number | null;
  wanikaniApprenticeCap: number | null;
  wanikaniNotify: boolean;
  // A third-party client's link for the task to open. Blank is WaniKani's website.
  wanikaniClientLink: string;
  wanikaniReviewState: WaniKaniReviewState;
  wanikaniLessonsLastDayKey: string | null;
  // The Franki tasks (src/utils/frankiTasks.ts): a reviews task from the
  // person's flashcards and a daily Read & Listen task for each language, read from their own
  // Franki server. Off by default, and inert without the server's address and
  // its status key in the keychain (useFrankiStore). The reviews task is once
  // a day or in waves (frankiReviewMode); the threshold is how many cards a
  // wave needs. frankiReadTasks is the Read & Listen tasks' own switch (which
  // languages get one is Franki's call, its Settings, Daily reading tasks),
  // frankiGoalMinutes the study-time goal (null for none) and
  // frankiCountReading whether Read & Listen time counts toward it.
  // frankiCramTasks is the cram tasks' own switch, off by default (a cram
  // reaches the server only while Franki's own sharing setting is on). The
  // review state, the day marks and the spent records are this device's own
  // and never sync.
  frankiTasks: boolean;
  frankiTaskCategory: string | null;
  frankiServer: string;
  // The Recordmendations tasks (src/utils/recordmendationsTasks.ts): today's
  // album per group, and a pick that is theirs to line up. The switch, the
  // category and the server address sync.
  recordmendationsTasks: boolean;
  recordmendationsTaskCategory: string | null;
  recordmendationsServer: string;
  frankiReviewThreshold: number;
  frankiReadTasks: boolean;
  frankiReviewState: ReviewWaveState;
  frankiReadSpent: FrankiReadSpent | null;
  frankiCramTasks: boolean;
  frankiCramSpent: FrankiCramSpent | null;
  frankiReviewMode: FrankiReviewMode;
  frankiGoalMinutes: number | null;
  frankiCountReading: boolean;
  frankiDailyLastDayKey: string | null;
  frankiGoalLastDayKey: string | null;
  // Whether a run of low-mood days adds a task to plan something you enjoy.
  // Off by default and deliberately harder to reach than the rest: it is the
  // only generator that fires on a trend in the user's own answers, so opting
  // in is the whole permission it has. See src/utils/moodTasks.ts.
  moodNudgeTasks: boolean;
  moodNudgeTaskCategory: string | null;
  // How many low days in a row before the nudge is offered. Its own setting
  // rather than a constant because what counts as a run worth noticing is a
  // thing only the person logging can answer.
  moodNudgeAfterDays: number;
  // When the last nudge fired, so a long low patch produces one task a week
  // rather than one a day — see MOOD_NUDGE_COOLDOWN_DAYS.
  moodNudgeLastDayKey: string | null;
  // Whether a weekend with nothing on it adds a task to make plans for it. Off
  // by default, like every generator that adds a surface rather than replacing
  // one. See src/utils/weekendTasks.ts.
  weekendNudgeTasks: boolean;
  weekendNudgeTaskCategory: string | null;
  // How many days before the Saturday the offer may first be raised. Its own
  // setting rather than a constant for the reason moodNudgeAfterDays is one:
  // how much warning you want about a bare weekend is a thing only the person
  // planning it can answer. See DEFAULT_WEEKEND_NUDGE_LEAD_DAYS.
  weekendNudgeLeadDays: number;
  // How many one-off tasks or known events may already be on the weekend and
  // it still counts as under-planned enough to nudge about. Its own setting
  // rather than a constant for weekendNudgeLeadDays' own reason: how much
  // already has to be there before a weekend stops reading as open is a thing
  // only the person planning it can answer. See WEEKEND_NUDGE_PLAN_THRESHOLD_DEFAULT.
  weekendNudgePlanThreshold: number;
  // The Saturday day key of the last weekend an offer was raised for. The whole
  // of the "once per weekend" promise, and — like calendarReviewLastDayKey —
  // written before the weekend is judged rather than after, since there is no
  // source row to stamp a decline onto and without it a swiped-away row would
  // come straight back on the next foreground.
  weekendNudgeLastWeekendKey: string | null;
  // Whether a Backfill pool with a lot waiting adds a task that opens it. Off by
  // default, like every generator that adds a surface. See src/utils/backfillTasks.ts.
  backfillTasks: boolean;
  backfillTaskCategory: string | null;
  // How many cards a pool needs before it raises a row. Its own setting for
  // weekendNudgePlanThreshold's reason: how big a backlog is worth a row is the
  // person's call.
  backfillThreshold: number;
  // Per-pool day key of the last offer, as JSON. The whole of the "once a week"
  // promise: there is no source row to stamp a decline onto, so it is written
  // before the pool is judged (pantryReviewLastDayKey's position).
  backfillLastDayKeys: BackfillLastDayKeys;
  // Whether a stretch with no weigh-in recorded adds a task to record one. Off
  // by default, like every generator that adds a surface rather than replacing
  // one. See src/utils/weightTasks.ts.
  //
  // It needs healthReadEnabled and healthWriteEnabled on top of this to do
  // anything: the pass reads Health to find out whether to ask, and the sheet
  // writes Health to record the answer. Three switches sounds like a lot, and
  // it is the same count the health generator already carries — the two Health
  // ones are permissions over somebody's medical record and this one is a
  // preference about their task list, so collapsing them would mean turning on
  // a reminder in order to grant a data permission.
  weighInTasks: boolean;
  weighInTaskCategory: string | null;
  // How many days without a recorded weight before the task is offered. Its own
  // setting rather than a constant for weekendNudgeLeadDays' reason: how often
  // somebody wants to weigh themselves is not a thing the app gets to decide,
  // and the honest range runs from every day to once a month. See
  // DEFAULT_WEIGH_IN_EVERY_DAYS.
  weighInEveryDays: number;
  // The day key a request was last raised on. The whole of the "don't ask
  // twice" promise, and — like weekendNudgeLastWeekendKey above and
  // moodLogLastDayKey — written before the window is judged rather than after,
  // since there is no source row to stamp a decline onto and without it a
  // swiped-away row would come straight back on the next foreground.
  weighInLastDayKey: string | null;
  // The logical day a weigh-in request was last deleted on. A decline holds for
  // weighInEveryDays from that day (weighInDeclineHolds), so deleting the
  // request means "not this time" rather than "ask again tomorrow". The mark
  // above is one day wide, and the only reason it was the whole opt-out is that
  // there is no source row to stamp a decline on; this is that stamp, kept in
  // settings for the same reason. Written by writeGeneratedOptOut's weighIn
  // case, never by the pass clearing an unanswered request.
  weighInDeclinedDayKey: string | null;
  // Whether a stretch with no blood pressure reading adds a task to record one.
  // Off by default, and the same three switches as weighInTasks (this, plus
  // healthReadEnabled and healthWriteEnabled). See src/utils/bloodPressureTasks.ts.
  bloodPressureTasks: boolean;
  bloodPressureTaskCategory: string | null;
  // Days without a reading before the task is offered, weighInEveryDays' twin.
  bloodPressureEveryDays: number;
  // The day key a request was last raised on, and the day one was last deleted
  // on: weighInLastDayKey and weighInDeclinedDayKey, for the same reasons.
  bloodPressureLastDayKey: string | null;
  bloodPressureDeclinedDayKey: string | null;
  // Opt-in, off by default: a one-off task for the water still owed once a water
  // task that follows the food log's target has already been finished for the
  // day and exercise then raised the target. See src/utils/waterShortfallTasks.ts.
  waterShortfallTasks: boolean;
  waterShortfallTaskCategory: string | null;
  // The logical day a shortfall task was last deleted on. Without it a deleted
  // one would be written again on the next food log change the same day, since
  // the target is still above the total. Written by writeGeneratedOptOut's
  // waterShortfall case, held for that day only.
  waterShortfallDeclinedDayKey: string | null;
  // Opt-in, off by default: a snack suggestion once the afternoon has started
  // and the food log is well short of the calorie target. See
  // src/utils/snackNudgeTasks.ts.
  snackNudgeTasks: boolean;
  snackNudgeTaskCategory: string | null;
  // The logical day a snack task was last deleted on, written by
  // writeGeneratedOptOut's snackNudge case and held for that day only.
  snackNudgeDeclinedDayKey: string | null;
  // The hour the suggestion may first appear, and the percentage of the calorie
  // target below which the day reads as short. Settings rather than constants
  // because when someone eats and how much they aim for are theirs to say. See
  // DEFAULT_SNACK_NUDGE_FROM_HOUR and DEFAULT_SNACK_NUDGE_SHARE_PERCENT.
  snackNudgeFromHour: number;
  snackNudgeSharePercent: number;
  // Opt-in, off by default: a produce suggestion once the evening has started
  // and the food log is short of a servings goal. The hour and the goal are the
  // person's to set. See src/utils/produceNudgeTasks.ts.
  produceNudgeTasks: boolean;
  // Opt-in, off by default: a weekly task to restock vegetables and fruit when
  // the pantry lists fewer than `produceFloorCount`. See
  // src/utils/produceFloorTasks.ts.
  produceFloorTasks: boolean;
  produceFloorTaskCategory: string | null;
  // The week (its first day's key) a floor task was last deleted in, written by
  // writeGeneratedOptOut's produceFloor case and held for that week only.
  produceFloorDeclinedWeekKey: string | null;
  produceFloorCount: number;
  produceNudgeTaskCategory: string | null;
  // The logical day a produce task was last deleted on, written by
  // writeGeneratedOptOut's produceNudge case and held for that day only.
  produceNudgeDeclinedDayKey: string | null;
  produceNudgeFromHour: number;
  produceNudgeGoal: number;
  // Off by default: "Book <saved event>" when its interval is nearly up. Giving
  // a saved event an interval turns it on. See src/utils/savedEventTasks.ts.
  bookEventTasks: boolean;
  bookEventTaskCategory: string | null;
  // The opt-in "plan meals for the week" nudge (#1121) — a real Task,
  // auto-created once a week, off by default so an existing install sees no
  // new task until this is turned on. See src/utils/mealPlanNudge.ts for the
  // firing/suppression rules; weekday follows date-fns' Date.getDay()
  // convention (0 = Sunday).
  mealPlanNudgeEnabled: boolean;
  mealPlanNudgeWeekday: number;
  mealPlanNudgeTime: string; // "HH:MM"
  // Opt-out from the vacation pause, for this generator alone: vacation still
  // means "hide work from me" for the other generators, but a trip is exactly
  // when some people most want to plan meals. Off by default — an existing
  // install keeps today's behavior (paused on vacation) until asked
  // otherwise. Checked at the checkMealPlanNudge call site, ahead of
  // generatorPausedForVacation, rather than folded into
  // GeneratedKindSpec.pausedOnVacation itself — that stays a fixed fact about
  // a generator, true for every user, so a per-user exception belongs beside
  // it rather than inside it.
  mealPlanNudgeIgnoresVacation: boolean;
  /**
   * Which meals a day is counted out of by the weekly nudge — someone who
   * only plans dinner sets this to `['dinner']` and every row reads "0/1" /
   * "1/1 planned" instead of "0/3"/"1/3", via `countPlannedSlots`'s `slots`
   * parameter. It also narrows `mealPlanNudgeSuppressed`, so a lunch already
   * planned elsewhere in the week doesn't read as "already planned" for
   * someone who never asked to be nudged about lunch.
   *
   * Defaults to all three of `MEAL_PLAN_NUDGE_SLOTS` — the shipped behavior —
   * so an existing install reads exactly as it did. Restricted to that
   * candidate set rather than the full `MEAL_SLOTS`: snack still isn't
   * offered here, for the same reason `MEAL_PLAN_NUDGE_SLOTS` itself gives.
   * A separate setting from `mealSlotsEnabled`: that one decides which daily
   * "Choose/Make X" tasks exist at all, this one decides what the weekly
   * planning nudge counts a day complete out of, and they're two different
   * questions someone could answer differently (plan every meal, but only
   * want a standing task for dinner).
   */
  mealPlanNudgeSlots: MealSlot[];
  // The three screens with a button of their own in the bottom tab bar, beside
  // More, in order (see normalizeTabRoutes in utils/navHubs.ts). Any route the
  // side menu reaches can be one. Device-local, like the rest of how this
  // phone's screen is laid out.
  tabRoutes: string[];
  // Whether each bottom tab bar button has its screen's name under the icon.
  // Device-local, like tabRoutes.
  showTabNames: boolean;
  // Rows pinned to the top of the side menu or hidden from it (see
  // arrangeMenuRows in utils/navHubs.ts). Device-local, like tabRoutes.
  menuArrangement: MenuArrangement;
  // Idempotency state, not a preference — the day-key of the week the nudge
  // last fired in. Read only by dueMealPlanNudge, which compares it against
  // the current week rather than testing it for existence, so it "expires"
  // at the next week boundary on its own (same idiom as
  // TaskGroup.completedAt).
  mealPlanNudgeLastFiredWeekKey: string | null;
  // The stack the weekly nudge lays its seven day-tasks into — state, not a
  // preference, like the week key above it. One stack row is reused week after
  // week and retitled ("Plan meals for 17 – Aug 23"), rather than a new one per
  // firing: a stack is a label, and a fresh one every Sunday would leave a
  // year's worth of empty stacks behind it, each of them a row in the Stacks
  // screen that nothing prunes. Resolve-or-shrug at the reader — a stack the
  // user deleted reads as null and the next firing makes another.
  mealPlanNudgeGroupId: string | null;
  // Which category the weekly "Plan meals for…" task files under, by name —
  // the fourth of these, added when the nudge stopped being the one generator
  // with nowhere to put its task. Same shape and same rules as
  // mealCookTaskCategory, and it shares that generator's default category
  // ("Meal Plan"), since planning the week and cooking what you planned are
  // one job to the person reading the list.
  mealPlanNudgeTaskCategory: string | null;
  patchNotesQaStatus: Record<string, PatchNoteQaStatus>; // patch note id -> QA result
  // What a *new* project's nudgeCadenceDays starts at (see DEFAULT_NUDGE_CADENCE_DAYS
  // in src/types/index.ts for why that constant itself stays 0). This is the
  // opt-in the other direction: someone who wants every new project chasing
  // them sets it once here instead of by hand on every project they create.
  // Changing it only affects projects created after the change — existing
  // projects keep whatever cadence they were given.
  defaultProjectNudgeCadenceDays: number;
  // What a new task starts with (category/priority/effort/time segment, which
  // list quick-add files it into, whether the editor opens after) — see
  // NewTaskDefaults above. Kept out of DEFAULT_SETTINGS/resetToDefaults for
  // the same mechanical reason as aiFeatureConfig: it's an object, and
  // String(value) doesn't round-trip one.
  newTaskDefaults: NewTaskDefaults;
  // Conditional new-task defaults, keyed on a word in the title — "anything
  // starting with 'expense' goes to Work". Sits one step more specific than
  // newTaskDefaults above and obeys the same contract: it only ever fills a
  // field nobody answered. See TitleRule and utils/titleRules.ts. Kept out of
  // DEFAULT_SETTINGS/resetToDefaults for the mechanical reason newTaskDefaults
  // is (String(value) doesn't round-trip an array) and the same reason the app
  // lock is: "reset appearance and formatting" is not a request to throw away
  // rules somebody wrote.
  titleRules: TitleRule[];
  // Priority, difficulty and time estimate each kind of generated task starts
  // with, keyed by kind, so a birthday reminder or a "Use up X" task doesn't
  // reach the backfill screen unanswered. Sits above newTaskDefaults and obeys
  // its contract: it only fills a field nobody answered. See
  // utils/taskFieldDefaults.ts. Kept out of DEFAULT_SETTINGS/resetToDefaults
  // for the reason titleRules is (a record doesn't round-trip through String).
  generatedTaskDefaults: Record<string, TaskFieldDefaults>;
  // Tags, time of day and an on-completion question each kind of generated
  // task starts with, keyed by kind: the half of a kind's "Task settings" that
  // no generator writes. Same contract and same reason to sit outside
  // DEFAULT_SETTINGS as generatedTaskDefaults. See
  // utils/generatedTaskSettings.ts.
  generatedTaskExtras: Record<string, GeneratedTaskExtras>;
  // The top-level screen (a bottom-tab or drawer route name — see
  // RESTORABLE_SCREENS in AppNavigator.tsx) the app was on when it last left
  // the foreground. State, not a preference — kept out of DEFAULT_SETTINGS/
  // resetToDefaults like vacationEnd — so it's read once, as
  // Tab.Navigator's initialRouteName, to reopen where the user left off
  // instead of always on Today. Null (fresh install, or a name AppNavigator
  // no longer recognizes) falls back to Today.
  lastVisitedScreen: string | null;
  /**
   * Whether a cold launch reopens on `lastVisitedScreen` (true) or always on
   * Today (false). Read once, by `AppNavigator`, so a change applies from the
   * next launch. On by default because that is what the app has always done.
   * `lastVisitedScreen` keeps being recorded while this is off, so turning it
   * back on has somewhere to go.
   *
   * Not synced (it is absent from `SYNCED_SETTING_KEYS`), like `tabRoutes`:
   * what one device opens on says nothing about another, and a phone and an
   * iPad are reasonably different here.
   */
  reopenLastScreen: boolean;
  // The top-level screens visited lately, newest first (see addRecentScreen in
  // utils/navHubs.ts). State, not a preference, kept out of DEFAULT_SETTINGS
  // like lastVisitedScreen above, and not synced: what you looked at on this
  // phone is device-local the way recentSearches is. Feeds the side menu's
  // Recent row and which screen a hub row opens.
  recentScreens: readonly string[];
  initialized: boolean;
  /**
   * Reads every setting from the database. `coldStart` is for the load that
   * opens the app on screen (App.tsx), the only one that picks a new random
   * font. Every other load is a re-read of the same session (after a sync, a
   * restore, leaving demo mode), has no screen (a background launch) or isn't
   * the app at all (the MCP replica), and takes the font as stored.
   */
  initialize: (opts?: { coldStart?: boolean }) => void;
  /** Loads the keychain-backed settings. Call after initialize(). */
  initializeSecrets: () => Promise<void>;
  setDayResetTime: (time: string) => void;
  setMorningStart: (time: string) => void;
  setAfternoonStart: (time: string) => void;
  setEveningStart: (time: string) => void;
  setNightStart: (time: string) => void;
  setActiveHoursStart: (time: string) => void;
  setActiveHoursEnd: (time: string) => void;
  /** Set both at once, or (null, null) to turn quiet hours off. */
  setQuietHours: (start: string | null, end: string | null) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setTextSize: (size: number) => void;
  setAppFont: (fontId: AppFont) => void;
  setAppFontRandomize: (on: boolean) => void;
  setAppFontPool: (pool: AppFont[]) => void;
  setDailyAgendaEnabled: (on: boolean) => void;
  setDailyAgendaTime: (time: string) => void;
  setDailyAgendaSpoken: (on: boolean) => void;
  setTripReminderEnabled: (on: boolean) => void;
  setBackgroundRefreshEnabled: (on: boolean) => void;
  setUse24HourTime: (on: boolean) => void;
  setWeekStartsOn: (day: WeekStart) => void;
  setFabHand: (hand: FabHand) => void;
  setShowTabNames: (on: boolean) => void;
  setMapsApp: (app: MapsApp) => void;
  setPlaceSuggestionsEnabled: (on: boolean) => void;
  setHapticsEnabled: (on: boolean) => void;
  setShakeToUndoEnabled: (on: boolean) => void;
  setBeatSoundEnabled: (on: boolean) => void;
  setPushupSoundEnabled: (on: boolean) => void;
  setRestChimeEnabled: (on: boolean) => void;
  setConfirmBeforeDeleting: (on: boolean) => void;
  setMealsOnToday: (mode: MealsOnToday) => void;
  setUnitSystem: (system: UnitSystem) => void;
  setCookTextSize: (size: CookTextSize) => void;
  setHouseholdServings: (servings: number) => void;
  setCurrencySymbol: (symbol: string) => void;
  setMealCookTasks: (on: boolean) => void;
  setMealCookTaskCategory: (category: string | null) => void;
  setMealSlotsEnabled: (slots: MealSlot[]) => void;
  setMealSlotTasksWrittenThroughDayKey: (dayKey: string | null) => void;
  setMealSlotStepEstimate: (stepId: string, minutes: number) => void;
  setCookRecapEnabled: (on: boolean) => void;
  setRestockOfferEnabled: (on: boolean) => void;
  setLeftoverPromptOptOuts: (optOuts: string[]) => void;
  setRunningLowAddsToList: (on: boolean) => void;
  setProductLookupEnabled: (on: boolean) => void;
  setSortOption: (sort: SortOption) => void;
  setFilterPriorities: (priorities: Priority[]) => void;
  setFilterEfforts: (efforts: Effort[]) => void;
  setFilterTypes: (types: TaskTypeFilter[]) => void;
  setRecipeSortOption: (sort: RecipeSortOption) => void;
  setProjectSortOption: (sort: ProjectSortOption) => void;
  setRecipeLovedOnly: (lovedOnly: boolean) => void;
  setAnthropicApiKey: (key: string) => void;
  setFdcApiKey: (key: string) => void;
  setGoUpcApiKey: (key: string) => void;
  setAiFeatureConfig: (id: AiFeatureId, patch: Partial<AiFeatureConfig>) => void;
  setOnDeviceAiEnabled: (on: boolean) => void;
  setPostponeCheckEnabled: (on: boolean) => void;
  setPostponeCheckThreshold: (count: number) => void;
  setSlotInMaxWaitDays: (days: number) => void;
  setAppLockEnabled: (on: boolean) => void;
  setAppLockGraceSeconds: (seconds: number) => void;
  setJournalLockEnabled: (on: boolean) => void;
  setVacationMode: (on: boolean, endDate?: string | null) => void;
  setVacationEnd: (endDate: string | null) => void;
  setVacationScheduledStart: (startDate: string | null) => void;
  setVacationDrivenBy: (projectId: string | null) => void;
  setActiveListDrivenBy: (projectId: string | null) => void;
  setDestinationForecastEnabled: (on: boolean) => void;
  setAutoRemoveExpiredTasks: (days: ExpiredTaskGraceDays) => void;
  setAutoCompleteProjectsOnDone: (on: boolean) => void;
  setFocusWorkCapMinutes: (minutes: number) => void;
  setFocusDefaultWorkMinutes: (minutes: number) => void;
  setFocusRestAfterTasks: (count: number | null) => void;
  setFocusRestAfterMinutes: (minutes: number | null) => void;
  setFocusRestMinutes: (minutes: number) => void;
  setFocusLongRestEvery: (count: number | null) => void;
  setFocusLongRestMinutes: (minutes: number) => void;
  setFocusShieldEnabled: (on: boolean) => void;
  setPenaltyShieldEnabled: (on: boolean) => void;
  setBlockAppRemoval: (on: boolean) => void;
  setRewardsEnabled: (on: boolean) => void;
  setRewardGoalId: (id: string | null) => void;
  /**
   * Save for `id` with `plan` (the share set aside, from now), or stop saving
   * when `id` is null. One write for both, so the goal and its plan can't
   * disagree.
   */
  setRewardGoal: (id: string | null, plan: GoalPlan | null) => void;
  setRewardListProjectId: (id: string | null) => void;
  setBountyLimit: (count: number) => void;
  setRewardWeeklyBudgetMinor: (minor: number | null) => void;
  setRewardSalesTaxPercent: (percent: number | null) => void;
  setGateShieldEnabled: (on: boolean) => void;
  setPenaltyShieldUntil: (until: string | null, reason?: string | null) => void;
  setCompletedRetentionDays: (days: RetentionDays) => void;
  setDefaultReminderLeadMinutes: (minutes: number | null) => void;
  setHideCategories: (on: boolean) => void;
  setHideGroceryRecipeNames: (on: boolean) => void;
  setSimpleTaskForm: (on: boolean) => void;
  setSimpleMode: (on: boolean) => void;
  setHideHelpText: (on: boolean) => void;
  setMirroringMode: (on: boolean) => void;
  setTodayWideLayout: (layout: TodayWideLayout) => void;
  setTodayGlanceMode: (id: GlanceId, mode: GlanceMode) => void;
  /** Merges a change into Work mode. Switching it on with nothing picked is refused. */
  setWorkMode: (change: Partial<WorkMode>) => void;
  setBiostatsChipPin: (id: string | null) => void;
  setSidebarCollapsed: (on: boolean) => void;
  setSidebarWidth: (width: number | null) => void;
  setListPaneWidth: (width: number | null) => void;
  setBoardPaneWidth: (width: number | null) => void;
  setTipsEnabled: (on: boolean) => void;
  setReopenLastScreen: (on: boolean) => void;
  setFirstRunDone: (done: boolean) => void;
  /**
   * Records a tip as promoted, which spends that logical day's one slot.
   *
   * Takes the day key rather than computing it: `getLogicalDayKey` lives in
   * dateUtils, which reads this store for `dayResetTime`, so importing it here
   * would close a cycle. The caller is a component and can reach it freely.
   */
  stampTipShown: (id: string, day: string) => void;
  markTipSeen: (id: string) => void;
  /** Silences every tip at once, without turning the banner off for good. */
  markAllTipsSeen: (ids: string[]) => void;
  resetTips: () => void;
  setTimerLiveActivity: (on: boolean) => void;
  setTripLiveActivity: (on: boolean) => void;
  setLeaveLiveActivity: (on: boolean) => void;
  setLeaveBanner: (on: boolean) => void;
  setLeaveWindowMinutes: (minutes: number) => void;
  setAlarmLiveActivity: (on: boolean) => void;
  setFocusLiveActivity: (on: boolean) => void;
  setFocusHideTimers: (on: boolean) => void;
  setFocusBreaksEnabled: (on: boolean) => void;
  setKitchenEnabled: (on: boolean) => void;
  setRemindersImportEnabled: (on: boolean) => void;
  setRemindersImportListId: (id: string | null) => void;
  setRemindersImportConfirmedListId: (id: string | null) => void;
  setRemindersImportDelete: (on: boolean) => void;
  setGroceryImportEnabled: (on: boolean) => void;
  setGroceryImportListId: (id: string | null) => void;
  setGroceryImportConfirmedListId: (id: string | null) => void;
  setGroceryImportDelete: (on: boolean) => void;
  setGroceryImportTwoWay: (on: boolean) => void;
  setGroceryImportAutoBought: (on: boolean) => void;
  setRemindersImportReview: (on: boolean) => void;
  setCalendarReadEnabled: (on: boolean) => void;
  setHealthReadEnabled: (on: boolean) => void;
  setHealthWriteEnabled: (on: boolean) => void;
  setHealthFoodWriteRefusalSeen: (seen: boolean) => void;
  setWorkoutHealthWrite: (on: boolean) => void;
  setWorkoutSheetEnabled: (on: boolean) => void;
  setWorkoutSheetUrl: (address: string) => void;
  setHealthWorkoutWriteRefusalSeen: (seen: boolean) => void;
  setHealthWriteNutrients: (keys: NutrientKey[]) => void;
  setKeepOpenAfterFoodLog: (on: boolean) => void;
  setWeightUnit: (unit: WeightUnit) => void;
  setWaterUnit: (unit: WaterUnit) => void;
  setStandardDrinkGrams: (grams: number) => void;
  setWorkoutsEnabled: (on: boolean) => void;
  setWritingEnabled: (on: boolean) => void;
  setWorkoutUnit: (unit: WeightUnit) => void;
  setWorkoutDistanceUnit: (unit: DistanceUnit) => void;
  setWorkoutBodyweightKg: (kg: number | null) => void;
  setDumbbellEntry: (entry: DumbbellEntry) => void;
  setDefaultGymId: (id: string | null) => void;
  setCurrentProgramId: (id: string | null) => void;
  setPlateInventory: (inventory: PlateInventory) => void;
  setDefaultRestSeconds: (seconds: number) => void;
  setWorkoutLiveActivity: (on: boolean) => void;
  setExerciseImagesEnabled: (on: boolean) => void;
  setMoodContextSource: (key: keyof MoodContextSources, on: boolean) => void;
  setMoodEventTags: (rules: MoodEventTag[]) => void;
  setPinnedSymptoms: (names: string[]) => void;
  /** Changes one symptom's start date and note; a field left out is kept, null clears it. */
  setSymptomDetail: (name: string, patch: SymptomDetailPatch) => void;
  /** Sets the weight goal, or clears it with null. */
  setWeightGoal: (goal: WeightGoal | null) => void;
  /** Sets the sleep goal in minutes, or clears it with null. */
  setSleepGoalMinutes: (minutes: number | null) => void;
  /** Sets the maximum heart rate, or clears it with null to go back to the estimate. */
  setMaxHeartRate: (bpm: number | null) => void;
  setJournalWordGoal: (words: number | null) => void;
  setJournalCustomPrompts: (prompts: string[]) => void;
  /** Sets the water exercise boost, or clears it with null. */
  setWaterExerciseBoost: (boost: WaterExerciseBoost | null) => void;
  setActiveEnergyBoost: (boost: ActiveEnergyBoost | null) => void;
  /**
   * Turn the protein-per-weight pin on, change its ratio, or clear it (null).
   * Persists only; the caller follows with `syncProteinToWeight` once it has a
   * weight, since this store never reads Health itself.
   */
  setProteinPerWeight: (setting: ProteinPerWeight | null) => void;
  /** Re-apply the pin to the stored protein target. A null weight changes nothing. */
  syncProteinToWeight: (currentKg: number | null) => void;
  /** Replaces the body profile whole — the sheet stages it and saves once. */
  setBodyProfile: (profile: BodyProfile) => void;
  /**
   * Recomputes the food log's calorie target from the weight goal and body
   * profile, and writes it if it changed. `currentKg` is the caller's own
   * best-known weight (a fresh weigh-in, or `null` to fall back to the
   * goal's start) — this action holds no weight of its own to read.
   * No-ops when there's no goal or the profile can't support an estimate,
   * leaving whatever calorie target is already stored untouched.
   */
  syncWeightGoalCalorieTarget: (currentKg: number | null, measuredMaintenanceKcal?: number | null) => void;
  setHealthTodayShown: (on: boolean) => void;
  /** Replaces the whole set of Health readings left off Today's rows. */
  setHealthTodayHidden: (keys: HealthRowKey[]) => void;
  setStepGoal: (goal: number | null) => void;
  setShortNightNoteEnabled: (on: boolean) => void;
  setShortNightMinutes: (minutes: number) => void;
  setHealthTasks: (on: boolean) => void;
  setHealthTaskCategory: (category: string | null) => void;
  setHealthRules: (rules: HealthRule[]) => void;
  setReminderCaptures: (captures: ReminderCapture[]) => void;
  setCalendarIds: (ids: string[]) => void;
  setVacationHiddenCalendarIds: (ids: string[]) => void;
  setCalendarColor: (calendarId: string, color: string | null) => void;
  setOnCallCalendarIds: (ids: string[]) => void;
  setOnCallWords: (words: string[]) => void;
  setCalendarEventCategory: (category: string | null) => void;
  setCollapsedCategories: (categories: string[]) => void;
  setCollapsedRecipeSections: (sections: string[]) => void;
  setCollapsedGroceryGroups: (groups: string[]) => void;
  setReminderMeetingNudgeEnabled: (on: boolean) => void;
  setCalendarPeopleHistory: (on: boolean) => void;
  setMergeDuplicateEvents: (on: boolean) => void;
  setDeadlineCalendarId: (id: string | null) => void;
  setCompletionCalendarId: (id: string | null) => void;
  setMealCalendarId: (id: string | null) => void;
  /**
   * Makes this device the one that writes an agent's calendar requests, into
   * `calendarId`, or stops it (null). Stopping only clears the synced writer
   * when it is this device, so turning it off here can't switch off another.
   */
  setCalendarRequestCalendar: (calendarId: string | null) => void;
  setCalendarRequestAsksFirst: (on: boolean) => void;
  setHealthRulesDevice: (deviceId: string) => void;
  setProjectReviewTasks: (on: boolean) => void;
  setProjectReviewTaskCategory: (category: string | null) => void;
  setBirthdayTasks: (on: boolean) => void;
  setBirthdayLeadDays: (days: number) => void;
  setBirthdayTaskCategory: (category: string | null) => void;
  setBirthdayGiftTasks: (on: boolean) => void;
  setBirthdayGiftLeadDays: (days: number) => void;
  setBirthdayGiftTaskCategory: (category: string | null) => void;
  setReachOutTasks: (on: boolean) => void;
  setReachOutTaskCategory: (category: string | null) => void;
  setWaitingFollowUpTasks: (on: boolean) => void;
  setWaitingFollowUpTaskCategory: (category: string | null) => void;
  setPantryCheckTasks: (on: boolean) => void;
  setPantryCheckTaskCategory: (category: string | null) => void;
  setPantryReviewTasks: (on: boolean) => void;
  setPantryReviewTaskCategory: (category: string | null) => void;
  setPantryReviewLastDayKey: (dayKey: string | null) => void;
  setLastDeloadAppliedDayKey: (dayKey: string | null) => void;
  setMealShortfallTasks: (on: boolean) => void;
  setMealLogPrompt: (on: boolean) => void;
  setMealProduceCheck: (on: boolean) => void;
  /** Sets one nutrient's target, or clears it with null. */
  setNutritionTarget: (key: NutrientKey, value: number | null) => void;
  /** Merges several nutrient targets at once, in a single write — the U.S. Daily Value action. */
  setNutritionTargets: (values: NutritionTargets) => void;
  /** Replaces the whole set of nutrients shown above the fold on the Food log. */
  setFoodLogPinnedNutrients: (keys: NutrientKey[]) => void;
  /** Replaces the whole set of nutrients whose target is a limit. */
  setNutritionLimits: (keys: NutrientKey[]) => void;
  setLimitWarnPercent: (percent: number) => void;
  setLimitsTodayShown: (on: boolean) => void;
  /** Replaces the whole set of limits left off Today's rows. */
  setLimitsTodayHidden: (keys: NutrientKey[]) => void;
  setGoalsTodayShown: (on: boolean) => void;
  setGoalsTodayHidden: (keys: NutrientKey[]) => void;
  setLimitWarningTasks: (on: boolean) => void;
  setLimitWarningTaskCategory: (category: string | null) => void;
  setLimitWarningDeclined: (keys: NutrientKey[]) => void;
  setLimitWarningAutoSlips: (days: Partial<Record<NutrientKey, string>>) => void;
  setGoalTargetTasks: (on: boolean) => void;
  setGoalTargetTaskCategory: (category: string | null) => void;
  setGoalTargetDeclined: (keys: NutrientKey[]) => void;
  setMealShortfallLeadDays: (days: number) => void;
  setMealShortfallTaskCategory: (category: string | null) => void;
  setMealLogNudgeTasks: (on: boolean) => void;
  setMealLogNudgeTaskCategory: (category: string | null) => void;
  setMealThawTasks: (on: boolean) => void;
  setMealThawTaskCategory: (category: string | null) => void;
  setSupplyReorderTasks: (on: boolean) => void;
  setSupplyReorderTaskCategory: (category: string | null) => void;
  setCalendarReviewTasks: (on: boolean) => void;
  setCalendarReviewTaskCategory: (category: string | null) => void;
  setCalendarReviewLastDayKey: (dayKey: string | null) => void;
  setCalendarReviewTimeSegment: (segment: TimeOfDay | null) => void;
  setEventDetailsTasks: (on: boolean) => void;
  setEventDetailsTaskCategory: (category: string | null) => void;
  setOnCallSwapTasks: (on: boolean) => void;
  setOnCallSwapTaskCategory: (category: string | null) => void;
  setOnCallSwapIgnoredCalendarIds: (ids: string[]) => void;
  setOnCallSwapHomePlaceId: (id: string | null) => void;
  setEventDetailsLastDayKey: (dayKey: string | null) => void;
  setEventDetailsSkipped: (skipped: HandledEventTasks) => void;
  setWeatherTasks: (on: boolean) => void;
  setWeatherTaskCategory: (category: string | null) => void;
  setWeatherRules: (rules: WeatherRule[]) => void;
  setEventTasks: (on: boolean) => void;
  setEventTaskCategory: (category: string | null) => void;
  setEventRules: (rules: EventTaskRule[]) => void;
  setGeneratorEstimates: (estimates: GeneratorEstimates) => void;
  setEventTaskHandled: (handled: HandledEventTasks) => void;
  setTravelTasks: (on: boolean) => void;
  setTravelTaskCategory: (category: string | null) => void;
  setTravelLeadMinutes: (minutes: number) => void;
  setTravelArriveEarlyMinutes: (minutes: number) => void;
  setTravelPinBeforeTime: (time: string | null) => void;
  setTravelEstimates: (on: boolean) => void;
  setTravelCompareModes: (on: boolean) => void;
  setTravelMode: (mode: TravelMode) => void;
  setTravelWalkUnderMinutes: (minutes: number) => void;
  setTravelOriginPlaceId: (id: string | null) => void;
  setSunLocation: (location: SunLocation | null) => void;
  setHolidaySet: (set: HolidaySet) => void;
  setCustomHolidays: (dayKeys: string[]) => void;
  setTravelLeadForCalendar: (calendarId: string, minutes: number | null) => void;
  setTravelCalendarOff: (calendarId: string, off: boolean) => void;
  setTravelEventPref: (eventId: string, pref: TravelEventPref | null) => void;
  setTravelTaskHandled: (handled: HandledEventTasks) => void;
  setWakeUpTasks: (on: boolean) => void;
  setWakeUpTaskCategory: (category: string | null) => void;
  setWakeUpUsualMinutes: (minutes: number) => void;
  setWakeUpGetReadyMinutes: (minutes: number) => void;
  setWakeUpTaskHandled: (handled: HandledEventTasks) => void;
  setWakeUpAlarmApplied: (applied: HandledEventTasks) => void;
  setWakeUpAlarmIds: (ids: Record<string, string>) => void;
  setTransitAlerts: (on: boolean) => void;
  setTransitLines: (lines: string[]) => void;
  setTransitHeadsUp: (on: boolean) => void;
  setTransitHeadsUpTime: (time: string) => void;
  setTransitHeadsUpMorningOnly: (on: boolean) => void;
  setScreenTimeTasks: (on: boolean) => void;
  setScreenTimeUsage: (on: boolean) => void;
  setScreenTimeTaskCategory: (category: string | null) => void;
  setScreenTimeRules: (rules: ScreenTimeRule[]) => void;
  setBlockOfferTasks: (on: boolean) => void;
  setBlockOfferTaskCategory: (category: string | null) => void;
  setBlockOfferRules: (rules: BlockOfferRule[]) => void;
  setSpeedBumpRules: (rules: SpeedBumpRule[]) => void;
  setSpeedBumpWarnMinutes: (minutes: number) => void;
  setSpeedBumpResetHours: (hours: number) => void;
  setMoodLogTasks: (on: boolean) => void;
  setMoodLogTaskCategory: (category: string | null) => void;
  setMoodLogLastDayKey: (dayKey: string | null) => void;
  setMorningCheckInLastDayKey: (dayKey: string | null) => void;
  setBeatLastDayKey: (dayKey: string | null) => void;
  setMoodLogTimeSegments: (segments: TimeOfDay[]) => void;
  setJournalLogTasks: (on: boolean) => void;
  setJournalLogTaskCategory: (category: string | null) => void;
  setJournalLogLastDayKey: (key: string | null) => void;
  setJournalLogTimeSegments: (segments: TimeOfDay[]) => void;
  setDreamLogTasks: (on: boolean) => void;
  setDreamLogTaskCategory: (category: string | null) => void;
  setSymptomTasks: (on: boolean) => void;
  setSymptomTaskCategory: (category: string | null) => void;
  setDreamLogLastDayKey: (key: string | null) => void;
  setWanikaniTasks: (on: boolean) => void;
  setWanikaniTaskCategory: (category: string | null) => void;
  setWanikaniReviewThreshold: (count: number) => void;
  setWanikaniLessonsPerDay: (count: number | null) => void;
  setWanikaniApprenticeCap: (count: number | null) => void;
  setWanikaniNotify: (on: boolean) => void;
  setWanikaniClientLink: (link: string) => void;
  setWanikaniReviewState: (state: WaniKaniReviewState) => void;
  setWanikaniLessonsLastDayKey: (key: string | null) => void;
  setFrankiTasks: (on: boolean) => void;
  setFrankiTaskCategory: (category: string | null) => void;
  setFrankiServer: (address: string) => void;
  setRecordmendationsTasks: (on: boolean) => void;
  setRecordmendationsTaskCategory: (category: string | null) => void;
  setRecordmendationsServer: (address: string) => void;
  setFrankiReviewThreshold: (count: number) => void;
  setFrankiReadTasks: (on: boolean) => void;
  setFrankiReviewState: (state: ReviewWaveState) => void;
  setFrankiReadSpent: (spent: FrankiReadSpent) => void;
  setFrankiCramTasks: (on: boolean) => void;
  setFrankiCramSpent: (spent: FrankiCramSpent) => void;
  setFrankiReviewMode: (mode: FrankiReviewMode) => void;
  setFrankiGoalMinutes: (minutes: number | null) => void;
  setFrankiCountReading: (on: boolean) => void;
  setFrankiDailyLastDayKey: (key: string | null) => void;
  setFrankiGoalLastDayKey: (key: string | null) => void;
  setMoodNudgeTasks: (on: boolean) => void;
  setMoodNudgeTaskCategory: (category: string | null) => void;
  setMoodNudgeAfterDays: (days: number) => void;
  setMoodNudgeLastDayKey: (dayKey: string | null) => void;
  setWeekendNudgeTasks: (on: boolean) => void;
  setWeekendNudgeTaskCategory: (category: string | null) => void;
  setBackfillTasks: (on: boolean) => void;
  setBackfillTaskCategory: (category: string | null) => void;
  setBackfillThreshold: (count: number) => void;
  setBackfillLastDayKey: (area: BackfillArea, dayKey: string) => void;
  setWeekendNudgeLeadDays: (days: number) => void;
  setWeekendNudgePlanThreshold: (count: number) => void;
  setWeekendNudgeLastWeekendKey: (weekendKey: string | null) => void;
  setWeighInTasks: (on: boolean) => void;
  setWeighInTaskCategory: (category: string | null) => void;
  setWeighInEveryDays: (days: number) => void;
  setWeighInLastDayKey: (dayKey: string | null) => void;
  setWeighInDeclinedDayKey: (dayKey: string | null) => void;
  setBloodPressureTasks: (on: boolean) => void;
  setBloodPressureTaskCategory: (category: string | null) => void;
  setBloodPressureEveryDays: (days: number) => void;
  setBloodPressureLastDayKey: (dayKey: string | null) => void;
  setBloodPressureDeclinedDayKey: (dayKey: string | null) => void;
  setWaterShortfallTasks: (on: boolean) => void;
  setWaterShortfallTaskCategory: (category: string | null) => void;
  setWaterShortfallDeclinedDayKey: (dayKey: string | null) => void;
  setSnackNudgeTasks: (on: boolean) => void;
  setBookEventTasks: (on: boolean) => void;
  setBookEventTaskCategory: (category: string | null) => void;
  setSnackNudgeTaskCategory: (category: string | null) => void;
  setSnackNudgeDeclinedDayKey: (dayKey: string | null) => void;
  setSnackNudgeFromHour: (hour: number) => void;
  setSnackNudgeSharePercent: (percent: number) => void;
  setProduceNudgeTasks: (on: boolean) => void;
  setProduceFloorTasks: (on: boolean) => void;
  setProduceFloorTaskCategory: (category: string | null) => void;
  setProduceFloorDeclinedWeekKey: (weekKey: string | null) => void;
  setProduceFloorCount: (count: number) => void;
  setProduceNudgeTaskCategory: (category: string | null) => void;
  setProduceNudgeDeclinedDayKey: (dayKey: string | null) => void;
  setProduceNudgeFromHour: (hour: number) => void;
  setProduceNudgeGoal: (goal: number) => void;
  setDefaultProjectNudgeCadenceDays: (days: number) => void;
  setMealPlanNudgeEnabled: (on: boolean) => void;
  setMealPlanNudgeIgnoresVacation: (on: boolean) => void;
  setMealPlanNudgeSlots: (slots: MealSlot[]) => void;
  setMealPlanNudgeWeekday: (weekday: number) => void;
  setMealPlanNudgeTime: (time: string) => void;
  setMealPlanNudgeLastFiredWeekKey: (weekKey: string | null) => void;
  setMealPlanNudgeGroupId: (groupId: string | null) => void;
  setMealPlanNudgeTaskCategory: (category: string | null) => void;
  setGroceryUseUpTasks: (on: boolean) => void;
  setGroceryUseUpLeadDays: (days: number) => void;
  setGroceryUseUpTaskCategory: (category: string | null) => void;
  setLeftoverUseUpTasks: (on: boolean) => void;
  setLeftoverUseUpTaskCategory: (category: string | null) => void;
  setUseUpTaskCap: (cap: number | null) => void;
  setPatchNoteQaStatus: (id: string, status: PatchNoteQaStatus | null) => void;
  setNewTaskDefaults: (patch: Partial<NewTaskDefaults>) => void;
  /** Null clears the kind's defaults. */
  setGeneratedTaskDefaults: (kind: GeneratedKind, defaults: TaskFieldDefaults | null) => void;
  /** Null clears the kind's extras. */
  setGeneratedTaskExtras: (kind: GeneratedKind, extras: GeneratedTaskExtras | null) => void;
  pushRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
  /** Counts one more use of each key (`chipUseKey`) after quick add creates a task. */
  recordChipUses: (keys: readonly string[]) => void;
  setTitleRules: (rules: TitleRule[]) => void;
  setLastVisitedScreen: (screen: string | null) => void;
  pushRecentScreen: (screen: string) => void;
  /** Puts `route` in tab slot `slot` (0-based), swapping if it was already a tab. */
  setTabSlot: (slot: number, route: string) => void;
  clearTabSlot: (slot: number) => void;
  resetTabRoutes: () => void;
  setMenuArrangement: (next: MenuArrangement) => void;
  resetToDefaults: () => void;
}

/**
 * The day the user picked for the meal plan nudge, or null when they never
 * picked one.
 *
 * Never picked, the nudge fires on the first day of the user's week
 * (`weekStartsOn`), and moves when that setting does. The nudge asks about the
 * week it fires in, so a fixed Sunday default sent a Monday-start week's
 * reminder on the last day of the week it was asking about (#1730). Only
 * `setMealPlanNudgeWeekday` writes a pick; an empty stored value (what
 * `resetToDefaults` writes) means "not picked", as a missing one does.
 */
function pickedNudgeWeekday(): number | null {
  const raw = dbGetSetting('mealPlanNudgeWeekday');
  if (raw === null || raw === '') return null;
  const day = Number(raw);
  return Number.isInteger(day) && day >= 0 && day <= 6 ? day : null;
}

const DEFAULT_SETTINGS = {
  dayResetTime: '00:00',
  morningStart: '06:00',
  afternoonStart: '12:00',
  eveningStart: '18:00',
  nightStart: '21:00',
  activeHoursStart: '08:00',
  activeHoursEnd: '22:00',
  themeMode: 'dark' as ThemeMode,
  textSize: DEFAULT_TEXT_SIZE,
  appFont: DEFAULT_APP_FONT,
  appFontRandomize: false,
  use24HourTime: false,
  weekStartsOn: 0 as WeekStart,
  fabHand: 'right' as FabHand,
  mapsApp: 'apple' as MapsApp,
  placeSuggestionsEnabled: false,
  hapticsEnabled: true,
  shakeToUndoEnabled: true,
  beatSoundEnabled: false,
  pushupSoundEnabled: false,
  restChimeEnabled: true,
  confirmBeforeDeleting: true,
  dailyAgendaEnabled: false,
  dailyAgendaTime: '08:00',
  dailyAgendaSpoken: false,
  tripReminderEnabled: false,
  backgroundRefreshEnabled: true,
  autoCompleteProjectsOnDone: false,
  postponeCheckEnabled: true,
  postponeCheckThreshold: DEFAULT_POSTPONE_THRESHOLD,
  slotInMaxWaitDays: DEFAULT_SLOT_IN_MAX_WAIT_DAYS,
  focusWorkCapMinutes: FOCUS_DEFAULTS.workCapMinutes,
  focusDefaultWorkMinutes: FOCUS_DEFAULTS.defaultWorkMinutes,
  focusRestAfterTasks: FOCUS_DEFAULTS.restAfterTasks,
  focusRestAfterMinutes: FOCUS_DEFAULTS.restAfterMinutes,
  focusRestMinutes: FOCUS_DEFAULTS.restMinutes,
  focusLongRestEvery: FOCUS_DEFAULTS.longRestEvery,
  focusLongRestMinutes: FOCUS_DEFAULTS.longRestMinutes,
  focusShieldEnabled: false,
  penaltyShieldEnabled: false,
  blockAppRemoval: false,
  rewardsEnabled: false,
  rewardGoalId: null,
  rewardGoalPlan: null,
  rewardListProjectId: null,
  bountyLimit: DEFAULT_BOUNTY_LIMIT,
  rewardWeeklyBudgetMinor: null,
  rewardSalesTaxPercent: null,
  gateShieldEnabled: false,
  penaltyShieldUntil: null,
  penaltyShieldReason: null,
  hideCategories: false,
  hideGroceryRecipeNames: false,
  simpleTaskForm: false,
  simpleMode: false,
  hideHelpText: false,
  mirroringMode: false,
  todayWideLayout: 'board' as TodayWideLayout,
  todayGlanceModes: { ...DEFAULT_GLANCE_MODES },
  workMode: DEFAULT_WORK_MODE,
  biostatsChipPin: null,
  sidebarCollapsed: false,
  sidebarWidth: null as number | null,
  listPaneWidth: null as number | null,
  boardPaneWidth: null as number | null,
  // Only the on/off switch is a default. seenTips and lastTipShown are
  // progress, and are cleared by resetTips rather than by a settings reset —
  // see their notes on the interface above.
  tipsEnabled: true,
  reopenLastScreen: true,
  timerLiveActivity: true,
  tripLiveActivity: true,
  leaveLiveActivity: true,
  leaveBanner: true,
  leaveWindowMinutes: LEAVE_WINDOW_MINUTES_DEFAULT,
  alarmLiveActivity: true,
  focusLiveActivity: true,
  workoutLiveActivity: true,
  exerciseImagesEnabled: false,
  focusHideTimers: false,
  focusBreaksEnabled: true,
  collapsedCategories: [] as string[],
  collapsedRecipeSections: [] as string[],
  collapsedGroceryGroups: [] as string[],
  mealsOnToday: 'inline' as MealsOnToday,
  unitSystem: 'asWritten' as UnitSystem,
  cookTextSize: 'large' as CookTextSize,
  householdServings: 0,
  currencySymbol: DEFAULT_CURRENCY_SYMBOL,
  mealCookTasks: true,
  mealCookTaskCategory: null,
  mealSlotsEnabled: [...DEFAULT_MEAL_SLOTS_ENABLED],
  mealSlotTasksWrittenThroughDayKey: null,
  cookRecapEnabled: true,
  restockOfferEnabled: true,
  leftoverPromptOptOuts: [],
  runningLowAddsToList: true,
  productLookupEnabled: true,
  onDeviceAiEnabled: true,
  groceryUseUpTasks: false,
  groceryUseUpLeadDays: GROCERY_USE_UP_LEAD_DAYS_DEFAULT,
  groceryUseUpTaskCategory: null,
  mealShortfallTasks: false,
  mealLogPrompt: true,
  mealProduceCheck: false,
  keepOpenAfterFoodLog: false,
  mealShortfallLeadDays: MEAL_SHORTFALL_LEAD_DAYS_DEFAULT,
  mealShortfallTaskCategory: null,
  mealLogNudgeTasks: false,
  mealLogNudgeTaskCategory: null,
  mealThawTasks: false,
  mealThawTaskCategory: null,
  leftoverUseUpTasks: true,
  leftoverUseUpTaskCategory: null,
  useUpTaskCap: null,
  remindersImportEnabled: false,
  remindersImportDelete: true,
  groceryImportEnabled: false,
  groceryImportDelete: true,
  groceryImportTwoWay: false,
  groceryImportAutoBought: true,
  remindersImportReview: true,
  calendarReadEnabled: false,
  healthReadEnabled: false,
  healthWriteEnabled: false,
  healthFoodWriteRefusalSeen: false,
  workoutHealthWrite: false,
  workoutSheetEnabled: false,
  workoutSheetUrl: '',
  healthWorkoutWriteRefusalSeen: false,
  weightUnit: 'kg' as WeightUnit,
  waterUnit: 'ml' as WaterUnit,
  standardDrinkGrams: 14,
  workoutUnit: 'kg' as WeightUnit,
  workoutDistanceUnit: 'm' as DistanceUnit,
  workoutBodyweightKg: null as number | null,
  dumbbellEntry: 'each' as DumbbellEntry,
  defaultRestSeconds: DEFAULT_REST_SECONDS,
  moodContextSources: NO_MOOD_CONTEXT_SOURCES,
  healthTasks: false,
  reminderMeetingNudgeEnabled: true,
  calendarPeopleHistory: true,
  mergeDuplicateEvents: true,
  defaultProjectNudgeCadenceDays: 0,
  mealPlanNudgeEnabled: false,
  mealPlanNudgeIgnoresVacation: false,
  mealPlanNudgeSlots: [...MEAL_PLAN_NUDGE_SLOTS],
  tabRoutes: [...DEFAULT_TAB_ROUTES],
  showTabNames: true,
  menuArrangement: EMPTY_MENU_ARRANGEMENT,
  mealPlanNudgeWeekday: DEFAULT_MEAL_PLAN_NUDGE_WEEKDAY,
  mealPlanNudgeTime: DEFAULT_MEAL_PLAN_NUDGE_TIME,
  mealPlanNudgeTaskCategory: null,
};

// Every value in DEFAULT_SETTINGS goes back to the settings table through
// String(), so only scalars belong in it — an array would land as "" (or
// "1,2") and read back as garbage. The persisted sort & filter are kept out
// for that reason and because they aren't preferences anyone sets in Settings.
//
// Nothing nullable can go in either, for the same mechanical reason: null lands
// as the literal string "null", which reads back as a truthy value. But the two
// that hit this want opposite things from a reset, so they're handled
// separately rather than together:
//
// - completedRetentionDays stays out of resetToDefaults altogether. "Reset
//   settings" must not quietly re-arm — or disarm — a setting that deletes
//   history; like vacation mode, it only changes when the user changes it.
// - the app lock stays out for the same reason, though it would round-trip
//   fine: "reset appearance and formatting" is not a request to take the lock
//   off the app, and a security control that a nearby menu item silently
//   disables isn't one. Like vacation mode, it changes when the user changes it.
// - the two Reminders list ids are cleared by hand *inside* resetToDefaults,
//   because there the danger runs the other way: turning the import off while
//   leaving the confirmed-list id in place would let a later re-enable skip the
//   confirmation that is the whole safeguard.
// - calendarIds stays out on the mechanical rule (it's an array) and is *not*
//   cleared by hand the way the two Reminders ids are: there is no confirmation
//   to skip on the way back in, because reading a calendar destroys nothing.
//   Turning the read off and leaving the chosen calendars means switching it
//   back on picks up where it left off, which is what the Reminders import
//   does with its own list when the groceries area is toggled.
// - kitchenEnabled stays out, on the app lock's reasoning rather than a
//   mechanical one: it would round-trip fine as a boolean, but "reset
//   appearance and formatting" is not a request to put a whole feature area
//   back in the menu of someone who deliberately removed it.
// - autoRemoveExpiredTasks stays out too, for the same reason as
//   completedRetentionDays: it's a setting that deletes tasks unattended, so
//   "reset appearance and formatting" must not quietly change how aggressively
//   it does that. It used to round-trip through DEFAULT_SETTINGS as a boolean;
//   pulling it out here is a behavior change from before this setting became a
//   duration, but the safer one — a stray reset can no longer flip Never into
//   Immediately or back.

const SORT_OPTIONS: SortOption[] = ['default', 'priority', 'effort-asc', 'effort-desc', 'due-date', 'streak'];
const PROJECT_SORT_VALUES: ProjectSortOption[] = ['manual', 'deadline', 'progress', 'name'];
const RECIPE_SORT_OPTIONS: RecipeSortOption[] =
  ['default', 'name', 'cooked-recent', 'cooked-oldest', 'quickest', 'ingredients-asc', 'ingredients-desc'];

/** The Settings row's preset pills for defaultReminderLeadMinutes. */
export const DEFAULT_REMINDER_LEAD_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'Off' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
];

/**
 * Parses the stored settings value. Anything unrecognised reads as off, the
 * same failure mode as parseRetentionDays: a garbled value must not start
 * silently attaching reminders to tasks that never asked for one.
 */
/**
 * A validated length stands in for the old closed allowlist (#1476) — the
 * property that matters is "can't render garbage", not "is one of four
 * symbols". Trimmed, non-empty, no internal whitespace (a price glued to a
 * multi-word string is unreadable the same way an over-long one is), and no
 * longer than CURRENCY_SYMBOL_MAX_LENGTH. Anything that fails falls back to
 * the default rather than being stored malformed.
 */
/**
 * A rule list from `rules`, read through the list's own parser (which salvages
 * what it can and drops what it can't). A list this device has never started
 * is seeded with its shipped defaults first; one emptied on purpose stays empty.
 */
function loadRuleList<T>(list: RuleListName, parse: (raw: string) => T[], defaults?: () => T[]): T[] {
  if (defaults && !dbRuleListStarted(list)) dbSeedRuleList(list, defaults());
  return parse(JSON.stringify(dbGetRuleBodies(list)));
}

function parseCurrencySymbol(raw: string | null): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed || trimmed.length > CURRENCY_SYMBOL_MAX_LENGTH || /\s/.test(trimmed)) {
    return DEFAULT_CURRENCY_SYMBOL;
  }
  return trimmed;
}

function parseDefaultReminderLeadMinutes(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Reads back a JSON number array written by one of the filter setters,
 * dropping anything outside `max`. These come out of a TEXT column that a
 * previous build (or a hand-edited database) could have left in any shape, and
 * a bad value here silently filters every task out of Today — so an unparseable
 * or out-of-range entry is discarded rather than trusted.
 */
/**
 * The configured mood check-in segments, plus the migration off the setting's
 * original single-value shape.
 *
 * An install that set `moodLogTimeSegment` before this list existed has never
 * written `moodLogTimeSegments`, so a missing new key falls back to wrapping
 * the old single value (itself falling back to `[]`, "any time", exactly as
 * a missing old value already read) — the same one-time migration shape
 * `calendarReviewTimeSegment`'s sibling fields don't need because they never
 * grew a second form. Once anything is saved through `setMoodLogTimeSegments`
 * the new key exists and this stops consulting the old one.
 */
function parseMoodLogTimeSegments(raw: string | null, legacyRaw: string | null): TimeOfDay[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((s): s is TimeOfDay => NEW_TASK_TIME_SEGMENTS.includes(s));
      }
    } catch {
      // Falls through to the legacy read below.
    }
  }
  return legacyRaw && NEW_TASK_TIME_SEGMENTS.includes(legacyRaw as TimeOfDay) ? [legacyRaw as TimeOfDay] : [];
}

/**
 * The chosen calendars. Anything unreadable reads as none picked, which turns
 * the feature off rather than reading calendars the user didn't choose — the
 * same direction of failure `parseDefaultReminderLeadMinutes` takes.
 *
 * Ids are not validated against the device here: a calendar can be absent this
 * launch and back the next (an account still syncing, a phone that hasn't
 * signed in yet), so dropping it would quietly un-pick calendars on a slow
 * morning. `fetchEvents` validates against a live list at read time instead.
 */
function parseCalendarIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

/**
 * A stored list of category names — the collapsed sections on Today.
 *
 * Unvalidated against the live categories on purpose, the same call
 * `parseCalendarIds` makes: the categories load from their own table and this
 * is read before them, so dropping unknown names here would forget a collapse
 * every launch. `TodayScreen` prunes against what actually rendered.
 */
function parseCategoryNames(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((name): name is string => typeof name === 'string' && name.length > 0);
  } catch {
    return [];
  }
}

/**
 * A stored list of `recipeSectionKey()` values — the collapsed meal-type
 * sections in the recipe box. Same shape as `parseCategoryNames` (a bad or
 * missing row is just "nothing collapsed"), but with no live set to
 * reconcile against on load: unlike a task category, a recipe meal type is a
 * fixed enum plus `'untagged'`, so a stale key here is simply one that never
 * matches a rendered header again rather than one that needs pruning.
 */
function parseCollapsedRecipeSections(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((key): key is string => typeof key === 'string' && key.length > 0);
  } catch {
    return [];
  }
}

function parseCollapsedGroceryGroups(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((key): key is string => typeof key === 'string' && key.length > 0);
  } catch {
    return [];
  }
}

/**
 * The stored set of meals that get a task.
 *
 * A missing row falls back to the shipped default (breakfast, lunch, dinner)
 * rather than to none — see the note where this is read. Anything stored is
 * filtered against MEAL_SLOTS and re-ordered by it, so a hand-edited or
 * partially-synced value can't put an unknown string in front of the pass, and
 * an explicit empty list survives as the real answer it is.
 */
function parseMealSlots(raw: string | null): MealSlot[] {
  if (raw === null || raw === '') return [...DEFAULT_MEAL_SLOTS_ENABLED];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_MEAL_SLOTS_ENABLED];
    return MEAL_SLOTS.filter(slot => parsed.includes(slot));
  } catch {
    return [...DEFAULT_MEAL_SLOTS_ENABLED];
  }
}

/**
 * The stored set of meals the weekly "Plan this week's meals" nudge counts a
 * day complete out of.
 *
 * A missing row falls back to the shipped default (all three) rather than to
 * none, same as parseMealSlots. Filtered against MEAL_PLAN_NUDGE_SLOTS rather
 * than the full MEAL_SLOTS, so a hand-edited or synced value can't put snack
 * in front of the picker — see the note on mealPlanNudgeSlots for why.
 */
function parseMealPlanNudgeSlots(raw: string | null): MealSlot[] {
  if (raw === null || raw === '') return [...MEAL_PLAN_NUDGE_SLOTS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...MEAL_PLAN_NUDGE_SLOTS];
    return MEAL_PLAN_NUDGE_SLOTS.filter(slot => parsed.includes(slot));
  } catch {
    return [...MEAL_PLAN_NUDGE_SLOTS];
  }
}

function parseAppFontPool(raw: string | null): AppFont[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isAppFont);
  } catch {
    return [];
  }
}

function parseFilterArray<T extends number>(raw: string | null, max: number): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n): n is T => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max
    );
  } catch {
    return [];
  }
}

const NEW_TASK_DESTINATIONS: NewTaskDefaults['destination'][] = ['today', 'inbox', 'unscheduled'];
const NEW_TASK_TIME_SEGMENTS: TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night'];

/**
 * Reads back the JSON object written by setNewTaskDefaults, merged
 * field-by-field against DEFAULT_NEW_TASK_DEFAULTS rather than trusted
 * wholesale — same reasoning as aiFeatureConfig's parse below: a field added
 * after this setting first shipped, or a value a hand-edited database left in
 * a bad shape, falls back to the safe default instead of taking down the
 * whole object.
 */
function parseNewTaskDefaults(raw: string | null): NewTaskDefaults {
  const result = { ...DEFAULT_NEW_TASK_DEFAULTS };
  if (!raw) return result;
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof NewTaskDefaults, unknown>>;
    if (typeof parsed.category === 'string' || parsed.category === null) {
      result.category = parsed.category as string | null;
    }
    if (parsed.priority === null || (typeof parsed.priority === 'number' && parsed.priority >= 0 && parsed.priority <= 4)) {
      result.priority = parsed.priority as Priority | null;
    }
    if (parsed.effort === null || (typeof parsed.effort === 'number' && parsed.effort >= 0 && parsed.effort <= 6)) {
      result.effort = parsed.effort as Effort | null;
    }
    if (parsed.difficulty === null || parsed.difficulty === 'easy' || parsed.difficulty === 'normal' || parsed.difficulty === 'hard') {
      result.difficulty = parsed.difficulty as Difficulty | null;
    }
    if (parsed.timeSegment === null || NEW_TASK_TIME_SEGMENTS.includes(parsed.timeSegment as TimeOfDay)) {
      result.timeSegment = parsed.timeSegment as TimeOfDay | null;
    }
    if (NEW_TASK_DESTINATIONS.includes(parsed.destination as NewTaskDefaults['destination'])) {
      result.destination = parsed.destination as NewTaskDefaults['destination'];
    }
    if (typeof parsed.openEditorAfterQuickAdd === 'boolean') {
      result.openEditorAfterQuickAdd = parsed.openEditorAfterQuickAdd;
    }
    if (typeof parsed.keepOpenAfterQuickAdd === 'boolean') {
      result.keepOpenAfterQuickAdd = parsed.keepOpenAfterQuickAdd;
    }
  } catch {
    // keep defaults
  }
  return result;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  dayResetTime: '00:00',
  morningStart: '06:00',
  afternoonStart: '12:00',
  eveningStart: '18:00',
  nightStart: '21:00',
  activeHoursStart: '08:00',
  activeHoursEnd: '22:00',
  quietHoursStart: null,
  quietHoursEnd: null,
  themeMode: 'dark',
  textSize: DEFAULT_TEXT_SIZE,
  appFont: DEFAULT_APP_FONT,
  appFontRandomize: false,
  appFontPool: [],
  use24HourTime: false,
  weekStartsOn: 0,
  fabHand: 'right',
  mapsApp: 'apple',
  placeSuggestionsEnabled: false,
  hapticsEnabled: true,
  shakeToUndoEnabled: true,
  beatSoundEnabled: false,
  pushupSoundEnabled: false,
  restChimeEnabled: true,
  confirmBeforeDeleting: true,
  sortOption: 'default',
  filterPriorities: [],
  filterEfforts: [],
  filterTypes: [],
  recipeSortOption: 'default',
  recipeLovedOnly: false,
  projectSortOption: 'manual',
  titleRules: [],
  generatedTaskDefaults: {},
  generatedTaskExtras: {},
  dailyAgendaEnabled: false,
  dailyAgendaTime: '08:00',
  dailyAgendaSpoken: false,
  tripReminderEnabled: false,
  backgroundRefreshEnabled: true,
  anthropicApiKey: '',
  fdcApiKey: '',
  goUpcApiKey: '',
  aiFeatureConfig: defaultAiFeatureConfig(),
  appLockEnabled: false,
  appLockGraceSeconds: DEFAULT_APP_LOCK_GRACE_SECONDS,
  journalLockEnabled: false,
  vacationMode: false,
  vacationStart: null,
  vacationEnd: null,
  vacationScheduledStart: null,
  vacationEndedAt: null,
  vacationDrivenBy: null,
  activeListDrivenBy: null,
  destinationForecastEnabled: false,
  autoRemoveExpiredTasks: null,
  autoCompleteProjectsOnDone: false,
  postponeCheckEnabled: true,
  postponeCheckThreshold: DEFAULT_POSTPONE_THRESHOLD,
  slotInMaxWaitDays: DEFAULT_SLOT_IN_MAX_WAIT_DAYS,
  focusWorkCapMinutes: FOCUS_DEFAULTS.workCapMinutes,
  focusDefaultWorkMinutes: FOCUS_DEFAULTS.defaultWorkMinutes,
  focusRestAfterTasks: FOCUS_DEFAULTS.restAfterTasks,
  focusRestAfterMinutes: FOCUS_DEFAULTS.restAfterMinutes,
  focusRestMinutes: FOCUS_DEFAULTS.restMinutes,
  focusLongRestEvery: FOCUS_DEFAULTS.longRestEvery,
  focusLongRestMinutes: FOCUS_DEFAULTS.longRestMinutes,
  focusShieldEnabled: false,
  penaltyShieldEnabled: false,
  blockAppRemoval: false,
  rewardsEnabled: false,
  rewardGoalId: null,
  rewardGoalPlan: null,
  rewardListProjectId: null,
  bountyLimit: DEFAULT_BOUNTY_LIMIT,
  rewardWeeklyBudgetMinor: null,
  rewardSalesTaxPercent: null,
  gateShieldEnabled: false,
  penaltyShieldUntil: null,
  penaltyShieldReason: null,
  completedRetentionDays: null,
  defaultReminderLeadMinutes: null,
  hideCategories: false,
  hideGroceryRecipeNames: false,
  simpleTaskForm: false,
  simpleMode: false,
  hideHelpText: false,
  mirroringMode: false,
  todayWideLayout: 'board',
  todayGlanceModes: { ...DEFAULT_GLANCE_MODES },
  workMode: DEFAULT_WORK_MODE,
  biostatsChipPin: null,
  sidebarCollapsed: false,
  sidebarWidth: null,
  listPaneWidth: null,
  boardPaneWidth: null,
  tipsEnabled: true,
  reopenLastScreen: true,
  seenTips: [],
  firstRunDone: false,
  lastTipShown: null,
  timerLiveActivity: true,
  tripLiveActivity: true,
  leaveLiveActivity: true,
  leaveBanner: true,
  leaveWindowMinutes: LEAVE_WINDOW_MINUTES_DEFAULT,
  alarmLiveActivity: true,
  focusLiveActivity: true,
  workoutLiveActivity: true,
  exerciseImagesEnabled: false,
  focusHideTimers: false,
  focusBreaksEnabled: true,
  collapsedCategories: [],
  collapsedRecipeSections: [],
  collapsedGroceryGroups: [],
  kitchenEnabled: true,
  mealsOnToday: 'inline',
  unitSystem: 'asWritten',
  cookTextSize: 'large',
  householdServings: 0,
  currencySymbol: DEFAULT_CURRENCY_SYMBOL,
  mealCookTasks: true,
  mealCookTaskCategory: null,
  mealSlotsEnabled: [...DEFAULT_MEAL_SLOTS_ENABLED],
  mealSlotTasksWrittenThroughDayKey: null,
  mealSlotStepEstimates: {},
  cookRecapEnabled: true,
  restockOfferEnabled: true,
  leftoverPromptOptOuts: [],
  runningLowAddsToList: true,
  productLookupEnabled: true,
  onDeviceAiEnabled: true,
  groceryUseUpTasks: false,
  groceryUseUpLeadDays: GROCERY_USE_UP_LEAD_DAYS_DEFAULT,
  groceryUseUpTaskCategory: null,
  mealShortfallTasks: false,
  mealLogPrompt: true,
  mealProduceCheck: false,
  nutritionTargets: {},
  foodLogPinnedNutrients: [...DEFAULT_FOOD_LOG_PINNED_NUTRIENTS],
  nutritionLimits: [],
  limitWarnPercent: DEFAULT_LIMIT_WARN_PERCENT,
  limitsTodayShown: false,
  limitsTodayHidden: [],
  goalsTodayShown: false,
  goalsTodayHidden: [],
  limitWarningTasks: false,
  limitWarningTaskCategory: null,
  limitWarningDeclined: [],
  limitWarningAutoSlips: {},
  goalTargetTasks: false,
  goalTargetTaskCategory: null,
  goalTargetDeclined: [],
  healthWriteNutrients: [...DEFAULT_HEALTH_WRITE_NUTRIENTS],
  keepOpenAfterFoodLog: false,
  mealShortfallLeadDays: MEAL_SHORTFALL_LEAD_DAYS_DEFAULT,
  mealShortfallTaskCategory: null,
  mealLogNudgeTasks: false,
  mealLogNudgeTaskCategory: null,
  mealThawTasks: false,
  mealThawTaskCategory: null,
  leftoverUseUpTasks: true,
  leftoverUseUpTaskCategory: null,
  useUpTaskCap: null,
  remindersImportEnabled: false,
  remindersImportListId: null,
  remindersImportConfirmedListId: null,
  remindersImportDelete: true,
  groceryImportEnabled: false,
  groceryImportListId: null,
  groceryImportConfirmedListId: null,
  groceryImportDelete: true,
  groceryImportTwoWay: false,
  groceryImportAutoBought: true,
  remindersImportReview: true,
  reminderCaptures: [],
  calendarReadEnabled: false,
  calendarIds: [],
  vacationHiddenCalendarIds: [],
  calendarColors: {},
  onCallCalendarIds: [],
  onCallWords: [],
  calendarEventCategory: null,
  reminderMeetingNudgeEnabled: true,
  calendarPeopleHistory: true,
  mergeDuplicateEvents: true,
  deadlineCalendarId: null,
  completionCalendarId: null,
  mealCalendarId: null,
  calendarRequestDeviceId: null,
  calendarRequestCalendarId: null,
  calendarRequestAsksFirst: false,
  healthRulesDeviceId: null,
  healthReadEnabled: false,
  healthWriteEnabled: false,
  healthFoodWriteRefusalSeen: false,
  workoutHealthWrite: false,
  workoutSheetEnabled: false,
  workoutSheetUrl: '',
  healthWorkoutWriteRefusalSeen: false,
  weightUnit: 'kg',
  waterUnit: 'ml',
  standardDrinkGrams: 14,
  workoutsEnabled: false,
  writingEnabled: true,
  workoutUnit: 'kg',
  workoutDistanceUnit: 'm',
  workoutBodyweightKg: null,
  dumbbellEntry: 'each',
  defaultGymId: null,
  currentProgramId: null,
  plateInventory: DEFAULT_PLATE_INVENTORY,
  defaultRestSeconds: DEFAULT_REST_SECONDS,
  moodContextSources: NO_MOOD_CONTEXT_SOURCES,
  weightGoal: null,
  sleepGoalMinutes: null,
  maxHeartRate: null,
  journalWordGoal: null,
  journalCustomPrompts: [],
  waterExerciseBoost: null,
  activeEnergyBoost: null,
  proteinPerWeight: null,
  bodyProfile: { ...EMPTY_BODY_PROFILE },
  healthTodayShown: false,
  stepGoal: null,
  shortNightNoteEnabled: true,
  shortNightMinutes: SHORT_NIGHT_MINUTES_DEFAULT,
  healthTodayHidden: [],
  healthTasks: false,
  healthTaskCategory: null,
  healthRules: [],
  projectReviewTasks: true,
  projectReviewTaskCategory: null,
  birthdayTasks: true,
  birthdayLeadDays: DEFAULT_BIRTHDAY_LEAD_DAYS,
  birthdayTaskCategory: null,
  birthdayGiftTasks: false,
  birthdayGiftLeadDays: DEFAULT_BIRTHDAY_GIFT_LEAD_DAYS,
  birthdayGiftTaskCategory: null,
  reachOutTasks: true,
  reachOutTaskCategory: null,
  waitingFollowUpTasks: false,
  waitingFollowUpTaskCategory: null,
  pantryCheckTasks: false,
  pantryCheckTaskCategory: null,
  pantryReviewTasks: false,
  pantryReviewTaskCategory: null,
  pantryReviewLastDayKey: null,
  lastDeloadAppliedDayKey: null,
  supplyReorderTasks: true,
  supplyReorderTaskCategory: null,
  calendarReviewTasks: false,
  calendarReviewTaskCategory: null,
  calendarReviewLastDayKey: null,
  calendarReviewTimeSegment: null,
  eventDetailsTasks: false,
  eventDetailsTaskCategory: null,
  onCallSwapTasks: true,
  onCallSwapTaskCategory: null,
  onCallSwapIgnoredCalendarIds: [],
  onCallSwapHomePlaceId: null,
  eventDetailsLastDayKey: null,
  eventDetailsSkipped: {},
  weatherTasks: false,
  weatherTaskCategory: null,
  weatherRules: [],
  eventTasks: false,
  eventTaskCategory: null,
  eventRules: [],
  moodEventTags: [],
  pinnedSymptoms: [],
  symptomDetails: [],
  generatorEstimates: {},
  eventTaskHandled: {},
  travelTasks: false,
  travelTaskCategory: null,
  travelLeadMinutes: TRAVEL_LEAD_MINUTES_DEFAULT,
  travelArriveEarlyMinutes: 0,
  travelPinBeforeTime: null,
  travelLeadByCalendar: {},
  travelOffCalendars: [],
  travelEventPrefs: {},
  travelEstimates: false,
  travelCompareModes: true,
  travelMode: 'driving',
  travelWalkUnderMinutes: 0,
  travelOriginPlaceId: null,
  sunLocation: null,
  holidaySet: 'us',
  customHolidays: [],
  travelTaskHandled: {},
  wakeUpTasks: false,
  wakeUpTaskCategory: null,
  wakeUpUsualMinutes: WAKE_UP_DEFAULT_USUAL_MINUTES,
  wakeUpGetReadyMinutes: WAKE_UP_DEFAULT_GET_READY_MINUTES,
  wakeUpTaskHandled: {},
  wakeUpAlarmApplied: {},
  wakeUpAlarmIds: {},
  transitAlerts: false,
  transitLines: [],
  transitHeadsUp: false,
  transitHeadsUpTime: TRANSIT_HEADS_UP_TIME_DEFAULT,
  transitHeadsUpMorningOnly: false,
  screenTimeTasks: false,
  screenTimeUsage: false,
  screenTimeTaskCategory: null,
  screenTimeRules: [],
  blockOfferTasks: false,
  blockOfferTaskCategory: null,
  blockOfferRules: [],
  speedBumpRules: [],
  speedBumpWarnMinutes: 0,
  speedBumpResetHours: 0,
  moodLogTasks: false,
  moodLogTaskCategory: null,
  moodLogLastDayKey: null,
  morningCheckInLastDayKey: null,
  beatLastDayKey: null,
  moodLogTimeSegments: [],
  journalLogTasks: false,
  journalLogTaskCategory: null,
  journalLogLastDayKey: null,
  journalLogTimeSegments: [],
  dreamLogTasks: false,
  dreamLogTaskCategory: null,
  symptomTasks: false,
  symptomTaskCategory: null,
  dreamLogLastDayKey: null,
  wanikaniTasks: false,
  wanikaniTaskCategory: null,
  wanikaniReviewThreshold: WANIKANI_REVIEW_THRESHOLD_DEFAULT,
  wanikaniLessonsPerDay: null,
  wanikaniApprenticeCap: WANIKANI_APPRENTICE_CAP_DEFAULT,
  wanikaniNotify: false,
  wanikaniClientLink: '',
  wanikaniReviewState: WANIKANI_INITIAL_REVIEW_STATE,
  wanikaniLessonsLastDayKey: null,
  frankiTasks: false,
  frankiTaskCategory: null,
  frankiServer: '',
  recordmendationsTasks: false,
  recordmendationsTaskCategory: null,
  recordmendationsServer: '',
  frankiReviewThreshold: FRANKI_REVIEW_THRESHOLD_DEFAULT,
  frankiReadTasks: true,
  frankiReviewState: REVIEW_WAVE_INITIAL_STATE,
  frankiReadSpent: null,
  frankiCramTasks: false,
  frankiCramSpent: null,
  frankiReviewMode: FRANKI_REVIEW_MODE_DEFAULT,
  frankiGoalMinutes: null,
  frankiCountReading: true,
  frankiDailyLastDayKey: null,
  frankiGoalLastDayKey: null,
  moodNudgeTasks: false,
  moodNudgeTaskCategory: null,
  moodNudgeAfterDays: DEFAULT_MOOD_NUDGE_AFTER_DAYS,
  moodNudgeLastDayKey: null,
  weekendNudgeTasks: false,
  weekendNudgeTaskCategory: null,
  weekendNudgeLeadDays: WEEKEND_NUDGE_LEAD_DAYS_DEFAULT,
  weekendNudgePlanThreshold: WEEKEND_NUDGE_PLAN_THRESHOLD_DEFAULT,
  weekendNudgeLastWeekendKey: null,
  backfillTasks: false,
  backfillTaskCategory: null,
  backfillThreshold: BACKFILL_THRESHOLD_DEFAULT,
  backfillLastDayKeys: {},
  weighInTasks: false,
  waterShortfallTasks: false,
  waterShortfallTaskCategory: null,
  waterShortfallDeclinedDayKey: null,
  snackNudgeTasks: false,
  snackNudgeTaskCategory: null,
  bookEventTasks: false,
  bookEventTaskCategory: null,
  snackNudgeDeclinedDayKey: null,
  snackNudgeFromHour: DEFAULT_SNACK_NUDGE_FROM_HOUR,
  snackNudgeSharePercent: DEFAULT_SNACK_NUDGE_SHARE_PERCENT,
  produceNudgeTasks: false,
  produceFloorTasks: false,
  produceFloorTaskCategory: null,
  produceFloorDeclinedWeekKey: null,
  produceFloorCount: DEFAULT_PRODUCE_FLOOR,
  produceNudgeTaskCategory: null,
  produceNudgeDeclinedDayKey: null,
  produceNudgeFromHour: DEFAULT_PRODUCE_NUDGE_FROM_HOUR,
  produceNudgeGoal: DEFAULT_PRODUCE_NUDGE_GOAL,
  weighInTaskCategory: null,
  weighInEveryDays: DEFAULT_WEIGH_IN_EVERY_DAYS,
  weighInLastDayKey: null,
  weighInDeclinedDayKey: null,
  bloodPressureTasks: false,
  bloodPressureTaskCategory: null,
  bloodPressureEveryDays: DEFAULT_BLOOD_PRESSURE_EVERY_DAYS,
  bloodPressureLastDayKey: null,
  bloodPressureDeclinedDayKey: null,
  patchNotesQaStatus: {},
  defaultProjectNudgeCadenceDays: 0,
  mealPlanNudgeEnabled: false,
  mealPlanNudgeIgnoresVacation: false,
  mealPlanNudgeSlots: [...MEAL_PLAN_NUDGE_SLOTS],
  tabRoutes: [...DEFAULT_TAB_ROUTES],
  showTabNames: true,
  menuArrangement: EMPTY_MENU_ARRANGEMENT,
  mealPlanNudgeWeekday: DEFAULT_MEAL_PLAN_NUDGE_WEEKDAY,
  mealPlanNudgeTime: DEFAULT_MEAL_PLAN_NUDGE_TIME,
  mealPlanNudgeTaskCategory: null,
  mealPlanNudgeLastFiredWeekKey: null,
  mealPlanNudgeGroupId: null,
  newTaskDefaults: DEFAULT_NEW_TASK_DEFAULTS,
  recentSearches: [],
  chipUses: {},
  lastVisitedScreen: null,
  recentScreens: [],
  initialized: false,

  initialize(opts) {
    // Every read below goes through one SELECT of the whole settings table
    // rather than one per key: this runs on the synchronous startup path and
    // there are ~180 of them, which was ~180 round trips through the bridge
    // before the first screen could render. The local shadows the imported
    // `dbGetSetting` so each read reads exactly as it did, and it is safe
    // because nothing in this function writes a key it later reads back (the
    // one write, `appFont` below, happens after its own read).
    const storedSettings = dbGetAllSettings();
    const dbGetSetting = (key: string): string | null => storedSettings.get(key) ?? null;

    const resetTime = dbGetSetting('dayResetTime') ?? '00:00';
    const morningStart = dbGetSetting('morningStart') ?? '06:00';
    const afternoonStart = dbGetSetting('afternoonStart') ?? '12:00';
    const eveningStart = dbGetSetting('eveningStart') ?? '18:00';
    const nightStart = dbGetSetting('nightStart') ?? '21:00';
    const activeHoursStart = dbGetSetting('activeHoursStart') ?? '08:00';
    const activeHoursEnd = dbGetSetting('activeHoursEnd') ?? '22:00';
    const quietHoursStart = dbGetSetting('quietHoursStart') || null;
    const quietHoursEnd = dbGetSetting('quietHoursEnd') || null;
    const themeMode = (dbGetSetting('themeMode') as ThemeMode | null) ?? 'dark';
    const textSize = parseTextSize(dbGetSetting('textSize'));
    const storedFont = dbGetSetting('appFont');
    const appFontRandomize = dbGetSetting('appFontRandomize') === 'true';
    const appFontPool = parseAppFontPool(dbGetSetting('appFontPool'));
    let appFont = isAppFont(storedFont) ? storedFont : DEFAULT_APP_FONT;
    // Only on the load that opens the app. This also runs after every sync
    // that brings a setting, and 'appFont' is a synced setting: picking again
    // there changed the font mid-session and sent the pick to the other
    // devices, each of which picked again on receiving it and sent its own
    // back. The MCP replica runs this too, and has no font to pick.
    if (appFontRandomize && opts?.coldStart) {
      // Written back to 'appFont' itself, not just held in memory — every
      // other reader (widget sync, sync tracking, the next preloadAppFont
      // call) reads that one key and must not need to know randomization
      // exists.
      const picked = pickRandomAppFont(appFontPool);
      if (picked) {
        appFont = picked;
        dbSetSetting('appFont', appFont);
      }
    }
    const use24HourTime = dbGetSetting('use24HourTime') === 'true';
    const weekStartsOn: WeekStart = dbGetSetting('weekStartsOn') === '1' ? 1 : 0;
    const fabHand: FabHand = dbGetSetting('fabHand') === 'left' ? 'left' : 'right';
    const storedMapsApp = dbGetSetting('mapsApp');
    const mapsApp: MapsApp = MAPS_APPS.find(a => a === storedMapsApp) ?? 'apple';
    const placeSuggestionsEnabled = dbGetSetting('placeSuggestionsEnabled') === 'true';
    // Defaults on rather than off, so an install that predates the setting
    // keeps the haptics it already had.
    const hapticsEnabled = dbGetSetting('hapticsEnabled') !== 'false';
    // Same reasoning as hapticsEnabled above: defaults on so an install that
    // predates the setting keeps shake-to-undo working.
    const shakeToUndoEnabled = dbGetSetting('shakeToUndoEnabled') !== 'false';
    const beatSoundEnabled = dbGetSetting('beatSoundEnabled') === 'true';
    const pushupSoundEnabled = dbGetSetting('pushupSoundEnabled') === 'true';
    const restChimeEnabled = dbGetSetting('restChimeEnabled') !== 'false';
    const beatLastDayKey = dbGetSetting('beatLastDayKey') || null;
    const confirmBeforeDeleting = dbGetSetting('confirmBeforeDeleting') !== 'false';
    const storedSort = dbGetSetting('sortOption') as SortOption | null;
    const sortOption: SortOption =
      storedSort && SORT_OPTIONS.includes(storedSort) ? storedSort : 'default';
    const filterPriorities = parseFilterArray<Priority>(dbGetSetting('filterPriorities'), 4);
    const filterEfforts = parseFilterArray<Effort>(dbGetSetting('filterEfforts'), 6);
    const filterTypes = parseTaskTypeFilters(dbGetSetting('filterTypes'));
    const storedProjectSort = dbGetSetting('projectSortOption') as ProjectSortOption | null;
    const projectSortOption: ProjectSortOption =
      storedProjectSort && PROJECT_SORT_VALUES.includes(storedProjectSort) ? storedProjectSort : 'manual';
    const storedRecipeSort = dbGetSetting('recipeSortOption') as RecipeSortOption | null;
    const recipeSortOption: RecipeSortOption =
      storedRecipeSort && RECIPE_SORT_OPTIONS.includes(storedRecipeSort) ? storedRecipeSort : 'default';
    const recipeLovedOnly = dbGetSetting('recipeLovedOnly') === 'true';
    const dailyAgendaEnabled = dbGetSetting('dailyAgendaEnabled') === 'true';
    const dailyAgendaTime = dbGetSetting('dailyAgendaTime') ?? '08:00';
    const dailyAgendaSpoken = dbGetSetting('dailyAgendaSpoken') === 'true';
    const tripReminderEnabled = dbGetSetting('tripReminderEnabled') === 'true';
    // `!== 'false'` rather than `=== 'true'`: this defaults on, so an install
    // that predates the row reads as enabled rather than silently opting out.
    const backgroundRefreshEnabled = dbGetSetting('backgroundRefreshEnabled') !== 'false';
    const appLockEnabled = dbGetSetting('appLockEnabled') === 'true';
    const appLockGraceSeconds = parseGraceSeconds(dbGetSetting('appLockGraceSeconds'));
    const journalLockEnabled = dbGetSetting('journalLockEnabled') === 'true';
    // `!== 'false'` rather than `=== 'true'`: this defaults on, so an install
    // that predates the setting starts with it rather than without it.
    const postponeCheckEnabled = dbGetSetting('postponeCheckEnabled') !== 'false';
    const postponeCheckThreshold = parsePostponeThreshold(dbGetSetting('postponeCheckThreshold'));
    const slotInMaxWaitDays = parseSlotInMaxWaitDays(dbGetSetting('slotInMaxWaitDays'));
    const vacationMode = dbGetSetting('vacationMode') === 'true';
    const vacationStart = dbGetSetting('vacationStart') ?? null;
    const vacationEnd = dbGetSetting('vacationEnd') || null;
    const vacationScheduledStart = dbGetSetting('vacationScheduledStart') || null;
    const vacationEndedAt = dbGetSetting('vacationEndedAt') || null;
    const vacationDrivenBy = dbGetSetting('vacationDrivenBy') || null;
    const activeListDrivenBy = dbGetSetting('activeListDrivenBy') || null;
    const destinationForecastEnabled = dbGetSetting('destinationForecastEnabled') === 'true';
    const autoRemoveExpiredTasks = parseExpiredTaskGrace(dbGetSetting('autoRemoveExpiredTasks'));
    // Still read from the 'autoArchiveProjectsOnComplete' key: the behaviour
    // changed from archiving to completing, but the question the toggle asks
    // ("finish this project for me when its last task is done") did not, so an
    // install that had it on keeps it on rather than being silently reset. Same
    // read-time migration autoRemoveExpiredTasks above uses for its own rename.
    const autoCompleteProjectsOnDone = dbGetSetting('autoArchiveProjectsOnComplete') === 'true';
    const focusWorkCapMinutes = parseFocusWorkCapMinutes(dbGetSetting('focusWorkCapMinutes'));
    const focusDefaultWorkMinutes = parseFocusDefaultWorkMinutes(dbGetSetting('focusDefaultWorkMinutes'));
    const focusRestAfterTasks = parseFocusRestAfterTasks(dbGetSetting('focusRestAfterTasks'));
    const focusRestAfterMinutes = parseFocusRestAfterMinutes(dbGetSetting('focusRestAfterMinutes'));
    const focusRestMinutes = parseFocusRestMinutes(dbGetSetting('focusRestMinutes'));
    const focusLongRestEvery = parseFocusLongRestEvery(dbGetSetting('focusLongRestEvery'));
    const focusLongRestMinutes = parseFocusLongRestMinutes(dbGetSetting('focusLongRestMinutes'));
    const focusShieldEnabled = dbGetSetting('focusShieldEnabled') === 'true';
    const penaltyShieldEnabled = dbGetSetting('penaltyShieldEnabled') === 'true';
    const blockAppRemoval = dbGetSetting('blockAppRemoval') === 'true';
    const rewardsEnabled = dbGetSetting('rewardsEnabled') === 'true';
    const rewardGoalId = dbGetSetting('rewardGoalId') || null;
    const rewardGoalPlan = parseGoalPlan(dbGetSetting('rewardGoalPlan'));
    const rewardListProjectId = dbGetSetting('rewardListProjectId') || null;
    const bountyLimit = parseBountyLimit(dbGetSetting('bountyLimit'));
    const rewardWeeklyBudgetMinor = parseWeeklyBudget(dbGetSetting('rewardWeeklyBudgetMinor'));
    const rewardSalesTaxPercent = parseSalesTaxPercent(dbGetSetting('rewardSalesTaxPercent'));
    const gateShieldEnabled = dbGetSetting('gateShieldEnabled') === 'true';
    const penaltyShieldUntil = dbGetSetting('penaltyShieldUntil') || null;
    const penaltyShieldReason = dbGetSetting('penaltyShieldReason') || null;
    const completedRetentionDays = parseRetentionDays(dbGetSetting('completedRetentionDays'));
    const defaultReminderLeadMinutes = parseDefaultReminderLeadMinutes(dbGetSetting('defaultReminderLeadMinutes'));
    const hideCategories = dbGetSetting('hideCategories') === 'true';
    const hideGroceryRecipeNames = dbGetSetting('hideGroceryRecipeNames') === 'true';
    const collapsedCategories = parseCategoryNames(dbGetSetting('collapsedCategories'));
    const collapsedRecipeSections = parseCollapsedRecipeSections(dbGetSetting('collapsedRecipeSections'));
    const collapsedGroceryGroups = parseCollapsedGroceryGroups(dbGetSetting('collapsedGroceryGroups'));
    const recentSearches = parseRecentSearches(dbGetSetting('recentSearches'));
    const chipUses = parseChipUses(dbGetSetting('chipUses'));
    const simpleTaskForm = dbGetSetting('simpleTaskForm') === 'true';
    const simpleMode = dbGetSetting('simpleMode') === 'true';
    const hideHelpText = dbGetSetting('hideHelpText') === 'true';
    // Never asked, on a Mac, is on (`shouldDefaultMirroringOn`). Decided here, on every
    // initialize, rather than once by a hook after launch: this runs again after each
    // sync that applied rows, entering or leaving demo mode and a restore, and a default
    // set once from outside was read back as the stored `false` by the first of those.
    const storedMirroring = dbGetSetting('mirroringMode');
    const mirroringMode = storedMirroring === 'true' || shouldDefaultMirroringOn(storedMirroring, deviceIsMac());
    const todayWideLayout: TodayWideLayout = dbGetSetting('todayWideLayout') === 'list' ? 'list' : 'board';
    const todayGlanceModes = parseGlanceModes(dbGetSetting('todayGlanceModes'));
    const workMode = parseWorkMode(dbGetSetting('workMode'));
    const biostatsChipPin = dbGetSetting('biostatsChipPin') || null;
    const sidebarCollapsed = dbGetSetting('sidebarCollapsed') === 'true';
    const sidebarWidth = parsePaneWidth(dbGetSetting('sidebarWidth'));
    const listPaneWidth = parsePaneWidth(dbGetSetting('listPaneWidth'));
    const boardPaneWidth = parsePaneWidth(dbGetSetting('boardPaneWidth'));
    // `!== 'false'`, not `=== 'true'` — defaults on, same reasoning as
    // hapticsEnabled/shakeToUndoEnabled above.
    const timerLiveActivity = dbGetSetting('timerLiveActivity') !== 'false';
    // Same `!== 'false'` reasoning, for the shopping-trip Live Activity.
    const tripLiveActivity = dbGetSetting('tripLiveActivity') !== 'false';
    // And for the leave-by one.
    const leaveLiveActivity = dbGetSetting('leaveLiveActivity') !== 'false';
    const leaveBanner = dbGetSetting('leaveBanner') !== 'false';
    const alarmLiveActivity = dbGetSetting('alarmLiveActivity') !== 'false';
    const storedLeaveWindow = parseInt(dbGetSetting('leaveWindowMinutes') ?? '', 10);
    const leaveWindowMinutes = clampLeaveWindowMinutes(Number.isFinite(storedLeaveWindow) ? storedLeaveWindow : undefined);
    // And again for the focus session's.
    const focusLiveActivity = dbGetSetting('focusLiveActivity') !== 'false';
    // And for the workout's.
    const workoutLiveActivity = dbGetSetting('workoutLiveActivity') !== 'false';
    const exerciseImagesEnabled = dbGetSetting('exerciseImagesEnabled') === 'true';
    const focusHideTimers = dbGetSetting('focusHideTimers') === 'true';
    const focusBreaksEnabled = dbGetSetting('focusBreaksEnabled') !== 'false';
    // Same `!== 'false'`: the groceries/recipes/meal plan area is on unless
    // someone has turned it off, so no existing install loses it.
    const kitchenEnabled = dbGetSetting('kitchenEnabled') !== 'false';
    const storedMealsOnToday = dbGetSetting('mealsOnToday');
    // 'strip' and 'block' are the retired values (see MealsOnToday). Anything
    // that isn't 'off' or 'top' means "show me the day's meals in the list",
    // so they read forward rather than falling through to a default that
    // happens to agree. Read-time only: nothing rewrites the stored row, the
    // same call normalizeAisleOrder makes.
    const mealsOnToday: MealsOnToday =
      storedMealsOnToday === 'off' ? 'off' : storedMealsOnToday === 'top' ? 'top' : 'inline';
    const storedUnitSystem = dbGetSetting('unitSystem') as UnitSystem | null;
    const unitSystem: UnitSystem =
      storedUnitSystem && UNIT_SYSTEMS.includes(storedUnitSystem) ? storedUnitSystem : 'asWritten';
    const cookTextSize = parseCookTextSize(dbGetSetting('cookTextSize'));
    const currencySymbol = parseCurrencySymbol(dbGetSetting('currencySymbol'));
    // Same TEXT-column parse as defaultProjectNudgeCadenceDays: missing or
    // unparseable reads as 0, not set, and a stored count is held to the cap
    // the Settings stepper has.
    const storedHousehold = Math.round(Number(dbGetSetting('householdServings')));
    const householdServings = Number.isFinite(storedHousehold) && storedHousehold > 0
      ? Math.min(storedHousehold, MAX_HOUSEHOLD_SERVINGS)
      : 0;
    // Defaults on, like hapticsEnabled — but unlike it, "on" here is a change
    // for an existing install rather than a preservation of what it had. It's
    // safe to default on anyway because nothing is backfilled: no cook task
    // exists for any meal already on the calendar, only for ones planned after
    // the update.
    const mealCookTasks = dbGetSetting('mealCookTasks') !== 'false';
    // '' persists as "no category", matching how newTaskDefaults.category reads.
    const storedCookCategory = dbGetSetting('mealCookTaskCategory');
    const mealCookTaskCategory = storedCookCategory ? storedCookCategory : null;
    // Absent (an install upgrading into this) reads as the default set rather
    // than as none, so the meal tasks are live on arrival for the three meals
    // a day is counted out of — the fold replaces cook tasks, which were on by
    // default too, and a silent "none" would read as the feature having gone.
    // An explicit "[]" is a real answer and stays one; only a missing row falls
    // back.
    const storedMealSlots = dbGetSetting('mealSlotsEnabled');
    const mealSlotsEnabled = parseMealSlots(storedMealSlots);
    const mealSlotTasksWrittenThroughDayKey = dbGetSetting('mealSlotTasksWrittenThroughDayKey') || null;
    const storedMealSlotStepEstimates = dbGetSetting('mealSlotStepEstimates');
    let mealSlotStepEstimates: Record<string, number> = {};
    if (storedMealSlotStepEstimates) {
      try {
        mealSlotStepEstimates = JSON.parse(storedMealSlotStepEstimates);
      } catch {
        mealSlotStepEstimates = {};
      }
    }
    // Both default on, same reading as mealCookTasks above.
    const cookRecapEnabled = dbGetSetting('cookRecapEnabled') !== 'false';
    const restockOfferEnabled = dbGetSetting('restockOfferEnabled') !== 'false';
    const leftoverPromptOptOuts = parseLeftoverOptOuts(dbGetSetting('leftoverPromptOptOuts'));
    const runningLowAddsToList = dbGetSetting('runningLowAddsToList') !== 'false';
    // Reads `!== 'false'` like the booleans above it, so an install that
    // predates this setting gets the default without a migration.
    const productLookupEnabled = dbGetSetting('productLookupEnabled') !== 'false';
    // Same `!== 'false'` reading, same reason: defaults on, and an install
    // that predates the setting gets that default without a migration. It
    // being on doesn't make the model run — the device still has to have one
    // (see aiRouting.ts).
    const onDeviceAiEnabled = dbGetSetting('onDeviceAiEnabled') !== 'false';
    // `=== 'true'`, the safe reading of a missing row: this one defaults OFF,
    // and an install that predates it has a catalog full of items whose next
    // trip would otherwise start writing tasks nobody asked for.
    const groceryUseUpTasks = dbGetSetting('groceryUseUpTasks') === 'true';
    // The missing row is checked before the number, not through it: zero is a
    // real answer here ("on the use-by day"), and Number(null) is 0 — so
    // parsing first would read every install that predates this setting as
    // having deliberately chosen no lead time at all.
    const storedUseUpLead = dbGetSetting('groceryUseUpLeadDays');
    // `storedUseUpLead ?` rather than a null check alone: '' is the other way
    // a row can say nothing, and Number('') is 0 too. '0' is a non-empty
    // string, so a real zero still parses.
    const parsedUseUpLead = storedUseUpLead ? Number(storedUseUpLead) : Number.NaN;
    const groceryUseUpLeadDays =
      Number.isFinite(parsedUseUpLead)
      && parsedUseUpLead >= GROCERY_USE_UP_LEAD_DAYS_MIN
      && parsedUseUpLead <= GROCERY_USE_UP_LEAD_DAYS_MAX
        ? Math.round(parsedUseUpLead)
        : GROCERY_USE_UP_LEAD_DAYS_DEFAULT;
    // '' persists as "no category", matching mealCookTaskCategory above.
    const storedUseUpCategory = dbGetSetting('groceryUseUpTaskCategory');
    const groceryUseUpTaskCategory = storedUseUpCategory ? storedUseUpCategory : null;
    // `!== 'false'`: this one defaults ON, unlike groceryUseUpTasks — an
    // install that predates it has no row, and the missing-row reading has to
    // land on the default the feature ships with.
    const leftoverUseUpTasks = dbGetSetting('leftoverUseUpTasks') !== 'false';
    const storedLeftoverCategory = dbGetSetting('leftoverUseUpTaskCategory');
    const leftoverUseUpTaskCategory = storedLeftoverCategory ? storedLeftoverCategory : null;
    // '' persists as "no cap", same reading as vacationEnd/groceryUseUpTaskCategory.
    const storedUseUpTaskCap = dbGetSetting('useUpTaskCap');
    const parsedUseUpTaskCap = storedUseUpTaskCap ? Number(storedUseUpTaskCap) : Number.NaN;
    const useUpTaskCap =
      Number.isFinite(parsedUseUpTaskCap)
      && parsedUseUpTaskCap >= USE_UP_TASK_CAP_MIN
      && parsedUseUpTaskCap <= USE_UP_TASK_CAP_MAX
        ? Math.round(parsedUseUpTaskCap)
        : null;
    const remindersImportEnabled = dbGetSetting('remindersImportEnabled') === 'true';
    // `!== 'false'`, not `=== 'true'`, because this one defaults ON — an
    // install that predates the setting has no row, and the usual comparison
    // would read that absence as "apply without asking", which is the opposite
    // of the safe default. Same pattern as hapticsEnabled above.
    const remindersImportReview = dbGetSetting('remindersImportReview') !== 'false';
    const remindersImportListId = dbGetSetting('remindersImportListId') || null;
    const remindersImportConfirmedListId = dbGetSetting('remindersImportConfirmedListId') || null;
    // `!== 'false'` again, and here it's the more important of the two: an
    // install that predates the setting has already been deleting reminders,
    // and reading the missing row as "off" would silently switch it to leaving
    // them behind — duplicating every capture the name index didn't catch.
    const remindersImportDelete = dbGetSetting('remindersImportDelete') !== 'false';
    const groceryImportEnabled = dbGetSetting('groceryImportEnabled') === 'true';
    const groceryImportListId = dbGetSetting('groceryImportListId') || null;
    const groceryImportConfirmedListId = dbGetSetting('groceryImportConfirmedListId') || null;
    const groceryImportDelete = dbGetSetting('groceryImportDelete') !== 'false';
    const groceryImportTwoWay = dbGetSetting('groceryImportTwoWay') === 'true';
    const groceryImportAutoBought = dbGetSetting('groceryImportAutoBought') !== 'false';
    const reminderCaptures = parseReminderCaptures(dbGetSetting('reminderCaptures'));
    const calendarReadEnabled = dbGetSetting('calendarReadEnabled') === 'true';
    const calendarIds = parseCalendarIds(dbGetSetting('calendarIds'));
    const vacationHiddenCalendarIds = parseCalendarIds(dbGetSetting('vacationHiddenCalendarIds'));
    const calendarColors = parseCalendarColors(dbGetSetting('calendarColors'));
    const onCallCalendarIds = parseCalendarIds(dbGetSetting('onCallCalendarIds'));
    const onCallWords = parseOnCallWords(dbGetSetting('onCallWords'));
    // '' persists as "not chosen", matching mealCookTaskCategory. Nothing
    // creates the category from here — see ensureCalendarEventCategory, which
    // runs once the categories themselves have loaded.
    const calendarEventCategory = dbGetSetting('calendarEventCategory') || null;
    // Missing row (fresh install, or one that predates this setting) reads as
    // on — same "absent means the default behavior" rule remindersImportDelete
    // uses, so an existing calendar-read user doesn't lose the nudge silently.
    const reminderMeetingNudgeEnabled = dbGetSetting('reminderMeetingNudgeEnabled') !== 'false';
    const calendarPeopleHistory = dbGetSetting('calendarPeopleHistory') !== 'false';
    const mergeDuplicateEvents = dbGetSetting('mergeDuplicateEvents') !== 'false';
    const deadlineCalendarId = dbGetSetting('deadlineCalendarId') || null;
    const completionCalendarId = dbGetSetting('completionCalendarId') || null;
    const mealCalendarId = dbGetSetting('mealCalendarId') || null;
    const calendarRequestDeviceId = dbGetSetting('calendarRequestDeviceId') || null;
    const healthRulesDeviceId = dbGetSetting('healthRulesDeviceId') || null;
    const calendarRequestCalendarId = dbGetSetting('calendarRequestCalendarId') || null;
    const calendarRequestAsksFirst = dbGetSetting('calendarRequestAsksFirst') === 'true';
    const healthReadEnabled = dbGetSetting('healthReadEnabled') === 'true';
    const healthWriteEnabled = dbGetSetting('healthWriteEnabled') === 'true';
    const healthFoodWriteRefusalSeen = dbGetSetting('healthFoodWriteRefusalSeen') === 'true';
    const workoutHealthWrite = dbGetSetting('workoutHealthWrite') === 'true';
    const workoutSheetEnabled = dbGetSetting('workoutSheetEnabled') === 'true';
    const workoutSheetUrl = dbGetSetting('workoutSheetUrl') ?? '';
    const healthWorkoutWriteRefusalSeen = dbGetSetting('healthWorkoutWriteRefusalSeen') === 'true';
    // Anything that isn't 'lb' reads as kilograms, so a stored value from a
    // future unit this build doesn't know about degrades to the default rather
    // than to undefined.
    const weightUnit: WeightUnit = dbGetSetting('weightUnit') === 'lb' ? 'lb' : 'kg';
    const waterUnit: WaterUnit = dbGetSetting('waterUnit') === 'flOz' ? 'flOz' : 'ml';
    const standardDrinkGrams = normalizeStandardDrinkGrams(dbGetSetting('standardDrinkGrams'));
    setDisplayDrinkGrams(standardDrinkGrams);
    const workoutsEnabled = dbGetSetting('workoutsEnabled') === 'true';
    const writingEnabled = dbGetSetting('writingEnabled') !== 'false';
    // As weightUnit: anything that isn't 'lb' reads as kilograms.
    const workoutUnit: WeightUnit = dbGetSetting('workoutUnit') === 'lb' ? 'lb' : 'kg';
    // Anything that isn't 'ft' reads as meters.
    const workoutDistanceUnit: DistanceUnit = dbGetSetting('workoutDistanceUnit') === 'ft' ? 'ft' : 'm';
    const workoutBodyweightKg = parseWorkoutBodyweightKg(dbGetSetting('workoutBodyweightKg'));
    const dumbbellEntry: DumbbellEntry = dbGetSetting('dumbbellEntry') === 'pair' ? 'pair' : 'each';
    const plateInventory = parsePlateInventory(dbGetSetting('plateInventory'));
    const defaultGymId = dbGetSetting('defaultGymId') || null;
    const currentProgramId = dbGetSetting('currentProgramId') || null;
    const defaultRestSeconds = parseRestSeconds(dbGetSetting('defaultRestSeconds'));
    const moodContextSources = parseMoodContextSources(dbGetSetting('moodContextSources'));
    const moodEventTags = parseMoodEventTags(dbGetSetting('moodEventTags'));
    const pinnedSymptoms = parsePinnedSymptoms(dbGetSetting('pinnedSymptoms'));
    const symptomDetails = parseSymptomDetails(dbGetSetting('symptomDetails'));
    // Both parsers salvage rather than throw: an unreadable goal reads back as
    // no goal, and an unreadable profile as an empty one, so a blob written by
    // a future build can never stop the settings loading.
    const weightGoal = parseWeightGoal(dbGetSetting('weightGoal'));
    const sleepGoalMinutes = parseSleepGoal(dbGetSetting('sleepGoalMinutes'));
    const maxHeartRate = parseMaxHeartRate(dbGetSetting('maxHeartRate'));
    const journalWordGoal = parseJournalWordGoal(dbGetSetting('journalWordGoal'));
    const journalCustomPrompts = parseJournalCustomPrompts(dbGetSetting('journalCustomPrompts'));
    const waterExerciseBoost = parseWaterExerciseBoost(dbGetSetting('waterExerciseBoost'));
    const activeEnergyBoost = parseActiveEnergyBoost(dbGetSetting('activeEnergyBoost'));
    const proteinPerWeight = parseProteinPerWeight(dbGetSetting('proteinPerWeight'));
    const bodyProfile = parseBodyProfile(dbGetSetting('bodyProfile'));
    const healthTodayShown = shownFromStored(dbGetSetting('healthTodayShown'), dbGetSetting('healthCategory'), healthReadEnabled);
    const stepGoal = parseStepGoal(dbGetSetting('stepGoal'));
    const shortNightNoteEnabled = dbGetSetting('shortNightNoteEnabled') !== 'false';
    const shortNightMinutes = parseShortNightMinutes(dbGetSetting('shortNightMinutes'));
    const healthTodayHidden = parseHealthRowKeys(dbGetSetting('healthTodayHidden'));
    const healthTasks = dbGetSetting('healthTasks') === 'true';
    const healthTaskCategory = dbGetSetting('healthTaskCategory') || null;
    // Absent means never answered, so the shipped defaults apply; a stored but
    // unreadable value salvages what it can. Same pair weatherRules draws.
    const healthRules = loadRuleList('health', parseHealthRules, defaultHealthRules);
    // `!== 'false'`: defaults on, the same reading mealCookTasks takes — see
    // the field note for why this one isn't opt-in like the nudge beside it.
    const projectReviewTasks = dbGetSetting('projectReviewTasks') !== 'false';
    const projectReviewTaskCategory = dbGetSetting('projectReviewTaskCategory') || null;
    const birthdayTasks = dbGetSetting('birthdayTasks') !== 'false';
    const birthdayLeadDays = parseBirthdayLeadDays(dbGetSetting('birthdayLeadDays'));
    const birthdayTaskCategory = dbGetSetting('birthdayTaskCategory') || null;
    // Missing row reads as off, unlike birthdayTasks above — see the field's
    // own doc comment for why this one ships off.
    const birthdayGiftTasks = dbGetSetting('birthdayGiftTasks') === 'true';
    const birthdayGiftLeadDays = parseBirthdayGiftLeadDays(dbGetSetting('birthdayGiftLeadDays'));
    const birthdayGiftTaskCategory = dbGetSetting('birthdayGiftTaskCategory') || null;
    const reachOutTasks = dbGetSetting('reachOutTasks') !== 'false';
    const reachOutTaskCategory = dbGetSetting('reachOutTaskCategory') || null;
    // `=== 'true'`, the opt-in reading — see the field's own doc comment.
    const waitingFollowUpTasks = dbGetSetting('waitingFollowUpTasks') === 'true';
    const waitingFollowUpTaskCategory = dbGetSetting('waitingFollowUpTaskCategory') || null;
    // `=== 'true'`, the opt-in reading the nudge takes rather than the one
    // above it: this generator adds a surface rather than replacing one, so an
    // install that has never been asked stays silent. See the field note.
    const pantryCheckTasks = dbGetSetting('pantryCheckTasks') === 'true';
    const pantryCheckTaskCategory = dbGetSetting('pantryCheckTaskCategory') || null;
    // `=== 'true'` for the same opt-in reading pantryCheckTasks takes directly
    // above: an absent key is an install that has never been asked, and that
    // reads as off.
    const pantryReviewTasks = dbGetSetting('pantryReviewTasks') === 'true';
    const pantryReviewTaskCategory = dbGetSetting('pantryReviewTaskCategory') || null;
    const pantryReviewLastDayKey = dbGetSetting('pantryReviewLastDayKey') || null;
    const lastDeloadAppliedDayKey = dbGetSetting('lastDeloadAppliedDayKey') || null;
    // `=== 'true'` for pantryCheckTasks' reason directly above: this generator
    // adds a surface rather than replacing one, so an install that has never
    // been asked stays silent.
    const mealShortfallTasks = dbGetSetting('mealShortfallTasks') === 'true';
    // `!== 'false'` because this one defaults on — see the interface note.
    const mealLogPrompt = dbGetSetting('mealLogPrompt') !== 'false';
    const mealProduceCheck = dbGetSetting('mealProduceCheck') === 'true';
    const nutritionTargets = parseNutritionTargets(dbGetSetting('nutritionTargets'));
    const foodLogPinnedNutrients = parseFoodLogPinnedNutrients(dbGetSetting('foodLogPinnedNutrients'));
    const nutritionLimits = parseNutritionLimits(dbGetSetting('nutritionLimits'));
    const limitWarnPercent = clampLimitWarnPercent(parseInt(dbGetSetting('limitWarnPercent') ?? '', 10));
    const limitWarningTasks = dbGetSetting('limitWarningTasks') === 'true';
    const limitsTodayShown = shownFromStored(dbGetSetting('limitsTodayShown'), dbGetSetting('limitsTodayCategory'));
    const limitsTodayHidden = parseNutritionLimits(dbGetSetting('limitsTodayHidden'));
    const goalsTodayShown = shownFromStored(dbGetSetting('goalsTodayShown'), dbGetSetting('goalsTodayCategory'));
    const goalsTodayHidden = parseNutritionLimits(dbGetSetting('goalsTodayHidden'));
    const limitWarningTaskCategory = dbGetSetting('limitWarningTaskCategory') || null;
    const limitWarningDeclined = parseNutritionLimits(dbGetSetting('limitWarningDeclined'));
    const limitWarningAutoSlips = parseAutoSlips(dbGetSetting('limitWarningAutoSlips'));
    const goalTargetTasks = dbGetSetting('goalTargetTasks') === 'true';
    const goalTargetTaskCategory = dbGetSetting('goalTargetTaskCategory') || null;
    const goalTargetDeclined = parseNutritionLimits(dbGetSetting('goalTargetDeclined'));
    const healthWriteNutrients = parseHealthWriteNutrients(dbGetSetting('healthWriteNutrients'));
    const keepOpenAfterFoodLog = dbGetSetting('keepOpenAfterFoodLog') === 'true';
    const mealShortfallTaskCategory = dbGetSetting('mealShortfallTaskCategory') || null;
    // `=== 'true'` for mealShortfallTasks' own reason: adds a surface rather
    // than replacing one.
    const mealLogNudgeTasks = dbGetSetting('mealLogNudgeTasks') === 'true';
    const mealLogNudgeTaskCategory = dbGetSetting('mealLogNudgeTaskCategory') || null;
    // `=== 'true'` for the same reason again.
    const mealThawTasks = dbGetSetting('mealThawTasks') === 'true';
    const mealThawTaskCategory = dbGetSetting('mealThawTaskCategory') || null;
    // The missing row is checked before the number, exactly as
    // groceryUseUpLeadDays is and for the same reason: zero is a real answer
    // here ("tell me on the day"), and both Number(null) and Number('') are 0,
    // so parsing first would read every install that predates this setting as
    // having deliberately chosen no lead time at all.
    const storedShortfallLead = dbGetSetting('mealShortfallLeadDays');
    const parsedShortfallLead = storedShortfallLead ? Number(storedShortfallLead) : Number.NaN;
    const mealShortfallLeadDays =
      Number.isFinite(parsedShortfallLead)
      && parsedShortfallLead >= MEAL_SHORTFALL_LEAD_DAYS_MIN
      && parsedShortfallLead <= MEAL_SHORTFALL_LEAD_DAYS_MAX
        ? Math.round(parsedShortfallLead)
        : MEAL_SHORTFALL_LEAD_DAYS_DEFAULT;
    // Defaults ON, so an unset key reads as true rather than as false — the
    // `!== 'false'` test rather than `=== 'true'`, same shape every other
    // on-by-default setting here uses.
    const supplyReorderTasks = dbGetSetting('supplyReorderTasks') !== 'false';
    const supplyReorderTaskCategory = dbGetSetting('supplyReorderTaskCategory') || null;
    // `=== 'true'`, the same opt-in reading pantryCheckTasks takes and for the
    // same reason: this adds a surface rather than replacing one.
    const calendarReviewTasks = dbGetSetting('calendarReviewTasks') === 'true';
    const calendarReviewTaskCategory = dbGetSetting('calendarReviewTaskCategory') || null;
    const calendarReviewLastDayKey = dbGetSetting('calendarReviewLastDayKey') || null;
    const storedCalendarReviewTimeSegment = dbGetSetting('calendarReviewTimeSegment');
    const calendarReviewTimeSegment =
      storedCalendarReviewTimeSegment && NEW_TASK_TIME_SEGMENTS.includes(storedCalendarReviewTimeSegment as TimeOfDay)
        ? (storedCalendarReviewTimeSegment as TimeOfDay)
        : null;
    // calendarReviewTasks' opt-in reading, for its reason.
    const eventDetailsTasks = dbGetSetting('eventDetailsTasks') === 'true';
    const eventDetailsTaskCategory = dbGetSetting('eventDetailsTaskCategory') || null;
    const onCallSwapTasks = dbGetSetting('onCallSwapTasks') !== 'false';
    const onCallSwapTaskCategory = dbGetSetting('onCallSwapTaskCategory') || null;
    const onCallSwapHomePlaceId = dbGetSetting('onCallSwapHomePlaceId') || null;
    const onCallSwapIgnoredCalendarIds = parseCalendarIds(dbGetSetting('onCallSwapIgnoredCalendarIds'));
    const eventDetailsLastDayKey = dbGetSetting('eventDetailsLastDayKey') || null;
    // Pruned on load for eventTaskHandled's reason.
    const eventDetailsSkipped = pruneHandledEventTasks(
      parseHandledEventTasks(dbGetSetting('eventDetailsSkipped')),
      new Date(),
    );
    const weatherTasks = dbGetSetting('weatherTasks') === 'true';
    const weatherTaskCategory = dbGetSetting('weatherTaskCategory') || null;
    // Starts from the shipped defaults rather than an empty list, unlike
    // title rules: the feature is more useful with three obvious rules
    // already filled in than with a blank sheet (see defaultWeatherRules). A
    // list emptied on purpose stays empty (dbRuleListStarted).
    const weatherRules = loadRuleList('weather', parseWeatherRules, defaultWeatherRules);
    const eventTasks = dbGetSetting('eventTasks') === 'true';
    const eventTaskCategory = dbGetSetting('eventTaskCategory') || null;
    // Same shipped-defaults call weatherRules makes above.
    const eventRules = loadRuleList('event', parseEventRules, defaultEventRules);
    const generatorEstimates = parseGeneratorEstimates(dbGetSetting('generatorEstimates'));
    // Pruned on load rather than only on the sweep, so an install that sat
    // closed across a fortnight doesn't carry a window's worth of finished
    // occurrences around until the next foreground — the same call
    // useEventReminderStore makes about its own stale reminders.
    const eventTaskHandled = pruneHandledEventTasks(
      parseHandledEventTasks(dbGetSetting('eventTaskHandled')),
      new Date(),
    );
    const travelTasks = dbGetSetting('travelTasks') === 'true';
    const travelTaskCategory = dbGetSetting('travelTaskCategory') || null;
    // Clamped on read as well as on write, weekendNudgeLeadDays' reason: a
    // value can arrive from a peer on a different build.
    const storedTravelLead = parseInt(dbGetSetting('travelLeadMinutes') ?? '', 10);
    const travelLeadMinutes = clampTravelLeadMinutes(
      Number.isFinite(storedTravelLead) ? storedTravelLead : undefined,
    );
    const travelArriveEarlyMinutes = clampArriveEarlyMinutes(parseInt(dbGetSetting('travelArriveEarlyMinutes') ?? '', 10));
    const storedPinBefore = dbGetSetting('travelPinBeforeTime');
    const travelPinBeforeTime = storedPinBefore && /^\d{2}:\d{2}$/.test(storedPinBefore) ? storedPinBefore : null;
    const travelLeadByCalendar = parseTravelLeadByCalendar(dbGetSetting('travelLeadByCalendar'));
    const travelOffCalendars = parseTravelOffCalendars(dbGetSetting('travelOffCalendars'));
    const travelEventPrefs = parseTravelEventPrefs(dbGetSetting('travelEventPrefs'));
    const travelEstimates = dbGetSetting('travelEstimates') === 'true';
    const travelCompareModes = dbGetSetting('travelCompareModes') !== 'false';
    const storedTravelMode = dbGetSetting('travelMode');
    const travelMode: TravelMode = TRAVEL_MODES.find(m => m === storedTravelMode) ?? 'driving';
    const storedWalkUnder = parseInt(dbGetSetting('travelWalkUnderMinutes') ?? '', 10);
    const travelWalkUnderMinutes = clampTravelWalkUnder(Number.isFinite(storedWalkUnder) ? storedWalkUnder : undefined);
    const travelOriginPlaceId = dbGetSetting('travelOriginPlaceId') || null;
    const sunLocation = parseSunLocation(dbGetSetting('sunLocation'));
    const holidaySet = parseHolidaySet(dbGetSetting('holidaySet'));
    const customHolidays = parseCustomHolidays(dbGetSetting('customHolidays'));
    // Pruned on load for eventTaskHandled's reason, directly above.
    const travelTaskHandled = pruneHandledEventTasks(
      parseHandledEventTasks(dbGetSetting('travelTaskHandled')),
      new Date(),
    );
    const wakeUpTasks = dbGetSetting('wakeUpTasks') === 'true';
    const wakeUpTaskCategory = dbGetSetting('wakeUpTaskCategory') || null;
    const wakeUpUsualMinutes = clampWakeUpMinutes(
      parseInt(dbGetSetting('wakeUpUsualMinutes') ?? '', 10), WAKE_UP_DEFAULT_USUAL_MINUTES, 0, 12 * 60);
    const wakeUpGetReadyMinutes = clampWakeUpMinutes(
      parseInt(dbGetSetting('wakeUpGetReadyMinutes') ?? '', 10), WAKE_UP_DEFAULT_GET_READY_MINUTES, 0, 180);
    const wakeUpTaskHandled = pruneHandledEventTasks(
      parseHandledEventTasks(dbGetSetting('wakeUpTaskHandled')),
      new Date(),
    );
    const wakeUpAlarmApplied = pruneHandledEventTasks(
      parseHandledEventTasks(dbGetSetting('wakeUpAlarmApplied')),
      new Date(),
    );
    const wakeUpAlarmIds = parseWakeUpAlarmIds(dbGetSetting('wakeUpAlarmIds'));
    const transitAlerts = dbGetSetting('transitAlerts') === 'true';
    const transitLines = parseTransitLines(dbGetSetting('transitLines'));
    const transitHeadsUp = dbGetSetting('transitHeadsUp') === 'true';
    const transitHeadsUpTime = parseHeadsUpTime(dbGetSetting('transitHeadsUpTime'));
    const transitHeadsUpMorningOnly = dbGetSetting('transitHeadsUpMorningOnly') === 'true';
    const moodLogTasks = dbGetSetting('moodLogTasks') === 'true';
    const moodLogTaskCategory = dbGetSetting('moodLogTaskCategory') || null;
    const moodLogLastDayKey = dbGetSetting('moodLogLastDayKey') || null;
    const morningCheckInLastDayKey = dbGetSetting('morningCheckInLastDayKey') || null;
    const moodLogTimeSegments = parseMoodLogTimeSegments(
      dbGetSetting('moodLogTimeSegments'),
      dbGetSetting('moodLogTimeSegment'),
    );
    const journalLogTasks = dbGetSetting('journalLogTasks') === 'true';
    const journalLogTaskCategory = dbGetSetting('journalLogTaskCategory') || null;
    const journalLogLastDayKey = dbGetSetting('journalLogLastDayKey') || null;
    const journalLogTimeSegments = parseMoodLogTimeSegments(dbGetSetting('journalLogTimeSegments'), null);
    const dreamLogTasks = dbGetSetting('dreamLogTasks') === 'true';
    const dreamLogTaskCategory = dbGetSetting('dreamLogTaskCategory') || null;
    const symptomTasks = dbGetSetting('symptomTasks') === 'true';
    const symptomTaskCategory = dbGetSetting('symptomTaskCategory') || null;
    const dreamLogLastDayKey = dbGetSetting('dreamLogLastDayKey') || null;
    const wanikaniTasks = dbGetSetting('wanikaniTasks') === 'true';
    const wanikaniTaskCategory = dbGetSetting('wanikaniTaskCategory') || null;
    const storedWanikaniThreshold = parseInt(dbGetSetting('wanikaniReviewThreshold') ?? '', 10);
    const wanikaniReviewThreshold = clampWaniKaniReviewThreshold(
      Number.isFinite(storedWanikaniThreshold) ? storedWanikaniThreshold : undefined);
    // An empty or missing row is "no lessons task", the default.
    const storedWanikaniLessons = parseInt(dbGetSetting('wanikaniLessonsPerDay') ?? '', 10);
    const wanikaniLessonsPerDay = clampWaniKaniLessonsPerDay(
      Number.isFinite(storedWanikaniLessons) ? storedWanikaniLessons : null);
    // Missing is the default cap; a stored 'none' is the person choosing no cap.
    const storedWanikaniCap = dbGetSetting('wanikaniApprenticeCap');
    const wanikaniApprenticeCap = storedWanikaniCap === 'none'
      ? null
      : clampWaniKaniApprenticeCap(storedWanikaniCap ? parseInt(storedWanikaniCap, 10) : undefined);
    const wanikaniNotify = dbGetSetting('wanikaniNotify') === 'true';
    const wanikaniClientLink = dbGetSetting('wanikaniClientLink') ?? '';
    const wanikaniReviewState = parseWaniKaniReviewState(dbGetSetting('wanikaniReviewState'));
    const wanikaniLessonsLastDayKey = dbGetSetting('wanikaniLessonsLastDayKey') || null;
    const frankiTasks = dbGetSetting('frankiTasks') === 'true';
    const frankiTaskCategory = dbGetSetting('frankiTaskCategory') || null;
    const frankiServer = dbGetSetting('frankiServer') ?? '';
    const recordmendationsTasks = dbGetSetting('recordmendationsTasks') === 'true';
    const recordmendationsTaskCategory = dbGetSetting('recordmendationsTaskCategory') || null;
    const recordmendationsServer = dbGetSetting('recordmendationsServer') ?? '';
    const storedFrankiThreshold = parseInt(dbGetSetting('frankiReviewThreshold') ?? '', 10);
    const frankiReviewThreshold = clampFrankiReviewThreshold(
      Number.isFinite(storedFrankiThreshold) ? storedFrankiThreshold : undefined);
    // On unless switched off: the Read & Listen tasks are half of what the switch above turns on.
    const frankiReadTasks = dbGetSetting('frankiReadTasks') !== 'false';
    const frankiReviewState = parseReviewWaveState(dbGetSetting('frankiReviewState'));
    const frankiReadSpent = parseFrankiReadSpent(dbGetSetting('frankiReadSpent'));
    const frankiCramTasks = dbGetSetting('frankiCramTasks') === 'true';
    const frankiCramSpent = parseFrankiCramSpent(dbGetSetting('frankiCramSpent'));
    const frankiReviewMode = parseFrankiReviewMode(dbGetSetting('frankiReviewMode'));
    const storedFrankiGoal = parseInt(dbGetSetting('frankiGoalMinutes') ?? '', 10);
    const frankiGoalMinutes = clampFrankiGoalMinutes(Number.isFinite(storedFrankiGoal) ? storedFrankiGoal : null);
    const frankiCountReading = dbGetSetting('frankiCountReading') !== 'false';
    const frankiDailyLastDayKey = dbGetSetting('frankiDailyLastDayKey') || null;
    const frankiGoalLastDayKey = dbGetSetting('frankiGoalLastDayKey') || null;
    const moodNudgeTasks = dbGetSetting('moodNudgeTasks') === 'true';
    const moodNudgeTaskCategory = dbGetSetting('moodNudgeTaskCategory') || null;
    const storedMoodNudgeAfterDays = parseInt(dbGetSetting('moodNudgeAfterDays') ?? '', 10);
    const moodNudgeAfterDays = Number.isFinite(storedMoodNudgeAfterDays) && storedMoodNudgeAfterDays >= 1
      ? storedMoodNudgeAfterDays
      : DEFAULT_MOOD_NUDGE_AFTER_DAYS;
    const moodNudgeLastDayKey = dbGetSetting('moodNudgeLastDayKey') || null;
    // === 'true' rather than !== 'false': off by default, so an install that has
    // never answered reads as off. See projectReviewTasks above for the
    // on-by-default form and why this generator is not one.
    const weekendNudgeTasks = dbGetSetting('weekendNudgeTasks') === 'true';
    const weekendNudgeTaskCategory = dbGetSetting('weekendNudgeTaskCategory') || null;
    // Clamped on read as well as on write: a value can arrive from a peer on a
    // different build, and a 0-day window is a generator that can never fire.
    const storedWeekendLead = parseInt(dbGetSetting('weekendNudgeLeadDays') ?? '', 10);
    const weekendNudgeLeadDays = Number.isFinite(storedWeekendLead)
      ? Math.max(WEEKEND_NUDGE_LEAD_DAYS_MIN, Math.min(WEEKEND_NUDGE_LEAD_DAYS_MAX, storedWeekendLead))
      : WEEKEND_NUDGE_LEAD_DAYS_DEFAULT;
    // Clamped on read too, for the same reason the lead days above are.
    const storedWeekendPlanThreshold = parseInt(dbGetSetting('weekendNudgePlanThreshold') ?? '', 10);
    const weekendNudgePlanThreshold = Number.isFinite(storedWeekendPlanThreshold)
      ? Math.max(WEEKEND_NUDGE_PLAN_THRESHOLD_MIN, Math.min(WEEKEND_NUDGE_PLAN_THRESHOLD_MAX, storedWeekendPlanThreshold))
      : WEEKEND_NUDGE_PLAN_THRESHOLD_DEFAULT;
    const weekendNudgeLastWeekendKey = dbGetSetting('weekendNudgeLastWeekendKey') || null;
    const backfillTasks = dbGetSetting('backfillTasks') === 'true';
    const backfillTaskCategory = dbGetSetting('backfillTaskCategory') || null;
    // Clamped on read as well as on write, weekendNudgeLeadDays' reason.
    const storedBackfillThreshold = parseInt(dbGetSetting('backfillThreshold') ?? '', 10);
    const backfillThreshold = Number.isFinite(storedBackfillThreshold)
      ? clampBackfillThreshold(storedBackfillThreshold)
      : BACKFILL_THRESHOLD_DEFAULT;
    const backfillLastDayKeys = parseBackfillLastDayKeys(dbGetSetting('backfillLastDayKeys'));
    const weighInTasks = dbGetSetting('weighInTasks') === 'true';
    const waterShortfallTasks = dbGetSetting('waterShortfallTasks') === 'true';
    const waterShortfallTaskCategory = dbGetSetting('waterShortfallTaskCategory') || null;
    const waterShortfallDeclinedDayKey = dbGetSetting('waterShortfallDeclinedDayKey') || null;
    const snackNudgeTasks = dbGetSetting('snackNudgeTasks') === 'true';
    const bookEventTasks = dbGetSetting('bookEventTasks') === 'true';
    const bookEventTaskCategory = dbGetSetting('bookEventTaskCategory') || null;
    const snackNudgeTaskCategory = dbGetSetting('snackNudgeTaskCategory') || null;
    const snackNudgeDeclinedDayKey = dbGetSetting('snackNudgeDeclinedDayKey') || null;
    // Clamped on read as well as on write, for the reason weighInEveryDays is.
    const storedSnackNudgeFromHour = parseInt(dbGetSetting('snackNudgeFromHour') ?? '', 10);
    const snackNudgeFromHour = clampSnackNudgeFromHour(storedSnackNudgeFromHour);
    const storedSnackNudgeSharePercent = parseInt(dbGetSetting('snackNudgeSharePercent') ?? '', 10);
    const snackNudgeSharePercent = clampSnackNudgeSharePercent(storedSnackNudgeSharePercent);
    const produceNudgeTasks = dbGetSetting('produceNudgeTasks') === 'true';
    const produceFloorTasks = dbGetSetting('produceFloorTasks') === 'true';
    const produceFloorTaskCategory = dbGetSetting('produceFloorTaskCategory') || null;
    const produceFloorDeclinedWeekKey = dbGetSetting('produceFloorDeclinedWeekKey') || null;
    const produceFloorCount = clampProduceFloor(parseInt(dbGetSetting('produceFloorCount') ?? '', 10));
    const produceNudgeTaskCategory = dbGetSetting('produceNudgeTaskCategory') || null;
    const produceNudgeDeclinedDayKey = dbGetSetting('produceNudgeDeclinedDayKey') || null;
    const produceNudgeFromHour = clampProduceNudgeFromHour(parseInt(dbGetSetting('produceNudgeFromHour') ?? '', 10));
    const produceNudgeGoal = clampProduceNudgeGoal(parseInt(dbGetSetting('produceNudgeGoal') ?? '', 10));
    const weighInTaskCategory = dbGetSetting('weighInTaskCategory') || null;
    // Clamped on read as well as on write, for the reason the weekend lead
    // above is: a value can arrive from a peer on a different build, and the
    // clamp is where a 0 becomes "every day" rather than "never fires".
    const storedWeighInEveryDays = parseInt(dbGetSetting('weighInEveryDays') ?? '', 10);
    const weighInEveryDays = Number.isFinite(storedWeighInEveryDays)
      ? clampWeighInEveryDays(storedWeighInEveryDays)
      : DEFAULT_WEIGH_IN_EVERY_DAYS;
    const weighInLastDayKey = dbGetSetting('weighInLastDayKey') || null;
    const weighInDeclinedDayKey = dbGetSetting('weighInDeclinedDayKey') || null;
    const bloodPressureTasks = dbGetSetting('bloodPressureTasks') === 'true';
    const bloodPressureTaskCategory = dbGetSetting('bloodPressureTaskCategory') || null;
    // Clamped on read as well as on write, for weighInEveryDays' reason.
    const storedBloodPressureEveryDays = parseInt(dbGetSetting('bloodPressureEveryDays') ?? '', 10);
    const bloodPressureEveryDays = Number.isFinite(storedBloodPressureEveryDays)
      ? clampBloodPressureEveryDays(storedBloodPressureEveryDays)
      : DEFAULT_BLOOD_PRESSURE_EVERY_DAYS;
    const bloodPressureLastDayKey = dbGetSetting('bloodPressureLastDayKey') || null;
    const bloodPressureDeclinedDayKey = dbGetSetting('bloodPressureDeclinedDayKey') || null;
    const screenTimeTasks = dbGetSetting('screenTimeTasks') === 'true';
    const screenTimeUsage = dbGetSetting('screenTimeUsage') === 'true';
    const screenTimeTaskCategory = dbGetSetting('screenTimeTaskCategory') || null;
    const screenTimeRules = loadRuleList('screenTime', parseScreenTimeRules, defaultScreenTimeRules);
    const blockOfferTasks = dbGetSetting('blockOfferTasks') === 'true';
    const blockOfferTaskCategory = dbGetSetting('blockOfferTaskCategory') || null;
    const blockOfferRules = loadRuleList('blockOffer', parseBlockOfferRules);
    const speedBumpRules = parseSpeedBumpRules(dbGetSetting('speedBumpRules'));
    const speedBumpWarnMinutes = parseBumpWarn(dbGetSetting('speedBumpWarnMinutes'));
    const speedBumpResetHours = parseBumpReset(dbGetSetting('speedBumpResetHours'));
    // Same TEXT-column parse as every other numeric setting here: an
    // unparseable or missing row (a fresh install, or one that predates this
    // setting) reads back as 0 — never nudge — matching DEFAULT_NUDGE_CADENCE_DAYS.
    const storedDefaultCadence = Number(dbGetSetting('defaultProjectNudgeCadenceDays'));
    const defaultProjectNudgeCadenceDays =
      Number.isFinite(storedDefaultCadence) && storedDefaultCadence > 0 ? storedDefaultCadence : 0;
    const mealPlanNudgeEnabled = dbGetSetting('mealPlanNudgeEnabled') === 'true';
    const mealPlanNudgeIgnoresVacation = dbGetSetting('mealPlanNudgeIgnoresVacation') === 'true';
    const mealPlanNudgeSlots = parseMealPlanNudgeSlots(dbGetSetting('mealPlanNudgeSlots'));
    const tabRoutes = parseTabRoutes(dbGetSetting('tabRoutes'));
    const showTabNames = dbGetSetting('showTabNames') !== 'false';
    const menuArrangement = parseMenuArrangement(dbGetSetting('menuArrangement'));
    // Never picked, it's the first day of the user's week (see pickedNudgeWeekday).
    const mealPlanNudgeWeekday = pickedNudgeWeekday() ?? weekStartsOn;
    const mealPlanNudgeTime = dbGetSetting('mealPlanNudgeTime') || DEFAULT_MEAL_PLAN_NUDGE_TIME;
    const mealPlanNudgeLastFiredWeekKey = dbGetSetting('mealPlanNudgeLastFiredWeekKey') || null;
    const mealPlanNudgeGroupId = dbGetSetting('mealPlanNudgeGroupId') || null;
    // '' persists as "no category", matching mealCookTaskCategory.
    const mealPlanNudgeTaskCategory = dbGetSetting('mealPlanNudgeTaskCategory') || null;
    // `!== 'false'`, same as postponeCheckEnabled above: defaults on, so an
    // install that predates the setting gets tips rather than silence.
    const tipsEnabled = dbGetSetting('tipsEnabled') !== 'false';
    // `!== 'false'` for the same reason: an install that predates the setting
    // keeps reopening where it left off.
    const reopenLastScreen = dbGetSetting('reopenLastScreen') !== 'false';
    const firstRunDone = dbGetSetting('firstRunDone') === 'true';
    // Both stored as JSON, and both fall back to "nothing seen yet" on a parse
    // failure rather than throwing. The cost of getting this wrong is one
    // extra tip, which is the right way round to fail.
    let seenTips: string[] = [];
    const storedSeenTips = dbGetSetting('seenTips');
    if (storedSeenTips) {
      try {
        const parsed = JSON.parse(storedSeenTips);
        if (Array.isArray(parsed)) seenTips = parsed.filter((id): id is string => typeof id === 'string');
      } catch {
        seenTips = [];
      }
    }
    let lastTipShown: LastTipShown | null = null;
    const storedLastTip = dbGetSetting('lastTipShown');
    if (storedLastTip) {
      try {
        const parsed = JSON.parse(storedLastTip);
        if (parsed && typeof parsed.id === 'string' && typeof parsed.day === 'string') {
          lastTipShown = { id: parsed.id, day: parsed.day };
        }
      } catch {
        lastTipShown = null;
      }
    }
    const storedQaStatus = dbGetSetting('patchNotesQaStatus');
    let patchNotesQaStatus: Record<string, PatchNoteQaStatus> = {};
    if (storedQaStatus) {
      try {
        patchNotesQaStatus = JSON.parse(storedQaStatus);
      } catch {
        patchNotesQaStatus = {};
      }
    }
    // Merged feature-by-feature against the defaults, rather than trusted
    // wholesale, so a feature added after this setting was first saved shows up
    // enabled with the default model instead of silently missing from the map.
    const aiFeatureConfig = defaultAiFeatureConfig();
    const storedAiFeatureConfig = dbGetSetting('aiFeatureConfig');
    if (storedAiFeatureConfig) {
      try {
        const parsed = JSON.parse(storedAiFeatureConfig) as Partial<
          Record<AiFeatureId, Partial<AiFeatureConfig>>
        >;
        for (const id of AI_FEATURE_IDS) {
          const stored = parsed[id];
          if (!stored) continue;
          aiFeatureConfig[id] = {
            enabled: typeof stored.enabled === 'boolean' ? stored.enabled : aiFeatureConfig[id].enabled,
            model: currentAiModelId(stored.model) ?? aiFeatureConfig[id].model,
            preferOnDevice: typeof stored.preferOnDevice === 'boolean'
              ? stored.preferOnDevice
              : aiFeatureConfig[id].preferOnDevice,
            webSearch: typeof stored.webSearch === 'boolean'
              ? stored.webSearch
              : aiFeatureConfig[id].webSearch,
          };
        }
      } catch {
        // keep defaults
      }
    }
    const newTaskDefaults = parseNewTaskDefaults(dbGetSetting('newTaskDefaults'));
    const titleRules = loadRuleList('title', parseTitleRules);
    const generatedTaskDefaults = parseGeneratedTaskDefaults(dbGetSetting('generatedTaskDefaults'));
    const generatedTaskExtras = parseGeneratedTaskExtras(dbGetSetting('generatedTaskExtras'));
    const lastVisitedScreen = dbGetSetting('lastVisitedScreen') || null;
    const recentScreens = parseRecentScreens(dbGetSetting('recentScreens'));
    // One field per line and sorted by field name, deliberately. Not to be
    // re-joined, and not to be appended to out of order.
    //
    // This is the settings load, so essentially every feature adds a field to
    // it. As a single line it was a guaranteed conflict between any two
    // branches in flight at once. One per line was not enough on its own:
    // with no order, every feature appended to the same tail, so two branches
    // still inserted on the identical line and still conflicted. Sorted, a new
    // field lands at its own letter and two features touch different lines.
    //
    // settingsLoadSorted.test.ts enforces this, because nothing else can: a
    // field read from the database and left out of this list compiles clean
    // and simply never loads.
    //
    // keepUnchanged, because this also runs after a sync: each array or object
    // setting that came back the same keeps the identity it had, so only the
    // settings that changed re-render their readers (#4267).
    set(state => keepUnchanged(state, {
      activeEnergyBoost,
      activeHoursEnd,
      activeHoursStart,
      activeListDrivenBy,
      afternoonStart,
      aiFeatureConfig,
      alarmLiveActivity,
      appFont,
      appFontPool,
      appFontRandomize,
      appLockEnabled,
      appLockGraceSeconds,
      autoCompleteProjectsOnDone,
      autoRemoveExpiredTasks,
      backfillLastDayKeys,
      backfillTaskCategory,
      backfillTasks,
      backfillThreshold,
      backgroundRefreshEnabled,
      beatLastDayKey,
      beatSoundEnabled,
      biostatsChipPin,
      birthdayGiftLeadDays,
      birthdayGiftTaskCategory,
      birthdayGiftTasks,
      birthdayLeadDays,
      birthdayTaskCategory,
      birthdayTasks,
      blockAppRemoval,
      blockOfferRules,
      blockOfferTaskCategory,
      blockOfferTasks,
      bloodPressureDeclinedDayKey,
      bloodPressureEveryDays,
      bloodPressureLastDayKey,
      bloodPressureTaskCategory,
      bloodPressureTasks,
      boardPaneWidth,
      bodyProfile,
      bookEventTaskCategory,
      bookEventTasks,
      bountyLimit,
      calendarColors,
      calendarEventCategory,
      calendarIds,
      calendarPeopleHistory,
      calendarReadEnabled,
      calendarRequestAsksFirst,
      calendarRequestCalendarId,
      calendarRequestDeviceId,
      calendarReviewLastDayKey,
      calendarReviewTaskCategory,
      calendarReviewTasks,
      calendarReviewTimeSegment,
      chipUses,
      collapsedCategories,
      collapsedGroceryGroups,
      collapsedRecipeSections,
      completedRetentionDays,
      completionCalendarId,
      confirmBeforeDeleting,
      cookRecapEnabled,
      cookTextSize,
      currencySymbol,
      currentProgramId,
      customHolidays,
      dailyAgendaEnabled,
      dailyAgendaSpoken,
      dailyAgendaTime,
      dayResetTime: resetTime,
      deadlineCalendarId,
      defaultGymId,
      defaultProjectNudgeCadenceDays,
      defaultReminderLeadMinutes,
      defaultRestSeconds,
      destinationForecastEnabled,
      dreamLogLastDayKey,
      dreamLogTaskCategory,
      dreamLogTasks,
      dumbbellEntry,
      eveningStart,
      eventDetailsLastDayKey,
      eventDetailsSkipped,
      eventDetailsTaskCategory,
      eventDetailsTasks,
      eventRules,
      eventTaskCategory,
      eventTaskHandled,
      eventTasks,
      exerciseImagesEnabled,
      fabHand,
      filterEfforts,
      filterPriorities,
      filterTypes,
      firstRunDone,
      focusBreaksEnabled,
      focusDefaultWorkMinutes,
      focusHideTimers,
      focusLiveActivity,
      focusLongRestEvery,
      focusLongRestMinutes,
      focusRestAfterMinutes,
      focusRestAfterTasks,
      focusRestMinutes,
      focusShieldEnabled,
      focusWorkCapMinutes,
      foodLogPinnedNutrients,
      frankiCountReading,
      frankiCramSpent,
      frankiCramTasks,
      frankiDailyLastDayKey,
      frankiGoalLastDayKey,
      frankiGoalMinutes,
      frankiReadSpent,
      frankiReadTasks,
      frankiReviewMode,
      frankiReviewState,
      frankiReviewThreshold,
      frankiServer,
      frankiTaskCategory,
      frankiTasks,
      gateShieldEnabled,
      generatedTaskDefaults,
      generatedTaskExtras,
      generatorEstimates,
      goalsTodayHidden,
      goalsTodayShown,
      goalTargetDeclined,
      goalTargetTaskCategory,
      goalTargetTasks,
      groceryImportAutoBought,
      groceryImportConfirmedListId,
      groceryImportDelete,
      groceryImportEnabled,
      groceryImportListId,
      groceryImportTwoWay,
      groceryUseUpLeadDays,
      groceryUseUpTaskCategory,
      groceryUseUpTasks,
      hapticsEnabled,
      healthFoodWriteRefusalSeen,
      healthReadEnabled,
      healthRules,
      healthRulesDeviceId,
      healthTaskCategory,
      healthTasks,
      healthTodayHidden,
      healthTodayShown,
      healthWorkoutWriteRefusalSeen,
      healthWriteEnabled,
      healthWriteNutrients,
      hideCategories,
      hideGroceryRecipeNames,
      hideHelpText,
      holidaySet,
      householdServings,
      journalCustomPrompts,
      journalLockEnabled,
      journalLogLastDayKey,
      journalLogTaskCategory,
      journalLogTasks,
      journalLogTimeSegments,
      journalWordGoal,
      keepOpenAfterFoodLog,
      kitchenEnabled,
      lastDeloadAppliedDayKey,
      lastTipShown,
      lastVisitedScreen,
      leaveBanner,
      leaveLiveActivity,
      leaveWindowMinutes,
      leftoverPromptOptOuts,
      leftoverUseUpTaskCategory,
      leftoverUseUpTasks,
      limitsTodayHidden,
      limitsTodayShown,
      limitWarningAutoSlips,
      limitWarningDeclined,
      limitWarningTaskCategory,
      limitWarningTasks,
      limitWarnPercent,
      listPaneWidth,
      mapsApp,
      maxHeartRate,
      mealCalendarId,
      mealCookTaskCategory,
      mealCookTasks,
      mealLogNudgeTaskCategory,
      mealLogNudgeTasks,
      mealLogPrompt,
      mealPlanNudgeEnabled,
      mealPlanNudgeGroupId,
      mealPlanNudgeIgnoresVacation,
      mealPlanNudgeLastFiredWeekKey,
      mealPlanNudgeSlots,
      mealPlanNudgeTaskCategory,
      mealPlanNudgeTime,
      mealPlanNudgeWeekday,
      mealProduceCheck,
      mealShortfallLeadDays,
      mealShortfallTaskCategory,
      mealShortfallTasks,
      mealSlotsEnabled,
      mealSlotStepEstimates,
      mealSlotTasksWrittenThroughDayKey,
      mealsOnToday,
      mealThawTaskCategory,
      mealThawTasks,
      menuArrangement,
      mergeDuplicateEvents,
      mirroringMode,
      moodContextSources,
      moodEventTags,
      moodLogLastDayKey,
      moodLogTaskCategory,
      moodLogTasks,
      moodLogTimeSegments,
      moodNudgeAfterDays,
      moodNudgeLastDayKey,
      moodNudgeTaskCategory,
      moodNudgeTasks,
      morningCheckInLastDayKey,
      morningStart,
      newTaskDefaults,
      nightStart,
      nutritionLimits,
      nutritionTargets,
      onCallCalendarIds,
      onCallSwapHomePlaceId,
      onCallSwapIgnoredCalendarIds,
      onCallSwapTaskCategory,
      onCallSwapTasks,
      onCallWords,
      onDeviceAiEnabled,
      pantryCheckTaskCategory,
      pantryCheckTasks,
      pantryReviewLastDayKey,
      pantryReviewTaskCategory,
      pantryReviewTasks,
      patchNotesQaStatus,
      penaltyShieldEnabled,
      penaltyShieldReason,
      penaltyShieldUntil,
      pinnedSymptoms,
      placeSuggestionsEnabled,
      plateInventory,
      postponeCheckEnabled,
      postponeCheckThreshold,
      produceFloorCount,
      produceFloorDeclinedWeekKey,
      produceFloorTaskCategory,
      produceFloorTasks,
      produceNudgeDeclinedDayKey,
      produceNudgeFromHour,
      produceNudgeGoal,
      produceNudgeTaskCategory,
      produceNudgeTasks,
      productLookupEnabled,
      projectReviewTaskCategory,
      projectReviewTasks,
      projectSortOption,
      proteinPerWeight,
      pushupSoundEnabled,
      quietHoursEnd,
      quietHoursStart,
      reachOutTaskCategory,
      reachOutTasks,
      recentScreens,
      recentSearches,
      recipeLovedOnly,
      recipeSortOption,
      recordmendationsServer,
      recordmendationsTaskCategory,
      recordmendationsTasks,
      reminderCaptures,
      reminderMeetingNudgeEnabled,
      remindersImportConfirmedListId,
      remindersImportDelete,
      remindersImportEnabled,
      remindersImportListId,
      remindersImportReview,
      reopenLastScreen,
      restChimeEnabled,
      restockOfferEnabled,
      rewardGoalId,
      rewardGoalPlan,
      rewardListProjectId,
      rewardSalesTaxPercent,
      rewardsEnabled,
      rewardWeeklyBudgetMinor,
      runningLowAddsToList,
      screenTimeRules,
      screenTimeTaskCategory,
      screenTimeTasks,
      screenTimeUsage,
      seenTips,
      shakeToUndoEnabled,
      shortNightMinutes,
      shortNightNoteEnabled,
      showTabNames,
      sidebarCollapsed,
      sidebarWidth,
      simpleMode,
      simpleTaskForm,
      sleepGoalMinutes,
      slotInMaxWaitDays,
      snackNudgeDeclinedDayKey,
      snackNudgeFromHour,
      snackNudgeSharePercent,
      snackNudgeTaskCategory,
      snackNudgeTasks,
      sortOption,
      speedBumpResetHours,
      speedBumpRules,
      speedBumpWarnMinutes,
      standardDrinkGrams,
      stepGoal,
      sunLocation,
      supplyReorderTaskCategory,
      supplyReorderTasks,
      symptomDetails,
      symptomTaskCategory,
      symptomTasks,
      tabRoutes,
      textSize,
      themeMode,
      timerLiveActivity,
      tipsEnabled,
      titleRules,
      todayGlanceModes,
      todayWideLayout,
      transitAlerts,
      transitHeadsUp,
      transitHeadsUpMorningOnly,
      transitHeadsUpTime,
      transitLines,
      travelArriveEarlyMinutes,
      travelCompareModes,
      travelEstimates,
      travelEventPrefs,
      travelLeadByCalendar,
      travelLeadMinutes,
      travelMode,
      travelOffCalendars,
      travelOriginPlaceId,
      travelPinBeforeTime,
      travelTaskCategory,
      travelTaskHandled,
      travelTasks,
      travelWalkUnderMinutes,
      tripLiveActivity,
      tripReminderEnabled,
      unitSystem,
      use24HourTime,
      useUpTaskCap,
      vacationDrivenBy,
      vacationEnd,
      vacationEndedAt,
      vacationHiddenCalendarIds,
      vacationMode,
      vacationScheduledStart,
      vacationStart,
      waitingFollowUpTaskCategory,
      waitingFollowUpTasks,
      wakeUpAlarmApplied,
      wakeUpAlarmIds,
      wakeUpGetReadyMinutes,
      wakeUpTaskCategory,
      wakeUpTaskHandled,
      wakeUpTasks,
      wakeUpUsualMinutes,
      wanikaniApprenticeCap,
      wanikaniClientLink,
      wanikaniLessonsLastDayKey,
      wanikaniLessonsPerDay,
      wanikaniNotify,
      wanikaniReviewState,
      wanikaniReviewThreshold,
      wanikaniTaskCategory,
      wanikaniTasks,
      waterExerciseBoost,
      waterShortfallDeclinedDayKey,
      waterShortfallTaskCategory,
      waterShortfallTasks,
      waterUnit,
      weatherRules,
      weatherTaskCategory,
      weatherTasks,
      weekendNudgeLastWeekendKey,
      weekendNudgeLeadDays,
      weekendNudgePlanThreshold,
      weekendNudgeTaskCategory,
      weekendNudgeTasks,
      weekStartsOn,
      weighInDeclinedDayKey,
      weighInEveryDays,
      weighInLastDayKey,
      weighInTaskCategory,
      weighInTasks,
      weightGoal,
      weightUnit,
      workMode,
      workoutBodyweightKg,
      workoutDistanceUnit,
      workoutHealthWrite,
      workoutLiveActivity,
      workoutsEnabled,
      workoutSheetEnabled,
      workoutSheetUrl,
      workoutUnit,
      writingEnabled,
      initialized: true,
    }));
  },

  /**
   * The keychain half of initialize(). Separate because SecureStore is async
   * and initialize() is called from an effect that also has to leave the DB
   * ready for everything downstream of it — awaiting a keychain round trip in
   * the middle of that would delay it for a value nothing needs at launch.
   *
   * A key the user typed while this was in flight wins: the write has already
   * gone to the keychain, and clobbering it with the value we set out to read
   * would silently undo it.
   *
   * A read on a locked phone comes back empty, so this runs again each time the
   * app comes to the front while a key is empty (`useRetrySecrets`).
   */
  async initializeSecrets() {
    const anthropicApiKey = await loadAnthropicApiKey();
    set(state => (state.anthropicApiKey ? {} : { anthropicApiKey }));
    // Same don't-clobber-a-live-edit rule, per key: a paste that landed while
    // the read was in flight is the newer value.
    const fdcApiKey = await loadSecureKey(FDC_KEY_SECURE_KEY);
    set(state => (state.fdcApiKey ? {} : { fdcApiKey }));
    const goUpcApiKey = await loadSecureKey(GO_UPC_KEY_SECURE_KEY);
    set(state => (state.goUpcApiKey ? {} : { goUpcApiKey }));
    // Keys saved before they were readable while locked are moved, one at a
    // time (each is a delete and an add), and only ones that were read here.
    for (const [name, value] of [
      [API_KEY_SECURE_KEY, anthropicApiKey],
      [FDC_KEY_SECURE_KEY, fdcApiKey],
      [GO_UPC_KEY_SECURE_KEY, goUpcApiKey],
    ] as const) {
      if (value) await ensureReadableWhileLocked(name);
    }
  },

  setDayResetTime(time: string) {
    dbSetSetting('dayResetTime', time);
    dbSetSetting('morningStart', time);
    set({ dayResetTime: time, morningStart: time });
  },

  setMorningStart(time: string) {
    dbSetSetting('morningStart', time);
    set({ morningStart: time });
  },

  setAfternoonStart(time: string) {
    dbSetSetting('afternoonStart', time);
    set({ afternoonStart: time });
  },

  setEveningStart(time: string) {
    dbSetSetting('eveningStart', time);
    set({ eveningStart: time });
  },

  setNightStart(time: string) {
    dbSetSetting('nightStart', time);
    set({ nightStart: time });
  },

  setActiveHoursStart(time: string) {
    dbSetSetting('activeHoursStart', time);
    set({ activeHoursStart: time });
  },

  setActiveHoursEnd(time: string) {
    dbSetSetting('activeHoursEnd', time);
    set({ activeHoursEnd: time });
  },

  setQuietHours(start: string | null, end: string | null) {
    dbSetSetting('quietHoursStart', start ?? '');
    dbSetSetting('quietHoursEnd', end ?? '');
    set({ quietHoursStart: start, quietHoursEnd: end });
  },

  setThemeMode(mode: ThemeMode) {
    dbSetSetting('themeMode', mode);
    set({ themeMode: mode });
  },

  setTextSize(size: number) {
    const next = parseTextSize(size);
    dbSetSetting('textSize', String(next));
    set({ textSize: next });
  },

  setAppFont(fontId: AppFont) {
    dbSetSetting('appFont', fontId);
    set({ appFont: fontId });
  },

  setAppFontRandomize(on: boolean) {
    dbSetSetting('appFontRandomize', on ? 'true' : 'false');
    set({ appFontRandomize: on });
  },

  setAppFontPool(pool: AppFont[]) {
    dbSetSetting('appFontPool', JSON.stringify(pool));
    set({ appFontPool: pool });
  },

  setDailyAgendaEnabled(on: boolean) {
    dbSetSetting('dailyAgendaEnabled', on ? 'true' : 'false');
    set({ dailyAgendaEnabled: on });
  },

  setDailyAgendaTime(time: string) {
    dbSetSetting('dailyAgendaTime', time);
    set({ dailyAgendaTime: time });
  },

  setDailyAgendaSpoken(on: boolean) {
    dbSetSetting('dailyAgendaSpoken', on ? 'true' : 'false');
    set({ dailyAgendaSpoken: on });
  },

  setTripReminderEnabled(on: boolean) {
    dbSetSetting('tripReminderEnabled', on ? 'true' : 'false');
    set({ tripReminderEnabled: on });
  },

  setBackgroundRefreshEnabled(on: boolean) {
    dbSetSetting('backgroundRefreshEnabled', on ? 'true' : 'false');
    set({ backgroundRefreshEnabled: on });
  },

  setUse24HourTime(on: boolean) {
    dbSetSetting('use24HourTime', on ? 'true' : 'false');
    set({ use24HourTime: on });
  },

  setWeekStartsOn(day: WeekStart) {
    dbSetSetting('weekStartsOn', String(day));
    // A meal plan nudge nobody has given a day of its own fires on the first
    // day of the week, whichever day that is (see pickedNudgeWeekday). Moved in
    // memory only, so it goes on following the setting rather than becoming a
    // pick.
    if (pickedNudgeWeekday() === null) set({ weekStartsOn: day, mealPlanNudgeWeekday: day });
    else set({ weekStartsOn: day });
  },

  setShowTabNames(on: boolean) {
    dbSetSetting('showTabNames', on ? 'true' : 'false');
    set({ showTabNames: on });
  },

  setFabHand(hand: FabHand) {
    dbSetSetting('fabHand', hand);
    set({ fabHand: hand });
  },

  setMapsApp(app: MapsApp) {
    dbSetSetting('mapsApp', app);
    set({ mapsApp: app });
  },

  setPlaceSuggestionsEnabled(on: boolean) {
    dbSetSetting('placeSuggestionsEnabled', on ? 'true' : 'false');
    set({ placeSuggestionsEnabled: on });
  },

  setHapticsEnabled(on: boolean) {
    dbSetSetting('hapticsEnabled', on ? 'true' : 'false');
    set({ hapticsEnabled: on });
  },

  setBeatSoundEnabled(on: boolean) {
    dbSetSetting('beatSoundEnabled', on ? 'true' : 'false');
    set({ beatSoundEnabled: on });
  },

  setPushupSoundEnabled(on: boolean) {
    dbSetSetting('pushupSoundEnabled', on ? 'true' : 'false');
    set({ pushupSoundEnabled: on });
  },

  setRestChimeEnabled(on: boolean) {
    dbSetSetting('restChimeEnabled', on ? 'true' : 'false');
    set({ restChimeEnabled: on });
  },

  setShakeToUndoEnabled(on: boolean) {
    dbSetSetting('shakeToUndoEnabled', on ? 'true' : 'false');
    set({ shakeToUndoEnabled: on });
  },

  setConfirmBeforeDeleting(on: boolean) {
    dbSetSetting('confirmBeforeDeleting', on ? 'true' : 'false');
    set({ confirmBeforeDeleting: on });
  },

  setSortOption(sort: SortOption) {
    dbSetSetting('sortOption', sort);
    set({ sortOption: sort });
  },

  setFilterPriorities(priorities: Priority[]) {
    dbSetSetting('filterPriorities', JSON.stringify(priorities));
    set({ filterPriorities: priorities });
  },

  setFilterEfforts(efforts: Effort[]) {
    dbSetSetting('filterEfforts', JSON.stringify(efforts));
    set({ filterEfforts: efforts });
  },

  setFilterTypes(types: TaskTypeFilter[]) {
    dbSetSetting('filterTypes', JSON.stringify(types));
    set({ filterTypes: types });
  },


  setProjectSortOption(sort: ProjectSortOption) {
    dbSetSetting('projectSortOption', sort);
    set({ projectSortOption: sort });
  },

  setRecipeSortOption(sort: RecipeSortOption) {
    dbSetSetting('recipeSortOption', sort);
    set({ recipeSortOption: sort });
  },

  setRecipeLovedOnly(lovedOnly: boolean) {
    dbSetSetting('recipeLovedOnly', lovedOnly ? 'true' : 'false');
    set({ recipeLovedOnly: lovedOnly });
  },

  // State first, keychain second and unawaited: every reader of the key is
  // synchronous (aiSuggestions pulls it straight off getState()), and the
  // Settings field that calls this fires on blur, where an await would leave
  // the app briefly disagreeing with what's on screen. A write that fails
  // leaves the key working for this launch and gone at the next one, which is
  // the honest outcome when the keychain won't take it — see secureApiKey.ts
  // on why there is no plaintext fallback.
  setAnthropicApiKey(key: string) {
    set({ anthropicApiKey: key });
    saveAnthropicApiKey(key);
  },

  setFdcApiKey(key: string) {
    set({ fdcApiKey: key });
    saveLockedReadableKey(FDC_KEY_SECURE_KEY, key);
  },

  setGoUpcApiKey(key: string) {
    set({ goUpcApiKey: key });
    saveLockedReadableKey(GO_UPC_KEY_SECURE_KEY, key);
  },

  setAiFeatureConfig(id: AiFeatureId, patch: Partial<AiFeatureConfig>) {
    set(state => {
      const next = { ...state.aiFeatureConfig, [id]: { ...state.aiFeatureConfig[id], ...patch } };
      dbSetSetting('aiFeatureConfig', JSON.stringify(next));
      return { aiFeatureConfig: next };
    });
  },

  // Switching this off doesn't touch aiFeatureConfig. The two answer different
  // questions — which features you want, and whether the device may answer one
  // of them itself — and collapsing them would mean turning the on-device path
  // off silently disabled grocery aisle sorting for anyone with a key.
  setOnDeviceAiEnabled(on: boolean) {
    dbSetSetting('onDeviceAiEnabled', on ? 'true' : 'false');
    set({ onDeviceAiEnabled: on });
  },

  setAppLockEnabled(on: boolean) {
    dbSetSetting('appLockEnabled', on ? 'true' : 'false');
    set({ appLockEnabled: on });
  },

  setAppLockGraceSeconds(seconds: number) {
    dbSetSetting('appLockGraceSeconds', String(seconds));
    set({ appLockGraceSeconds: seconds });
  },

  setJournalLockEnabled(on: boolean) {
    dbSetSetting('journalLockEnabled', on ? 'true' : 'false');
    set({ journalLockEnabled: on });
  },

  setVacationMode(on: boolean, endDate?: string | null) {
    if (on) {
      const start = new Date().toISOString();
      const end = endDate ?? null;
      dbSetSetting('vacationMode', 'true');
      dbSetSetting('vacationStart', start);
      dbSetSetting('vacationEnd', end ?? '');
      // Switched on, by hand or by the scheduled day arriving: either way
      // there is no vacation left to schedule.
      dbSetSetting('vacationScheduledStart', '');
      set({ vacationMode: true, vacationStart: start, vacationEnd: end, vacationScheduledStart: null });
    } else {
      // Stamped only on an actual on-to-off change, so a redundant off call
      // (a peer's sync, an expiry check) can't push the end later.
      const endedAt = get().vacationMode ? new Date().toISOString() : get().vacationEndedAt;
      dbSetSetting('vacationMode', 'false');
      dbSetSetting('vacationEnd', '');
      dbSetSetting('vacationEndedAt', endedAt ?? '');
      set({ vacationMode: false, vacationStart: null, vacationEnd: null, vacationEndedAt: endedAt });
    }
  },

  setVacationEnd(endDate: string | null) {
    dbSetSetting('vacationEnd', endDate ?? '');
    set({ vacationEnd: endDate });
  },

  setVacationScheduledStart(startDate: string | null) {
    dbSetSetting('vacationScheduledStart', startDate ?? '');
    set({ vacationScheduledStart: startDate });
  },

  setDestinationForecastEnabled(on: boolean) {
    dbSetSetting('destinationForecastEnabled', on ? 'true' : 'false');
    set({ destinationForecastEnabled: on });
  },

  setVacationDrivenBy(projectId: string | null) {
    dbSetSetting('vacationDrivenBy', projectId ?? '');
    set({ vacationDrivenBy: projectId });
  },

  setActiveListDrivenBy(projectId: string | null) {
    dbSetSetting('activeListDrivenBy', projectId ?? '');
    set({ activeListDrivenBy: projectId });
  },

  setProjectReviewTasks(on: boolean) {
    dbSetSetting('projectReviewTasks', on ? 'true' : 'false');
    set({ projectReviewTasks: on });
  },

  setProjectReviewTaskCategory(category: string | null) {
    dbSetSetting('projectReviewTaskCategory', category ?? '');
    set({ projectReviewTaskCategory: category });
  },

  setBirthdayTasks(on: boolean) {
    dbSetSetting('birthdayTasks', on ? 'true' : 'false');
    set({ birthdayTasks: on });
  },

  setBirthdayLeadDays(days: number) {
    const clamped = clampBirthdayLeadDays(days);
    dbSetSetting('birthdayLeadDays', String(clamped));
    set({ birthdayLeadDays: clamped });
  },

  setBirthdayTaskCategory(category: string | null) {
    dbSetSetting('birthdayTaskCategory', category ?? '');
    set({ birthdayTaskCategory: category });
  },

  setBirthdayGiftTasks(on: boolean) {
    dbSetSetting('birthdayGiftTasks', on ? 'true' : 'false');
    set({ birthdayGiftTasks: on });
  },

  setBirthdayGiftLeadDays(days: number) {
    const clamped = clampBirthdayGiftLeadDays(days);
    dbSetSetting('birthdayGiftLeadDays', String(clamped));
    set({ birthdayGiftLeadDays: clamped });
  },

  setBirthdayGiftTaskCategory(category: string | null) {
    dbSetSetting('birthdayGiftTaskCategory', category ?? '');
    set({ birthdayGiftTaskCategory: category });
  },

  setReachOutTasks(on: boolean) {
    dbSetSetting('reachOutTasks', on ? 'true' : 'false');
    set({ reachOutTasks: on });
  },

  setReachOutTaskCategory(category: string | null) {
    dbSetSetting('reachOutTaskCategory', category ?? '');
    set({ reachOutTaskCategory: category });
  },

  setWaitingFollowUpTasks(on: boolean) {
    dbSetSetting('waitingFollowUpTasks', on ? 'true' : 'false');
    set({ waitingFollowUpTasks: on });
  },

  setWaitingFollowUpTaskCategory(category: string | null) {
    dbSetSetting('waitingFollowUpTaskCategory', category ?? '');
    set({ waitingFollowUpTaskCategory: category });
  },

  setPantryCheckTasks(on: boolean) {
    dbSetSetting('pantryCheckTasks', on ? 'true' : 'false');
    set({ pantryCheckTasks: on });
  },

  setPantryCheckTaskCategory(category: string | null) {
    dbSetSetting('pantryCheckTaskCategory', category ?? '');
    set({ pantryCheckTaskCategory: category });
  },

  setPantryReviewTasks(on: boolean) {
    dbSetSetting('pantryReviewTasks', on ? 'true' : 'false');
    set({ pantryReviewTasks: on });
  },

  setPantryReviewTaskCategory(category: string | null) {
    dbSetSetting('pantryReviewTaskCategory', category ?? '');
    set({ pantryReviewTaskCategory: category });
  },

  setPantryReviewLastDayKey(dayKey: string | null) {
    dbSetSetting('pantryReviewLastDayKey', dayKey ?? '');
    set({ pantryReviewLastDayKey: dayKey });
  },

  setLastDeloadAppliedDayKey(dayKey: string | null) {
    dbSetSetting('lastDeloadAppliedDayKey', dayKey ?? '');
    set({ lastDeloadAppliedDayKey: dayKey });
  },

  setMealShortfallTasks(on: boolean) {
    dbSetSetting('mealShortfallTasks', on ? 'true' : 'false');
    set({ mealShortfallTasks: on });
  },

  setMealLogPrompt(on: boolean) {
    dbSetSetting('mealLogPrompt', on ? 'true' : 'false');
    set({ mealLogPrompt: on });
  },

  setMealProduceCheck(on: boolean) {
    dbSetSetting('mealProduceCheck', on ? 'true' : 'false');
    set({ mealProduceCheck: on });
  },

  // One key of the map, updated and persisted whole — the shape
  // setMealSlotStepEstimate uses. Unlike that one this *can* remove a key:
  // "I no longer want a protein target" is a real thing to say, and it is null.
  // Zero is its own answer ("no caffeine") and is stored as one.
  setNutritionTarget(key: NutrientKey, value: number | null) {
    set(state => {
      const next = { ...state.nutritionTargets };
      if (value === null || !(value >= 0)) delete next[key];
      else next[key] = value;
      dbSetSetting('nutritionTargets', serializeNutritionTargets(next));
      return { nutritionTargets: next };
    });
  },

  // One write for several keys at once, the shape setBodyProfile uses — the
  // U.S. Daily Value action fills every unset target in one tap, and thirteen
  // separate setNutritionTarget calls would mean thirteen separate db writes
  // for what is, to the person tapping it, a single choice.
  setNutritionTargets(values: NutritionTargets) {
    set(state => {
      const next = { ...state.nutritionTargets, ...values };
      dbSetSetting('nutritionTargets', serializeNutritionTargets(next));
      return { nutritionTargets: next };
    });
  },

  // Replaced whole, same as setBodyProfile: the sheet stages the checked set
  // and there's no per-nutrient meaning to a partial write here.
  setFoodLogPinnedNutrients(keys: NutrientKey[]) {
    dbSetSetting('foodLogPinnedNutrients', serializeFoodLogPinnedNutrients(keys));
    set({ foodLogPinnedNutrients: keys });
  },

  setNutritionLimits(keys: NutrientKey[]) {
    dbSetSetting('nutritionLimits', serializeNutritionLimits(keys));
    // Setting a nutrient to Stay under again is asking for its task again, so
    // a task deleted for it before is no longer declined.
    const added = keys.filter(k => !get().nutritionLimits.includes(k));
    const declined = get().limitWarningDeclined.filter(k => !added.includes(k));
    if (declined.length !== get().limitWarningDeclined.length) get().setLimitWarningDeclined(declined);
    set({ nutritionLimits: parseNutritionLimits(serializeNutritionLimits(keys)) });
  },

  setLimitWarnPercent(percent: number) {
    const clamped = clampLimitWarnPercent(percent);
    dbSetSetting('limitWarnPercent', String(clamped));
    set({ limitWarnPercent: clamped });
  },

  setLimitsTodayShown(on: boolean) {
    dbSetSetting('limitsTodayShown', on ? 'true' : 'false');
    set({ limitsTodayShown: on });
  },

  setGoalsTodayShown(on: boolean) {
    dbSetSetting('goalsTodayShown', on ? 'true' : 'false');
    set({ goalsTodayShown: on });
  },

  setGoalsTodayHidden(keys: NutrientKey[]) {
    dbSetSetting('goalsTodayHidden', serializeNutritionLimits(keys));
    set({ goalsTodayHidden: parseNutritionLimits(serializeNutritionLimits(keys)) });
  },

  setLimitsTodayHidden(keys: NutrientKey[]) {
    dbSetSetting('limitsTodayHidden', serializeNutritionLimits(keys));
    set({ limitsTodayHidden: parseNutritionLimits(serializeNutritionLimits(keys)) });
  },

  setLimitWarningTasks(on: boolean) {
    dbSetSetting('limitWarningTasks', String(on));
    set({ limitWarningTasks: on });
  },

  setLimitWarningTaskCategory(category: string | null) {
    dbSetSetting('limitWarningTaskCategory', category ?? '');
    set({ limitWarningTaskCategory: category });
  },

  setLimitWarningDeclined(keys: NutrientKey[]) {
    dbSetSetting('limitWarningDeclined', serializeNutritionLimits(keys));
    set({ limitWarningDeclined: parseNutritionLimits(serializeNutritionLimits(keys)) });
  },

  setGoalTargetTasks(on: boolean) {
    dbSetSetting('goalTargetTasks', String(on));
    set({ goalTargetTasks: on });
  },

  setGoalTargetTaskCategory(category: string | null) {
    dbSetSetting('goalTargetTaskCategory', category ?? '');
    set({ goalTargetTaskCategory: category });
  },

  setGoalTargetDeclined(keys: NutrientKey[]) {
    dbSetSetting('goalTargetDeclined', serializeNutritionLimits(keys));
    set({ goalTargetDeclined: parseNutritionLimits(serializeNutritionLimits(keys)) });
  },

  setLimitWarningAutoSlips(days: Partial<Record<NutrientKey, string>>) {
    dbSetSetting('limitWarningAutoSlips', JSON.stringify(days));
    set({ limitWarningAutoSlips: days });
  },

  setHealthWriteNutrients(keys: NutrientKey[]) {
    dbSetSetting('healthWriteNutrients', serializeHealthWriteNutrients(keys));
    set({ healthWriteNutrients: keys });
  },

  setKeepOpenAfterFoodLog(on: boolean) {
    dbSetSetting('keepOpenAfterFoodLog', on ? 'true' : 'false');
    set({ keepOpenAfterFoodLog: on });
  },

  // Only read when the generator's sweep decides whether a meal is in range, so
  // changing it never moves a task already sitting on the list — it only widens
  // or narrows what the next sweep raises. Same restraint setGroceryUseUpLeadDays
  // states for itself.
  setMealShortfallLeadDays(days: number) {
    const clamped = Math.max(
      MEAL_SHORTFALL_LEAD_DAYS_MIN,
      Math.min(MEAL_SHORTFALL_LEAD_DAYS_MAX, Math.round(days))
    );
    dbSetSetting('mealShortfallLeadDays', String(clamped));
    set({ mealShortfallLeadDays: clamped });
  },

  setMealShortfallTaskCategory(category: string | null) {
    dbSetSetting('mealShortfallTaskCategory', category ?? '');
    set({ mealShortfallTaskCategory: category });
  },

  setMealLogNudgeTasks(on: boolean) {
    dbSetSetting('mealLogNudgeTasks', on ? 'true' : 'false');
    set({ mealLogNudgeTasks: on });
  },

  setMealLogNudgeTaskCategory(category: string | null) {
    dbSetSetting('mealLogNudgeTaskCategory', category ?? '');
    set({ mealLogNudgeTaskCategory: category });
  },

  setMealThawTasks(on: boolean) {
    dbSetSetting('mealThawTasks', on ? 'true' : 'false');
    set({ mealThawTasks: on });
  },

  setMealThawTaskCategory(category: string | null) {
    dbSetSetting('mealThawTaskCategory', category ?? '');
    set({ mealThawTaskCategory: category });
  },

  setSupplyReorderTasks(on: boolean) {
    dbSetSetting('supplyReorderTasks', on ? 'true' : 'false');
    set({ supplyReorderTasks: on });
  },

  setSupplyReorderTaskCategory(category: string | null) {
    dbSetSetting('supplyReorderTaskCategory', category ?? '');
    set({ supplyReorderTaskCategory: category });
  },

  setCalendarReviewTasks(on: boolean) {
    dbSetSetting('calendarReviewTasks', on ? 'true' : 'false');
    set({ calendarReviewTasks: on });
  },

  setCalendarReviewTaskCategory(category: string | null) {
    dbSetSetting('calendarReviewTaskCategory', category ?? '');
    set({ calendarReviewTaskCategory: category });
  },

  // Stored as '' for "nothing decided yet", matching mealPlanNudgeLastFiredWeekKey —
  // an unrecognised or missing row reads back as null, never as some inherited day.
  setCalendarReviewLastDayKey(dayKey: string | null) {
    dbSetSetting('calendarReviewLastDayKey', dayKey ?? '');
    set({ calendarReviewLastDayKey: dayKey });
  },

  setCalendarReviewTimeSegment(segment: TimeOfDay | null) {
    dbSetSetting('calendarReviewTimeSegment', segment ?? '');
    set({ calendarReviewTimeSegment: segment });
  },

  setEventDetailsTasks(on: boolean) {
    dbSetSetting('eventDetailsTasks', on ? 'true' : 'false');
    set({ eventDetailsTasks: on });
  },

  setEventDetailsTaskCategory(category: string | null) {
    dbSetSetting('eventDetailsTaskCategory', category ?? '');
    set({ eventDetailsTaskCategory: category });
  },

  setOnCallSwapTasks(on: boolean) {
    dbSetSetting('onCallSwapTasks', on ? 'true' : 'false');
    set({ onCallSwapTasks: on });
  },

  setOnCallSwapIgnoredCalendarIds(ids: string[]) {
    dbSetSetting('onCallSwapIgnoredCalendarIds', JSON.stringify(ids));
    set({ onCallSwapIgnoredCalendarIds: ids });
  },

  setOnCallSwapHomePlaceId(id: string | null) {
    dbSetSetting('onCallSwapHomePlaceId', id ?? '');
    set({ onCallSwapHomePlaceId: id });
  },

  setOnCallSwapTaskCategory(category: string | null) {
    dbSetSetting('onCallSwapTaskCategory', category ?? '');
    set({ onCallSwapTaskCategory: category });
  },

  // '' for "nothing decided yet", calendarReviewLastDayKey's reading.
  setEventDetailsLastDayKey(dayKey: string | null) {
    dbSetSetting('eventDetailsLastDayKey', dayKey ?? '');
    set({ eventDetailsLastDayKey: dayKey });
  },

  // Written whole and pruned as it goes, so a Skip never keeps a finished
  // occurrence around.
  setEventDetailsSkipped(skipped: HandledEventTasks) {
    const kept = pruneHandledEventTasks(skipped, new Date());
    dbSetSetting('eventDetailsSkipped', JSON.stringify(kept));
    set({ eventDetailsSkipped: kept });
  },

  setWeatherTasks(on: boolean) {
    dbSetSetting('weatherTasks', on ? 'true' : 'false');
    set({ weatherTasks: on });
  },

  setWeatherTaskCategory(category: string | null) {
    dbSetSetting('weatherTaskCategory', category ?? '');
    set({ weatherTaskCategory: category });
  },

  // Written whole rather than patched, like setTitleRules: the sheet editing
  // these already holds the full list.
  // Every write path comes through here (the sheet, the MCP, a rename), so
  // this is where an edit that changes a rule's question clears its day marks
  // (clearWeatherMarksOnEdit), and where a deleted rule's go.
  setWeatherRules(rules: WeatherRule[]) {
    const cleared = clearWeatherMarksOnEdit(get().weatherRules, rules);
    dbSaveRuleList('weather', rules);
    cleared.forEach(id => dbClearRuleMarks('weather', id));
    set({ weatherRules: rules });
  },

  setEventTasks(on: boolean) {
    dbSetSetting('eventTasks', on ? 'true' : 'false');
    set({ eventTasks: on });
  },

  setEventTaskCategory(category: string | null) {
    dbSetSetting('eventTaskCategory', category ?? '');
    set({ eventTaskCategory: category });
  },

  // Saved like setWeatherRules (dbSaveRuleList writes only the rules that changed).
  setEventRules(rules: EventTaskRule[]) {
    dbSaveRuleList('event', rules);
    set({ eventRules: rules });
  },

  // Written whole, like setEventRules.
  setGeneratorEstimates(estimates: GeneratorEstimates) {
    dbSetSetting('generatorEstimates', JSON.stringify(estimates));
    set({ generatorEstimates: estimates });
  },

  // State rather than a preference, the position mealPlanNudgeGroupId is in:
  // written by checkEventTasks as it sweeps, never by anything a person taps.
  setEventTaskHandled(handled: HandledEventTasks) {
    dbSetSetting('eventTaskHandled', JSON.stringify(handled));
    set({ eventTaskHandled: handled });
  },

  setTravelTasks(on: boolean) {
    dbSetSetting('travelTasks', on ? 'true' : 'false');
    set({ travelTasks: on });
  },

  setTravelTaskCategory(category: string | null) {
    dbSetSetting('travelTaskCategory', category ?? '');
    set({ travelTaskCategory: category });
  },

  setTravelLeadMinutes(minutes: number) {
    const clamped = clampTravelLeadMinutes(minutes);
    dbSetSetting('travelLeadMinutes', String(clamped));
    set({ travelLeadMinutes: clamped });
  },

  setTravelPinBeforeTime(time: string | null) {
    dbSetSetting('travelPinBeforeTime', time ?? '');
    set({ travelPinBeforeTime: time });
  },

  setTravelArriveEarlyMinutes(minutes: number) {
    const clamped = clampArriveEarlyMinutes(minutes);
    dbSetSetting('travelArriveEarlyMinutes', String(clamped));
    set({ travelArriveEarlyMinutes: clamped });
  },

  setTravelEstimates(on: boolean) {
    dbSetSetting('travelEstimates', on ? 'true' : 'false');
    set({ travelEstimates: on });
  },

  setTravelCompareModes(on: boolean) {
    dbSetSetting('travelCompareModes', on ? 'true' : 'false');
    set({ travelCompareModes: on });
  },

  setTravelMode(mode: TravelMode) {
    dbSetSetting('travelMode', mode);
    set({ travelMode: mode });
  },

  setTravelWalkUnderMinutes(minutes: number) {
    const clamped = clampTravelWalkUnder(minutes);
    dbSetSetting('travelWalkUnderMinutes', String(clamped));
    set({ travelWalkUnderMinutes: clamped });
  },

  setTravelOriginPlaceId(id: string | null) {
    dbSetSetting('travelOriginPlaceId', id ?? '');
    set({ travelOriginPlaceId: id });
  },

  setHolidaySet(holidaySet: HolidaySet) {
    dbSetSetting('holidaySet', holidaySet);
    set({ holidaySet });
  },

  setCustomHolidays(dayKeys: string[]) {
    const clean = parseCustomHolidays(JSON.stringify(dayKeys));
    dbSetSetting('customHolidays', JSON.stringify(clean));
    set({ customHolidays: clean });
  },

  setSunLocation(location: SunLocation | null) {
    const rounded = location ? roundSunLocation(location) : null;
    dbSetSetting('sunLocation', rounded ? JSON.stringify(rounded) : '');
    set({ sunLocation: rounded });
  },

  // Null puts the calendar back on the default lead, by removing its entry
  // rather than storing the default: a stored copy would stop following the
  // default when the user next changed it.
  setTravelLeadForCalendar(calendarId: string, minutes: number | null) {
    const next = { ...get().travelLeadByCalendar };
    if (minutes === null) delete next[calendarId];
    else next[calendarId] = clampTravelLeadMinutes(minutes);
    dbSetSetting('travelLeadByCalendar', JSON.stringify(next));
    set({ travelLeadByCalendar: next });
  },

  setTravelCalendarOff(calendarId: string, off: boolean) {
    const without = get().travelOffCalendars.filter(id => id !== calendarId);
    const next = off ? [...without, calendarId] : without;
    dbSetSetting('travelOffCalendars', JSON.stringify(next));
    set({ travelOffCalendars: next });
  },

  // Null (or a pref that overrides nothing) removes the entry, so an event set
  // back to the defaults follows them again.
  setTravelEventPref(eventId: string, pref: TravelEventPref | null) {
    const next = parseTravelEventPrefs({ ...get().travelEventPrefs, [eventId]: pref });
    dbSetSetting('travelEventPrefs', JSON.stringify(next));
    set({ travelEventPrefs: next });
  },

  // State rather than a preference, like setEventTaskHandled.
  setTravelTaskHandled(handled: HandledEventTasks) {
    dbSetSetting('travelTaskHandled', JSON.stringify(handled));
    set({ travelTaskHandled: handled });
  },

  setWakeUpTasks(on: boolean) {
    dbSetSetting('wakeUpTasks', on ? 'true' : 'false');
    set({ wakeUpTasks: on });
  },

  setWakeUpTaskCategory(category: string | null) {
    dbSetSetting('wakeUpTaskCategory', category ?? '');
    set({ wakeUpTaskCategory: category });
  },

  setWakeUpUsualMinutes(minutes: number) {
    const clamped = clampWakeUpMinutes(minutes, WAKE_UP_DEFAULT_USUAL_MINUTES, 0, 12 * 60);
    dbSetSetting('wakeUpUsualMinutes', String(clamped));
    set({ wakeUpUsualMinutes: clamped });
  },

  setWakeUpGetReadyMinutes(minutes: number) {
    const clamped = clampWakeUpMinutes(minutes, WAKE_UP_DEFAULT_GET_READY_MINUTES, 0, 180);
    dbSetSetting('wakeUpGetReadyMinutes', String(clamped));
    set({ wakeUpGetReadyMinutes: clamped });
  },

  // State rather than a preference, like setEventTaskHandled.
  setWakeUpTaskHandled(handled: HandledEventTasks) {
    dbSetSetting('wakeUpTaskHandled', JSON.stringify(handled));
    set({ wakeUpTaskHandled: handled });
  },

  setWakeUpAlarmIds(ids: Record<string, string>) {
    dbSetSetting('wakeUpAlarmIds', JSON.stringify(ids));
    set({ wakeUpAlarmIds: ids });
  },

  setWakeUpAlarmApplied(applied: HandledEventTasks) {
    dbSetSetting('wakeUpAlarmApplied', JSON.stringify(applied));
    set({ wakeUpAlarmApplied: applied });
  },

  setTransitAlerts(on: boolean) {
    dbSetSetting('transitAlerts', on ? 'true' : 'false');
    set({ transitAlerts: on });
  },

  // Normalized through the same parse the load uses, so what is held is always
  // known lines in the picker's order whatever the caller passed.
  setTransitLines(lines: string[]) {
    const normalized = parseTransitLines(lines);
    dbSetSetting('transitLines', JSON.stringify(normalized));
    set({ transitLines: normalized });
  },

  setTransitHeadsUp(on: boolean) {
    dbSetSetting('transitHeadsUp', on ? 'true' : 'false');
    set({ transitHeadsUp: on });
  },

  setTransitHeadsUpTime(time: string) {
    const clean = parseHeadsUpTime(time);
    dbSetSetting('transitHeadsUpTime', clean);
    set({ transitHeadsUpTime: clean });
  },

  setTransitHeadsUpMorningOnly(on: boolean) {
    dbSetSetting('transitHeadsUpMorningOnly', on ? 'true' : 'false');
    set({ transitHeadsUpMorningOnly: on });
  },

  setScreenTimeTasks(on: boolean) {
    dbSetSetting('screenTimeTasks', on ? 'true' : 'false');
    set({ screenTimeTasks: on });
  },

  setScreenTimeUsage(on: boolean) {
    dbSetSetting('screenTimeUsage', on ? 'true' : 'false');
    set({ screenTimeUsage: on });
  },

  setScreenTimeTaskCategory(category: string | null) {
    dbSetSetting('screenTimeTaskCategory', category ?? '');
    set({ screenTimeTaskCategory: category });
  },

  // Written whole rather than patched, same as setWeatherRules.
  // A deleted rule's day marks go with it. An edit keeps them: a Screen Time
  // mark is spent only by a crossing that became a task, so it never answered
  // a question an edit could change.
  setScreenTimeRules(rules: ScreenTimeRule[]) {
    const kept = new Set(rules.map(r => r.id));
    const gone = get().screenTimeRules.filter(r => !kept.has(r.id));
    dbSaveRuleList('screenTime', rules);
    gone.forEach(r => dbClearRuleMarks('screenTime', r.id));
    set({ screenTimeRules: rules });
  },

  setBlockOfferTasks(on: boolean) {
    dbSetSetting('blockOfferTasks', on ? 'true' : 'false');
    set({ blockOfferTasks: on });
  },

  setBlockOfferTaskCategory(category: string | null) {
    dbSetSetting('blockOfferTaskCategory', category ?? '');
    set({ blockOfferTaskCategory: category });
  },

  // Saved like setScreenTimeRules.
  // A deleted rule's day marks go with it; an edit keeps them, since the offer
  // it stands for was already made today.
  setBlockOfferRules(rules: BlockOfferRule[]) {
    const kept = new Set(rules.map(r => r.id));
    const gone = get().blockOfferRules.filter(r => !kept.has(r.id));
    dbSaveRuleList('blockOffer', rules);
    gone.forEach(r => dbClearRuleMarks('blockOffer', r.id));
    set({ blockOfferRules: rules });
  },

  // Written whole, like setScreenTimeRules.
  setSpeedBumpRules(rules: SpeedBumpRule[]) {
    dbSetSetting('speedBumpRules', serializeSpeedBumpRules(rules));
    set({ speedBumpRules: rules });
  },

  setSpeedBumpWarnMinutes(minutes: number) {
    const next = clampBumpWarn(minutes);
    dbSetSetting('speedBumpWarnMinutes', String(next));
    set({ speedBumpWarnMinutes: next });
  },

  setSpeedBumpResetHours(hours: number) {
    const next = clampBumpReset(hours);
    dbSetSetting('speedBumpResetHours', String(next));
    set({ speedBumpResetHours: next });
  },

  setMoodLogTasks(on: boolean) {
    dbSetSetting('moodLogTasks', on ? 'true' : 'false');
    set({ moodLogTasks: on });
  },

  setMoodLogTaskCategory(category: string | null) {
    dbSetSetting('moodLogTaskCategory', category ?? '');
    set({ moodLogTaskCategory: category });
  },

  // Stored as '' for "nothing decided yet", matching calendarReviewLastDayKey.
  setMoodLogLastDayKey(dayKey: string | null) {
    dbSetSetting('moodLogLastDayKey', dayKey ?? '');
    set({ moodLogLastDayKey: dayKey });
  },

  setBeatLastDayKey(dayKey: string | null) {
    dbSetSetting('beatLastDayKey', dayKey ?? '');
    set({ beatLastDayKey: dayKey });
  },

  setMorningCheckInLastDayKey(dayKey: string | null) {
    dbSetSetting('morningCheckInLastDayKey', dayKey ?? '');
    set({ morningCheckInLastDayKey: dayKey });
  },

  // Written whole, like setWeatherRules — the sheet editing this already
  // holds the full list. An empty array serializes as '[]', not '', so a
  // deliberately-cleared list is still distinguishable from "never touched"
  // by parseMoodLogTimeSegments's `if (raw)` — not that it matters here (both
  // read back as "any time"), but it's the same discipline parseCalendarIds
  // keeps.
  setMoodLogTimeSegments(segments: TimeOfDay[]) {
    dbSetSetting('moodLogTimeSegments', JSON.stringify(segments));
    set({ moodLogTimeSegments: segments });
  },

  setJournalLogTasks(on: boolean) {
    dbSetSetting('journalLogTasks', on ? 'true' : 'false');
    set({ journalLogTasks: on });
  },

  setJournalLogTaskCategory(category: string | null) {
    dbSetSetting('journalLogTaskCategory', category ?? '');
    set({ journalLogTaskCategory: category });
  },

  setJournalLogLastDayKey(key: string | null) {
    dbSetSetting('journalLogLastDayKey', key ?? '');
    set({ journalLogLastDayKey: key });
  },

  // Written whole, as setMoodLogTimeSegments is.
  setJournalLogTimeSegments(segments: TimeOfDay[]) {
    dbSetSetting('journalLogTimeSegments', JSON.stringify(segments));
    set({ journalLogTimeSegments: segments });
  },

  setDreamLogTasks(on: boolean) {
    dbSetSetting('dreamLogTasks', on ? 'true' : 'false');
    set({ dreamLogTasks: on });
  },

  setDreamLogTaskCategory(category: string | null) {
    dbSetSetting('dreamLogTaskCategory', category ?? '');
    set({ dreamLogTaskCategory: category });
  },

  setSymptomTasks(on: boolean) {
    dbSetSetting('symptomTasks', on ? 'true' : 'false');
    set({ symptomTasks: on });
  },

  setSymptomTaskCategory(category: string | null) {
    dbSetSetting('symptomTaskCategory', category ?? '');
    set({ symptomTaskCategory: category });
  },

  setDreamLogLastDayKey(key: string | null) {
    dbSetSetting('dreamLogLastDayKey', key ?? '');
    set({ dreamLogLastDayKey: key });
  },

  // Turning it on starts the next wave from zero, so a task the person deleted
  // before switching off isn't read as a close that sets the baseline.
  setWanikaniTasks(on: boolean) {
    dbSetSetting('wanikaniTasks', on ? 'true' : 'false');
    if (on) dbSetSetting('wanikaniReviewState', JSON.stringify(WANIKANI_INITIAL_REVIEW_STATE));
    set(on
      ? { wanikaniTasks: on, wanikaniReviewState: WANIKANI_INITIAL_REVIEW_STATE }
      : { wanikaniTasks: on });
  },

  setWanikaniTaskCategory(category: string | null) {
    dbSetSetting('wanikaniTaskCategory', category ?? '');
    set({ wanikaniTaskCategory: category });
  },

  setWanikaniReviewThreshold(count: number) {
    const clamped = clampWaniKaniReviewThreshold(count);
    dbSetSetting('wanikaniReviewThreshold', String(clamped));
    set({ wanikaniReviewThreshold: clamped });
  },

  setWanikaniLessonsPerDay(count: number | null) {
    const clamped = clampWaniKaniLessonsPerDay(count);
    dbSetSetting('wanikaniLessonsPerDay', clamped === null ? '' : String(clamped));
    set({ wanikaniLessonsPerDay: clamped });
  },

  setWanikaniApprenticeCap(count: number | null) {
    const clamped = clampWaniKaniApprenticeCap(count);
    dbSetSetting('wanikaniApprenticeCap', clamped === null ? 'none' : String(clamped));
    set({ wanikaniApprenticeCap: clamped });
  },

  setWanikaniNotify(on: boolean) {
    dbSetSetting('wanikaniNotify', on ? 'true' : 'false');
    set({ wanikaniNotify: on });
  },

  setWanikaniClientLink(link: string) {
    const trimmed = link.trim();
    dbSetSetting('wanikaniClientLink', trimmed);
    set({ wanikaniClientLink: trimmed });
  },

  setWanikaniReviewState(state: WaniKaniReviewState) {
    dbSetSetting('wanikaniReviewState', JSON.stringify(state));
    set({ wanikaniReviewState: state });
  },

  setWanikaniLessonsLastDayKey(key: string | null) {
    dbSetSetting('wanikaniLessonsLastDayKey', key ?? '');
    set({ wanikaniLessonsLastDayKey: key });
  },

  setFrankiTasks(on: boolean) {
    dbSetSetting('frankiTasks', on ? 'true' : 'false');
    if (on) dbSetSetting('frankiReviewState', JSON.stringify(REVIEW_WAVE_INITIAL_STATE));
    set(on
      ? { frankiTasks: on, frankiReviewState: REVIEW_WAVE_INITIAL_STATE }
      : { frankiTasks: on });
  },

  setFrankiTaskCategory(category: string | null) {
    dbSetSetting('frankiTaskCategory', category ?? '');
    set({ frankiTaskCategory: category });
  },

  setFrankiServer(address: string) {
    const trimmed = address.trim();
    dbSetSetting('frankiServer', trimmed);
    set({ frankiServer: trimmed });
  },

  setRecordmendationsTasks(on: boolean) {
    dbSetSetting('recordmendationsTasks', on ? 'true' : 'false');
    set({ recordmendationsTasks: on });
  },

  setRecordmendationsTaskCategory(category: string | null) {
    dbSetSetting('recordmendationsTaskCategory', category ?? '');
    set({ recordmendationsTaskCategory: category });
  },

  setRecordmendationsServer(address: string) {
    const trimmed = address.trim();
    dbSetSetting('recordmendationsServer', trimmed);
    set({ recordmendationsServer: trimmed });
  },

  setFrankiReviewThreshold(count: number) {
    const clamped = clampFrankiReviewThreshold(count);
    dbSetSetting('frankiReviewThreshold', String(clamped));
    set({ frankiReviewThreshold: clamped });
  },

  setFrankiReadTasks(on: boolean) {
    dbSetSetting('frankiReadTasks', on ? 'true' : 'false');
    set({ frankiReadTasks: on });
  },

  setFrankiReviewState(state: ReviewWaveState) {
    dbSetSetting('frankiReviewState', JSON.stringify(state));
    set({ frankiReviewState: state });
  },

  setFrankiReadSpent(spent: FrankiReadSpent) {
    dbSetSetting('frankiReadSpent', JSON.stringify(spent));
    set({ frankiReadSpent: spent });
  },

  setFrankiCramTasks(on: boolean) {
    dbSetSetting('frankiCramTasks', on ? 'true' : 'false');
    set({ frankiCramTasks: on });
  },

  setFrankiCramSpent(spent: FrankiCramSpent) {
    dbSetSetting('frankiCramSpent', JSON.stringify(spent));
    set({ frankiCramSpent: spent });
  },

  setFrankiReviewMode(mode: FrankiReviewMode) {
    const parsed = parseFrankiReviewMode(mode);
    dbSetSetting('frankiReviewMode', parsed);
    set({ frankiReviewMode: parsed });
  },

  setFrankiGoalMinutes(minutes: number | null) {
    const clamped = clampFrankiGoalMinutes(minutes);
    dbSetSetting('frankiGoalMinutes', clamped === null ? '' : String(clamped));
    set({ frankiGoalMinutes: clamped });
  },

  setFrankiCountReading(on: boolean) {
    dbSetSetting('frankiCountReading', on ? 'true' : 'false');
    set({ frankiCountReading: on });
  },

  setFrankiDailyLastDayKey(key: string | null) {
    dbSetSetting('frankiDailyLastDayKey', key ?? '');
    set({ frankiDailyLastDayKey: key });
  },

  setFrankiGoalLastDayKey(key: string | null) {
    dbSetSetting('frankiGoalLastDayKey', key ?? '');
    set({ frankiGoalLastDayKey: key });
  },

  setMoodNudgeTasks(on: boolean) {
    dbSetSetting('moodNudgeTasks', on ? 'true' : 'false');
    set({ moodNudgeTasks: on });
  },

  setMoodNudgeTaskCategory(category: string | null) {
    dbSetSetting('moodNudgeTaskCategory', category ?? '');
    set({ moodNudgeTaskCategory: category });
  },

  // Floored at 1: a nudge after zero low days would fire on any day with a
  // mood on it at all, which is not what any answer to this question means.
  // Capped at two weeks, the longest run the setting row offers.
  setMoodNudgeAfterDays(days: number) {
    const clamped = Math.min(MOOD_NUDGE_AFTER_DAYS_MAX, Math.max(MOOD_NUDGE_AFTER_DAYS_MIN, Math.round(days)));
    dbSetSetting('moodNudgeAfterDays', String(clamped));
    set({ moodNudgeAfterDays: clamped });
  },

  setMoodNudgeLastDayKey(dayKey: string | null) {
    dbSetSetting('moodNudgeLastDayKey', dayKey ?? '');
    set({ moodNudgeLastDayKey: dayKey });
  },

  setWeekendNudgeTasks(on: boolean) {
    dbSetSetting('weekendNudgeTasks', String(on));
    set({ weekendNudgeTasks: on });
  },

  setWeekendNudgeTaskCategory(category: string | null) {
    dbSetSetting('weekendNudgeTaskCategory', category ?? '');
    set({ weekendNudgeTaskCategory: category });
  },

  setWeekendNudgeLeadDays(days: number) {
    const clamped = Math.max(
      WEEKEND_NUDGE_LEAD_DAYS_MIN,
      Math.min(WEEKEND_NUDGE_LEAD_DAYS_MAX, Math.round(days)),
    );
    dbSetSetting('weekendNudgeLeadDays', String(clamped));
    set({ weekendNudgeLeadDays: clamped });
  },

  setWeekendNudgePlanThreshold(count: number) {
    const clamped = Math.max(
      WEEKEND_NUDGE_PLAN_THRESHOLD_MIN,
      Math.min(WEEKEND_NUDGE_PLAN_THRESHOLD_MAX, Math.round(count)),
    );
    dbSetSetting('weekendNudgePlanThreshold', String(clamped));
    set({ weekendNudgePlanThreshold: clamped });
  },

  setBackfillTasks(on: boolean) {
    dbSetSetting('backfillTasks', String(on));
    set({ backfillTasks: on });
  },

  setBackfillTaskCategory(category: string | null) {
    dbSetSetting('backfillTaskCategory', category ?? '');
    set({ backfillTaskCategory: category });
  },

  setBackfillThreshold(count: number) {
    const clamped = clampBackfillThreshold(count);
    dbSetSetting('backfillThreshold', String(clamped));
    set({ backfillThreshold: clamped });
  },

  setBackfillLastDayKey(area: BackfillArea, dayKey: string) {
    const next = { ...get().backfillLastDayKeys, [area]: dayKey };
    dbSetSetting('backfillLastDayKeys', JSON.stringify(next));
    set({ backfillLastDayKeys: next });
  },

  setWeekendNudgeLastWeekendKey(weekendKey: string | null) {
    dbSetSetting('weekendNudgeLastWeekendKey', weekendKey ?? '');
    set({ weekendNudgeLastWeekendKey: weekendKey });
  },

  setWeighInTasks(on: boolean) {
    dbSetSetting('weighInTasks', String(on));
    set({ weighInTasks: on });
  },

  setWeighInTaskCategory(category: string | null) {
    dbSetSetting('weighInTaskCategory', category ?? '');
    set({ weighInTaskCategory: category });
  },

  setWeighInEveryDays(days: number) {
    const clamped = clampWeighInEveryDays(days);
    dbSetSetting('weighInEveryDays', String(clamped));
    set({ weighInEveryDays: clamped });
  },

  setWeighInLastDayKey(dayKey: string | null) {
    dbSetSetting('weighInLastDayKey', dayKey ?? '');
    set({ weighInLastDayKey: dayKey });
  },

  setWeighInDeclinedDayKey(dayKey: string | null) {
    dbSetSetting('weighInDeclinedDayKey', dayKey ?? '');
    set({ weighInDeclinedDayKey: dayKey });
  },

  setBloodPressureTasks(on: boolean) {
    dbSetSetting('bloodPressureTasks', String(on));
    set({ bloodPressureTasks: on });
  },

  setBloodPressureTaskCategory(category: string | null) {
    dbSetSetting('bloodPressureTaskCategory', category ?? '');
    set({ bloodPressureTaskCategory: category });
  },

  setBloodPressureEveryDays(days: number) {
    const clamped = clampBloodPressureEveryDays(days);
    dbSetSetting('bloodPressureEveryDays', String(clamped));
    set({ bloodPressureEveryDays: clamped });
  },

  setBloodPressureLastDayKey(dayKey: string | null) {
    dbSetSetting('bloodPressureLastDayKey', dayKey ?? '');
    set({ bloodPressureLastDayKey: dayKey });
  },

  setBloodPressureDeclinedDayKey(dayKey: string | null) {
    dbSetSetting('bloodPressureDeclinedDayKey', dayKey ?? '');
    set({ bloodPressureDeclinedDayKey: dayKey });
  },

  setWaterShortfallTasks(on: boolean) {
    dbSetSetting('waterShortfallTasks', String(on));
    set({ waterShortfallTasks: on });
  },

  setWaterShortfallTaskCategory(category: string | null) {
    dbSetSetting('waterShortfallTaskCategory', category ?? '');
    set({ waterShortfallTaskCategory: category });
  },

  setWaterShortfallDeclinedDayKey(dayKey: string | null) {
    dbSetSetting('waterShortfallDeclinedDayKey', dayKey ?? '');
    set({ waterShortfallDeclinedDayKey: dayKey });
  },

  setSnackNudgeTasks(on: boolean) {
    dbSetSetting('snackNudgeTasks', String(on));
    set({ snackNudgeTasks: on });
  },

  setBookEventTasks(on: boolean) {
    dbSetSetting('bookEventTasks', String(on));
    set({ bookEventTasks: on });
  },

  setBookEventTaskCategory(category: string | null) {
    dbSetSetting('bookEventTaskCategory', category ?? '');
    set({ bookEventTaskCategory: category });
  },

  setSnackNudgeTaskCategory(category: string | null) {
    dbSetSetting('snackNudgeTaskCategory', category ?? '');
    set({ snackNudgeTaskCategory: category });
  },

  setSnackNudgeDeclinedDayKey(dayKey: string | null) {
    dbSetSetting('snackNudgeDeclinedDayKey', dayKey ?? '');
    set({ snackNudgeDeclinedDayKey: dayKey });
  },

  setSnackNudgeFromHour(hour: number) {
    const clamped = clampSnackNudgeFromHour(hour);
    dbSetSetting('snackNudgeFromHour', String(clamped));
    set({ snackNudgeFromHour: clamped });
  },

  setSnackNudgeSharePercent(percent: number) {
    const clamped = clampSnackNudgeSharePercent(percent);
    dbSetSetting('snackNudgeSharePercent', String(clamped));
    set({ snackNudgeSharePercent: clamped });
  },

  setProduceFloorTasks(on: boolean) {
    dbSetSetting('produceFloorTasks', String(on));
    set({ produceFloorTasks: on });
  },

  setProduceFloorTaskCategory(category: string | null) {
    dbSetSetting('produceFloorTaskCategory', category ?? '');
    set({ produceFloorTaskCategory: category });
  },

  setProduceFloorDeclinedWeekKey(weekKey: string | null) {
    dbSetSetting('produceFloorDeclinedWeekKey', weekKey ?? '');
    set({ produceFloorDeclinedWeekKey: weekKey });
  },

  setProduceFloorCount(count: number) {
    const clamped = clampProduceFloor(count);
    dbSetSetting('produceFloorCount', String(clamped));
    set({ produceFloorCount: clamped });
  },

  setProduceNudgeTasks(on: boolean) {
    dbSetSetting('produceNudgeTasks', String(on));
    set({ produceNudgeTasks: on });
  },

  setProduceNudgeTaskCategory(category: string | null) {
    dbSetSetting('produceNudgeTaskCategory', category ?? '');
    set({ produceNudgeTaskCategory: category });
  },

  setProduceNudgeDeclinedDayKey(dayKey: string | null) {
    dbSetSetting('produceNudgeDeclinedDayKey', dayKey ?? '');
    set({ produceNudgeDeclinedDayKey: dayKey });
  },

  setProduceNudgeFromHour(hour: number) {
    const clamped = clampProduceNudgeFromHour(hour);
    dbSetSetting('produceNudgeFromHour', String(clamped));
    set({ produceNudgeFromHour: clamped });
  },

  setProduceNudgeGoal(goal: number) {
    const clamped = clampProduceNudgeGoal(goal);
    dbSetSetting('produceNudgeGoal', String(clamped));
    set({ produceNudgeGoal: clamped });
  },

  setAutoRemoveExpiredTasks(days: ExpiredTaskGraceDays) {
    dbSetSetting('autoRemoveExpiredTasks', serializeExpiredTaskGrace(days));
    set({ autoRemoveExpiredTasks: days });
  },

  setAutoCompleteProjectsOnDone(on: boolean) {
    // Written back under the legacy key, so an install that downgrades or
    // restores an older backup still reads the choice the user made.
    dbSetSetting('autoArchiveProjectsOnComplete', on ? 'true' : 'false');
    set({ autoCompleteProjectsOnDone: on });
  },

  setPostponeCheckEnabled(on: boolean) {
    dbSetSetting('postponeCheckEnabled', on ? 'true' : 'false');
    set({ postponeCheckEnabled: on });
  },

  setPostponeCheckThreshold(count: number) {
    // Clamped on the way in as well as in the stepper, so a value that somehow
    // got past the UI can't leave the prompt permanently unreachable.
    const clamped = parsePostponeThreshold(String(count));
    dbSetSetting('postponeCheckThreshold', String(clamped));
    set({ postponeCheckThreshold: clamped });
  },

  setSlotInMaxWaitDays(days: number) {
    const clamped = parseSlotInMaxWaitDays(String(days));
    dbSetSetting('slotInMaxWaitDays', String(clamped));
    set({ slotInMaxWaitDays: clamped });
  },

  // Every focus setting re-parses on the way in as well as on the way out, so
  // a value that somehow got past the stepper can't put the plan builder in a
  // state the UI has no way to show or undo.
  setFocusWorkCapMinutes(minutes: number) {
    const clamped = parseFocusWorkCapMinutes(String(minutes));
    dbSetSetting('focusWorkCapMinutes', String(clamped));
    set({ focusWorkCapMinutes: clamped });
  },

  setFocusDefaultWorkMinutes(minutes: number) {
    const clamped = parseFocusDefaultWorkMinutes(String(minutes));
    dbSetSetting('focusDefaultWorkMinutes', String(clamped));
    set({ focusDefaultWorkMinutes: clamped });
  },

  setFocusRestAfterTasks(count: number | null) {
    const clamped = parseFocusRestAfterTasks(serializeOptionalCount(count));
    dbSetSetting('focusRestAfterTasks', serializeOptionalCount(clamped));
    set({ focusRestAfterTasks: clamped });
  },

  setFocusRestAfterMinutes(minutes: number | null) {
    const clamped = parseFocusRestAfterMinutes(serializeOptionalCount(minutes));
    dbSetSetting('focusRestAfterMinutes', serializeOptionalCount(clamped));
    set({ focusRestAfterMinutes: clamped });
  },

  setFocusRestMinutes(minutes: number) {
    const clamped = parseFocusRestMinutes(String(minutes));
    dbSetSetting('focusRestMinutes', String(clamped));
    set({ focusRestMinutes: clamped });
  },

  setFocusLongRestEvery(count: number | null) {
    const clamped = parseFocusLongRestEvery(serializeOptionalCount(count));
    dbSetSetting('focusLongRestEvery', serializeOptionalCount(clamped));
    set({ focusLongRestEvery: clamped });
  },

  setFocusLongRestMinutes(minutes: number) {
    const clamped = parseFocusLongRestMinutes(String(minutes));
    dbSetSetting('focusLongRestMinutes', String(clamped));
    set({ focusLongRestMinutes: clamped });
  },

  setFocusShieldEnabled(on: boolean) {
    dbSetSetting('focusShieldEnabled', on ? 'true' : 'false');
    set({ focusShieldEnabled: on });
  },

  setPenaltyShieldEnabled(on: boolean) {
    dbSetSetting('penaltyShieldEnabled', on ? 'true' : 'false');
    set({ penaltyShieldEnabled: on });
  },

  setBlockAppRemoval(on: boolean) {
    dbSetSetting('blockAppRemoval', on ? 'true' : 'false');
    set({ blockAppRemoval: on });
  },

  setRewardsEnabled(on: boolean) {
    dbSetSetting('rewardsEnabled', on ? 'true' : 'false');
    set({ rewardsEnabled: on });
  },

  setRewardGoalId(id: string | null) {
    dbSetSetting('rewardGoalId', id ?? '');
    // A plan belongs to its goal. Kept for another reward it would come back
    // with its old savings if that reward were chosen again later, after those
    // coins had been spent as spending money.
    const plan = get().rewardGoalPlan;
    if (plan && plan.rewardId !== id) {
      dbSetSetting('rewardGoalPlan', '');
      set({ rewardGoalId: id, rewardGoalPlan: null });
      return;
    }
    set({ rewardGoalId: id });
  },

  setRewardGoal(id: string | null, plan: GoalPlan | null) {
    const kept = id && plan && plan.rewardId === id ? plan : null;
    dbSetSetting('rewardGoalId', id ?? '');
    dbSetSetting('rewardGoalPlan', serializeGoalPlan(kept));
    set({ rewardGoalId: id, rewardGoalPlan: kept });
  },

  setRewardListProjectId(id: string | null) {
    dbSetSetting('rewardListProjectId', id ?? '');
    set({ rewardListProjectId: id });
  },

  setBountyLimit(count: number) {
    const clamped = parseBountyLimit(String(count));
    dbSetSetting('bountyLimit', String(clamped));
    set({ bountyLimit: clamped });
  },

  setRewardWeeklyBudgetMinor(minor: number | null) {
    const next = minor !== null && minor > 0 ? Math.round(minor) : null;
    dbSetSetting('rewardWeeklyBudgetMinor', next === null ? '' : String(next));
    set({ rewardWeeklyBudgetMinor: next });
  },

  setRewardSalesTaxPercent(percent: number | null) {
    const next = parseSalesTaxPercent(percent);
    dbSetSetting('rewardSalesTaxPercent', next === null ? '' : String(next));
    set({ rewardSalesTaxPercent: next });
  },

  setGateShieldEnabled(on: boolean) {
    dbSetSetting('gateShieldEnabled', on ? 'true' : 'false');
    set({ gateShieldEnabled: on });
  },

  // Stored as '' for "nothing being served", matching vacationEnd: the settings
  // table is all TEXT, and a null written as the string 'null' would read back
  // as a date nobody can parse rather than as an absence.
  // The reason moves with the instant rather than being set separately: they
  // describe one block, and a reason left behind by a block that has ended is
  // what would put the wrong task's name on the next one's shield screen.
  // Omitting it clears it, which is what every caller lifting a block wants.
  setPenaltyShieldUntil(until: string | null, reason: string | null = null) {
    dbSetSetting('penaltyShieldUntil', until ?? '');
    dbSetSetting('penaltyShieldReason', until ? (reason ?? '') : '');
    set({ penaltyShieldUntil: until, penaltyShieldReason: until ? reason : null });
  },

  // Stored as '' for forever, matching vacationEnd —
  // the settings table is all TEXT, and parseRetentionDays reads anything it
  // doesn't recognise back as forever.
  setCompletedRetentionDays(days: RetentionDays) {
    dbSetSetting('completedRetentionDays', days === null ? '' : String(days));
    set({ completedRetentionDays: days });
  },

  // Stored as '' for off, matching completedRetentionDays — an unrecognised
  // value reads back as off, never as some inherited lead time.
  setDefaultReminderLeadMinutes(minutes: number | null) {
    dbSetSetting('defaultReminderLeadMinutes', minutes === null ? '' : String(minutes));
    set({ defaultReminderLeadMinutes: minutes });
  },

  setHideCategories(on: boolean) {
    dbSetSetting('hideCategories', on ? 'true' : 'false');
    set({ hideCategories: on });
  },

  setHideGroceryRecipeNames(on: boolean) {
    dbSetSetting('hideGroceryRecipeNames', on ? 'true' : 'false');
    set({ hideGroceryRecipeNames: on });
  },

  setSimpleTaskForm(on: boolean) {
    dbSetSetting('simpleTaskForm', on ? 'true' : 'false');
    set({ simpleTaskForm: on });
  },

  setSimpleMode(on: boolean) {
    dbSetSetting('simpleMode', on ? 'true' : 'false');
    set({ simpleMode: on });
  },

  setHideHelpText(on: boolean) {
    dbSetSetting('hideHelpText', on ? 'true' : 'false');
    set({ hideHelpText: on });
  },

  setMirroringMode(on: boolean) {
    dbSetSetting('mirroringMode', on ? 'true' : 'false');
    set({ mirroringMode: on });
  },

  setTodayWideLayout(layout: TodayWideLayout) {
    dbSetSetting('todayWideLayout', layout);
    set({ todayWideLayout: layout });
  },

  setTodayGlanceMode(id: GlanceId, mode: GlanceMode) {
    const modes = { ...get().todayGlanceModes, [id]: mode };
    dbSetSetting('todayGlanceModes', JSON.stringify(modes));
    set({ todayGlanceModes: modes });
  },

  setWorkMode(change: Partial<WorkMode>) {
    const next = { ...get().workMode, ...change };
    // On with nothing picked would narrow nothing (`workModeActive`), so the switch
    // would look broken. The sheet disables it; this keeps any other caller honest.
    if (next.categories.length === 0 && next.projectIds.length === 0) next.enabled = false;
    dbSetSetting('workMode', JSON.stringify(next));
    set({ workMode: next });
  },

  setBiostatsChipPin(id: string | null) {
    dbSetSetting('biostatsChipPin', id ?? '');
    set({ biostatsChipPin: id });
  },

  setSidebarCollapsed(on: boolean) {
    dbSetSetting('sidebarCollapsed', on ? 'true' : 'false');
    set({ sidebarCollapsed: on });
  },

  setSidebarWidth(width: number | null) {
    const next = parsePaneWidth(width === null ? null : String(width));
    dbSetSetting('sidebarWidth', next === null ? '' : String(next));
    set({ sidebarWidth: next });
  },

  setListPaneWidth(width: number | null) {
    const next = parsePaneWidth(width === null ? null : String(width));
    dbSetSetting('listPaneWidth', next === null ? '' : String(next));
    set({ listPaneWidth: next });
  },

  setBoardPaneWidth(width: number | null) {
    const next = parsePaneWidth(width === null ? null : String(width));
    dbSetSetting('boardPaneWidth', next === null ? '' : String(next));
    set({ boardPaneWidth: next });
  },

  setTipsEnabled(on: boolean) {
    dbSetSetting('tipsEnabled', on ? 'true' : 'false');
    set({ tipsEnabled: on });
  },

  setReopenLastScreen(on: boolean) {
    dbSetSetting('reopenLastScreen', on ? 'true' : 'false');
    set({ reopenLastScreen: on });
  },

  setFirstRunDone(done: boolean) {
    dbSetSetting('firstRunDone', done ? 'true' : 'false');
    set({ firstRunDone: done });
  },

  // Separate from markTipSeen because they answer different questions: this
  // one records that today's single slot has been spent, and survives the tip
  // sitting unread for a week. Dismissing is what marks it seen.
  stampTipShown(id: string, day: string) {
    const stamp: LastTipShown = { id, day };
    dbSetSetting('lastTipShown', JSON.stringify(stamp));
    set({ lastTipShown: stamp });
  },

  markTipSeen(id: string) {
    set(state => {
      if (state.seenTips.includes(id)) return {};
      const next = [...state.seenTips, id];
      dbSetSetting('seenTips', JSON.stringify(next));
      return { seenTips: next };
    });
  },

  // Takes the ids rather than reading TIPS itself, so this module keeps not
  // importing the tip content — the caller is already rendering the list.
  markAllTipsSeen(ids: string[]) {
    set(state => {
      const next = Array.from(new Set([...state.seenTips, ...ids]));
      if (next.length === state.seenTips.length) return {};
      dbSetSetting('seenTips', JSON.stringify(next));
      return { seenTips: next };
    });
  },

  // Clears the day stamp too. Without that, asking for the tips back and then
  // getting nothing until tomorrow reads as the button having done nothing.
  resetTips() {
    dbSetSetting('seenTips', JSON.stringify([]));
    dbSetSetting('lastTipShown', '');
    set({ seenTips: [], lastTipShown: null });
  },

  setTimerLiveActivity(on: boolean) {
    dbSetSetting('timerLiveActivity', on ? 'true' : 'false');
    set({ timerLiveActivity: on });
  },

  setTripLiveActivity(on: boolean) {
    dbSetSetting('tripLiveActivity', on ? 'true' : 'false');
    set({ tripLiveActivity: on });
  },

  setLeaveBanner(on: boolean) {
    dbSetSetting('leaveBanner', on ? 'true' : 'false');
    set({ leaveBanner: on });
  },

  setLeaveLiveActivity(on: boolean) {
    dbSetSetting('leaveLiveActivity', on ? 'true' : 'false');
    set({ leaveLiveActivity: on });
  },

  setAlarmLiveActivity(on: boolean) {
    dbSetSetting('alarmLiveActivity', on ? 'true' : 'false');
    set({ alarmLiveActivity: on });
  },

  setLeaveWindowMinutes(minutes: number) {
    const clamped = clampLeaveWindowMinutes(minutes);
    dbSetSetting('leaveWindowMinutes', String(clamped));
    set({ leaveWindowMinutes: clamped });
  },

  setFocusLiveActivity(on: boolean) {
    dbSetSetting('focusLiveActivity', on ? 'true' : 'false');
    set({ focusLiveActivity: on });
  },

  setFocusBreaksEnabled(on: boolean) {
    dbSetSetting('focusBreaksEnabled', on ? 'true' : 'false');
    set({ focusBreaksEnabled: on });
  },

  setFocusHideTimers(on: boolean) {
    dbSetSetting('focusHideTimers', on ? 'true' : 'false');
    set({ focusHideTimers: on });
  },

  // Nothing else is written here on purpose. Every kitchen setting downstream
  // of this one (mealsOnToday, mealCookTasks, mealPlanNudgeEnabled, the
  // grocery import, the three kitchen AI features) is read *alongside*
  // kitchenEnabled at the point of use rather than being switched off here, so
  // turning the area back on returns it exactly as it was left. And no row is
  // touched: the groceries, recipes, meals and leftovers stay in the database,
  // and the three stores stay initialized, so this is reversible in one tap.
  setKitchenEnabled(on: boolean) {
    dbSetSetting('kitchenEnabled', on ? 'true' : 'false');
    set({ kitchenEnabled: on });
  },

  setMealsOnToday(mode: MealsOnToday) {
    dbSetSetting('mealsOnToday', mode);
    set({ mealsOnToday: mode });
  },

  setUnitSystem(system: UnitSystem) {
    dbSetSetting('unitSystem', system);
    set({ unitSystem: system });
  },

  setCookTextSize(size: CookTextSize) {
    dbSetSetting('cookTextSize', size);
    set({ cookTextSize: size });
  },

  setHouseholdServings(servings: number) {
    const next = Number.isFinite(servings) && servings > 0
      ? Math.min(Math.round(servings), MAX_HOUSEHOLD_SERVINGS)
      : 0;
    dbSetSetting('householdServings', String(next));
    set({ householdServings: next });
  },

  setCurrencySymbol(symbol: string) {
    // Validated rather than clamped to a known list (#1476) — the UI already
    // rejects a bad value with a message and keeps the field open, so this is
    // the defensive floor for any other caller: this string is concatenated
    // straight into every price the app renders, and an unbounded one is a
    // way to make every total unreadable with no way back from inside the
    // feature.
    const next = parseCurrencySymbol(symbol);
    dbSetSetting('currencySymbol', next);
    set({ currencySymbol: next });
  },

  // Turning this off deliberately leaves the cook tasks already spawned where
  // they are. They're ordinary tasks by now — the user may have filed, dated or
  // half-finished them — and a setting that reached back and deleted rows on
  // being flipped would be doing something no other display or behaviour
  // setting in this app does.
  setMealCookTasks(on: boolean) {
    dbSetSetting('mealCookTasks', on ? 'true' : 'false');
    set({ mealCookTasks: on });
  },

  // Only ever read when a cook task is created, so changing it leaves the ones
  // already filed where they are — same restraint every other default here
  // keeps (newTaskDefaults.category doesn't re-file yesterday's tasks either).
  setMealCookTaskCategory(category: string | null) {
    dbSetSetting('mealCookTaskCategory', category ?? '');
    set({ mealCookTaskCategory: category });
  },

  // Kept in MEAL_SLOTS order rather than the order they were tapped, so the
  // pass lays a day's rows down breakfast-first however the pills were used.
  //
  // **It deliberately doesn't touch the written-through mark.** Rewinding that
  // would make the next pass rewrite the whole window, which is the one thing
  // that resurrects a row the user deleted — turn breakfast on and Thursday's
  // deleted dinner comes back with it. Turning a meal on instead backfills that
  // meal's slots alone, through useTaskStore.backfillMealSlotTasks, so the days
  // already written gain the new meal and nothing else changes.
  setMealSlotsEnabled(slots: MealSlot[]) {
    const next = MEAL_SLOTS.filter(slot => slots.includes(slot));
    dbSetSetting('mealSlotsEnabled', JSON.stringify(next));
    set({ mealSlotsEnabled: next });
  },

  // '' for "never run", the same reading mealPlanNudgeLastFiredWeekKey uses.
  setMealSlotTasksWrittenThroughDayKey(dayKey: string | null) {
    dbSetSetting('mealSlotTasksWrittenThroughDayKey', dayKey ?? '');
    set({ mealSlotTasksWrittenThroughDayKey: dayKey });
  },

  // Same shape as setPatchNoteQaStatus: one key of a learned-data map,
  // updated and persisted whole. Never removes a key — there's no "forget
  // this step's estimate" affordance, the same as there's no "un-answer a
  // custom field" one for newTaskDefaults.
  setMealSlotStepEstimate(stepId: string, minutes: number) {
    set(state => {
      const next = { ...state.mealSlotStepEstimates, [stepId]: minutes };
      dbSetSetting('mealSlotStepEstimates', JSON.stringify(next));
      return { mealSlotStepEstimates: next };
    });
  },

  // Unlike the two below it, this one *is* consulted retroactively: CookRecap
  // reads it on every render and clears a recap already standing when it goes
  // off, because what this governs is a sheet that is on screen rather than a
  // row already written. Switching it off with one open closes it.
  setCookRecapEnabled(on: boolean) {
    dbSetSetting('cookRecapEnabled', on ? 'true' : 'false');
    set({ cookRecapEnabled: on });
  },

  // Read live by CookRecap, like the switch above it: what it governs is one
  // section of a sheet that may be on screen, so switching it off takes that
  // section away rather than waiting for the next cooking.
  setRestockOfferEnabled(on: boolean) {
    dbSetSetting('restockOfferEnabled', on ? 'true' : 'false');
    set({ restockOfferEnabled: on });
  },

  // Read live by CookRecap: "Don't ask again" on the open sheet drops its
  // Leftovers row at once, and clearing the list in Settings brings it back.
  setLeftoverPromptOptOuts(optOuts: string[]) {
    dbSetSetting('leftoverPromptOptOuts', serializeLeftoverOptOuts(optOuts));
    set({ leftoverPromptOptOuts: parseLeftoverOptOuts(serializeLeftoverOptOuts(optOuts)) });
  },

  // Read live by `setRunningLow` on each mark, so a change applies to the next
  // tap and never touches a row already marked.
  setRunningLowAddsToList(on: boolean) {
    dbSetSetting('runningLowAddsToList', on ? 'true' : 'false');
    set({ runningLowAddsToList: on });
  },

  // Switching this off leaves the gtin_lookups cache alone rather than clearing
  // it. Those answers are already on the device and cost nothing to reuse, and
  // a barcode's meaning isn't personal data — what the switch is about is
  // whether new codes go out over the network, not whether old answers are
  // remembered.
  setProductLookupEnabled(on: boolean) {
    dbSetSetting('productLookupEnabled', on ? 'true' : 'false');
    set({ productLookupEnabled: on });
  },

  // Turning this off deliberately leaves the use-up tasks already spawned
  // where they are — the same restraint setMealCookTasks keeps, and the same
  // reason: they're ordinary tasks by now, and no other behaviour setting in
  // this app reaches back and deletes rows when it's flipped.
  //
  // Turning it *on* backfills nothing either. The catalog knows when things
  // were bought, so a backfill is computable — and it would greet the user
  // with a screenful of tasks about food, several days stale, as the first
  // thing the feature ever did. The next trip is soon enough.
  setGroceryUseUpTasks(on: boolean) {
    dbSetSetting('groceryUseUpTasks', on ? 'true' : 'false');
    set({ groceryUseUpTasks: on });
  },

  // Only read when a use-up task is created or its item's date changes, so
  // changing it leaves the tasks already on the list where the user has them.
  setGroceryUseUpLeadDays(days: number) {
    const clamped = Math.max(
      GROCERY_USE_UP_LEAD_DAYS_MIN,
      Math.min(GROCERY_USE_UP_LEAD_DAYS_MAX, Math.round(days))
    );
    dbSetSetting('groceryUseUpLeadDays', String(clamped));
    set({ groceryUseUpLeadDays: clamped });
  },

  setGroceryUseUpTaskCategory(category: string | null) {
    dbSetSetting('groceryUseUpTaskCategory', category ?? '');
    set({ groceryUseUpTaskCategory: category });
  },

  // Same restraint as setGroceryUseUpTasks: turning this off leaves the tasks
  // already spawned exactly where they are.
  setLeftoverUseUpTasks(on: boolean) {
    dbSetSetting('leftoverUseUpTasks', on ? 'true' : 'false');
    set({ leftoverUseUpTasks: on });
  },

  setLeftoverUseUpTaskCategory(category: string | null) {
    dbSetSetting('leftoverUseUpTaskCategory', category ?? '');
    set({ leftoverUseUpTaskCategory: category });
  },

  // Only read when a use-up task is created, same restraint as
  // setGroceryUseUpLeadDays: lowering the cap doesn't retroactively delete
  // tasks already on the list.
  setUseUpTaskCap(cap: number | null) {
    const clamped = cap === null
      ? null
      : Math.max(USE_UP_TASK_CAP_MIN, Math.min(USE_UP_TASK_CAP_MAX, Math.round(cap)));
    dbSetSetting('useUpTaskCap', clamped === null ? '' : String(clamped));
    set({ useUpTaskCap: clamped });
  },

  setRemindersImportEnabled(on: boolean) {
    dbSetSetting('remindersImportEnabled', on ? 'true' : 'false');
    set({ remindersImportEnabled: on });
  },

  setRemindersImportListId(id: string | null) {
    dbSetSetting('remindersImportListId', id ?? '');
    set({ remindersImportListId: id });
  },

  setRemindersImportConfirmedListId(id: string | null) {
    dbSetSetting('remindersImportConfirmedListId', id ?? '');
    set({ remindersImportConfirmedListId: id });
  },

  setRemindersImportDelete(on: boolean) {
    dbSetSetting('remindersImportDelete', on ? 'true' : 'false');
    set({ remindersImportDelete: on });
  },

  setGroceryImportEnabled(on: boolean) {
    dbSetSetting('groceryImportEnabled', on ? 'true' : 'false');
    set({ groceryImportEnabled: on });
  },

  setGroceryImportListId(id: string | null) {
    dbSetSetting('groceryImportListId', id ?? '');
    set({ groceryImportListId: id });
  },

  setGroceryImportConfirmedListId(id: string | null) {
    dbSetSetting('groceryImportConfirmedListId', id ?? '');
    set({ groceryImportConfirmedListId: id });
  },

  setGroceryImportDelete(on: boolean) {
    dbSetSetting('groceryImportDelete', on ? 'true' : 'false');
    set({ groceryImportDelete: on });
    // Deleting the reminder is what one-way capture is built on and what a
    // mirror cannot survive — see groceryImportTwoWay. Enforced on both setters
    // so the two can never be on together, whichever one was touched last.
    if (on && get().groceryImportTwoWay) {
      dbSetSetting('groceryImportTwoWay', 'false');
      set({ groceryImportTwoWay: false });
    }
  },

  setGroceryImportTwoWay(on: boolean) {
    dbSetSetting('groceryImportTwoWay', on ? 'true' : 'false');
    set({ groceryImportTwoWay: on });
    if (on && get().groceryImportDelete) {
      dbSetSetting('groceryImportDelete', 'false');
      set({ groceryImportDelete: false });
    }
  },

  setGroceryImportAutoBought(on: boolean) {
    dbSetSetting('groceryImportAutoBought', on ? 'true' : 'false');
    set({ groceryImportAutoBought: on });
  },

  setRemindersImportReview(on: boolean) {
    dbSetSetting('remindersImportReview', on ? 'true' : 'false');
    set({ remindersImportReview: on });
  },

  setCalendarReadEnabled(on: boolean) {
    dbSetSetting('calendarReadEnabled', on ? 'true' : 'false');
    set({ calendarReadEnabled: on });
  },

  setHealthReadEnabled(on: boolean) {
    dbSetSetting('healthReadEnabled', on ? 'true' : 'false');
    set({ healthReadEnabled: on });
  },

  setHealthWriteEnabled(on: boolean) {
    dbSetSetting('healthWriteEnabled', on ? 'true' : 'false');
    set({ healthWriteEnabled: on });
  },

  setHealthFoodWriteRefusalSeen(seen: boolean) {
    dbSetSetting('healthFoodWriteRefusalSeen', seen ? 'true' : 'false');
    set({ healthFoodWriteRefusalSeen: seen });
  },

  setWorkoutHealthWrite(on: boolean) {
    dbSetSetting('workoutHealthWrite', on ? 'true' : 'false');
    set({ workoutHealthWrite: on });
  },

  setWorkoutSheetEnabled(on: boolean) {
    dbSetSetting('workoutSheetEnabled', on ? 'true' : 'false');
    set({ workoutSheetEnabled: on });
  },

  setWorkoutSheetUrl(address: string) {
    const trimmed = address.trim();
    dbSetSetting('workoutSheetUrl', trimmed);
    set({ workoutSheetUrl: trimmed });
  },

  setHealthWorkoutWriteRefusalSeen(seen: boolean) {
    dbSetSetting('healthWorkoutWriteRefusalSeen', seen ? 'true' : 'false');
    set({ healthWorkoutWriteRefusalSeen: seen });
  },

  setWeightUnit(unit: WeightUnit) {
    dbSetSetting('weightUnit', unit);
    set({ weightUnit: unit });
  },

  setWaterUnit(unit: WaterUnit) {
    dbSetSetting('waterUnit', unit);
    set({ waterUnit: unit });
  },

  setStandardDrinkGrams(grams: number) {
    const next = normalizeStandardDrinkGrams(grams);
    dbSetSetting('standardDrinkGrams', String(next));
    setDisplayDrinkGrams(next);
    set({ standardDrinkGrams: next });
  },

  setWorkoutsEnabled(on: boolean) {
    dbSetSetting('workoutsEnabled', on ? 'true' : 'false');
    set({ workoutsEnabled: on });
  },

  setWritingEnabled(on: boolean) {
    dbSetSetting('writingEnabled', on ? 'true' : 'false');
    set({ writingEnabled: on });
  },

  setWorkoutUnit(unit: WeightUnit) {
    dbSetSetting('workoutUnit', unit);
    set({ workoutUnit: unit });
  },

  setWorkoutDistanceUnit(unit: DistanceUnit) {
    dbSetSetting('workoutDistanceUnit', unit);
    set({ workoutDistanceUnit: unit });
  },

  setWorkoutBodyweightKg(kg: number | null) {
    const value = kg === null ? null : parseWorkoutBodyweightKg(String(kg));
    dbSetSetting('workoutBodyweightKg', value === null ? '' : String(value));
    set({ workoutBodyweightKg: value });
  },

  setDumbbellEntry(entry: DumbbellEntry) {
    dbSetSetting('dumbbellEntry', entry);
    set({ dumbbellEntry: entry });
  },

  setDefaultGymId(id: string | null) {
    dbSetSetting('defaultGymId', id ?? '');
    set({ defaultGymId: id });
  },

  setCurrentProgramId(id: string | null) {
    dbSetSetting('currentProgramId', id ?? '');
    set({ currentProgramId: id });
  },

  setPlateInventory(inventory: PlateInventory) {
    const next = normalizePlateInventory(inventory);
    dbSetSetting('plateInventory', JSON.stringify(next));
    set({ plateInventory: next });
  },

  setDefaultRestSeconds(seconds: number) {
    const next = clampRestSeconds(seconds);
    dbSetSetting('defaultRestSeconds', String(next));
    set({ defaultRestSeconds: next });
  },

  setWorkoutLiveActivity(on: boolean) {
    dbSetSetting('workoutLiveActivity', on ? 'true' : 'false');
    set({ workoutLiveActivity: on });
  },

  setExerciseImagesEnabled(on: boolean) {
    dbSetSetting('exerciseImagesEnabled', on ? 'true' : 'false');
    set({ exerciseImagesEnabled: on });
  },

  // Written whole, like setEventRules.
  setMoodEventTags(rules: MoodEventTag[]) {
    dbSetSetting('moodEventTags', JSON.stringify(rules));
    set({ moodEventTags: rules });
  },

  // Written whole, cleaned the way the parser reads it back.
  setPinnedSymptoms(names: string[]) {
    const cleaned = cleanPinnedSymptoms(names);
    dbSetSetting('pinnedSymptoms', JSON.stringify(cleaned));
    set({ pinnedSymptoms: cleaned });
  },

  // Throws on a start date that isn't a real day (see `withSymptomDetail`).
  setSymptomDetail(name: string, patch: SymptomDetailPatch) {
    const next = cleanSymptomDetails(withSymptomDetail(get().symptomDetails, name, patch));
    dbSetSetting('symptomDetails', JSON.stringify(next));
    set({ symptomDetails: next });
  },

  setMoodContextSource(key: keyof MoodContextSources, on: boolean) {
    const next = { ...get().moodContextSources, [key]: on };
    dbSetSetting('moodContextSources', JSON.stringify(next));
    set({ moodContextSources: next });
  },

  // '' persists as "no goal", matching every other nullable here: the settings
  // table is all TEXT, and parseWeightGoal reads anything it can't make a goal
  // out of back as none.
  setWeightGoal(goal: WeightGoal | null) {
    dbSetSetting('weightGoal', goal === null ? '' : serializeWeightGoal(goal));
    set({ weightGoal: goal });
  },

  setSleepGoalMinutes(minutes: number | null) {
    const value = minutes === null ? null : parseSleepGoal(String(minutes));
    dbSetSetting('sleepGoalMinutes', value === null ? '' : String(value));
    set({ sleepGoalMinutes: value });
  },

  setMaxHeartRate(bpm: number | null) {
    const value = bpm === null ? null : parseMaxHeartRate(String(bpm));
    dbSetSetting('maxHeartRate', value === null ? '' : String(value));
    set({ maxHeartRate: value });
  },

  setJournalWordGoal(words: number | null) {
    const value = words === null ? null : parseJournalWordGoal(String(words));
    dbSetSetting('journalWordGoal', value === null ? '' : String(value));
    set({ journalWordGoal: value });
  },

  setJournalCustomPrompts(prompts: string[]) {
    const value = cleanJournalPrompts(prompts);
    dbSetSetting('journalCustomPrompts', JSON.stringify(value));
    set({ journalCustomPrompts: value });
  },

  setWaterExerciseBoost(boost: WaterExerciseBoost | null) {
    dbSetSetting('waterExerciseBoost', boost === null ? '' : serializeWaterExerciseBoost(boost));
    set({ waterExerciseBoost: boost });
  },

  setActiveEnergyBoost(boost: ActiveEnergyBoost | null) {
    dbSetSetting('activeEnergyBoost', boost === null ? '' : serializeActiveEnergyBoost(boost));
    set({ activeEnergyBoost: boost });
  },

  setProteinPerWeight(setting: ProteinPerWeight | null) {
    dbSetSetting('proteinPerWeight', setting === null ? '' : serializeProteinPerWeight(setting));
    set({ proteinPerWeight: setting });
  },

  // Called from useHealthStore's refreshWeight beside the weight goal's sync,
  // and by NutritionTargetsSheet when the ratio changes. Unlike that one it
  // has no basis to fall back to when there is no weigh-in, so a null leaves
  // the stored target alone.
  syncProteinToWeight(currentKg: number | null) {
    const proposed = proteinTargetFromWeight(currentKg, get().proteinPerWeight);
    if (proposed === null || get().nutritionTargets.proteinG === proposed) return;
    get().setNutritionTarget('proteinG', proposed);
  },

  // Replaced whole rather than a field at a time, unlike setNutritionTarget:
  // the four fields are one form, saved once, and a partial write would leave a
  // half-entered profile producing an estimate off fields nobody finished.
  setBodyProfile(profile: BodyProfile) {
    dbSetSetting('bodyProfile', serializeBodyProfile(profile));
    set({ bodyProfile: profile });
  },

  // Called after the goal or profile changes (WeightGoalSheet's Save) and
  // after a fresh weigh-in (useHealthStore's refreshWeight) — see
  // autoCalorieTargetKcal's own doc comment for why this exists at all.
  // `measuredMaintenanceKcal` is the log basis's figure (adaptiveExpenditure.ts),
  // read only when the goal asks for that basis.
  syncWeightGoalCalorieTarget(currentKg: number | null, measuredMaintenanceKcal: number | null = null) {
    const { weightGoal, bodyProfile } = get();
    const proposed = autoCalorieTargetKcal(weightGoal, bodyProfile, currentKg, getLogicalToday(), measuredMaintenanceKcal);
    if (proposed === null) return;
    get().setNutritionTarget('calorieKcal', proposed);
  },

  setHealthTodayShown(on: boolean) {
    dbSetSetting('healthTodayShown', on ? 'true' : 'false');
    set({ healthTodayShown: on });
  },

  setHealthTodayHidden(keys: HealthRowKey[]) {
    dbSetSetting('healthTodayHidden', serializeHealthRowKeys(keys));
    set({ healthTodayHidden: parseHealthRowKeys(serializeHealthRowKeys(keys)) });
  },

  setShortNightNoteEnabled(on: boolean) {
    dbSetSetting('shortNightNoteEnabled', on ? 'true' : 'false');
    set({ shortNightNoteEnabled: on });
  },

  setShortNightMinutes(minutes: number) {
    const next = clampShortNightMinutes(minutes);
    dbSetSetting('shortNightMinutes', String(next));
    set({ shortNightMinutes: next });
  },

  setStepGoal(goal: number | null) {
    const next = goal === null ? null : clampStepGoal(goal);
    dbSetSetting('stepGoal', next === null ? '' : String(next));
    set({ stepGoal: next });
  },

  setHealthTasks(on: boolean) {
    dbSetSetting('healthTasks', on ? 'true' : 'false');
    set({ healthTasks: on });
  },

  setHealthTaskCategory(category: string | null) {
    dbSetSetting('healthTaskCategory', category ?? '');
    set({ healthTaskCategory: category });
  },

  // Written whole, never patched — the list is one setting, same as
  // weatherRules and screenTimeRules. Kept out of DEFAULT_SETTINGS for their
  // mechanical reason: String(value) doesn't round-trip an array.
  // Clears the day mark of a rule whose question an edit changed, or that was
  // deleted (clearMarksOnRuleEdit), the way setWeatherRules does.
  setHealthRules(rules: HealthRule[]) {
    const cleared = clearMarksOnRuleEdit(get().healthRules, rules);
    dbSaveRuleList('health', rules);
    cleared.forEach(id => dbClearRuleMarks('health', id));
    set({ healthRules: rules });
  },

  setReminderCaptures(captures: ReminderCapture[]) {
    dbSetSetting('reminderCaptures', serializeReminderCaptures(captures));
    set({ reminderCaptures: captures });
  },

  setCalendarIds(ids: string[]) {
    dbSetSetting('calendarIds', JSON.stringify(ids));
    set({ calendarIds: ids });
  },

  setVacationHiddenCalendarIds(ids: string[]) {
    dbSetSetting('vacationHiddenCalendarIds', JSON.stringify(ids));
    set({ vacationHiddenCalendarIds: ids });
  },

  setCalendarColor(calendarId: string, color: string | null) {
    const next = withCalendarColor(get().calendarColors, calendarId, color);
    dbSetSetting('calendarColors', JSON.stringify(next));
    set({ calendarColors: next });
  },

  setOnCallCalendarIds(ids: string[]) {
    dbSetSetting('onCallCalendarIds', JSON.stringify(ids));
    set({ onCallCalendarIds: ids });
  },

  setOnCallWords(words: string[]) {
    // Cleaned on the way in, so what is shown back is what the match uses.
    const cleaned = cleanWords(words);
    dbSetSetting('onCallWords', JSON.stringify(cleaned));
    set({ onCallWords: cleaned });
  },

  setMealPlanNudgeTaskCategory(category: string | null) {
    dbSetSetting('mealPlanNudgeTaskCategory', category ?? '');
    set({ mealPlanNudgeTaskCategory: category });
  },

  setCalendarEventCategory(category: string | null) {
    dbSetSetting('calendarEventCategory', category ?? '');
    set({ calendarEventCategory: category });
  },

  setCollapsedCategories(categories: string[]) {
    dbSetSetting('collapsedCategories', JSON.stringify(categories));
    set({ collapsedCategories: categories });
  },

  setCollapsedRecipeSections(sections: string[]) {
    dbSetSetting('collapsedRecipeSections', JSON.stringify(sections));
    set({ collapsedRecipeSections: sections });
  },

  setCollapsedGroceryGroups(groups: string[]) {
    dbSetSetting('collapsedGroceryGroups', JSON.stringify(groups));
    set({ collapsedGroceryGroups: groups });
  },

  pushRecentSearch(query: string) {
    const next = addRecentSearch(get().recentSearches, query);
    // addRecentSearch returns the list untouched for a blank query, and
    // returns a new array otherwise — so identity is the "nothing happened"
    // check, and a no-op doesn't write to the database on every keystroke's
    // worth of nothing.
    if (next === get().recentSearches) return;
    dbSetSetting('recentSearches', JSON.stringify(next));
    set({ recentSearches: next });
  },

  clearRecentSearches() {
    dbSetSetting('recentSearches', JSON.stringify([]));
    set({ recentSearches: [] });
  },

  recordChipUses(keys: readonly string[]) {
    if (keys.length === 0) return;
    const next = bumpChipUses(get().chipUses, keys);
    dbSetSetting('chipUses', JSON.stringify(next));
    set({ chipUses: next });
  },

  setReminderMeetingNudgeEnabled(on: boolean) {
    dbSetSetting('reminderMeetingNudgeEnabled', on ? 'true' : 'false');
    set({ reminderMeetingNudgeEnabled: on });
  },

  setCalendarPeopleHistory(on: boolean) {
    dbSetSetting('calendarPeopleHistory', on ? 'true' : 'false');
    set({ calendarPeopleHistory: on });
  },

  setMergeDuplicateEvents(on: boolean) {
    dbSetSetting('mergeDuplicateEvents', on ? 'true' : 'false');
    set({ mergeDuplicateEvents: on });
  },

  // Switching from one calendar to another moves nothing here, the same call
  // setMealCalendarId makes below. A deadline already written moves into the
  // new calendar the next time its task is reconciled (syncDeadlineEvent
  // writes the calendar along with the title and day, as syncMealEvent does
  // since #2949), rather than being rewritten in the old one for good.
  setDeadlineCalendarId(id: string | null) {
    dbSetSetting('deadlineCalendarId', id ?? '');
    set({ deadlineCalendarId: id });
  },

  setCalendarRequestAsksFirst(on: boolean) {
    dbSetSetting('calendarRequestAsksFirst', on ? 'true' : 'false');
    set({ calendarRequestAsksFirst: on });
  },

  setHealthRulesDevice(deviceId: string) {
    dbSetSetting('healthRulesDeviceId', deviceId);
    set({ healthRulesDeviceId: deviceId });
  },

  setCalendarRequestCalendar(calendarId: string | null) {
    const self = dbGetDeviceId();
    if (calendarId) {
      // The first device chosen to write them also turns on asking first, but
      // only if the person never answered: a writer set up before the switch
      // existed keeps its old behaviour, and an answer is never overwritten.
      const firstWriter = !get().calendarRequestDeviceId && !dbGetSetting('calendarRequestAsksFirst');
      dbSetSetting('calendarRequestCalendarId', calendarId);
      dbSetSetting('calendarRequestDeviceId', self);
      if (firstWriter) dbSetSetting('calendarRequestAsksFirst', 'true');
      set({
        calendarRequestCalendarId: calendarId,
        calendarRequestDeviceId: self,
        ...(firstWriter ? { calendarRequestAsksFirst: true } : {}),
      });
      return;
    }
    dbSetSetting('calendarRequestCalendarId', '');
    const writer = get().calendarRequestDeviceId === self ? null : get().calendarRequestDeviceId;
    if (writer === null) dbSetSetting('calendarRequestDeviceId', '');
    set({ calendarRequestCalendarId: null, calendarRequestDeviceId: writer });
  },

  setCompletionCalendarId(id: string | null) {
    dbSetSetting('completionCalendarId', id ?? '');
    set({ completionCalendarId: id });
  },

  // Deliberately no backfill, the same call `mealCookTasks` makes: picking a
  // calendar mirrors the meals planned from here on, and leaves the ones
  // already in the plan alone. Turning it back off likewise leaves whatever
  // was already written — there is no sweep over the plan, and a shared
  // calendar silently losing a fortnight of dinners because someone changed
  // a setting is worse than a few stale ones they can delete.
  //
  // Switching from one calendar to another is the same call: nothing moves
  // here. A meal already written moves into the new calendar the next time it
  // is reconciled (syncMealEvent writes the calendar along with the title and
  // day, #2949), rather than being rewritten in the old one for good.
  setMealCalendarId(id: string | null) {
    dbSetSetting('mealCalendarId', id ?? '');
    set({ mealCalendarId: id });
  },

  setPatchNoteQaStatus(id: string, status: PatchNoteQaStatus | null) {
    set(state => {
      const next = { ...state.patchNotesQaStatus };
      if (status) {
        next[id] = status;
      } else {
        delete next[id];
      }
      dbSetSetting('patchNotesQaStatus', JSON.stringify(next));
      return { patchNotesQaStatus: next };
    });
  },

  setDefaultProjectNudgeCadenceDays(days: number) {
    dbSetSetting('defaultProjectNudgeCadenceDays', String(days));
    set({ defaultProjectNudgeCadenceDays: days });
  },

  setMealPlanNudgeEnabled(on: boolean) {
    dbSetSetting('mealPlanNudgeEnabled', on ? 'true' : 'false');
    set({ mealPlanNudgeEnabled: on });
  },

  setMealPlanNudgeIgnoresVacation(on: boolean) {
    dbSetSetting('mealPlanNudgeIgnoresVacation', on ? 'true' : 'false');
    set({ mealPlanNudgeIgnoresVacation: on });
  },

  // Kept in MEAL_PLAN_NUDGE_SLOTS order and filtered against it, same
  // discipline setMealSlotsEnabled applies to MEAL_SLOTS — a hand-edited or
  // synced value can't sneak snack in behind the picker's back.
  setMealPlanNudgeSlots(slots: MealSlot[]) {
    const next = MEAL_PLAN_NUDGE_SLOTS.filter(slot => slots.includes(slot));
    dbSetSetting('mealPlanNudgeSlots', JSON.stringify(next));
    set({ mealPlanNudgeSlots: next });
  },

  setMealPlanNudgeWeekday(weekday: number) {
    dbSetSetting('mealPlanNudgeWeekday', String(weekday));
    set({ mealPlanNudgeWeekday: weekday });
  },

  setMealPlanNudgeTime(time: string) {
    dbSetSetting('mealPlanNudgeTime', time);
    set({ mealPlanNudgeTime: time });
  },

  // Stored as '' for "never fired", matching vacationEnd — an
  // unrecognised or missing row reads back as null, never as some inherited
  // week.
  setMealPlanNudgeLastFiredWeekKey(weekKey: string | null) {
    dbSetSetting('mealPlanNudgeLastFiredWeekKey', weekKey ?? '');
    set({ mealPlanNudgeLastFiredWeekKey: weekKey });
  },

  // '' for "no stack yet", same as the week key above.
  setMealPlanNudgeGroupId(groupId: string | null) {
    dbSetSetting('mealPlanNudgeGroupId', groupId ?? '');
    set({ mealPlanNudgeGroupId: groupId });
  },

  setNewTaskDefaults(patch: Partial<NewTaskDefaults>) {
    set(state => {
      const next = { ...state.newTaskDefaults, ...patch };
      dbSetSetting('newTaskDefaults', JSON.stringify(next));
      return { newTaskDefaults: next };
    });
  },

  /**
   * Written whole rather than patched, unlike setNewTaskDefaults above: the
   * list is what's being edited (added to, reordered by deletion, toggled),
   * and the sheet already holds it.
   */
  setGeneratedTaskDefaults(kind: GeneratedKind, defaults: TaskFieldDefaults | null) {
    set(state => {
      const next = { ...state.generatedTaskDefaults };
      if (hasTaskFieldDefaults(defaults)) next[kind] = defaults; else delete next[kind];
      dbSetSetting('generatedTaskDefaults', JSON.stringify(next));
      return { generatedTaskDefaults: next };
    });
  },

  setGeneratedTaskExtras(kind: GeneratedKind, extras: GeneratedTaskExtras | null) {
    set(state => {
      const next = { ...state.generatedTaskExtras };
      if (hasGeneratedTaskExtras(extras)) next[kind] = extras; else delete next[kind];
      dbSetSetting('generatedTaskExtras', JSON.stringify(next));
      return { generatedTaskExtras: next };
    });
  },

  setTitleRules(rules: TitleRule[]) {
    dbSaveRuleList('title', rules);
    set({ titleRules: rules });
  },

  setLastVisitedScreen(screen: string | null) {
    dbSetSetting('lastVisitedScreen', screen ?? '');
    set({ lastVisitedScreen: screen });
  },

  clearTabSlot(slot: number) {
    const next = clearTabSlot(get().tabRoutes, slot);
    dbSetSetting('tabRoutes', JSON.stringify(next));
    set({ tabRoutes: next });
  },

  setTabSlot(slot: number, route: string) {
    const next = setTabSlot(get().tabRoutes, slot, route);
    dbSetSetting('tabRoutes', JSON.stringify(next));
    set({ tabRoutes: next });
  },

  setMenuArrangement(next: MenuArrangement) {
    dbSetSetting('menuArrangement', JSON.stringify(next));
    set({ menuArrangement: next });
  },

  resetTabRoutes() {
    const next = [...DEFAULT_TAB_ROUTES];
    dbSetSetting('tabRoutes', JSON.stringify(next));
    set({ tabRoutes: next });
  },

  pushRecentScreen(screen: string) {
    const next = addRecentScreen(get().recentScreens, screen);
    if (next === get().recentScreens) return;
    dbSetSetting('recentScreens', JSON.stringify(next));
    set({ recentScreens: next });
  },

  resetToDefaults() {
    // `value === null ? ''` rather than a bare String(value): DEFAULT_SETTINGS
    // holds several null category defaults (mealCookTaskCategory,
    // groceryUseUpTaskCategory, leftoverUseUpTaskCategory, …), and
    // String(null) is the literal text "null" — which every reader here
    // treats as a category *named* "null" rather than "no category", giving
    // Today a section header to match. '' is the stored form of "no category"
    // everywhere else in this file, and this is what keeps that true for any
    // future null default too.
    // An object default (moodContextSources) goes through JSON for the same
    // reason: String() of one is the text "[object Object]", which its parser
    // only happens to read as the default because the default is all-off.
    Object.entries(DEFAULT_SETTINGS).forEach(([key, value]) => {
      dbSetSetting(key, value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));
    });
    // Back to following the week start, rather than a pick of Sunday that the
    // loop above would otherwise have written for it (see pickedNudgeWeekday).
    dbSetSetting('mealPlanNudgeWeekday', '');
    // Not in DEFAULT_SETTINGS because these two aren't reset to a fixed value
    // at all — they're cleared. Clearing both matters: a reset that turned the
    // import off but left the confirmed-list id in place would let re-enabling
    // later skip the confirmation and swallow whatever had piled up meanwhile.
    dbSetSetting('remindersImportListId', '');
    dbSetSetting('remindersImportConfirmedListId', '');
    dbSetSetting('groceryImportListId', '');
    dbSetSetting('groceryImportConfirmedListId', '');
    // And the mirror's link record, for the same reason: a link holds the state
    // its pair last agreed on, and reset has just switched the mirror off. Left
    // behind, everything done in either app meanwhile would be read against a
    // stale shadow the moment the same list was picked again — an edit made
    // while nothing was watching is not a change to mirror.
    dbSetSetting('groceryImportLinks', '');
    // Every extra capture loses its list and its confirmation for the same
    // reason the two fixed legs above do, and it has to be done by hand here
    // for the same mechanical one (an array can't round-trip through
    // DEFAULT_SETTINGS). The captures themselves survive — a title and a
    // filing are a preference, and rebuilding them is not what reset asked to
    // undo — but each is inert until its list is picked and confirmed again,
    // which activeReminderCaptures enforces off `listId` alone.
    const clearedCaptures = get().reminderCaptures.map(capture => ({
      ...capture,
      listId: null,
      confirmedListId: null,
    }));
    dbSetSetting('reminderCaptures', serializeReminderCaptures(clearedCaptures));
    // Same reasoning as the two import list ids: reset stops the write
    // rather than leaving it pointed at a calendar reset didn't ask about.
    // Per-task deadlineOnCalendar flags aren't settings and aren't touched —
    // they just have nothing to write to until a calendar is picked again.
    dbSetSetting('deadlineCalendarId', '');
    dbSetSetting('completionCalendarId', '');
    dbSetSetting('mealCalendarId', '');
    // Calendar requests stop here too, and only here: another device that
    // writes them keeps doing so.
    dbSetSetting('calendarRequestCalendarId', '');
    const requestWriter = get().calendarRequestDeviceId === dbGetDeviceId() ? null : get().calendarRequestDeviceId;
    if (requestWriter === null) dbSetSetting('calendarRequestDeviceId', '');
    set({
      ...DEFAULT_SETTINGS,
      remindersImportListId: null,
      remindersImportConfirmedListId: null,
      groceryImportListId: null,
      groceryImportConfirmedListId: null,
      deadlineCalendarId: null,
      completionCalendarId: null,
      mealCalendarId: null,
      calendarRequestCalendarId: null,
      calendarRequestDeviceId: requestWriter,
      // Synced, so a reset here doesn't reach the answer other devices hold.
      calendarRequestAsksFirst: get().calendarRequestAsksFirst,
      healthRulesDeviceId: get().healthRulesDeviceId,
      reminderCaptures: clearedCaptures,
    });
  },
}));
