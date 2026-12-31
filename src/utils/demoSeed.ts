import { addDays } from 'date-fns/addDays';
import { keptChargeId } from './keptCharge';
import { addMonths } from 'date-fns/addMonths';
import { subDays } from 'date-fns/subDays';
import { subYears } from 'date-fns/subYears';
import { subHours } from 'date-fns/subHours';
import { setHours } from 'date-fns/setHours';
import { useTaskStore } from '../store/useTaskStore';
import { addSealedNoteReminder } from './sealedNoteTasks';
import { useCategoryStore } from '../store/useCategoryStore';
import { useProjectStore } from '../store/useProjectStore';
import { useProjectCategoryStore } from '../store/useProjectCategoryStore';
import { usePersonStore } from '../store/usePersonStore';
import { usePersonGroupStore } from '../store/usePersonGroupStore';
import { usePersonNoteStore } from '../store/usePersonNoteStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { usePendingEstimateStore } from '../store/usePendingEstimateStore';
import { useMoodStore } from '../store/useMoodStore';
import { useMilestoneStore } from '../store/useMilestoneStore';
import { useExperimentStore } from '../store/useExperimentStore';
import { useAgentSuggestionStore } from '../store/useAgentSuggestionStore';
import { useCookwareStore } from '../store/useCookwareStore';
import { useFastStore } from '../store/useFastStore';
import { addSavedPlace, readSavedPlaces, writeSavedPlaces } from './savedPlaces';
import { addSavedLink, readSavedLinks, writeSavedLinks } from './savedLinks';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useGymStore } from '../store/useGymStore';
import { useJournalStore } from '../store/useJournalStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { useCheckInStore } from '../store/useCheckInStore';
import { installSupplementDoseEffects } from './supplementDoseSync';
import { useRewardStore } from '../store/useRewardStore';
import { coinsForCompletion } from './rewards';
import { payProjectBonus } from './projectBonus';
import { useUnlockStore } from '../store/useUnlockStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useReminderRemovalStore } from '../store/useReminderRemovalStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { repeatTimerExcerpt, stepDurationOffers, stepTimerExcerpt } from './stepTimers';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useMealSkipStore } from '../store/useMealSkipStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useSettingsStore, type WeekStart } from '../store/useSettingsStore';
import { severityForRating } from './moodLog';
import { useTransitStore } from '../store/useTransitStore';
import { useNfcKeyStore } from '../store/useNfcKeyStore';
import { useAppGroupStore } from '../store/useAppGroupStore';
import { sunAnchorHHMM } from './sunTimes';
import { supplyReorderTitle } from './supply';
import { useTemplateStore } from '../store/useTemplateStore';
import { useFocusStore } from '../store/useFocusStore';
import { useSharedLinkStore } from '../store/useSharedLinkStore';
import { useUnattendedStore } from '../store/useUnattendedStore';
import type { DeliverableKind, FocusSession, GroceryItem, MealSlot, MoodChange, MoodLevel, NovaGroup, Recipe, RecipeOverride, Shop, SymptomSeverity, TemplateItem, WorkoutRoutineItem } from '../types';
import { dbGetFocusSessionLog, dbInsertFocusSessionRecord, dbRaiseScreenTimeDay, dbSetGtinLookup, dbSpendRuleMark } from '../db/database';
import { advanceFocusSession, buildFocusPlan, closeFocusSession } from './focusPlan';
import { buildWeekDays } from './calendarGrid';
import { quotaProrationPatch } from './quotaSchedule';
import {
  getCurrentDayStart,
  dayKeyOf,
  dayKeyToDate,
  dateToHHMM,
  getDeadlineFromOffset,
  nthWeekdayOfMonth,
  formatTimeOfDay,
} from './dateUtils';
import { awayNoonIso } from './awayDates';
import { generatedBy } from './generatedTasks';
import {
  DEFAULT_WEIGH_IN_EVERY_DAYS,
  WEIGH_IN_LINK_URL,
  WEIGH_IN_TITLE,
  weighInNotes,
} from './weightTasks';
import {
  BLOOD_PRESSURE_LINK_URL,
  BLOOD_PRESSURE_TITLE,
  DEFAULT_BLOOD_PRESSURE_EVERY_DAYS,
  bloodPressureNotes,
} from './bloodPressureTasks';
import { SNACK_NUDGE_NOTES, snackNudgeTitle } from './snackNudgeTasks';
import { produceNudgeNotes, produceNudgeTitle } from './produceNudgeTasks';
import { produceFloorNotes, produceFloorTitle } from './produceFloorTasks';
import { GOAL_TARGET_LINK, goalTargetNotes, goalTargetSourceId, goalTargetTitle } from './goalTargetTasks';
import { LIMIT_WARNING_LINK, LIMIT_WARNING_NOTES, limitWarningTitle } from './limitWarningTasks';
import { FOOD_LOG_ADD_LINK_URL, helpingNutrition, scalePanelToAmount } from './foodLog';
import { waterHelping } from './waterLog';
import { cookedDishGrams, mealHelping, weighedHelping } from './mealLog';
import { perServing, recipeNutrition } from './recipeNutrition';
import { recipeMap } from './recipeComponents';
import { fillBlank, withBlankFill } from './recipeBlanks';
import { makeIngredient, recipeInBook } from './recipeUtils';
import { packageChoices, packageHelping } from './scanPortion';
import { describeProduct } from './groceryProduct';
import { focusPlanOptionsFrom } from './focusSettings';
import { projectReviewLinkUrl, projectReviewTitle } from './projectReviewTasks';
import { pantryCheckLinkUrl, pantryCheckTitle } from './pantryCheckTasks';
import { BACKFILL_TITLES, backfillLinkUrl } from './backfillTasks';
import { PANTRY_REVIEW_LINK_URL, PANTRY_REVIEW_TITLE } from './pantryReviewTasks';
import { birthdayGiftTitle, personLinkUrl } from './birthdayTasks';
import { waitingFollowUpTitle } from './waitingFollowUpTasks';
import { giftIdeasText } from './personNotes';
import { mealShortfallLinkUrl, mealShortfallTitle } from './mealShortfallTasks';
import { frozenForMeal, mealThawLinkUrl, mealThawTitle } from './mealThawTasks';
import { standingSwapMap } from './standingSwaps';
import { eitherPairKey } from './itemEither';
import { mealLogNudgeLinkUrl, mealLogNudgeTitle } from './mealLogNudgeTasks';
import { MOOD_LOG_TITLE, MOOD_NUDGE_TITLE, moodLogSourceId, moodNudgeNotes, wantsMoodNudge } from './moodTasks';
import { buildMoodDays, lowMoodRun } from './moodInsights';
import { CALENDAR_REVIEW_TITLE } from './calendarReviewTasks';
import {
  WEEKEND_NUDGE_TITLE,
  upcomingWeekend,
  weekendNudgeLinkUrl,
  weekendNudgeNotes,
} from './weekendTasks';
import { weatherSourceId, defaultWeatherRules, describeWeatherWindow, weatherTaskTitle, WEATHER_LINK_URL } from './weatherTasks';
import { screenTimeSourceId, defaultScreenTimeRules } from './screenTimeRules';
import { newSpeedBumpRule } from './speedBump';
import { blockOfferSourceId, blockOfferTitle, blockOfferOpenNotes, describeOfferCoins, newBlockOfferRule } from './blockOfferTasks';
import { defaultEventRules, eventOccurrenceKey, eventTaskSourceId } from './eventTasks';
import { TRAVEL_LEAD_MINUTES_DEFAULT, travelSourceId, travelTaskTitle } from './travelTasks';
import { healthSourceId, defaultHealthRules } from './healthRules';
import { WAKE_UP_DEFAULT_GET_READY_MINUTES, wakeUpSourceId, wakeUpTitle } from './wakeUpTasks';
import { WANIKANI_REVIEW_URL, wanikaniReviewSourceId, wanikaniReviewTitle } from './wanikaniTasks';
import { frankiCramTaskTitle, frankiCramSourceId, frankiCramUrl, frankiReadSourceId, frankiReadUrl, frankiReadTitle } from './frankiTasks';
import {
  RECORDMENDATIONS_LINK,
  recordmendationsListenSourceId,
  recordmendationsListenTitle,
  recordmendationsPickSourceId,
  recordmendationsPickTitle,
} from './recordmendationsTasks';
import { dueMealPlanNudge, mealPlanNudgeLinkUrl } from './mealPlanNudge';
import { groceryNameKey } from './groceryParse';
import { OUT_OF_IT_UNTIL, defaultOnHandUntil } from './grocerySuggest';
import { generateId } from './id';
import { writeAgentNotes } from './agentNotes';
import { containerPanelFromAmounts } from './leftoverFigures';
import { useAlarmStore } from '../store/useAlarmStore';
import { useSavedFocusStore } from '../store/useSavedFocusStore';

// Seeds a whole plausible-looking task list into whatever database is
// currently active. Demo mode points the db at a throwaway file first (see
// useDemoStore), so this only ever writes to that file — it must never be
// called against the user's real data.
//
// Everything goes through the normal store actions rather than raw db
// inserts, so seeded rows get exactly the same defaults, sort orders and
// derived fields a hand-created task would, and can't drift from the Task
// type as fields are added.
//
// The shape of the list matters as much as the contents: the demo is the
// whole app now, not one screen, so every view needs something in it —
// Today, Later, Unscheduled, Inbox, Projects, Logbook and Stats, plus the
// groceries/recipes/meal-plan hub and the fridge.
//
// **A feature with no demo data is a feature the demo says the app doesn't
// have.** Empty states are their own thing to show, but only for genuinely
// empty-by-default surfaces — an unused capability (composed recipes, choice
// groups, per-store links, leftovers) reads as missing rather than unused. So
// a change that adds a user-facing capability should add the one row here that
// makes it visible, in the same PR.
const DEMO_NOVA_GROUPS: Record<string, NovaGroup> = {
  Milk: 1,
  Spinach: 1,
  Potatoes: 1,
  Butter: 2,
  'Greek yogurt': 3,
};

export function seedDemoData(): void {
  const {
    addTask,
    addSubtask,
    updateTask,
    completeTask,
    setMeasuredTime,
    logRotationUnit,
    planRotationItem,
    addNewGroupedTask,
    addExistingToProject,
    addTag,
    archiveTask,
    pinGroup,
    addTaskSeries,
    markMissed,
    completeProject,
    archiveProject,
  } = useTaskStore.getState();
  const {
    addCategory,
    setCategoryEmoji,
    setCategoryIcon,
    setCategoryColor,
    setCategorySchedule,
    setCategoryHideOnVacation,
    setCategoryDefaultTimeSegments,
  } = useCategoryStore.getState();
  const { createProject, updateProject, removeProjectRow, restoreProject } = useProjectStore.getState();
  // Projects have their own category pool, separate from the task categories
  // above — the Projects screen is built entirely around the sections it
  // produces, so with every demo project uncategorized the screen rendered as
  // a flat list and the grouping read as a feature the app hasn't got.
  const { addCategory: addProjectCategory } = useProjectCategoryStore.getState();
  const { createGroup } = useTaskGroupStore.getState();

  const today = getCurrentDayStart();

  // --- Categories & tags ---------------------------------------------------
  const CATEGORIES: Array<[string, string]> = [
    ['Work', '💼'],
    ['Home', '🏠'],
    ['Health', '🌱'],
    ['Errands', '🛒'],
  ];
  CATEGORIES.forEach(([name, emoji]) => {
    addCategory(name);
    setCategoryEmoji(name, emoji);
  });
  // One with the app's own icon in place of an emoji.
  setCategoryIcon('Work', 'briefcase');
  // One picked by hand; the rest take the color of their place in the order.
  setCategoryColor('Errands', 'purple');
  ['bills', 'quick', 'reading', 'admin'].forEach(addTag);

  // --- Recent searches -----------------------------------------------------
  // The Search screen's empty-field state is the recents list, so with nothing
  // seeded the demo opens Search onto "Find any task" and the feature reads as
  // absent. Three queries that all hit something seeded below.
  ['dentist', 'chicken', 'passport'].forEach(q =>
    useSettingsStore.getState().pushRecentSearch(q)
  );

  // --- Work mode -----------------------------------------------------------
  // Picked but left off, so the lists are whole and the briefcase on Today has
  // something to switch on; a seeded mode that was already on would hide the
  // Home tasks from whoever is handed the phone.
  useSettingsStore.getState().setWorkMode({ categories: ['Work'], enabled: false });

  // --- Title rules ---------------------------------------------------------
  // Seeded before the tasks on purpose: the "Expense the client lunch" task
  // below names no category and no tag, so what files it under Work is the
  // rule itself. A seeded rule with nothing visibly filed by it would read as
  // a settings row rather than as a thing the app does.
  useSettingsStore.getState().setTitleRules([
    {
      id: 'demo-rule-expense',
      keywords: ['expense', 'reimburse'],
      match: 'startsWith',
      category: 'Work',
      projectId: null,
      tags: ['admin'],
      priority: 0,
      effort: 1,
      linkUrl: null,
      stripKeyword: false,
      enabled: true,
    },
    // A rule can fill a link the same way it fills a category — "anything
    // mentioning YNAB opens the app" — and the field it fills is otherwise
    // invisible until something uses it (see the demoSeed note on
    // capabilities with no store action). "Nudge the ynab budget" below
    // names no linkUrl of its own, so what puts the wallet icon on its row
    // is this rule, not the task.
    {
      id: 'demo-rule-ynab',
      keywords: ['ynab'],
      match: 'contains',
      category: null,
      projectId: null,
      tags: [],
      priority: 0,
      effort: 0,
      linkUrl: 'ynab://',
      stripKeyword: false,
      enabled: true,
    },
  ]);

  // --- Today ---------------------------------------------------------------
  const roadmap = addTask({
    title: 'Send the Q3 roadmap to Priya',
    notes: 'Draft is in the shared folder. Needs the headcount slide.',
    category: 'Work',
    priority: 4,
    effort: 2,
    dueDate: today.toISOString(),
    deadline: addDays(today, 2).toISOString(),
    deadlineTime: '17:00',
    tags: ['admin'],
    pinned: true,
    // This is also the first task the seeded focus session below queues up —
    // notes and a link only show on that screen once a task in the plan
    // actually carries one.
    linkUrl: 'https://example.com/q3-roadmap-draft',
    // Nothing here says logCompletionToCalendar reads as a feature the app
    // doesn't have — no calendar is picked in demo mode's own settings, so
    // completing this task shows the toggle without ever reaching a real
    // device calendar (completionCalendarSync.ts's demo-mode gate covers it
    // either way).
    logCompletionToCalendar: true,
  });

  // Nothing here says Work, #admin or a time — the seeded title rule above does,
  // the same way it would if this were typed into quick add.
  addTask({
    title: 'Expense the client lunch',
    notes: 'Receipt photo is in the shared album.',
    dueDate: today.toISOString(),
  });

  // Nothing here says linkUrl either — the demo-rule-ynab rule above does,
  // the same way it would if this were typed into quick add.
  addTask({
    title: 'Nudge the ynab budget before the trip',
    category: 'Home',
    tags: ['bills'],
    dueDate: today.toISOString(),
  });

  addTask({
    title: 'Pay the electric bill',
    category: 'Home',
    priority: 3,
    effort: 1,
    dueDate: today.toISOString(),
    tags: ['bills', 'quick'],
  });

  const standup = addTask({
    title: 'Morning standup',
    notes: "Fifteen minutes, camera optional. The streak counts only if it’s done in the morning.",
    category: 'Work',
    recurrenceType: 'weekly',
    recurrenceDays: [1, 2, 3, 4, 5],
    dueDate: today.toISOString(),
    timeSegments: ['morning'],
    streakRequiresWindow: true,
    effort: 1,
  });
  // Behind its own record, which is the ordinary state and the one that shows
  // the editor's "Longest run" line. See Task.priorBestStreak.
  updateTask(standup.id, {
    streakCount: 9, streakDate: subDays(today, 1).toISOString(), priorBestStreak: 21,
  });

  // Pinned, and set to pin every occurrence, so completing it shows the next
  // one arriving back in the Pinned block rather than dropping out of it.
  addTask({
    title: 'Plan tomorrow',
    notes: 'Repeats daily. Each new occurrence is pinned to Today.',
    category: 'Work',
    recurrenceType: 'daily',
    dueDate: today.toISOString(),
    pinned: true,
    pinEachOccurrence: true,
    effort: 1,
  });

  const meditate = addTask({
    title: 'Ten minutes of quiet',
    notes: 'Streaks survive a vacation. This one is paused while Vacation mode is on.',
    category: 'Health',
    recurrenceType: 'daily',
    vacationPause: true,
    effort: 1,
  });
  // Past its own record, so the row's flame shows the state it only takes
  // while a run has overtaken every run before it — invisible in the seed
  // otherwise, since it needs two runs' worth of history to mean anything.
  // showStreak so the chip is actually on the collapsed row.
  updateTask(meditate.id, {
    streakCount: 23, streakDate: subDays(today, 1).toISOString(), priorBestStreak: 16, showStreak: true,
  });

  // Both polarities of the negative habit, because either alone reads as the
  // whole feature. A clean one shows the state the row sits in almost all the
  // time; a broken one is the only way to see what a slip actually does, and it
  // is not a state the seed can reach by tapping.
  const noPhone = addTask({
    title: 'No phone in bed',
    notes: 'It can’t be completed. It counts the nights you get through. Tap the shield to record a slip.',
    category: 'Health',
    polarity: 'negative',
    effort: 1,
  });
  updateTask(noPhone.id, {
    streakCount: 11, streakDate: subDays(today, 1).toISOString(), priorBestStreak: 6,
  });

  const noSnacking = addTask({
    title: 'No snacking after dinner',
    notes: 'Slipped today, so the shield is red and the count is back to 0. It stays on the list.',
    category: 'Health',
    polarity: 'negative',
    effort: 1,
  });
  updateTask(noSnacking.id, {
    slipCount: 1, slipDate: today.toISOString(),
    streakCount: 0, streakDate: today.toISOString(),
    previousStreakCount: 4, previousStreakDate: subDays(today, 1).toISOString(),
    priorBestStreak: 4,
  });
  // A third state: a habit with a slip allowance that has used one of its two,
  // so the row shows the count against the limit while the streak is intact.
  const fewerSweets = addTask({
    title: 'Sweets only twice a day',
    notes: 'Two slips a day are counted and keep the streak. The third one resets it.',
    category: 'Health',
    polarity: 'negative',
    slipAllowance: 2,
    effort: 1,
  });
  updateTask(fewerSweets.id, {
    slipCount: 1, slipDate: today.toISOString(),
    streakCount: 5, streakDate: subDays(today, 1).toISOString(), priorBestStreak: 9,
  });


  // Both halves of the apps-blocked penalty, which is otherwise invisible: it
  // is off by default, and even switched on it shows nothing until a task
  // actually carries a cost. The two are seeded together because the feature
  // means something different either side of the polarity — this one fails by
  // a time passing, the slip above fails on a tap.
  useSettingsStore.getState().setPenaltyShieldEnabled(true);
  useSettingsStore.getState().setGateShieldEnabled(true);
  // One enrolled key tag, unlocked: the Key tags rows list nothing until a tag
  // exists, and the lock itself is left off so the demo doesn't open locked.
  // Enrolled by id rather than scanned, since the reader is refused in demo mode.
  useNfcKeyStore.getState().enrollTag('04A1B2C3D4E5F6', 'Desk tag');
  // One extra group of apps and a schedule that blocks it, together with the
  // original group, on weekday evenings, so the Schedules and App groups rows
  // aren't empty and show a schedule holding two groups. The group holds no apps
  // (tokens only exist on a real device); the rows say so.
  const social = useAppGroupStore.getState().addGroup('Social');
  // A supergroup over both, so the App groups list shows one and a reason can
  // block several groups under a single name.
  if (social.group) useAppGroupStore.getState().addSupergroup('Distractions', ['default', social.group.id]);
  useAppGroupStore.getState().addSchedule({
    name: 'Wind down',
    groupIds: social.group ? ['default', social.group.id] : ['default'],
    days: [0, 1, 2, 3, 4],
    startMinutes: 21 * 60,
    endMinutes: 6 * 60,
    enabled: true,
   
  });
  addTask({
    title: 'Morning walk',
    notes: 'Apps you picked in Settings stay blocked until this is done. If it’s still undone at 8 AM, they’re blocked for two hours as well. Doing it late lifts what’s left of that block.',
    gatesApps: true,
    gateGroupId: social.group?.id ?? null,
    category: 'Health',
    dueDate: today.toISOString(),
    timeSegments: ['morning'],
    recurrenceType: 'daily',
    recurrenceInterval: 1,
    effort: 2,
    penaltyMinutes: 120,
    penaltyCutoffTime: '08:00',
  });
  updateTask(noSnacking.id, { penaltyMinutes: 60 });

  // The *credit* is deliberately not seeded, and this is the one capability in
  // this PR with no row of its own. It is only visible against a block being
  // served, and the seed's existing rule is that a fresh demo shows what a cost
  // looks like rather than somebody already serving one — which is a
  // first-impression decision that outranks demonstrating the refund. The walk's
  // own notes say what finishing late does instead, so the capability is at
  // least stated where the cost is.

  addTask({
    title: 'Read a chapter of the Le Guin',
    notes: 'Open-ended, so it stays out of suggested pins and focus sessions.',
    category: 'Health',
    dueDate: today.toISOString(),
    timeSegments: ['evening'],
    tags: ['reading'],
    effort: 2,
    excludeFromSuggestions: true,
  });

  // A one-off held for a kind of day. Dated three days out, the way the weather
  // pass would have placed it, because the pass itself never runs in demo mode
  // (it would be reading the real forecast for invented tasks).
  addTask({
    title: 'Leave books on the curb',
    category: 'Home',
    effort: 1,
    weatherWait: 'sunny',
    deferUntil: addDays(today, 3).toISOString(),
  });

  // A chore that waits for a lighter day, shown mid-wait: meant for three days
  // ago and held to tomorrow, as the slot-in pass would have left it. Written
  // here because the pass never runs in demo mode (it reads the real calendar).
  const junkDrawer = addTask({
    title: 'Sort out the junk drawer',
    category: 'Home',
    effort: 2,
    dueDate: subDays(today, 3).toISOString(),
    slotIn: true,
  });
  updateTask(junkDrawer.id, {
    deferUntil: addDays(today, 1).toISOString(),
    slotDecidedOn: dayKeyOf(today),
    slotWaitingSince: dayKeyOf(subDays(today, 3)),
  });

  // A window that closes at sunset. The demo database gets its own made-up
  // location, so the real one is never read in demo mode; the clock time
  // beside the anchor is the sunset it resolves to today, as the editor writes.
  const demoSunLocation = { latitude: 40.68, longitude: -73.94 };
  useSettingsStore.getState().setSunLocation(demoSunLocation);
  addTask({
    title: 'Walk the dog before dark',
    category: 'Home',
    effort: 1,
    recurrenceType: 'daily',
    dueDate: today.toISOString(),
    windowStart: '15:00',
    windowEnd: sunAnchorHHMM('sunset', today, demoSunLocation),
    windowEndSun: 'sunset',
  });

  // The 'hours' recurrence — a dose that can only be taken again N hours
  // after the last one, not on a fixed clock time (see RecurrenceType's own
  // doc comment). Naproxen rather than the ibuprofen already seeded by
  // `seedAsNeededDoses`: that one is deliberately task-less (see its own doc
  // comment — "nobody schedules a painkiller"), and this feature is the
  // exception to that reasoning, not a second way of seeding the same drug.
  // Completed a few hours ago so the successor it spawned is still sitting
  // hidden, which is the whole point of the feature: a plain completed row
  // demonstrates nothing, since the interesting state is the one you can't
  // see without knowing to look for it.
  const naproxen = addTask({
    title: 'Take naproxen',
    notes: 'For the back. At least 8 hours between doses.',
    category: 'Health',
    recurrenceType: 'hours',
    recurrenceInterval: 8,
    recurrenceFromCompletion: true,
    medicationName: 'Naproxen',
    medicationAmount: 250,
    medicationUnit: 'mg',
  });
  completeTask(naproxen.id, { completedAt: subHours(today, 3).toISOString() });

  // The postpone check has nothing to show until a task has actually been
  // ducked a few times, and a fresh demo database has no history — so the count
  // is stamped on directly. Opening this one's date picker is the whole feature:
  // it's the classic put-off-able errand, and the banner offers a way out.
  // (updateTask honours an explicit postponeCount instead of re-deriving one,
  // which is the same door every undo goes through.)
  const dentist = addTask({
    title: 'Book the dentist',
    notes: 'Been meaning to do this since the reminder card arrived.',
    category: 'Errands',
    dueDate: today.toISOString(),
    priority: 2,
    effort: 1,
    tags: ['admin'],
  });
  // driftingSince is stamped alongside for the same reason the count is: a
  // demo database has no history for the real rule to have derived one from.
  // Six weeks back, so the Drift screen's "first put off" line has something to
  // say rather than falling back to the bare count.
  updateTask(dentist.id, {
    postponeCount: 5,
    driftingSince: subDays(today, 42).toISOString(),
  });

  // A second drifter, so Drift reads as the list it is rather than a single
  // row — and so the ranking is visible: fewer moves, and a more recent start.
  const gutters = addTask({
    title: 'Clear the gutters',
    notes: 'Before the fall rain.',
    category: 'Home',
    dueDate: today.toISOString(),
    priority: 1,
    effort: 3,
    tags: ['home'],
  });
  updateTask(gutters.id, {
    postponeCount: 3,
    driftingSince: subDays(today, 11).toISOString(),
  });

  // A yearly rule pinned to a month of its own — recurrenceMonth, otherwise
  // invisible until something uses it. April, regardless of what month the
  // due date otherwise falls in.
  addTask({
    title: 'Renew passport',
    notes: 'Expires in June. Start the paperwork in April.',
    category: 'Errands',
    dueDate: new Date(today.getFullYear(), 3, 15).toISOString(),
    recurrenceType: 'yearly',
    recurrenceInterval: 1,
    recurrenceMonth: 4,
    priority: 1,
    effort: 1,
    tags: ['admin'],
  });

  addTask({
    title: 'Swing by the farmers market',
    notes: 'Go between 8 and 1, before the good stalls are gone.',
    category: 'Errands',
    dueDate: today.toISOString(),
    windowStart: '08:00',
    windowEnd: '13:00',
    effort: 2,
  });

  const morningRoutine = addTask({
    title: 'Morning routine',
    notes: 'A chain: finishing a step creates the next one.',
    category: 'Health',
    chainEnabled: true,
    chainIndex: 0,
    chainItems: [
      { id: generateId(), title: 'Make the bed', estimatedMinutes: null },
      // A step's own link (ChainItem.linkUrl) — per-step for the same reason
      // estimatedMinutes/deliverableKind/medicationName are: Task.linkUrl
      // rides onto every successor, so without a per-step value this step's
      // link button would open whatever the task-level Link field carried at
      // every other step too.
      { id: generateId(), title: 'Stretch for five minutes', estimatedMinutes: null, linkUrl: 'youtube://' },
      { id: generateId(), title: 'Glass of water', estimatedMinutes: null, notes: 'Fill the bottle first so it is ready for the day.' },
    ],
  });
  updateTask(morningRoutine.id, { effort: 1 });

  // A chain whose steps record *different* doses — the per-step half of the
  // medication log (see ChainItem.medicationName). The task-level fields ride
  // onto every successor, so without per-step values this one chain would log
  // the morning dose again in the evening, and a demo with only a single-dose
  // task would show none of that.
  //
  // Left live and never completed, deliberately: completing it would write
  // doses, and the two seeds that care about dose counts (the frequency card's
  // windows, and the vitamin D contrast) are both built on exact day gaps.
  // What this demonstrates lives in the editor anyway.
  addTask({
    title: 'Pills',
    notes: 'Each step records its own dose when you check it off.',
    category: 'Health',
    dueDate: today.toISOString(),
    chainEnabled: true,
    chainIndex: 0,
    chainItems: [
      {
        id: generateId(), title: 'Morning pills', estimatedMinutes: null,
        medicationName: 'Levothyroxine', medicationAmount: 75, medicationUnit: 'mcg',
      },
      {
        id: generateId(), title: 'Evening pills', estimatedMinutes: null,
        medicationName: 'Magnesium', medicationAmount: 1, medicationUnit: 'tablet',
      },
    ],
  });

  // Task.logMealSlot: a plain task, unlike the meal-plan/chain slots above,
  // that opts into the same "log this meal" offer completing it. Left live
  // and never completed, same reasoning as Pills above — completing it would
  // raise the food-log prompt rather than demonstrate the setting.
  addTask({
    title: 'Log breakfast',
    notes: 'Completing this offers to add an entry to your food log.',
    category: 'Health',
    dueDate: today.toISOString(),
    logMealSlot: 'breakfast',
  });

  // A chain step that asks a question and *places the next step with the
  // answer* — the one thing a chain can do with a deliverable that a plain
  // task can't. Left live on its first step so the tap does the whole thing:
  // tick "Book haircut", pick the appointment, and "Get haircut" turns up on
  // that day rather than today.
  addTask({
    title: 'Haircut',
    notes: 'Booking is its own step. The date you enter sets the next step’s date.',
    category: 'Errands',
    dueDate: today.toISOString(),
    chainEnabled: true,
    chainIndex: 0,
    chainItems: [
      {
        id: generateId(), title: 'Book haircut', estimatedMinutes: 5,
        deliverableKind: 'date', deliverableDatesNextStep: true,
      },
      { id: generateId(), title: 'Get haircut', estimatedMinutes: 40 },
    ],
  });

  // A number on a task is what puts the call/text button on its row — with no
  // row carrying one, that button and the Phone field both read as features
  // the app doesn't have.
  addTask({
    title: 'Call the dentist about the crown',
    notes: 'Ask whether the temporary needs replacing before the trip.',
    category: 'Health',
    dueDate: today.toISOString(),
    phoneNumber: '(555) 123-4567',
    effort: 1,
    // A five-minute call nobody wants to make: the case a time estimate can't
    // price, and what puts a rating in the editor's Difficulty row.
    difficulty: 'hard',
  });

  // The other end of the rating: a chore that belongs on the list and isn't
  // worth paying for, which is what Trivial is for.
  addTask({
    title: 'Water the desk plant',
    category: 'Home',
    dueDate: today.toISOString(),
    effort: 1,
    difficulty: 'trivial',
  });

  // A place on a task is what the Location row in the editor is for — same
  // reasoning as the phone number above, and the kind of task the "Import
  // event" add-menu entry exists to create without retyping any of this.
  addTask({
    title: 'Dentist appointment',
    notes: '217-555-0142',
    category: 'Health',
    dueDate: today.toISOString(),
    location: '120 Cedar Street, 11th Floor',
    effort: 1,
  });

  // --- Timed history -------------------------------------------------------
  // Five tasks that were estimated and then timed. estimateCalibration.ts says
  // nothing at all below MIN_CALIBRATION_SAMPLES, so a seed with fewer would
  // read as the feature being absent rather than unused. Timed through
  // setMeasuredTime rather than by writing the column, so the demo exercises
  // the real capture and can't drift from it.
  const TIMED_HISTORY: [string, string, number, number][] = [
    ['Write the sprint update', 'Work', 30, 45],
    ['Clear the inbox', 'Work', 20, 35],
    ['Review the budget', 'Work', 60, 75],
    ['Tidy the garage', 'Home', 45, 90],
    ['Renew the insurance', 'Home', 15, 20],
  ];
  TIMED_HISTORY.forEach(([title, category, estimate, actual]) => {
    const timedTask = addTask({ title, category, estimatedMinutes: estimate });
    setMeasuredTime(timedTask.id, actual);
    completeTask(timedTask.id);
  });

  // The other two kinds the editor's Kind picker offers. Without a row apiece
  // the picker names two features demo mode can't show you.
  const piano = addTask({
    title: 'Practice the piano',
    notes: 'A timed task: the row counts down once you start it.',
    category: 'Health',
    dueDate: today.toISOString(),
    timedMinutes: 25,
    estimatedMinutes: 25,
    effort: 2,
  });
  // The countdown split across its subtasks — the 25 minutes above is the sum
  // of these, and the row names whichever stretch the clock is in. Without a
  // task carrying one, apportioning reads as a feature the app hasn't got.
  ([['Scales', 5], ['Pieces I know', 10], ['The new one', 10]] as const).forEach(([title, minutes]) => {
    const step = addSubtask(piano.id, title);
    updateTask(step.id, { timedMinutes: minutes });
  });

  const water = addTask({
    title: 'Drink a glass of water',
    notes: 'A daily target: log it through the day. It shows only when you fall behind.',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 6,
    targetUnit: 'glasses',
    // Paid per glass rather than when the sixth is logged (Task.coinsPerTap).
    coinsPerTap: true,
    // A target resets by spawning its next occurrence, so it always repeats.
    recurrenceType: 'daily',
    recurrenceInterval: 1,
  });
  // Part-done, so the meter on the row reads as a meter rather than an empty bar.
  updateTask(water.id, { progressCount: 2 });

  // The same target counted off the food log instead of typed in: it logs 250ml
  // a glass and follows the 2,000ml water target seeded with the food log, so
  // its count is 8 and moves when that target does. Without a row like this the
  // toggle reads as a setting nobody has used. Today's seeded water finishes it
  // through syncWaterQuotaTasks, and the target then rises: see the water block
  // in seedFoodLog, which is where the `waterShortfall` task comes from.
  addTask({
    title: 'Reach my water target',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 8,
    targetUnit: 'glasses',
    recurrenceType: 'daily',
    recurrenceInterval: 1,
    logHealthMetric: 'waterMl',
    logHealthAmount: 250,
    followWaterTarget: true,
  });

  // The other kind of daily target: one whose cadence is the point and whose
  // count is arithmetic. Invisible as a capability without a row using it —
  // the interval, the nudges and the window all read as ordinary quota fields
  // until something is actually spacing itself out across a working day.
  const eyes = addTask({
    title: 'Look 20 feet away',
    notes: 'Rest your eyes for 20 seconds every 20 minutes while you work.',
    category: 'Health',
    dueDate: today.toISOString(),
    // Eight hours at 20 minutes. Stored as the interval, so the count follows
    // the window rather than the other way round.
    quotaIntervalMinutes: 20,
    quotaReminders: true,
    // Tapping a nudge opens the 20 second look-away countdown.
    quotaCountdownSeconds: 20,
    targetCount: 24,
    targetUnit: 'breaks',
    windowStart: '09:00',
    windowEnd: '17:00',
    recurrenceType: 'daily',
    recurrenceInterval: 1,
  });
  // Behind, so the row is actually on Today rather than paced into hiding —
  // and short of its count, which is the state this kind spends its whole day
  // in and closes out in without it counting as a miss.
  updateTask(eyes.id, { progressCount: 7 });

  // A recurring task still sitting on yesterday's date, unresolved, with a
  // deadline set — the one row that makes the morning check-in sheet
  // actually have something to show. The check-in only asks about tasks
  // with a deadline (see morningCheckIn.ts), so without one this row would
  // be invisible to it — and without this row the feature is invisible in
  // the demo altogether: nothing else seeded above is recurring, left
  // dangling on a past day, and deadlined.
  addTask({
    title: 'Floss',
    category: 'Health',
    dueDate: addDays(today, -1).toISOString(),
    deadline: addDays(today, -1).toISOString(),
    recurrenceType: 'daily',
    recurrenceInterval: 1,
  });

  // The third kind of daily target: no time-of-day expectation at all, so the
  // hide-while-on-pace behavior the other two rely on is exactly what this one
  // opts out of. Seeded on pace (unlike water/eyes) — the point being
  // demonstrated is that it stays on Today anyway.
  const stretch = addTask({
    title: 'Stretch',
    notes: 'No set time. Stays on Today all day, even when you’re on track.',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 3,
    targetUnit: 'stretches',
    quotaAlwaysVisible: true,
    recurrenceType: 'daily',
    recurrenceInterval: 1,
  });
  updateTask(stretch.id, { progressCount: 3 });

  // A target that raises itself (Task.quotaRampStep, src/utils/quotaRamp.ts):
  // adds 2 after every 3 days it is hit, up to 30. Hidden on pace like any
  // other target; the ramp shows up as the count growing when a day is closed.
  addTask({
    title: 'Push-ups',
    notes: 'Starts at 10 a day and adds 2 after every 3 days you hit it, up to 30. A missed day doesn’t reset it.',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 10,
    targetUnit: 'push-ups',
    quotaRampStep: 2,
    quotaRampEvery: 3,
    quotaRampGoal: 30,
    recurrenceType: 'daily',
    recurrenceInterval: 1,
  });

  // A daily target with a countdown for each unit (see docs/arch/timed-tasks.md):
  // `timedMinutes` is the length of one sit, and logging one restarts the clock.
  addTask({
    title: 'Meditate',
    notes: 'Three sits a day, ten minutes each. Start the timer for each one; logging a sit resets it.',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 3,
    targetUnit: 'sits',
    timedMinutes: 10,
    quotaAlwaysVisible: true,
    recurrenceType: 'daily',
    recurrenceInterval: 1,
  });

  // A weekly target — the same counting mechanism over a week instead of a day
  // (see Task.quotaPeriod), which is what "three times a week, any days" is.
  // Seeded partway through so the meter reads as a week in progress: a 0/3
  // would be indistinguishable from a daily target nobody has started today.
  const runs = addTask({
    title: 'Go for a run',
    notes: 'Three times a week, on any days. Keep logging past three and it closes with your week\'s total.',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 3,
    targetUnit: 'runs',
    quotaPeriod: 'week',
    allowOvershoot: true,
    // Weekly, to match the period — a daily repeat would spawn a fresh 0/3
    // every morning and the target could never be finished.
    recurrenceType: 'weekly',
    recurrenceInterval: 1,
    // Otherwise it would be on pace for most of the week and invisible, which
    // is the right behaviour and the wrong thing for a seed to show.
    quotaAlwaysVisible: true,
  });
  // Totals every run logged, so the chip reads as times done rather than weeks in a row.
  updateTask(runs.id, { progressCount: 1, showStreak: true, streakCountsUnits: true, streakCount: 14, streakDate: today.toISOString() });

  // A weekly target set up partway through its first week, scaled down to
  // the days that were left (see proratedWeeklyTarget). Through the same patch
  // the editor writes, so the seeded row is exactly what the toggle makes:
  // 2 this week, the full 4 again from next week.
  const strength = addTask({
    title: 'Strength workout',
    notes: 'Four times a week. Started midweek, so this first week only asks for two.',
    category: 'Health',
    dueDate: today.toISOString(),
    targetCount: 4,
    targetUnit: 'workouts',
    quotaPeriod: 'week',
    recurrenceType: 'weekly',
    recurrenceInterval: 1,
    // Steps aside for the rest of the day once a workout puts it on pace, and
    // is back tomorrow (Task.quotaRestAfterLog).
    quotaRestAfterLog: true,
  });
  const strengthScaled = quotaProrationPatch(strength, 4, 2, today);
  if (strengthScaled) updateTask(strength.id, strengthScaled);

  // A rotation: the same weekly counting, but the units have names (see
  // utils/rotation.ts). This is the one shape a plain weekly target cannot
  // express — "three times a week" cannot tell you *which* three are left —
  // and the whole feature is invisible until something has been logged
  // against it, so the seed logs two of the five and leaves three standing.
  const languages = [
    { id: generateId(), title: 'Spanish', linkUrl: null },
    { id: generateId(), title: 'French', linkUrl: null },
    { id: generateId(), title: 'German', linkUrl: null },
    { id: generateId(), title: 'Japanese', linkUrl: null },
    { id: generateId(), title: 'Portuguese', linkUrl: null },
  ];
  const podcasts = addTask({
    title: 'Language podcast',
    notes: 'One podcast a day, a different language each time. Checking it off asks which one you listened to.',
    category: 'Personal',
    dueDate: today.toISOString(),
    rotationEnabled: true,
    rotationItems: languages,
    targetCount: languages.length,
    quotaPeriod: 'week',
    recurrenceType: 'weekly',
    recurrenceInterval: 1,
    quotaAlwaysVisible: true,
  });
  // Through the store action rather than a hand-written ledger, so the seed
  // cannot drift from what a real pick writes — the rule the whole seed is
  // built on. Two picks, which leaves the row reading "3 left".
  logRotationUnit(podcasts.id, languages[0].id);
  logRotationUnit(podcasts.id, languages[3].id);

  // A rotation whose members are not all once a week: three runs and one bike
  // ride, in any order. The first run is logged and the ride is planned for
  // today, so the row shows the counted progress and the plan chip.
  const run = { id: generateId(), title: 'Run', linkUrl: null, perWeek: 3 };
  const ride = { id: generateId(), title: 'Peloton ride', linkUrl: null };
  const workouts = addTask({
    title: 'Workouts',
    notes: 'Three runs and one ride a week, in any order.',
    category: 'Health',
    dueDate: today.toISOString(),
    rotationEnabled: true,
    rotationItems: [run, ride],
    targetCount: 4,
    quotaPeriod: 'week',
    recurrenceType: 'weekly',
    recurrenceInterval: 1,
    quotaAlwaysVisible: true,
  });
  logRotationUnit(workouts.id, run.id);
  planRotationItem(workouts.id, ride.id);

  // A follow-up task rule. Invisible until it fires, so the seed carries a tally
  // partway through the cycle: the editor's caption then reads as a rule in
  // progress rather than one nobody has started.
  const violin = addTask({
    title: 'Practice the violin',
    notes: 'Every fourth session adds a one-off task to rosin the bow.',
    category: 'Health',
    dueDate: today.toISOString(),
    recurrenceType: 'daily',
    recurrenceInterval: 1,
    followUpTaskEveryN: 4,
    followUpTaskTitle: 'Rosin the bow',
    // The rule says more than the name — the added task is filed, ranked,
    // sized and given its own checklist. Invisible until it fires like the
    // rest of the rule, so the seed's job is the editor's Details row: with
    // no draft it reads "just the title", which is a capability nobody would
    // know to look for.
    followUpTaskDraft: {
      notes: 'The can lives in the case pocket.',
      category: 'Home',
      projectId: null,
      tags: ['upkeep'],
      priority: 1,
      effort: 1,
      estimatedMinutes: 5,
      timeSegments: ['evening'],
      // Upkeep at the music stand is exactly what a week away should not be
      // adding, so this is where the flag reads as itself.
      vacationPause: true,
      subtasks: [
        { id: 'demo-rosin-1', title: 'Wipe the strings' },
        { id: 'demo-rosin-2', title: 'Loosen the bow' },
      ],
    },
    // A second unrosined bow says nothing the first didn't, which is the
    // reading this flag exists for. Seeded on because both settings are
    // invisible until the rule fires, and off is what every rule already
    // looks like.
    followUpTaskOneAtATime: true,
    effort: 2,
  });
  updateTask(violin.id, { followUpTaskTally: 2 });
  // One follow-up task already added by an earlier cycle of the rule above,
  // pointing back at the live "Practice the violin" row — what TaskEditor's
  // "Follow-up frequency" row (Task.followUpTaskSourceId) resolves against,
  // so the demo shows the rule editable from the task it added and not just
  // from the task that owns it.
  addTask({
    title: 'Rosin the bow',
    category: 'Home',
    tags: ['upkeep'],
    priority: 1,
    effort: 1,
    estimatedMinutes: 5,
    timeSegments: ['evening'],
    dueDate: today.toISOString(),
    followUpTaskSourceTitle: 'Practice the violin',
    followUpTaskSourceId: violin.id,
  });

  // The same added task on the other trigger: a counted repeat whose last
  // occurrence adds a follow-up. Invisible until the last class is done, so
  // the seed's job is the editor's "When the repeat ends" choice.
  const swimClass = addTask({
    title: 'Swim class',
    notes: 'Six weekly classes. Finishing the last one adds a task to sign up for the next session.',
    category: 'Health',
    dueDate: today.toISOString(),
    recurrenceType: 'weekly',
    recurrenceInterval: 1,
    recurrenceCount: 6,
    followUpTaskAtEnd: true,
    followUpTaskTitle: 'Sign up for the next swim session',
  });
  // Waits for the whole six-week series rather than the first class.
  addTask({
    title: 'Book the pool party',
    notes: 'Held back until the last swim class is done.',
    category: 'Health',
    effort: 1,
    blockedById: swimClass.id,
    waitForSeriesEnd: true,
  });

  // A decision task — one that completes by recording an answer rather than
  // just being ticked. Seeded live so its checkbox shows the "?" that says it
  // will ask; the answered half is in the history below, since an answer only
  // exists on a completed row.
  addTask({
    title: 'Pick a date for the trip',
    notes: 'Checking this off asks for the date and keeps it with the task.',
    category: 'Errands',
    dueDate: today.toISOString(),
    deliverableKind: 'date',
    effort: 1,
  });
  // The people kind of answer: checking it off lists the people to tick.
  addTask({
    title: "Decide who's coming",
    notes: 'Checking this off asks who, from your people list, and keeps the names with the task.',
    category: 'Errands',
    dueDate: today.toISOString(),
    deliverableKind: 'people',
    effort: 1,
  });

  // --- Waiting on / Blocks (one task held back by another) -----------------
  // Blocking is invisible until two tasks use it: the blocker's row carries a
  // "1 waiting" chip, the waiter is what the Waiting screen lists, and the
  // pair is what either editor's Waiting on / Blocks rows name.
  const cancelPlan = addTask({
    title: 'Cancel the internet plan',
    category: 'Errands',
    dueDate: today.toISOString(),
    effort: 1,
  });
  addTask({
    title: 'Return the router',
    notes: 'Held back until the plan is canceled. Set from either task.',
    category: 'Errands',
    effort: 1,
    blockedById: cancelPlan.id,
  });

  // --- Archived (a recurring task paused indefinitely) ---------------------
  // The Archived screen is empty by default on a fresh install and reads as a
  // feature that does nothing without a row in it. Recurring on purpose: the
  // row names the schedule it's paused from, which is the thing you need to
  // decide whether to bring it back.
  const swim = addTask({
    title: 'Swim before work',
    notes: 'Paused while the pool is closed for renovations.',
    category: 'Health',
    recurrenceType: 'weekly',
    recurrenceDays: [2, 4],
    timeSegments: ['morning'],
    effort: 2,
  });
  archiveTask(swim.id);
  // Backdated so the row doesn't read as having been paused this morning —
  // archiveTask stamps the moment it runs, which is the seed's own runtime.
  updateTask(swim.id, { archivedAt: subDays(today, 26).toISOString() });

  // --- A stack with several tasks on one future day ---------------------------
  // Later folds three or more of one stack's tasks on the same day into a
  // single row (see LATER_STACK_FOLD_MIN), so this is what shows it.
  const poconos = createGroup('Pack for Poconos', 'Home');
  ['Underwear x4', 'Socks x4', 'Phone charger', 'Binoculars', 'Comfortable shoes', 'Pants x1'].forEach(title => {
    const t = addNewGroupedTask(poconos.id, title);
    updateTask(t.id, { dueDate: addDays(today, 5).toISOString() });
  });

  // --- A stack (three independently-scheduled tasks under one label) --------
  const supplements = createGroup('Supplements', 'Health');
  const vitaminD = addNewGroupedTask(supplements.id, 'Vitamin D');
  const omega3 = addNewGroupedTask(supplements.id, 'Omega-3');
  const iron = addNewGroupedTask(supplements.id, 'Iron');
  // pinGroup only pins members due today (see the Pinning note in CLAUDE.md),
  // so all three need a date signal today for the pin-all demo below to
  // actually catch all three rather than leaving some unpinned. Plain
  // dueDates rather than a time segment, since an 'evening' segment would
  // make the demo's own pin-all miss Iron until that time of day arrives.
  updateTask(vitaminD.id, { dueDate: today.toISOString() });
  updateTask(omega3.id, { dueDate: today.toISOString() });
  // Iron needs food kept away for a couple of hours either side, so it's
  // also the seed's one example of a completion timer — see
  // Task.completionTimerMinutes. The note is what the reminder is *for*,
  // since a bare "It's time" would otherwise leave that unsaid — see
  // Task.completionTimerNote.
  updateTask(iron.id, {
    dueDate: today.toISOString(),
    completionTimerMinutes: 120,
    completionTimerNote: "Don’t eat for 2 hours",
    completionTimerEndNote: "You can eat now",
    // Taken together with vitamin C, so one tick records both doses (see
    // Task.medicationExtras).
    medicationName: 'Iron',
    medicationAmount: 1,
    medicationUnit: 'capsule',
    medicationExtras: [{ name: 'Vitamin C', amount: 500, unit: 'mg' }],
  });
  // Pinned as a whole via the stack editor's pin button, so the Pinned Tasks
  // block shows a copy of all three alongside the lone pinned task above.
  pinGroup(supplements.id);

  // --- Later (deferred / future-dated) -------------------------------------
  addTask({
    title: 'Renew the passport',
    notes: 'Processing takes six weeks, so start well before the trip.',
    category: 'Errands',
    priority: 4,
    effort: 3,
    dueDate: addDays(today, 9).toISOString(),
    deadline: addDays(today, 21).toISOString(),
    // An estimate as well as a deadline, which is the pair Look ahead needs
    // before it will say anything about whether the work still fits: a task
    // carrying only one of the two is deliberately never judged.
    estimatedMinutes: 90,
  });

  // Look ahead needs something on the *far* side of a fortnight to have
  // anything to say: with a return date set, this is what "due while you are
  // away" is about, and without one it is simply past the default cutoff. A
  // seed that stopped at two weeks would make the sheet look like a second
  // Later list.
  addTask({
    title: 'Pay the car insurance',
    notes: 'Renews automatically, but the card on file expired.',
    category: 'Home',
    tags: ['bills'],
    dueDate: addDays(today, 16).toISOString(),
    deadline: addDays(today, 18).toISOString(),
    estimatedMinutes: 15,
    // Reminder as a "days before due" offset (Task.reminderOffsetDays) rather
    // than a fixed instant, so it keeps meaning "a couple of days' notice"
    // however far the due date itself ends up moving.
    reminderTime: setHours(addDays(today, 14), 9).toISOString(),
    reminderOffsetDays: 2,
  });

  addTask({
    title: 'Draft the quarterly report',
    notes: 'Nothing to do until the numbers land on Thursday.',
    category: 'Work',
    deferUntil: addDays(today, 3).toISOString(),
    effort: 4,
    priority: 2,
    // Tracks the exact moment this comes off its defer (Task.
    // reminderTracksVisibility) rather than a fixed instant or an offset
    // from a due date it doesn't have — the reminder mode with nothing to
    // count from but the defer/time-segment gate itself. reminderTime is
    // seeded to match today; reanchorWallClockReminders corrects it for
    // real on the next launch/foreground, same as it does for wall-clock
    // drift.
    reminderTime: addDays(today, 3).toISOString(),
    reminderTracksVisibility: true,
  });

  addTask({
    title: 'Water the plants',
    category: 'Home',
    recurrenceType: 'weekly',
    recurrenceDays: [1, 4],
    dueDate: addDays(today, 1).toISOString(),
    effort: 1,
  });

  // Two hours on a day that already holds a couple of things, which is what
  // puts the calendar's weight cue on a day *ahead* of today. Seeding only a
  // busy today would show half the feature: the cue is for the day you're
  // about to schedule onto, not the one you're standing in.
  addTask({
    title: 'Prep the offsite deck',
    notes: 'Needs a couple of clear hours.',
    category: 'Work',
    priority: 3,
    dueDate: addDays(today, 2).toISOString(),
    estimatedMinutes: 120,
  });

  addTask({
    title: 'Dentist at 2:40 PM',
    category: 'Health',
    dueDate: addDays(today, 5).toISOString(),
    reminderTime: setHours(addDays(today, 5), 13).toISOString(),
    effort: 1,
  });

  // The reminder kind that keeps ringing until the task is ticked off. Seeded
  // because a reminder kind is invisible until something uses it — the editor
  // shows 'Until done' as one pill of three, and nothing else says the app can
  // do this. It rings as a real alarm only on iOS 26+; elsewhere the row still
  // reads correctly, it just falls back to one notification.
  addTask({
    title: 'Take antibiotics',
    notes: 'Keeps ringing until it’s checked off.',
    category: 'Health',
    dueDate: addDays(today, 1).toISOString(),
    reminderTime: setHours(addDays(today, 1), 8).toISOString(),
    reminderKind: 'persistent',
    effort: 1,
  });

  // The same alarm with pushups to do before it can be checked off
  // (Task.mission). Seeded for the same reason: nothing on the row
  // says a task can ask for pushups until one does.
  addTask({
    title: 'Get up',
    notes: 'Rings until 20 pushups are counted.',
    category: 'Health',
    dueDate: addDays(today, 1).toISOString(),
    reminderTime: setHours(addDays(today, 1), 7).toISOString(),
    reminderKind: 'persistent',
    mission: { kind: 'pushups', count: 20 },
    // A built-in tone, so the editor's Ringtone row under Remind me shows one.
    alarmSound: 'rise',
    effort: 1,
  });

  // A task pointing at tomorrow's alarm (Task.alarmLink), so its row shows
  // the Wake up alarm below and opens the card to keep or change it.
  addTask({
    title: 'Set alarm for morning',
    category: 'Health',
    dueDate: today.toISOString(),
    alarmLink: 'next',
    effort: 1,
  });

  // An alarm of its own (not a task) with a mission, so the Alarms &
  // Reminders screen shows what one looks like. Through the store, which puts
  // nothing on the device in demo mode (syncAlarmToDevice).
  useAlarmStore.getState().saveAlarm({
    // Written in the sky while the pushups are counted, and on the alarm.
    message: { text: 'Bring the passport', detail: null, once: true },
    label: 'Wake up',
    hour: 7,
    minute: 0,
    repeatDays: [1, 2, 3, 4, 5],
    mission: { kind: 'pushups', count: 20 },
    // Two built-in tones, so the editor's Ringtone row shows an alarm that
    // picks between sounds.
    sound: 'chime',
    soundPool: ['chime', 'rise'],
  });

  // A daily evening alarm with no mission, so its row offers "Skip today"
  // until it rings, and "Skip tomorrow" after (utils/alarms.ts `skippableRing`).
  useAlarmStore.getState().saveAlarm({
    label: 'Wind down',
    hour: 21,
    minute: 30,
    repeatDays: [0, 1, 2, 3, 4, 5, 6],
    mission: null,
  });

  // A saved focus session, offered by a weekday alarm once it is turned off
  // (utils/savedFocus.ts), so the alarm editor's "When it stops" row has one.
  const deepWork = useSavedFocusStore.getState().save({
    name: 'Deep work', filter: { kind: 'all' }, windowMinutes: 90,
  });
  if (deepWork) {
    useAlarmStore.getState().saveAlarm({
      label: 'Start work', hour: 9, minute: 0, repeatDays: [1, 2, 3, 4, 5], mission: null, savedFocusId: deepWork.id,
    });
  }

  // --- A task given several dates (a series) -------------------------------
  // Three rows sharing one seriesId, each an ordinary one-off on its own day
  // (see the Series note in CLAUDE.md). Through addTaskSeries, the same entry
  // point the editor's date picker uses, so the set carries no recurrence rule
  // and a stack roster reads it back as one task. Future-dated, so the set is
  // on Later: a date that already happened is history, not schedule.
  addTaskSeries(
    {
      title: "Feed the neighbors’ cat",
      notes: 'Key is under the blue pot. Half a can, and refill the water bowl.',
      category: 'Home',
      effort: 1,
    },
    [addDays(today, 3), addDays(today, 4), addDays(today, 5)],
  );

  // --- A missed occurrence --------------------------------------------------
  // Marked missed through markMissed rather than left overdue: a miss is a
  // completed row with missedAt set (see src/utils/missed.ts), which is what
  // the Logbook's Missed label and the Stats "most missed" card read, and
  // nothing else in the seed produces one. The occurrence sat two days back,
  // since markMissed refuses an occurrence whose day hasn't come, and the
  // successor it spawns lands on the next pickup day, on Later. Before the
  // coins are switched on (seedRewards), so the miss charges nothing: the
  // seeded coin ledger carries its own.
  const recycling = addTask({
    title: 'Put the recycling out',
    notes: 'Pickup is early, so it has to go out the night before.',
    category: 'Home',
    recurrenceType: 'weekly',
    recurrenceDays: [subDays(today, 2).getDay()],
    dueDate: subDays(today, 2).toISOString(),
    effort: 1,
  });
  markMissed(recycling.id);

  // --- An occurrence somebody else did ---------------------------------------
  // The long-press menu's "Someone else did it": a completed row carrying
  // doneByOtherAt, which the Logbook tags and Stats leaves out. Before the
  // coins are switched on, like the miss above, though it pays nothing either way.
  const trash = addTask({
    title: 'Take out the trash',
    notes: 'Trash cans go to the curb the night before pickup.',
    category: 'Home',
    recurrenceType: 'weekly',
    recurrenceDays: [subDays(today, 1).getDay()],
    dueDate: subDays(today, 1).toISOString(),
    effort: 1,
    // Pickup slides a day after a holiday, which is what this rule is for
    // (Task.recurrenceHolidays). Its row caption says so.
    recurrenceHolidays: 'move',
  });
  completeTask(trash.id, { byOther: true });

  // --- A monthly repeat on the Nth weekday ----------------------------------
  // recurrenceWeekOrdinal, otherwise invisible until a task uses it: "the
  // second Tuesday" rather than a day of the month. Dated onto the grid's own
  // next cell through nthWeekdayOfMonth, so the row sits where the engine
  // would put it.
  const thisMonthsMeeting = nthWeekdayOfMonth(today, 2, 2);
  const hoaMeeting = dayKeyOf(thisMonthsMeeting) >= dayKeyOf(today)
    ? thisMonthsMeeting
    : nthWeekdayOfMonth(addMonths(today, 1), 2, 2);
  addTask({
    title: 'HOA meeting',
    notes: 'Second Tuesday of the month, 7 PM in the clubhouse.',
    category: 'Home',
    dueDate: hoaMeeting.toISOString(),
    recurrenceType: 'monthly',
    recurrenceInterval: 1,
    recurrenceDays: [2],
    recurrenceWeekOrdinal: 2,
    reminderTime: setHours(hoaMeeting, 18).toISOString(),
    effort: 1,
  });

  // --- A deadline measured from the due date --------------------------------
  // deadlineOffsetDays: the deadline is "five days after the 1st" rather than
  // a fixed date, so each occurrence completeTask spawns gets its own (see
  // Task.deadlineOffsetDays). Negative counts forward from the due date, and
  // the row's deadline is written beside it the way the editor writes the
  // pair, since nothing derives one from the other at creation.
  const rentDue = new Date(today);
  if (rentDue.getDate() !== 1) rentDue.setMonth(rentDue.getMonth() + 1, 1);
  addTask({
    title: 'Pay the rent',
    notes: 'Due on the 1st. The late fee starts after the 5th.',
    category: 'Home',
    tags: ['bills'],
    dueDate: rentDue.toISOString(),
    recurrenceType: 'monthly',
    recurrenceInterval: 1,
    recurrenceMonthDay: 1,
    deadlineOffsetDays: -5,
    deadline: getDeadlineFromOffset(rentDue, -5).toISOString(),
    priority: 3,
    effort: 1,
  });

  // --- A category with hours of its own -------------------------------------
  // The three category fields nothing shows until something uses them: a
  // schedule (Category.scheduleDays/Start/End, which hides the category's
  // tasks outside those hours and sends them to Later with the next window as
  // their time), hide-on-vacation, and a default time of day for new tasks.
  // The shift below names no timeSegments of its own, so what puts it in the
  // morning is the category default, the way it would be for a task typed
  // into quick add. Its own category rather than Work, whose tasks the rest
  // of the seed needs on Today at every hour.
  addCategory('Volunteering');
  setCategoryEmoji('Volunteering', '🐾');
  setCategorySchedule('Volunteering', [6], '09:00', '12:00');
  setCategoryHideOnVacation('Volunteering', true);
  setCategoryDefaultTimeSegments('Volunteering', ['morning']);
  addTask({
    title: 'Shelter shift',
    notes: 'Saturday mornings at the animal shelter. Dog walking first, then the kennels.',
    category: 'Volunteering',
    recurrenceType: 'weekly',
    recurrenceDays: [6],
    dueDate: addDays(today, (6 - today.getDay() + 7) % 7).toISOString(),
    effort: 3,
  });

  // --- Unscheduled (organized, but no date) --------------------------------
  addTask({
    title: 'Deep clean the garage',
    notes: 'Effort is a size. This one is an XL.',
    category: 'Home',
    effort: 6,
    priority: 1,
  });

  addTask({
    title: 'Find a decent standing desk',
    category: 'Work',
    tags: ['admin'],
    effort: 3,
  });

  addTask({
    title: 'Reread the Vonnegut essays',
    category: 'Health',
    tags: ['reading'],
    effort: 2,
  });

  // --- Inbox (captured, not yet filed — no metadata at all) ----------------
  addTask({ title: 'Look into the bike repair place on 4th' });
  addTask({ title: 'Ask Sam about the cabin in October' });
  // Two rows sharing a marker word no seeded rule claims. A title rule's
  // catch-up offer (see titleRuleBacklog) only appears for a rule someone
  // writes, so the seed can't hold one — what it can hold is a backlog for
  // that rule to find, which is the half of the feature a screenshot shows.
  addTask({ title: 'Invoice the workshop day' });
  addTask({ title: 'Invoice the Ferndale rebrand' });

  // --- Projects ------------------------------------------------------------
  // Two named sections and a couple of projects left in neither, so the list
  // shows both halves of groupProjectsByCategory: the uncategorized run that
  // renders first with no header, and the named sections under theirs.
  addProjectCategory('Around the house');
  addProjectCategory('Ideas');

  const kitchen = createProject('Kitchen refresh', { deadline: addDays(today, 45).toISOString() });
  // Notes are collapsed to one line at the top of the project screen and
  // expand on tap — with no project carrying any, that row never rendered.
  updateProject(kitchen.id, {
    category: 'Around the house',
    notes: 'Budget is for materials only. The installer quoted separately, and the counters need templating before anything is ordered.',
  });
  // Two of these are decisions — they completed by recording an answer, and
  // the project's Decisions block reads those answers back above the tasks.
  // Without a project holding one, that block never appears in demo mode and
  // the feature reads as one the app doesn't have.
  // The two live steps carry dates, and different ones: the project screen
  // shows each row's own date, and a project whose tasks were all undated
  // would render that chip nowhere.
  const projectTasks: Array<{
    title: string;
    effort: 1 | 2 | 3;
    done: boolean;
    deliverableKind?: DeliverableKind;
    answer?: string;
    dueDate?: string;
    deferUntil?: string;
    /** Answered that long ago. */
    answeredDaysAgo?: number;
  }> = [
    { title: 'Measure the counters', effort: 1, done: true },
    {
      title: 'Pick a tile', effort: 2, done: true, deliverableKind: 'text', answer: 'Matte white 4x12',
      answeredDaysAgo: 60,
    },
    { title: 'Set the budget', effort: 1, done: true, deliverableKind: 'number', answer: '6500' },
    { title: 'Get three quotes', effort: 3, done: false, dueDate: addDays(today, 2).toISOString() },
    { title: 'Book the installer', effort: 2, done: false, deferUntil: addDays(today, 9).toISOString() },
  ];
  projectTasks.forEach(({ title, effort, done, deliverableKind, answer, dueDate, deferUntil, answeredDaysAgo }) => {
    const t = addTask({
      title,
      category: 'Home',
      effort,
      deliverableKind: deliverableKind ?? null,
      dueDate: dueDate ?? null,
      deferUntil: deferUntil ?? null,
    });
    addExistingToProject(t.id, kitchen.id);
    if (done) {
      completeTask(t.id, answer !== undefined
        ? {
            deliverableValue: answer,
            ...(answeredDaysAgo ? { completedAt: subDays(today, answeredDaysAgo).toISOString() } : {}),
          }
        : undefined);
    }
  });

  // A stack built inside the project, the way the project screen's own
  // "Stack" FAB item does it — each member gets both a groupId and this
  // project's id, so it counts toward the project's own task list and stays
  // grouped everywhere else a stack renders (Today, the Stacks screen,
  // Search). Without one seeded, that combination reads as untested.
  const quotes = createGroup('Contractor quotes', 'Home');
  const abcQuote = addNewGroupedTask(quotes.id, 'Call ABC Contractors');
  const sunriseQuote = addNewGroupedTask(quotes.id, 'Call Sunrise Builders');
  // Due today, so the kitchen has something on Today for its band below.
  updateTask(abcQuote.id, { dueDate: today.toISOString() });
  updateTask(sunriseQuote.id, { dueDate: today.toISOString() });
  addExistingToProject(abcQuote.id, kitchen.id);
  addExistingToProject(sunriseQuote.id, kitchen.id);
  // Gathered on Today under the project's name (Project.groupOnToday), with
  // the quotes stack inside it. An opt-in that starts off, so with no project
  // seeded with it on, Today in demo mode never shows a project band.
  updateProject(kitchen.id, { groupOnToday: true });

  // A stack with nothing in it yet, homed on the project rather than scoped by
  // members it hasn't got (see TaskGroup.projectId) — an outline of the part of
  // the job that hasn't been broken down. It renders only on the kitchen's own
  // page, since every other screen still finds a stack through its children,
  // and with none seeded the empty state reads as one the app can't hold.
  const appliances = createGroup('Appliance decisions', 'Home', kitchen.id);
  // Anchored past the project's own rows, exactly as the project screen's
  // Stack button anchors one: createGroup ranks a new stack against the other
  // stacks, which says nothing about where it falls among these tasks, and the
  // two share a number space (TaskGroup.sortOrder). Unanchored it would open
  // the project sitting above "Get three quotes".
  const lastKitchenSlot = useTaskStore.getState().tasks
    .filter(t => t.projectId === kitchen.id)
    .reduce((max, t) => Math.max(max, t.sortOrder), 0);
  useTaskGroupStore.getState().updateGroup(appliances.id, { sortOrder: lastKitchenSlot + 1 });

  // A running collection rather than work with an end: nothing here ever gets a
  // date. Ongoing, so it never offers to mark itself complete, and never
  // nudged, so it doesn't show up in "Pull from projects".
  const giftIdeas = createProject('Gift ideas', { ongoing: true });
  updateProject(giftIdeas.id, { category: 'Ideas' });
  ['Something for Mom’s birthday', 'Housewarming idea for the Chens', 'Stocking stuffers'].forEach(title => {
    const t = addTask({ title });
    addExistingToProject(t.id, giftIdeas.id);
  });
  // Project.taskDefaults, invisible until a task is added to the project: ideas
  // aren't ranked and are small, and shouldn't turn up as a suggested pin, so
  // nothing added here reaches Backfill. Set after the three above so they stay
  // the "still to fill in" example.
  updateProject(giftIdeas.id, { taskDefaults: { priority: 0, difficulty: 'easy', effort: 2, showStreak: null, vacationPause: null, excludeFromSuggestions: true } });
  addTask({ title: 'Something for Dad’s birthday', projectId: giftIdeas.id });
  // The same idea for a kind of task the app writes itself.
  useSettingsStore.getState().setGeneratedTaskDefaults('birthdayGift', { priority: 2, difficulty: null, effort: 3, showStreak: null, vacationPause: null, excludeFromSuggestions: null });
  // And the rest of a kind's Task settings: a birthday reminder that asks,
  // when it's done, whether you got in touch, with a push at 9 AM.
  useSettingsStore.getState().setGeneratedTaskExtras('birthday', { tags: ['people'], timeSegments: [], deliverableKind: 'yesno', deliverableOptions: [], reminderTime: '09:00' });

  // A project parked for a season (Project.pausedUntil): a weekly routine and a
  // one-off, both held off Today until the pause lifts in three weeks. Without
  // it, pausing is a feature the demo says the app doesn't have.
  const garden = createProject('Garden', { category: 'Around the house' });
  updateProject(garden.id, {
    ongoing: true,
    pausedUntil: dayKeyOf(addDays(today, 21)),
  });
  addTask({ title: 'Water the beds', projectId: garden.id, recurrenceType: 'weekly', dueDate: today.toISOString() });
  addTask({ title: 'Build a raised bed', projectId: garden.id });

  // A project still being planned (Draft, an open-ended pause): steps
  // already dated, all held off every list until it's marked ready.
  const housewarming = createProject('Housewarming party', { draft: true });
  addTask({ title: 'Send invitations', projectId: housewarming.id, dueDate: addDays(today, 3).toISOString() });
  addTask({ title: 'Order drinks', projectId: housewarming.id, dueDate: addDays(today, 10).toISOString() });
  addTask({ title: 'Make a playlist', projectId: housewarming.id });

  // The collection that shows an answer being recorded. Exactly one task
  // carries a deliverable: a project where every task demanded an answer on
  // completion would be a form, so the question is opt-in per task and the
  // demo has to show that it's the exception rather than the rule.
  const doctor = createProject('Questions for Dr. Okafor', { ongoing: true });
  updateProject(doctor.id, { category: 'Ideas' });

  // An ongoing project that's read in book order rather than worked off a
  // list. Seeded with a couple already cooked so it reads as progress through
  // a book.
  const cookbook = createProject('Six Seasons', { ongoing: true });
  updateProject(cookbook.id, { category: 'Ideas' });
  ['Grilled Asparagus with Anchovy', 'Sugar Snaps with Mint', 'Roast Chicken with Crispy Bread Salad',
    'Corn Chaat', 'Slow-Roasted Tomatoes'].forEach((title, i) => {
    const t = addTask({ title });
    addExistingToProject(t.id, cookbook.id);
    if (i < 2) completeTask(t.id);
  });

  // A packing list in sections, checked off and used again.
  const camping = createProject('Camping kit', { ongoing: true });
  // Drawn as a board (Project.boardView), a column per section, since its two
  // sections are what a board is for.
  updateProject(camping.id, { category: 'Ideas', boardView: true });
  ([['Sleeping', ['Tent', 'Sleeping bags', 'Headlamps']], ['Kitchen', ['Camp stove', 'Lighter', 'Coffee']]] as const)
    .forEach(([section, items], s) => {
      const group = createGroup(section, null, camping.id);
      useTaskGroupStore.getState().updateGroup(group.id, { sortOrder: 1000 + s });
      items.forEach((title, i) => {
        const t = addTask({ title, projectId: camping.id, groupId: group.id }, undefined, { skipTitleRules: true, skipCategoryDefault: true });
        if (i === 0) completeTask(t.id);
      });
    });
  // A section marked done (TaskGroup.done): off the board and waiting in the
  // page's footer, so "Show 1 done section" is something demo mode has.
  const cooking = createGroup('Cooking gear', null, camping.id);
  useTaskGroupStore.getState().updateGroup(cooking.id, { sortOrder: 1002, done: true });
  addTask({ title: 'Pots and pans', projectId: camping.id, groupId: cooking.id }, undefined, { skipTitleRules: true, skipCategoryDefault: true });

  // A trip, so the away span is visible as a thing the app has rather than as
  // two empty rows in the project editor (see Project.awayStart). Everything
  // it buys is invisible until a project carries dates: the card's countdown,
  // and the look-ahead sheet opening on the trip instead of asking for both
  // ends of it. Far enough out that the countdown reads as one ("Leaves in 24
  // days") rather than as the away state, which needs a trip in progress and
  // would put the demo mid-flight on every screenshot.
  const lisbon = createProject('Lisbon, with Mia', {
    category: 'Ideas',
    awayStart: awayNoonIso(addDays(today, 24)),
    awayEnd: awayNoonIso(addDays(today, 31)),
    // Somewhere to go, so the destination row is visible as a thing a trip
    // has. Nothing is looked up for it: destinationForecastEnabled is off by
    // default and geocodePlace refuses in demo mode anyway, so a demo session
    // puts no traffic on the network about an invented trip.
    destination: 'Lisbon',
  });
  // Nominated to drive vacation mode, which is invisible until something does.
  // Not a creation-time option for the reason CreateProjectOptions gives — the
  // opt-ins all start off — so the demo turns it on the way a user would.
  // Inert here anyway: the pass only arms once the departure has arrived, so a
  // trip three weeks out shows the setting without a demo session ever waking
  // up with half its tasks hidden.
  updateProject(lisbon.id, { awayPauses: true });
  // Where Lisbon is, as the trip page's lookup would have left it, so a
  // sun-timed window on those days goes by Lisbon's sunset. Written directly
  // because that lookup never runs in demo mode (see destination above).
  updateProject(lisbon.id, { destinationLatitude: 38.72, destinationLongitude: -9.14 });
  ['Renew passport', 'Book the airport parking', 'Set up data roaming'].forEach((title, i) => {
    const t = addTask({ title, dueDate: addDays(today, 10 + i * 4).toISOString() });
    addExistingToProject(t.id, lisbon.id);
  });
  // A task from the trip in Wanderment, which the row says by the link it carries.
  addTask({
    title: 'Book: Tram museum', projectId: lisbon.id, dueDate: addDays(today, 8).toISOString(),
    linkUrl: 'https://trips.example.com/#/t/demo/item/tram',
  }, undefined, { skipTitleRules: true });
  const asked = addTask({
    title: 'Is the new dose meant to make me this tired?',
    deliverableKind: 'text',
  });
  addExistingToProject(asked.id, doctor.id);
  completeTask(asked.id, {
    deliverableValue: 'Yes for the first two weeks. Call if it is still bad after that.',
  });
  ['Ask about the MRI results', 'Whether to keep taking the iron pills',
    'Get the referral letter for physical therapy'].forEach(title => {
    const t = addTask({ title });
    addExistingToProject(t.id, doctor.id);
  });

  // Lisbon's packing as a checklist section (TaskGroup.checklist): lines that
  // are checked off rather than dated, inside a project whose other tasks are
  // dated. Without it the switch reads as a feature the app doesn't have.
  const packing = createGroup('Packing', null, lisbon.id);
  useTaskGroupStore.getState().updateGroup(packing.id, { checklist: true, sortOrder: 1000 });
  ['Adapter plugs', 'Sunscreen', 'Walking shoes'].forEach(title => {
    addTask({ title, projectId: lisbon.id, groupId: packing.id }, undefined, { skipTitleRules: true });
  });
  // Where the trip's booking lives, kept on the project page (Project.links).
  updateProject(lisbon.id, {
    links: [{ id: 'demo-lisbon-flat', label: 'The apartment in Alfama', url: 'https://example.com/lisbon-flat' }],
  });

  // A party: RSVPs as one Pick-one task per guest, counted on the project page
  // ("2 Yes, 1 No, 2 waiting"), and invitations that wait on two things at
  // once (Task.blockedByIds). Seeded through the same store calls the
  // "Track replies" sheet and the editor make.
  const party = createProject("Maya's birthday party", {
    category: 'Ideas',
    deadline: addDays(today, 38).toISOString(),
    // The party itself, the date its card counts down to (Project.eventDate).
    // A week before the deadline, which is for the thank-you notes after it.
    eventDate: awayNoonIso(addDays(today, 31)),
  });
  const venue = addTask({ title: 'Book the venue', projectId: party.id }, undefined, { skipTitleRules: true });
  const guestList = addTask({ title: 'Settle the guest list', projectId: party.id }, undefined, { skipTitleRules: true });
  addTask({
    title: 'Send the invitations',
    projectId: party.id,
    blockedById: venue.id,
    blockedByIds: [guestList.id],
  }, undefined, { skipTitleRules: true });
  // A decision with a branch on each side (Task.answerGate). It's answered,
  // so the tent is on the list and the hall reads "Not needed" on the page.
  const setting = addTask({
    title: 'Indoors or outdoors?',
    projectId: party.id,
    deliverableKind: 'choice',
    deliverableOptions: ['Indoors', 'Outdoors'],
  }, undefined, { skipTitleRules: true });
  addTask({ title: 'Rent a tent', projectId: party.id, answerGate: { taskId: setting.id, answers: ['Outdoors'] } }, undefined, { skipTitleRules: true });
  addTask({ title: 'Book the community hall', projectId: party.id, answerGate: { taskId: setting.id, answers: ['Indoors'] } }, undefined, { skipTitleRules: true });
  completeTask(setting.id, {
    deliverableValue: 'Outdoors',
    // Recorded with the answer, and shown under it in Decisions.
    deliverableReasoning: { why: 'Maya wants the garden, and it seats everyone', revisitIf: 'The forecast says rain' },
  });
  const guests = createGroup('Guests', null, party.id);
  // A checklist, as the page's own Add guests makes one: a guest is ticked
  // off with a reply, never dated. Lee said Maybe, which is recorded and
  // leaves the row open to be asked again.
  useTaskGroupStore.getState().updateGroup(guests.id, { sortOrder: 1000, checklist: true });
  [
    ['Priya', 'Yes'], ['Sam', 'Yes'], ['Jordan', 'No'], ['Lee', 'Maybe'], ['Alex', null],
  ].forEach(([name, answer]) => {
    const guest = addTask({
      title: name!,
      projectId: party.id,
      groupId: guests.id,
      deliverableKind: 'choice',
      deliverableOptions: ['Yes', 'No', 'Maybe'],
    }, undefined, { skipTitleRules: true });
    if (answer) completeTask(guest.id, { deliverableValue: answer });
  });

  // A project that has gone quiet, and the task the app writes about it.
  //
  // Opted in and past its cadence with nothing scheduled, which is the exact
  // state utils/projectReviewTasks.ts exists for — and the state that used to
  // be invisible everywhere, since an undated project task appears in no list
  // at all. Seeded rather than left to `checkProjectReviewTasks`: that reads
  // the *real* install's settings, and demo mode swaps the database rather
  // than the preferences (same reasoning as the kitchen categories below).
  //
  // Its one completed member is back-dated three weeks, which is what makes
  // the project read as quiet — quiet is measured from the last completion, so
  // a project created seconds ago with no history would render "Quiet 0 days"
  // and demonstrate nothing.
  //
  // `autoSchedule` is the one Project field deliberately left unseeded. A
  // project on the drip has its next task dated by the first foreground after
  // the seed runs, so the row a screenshot shows wouldn't be the row this file
  // wrote — and the same foreground would delete the review task below, since
  // the two layers coordinate by excluding each other (see wantedProjectReviews).
  const garage = createProject('Garage shelving');
  updateProject(garage.id, { nudgeOptIn: true, nudgeCadenceDays: 14, category: 'Around the house' });
  // Quiet is measured from the project's own creation until something in it
  // is completed, so a project minted seconds ago is never quiet however long
  // its members have sat there — the seeded task would be swept away by the
  // first foreground as describing a project that isn't stalled at all.
  // createdAt has no setter of its own (and shouldn't: it's a fact about when
  // the row was made), so the back-date goes through the delete/undo pair,
  // which is a real store action writing a real Project.
  removeProjectRow(garage.id);
  // The fields set by the updateProject above are restated here, not just
  // spread: `garage` is the row createProject returned, so it predates that
  // patch and spreading it alone would put the project back at its defaults.
  restoreProject({
    ...garage,
    nudgeOptIn: true,
    nudgeCadenceDays: 14,
    category: 'Around the house',
    createdAt: subDays(today, 28).toISOString(),
  });
  const measured = addTask({ title: 'Measure the wall', category: 'Home' });
  addExistingToProject(measured.id, garage.id);
  completeTask(measured.id);
  updateTask(measured.id, { completedAt: setHours(subDays(today, 21), 11).toISOString() });
  // Undated on purpose — one dated member and the project isn't quiet.
  ['Price out brackets', 'Cut the shelves to length'].forEach(title => {
    const t = addTask({ title, category: 'Home' });
    addExistingToProject(t.id, garage.id);
  });
  addCategory('Projects');
  setCategoryEmoji('Projects', '📁');
  useSettingsStore.getState().setProjectReviewTaskCategory('Projects');
  addTask({
    title: projectReviewTitle({ title: 'Garage shelving' }),
    dueDate: today.toISOString(),
    linkUrl: projectReviewLinkUrl(garage.id),
    category: 'Projects',
    ...generatedBy('projectReview', garage.id),
  });

  // The daily "review tomorrow's calendar" task — off by default, same
  // reasoning as the pantry check above, so it's seeded directly rather than
  // left to checkCalendarReviewTasks: that pass reads the real device
  // calendar, which the demo must never touch (see isDemoModeActive in
  // checkCalendarReviewTasks), and the real install's own settings, neither of
  // which this fictional day should depend on.
  //
  // Filed under calendarEventCategory itself rather than a category of its
  // own — this generator has none (see GeneratedKindSpec.categorized) — named
  // here for the same reason projectReviewTaskCategory is above: the demo
  // swaps the database, not the preferences.
  addCategory('Calendar Events');
  setCategoryEmoji('Calendar Events', '📅');
  useSettingsStore.getState().setCalendarEventCategory('Calendar Events');
  addTask({
    title: CALENDAR_REVIEW_TITLE,
    dueDate: today.toISOString(),
    category: 'Calendar Events',
    ...generatedBy('calendarReview', dayKeyOf(addDays(today, 1))),
  });

  // The bare-weekend nudge — off by default, and seeded directly for the
  // reason the calendar review above is: checkWeekendNudgeTasks weighs the real
  // device calendar and refuses to run in demo mode at all (see
  // isDemoModeActive there), and it only fires on a Thursday or Friday, which
  // this fictional day is not guaranteed to be.
  //
  // Both halves of the feature are shown, since either alone reads as a
  // different feature: a project nominated as somewhere to look
  // (Project.weekendSource, invisible until something quotes it — exactly the
  // kind of capability the demo has to make visible), and the row quoting it.
  const dayTrips = createProject('Day trips');
  updateProject(dayTrips.id, { category: 'Ideas', ongoing: true, weekendSource: true });
  // Project.defaultTaskCategory, invisible the same way weekendSource is
  // until something reads it — here, the next task added straight to the
  // project below.
  const kitchenRemodel = createProject('Kitchen remodel');
  // Worked in order (Project.inOrder): Pull only ever offers the first open
  // task, so the cabinets can't come up before the quotes.
  updateProject(kitchenRemodel.id, { defaultTaskCategory: 'Home', inOrder: true });
  addTask({ title: 'Get quotes from contractors', projectId: kitchenRemodel.id });
  addTask({ title: 'Pick the cabinets', projectId: kitchenRemodel.id });
  ['Drive out to the coast', 'Walk the ridge trail', 'That bakery two towns over'].forEach(title => {
    const t = addTask({ title });
    addExistingToProject(t.id, dayTrips.id);
  });
  addCategory('Personal');
  setCategoryEmoji('Personal', '🌤️');
  useSettingsStore.getState().setWeekendNudgeTaskCategory('Personal');
  const weekend = upcomingWeekend(today);
  addTask({
    title: WEEKEND_NUDGE_TITLE,
    notes: weekendNudgeNotes([], {
      projectId: dayTrips.id,
      projectTitle: 'Day trips',
      candidateTitle: 'Drive out to the coast',
    }),
    dueDate: today.toISOString(),
    linkUrl: weekendNudgeLinkUrl(dayTrips.id),
    category: 'Personal',
    ...generatedBy('weekendNudge', weekend.saturdayKey),
  });

  // A weather task — off by default, same reasoning as the two generators
  // above: seeded directly rather than left to checkWeatherTasks, which reads
  // the real device location and network, neither of which this fictional
  // day should touch (see isDemoModeActive in checkWeatherTasks). The rule
  // itself is still written to settings, alongside the two it ships with but
  // doesn't fire today, so the sheet that lists them isn't empty either.
  addCategory('Weather');
  setCategoryEmoji('Weather', '☀️');
  useSettingsStore.getState().setWeatherTaskCategory('Weather');
  const [sunscreenRule, rainRule, ...otherWeatherRules] = defaultWeatherRules();
  const tomorrowKey = dayKeyOf(addDays(today, 1));
  useSettingsStore.getState().setWeatherRules([sunscreenRule, rainRule, ...otherWeatherRules]);
  dbSpendRuleMark('weather', sunscreenRule.id, 'fired', dayKeyOf(today));
  dbSpendRuleMark('weather', rainRule.id, 'ahead', tomorrowKey);
  addTask({
    // Composed through the same helpers the generator uses, rather than
    // spelled out: the window is the whole reason the row reads as more than
    // a bare instruction, and a hand-written copy of the format would be free
    // to drift from it.
    title: weatherTaskTitle(
      sunscreenRule.title,
      describeWeatherWindow(sunscreenRule.condition, { startHour: 11, endHour: 17 }),
    ),
    dueDate: today.toISOString(),
    category: 'Weather',
    linkUrl: WEATHER_LINK_URL,
    ...generatedBy('weather', weatherSourceId(dayKeyOf(today), sunscreenRule.id)),
  });
  // And the day-ahead half of the same feature, which is invisible until
  // something uses it: a rule that matched *tomorrow*, written this evening
  // and dated tomorrow, so the row says "tomorrow" and sits in Later.
  addTask({
    title: weatherTaskTitle(
      rainRule.title,
      describeWeatherWindow(rainRule.condition, { startHour: 8, endHour: 12 }, true),
    ),
    dueDate: addDays(today, 1).toISOString(),
    category: 'Weather',
    linkUrl: WEATHER_LINK_URL,
    ...generatedBy('weather', weatherSourceId(tomorrowKey, rainRule.id)),
  });

  // A screen-time task, seeded directly for the reason the weather one above
  // is and one more: this generator's source isn't merely a real device
  // reading, it's a queue drained destructively from the OS, so demo mode is
  // refused at two gates (screenTimeBridge, and checkScreenTimeTasks itself)
  // and could never produce this row on its own. Its rules are written to
  // settings the same way, so the sheet listing them isn't empty either.
  addCategory('Screen Time');
  setCategoryEmoji('Screen Time', '📱');
  useSettingsStore.getState().setScreenTimeTaskCategory('Screen Time');
  const [walkRule, ...otherScreenTimeRules] = defaultScreenTimeRules();
  useSettingsStore.getState().setScreenTimeRules([walkRule, ...otherScreenTimeRules]);
  dbSpendRuleMark('screenTime', walkRule.id, 'fired', dayKeyOf(today));
  addTask({
    title: walkRule.title,
    dueDate: today.toISOString(),
    category: 'Screen Time',
    ...generatedBy('screenTime', screenTimeSourceId(dayKeyOf(today), walkRule.id)),
  });

  // A speed bump rule, so the sheet has one to show. It is only a rule: the
  // block itself is raised by the monitor extension, which demo mode never
  // reaches (screenTimeBridge refuses), so there is no running block to seed.
  // Two rules for the same apps on different days: a weekend gets a looser limit.
  useSettingsStore.getState().setSpeedBumpRules([
    {
      ...newSpeedBumpRule('Wind down after Social'),
      thresholdMinutes: 45,
      repeatEveryMinutes: 30,
      maxTimes: 3,
      blockMinutes: 15,
      days: [1, 2, 3, 4, 5],
    },
    {
      ...newSpeedBumpRule('Weekend wind down'),
      thresholdMinutes: 90,
      blockMinutes: 15,
      days: [0, 6],
    },
    // A break reminder: the 20-20-20 rule, which notifies and blocks nothing.
    {
      ...newSpeedBumpRule('Eye rest'),
      thresholdMinutes: 20,
      repeatEveryMinutes: 20,
      maxTimes: 6,
      remindOnly: true,
    },
  ]);
  useSettingsStore.getState().setSpeedBumpWarnMinutes(5);
  useSettingsStore.getState().setSpeedBumpResetHours(6);

  // A block offer, seeded directly for screenTime's reason: accepting one
  // starts a real block, which demo mode refuses, so checkBlockOfferTasks
  // could never write it. It sits unaccepted, which is what a person who has
  // just turned the feature on sees.
  const gamesOffer = newBlockOfferRule(blockOfferTitle('Default', 60));
  useSettingsStore.getState().setBlockOfferTaskCategory('Screen Time');
  useSettingsStore.getState().setBlockOfferRules([gamesOffer]);
  dbSpendRuleMark('blockOffer', gamesOffer.id, 'fired', dayKeyOf(today));
  addTask({
    title: `${gamesOffer.title} (${describeOfferCoins(gamesOffer.coins)})`,
    notes: blockOfferOpenNotes(gamesOffer.coins),
    dueDate: today.toISOString(),
    category: 'Screen Time',
    ...generatedBy('blockOffer', blockOfferSourceId(dayKeyOf(today), gamesOffer.id)),
  });

  // An event task, seeded directly for the same reason the three above are:
  // checkEventTasks refuses in demo mode, and it would have nothing to read
  // anyway — the demo database's calendar is never read, so there is no event
  // for a rule to match. What can honestly be shown is the shape: a task
  // somebody's own rule wrote about something on their calendar, landing
  // ahead of it rather than on the day.
  //
  // The occurrence key is invented rather than taken from a real event, which
  // is the point: nothing here touches EventKit. It still goes through
  // `eventTaskSourceId` so the seeded row can't drift from the shape
  // `eventTaskRuleIdOf` reads back.
  addCategory('Calendar');
  setCategoryEmoji('Calendar', '📅');
  useSettingsStore.getState().setEventTaskCategory('Calendar');
  // A third rule beside the two defaults, so the rules sheet shows one that
  // fires after its event rather than ahead of it. It has no seeded task: its
  // task only exists once an event has ended, and the demo reads no calendar.
  const eventRules = [
    ...defaultEventRules(),
    {
      id: generateId(),
      matches: ['Checkup'],
      title: 'Schedule next appointment',
      leadDays: 0,
      afterEvent: true,
      skipIfUpcoming: true,
      enabled: true,
    },
    {
      id: generateId(),
      matches: ['Dentist'],
      title: 'Bring insurance card',
      leadDays: 0,
      beforeLeaving: true,
      enabled: true,
    },
  ];
  useSettingsStore.getState().setEventRules(eventRules);
  const [packRule] = eventRules;
  const demoFlight = {
    id: 'demo-flight',
    start: addDays(today, packRule.leadDays).toISOString(),
  };
  addTask({
    title: packRule.title,
    dueDate: today.toISOString(),
    category: 'Calendar',
    ...generatedBy(
      'eventTask',
      eventTaskSourceId(eventOccurrenceKey(demoFlight), packRule.id),
    ),
  });

  // A leave-by task, seeded directly for the event task's reason just above:
  // checkTravelTasks refuses in demo mode, and the demo never reads a calendar
  // or the MTA feed. What it shows is the shape: an appointment with an
  // address becoming "Leave for…" with its reminder at the time to go, and a
  // note in brackets when planned work is on a line the user rides.
  //
  // The occurrence key is invented, as the flight's is, and goes through
  // `travelSourceId` so the row can't drift from what the sweep reads back.
  // Nothing is marked handled, for the same reason eventTaskHandled isn't.
  addCategory('Leave By');
  setCategoryEmoji('Leave By', '🚶');
  useSettingsStore.getState().setTravelTaskCategory('Leave By');
  useSettingsStore.getState().setWakeUpTaskCategory('Leave By');
  useSettingsStore.getState().setTransitAlerts(true);
  useSettingsStore.getState().setTransitLines(['L']);
  // On, so the evening heads-up's rows read as set up. Nothing is scheduled in
  // demo mode (`scheduleTransitHeadsUp` returns first), which is the point.
  useSettingsStore.getState().setTransitHeadsUp(true);
  // Planned work on the L across the day, held as the snapshot the row reads its
  // note from. `useDemoStore` clears the store on entering and leaving demo mode.
  const demoDayStart = new Date(today);
  demoDayStart.setHours(0, 0, 0, 0);
  const demoAlertHeadline = 'Some Manhattan-bound L trains are running local.';
  useTransitStore.setState({
    snapshot: {
      fetchedAt: new Date().toISOString(),
      alerts: [{
        id: 'demo-l-local',
        routeIds: ['L'],
        effect: 'local',
        planned: true,
        periods: [{ start: demoDayStart.getTime(), end: demoDayStart.getTime() + 24 * 60 * 60 * 1000 }],
        headline: demoAlertHeadline,
      }],
    },
  });
  const demoDentistStart = new Date(today);
  demoDentistStart.setHours(15, 0, 0, 0);
  const demoDentist = { id: 'demo-dentist', start: demoDentistStart.toISOString() };
  const demoLeaveAt = new Date(demoDentistStart.getTime() - TRAVEL_LEAD_MINUTES_DEFAULT * 60 * 1000);
  addTask({
    title: travelTaskTitle('Dentist'),
    notes: `Still open: Bring insurance card\n${demoAlertHeadline}`,
    dueDate: today.toISOString(),
    reminderTime: demoLeaveAt.toISOString(),
    windowEnd: dateToHHMM(demoDentistStart),
    location: '123 Court St, Brooklyn',
    category: 'Leave By',
    ...generatedBy('travel', travelSourceId(demoDentist)),
  });
  // The prep task tied to that Leave row (the last rule above): the same
  // occurrence key, so the row lists it while it is open. Its notes carry the
  // line the sweep would write, since the sweep refuses in demo mode.
  const demoPrepRule = eventRules[eventRules.length - 1];
  addTask({
    title: demoPrepRule.title,
    dueDate: today.toISOString(),
    category: 'Calendar',
    ...generatedBy('eventTask', eventTaskSourceId(eventOccurrenceKey(demoDentist), demoPrepRule.id)),
  });

  // A wake-up task for an early event tomorrow, seeded directly like the
  // travel row above (the sweep refuses in demo mode), pointing at the demo's
  // alarms so its row shows what rings.
  const demoEarlyStart = new Date(today);
  demoEarlyStart.setDate(demoEarlyStart.getDate() + 1);
  demoEarlyStart.setHours(7, 30, 0, 0);
  const demoEarly = { id: 'demo-early-meeting', start: demoEarlyStart.toISOString() };
  const demoWakeAt = new Date(demoEarlyStart.getTime()
    - (TRAVEL_LEAD_MINUTES_DEFAULT + WAKE_UP_DEFAULT_GET_READY_MINUTES) * 60 * 1000);
  addTask({
    title: wakeUpTitle(demoWakeAt, at => formatTimeOfDay(at, false)),
    dueDate: today.toISOString(),
    category: 'Leave By',
    alarmLink: 'next',
    ...generatedBy('wakeUp', wakeUpSourceId(demoEarly)),
  });

  // A health task, seeded directly for the screen-time row's reason: the gate
  // (healthBridge) and the pass (checkHealthTasks) both refuse in demo mode, so
  // this could never appear on its own. What is deliberately *not* seeded is a
  // reading — healthReadEnabled stays off in the demo database, because the
  // honest demo of a health reading is its absence and nothing may put a real
  // person's numbers in front of a fiction. The shape is what can be shown: a
  // task somebody's own rule wrote, filed where health tasks go, with the rule
  // beside it in the sheet.
  addCategory('Health');
  setCategoryEmoji('Health', '\u{1FAC0}');
  useSettingsStore.getState().setHealthTaskCategory('Health');
  const [sleepRule, ...otherHealthRules] = defaultHealthRules();
  useSettingsStore.getState().setHealthRules([
    sleepRule,
    // A rule whose task logs a dose when it is completed (RuleTaskLog), so the
    // "When completed" section of the rule sheet has something to show.
    {
      id: generateId(), metric: 'sodiumMg', threshold: 3000, checkpointHour: 12, direction: 'under',
      title: 'Take a salt tablet', enabled: true,
      medicationName: 'Salt tablet', medicationAmount: 1, medicationUnit: 'tablet',
    },
    ...otherHealthRules,
  ]);
  dbSpendRuleMark('health', sleepRule.id, 'fired', dayKeyOf(today));
  addTask({
    title: sleepRule.title,
    dueDate: today.toISOString(),
    category: 'Health',
    ...generatedBy('health', healthSourceId(dayKeyOf(today), sleepRule.id)),
  });

  // A WaniKani reviews task, seeded directly for the health task's reason:
  // the report (useWaniKaniStore) and the pass (checkWaniKaniTasks) both refuse
  // in demo mode, and the demo has no Franki server. The switch stays
  // off, so nothing reads. What it shows is the shape: the review queue as a
  // task, its count in the title, linked to the review page.
  addCategory('Study');
  setCategoryEmoji('Study', '\u{1F4DA}');
  useSettingsStore.getState().setWanikaniTaskCategory('Study');
  const demoReviewsAt = new Date(today);
  demoReviewsAt.setHours(9, 0, 0, 0);
  addTask({
    title: wanikaniReviewTitle(24),
    dueDate: today.toISOString(),
    category: 'Study',
    linkUrl: WANIKANI_REVIEW_URL,
    ...generatedBy('wanikani', wanikaniReviewSourceId(demoReviewsAt)),
  });

  // A Franki Read & Listen task, seeded directly for WaniKani's reason: the
  // read (useFrankiStore) and the pass (checkFrankiTasks) both refuse in demo
  // mode, and there is no server. The switch stays off, so nothing reads. The
  // reading task rather than a reviews one, since WaniKani's above already
  // shows what a review queue looks like as a task.
  useSettingsStore.getState().setFrankiTaskCategory('Study');
  // Two languages, one task each, as Franki lists them for a day.
  for (const [code, name] of [['pl', 'Polish'], ['th', 'Thai']] as const) {
    addTask({
      title: frankiReadTitle({ name }),
      dueDate: today.toISOString(),
      category: 'Study',
      linkUrl: frankiReadUrl(code),
      ...generatedBy('franki', frankiReadSourceId(dayKeyOf(today), code)),
    });
  }
  // And a cram's practice task: a Thai lesson three days out, as Franki would report it.
  const demoCram = { id: `thai-lesson-${dayKeyOf(addDays(today, 3))}`, name: 'Thai lesson', date: dayKeyOf(addDays(today, 3)), step: null };
  addTask({
    title: frankiCramTaskTitle(demoCram, dayKeyOf(today)) ?? '',
    dueDate: today.toISOString(),
    category: 'Study',
    linkUrl: frankiCramUrl(demoCram.id),
    ...generatedBy('franki', frankiCramSourceId(dayKeyOf(today), demoCram.id)),
  });

  // Recordmendations tasks, seeded directly for Franki's reason: the read
  // (useRecordmendationsStore) and the pass (checkRecordmendationsTasks) both
  // refuse in demo mode, and there is no server. The switch stays off. One
  // listen task and one pick task, in two groups.
  useSettingsStore.getState().setRecordmendationsTaskCategory('Personal');
  addTask({
    title: recordmendationsListenTitle({ title: 'In Rainbows', artist: 'Radiohead' }),
    dueDate: today.toISOString(),
    category: 'Personal',
    linkUrl: 'https://open.spotify.com/search/Radiohead%20In%20Rainbows',
    ...generatedBy('recordmendations', recordmendationsListenSourceId(dayKeyOf(today), 'demo-friends')),
  });
  addTask({
    title: recordmendationsPickTitle({ name: 'Us' }, { forName: 'Maya', club: false }),
    dueDate: today.toISOString(),
    category: 'Personal',
    linkUrl: RECORDMENDATIONS_LINK,
    ...generatedBy('recordmendations', recordmendationsPickSourceId(dayKeyOf(today), 'demo-us')),
  });

  // The weigh-in request, seeded directly for the same reason the health task
  // above it is: `checkWeighInTasks` refuses outright in demo mode, and it
  // could not fire here anyway, since its trigger is a Health read that the
  // gate declines. Seeding the row is how the feature is visible at all.
  //
  // Its notes are the real ones, which say nothing was recorded — true of the
  // demo database by construction, and the honest thing to show: what cannot
  // be seeded is a *weight*, because this app stores none (Health is the
  // record) and inventing one would put a number about a body in a fiction.
  // Same line the reading above draws, one step further along.
  useSettingsStore.getState().setWeighInTaskCategory('Health');
  addTask({
    title: WEIGH_IN_TITLE,
    notes: weighInNotes(DEFAULT_WEIGH_IN_EVERY_DAYS),
    dueDate: today.toISOString(),
    linkUrl: WEIGH_IN_LINK_URL,
    category: 'Health',
    ...generatedBy('weighIn', dayKeyOf(today)),
  });

  // The blood pressure request, seeded directly for the weigh-in's reason, and
  // with no reading beside it for the same one: Health is the record.
  useSettingsStore.getState().setBloodPressureTaskCategory('Health');
  addTask({
    title: BLOOD_PRESSURE_TITLE,
    notes: bloodPressureNotes(DEFAULT_BLOOD_PRESSURE_EVERY_DAYS),
    dueDate: today.toISOString(),
    linkUrl: BLOOD_PRESSURE_LINK_URL,
    category: 'Health',
    ...generatedBy('bloodPressureLog', dayKeyOf(today)),
  });

  // A weight goal and a sleep goal. Both are the person's own typed numbers
  // and live in settings rather than in Health (docs/arch/health-data.md, "A
  // goal weight was on that list too"), which is what lets a demo carry them
  // where it may carry no reading. The goal sheet stamps startKg from the
  // reading that was current when the goal was saved, so this row says a goal
  // was set three weeks ago and nothing about what the scale reads today; the
  // Weight and Sleep screens draw each goal with no points against it, which
  // is the honest state of a database holding no readings. Through the same
  // setters the two sheets call, and with no body profile beside them, so the
  // calorie figure a goal can feed stays untouched (autoCalorieTargetKcal).
  useSettingsStore.getState().setWeightGoal({
    startKg: 82,
    startDayKey: dayKeyOf(subDays(today, 21)),
    targetKg: 78,
    rateKgPerWeek: 0.5,
  });
  useSettingsStore.getState().setSleepGoalMinutes(450);
  useSettingsStore.getState().setJournalWordGoal(25);
  useSettingsStore.getState().setJournalCustomPrompts(['What am I avoiding this week?']);

  // The meal plan's produce line is a setting rather than a row, so the demo
  // turns it on for the planned meals already seeded.
  useSettingsStore.getState().setMealProduceCheck(true);

  // The snack suggestion, seeded directly because `reconcileSnackNudge` refuses
  // in demo mode (a pass that judges the clock and the food log would delete
  // this row before 3 PM, or whenever the seeded log doesn't qualify). The
  // figures in the title are illustrative; no food log entries are seeded to
  // back them.
  useSettingsStore.getState().setSnackNudgeTaskCategory('Health');
  addTask({
    title: snackNudgeTitle(620, 2000),
    notes: SNACK_NUDGE_NOTES,
    dueDate: today.toISOString(),
    category: 'Health',
    linkUrl: FOOD_LOG_ADD_LINK_URL,
    ...generatedBy('snackNudge', dayKeyOf(today)),
  });

  // The produce suggestion, seeded directly for the snack one's reason:
  // `reconcileProduceNudge` refuses in demo mode. Illustrative figures.
  useSettingsStore.getState().setProduceNudgeTaskCategory('Health');
  addTask({
    title: produceNudgeTitle(1.5, 4),
    notes: produceNudgeNotes({ servings: 1.5, unmeasured: 0 }, []),
    dueDate: today.toISOString(),
    category: 'Health',
    linkUrl: FOOD_LOG_ADD_LINK_URL,
    ...generatedBy('produceNudge', dayKeyOf(today)),
  });

  // The weekly restock task, seeded directly for the same reason: the pass
  // refuses in demo mode. Illustrative figures.
  useSettingsStore.getState().setProduceFloorTaskCategory('Groceries');
  addTask({
    title: produceFloorTitle(2, 4),
    notes: produceFloorNotes([]),
    dueDate: today.toISOString(),
    category: 'Groceries',
    linkUrl: 'dundundun://groceries',
    ...generatedBy('produceFloor', dayKeyOf(today)),
  });

  // The limit's "don't do" task, seeded directly for the snack suggestion's
  // reason: `reconcileLimitWarnings` refuses in demo mode. Illustrative figures.
  useSettingsStore.getState().setLimitWarningTaskCategory('Health');
  const limitReading = { key: 'satFatG' as const, total: 14, target: 20, status: 'within' as const };
  addTask({
    title: limitWarningTitle(limitReading),
    notes: `Today: 14 of 20g, 6g left.\n\nMost of it: Cheese pizza (9g), Ice cream (5g).\n\n${LIMIT_WARNING_NOTES}`,
    linkUrl: LIMIT_WARNING_LINK,
    polarity: 'negative',
    showStreak: true,
    category: 'Health',
    ...generatedBy('limitWarning', 'satFatG'),
  });

  // The goal's "Aim for" task, seeded directly for the same reason.
  useSettingsStore.getState().setGoalTargetTaskCategory('Health');
  const goalReading = { key: 'proteinG' as const, total: 62, target: 120, reached: false };
  addTask({
    title: goalTargetTitle(goalReading),
    notes: goalTargetNotes(goalReading),
    linkUrl: GOAL_TARGET_LINK,
    dueDate: today.toISOString(),
    category: 'Health',
    ...generatedBy('goalTarget', goalTargetSourceId('proteinG', dayKeyOf(today))),
  });

  // A health-target task, the fifth kind. Seeded so the shape is visible even
  // though the demo can show no reading behind it: the row draws its chip only
  // once Health has a number, so in demo mode this reads as an ordinary task
  // with a target set in its editor. That is the honest demo of it — the whole
  // point of the kind is that the reading is real, and a real one has no
  // business in a fiction.
  addTask({
    title: 'Walk 8,000 steps',
    dueDate: today.toISOString(),
    category: 'Health',
    healthMetric: 'steps',
    healthTarget: 8000,
    recurrenceType: 'daily',
  });

  // The same kind reading one of the Activity rings. Stand hours are the metric
  // that exists only on the ring summary, so this is the one that shows the
  // rings are a thing a task can wait on. No reading behind it, for the reason
  // the steps task above gives.
  addTask({
    title: 'Close the Stand ring',
    dueDate: today.toISOString(),
    category: 'Health',
    healthMetric: 'standHours',
    healthTarget: 12,
    healthFollowGoal: true,
    recurrenceType: 'daily',
  });

  // Marked complete rather than archived — demonstrates Project.completed,
  // which has its own Completed list (see ProjectEditor's Mark complete row)
  // instead of disappearing into Archived the way finishing a project used to.
  const hallway = createProject('Repaint the hallway');
  updateProject(hallway.id, { category: 'Around the house' });
  ['Buy paint and tape', 'Tape the trim', 'Two coats, let dry between'].forEach(title => {
    const t = addTask({ title, category: 'Home' });
    addExistingToProject(t.id, hallway.id);
    completeTask(t.id);
  });
  completeProject(hallway.id, { archiveRemaining: false });

  // Archived rather than completed: the Projects screen's third list had
  // nothing in it, so the Archived filter demonstrated only its empty state.
  // Abandoned rather than finished, which is what archiving without completing
  // says — its two members stay live and unfiled the same way they would for a
  // real archive.
  const basement = createProject('Basement declutter');
  updateProject(basement.id, { category: 'Around the house' });
  ['Rent a dumpster', 'Sort the boxes by the stairs'].forEach(title => {
    const t = addTask({ title, category: 'Home' });
    addExistingToProject(t.id, basement.id);
  });
  archiveProject(basement.id);

  // Every task done but the project itself left active — the state the
  // "Mark complete" affordance on the Projects list and the project detail
  // screen exists for. Left uncompleted on purpose, unlike the hallway
  // above: that one demonstrates Project.completed, this one demonstrates
  // the nudge to reach it.
  const gate = createProject('Fix the back gate');
  ['Buy a new hinge', 'Sand and repaint'].forEach(title => {
    const t = addTask({ title, category: 'Home' });
    addExistingToProject(t.id, gate.id);
    completeTask(t.id);
  });

  // --- Subtasks ------------------------------------------------------------
  const trip = addTask({
    title: 'Plan the Japan trip',
    notes: 'Subtasks show a progress count on this task and stay off Today.',
    category: 'Errands',
    effort: 4,
    deferUntil: addDays(today, 2).toISOString(),
  });
  ['Book flights', 'Reserve the ryokan', 'Get a JR pass'].forEach(title => {
    addSubtask(trip.id, title);
  });

  // No focus session is started here: entering demo mode must not begin one on
  // its own, running or paused. The finished sessions below carry the focus
  // history the Stats screen needs.

  // --- Finished sessions, so the Stats focus sections aren't empty ---------
  // The one place here that reaches the database directly rather than going
  // through a store action, and the reason is the same one the seed's own note
  // gives for leaving a field out: there is no action that can back-date a
  // finished session, and a week's chart drawn entirely on today is not a
  // demo of it. What is *not* hand-written is the row — each one comes out of
  // `closeFocusSession`, the same pure function the store uses, run over a
  // plan `buildFocusPlan` actually built, so a record here can't drift from
  // the type or from what a real session produces.
  const focusOptions = focusPlanOptionsFrom(useSettingsStore.getState());
  const PAST_SESSIONS: Array<[number, number, number]> = [
    // Days ago, work minutes per stretch, stretches run.
    [1, 25, 3],
    [2, 25, 2],
    [3, 25, 4],
    [5, 25, 2],
    [6, 25, 3],
  ];
  PAST_SESSIONS.forEach(([daysAgo, minutes, stretches]) => {
    const steps = buildFocusPlan(
      Array.from({ length: stretches }, (_, i) => ({
        id: `demo-focus-${daysAgo}-${i}`,
        estimatedMinutes: minutes,
        effort: 0,
        chainEnabled: false,
        chainIndex: 0,
        chainItems: [],
      })),
      focusOptions,
    );
    const endedAt = setHours(subDays(today, daysAgo), 17);
    let session: FocusSession = {
      id: generateId(),
      startedAt: subHours(endedAt, 2).toISOString(),
      steps,
      stepIndex: 0,
      stepStartedAt: null,
      // Each stretch runs a few minutes under what it was given, so the
      // "work stretches run N% of their planned length" row has something
      // other than a round 100% to report.
      stepElapsedSeconds: (minutes - 3) * 60,
      completedTaskIds: [],
      stepLog: [],
      hideTimers: false,
    };
    // Walked with the real advance, so every step is banked the way a session
    // banks one — including the breaks, which are left near-untouched so
    // "breaks taken" isn't a perfect score either.
    for (let i = 0; i < steps.length - 1; i++) {
      session = advanceFocusSession(session, endedAt.getTime());
      session = {
        ...session,
        stepElapsedSeconds: steps[session.stepIndex]?.kind === 'rest' ? 20 : (minutes - 3) * 60,
      };
    }
    const record = closeFocusSession(session, endedAt.getTime());
    if (record) dbInsertFocusSessionRecord(record);
  });
  // The store loaded its history before any of this existed, so hand it the
  // rows the same way initialize would read them.
  useFocusStore.setState({ history: dbGetFocusSessionLog() });

  // --- History, so Logbook and Stats aren't empty --------------------------
  const HISTORY: Array<[string, string, number]> = [
    ['Reply to the landlord', 'Home', 0],
    ['Ship the pricing changes', 'Work', 0],
    ['Pick up the dry cleaning', 'Errands', 1],
    ['Weekly review', 'Work', 1],
    ['Call Mom', 'Home', 2],
    ['Refill the prescription', 'Health', 2],
    ['Cancel the unused subscription', 'Home', 3],
    ['Fix the flaky login test', 'Work', 4],
  ];
  HISTORY.forEach(([title, category, daysAgo]) => {
    const t = addTask({ title, category, effort: 2 });
    completeTask(t.id);
    // completeTask stamps "now"; back-date it so the Logbook shows several
    // days of history and Stats has a real streak/trend to draw.
    const at = subDays(today, daysAgo);
    updateTask(t.id, { completedAt: setHours(at, 17).toISOString() });
  });

  // The other half of the decision task above: one already answered, so the
  // Logbook shows what an answer actually looks like on the row. Completed
  // through the real action with the value, exactly as the prompt does it.
  const budget = addTask({
    title: 'Decide on the trip budget',
    category: 'Errands',
    effort: 1,
    deliverableKind: 'number',
  });
  completeTask(budget.id, { deliverableValue: '2400' });
  updateTask(budget.id, { completedAt: setHours(subDays(today, 1), 9).toISOString() });

  // --- Supplies: a countdown of a thing, and the order it asks for ---------
  // Two, because the feature has two halves and only one of them is visible at
  // rest. A supply with plenty left is a chip on a row; a supply that has run
  // low is a task the app wrote — and with only the healthy one seeded, the
  // half that does the work would read as something the app can't do.
  const waterFilter = addTask({
    title: 'Change the water filter',
    notes: 'A supply: each completion uses one filter, and you’re asked to order more before the box runs out.',
    category: 'Home',
    dueDate: addDays(today, 3).toISOString(),
    recurrenceType: 'monthly',
    recurrenceInterval: 1,
    supplyCount: 2,
    supplyUnit: 'filters',
    supplyRefillCount: 6,
    supplyReorderAt: 2,
    supplyLeadDays: 5,
    // Where you actually buy it — inherited by the reorder task below, which
    // is most of what makes that row one tap rather than a errand to
    // remember. A real link rather than a placeholder, because a dead one on
    // the demo's own row is worse than none.
    linkUrl: 'https://www.google.com/search?q=fridge+water+filter',
  });
  // The order the app wrote about it. Seeded rather than left to
  // `checkSupplyReorderTasks`, for the reason the pantry check and the quiet
  // project's review task are: that pass runs on Today's focus, so a demo
  // relying on it would show the row in a different place depending on the
  // person's own preferences.
  addTask({
    title: supplyReorderTitle(waterFilter),
    dueDate: today.toISOString(),
    // The day the last filter gets used, worked out from the repeat — this is
    // what the lead time buys, and it reads on the row as a deadline countdown
    // like any other.
    deadline: addDays(today, 33).toISOString(),
    linkUrl: waterFilter.linkUrl,
    // The generator's own default category — see GeneratedKindSpec.categorized.
    category: 'Supplies',
    // Completing it asks how many arrived, pre-filled with the pack size, and
    // the answer is what puts the count back up.
    deliverableKind: 'number',
    ...generatedBy('supplyReorder', waterFilter.id),
  });
  // The at-rest half: nowhere near needing anything, so the row just says how
  // many are left.
  addTask({
    title: 'Swap contact lenses',
    category: 'Health',
    dueDate: addDays(today, 1).toISOString(),
    recurrenceType: 'weekly',
    recurrenceInterval: 2,
    supplyCount: 9,
    supplyUnit: 'pairs',
    supplyRefillCount: 12,
    supplyReorderAt: 2,
  });
  // The in-between state: low, and the order is already placed. The row says
  // what is on its way and asks nothing more until it is marked as arrived.
  const allergyPills = addTask({
    title: 'Take allergy pill',
    category: 'Health',
    dueDate: today.toISOString(),
    recurrenceType: 'daily',
    supplyCount: 3,
    supplyUnit: 'pills',
    supplyRefillCount: 30,
    supplyReorderAt: 5,
  });
  updateTask(allergyPills.id, { supplyOnOrder: 30 });

  // --- A template, and the blanks it fills in at apply time ----------------
  seedTemplates();
  // A task that runs a template when its questions can be answered: the row
  // reads "Run Trip prep" instead of the trip details being asked now.
  const tripPrep = useTemplateStore.getState().templates.find(t => t.name === 'Trip prep');
  if (tripPrep) {
    const runPrep = addTask({ title: 'Run the trip prep for Lisbon', dueDate: addDays(today, 30).toISOString(), templateId: tripPrep.id });
    addExistingToProject(runPrep.id, lisbon.id);
  }

  // --- Groceries, recipes, the week's meals and the fridge -----------------
  // Ordered by what points at what: recipes first (grocery rows can be
  // attributed to the recipe that put them on the list), then the catalog,
  // then the plan that references both, then the leftovers a cooked meal left.
  //
  // Skipped wholesale when the area is off. Demo mode is what someone handed
  // the phone actually sees, and seeding a shop, a week of dinners and a
  // fridge that none of them can reach is worse than seeding nothing: the
  // hub isn't in the menu, so it would only surface as cook tasks on Today
  // for meals there's no way to open.
  if (useSettingsStore.getState().kitchenEnabled) {
    const recipes = seedRecipes();
    seedGroceries(recipes, today);
    seedMealPlanAndFridge(recipes, today);
    seedReminderRemovals();
  }

  // Rides the same switch as the rest of the kitchen, because everything it can
  // log lives behind it: a food log with no food to point at is a screen that
  // can only ever be empty.
  if (useSettingsStore.getState().kitchenEnabled) seedFoodLog(today);

  seedPeople(today);
  seedMoodLog(today);
  // The two tasks the mood log's generators write, laid down by hand after the
  // log they read: checkMoodTasks refuses in demo mode (the entries under it
  // are fiction), and both generators ship off besides, so a demo relying on
  // the pass would show the feature only to somebody who had already found it.
  seedMoodTasks(today);
  seedMilestone(today);
  seedExperiment(today);
  seedSuggestions(today);
  seedCookware();
  seedFast();
  seedPlaceReminder();
  seedSavedLink();
  seedWorkouts(today);
  seedJournal(today);
  seedAsNeededDoses(today);
  seedRewards(today);
  // Through the same write the Settings rows use. Claude's own writes are not
  // seeded into Activity: those arrive by sync from the MCP server and have no
  // action in the app to make one.
  writeAgentNotes([
    { id: 'demo-note-errands', text: 'Errands happen on Saturdays.', at: today.toISOString() },
    { id: 'demo-note-evenings', text: "Don’t schedule work after 6 PM.", at: today.toISOString() },
  ]);
  // The seed's own meals are not something the person just logged, so no
  // reward prompt opens for them (FoodRewardPrompt); one they log next does.
  useFoodLogStore.getState().clearJustLogged();
}

/**
 * A list cleared in the Reminders app after a shop, so the Groceries card that
 * asks which of it was bought has something to ask (`reminderRemovals.ts`).
 * The mirror never runs in demo mode, so the removals are recorded through the
 * store it records them with. Three were in the cart and one wasn't, which is
 * the card's two starting states. All four are catalog rows nobody has bought,
 * because a purchase after the removal is what retires one.
 */
function seedReminderRemovals(): void {
  const items = useGroceryStore.getState().items;
  const removed = ([['Lemons', true], ['Almonds', true], ['Dish soap', true], ['Salsa', false]] as const)
    .map(([name, checked]) => ({ item: items.find(i => i.name === name && !i.onList), checked }))
    .filter((r): r is { item: GroceryItem; checked: boolean } => !!r.item)
    .map(r => ({ itemId: r.item.id, checked: r.checked }));
  useReminderRemovalStore.getState().record(removed, new Date(Date.now() - 60 * 60 * 1000).toISOString());
}

/**
 * A day of eating, so the food log reads as a feature the app has.
 *
 * **Yesterday rather than today**, which is deliberate on both counts: a day
 * with entries is what shows the totals, the meal sections and the coverage
 * clause all working, and leaving today empty means the empty state and the
 * "log something" path are the first thing a demo actually meets.
 *
 * The figures come from the same catalog panels the rest of the seed already
 * lays down (`seedGroceries` gives Potatoes, Butter and Milk their FoodData
 * Central rows), scaled through `scalePanelToAmount` exactly as a real entry
 * is. Nothing is hand-written: an entry whose numbers were typed here rather
 * than measured could drift from what the same amount of the same food
 * actually works out to, which is the one thing a demo of this feature must
 * not show.
 *
 * **One entry deliberately states no fibre.** That is the ordinary case rather
 * than a thin seed, and it is what puts a real coverage clause on the day's
 * totals: a figure built from two of three entries reads as the day's unless
 * something says otherwise. See foodLogTotals.
 */
function seedFoodLog(today: Date): void {
  const { addEntry } = useFoodLogStore.getState();
  // Two targets, because a target is invisible until something reads against
  // it — the day's totals would otherwise be bare figures and the feature
  // would read as one the app hasn't got. Two rather than ten: somebody
  // actually watching what they eat watches a couple of numbers, and a demo
  // showing all ten set would suggest the app expects that. Nothing here is a
  // recommendation; see nutritionTargets.ts on why there are no defaults.
  const { setNutritionTarget } = useSettingsStore.getState();
  setNutritionTarget('calorieKcal', 2000);
  setNutritionTarget('proteinG', 60);
  // Three, and water is the third because its card is the one figure on the day
  // view you press rather than read: without a target it is a stepper with no
  // bar under it, which shows the control and not the point of it.
  setNutritionTarget('waterMl', 2000);
  // And one limit, since Stay under changes how a target reads (what's left,
  // red past it, a row on Today) and is invisible without one marked.
  setNutritionTarget('satFatG', 20);
  useSettingsStore.getState().setNutritionLimits(['satFatG']);
  useSettingsStore.getState().setFoodLogPinnedNutrients(['calorieKcal', 'proteinG', 'satFatG']);
  // Both read in the Biostats card at the top of Today: the goals give it the
  // calorie ring it folds to, and the limit its bar and the warning colors.
  useSettingsStore.getState().setLimitsTodayShown(true);
  useSettingsStore.getState().setGoalsTodayShown(true);
  const { items } = useGroceryStore.getState();

  /**
   * A fortnight and a half rather than a few days, and the length is the point
   * for the same reason `seedMoodLog`'s is.
   *
   * Stats only needed several days: an average over one day averages to itself,
   * and a section that can only say "1 of 30" reads as a feature that doesn't
   * work. The mood screen's food pairings need considerably more — they refuse
   * anything under `MIN_PAIRED_DAYS` (10) of days that are *both* logged for
   * mood and logged past one meal (see `foodDayInputs`), so a five-day seed
   * left "Eating" and "Mood by what you ate" invisible and the join reading as
   * a feature the app hasn't got. This runs the same 17 days back the mood log
   * does, which is what puts the two datasets over the same stretch of life.
   *
   * Yesterday backwards, never today: today's emptiness is what makes the day
   * view's own empty state and its add button the first thing a demo meets.
   *
   * **Deliberately ragged, still.** Two days are one meal only, which is what
   * an honest log looks like, and they now earn their place twice over: they
   * are why `nutritionCounts` reports days logged and days logged past one meal
   * as two different numbers, *and* they are the days the mood pairing quietly
   * declines to use.
   *
   * **The pattern is deliberate rather than flat**, on `seedMoodLog`'s own
   * argument: identical days every day correlate with nothing, which is honest
   * of the code and useless as a demo. The deadline week in the middle of the
   * mood seed — the one carrying "Long day, skipped lunch" — eats plainly and
   * lightly here, and the better days either side have butter on the potatoes.
   * That gives the screen one real calorie pairing and one real food contrast
   * to report, off figures that are still every one of them measured rather
   * than typed.
   */
  const meals: Array<{ name: string; quantity: string; slot: MealSlot; hour: number; daysAgo: number }> = [];
  for (let daysAgo = 1; daysAgo <= 17; daysAgo++) {
    meals.push({ name: 'Milk', quantity: '1 cup', slot: 'breakfast', hour: 8, daysAgo });
    // The two thin days: somebody logged breakfast and got on with their life.
    if (daysAgo === 5 || daysAgo === 6) continue;
    // And yesterday's dinner, which is a third thin day with a reason: the
    // `mealLogNudge` task seeded further down asks about yesterday's planned
    // stir-fry, and a meal counts as logged the moment anything is in its slot
    // (see `mealLogCoverage.ts`). Potatoes and butter filed under yesterday's
    // dinner would answer the very question the seeded task is there to show
    // being asked, and the first foreground sweep would clear the row.
    if (daysAgo === 1) continue;
    // The low patch in `seedMoodLog` runs 8 to 11 days back. Plainer, smaller
    // dinners through it.
    const lean = daysAgo >= 8 && daysAgo <= 11;
    // Vegetables and fruit at lunch, so the servings rows on the day view and
    // on Stats have something to count (`produceServings.ts`). Spinach every
    // day and a banana on alternate ones, so the average is not a round number.
    meals.push({ name: 'Spinach', quantity: '85 g', slot: 'lunch', hour: 12, daysAgo });
    if (daysAgo % 2 === 0) {
      meals.push({ name: 'Bananas', quantity: '1 medium', slot: 'lunch', hour: 12, daysAgo });
    }
    meals.push({
      name: 'Potatoes',
      quantity: lean ? '150 g' : '250 g',
      slot: 'dinner',
      hour: 19,
      daysAgo,
    });
    if (!lean) {
      meals.push({ name: 'Butter', quantity: '1 tbsp', slot: 'dinner', hour: 19, daysAgo });
    }
    // Coffee on three of the four hard days and on three ordinary ones, which
    // is the shape the symptom read on `SymptomDetailScreen` needs to show
    // anything honest. All four would make it a clean sweep — "4 of 4 days
    // against 0 of 11" — and a demo of an association has no business looking
    // like a proof, least of all the one read in the app somebody might act on
    // medically. Three of six against one of nine is a pattern you can see and
    // still doubt, which is the whole posture of that card.
    if ([8, 9, 10, 13, 15, 17].includes(daysAgo)) {
      meals.push({ name: 'Coffee', quantity: '1 cup', slot: 'breakfast', hour: 8, daysAgo });
    }
  }
  // The food that is only in the catalog because it was eaten (see
  // `Greek yogurt` in `seedGroceries`). Logged a handful of times so the row it
  // left behind has a reason to be there, and so the picker offers a food
  // nobody ever put on a shopping list.
  for (const daysAgo of [2, 4, 6]) {
    meals.push({ name: 'Greek yogurt', quantity: '1 cup', slot: 'breakfast', hour: 9, daysAgo });
  }
  // Logged by volume against a panel that states its figures per 100g with no
  // portions and no serving weight — a beverage's own density is the one
  // approximation `scalePanelToAmount` is willing to make (see its doc
  // comment), and this is the seed's example of it actually firing. Without a
  // row here, the fallback reads as a rule in a comment rather than a feature
  // anyone using the demo would ever see resolve.
  meals.push({ name: 'Sparkling water', quantity: '355 ml', slot: 'lunch', hour: 12, daysAgo: 3 });

  /**
   * One helping of something cooked, so the log isn't all catalog foods.
   *
   * **The provenance stat is the reason this is here rather than a fourth
   * bowl of potatoes.** A dish's figures are built from its ingredients'
   * panels and are an estimate however good those were, which is a different
   * claim from a label — see `FoodNutrition.source`. A seed where every entry
   * came from one source would leave "where the figures came from" reading as
   * a row with one number in it, which is a feature the app appears not to
   * have.
   */
  const { recipes } = useRecipeStore.getState();
  const { itemProducts } = useGroceryStore.getState();
  const byId = recipeMap(recipes);
  // A dish somebody weighed goes first, because the plate it produces is what
  // the weight is for: an entry saying "400 g" of a soup whose pot came to
  // 1,600 g is the accurate half of this feature, and a seed that only ever
  // said "1 serving" would read as an app that still only counts servings.
  const dishesFirst = [...recipes].sort(
    (a, b) => Number(b.cookedWeightG !== null) - Number(a.cookedWeightG !== null)
  );
  for (const recipe of dishesFirst) {
    const dish = recipeNutrition(recipe, items, itemProducts, byId);
    if (!dish) continue;
    const figures = {
      total: dish.total,
      perServing: perServing(dish),
      servings: dish.servings,
      cookedGrams: cookedDishGrams(recipe.cookedWeightG, 1),
    };
    const helping = figures.cookedGrams !== null
      ? weighedHelping(figures, Math.round(figures.cookedGrams / 4))
      : mealHelping(figures, 1);
    const nutrition = helping ? helpingNutrition(helping.amounts, helping.servingText, helping.grams) : null;
    if (!helping || !nutrition) continue;
    const at = subDays(today, 2);
    at.setHours(19, 0, 0, 0);
    addEntry({
      label: recipe.name,
      quantity: helping.servingText,
      grams: helping.grams,
      nutrition,
      slot: 'dinner',
      recipeId: recipe.id,
      at,
    });
    // One is the point. A week of cooked dinners would be a different seed and
    // would drown the catalog foods the picker's own half is meant to show.
    break;
  }

  /**
   * The one entry that came off a barcode rather than the picker.
   *
   * Its figures are the *box's* panel — the one `linkScannedGtins` carried off
   * the seeded barcode cache — rather than the catalog row's, which is the
   * whole reason a scan is worth having: a specific loaf states its own label,
   * where "bread" can only state an average. Logged as one of the panel's own
   * servings, which is the answer `packageChoices` offers first and the only
   * amount a label supports without somebody typing one.
   */
  const scannedBox = itemProducts.find(p => p.gtin && p.nutrition);
  if (scannedBox?.nutrition) {
    const item = items.find(i => i.id === scannedBox.itemId);
    // Same label `packageChoices` itself offers first for a scanned box — kept
    // in step with its own "don't repeat the word 'serving'" rule rather than
    // rebuilt by hand here, which is what let this drift out of step before.
    const label = packageChoices(scannedBox.nutrition, null)[0]?.label ?? '1 serving';
    const helping = packageHelping(scannedBox.nutrition, 1, label);
    if (item && helping) {
      const at = subDays(today, 1);
      at.setHours(8, 0, 0, 0);
      addEntry({
        label: `${item.name}, ${describeProduct(scannedBox) ?? 'scanned'}`,
        quantity: label,
        grams: helping.servingGrams,
        nutrition: helping,
        slot: 'breakfast',
        itemId: item.id,
        productId: scannedBox.id,
        at,
      });
    }
  }

  /**
   * A meal eaten out, estimated from a description.
   *
   * **The only honest way to show what the `estimated` marker looks like.** It
   * renders on the row through `describeFoodLogEntry` and is counted apart from
   * a label and a database read by `sourceMix` on Stats, and neither reader
   * says anything on a seed where every entry came from a panel.
   *
   * Its figures are written out rather than computed, which is the one place in
   * this seed that happens and is exactly what the feature produces: an
   * estimate has no source to recompute it from, which is the whole reason it
   * is marked. It carries no item and no recipe for the same reason. The entry
   * still goes through `addEntry` like every other seeded row.
   */
  // Logged twice, a week apart: the picker's "Recently logged" offers only a
  // food eaten more than once (`recentUnlinkedHelpings`).
  for (const daysAgo of [3, 10]) {
    const at = subDays(today, daysAgo);
    at.setHours(13, 0, 0, 0);
    addEntry({
      label: 'Cheeseburger and fries, Five Guys',
      quantity: '1 burger and a regular fries',
      grams: null,
      nutrition: {
        basis: 'perServing',
        // No weight, for the reason `estimateToPanel` gives: a gram figure for
        // a described meal is one more invented number with nothing to check.
        servingGrams: null,
        servingText: '1 burger and a regular fries',
        // A short list, and the absent keys are unknown rather than zero —
        // the same ordinary case a packaged label sets.
        amounts: {
          calorieKcal: 1250,
          fatG: 68,
          satFatG: 22,
          carbsG: 108,
          proteinG: 45,
          sodiumMg: 1470,
        },
        source: 'estimated',
        sourceId: null,
        portions: [],
        recordedAt: at.toISOString(),
        // The split the estimate showed before it was logged, which the
        // expanded row lists under "Made of". The lines add up to the total.
        breakdown: [
          {
            label: 'Cheeseburger',
            amounts: { calorieKcal: 840, fatG: 43, satFatG: 16, carbsG: 40, proteinG: 40, sodiumMg: 1000 },
          },
          {
            label: 'Regular fries',
            amounts: { calorieKcal: 410, fatG: 25, satFatG: 6, carbsG: 68, proteinG: 5, sodiumMg: 470 },
          },
        ],
      },
      slot: 'lunch',
      at,
    });
  }

  // A described meal whose words name each part's weight, which is what "Change
  // amount" offers to change part by part. Logged twice for the same reason as
  // the one above.
  for (const daysAgo of [4, 11]) {
    const at = subDays(today, daysAgo);
    at.setHours(19, 0, 0, 0);
    const words = '113 g steamed basmati rice and 136 g paneer tikka masala';
    addEntry({
      label: 'Paneer tikka masala with steamed basmati rice',
      quantity: words,
      grams: null,
      nutrition: {
        basis: 'perServing',
        servingGrams: null,
        servingText: words,
        amounts: { calorieKcal: 419, proteinG: 14 },
        source: 'estimated',
        sourceId: null,
        portions: [],
        recordedAt: at.toISOString(),
        breakdown: [
          { label: 'steamed basmati rice', amounts: { calorieKcal: 147, proteinG: 3 } },
          { label: 'paneer tikka masala', amounts: { calorieKcal: 272, proteinG: 11 } },
        ],
      },
      slot: 'dinner',
      at,
    });
  }

  /**
   * One lunch logged before it was eaten, so it is **held** from Apple Health
   * (`healthHeldUntil`): its row says "Not in Apple Health yet" and offers
   * Confirm. Held entries are invisible until something is held, so a seed
   * without one reads as a feature the app doesn't have. The wait counts from
   * when the demo is loaded, so it stays held for the length of a demo. A lunch
   * rather than a dinner, since yesterday's planned dinner is the seed's meal
   * with nothing logged against it.
   */
  {
    const at = subDays(today, 1);
    at.setHours(12, 30, 0, 0);
    const words = '1 veggie burger with cheddar and ketchup';
    addEntry({
      label: 'Veggie burger with cheddar and ketchup',
      quantity: words,
      grams: null,
      nutrition: {
        basis: 'perServing',
        servingGrams: null,
        servingText: words,
        amounts: { calorieKcal: 681, proteinG: 31, carbsG: 55, fatG: 36 },
        source: 'estimated',
        sourceId: null,
        portions: [],
        recordedAt: at.toISOString(),
      },
      slot: 'lunch',
      holdFromHealth: true,
      at,
    });
  }

  /**
   * A food a database answered that nobody filed, logged by weight.
   *
   * **The one entry whose row menu offers Edit with no catalog row behind
   * it** (#2914). Searching a whole food, weighing it and logging it without
   * filing is the ordinary macro-tracker path, and the entry keeps the
   * database's own per-100 g panel (`FoodLogEntry.sourcePanel`) so a wrong
   * weight is a correction rather than a delete and a fresh search. With no
   * row like this in the seed, that path reads as rename-only. It keeps the
   * database's own long description, which is what an unfiled food is called.
   */
  {
    const label = 'Chicken, broilers or fryers, breast, meat only, cooked, roasted';
    const kept = {
      basis: 'per100g' as const,
      servingGrams: null,
      servingText: null,
      amounts: { calorieKcal: 165, proteinG: 31, fatG: 3.6, satFatG: 1, carbsG: 0, sodiumMg: 74 },
      portions: [{ amount: 1, label: 'cup, chopped or diced', grams: 140 }],
      source: 'fdc' as const,
      sourceId: '171477',
      recordedAt: subDays(today, 4).toISOString(),
    };
    const built = scalePanelToAmount(kept, '150 g', null, undefined, label);
    // Twice, so it counts as a habit for the picker's "Recently logged".
    for (const daysAgo of built ? [4, 11] : []) {
      const at = subDays(today, daysAgo);
      at.setHours(12, 30, 0, 0);
      addEntry({
        label,
        quantity: '150 g',
        grams: built!.grams,
        nutrition: built!.nutrition,
        sourcePanel: kept,
        slot: 'lunch',
        at,
      });
    }
  }

  /**
   * Today's water, and the one generator that reads the food log.
   *
   * **On today rather than back in the run**, because the water card is what
   * somebody handed the phone actually opens the food log onto, and a stepper
   * reading "None" over an empty bar is the feature looking unused rather than
   * working.
   *
   * One row for the day, which is the feature: `waterHelping` builds exactly
   * what a run of presses would have left behind, and `isWaterEntry` is what
   * lets the stepper pick it back up. Nothing is hand-written here either.
   *
   * **Eight glasses, which finishes the daily water task through the real
   * path**: `addEntry` runs `syncWaterQuotaTasks`, which completes a task that
   * follows the target once the log reaches it. The target is then raised,
   * which is the one case the finished task can't take on its own (see
   * src/utils/waterShortfallTasks.ts), and the same sync writes the
   * `waterShortfall` task for what is still owed. A generator run against the
   * seeded log rather than a row written by hand, so its ledger entry is the
   * generator's own, and the stepper still sits short of the target that now
   * stands, so the bar under it says something.
   */
  {
    const built = waterHelping(2000);
    if (built) {
      const at = new Date(today);
      at.setHours(11, 0, 0, 0);
      addEntry({ ...built, grams: null, slot: null, at });
    }
    useSettingsStore.getState().setWaterShortfallTasks(true);
    useSettingsStore.getState().setWaterShortfallTaskCategory('Health');
    setNutritionTarget('waterMl', 2500);
    useTaskStore.getState().syncWaterQuotaTasks(null);
  }

  for (const meal of meals) {
    const item = items.find(i => i.name === meal.name);
    if (!item?.nutrition) continue;
    const built = scalePanelToAmount(item.nutrition, meal.quantity, null, undefined, item.name);
    if (!built) continue;
    const at = subDays(today, meal.daysAgo);
    at.setHours(meal.hour, 0, 0, 0);
    // The processing group of a few catalog foods, so Stats has a share to show
    // (`processingStats.ts`). Each is a food whose group is not in doubt; the
    // rest stay unclassified, which is the ordinary state.
    const nova = DEMO_NOVA_GROUPS[item.name];
    addEntry({
      label: item.name,
      quantity: meal.quantity,
      grams: built.grams,
      nutrition: nova ? { ...built.nutrition, novaGroup: nova } : built.nutrition,
      slot: meal.slot,
      itemId: item.id,
      at,
    });
  }

  // A few evenings with a drink whose alcohol a barcode source states, so the
  // day's total and the entry line show drinks and the Mood screen has days
  // with and without to compare. A beer's panel is per 100 ml with its alcohol
  // already converted from the percentage by volume (`readOffNutrition`), kept
  // on the entry and scaled to the bottle the way the chicken above is, so
  // nothing is typed in as a figure. As a snack, so it neither fills a planned
  // dinner nor the seeded nudge's night, and on some days and not others,
  // since a clean sweep would read as a proof.
  {
    const kept = {
      basis: 'per100ml' as const,
      servingGrams: null,
      servingText: '1 bottle (355 ml)',
      amounts: { calorieKcal: 43, carbsG: 3.6, proteinG: 0.5, fatG: 0, alcoholG: 3.945 },
      portions: [],
      source: 'openFoodFacts' as const,
      sourceId: '0000000000024',
      recordedAt: subDays(today, 3).toISOString(),
    };
    const built = scalePanelToAmount(kept, '355 ml', null, undefined, 'Lager');
    for (const daysAgo of built ? [3, 6, 9, 13, 20] : []) {
      const at = subDays(today, daysAgo);
      at.setHours(21, 0, 0, 0);
      addEntry({
        label: 'Lager',
        quantity: '355 ml',
        grams: built!.grams,
        nutrition: built!.nutrition,
        sourcePanel: kept,
        slot: 'snack',
        at,
      });
    }
  }

  // A packaged snack with the group a barcode source states, so the window has
  // some ultra-processed calories beside the minimally processed ones. Built the
  // way the chicken above is: a panel the entry keeps, scaled to the amount, so
  // the helping carries the group and nothing is typed in as a figure.
  {
    const kept = {
      basis: 'per100g' as const,
      servingGrams: 28,
      servingText: '1 bag (28 g)',
      amounts: { calorieKcal: 570, fatG: 36, carbsG: 52, sodiumMg: 890 },
      portions: [],
      source: 'openFoodFacts' as const,
      sourceId: '0000000000017',
      recordedAt: subDays(today, 2).toISOString(),
      novaGroup: 4 as const,
    };
    const built = scalePanelToAmount(kept, '28 g', null, undefined, 'Cheese puffs');
    for (const daysAgo of built ? [2, 3, 9] : []) {
      const at = subDays(today, daysAgo);
      at.setHours(15, 30, 0, 0);
      addEntry({
        label: 'Cheese puffs',
        quantity: '28 g',
        grams: built!.grams,
        nutrition: built!.nutrition,
        sourcePanel: kept,
        slot: 'snack',
        at,
      });
    }
  }

  /**
   * One saved meal, built from panels already on the day rather than logged
   * for it — a feature with no row here reads as a feature the app doesn't
   * have, same rule every other capability in this file follows. "Milk" and
   * "Greek yogurt" are two of the breakfasts logged above, so this reads as
   * somebody noticing their own repeated morning and bundling it, which is
   * exactly the feature.
   */
  {
    const savedMealItems = ['Milk', 'Greek yogurt']
      .map(name => {
        const item = items.find(i => i.name === name);
        if (!item?.nutrition) return null;
        const built = scalePanelToAmount(item.nutrition, '1 cup', null);
        if (!built) return null;
        return {
          label: item.name,
          recipeId: null,
          itemId: item.id,
          productId: null,
          quantity: '1 cup',
          grams: built.grams,
          nutrition: built.nutrition,
        };
      })
      .filter((i): i is NonNullable<typeof i> => i !== null);
    if (savedMealItems.length > 0) {
      const usual = useSavedMealsStore.getState().addMeal('Usual breakfast', savedMealItems);
      // Task.logSavedMealId: a task that names its food, so completing it logs
      // the saved meal with no sheet. Left live and never completed, same
      // reasoning as the Log breakfast task: completing it would write an
      // entry rather than demonstrate the setting.
      if (usual) {
        // Logged once, yesterday, so the food log shows the meal's tray.
        useSavedMealsStore.getState().logMeal(usual, 'breakfast', new Date(addDays(today, -1).getTime() + 8 * 3_600_000), { undoable: false });
        useTaskStore.getState().addTask({
          title: 'Have my usual breakfast',
          notes: 'Completing this logs your saved meal to the food log. Unchecking it removes the entry.',
          category: 'Health',
          dueDate: today.toISOString(),
          logMealSlot: 'breakfast',
          logSavedMealId: usual.id,
          // Task.logSavedMealServings: two helpings, so the row shows the
          // servings stepper at something other than its default.
          logSavedMealServings: 2,
        });
      }
    }
    // SavedMealItem.choice: the same two foods as options of one either/or, so
    // logging the meal asks which one was had. The task shows each option as a
    // chip, and is left live and never completed like the breakfast task above.
    if (savedMealItems.length > 1) {
      const dairy = useSavedMealsStore.getState().addMeal(
        'Breakfast dairy',
        savedMealItems.map(item => ({ ...item, choice: 'Dairy' })),
      );
      if (dairy) {
        useTaskStore.getState().addTask({
          title: 'Have my breakfast dairy',
          category: 'Health',
          dueDate: today.toISOString(),
          logMealSlot: 'breakfast',
          logSavedMealId: dairy.id,
        });
      }
    }
    // A measured dose (grams), which the row steps in place like a count of
    // tablets does. Live and never completed, like the breakfast task.
    useTaskStore.getState().addTask({
      title: '1 scoop psyllium husk',
      category: 'Health',
      dueDate: today.toISOString(),
      medicationName: 'Psyllium husk',
      medicationAmount: 6,
      medicationUnit: 'g',
    });
  }

  // A meal described with no signal, still waiting for an estimate, so the
  // Food log's "Waiting to be logged" card is there to look at. Left waiting
  // on purpose: demo mode refuses every AI request, so it could never be
  // estimated here, and a seeded "ready" estimate would be a figure invented
  // for a meal nobody described.
  usePendingEstimateStore.getState().enqueue({
    description: 'Chicken burrito bowl from the truck by the station',
    slot: 'lunch',
    at: new Date(),
    context: [],
  });
  // One past day marked as not fully logged, so the card and its effect on the
  // averages can be seen.
  const unlogged = new Date(today);
  unlogged.setDate(unlogged.getDate() - 13);
  useFoodLogStore.getState().setDayUnlogged(dayKeyOf(unlogged), true);
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/**
 * A handful of people, hand-added, which is the whole shape of the feature:
 * not an address book, just the people you want to keep up with. Three, because
 * a list of thirty would be exactly the cold thing `docs/arch/people.md` is
 * about, and the seed is what someone handed the phone actually sees.
 */
function seedPeople(today: Date): void {
  const { createPerson, updatePerson } = usePersonStore.getState();
  const { createGroup } = usePersonGroupStore.getState();
  const { addTask, updateTask, completeTask } = useTaskStore.getState();

  // One birthday inside the lead window so the generated task is genuinely on
  // Today when demo mode opens — this generator is invisible until a birthday
  // is close enough to fire, and a feature with no row in the seed reads as a
  // feature the app doesn't have. One months off, so the list shows both.
  const bdayNear = addDays(today, 2);
  const bdayFar = addDays(today, 154);

  const gideon = createPerson('Gideon');
  updatePerson(gideon.id, {
    birthdayMonth: bdayNear.getMonth() + 1,
    birthdayDay: bdayNear.getDate(),
    // A year on one of the two, so the seed shows the field exists without
    // implying everybody's is worth knowing — it's never read back to say
    // what age he's turning (#2083 removed that; this is a separate field).
    birthYear: bdayNear.getFullYear() - 34,
    phoneNumber: '555 0148',
    notes: 'Climbs on Wednesdays. Allergic to shellfish.',
    location: 'Denver, CO',
  });

  const tessa = createPerson('Tessa');
  updatePerson(tessa.id, {
    birthdayMonth: bdayFar.getMonth() + 1,
    birthdayDay: bdayFar.getDate(),
    nickname: 'Tess',
    phoneNumber: '555 0172',
    // An address to compose to, otherwise the row's mail button and the
    // editor's Email field never show. On one person only, for the reason the
    // birth year is on one: the field exists without implying everybody's is
    // worth filling in.
    email: 'tess@example.com',
  });
  // Her other dates (Person.dates): an anniversary two days out, so its
  // reminder task is genuinely on Today, and a yearly one months away, so the
  // editor's DATES card shows more than one row.
  updatePerson(tessa.id, {
    dates: [
      { id: generateId(), label: 'Anniversary', month: bdayNear.getMonth() + 1, day: bdayNear.getDate(), year: bdayNear.getFullYear() - 6, yearly: true, remind: true },
      { id: generateId(), label: 'Day we met', month: bdayFar.getMonth() + 1, day: bdayFar.getDate(), year: null, yearly: true, remind: true },
    ],
  });

  // A group, so a fresh install of demo mode actually shows the capability
  // rather than reading as a feature the app doesn't have. Named single-word
  // on purpose: the "@" mention grammar only ever matches one word at a time
  // (see matchPersonMentions), so a group meant to be taggable needs a name
  // that's tag-friendly, the same way a person's own name already is. Gideon
  // and Tessa already share a task below, which is exactly the kind of pair
  // this feature exists for.
  const household = createGroup('Household');
  // Catch up separately, so the seed shows the switch is on a group rather than
  // every pair being one reminder: a couple you see together but call apart.
  usePersonGroupStore.getState().updateGroup(household.id, { catchUpSeparately: true });
  updatePerson(gideon.id, { groupId: household.id });
  updatePerson(tessa.id, { groupId: household.id });

  // No birthday at all, which is the state most people are added in: a name is
  // enough and everything else is optional. She is the one person opted into a
  // reminder, because the generator is invisible until somebody is — and she
  // carries an "ask about" note, so the seeded row reads "Ask Mom about her
  // garden" rather than the plain "Catch up with Mom". That is rule 7 in one
  // row: the clock decides when to speak, the note decides what it says.
  const mom = createPerson('Mom');
  updatePerson(mom.id, {
    cadenceDays: 14,
    nudgeOptIn: true,
    askAbout: 'her garden',
    phoneNumber: '555 0106',
    location: 'Denver, CO',
  });

  // A business, not a person — Person.kind exists so a company name like
  // "Eye J" doesn't get read as though its first word were a first name (no
  // "@eye" mention, no calendar-title guess landing on "Eye"), and so it never
  // gets a reach-out nudge: see docs/arch/people.md, "Businesses don't get
  // check-ins". The editor hides the cadence field for one entirely, and this
  // row is seeded with no cadence set, same as the default for any new person.
  const optometrist = createPerson('Eye J');
  updatePerson(optometrist.id, {
    kind: 'business',
    phoneNumber: '555 0199',
    faxNumber: '555 0198',
    address: '214 Elm Street\nAustin, TX 78701',
    notes: 'Optometrist.',
  });
  const eyeExam = addTask({
    title: 'Eye exam',
    dueDate: addDays(today, 12).toISOString(),
    phoneNumber: '555 0199',
  });
  updateTask(eyeExam.id, { personIds: [optometrist.id] });

  // Tasks that name people, which is what a shared history is made of (#2045).
  // One planned and one already done, so the link reads both ways rather than
  // only as something upcoming.
  // The title carries the "@" tag itself, same as a real quick-add would have
  // resolved it — proof the tag renders as a tinted token in place rather than
  // getting stripped out, and that tagging the group set personIds for both
  // members at once instead of needing "@gideon @tessa" written out.
  const beach = addTask({ title: 'Beach day with @Household', dueDate: addDays(today, 5).toISOString() });
  updateTask(beach.id, { personIds: [gideon.id, tessa.id] });

  // A row you can actually tap Call on (#2046). It needs a number *and* exactly
  // one person named: "Call the dentist about the crown" above has the number
  // and nobody in the list, which is the refusal rather than the feature, so
  // without this one the task-row half reads as absent. Left incomplete on
  // purpose — only a completed row counts as history, so this can't disturb the
  // reach-out nudge the backdated coffee below sets up.
  const callMom = addTask({
    title: 'Call Mom about Thanksgiving',
    dueDate: today.toISOString(),
    phoneNumber: '555 0106',
  });
  updateTask(callMom.id, { personIds: [mom.id] });

  const coffee = addTask({ title: 'Coffee with Mom' });
  updateTask(coffee.id, { personIds: [mom.id] });
  completeTask(coffee.id);
  // Backdated past her cadence, which is what makes the reminder below actually
  // fire. Written straight onto the row rather than through a store action
  // because nothing completes a task *in the past* — the honest alternative
  // would be seeding no reminder at all, and then the feature reads as absent.
  updateTask(coffee.id, { completedAt: addDays(today, -20).toISOString() });

  // A call that got confirmed (#2046). Mom has a phoneNumber above, so her
  // screen draws the Call and Text buttons, and this is what one of them leaves
  // behind once the "Add to history?" prompt is answered — an ordinary
  // completed task, deliberately indistinguishable from the coffee above. The
  // prompt itself is the half that can't be seeded: it's a transient stamp
  // waiting on a tap, and arming one would fire an alert about an invented
  // phone call the moment somebody opened her screen.
  const calledMom = addTask({ title: 'Called Mom' });
  updateTask(calledMom.id, { personIds: [mom.id] });
  completeTask(calledMom.id);
  // Backdated *behind* the coffee on purpose. `lastTogether` is the newest
  // entry, so a recent call here would silence the very reach-out nudge the
  // coffee's own -20 exists to make fire.
  updateTask(calledMom.id, { completedAt: addDays(today, -25).toISOString() });

  // Something you're waiting on somebody for (#2087). It hides from Today the
  // way a task blocked on another task does, so without a seeded one the
  // Waiting screen's person sections read as a feature the app doesn't have —
  // and unlike a task blocker, nothing ends this on its own.
  // Who a project is with (Project.personIds): the party is being planned
  // with Tessa, shown on its page and opening her page from there.
  const partyProject = useProjectStore.getState().projects.find(p => p.title === "Maya's birthday party");
  if (partyProject) useProjectStore.getState().updateProject(partyProject.id, { personIds: [tessa.id] });

  // A wait with its own follow-up day (Task.followUpOn): the follow-up task
  // arrives that day rather than after a week, whatever the setting says
  // (see followUpDue).
  const cake = addTask({
    title: 'Hear back about the cake order',
    ...(partyProject ? { projectId: partyProject.id } : {}),
  }, undefined, { skipTitleRules: true });
  updateTask(cake.id, { waitingOnPersonId: tessa.id, followUpOn: dayKeyOf(addDays(today, 3)) });

  const photos = addTask({ title: 'Photos from the trip' });
  updateTask(photos.id, { waitingOnPersonId: gideon.id });
  // An undated task that names him, for the No date list on his page (#3695),
  // beside the wait above in his Waiting list.
  const drill = addTask({ title: 'Return Gideon’s drill' }, undefined, { skipTitleRules: true });
  updateTask(drill.id, { personIds: [gideon.id] });
  // Backdated past WAITING_FOLLOW_UP_THRESHOLD_DAYS, so the follow-up task
  // below is a real answer to "how long has this been going on" rather than
  // a wait that only just started.
  updateTask(photos.id, { waitingOnPersonSince: addDays(today, -10).toISOString() });
  // The nudge itself (#2087), written by hand rather than through
  // checkWaitingFollowUpTasks — that generator ships off, and this pass reads
  // the real install's own setting, so relying on it would show the feature
  // only to somebody who had already turned it on. Its title comes from the
  // generator's own function so the two can never disagree about the words.
  addTask({
    title: waitingFollowUpTitle(gideon, photos),
    dueDate: today.toISOString(),
    linkUrl: personLinkUrl(gideon.id),
    phoneNumber: gideon.phoneNumber,
    category: 'People',
    ...generatedBy('waitingFollowUp', photos.id),
  });

  // The memory layer (#2047), which is rule 7 and the part that makes this a
  // feature you like rather than one you tolerate. Every kind gets one, and
  // each one lands somewhere: the gift ideas ride onto Gideon's birthday task
  // (his birthday is two days away, so that task genuinely exists), the plain
  // notes show on each person's own page, and the dated one is what a note
  // able to go stale actually looks like.
  const { addNote } = usePersonNoteStore.getState();
  addNote(gideon.id, 'gift', 'The bouldering gym membership');
  addNote(gideon.id, 'gift', 'A good chalk bag');
  addNote(gideon.id, 'note', 'No shellfish');
  addNote(tessa.id, 'note', 'Starts the new job in September. Ask how it went.', addDays(today, 16).toISOString());
  addNote(tessa.id, 'note', "Doesn’t drink");
  addNote(mom.id, 'note', 'No shellfish');
  // Its day has been and gone, which is the other half of the treatment: shown
  // quieter, sunk below the live ones, and never deleted by the app.
  addNote(mom.id, 'note', 'Ask how the hospital appointment went', subDays(today, 9).toISOString());

  // The birthday task comes from the same pass the app runs at launch rather
  // than from a row written by hand here: a seeded row that skipped the
  // generator could drift from what the generator actually produces.
  useTaskStore.getState().checkBirthdayTasks();
  // Tessa's anniversary, through the same pass for the same reason.
  useTaskStore.getState().checkPersonDateTasks();
  // The gift task is written by hand instead, for pantryCheck's reason: that
  // pass reads the real install's own settings, and this generator ships off,
  // so a demo relying on it would show the feature only to people who had
  // already found it. Its source id is copied off the birthday task's own
  // rather than recomputed, so the two can never disagree about which year.
  const gideonBirthdayTask = useTaskStore.getState().tasks
    .find(t => t.generatedKind === 'birthday' && t.generatedSourceId?.startsWith(`${gideon.id}#`));
  if (gideonBirthdayTask?.generatedSourceId) {
    addTask({
      title: birthdayGiftTitle(gideon),
      dueDate: today.toISOString(),
      linkUrl: personLinkUrl(gideon.id),
      category: gideonBirthdayTask.category,
      notes: giftIdeasText(usePersonNoteStore.getState().notes, gideon.id, today),
      ...generatedBy('birthdayGift', gideonBirthdayTask.generatedSourceId),
    });
  }
  // And the reminder, through the same pass the app runs at launch. It finds
  // exactly one person opted in, so demo mode opens with one catch-up row
  // rather than a screen of them.
  useTaskStore.getState().checkReachOutTasks();
}

// ---------------------------------------------------------------------------
// The mood log
// ---------------------------------------------------------------------------

/**
 * Eighteen days of mood and symptom entries — see `src/utils/moodLog.ts`.
 *
 * **The length is the point, not padding.** `moodInsights.ts` refuses to
 * compare anything below `MIN_PAIRED_DAYS` (10), which is exactly the rule
 * that keeps it from inventing findings out of noise — so a seed of two or
 * three entries would render the Mood screen with every insight card saying
 * "keep logging". The half of this feature worth showing somebody is the half
 * that reads the log against their tasks, and that half is invisible until
 * there is a fortnight of it.
 *
 * The pattern is deliberate rather than random: a low patch in the middle
 * with headaches through it, better days either side, and a "Big deadline"
 * context tag on the worst of them so the context contrast has something real
 * to show too. That gives the screen a real correlation to report and a real
 * symptom/context contrast, which is what the feature claims to do. Random
 * moods would average out to "no clear pattern", which is honest of the code
 * and useless as a demo.
 *
 * Goes through `addLog` like everything else here, using its `at` parameter
 * rather than raw db inserts, so a seeded entry cannot drift from the type.
 */
function seedMoodLog(today: Date): void {
  const { addLog } = useMoodStore.getState();

  // Day offset back from today -> that day's mood, and what was going on.
  // Read bottom-up: 17 days ago at the top, yesterday at the end. Today is
  // deliberately left unlogged, so demo mode opens with the daily check-in
  // still worth answering and the sheet one tap from the Today list.
  const history: {
    back: number;
    mood: MoodLevel;
    symptoms?: [string, SymptomSeverity][];
    // Symptoms rated 0 to 10 on the check-in's slider (the pinned one below).
    rated?: [string, number][];
    contextTags?: string[];
    // The answer to "since your last entry", where the person said one.
    change?: MoodChange;
    note?: string;
  }[] = [
    { back: 17, mood: 4 },
    { back: 16, mood: 4, note: 'Good week so far' },
    { back: 15, mood: 5, contextTags: ['Vacation'] },
    { back: 14, mood: 3, symptoms: [['Poor sleep', 2]] },
    { back: 13, mood: 4, change: 'better' },
    { back: 12, mood: 3 },
    { back: 11, mood: 2, change: 'worse', symptoms: [['Headache', 2], ['Poor sleep', 2]], contextTags: ['Big deadline'], rated: [['Brain fog', 6]] },
    { back: 10, mood: 2, symptoms: [['Headache', 3]], note: 'Long day, skipped lunch', contextTags: ['Big deadline'], rated: [['Brain fog', 7]] },
    { back: 9, mood: 1, symptoms: [['Headache', 3], ['Poor sleep', 3]], contextTags: ['Big deadline'], rated: [['Brain fog', 8]] },
    { back: 8, mood: 2, change: 'better', symptoms: [['Headache', 1]], rated: [['Brain fog', 5]] },
    { back: 7, mood: 3, rated: [['Brain fog', 4]] },
    { back: 6, mood: 3, change: 'same', symptoms: [['Poor sleep', 1]], rated: [['Brain fog', 3]] },
    { back: 5, mood: 4, note: 'Back to it', rated: [['Brain fog', 2]] },
    { back: 4, mood: 4 },
    { back: 3, mood: 5 },
    { back: 2, mood: 4, symptoms: [['Poor sleep', 1]] },
    { back: 1, mood: 4 },
  ];

  // Brain fog is the one symptom rated on the slider, so the check-in opens
  // with a "Rated 0 to 10" card and the rating shows on the entries below.
  useSettingsStore.getState().setPinnedSymptoms(['Brain fog']);

  // Headache gets a start date, a note and a see-a-doctor-by day, so its page
  // shows the "About this symptom" card filled in rather than empty.
  useSettingsStore.getState().setSymptomDetail('Headache', {
    startedOn: dayKeyOf(subDays(today, 11)),
    seeDoctorBy: dayKeyOf(addDays(today, 5)),
    note: 'Behind the eyes, worse on long screen days',
  });

  for (const day of history) {
    const at = subDays(today, day.back);
    // Mid-evening, so every entry lands in one time-of-day bucket and the
    // "mood by time of day" card has something coherent to show.
    at.setHours(20, 30, 0, 0);
    addLog(
      day.mood,
      [
        ...(day.symptoms ?? []).map(([name, severity]) => ({ name, severity })),
        ...(day.rated ?? []).map(([name, rating]) => ({ name, severity: severityForRating(rating), rating })),
      ],
      day.note ?? null,
      at,
      day.contextTags ?? [],
      day.change ?? null,
    );
  }

  seedScreenTime(today);

  // Words from further back, so the Mood screen's "Looking back" card has
  // something to show. Note-only (no mood), so they add no paired days and
  // leave every insight above exactly as the 17-day seed made it.
  const older: { monthsBack: number; note: string }[] = [
    { monthsBack: 1, note: 'Finally cleared the backlog. Took a long walk after dinner.' },
    { monthsBack: 12, note: 'First week at the new desk. Tired but glad I said yes.' },
  ];
  for (const { monthsBack, note } of older) {
    const at = addMonths(today, -monthsBack);
    at.setHours(20, 30, 0, 0);
    addLog(null, [], note, at, []);
  }

  seedRepeatedHealthTask(today);
}

/**
 * Phone use for the same seventeen days, so "Mood with screen time" has
 * something to show (`screenTimeUsage.ts`).
 *
 * The heavy days are the "Big deadline" patch and the day after it, which are
 * the low-mood ones, and the rest sit at the lighter steps, so both sides of
 * each comparison have enough days to report. Minutes are rungs, multiples of
 * 30, as the monitor would have recorded them. Written through the same
 * `dbRaiseScreenTimeDay` the store uses, and the switch is turned on so the
 * card is not hidden behind it. Today is left unread, like today's mood.
 *
 * Nothing here reaches iOS: the bridge refuses in demo mode, so no monitor is
 * armed and these readings are the only ones there are.
 */
function seedScreenTime(today: Date): void {
  const minutesBack: Record<number, number> = {
    17: 60, 16: 90, 15: 30, 14: 150, 13: 90, 12: 150, 11: 300, 10: 360, 9: 420,
    8: 270, 7: 240, 6: 180, 5: 90, 4: 60, 3: 30, 2: 120, 1: 90,
  };
  for (const [back, minutes] of Object.entries(minutesBack)) {
    dbRaiseScreenTimeDay(dayKeyOf(subDays(today, Number(back))), minutes);
  }
  useSettingsStore.getState().setScreenTimeUsage(true);
}

/**
 * The mood log's two generated tasks, the daily check-in and the nudge, seeded
 * as the rows `checkMoodTasks` would have written: that pass refuses in demo
 * mode, and could not fire here anyway (see the note on the weigh-in request
 * in seedDemoData, which draws the same line).
 *
 * **The nudge is dated by the generator's own rule, not by hand.** Its trigger
 * is a run of low days in the person's own answers (`wantsMoodNudge`), so the
 * row is placed on the first seeded day that rule says yes to, with the notes
 * `moodNudgeNotes` would have written from the run on that day. Reading the
 * seeded log back through the real decision is what keeps the task and the
 * history it points at from disagreeing. It cannot be live: today is left
 * unlogged on purpose (see seedMoodLog), so no run ends today, and the low
 * patch it fired on turned a week ago. It is completed two days on, when the
 * log turned, which is the Logbook's half of the feature. No ledger entry for
 * it: the ledger stamps its own time, and an entry made today about a task
 * from last week would be a false account.
 *
 * The check-in is today's, open, with the link that opens the mood sheet, and
 * it goes into the unattended ledger the way the store records a generated row
 * written straight through addTask (see checkMealPlanNudge). Both settings
 * marks are stamped as the pass stamps them, so each slot reads as decided
 * rather than as still pending.
 */
function seedMoodTasks(today: Date): void {
  const settings = useSettingsStore.getState();
  const { addTask, completeTask } = useTaskStore.getState();
  settings.setMoodLogTasks(true);
  settings.setMoodLogTaskCategory('Health');
  settings.setMoodNudgeTasks(true);
  settings.setMoodNudgeTaskCategory('Health');

  // Off the mood entries alone, as checkMoodTasks builds it: the nudge reads
  // only `mood`, so the task half of a MoodDay is left empty.
  const days = buildMoodDays(useMoodStore.getState().logs, [], settings.dayResetTime);
  for (let back = 17; back >= 1; back--) {
    const dayKey = dayKeyOf(subDays(today, back));
    if (!wantsMoodNudge(days, dayKey, settings.moodNudgeAfterDays, null)) continue;
    settings.setMoodNudgeLastDayKey(dayKey);
    const due = dayKeyToDate(dayKey);
    due.setHours(12, 0, 0, 0);
    const nudge = addTask({
      title: MOOD_NUDGE_TITLE,
      notes: moodNudgeNotes(lowMoodRun(days, dayKey)),
      dueDate: due.toISOString(),
      category: 'Health',
      ...generatedBy('moodNudge', dayKey),
    });
    completeTask(nudge.id, { completedAt: setHours(addDays(due, 2), 19).toISOString() });
    break;
  }

  const sourceId = moodLogSourceId(dayKeyOf(today), null);
  settings.setMoodLogLastDayKey(sourceId);
  const due = new Date(today);
  due.setHours(12, 0, 0, 0);
  const checkIn = addTask({
    title: MOOD_LOG_TITLE,
    dueDate: due.toISOString(),
    timeSegments: [],
    category: 'Health',
    // The row's link button opens the sheet that answers it: the same literal
    // checkMoodTasks writes.
    linkUrl: 'dundundun://mood?log=1',
    ...generatedBy('moodLog', sourceId),
  });
  useUnattendedStore.getState().recordGenerated('created', checkIn);
}

/**
 * One milestone, dated to the worst day in the seeded mood log, so the Mood
 * screen's before/after card has something to draw rather than showing its
 * empty state — the exact case `demoSeed` exists for, since a capability with
 * nothing to show reads as one the app does not have.
 *
 * Goes through `addMilestone` like everything else here, so a seeded row
 * cannot drift from the type.
 */
/**
 * A link saved as a chip in the Link picker, in the demo's own settings table,
 * and a task that opens it, so the picker shows a saved chip beside the
 * built-in apps and the task's link button reads "Payroll".
 */
function seedSavedLink(): void {
  const links = addSavedLink(readSavedLinks(), { name: 'Payroll', url: 'https://example.com/payroll' });
  writeSavedLinks(links);
  useTaskStore.getState().addTask({
    title: 'Check this week\'s timesheet',
    category: 'Work',
    effort: 1,
    linkUrl: 'https://example.com/payroll',
  });
}

/**
 * A saved place with a pin, in the demo's own settings table, and a task that
 * rings on arriving there, so its row shows "Arriving at Home". Nothing is
 * scheduled: every notification path is shut in demo mode.
 */
function seedPlaceReminder(): void {
  const places = addSavedPlace(readSavedPlaces(), {
    name: 'Home', text: '1 Main St', place: { latitude: 40.7128, longitude: -74.006 },
  });
  writeSavedPlaces(places);
  const home = places.find(p => p.name === 'Home');
  if (!home) return;
  const { addTask, updateTask } = useTaskStore.getState();
  const task = addTask({ title: 'Take the recycling out', category: 'Home', effort: 1 });
  updateTask(task.id, { reminderPlaceId: home.id, reminderPlaceOn: 'arrive' });
}

/**
 * One fast that ended two days ago, so Past fasts has a row, then one that
 * started last night and is a couple of hours short of its goal, so the Food
 * log opens with the fasting card showing. Through the store's own start and
 * end, which only take a start within the last three days.
 */
function seedFast(): void {
  const { startFast, endFast } = useFastStore.getState();
  const hour = 3_600_000;
  if (startFast(new Date(Date.now() - 60 * hour), 16)) endFast(new Date(Date.now() - 44 * hour + 20 * 60_000));
  startFast(new Date(Date.now() - (13 * 60 + 42) * 60_000), 16);
}

/**
 * Six weeks of training, so the Workouts area reads as a feature the app has: a
 * program added from the library ("Upper / Lower") with its first two routines
 * made the person's own, a custom exercise, notes on a built-in one, and a
 * dozen finished workouts with their sets. The last lower day got every squat
 * set to the top of its range, so starting the program's next routine (Lower
 * A, from the task "Lift") shows a suggestion to go up 5 kg, and the squat
 * warms up with a ramp. The bench press climbs from 50 to 62.5 kg
 * with one flat week, so its page has a line to draw and the latest session
 * sets a new estimated 1RM; the sessions sit across the mood log's days (six
 * of them training days, eleven not) so mood on training days has both sides. The area ships switched off, so the demo
 * switches it on, the way the Rewards seed does for coins. Everything goes
 * through `useWorkoutStore`, in kilograms like every stored weight.
 */
function seedWorkouts(today: Date): void {
  useSettingsStore.getState().setWorkoutsEnabled(true);
  const workouts = useWorkoutStore.getState();
  const landmineRow = workouts.addExercise({
    name: 'Landmine row',
    kind: 'weight_reps',
    equipment: 'barbell',
    primaryMuscles: ['upper_back', 'lats'],
    secondaryMuscles: ['rear_delts', 'biceps'],
    notes: 'Straddle the bar and row the end to your chest with a V handle.',
  });
  workouts.updateExercise('lib:barbell-bench-press', { notes: 'Pause each rep on the chest.', otherNames: ['Flat bench'] });
  // A two-dumbbell exercise typed as a pair total, so the choice shows without a setting being changed.
  workouts.updateExercise('lib:dumbbell-curl', { loadEntry: 'pair' });
  const rowId = typeof landmineRow === 'string' ? 'lib:barbell-row' : landmineRow.id;

  const working = (repsMin: number, repsMax: number, weightKg: number) =>
    ({ kind: 'working' as const, repsMin, repsMax, weightKg });
  // From the library, as a person would add it, then the first two routines
  // edited into the person's own: the landmine row for the barbell row, a
  // superset, and target weights.
  // Dated before the first workout below, so Upper A's History reads as a
  // routine kept for weeks rather than one made today.
  const added = workouts.addLibraryProgram('upper-lower', { at: subDays(today, 45) });
  const programId = typeof added === 'string' ? null : added.program.id;
  // A second program, so "Current" has something to choose between: the
  // Workouts screen marks Upper / Lower and offers "Make current" on this one.
  workouts.addLibraryProgram('five-by-five', { at: subDays(today, 30) });
  if (programId) useSettingsStore.getState().setCurrentProgramId(programId);
  const libraryRoutine = (name: string) => (typeof added === 'string' ? undefined : added.routines.find(r => r.name === name));
  const ownRoutine = (name: string, items: WorkoutRoutineItem[]) => {
    const existing = libraryRoutine(name);
    return existing ? useWorkoutStore.getState().updateRoutine(existing.id, { items }) : workouts.addRoutine(name, items, programId);
  };
  // Two gyms with different equipment, so a workout can be flagged at one and
  // not the other: lower days at home (no cable), upper days at the big gym.
  // Neither has a pin: demo mode never reads where the phone is.
  const gyms = useGymStore.getState();
  const homeGym = gyms.addGym({
    name: 'Home gym',
    equipment: ['barbell', 'dumbbell', 'band'],
    // Adjustable dumbbells that stop at 24 kg, so a suggested weight never goes past them.
    dumbbells: { minKg: 2, maxKg: 24, stepKg: 2 },
  });
  const bigGym = gyms.addGym({
    name: 'Planet Fitness',
    equipment: [
      'dumbbell', 'cable', 'smith_machine', 'leg_press', 'leg_extension', 'leg_curl', 'chest_press_machine', 'pec_deck',
      'shoulder_press_machine', 'row_machine', 'treadmill', 'stationary_bike', 'elliptical',
    ],
    placeText: '12 Main St',
  });
  const homeId = typeof homeGym === 'string' ? null : homeGym.id;
  const bigId = typeof bigGym === 'string' ? null : bigGym.id;
  if (bigId) gyms.setGymExercise(bigId, 'lib:triceps-pushdown', { notes: 'Rope attachment on the top pulley.' });
  if (homeId) gyms.setGymExercise(homeId, 'lib:back-squat', { notes: 'Safety bars at hole 4.', barKg: 15 });
  // A stack that steps by 5 kg here, where the usual step is 2.5.
  if (bigId) gyms.setGymExercise(bigId, 'lib:triceps-pushdown', { incrementKg: 5 });
  const upperItems: WorkoutRoutineItem[] = [
    // An alternate for a gym with no barbell, so Planet Fitness offers it first.
    { exerciseId: 'lib:barbell-bench-press', restSeconds: 150, progression: { scheme: 'double', incrementKg: 2.5 },
      alternateId: 'lib:dumbbell-bench-press',
      targets: [working(6, 8, 60), working(6, 8, 60), working(6, 8, 60)] },
    { exerciseId: rowId, restSeconds: 120, progression: { scheme: 'double', incrementKg: 2.5 },
      targets: [working(8, 10, 40), working(8, 10, 40), working(8, 10, 40)] },
    { exerciseId: 'lib:dumbbell-lateral-raise', supersetKey: 'a', restSeconds: 60, progression: null,
      targets: [working(12, 15, 8), working(12, 15, 8)] },
    // A drop set to finish, so the set table shows a row that isn't numbered.
    { exerciseId: 'lib:triceps-pushdown', supersetKey: 'a', restSeconds: 60, progression: null,
      targets: [working(10, 12, 25), working(10, 12, 25), { kind: 'drop', repsMin: 10, repsMax: 12, weightKg: 15 }] },
  ];
  // Upper A's first version: a shorter bench rest and no drop set. The plan
  // above becomes its second version three weeks in, partway through the
  // workouts below, so History has two versions with workouts on each.
  const upper = ownRoutine('Upper A', upperItems.map(item => (
    item.exerciseId === 'lib:barbell-bench-press' ? { ...item, restSeconds: 120 }
      : item.exerciseId === 'lib:triceps-pushdown' ? { ...item, targets: item.targets.filter(t => t.kind !== 'drop') }
        : item
  )));
  const lower = ownRoutine('Lower A', [
    { exerciseId: 'lib:back-squat', restSeconds: 180, progression: { scheme: 'double', incrementKg: 5 }, warmupRamp: true,
      targets: [working(5, 6, 80), working(5, 6, 80), working(5, 6, 80)] },
    // Sets that aren't all alike: a warm-up of its own, and a lighter last set to failure.
    { exerciseId: 'lib:romanian-deadlift', restSeconds: 150, progression: { scheme: 'double', incrementKg: 5 },
      targets: [
        { kind: 'warmup', repsMin: 8, repsMax: 8, weightKg: 40 },
        working(8, 10, 70), working(8, 10, 70),
        { kind: 'amrap', repsMin: 8, repsMax: 8, weightKg: 60 },
      ] },
    { exerciseId: 'lib:plank', restSeconds: 60, progression: null,
      targets: [{ kind: 'working', repsMin: null, repsMax: null, durationSeconds: 60 }] },
  ]);
  // The two program routines under one heading, and a routine put away, so the
  // Routines tab shows a group and its Archived section.
  for (const r of useWorkoutStore.getState().routines.filter(x => x.programId === programId)) {
    useWorkoutStore.getState().updateRoutine(r.id, { groupName: 'Gym' });
  }
  workouts.addRoutineGroup('Home');
  const hotel = workouts.addRoutine('Hotel bodyweight', [
    { exerciseId: 'lib:push-up', restSeconds: 60, progression: null, targets: [{ kind: 'working', repsMin: 10, repsMax: 15 }, { kind: 'working', repsMin: 10, repsMax: 15 }] },
  ]);
  if (typeof hotel !== 'string') useWorkoutStore.getState().updateRoutine(hotel.id, { groupName: 'Travel', archived: true });
  // A complex, the way a trainer hands one over: 12 squats, a carry, 12 more squats as one round, in a
  // routine so starting it lays out the rounds. No finished workout, which would move the seeded session
  // counts and training days the Mood and Stats seeds are measured against.
  const eagles = workouts.addExercise({
    name: 'Eagles',
    kind: 'complex',
    equipment: 'other',
    primaryMuscles: [],
    notes: 'Squat, carry, squat, without putting the weight down.',
    parts: [
      { exerciseId: 'lib:goblet-squat', weightKg: null, reps: 12, durationSeconds: null, distanceM: null },
      { exerciseId: 'lib:farmers-carry', weightKg: null, reps: null, durationSeconds: null, distanceM: 12 },
      { exerciseId: 'lib:goblet-squat', weightKg: null, reps: 12, durationSeconds: null, distanceM: null },
    ],
  });
  if (typeof eagles !== 'string') {
    workouts.addRoutine('Eagles', [
      { exerciseId: eagles.id, restSeconds: 120, progression: null, targets: [{ kind: 'working', repsMin: null, repsMax: null }, { kind: 'working', repsMin: null, repsMax: null }, { kind: 'working', repsMin: null, repsMax: null }] },
    ]);
  }
  if (programId) {
    // Six weeks at first; made eight three weeks in (below), so the program's
    // History has two versions to compare.
    useWorkoutStore.getState().updateProgram(programId, { weeks: 6, startedAt: subDays(today, 6).toISOString() });
  }

  const lowerId = typeof lower === 'string' ? null : lower.id;
  type DemoSet = [exerciseId: string, weightKg: number | null, reps: number | null, durationSeconds?: number, warmup?: boolean];
  // `bodyweightKg` is the weight Health would have given at the start, so a workout with bodyweight sets shows its estimated bodyweight volume.
  const session = (daysAgo: number, routine: typeof upper, sets: DemoSet[], effort: number, bodyweightKg: number | null = null) => {
    if (typeof routine === 'string') return;
    const start = subDays(today, daysAgo);
    start.setHours(18, 0, 0, 0);
    const started = useWorkoutStore.getState().startSession({ routineId: routine.id, at: start, gymId: routine.id === lowerId ? homeId : bigId, bodyweightKg });
    if (typeof started === 'string') return;
    sets.forEach(([exerciseId, weightKg, reps, durationSeconds, warmup], i) => {
      useWorkoutStore.getState().logSet(started.id, {
        exerciseId, weightKg, reps, durationSeconds: durationSeconds ?? null, kind: warmup ? 'warmup' : 'working',
        completedAt: new Date(start.getTime() + (i + 1) * 3 * 60_000).toISOString(),
      });
    });
    useWorkoutStore.getState().finishSession(started.id, {
      endedAt: new Date(start.getTime() + (sets.length * 3 + 5) * 60_000).toISOString(),
      effort,
    });
  };
  // An ordinary upper day and lower day at a given load, so the weeks before
  // the three hand-written ones below are a line of small steps rather than a
  // pile of literals. Bench goes 50, 52.5, 55, 55 (a flat week), 57.5, 60, 62.5.
  const upperDay = (bench: number, row: number, pushdown: number): DemoSet[] => [
    ['lib:barbell-bench-press', bench, 8], ['lib:barbell-bench-press', bench, 8], ['lib:barbell-bench-press', bench, 7],
    [rowId, row, 10], [rowId, row, 10], [rowId, row, 9],
    ['lib:dumbbell-lateral-raise', 8, 15], ['lib:triceps-pushdown', pushdown, 12],
    ['lib:dumbbell-lateral-raise', 8, 13], ['lib:triceps-pushdown', pushdown, 11],
  ];
  const lowerDay = (squat: number, reps: [number, number, number], rdl: number): DemoSet[] => [
    ['lib:back-squat', 40, 5, undefined, true], ['lib:back-squat', squat, reps[0]], ['lib:back-squat', squat, reps[1]], ['lib:back-squat', squat, reps[2]],
    ['lib:romanian-deadlift', rdl, 10], ['lib:romanian-deadlift', rdl, 9],
    ['lib:plank', null, null, 55],
  ];
  session(41, upper, upperDay(50, 35, 20), 6);
  session(38, lower, lowerDay(70, [6, 6, 5], 60), 7);
  session(34, upper, upperDay(52.5, 35, 20), 7);
  session(31, lower, lowerDay(72.5, [6, 6, 5], 62.5), 7);
  session(27, upper, upperDay(55, 37.5, 22.5), 7);
  session(24, lower, lowerDay(75, [6, 5, 5], 65), 8);
  if (typeof upper !== 'string') {
    const next = useWorkoutStore.getState().updateRoutine(upper.id, { items: upperItems }, { version: 'new', at: subDays(today, 22) });
    if (typeof next !== 'string' && next.currentVersionId) {
      useWorkoutStore.getState().labelRoutineVersion(next.currentVersionId, 'With a drop set');
    }
  }
  if (programId) useWorkoutStore.getState().updateProgram(programId, { weeks: 8 }, { version: 'new', at: subDays(today, 22) });
  session(20, upper, upperDay(55, 37.5, 22.5), 6);
  session(17, lower, lowerDay(77.5, [5, 5, 5], 65), 8);
  // The same pulldown at both gyms, a lighter stack at home after the heavier one at Planet Fitness,
  // so the next upper day there shows last time at the other gym beside its own.
  session(13, upper, [...upperDay(57.5, 40, 25), ['lib:lat-pulldown', 59, 10], ['lib:lat-pulldown', 59, 10]], 7);
  session(10, lower, [...lowerDay(80, [5, 5, 5], 67.5), ['lib:lat-pulldown', 54, 10], ['lib:lat-pulldown', 54, 10]], 8);
  session(6, upper, [
    ['lib:barbell-bench-press', 60, 8], ['lib:barbell-bench-press', 60, 7], ['lib:barbell-bench-press', 60, 6],
    [rowId, 40, 10], [rowId, 40, 10], [rowId, 40, 9],
    ['lib:dumbbell-lateral-raise', 8, 15], ['lib:triceps-pushdown', 25, 12],
    ['lib:dumbbell-lateral-raise', 8, 13], ['lib:triceps-pushdown', 25, 11],
  ], 7);
  // Every squat set at the top of its 5 to 6 range, which is what the
  // suggestion to go up on the next lower day reads.
  session(4, lower, [
    ['lib:back-squat', 40, 5, undefined, true], ['lib:back-squat', 80, 6], ['lib:back-squat', 80, 6], ['lib:back-squat', 80, 6],
    ['lib:romanian-deadlift', 70, 10], ['lib:romanian-deadlift', 70, 9],
    ['lib:plank', null, null, 60],
  ], 8);
  // The latest session: heavier on the bench than any before it, so its page
  // opens with a new estimated 1RM and the finish summary has something to say.
  session(2, upper, [
    ['lib:barbell-bench-press', 62.5, 8], ['lib:barbell-bench-press', 62.5, 8], ['lib:barbell-bench-press', 62.5, 7],
    [rowId, 42.5, 10], [rowId, 42.5, 9], [rowId, 42.5, 9],
    ['lib:dumbbell-lateral-raise', 8, 15], ['lib:triceps-pushdown', 27.5, 12],
    ['lib:pull-up', null, 8], ['lib:pull-up', null, 7], ['lib:push-up', null, 15], ['lib:push-up', null, 12],
  ], 7, 78);

  // A repeating task linked to the program (Task.workoutProgramId): its row's
  // Workout starts the program's next routine, and finishing that workout
  // checks it off. Due today, so the button and the suggestion it leads to are
  // there in the demo rather than waiting for their day.
  const day = today.getDay();
  if (programId) {
    useTaskStore.getState().addTask({
      title: 'Lift',
      notes: 'The next workout of the Upper / Lower program.',
      category: 'Health',
      recurrenceType: 'weekly',
      recurrenceDays: [day, (day + 2) % 7, (day + 4) % 7].sort((a, b) => a - b),
      dueDate: today.toISOString(),
      workoutProgramId: programId,
    });
  }
  // And one linked to a single routine (Task.workoutRoutineId), later in the
  // week, so both kinds of link are in the demo.
  if (typeof lower !== 'string') {
    useTaskStore.getState().addTask({
      title: 'Leg day',
      notes: 'Lower A on its own, later in the week.',
      category: 'Health',
      recurrenceType: 'weekly',
      recurrenceDays: [(day + 5) % 7],
      dueDate: addDays(today, 5).toISOString(),
      workoutRoutineId: lower.id,
    });
  }
  // A rotation whose members are workouts (RotationItem.workoutProgramId /
  // workoutRoutineId): each pill starts its workout, and finishing the session
  // logs that member. Unlinked "Rest day" sits beside them as a plain pill.
  if (programId && typeof lower !== 'string') {
    const lift = { id: generateId(), title: 'Lift', linkUrl: null, perWeek: 2, workoutProgramId: programId };
    const legs = { id: generateId(), title: 'Leg day', linkUrl: null, workoutRoutineId: lower.id };
    const rest = { id: generateId(), title: 'Rest day', linkUrl: null };
    useTaskStore.getState().addTask({
      title: 'Exercise routine',
      notes: 'Tap a workout to start it. Finishing it checks it off here.',
      category: 'Health',
      dueDate: today.toISOString(),
      rotationEnabled: true,
      rotationItems: [lift, legs, rest],
      targetCount: 4,
      quotaPeriod: 'week',
      recurrenceType: 'weekly',
      recurrenceInterval: 1,
      quotaAlwaysVisible: true,
    });
  }
}

/**
 * A kitchen's worth of cookware with empty weights, spread across every type the
 * sheet groups by, so the weight field offers real pieces and the Cookware
 * sheet shows its sections. Through `addCookware` like everything else here.
 */
function seedCookware(): void {
  const { addCookware } = useCookwareStore.getState();
  const pieces: [string, number][] = [
    ['Staub crockpot (no lid)', 2888],
    ['Stainless steel crock pot', 1178],
    ['All-Clad Saucier', 859],
    ['Lodge cast-iron skillet', 3523],
    ['All-Clad 12” frying pan', 1271],
    ['All-Clad 8” Pan', 728],
    ['8” nonstick pan', 576],
    ['Nordic Ware Half Sheet Pan', 714],
    ['Nordic Ware Quarter Sheet Pan', 453],
    ['Large Pyrex bowl', 1613],
    ['Medium Pyrex Bowl', 1061],
    ['Smallest Pyrex bowl', 772],
    ['Rimmed bowl', 601],
    ['Split bowl', 541],
    ['Coupe bowl', 478],
    ['Cereal bowl', 397],
    ['Small ceramic bowl in Pale Seaweed', 240],
    ['Ramekin', 153],
    ['Ice cream dish', 148],
    ['Dinner plate', 693],
    ['Small plate', 329],
    ['Rocks glass', 371],
    ['Duralex glass', 320],
    ['Stemless wine glass', 184],
    ['Sake Akishika glass', 157],
  ];
  for (const [name, grams] of pieces) addCookware(name, grams);
}

/**
 * The Inbox's "Suggested by Claude" cards: an event, a deadline for a task that
 * has one, an alarm for another, and a new alarm that offers a focus session. Through the store's insert, so a seeded
 * row has the shape an agent's request has once it syncs in. The two task
 * kinds carry the epoch start and end an agent's rows do.
 */
function seedSuggestions(today: Date): void {
  const { insert } = useAgentSuggestionStore.getState();
  const epoch = new Date(0).toISOString();
  const createdAt = new Date().toISOString();
  const base = { allDay: false, location: null, notes: null, status: 'proposed' as const, failureReason: null, eventExternalId: null, resolvedAt: null, createdAt };

  const start = addDays(today, 3);
  start.setHours(15, 0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  insert({ ...base, id: 'demo-suggestion-event', title: 'Dentist cleaning', startAt: start.toISOString(), endAt: end.toISOString(), location: 'Brightside Dental' });

  const roadmap = useTaskStore.getState().tasks.find(t => t.title === 'Send the Q3 roadmap to Priya');
  if (roadmap) {
    insert({ ...base, id: 'demo-suggestion-deadline', title: roadmap.title, startAt: epoch, endAt: epoch, kind: 'task_deadline', taskId: roadmap.id, payload: null });
  }
  const bill = useTaskStore.getState().tasks.find(t => t.title === 'Pay the electric bill');
  if (bill) {
    const at = addDays(today, 1);
    at.setHours(8, 0, 0, 0);
    insert({ ...base, id: 'demo-suggestion-alarm', title: bill.title, startAt: epoch, endAt: epoch, kind: 'task_alarm', taskId: bill.id, payload: { alarmAt: at.toISOString(), ringKind: 'alarm' } });
  }
  insert({
    ...base, id: 'demo-suggestion-new-alarm', title: 'Focus block', startAt: epoch, endAt: epoch, kind: 'new_alarm', taskId: null,
    payload: {
      alarm: { label: 'Focus block', hour: 14, minute: 0, repeatDays: [1, 2, 3, 4, 5] },
      savedFocus: { name: 'Afternoon focus', filter: { kind: 'all' }, windowMinutes: 60 },
    },
  });
}

function seedMilestone(today: Date): void {
  const { addMilestone } = useMilestoneStore.getState();
  const date = subDays(today, 9);
  date.setHours(12, 0, 0, 0);
  addMilestone('Started a magnesium supplement', date);
}

/**
 * Two experiments, so the Mood screen shows both kinds of row. One is a week
 * into two, watching the two symptoms the seeded log carries, so it lists with
 * its progress and its page has a mood and a symptom comparison to draw (its
 * baseline holds the seeded low patch and the milestone above, so "Also
 * changed in this stretch" shows too). The other finished yesterday, so its
 * row carries the one-line result a finished experiment shows. They overlap,
 * which each page names. Through `addExperiment`, so the rows can't drift from
 * the type.
 */
function seedExperiment(today: Date): void {
  const { addExperiment } = useExperimentStore.getState();
  const start = subDays(today, 7);
  start.setHours(12, 0, 0, 0);
  addExperiment({
    label: 'No caffeine after noon',
    startDate: start,
    endDate: addDays(start, 13),
    symptoms: ['Headache', 'Poor sleep'],
    note: 'Fewer headaches, and falling asleep sooner.',
  });
  const finishedStart = subDays(today, 8);
  finishedStart.setHours(12, 0, 0, 0);
  addExperiment({
    label: 'Screens off by 10pm',
    startDate: finishedStart,
    endDate: addDays(finishedStart, 7),
    symptoms: ['Poor sleep'],
    note: null,
  });
  // One that tracks photos, so its page shows the Photos section (angles and
  // the empty series with the camera button). The photos themselves are files on
  // the phone and have no store action to seed through.
  const photoStart = subDays(today, 6);
  photoStart.setHours(12, 0, 0, 0);
  addExperiment({
    label: 'Minoxidil, hairline',
    startDate: photoStart,
    endDate: addDays(photoStart, 83),
    symptoms: ['Scalp itch'],
    note: 'Less shedding, and a fuller hairline.',
    photoAngles: ['Hairline', 'Crown'],
  });
  // A planned one, with no first day, and the task that starts it: its row
  // reads "Start Magnesium glycinate", and the Mood list offers Start today.
  // Planned so nothing is compared until the person starts it (a doctor's
  // plan whose first day waits on a prescription).
  const magnesium = addExperiment({
    label: 'Magnesium glycinate',
    startDate: null,
    endDate: null,
    days: 28,
    symptoms: ['Poor sleep'],
    note: 'Falling asleep sooner.',
  });
  if (magnesium) {
    useTaskStore.getState().addTask({
      title: 'Start magnesium when the pharmacy has it',
      category: 'Health',
      experimentId: magnesium.id,
    });
  }
}

/**
 * A few journal entries (one day written in three snippets), two dreams and two notes, so the Journal, Dreams and
 * Notes screens (and their pills in the Health and Organize hubs, which simplified mode hides while empty) have
 * something to show. Through `addEntry`, so a seeded row can't drift from the type.
 */
function seedJournal(today: Date): void {
  const { addEntry } = useJournalStore.getState();
  const at = (back: number, hour: number) => {
    const d = subDays(today, back);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  // Tags are labels the person typed, and an entry can name who it is about
  // (people are seeded first, so they can be found by name).
  const gideon = usePersonStore.getState().people.find(p => p.name === 'Gideon');
  addEntry('journal', 'Deadline is close. Made a list of what is actually left and it is shorter than it felt.', at(10, 21), null, { tags: ['work'] });
  // The same day last year, so the Journal's "On this day" card has a page.
  const lastYear = subYears(today, 1);
  lastYear.setHours(20, 0, 0, 0);
  addEntry('journal', 'Cold walk after dinner. Trying to write something down every night this month.', lastYear);
  // Formatted, so the light Markdown the journal draws has something to show.
  addEntry('journal', '# Slow Saturday\nSlept in, then a **long** walk by the river.\n- Call Mom\n- Start the next book', at(4, 18));
  // A spoiler, hidden until it is tapped.
  addEntry('journal', 'Finished the book last night. The ending was ||the dog was the narrator all along|| and I did not see it coming.', at(2, 21));
  addEntry('journal', 'Good meeting this morning. Want to remember to thank Sam for covering on Friday.', at(1, 9), null, {
    tags: ['work'],
    personIds: gideon ? [gideon.id] : [],
  });
  // Two more on the same day, so the Journal shows a day written in snippets
  // (what the part-of-day reminders ask for) drawn as one page.
  addEntry('journal', 'Lunch outside for once. Got the report draft over to Priya.', at(1, 13));
  addEntry('journal', 'Quiet evening. Pasta, then an hour of the new book.', at(1, 20));
  addEntry('dream', 'Walking along a beach I did not recognize, looking for a train station.', at(15, 7));
  addEntry('dream', 'Missing a meeting I could not find the room for. Woke up twice.', at(9, 7), null, { tags: ['recurring'] });
  // Loose notes, which belong to no day's page: a lyric line and a title idea.
  addEntry('note', '# Highway song\nThe light turned green but I stayed right where I was\n- Title: "Second Exit"', at(3, 23), null, { tags: ['lyrics'] });
  addEntry('note', 'Idea: a song about a house that never gets finished.', at(6, 22), null, { tags: ['lyrics'] });
  // A note to your future self, sealed for three months (JournalEntry.openOn):
  // the Journal shows it only as "1 note for later", and its reminder waits in
  // Later for the day it opens.
  const note = addEntry('journal', 'Hello from October. Did the kitchen get finished, and was the white tile the right call?', undefined, dayKeyOf(addMonths(today, 3)));
  if (note) addSealedNoteReminder(note);
}

/**
 * Painkillers taken as needed — the half of the medication log that has no
 * task behind it, and the only way the frequency card has anything to draw.
 *
 * The scheduled half is already seeded by `seedRepeatedHealthTask` below,
 * which carries a medication and records a dose per completion. This is the
 * case that argument does not reach (see `docs/arch/mood-log.md`): nobody
 * schedules a painkiller, so without these the medication screen would show
 * only doses a task wrote and the feature would read as a duplicate of the
 * task list.
 *
 * Three of the days line up with the low patch in the seeded mood log, which
 * carries a Headache — reaching for something on a bad day is what an
 * as-needed medicine *is*, and a demo whose painkiller days fell randomly
 * would be showing the mechanism without showing the point of it.
 *
 * The dates are chosen so `frequencyTrend` will actually draw: it needs the
 * log to have been running for both of its fortnights, so the oldest dose sits
 * a month back rather than inside the earlier window. Deliberately a rise
 * rather than a clean sweep, for the reason the symptom/food seed keeps one
 * ordinary day in — a demo of a count that looks like a verdict is the thing
 * that read is written to avoid.
 */
/**
 * Coins and rewards, which are off by default and so otherwise read as a menu
 * row leading to a switch. Seeded with a balance, a shop that has one thing
 * you can afford and two you're saving for, and a history holding all three
 * kinds of entry: earnings, a miss, and a reward already claimed.
 */
function seedRewards(today: Date): void {
  useSettingsStore.getState().setRewardsEnabled(true);
  const rewards = useRewardStore.getState();
  // The cheap reward guards an avoid habit, so tapping that habit's shield
  // offers to claim the episode rather than counting a slip.
  const noShows = useTaskStore.getState().addTask({
    title: 'No shows unless claimed',
    notes: 'Linked to the episode reward. Logging a slip here claims it, or costs your coins up to its price if you can’t afford it.',
    category: 'Health',
    polarity: 'negative',
    effort: 1,
  });
  const episode = rewards.addReward('An episode of a show', 15, { guardsTaskId: noShows.id, glyph: '📺' });
  // Every optional field shows up once: a link and a note on takeout, and a
  // one-time reward. Takeout is also the goal, so the balance card has
  // progress to draw.
  const takeout = rewards.addReward('Takeout dinner', 120, {
    linkUrl: 'ubereats://',
    note: 'The Thai place on 5th. Get the pad see ew.',
    claimEveryDays: 7,
    glyph: '🍜',
  });
  rewards.addReward('A new book', 300, { oneTime: true, glyph: '📚' });
  // A dollar-priced reward with sales tax on it. The cost is the screen's to
  // reprice from the budget and rate below once there is a week of history.
  useSettingsStore.getState().setRewardWeeklyBudgetMinor(2500);
  useSettingsStore.getState().setRewardSalesTaxPercent(8.875);
  // Its food words make logging a croissant ask about it (FoodRewardPrompt).
  rewards.addReward('Coffee and a pastry', 400, { priceMinor: 650, taxable: true, glyph: '☕', foodWords: ['pastry', 'croissant', 'muffin'] });
  // Takeout is saved for with half of every coin set aside, so the balance
  // card shows savings beside spending money and the episode below is paid
  // from spending. Started a week back, before the earnings below, so they split.
  if (takeout) {
    useSettingsStore.getState().setRewardGoal(takeout.id, {
      rewardId: takeout.id,
      sharePct: 50,
      by: dayKeyOf(addDays(today, 21)),
      since: subDays(today, 7).toISOString(),
      deposit: 0,
    });
  }

  // A wish list feeding the screen: one item already priced as a reward, the
  // others waiting to be. Through the stores, like everything else here.
  // It is also the demo's list project (Project.list): counts instead of
  // progress, items with no category chip, and a Books section that is a
  // list because its project is, one item carrying the link it was found at.
  const { addTask, addExistingToProject } = useTaskStore.getState();
  const wishList = useProjectStore.getState().createProject('Wish list', { list: true });
  const wishes = ['Noise-canceling headphones', 'A cast iron pan', 'Concert tickets'].map(title => {
    const t = addTask({ title });
    addExistingToProject(t.id, wishList.id);
    return t;
  });
  const wishBooks = useTaskGroupStore.getState().createGroup('Books', null, wishList.id);
  addTask({ title: 'The Little Prince in Greek', projectId: wishList.id, groupId: wishBooks.id, linkUrl: 'https://example.com/little-prince-greek' }, undefined, { skipTitleRules: true, skipCategoryDefault: true });
  addTask({ title: 'Sibley Guide to Trees', projectId: wishList.id, groupId: wishBooks.id }, undefined, { skipTitleRules: true, skipCategoryDefault: true });
  useSettingsStore.getState().setRewardListProjectId(wishList.id);
  rewards.addReward(wishes[0].title, 400, { taskId: wishes[0].id });
  // Provenance ids for earlier days' completions; the rows they name are
  // history the seed doesn't otherwise lay down.
  const earned: [string, number, number][] = [
    ['Morning walk', 3, 6], ['Water the plants', 2, 6], ['Morning walk', 4, 5],
    ['Clean the bathroom', 5, 5], ['Morning walk', 4, 4], ['Call Mom', 2, 3],
    ['Morning walk', 4, 2], ['Write the quarterly report', 12, 2], ['Morning walk', 4, 1],
  ];
  earned.forEach(([title, amount, back], i) => {
    rewards.recordEarn(`demo-coin-${i}`, amount, title, setHours(subDays(today, back), 9 + i % 8).toISOString());
  });
  rewards.recordMiss('demo-coin-miss', 3, 'Stretch', setHours(subDays(today, 3), 21).toISOString());
  // A day paid to keep an undone task on the list ("Didn’t do it, keep it").
  const kept = useTaskStore.getState().tasks.find(t => t.title === 'Clear the gutters' && !t.completed);
  if (kept) {
    const at = setHours(subDays(today, 1), 8);
    rewards.recordKept(keptChargeId(kept.id, at, useSettingsStore.getState().dayResetTime), kept.id, 3, kept.title, at.toISOString(), at.toISOString());
  }
  // The hallway project was completed before rewards were on, so its tasks paid
  // nothing then. Pay them now through the store, then the bonus for finishing
  // the project, so the history shows a "Project complete" row.
  const hallway = useProjectStore.getState().projects.find(p => p.title === 'Repaint the hallway');
  if (hallway) {
    const hallwayTasks = useTaskStore.getState().tasks.filter(t => t.projectId === hallway.id && t.completed);
    hallwayTasks.forEach(t => rewards.recordEarn(t.id, coinsForCompletion(t, 0), t.title, setHours(subDays(today, 2), 10).toISOString()));
    payProjectBonus(hallway, hallwayTasks);
  }
  if (episode) rewards.claimReward(episode.id, setHours(subDays(today, 1), 20));

  // A bounty on the task the seed has already been putting off, posted after
  // its pushes so it starts at full value. Through postBounty, which holds the
  // slot limit, rather than a stamped count.
  const gutters = useTaskStore.getState().tasks.find(t => t.title === 'Clear the gutters' && !t.completed);
  if (gutters) useTaskStore.getState().postBounty(gutters.id);

  // An unlock: opened by the day's work rather than bought, with the walk
  // required on the days it's due, a timer, a code and a linked habit, so
  // every part of the card has something to show.
  const noGames = useTaskStore.getState().addTask({
    title: 'No games while it’s locked',
    category: 'Health',
    polarity: 'negative',
    effort: 1,
  });
  const walk = useTaskStore.getState().tasks.find(t => t.title === 'Morning walk' && !t.completed && !t.parentId);
  useUnlockStore.getState().addUnlock({
    title: 'Switch',
    glyph: '🎮',
    sharePct: 60,
    requiredTaskIds: walk ? [walk.id] : [],
    playMinutes: 120,
    freeOnWeekends: true,
    freeOnVacation: false,
    ignoreAfter: '20:30',
    // Ideas are things to think about, not work that should hold a game shut.
    ignoreList: { categories: ['Ideas'], stackIds: [], projectIds: [] },
    guardsTaskId: noGames.id,
    blockGroupId: 'default',
    pin: '4817',
  });
}

function seedAsNeededDoses(today: Date): void {
  const { addLog } = useMedicationStore.getState();
  // Oldest first. 30 back establishes that the log was running before the
  // comparison's earlier fortnight; 11/9/8 are the headache days.
  const takenOn = [30, 25, 22, 11, 9, 8, 3];
  for (const back of takenOn) {
    const dose = addLog({
      name: 'Ibuprofen',
      amount: 400,
      unit: 'mg',
      asNeeded: true,
      at: setHours(subDays(today, back), 15),
    });
    // The most recent dose has its check-in answered, so a dose row shows one.
    if (dose && back === 3) {
      const checkIns = useCheckInStore.getState();
      const asked = checkIns.add({
        sourceKind: 'medication',
        sourceId: dose.id,
        subject: 'Ibuprofen',
        about: 'headache',
        dueAt: setHours(subDays(today, back), 16).toISOString(),
        dayKey: dose.dayKey,
      });
      checkIns.answer(asked.id, 'better', setHours(subDays(today, back), 16));
    }
  }
  // A finished course, archived, so the Archived section on the Medications
  // screen has a row and "What you take" shows only what is still current.
  for (const back of [29, 28, 27]) {
    addLog({
      name: 'Amoxicillin',
      amount: 500,
      unit: 'mg',
      asNeeded: false,
      at: setHours(subDays(today, back), 9),
    });
  }
  useMedicationStore.getState().archiveMedication('Amoxicillin');
  // A medication added by name before its first dose, so the list shows one with none recorded.
  useMedicationStore.getState().addMedication('Allergy tablets');

  // A limit and a supply on the ibuprofen, so its row says where it stands
  // and its page has both cards filled in. Through the store's own actions,
  // which stamp the supply's count as of now, so the doses above (all in the
  // past) leave it at the number typed here.
  const meds = useMedicationStore.getState();
  meds.setLimit('Ibuprofen', { minHours: 6, maxPer24h: 3, notify: false, maxAmount24h: { amount: 1200, unit: 'mg' }, maxDose: { amount: 400, unit: 'mg' } });
  // Two usual strengths, so the dose sheet shows quick picks and the page shows a default.
  meds.setUsualDoses('Ibuprofen', [{ amount: 400, unit: 'mg' }, { amount: 200, unit: 'mg' }]);
  // What a label would say, so the Instructions card on its page and the line in the dose sheet are filled in.
  meds.setInstructions('Ibuprofen', 'Take 1 or 2 tablets by mouth every 6 hours as needed for pain, with food.');
  meds.setSupply('Ibuprofen', { count: 9, unit: 'dose', refillCount: 24, reorderAt: 3 });

  // A multivitamin with its label typed in, and a few days of doses, so the
  // Nutrients card on its page is filled in and the food log has vitamins and
  // minerals in it. The doses go through `addLog` like the rest, which writes
  // each one's food log entry; the effects are installed first because in the
  // app that happens at launch, and a seed running before it would otherwise
  // leave a panel that adds nothing.
  installSupplementDoseEffects();
  meds.setSupplementPanel('Multivitamin', {
    servingAmount: 1,
    servingUnit: 'tablet',
    amounts: {
      vitaminAMcg: 900, vitaminCMg: 90, vitaminDMcg: 25, vitaminEMg: 13.5, vitaminKMcg: 80,
      thiaminMg: 1.2, riboflavinMg: 1.3, niacinMg: 16, vitaminB6Mg: 1.7, folateMcg: 400,
      vitaminB12Mcg: 2.4, calciumMg: 200, magnesiumMg: 50, zincMg: 11, seleniumMcg: 55,
    },
  });
  // Taken every day, so its page shows the days and whether today's is done.
  meds.setSchedule('Multivitamin', { kind: 'interval', everyDays: 1 });
  for (const back of [4, 3, 2, 1]) {
    addLog({
      name: 'Multivitamin',
      amount: 1,
      unit: 'tablet',
      asNeeded: false,
      at: setHours(subDays(today, back), 8),
    });
  }

  // A supplement whose label lists only herbs and an amino acid: no nutrient
  // for the food log, so its doses show the ingredients on the page instead.
  meds.setSupplementPanel('Stress Relief', {
    servingAmount: 1,
    servingUnit: 'capsule',
    amounts: {},
    others: [
      { name: 'Saffron extract', amount: 28, unit: 'mg' },
      { name: 'Ashwagandha extract', amount: 80, unit: 'mg' },
      { name: 'L-theanine', amount: 200, unit: 'mg' },
    ],
  });
  for (const back of [2, 1]) {
    addLog({
      name: 'Stress Relief',
      amount: 1,
      unit: 'capsule',
      asNeeded: false,
      at: setHours(subDays(today, back), 8),
    });
  }

  // Something started a few days ago with no milestone for it, so the
  // Medications screen shows its "mark the day you started" offer.
  for (const back of [5, 3, 1]) {
    addLog({
      name: 'Melatonin',
      amount: 3,
      unit: 'mg',
      asNeeded: true,
      at: setHours(subDays(today, back), 22),
    });
  }
}

/**
 * A daily task finished on most of the logged days and missed on a few, so the
 * Mood screen's "mood and your repeating tasks" card has a row to draw.
 *
 * This is the app's answer to medication tracking (see `taskMoodContrasts`) and
 * it is invisible until something has actually been repeated across the days
 * the mood log covers — the exact case the demo seed exists for, since a
 * capability with no row in the seed reads as one the app does not have.
 *
 * Driven by `completeTask` rather than by writing rows, like everything else
 * here: each completion spawns the next occurrence and stamps it with the
 * `previousOccurrenceId` that `taskIdentityKey` walks to collapse the run back
 * into one label, which is precisely the mechanism under test. Only the
 * timestamp is written afterwards, because `completeTask` stamps "now" and
 * takes no date. The occurrence left standing at the end is a live daily task,
 * which is what a real one of these looks like.
 *
 * The gaps are deliberate: a row needs `MIN_CONTRAST_DAYS` days on *both* sides,
 * so a task finished every single day would have no "without" to compare
 * against and no row would appear at all.
 */
function seedRepeatedHealthTask(today: Date): void {
  const { addTask, updateTask, completeTask } = useTaskStore.getState();
  // Oldest first. The four missing days (11 through 8 back) are the low patch
  // in the seeded mood log, which is what gives the contrast two sides.
  const takenOn = [17, 16, 15, 14, 13, 12, 7, 6, 5, 4, 3, 2, 1];

  // The medication knows what it usually takes and what a capsule holds, so
  // the task below has no amount of its own and still records "1 capsule
  // (125 mcg)". Set before the first completion, since each dose is stamped
  // with the strength as it is recorded.
  const meds = useMedicationStore.getState();
  meds.setUsualDoses('Vitamin D', [{ amount: 1, unit: 'capsule' }]);
  meds.setStrength('Vitamin D', { amount: 125, unit: 'mcg' });

  let occurrence = addTask({
    title: 'Take the vitamin D',
    category: 'Health',
    effort: 1,
    recurrenceType: 'daily',
    // Seeded so the task->dose hook is visible rather than theoretical: each
    // completion below records a dose, which is the whole of how a scheduled
    // medication is meant to be logged here (see docs/arch/mood-log.md). A
    // demo with only hand-logged doses would read as an app where the tablets
    // have to be entered twice, which is the thing the feature avoids.
    // No amount on the task: it records the medication's usual amount, one
    // capsule, which the strength set above reads as 125 mcg.
    medicationName: 'Vitamin D',
  });
  for (const back of takenOn) {
    const day = subDays(today, back);
    const completedId = occurrence.id;
    // Dated onto the day before it is ticked, because `completeTask` refuses a
    // recurring occurrence that isn't due yet (`isRecurrenceNotYetDue`) — the
    // successor it spawns lands on tomorrow, so a loop that only back-dated the
    // *completion* would stop after one step.
    updateTask(completedId, { dueDate: day.toISOString() });
    completeTask(completedId, { completedAt: setHours(day, 8).toISOString() });
    const next = useTaskStore.getState().tasks
      .find(t => t.previousOccurrenceId === completedId && !t.completed);
    // Nothing spawned means the chain ended early, which would leave the loop
    // completing one row over and over. Stop rather than seed a lie.
    if (!next) return;
    occurrence = next;
  }
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/**
 * One template, with two blanks and three questions in it.
 *
 * The blanks are half the reason this exists: `{destination}` is asked for once
 * in the apply sheet and lands in three item titles, and `{run}` inlines the
 * name given to the run itself.
 *
 * The questions are the other half, and they're the same argument one layer up
 * — a template that asks nothing looks exactly like an app that can't ask. So
 * this one asks all three kinds: `{nights}` reads itself off the two anchor
 * dates and counts the shirts (and, halved, the jeans), "What kind of trip?"
 * decides whether the laptop arrives ticked, and "Who's coming?" is the
 * `'people'` kind (#2090) — answered by nobody here, same as the other two are
 * never actually run from this seed. All three are invisible anywhere until a
 * template declares one.
 */
function seedTemplates(): void {
  const { addTemplate, addItem, addQuestion } = useTemplateStore.getState();
  const template = addTemplate('Trip prep');
  // Its two anchors are days away from home, so a run of it fills in the
  // project's away span rather than reading its return date as a deadline.
  // Nominated, never inferred from the nights question below — see
  // TaskTemplate.anchorsAreAway.
  useTemplateStore.getState().setTemplateAnchorsAreAway(template.id, true);
  useTemplateStore.getState().setTemplateContainer(template.id, 'project');
  // Referenced by the item titles below rather than by an item field, so its
  // id is never needed here.
  addQuestion(template.id, {
    prompt: 'How many nights?',
    name: 'nights',
    kind: 'number',
    fromDates: 'nights',
  });
  const tripType = addQuestion(template.id, {
    prompt: 'What kind of trip?',
    name: 'trip type',
    kind: 'choice',
    options: ['Vacation', 'Work', 'Outdoors'],
    // A trip can be a work trip and an outdoors one at once.
    multiple: true,
  })!;
  // Asks for the destination's forecast under it, so what the weather will be
  // is on screen where it's answered. It conditions nothing: the forecast only
  // states, and the answer stays the person's.
  addQuestion(template.id, {
    prompt: "What’s the weather like?",
    name: 'weather',
    kind: 'choice',
    options: ['Mild', 'Warm', 'Cold', 'Rainy'],
    multiple: true,
    showForecast: true,
  });
  // No options, no name, no default to seed — a 'people' question has none of
  // those, its answer set is read live off the People screen at apply time.
  addQuestion(template.id, { prompt: "Who’s coming?", kind: 'people' });
  // Minted here so the flights item can wait on it.
  const pickDatesId = generateId();
  const ITEMS: Partial<TemplateItem>[] = [
    // The decision item: applying the template produces a task that asks for
    // the dates when it's ticked, rather than one someone has to convert to a
    // decision by hand every trip.
    { id: pickDatesId, title: 'Pick dates for {destination}', dueOffsetDays: -28, deliverableKind: 'dateRange', deliverableSetsAway: true },
    { title: 'Put in for PTO for {run}', category: 'Work', dueOffsetDays: -21, priority: 3 },
    // The one item that waits on another, so "Waits on" isn't empty on every
    // item in the demo: no flights before there are dates.
    { title: 'Book flights to {destination}', dueOffsetDays: -14, priority: 4, effort: 2, blockedByItemIds: [pickDatesId] },
    { title: 'Somewhere to stay in {destination}', dueOffsetDays: -14, effort: 2 },
    {
      title: 'Pack for {destination}',
      dueOffsetDays: -1,
      category: 'Home',
      subtasks: [
        { id: generateId(), title: 'Passport' },
        { id: generateId(), title: 'Chargers' },
        { id: generateId(), title: 'Meds' },
      ],
    },
    // One subtask per medicine in the medication log, read on the day the
    // template runs rather than typed in, so it can't go stale.
    { title: 'Bring medicines', dueOffsetDays: -1, category: 'Home', medicationChecklist: true },
    // A count off the dates, and the same count halved — one shirt a day, one
    // pair of jeans per two.
    { title: 'Pack {nights} shirts', dueOffsetDays: -1, category: 'Home' },
    // Its own text for a work trip: slacks instead, capped, since a long
    // trip doesn't need more than three pairs.
    {
      title: 'Pack {nights / 2} pairs of jeans',
      dueOffsetDays: -1,
      category: 'Home',
      variants: [{ questionId: tripType.id, answer: 'Work', title: 'Pack {nights / 2 max 3} pairs of slacks' }],
    },
    // And the conditioned one: ticked for a work trip, left off for a vacation.
    {
      title: 'Pack laptop and charger',
      dueOffsetDays: -1,
      category: 'Home',
      conditions: [{ questionId: tripType.id, values: ['Work'] }],
    },
    // Weather gear: starts checked when the destination forecast has that
    // weather, and when there is no forecast to check; unchecked only when a
    // forecast that covers the whole trip has none. The row says why.
    { title: 'Pack an umbrella', dueOffsetDays: -1, category: 'Home', weatherGear: 'rainy' },
    { title: 'Pack a warm coat', dueOffsetDays: -1, category: 'Home', weatherGear: 'cold' },
    // Anchored to the end date instead, and optional — the two item settings
    // that are otherwise only described in the editor's own hints.
    { title: 'Unpack and start a load of laundry', anchor: 'end', dueOffsetDays: 1, optional: true },
  ];
  ITEMS.forEach(item => addItem(template.id, item));

  // A second template, and the only one that carries a schedule (#1781). A
  // template that applies itself is invisible until one does — the Applies
  // itself row reads "Never" on every other template in the app, which is
  // exactly what a capability nobody has switched on looks like.
  //
  // Its *run* isn't seeded, and can't be: the only thing that could stamp a
  // period key without also firing is checkScheduledTemplates, and the demo
  // database is swapped in by useTaskStore.initialize rather than by the launch sequence
  // that calls it. So this one fires for real the next time the app comes to
  // the foreground, which is the honest demonstration anyway.
  const reset = addTemplate('Sunday reset');
  const RESET_ITEMS: Partial<TemplateItem>[] = [
    { title: 'Sheets and towels', category: 'Home', dueOffsetDays: 0, effort: 2 },
    { title: 'Take the trash out', category: 'Home', dueOffsetDays: 0, timeSegments: ['evening'] },
    { title: 'Plan the week', category: 'Work', dueOffsetDays: 0, priority: 3 },
    { title: 'Water the plants', category: 'Home', dueOffsetDays: 0, optional: true },
    // The one template item with a location, so the editor's Location row
    // isn't empty on every item in the demo.
    // And the one with a phone number, for the same reason.
    { title: 'Drop off dry cleaning', category: 'Home', dueOffsetDays: 0, optional: true, location: 'Main Street Cleaners', phoneNumber: '(555) 010-0142' },
    // A counted target, so the editor's Target row has something in it.
    { title: 'Go for a run', category: 'Home', dueOffsetDays: 0, targetCount: 3, quotaPeriod: 'week', targetUnit: 'runs' },
  ];
  RESET_ITEMS.forEach(item => addItem(reset.id, item));
  useTemplateStore.getState().setTemplateContainer(reset.id, 'stack');

  // A taper: one daily task whose chain steps each record their own dose,
  // moving one step a day ("Next step: on the next repeat") and ending after
  // the last one (the repeat count). Nothing else in the app shows that a
  // chain step can carry a dose, so without this the way to schedule a taper
  // is a thing nobody would find.
  const taper = addTemplate('Prednisone taper');
  const TAPER_DOSES = [40, 40, 40, 30, 30, 30, 20, 20, 20, 10, 10, 10];
  addItem(taper.id, {
    title: 'Take prednisone',
    category: 'Health',
    dueOffsetDays: 0,
    recurrenceType: 'daily',
    recurrenceCount: TAPER_DOSES.length,
    chainEnabled: true,
    chainStepOnSchedule: true,
    chainItems: TAPER_DOSES.map(mg => ({
      id: generateId(),
      title: `Prednisone ${mg} mg`,
      estimatedMinutes: null,
      medicationName: 'Prednisone',
      medicationAmount: mg,
      medicationUnit: 'mg',
    })),
  });
  useTemplateStore.getState().setSchedule(reset.id, {
    frequency: 'weekly',
    weekday: 0,
    monthDay: 1,
    month: 1,
    time: '09:00',
    anchorSpanDays: null,
  });
}

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

/** The recipe ids the plan and the fridge below need to point at. */
interface DemoRecipes {
  mash: string;
  roasties: string;
  salad: string;
  oats: string;
  sandwich: string;
  soup: string;
  stirFry: string;
  salmon: string;
  steak: string;
  cake: string;
  tea: string;
  snacks: string;
  bowl: string;
}

/**
 * addRecipe refuses a name the box already holds. Every name below is distinct
 * and the demo database is wiped before seeding, so the fallback is
 * unreachable — it's there so a duplicate introduced later degrades to a
 * shared recipe rather than throwing out of enterDemoMode.
 */
function newRecipe(name: string): Recipe {
  const created = useRecipeStore.getState().addRecipe(name);
  if (created) return created;
  return recipeInBook(useRecipeStore.getState().recipes, name, null)!;
}

/** An ingredient row's id, by the name it was parsed down to. Null if the line didn't take. */
function ingredientIdNamed(recipeId: string, name: string): string | null {
  const key = groceryNameKey(name);
  return (
    useRecipeStore.getState().recipeById(recipeId)?.ingredients.find(i => i.nameKey === key)?.id ??
    null
  );
}

/** A component *link's* id (not the recipe it points at) — what recipeChoices names. */
function componentIdFor(parentId: string, childRecipeId: string): string | null {
  return (
    useRecipeStore.getState().recipeById(parentId)?.components.find(c => c.recipeId === childRecipeId)
      ?.id ?? null
  );
}

/**
 * The recipe box. Deliberately covers every RecipeMealType, since the box
 * groups by it and a missing type reads as a missing section, and one instance
 * of each of the features that are otherwise invisible: components (shared and
 * either/or), ingredient alternatives, sections, prep tasks, both duration
 * fields, a hand-set step timer length, a paused step timer (nothing in the
 * seed starts a clock), cook history, all three attribution shapes, and the Up Next
 * shelf (two recipes neither cooked nor voted on yet, in a hand-picked order
 * rather than creation order — so the shelf reads as deliberately ordered,
 * not just "whatever was added last").
 */
function seedRecipes(): DemoRecipes {
  const {
    addBlank,
    addIngredient,
    addIngredientsFromText,
    updateIngredient,
    addEmptySection,
    addComponent,
    setComponentAmountUsed,
    addPrepTask,
    updatePrepTask,
    setMealType,
    setVote,
    setUpNext,
    reorderUpNextRecipes,
    setTags,
    setNotes,
    setServings,
    setRecipeYield,
    setSourceUrl,
    setAuthor,
    setSource,
    setSourceType,
    setSourcePage,
    linkNewCookbook,
    ensureCookbook,
    setEstimatedMinutes,
    setPrepMinutes,
    setLeftoverKeepDays,
    setOvenTemp,
    setCookedWeight,
    markCooked,
    addStep,
    setStepTimerSeconds,
    setStepNote,
    setStepOnlyWhen,
  } = useRecipeStore.getState();

  // --- Sides, first: the two dinners below reference them as components ----
  const mash = newRecipe('Mashed potatoes');
  addIngredientsFromText(
    mash.id,
    ['2 lb potatoes, peeled and quartered', '4 tbsp butter', '1/2 cup milk', '1 tsp salt'].join('\n')
  );
  setMealType(mash.id, 'side');
  setServings(mash.id, 4);
  setEstimatedMinutes(mash.id, 25);
  setPrepMinutes(mash.id, 10);
  // Keeps longer than the standard three days, so the tub of mash in the fridge
  // below is on the window its own recipe asked for. The salmon takes the other
  // end of the dial — a dish can say either.
  setLeftoverKeepDays(mash.id, 5);
  // The per-line exception to a standing swap (#1571). Milk → oat milk is
  // marked "always use this instead" further down, so every seeded recipe
  // calling for milk reads and shops as oat milk — except this one line, which
  // is exactly what RecipeIngredient.noSwap is for. Seeded because the escape
  // hatch is otherwise a toggle nobody ever sees: with it, the same rule
  // visibly reaches Overnight oats and visibly doesn't reach the mash.
  const mashMilk = ingredientIdNamed(mash.id, 'milk');
  if (mashMilk) updateIngredient(mash.id, mashMilk, { noSwap: true });
  // A component with a written method, so cook mode on the steak below reads
  // the meal's own steps and then these under a "Mashed potatoes" heading —
  // which is the only way the attribution half of that screen is visible at all.
  [
    'Cover the potatoes with cold salted water and bring to a boil.',
    'Simmer for 20 minutes, until a knife slides in with no resistance.',
    'Drain well, then mash with the butter and milk and season.',
  ].forEach(text => addStep(mash.id, text));

  const roasties = newRecipe('Roast potatoes');
  addIngredientsFromText(
    roasties.id,
    // The oil line is the demo's example of a "such as" clause — the offer
    // to declare avocado oil a kind of neutral oil (RecipeIngredient.example,
    // see splitExample / itemVarieties.ts) is only visible from inside this
    // one ingredient's sheet, so it has to be seeded deliberately or the
    // badge reads as a feature the app doesn't have.
    [
      '2 lb potatoes, peeled and halved',
      '3 tbsp neutral oil, such as avocado oil',
      '1 bunch rosemary',
      '1 tsp salt',
    ].join('\n')
  );
  setMealType(roasties.id, 'side');
  setServings(roasties.id, 4);
  setEstimatedMinutes(roasties.id, 45);
  // One recipe written in each unit, so cook mode's Preheat oven line shows both
  // the plain case and a converted one. See Recipe.ovenTemp.
  setOvenTemp(roasties.id, 425, 'F');

  const salad = newRecipe('Simple green salad');
  addIngredientsFromText(
    salad.id,
    ['1 head lettuce', '1 shallot, thinly sliced', '1 lemon for the dressing', '3 tbsp olive oil'].join('\n')
  );
  setMealType(salad.id, 'side');
  setServings(salad.id, 4);
  setEstimatedMinutes(salad.id, 10);
  // A real "vegetarian" tag alongside the flavour/occasion ones above, so the
  // excluded-tags picker (#1693) has something a household would actually
  // exclude on, not just cooking-style labels.
  setTags(salad.id, ['vegetarian']);

  // A fourth side, paired with an ingredient rather than another component —
  // see the cross-type choice group added to the stir-fry below (the note on
  // resolveGroupWinners in recipeComponents.ts).
  const steamedRice = newRecipe('Steamed rice');
  addIngredientsFromText(steamedRice.id, ['1 cup rice', '2 cups water', '1/2 tsp salt'].join('\n'));
  setMealType(steamedRice.id, 'side');
  setServings(steamedRice.id, 4);
  setEstimatedMinutes(steamedRice.id, 20);
  [
    'Rinse the rice until the water runs clear.',
    'Bring the water and salt to a boil, stir in the rice, cover and simmer 18 minutes.',
    'Rest off the heat for 5 minutes, then fluff with a fork.',
  ].forEach(text => addStep(steamedRice.id, text));

  const salsaVerde = newRecipe('Salsa verde');
  addIngredientsFromText(
    salsaVerde.id,
    ['6 tomatillos, husked', '1 jalapeno', '1/2 white onion', '1 bunch cilantro', '1 clove garlic'].join('\n')
  );
  setMealType(salsaVerde.id, 'condiment');
  setRecipeYield(salsaVerde.id, '2 cups');
  setEstimatedMinutes(salsaVerde.id, 15);

  // --- Breakfast, lunch, snack, dessert, beverage --------------------------
  const oats = newRecipe('Overnight oats');
  addIngredientsFromText(
    oats.id,
    // The yogurt line is the demo's example of a *suggested* catalog match:
    // the catalog says Greek yogurt, the recipe says yogurt, and the row's
    // "Greek yogurt?" pill is the only place that state is visible. It used to
    // fall out of the seed for free from a plural ("chicken breasts" against
    // Chicken breast), which the catalog now resolves to one row of its own
    // accord — so a near-miss the app still can't settle has to be seeded
    // deliberately or the badge reads as a feature the app doesn't have.
    ['1 cup rolled oats', '1 cup milk', '1/2 cup yogurt', '1 tbsp honey', '1/2 cup blueberries'].join('\n')
  );
  setMealType(oats.id, 'breakfast');
  setTags(oats.id, ['make ahead']);
  setNotes(oats.id, 'Assembles in about five minutes the night before. Keeps three days in a jar.');
  setServings(oats.id, 2);
  setPrepMinutes(oats.id, 10);
  setVote(oats.id, 'liked');
  // The standing swap said in the method rather than only in the ingredient
  // list: this recipe's milk line reads as oat milk, and step one names milk,
  // so it is the one place the inline annotation's substitution half is visible
  // (see stepIngredients.ts). Step one is also where the shorter-name rule
  // shows: the line is called "rolled oats" and the step says "the oats", which
  // is how a method actually reads. The notes above stop rendering as the
  // method now that there are steps, which is the trade: the fallback itself is
  // still on show, on the steak below that has no steps at all.
  [
    'Stir the oats into the milk and leave the jar overnight.',
    'In the morning, fold in the yogurt and honey.',
    'Top with the blueberries.',
  ].forEach(text => addStep(oats.id, text));

  const sandwich = newRecipe('Turkey and avocado sandwich');
  addIngredientsFromText(
    sandwich.id,
    ['2 slices sourdough', '4 slices turkey', '1 avocado', '1 tbsp mayonnaise', '1 cup spinach'].join('\n')
  );
  setMealType(sandwich.id, 'lunch');
  setTags(sandwich.id, ['quick', 'no cook']);
  setServings(sandwich.id, 1);
  setEstimatedMinutes(sandwich.id, 10);

  const snacks = newRecipe('Hummus snack plate');
  addIngredientsFromText(
    snacks.id,
    ['1 cup hummus', '1 cucumber, sliced', '2 carrots, cut into sticks', '1 pita bread'].join('\n')
  );
  setMealType(snacks.id, 'snack');
  setTags(snacks.id, ['no cook', 'vegetarian']);
  setServings(snacks.id, 2);

  const cake = newRecipe('Carrot cake with cream cheese frosting');
  addIngredientsFromText(
    cake.id,
    // The one recipe written in metric, and it's the one copied out of a
    // British cookbook — which is also how a real library ends up mixed. It's
    // what the Units setting has to convert *from* when it's set to US; every
    // other recipe here covers the other direction.
    [
      '250 g flour',
      '3 carrots, grated',
      '200 g brown sugar',
      '3 eggs',
      '1 tsp cinnamon',
      '225 g cream cheese',
      '115 g butter',
      '400 g sugar',
    ].join('\n')
  );
  setMealType(cake.id, 'dessert');
  setTags(cake.id, ['baking', 'make ahead']);
  // Sections — a label on the flat ingredient list, not a nested type.
  ([
    ['flour', 'For the cake'],
    ['carrots', 'For the cake'],
    ['brown sugar', 'For the cake'],
    ['eggs', 'For the cake'],
    ['cinnamon', 'For the cake'],
    ['cream cheese', 'For the frosting'],
    ['butter', 'For the frosting'],
    ['sugar', 'For the frosting'],
  ] as const).forEach(([name, section]) => {
    const id = ingredientIdNamed(cake.id, name);
    if (id) updateIngredient(cake.id, id, { section });
  });
  // Nobody's decided on a garnish yet — a heading declared ahead of anything
  // filed under it (Recipe.emptySections), so it shows up on the recipe with
  // nothing under it until something is.
  addEmptySection(cake.id, 'For serving');
  // A method on the one recipe here that has sections, because cook mode's
  // ingredient panel is where those headings now do their work (it reads the
  // recipe's own sections, not just a component's name) — and a recipe with
  // no steps and no notes has no cook mode to open. It carries the inline
  // amounts too (stepIngredients.ts), and this is the recipe that shows the one
  // rule a single ingredient list can't: it holds "brown sugar" and "sugar" as
  // separate lines, so the frosting step's plain "sugar" has to go to the line
  // actually called that rather than to the alias the other one offers.
  //
  // The method is filed under the same two headings the ingredients already
  // use (RecipeStep.section) — this is the one recipe in the box showing that
  // a method can be grouped the same way a shopping list is, not a second
  // feature to demonstrate on its own.
  ([
    ['Heat the oven to 180°C and line a 9-inch cake pan.', 'For the cake'],
    ['Whisk the eggs with the brown sugar, then fold in the flour, cinnamon and grated carrot.', 'For the cake'],
    ['Bake for 35 minutes, until a skewer comes out clean.', 'For the cake'],
    ['Beat the cream cheese, butter and sugar together while the cake cools.', 'For the frosting'],
    ['Frost the cake once it is completely cool.', 'For the frosting'],
  ] as const).forEach(([text, section]) => addStep(cake.id, text, section));
  setRecipeYield(cake.id, '1 9-inch cake');
  setServings(cake.id, 12);
  setEstimatedMinutes(cake.id, 45);
  setPrepMinutes(cake.id, 30);
  setOvenTemp(cake.id, 180, 'C');
  // The cookbook attribution shape — the only one a page number means anything
  // for. It's a real Cookbook row rather than two strings, which is invisible
  // on one recipe and the whole point on two: the shortbread below is the same
  // book, so a shelf with one "Sweet" on it is what the box actually holds.
  setSourcePage(cake.id, '148');
  linkNewCookbook(cake.id, 'Sweet', 'Yotam Ottolenghi');

  // The second recipe out of that book, which is what makes the shelf legible:
  // correcting the title or the author here corrects both.
  const shortbread = newRecipe('Brown sugar shortbread');
  addIngredientsFromText(
    shortbread.id,
    ['250g butter', '100g brown sugar', '300g flour', '1 tsp flaky salt'].join('\n')
  );
  setMealType(shortbread.id, 'dessert');
  setRecipeYield(shortbread.id, '24 pieces');
  setEstimatedMinutes(shortbread.id, 40);
  setSourcePage(shortbread.id, '52');
  linkNewCookbook(shortbread.id, 'Sweet', 'Yotam Ottolenghi');

  // A second shortbread of the same name from a different book. A name is
  // unique per book rather than across the box, so the two sit side by side,
  // told apart by the book in each row's subtitle.
  const dessertPerson = ensureCookbook('Dessert Person', 'Claire Saffitz');
  const otherShortbread = dessertPerson
    ? useRecipeStore.getState().addRecipe('Brown sugar shortbread', dessertPerson.id)
    : null;
  if (otherShortbread) {
    addIngredientsFromText(
      otherShortbread.id,
      ['225g butter', '110g dark brown sugar', '280g flour', '1/2 tsp salt', 'demerara sugar, for rolling'].join('\n')
    );
    setMealType(otherShortbread.id, 'dessert');
    setRecipeYield(otherShortbread.id, '16 cookies');
    setSourcePage(otherShortbread.id, '76');
  }

  const tea = newRecipe('Iced mint tea');
  addIngredientsFromText(tea.id, ['4 tea bags', '1 bunch mint', '2 lemons', '1/4 cup honey'].join('\n'));
  setMealType(tea.id, 'beverage');
  setRecipeYield(tea.id, '2 quarts');
  setEstimatedMinutes(tea.id, 10);
  // A serving suggestion, not something the pitcher needs — the escape hatch
  // from "everything on the recipe is something to buy" (RecipeIngredient.optional).
  // Also excluded from the recipe's own nutrition total: a few sprigs on top
  // of a garnish don't move the figures, and that's a fact about this line in
  // this dish rather than about mint itself (RecipeIngredient.excludeFromNutrition).
  // Seeded because both are otherwise invisible: without one, every reader —
  // both add-to-list sheets, the recipe page's nutrition sheet — reads exactly
  // as it did before the fields existed.
  const mintSprigs = addIngredient(tea.id, 'Mint sprigs');
  if (mintSprigs) {
    updateIngredient(tea.id, mintSprigs.id, { purpose: 'garnish', optional: true, excludeFromNutrition: true });
  }
  // A staple you'd already have, at a stated amount — stays on the recipe (and
  // in Cook Mode) but never on a shopping list (RecipeIngredient.
  // excludeFromShoppingList). Seeded for the same reason mint sprigs is above:
  // without one, every reader that skips this flag — the two add-to-list
  // sheets, the recipe page's own row — reads exactly as it did before the
  // field existed.
  const teaWater = addIngredient(tea.id, 'Water');
  if (teaWater) {
    updateIngredient(tea.id, teaWater.id, { quantity: '4 cups', excludeFromShoppingList: true });
  }

  // --- Dinners -------------------------------------------------------------
  const stirFry = newRecipe('Weeknight chicken stir-fry');
  addIngredientsFromText(
    stirFry.id,
    [
      '2 chicken breasts',
      '1 red bell pepper',
      '2 tbsp soy sauce',
      '2 cloves garlic, peeled and sliced',
      '2 cups rice',
      '1 serrano chile',
      '1 jalapeno',
      // Left as one line on purpose: the row offers to split it into two.
      'salt and pepper to taste',
    ].join('\n')
  );
  setMealType(stirFry.id, 'dinner');
  // Two recipes share "weeknight" so the box's tag filter has something to
  // actually narrow, and one carries a second tag so combining two chips has a
  // visible effect.
  setTags(stirFry.id, ['weeknight', 'quick']);
  // Either/or ingredients — two rows sharing a group, never one line reading
  // "serrano or jalapeño" (see RecipeIngredient.choiceGroup).
  ['serrano chile', 'jalapeno'].forEach(name => {
    const id = ingredientIdNamed(stirFry.id, name);
    if (id) updateIngredient(stirFry.id, id, { choiceGroup: 'Chile' });
  });
  // A choice group crossing the two lists: "rice" is what the recipe already
  // buys, and the Steamed rice component is the alternative — cook the side
  // instead of picking up the pre-cooked bag. Ingredients resolve before
  // components when nothing's chosen (see recipeComponents.ts), so adding
  // this never changes what stirFry shops for on its own.
  const riceId = ingredientIdNamed(stirFry.id, 'rice');
  if (riceId) updateIngredient(stirFry.id, riceId, { choiceGroup: 'Rice' });
  addComponent(stirFry.id, steamedRice.id, 'Rice');
  setServings(stirFry.id, 4, 6);
  setEstimatedMinutes(stirFry.id, 20);
  setPrepMinutes(stirFry.id, 15);
  setSourceType(stirFry.id, 'homeRecipe');
  const marinate = addPrepTask(stirFry.id, 'Slice the chicken and marinate');
  if (marinate) updatePrepTask(stirFry.id, marinate.id, { offsetDays: 0, reminderOffsetMinutes: 60 });
  // A written-out method (Recipe.steps), on the one recipe that's mid-cook
  // below, so cook mode opens here with a step timer waiting.
  [
    'Slice the chicken thin and toss it with the soy sauce.',
    'Get the pan as hot as it goes, then sear the chicken in one layer.',
    'Add the pepper, garlic and chile and stir-fry for two minutes.',
  ].forEach(text => addStep(stirFry.id, text));
  // A step that belongs to one side of the Chile either/or (RecipeStep.onlyWhen):
  // it shows in cook mode only when the jalapeno is the pick, and reads dimmed
  // with an "Only with jalapeno" caption on the recipe page while the serrano is.
  // Placed after the indexed steps above, which later seed code reads by position.
  const jalapenoStep = addStep(stirFry.id, 'Halve and seed the jalapeno before it goes in the pan.');
  const jalapenoId = ingredientIdNamed(stirFry.id, 'jalapeno');
  if (jalapenoStep && jalapenoId) setStepOnlyWhen(stirFry.id, jalapenoStep.id, [jalapenoId]);
  addStep(stirFry.id, 'Serve over the rice.');
  // A hand-set timer length on the one step here whose sentence gives no time
  // — the case RecipeStep.timerSeconds exists for. Every other step in the box
  // is read straight out of its own text ("Simmer for 20 minutes", "stir-fry
  // for two minutes"), which is what makes the field's own case invisible
  // without this.
  const searStep = useRecipeStore.getState().recipeById(stirFry.id)?.steps[1];
  if (searStep) setStepTimerSeconds(stirFry.id, searStep.id, 4 * 60);
  // A note kept on a step from a previous cooking — what cook mode's "ask about
  // this step" leaves behind when an answer is worth keeping. The asking itself
  // needs an API key nobody hands a demo phone, and the note is the half that
  // outlives it, so without a seeded one that whole exchange reads as absent
  // rather than as unused.
  if (searStep) {
    setStepNote(
      stirFry.id,
      searStep.id,
      'Dry the chicken first and leave it alone for a minute. Crowding the pan steams it.',
    );
  }
  // Cooked often enough to have a history worth reading.
  [0, 1, 2, 3, 4].forEach(() => markCooked(stirFry.id));
  // No cook timer is started here: entering demo mode must not start a clock on
  // its own, and a recipe timer paused at zero reads the same as an idle one.
  // One step timer is seeded, paused, on the step that names two minutes. Cook
  // mode's footer stack and the row's own Resume/+1m/Again are invisible with
  // an empty stack, so the screen would read as one that can't hold a step
  // timer at all. Paused, it shows the row without counting down or alarming.
  const stirFryStep = useRecipeStore.getState().recipeById(stirFry.id)?.steps[2];
  if (stirFryStep) {
    const stepTimer = useStepTimerStore.getState().start({
      recipeId: stirFry.id,
      recipeName: stirFry.name,
      stepId: stirFryStep.id,
      stepLabel: 'Step 3 of 4',
      // The words the footer row goes by, read the way cook mode reads them.
      stepExcerpt: stepTimerExcerpt(stirFryStep.text, stepDurationOffers(stirFryStep)[0]?.start ?? 0),
      durationSeconds: 2 * 60,
    });
    if (stepTimer) useStepTimerStore.getState().pause(stepTimer.id);
  }

  const salmon = newRecipe('Lemon garlic salmon');
  addIngredientsFromText(
    salmon.id,
    ['2 salmon fillets', '1 lemon', '2 cloves garlic', '2 tbsp butter', '1 bunch asparagus'].join('\n')
  );
  setMealType(salmon.id, 'dinner');
  setTags(salmon.id, ['weeknight']);
  setServings(salmon.id, 2);
  setEstimatedMinutes(salmon.id, 25);
  // Fish, so the log sheet opens on one day rather than three.
  setLeftoverKeepDays(salmon.id, 1);
  // The one dish here that has been on a scale, which is what lets the food log
  // below record a plate of it by weight rather than as a fraction of a tray
  // nobody divided evenly — see Recipe.cookedWeightG. It's this dish rather
  // than another because a weight only means anything on a dish whose figures
  // the nutrition rollup will answer for, and this is the one dinner in the
  // seed that clears that floor.
  setCookedWeight(salmon.id, 900);
  // The website attribution shape: a person and a publication, independently.
  // It's also what a link import leaves behind — url, site, author, and the
  // method taken verbatim off the page's own markup — so this is the recipe
  // that shows what "From a link" actually produces, which is otherwise a
  // capability with nothing in the box to point at.
  setSourceUrl(salmon.id, 'https://www.example-recipes.com/lemon-garlic-salmon');
  setAuthor(salmon.id, 'Alison Roman');
  setSource(salmon.id, 'NYT Cooking');
  setSourceType(salmon.id, 'website');
  [
    'Heat the oven to 425°F and pat the fillets dry.',
    'Toss the asparagus with olive oil and spread it on a sheet pan.',
    'Set the salmon on top, dot with butter and the sliced garlic, and squeeze over half the lemon.',
    'Roast for 12 minutes, until the salmon flakes. Serve with the rest of the lemon.',
  ].forEach(text => addStep(salmon.id, text));
  const defrost = addPrepTask(salmon.id, 'Move the salmon to the fridge to defrost');
  if (defrost) updatePrepTask(salmon.id, defrost.id, { offsetDays: -1, reminderOffsetMinutes: 120 });
  [0, 1].forEach(() => markCooked(salmon.id));
  // Cooked it twice and decided against a third — the never-again side of the
  // vote, set the same way the log prompt's "How was it?" row sets it. The
  // stir-fry below is deliberately left unrated, so logging it as eaten in the
  // demo is what shows that row being asked.
  setVote(salmon.id, 'never');
  // The shared component — the same mash inside two different dinners, which
  // is the whole point of a reference rather than a copy.
  addComponent(salmon.id, mash.id);
  // And only half of what that batch makes goes into this dinner, so its nutrition
  // counts half of the mash rather than the whole pot (RecipeComponent.amountUsed).
  const mashLink = useRecipeStore.getState().recipeById(salmon.id)?.components.find(c => c.recipeId === mash.id);
  if (mashLink) setComponentAmountUsed(salmon.id, mashLink.id, '1/2');

  const soup = newRecipe('Weeknight vegetable soup');
  addIngredientsFromText(
    soup.id,
    [
      '2 tbsp olive oil',
      '1 onion, diced',
      '2 carrots, diced',
      '2 stalks celery, diced',
      '4 cups vegetable stock',
      '1 can diced tomatoes',
      '1 tsp dried thyme',
      '2 cloves garlic, minced',
    ].join('\n')
  );
  setMealType(soup.id, 'dinner');
  setTags(soup.id, ['weeknight', 'vegetarian']);
  setServings(soup.id, 4);
  setEstimatedMinutes(soup.id, 35);
  // The method is what makes the oil a pan-cooked one: with no step saying so,
  // "2 tbsp olive oil" counts in full. The recipe's nutrition sheet then counts
  // about three quarters of it and says why, and the oil line's "Cooked in the
  // pan" toggle on the ingredient sheet starts on (RecipeIngredient.cookedInPan).
  // Seeded because the rule reads the steps and is invisible without them.
  [
    'Heat the olive oil in a large pot and cook the onion, carrots and celery until soft, about 8 minutes.',
    'Add the garlic and thyme, then the stock and tomatoes, and simmer for 20 minutes.',
    // "Every 10 minutes" is the demo's repeating timer: cook mode offers it as
    // a cycle with a count, where a plain duration would ring once. Seeded
    // paused below, for the reason the stir-fry's timer is.
    'Simmer for 30 minutes more, adding a splash of water every 10 minutes if it gets thick.',
  ].forEach(text => addStep(soup.id, text));
  const soupStep = useRecipeStore.getState().recipeById(soup.id)?.steps[2];
  const soupCycle = soupStep ? stepDurationOffers(soupStep).find(offer => offer.every) : undefined;
  if (soupStep && soupCycle) {
    const cycleTimer = useStepTimerStore.getState().start({
      recipeId: soup.id,
      recipeName: soup.name,
      stepId: soupStep.id,
      stepLabel: 'Step 3 of 3',
      stepExcerpt: repeatTimerExcerpt(soupStep.text, soupCycle),
      durationSeconds: soupCycle.seconds,
      // The step's other time over the interval, the number cook mode offers.
      repeatTarget: 3,
    });
    if (cycleTimer) useStepTimerStore.getState().pause(cycleTimer.id);
  }
  // A side with no fixed amount in the recipe — "however much bread was on
  // the table", not a line `recipeNutrition.ts`'s rollup could ever total
  // (there's no single right answer to write down once) and not one
  // `RecipeNutritionSheet` has a remedy for either, since weighing settles a
  // line that names an amount and this one names none.
  // `FoodLogEntrySheet`'s "Anything else?" is the only place left to ask, and
  // it's asked fresh each time the soup is logged rather than fixed on the
  // recipe. Seeded because otherwise the whole feature reads as invisible in
  // demo mode — see the seeding rule below. `Bread`'s own nutrition (set
  // further down, once the item exists) is what turns the empty quantity into
  // a real question at log time instead of a line demo mode can never answer.
  const crustyBread = addIngredient(soup.id, 'Bread');
  if (crustyBread) updateIngredient(soup.id, crustyBread.id, { purpose: 'serving', optional: true });

  // Deliberately left unplanned: a dish with a lot in common with the planned
  // stir-fry (rice, garlic and soy sauce), so the shopping is half done.
  const friedRice = newRecipe('Garlic fried rice');
  addIngredientsFromText(
    friedRice.id,
    [
      '2 cups rice',
      '3 cloves garlic, minced',
      '2 tbsp soy sauce',
      '2 eggs',
      '3 scallions, sliced',
      '1 tsp salt',
    ].join('\n')
  );
  setMealType(friedRice.id, 'dinner');
  setTags(friedRice.id, ['weeknight', 'quick']);
  setServings(friedRice.id, 2);
  setEstimatedMinutes(friedRice.id, 15);
  setSourceType(friedRice.id, 'homeRecipe');

  const steak = newRecipe('Seared steak with potatoes');
  addIngredientsFromText(
    steak.id,
    ['2 lb steak', '2 tbsp butter', '1 bunch thyme', '1 tsp salt'].join('\n')
  );
  setMealType(steak.id, 'dinner');
  setTags(steak.id, ['weekend']);
  setServings(steak.id, 2);
  setEstimatedMinutes(steak.id, 20);
  // Deliberately left as a notes blob rather than given steps: cook mode's
  // fallback (a recipe whose method predates Recipe.steps) is otherwise
  // invisible, and this is the recipe that shows both halves at once — its own
  // lines split out of notes, then the mash's real steps after them.
  setNotes(
    steak.id,
    [
      'Get a cast iron pan very hot and salt the steak on both sides.',
      'Sear three minutes a side, then add the butter and thyme and baste.',
      'Rest it as long as it cooked before slicing against the grain.',
    ].join('\n')
  );
  // Either/or components: one of the two potatoes gets cooked, never both.
  // The default is the group's first link in list order, so mash is the usual.
  addComponent(steak.id, mash.id, 'Potatoes');
  addComponent(steak.id, roasties.id, 'Potatoes');
  // ...and one unconditional component alongside them, dragged above the
  // steak's own lines: a placed part, which every list reads in that order.
  addComponent(steak.id, salad.id);
  const saladLink = componentIdFor(steak.id, salad.id);
  const steakLines = useRecipeStore.getState().recipeById(steak.id)?.ingredients ?? [];
  if (saladLink && steakLines.length > 0) {
    useRecipeStore.getState().reorderIngredients(steak.id, steakLines.map(i => i.id), new Map(), {
      order: [saladLink],
      placements: new Map([[saladLink, { before: steakLines[0].id, section: null }]]),
    });
  }
  const rest = addPrepTask(steak.id, 'Take the steak out of the fridge');
  if (rest) updatePrepTask(steak.id, rest.id, { offsetDays: 0, reminderOffsetMinutes: 45 });
  markCooked(steak.id);
  setVote(steak.id, 'loved');

  // A recipe made of what's around (RecipeBlank): a couple of fixed lines and
  // five blanks the kitchen fills each time. Invisible until something has one,
  // since a blank is nothing like an ingredient line on the page.
  const bowl = newRecipe('Any Grain Bowl');
  addIngredientsFromText(bowl.id, ['1 tbsp olive oil', '1 lemon'].join('\n'));
  // Optional, so a meal shops for it and counts it only when it says so.
  const lemon = ingredientIdNamed(bowl.id, 'lemon');
  if (lemon) updateIngredient(bowl.id, lemon, { purpose: 'serving', optional: true });
  addBlank(bowl.id, { label: 'Grain', kind: 'grain', max: 1, quantity: '1 cup' });
  addBlank(bowl.id, { label: 'Protein', kind: 'protein', max: 1, quantity: '1 portion' });
  addBlank(bowl.id, { label: 'Vegetables', kind: 'vegetable', max: null, quantity: '2 cups' });
  addBlank(bowl.id, { label: 'Sauce', kind: 'sauce', max: 2, quantity: '2 tbsp', options: ['tahini', 'chili crisp'] });
  addBlank(bowl.id, { label: 'Crunch', kind: 'nuts', max: null, quantity: 'a handful' });
  setMealType(bowl.id, 'lunch');
  setTags(bowl.id, ['weeknight', 'no recipe']);

  // The Up Next shelf: recipes nobody's cooked, voted on, or put on the meal
  // plan yet — exactly the "want to try, haven't picked a day" queue it's
  // for. Reordered rather than left in creation order, so the shelf reads as
  // something the user arranged rather than a byproduct of import order.
  setUpNext(shortbread.id, true);
  setUpNext(soup.id, true);
  reorderUpNextRecipes([soup.id, shortbread.id]);

  // A recipe page saved from another app's share sheet, still waiting to be
  // imported — the banner at the top of Recipes. Seeded because the share
  // extension is invisible until something has used it: with an empty queue the
  // Recipes screen looks exactly like a build that can't be shared to at all,
  // which is the case demo mode exists to avoid. One is enough to show both the
  // row and the "+N" it grows.
  useSharedLinkStore.getState().enqueue([
    'https://cooking.nytimes.com/recipes/1022674-sheet-pan-chicken-with-shallots',
  ]);

  return {
    mash: mash.id,
    roasties: roasties.id,
    salad: salad.id,
    oats: oats.id,
    sandwich: sandwich.id,
    soup: soup.id,
    stirFry: stirFry.id,
    salmon: salmon.id,
    steak: steak.id,
    cake: cake.id,
    tea: tea.id,
    snacks: snacks.id,
    bowl: bowl.id,
  };
}

// ---------------------------------------------------------------------------
// Groceries
// ---------------------------------------------------------------------------

/** Same unreachable-fallback shape as newRecipe, for the shops. */
function newShop(name: string): Shop {
  const created = useGroceryStore.getState().addShop(name);
  if (created) return created;
  const key = groceryNameKey(name);
  return useGroceryStore.getState().shops.find(s => s.nameKey === key)!;
}

function itemNamed(name: string): GroceryItem {
  const key = groceryNameKey(name);
  return useGroceryStore.getState().items.find(i => i.nameKey === key)!;
}

function idsNamed(names: readonly string[]): string[] {
  return names.map(n => itemNamed(n).id);
}

/**
 * The catalog, three trips' worth of purchase history, a walk order the user
 * has clearly edited, and a list that's mid-trip.
 *
 * Most names are ones the offline lexicon (groceryAisles.ts) already places, so
 * the sections fill themselves; the hand-filed ones exist precisely to show
 * that a filing by hand outranks the lexicon and is remembered.
 */
function seedGroceries(recipes: DemoRecipes, today: Date): void {
  const { addTask } = useTaskStore.getState();
  const { addCategory, setCategoryEmoji } = useCategoryStore.getState();
  const {
    addByName,
    addExistingMany,
    addFromPlan,
    setCheckedMany,
    clearList,
    setQuantity,
    setNote,
    addProduct,
    updateProduct,
    setPreferredProduct,
    setProductFrozen,
    freezePortion,
    setProductOnHandUntil,
    linkScannedGtins,
    setProductStrict,
    setProductUnavailable,
    setAisle,
    setAisleOrder,
    setAisleNonFood,
    setOnHandUntil,
    addToPantry,
    setStaple,
    setFrozen,
    setOpened,
    setRunningLow,
    recordDisposal,
    dismissDisposalOffer,
    setExpiresAt,
    setItemNutrition,
    setProductNutrition,
    setShelfLifeDays,
    setUseUpTask,
    setVarietyOfKey,
    setOtherNames,
    setFoodKinds,
    finishShopping,
    addAisle,
    deleteAisle,
    linkItemShop,
    linkItemShopMany,
    markItemsUnavailable,
    ensureCatalogItem,
    linkItemSub,
    setShopExcludedFromSuggestions,
    setShopAisles,
    setShopAisleOrder,
    setShopReceiptStyle,
    rememberAliases,
    setItemPrice,
    addList,
    setActiveList,
    itemById,
  } = useGroceryStore.getState();

  const CATALOG = [
    // Dairy & Eggs
    'Milk', 'Eggs', 'Greek yogurt', 'Butter', 'Cheddar', 'Cottage cheese',
    // Produce
    'Spinach', 'Bananas', 'Tomatoes', 'Onions', 'Garlic', 'Lemons', 'Potatoes',
    // Meat & Seafood
    'Chicken breast', 'Ground beef',
    // Pantry / Canned
    'Pasta', 'Rice', 'Olive oil', 'Peanut butter', 'Black beans', 'Salt', 'Black pepper',
    // Bakery
    'Bread', 'Tortillas',
    // Beverages / Breakfast
    'Coffee', 'Sparkling water', 'Rolled oats',
    // Frozen / Snacks
    'Frozen peas', 'Ice cream', 'Almonds', 'Chips',
    // Household
    'Paper towels', 'Toilet paper', 'Dish soap',
    // Deliberately *not* in the offline lexicon, so they land in "Other" and
    // the "Sort N into aisles" action at the foot of the list has something to
    // offer. Without a pile in Other that entry point never renders, and the
    // whole aisle-sorting feature — offline lexicon, on-device model and
    // Claude alike — reads as something the app doesn't do.
    'Miso paste', 'Halloumi', 'Capers',
  ];
  CATALOG.forEach(name => addByName(name, undefined, undefined, { registerUndo: false }));

  // A row for Tidy catalog (catalogAudit.ts) to find: a brand where the generic
  // belongs. Left as it is on purpose, the way Cilantro and Coriander are below;
  // its product keeps it past clearList.
  addByName('Chobani Greek yogurt', undefined, undefined, { registerUndo: false });
  addProduct(itemNamed('Chobani Greek yogurt').id, { brand: 'Chobani', variant: 'plain' });

  // Quantities and notes — free text. The only thing that reads a quantity as a
  // number is the per-unit price comparison, and only when every price in a set
  // names one it can measure: "a bunch" below is the demo's example of the
  // refusal, "5 lb" of Rice further down the example of the comparison.
  setQuantity(itemNamed('Milk').id, '2 gal');
  setQuantity(itemNamed('Ground beef').id, '2 lb');
  setQuantity(itemNamed('Bananas').id, 'a bunch');
  setQuantity(itemNamed('Rice').id, '5 lb');
  // Priced in the same unit family the mashed potatoes recipe measures it in
  // (mass), which is what makes it — alongside the milk above — the demo's
  // example of a recipe cost actually clearing recipeCost.ts's coverage floor
  // (see estimateRecipeCost in useDemoStore.test.ts).
  setQuantity(itemNamed('Potatoes').id, '5 lb');

  /**
   * The three foods Mashed potatoes is made of, given the panels that make it
   * the demo's one recipe with a nutrition estimate.
   *
   * **Chosen so the dish clears the coverage floor honestly**, which took all
   * three: its potatoes are written as a mass and need nothing but a panel,
   * while its butter and milk lines are volumes and reach grams only through
   * the portion tables below. Salt is a staple and drops out of both sides of
   * the fraction. Without a recipe that actually answers, the whole rollup
   * reads as a feature the app hasn't got (see recipeNutrition.ts).
   *
   * Figures are FoodData Central's, per 100g, and deliberately partial: none
   * of the three states caffeine or water, which is the ordinary case and is
   * what keeps an absent nutrient visibly absent rather than zero.
   */
  setItemNutrition(itemNamed('Potatoes').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 77, proteinG: 2, carbsG: 17.5, fatG: 0.1, fiberG: 2.1, sugarG: 0.8, sodiumMg: 6 },
    // FDC states the diced cup; the medium-potato row beside it is the other
    // kind, a weighing somebody did themselves and saved for next time — see
    // FoodPortion.custom. Without one of each in the seed, a self-weighed
    // portion reads identically to the source's own and the distinction the
    // field exists for has nothing showing it.
    portions: [
      { amount: 1, label: 'cup, diced', grams: 150 },
      { amount: 1, label: 'medium potato', grams: 173, custom: true },
    ],
    source: 'fdc',
    sourceId: '170026',
    recordedAt: subDays(today, 30).toISOString(),
  });
  setItemNutrition(itemNamed('Butter').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 717, proteinG: 0.9, carbsG: 0.1, fatG: 81.1, satFatG: 51.4, sugarG: 0.1, sodiumMg: 643 },
    portions: [{ amount: 1, label: 'tbsp', grams: 14.2 }],
    source: 'fdc',
    sourceId: '173410',
    recordedAt: subDays(today, 30).toISOString(),
  });
  // The two foods the servings estimate reads: a leafy green and a fruit with a
  // weighed portion, so a count ("1 medium") resolves to grams.
  setItemNutrition(itemNamed('Spinach').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 23, proteinG: 2.9, carbsG: 3.6, fatG: 0.4, fiberG: 2.2, sugarG: 0.4, sodiumMg: 79 },
    portions: [{ amount: 1, label: 'cup', grams: 30 }],
    source: 'fdc',
    sourceId: '168462',
    recordedAt: subDays(today, 30).toISOString(),
  });
  // A saved "weight of one" (pieceWeight.ts), so "piece" is a unit somewhere.
  setItemNutrition(itemNamed('Lemons').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 29, proteinG: 1.1, carbsG: 9.3, fatG: 0.3 },
    portions: [{ amount: 1, label: 'piece', grams: 58, custom: true }],
    source: 'manual',
    sourceId: null,
    recordedAt: subDays(today, 20).toISOString(),
  });
  setItemNutrition(itemNamed('Bananas').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 89, proteinG: 1.1, carbsG: 22.8, fatG: 0.3, fiberG: 2.6, sugarG: 12.2, sodiumMg: 1 },
    portions: [{ amount: 1, label: 'medium', grams: 118 }],
    source: 'fdc',
    sourceId: '173944',
    recordedAt: subDays(today, 30).toISOString(),
  });
  // The one food weighed in two states: the panel is raw rice, and the ratio is
  // what lets an amount be logged as cooked ("280 g cooked") against it. Without
  // a seeded one the raw/cooked unit is a feature nothing shows.
  setItemNutrition(itemNamed('Rice').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 365, proteinG: 7.1, carbsG: 80, fatG: 0.7, fiberG: 1.3, sodiumMg: 5 },
    portions: [],
    cooking: { panelState: 'raw', cookedPerRaw: 2.8 },
    source: 'fdc',
    sourceId: '169756',
    recordedAt: subDays(today, 30).toISOString(),
  });
  setItemNutrition(itemNamed('Milk').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 61, proteinG: 3.2, carbsG: 4.8, fatG: 3.3, satFatG: 1.9, sugarG: 5.1, sodiumMg: 43 },
    portions: [{ amount: 1, label: 'cup', grams: 244 }],
    source: 'fdc',
    sourceId: '171265',
    recordedAt: subDays(today, 30).toISOString(),
  });
  // **The one panel here that states caffeine**, and the only food in the seed
  // that does — which is the ordinary case rather than a thin seed, and is
  // exactly why caffeine is not one of `NUTRIENT_INSIGHT_KEYS`. A day of coffee
  // and two other things has one entry out of three carrying a caffeine figure,
  // so `foodDayInputs`' coverage rule drops it for the day and the mood pairing
  // never sees it. Worth having in the seed anyway: it is what the panel on the
  // day's card actually looks like, and it is what makes the demo's food
  // contrasts about something a person recognises.
  setItemNutrition(itemNamed('Coffee').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 1, proteinG: 0.1, carbsG: 0, fatG: 0, sugarG: 0, sodiumMg: 2, caffeineMg: 40 },
    portions: [{ amount: 1, label: 'cup', grams: 237 }],
    source: 'fdc',
    sourceId: '171890',
    recordedAt: subDays(today, 30).toISOString(),
  });
  /**
   * Figures with no portion table, which is the one gap the recipe nutrition
   * sheet offers a *scale* for rather than a form.
   *
   * The three panels above all state portions, so every volume line in the box
   * converts and the sheet's "weigh it" row would never appear — a remedy the
   * app has and the demo can't show reads as one it hasn't got. This is the
   * ordinary shape of a panel somebody typed in off a packet, and of every one
   * Open Food Facts returns: real figures, and nothing relating them to a
   * spoon. Both recipes calling for it say "3 tbsp", so the line is refused
   * until somebody weighs three (see `weighableLine`).
   *
   * Deliberately not given the tbsp row FoodData Central itself states, which
   * would make this the fourth counted food and leave the gap unseeded.
   */
  setItemNutrition(itemNamed('Olive oil').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 884, proteinG: 0, carbsG: 0, fatG: 100, satFatG: 13.8, sodiumMg: 2 },
    portions: [],
    source: 'manual',
    sourceId: null,
    recordedAt: subDays(today, 12).toISOString(),
  });
  // Lemon garlic salmon calls for a lemon, and without a fact of its own here
  // Lemons is a bare CATALOG name — nothing else in the seed ever touches it —
  // so clearList below sweeps it and the recipe's own "lemon" line reads as an
  // ingredient nobody has ever catalogued. A quantity is the same minimal fact
  // Bananas and Rice get for the same reason.
  setQuantity(itemNamed('Lemons').id, '4');
  setNote(itemNamed('Black beans').id, 'The low-sodium ones');
  setNote(itemNamed('Bread').id, 'Seeded, from the back shelf');
  // A product is a clause beside the name, so this row is still plain "cottage
  // cheese" to a recipe that calls for it and to its own purchase history —
  // the caption only says which one to pick up. Seeded on a row that also
  // carries no note, so the list shows the product caption on its own rather
  // than stacked under one.
  //
  // Brand *and* variant, which is the pairing worth showing: a brand alone
  // doesn't finish the job, since one dairy makes several tubs. The two
  // compose into the single caption "Good Culture low fat". One product, so
  // this is also the demo's example of the ordinary case — an item where you
  // know which one you want and have never bothered to record an alternative.
  addProduct(itemNamed('Cottage cheese').id, { brand: 'Good Culture', variant: 'low fat' });
  // A second box on the same row, and the only reason it's here: the shelf
  // caption for a store that hasn't got your one can only offer an
  // alternative if the item has one on record. Trader Joe's is where the
  // seeded trip runs and is marked as not having the Good Culture below, so
  // this is what makes "No Good Culture low fat here, try Nancy's" appear in
  // the demo rather than the bare refusal.
  //
  // Unrated on purpose: an `avoid` box is never offered (see
  // alternativeProductAt), so rating this one would seed the feature and hide
  // it in the same stroke.
  addProduct(itemNamed('Cottage cheese').id, { brand: "Nancy's", variant: 'whole milk' });

  // Bread is the demo's example of the other shape: an item you've tried
  // several of and have opinions about. Three boxes, one preferred and one
  // marked never again, which is the whole reason products are rows rather
  // than a pair of strings — a single brand field could hold only the first of
  // these, and trying the second would have erased it.
  const bread = itemNamed('Bread').id;
  const arnolds = addProduct(bread, { brand: "Arnold's", variant: 'whole wheat' });
  const daves = addProduct(bread, { brand: "Dave's Killer", variant: '21 whole grains' });
  // A rating is never inferred from a purchase, so the seed has to say it —
  // and it's said on a box that isn't the preferred one, since "the one I
  // avoid" and "the one I want" being the same row would read as a bug.
  if (daves) updateProduct(daves.id, { rating: 'avoid', note: 'Too sweet' });
  // The brandless case, in the one place it's ordinary: a store's own label
  // has a variant worth naming and no maker worth naming.
  const sourdough = addProduct(bread, { brand: null, variant: 'seeded sourdough' });
  // The middle answer: tried it, it was fine, and the reason says when.
  if (sourdough) updateProduct(sourdough.id, { rating: 'fine', note: 'Fine toasted, dry on its own' });
  // Already the preference by virtue of being added first — set explicitly so
  // the seed says what it means rather than depending on insertion order.
  if (arnolds) setPreferredProduct(bread, arnolds.id);

  /**
   * The bakery loaf's panel, typed in by hand — the case no database answers.
   *
   * **Put on the brandless one deliberately.** A store's own seeded sourdough
   * has no barcode either database knows, and Open Food Facts is crowd-sourced
   * and patchy outside Europe, so the only way this food ever gets figures is
   * somebody copying them off the tag. `source: 'manual'` is what says so, and
   * it is a different claim from the manufacturer's declared label on the
   * Dave's Killer box below: without one of each in the seed, the distinction
   * the record is built around has nothing showing it.
   *
   * No portion table, which is honest rather than thin: a bakery tag prints a
   * serving and no gram weights per stated portion, so a recipe line written
   * as "2 slices" of this cannot become a weight. `servingGrams` is the one
   * number it does state, and it is what a per-serving basis needs.
   */
  if (sourdough) {
    setProductNutrition(sourdough.id, {
      basis: 'perServing',
      servingGrams: 50,
      servingText: '1 slice (50g)',
      // The loaf's printed net weight, which is what lets a scan of it offer
      // "the whole package" (`servingsPerPackage`).
      packageGrams: 680,
      amounts: { calorieKcal: 130, proteinG: 5, carbsG: 25, fatG: 1.5, fiberG: 2, sodiumMg: 260 },
      portions: [],
      source: 'manual',
      sourceId: null,
      recordedAt: subDays(today, 12).toISOString(),
    });
  }

  /**
   * The plain item's own panel, not a specific box's.
   *
   * `recipeNutrition.ts`'s `productFor` reads only the *preferred* product's
   * panel (Arnold's, which states none), never any other box on the shelf —
   * so a recipe line that just says "Bread" needs the figures somewhere
   * `nutritionFor` will actually fall through to. Per-100g plus a slice
   * portion, the same generic-label shape `Potatoes`/`Butter`/`Milk` already
   * use above, rather than the bakery sourdough's per-serving-only panel:
   * this is a boxed loaf stating a real serving weight, not a bakery tag that
   * never printed one.
   */
  setItemNutrition(bread, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: {
      calorieKcal: 265, proteinG: 9, carbsG: 49, fatG: 3.2, fiberG: 2.7, sugarG: 5, sodiumMg: 490,
      // The three minerals, on the one food here that would really state all
      // of them: an enriched boxed loaf prints its own mineral block, and an
      // FDC panel is the source that actually carries them (#2430). Without a
      // seeded row seeing this, the mineral fields read as fields the app
      // doesn't have rather than ones nothing has filled in.
      calciumMg: 150, ironMg: 3.6, potassiumMg: 115,
    },
    portions: [{ amount: 1, label: 'slice', grams: 28 }],
    source: 'fdc',
    sourceId: '172686',
    recordedAt: subDays(today, 25).toISOString(),
  });

  /**
   * A food that is in the catalog *only because it was eaten*, which is the
   * one thing filing a database result leaves behind that can be looked at.
   *
   * The log can turn up figures for a food nobody shops for: a search answered,
   * and the person kept the answer. What that produces is exactly this — an
   * off-list row carrying a database's own panel — and without a seeded one the
   * whole path reads as an app that makes you search again every time, since
   * every other food here arrived by being bought. `ensureCatalogItem` is what
   * the sheet itself calls, and its `onList: false` is the point rather than an
   * incidental default: eating something is not a plan to buy it.
   */
  const keptFromSearch = ensureCatalogItem('Greek yogurt');
  if (keptFromSearch) {
    setItemNutrition(keptFromSearch.id, {
      basis: 'per100g',
      servingGrams: null,
      servingText: null,
      // Calcium and potassium and no iron, which is the ordinary case rather
      // than a thin one: a real panel states some of the block and not the
      // rest, and a day's total has to be able to show a nutrient partially
      // covered. Yogurt genuinely carries no iron worth declaring.
      amounts: {
        calorieKcal: 59, proteinG: 10, carbsG: 3.6, fatG: 0.4, sugarG: 3.2, sodiumMg: 36,
        calciumMg: 110, potassiumMg: 141,
      },
      portions: [{ amount: 1, label: 'cup', grams: 245 }],
      source: 'fdc',
      sourceId: '170903',
      recordedAt: subDays(today, 6).toISOString(),
    });
  }

  // A box with the barcode that names it, which is invisible until something
  // uses it: the demo has no camera, so without a seeded link "scanning this
  // again lands on the row you filed it under" reads as a feature the app
  // hasn't got. Put on the box the demo already tells the longest story about,
  // and deliberately on one whose row name ("Bread") shares nothing with what
  // a barcode database would call it — which is the case the link exists for,
  // and the one name matching cannot do.
  //
  // A real GTIN-14 for Dave's Killer Bread 21 Whole Grains, check digit and
  // all, so it round-trips through normalizeGtin exactly as a scan would.
  if (daves) {
    /**
     * The barcode cache row a real scan would have left behind, seeded so the
     * link below can do what a scan does with it: carry the label panel onto
     * the box.
     *
     * **Written rather than faked onto the product**, because the transfer is
     * the part worth showing — `linkScannedGtins` reads the panel out of this
     * cache, so seeding the product directly would show the result while
     * leaving the mechanism untested by the demo. The `dbSetGtinLookup` call is
     * the only writer this table has (there is no store over it), the same
     * reason the focus log above is seeded through a db function.
     *
     * Figures are the real per-100g panel FoodData Central holds for this loaf.
     * A demo product with no nutrition would read as a feature the app hasn't
     * got, which is exactly what it did before this shipped.
     */
    dbSetGtinLookup({
      gtin: '00013764000315',
      found: true,
      name: "Dave's Killer Bread 21 Whole Grains and Seeds Organic Bread",
      brand: "Dave's Killer",
      quantity: '27 oz',
      category: 'Bread',
      nutrition: {
        basis: 'per100g',
        servingGrams: 45,
        servingText: '1 slice',
        // No caffeine or water row, and that is the ordinary case rather than a
        // thin seed: a US label declares a short list, and the absent keys are
        // unknown rather than zero. See FoodNutrition.amounts.
        amounts: {
          calorieKcal: 267,
          proteinG: 11.1,
          carbsG: 48.9,
          fatG: 4.44,
          satFatG: 0,
          fiberG: 11.1,
          sugarG: 11.1,
          sodiumMg: 400,
        },
        // The one portion this loaf states, which is what lets a recipe line
        // written as "2 slices" become a weight at all. A packaged product
        // rarely offers more than its own serving; a whole food's table runs
        // to a dozen rows. See FoodPortion.
        portions: [{ amount: 1, label: 'slice', grams: 45 }],
        // A manufacturer's declared label, which is a different claim from the
        // estimate a model would make — see FoodNutrition.source.
        source: 'fdc',
        sourceId: '2674263',
        recordedAt: subDays(today, 3).toISOString(),
      },
      source: 'usda',
      fetchedAt: subDays(today, 3).toISOString(),
    });
    linkScannedGtins([
      { gtin: '00013764000315', itemId: bread, brand: "Dave's Killer", variant: '21 whole grains' },
    ]);
  }

  /**
   * A row still wearing the words a product database used, which is the whole
   * of what the Backfill screen's "Scanned name" field walks — see
   * `GroceryItem.nameFromScan`.
   *
   * **The Bread row above cannot show this**, and the contrast is the point:
   * it carries a barcode too, but a person named it, so it is not something to
   * offer to rename. This one is what a scan leaves when nobody edits the
   * proposal in the review sheet — `shopperNameFor` has taken the brand and the
   * pack size off and stopped there, on purpose, because going further means
   * guessing what the words mean.
   *
   * Named so a shorter name ("Riced Cauliflower", "Cauliflower") is one the
   * catalog holds neither of, so it demonstrates the plain rename rather
   * than the merge. Off-list for `ensureCatalogItem`'s usual
   * reason, and because an unpack puts things away rather than on a list.
   */
  const ricedCauliflower = ensureCatalogItem('Organic Riced Cauliflower', { nameFromScan: true });
  if (ricedCauliflower) {
    // The brand the source supplied, filed where a scan files one. Brand-only
    // with no variant, matching what a minted row gets everywhere else: the
    // row is *named* after the residue, so there is nothing left to be a
    // variant of it.
    addProduct(ricedCauliflower.id, { brand: "Trader Joe's", variant: null });
  }

  const traderJoes = newShop("Trader Joe's");
  const costco = newShop('Costco');
  // "It has everything, but don't send me there" — kept fully available for
  // linking by hand while being pulled out of every suggestion.
  const amazon = newShop('Amazon');
  setShopExcludedFromSuggestions(amazon.id, true);
  // The other half of that: a store that sells *some* aisles rather than all
  // of them. Without one on file the finish sheet asks, after every trip,
  // which of the week's groceries the pharmacy didn't have — and the whole
  // point of a range is that it already has that answer. Household is the one
  // non-food aisle the demo keeps (Personal Care is deleted further down, as
  // its own demonstration), and paper goods at a pharmacy is the shape of it.
  const pharmacy = newShop('Corner Pharmacy');
  setShopAisles(pharmacy.id, ['Household']);
  // A store's receipt shorthand, remembered the way applying a receipt review
  // remembers it, so the next Trader Joe's receipt reads these two lines
  // without asking. With none, the matcher's "remembered" tier (and the link
  // the catalog counts for it) reads as something the app doesn't do.
  rememberAliases([
    { shopId: traderJoes.id, rawText: 'ORG BABY SPINACH', itemId: itemNamed('Spinach').id },
    { shopId: traderJoes.id, rawText: 'CHKN BRST BNLS', itemId: itemNamed('Chicken breast').id },
  ]);
  // And a store whose receipt isn't worth photographing: an online order hands
  // you no paper, so the receipt sheet says so instead of reading nothing.
  setShopReceiptStyle(amazon.id, 'none');

  // Three finished trips, so the catalog and the autocomplete ranking have a
  // real spread of purchase counts to sort by rather than a flat list of ones.
  // Finishing a trip promotes what was on it into the catalog, records the
  // purchase against the store, and takes it off the list.
  const WEEKLY_SHOP = ['Milk', 'Eggs', 'Spinach', 'Bananas', 'Bread', 'Chicken breast', 'Tomatoes', 'Coffee'];
  const BULK_RUN = ['Paper towels', 'Toilet paper', 'Olive oil', 'Rice', 'Frozen peas', 'Potatoes'];

  // Prices, in minor units, keyed by the name the seed already uses. Recorded
  // through a finished trip rather than written onto rows, like everything else
  // here — which is also the only way they *can* be recorded, since a price is
  // paired with the quantity the trip bought (see GroceryItem.lastPriceQuantity).
  const priced = (byName: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(byName).map(([name, minor]) => [itemNamed(name).id, minor]));

  setCheckedMany(idsNamed(WEEKLY_SHOP), true);
  finishShopping(traderJoes.id);

  addExistingMany(idsNamed(BULK_RUN));
  setCheckedMany(idsNamed(BULK_RUN), true);
  finishShopping(costco.id, priced({ 'Olive oil': 1299, 'Paper towels': 1849, Rice: 799, Potatoes: 599 }));

  addExistingMany(idsNamed(WEEKLY_SHOP));
  setCheckedMany(idsNamed(WEEKLY_SHOP), true);
  finishShopping(
    traderJoes.id,
    priced({ Milk: 429, Eggs: 599, Spinach: 349, Bread: 449, Coffee: 1099 })
  );

  // One trip at the scoped store, so it's a shop with a record rather than a
  // bare name: a range is about what a store sells, and that reads properly
  // only next to something it has actually sold you.
  addExistingMany(idsNamed(['Toilet paper']));
  setCheckedMany(idsNamed(['Toilet paper']), true);
  finishShopping(pharmacy.id, priced({ 'Toilet paper': 899 }));

  // The same item bought at a second store for more — the whole point of
  // keeping a price per (item, store), and the only shape "cheapest at Costco"
  // can be said about. One item rather than several: a comparison needs two
  // prices, not a priced catalog.
  addExistingMany(idsNamed(['Olive oil']));
  setCheckedMany(idsNamed(['Olive oil']), true);
  finishShopping(traderJoes.id, priced({ 'Olive oil': 1599 }));

  // …and the same again for an item bought in *different sizes*, which is the
  // only shape a per-unit comparison can be shown in: 5 lb of rice for $7.99 at
  // Costco against 1 lb for $2.49 here. The bigger number is the better deal,
  // which is exactly the reading the rate exists to correct. The quantity has
  // to be set before the trip that prices it, since a price is paired with what
  // the trip bought.
  setQuantity(itemNamed('Rice').id, '1 lb');
  addExistingMany(idsNamed(['Rice']));
  setCheckedMany(idsNamed(['Rice']), true);
  finishShopping(traderJoes.id, priced({ Rice: 249 }));

  // A trip with no store named — a first-class answer, and the reason an
  // item's own purchaseCount runs ahead of the sum of its per-store links. Its
  // prices land on the items and on no link at all, which is that same split
  // one field over.
  const CORNER_SHOP = ['Greek yogurt', 'Butter'];
  addExistingMany(idsNamed(CORNER_SHOP));
  setCheckedMany(idsNamed(CORNER_SHOP), true);
  finishShopping(null, priced({ 'Greek yogurt': 549, Butter: 479 }));

  // Salt and pepper get a trip too, so they read like everything else here:
  // a staple with no purchase behind it is a legal row but a strange one to
  // hand someone as demo data.
  const STAPLES = ['Salt', 'Black pepper'];
  addExistingMany(idsNamed(STAPLES));
  setCheckedMany(idsNamed(STAPLES), true);
  finishShopping(null);

  // An item whose pantry guess has quietly run out — the state
  // utils/pantryCheckTasks.ts exists for, and the one thing about the kitchen
  // nobody can watch happen: no row changes and nothing is written, the item
  // simply stops being read as on hand. Three trips, because the check is
  // gated on MIN_PURCHASES_FOR_CADENCE — a row bought once or twice has a
  // window the app has already admitted it made up.
  //
  // All three are back-dated through finishShopping's own `purchasedAt`
  // argument rather than a raw row write, like everything else here. A trip
  // finished this second is the one shape that can never lapse, so without the
  // back-date this is the feature the demo couldn't show at all. A week apart,
  // so the measured gap between purchases (GroceryItem.purchaseIntervalDays)
  // is seven days, and sixteen days since the last one — which leaves it nine
  // days lapsed and comfortably inside PANTRY_CHECK_GRACE_DAYS.
  //
  // Rolled oats because the shelf-life lexicon doesn't recognise it: a use-by
  // date on the same row would spawn a "Use up" task beside the check, and one
  // item carrying two of the app's own tasks demonstrates them fighting rather
  // than either of them working.
  [30, 23, 16].forEach(daysBack => {
    addExistingMany(idsNamed(['Rolled oats']));
    setCheckedMany(idsNamed(['Rolled oats']), true);
    finishShopping(traderJoes.id, {}, subDays(new Date(), daysBack).toISOString());
  });

  // Two names for one thing (#1570) — nameKey doesn't stem or synonymise, so
  // "cilantro" and "coriander" sit as two catalog rows until someone merges
  // them. Left unmerged on purpose, as the demo's one example of what "Merge
  // with another item" on the item sheet is for. Cilantro gets a real trip
  // so it has a purchase behind it; Coriander is added fresh after the clear
  // below, on the list and unbought — the shape an imported recipe's own
  // wording would add, and exactly the case the issue that added merging
  // describes: neither name alone ever earns the pantry guess.
  addByName('Cilantro');
  setCheckedMany(idsNamed(['Cilantro']), true);
  finishShopping(traderJoes.id);

  // "I can get this here" with no trip behind it — an assertion, not an
  // observation. Almonds are linked to Costco alone, so they read as available
  // at exactly one store. A store link is a user fact, so it keeps its row
  // through the clear below (see hasUserFacts) — which is why this runs first:
  // afterwards these never-bought names wouldn't be here to link.
  linkItemShop(itemNamed('Almonds').id, costco.id);
  linkItemShopMany(idsNamed(['Peanut butter', 'Ground beef']), costco.id);
  linkItemShopMany(idsNamed(['Dish soap', 'Toilet paper']), amazon.id);

  // And the opposite claim, which is the only thing that can tell "never
  // bought here" from "they don't stock it". Tortillas are marked absent at
  // Trader Joe's — a store with plenty else on record, so the trip planner has
  // to route round one item rather than write the shop off — and Almonds at
  // Trader Joe's too, where Costco is the answer. Same promotion as above.
  markItemsUnavailable(idsNamed(['Tortillas', 'Almonds']), traderJoes.id);

  // ...and the store that closes that gap, which is what makes
  // ShoppingTripSheet's second-stop suggestion exist at all. With Peanut
  // butter and Cottage cheese below, Costco ends up carrying three things
  // Trader Joe's can't, so opening the sheet offers it by name rather than
  // showing the one-store case with nothing else to say.
  linkItemShop(itemNamed('Tortillas').id, costco.id);

  // The third claim a store can carry: it stocks the thing, just not the one
  // you want. Cottage cheese already names a product above; switching the rule
  // on is what makes that product filter store coverage rather than merely
  // caption the row.
  //
  // Trader Joe's is the store the seeded trip below runs at, so this is also
  // the only way the shelf caption for it ("No Good Culture here") appears in
  // the demo at all — the same reason the trip is at Trader Joe's and the other
  // two stores supply the `only`/`usually` markers.
  //
  // Costco is deliberately left unmarked rather than confirmed: an unmarked
  // store counts, and the seed has to show that reading as "still counts" or
  // the rule looks like it needs a verdict on every shop before it works.
  setProductStrict(itemNamed('Cottage cheese').id, true);
  setProductUnavailable(itemNamed('Cottage cheese').id, traderJoes.id, true);
  // Costco is linked but deliberately *not* ruled out, which is the half that
  // shows the rule is narrow: only what you've marked drops out, so a store you
  // haven't checked still counts as somewhere you can get this.
  linkItemShop(itemNamed('Cottage cheese').id, costco.id);

  // Substitutes, both shapes. Nothing infers one of these, so a demo with none
  // reads as an app that hasn't got the feature — and they're invisible until
  // something is linked, since a substitute is never captioned speculatively.
  //
  // Butter → margarine is the asymmetric case *and* the reason the note field
  // exists: the swap is right in a pan and wrong in laminated pastry, and
  // that's a caveat rather than a per-recipe scope. Milk ↔ oat milk is the
  // symmetric one, which is two rows and not a flag.
  //
  // Both stand-ins are minted off-list rather than added to the CATALOG list
  // above: naming a substitute is not a plan to buy it, and the clear below
  // only ever touches rows that are on the list.
  const margarine = ensureCatalogItem('Margarine');
  const oatMilk = ensureCatalogItem('Oat milk');
  if (margarine) {
    linkItemSub(itemNamed('Butter').id, margarine.id, {
      note: 'Fine for frying, not for baking',
    });
    // ...and the state that makes the link *say* something. The caption on an
    // add-to-list row needs both halves known — the original wanted, the
    // substitute on hand — and the seeded trips leave Butter bought, so
    // without these two lines four recipes call for butter and nothing ever
    // reads "you have margarine". Marked out of it rather than left to the
    // cadence guess, which needs a row older than its purchases and so can't
    // be seeded at all (same reason the pantry's own seed is all assertions).
    setOnHandUntil(itemNamed('Butter').id, OUT_OF_IT_UNTIL);
    setOnHandUntil(margarine.id, defaultOnHandUntil(margarine, new Date()));
  }
  if (oatMilk) {
    // ...and the standing swap (#1571), on the issue's own example. This is
    // the one substitute setting that changes what lands in the trolley, so a
    // demo without one shows only half the feature: with it, Overnight oats
    // reads "Oat milk" over "Instead of milk" on the recipe and adds oat milk to
    // the list, while Mashed potatoes' own milk line (marked "keep as
    // written" above) is left alone. Standing rides on the forward row only —
    // the both-ways reverse row is never standing, or the pair would swap
    // into itself.
    linkItemSub(itemNamed('Milk').id, oatMilk.id, { bothWays: true, standing: true });
  }

  // "Either one" (`ItemSubLink.either`): butter and vegan butter, used almost
  // interchangeably and with different nutrition, so which went into a cooking
  // is asked rather than assumed. It is the one pair the seed leaves half
  // answered on purpose: Sunday's steak says vegan butter below, while the
  // carrot cake's frosting is left unpicked, which is the state the meal sheet
  // and the log prompt ask about and nothing else in the seed can show.
  const veganButter = ensureCatalogItem('Vegan butter');
  if (veganButter) {
    linkItemSub(itemNamed('Butter').id, veganButter.id, { either: true });
  }

  // A ratio (#1573) — the issue's own motivating example, and a natural fit:
  // several seeded recipes already call for garlic in cloves ("2 cloves
  // garlic"), so this is a link whose ratio a demo user can actually see work
  // by adding one of those recipes to the list.
  const garlicPowder = ensureCatalogItem('Garlic powder');
  if (garlicPowder) {
    linkItemSub(itemNamed('Garlic').id, garlicPowder.id, {
      ratioFrom: '1 clove',
      ratioTo: '1/4 tsp',
    });
  }

  // The shelf caption (#1567): Tortillas is already marked unavailable at
  // Trader Joe's and already on the list, so a substitute here is the one
  // link that makes "Try Corn tortillas" — and its
  // tap-to-swap — visible in the demo at all, rather than just the plain
  // "Not at Trader Joe's" every other unavailable row still shows.
  const cornTortillas = ensureCatalogItem('Corn tortillas');
  if (cornTortillas) {
    linkItemSub(itemNamed('Tortillas').id, cornTortillas.id);
  }

  // A variety (GroceryItem.varietyOfKey): the one vertical relation in the catalog, and invisible
  // until something declares one. White onion is the salsa verde's own
  // ingredient line, so that recipe's line reads as a known item — and any
  // line naming plain "onion" reads as covered while this row is on hand,
  // which is the half nothing else in the seed could show. The generic is a
  // key with no row of its own on purpose: that's the common case ("onion" is
  // only ever a word recipes use), and the item sheet's Variety of field shows
  // the bare key for it.
  const whiteOnion = ensureCatalogItem('White onion');
  if (whiteOnion) {
    setVarietyOfKey(whiteOnion.id, 'onion');
    setOnHandUntil(whiteOnion.id, defaultOnHandUntil(whiteOnion, new Date()));
  }

  // Another name (GroceryItem.otherNames): invisible until something lists one. Scallions are
  // also green onions, so a recipe line using either word reads as the one catalog item.
  const scallions = ensureCatalogItem('Scallions');
  if (scallions) setOtherNames(scallions.id, ['Green onions']);

  // A food type filed by hand (GroceryItem.foodKinds), for a name the guess
  // can't read: it's what lets a recipe's protein blank offer it.
  const quorn = ensureCatalogItem('Quorn pieces');
  if (quorn) {
    setFoodKinds(quorn.id, ['protein']);
    setOnHandUntil(quorn.id, defaultOnHandUntil(quorn, new Date()));
  }

  // Everything else typed above is still sitting on the list, since only what
  // a trip actually bought — or a link/unavailable claim above — came off it
  // or promoted it. Clearing parks what's already catalog and drops the rest,
  // same as removing an untouched name from the list by hand, so what's on
  // the list below is the list someone chose rather than the leavings of the
  // seed order.
  clearList();

  // The pantry override, both directions. "Got it" parks an item as on hand
  // for a while; "Out of it" is the user overruling the purchase-history guess
  // with their own hands.
  const rice = itemById(itemNamed('Rice').id);
  if (rice) setOnHandUntil(rice.id, defaultOnHandUntil(rice, new Date()));
  setOnHandUntil(itemNamed('Olive oil').id, OUT_OF_IT_UNTIL);

  // And the pantry's own way in: a thing you have that the app has never seen
  // you buy. It's the one row shape nothing else here produces — off the list,
  // in the catalog, no purchases behind it — and it's the whole reason the
  // pantry has an add field, since an item with no row has no sheet to open.
  addToPantry('Baking soda');

  // The staples — always on hand, so they sort into their own group rather
  // than "Need to buy" when a recipe's ingredients get added to the list.
  setStaple(itemNamed('Salt').id, true);
  setStaple(itemNamed('Black pepper').id, true);

  // ...and the check the app writes about the row whose guess ran out above.
  // Seeded rather than left to `checkPantryCheckTasks`, for the reason the
  // quiet project's own review task is: that pass reads the *real* install's
  // settings, and this generator ships off, so a demo relying on it would show
  // the feature only to people who had already found it.
  //
  // The category is named here for the same reason the meal-plan and leftover
  // ones are (see seedMealPlanAndFridge) — the demo swaps the database, not
  // the preferences, so anything left to ensureGeneratedTaskCategory would
  // look different depending on the person's own settings. It's shared with
  // the grocery use-up task below, which is the pairing the registry's
  // defaultCategory already describes: both are questions about the same
  // cupboard.
  addCategory('Groceries');
  setCategoryEmoji('Groceries', '🛒');
  useSettingsStore.getState().setPantryCheckTaskCategory('Groceries');
  useSettingsStore.getState().setGroceryUseUpTaskCategory('Groceries');
  addTask({
    title: pantryCheckTitle(itemNamed('Rolled oats')),
    dueDate: today.toISOString(),
    linkUrl: pantryCheckLinkUrl(itemNamed('Rolled oats').id),
    category: 'Groceries',
    ...generatedBy('pantryCheck', itemNamed('Rolled oats').id),
  });

  // And the bulk form of the same question (see utils/pantryReviewTasks.ts):
  // one row that opens the swipe deck over everything the app is unsure about,
  // rather than a row per item. Seeded by hand for the pantryCheck row's
  // reason — the real generator fires on a cadence, and a demo database is
  // seconds old.
  //
  // The deck itself needs nothing seeded: every catalog row this file has
  // bought is inside its purchase window and so already a card, which is the
  // common `guessed` case. What can't be seen without this row is that the app
  // ever *offers* the pass.
  //
  // Both rows at once is a real state rather than a contradiction of the
  // suppression rule: that rule only stops the drip writing *new* rows while a
  // review is live, and a row raised before the cupboard got doubtful enough
  // for the bulk offer is the user's to keep.
  useSettingsStore.getState().setPantryReviewTaskCategory('Groceries');
  addTask({
    title: PANTRY_REVIEW_TITLE,
    dueDate: today.toISOString(),
    linkUrl: PANTRY_REVIEW_LINK_URL,
    category: 'Groceries',
    ...generatedBy('pantryReview', dayKeyOf(today)),
  });

  // The offer to fill in a Backfill pool (see utils/backfillTasks.ts), seeded by
  // hand for the review row's reason: the real generator fires on a cadence and
  // a demo database is seconds old. The task pool is the one with cards waiting
  // here, since the seeded tasks mostly have no estimate or priority.
  useSettingsStore.getState().setBackfillTaskCategory('Personal');
  addTask({
    title: BACKFILL_TITLES.task,
    dueDate: today.toISOString(),
    linkUrl: backfillLinkUrl('task'),
    category: 'Personal',
    ...generatedBy('backfill', 'task'),
  });

  // --- A supply stocked from the shopping list -----------------------------
  // The linked half of the supply bridge (see docs/arch/supplies.md), and the
  // half that can't be seen without a row of its own: an unlinked supply writes
  // an "Order more X" task, where a linked one puts the item on the *list* and
  // writes no task at all. With only the unlinked case seeded, the entire
  // grocery side of the feature reads as something the app doesn't do.
  //
  // Dishwasher pods rather than a filter, because the linking is only ever
  // the right answer for a thing you buy where you buy food — that's the whole
  // rule deciding which of the two answers a supply gets.
  addToPantry('Dishwasher pods');
  addTask({
    title: 'Run the dishwasher',
    notes: 'Uses one tablet per run. Tablets go on the shopping list when they run low.',
    category: 'Home',
    dueDate: today.toISOString(),
    recurrenceType: 'daily',
    recurrenceInterval: 2,
    supplyCount: 4,
    supplyUnit: 'tablets',
    supplyRefillCount: 40,
    supplyReorderAt: 5,
    supplyGroceryItemId: itemNamed('Dishwasher pods').id,
  });
  // Already low, so the row sits on the list saying what it's for. Written out
  // rather than left to the sweep for the reason the pantry check above is:
  // that pass runs on Today's focus, and a demo that only comes right after
  // the second screen visit is a demo of nothing.
  setRunningLow(itemNamed('Dishwasher pods').id, true, { registerUndo: false });

  // The use-by half. The three finished trips above already stamped a date on
  // everything the shelf-life lexicon recognises, so most of that is here for
  // free — this is the pair the seed has to say out loud: a date corrected by
  // hand (the bag was already a few days old), and the per-item opt-in that
  // turns one item's date into a real task with the setting still off. Without
  // it the demo has use-by dates nothing ever acts on, which reads as the
  // reminders not existing.
  setExpiresAt(itemNamed('Spinach').id, dayKeyOf(addDays(new Date(), 1)));
  setUseUpTask(itemNamed('Spinach').id, true);

  // ...and the other half of that same pair (#1689): two perishables on their
  // last day with the setting still off, so neither gets a task and both say so
  // on Today as kitchen context rows instead. That is exactly the gap the rows
  // exist for — with `groceryUseUpTasks` off by default, a use-by date the
  // catalog knows about had no voice anywhere the user actually looks.
  //
  // The pepper is the row the feature is really for: tonight's dinner is the
  // stir-fry, and the stir-fry calls for a red bell pepper, so its row reads
  // "Use by tomorrow" and "Dinner: Weeknight chicken stir-fry" — the warning and
  // the plan that answers it, on one line. The cilantro is the same row with
  // nothing planned to eat it, which is what most of them look like.
  //
  // Two of them and not three, deliberately: past two the rows collapse into a
  // single "N things to use up" and the demo would show the summary instead of
  // either of the captions worth seeing.
  addToPantry('Red bell pepper');
  setExpiresAt(itemNamed('Red bell pepper').id, dayKeyOf(addDays(new Date(), 1)));
  setExpiresAt(itemNamed('Cilantro').id, dayKeyOf(new Date()));

  // An opened jar, which is the second lexicon's whole reason for existing.
  // addToPantry deliberately doesn't date anything ("Got it" doesn't say
  // *when*), so this row has no countdown at all until it's opened — and then
  // it has a real one, dated from the opening rather than from a purchase.
  addToPantry('Salsa');
  setOpened(itemNamed('Salsa').id, true);

  // A row that has gone bad before, which is the only thing the disposal record
  // is for: opening Cilantro's Use by field says "Went bad 2 of 3 times" right
  // where the shelf life is edited, so the number the app guessed and the
  // evidence against it are on the same screen. Cilantro because it's the
  // herb everyone has thrown out, and because it's already the row here with a
  // use-by day and nothing planned to eat it.
  //
  // Through the store action like everything else, so a seeded record can't
  // drift from the type — which means the second "went bad" raises the
  // shelf-life offer for real, and the demo has to put it back down. A banner
  // is a reaction to a tap, and nobody tapped anything.
  recordDisposal(itemNamed('Cilantro').id, 'usedUp');
  recordDisposal(itemNamed('Cilantro').id, 'spoiled');
  recordDisposal(itemNamed('Cilantro').id, 'spoiled');
  dismissDisposalOffer();

  // Running low, which is the one pantry state that touches the shopping list:
  // the row is on this week's list because of this line, not because anyone
  // typed it there. Coffee, because it's the thing people actually notice
  // running out of.
  setRunningLow(itemNamed('Coffee').id, true);

  // The freezer, on both halves of the kitchen. Chicken is the case the feature
  // was built for: the shelf-life lexicon gives it two days, so the trip above
  // stamped a use-by date on it, and without a freezer the demo would open with
  // "Use up Chicken breast" nagging about meat that's under an inch of ice. Its
  // stored date is deliberately left in place and simply not read, which is what
  // the Pantry row's "In the freezer" and "Frozen …" caption is showing.
  setFrozen(itemNamed('Chicken breast').id, true);
  // And a bag of peas, which is what most of a freezer actually is: something
  // with no use-by date at all, in the freezer because that's where it lives.
  // Without a row like it the section would read as a place perishables go to
  // hide rather than a place in the kitchen.
  addToPantry('Frozen peas');
  setFrozen(itemNamed('Frozen peas').id, true);

  // Two loaves in the kitchen at once, in two different places — the pantry
  // state that lives on a *box* rather than on the item. This is the case those
  // four columns exist for: freezing the spare loaf while you work through the
  // one that's out is a thing everybody does, and with one slot per item the
  // app could only ever have called both of them frozen. Deliberately the two
  // boxes not rated "never again" — a loaf you avoid is not one you have two of.
  //
  // **After the trips, not beside the other product seeding**, because Arnold's
  // is Bread's preferred box and a finished trip clears exactly these four
  // columns on it (dbFinishGroceryShopping) — the packet you froze is not the
  // packet you just carried home. Seeded up there, the trip below would wipe it
  // and the demo would quietly lose the feature.
  if (sourdough) setProductFrozen(sourdough.id, true);
  if (arnolds) {
    setProductOnHandUntil(arnolds.id, defaultOnHandUntil(itemNamed('Bread'), new Date()));
  }

  // A family pack split in two, which is "Freeze some" (#2925): half the ground
  // beef in the freezer, the other half out and counting down. Ground beef
  // because the 2 lb pack above is exactly what people buy big and split, and
  // unlike the two loaves there's no brand to tell the halves apart by, which
  // is the case a named box couldn't cover. The item keeps its own use-by day
  // (three days out, so it doesn't join the two "use up" rows above) and the
  // portion gets a row of its own under the freezer. Through addToPantry, like
  // the pepper, since no trip in this seed buys it.
  addToPantry('Ground beef');
  setExpiresAt(itemNamed('Ground beef').id, dayKeyOf(addDays(new Date(), 3)));
  freezePortion(itemNamed('Ground beef').id);

  // A walk order the user has clearly edited: a custom section they file two
  // things into by hand, a built-in they never shop deleted (which leaves the
  // tombstone that stops normalizeAisleOrder re-appending it), and Frozen
  // moved to the end because that's the last thing you want in the trolley.
  const bulkBins = addAisle('Bulk bins');
  if (bulkBins) {
    setAisle(itemNamed('Almonds').id, bulkBins);
    setAisle(itemNamed('Rice').id, bulkBins);
  }
  deleteAisle('Personal Care');
  const order = useGroceryStore.getState().aisleOrder;
  setAisleOrder([...order.filter(a => a !== 'Frozen'), 'Frozen']);

  // Trader Joe's walks an order of its own (#2938): its freezers come straight
  // after produce, where the usual order above puts Frozen last. The seeded
  // trip below is at Trader Joe's, so the list follows this walk (Ice cream
  // comes up second rather than last) and the Aisles tab opens on it, with its
  // way back to the usual order. Set after the usual order, since an
  // arrangement is measured against it and one that matched would save as none.
  const tjWalk = useGroceryStore.getState().aisleOrder.filter(a => a !== 'Frozen');
  tjWalk.splice(tjWalk.indexOf('Produce') + 1, 0, 'Frozen');
  setShopAisleOrder(traderJoes.id, tjWalk);

  // Household holds Paper towels/Toilet paper/Dish soap above — none of it is
  // food, so it's flagged non-food the way a real shopper filing that aisle
  // for the first time would, keeping it out of the nutrition backfill queue
  // and the food log's own suggestions.
  setAisleNonFood('Household', true);

  // What's on the list right now, with two things already in the trolley — the
  // state the finish-shopping sheet is for. Milk, Eggs, Bananas, Bread and
  // Tortillas are already catalog rows (bought or linked above) and go back
  // on the list as themselves; Cheddar, Sparkling water and Ice cream were
  // never bought or linked, so clearList dropped them — they're typed fresh,
  // same as a name nobody has shopped for yet.
  // Cottage cheese is here for the brand rule: it's on the list, Trader Joe's
  // is recorded with the wrong brand, and the trip below is at Trader Joe's —
  // which is what puts the wrong-brand caption on a row you can actually see.
  const ON_LIST_EXISTING = [
    'Milk', 'Eggs', 'Bananas', 'Bread', 'Tortillas', 'Peanut butter', 'Cottage cheese',
  ];
  addExistingMany(idsNamed(ON_LIST_EXISTING));
  ['Cheddar', 'Sparkling water', 'Ice cream'].forEach(name =>
    addByName(name, undefined, undefined, { registerUndo: false })
  );
  setCheckedMany(idsNamed(['Milk', 'Bananas']), true);

  // Coriander, typed fresh — see the Cilantro trip above. It has to be added
  // here, after the clear: it carries nothing anyone put on it, so clearList
  // would sweep it along with every other bare name on the list.
  addByName('Coriander', undefined, undefined, { registerUndo: false });

  // One thing under two names, for Tidy catalog. Here for the same reason as
  // Coriander: nothing was ever bought, so the clear above would drop them.
  ['Ground ginger', 'Ginger powder'].forEach(name => addByName(name, undefined, undefined, { registerUndo: false }));

  // The shelf-life correction itself: a name the lexicon has never heard of
  // (cheddar isn't in it), given a shelf life by hand. Cheddar is still on
  // the list and hasn't been bought in this seed, so this doesn't count down
  // yet — it only turns into a real use-by date the next time a trip actually
  // buys it. See GroceryItem.shelfLifeDays.
  setShelfLifeDays(itemNamed('Cheddar').id, 21);

  // ...plus tonight's dinner, added off the recipe, so a few rows carry "from
  // Weeknight chicken stir-fry" rather than looking hand-typed.
  // The aisles come from the ingredient rows the sheet reviewed, not from the
  // lexicon — "red bell pepper" would otherwise land under Baking & Spices on
  // its last token, and "serrano chile" is a name the lexicon has never heard.
  // The chile is the recipe's either/or, and it's on the list as one: this is
  // the shop where "Decide at the shop" was picked instead of answering
  // serrano-or-jalapeño at the kitchen table, so both rows are here under one
  // choiceGroup and ticking either at the shelf takes the other off. It's the
  // only place the grocery half of either/or shows up in the demo (#1572), and
  // the reason it's seeded through addFromPlan rather than addByName is that
  // this is exactly the path a recipe takes to get there.
  addFromPlan([
    { name: 'Chicken breast', quantity: '2', aisle: 'Meat & Seafood', choiceGroup: null },
    { name: 'Red bell pepper', quantity: '1', aisle: 'Produce', choiceGroup: null },
    { name: 'Soy sauce', quantity: '2 tbsp', aisle: 'Pantry', choiceGroup: null },
    { name: 'Serrano chile', quantity: '1', aisle: 'Produce', choiceGroup: `${recipes.stirFry}:Chile` },
    { name: 'Jalapeno', quantity: '1', aisle: 'Produce', choiceGroup: `${recipes.stirFry}:Chile` },
  ].map(row => ({
    ...row,
    sourceRecipeId: recipes.stirFry,
    sourceRecipeTitle: 'Weeknight chicken stir-fry',
  })));

  // One row two recipes want, with amounts that can't be added: the row shows
  // each amount under its own recipe instead of one joined string.
  addFromPlan([
    { name: 'Scallions', quantity: '2, chopped, white and green parts divided', aisle: 'Produce', sourceRecipeId: recipes.stirFry, sourceRecipeTitle: 'Weeknight chicken stir-fry' },
  ]);
  addFromPlan([
    { name: 'Scallions', quantity: '2, chopped', aisle: 'Produce', sourceRecipeId: recipes.soup, sourceRecipeTitle: 'Weeknight vegetable soup' },
  ]);

  // A second list, for the week away. Seeded because separate lists are one of
  // the capabilities that stay invisible until something uses them: with only
  // "Groceries" on file the switcher is a chevron beside a title that never
  // changes, which reads as a feature the app hasn't got.
  //
  // Built by switching to it and adding normally rather than by writing
  // membership rows — every add path files the active list's entry, and going
  // through the same door is what stops the seed drifting from the store.
  //
  // **Three of the five names are on the list at home too, and that is the
  // point.** A row can be in two trolleys at once with its own tick in each
  // (see GroceryListEntry), and the staples you need in both kitchens are the
  // ordinary case rather than an edge one — a demo whose two lists were
  // disjoint would show the feature working and hide the thing that makes it
  // work.
  //
  // Before `startTrip`, because setActiveList ends a running trip: switching
  // trolleys makes "I'm standing in this store shopping for *this*" false.
  //
  // Left as the *inactive* list, with the screen opening on Groceries: the
  // demo's whole shop is at home, so someone handed the phone should find the
  // away list rather than land in it.
  const airbnb = addList('Airbnb');
  if (airbnb) {
    // And the Lisbon trip buys from it, which is the only way the nomination is
    // visible at all (see Project.awayListId). Inert for the same reason
    // `awayPauses` is: the trip is three weeks out, so `checkAwayGroceryList`
    // has nothing to switch and a demo session never opens on a list somebody
    // handed the phone did not choose. Looked up by title rather than passed
    // in, because the project is seeded before any grocery list exists.
    const lisbon = useProjectStore.getState().projects.find(p => p.title === 'Lisbon, with Mia');
    if (lisbon) useProjectStore.getState().updateProject(lisbon.id, { awayListId: airbnb.id });
    setActiveList(airbnb.id);
    ['Coffee', 'Milk', 'Eggs', 'Olive oil', 'Paper towels'].forEach(name =>
      addByName(name, undefined, undefined, { registerUndo: false })
    );
    setActiveList(null);
  }

  // No shopping trip is started here: entering demo mode must not begin one on
  // its own. The store claims below (Tortillas not stocked at Trader Joe's,
  // Peanut butter on record at Costco alone) are recorded on the rows, and show
  // up as soon as someone starts a trip at that store.
  //
  // Milk has a price recorded at Trader Joe's, so the item's price history is
  // not empty. Bananas is left unpriced.
  // A finished trip clears a typed quantity, so the gallon this price is for is
  // set again for the price to pair with, then cleared like any bought row.
  setQuantity(itemNamed('Milk').id, '2 gal');
  setItemPrice(itemNamed('Milk').id, 349, traderJoes.id);
  setQuantity(itemNamed('Milk').id, null);

  // Stated per 100g with no portions and no serving weight — a real barcode
  // source's ordinary way of labelling a drink, and exactly the panel that
  // used to refuse every volume amount outright. `isBeverageName` reads
  // "Sparkling water" off the aisle lexicon as a beverage, so logging it by
  // the millilitre (see `seedFoodLog`'s `meals`) is answered by
  // `scalePanelToAmount`'s density fallback rather than refused. Set last,
  // after clearList dropped and re-typed this row above — a panel set any
  // earlier would have been thrown away with it.
  setItemNutrition(itemNamed('Sparkling water').id, {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 0, sodiumMg: 7 },
    portions: [],
    source: 'openFoodFacts',
    sourceId: null,
    recordedAt: subDays(today, 10).toISOString(),
  });

  // Two rows pinned for the trip coming up, so the pin on each row reads as lit
  // somewhere and the header's Pinned filter has something to show. Last, since
  // finishing a shop clears the pins on its list.
  const { listEntries, togglePinned } = useGroceryStore.getState();
  listEntries
    .filter(e => e.listId === null && !e.checked)
    .slice(0, 2)
    .forEach(e => togglePinned(e.itemId));
}

// ---------------------------------------------------------------------------
// The week's meals, and what they left in the fridge
// ---------------------------------------------------------------------------

/**
 * A fortnight of dinners either side of today, and four containers in the
 * fridge at four different points on the clock.
 *
 * `loadRange` first, and it matters: the meal plan store is range-scoped, so a
 * write outside the loaded window goes to SQLite and is deliberately *not*
 * patched into memory — which would leave setCooked/setRecipeScale/
 * setRecipeChoices below with nothing to find. The window also means Today's
 * planned-meals section is populated the moment demo mode starts, rather than
 * staying blank until the meal plan screen has been visited once.
 */
/**
 * The weekly "plan this week" nudge, as the stack of seven it fires as (#1585,
 * retargeted to the trigger's own week rather than the one after by #1730).
 *
 * Seeded rather than left to `checkMealPlanNudge`, which is off by default and
 * fires once a week at a configured hour — a demo can't wait for Sunday. The
 * days and the titles come from `dueMealPlanNudge` itself rather than being
 * written out here, so the demo can't drift from what the generator actually
 * produces; only the trigger is faked, by asking it about today.
 *
 * The target week is now the same one `seedMealPlanAndFridge` above already
 * fleshes out, so the row counters' range comes from that existing spread
 * rather than from meals planted here: today (offset 0) is always planned end
 * to end up there, which is the "ready to complete" state on its own, and most
 * of the days around it already carry one or two meals, which is the partial
 * state. Nothing is added here — adding a second "3/3" day on top of today's
 * would be the very bug this retargeting introduced (#1730).
 */
function seedMealPlanNudgeStack(
  today: Date,
  weekStartsOn: WeekStart,
  plan: (dayOffset: number, slot: MealSlot, entry: { title: string; recipeId?: string; cookTask?: boolean | null }) => unknown
): void {
  const { addTask, updateTask } = useTaskStore.getState();
  const { createGroup, setGroupCollapsed } = useTaskGroupStore.getState();

  // Fire it as though the trigger were now — midnight today, on today's own
  // weekday, never fired before.
  const due = dueMealPlanNudge(today, weekStartsOn, today.getDay(), '00:00', null);
  if (!due) return;

  const group = createGroup(due.title, 'Meal Plan');
  setGroupCollapsed(group.id, false);
  due.days.forEach((day, index) => {
    const task = addTask({
      title: day.title,
      dueDate: due.dueDate.toISOString(),
      linkUrl: mealPlanNudgeLinkUrl(day.dayKey),
      category: 'Meal Plan',
      groupId: group.id,
      ...generatedBy('mealPlanNudge', day.dayKey),
    });
    updateTask(task.id, { sortOrder: index + 1 }, { skipPostponeCount: true });
  });
}

function seedMealPlanAndFridge(recipes: DemoRecipes, today: Date): void {
  const { loadRange, planMeal, setCooked, setRecipeScale, setRecipeChoices, setRecipeOverrides, setItemPicks, stampAddedToList } =
    useMealPlanStore.getState();
  const { markCooked } = useRecipeStore.getState();
  const { logLeftover, finishLeftover, setFrozen: setLeftoverFrozen } = useLeftoverStore.getState();
  const weekStartsOn = useSettingsStore.getState().weekStartsOn;
  // The two categories the kitchen's generated tasks file under, named and
  // pointed at explicitly rather than left to ensureGeneratedTaskCategories:
  // that pass reads the *real* install's settings (demo mode swaps the
  // database, not the in-memory preferences), so a demo that relied on it
  // would look different depending on what the person's own settings happened
  // to say. These are the names a fresh install gets.
  const { addCategory, setCategoryEmoji } = useCategoryStore.getState();
  ([['Meal Plan', '🍽️'], ['Leftovers', '🥡']] as Array<[string, string]>).forEach(([name, emoji]) => {
    addCategory(name);
    setCategoryEmoji(name, emoji);
  });
  useSettingsStore.getState().setMealCookTaskCategory('Meal Plan');
  useSettingsStore.getState().setLeftoverUseUpTaskCategory('Leftovers');

  loadRange(dayKeyOf(subDays(today, 14)), dayKeyOf(addDays(today, 14)));

  const plan = (
    dayOffset: number,
    slot: MealSlot,
    entry: {
      title: string; recipeId?: string; leftoverId?: string;
      cookTask?: boolean | null; logMeal?: boolean | null;
    }
  ) =>
    planMeal({
      date: dayKeyOf(addDays(today, dayOffset)),
      slot,
      title: entry.title,
      recipeId: entry.recipeId ?? null,
      leftoverId: entry.leftoverId ?? null,
      cookTask: entry.cookTask ?? null,
      logMeal: entry.logMeal ?? null,
    });

  // --- Nights already cooked ----------------------------------------------
  // cookedAt is the one thing an entry tracks about the past; the recipe's own
  // cookCount is bumped separately and never derived back from entries, which
  // is why both calls are here.
  //
  // These opt out of a cook task (#1402): a night eight days ago doesn't want
  // a task spawned and instantly completed, which would date a cooking to
  // right now and put five of them in today's Logbook and Stats.
  const cooked = (
    dayOffset: number,
    slot: MealSlot,
    entry: { title: string; recipeId?: string }
  ) => {
    const planned = plan(dayOffset, slot, { ...entry, cookTask: false });
    if (planned) setCooked(planned.id, true);
    if (entry.recipeId) markCooked(entry.recipeId);
    return planned;
  };

  cooked(-8, 'dinner', { title: 'Lemon garlic salmon', recipeId: recipes.salmon });
  cooked(-6, 'dinner', { title: 'Takeout curry' });
  cooked(-5, 'lunch', { title: 'Turkey and avocado sandwich', recipeId: recipes.sandwich });
  const steakNight = cooked(-4, 'dinner', {
    title: 'Seared steak with potatoes',
    recipeId: recipes.steak,
  });
  if (steakNight) {
    // Cooked for eight — a fact about that Sunday, never written back onto the
    // recipe, so every other meal using it is untouched.
    setRecipeScale(steakNight.id, 2);
    // ...and that night it was the roast potatoes rather than the default mash.
    const roasted = componentIdFor(recipes.steak, recipes.roasties);
    if (roasted) setRecipeChoices(steakNight.id, [roasted]);
  }
  // Last week's grain bowl, filled from what was around then, so the picker's
  // "Last time" has a cooking to offer back. This week's (below) is unfilled.
  const bowlRecipe = useRecipeStore.getState().recipeById(recipes.bowl);
  const bowlNight = cooked(-7, 'lunch', { title: 'Any Grain Bowl', recipeId: recipes.bowl });
  if (bowlNight && bowlRecipe) {
    const picks: Record<string, string[]> = {
      Grain: ['brown rice'], Protein: ['chickpeas'], Vegetables: ['broccoli', 'carrots'], Sauce: ['tahini'],
    };
    setRecipeOverrides(bowlNight.id, bowlRecipe.blanks.reduce(
      (overrides, blank) => withBlankFill(overrides, blank.id, fillBlank(blank, picks[blank.label] ?? [])),
      [] as RecipeOverride[],
    ));
    // ...with the optional lemon that time (RecipeIngredient.optional, picked per meal).
    const lemonLine = bowlRecipe.ingredients.find(i => i.optional);
    if (lemonLine) setRecipeChoices(bowlNight.id, [lemonLine.id]);
  }
  const stirFryNight = cooked(-1, 'dinner', {
    title: 'Weeknight chicken stir-fry',
    recipeId: recipes.stirFry,
  });
  // Planned and then not cooked — the night the week got away from you. Without
  // one of these, Stats' "Planned meals cooked" row can only ever read "n of n"
  // and the fraction looks like it has no other state (#1367). Opted out of a
  // cook task for the same reason the cooked nights are: a task for a dinner
  // three days ago wants neither spawning nor completing.
  plan(-3, 'dinner', { title: 'Chicken tacos', cookTask: false });

  // --- What those left behind ---------------------------------------------
  // One container at each point on the clock, so the freshness ladder, the
  // hub-pill badge and the "use it up" nudge all have something to show.
  const stirFryLeftover = logLeftover({
    title: 'Chicken stir-fry',
    recipeId: recipes.stirFry,
    sourceEntryId: stirFryNight?.id ?? null,
    storedAt: subDays(today, 1).toISOString(),
    keepDays: 3,
  });
  // A component's leftover points at the component's own recipe, not at the
  // dinner it was part of: this is a tub of mash, not a tub of steak. Five days
  // because that's what the mash recipe says its leftovers keep — the number the
  // log sheet would have opened on.
  logLeftover({
    title: 'Mashed potatoes',
    recipeId: recipes.mash,
    sourceEntryId: steakNight?.id ?? null,
    storedAt: subDays(today, 4).toISOString(),
    keepDays: 5,
  });
  // Weighed on the way into the fridge, which is the fridge half of
  // Recipe.cookedWeightG and is only worth doing on a dish that has one: this
  // container is 300 g of a salmon tray that came to 900 g, so finishing it
  // logs a third of the dish rather than a guess at "one serving". Salmon
  // because it is the seeded recipe that has been weighed.
  logLeftover({
    title: 'Lemon garlic salmon',
    recipeId: recipes.salmon,
    storedAt: subDays(today, 1).toISOString(),
    keepDays: 1,
    weightG: 300,
  });
  // A takeaway with no recipe, carrying its own estimated figures: the fridge
  // block in "What did you eat?" logs it with these.
  logLeftover({
    title: 'Massaman curry',
    storedAt: subDays(today, 1).toISOString(),
    keepDays: 3,
    nutrition: containerPanelFromAmounts({ calorieKcal: 720, proteinG: 32, carbsG: 58, fatG: 38 }, { estimated: true }),
  });
  logLeftover({
    title: 'Carrot cake',
    recipeId: recipes.cake,
    storedAt: subDays(today, 3).toISOString(),
    keepDays: 3,
  });
  // Logged by hand with no recipe behind it — half a takeaway is a leftover.
  logLeftover({
    title: 'Takeout curry',
    storedAt: subDays(today, 6).toISOString(),
    keepDays: 3,
  });

  // A portion put in the freezer rather than eaten in time — the fridge half of
  // the same feature, and the reason it exists on both halves: a container of
  // chilli and a bag of spinach going in the freezer are one fact to the cook.
  // Its keep-until is weeks past, which is exactly the point: nothing counts
  // down, nothing is red, and it sits under "In the freezer" beside the peas.
  const frozenChilli = logLeftover({
    title: 'Beef chili',
    storedAt: subDays(today, 24).toISOString(),
    keepDays: 4,
  });
  if (frozenChilli) setLeftoverFrozen(frozenChilli.id, true);

  // The other way into the freezer, and the one the log sheet asks about: a
  // batch cooked and split at the sink, half for this week and half for a
  // night in November. Two rows rather than one, because a container has one
  // clock — the fridge half counts down and the freezer half doesn't, which is
  // the whole reason "Both" writes twice instead of writing a flag.
  const batchStoredAt = subDays(today, 2).toISOString();
  logLeftover({ title: 'Sausage ragù', storedAt: batchStoredAt, keepDays: 4 });
  logLeftover({ title: 'Sausage ragù', storedAt: batchStoredAt, keepDays: 4, frozen: true });

  // Closed out, so the fridge history has both endings in it. "We ate it" and
  // "it went off" are the two things the feature exists to tell apart.
  const eaten = logLeftover({
    title: 'Roast chicken',
    storedAt: subDays(today, 9).toISOString(),
    keepDays: 3,
  });
  if (eaten) finishLeftover(eaten.id, 'eaten');
  const tossed = logLeftover({
    title: 'Lentil soup',
    storedAt: subDays(today, 12).toISOString(),
    keepDays: 4,
  });
  if (tossed) finishLeftover(tossed.id, 'tossed');

  // --- The week ahead ------------------------------------------------------
  // Cook tasks (#1402) are shown as a mixture on purpose, because both halves
  // of the feature are invisible until something uses them. Today's oats and
  // dinner each put a "Make …" task on the day — segmented to their slot, so
  // the dinner one stays hidden until evening — while the sandwich and the
  // snack plate opt out, which is what the entry sheet's per-meal toggle
  // writes. A day where every recipe became a chore is exactly the pile-up the
  // toggle exists for.
  //
  // That mixture is now also what shows both halves of the *fold* (#1571): the
  // two with a cook task appear as ordinary task rows, and the two without
  // appear as context rows in the same section — which is the whole point of
  // meals going inline rather than into a strip of their own. The demo files
  // them under Meal Plan (see the categories seeded above) so they land in a
  // section rather than loose above every one.
  plan(0, 'breakfast', { title: 'Overnight oats', recipeId: recipes.oats });
  plan(0, 'lunch', { title: 'Turkey and avocado sandwich', recipeId: recipes.sandwich, cookTask: false });
  plan(0, 'dinner', { title: 'Weeknight chicken stir-fry', recipeId: recipes.stirFry });
  plan(0, 'snack', { title: 'Hummus snack plate', recipeId: recipes.snacks, cookTask: false });
  // Breakfast marked skipped (MealSkip), over the oats planned for it: with
  // the meal strip on (Settings, mealsOnToday 'top') it reads "Skipped" rather
  // than "Choose", and its menu offers "Not skipped". Nothing else reads it,
  // so inline mode looks as it did.
  useMealSkipStore.getState().setSkipped(dayKeyOf(today), 'breakfast', true);

  // Captured for the shopping task seeded at the end of this function — it's
  // the night the kitchen can't currently make.
  const salmonNight = plan(1, 'dinner', { title: 'Lemon garlic salmon', recipeId: recipes.salmon });
  // The frozen chili, planned for tomorrow's lunch: a frozen container is
  // still live and plannable, which is most of what anyone freezes one for.
  // Captured for the freezer task seeded at the end of this function. It took
  // the place of a second morning of oats, which kept tomorrow at two meals
  // of three: the nudge's counter wants exactly one day planned end to end
  // (today), with the rest of the week spread either side of it.
  const chiliLunch = frozenChilli
    ? plan(1, 'lunch', { title: 'Beef chili', leftoverId: frozenChilli.id })
    : null;

  // Freeform — planning doesn't require a recipe, and a night that just says
  // "eating out" holds its place and counts like any other.
  // Deliberately opted out of the food log offer, and this is the one meal in
  // the seed that says no. The per-meal answer is invisible until something
  // uses it — a feature with no row in the seed reads as one the app hasn't
  // got — and a night out is exactly the meal somebody would decline: the app
  // has no idea what was on the plate, so counting it would be fiction.
  plan(2, 'dinner', { title: 'Eating out', logMeal: false });
  plan(2, 'lunch', { title: 'Any Grain Bowl', recipeId: recipes.bowl });

  // Eating the chilli that's in the fridge. Planning against a leftover
  // deliberately doesn't close it out — a pot feeds two dinners.
  if (stirFryLeftover) {
    plan(3, 'dinner', {
      title: 'Leftover chicken stir-fry',
      leftoverId: stirFryLeftover.id,
    });
  }

  // Two things on one dinner — real, and the reason there's no UNIQUE(date, slot).
  plan(4, 'dinner', { title: 'Lemon garlic salmon', recipeId: recipes.salmon });
  plan(4, 'dinner', { title: 'Simple green salad', recipeId: recipes.salad });

  const sundayRoast = plan(5, 'dinner', {
    title: 'Seared steak with potatoes',
    recipeId: recipes.steak,
  });
  // Basted in vegan butter that night: the "either one" answered for this
  // cooking (MealPlanEntry.itemPicks), where the carrot cake below is not.
  if (sundayRoast) setItemPicks(sundayRoast.id, [{ pair: eitherPairKey('butter', 'vegan butter'), use: 'vegan butter' }]);
  // Roast potatoes again this week, decided in advance.
  if (sundayRoast) {
    const roasted = componentIdFor(recipes.steak, recipes.roasties);
    if (roasted) {
      setRecipeChoices(sundayRoast.id, [roasted]);
      // ...with a bag from the freezer instead of making them (a one-off
      // replacement, MealPlanEntry.recipeOverrides): that night buys the bag,
      // the recipe still lists the dish, and the other Sunday is unchanged.
      const bag = makeIngredient('1 bag frozen roast potatoes');
      if (bag) setRecipeOverrides(sundayRoast.id, [{ targetId: roasted, replacement: bag, note: 'Straight from the freezer.' }]);
    }
  }
  plan(5, 'snack', { title: 'Carrot cake with cream cheese frosting', recipeId: recipes.cake });

  seedMealPlanNudgeStack(today, weekStartsOn, plan);

  // The run ends on a night nobody has decided yet: breakfast planned, dinner
  // open, which is the one state a day reads ambiguously in — a day holding
  // something already can't be told from a decided one at a glance, least of
  // all at compact density. It also leaves the suggestion shelf somewhere to
  // land, which a fortnight with every dinner spoken for does not.
  plan(6, 'breakfast', { title: 'Overnight oats', recipeId: recipes.oats });

  // Today's meal tasks, through the generator rather than written out here —
  // the same call the app makes on every launch, so the demo can't show a shape
  // the real pass wouldn't produce. It reads today's slots as they now stand,
  // which is why it runs after the week above is planted: breakfast and dinner
  // are answered and get "Make X → Eat X", and the two nights that opted out
  // (`cookTask: false` on lunch and the snack) get no task and appear as
  // context rows instead — both sides of the same section, which is what the
  // arrangement is for.
  //
  // It writes a week rather than a day, which is what puts both states on one
  // screen: the nights already planned read "Make X" on their own day, and the
  // slots nobody has filled in (the open dinner on offset 6 above, every lunch
  // past the ones seeded) read "Choose dinner" — undecided, and saying so.
  useTaskStore.getState().checkMealSlotTasks();

  // This week's ingredients have been through "Add week to list" already —
  // a stamp on the week header, never a lock on adding again.
  stampAddedToList(dayKeyOf(buildWeekDays(today, weekStartsOn)[0]));

  // Two meals chosen for this week with no night yet: the "Recipe pool"
  // card, which is the only way to see that the plan can hold a meal before it
  // has a day.
  const poolWeek = dayKeyOf(buildWeekDays(today, weekStartsOn)[0]);
  for (const id of [recipes.steak, recipes.salad]) {
    const recipe = useRecipeStore.getState().recipeById(id);
    if (recipe) useMealPlanStore.getState().addToPool(poolWeek, { recipeId: recipe.id, title: recipe.name });
  }

  // --- A meal the kitchen can't currently make ------------------------------
  // The generator that says so before the night arrives, which is the whole
  // point of it: planning a week has never required owning any of it, and until
  // this existed the only way to find out was to open the meal plan and tap the
  // cart yourself, on a day you had no reason to be thinking about tomorrow.
  //
  // Tomorrow's salmon is the honest instance rather than an invented one. It
  // genuinely qualifies against the catalog seeded above — no row at all for
  // salmon fillets or asparagus, and butter is explicitly marked out of
  // (OUT_OF_IT_UNTIL) — while lemons, garlic and the mash's potatoes are all
  // there, so the row means "you're short two things", not "this recipe is
  // unknown to me". That matters because the shortfall check runs on every
  // foreground: a seeded task the real pass disagreed with would delete itself
  // the moment the demo was opened.
  //
  // Written out here rather than via checkMealShortfallTasks, unlike the meal
  // tasks above, because that pass reads the *real* install's setting and this
  // generator ships off — so a demo relying on it would show the feature only
  // to the people who had already found it. Same reason the pantry check is
  // written by hand, and the category is named for the same reason too.
  if (salmonNight) {
    useSettingsStore.getState().setMealShortfallTaskCategory('Meal Plan');
    useTaskStore.getState().addTask({
      title: mealShortfallTitle(salmonNight.date, salmonNight.slot, 'Lemon garlic salmon'),
      dueDate: today.toISOString(),
      linkUrl: mealShortfallLinkUrl(salmonNight.date, salmonNight.id),
      category: 'Meal Plan',
      ...generatedBy('mealShortfall', salmonNight.id),
    });
  }

  // --- Something tonight's dinner needs out of the freezer ------------------
  // The freezer generator (#2926, off by default, so written by hand for the
  // shortfall task's reason). Tomorrow's lunch is the chili frozen with the
  // leftovers above, which is the honest instance. (Tonight's stir-fry isn't:
  // its chicken breast is frozen too, but it's also on the list, so the rule
  // reads it as being bought fresh.) Worked out with the real rule rather than
  // typed, so the first foreground sweep can't disagree with it and clear the
  // row.
  if (chiliLunch) {
    const grocery = useGroceryStore.getState();
    const frozen = frozenForMeal(
      chiliLunch,
      new Map(useRecipeStore.getState().recipes.map(r => [r.id, r])),
      useLeftoverStore.getState().leftovers,
      grocery.items,
      grocery.itemSubs,
      standingSwapMap(grocery.itemSubs, grocery.items),
      new Date(),
      grocery.itemProducts
    );
    if (frozen && frozen.names.length > 0) {
      useSettingsStore.getState().setMealThawTaskCategory('Meal Plan');
      useTaskStore.getState().addTask({
        title: mealThawTitle(chiliLunch.date, chiliLunch.slot, frozen.names),
        dueDate: today.toISOString(),
        linkUrl: mealThawLinkUrl(frozen),
        category: 'Meal Plan',
        ...generatedBy('mealThaw', chiliLunch.id),
      });
    }
  }

  // --- A planned meal with nothing logged -----------------------------------
  // The reverse-window generator (off by default, same reasoning as the
  // shortfall task above): yesterday's stir-fry was cooked but never logged
  // anywhere in this seed, which is the honest instance of what this
  // generator exists to ask about rather than an invented one. Written out
  // by hand for mealShortfallTasks' own reason: this generator ships off too.
  if (stirFryNight) {
    useSettingsStore.getState().setMealLogNudgeTaskCategory('Meal Plan');
    useTaskStore.getState().addTask({
      title: mealLogNudgeTitle(stirFryNight.date, stirFryNight.slot, 'Weeknight chicken stir-fry'),
      dueDate: today.toISOString(),
      linkUrl: mealLogNudgeLinkUrl(stirFryNight.date),
      category: 'Meal Plan',
      ...generatedBy('mealLogNudge', stirFryNight.id),
    });
  }

  // The nights above went through setCooked, which raises the post-cook sheet
  // — so the last of them would drop demo mode straight into a sheet asking
  // about a dinner eight days ago.
  //
  // It's cleared rather than left standing, and this is the one capability
  // here that genuinely can't be seeded: the recap isn't a row, it's the app's
  // answer to a tap you just made. Seeding one would be asserting a tap that
  // never happened, and its lasting outputs are a rating, a fridge row and an
  // item marked out of — the last of which is a *negative*, so it shows up as
  // nothing at all. The honest way to see this feature is to mark a meal
  // cooked, which the demo is fully set up for: tonight's stir-fry, its
  // ingredients and an unrated recipe are all here.
  useMealPlanStore.getState().clearCookRecap();

  // "Usually cooking for" (#2910), set only once every night above is planned:
  // it decides where a meal planned from here on starts and moves nothing
  // already on the plan, so setting it first would have quietly rescaled the
  // seed. Planning the salmon (serves 2) from the demo shows it as 2x.
  useSettingsStore.getState().setHouseholdServings(4);

}
