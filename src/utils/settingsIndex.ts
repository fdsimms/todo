/**
 * What Settings contains, as data — the groups and one record per searchable
 * row. One group (Automations) lives on a screen of its own in the side menu
 * rather than behind a row here, and is indexed all the same; see
 * `SettingsGroup.screen`.
 *
 * This is a *search index*, not a description of the UI. It deliberately
 * carries no control type, no current value and no handler: the rows stay
 * hand-written JSX in `src/screens/settings/`, because a config able to
 * express a toggle, a value disclosure, a pill row, an inline time picker, a
 * text field and a destructive action — each with its own conditional
 * visibility and alert flow — would be harder to read than the JSX it
 * replaced. What the index is for is the two jobs the JSX can't do: listing
 * the groups, and finding a row you can't see.
 *
 * Its one obligation is to stay in step with that JSX. An entry whose row was
 * renamed or deleted is a search result that goes nowhere, so
 * `settingsIndex.test.ts` guards the structural half of that.
 *
 * The one block that is *not* hand-written is the AI features section, and the
 * reason is that it is the one block of Settings whose rows aren't hand-written
 * either: `PrivacyAiSettings` maps straight over `aiFeaturesFor(kitchenEnabled)`,
 * so a feature added to `AI_FEATURES` grows a row on its own and only the index
 * had to be remembered separately. It wasn't — `substitutes` and `receiptImport`
 * shipped rows with no entry at all, unfindable by search, and `taskBreakdown`
 * kept an entry naming a label ("Task suggestions") the row had stopped
 * rendering. Deriving the entries from the same list is what makes those three
 * failures unrepresentable; only the keywords, which have no counterpart in
 * `AI_FEATURES`, stay written out below.
 *
 * The generators are the second such block and were drifting the same way — see
 * `GENERATED_ENTRIES`, which derives them from `GENERATED_KIND_LIST` for the
 * same reasons and had the same three symptoms to fix. Both are the exception
 * that proves the rule above: a block of Settings is derived here exactly when
 * its *rows* are derived there, and hand-written otherwise.
 */

import { AI_FEATURES, type AiFeatureId } from './aiFeatures';
import { GENERATED_KIND_LIST, type GeneratedKind } from './generatedTasks';
import { SHOWN_ON_TODAY_TITLE, automationGroupOf, groupAutomations } from './automationGroups';
import { hasTaskSettingsSheet } from './generatedTaskSettings';

export type SettingsGroupId =
  | 'featureAreas'
  | 'appearance'
  | 'dayTime'
  | 'notifications'
  | 'capture'
  | 'calendar'
  | 'tasksProjects'
  | 'focus'
  | 'screenTime'
  | 'generated'
  | 'health'
  | 'kitchen'
  | 'workouts'
  | 'permissions'
  | 'privacyAi'
  | 'dataReset'
  | 'about';

/**
 * Named rather than hex, because this module is pure and the palette is
 * theme-dependent — the screen resolves these against `useColors()`.
 */
export type SettingsTint = 'accent' | 'orange' | 'red' | 'green' | 'purple' | 'neutral';

export interface SettingsGroup {
  id: SettingsGroupId;
  title: string;
  /** Ionicons glyph name. */
  icon: string;
  tint: SettingsTint;
  /** Dropped entirely off-platform, along with all of its entries. */
  iosOnly?: boolean;
  /**
   * Dropped with the groceries/recipes/meal-plan area, along with all of its
   * entries — the group-level version of `SettingsEntry.kitchen`.
   *
   * A whole group appearing and disappearing is a much plainer account of what
   * the master switch does than the previous arrangement, where a third of the
   * Tasks & projects screen silently changed length. It also means the rows
   * inside need no `kitchen` flag of their own: the group gate drops them, so
   * flagging them again would be a second copy of one answer.
   *
   * The switch itself must never live in a group carrying this, for the reason
   * its own entry is unflagged: it would be a setting with no way back. It
   * lives in its own Feature areas group instead.
   */
  kitchenOnly?: boolean;
  /**
   * Dropped while the Workouts area (`workoutsEnabled`) is off, along with all
   * of its entries: `kitchenOnly`'s treatment, for the other area with a switch
   * of its own. The switch lives in Feature areas for the same reason.
   */
  workoutsOnly?: boolean;
  /**
   * The menu screen this group lives on instead of behind a row in Settings.
   *
   * Its rows are still in the index, so a Settings search still finds them and
   * opening one goes to that screen (`settingsGroupTarget`). What changes is
   * only that Settings' own list of groups leaves it out
   * (`settingsIndexGroups`): a row there would be a second door to one page,
   * and the page is a feature people come back to rather than configuration.
   */
  screen?: string;
}

export const SETTINGS_GROUPS: SettingsGroup[] = [
  // First, not filed under Tasks & projects where it used to sit: these two
  // switches decide what the rest of the app even shows (a tab, a drawer hub,
  // every SIMPLE_FEATURES row), so they want to be found before the group
  // whose size they were adding to, not after eleven other sections of it.
  // Purple because they were split out of Tasks & projects, which keeps it —
  // the two groups aren't adjacent, so the reuse doesn't read as an accident.
  { id: 'featureAreas', title: 'Feature areas', icon: 'apps-outline', tint: 'purple' },
  { id: 'appearance', title: 'Appearance', icon: 'color-palette-outline', tint: 'accent' },
  { id: 'dayTime', title: 'Day & time', icon: 'sunny-outline', tint: 'orange' },
  { id: 'notifications', title: 'Notifications', icon: 'notifications-outline', tint: 'red' },
  // The two EventKit integrations were one group of 31 settings, with seven
  // sections between them. They are two subjects (what comes in from Reminders
  // and Siri, and what is read from and written to the calendar), and they
  // still share a framework, a platform gate and the same caveat (no change
  // notification, so both refresh on foreground), so they sit side by side.
  // The id stays `capture`: it is what a saved route or link already names.
  { id: 'capture', title: 'Reminders & Siri', icon: 'download-outline', tint: 'green', iosOnly: true },
  { id: 'calendar', title: 'Calendar', icon: 'calendar-outline', tint: 'orange', iosOnly: true },
  { id: 'tasksProjects', title: 'Tasks & projects', icon: 'checkbox-outline', tint: 'purple' },
  // Focus sessions, the scroll suggestion and the timers' Lock Screen activity.
  // The app blocking that used to sit in here is the Screen Time screen now.
  { id: 'focus', title: 'Focus & timers', icon: 'timer-outline', tint: 'accent' },
  // Which apps are blocked, and every reason they can be: a focus session, a
  // task that has to be done first, a failed task, a key tag. A screen in the
  // side menu rather than a group here, for Automations' reason: it opens to a
  // status (are my apps blocked right now, and why) that a list of switches
  // can't show, and people return to it rather than configuring it once.
  { id: 'screenTime', title: 'Screen Time', icon: 'lock-closed-outline', tint: 'accent', iosOnly: true, screen: 'ScreenTime' },
  // Its own group rather than one section of fourteen inside Tasks & projects,
  // which is where half that screen's rows were. It answers the question people
  // actually have about these (*what writes tasks into my list*), and it grows
  // every time a generator ships. It is also no longer in Settings at all: it
  // is the Automations screen in the side menu, beside Activity's record of
  // what it did, because it is a feature you come back to rather than
  // configuration you set once. Not `kitchenOnly`: most generators have nothing
  // to do with the kitchen and keep running without it, which is exactly the
  // bug that hiding them behind the area's gate used to cause.
  { id: 'generated', title: 'Automations', icon: 'sparkles-outline', tint: 'accent', screen: 'Automations' },
  // Not filed with Reminders & Calendar, even though it is the third thing this
  // app reads off the device. That group's own note says the two live together
  // because they share a framework, a platform gate and the same caveat, and
  // this shares none of them: EventKit tells you plainly whether you have
  // permission, and HealthKit refuses to, which is a difference the rows have to
  // explain rather than sit quietly beside.
  //
  // Red repeats Notifications', three groups up in the list Settings draws, and
  // the rule is only that a repeat never lands next to its own other instance.
  { id: 'health', title: 'Apple Health', icon: 'heart-outline', tint: 'red', iosOnly: true },
  { id: 'kitchen', title: 'Groceries & meals', icon: 'cart-outline', tint: 'orange', kitchenOnly: true },
  // After Groceries & meals, as its menu row is. These rows used to be a
  // section of Apple Health, which is `iosOnly`, so the unit and the rest timer
  // couldn't be set anywhere else. The Health write switch stays in Apple
  // Health › Log to Health, beside everything else the app writes there. Green
  // because orange is the row above, and green's other use is Reminders & Siri.
  { id: 'workouts', title: 'Workouts', icon: 'barbell-outline', tint: 'green', workoutsOnly: true },
  // Neutral from here down: the tinted groups are things you configure, the grey
  // ones are housekeeping. There are only five tints and six tinted groups in
  // Settings' own list, so one repeats, and so does red — the rule is that a repeat never lands *next to* its own other
  // instance, since adjacency is what reads as an accident rather than as a
  // category. Day & time and Groceries & meals are four rows apart.
  //
  // Permissions is read-only accounting rather than a thing you configure —
  // every row here is a status and a link to fix it elsewhere (this app's own
  // Health/Calendar/Notifications groups, or the OS's own per-app page for the
  // rest), never a switch of its own — which is what puts it here rather than
  // beside Health above.
  { id: 'permissions', title: 'App permissions', icon: 'shield-checkmark-outline', tint: 'neutral' },
  { id: 'privacyAi', title: 'Privacy & AI', icon: 'lock-closed-outline', tint: 'neutral' },
  { id: 'dataReset', title: 'Data & reset', icon: 'archive-outline', tint: 'neutral' },
  { id: 'about', title: 'About', icon: 'information-circle-outline', tint: 'neutral' },
];

export interface SettingsEntry {
  id: string;
  groupId: SettingsGroupId;
  /**
   * The screen this setting lives on instead of a row in Settings: a sheet only
   * its own screen can open (grocery aisles, a project's categories). It is
   * indexed so a search finds it, and opening it goes to that screen, with
   * `section` naming the way in. It has no row to wire, so
   * `settingsEntryWiring.test.ts` skips it, and it is never listed by a
   * screen's gear (`SCREEN_SETTINGS`), which jumps to a row.
   */
  screen?: string;
  /**
   * The row's label as rendered. Where a label is computed at runtime (the app
   * lock names whatever the device authenticates with) this is the common case
   * and the alternatives live in `keywords`.
   */
  label: string;
  /** The section header the row sits under inside its group. */
  section: string;
  /** Words that should find the row but don't appear in its label. */
  keywords?: string[];
  /**
   * Configures the groceries/recipes/meal plan area, so it disappears with it
   * when `kitchenEnabled` is off — the same treatment `iosOnly` gives a group,
   * one row at a time. These rows are scattered across four groups rather than
   * gathered into one, so the flag has to live per-entry.
   *
   * The master switch itself is deliberately *not* flagged: it's the way back.
   */
  kitchen?: boolean;
  /**
   * Configures something simplified mode takes away, so it goes with it — the
   * same one-row-at-a-time treatment `kitchen` gives the grocery area.
   *
   * The master switch itself is deliberately *not* flagged, for the reason
   * `kitchenEnabled` isn't: a setting that hid itself when switched on would
   * have no way back.
   */
  simple?: boolean;
  /**
   * Rendered only on iOS, where its *group* is not — the same one-row-at-a-time
   * treatment `kitchen` and `simple` give their areas.
   *
   * `SettingsGroup.iosOnly` covers a whole group and was the only platform flag
   * there was, so five rows sitting in cross-platform groups behind their own
   * `Platform.OS === 'ios'` check had no way to say so and stayed in the index
   * on Android: both Live Activity rows, and the two Screen Time ones (which
   * are additionally behind a runtime capability check, so they can be absent
   * on an iOS device too — the flag is the platform half, and the honest half
   * we can state here).
   */
  iosOnly?: boolean;
  /**
   * The id of the row that has to be switched on for this one to render, or
   * absent for a row that always does.
   *
   * About thirty rows sit inside a `{parentToggle && (` in their screen, so
   * searching "do not disturb" with quiet hours off, or "reschedule threshold"
   * with the postpone check off, returned a row that isn't on the page. That
   * breaks the contract SettingsScreen states: search must not turn up a row
   * that isn't rendered.
   *
   * An id rather than a predicate, deliberately. A predicate would have to read
   * the settings store, and this module is pure data — the settings-as-config
   * mistake its own header warns about. The screen holds the store, so it
   * passes `visibleSettingsEntries` the set of gating rows currently on and the
   * index just does the lookup.
   *
   * A list means any one of them: "Limit use-up tasks" renders while either
   * use-up generator is on, and "Sync now" while either sync destination is.
   */
  requires?: string | readonly string[];
  /**
   * Rows that all have to be on, for a row nested under two switches at once
   * (the Workouts row under Log to Health renders only while that section and
   * the Workouts area are both on). `requires` is "any of", so this is its
   * other half rather than a second meaning for the list.
   */
  requiresAll?: readonly string[];
  /**
   * Rendered only on a device that can have a wide window (`deviceHasWideWindows`:
   * an iPad or a Mac), because what it sets is how the sidebar and two panes
   * look. A phone never draws either, so it neither shows the row nor finds it.
   */
  wideWindowOnly?: boolean;
}

/**
 * The words that should find an AI-feature row but don't appear in its label.
 *
 * The one thing the derivation below can't take from `AI_FEATURES`, since a
 * feature's `hint` is written for someone reading the row rather than for
 * someone searching for it. Keyed by `AiFeatureId` so a new feature is a type
 * error here until it has been given some.
 *
 * `suggestions` is kept on `taskBreakdown` because that is what the row used to
 * be called, and someone who set it up under the old name will search for the
 * old name.
 */
const AI_FEATURE_KEYWORDS: Record<AiFeatureId, string[]> = {
  taskBreakdown: ['claude', 'model', 'subtasks', 'steps', 'split', 'suggestions', 'postpone'],
  askClaude: ['model', 'chat', 'assistant', 'mcp', 'write token', 'change tasks', 'talk to', 'sparkles'],
  templateSuggestions: ['claude', 'model', 'checklist'],
  projectTaskSuggestions: ['claude', 'model', 'checklist', 'fill', 'generate', 'description'],
  backfillSuggestions: [
    'claude', 'model', 'fill in', 'category', 'categorize', 'time estimate',
    'effort', 'how long', 'bulk', 'apply all',
  ],
  groceryAisles: ['claude', 'model', 'shopping'],
  recipeExtraction: ['claude', 'model', 'ingredients', 'paste', 'photo', 'link'],
  mealIdeas: ['claude', 'model', 'dinner', 'suggest', 'meal plan'],
  substitutes: ['claude', 'model', 'instead of', 'swap', 'replace', 'allergy', 'out of'],
  receiptImport: ['claude', 'model', 'photo', 'till', 'shopping trip', 'prices'],
  calendarImport: ['claude', 'model', 'paste', 'appointment', 'itinerary', 'add to calendar'],
  taskImport: ['claude', 'model', 'screenshot', 'picture', 'to-do list', 'message', 'email', 'note', 'share sheet'],
  cookHelp: ['claude', 'model', 'cooking', 'step', 'question', 'ask', 'method', 'instead of'],
  nutritionEstimate: [
    'claude', 'model', 'food log', 'calories', 'nutrition', 'restaurant', 'takeout',
    'eating out', 'ate out', 'guess', 'photo of my meal', 'picture of food', 'camera',
  ],
  nutritionLabelPhoto: [
    'claude', 'model', 'nutrition panel', 'nutrition facts', 'calories', 'barcode',
    'product', 'curved', 'glare', 'blurry',
  ],
  recipeNutritionEstimate: [
    'claude', 'model', 'calories', 'ingredients', 'guess',
  ],
  workoutDraft: [
    'claude', 'model', 'routine', 'exercise', 'gym', 'sets', 'reps', 'lifting', 'type', 'prose',
  ],
  scanItemType: ['claude', 'model', 'barcode', 'flavor', 'kind of item', 'product', 'ice cream'],
};

/** One entry per row `PrivacyAiSettings` actually renders, in the same order. */
const AI_FEATURE_ENTRIES: SettingsEntry[] = AI_FEATURES.map(feature => ({
  id: `ai:${feature.id}`,
  groupId: 'privacyAi' as const,
  label: feature.label,
  section: 'AI features',
  keywords: AI_FEATURE_KEYWORDS[feature.id],
  // Carried across rather than restated: the row itself disappears with the
  // area (`aiFeaturesFor`), so an entry that outlived it would be a result
  // pointing at nothing. Same for the two that go with simplified mode.
  ...(feature.kitchen ? { kitchen: true } : {}),
  ...(feature.simple ? { simple: true } : {}),
  // The Workouts switch is a row of its own, so the entry waits on it like the Health write rows do.
  ...(feature.workouts ? { requiresAll: ['workoutsEnabled'] } : {}),
}));

/**
 * The words that should find a generator's row but don't appear in its label.
 *
 * The `AI_FEATURE_KEYWORDS` treatment, applied to the other list Settings
 * renders by mapping over a registry. Keyed by `GeneratedKind` so a new
 * generator is a type error here until it has been given some.
 *
 * `mealCook` is retired and renders no row (see `GENERATED_KINDS`), but the
 * record is exhaustive over the union, so it keeps a key. Nothing reads it.
 */
const GENERATED_KEYWORDS: Record<GeneratedKind, string[]> = {
  mealSlot: ['meal plan', 'recipe', 'cook', 'cook task', 'breakfast', 'lunch', 'dinner', 'eat',
    'what to eat', 'auto', 'generated', 'automatic'],
  mealCook: ['meal plan', 'recipe', 'cook', 'generated', 'automatic'],
  // Renders no row of its own either: it rides the birthday row's switch.
  personDate: ['anniversary', 'people', 'person', 'date', 'generated', 'automatic'],
  groceryUseUp: ['expiry', 'expires', 'expiration', 'use by', 'best before', 'perishable', 'spoil',
    'waste', 'fridge', 'grocery', 'food', 'leftovers', 'generated', 'automatic'],
  pantryCheck: ['cupboard', 'stock', 'still have', 'run out', 'out of', 'grocery', 'kitchen',
    'restock', 'generated', 'automatic'],
  leftoverUseUp: ['fridge', 'expiry', 'expires', 'use by', 'spoil', 'waste', 'food', 'generated',
    'automatic'],
  mealPlanNudge: ['meal plan', 'weekly', 'nudge', 'remind', 'planning', 'generated', 'automatic'],
  mealShortfall: ['ingredients', 'missing', 'meal plan', 'grocery', 'buy', 'short', 'generated',
    'automatic'],
  mealThaw: ['frozen', 'thaw', 'defrost', 'fridge', 'meal plan', 'ingredients', 'generated',
    'automatic'],
  mealLogNudge: ['food log', 'nutrition', 'ate', 'eaten', 'meal plan', 'nudge', 'generated',
    'automatic'],
  projectReview: ['stalled', 'stale', 'nudge', 'pull', 'idle', 'abandoned', 'generated', 'automatic'],
  supplyReorder: ['supply', 'stock', 'restock', 'order more', 'refill', 'running low', 'run out',
    'consumable', 'filter', 'cartridge', 'generated', 'automatic'],
  calendarReview: ['events', 'agenda', 'schedule', 'generated', 'automatic'],
  onCallSwap: ['on call', 'oncall', 'trade', 'shift', 'cover', 'calendar', 'conflict', 'generated', 'automatic'],
  eventDetails: ['calendar', 'people', 'person', 'location', 'place', 'with', 'where', 'generated', 'automatic'],
  birthday: ['people', 'person', 'friend', 'family', 'age', 'gift', 'present', 'card', 'generated',
    'automatic'],
  birthdayGift: ['people', 'person', 'friend', 'family', 'present', 'shopping', 'buy', 'generated',
    'automatic'],
  reachOut: ['people', 'person', 'friend', 'family', 'catch up', 'cadence', 'nudge', 'reach out',
    'contact', 'generated', 'automatic'],
  waitingFollowUp: ['blocked', 'follow up', 'people', 'person', 'nudge', 'stuck', 'generated',
    'automatic'],
  // `swipe` and `deck` earn their place: they are what a person remembers about
  // this one, and the label can't carry either without describing a gesture
  // instead of what the setting does.
  pantryReview: ['cupboard', 'stock', 'take stock', 'swipe', 'deck', 'still have', 'grocery',
    'kitchen', 'generated', 'automatic'],
  backfill: ['backfill', 'queue', 'backlog', 'incomplete', 'generated', 'automatic'],
  screenTime: ['phone', 'usage', 'distraction', 'social media', 'doomscroll', 'limit', 'apps'],
  blockOffer: ['blocking', 'rewards', 'screen time', 'apps', 'focus', 'phone', 'detox', 'earn'],
  health: ['apple health', 'steps', 'sleep', 'walk', 'fitness', 'activity', 'rest'],
  moodLog: ['symptom', 'symptoms', 'feeling', 'feelings', 'wellbeing', 'well-being',
    'health', 'track', 'log', 'generated', 'automatic'],
  moodNudge: ['mood', 'down', 'wellbeing', 'well-being', 'health', 'fun', 'enjoy', 'cheer',
    'generated', 'automatic'],
  // No 'weekend' or 'empty': both are already in this generator's label, which
  // the index searches on its own.
  weekendNudge: ['saturday', 'sunday', 'friday', 'bare', 'free', 'plans',
    'planning', 'project', 'generated', 'automatic'],
  weather: ['sunny', 'rainy', 'snowy', 'cold', 'hot', 'sunscreen', 'umbrella', 'coat', 'forecast',
    'location', 'temperature', 'generated', 'automatic'],
  eventTask: ['meeting', 'appointment', 'flight', 'travel', 'title', 'rule', 'rules', 'match',
    'prep', 'prepare', 'lead time', 'days before', 'generated', 'automatic'],
  // No 'leave': already in this generator's own label. The rest are the trip
  // and the train, which is what somebody looking for it would type.
  travel: ['travel', 'commute', 'subway', 'train', 'mta', 'transit', 'delay', 'delays',
    'location', 'address', 'late', 'on time', 'generated', 'automatic'],
  // No bare 'wake' or 'alarm': both are already in this generator's own label.
  wakeUp: ['wake up', 'get up', 'morning', 'early', 'early start', 'alarm clock', 'event',
    'calendar', 'sleep in', 'generated', 'automatic'],
  // No bare 'weigh': already a substring of this generator's own label
  // ("Ask for a weigh-in"). 'scale' and 'weight' are the words somebody
  // actually types, and neither is in the label.
  weighIn: ['scale', 'scales', 'weight', 'body', 'mass', 'kg', 'lb', 'pounds',
    'health', 'track', 'log', 'generated', 'automatic'],
  // No 'blood pressure': already in this generator's own label.
  bloodPressureLog: ['bp', 'systolic', 'diastolic', 'mmhg', 'cuff', 'pulse',
    'heart', 'health', 'track', 'log', 'generated', 'automatic'],
  waterShortfall: ['hydration', 'drink', 'target', 'exercise', 'health', 'food log',
    'generated', 'automatic'],
  snackNudge: ['eat', 'calories', 'kcal', 'hungry', 'afternoon', 'target', 'food log',
    'generated', 'automatic'],
  produceFloor: ['produce', 'pantry', 'freezer', 'frozen', 'shopping', 'groceries', 'generated', 'automatic'],
  produceNudge: ['produce', 'servings', 'five a day', 'evening', 'food log',
    'recipe', 'generated', 'automatic'],
  limitWarning: ["don't do", 'avoid', 'slip', 'streak', 'saturated fat', 'sugar', 'cholesterol',
    'sodium', 'food log', 'generated', 'automatic'],
  goalTarget: ['target', 'protein', 'fiber', 'calories', 'reach', 'food log', 'nutrition',
    'generated', 'automatic'],
  bookEvent: ['appointment', 'checkup', 'doctor', 'dentist', 'optometrist', 'remind', 'yearly',
    'generated', 'automatic'],
  journalLog: ['diary', 'write', 'writing', 'reflect', 'entry', 'track', 'generated', 'automatic'],
  dreamLog: ['dream journal', 'dreams', 'nightmare', 'sleep', 'woke', 'write', 'generated', 'automatic'],
  symptomWatch: ['doctor', 'appointment', 'pain', 'check-in', 'follow up', 'health', 'generated',
    'automatic'],
  wanikani: ['japanese', 'kanji', 'srs', 'lessons', 'flashcards', 'study', 'language', 'generated',
    'automatic'],
  franki: ['anki deck', 'srs', 'reviews', 'cards due', 'study', 'language', 'vocabulary',
    'read and listen', 'reading', 'generated', 'automatic'],
  recordmendations: ['album', 'music', 'listen', 'recommendation', 'daily album', 'generated',
    'automatic'],
};

/**
 * One entry per row `GeneratedTasksSection` actually renders, in the same order.
 *
 * Derived rather than written out, for the reason the AI features are: this is
 * the other block of Settings whose rows come from a registry, so a generator
 * added to `GENERATED_KIND_LIST` grew a row on its own and only the index had to
 * be remembered separately. It wasn't — the three "File … under" entries below
 * named labels (`File meal tasks under`, `File use-up tasks under`) that the row
 * stopped rendering when the generators were gathered into one section, and
 * every one of the nine says plain "File them under" now.
 *
 * **`kitchen` comes from the registry too**, which is the half that matters:
 * whether a generator survives the area being switched off is one fact, and it
 * was previously written down twice — once here and once as a gate (or a missing
 * gate) in the pass itself. `GeneratedKindSpec.kitchen` is the single answer,
 * and `settingsIndex.test.ts` holds the two lists against each other.
 *
 * **`section` is the generator's own name, not the section header.** Nine rows
 * read "File them under" and four read "Show the task", so the group title is
 * what a result needs least and the generator is what it needs most: "File them
 * under" over "Birthday reminders" is answerable, nine identical rows are not. The
 * toggle rows take the heading of their card instead (`groupAutomations`), since their
 * label already carries the generator's name.
 */
const GENERATED_ENTRIES: SettingsEntry[] = groupAutomations(GENERATED_KIND_LIST).flatMap(({ group, specs }) => specs.flatMap(spec => {
  const shared = {
    groupId: 'generated' as const,
    // Carried across rather than restated — an entry that outlived its row
    // would be a result pointing at nothing, and an entry that left while its
    // row stayed would be a task nobody can find the switch for.
    ...(spec.kitchen ? { kitchen: true } : {}),
  };
  return [
    {
      ...shared,
      id: `gen:${spec.kind}`,
      label: spec.label,
      section: group.title,
      keywords: GENERATED_KEYWORDS[spec.kind],
    },
    // Its category and defaults live in the Task settings sheet.
    ...(hasTaskSettingsSheet(spec.kind) ? [{
      ...shared,
      id: `gen:${spec.kind}:taskSettings`,
      label: 'Category and defaults',
      section: spec.label,
      keywords: ['task settings', 'priority', 'difficulty', 'estimate', 'file them under', 'tags', 'time of day', 'ask on completion', 'backfill'],
      requires: `gen:${spec.kind}`,
    }] : []),
  ];
}));

export const SETTINGS_ENTRIES: SettingsEntry[] = [
  // Appearance
  { id: 'theme', groupId: 'appearance', label: 'Theme', section: 'Theme',
    keywords: ['dark', 'light', 'black', 'night', 'oled', 'purple', 'system', 'colour', 'color'] },
  { id: 'fabHand', groupId: 'appearance', label: 'Add button', section: 'Theme',
    keywords: ['corner', 'left', 'right', 'handed', 'plus', 'fab'] },
  { id: 'textSize', groupId: 'appearance', label: 'Text size', section: 'Text size',
    keywords: ['font', 'bigger', 'larger', 'zoom', 'accessibility', 'dynamic type', 'mac', 'ipad', 'command', 'shortcut'] },
  { id: 'typeface', groupId: 'appearance', label: 'Typeface', section: 'Typeface',
    keywords: ['font', 'bricolage', 'space grotesk', 'nunito', 'outfit', 'serif', 'mono'] },
  { id: 'appFontRandomize', groupId: 'appearance', label: 'Randomize', section: 'Typeface',
    keywords: ['font', 'shuffle', 'mix', 'rotate', 'cold start', 'launch'] },
  { id: 'haptics', groupId: 'appearance', label: 'Haptic feedback', section: 'Feedback',
    keywords: ['vibrate', 'vibration', 'taptic', 'buzz'] },
  { id: 'confirmBeforeDeleting', groupId: 'appearance', label: 'Confirm before deleting', section: 'Feedback',
    keywords: ['delete', 'alert', 'confirmation', 'undo', 'forget', 'clear'] },
  { id: 'hideHelpText', groupId: 'appearance', label: 'Hide help text', section: 'Feedback',
    keywords: ['hint', 'description', 'explanation', 'subtitle', 'terse', 'declutter'] },
  { id: 'beatSound', groupId: 'appearance', label: 'Sound when Today is clear', section: 'Feedback',
    keywords: ['audio', 'chime', 'notes', 'all clear', 'finished', 'done', 'celebrate'] },
  { id: 'pushupSound', groupId: 'appearance', label: 'Sound for each pushup', section: 'Feedback',
    keywords: ['audio', 'chime', 'notes', 'mission', 'alarm', 'count', 'rep'] },
  { id: 'restChime', groupId: 'appearance', label: 'Sound when a rest ends', section: 'Feedback',
    keywords: ['audio', 'chime', 'workout', 'timer', 'headphones', 'airpods', 'silent', 'sets'] },
  { id: 'shakeToUndo', groupId: 'appearance', label: 'Shake to undo', section: 'Feedback',
    keywords: ['gesture', 'revert', 'mistake', 'accident', 'restore', 'take back'] },
  { id: 'glanceOnCall', groupId: 'appearance', label: 'On call', section: 'Top of Today',
    keywords: ['chip', 'strip', 'glance', 'shift', 'hide', 'collapse', 'card', 'banner'] },
  { id: 'glanceBiostats', groupId: 'appearance', label: 'Biostats', section: 'Top of Today',
    keywords: ['chip', 'strip', 'glance', 'steps', 'health', 'nutrition', 'hide', 'collapse', 'card'] },
  { id: 'glanceMeals', groupId: 'appearance', label: 'Meals', section: 'Top of Today',
    keywords: ['chip', 'strip', 'glance', 'breakfast', 'lunch', 'dinner', 'hide', 'collapse', 'card'] },
  { id: 'glanceDay', groupId: 'appearance', label: 'Planned hours', section: 'Top of Today',
    keywords: ['chip', 'strip', 'glance', 'workload', 'events left', 'hide', 'collapse'] },
  { id: 'todayWideLayout', groupId: 'appearance', label: 'Today on a wide window', section: 'Wide windows', wideWindowOnly: true,
    keywords: ['ipad', 'mac', 'board', 'columns', 'list', 'compact', 'dense', 'layout', 'split', 'pane', 'desktop'] },
  { id: 'sidebarCollapsed', groupId: 'appearance', label: 'Icons only in the sidebar', section: 'Wide windows', wideWindowOnly: true,
    keywords: ['ipad', 'mac', 'rail', 'collapse', 'narrow', 'menu', 'hide labels', 'resize', 'width', 'wider', 'drag', 'pane'] },
  { id: 'mirroringMode', groupId: 'appearance', label: 'iPhone Mirroring', section: 'Feedback',
    keywords: ['mac', 'laptop', 'computer', 'desktop', 'mouse', 'pointer', 'trackpad', 'click', 'continuity', 'keyboard', 'shortcuts', 'hotkeys'] },
  { id: 'tipsEnabled', groupId: 'appearance', label: 'Tips', section: 'Feedback',
    keywords: ['tutorial', 'onboarding', 'learn', 'discover', 'banner', 'suggestion', 'help'] },

  // Day & time
  { id: 'dayReset', groupId: 'dayTime', label: 'Day starts', section: 'When the day turns over',
    keywords: ['morning', 'day reset', 'rollover', 'today', 'streaks', 'midnight'] },
  { id: 'afternoon', groupId: 'dayTime', label: 'Afternoon starts', section: 'When the day turns over' },
  { id: 'evening', groupId: 'dayTime', label: 'Evening starts', section: 'When the day turns over' },
  { id: 'night', groupId: 'dayTime', label: 'Night starts', section: 'When the day turns over' },
  { id: 'activeStart', groupId: 'dayTime', label: 'Awake from', section: 'Awake hours',
    keywords: ['daily target', 'pace', 'active hours'] },
  { id: 'activeEnd', groupId: 'dayTime', label: 'Awake until', section: 'Awake hours',
    keywords: ['active hours'] },
  { id: 'sunLocation', groupId: 'dayTime', label: 'Location for sun times', section: 'Sunrise and sunset',
    keywords: ['sunrise', 'sunset', 'dark', 'daylight', 'dusk', 'dawn', 'time window', 'coordinates', 'where'] },
  { id: 'holidaySet', groupId: 'dayTime', label: 'Public holidays', section: 'Holidays',
    keywords: ['federal', 'thanksgiving', 'christmas', 'skip', 'repeat', 'day off'] },
  { id: 'customHolidays', groupId: 'dayTime', label: 'Your own days off', section: 'Holidays',
    keywords: ['company', 'vacation day', 'pto', 'skip', 'repeat'] },
  { id: 'use24HourTime', groupId: 'dayTime', label: '24-hour time', section: 'How times read',
    keywords: ['clock', 'am', 'pm', 'format'] },
  { id: 'weekStartsOn', groupId: 'dayTime', label: 'Week starts on', section: 'How times read',
    keywords: ['sunday', 'monday', 'calendar', 'stats'] },

  // Notifications
  { id: 'notifPermission', groupId: 'notifications', label: 'Reminders', section: 'Notifications',
    keywords: ['permission', 'allow', 'notification', 'alerts'] },
  { id: 'dailyAgenda', groupId: 'notifications', label: 'Daily agenda', section: 'Notifications',
    keywords: ['morning summary', 'digest', 'notification', 'dinner', 'birthday'] },
  { id: 'dailyAgendaTime', requires: 'dailyAgenda', groupId: 'notifications', label: 'Time', section: 'Notifications',
    keywords: ['agenda time', 'daily agenda', 'send'] },
  { id: 'dailyAgendaSpoken', requires: 'dailyAgenda', groupId: 'notifications', label: 'Read aloud', section: 'Notifications',
    keywords: ['daily agenda', 'speak', 'spoken', 'voice', 'out loud', 'text to speech', 'audio', 'hear'] },
  // The five rows below had no entry at all, which made the group's own subject
  // unsearchable: "quiet hours" and "do not disturb" are among the most likely
  // things anybody types into this field, and neither found anything.
  { id: 'tripReminder', groupId: 'notifications', label: 'Trip reminder', section: 'Notifications',
    keywords: ['shopping', 'store', 'still at', 'left', 'forgot', 'grocery'], kitchen: true },
  { id: 'quietHours', groupId: 'notifications', label: 'Quiet hours', section: 'Notifications',
    keywords: ['do not disturb', 'dnd', 'night', 'silence', 'mute', 'sleep', 'overnight',
      'no notifications'] },
  { id: 'quietHoursStart', requires: 'quietHours', groupId: 'notifications', label: 'From', section: 'Notifications',
    keywords: ['quiet hours', 'start', 'silence', 'night'] },
  { id: 'quietHoursEnd', requires: 'quietHours', groupId: 'notifications', label: 'Until', section: 'Notifications',
    keywords: ['quiet hours', 'end', 'silence', 'morning'] },
  { id: 'quietHoursFromAwake', requires: 'quietHours', groupId: 'notifications', label: 'Set from awake hours', section: 'Notifications',
    keywords: ['quiet hours', 'match', 'copy', 'day & time'] },
  { id: 'alarmLiveActivity', iosOnly: true, groupId: 'notifications', label: 'Live Activity before an alarm', section: 'Alarms',
    keywords: ['lock screen', 'dynamic island', 'countdown', 'skip', 'skip today', 'wake up', 'morning', 'ring'] },
  { id: 'defaultReminderLead', groupId: 'notifications', label: 'Remind me before', section: 'Default reminder',
    keywords: ['lead', 'early', 'ahead', 'start time', 'automatic', 'notification', 'alert'] },
  // The meal-plan nudge used to sit here, on the grounds that it fires on a
  // schedule. It writes a *task*, though, not a notification, which is the
  // thing it has in common with the other three generators — so it moved to
  // "Automatic tasks" in Tasks & projects (#1524).

  // Capture from Reminders (iOS)
  { id: 'remindersImport', groupId: 'capture', label: 'Import from Reminders', section: 'Apple Reminders',
    keywords: ['siri', 'voice', 'apple', 'capture', 'inbox', 'dictate', 'hey siri'] },
  { id: 'remindersPermission', groupId: 'capture', label: 'Reminders access', section: 'Apple Reminders',
    keywords: ['permission', 'allow'] },
  { id: 'remindersList', groupId: 'capture', label: 'List', section: 'Apple Reminders',
    keywords: ['which list', 'default list'] },
  { id: 'remindersImportReview', requires: 'remindersImport', groupId: 'capture', label: 'Review before applying', section: 'Apple Reminders',
    keywords: ['approve', 'confirm', 'schedule', 'date', 'repeat', 'alarm', 'inbox'] },
  { id: 'remindersImportDelete', requires: 'remindersImport', groupId: 'capture', label: 'Delete after importing', section: 'Apple Reminders',
    keywords: ['remove', 'keep', 'leave', 'duplicate', 'copy', 'one-way', 'mirror'] },
  { id: 'groceryImport', groupId: 'capture', label: 'Send a list to Groceries', section: 'Apple Reminders',
    keywords: ['siri', 'shopping', 'voice', 'apple', 'milk', 'hey siri'], kitchen: true },
  { id: 'groceryImportList', groupId: 'capture', label: 'Grocery list', section: 'Apple Reminders',
    keywords: ['which list', 'shopping'], kitchen: true },
  { id: 'groceryImportTwoWay', groupId: 'capture', label: 'Two-way sync', section: 'Apple Reminders',
    keywords: ['both ways', 'mirror', 'shopping', 'shared list', 'write back', 'duplicate'],
    kitchen: true },
  { id: 'groceryImportAutoBought', groupId: 'capture', label: 'Count cleared items as bought', section: 'Apple Reminders',
    keywords: ['trip', 'shopping', 'pantry', 'checked', 'purchase', 'finish trip'], kitchen: true },
  { id: 'groceryImportDelete', groupId: 'capture', label: 'Delete after adding to Groceries', section: 'Apple Reminders',
    keywords: ['remove', 'keep', 'leave', 'duplicate', 'shopping', 'mirror'], kitchen: true },
  { id: 'reminderCaptures', groupId: 'capture', label: 'Capture lists', section: 'Apple Reminders',
    keywords: ['food', 'food log', 'meal', 'ate', 'siri', 'dictate', 'voice', 'project', 'wish list',
      'category', 'tag', 'another list', 'extra list', 'event', 'calendar', 'appointment', 'medication', 'dose', 'check off', 'done', 'mood', 'symptom'] },
  { id: 'importNow', groupId: 'capture', label: 'Import now', section: 'Apple Reminders',
    keywords: ['sync', 'refresh'] },

  // The app's own App Intents, which need no Reminders list and no setup —
  // a separate section from everything above for that reason.
  { id: 'siriAddTask', groupId: 'capture', label: 'Add a task', section: 'Siri shortcuts',
    keywords: ['siri', 'voice', 'hey siri', 'shortcut', 'shortcuts', 'action button', 'dictate',
      'speak', 'say'] },
  { id: 'siriMarkUsedUp', groupId: 'capture', label: 'Mark something used up', section: 'Siri shortcuts',
    keywords: ['siri', 'voice', 'hey siri', 'shortcut', 'shortcuts', 'action button', 'say',
      'gone bad', 'finished', 'spoiled', 'pantry', 'groceries'], kitchen: true },
  { id: 'siriPhrases', groupId: 'capture', label: 'Everything you can say', section: 'Siri shortcuts',
    keywords: ['siri', 'voice', 'hey siri', 'phrases', 'commands', 'ask', 'check off', 'speak', 'apple intelligence',
      'hands free', 'help'] },

  // Calendar (iOS). "Google" earns a keyword on every row: it's what people
  // will search for, and it appears in none of the labels — the app reads
  // EventKit calendars and never asks which service is behind one.
  { id: 'calendarRead', groupId: 'calendar', label: 'Read my calendar', section: 'Calendar',
    keywords: ['google', 'gcal', 'ical', 'icloud', 'outlook', 'events', 'meetings', 'busy', 'schedule'] },
  { id: 'calendarPermission', groupId: 'calendar', label: 'Calendar access', section: 'Calendar',
    keywords: ['permission', 'allow', 'google'] },
  { id: 'calendarList', groupId: 'calendar', label: 'Calendars', section: 'Calendar',
    keywords: ['which calendar', 'google', 'work', 'shared', 'subscribed'] },
  { id: 'calendarColors', requires: 'calendarRead', groupId: 'calendar', label: 'Calendar colors', section: 'Calendar',
    keywords: ['colour', 'palette', 'paint', 'week view', 'month', 'dots', 'theme'] },
  { id: 'calendarToday', requires: 'calendarRead', groupId: 'calendar', label: 'Today', section: 'Calendar',
    keywords: ['events', 'booked', 'busy', 'free', 'google'] },
  { id: 'calendarSyncNow', requires: 'calendarRead', groupId: 'calendar', label: 'Sync now', section: 'Calendar',
    keywords: ['refresh', 'force', 'manual', 'reload', 'events', 'stale'] },
  { id: 'calendarVacationHidden', groupId: 'calendar', label: 'Hide during vacation', section: 'Calendar',
    keywords: ['away', 'exclude', 'work calendar', 'trip'] },
  { id: 'onCallCalendars', requires: 'calendarRead', groupId: 'calendar', label: 'On-call calendars', section: 'Calendar',
    keywords: ['on call', 'oncall', 'pager', 'shift', 'work', 'duty', 'available', 'reachable', 'warning', 'today'] },
  { id: 'onCallSwapIgnored', requires: 'calendarRead', groupId: 'calendar', label: 'Skip for swap tasks', section: 'Calendar',
    keywords: ['on call', 'oncall', 'ignore', 'exclude', 'work calendar', 'meetings', 'trade', 'cover', 'conflict'] },
  { id: 'onCallSwapHome', requires: 'calendarRead', groupId: 'calendar', label: 'Home', section: 'Calendar',
    keywords: ['on call', 'oncall', 'swap', 'trade', 'cover', 'at home', 'address', 'saved place', 'video call', 'remote'] },
  { id: 'onCallWords', requires: 'calendarRead', groupId: 'calendar', label: 'On-call words', section: 'Calendar',
    keywords: ['on call', 'oncall', 'pager', 'shift', 'title', 'keyword', 'duty', 'warning', 'today'] },
  { id: 'calendarEventsOnToday', requires: 'calendarRead', groupId: 'calendar', label: 'Show events on Today', section: 'Calendar',
    keywords: ['hide events', 'rows', 'list', 'feed', 'off', 'agenda'] },
  { id: 'calendarEventCategory', requires: 'calendarRead', groupId: 'calendar', label: 'Show events under', section: 'Calendar',
    keywords: ['category', 'section', 'file', 'where'] },
  { id: 'reminderMeetingNudge', requires: 'calendarRead', groupId: 'calendar', label: 'Move reminders out of meetings', section: 'Calendar',
    keywords: ['notification', 'event', 'busy', 'nudge', 'delay', 'push back'] },
  { id: 'mapsApp', groupId: 'calendar', label: 'Directions', section: 'Adding events and directions',
    keywords: ['maps', 'apple maps', 'google maps', 'waze', 'navigation', 'navigate', 'location', 'address', 'route'] },
  { id: 'placeSuggestions', groupId: 'calendar', label: 'Suggest places', section: 'Adding events and directions',
    keywords: ['location', 'address', 'apple maps', 'autocomplete', 'search', 'venue', 'restaurant'] },
  { id: 'savedPlaces', groupId: 'calendar', label: 'Saved places', section: 'Adding events and directions',
    keywords: ['home', 'work', 'office', 'location', 'address', 'event', 'name', 'bookmark', 'favorite', 'mood', 'context', 'at home'] },
  { id: 'savedEvents', groupId: 'calendar', label: 'Favorite events', section: 'Adding events and directions',
    keywords: ['appointment', 'regular', 'repeat', 'saved', 'bookmark', 'book', 'checkup', 'reminder'] },
  { id: 'calendarPeopleHistory', requires: 'calendarRead', groupId: 'calendar', label: 'Match events to people', section: 'Calendar',
    keywords: ['friends', 'family', 'history', 'together', 'name', 'title', 'suggest', 'past'] },
  { id: 'mergeDuplicateEvents', requires: 'calendarRead', groupId: 'calendar', label: 'Merge duplicate events', section: 'Calendar',
    keywords: ['same', 'combine', 'double', 'copies', 'overlap', 'calendars', 'timeline', '3 day', 'day view'] },
  { id: 'deadlineCalendar', groupId: 'calendar', label: 'Write deadlines to', section: 'Deadlines on your calendar',
    keywords: ['all-day', 'event', 'export', 'google', 'sync'] },
  { id: 'completionCalendar', groupId: 'calendar', label: 'Write completions to', section: 'Completions on your calendar',
    keywords: ['event', 'export', 'google', 'sync', 'log', 'history', 'record'] },
  { id: 'mealCalendar', groupId: 'calendar', label: 'Write meals to', section: 'Meals on your calendar',
    keywords: ['all-day', 'event', 'export', 'google', 'sync', 'meal plan', 'dinner', 'share', 'household', 'family'],
    kitchen: true },
  { id: 'claudeCalendar', groupId: 'calendar', label: 'Add Claude’s events to', section: 'Claude’s events on your calendar',
    keywords: ['mcp', 'agent', 'ai', 'assistant', 'appointment', 'sync server', 'calendar'] },
  { id: 'claudeCalendarAsksFirst', requires: 'claudeCalendar', groupId: 'calendar', label: 'Ask before adding', section: 'Claude’s events on your calendar',
    keywords: ['mcp', 'agent', 'ai', 'assistant', 'approve', 'confirm', 'suggestion', 'inbox', 'calendar'] },

  { id: 'healthRead', groupId: 'health', label: 'Read Apple Health', section: 'Apple Health',
    keywords: ['steps', 'fitness', 'activity', 'healthkit', 'walking', 'watch'] },
  { id: 'healthAccess', requires: 'healthRead', groupId: 'health', label: 'Health access', section: 'Apple Health',
    keywords: ['permission', 'allow', 'authorize', 'grant'] },
  { id: 'healthToday', requires: 'healthRead', groupId: 'health', label: 'Steps today', section: 'Apple Health',
    keywords: ['count', 'reading', 'walked'] },
  { id: 'stepGoal', requires: 'healthRead', groupId: 'health', label: 'Daily step goal', section: 'Apple Health',
    keywords: ['steps', 'target', 'walking', 'progress', 'bar'] },
  { id: 'healthTodayShown', requires: 'healthRead', groupId: 'health', label: 'Show Health readings on Today', section: 'Apple Health',
    keywords: ['biostats', 'widget', 'card', 'hide', 'steps', 'rings', 'calories', 'activity'] },
  { id: 'healthTodayRows', requires: 'healthRead', groupId: 'health', label: 'Readings shown', section: 'Apple Health',
    keywords: ['hide', 'choose', 'active calories', 'activity'] },
  { id: 'healthWrite', groupId: 'health', label: 'Log to Health', section: 'Log to Health',
    keywords: ['hydration', 'drink', 'water', 'weight', 'blood pressure', 'write', 'healthkit', 'food', 'meal', 'nutrition'] },
  { id: 'healthWriteAccess', requires: 'healthWrite', groupId: 'health', label: 'Water-write access', section: 'Log to Health',
    keywords: ['permission', 'allow', 'authorize', 'grant', 'sharing'] },
  { id: 'healthWeightWriteAccess', requires: 'healthWrite', groupId: 'health', label: 'Weight-write access', section: 'Log to Health',
    keywords: ['permission', 'allow', 'authorize', 'grant', 'sharing', 'body', 'mass'] },
  { id: 'healthBloodPressureWriteAccess', requires: 'healthWrite', groupId: 'health', label: 'Blood pressure-write access', section: 'Log to Health',
    keywords: ['permission', 'allow', 'authorize', 'grant', 'sharing', 'bp', 'systolic', 'diastolic', 'mmhg'] },
  { id: 'healthNutritionWriteAccess', requires: 'healthWrite', groupId: 'health', label: 'Nutrition-write access', section: 'Log to Health',
    keywords: ['permission', 'allow', 'authorize', 'grant', 'sharing', 'food', 'meal', 'calories', 'macros'] },
  { id: 'healthWriteNutrients', requires: 'healthWrite', groupId: 'health', label: 'Nutrients written per meal', section: 'Log to Health',
    keywords: ['optional', 'choose', 'select', 'exclude', 'protein', 'sodium', 'fat', 'fiber', 'sugar', 'calcium', 'iron', 'potassium', 'caffeine', 'water', 'macros'] },
  // Rendered only while Log to Health and the Workouts area are both on.
  { id: 'workoutHealthWrite', requiresAll: ['healthWrite', 'workoutsEnabled'], groupId: 'health', label: 'Workouts', section: 'Log to Health',
    keywords: ['write workouts', 'save workouts', 'strength training', 'gym', 'lifting', 'healthkit', 'exercise', 'activity'] },
  { id: 'healthWorkoutWriteAccess', requiresAll: ['healthWrite', 'workoutsEnabled', 'workoutHealthWrite'], groupId: 'health', label: 'Workout-write access', section: 'Log to Health',
    keywords: ['permission', 'allow', 'authorize', 'grant', 'sharing', 'workouts', 'gym'] },
  { id: 'weightGoal', groupId: 'health', label: 'Weight goal', section: 'Weight', keywords: ['target', 'lose', 'gain', 'maintain', 'calories', 'tdee', 'deficit', 'macros', 'protein', 'bmr', 'rate', 'lb per week'] },
  { id: 'weightUnit', groupId: 'health', label: 'Weight unit', section: 'Weight',
    keywords: ['kg', 'kilograms', 'lb', 'pounds', 'scale', 'body', 'mass', 'metric', 'imperial'] },
  { id: 'birthYear', groupId: 'health', label: 'Year of birth', section: 'About you',
    keywords: ['age', 'birthday', 'born', 'maximum heart rate', 'zones', 'calories', 'bmr'] },
  { id: 'sleepGoal', groupId: 'health', label: 'Sleep goal', section: 'Sleep',
    keywords: ['hours', 'asleep', 'bedtime', 'night', 'rest', 'target'] },
  { id: 'shortNightNote', requires: 'healthRead', groupId: 'health', label: 'Short night note', section: 'Sleep',
    keywords: ['lighten', 'deload', 'tired', 'hours', 'asleep', 'rest'] },
  { id: 'shortNightThreshold', requires: 'healthRead', groupId: 'health', label: 'Short night threshold', section: 'Sleep',
    keywords: ['lighten', 'deload', 'hours', 'asleep', 'less than', 'minimum'] },
  { id: 'journalWordGoal', groupId: 'health', label: 'Word goal', section: 'Journal',
    keywords: ['journal', 'diary', 'writing', 'words', 'word count', 'target', 'daily', 'length'] },
  { id: 'moodSourceDayOff', groupId: 'health', label: 'Holidays and days off', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'public holiday', 'suggest', 'pre-pick'] },
  { id: 'moodSourceSocial', groupId: 'health', label: 'Social events', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'calendar', 'people', 'friends', 'suggest', 'pre-pick'] },
  { id: 'moodSourceExercise', groupId: 'health', label: 'Exercise', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'workout', 'activity', 'health', 'suggest', 'pre-pick'] },
  { id: 'moodSourceWorkout', groupId: 'health', label: 'Workouts', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'worked out', 'training', 'gym', 'suggest', 'pre-pick'] },
  { id: 'moodSourceShortNight', groupId: 'health', label: 'Short night', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'sleep', 'tired', 'poor sleep', 'suggest', 'pre-pick'] },
  { id: 'moodSourceOutside', groupId: 'health', label: 'Time outside', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'daylight', 'sun', 'outdoors', 'went outside', 'watch', 'suggest', 'pre-pick'] },
  { id: 'moodSourceRain', groupId: 'health', label: 'Rain', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'weather', 'rainy', 'wet', 'suggest', 'pre-pick'] },
  { id: 'moodEventTags', groupId: 'health', label: 'Calendar keywords', section: 'Mood log suggestions',
    keywords: ['mood', 'context', 'tag', 'event', 'therapy', 'meeting', 'rule', 'suggest', 'pre-pick'] },
  { id: 'journalPrompts', groupId: 'health', label: 'Your prompts', section: 'Journal',
    keywords: ['journal', 'diary', 'writing', 'question', 'suggest', 'custom', 'idea'] },

  // App permissions — one row per system permission the app ever asks for,
  // read-only status plus a link to fix it. Health, Calendar and Notifications
  // already have their own detailed rows elsewhere (above, and in Reminders &
  // Calendar / Notifications); this group exists so there's one place to see
  // all of them at once, which matters most right after a device-wide privacy
  // reset wipes every grant back to "not asked".
  { id: 'permHealth', groupId: 'permissions', label: 'Apple Health', section: 'App permissions', iosOnly: true,
    keywords: ['permission', 'steps', 'water', 'weight', 'nutrition', 'healthkit', 'reset'] },
  { id: 'permCalendar', groupId: 'permissions', label: 'Calendar', section: 'App permissions', iosOnly: true,
    keywords: ['permission', 'events', 'busy', 'schedule', 'google', 'reset'] },
  { id: 'permReminders', groupId: 'permissions', label: 'Reminders', section: 'App permissions', iosOnly: true,
    keywords: ['permission', 'siri', 'voice', 'import', 'reset'] },
  { id: 'permContacts', groupId: 'permissions', label: 'Contacts', section: 'App permissions', iosOnly: true,
    keywords: ['permission', 'address book', 'people', 'birthday', 'reset'] },
  { id: 'permLocation', groupId: 'permissions', label: 'Location', section: 'App permissions', iosOnly: true,
    keywords: ['permission', 'weather', 'forecast', 'gps', 'reset'] },
  { id: 'permCamera', groupId: 'permissions', label: 'Camera', section: 'App permissions',
    keywords: ['permission', 'barcode', 'scan', 'receipt', 'recipe photo', 'label', 'reset'] },
  { id: 'permPhotos', groupId: 'permissions', label: 'Photos', section: 'App permissions',
    keywords: ['permission', 'library', 'gallery', 'recipe photo', 'reset'] },
  { id: 'permNotifications', groupId: 'permissions', label: 'Notifications', section: 'App permissions',
    keywords: ['permission', 'alerts', 'reminders', 'badges', 'reset'] },

  // ── Tasks & projects ──────────────────────────────────────────────────────
  // In the order the screen renders them, which the registry's own comment
  // promises ("equal-scoring rows come back in the order you'd scroll past
  // them") and had stopped keeping: New tasks and Projects were written here
  // in the middle and rendered at the bottom.
  //
  // The six New tasks rows are indexed. They were left out on the grounds that
  // the section's own footer explains them, which is true for someone already
  // reading the section and no help at all to someone looking for it — "default
  // priority", "quick add" and "where new tasks go" are exactly what a person
  // types, and the group holding them is no longer one scroll away.
  { id: 'newTaskCategory', groupId: 'tasksProjects', label: 'Category', section: 'New tasks',
    keywords: ['default', 'new task', 'quick add', 'file', 'starts with'] },
  { id: 'newTaskPriority', groupId: 'tasksProjects', label: 'Priority', section: 'New tasks',
    keywords: ['default', 'new task', 'flag', 'important', 'urgent'] },
  { id: 'newTaskEffort', groupId: 'tasksProjects', label: 'Effort', section: 'New tasks',
    keywords: ['default', 'new task', 'size', 'estimate', 'small', 'large'] },
  { id: 'newTaskDifficulty', groupId: 'tasksProjects', label: 'Difficulty', section: 'New tasks',
    keywords: ['default', 'new task', 'easy', 'hard', 'coins', 'rewards'] },
  { id: 'newTaskTimeOfDay', groupId: 'tasksProjects', label: 'Time of day', section: 'New tasks',
    keywords: ['default', 'new task', 'morning', 'afternoon', 'evening', 'night', 'segment'] },
  { id: 'newTaskDestination', groupId: 'tasksProjects', label: 'Where quick add lands', section: 'New tasks',
    keywords: ['default', 'new task', 'inbox', 'today', 'unscheduled', 'goes', 'files'] },
  { id: 'openEditorAfterQuickAdd', groupId: 'tasksProjects', label: 'Open editor after quick add', section: 'New tasks',
    keywords: ['new task', 'sheet', 'stay', 'straight to', 'full form'] },
  // Keyworded for what someone types when a task landed somewhere they didn't
  // put it — "why did this go to Work" is a search for the rule, not for the
  // word "rule".
  { id: 'titleRules', groupId: 'tasksProjects', label: 'Title rules', section: 'New tasks',
    keywords: ['keyword', 'expense', 'automatic', 'auto file', 'category', 'project', 'tag',
      'starts with', 'parse', 'shortcut', 'prefix', 'why did this', 'link', 'url', 'app'] },
  // Sits under the generator's own section, beside gen:weather and
  // gen:weather:taskSettings (see GENERATED_ENTRIES) — this is the row that opens
  // the rule editor those two can't.
  { id: 'weatherRules', requires: 'gen:weather', groupId: 'generated', label: 'Rules', section: 'Weather-based tasks',
    keywords: ['sunny', 'rainy', 'snowy', 'cold', 'hot', 'sunscreen', 'umbrella', 'coat',
      'forecast', 'location', 'condition', 'weather rule'] },
  { id: 'eventRules', requires: 'gen:eventTask', groupId: 'generated', label: 'Rules', section: 'Calendar event tasks',
    keywords: ['calendar', 'event', 'meeting', 'appointment', 'flight', 'travel', 'title',
      'word', 'match', 'days before', 'lead time', 'prep', 'pack', 'event rule'] },
  { id: 'travelEstimates', requires: 'gen:travel', groupId: 'generated', label: 'Estimate travel time', section: 'Leave-by reminders',
    keywords: ['apple maps', 'eta', 'commute', 'traffic', 'driving', 'transit', 'walking', 'how long', 'leave'] },
  { id: 'travelCompareModes', requires: 'travelEstimates', groupId: 'generated', label: 'Compare ways to get there', section: 'Leave-by reminders',
    keywords: ['transit', 'walking', 'driving', 'car', 'walk', 'fastest', 'options', 'modes', 'alternatives', 'which way', 'commute'] },
  { id: 'travelWalkUnder', requires: 'travelEstimates', groupId: 'generated', label: 'Walk if close', section: 'Leave-by reminders',
    keywords: ['walking', 'on foot', 'short trip', 'nearby', 'minutes', 'transit', 'driving', 'default mode', 'commute'] },
  { id: 'travelOrigin', requires: 'travelEstimates', groupId: 'generated', label: 'Start from', section: 'Leave-by reminders',
    keywords: ['home', 'work', 'saved place', 'starting point', 'origin', 'where i am', 'location', 'commute', 'leave', 'apple maps'] },
  { id: 'leaveLiveActivity', iosOnly: true, requires: 'gen:travel', groupId: 'generated', label: 'Live Activity before leaving', section: 'Leave-by reminders',
    keywords: ['lock screen', 'dynamic island', 'countdown', 'leave', 'when to leave', 'event', 'commute', 'trip'] },
  { id: 'leaveBanner', requires: 'gen:travel', groupId: 'generated', label: 'Banner before leaving', section: 'Leave-by reminders',
    keywords: ['in app', 'reminder', 'leave', 'when to leave', 'event', 'commute', 'dismiss', 'countdown'] },
  { id: 'leaveWindowMinutes', iosOnly: true, requires: 'gen:travel', groupId: 'generated', label: 'Start window', section: 'Leave-by reminders',
    keywords: ['live activity', 'lock screen', 'dynamic island', 'countdown', 'how early', 'hours before', 'leave', 'when to leave'] },
  { id: 'travelLeadMinutes', requires: 'gen:travel', groupId: 'generated', label: 'Remind me', section: 'Leave-by reminders',
    keywords: ['travel time', 'commute', 'minutes before', 'lead time', 'leave', 'when to leave',
      'reminder', 'notification', 'trip'] },
  { id: 'travelArriveEarlyMinutes', requires: 'gen:travel', groupId: 'generated', label: 'Arrive early', section: 'Leave-by reminders',
    keywords: ['buffer', 'on time', 'late', 'minutes before', 'leave', 'when to leave', 'padding'] },
  { id: 'travelPinBeforeTime', requires: 'gen:travel', groupId: 'generated', label: 'Pin early leave-by tasks', section: 'Leave-by reminders',
    keywords: ['pinned', 'morning', 'before', 'when to leave', 'top of today'] },
  { id: 'travelOffCalendars', requires: 'gen:travel', groupId: 'generated', label: 'Calendars', section: 'Leave-by reminders',
    keywords: ['turn off', 'stop', 'sports', 'games', 'nba', 'knicks', 'too many', 'which calendars', 'skip', 'exclude', 'leave', 'travel'] },
  { id: 'travelLeadByCalendar', requires: 'gen:travel', groupId: 'generated', label: 'Per calendar', section: 'Leave-by reminders',
    keywords: ['work calendar', 'different time', 'travel time', 'commute', 'minutes before', 'leave'] },
  { id: 'transitAlerts', requires: 'gen:travel', groupId: 'generated', label: 'Subway alerts', section: 'Leave-by reminders',
    keywords: ['mta', 'train', 'delay', 'delays', 'planned work', 'service change',
      'transit', 'commute', 'new york', 'nyc'] },
  { id: 'transitLines', requires: 'transitAlerts', groupId: 'generated', label: 'Lines', section: 'Leave-by reminders',
    keywords: ['mta', 'subway', 'train', 'route', 'which train', 'transit'] },
  { id: 'transitHeadsUp', requires: 'transitAlerts', groupId: 'generated', label: 'Evening heads-up', section: 'Leave-by reminders',
    keywords: ['mta', 'subway', 'train', 'night before', 'tomorrow', 'planned work', 'service change', 'notification', 'warn', 'delay'] },
  { id: 'transitHeadsUpTime', requires: 'transitHeadsUp', groupId: 'generated', label: 'Time', section: 'Leave-by reminders',
    keywords: ['heads-up time', 'subway', 'evening', 'night before', 'send'] },
  { id: 'transitHeadsUpMorningOnly', requires: 'transitHeadsUp', groupId: 'generated', label: 'Only morning events', section: 'Leave-by reminders',
    keywords: ['subway', 'before noon', 'am', 'heads-up'] },
  { id: 'wakeUpUsualMinutes', requires: 'gen:wakeUp', groupId: 'generated', label: 'Usual wake-up', section: 'Wake-up alarm',
    keywords: ['get up', 'morning', 'early', 'time', 'when do i wake'] },
  { id: 'wakeUpGetReadyMinutes', requires: 'gen:wakeUp', groupId: 'generated', label: 'Getting ready takes', section: 'Wake-up alarm',
    keywords: ['morning routine', 'minutes', 'shower', 'breakfast', 'prepare'] },
  { id: 'screenTimeRules', requires: 'gen:screenTime', groupId: 'generated', label: 'Rules', section: 'Screen time tasks',
    keywords: ['screen time', 'usage', 'phone', 'apps', 'threshold', 'minutes', 'distraction',
      'social media', 'doomscroll', 'limit', 'screen time rule'] },
  { id: 'blockOfferRules', requires: 'gen:blockOffer', groupId: 'generated', label: 'Rules', section: 'Block for coins',
    keywords: ['block', 'blocking', 'coins', 'rewards', 'earn', 'screen time', 'apps', 'phone', 'minutes',
      'detox', 'block offer'] },
  { id: 'healthRules', requires: 'gen:health', groupId: 'generated', label: 'Rules', section: 'Health tasks',
    keywords: ['apple health', 'steps', 'sleep', 'walk', 'sodium', 'salt', 'protein',
      'saturated fat', 'fiber', 'sugar', 'caffeine', 'water', 'hydration', 'calories',
      'nutrition', 'diet', 'threshold', 'under', 'over', 'ceiling', 'floor'] },
  { id: 'simpleTaskForm', groupId: 'tasksProjects', label: 'Show fewer fields', section: 'Task form',
    keywords: ['simple', 'quick add', 'chips', 'declutter', 'basic', 'minimal'] },
  { id: 'workMode', groupId: 'tasksProjects', label: 'Work mode', section: 'Work mode',
    keywords: ['laptop', 'office', 'job', 'focus', 'hide', 'categories', 'projects', 'this device', 'reminders', 'filter'] },
  { id: 'hideCategories', groupId: 'tasksProjects', label: 'Hide categories', section: 'Today',
    keywords: ['flat', 'one list', 'headers', 'sections', 'group', 'ungrouped', 'today'] },
  { id: 'autoCompleteProjects', groupId: 'tasksProjects', label: 'Auto-complete projects', section: 'Projects',
    // 'archive' and 'auto-archive' stay indexed: this row archived a finished
    // project until it started completing one, and someone who set it up under
    // the old behaviour will search for the old word.
    keywords: ['finished', 'done', 'archive', 'auto-archive', 'wrap up'] },
  // Named for the row as it reads now. It was indexed as "Default nudge
  // cadence" long after the row had been renamed, which is a result naming a
  // label nobody can find on the screen it opens.
  { id: 'defaultProjectNudgeCadence', groupId: 'tasksProjects', label: 'Bring new projects up every', section: 'Projects',
    keywords: ['nudge me', 'nudge', 'stalled', 'quiet', 'chase', 'reminder', 'stall', 'cadence', 'review', 'how often'] },
  { id: 'postponeCheck', groupId: 'tasksProjects', label: 'Suggest an action after repeated reschedules', section: 'Rescheduling',
    keywords: ['postpone', 'procrastinate', 'snooze', 'defer', 'avoid'] },
  { id: 'postponeCheckThreshold', requires: 'postponeCheck', groupId: 'tasksProjects', label: 'Reschedule threshold', section: 'Rescheduling',
    keywords: ['postpone', 'how many'] },
  { id: 'slotInMaxWaitDays', groupId: 'tasksProjects', label: 'Longest wait', section: 'Waiting for a lighter day',
    keywords: ['slot in', 'lighter day', 'day is full', 'busy', 'waiting', 'how long', 'queue', 'held'] },
  // Every focus row carries "pomodoro": it's the name most people have for the
  // thing, and it appears nowhere in the UI copy (which says what each setting
  // does in literal terms instead), so without it the whole section is
  // unfindable by the only word someone is likely to type.
  { id: 'focusWorkCapMinutes', groupId: 'focus', label: 'Work stretch length', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'timer', 'deep work', 'block', 'session', 'cap'] },
  { id: 'focusDefaultWorkMinutes', groupId: 'focus', label: 'Length without an estimate', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'unestimated', 'default', 'fallback'] },
  { id: 'focusBreaksEnabled', groupId: 'focus', label: 'Breaks in focus sessions', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'rest', 'no breaks', 'skip breaks', 'default'] },
  { id: 'focusRestAfterMinutes', groupId: 'focus', label: 'Break after this much work', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'rest', 'interval', 'how often'] },
  { id: 'focusRestAfterTasks', groupId: 'focus', label: 'Break after this many tasks', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'rest', 'how many'] },
  { id: 'focusRestMinutes', groupId: 'focus', label: 'Break length', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'rest', 'short break'] },
  { id: 'focusLongRestEvery', groupId: 'focus', label: 'Long break every', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'rest', 'how often'] },
  { id: 'focusLongRestMinutes', requires: 'focusLongRestEvery', groupId: 'focus', label: 'Long break length', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'focus', 'rest'] },
  { id: 'focusHideTimers', groupId: 'focus', label: 'Hide timers while focusing', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'session', 'countdown', 'clock'] },
  { id: 'focusLiveActivity', iosOnly: true, groupId: 'focus', label: 'Live Activity while focusing', section: 'Focus sessions', simple: true,
    keywords: ['pomodoro', 'session', 'lock screen', 'dynamic island', 'widget'] },
  // "Screen time" is the name most people have for this and appears nowhere in
  // the copy, same argument as "pomodoro" on the rows above. So are "block"
  // and "distraction", which is what somebody is actually looking for.
  { id: 'screenTimeApps', iosOnly: true, groupId: 'screenTime', label: 'Default', section: 'App groups', simple: true,
    keywords: ['screen time', 'apps to block', 'which apps', 'picker', 'choose', 'distraction', 'social media', 'restrict', 'group', 'groups'] },
  { id: 'screenTimeUsage', iosOnly: true, groupId: 'screenTime', label: 'Count screen time', section: 'Screen time for Mood Insights',
    keywords: ['phone use', 'phone usage', 'hours on phone', 'mood', 'insights', 'doomscrolling', 'how long', 'track usage'] },
  { id: 'screenTimeUsageApps', iosOnly: true, groupId: 'screenTime', label: 'What counts', section: 'Screen time for Mood Insights',
    keywords: ['screen time', 'phone use', 'apps counted', 'which apps', 'categories', 'picker', 'mood', 'insights'] },
  { id: 'blockSchedules', iosOnly: true, groupId: 'screenTime', label: 'Add a schedule', section: 'Schedules', simple: true,
    keywords: ['screen time', 'block apps', 'hours', 'times', 'bedtime', 'work hours', 'downtime', 'automatic', 'recurring', 'weekdays', 'distraction', 'restrict'] },
  { id: 'manualBlock', iosOnly: true, groupId: 'screenTime', label: 'Block apps now', section: 'Block now', simple: true,
    keywords: ['screen time', 'block now', 'timer', 'for an hour', 'restrict', 'manual', 'start block', 'quiet time', 'distraction', 'timed'] },
  { id: 'speedBumps', iosOnly: true, groupId: 'screenTime', label: 'Speed bumps', section: 'Speed bumps',
    keywords: ['screen time', 'block apps', 'too long', 'limit', 'usage', 'time limit', 'cool off', 'pause', 'break', 'doomscroll', 'distraction', 'repeat', 'app limit'] },
  { id: 'emergencyRelease', iosOnly: true, groupId: 'screenTime', label: 'End all blocks now', section: 'Emergency', simple: true,
    keywords: ['screen time', 'emergency', 'unblock', 'unlock', 'end block', 'override', 'turn off block', 'lift', 'penalty', 'locked out'] },
  { id: 'focusShield', iosOnly: true, groupId: 'screenTime', label: 'While focusing', section: 'Reasons to block', simple: true,
    keywords: ['screen time', 'block apps', 'pomodoro', 'focus session', 'distraction', 'shield', 'social media', 'restrict'] },
  { id: 'gateShield', iosOnly: true, groupId: 'screenTime', label: 'Until a task is done', section: 'Reasons to block', simple: true,
    keywords: ['screen time', 'block apps', 'gate', 'first', 'before', 'unlock', 'precondition', 'accountability', 'restrict', 'morning'] },
  { id: 'penaltyShield', iosOnly: true, groupId: 'screenTime', label: 'When you fail a task', section: 'Reasons to block', simple: true,
    keywords: ['screen time', 'block apps', 'penalty', 'punish', 'consequence', 'miss', 'missed', 'slip', 'deadline', 'cutoff', 'accountability', 'restrict', 'blocked until', 'end early'] },
  { id: 'blockAppRemoval', iosOnly: true, groupId: 'screenTime', label: 'Prevent deleting any app', section: 'While blocked', simple: true,
    keywords: ['screen time', 'delete', 'uninstall', 'remove apps', 'block', 'loophole', 'offload', 'restrict'] },
  { id: 'nfcKey', iosOnly: true, groupId: 'screenTime', label: 'Add a key tag', section: 'Key tags', simple: true,
    keywords: ['nfc', 'sticker', 'tap', 'physical key', 'screen time', 'lock', 'unlock', 'ritual'] },
  { id: 'nfcKeyLock', iosOnly: true, groupId: 'screenTime', label: 'Lock apps now', section: 'Key tags', simple: true,
    keywords: ['locked', 'nfc', 'tap', 'screen time', 'unlock', 'block', 'physical', 'key tag'] },
  { id: 'timerLiveActivity', iosOnly: true, groupId: 'focus', label: 'Live Activity while timing', section: 'Timers',
    keywords: ['lock screen', 'dynamic island', 'timer', 'stopwatch', 'cooking', 'recipe', 'countdown', 'completion timer', 'reminder', 'play time', 'unlock', 'game'] },
  { id: 'autoRemoveExpired', groupId: 'tasksProjects', label: 'Auto-remove expired tasks', section: 'Time-limited tasks',
    keywords: ['window', 'delete'], simple: true },
  { id: 'wandermentServer', groupId: 'dayTime', label: 'Server', section: 'Wanderment',
    keywords: ['wanderment', 'trip', 'travel', 'address'] },
  { id: 'wandermentConnect', groupId: 'dayTime', label: 'Connect to Wanderment', section: 'Wanderment',
    keywords: ['trip', 'travel', 'plan', 'sync'] },
  { id: 'wandermentDisconnect', groupId: 'dayTime', label: 'Disconnect', section: 'Wanderment',
    keywords: ['wanderment', 'trip', 'travel'] },
  { id: 'vacationMode', groupId: 'dayTime', label: 'Vacation mode', section: 'Vacation',
    keywords: ['holiday', 'pause', 'away', 'streaks'], simple: true },
  { id: 'vacationStart', groupId: 'dayTime', label: 'Start date', section: 'Vacation',
    keywords: ['vacation start', 'schedule', 'scheduled vacation', 'leave', 'trip'], simple: true },
  { id: 'vacationEnd', requires: 'vacationMode', groupId: 'dayTime', label: 'End date', section: 'Vacation',
    keywords: ['vacation end', 'return'], simple: true },
  // Settings that live only on their own screen, found here by search and
  // opened by going to that screen (`SettingsEntry.screen`).
  { id: 'groceryAislesStores', screen: 'Groceries', groupId: 'kitchen', label: 'Aisles, stores and sorting',
    section: 'On the Groceries screen, in the settings button',
    keywords: ['shop', 'supermarket', 'order', 'layout', 'walk', 'grouping'] },
  { id: 'projectCategories', screen: 'Projects', groupId: 'tasksProjects', label: 'Project categories',
    section: 'On the Projects screen, in the … menu',
    keywords: ['rename', 'delete', 'reorder', 'sections', 'groups', 'folders'] },
  { id: 'todayCategoryOrder', screen: 'Today', groupId: 'tasksProjects', label: 'Category order',
    section: 'On the Today screen, in the … menu',
    keywords: ['sections', 'reorder', 'move', 'headers', 'sort', 'arrange'] },
  { id: 'destinationForecastEnabled', groupId: 'dayTime', label: 'Destination forecast',
    section: 'Trips',
    keywords: ['weather', 'trip', 'away', 'packing', 'travel', 'rain'] },
  // The master switch for the groceries/recipes/meal plan area. Unflagged, and
  // has to stay that way — a row that hid itself when switched off would be a
  // setting with no way back, which is now also why it can't live in the
  // Groceries & meals group its rows moved to.
  { id: 'kitchenEnabled', groupId: 'featureAreas', label: 'Groceries & meals', section: 'Feature areas',
    keywords: ['grocery', 'recipes', 'meal plan', 'shopping', 'food', 'cooking',
      'hide', 'remove', 'disable', 'turn off', 'menu', 'drawer', 'tab bar'] },
  // The first-launch questions again. Unflagged like its neighbours: it is the
  // way back to two of the switches around it.
  { id: 'firstRunSetup', groupId: 'featureAreas', label: 'Run setup again', section: 'Feature areas',
    keywords: ['onboarding', 'welcome', 'first run', 'first launch', 'questions', 'wizard', 'start over', 'getting started'] },
  // Coins and rewards. Unflagged for the same reason as the two around it: the
  // switch that brings the feature back can't be hidden by the feature.
  { id: 'rewardsEnabled', groupId: 'featureAreas', label: 'Coins and rewards', section: 'Feature areas',
    keywords: ['bounty', 'bounties', 'points', 'gamify', 'earn', 'spend', 'prize',
      'hide', 'remove', 'disable', 'turn off', 'difficulty'] },
  // Workouts (docs/arch/workouts.md). Unflagged like the switches around it:
  // it is the way back to the area it hides.
  { id: 'workoutsEnabled', groupId: 'featureAreas', label: 'Workouts', section: 'Feature areas',
    keywords: ['gym', 'lifting', 'strength', 'training', 'exercise', 'routine', 'sets', 'reps', 'weights',
      'hide', 'remove', 'disable', 'turn on', 'turn off'] },
  // Writing: Journal, Dreams and Notes. Unflagged like the switches around it.
  { id: 'writingEnabled', groupId: 'featureAreas', label: 'Writing', section: 'Feature areas',
    keywords: ['journal', 'diary', 'dreams', 'notes', 'write', 'hide', 'remove', 'disable', 'turn on', 'turn off'] },
  // The other master switch, and unflagged for the same reason. Keyworded for
  // the features it removes as well as for what it is: someone who wants
  // chains or the focus timer gone will search for those, not for "simplified".
  { id: 'tabRoutes', groupId: 'featureAreas', label: 'Tab bar', section: 'Tab bar',
    keywords: ['tabs', 'bottom bar', 'customize', 'shortcut', 'quick access', 'first tab',
      'second tab', 'third tab', 'fourth tab', 'pin a screen', 'navigation', 'buttons along the bottom'] },
  { id: 'showTabNames', groupId: 'featureAreas', label: 'Show tab names', section: 'Tab bar',
    keywords: ['tab labels', 'icons only', 'footer', 'bottom bar', 'text under icons', 'hide text', 'captions'] },
  { id: 'openAppOn', groupId: 'featureAreas', label: 'Open the app on', section: 'Open the app on',
    keywords: ['launch', 'start', 'startup', 'cold start', 'reopen', 'last screen', 'today', 'home',
      'where the app starts', 'first screen'] },
  { id: 'simpleMode', groupId: 'featureAreas', label: 'Simplified mode', section: 'Feature areas',
    keywords: ['simple', 'simplify', 'basic', 'minimal', 'declutter', 'overwhelming', 'advanced',
      'hide', 'remove', 'disable', 'turn off', 'chains', 'timed', 'daily target', 'quota',
      'focus', 'pomodoro', 'stacks', 'templates', 'stats', 'drift', 'backfill', 'waiting',
      'deadline', 'blocked', 'barcode', 'receipt', 'pantry', 'substitutes', 'cook mode',
      'recipe steps'] },
  // ── Automations ───────────────────────────────────────────────────────────
  // Derived from GENERATED_KIND_LIST — see GENERATED_ENTRIES above for why, and
  // for why these rows' `section` names the generator rather than the header.
  ...GENERATED_ENTRIES,
  // The controls only one generator has, which the registry has no field for
  // and shouldn't grow one (see GeneratedTasksSection's `extrasFor`). Their
  // section is the generator's name for the reason the derived rows' is: four
  // rows read "Show the task", and the group title tells them apart from
  // nothing.
  // Sits above every generator rather than inside one: it decides when the
  // whole list gets a chance to run, not what any of them do.
  { id: 'backgroundRefreshEnabled', groupId: 'generated', label: 'Run while the app is closed',
    section: 'Automations',
    keywords: ['background', 'background refresh', 'overnight', 'away', 'wake',
      'catch up', 'top up', 'widget', 'stale', 'battery'] },
  { id: 'mealSlotsEnabled', requires: 'gen:mealSlot', groupId: 'generated', label: 'Meals you eat', section: 'Meal tasks',
    keywords: ['breakfast', 'lunch', 'dinner', 'snack', 'skip', 'which ones'], kitchen: true },
  { id: 'groceryUseUpLeadDays', requires: 'gen:groceryUseUp', groupId: 'generated', label: 'Show the task', section: 'Use-up tasks for groceries',
    keywords: ['expiry', 'use by', 'days before', 'lead', 'warning', 'grocery'], kitchen: true },
  { id: 'mealShortfallLeadDays', requires: 'gen:mealShortfall', groupId: 'generated', label: 'Show the task', section: 'Shopping tasks for planned meals',
    keywords: ['days before', 'lead', 'ahead', 'warning', 'shop', 'meal'], kitchen: true },
  { id: 'birthdayLeadDays', requires: 'gen:birthday', groupId: 'generated', label: 'Show the task', section: 'Birthday reminders',
    keywords: ['birthday', 'days before', 'lead', 'early', 'notice', 'warning'] },
  { id: 'moodNudgeAfterDays', requires: 'gen:moodNudge', groupId: 'generated', label: 'Low days before the task', section: 'Nudge after low days',
    keywords: ['mood', 'run', 'streak', 'how many days', 'threshold', 'sensitivity', 'fewer', 'less often'] },
  { id: 'backfillThreshold', requires: 'gen:backfill', groupId: 'generated', label: 'Cards before the task', section: 'Fill in missing details',
    keywords: ['backfill', 'threshold', 'how many', 'queue', 'backlog'] },
  { id: 'weekendNudgeLeadDays', requires: 'gen:weekendNudge', groupId: 'generated', label: 'Show the task', section: 'Nudge for an empty weekend',
    keywords: ['weekend', 'thursday', 'friday', 'days before', 'lead', 'early', 'notice', 'warning'] },
  { id: 'weekendNudgePlanThreshold', requires: 'gen:weekendNudge', groupId: 'generated', label: 'How much counts as open', section: 'Nudge for an empty weekend',
    keywords: ['weekend', 'threshold', 'bare', 'already planned', 'movie'] },
  { id: 'weighInEveryDays', requires: 'gen:weighIn', groupId: 'generated', label: 'Ask after', section: 'Ask for a weigh-in',
    keywords: ['weight', 'weigh', 'scale', 'days', 'how often', 'cadence', 'gap', 'interval'] },
  { id: 'bloodPressureEveryDays', requires: 'gen:bloodPressureLog', groupId: 'generated', label: 'Ask after', section: 'Ask for a blood pressure reading',
    keywords: ['blood pressure', 'bp', 'cuff', 'days', 'how often', 'cadence', 'gap', 'interval'] },
  { id: 'snackNudgeFromHour', requires: 'gen:snackNudge', groupId: 'generated', label: 'Start suggesting at', section: 'Suggest a snack',
    keywords: ['hour', 'time', 'afternoon', 'when', 'after lunch'] },
  { id: 'snackNudgeSharePercent', requires: 'gen:snackNudge', groupId: 'generated', label: 'Suggest when below', section: 'Suggest a snack',
    keywords: ['percent', 'calories', 'kcal', 'threshold', 'target', 'share'] },
  { id: 'produceFloorCount', requires: 'gen:produceFloor', groupId: 'generated', label: 'Keep at least', section: 'Restock vegetables and fruit',
    keywords: ['number', 'items', 'minimum', 'stocked', 'on hand', 'produce'] },
  { id: 'produceNudgeFromHour', requires: 'gen:produceNudge', groupId: 'generated', label: 'Start suggesting at', section: 'Suggest vegetables or fruit',
    keywords: ['hour', 'time', 'evening', 'when', 'dinner'] },
  { id: 'produceNudgeGoal', requires: 'gen:produceNudge', groupId: 'generated', label: 'Servings goal', section: 'Suggest vegetables or fruit',
    keywords: ['vegetables', 'fruit', 'produce', 'target', 'five a day'] },
  { id: 'birthdayGiftLeadDays', requires: 'gen:birthdayGift', groupId: 'generated', label: 'Show the task', section: 'Birthday gift reminders',
    keywords: ['birthday', 'gift', 'present', 'days before', 'lead', 'early', 'notice', 'warning'] },
  { id: 'mealPlanNudgeTime', requires: 'gen:mealPlanNudge', groupId: 'generated', label: 'Add the task on', section: 'Plan meals for the week',
    keywords: ['meal plan', 'weekday', 'day', 'time', 'when', 'nudge'], kitchen: true },
  { id: 'mealPlanNudgeIgnoresVacation', requires: 'gen:mealPlanNudge', groupId: 'generated', label: 'Also during vacation', section: 'Plan meals for the week',
    keywords: ['meal plan', 'away', 'trip', 'pause'], kitchen: true },
  { id: 'mealPlanNudgeSlots', requires: 'gen:mealPlanNudge', groupId: 'generated', label: 'Meals to plan for', section: 'Plan meals for the week',
    keywords: ['meal plan', 'breakfast', 'lunch', 'dinner', 'snack', 'which meals', 'only dinner'], kitchen: true },
  { id: 'calendarReviewTimeSegment', requires: 'gen:calendarReview', groupId: 'generated', label: 'Show the task', section: 'Review tomorrow’s calendar',
    keywords: ['morning', 'afternoon', 'evening', 'night', 'time of day', 'hold back', 'when'] },
  { id: 'moodLogTimeSegments', requires: 'gen:moodLog', groupId: 'generated', label: 'Show the task', section: 'Daily mood check-in',
    keywords: ['morning', 'afternoon', 'evening', 'night', 'time of day', 'hold back', 'when',
      'mood', 'feeling', 'multiple', 'several', 'twice'] },
  { id: 'journalLogTimeSegments', requires: 'gen:journalLog', groupId: 'generated', label: 'Show the task', section: 'Journal reminder',
    keywords: ['morning', 'afternoon', 'evening', 'night', 'time of day', 'hold back', 'when',
      'diary', 'write', 'multiple', 'several', 'twice', 'once a day'] },
  { id: 'wanikaniReviewThreshold', requires: 'gen:wanikani', groupId: 'generated', label: 'Add the task at', section: 'WaniKani reviews',
    keywords: ['reviews waiting', 'queue', 'how many', 'number', 'forecast', 'japanese'] },
  { id: 'wanikaniLessonsPerDay', requires: 'gen:wanikani', groupId: 'generated', label: 'Lessons', section: 'WaniKani reviews',
    keywords: ['new items', 'daily', 'per day', 'how many', 'all lessons', 'every', 'japanese', 'kanji'] },
  { id: 'wanikaniApprenticeCap', requires: 'gen:wanikani', groupId: 'generated', label: 'Skip lessons at', section: 'WaniKani reviews',
    keywords: ['apprentice', 'limit', 'cap', 'workload', 'too many', 'japanese'] },
  { id: 'wanikaniClientLink', requires: 'gen:wanikani', groupId: 'generated', label: 'Open in', section: 'WaniKani reviews',
    keywords: ['link', 'url', 'third party', 'client', 'app', 'tsurukame', 'flaming durtles', 'japanese'] },
  { id: 'wanikaniNotify', requires: 'gen:wanikani', groupId: 'generated', label: 'Notify when reviews arrive', section: 'WaniKani reviews',
    keywords: ['notification', 'alert', 'remind', 'ping', 'japanese'] },
  { id: 'frankiServer', requires: 'gen:franki', groupId: 'generated', label: 'Server', section: 'Franki flashcards',
    keywords: ['address', 'url', 'anki', 'sync server', 'domain', 'host'] },
  { id: 'frankiToken', requires: 'gen:franki', groupId: 'generated', label: 'Status key', section: 'Franki flashcards',
    keywords: ['token', 'secret', 'password', 'connect', 'anki', 'reader status token'] },
  { id: 'frankiTokenPrivacy', groupId: 'privacyAi', label: 'Status key', section: 'Franki',
    keywords: ['token', 'secret', 'password', 'connect', 'anki', 'flashcards'] },
  { id: 'frankiReviewThreshold', requires: 'gen:franki', groupId: 'generated', label: 'Add the task at', section: 'Franki flashcards',
    keywords: ['cards due', 'reviews waiting', 'how many', 'number', 'anki', 'flashcards'] },
  { id: 'frankiReviewMode', requires: 'gen:franki', groupId: 'generated', label: 'Reviews task', section: 'Franki flashcards',
    keywords: ['once a day', 'daily', 'waves', 'all cards', 'cards left', 'finish', 'anki'] },
  { id: 'frankiGoalMinutes', requires: 'gen:franki', groupId: 'generated', label: 'Study goal', section: 'Franki flashcards',
    keywords: ['minutes', 'time', 'daily', 'target', 'how long', 'anki', 'flashcards'] },
  { id: 'frankiCountReading', requires: 'gen:franki', groupId: 'generated', label: 'Count reading and listening time', section: 'Franki flashcards',
    keywords: ['study time', 'minutes', 'goal'] },
  { id: 'frankiReadTasks', requires: 'gen:franki', groupId: 'generated', label: 'Daily reading', section: 'Franki flashcards',
    keywords: ['listening', 'text', 'story', 'language'] },
  { id: 'recordmendationsServer', requires: 'gen:recordmendations', groupId: 'generated', label: 'Server', section: 'Recordmendations',
    keywords: ['address', 'url', 'api', 'domain', 'host', 'album', 'music'] },
  { id: 'recordmendationsKey', requires: 'gen:recordmendations', groupId: 'generated', label: 'Status key', section: 'Recordmendations',
    keywords: ['token', 'secret', 'password', 'connect', 'album', 'music'] },
  { id: 'frankiCramTasks', requires: 'gen:franki', groupId: 'generated', label: 'Crams', section: 'Franki flashcards',
    keywords: ['lesson', 'tutor', 'trip', 'practice', 'words'] },
  // Spans both use-up generators, so it sits below the loop rather than inside
  // either one's extras — and so its section can't be one generator's name.
  { id: 'useUpTaskCap', requires: ['gen:groceryUseUp', 'gen:leftoverUseUp'], groupId: 'generated', label: 'Limit use-up tasks', section: automationGroupOf('groceryUseUp').title,
    keywords: ['cap', 'how many', 'most', 'too many', 'flood', 'expiry', 'leftovers'], kitchen: true },

  // The Today rows for Stay under limits sit below the generator loop and are
  // not generators, so they have no `gen:` entry of their own.
  { id: 'limitsToday', groupId: 'generated', label: 'Stay under limits on Today', section: SHOWN_ON_TODAY_TITLE,
    keywords: ['sat fat', 'sugar', 'sodium', 'nutrition', 'food log', 'health', 'budget', 'left'], kitchen: true },
  { id: 'goalsToday', groupId: 'generated', label: 'Nutrient goals on Today', section: SHOWN_ON_TODAY_TITLE,
    keywords: ['protein', 'fiber', 'calories', 'target', 'food log', 'nutrition', 'reach', 'left'], kitchen: true },
  { id: 'goalsTodayNutrients', groupId: 'generated', label: 'Goals shown', section: 'Nutrient goals on Today',
    keywords: ['choose', 'hide', 'protein', 'fiber', 'calories', 'nutrient'], kitchen: true },
  { id: 'limitWarningNutrients', requires: 'gen:limitWarning', groupId: 'generated', label: 'Nutrients with a task', section: 'Stay under limits as tasks',
    keywords: ['choose', 'turn off', 'sat fat', 'sodium', 'sugar', 'limit'], kitchen: true },
  { id: 'goalTargetNutrients', requires: 'gen:goalTarget', groupId: 'generated', label: 'Nutrients with a task', section: 'Aim for goals as tasks',
    keywords: ['choose', 'turn off', 'protein', 'fiber', 'calories', 'goal'], kitchen: true },
  { id: 'limitsTodayNutrients', groupId: 'generated', label: 'Nutrients shown', section: 'Stay under limits on Today',
    keywords: ['choose', 'hide', 'sat fat', 'sodium', 'sugar', 'caffeine', 'cholesterol', 'limit'], kitchen: true },

  // `kitchen`-gated to match the row itself, which is hidden with the
  // groceries area: the only feature routed on-device today lives there, so a
  // result leading to a row that isn't rendered would be a dead end. The
  // keywords do the heavy lifting — nobody looking for this searches
  // "on-device".
  { id: 'onDeviceAiEnabled', groupId: 'privacyAi', label: 'Use Apple Intelligence',
    section: 'On-device suggestions', kitchen: true,
    keywords: ['on device', 'offline', 'no key', 'free', 'private', 'foundation models',
      'grocery', 'aisle', 'sort', 'siri'] },

  // Nested under `onDeviceAiEnabled` alone, same as the row itself is: with
  // the switch off there's no engine here to prefer over Claude. Shown
  // whether or not a key is set yet, same as the AI feature rows are — see
  // that row's own comment in PrivacyAiSettings.
  { id: 'ai:groceryAisles:preferOnDevice', groupId: 'privacyAi', label: 'Prefer it for aisle sorting',
    section: 'On-device suggestions', kitchen: true, requires: 'onDeviceAiEnabled',
    keywords: ['claude', 'model', 'on device', 'grocery', 'offline', 'foundation models',
      'apple intelligence'] },

  { id: 'ai:askClaude:token', groupId: 'privacyAi', label: 'Server write token',
    section: 'Ask Claude', requires: 'ai:askClaude',
    keywords: ['claude', 'mcp', 'key', 'chat', 'mcp_write_token', 'password'] },

  { id: 'ai:nutritionEstimate:webSearch', groupId: 'privacyAi', label: 'Search the web for brand figures',
    section: 'Meal estimates', kitchen: true, simple: true, requires: 'ai:nutritionEstimate',
    keywords: ['claude', 'web search', 'internet', 'chain', 'restaurant', 'menu', 'nutrition', 'calories',
      'published', 'network', 'privacy'] },

  { id: 'productLookupEnabled', groupId: 'privacyAi', label: 'Look up food databases', section: 'Barcode lookups',
    keywords: ['upc', 'ean', 'gtin', 'open food facts', 'pantry', 'unpack', 'network', 'privacy',
      'nutrition', 'calories', 'usda', 'food data central', 'search food'],
    kitchen: true },
  // Not `simple`, unlike the two below: searching a food by name survives
  // simplified mode and needs both of these, and a failed search sends you
  // here. The scanner-only rows go with the scanner.
  { id: 'fdcApiKey', requires: 'productLookupEnabled', groupId: 'privacyAi', label: 'FoodData Central key', section: 'Barcode lookups',
    keywords: ['usda', 'api', 'barcode', 'scan', 'branded', 'nutrition', 'search food', 'api.data.gov'], kitchen: true },
  { id: 'goUpcApiKey', requires: 'productLookupEnabled', groupId: 'privacyAi', label: 'Go-UPC key', section: 'Barcode lookups',
    keywords: ['api', 'barcode', 'scan', 'paid', 'fallback'], kitchen: true, simple: true },
  { id: 'clearGtinLookups', requires: 'productLookupEnabled', groupId: 'privacyAi', label: 'Forget saved barcodes', section: 'Barcode lookups',
    keywords: ['cache', 'clear', 'reset', 'wrong name', 'upc', 'gtin', 'scan again'], kitchen: true, simple: true },

  // ── Groceries & meals ─────────────────────────────────────────────────────
  // No `kitchen` flags below: the group itself is `kitchenOnly`, so the group
  // gate drops every one of these and flagging them again would be a second
  // copy of one answer. `simple` still applies — that's a different switch.
  { id: 'mealsOnToday', groupId: 'kitchen', label: 'Show the day’s meals', section: 'Meals on Today',
    keywords: ['meal plan', 'dinner', 'menu', 'today', 'hide meals', 'leftovers', 'takeaway', 'strip', 'meal tasks', 'breakfast', 'lunch'] },
  { id: 'cookRecapEnabled', groupId: 'kitchen', label: 'Ask after cooking', section: 'Meals on Today',
    keywords: ['leftovers', 'used up', 'out of', 'sheet', 'prompt', 'cooked'] },
  { id: 'restockOfferEnabled', requires: 'cookRecapEnabled', groupId: 'kitchen', label: 'Restock after cooking', section: 'Meals on Today',
    keywords: ['ingredients', 'shopping list', 'offer', 'buy again', 'cooked'] },
  { id: 'mealLogPrompt', groupId: 'kitchen', label: 'Ask what you ate', section: 'Meals on Today',
    keywords: ['food log', 'calories', 'nutrition', 'diary', 'eaten', 'leftovers', 'prompt', 'rate', 'rating', 'review'] },
  { id: 'mealProduceCheck', groupId: 'kitchen', label: 'Flag meals without produce', section: 'Meals on Today',
    keywords: ['vegetables', 'fruit', 'veg', 'side', 'meal plan', 'lunch', 'dinner', 'ingredients'] },
  { id: 'nutritionTargets', groupId: 'kitchen', label: 'Daily targets', section: 'Meals on Today',
    keywords: ['calories', 'protein', 'goal', 'nutrition', 'food log', 'macros', 'aim',
      'limit', 'stay under', 'saturated fat', 'sugar', 'added sugar', 'cholesterol', 'trans fat'] },
  { id: 'standardDrink', groupId: 'kitchen', label: 'Standard drink', section: 'Meals on Today',
    keywords: ['alcohol', 'drinks', 'beer', 'wine', 'units', 'grams', 'food log', 'ethanol', 'uk', 'us'] },
  // Simplified mode takes scaling away, and this row with it unless one is set.
  { id: 'householdServings', groupId: 'kitchen', label: 'Usually cooking for', section: 'Meal plan',
    keywords: ['household', 'family', 'people', 'servings', 'serves', 'portions', 'scale', 'batch',
      'double', 'how many', 'default'],
    simple: true },
  { id: 'tripLiveActivity', iosOnly: true, groupId: 'kitchen', label: 'Live Activity while shopping', section: 'Shopping trip',
    keywords: ['lock screen', 'dynamic island', 'store', 'trip', 'grocery', 'elapsed', 'timer'],
    simple: true },
  { id: 'hideGroceryRecipeNames', screen: 'Groceries', groupId: 'kitchen', label: 'Hide recipe names on the list', section: 'Grocery list',
    keywords: ['caption', 'for', 'dish', 'meal', 'compact', 'space', 'shorter', 'rows', 'source', 'grocery'] },
  { id: 'runningLowAddsToList', groupId: 'kitchen', label: 'Running low adds to the list', section: 'Pantry',
    keywords: ['nearly out', 'almost out', 'shopping list', 'pantry', 'buy', 'automatic', 'grocery'] },
  { id: 'unitSystem', groupId: 'kitchen', label: 'Units', section: 'Recipe & grocery amounts',
    keywords: ['metric', 'imperial', 'convert', 'grams', 'ounces', 'pounds', 'cups', 'millilitres', 'measurement'] },
  { id: 'currencySymbol', groupId: 'kitchen', label: 'Currency', section: 'Recipe & grocery amounts',
    keywords: ['price', 'cost', 'money', 'symbol', 'dollar', 'pound', 'euro', 'yen', 'grocery'] },
  // The row is a count and a way in; the rules themselves live on the links.
  // Keyworded for what someone would actually type when a recipe surprised
  // them — "why does this say oat milk" is a search for the swap, not for the
  // word "substitute".
  { id: 'cookware', groupId: 'kitchen', label: 'Cookware weights', section: 'Cookware',
    keywords: ['pot', 'pan', 'lid', 'tub', 'container', 'tare', 'scale', 'empty weight', 'cooked weight',
      'dutch oven', 'leftovers'] },
  { id: 'standingSwaps', groupId: 'kitchen', label: 'Standing swaps', section: 'Substitutes',
    keywords: ['substitute', 'instead of', 'always use', 'replace', 'oat milk', 'dairy',
      'allergy', 'recipe', 'grocery', 'automatic'],
    simple: true },

  // Workouts. No `requires`: the group is `workoutsOnly`, which drops them all.
  { id: 'workoutUnit', groupId: 'workouts', label: 'Workout weights', section: 'Workouts',
    keywords: ['kg', 'kilograms', 'lb', 'pounds', 'gym', 'lifting', 'barbell', 'plates', 'metric', 'imperial'] },
  { id: 'workoutDistanceUnit', groupId: 'workouts', label: 'Workout distances', section: 'Workouts',
    keywords: ['meters', 'metres', 'feet', 'ft', 'carry', 'sled', 'walk', 'metric', 'imperial'] },
  { id: 'dumbbellEntry', groupId: 'workouts', label: 'Dumbbell weights', section: 'Workouts',
    keywords: ['dumbbells', 'each', 'pair', 'total', 'both', 'per hand', 'per arm', 'gym', 'lifting'] },
  { id: 'defaultRestSeconds', groupId: 'workouts', label: 'Rest between sets', section: 'Workouts',
    keywords: ['rest timer', 'break', 'seconds', 'gym', 'lifting', 'countdown'] },
  { id: 'workoutBodyweightKg', groupId: 'workouts', label: 'Body weight for workouts', section: 'Workouts',
    keywords: ['bodyweight', 'pull-up', 'push-up', 'dip', 'weigh-in', 'volume', 'estimate', 'gym', 'lifting', 'kg', 'lb'] },
  { id: 'exerciseImagesEnabled', groupId: 'workouts', label: 'Exercise photos', section: 'Workouts',
    keywords: ['images', 'pictures', 'demo', 'form', 'how to', 'gym', 'lifting', 'download', 'internet', 'network'] },
  { id: 'workoutLiveActivity', iosOnly: true, groupId: 'workouts', label: 'Live Activity while working out', section: 'Workouts',
    keywords: ['lock screen', 'dynamic island', 'rest timer', 'sets', 'gym', 'lifting', 'countdown'] },
  { id: 'workoutSheetEnabled', groupId: 'workouts', label: 'Send workouts to a Google Sheet', section: 'Trainer’s sheet',
    keywords: ['trainer', 'coach', 'spreadsheet', 'google sheets', 'export', 'share workouts', 'apps script', 'gym', 'lifting', 'internet', 'network'] },
  { id: 'workoutSheetUrl', groupId: 'workouts', label: 'Web app address', section: 'Trainer’s sheet',
    keywords: ['trainer', 'coach', 'spreadsheet', 'google sheets', 'apps script', 'url', 'link', 'exec', 'deployment'] },
  { id: 'workoutSheetToken', groupId: 'workouts', label: 'Token', section: 'Trainer’s sheet',
    keywords: ['trainer', 'coach', 'spreadsheet', 'google sheets', 'apps script', 'secret', 'password', 'key'] },
  { id: 'maxHeartRate', iosOnly: true, groupId: 'workouts', label: 'Maximum heart rate', section: 'Workouts',
    keywords: ['max hr', 'bpm', 'pulse', 'zones', 'apple watch', 'age', 'estimate'] },

  // Privacy & AI
  { id: 'appLock', groupId: 'privacyAi', label: 'Require Face ID to open', section: 'App lock',
    keywords: ['touch id', 'biometric', 'lock', 'passcode', 'privacy', 'security'] },
  { id: 'appLockGrace', requires: 'appLock', groupId: 'privacyAi', label: 'Lock again after', section: 'App lock',
    keywords: ['grace', 'timeout'] },
  { id: 'journalLock', groupId: 'privacyAi', label: 'Require Face ID for the journal', section: 'App lock',
    keywords: ['touch id', 'biometric', 'lock', 'passcode', 'privacy', 'dreams', 'diary', 'security'] },
  { id: 'apiKey', groupId: 'privacyAi', label: 'Anthropic API key', section: 'AI suggestions',
    keywords: ['ai', 'claude', 'suggestions'] },
  ...AI_FEATURE_ENTRIES,

  // Data & reset
  { id: 'syncEnabled', groupId: 'dataReset', label: 'Sync with iCloud', section: 'Sync',
    keywords: ['devices', 'mac', 'laptop', 'phone', 'across', 'same'] },
  { id: 'syncNow', requires: ['syncEnabled', 'syncServerToken'], groupId: 'dataReset', label: 'Sync now', section: 'Sync',
    keywords: ['refresh', 'update', 'fetch'] },
  { id: 'syncReplaceData', requires: ['syncEnabled', 'syncServerToken'], groupId: 'dataReset', label: 'Replace with synced data', section: 'Sync',
    keywords: ['erase', 'reset', 'wipe', 'download', 'redownload', 'start over', 'source of truth'] },
  { id: 'syncServerUrl', groupId: 'dataReset', label: 'Sync server', section: 'Sync',
    keywords: ['self-hosted', 'url', 'address', 'mcp', 'claude', 'computer', 'replica', 'privacy', 'copy'] },
  { id: 'syncServerToken', groupId: 'dataReset', label: 'Sync server token', section: 'Sync',
    keywords: ['self-hosted', 'password', 'secret', 'key', 'auth'] },
  { id: 'syncServerHealthLogs', groupId: 'dataReset', label: 'Include health logs', section: 'Sync',
    keywords: ['mood', 'medication', 'food', 'symptoms', 'privacy', 'server', 'mcp', 'claude', 'remove', 'delete'] },
  { id: 'syncServerJournal', groupId: 'dataReset', label: 'Include journal, dreams and notes', section: 'Sync',
    keywords: ['diary', 'writing', 'privacy', 'server', 'mcp', 'claude', 'remove', 'delete'] },
  { id: 'agentNotes', groupId: 'dataReset', label: 'Notes for Claude', section: 'Sync',
    keywords: ['remember', 'memory', 'preferences', 'instructions', 'assistant', 'ai', 'mcp', 'agent'] },
  { id: 'exportBackup', groupId: 'dataReset', label: 'Export all data', section: 'Backup',
    keywords: ['backup', 'json', 'save', 'share'] },
  { id: 'restoreBackup', groupId: 'dataReset', label: 'Restore from a backup', section: 'Backup',
    keywords: ['import', 'replace'] },
  { id: 'retention', groupId: 'dataReset', label: 'Keep completed tasks for', section: 'History',
    keywords: ['history', 'logbook', 'retention', 'purge', 'delete'] },
  { id: 'storageUsage', groupId: 'dataReset', label: 'Storage used', section: 'Storage',
    keywords: ['size', 'space', 'disk', 'documents', 'data', 'megabytes', 'large', 'big'] },
  { id: 'storagePhotos', groupId: 'dataReset', label: 'Recipe photos', section: 'Storage',
    keywords: ['size', 'space', 'images', 'pictures'] },
  { id: 'storageJournalPhotos', groupId: 'dataReset', label: 'Journal photos', section: 'Storage',
    keywords: ['size', 'space', 'images', 'pictures', 'diary'] },
  { id: 'storageTaskFiles', groupId: 'dataReset', label: 'Task photos and files', section: 'Storage',
    keywords: ['size', 'space', 'images', 'attachments', 'documents', 'pdf'] },
  { id: 'storageExperimentPhotos', groupId: 'dataReset', label: 'Experiment photos', section: 'Storage',
    keywords: ['size', 'space', 'images', 'pictures', 'hair', 'progress'] },
  { id: 'optimizeStorage', groupId: 'dataReset', label: 'Compact the database', section: 'Storage',
    keywords: ['vacuum', 'shrink', 'space', 'free', 'size', 'optimize', 'reclaim', 'smaller'] },
  { id: 'demoMode', groupId: 'dataReset', label: 'Demo mode', section: 'Demo',
    keywords: ['sample', 'try', 'preview'] },
  { id: 'resetStreaks', groupId: 'dataReset', label: 'Reset all streaks', section: 'Reset',
    keywords: ['zero'] },
  { id: 'resetDefaults', groupId: 'dataReset', label: 'Reset to defaults', section: 'Reset',
    keywords: ['factory', 'restore defaults'] },

  // About
  { id: 'version', groupId: 'about', label: 'Version', section: 'About', keywords: ['build'] },
  { id: 'patchNotes', groupId: 'about', label: "What’s New", section: 'About',
    keywords: ['changelog', 'patch notes', 'updates', 'release'] },
  { id: 'tabDiagnostics', groupId: 'about', label: 'Show tab diagnostics', section: 'About',
    keywords: ['debug', 'blank screen'] },
  { id: 'perfLog', groupId: 'about', label: 'Copy performance log', section: 'About',
    keywords: ['debug', 'speed', 'slow', 'launch time', 'startup', 'diagnostics', 'hangs', 'memory', 'metrickit'] },
  { id: 'flagCopy', groupId: 'about', label: 'Flag copy', section: 'About',
    keywords: ['debug', 'text', 'wording', 'rewrite'] },
];

/**
 * The groups to show right now, in order.
 *
 * `kitchenEnabled` defaults to true for the reason it does in
 * `visibleSettingsEntries`: a caller that doesn't care (a test, a platform
 * check) gets the whole list, the way it did before the setting existed.
 */
export function visibleSettingsGroups(
  platformOS: string,
  kitchenEnabled = true,
  /**
   * Simplified mode drops a group whose every row it hides. Omitted means the
   * mode is off, so a caller with no store to read gets the whole list. Only
   * the index list passes it: `visibleSettingsEntries` needs the groups the
   * rows live in, and a hidden group's rows are already filtered by `simple`.
   */
  simpleMode = false,
  /** The Workouts area's switch. True by default, for the reason `kitchenEnabled` is. */
  workoutsEnabled = true,
): SettingsGroup[] {
  return SETTINGS_GROUPS.filter(g =>
    (!g.iosOnly || platformOS === 'ios')
    && (!g.kitchenOnly || kitchenEnabled)
    && (!g.workoutsOnly || workoutsEnabled)
    && (!simpleMode || g.screen || SETTINGS_ENTRIES.some(e =>
      e.groupId === g.id
      && !e.simple
      && (kitchenEnabled || !e.kitchen)
      && (!e.iosOnly || platformOS === 'ios'))));
}

/**
 * The entries reachable right now — an iOS-only group takes its rows with it,
 * and the kitchen rows go with `kitchenEnabled`.
 *
 * `kitchenEnabled` defaults to true and `simpleMode` to false so a caller that
 * doesn't care (a test, a platform check) gets the whole index, the way it did
 * before either setting existed.
 */
function requiredRowOn(requires: string | readonly string[], activeEntryIds: ReadonlySet<string>): boolean {
  return typeof requires === 'string'
    ? activeEntryIds.has(requires)
    : requires.some(id => activeEntryIds.has(id));
}

export function visibleSettingsEntries(
  platformOS: string,
  kitchenEnabled = true,
  simpleMode = false,
  /**
   * The ids of the gating rows currently switched on — see
   * `SettingsEntry.requires`. Omitted means "don't apply that filter", which is
   * what a caller with no store to read (a test, a platform check) wants and
   * what every caller got before the flag existed.
   */
  activeEntryIds?: ReadonlySet<string>,
): SettingsEntry[] {
  // The Workouts switch is itself a gating row (`workoutsEnabled`), so a caller
  // that says which rows are on has already said whether the area is; one that
  // doesn't gets every group, the way it gets every row.
  const workoutsEnabled = !activeEntryIds || activeEntryIds.has('workoutsEnabled');
  const shown = new Set(visibleSettingsGroups(platformOS, kitchenEnabled, false, workoutsEnabled).map(g => g.id));
  return SETTINGS_ENTRIES.filter(e =>
    shown.has(e.groupId)
    && (kitchenEnabled || !e.kitchen)
    && (!simpleMode || !e.simple)
    && (!e.iosOnly || platformOS === 'ios')
    && (!e.requires || !activeEntryIds || requiredRowOn(e.requires, activeEntryIds))
    && (!e.requiresAll || !activeEntryIds || e.requiresAll.every(id => activeEntryIds.has(id))));
}

export function settingsGroup(id: SettingsGroupId): SettingsGroup | undefined {
  return SETTINGS_GROUPS.find(g => g.id === id);
}

/**
 * The groups Settings' own list draws, in order: everything
 * `visibleSettingsGroups` offers except a group that lives on a menu screen of
 * its own (`SettingsGroup.screen`). Typed narrower so the summaries keyed on it
 * needn't carry a line for a row that is never drawn.
 */
export type IndexedSettingsGroup = SettingsGroup & { id: IndexedSettingsGroupId };
export type IndexedSettingsGroupId = Exclude<SettingsGroupId, 'generated' | 'screenTime'>;

export function settingsIndexGroups(
  platformOS: string,
  kitchenEnabled = true,
  simpleMode = false,
  workoutsEnabled = true,
): IndexedSettingsGroup[] {
  return visibleSettingsGroups(platformOS, kitchenEnabled, simpleMode, workoutsEnabled)
    .filter((g): g is IndexedSettingsGroup => !g.screen);
}

/** Where a group, or one row in it, opens. */
export type SettingsTarget =
  | { kind: 'group'; groupId: SettingsGroupId; entryId?: string }
  | { kind: 'screen'; route: string; entryId?: string };

/**
 * Where to open a group, or one row in it: the group's own page in Settings,
 * or the menu screen it lives on instead (`SettingsGroup.screen`).
 *
 * The one answer every opener reads, so a search result, a "turn this on" link
 * and the index's own rows can't disagree about where a row is. Pure, so the
 * navigation itself is left to `src/navigation/openSettings.ts`, which needs
 * `navigateToTab` for the screen case.
 */
export function settingsGroupTarget(groupId: SettingsGroupId, entryId?: string): SettingsTarget {
  const screen = settingsGroup(groupId)?.screen;
  return screen
    ? { kind: 'screen', route: screen, entryId }
    : { kind: 'group', groupId, entryId };
}

/**
 * Where the Settings row with this id opens, or null when no entry has it.
 *
 * It takes the *entry* id rather than a `{ groupId, entryId }` pair because a
 * call site knows the row it means and not the group holding it: five of them
 * wrote that pair out by hand, and an entry moved to another group would have
 * stranded every one of them somewhere plausible and wrong. The group is read
 * off the entry, so the index stays the single answer to where a row lives.
 */
export function settingsEntryTarget(entryId: string): SettingsTarget | null {
  const entry = SETTINGS_ENTRIES.find(e => e.id === entryId);
  if (!entry) return null;
  if (entry.screen) return { kind: 'screen', route: entry.screen };
  return settingsGroupTarget(entry.groupId, entryId);
}
