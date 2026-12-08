import type { GeneratedKind, Task } from '../types';
import { derivedId, spawnSeed } from './syncIds';

export type { GeneratedKind };

/**
 * The one mechanism behind every task this app writes without being asked.
 *
 * Every entry in `GENERATED_KINDS` below is a feature that writes tasks
 * unattended: a meal of the day, "Use up X" for a perishable grocery or a
 * leftover, "Review X" for a quiet project, "Order more X" for a running-low
 * supply, birthdays, weather and Health rules, and the rest. The first four
 * were each built by copying the last: four nullable back-pointer columns on
 * `Task`, four hand-written "don't pile up" rules, and three near-identical
 * copies of the same three-input opt-out (#1524). This module is what replaced
 * that, and every generator since has cost a registry entry, a rules module and
 * a firing in `maintenancePasses.ts` rather than a column and a reconcile of
 * its own. A source with no row (`calendarReview`, `mealPlanNudge`: tomorrow's
 * day key) keeps its "don't hand it back" mark in settings instead.
 *
 * What's shared is the *plumbing*, and only the plumbing:
 *
 * - **`Task.generatedKind` + `Task.generatedSourceId`** in place of
 *   `mealEntryId` / `groceryItemId` / `leftoverId`. Two columns instead of one
 *   per generator, and a new generator needs neither.
 * - **`wantsGeneratedTask`** — the tri-state opt-out precedence, written once.
 * - **`liveGeneratedTask` / `hasAnyGeneratedTask`** — "is there already a task
 *   for this source", the question each generator used to answer its own way.
 *
 * What is deliberately **not** shared is every rule that makes a generator the
 * generator it is: which sources qualify, what the task is called, which fields
 * the source owns, and when a reconcile runs. Those live in each generator's
 * own module (`groceryExpiry.ts`, `leftoverTasks.ts`, `mealSlotTasks.ts` and the
 * rest), and each still has its own tests. A registry that tried to hold them
 * too would be the settings-as-config mistake `settingsIndex.ts` warns about,
 * one layer down: an abstraction able to express a time-of-day segment, a lead
 * time in days, a relative deadline and a week-range title is harder to read
 * than the four modules it replaced.
 *
 * **The per-source opt-out stays on the source row** (`MealPlanEntry.cookTask`,
 * `GroceryItem.useUpTask`, `Leftover.useUpTask`), and that's the one thing here
 * that looks poolable and isn't. Hoisting it into a generic suppression record
 * keyed by `(kind, sourceId)` makes a settings row that grows without bound —
 * the same disease `remindersImportHandled` has, which it survives only by
 * pruning to what the Reminders list still holds on every drain. A generic
 * record has no equivalent pruning pass unless each generator supplies one, at
 * which point it isn't generic. On the source row it's bounded for free: the
 * row carrying the "no" is deleted by whatever deletes the source.
 */

/**
 * The generators a *listing* enumerates — Settings' section, and anything else
 * asking "what writes tasks into my list".
 *
 * **`mealCook` is deliberately absent**, and is the first kind to leave this
 * list without leaving `GeneratedKind`. It folded into `mealSlot`, which asks
 * the same question of a wider set of days (see `mealSlotTasks.ts`): a slot
 * with a recipe in it produces the cook step a cook task used to be, and a slot
 * with nothing in it produces the choosing this app had no row for at all. One
 * settings row covers both because to the person reading Today they are one
 * feature, and two rows would offer a way to turn on the half that can't
 * happen.
 *
 * Rows already written as `mealCook` keep working exactly as they did — the
 * kind is still in the union, `liveGeneratedTask` still matches it, and
 * `writeGeneratedOptOut` still has its case, so a legacy cook task swiped away
 * still tells its meal not to ask again. They just aren't created any more, and
 * they drain within a day or two of ordinary use.
 */
export const GENERATED_KINDS: readonly GeneratedKind[] = [
  'groceryUseUp',
  // Beside the other generator that reads the grocery catalog, rather than
  // appended after the project one — the two are a pair from the list's side
  // (they file under one category for the same reason), and slotting it here
  // leaves every existing row's order relative to the others untouched, which
  // appending after `projectReview` would not: it would leave the four kitchen
  // generators split around a project one.
  'pantryCheck',
  // Directly after the drip it supersedes, for the reason pantryCheck itself
  // sits beside groceryUseUp: the two are one subject from the list's side.
  // They ask the same question at two different sizes, they file under one
  // category by default, and reading them apart would leave a person turning
  // one on without ever meeting the other.
  'pantryReview',
  'leftoverUseUp',
  // With the other three meal-plan generators rather than first in the list,
  // where it sat four grocery and pantry rows away from them. All four file
  // under one category and ask about the same meals, and the weekly nudge
  // carries its own set of meal switches (mealPlanNudgeSlots, deliberately a
  // separate setting): somebody turning breakfast off here should meet that
  // second set in the next row rather than never find it.
  'mealSlot',
  'mealPlanNudge',
  // Beside the nudge rather than appended at the end, for the reason
  // pantryCheck sits beside groceryUseUp: the two are a pair from the list's
  // side. One asks you to plan the week and the other tells you the plan can't
  // be cooked, they file under one category, and reading them together is how a
  // person meets the meal plan in Settings.
  'mealShortfall',
  // Directly after mealShortfall, for the reason pantryCheck sits beside
  // groceryUseUp: the two read one meal's ingredients against the kitchen and
  // differ only in which answer they speak up about (lacking it, or having it
  // only frozen), so they're one subject from the list's side.
  'mealThaw',
  // Beside mealShortfall rather than appended at the end, for its own reason
  // restated: the two file under one category with mealSlot and mealPlanNudge,
  // and this is the fourth meal-plan generator a person meets there. It reads
  // the same source row mealShortfall does, just a few days after the fact
  // instead of a few days ahead of it.
  'mealLogNudge',
  'projectReview',
  'supplyReorder',
  'calendarReview',
  // Beside calendarReview: both read the calendar window and ask about events
  // rather than being a piece of work, and they file under one category.
  'eventDetails',
  // Beside the other calendar readers: it asks about events too.
  'onCallSwap',
  'birthday',
  // Beside its pair, the same way pantryCheck sits beside groceryUseUp: to the
  // person reading Settings, marking a birthday and shopping for it are one
  // subject, not two unrelated rows to read past each other.
  'birthdayGift',
  'reachOut',
  // Beside reachOut rather than appended at the end: to the person reading
  // Settings, "a person you asked to be reminded about" and "a task you're
  // waiting on somebody for" are both about not losing track of a person,
  // and reading one without meeting the other is how somebody misses half of
  // that idea.
  'waitingFollowUp',
  // The fourteenth, appended rather than paired: nothing else here reads the
  // weather, so there's no existing generator it belongs beside.
  'weather',
  // The fifteenth, beside weather rather than appended blindly: the two are a
  // pair from the list's side in the way pantryCheck and groceryUseUp are.
  // Both are a list of rules the user wrote against something outside the app
  // — the forecast, their own phone use — and somebody meeting one in Settings
  // should meet the other, since "rules that add a task" is one idea and
  // reading them apart is how you learn only half of it.
  'screenTime',
  // Directly after screenTime: the same list of rules the user wrote about
  // their own phone, run the other way (a rule here offers coins for
  // blocking the apps rather than reacting to using them), so Settings reads
  // them as one idea.
  'blockOffer',
  // The eighteenth, beside the two rules that precede it and for their reason:
  // all three are a list of rules the user wrote against something outside the
  // app — the forecast, their own phone use, what Health recorded — and
  // somebody meeting one in Settings should meet the others, since "rules that
  // add a task" is one idea and reading them apart is how you learn a third of
  // it.
  'health',
  // The twenty-third, and the fourth of the rules the user wrote — beside the
  // other three for their own stated reason: "rules that add a task" is one
  // idea, and somebody meeting one of them in Settings should meet the rest.
  // What it reads is the only thing new about it: the forecast, Screen Time
  // and Health all report a number, where this one reads the words on an event
  // already sitting in the calendar. See src/utils/eventTasks.ts.
  'eventTask',
  // Beside eventTask because it reads the same calendar
  // window and shares its occurrence key and handled record. It is not a rule
  // list, though: one switch and one number, since the trigger (an event has
  // a location) leaves nothing per-rule to vary. See src/utils/travelTasks.ts.
  'travel',
  'wakeUp',
  // The sixteenth and seventeenth, appended as a pair for the reason birthday
  // and birthdayGift sit together: one subject with two lead-ins. Nothing else
  // here reads the mood log, so there is no existing generator either belongs
  // beside.
  'moodLog',
  'moodNudge',
  // The eighteenth, appended rather than paired. It reads the same project
  // board projectReview does, so that is the entry it has most in common with —
  // but the two are not a pair from the list's side the way pantryCheck and
  // groceryUseUp are: one is about a project going quiet and the other about a
  // weekend going empty, and somebody meeting one has not half-met the other.
  'weekendNudge',
  // Beside pantryReview's family of "go through a pile" offers rather than at
  // the end: it is the same shape (a threshold over a queue, one row that opens
  // the pass), over the Backfill screen's pools.
  'backfill',
  // The twentieth, appended beside the mood pair rather than beside `health`.
  // It shares a *store* with `health` and nothing else: that one reacts to a
  // reading, this one asks for one, and the switch a person is looking for
  // when they want to be reminded to weigh themselves is not the switch that
  // governs their sodium rule. What it does have in common with `moodLog`, and
  // what puts it here, is the shape of the question: once in a while, record
  // something only you can record.
  'weighIn',
  // Directly after it: the same question about a different reading, with the
  // same two Health switches behind it. Kept beside weighIn so a person turning
  // one on meets the other in the next row. See src/utils/bloodPressureTasks.ts.
  'bloodPressureLog',
  // Appended, beside nothing: it is about a water target rather than a person,
  // a project or a meal, and is the only generator that reads the food log.
  'waterShortfall',
  // Appended beside it: both read the food log against a target. Neither is
  // part of the other, since one asks about water already owed and this about
  // the day's food.
  'snackNudge',
  // Beside it: the same log and the same shape, asked about produce servings.
  'produceNudge',
  // And the pantry-side version of the same question: how much produce is
  // stocked, rather than how much was eaten.
  'produceFloor',
  // Beside it, reading the same food log against a limit rather than a goal:
  // a "don't do" task per limit, slipped when the log goes past it.
  'limitWarning',
  // And its mirror for the targets that are a figure to reach: "Aim for 120g
  // protein", checked off by the app when the day gets there.
  'goalTarget',
  // Appended: the one generator whose source is a calendar event the person
  // keeps for re-adding (savedEvents.ts).
  'bookEvent',
  // Appended as a pair, the way the mood pair was: one subject (writing it
  // down) with two lead-ins. The journal one copies moodLog's per-segment
  // shape; the dream one is once a day. See src/utils/journalTasks.ts.
  'journalLog',
  'dreamLog',
  // Appended: the first generator fed by an account on another service (the
  // person's WaniKani reviews and lessons). See src/utils/wanikaniTasks.ts.
  'wanikani',
  // Appended: the person's own Franki flashcards (cards due, and a Read &
  // Listen text waiting). See src/utils/frankiTasks.ts.
  'franki',
  // Appended: nothing else here reads what the person said about a symptom,
  // so there is no existing generator it belongs beside. See
  // src/utils/symptomTasks.ts.
  'symptomWatch',
  // Appended: the person's own Recordmendations (today's album, and a pick
  // that is theirs). See src/utils/recordmendationsTasks.ts.
  'recordmendations',
];

/**
 * What a generator is called where the user is asked about it, and what its
 * on/off answer is called in Settings.
 *
 * This is the registry the issue asked for, and it holds the two things a
 * *listing* needs — a name and a settings key — rather than trying to describe
 * the generator itself. Settings renders one row per entry from it, so a fifth
 * generator appears in the list by being added here instead of by someone
 * remembering to hand-write a fourth near-identical section.
 *
 * `sourced: false` marks the one generator with nothing to point back at: the
 * meal-plan nudge is projected from the calendar, not from a row. It's the
 * reason the source id is nullable, and the reason `hasAnyGeneratedTask` takes
 * an optional one.
 *
 * Its tasks do now carry a `generatedSourceId` — the **day key** each one is
 * asking about (`2026-08-17`), since the nudge lays down a task per day of the
 * week rather than one for the week. That doesn't make it sourced: a day key
 * names a square on the calendar, not a row anything could be written back to,
 * which is exactly why `writeGeneratedOptOut` still has nothing to write for
 * this kind and why its "don't hand it back" is `mealPlanNudgeLastFiredWeekKey`
 * rather than a flag on a source. Read it with `generatedSourceOf`, like every
 * other kind's.
 */
/**
 * The settings keys holding the generators' on/off answers.
 *
 * Each generator kept its own key rather than being migrated to a generic pair
 * when the registry arrived, because renaming them would be a migration over
 * preferences people have already set, for no gain a person can see. What was
 * missing was a way to *read* one without knowing which — which is what
 * `GeneratedKindSpec.enabledKey` is for.
 */
export type GeneratedEnabledKey =
  | 'mealCookTasks'
  | 'groceryUseUpTasks'
  | 'pantryCheckTasks'
  | 'leftoverUseUpTasks'
  | 'mealPlanNudgeEnabled'
  | 'mealShortfallTasks'
  | 'mealThawTasks'
  | 'mealLogNudgeTasks'
  | 'projectReviewTasks'
  | 'supplyReorderTasks'
  | 'calendarReviewTasks'
  | 'eventDetailsTasks'
  | 'onCallSwapTasks'
  | 'birthdayTasks'
  | 'birthdayGiftTasks'
  | 'reachOutTasks'
  | 'waitingFollowUpTasks'
  | 'pantryReviewTasks'
  | 'weatherTasks'
  | 'eventTasks'
  | 'travelTasks'
  | 'wakeUpTasks'
  | 'screenTimeTasks'
  | 'blockOfferTasks'
  | 'healthTasks'
  | 'moodLogTasks'
  | 'moodNudgeTasks'
  | 'weekendNudgeTasks'
  | 'backfillTasks'
  | 'weighInTasks'
  | 'bloodPressureTasks'
  | 'waterShortfallTasks'
  | 'snackNudgeTasks'
  | 'produceNudgeTasks'
  | 'produceFloorTasks'
  | 'limitWarningTasks'
  | 'goalTargetTasks'
  | 'bookEventTasks'
  | 'journalLogTasks'
  | 'dreamLogTasks'
  | 'wanikaniTasks'
  | 'frankiTasks'
  | 'symptomTasks'
  | 'recordmendationsTasks';

export interface GeneratedKindSpec {
  kind: GeneratedKind;
  /** The Settings row's label — plain, literal, matching the rows around it. */
  label: string;
  /** One line saying what turns on, in the present tense. */
  onHint: string;
  /** The same line for the off state, so the row reads as an answer either way. */
  offHint: string;
  /** Ionicons glyph for the Settings row. */
  icon: string;
  /**
   * The settings key holding this generator's on/off answer.
   *
   * `mealSlot` and `mealCook` deliberately share one: the second folded into
   * the first and kept its key rather than migrating a preference people had
   * already set (see `GENERATED_KINDS`).
   */
  enabledKey: GeneratedEnabledKey;
  /** Whether tasks of this kind point back at a source row. */
  sourced: boolean;
  /**
   * Whether this generator belongs to the groceries/recipes/meal-plan area, and
   * so goes away with it when `kitchenEnabled` is off.
   *
   * Required rather than optional, for the reason `enabledOf` is a switch with
   * no default arm: a generator added to the registry has to answer this, and
   * a wrong answer in either direction is a bug that has already shipped twice.
   * `false` here means the generator keeps running with the area hidden — so
   * its Settings row has to keep rendering, or it writes tasks nobody can turn
   * off (that was `birthday`, `reachOut`, `supplyReorder`, `projectReview` and
   * `calendarReview`, all five stranded behind Settings' own kitchen gate).
   * `true` means the pass itself must refuse to create anything without the
   * area, or it is the mirror failure: a hidden feature still writing rows onto
   * Today, which `checkMealSlotTasks` did with three meal tasks a day. Refuse
   * to *create*, not to run: the clock-driven kitchen passes still clear rows
   * whose reason has gone with the area (or their own switch) off, since
   * returning above the clear left a row about a deleted meal on Today until
   * somebody removed it by hand.
   *
   * Settings reads this flag directly (both the group gate and the row filter),
   * and `settingsIndex.test.ts` checks the search index against it — so the
   * registry is the single answer rather than a third copy of it.
   */
  kitchen: boolean;
  /**
   * Whether the app stops writing this kind while vacation mode is on.
   *
   * Required rather than optional, for the reason `kitchen` is: a generator
   * added to the registry has to answer, and the answer is not guessable from
   * anything else about it. Before this, exactly one of the nineteen answered —
   * `checkMealPlanNudge`'s own inline gate — and the other eighteen carried on
   * writing tasks onto Today throughout a deliberate "hide work from me", with
   * nothing in the Vacation section saying so. Three of them had the decision
   * written up in `docs/arch/generated-tasks.md` and simply no field to put it
   * in.
   *
   * The rule the answers follow is that doc's own, coined for `weather` and
   * reused for `screenTime` and `health`: **sunscreen, not work.** A generator
   * that invents something to *do* — cook this, shop for that, review the quiet
   * project, use up the spinach, reorder the filters — is exactly what vacation
   * mode was switched on to stop, so it pauses. A generator about your body,
   * your mood, the weather, your own phone use, the people you care about, or
   * what is on tomorrow is not work and does not stop: a birthday missed
   * because you were away is the failure that feature exists to prevent, and
   * what is on tomorrow matters more when you are travelling, not less.
   *
   * A paused generator skips *without recording its period key*, the way
   * `checkMealPlanNudge` already did, so the trigger it declined fires for real
   * the first time the app is opened after vacation ends rather than being
   * marked done in absentia.
   */
  pausedOnVacation: boolean;
  /**
   * Whether a row of this kind is a *notice* rather than a task to manage.
   *
   * A notice is something the app is telling you, with a tick box on it: it
   * shows what it is about, you check it off, and that is the whole
   * interaction. The row keeps its checkbox, its meta chips and its link, and
   * drops every control that treats it as a thing to plan — the reschedule
   * chip and the swipe that opens it, duplicate, the pin, Edit, renaming the
   * title in place, and the "Add subtask" field. What is left in its expanded
   * panel is whatever the kind itself has to show (`calendarReview`'s
   * events), so a notice with nothing to show does not expand at all.
   * `isNoticeTask` is the read. `TaskItem` calls it, and so does `taskMoves.ts`,
   * which refuses to bulk-move or deload a notice.
   *
   * True for the two kinds whose task is one question about one day and
   * nothing else: `calendarReview` ("what is on tomorrow") and
   * `mealPlanNudge` ("how much of Monday is planned"). Both are day-keyed
   * with no source row, both carry a title that never varies, and neither has
   * anything a reschedule could mean — tomorrow's calendar moved to Thursday
   * is not a thing, and next Monday is a different question rather than this
   * one later.
   *
   * And `travel` ("leave for the dentist"), on the same test from a different
   * side: it isn't day-keyed and its title does vary (the MTA note), but it is
   * pinned to an event's start, and leaving for it on Thursday instead has
   * nothing to mean. Its reminder and title are rewritten by every sweep, so an
   * edit would not survive one anyway.
   *
   * False everywhere else, and not because the rest are less automatic. A
   * pantry review deferred to Saturday is that generator working as designed,
   * "put on sunscreen" and "get someone a present" are ordinary tasks that
   * happen to have been written by the app, and a use-up task is exactly the
   * sort of thing a person pushes a day. Being generated is not what makes a
   * row a notice; having nothing to decide about it is.
   */
  notice: boolean;
  /**
   * A notice that can still be pinned. Pinning is not planning: it moves no
   * date and asks nothing of the generator, it only keeps the row in the
   * Pinned block. `travel` sets it because "leave for X" is the row you want
   * at the top of Today on the day, and a sweep only rewrites the row's title
   * and reminder, so the pin survives it. Read through `canPinTask`.
   */
  pinnableNotice?: boolean;
  /**
   * Whether the user can choose a category to file this kind under.
   *
   * True for every kind — including `calendarReview` and `supplyReorder`,
   * which used to share this out (`calendarReview` read
   * `calendarEventCategory`, and `supplyReorder`'s task inherited the
   * category of the task the supply belongs to; see `checkSupplyReorderTasks`
   * for what that used to look like). Both now own a "File them under"
   * setting of their own, same as every other generator, so every row in the
   * Settings section behaves the same way.
   */
  categorized: boolean;
  /**
   * The category this kind files under until the user says otherwise, created
   * on the generator's first switch-on (see ensureGeneratedTaskCategory).
   *
   * Not a cosmetic default. These settings shipped defaulting to *no* category,
   * and an uncategorized task renders in the header-less loose block at the
   * very top of Today, above every section — so a generator left at its default
   * put its output exactly where the calendar and meal strips used to sit, and
   * exactly where this whole change is trying not to put things. Naming a
   * category is what a person does once they've seen that; shipping the answer
   * saves them the trip.
   *
   * Two pairs share a category on purpose. "Meal Plan": the weekly nudge to
   * plan the week and the cook tasks that come out of having planned it are the
   * same job to the person reading the list, and two sections for it would be a
   * distinction only the code makes. "Groceries": using up a bag of spinach and
   * checking whether there's still flour are both questions about the kitchen,
   * and filing them apart would split one trip to the cupboard across two
   * sections of Today.
   */
  defaultCategory: string;
}

export const GENERATED_KIND_SPECS: Record<GeneratedKind, GeneratedKindSpec> = {
  // The only generator whose trigger is known years ahead rather than derived
  // from something that just changed, which is why it is the one that can fire
  // a task *before* the thing it is about — see src/utils/birthdayTasks.ts.
  // Silent on everybody until a person is explicitly opted in, which is the
  // real gate — the setting below only decides whether the pass runs at all.
  reachOut: {
    kind: 'reachOut',
    pausedOnVacation: false,
    enabledKey: 'reachOutTasks',
    label: 'Reminders to keep in touch',
    onHint: 'A person you asked to be reminded about gets a task when it has been a while',
    offHint: 'People add no catch-up tasks',
    icon: 'people-outline',
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'People',
  },
  // Ships off, unlike reachOut just above it. That one's real gate is a
  // recorded intent (a person explicitly opted in); a wait has no equivalent
  // — every "Waiting on someone" is a candidate the moment it's old enough,
  // so the setting is the only permission this generator has, and it has to
  // be asked for. See src/utils/waitingFollowUpTasks.ts.
  waitingFollowUp: {
    kind: 'waitingFollowUp',
    // A chore about a wait you're trying to move along, not sunscreen —
    // vacation mode's "hide work from me" applies to this the way it does to
    // projectReview, not the way it exempts reachOut (which is about the
    // people you care about, full stop, regardless of a task).
    pausedOnVacation: true,
    enabledKey: 'waitingFollowUpTasks',
    label: 'Follow-up reminders for waiting tasks',
    onHint: 'A task that has waited on somebody long enough adds a task to follow up',
    offHint: 'A task waiting on somebody adds no follow-up task',
    icon: 'hourglass-outline',
    // Sourced on the waiting task itself (Task.id), not on the person — see
    // the GeneratedKind's own note on why.
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    // Beside reachOut's own default: to the person reading Today, a
    // follow-up about somebody they're waiting on is the same kind of row as
    // a catch-up nudge, not a new section.
    defaultCategory: 'People',
  },
  birthday: {
    kind: 'birthday',
    pausedOnVacation: false,
    enabledKey: 'birthdayTasks',
    label: 'Birthday reminders',
    onHint: 'A birthday or other date on a person gets a task a few days before it',
    offHint: 'Birthdays and dates add no tasks',
    icon: 'gift-outline',
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'People',
  },
  // Ships off, unlike birthday just above it. Birthday's gate is a fact
  // entered before this feature existed — the birthday itself — and every
  // install with a birthday on file would get a second task the moment this
  // shipped, for a want nobody had actually stated. Turning it on is one
  // settings tap once somebody wants it, the same "ask first" call pantryCheck
  // and mealShortfall make for the identical reason: no recorded intent of its
  // own to point to.
  birthdayGift: {
    kind: 'birthdayGift',
    pausedOnVacation: false,
    enabledKey: 'birthdayGiftTasks',
    label: 'Birthday gift reminders',
    onHint: 'A person with a birthday on file gets a task to get them a gift',
    offHint: 'Birthdays add no task to get a gift',
    icon: 'gift-outline',
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'People',
  },
  mealSlot: {
    kind: 'mealSlot',
    pausedOnVacation: true,
    enabledKey: 'mealCookTasks',
    label: 'Meal tasks',
    onHint: 'Each meal you eat gets a task: what to make, or what to decide',
    offHint: 'Meals add no tasks',
    icon: 'restaurant-outline',
    // Its source id is a day and a slot, which names a square on the calendar
    // rather than a row anything could be written back to — the same position
    // mealPlanNudge is in, and the reason writeGeneratedOptOut has nothing to
    // write for either. What stops a swiped-away meal task coming straight back
    // is mealSlotTasksWrittenThroughDayKey, a high-water mark the pass only
    // ever writes past — so a day it has covered is never revisited.
    sourced: false,
    notice: false,
    kitchen: true,
    categorized: true,
    defaultCategory: 'Meal Plan',
  },
  // Retired — see GENERATED_KINDS above. Kept in the specs because the record
  // is keyed by GeneratedKind and legacy rows still carry the kind; nothing
  // lists it, since GENERATED_KIND_LIST is built from GENERATED_KINDS.
  // A person's other dates (Person.dates). Like mealCook it is not in
  // GENERATED_KINDS and renders no Settings row: it shares the birthday's
  // switch, lead time and category, because to the person reading Settings an
  // anniversary reminder is the same thing as a birthday reminder, and a
  // second row to turn on would leave one half of that idea off.
  personDate: {
    kind: 'personDate',
    pausedOnVacation: false,
    enabledKey: 'birthdayTasks',
    label: 'Date reminders',
    onHint: 'A date on a person gets a task a few days before it',
    offHint: 'Dates on people add no tasks',
    icon: 'heart-outline',
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'People',
  },
  mealCook: {
    kind: 'mealCook',
    pausedOnVacation: true,
    enabledKey: 'mealCookTasks',
    label: 'Cook tasks',
    onHint: 'Planning a recipe adds a task to cook it',
    offHint: 'Planning a recipe adds no task',
    icon: 'restaurant-outline',
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    defaultCategory: 'Meal Plan',
  },
  groceryUseUp: {
    kind: 'groceryUseUp',
    pausedOnVacation: true,
    enabledKey: 'groceryUseUpTasks',
    label: 'Use-up tasks for groceries',
    onHint: 'Buying something with a use-by date adds a task to use it up',
    offHint: 'Buying something with a use-by date adds no task',
    icon: 'alarm-outline',
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    defaultCategory: 'Groceries',
  },
  pantryCheck: {
    kind: 'pantryCheck',
    pausedOnVacation: true,
    enabledKey: 'pantryCheckTasks',
    label: 'Pantry checks',
    onHint: 'Adds a task to check whether you still have something once its usual shelf life has passed',
    offHint: 'No task to check whether you still have something',
    icon: 'help-circle-outline',
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    defaultCategory: 'Groceries',
  },
  // Ships off, like pantryCheck above it and for the same reason: it adds a
  // surface rather than replacing one that was already on screen. Its own gate
  // is larger than the drip's, too — MIN_PANTRY_REVIEW_CARDS means a cupboard
  // the app is mostly sure about never raises it at all.
  pantryReview: {
    kind: 'pantryReview',
    pausedOnVacation: true,
    enabledKey: 'pantryReviewTasks',
    label: 'Pantry reviews',
    // "five" is MIN_PANTRY_REVIEW_CARDS (pantryReviewTasks.ts imports this
    // file, so it can't be read from here); change the two together.
    onHint: 'Adds a task to go through the pantry once there are five or more things you might not still have',
    offHint: 'No task to go through the pantry',
    icon: 'albums-outline',
    // Its source id is the day key the offer was raised on, which names a
    // square on the calendar rather than a row anything could be written back
    // to — the position calendarReview and mealPlanNudge are already in, and
    // the reason writeGeneratedOptOut has nothing to write for this kind. What
    // stops a swiped-away row coming straight back is pantryReviewLastDayKey.
    sourced: false,
    notice: false,
    // The deck reads the grocery catalog and checkPantryReviewTasks refuses to
    // run with the area off, so the row has to go with it — the `true` half of
    // this flag's contract.
    kitchen: true,
    // A category of its own, same as pantryCheck and every other generator —
    // see GeneratedKindSpec.categorized. Defaults to the same place
    // pantryCheck files under; sharing pantryCheck's key instead would mean
    // turning this generator on while the drip is off leaves it with nowhere
    // to file — an uncategorized task renders loose at the very top of Today,
    // which is exactly where these must not go.
    categorized: true,
    defaultCategory: 'Groceries',
  },
  leftoverUseUp: {
    kind: 'leftoverUseUp',
    pausedOnVacation: true,
    enabledKey: 'leftoverUseUpTasks',
    label: 'Use-up tasks for leftovers',
    onHint: 'A leftover about to go bad adds a task to use it up',
    offHint: 'A leftover about to go bad adds no task',
    icon: 'file-tray-outline',
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    defaultCategory: 'Leftovers',
  },
  projectReview: {
    kind: 'projectReview',
    pausedOnVacation: true,
    enabledKey: 'projectReviewTasks',
    label: 'Review tasks for quiet projects',
    onHint: 'A project with nothing scheduled adds a task to pick its next one',
    offHint: 'A project with nothing scheduled adds no task',
    icon: 'folder-outline',
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Projects',
  },
  supplyReorder: {
    kind: 'supplyReorder',
    pausedOnVacation: true,
    enabledKey: 'supplyReorderTasks',
    label: 'Reorder tasks for supplies',
    onHint: 'A supply running low adds a task to order more',
    offHint: 'A supply running low adds no task',
    icon: 'cube-outline',
    // The first generator whose source is a *task*. Nothing about the
    // mechanism minds — generatedSourceId is a string and never asked what
    // kind of row it names — but it is the reason writeGeneratedOptOut's case
    // here writes to useTaskStore rather than to one of the other stores.
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Supplies',
  },
  mealShortfall: {
    kind: 'mealShortfall',
    pausedOnVacation: true,
    enabledKey: 'mealShortfallTasks',
    label: 'Shopping tasks for planned meals',
    onHint: 'A meal coming up that you lack ingredients for adds a task to shop',
    offHint: 'A meal coming up that you lack ingredients for adds no task',
    icon: 'cart-outline',
    // Its source is a MealPlanEntry, and the opt-out it writes there
    // (MealPlanEntry.shopTask) is what stops a swiped-away row coming straight
    // back — this is the one generator whose source the user re-plans freely,
    // so the tombstone does more work here than anywhere else.
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    // With the nudge and the meal tasks, for the reason those two share one:
    // planning the week, cooking what you planned and shopping for it are one
    // job to the person reading Today, and a third section would be a
    // distinction only the code makes.
    defaultCategory: 'Meal Plan',
  },
  mealThaw: {
    kind: 'mealThaw',
    pausedOnVacation: true,
    enabledKey: 'mealThawTasks',
    label: 'Freezer reminders for planned meals',
    onHint: 'A meal today or tomorrow that uses something frozen adds a task to take it out of the freezer',
    offHint: 'A meal that uses something frozen adds no task',
    icon: 'snow-outline',
    // Its source is a MealPlanEntry, and the opt-out it writes there
    // (MealPlanEntry.thawTask) is mealShortfall's shopTask shape, for the same
    // tombstone reason: every other way the row goes is the app noticing.
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    // With the other meal-plan generators, for mealShortfall's reason.
    defaultCategory: 'Meal Plan',
  },
  mealLogNudge: {
    kind: 'mealLogNudge',
    pausedOnVacation: true,
    enabledKey: 'mealLogNudgeTasks',
    label: 'Log reminders for planned meals',
    onHint: 'A planned meal with nothing logged by the next day adds a task to log it',
    offHint: 'A planned meal with nothing logged adds no task',
    icon: 'journal-outline',
    // Its source is a MealPlanEntry, and the opt-out it writes there
    // (MealPlanEntry.logMeal) is the same field the completion-time prompt's
    // "Don't ask for this meal" already writes — see mealLogNudgeTasks.ts.
    sourced: true,
    notice: false,
    kitchen: true,
    categorized: true,
    // Beside mealSlot, mealShortfall and mealPlanNudge, for mealShortfall's
    // own reason: reading the four together is how a person meets the meal
    // plan in Settings.
    defaultCategory: 'Meal Plan',
  },
  mealPlanNudge: {
    kind: 'mealPlanNudge',
    pausedOnVacation: true,
    enabledKey: 'mealPlanNudgeEnabled',
    label: 'Plan meals for the week',
    onHint: 'Adds a stack once a week, with a task for each day of that week to plan its meals',
    offHint: 'No weekly task to plan the week’s meals',
    icon: 'calendar-outline',
    sourced: false,
    // A notice: seven rows saying how much of each day is planned, with the
    // Meal Plan screen one tap away on the link. There is nothing to
    // reschedule — next Monday's nudge is next week's own write.
    notice: true,
    kitchen: true,
    // Categorized like the other three now: it was the one generator with
    // nowhere to file its task, so the weekly nudge landed loose at the top of
    // Today however the rest were set up.
    categorized: true,
    defaultCategory: 'Meal Plan',
  },
  calendarReview: {
    kind: 'calendarReview',
    pausedOnVacation: false,
    enabledKey: 'calendarReviewTasks',
    label: 'Review tomorrow’s calendar',
    onHint: 'Adds a task each day to review tomorrow’s events',
    offHint: 'No daily task to review tomorrow’s events',
    icon: 'calendar-clear-outline',
    // Its source id is tomorrow's day key, the same "square on the calendar,
    // not a row" position mealPlanNudge is in — see the type's own note.
    sourced: false,
    // A notice, for the reason the nudge is one: it asks about a day rather
    // than being a piece of work, and it answers itself in the row.
    notice: true,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Calendar Events',
  },
  // A task per event that runs into an on-call stretch — see
  // src/utils/onCallSwapTasks.ts. `eventTask`'s shape: the source is an event in
  // EventKit, so there is no row to stamp an opt-out on, and the shared
  // `eventTaskHandled` record is what keeps a deleted row deleted. Not a notice:
  // finding someone to swap with is real work the person ticks off. It keeps
  // running on vacation for eventTask's reason: the clash is on the calendar
  // already, and a trip is when a swap is hardest to arrange late.
  //
  // On by default, unlike eventTask: the person asked for it with the on-call
  // setting itself, and it writes nothing until an on-call calendar or word is
  // set and an event actually clashes.
  onCallSwap: {
    kind: 'onCallSwap',
    pausedOnVacation: false,
    enabledKey: 'onCallSwapTasks',
    label: 'On-call swap tasks',
    onHint: 'Adds a task to find someone to swap with when an event runs into your on call',
    offHint: 'No task when an event runs into your on call',
    icon: 'swap-horizontal-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Calendar',
  },
  eventDetails: {
    kind: 'eventDetails',
    pausedOnVacation: false,
    enabledKey: 'eventDetailsTasks',
    label: 'Add details to events',
    onHint: 'Offers to add the person and place an event’s title names',
    offHint: 'No task offering to add people and places to events',
    icon: 'person-add-outline',
    // calendarReview's position: its source id is a day key, not a row.
    sourced: false,
    // A notice for calendarReview's reason: it answers itself in the row.
    notice: true,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Calendar Events',
  },
  // The fourteenth, and the first whose "source" is a rule the user wrote
  // rather than something else in the app — see src/utils/weatherTasks.ts.
  // Its source id is a day key and a rule id, the same "square on the
  // calendar, not a row" position calendarReview is in.
  weather: {
    kind: 'weather',
    pausedOnVacation: false,
    enabledKey: 'weatherTasks',
    label: 'Weather-based tasks',
    onHint: "A rule that matches today’s weather adds its task, like sunscreen on a sunny day",
    offHint: 'Weather adds no tasks',
    icon: 'partly-sunny-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Weather',
  },
  // The fifteenth, and the second rule-sourced one — same `${dayKey}#${ruleId}`
  // source id as weather, and writeGeneratedOptOut has nothing to write for it
  // for the same reason. What's different is who decides: weather reads the
  // forecast and applies the rule itself, whereas this one arms iOS with a
  // threshold and is told it was crossed. See src/utils/screenTimeRules.ts.
  screenTime: {
    kind: 'screenTime',
    pausedOnVacation: false,
    enabledKey: 'screenTimeTasks',
    label: 'Screen time tasks',
    onHint: 'A rule adds its task once you have spent that long on the apps you picked',
    offHint: 'Screen time adds no tasks',
    icon: 'phone-portrait-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Screen Time',
  },
  // A rule the user wrote offering coins for blocking apps. `${dayKey}#${ruleId}`
  // like weather and screenTime, and for the same reason it has no source row
  // to stamp an opt-out on. Off by default: it needs Screen Time access and
  // only means anything with Rewards on. See src/utils/blockOfferTasks.ts.
  blockOffer: {
    kind: 'blockOffer',
    pausedOnVacation: false,
    enabledKey: 'blockOfferTasks',
    label: 'Block for coins',
    onHint: 'A rule offers coins each day for blocking its apps for a set time',
    offHint: 'Blocking apps offers no tasks',
    icon: 'lock-closed-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Screen Time',
  },
  // The eighteenth, and the third rule-sourced one. Between its two
  // neighbours: like weather the app holds the reading and decides for itself,
  // and unlike weather the threshold is per rule, because the number *is* the
  // rule (six hours and four hours are two different days). See
  // src/utils/healthRules.ts.
  //
  // It needs a second switch on top of this one, which none of the others do:
  // `healthReadEnabled`, since a generator that fires off Health data cannot
  // run while the app is not allowed to read any. The rules sheet says so
  // rather than leaving somebody with a switch that visibly does nothing.
  //
  // `categorized: true`: the tasks (this kind and the other health-adjacent
  // generators below) file under "Health". The Today readings are in no category
  // (they draw in the Biostats widget, switched by `healthTodayShown`), and
  // "don't show my step count on Today" is not the same instruction as "don't
  // add health tasks", so the two stay separate settings.
  health: {
    kind: 'health',
    pausedOnVacation: false,
    enabledKey: 'healthTasks',
    label: 'Health tasks',
    onHint: 'A rule adds its task on a day your Health reading falls short of it',
    offHint: 'Health adds no tasks',
    icon: 'footsteps-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // The fourth rule the user wrote, and the first cued by text — see
  // src/utils/eventTasks.ts. Structurally it is `weather` with the calendar in
  // place of the forecast, and `writeGeneratedOptOut` has nothing to write for
  // it for the same reason: the source is a rule in settings and an event in
  // EventKit, neither of which is a row a decline could be stamped on.
  //
  // `pausedOnVacation: false`, with the same test the doc's own rule sets: a
  // generator pauses when it *invents* something to do, and keeps running when
  // it reacts to something that is happening anyway. An event on the calendar
  // is the second kind, and pausing would take the feature away at exactly the
  // moment a lead-time rule earns its keep — the flight this is about is
  // usually the flight the vacation starts with.
  //
  // Ships off, like every generator that adds a surface rather than replacing
  // one already on screen.
  eventTask: {
    kind: 'eventTask',
    pausedOnVacation: false,
    enabledKey: 'eventTasks',
    label: 'Calendar event tasks',
    onHint: 'A rule adds its task when an event on your calendar matches it',
    offHint: 'Calendar events add no tasks',
    icon: 'calendar-number-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Calendar',
  },
  // "Leave for X" ahead of an event with a location — see
  // src/utils/travelTasks.ts. `writeGeneratedOptOut` has nothing to write for
  // it, for eventTask's reason: the source is an event in EventKit, and the
  // handled record is what keeps a deleted row deleted.
  //
  // A notice, unlike eventTask: the row is pinned to a moment, so a reschedule,
  // a duplicate or an edit has nothing to mean. "Leave for the dentist" moved to
  // Thursday is not a thing. Its reminder and title are the event's and the
  // lead's, and both are rewritten on every sweep.
  //
  // `pausedOnVacation: false`: an event on the calendar is happening anyway,
  // and the trip a vacation starts with is exactly one worth leaving on time
  // for. Ships off, because it adds a surface rather than replacing one.
  travel: {
    kind: 'travel',
    pausedOnVacation: false,
    enabledKey: 'travelTasks',
    label: 'Leave-by reminders',
    onHint: 'An event with a location adds a task to leave, with a reminder at the time to go',
    offHint: 'Events with a location add no tasks',
    icon: 'walk-outline',
    sourced: false,
    notice: true,
    pinnableNotice: true,
    kitchen: false,
    categorized: true,
    // Its own section, not the calendar's: a leave-by row is a notice with
    // nothing to reschedule or complete in the usual sense, and mixed in with
    // event tasks it reads as one more thing to do.
    defaultCategory: 'Leave By',
  },
  // An event early tomorrow becomes "Wake up at 6:20", pointing at the device's
  // alarms. See src/utils/wakeUpTasks.ts. Calendar events happen on vacation
  // too, so it keeps running, for travel's reason, and ships off for the same
  // one: it adds a surface rather than replacing one.
  wakeUp: {
    kind: 'wakeUp',
    pausedOnVacation: false,
    enabledKey: 'wakeUpTasks',
    label: 'Wake-up alarm',
    onHint: 'When tomorrow starts earlier than usual, adds a task with the time to get up, and sets that alarm',
    offHint: 'No task or alarm for an early start',
    icon: 'alarm-outline',
    sourced: false,
    notice: true,
    pinnableNotice: true,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Leave By',
  },
  // Ships off, like pantryCheck, mealShortfall and birthdayGift, and for the
  // reason all three do: it adds a surface nobody had rather than replacing one
  // that was already on screen. There is no recorded intent it could point at
  // either — nobody has a mood log until they start one.
  moodLog: {
    kind: 'moodLog',
    pausedOnVacation: false,
    enabledKey: 'moodLogTasks',
    label: 'Daily mood check-in',
    onHint: 'Adds one task a day to log how you’re feeling',
    offHint: 'No daily task to log how you’re feeling',
    icon: 'happy-outline',
    // Its source id is the day key it asks about (or, with moodLogTimeSegments
    // configured, the day and the segment together — see moodLogSourceId),
    // which names a square on the calendar rather than a row anything could be
    // written back to — the same position calendarReview is in, and the reason
    // writeGeneratedOptOut has nothing to write for it. What stops a
    // swiped-away one coming back is moodLogLastDayKey.
    sourced: false,
    // Not a notice, unlike calendarReview beside it. Logging is the work rather
    // than something the app is telling you, and pushing the check-in to the
    // evening is the single most obvious thing anybody would do to this row —
    // which is exactly the control a notice drops.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Off for the reasons above and one of its own: this is the only generator
  // that fires on a trend in the user's own answers, so the person it lands on
  // is by construction having a bad week. Opting in is the whole permission it
  // has. See src/utils/moodTasks.ts for the three rules holding it in place.
  moodNudge: {
    kind: 'moodNudge',
    pausedOnVacation: false,
    enabledKey: 'moodNudgeTasks',
    label: 'Nudge after low days',
    onHint: 'Adds a task to plan something you enjoy after a run of low-mood days',
    offHint: 'A run of low-mood days adds no task',
    icon: 'sunny-outline',
    // The day key the nudge was raised on — same square-on-the-calendar
    // position as moodLog above it.
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off, like pantryReview: it adds a surface rather than replacing one.
  // One row per Backfill pool, so a pool with a small queue never raises one.
  backfill: {
    kind: 'backfill',
    pausedOnVacation: true,
    enabledKey: 'backfillTasks',
    label: 'Fill in missing details',
    onHint: 'Adds a task to fill in details once a Backfill area has a lot waiting',
    offHint: 'No task for a large Backfill backlog',
    icon: 'albums-outline',
    // Its source id is the pool's name, which names a queue rather than a row
    // anything could be written back to, so writeGeneratedOptOut has nothing to
    // write for it. What stops a swiped-away row coming straight back is
    // backfillLastDayKeys.
    sourced: false,
    notice: false,
    // Mixed: the item and recipe pools belong to the kitchen area, but the
    // task, category, project and people pools do not. The pass skips the
    // kitchen pools itself when the area is off, so the generator stays visible.
    kitchen: false,
    categorized: true,
    defaultCategory: 'Personal',
  },
  // Ships off, like every generator that adds a surface rather than replacing
  // one already on screen. It has a second gate of its own besides — the
  // project it points at has to be nominated (Project.weekendSource, off on
  // everybody) — but that one only decides whether the row can *suggest*
  // anything, not whether it appears, so the setting is the real permission.
  weekendNudge: {
    kind: 'weekendNudge',
    pausedOnVacation: true,
    enabledKey: 'weekendNudgeTasks',
    label: 'Nudge for an empty weekend',
    onHint: 'Adds a task before a weekend that has nothing scheduled on it',
    offHint: 'An empty weekend adds no task',
    icon: 'sunny-outline',
    // Its source id is the weekend's Saturday day key — a square on the
    // calendar rather than a row anything could be written back to, the same
    // position calendarReview and moodNudge are in, and the reason
    // writeGeneratedOptOut has nothing to write for it. What stops a
    // swiped-away row coming straight back is weekendNudgeLastWeekendKey.
    sourced: false,
    // Not a notice, unlike calendarReview. There is something to decide about
    // this row — it is an offer to go and plan something, and pushing it from
    // Thursday to Friday is an ordinary thing to want to do with it.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Personal',
  },
  // Ships off, like every generator that adds a surface rather than replacing
  // one already on screen, and with a second gate underneath it that this
  // switch alone can't satisfy: reading and writing Health are both required,
  // because the pass needs the read to know whether to ask and the sheet needs
  // the write to record the answer. So the settings row is the permission and
  // `checkWeighInTasks` is what refuses when the two Health switches aren't
  // there to back it.
  weighIn: {
    kind: 'weighIn',
    // Paused on vacation, unlike moodLog beside it. A mood log is a personal
    // record that a week away is exactly the interesting part of; being asked
    // to find a set of scales in a hotel is a chore, and the whole point of
    // vacation mode is that chores stand down.
    pausedOnVacation: true,
    enabledKey: 'weighInTasks',
    label: 'Ask for a weigh-in',
    onHint: 'Adds a task when nothing has been recorded for a while',
    offHint: 'No task when nothing has been recorded',
    icon: 'scale-outline',
    // Its source id is the day key the request was raised on — a square on the
    // calendar rather than a row anything could be written back to, the same
    // position moodLog is in. What stops a swiped-away one coming straight back
    // is weighInLastDayKey for the rest of that day, and the settings stamp
    // writeGeneratedOptOut writes for it (weighInDeclinedDayKey) for the rest
    // of the window after.
    sourced: false,
    // Not a notice, for moodLog's reason: recording the weight is the work
    // rather than something the app is telling you, and moving the request to
    // tomorrow morning is the obvious thing to want to do with it.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // weighIn's sibling and the same shape in every field: ships off, needs both
  // Health switches (checkBloodPressureTasks is what refuses without them),
  // and stands down on vacation.
  bloodPressureLog: {
    kind: 'bloodPressureLog',
    pausedOnVacation: true,
    enabledKey: 'bloodPressureTasks',
    label: 'Ask for a blood pressure reading',
    onHint: 'Adds a task when nothing has been recorded for a while',
    offHint: 'No task when nothing has been recorded',
    icon: 'pulse-outline',
    // Day-keyed with no source row, weighIn's position. bloodPressureLastDayKey
    // covers the rest of the day and bloodPressureDeclinedDayKey the rest of
    // the window after a delete.
    sourced: false,
    // Not a notice: recording the reading is the work, as it is for a weight.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off, like every generator that adds a surface. It only ever follows a
  // water task that has already been completed for the day, so it can't pile
  // up: at most one a day, and a completed or deleted one blocks the next.
  waterShortfall: {
    kind: 'waterShortfall',
    // Work the app invents, so it stands down on vacation like the rest.
    pausedOnVacation: true,
    enabledKey: 'waterShortfallTasks',
    label: 'Add a task for water still owed',
    onHint: 'Adds a task for the water left to reach a raised target once the daily water task is done',
    offHint: 'A raised water target adds no task after the daily one is done',
    icon: 'water-outline',
    // Its source id is the day key it was raised on, the same position weighIn
    // is in. waterShortfallDeclinedDayKey is what stops a deleted one coming
    // straight back the same day.
    sourced: false,
    // Not a notice: drinking the water is the work, and completing the row logs
    // it, the same as the daily task would.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off, like every generator that adds a surface. At most one a day, and
  // a completed or deleted one blocks the next, so it can't pile up.
  snackNudge: {
    kind: 'snackNudge',
    // Work the app invents, so it stands down on vacation like the rest.
    pausedOnVacation: true,
    enabledKey: 'snackNudgeTasks',
    label: 'Suggest a snack',
    onHint: 'Adds a task in the afternoon when the food log is low against the calorie target',
    offHint: 'No task when the food log is low on calories',
    icon: 'nutrition-outline',
    // Its source id is the day key it was raised on, waterShortfall's position.
    // snackNudgeDeclinedDayKey is what stops a deleted one coming straight back
    // the same day.
    sourced: false,
    // Not a notice: eating the snack is the decision, and logging it removes the
    // task, so it is something to act on rather than something to tick.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off, like every generator that adds a surface. At most one a day, and
  // a completed or deleted one blocks the next, snackNudge's rule.
  produceNudge: {
    kind: 'produceNudge',
    pausedOnVacation: true,
    enabledKey: 'produceNudgeTasks',
    label: 'Suggest vegetables or fruit',
    onHint: 'Adds a task in the evening when the food log is under your produce servings goal',
    offHint: 'No task when the food log is low on vegetables and fruit',
    icon: 'leaf-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off. At most one a week; a completed or deleted one blocks the next.
  produceFloor: {
    kind: 'produceFloor',
    pausedOnVacation: true,
    enabledKey: 'produceFloorTasks',
    label: 'Restock vegetables and fruit',
    onHint: 'Adds a weekly task when the pantry lists fewer vegetables and fruit than you set',
    offHint: 'No task to restock vegetables and fruit',
    icon: 'basket-outline',
    sourced: false,
    notice: false,
    kitchen: true,
    categorized: true,
    defaultCategory: 'Groceries',
  },
  // Ships off: Stay under limits are opt-in, and so is being told about one.
  limitWarning: {
    kind: 'limitWarning',
    // Hidden on vacation with its streak held, like any "don't do" task marked
    // to pause, and the pass logs no slips meanwhile.
    pausedOnVacation: true,
    enabledKey: 'limitWarningTasks',
    label: 'Stay under limits as tasks',
    onHint: 'Adds a daily “don’t do” task for each Stay under limit, and logs a slip when the food log goes past it',
    offHint: 'No task for Stay under limits',
    icon: 'nutrition-outline',
    // Keyed by the nutrient; limitWarningDeclined is what keeps a deleted one
    // from coming back until the nutrient is set to Stay under again.
    sourced: true,
    // Not a notice: it is a habit with a streak, a slip allowance and a penalty
    // a person may want to set, so the editor stays reachable.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off, like the Stay under one it mirrors.
  goalTarget: {
    kind: 'goalTarget',
    pausedOnVacation: true,
    enabledKey: 'goalTargetTasks',
    label: 'Aim for goals as tasks',
    onHint: 'Adds a task each day for each nutrient goal, checked off when the food log reaches it',
    offHint: 'No task for nutrient goals',
    icon: 'trending-up-outline',
    // Keyed by the nutrient and the day; goalTargetDeclined is what keeps a
    // deleted or switched-off one from coming back.
    sourced: true,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  // Ships off; giving a saved event a booking interval (Settings › Calendar ›
  // Saved events) is what turns it on, since that is already the opt-in.
  bookEvent: {
    kind: 'bookEvent',
    // Booking is work the app is reminding you of, so it waits out vacation.
    pausedOnVacation: true,
    enabledKey: 'bookEventTasks',
    label: 'Book favorite events',
    onHint: 'Adds a task to book a favorite event when its interval is nearly up',
    offHint: 'No task to book a favorite event',
    icon: 'calendar-number-outline',
    // A saved event lives in a setting, not a row, like eventTask's rules.
    sourced: false,
    // Something to do (make the call), not something to acknowledge.
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Personal',
  },
  // Ships off, like moodLog: it adds a surface nobody had. Day-keyed with no
  // source row (the sourceId carries the segment, as moodLog's does), so a
  // swiped-away one is kept away by journalLogLastDayKey.
  journalLog: {
    kind: 'journalLog',
    pausedOnVacation: false,
    enabledKey: 'journalLogTasks',
    label: 'Journal reminder',
    onHint: 'Adds a task to write in your journal',
    offHint: 'No task to write in your journal',
    icon: 'book-outline',
    sourced: false,
    // Writing is the work, and moving it to the evening is the obvious edit,
    // so not a notice (moodLog's reasoning).
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Personal',
  },
  // Off, once a day, and not held to a part of the day: whenever you first
  // look at your list is close enough to waking. dreamLogLastDayKey keeps a
  // swiped-away one away.
  dreamLog: {
    kind: 'dreamLog',
    pausedOnVacation: false,
    enabledKey: 'dreamLogTasks',
    label: 'Dream reminder',
    onHint: 'Adds a task each day to write down a dream',
    offHint: 'No task to write down a dream',
    icon: 'cloudy-night-outline',
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Personal',
  },
  wanikani: {
    kind: 'wanikani',
    // Reviews and lessons are work, so it stands down: "sunscreen, not work".
    // WaniKani has its own vacation mode for the queue itself.
    pausedOnVacation: true,
    enabledKey: 'wanikaniTasks',
    label: 'WaniKani reviews',
    onHint: 'Adds a task when reviews are waiting on WaniKani',
    offHint: 'WaniKani adds no tasks',
    icon: 'language-outline',
    // Its source id names a wave of reviews or a day of lessons, not a row.
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Study',
  },
  franki: {
    kind: 'franki',
    // Studying is work, so it stands down, the way WaniKani's reviews do.
    // Anki keeps the cards due; the first read after the trip picks them up.
    pausedOnVacation: true,
    enabledKey: 'frankiTasks',
    label: 'Franki flashcards',
    onHint: 'Adds a task for the cards due in Franki each day, and one to read in Read & Listen',
    offHint: 'Franki adds no tasks',
    icon: 'albums-outline',
    // Its source id names a wave of reviews or a day, not a row.
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Study',
  },
  // Ships off, like every generator that adds work for a want nobody has
  // stated yet. Turning it on is one tap, and it still does nothing for a
  // symptom until the person gives that symptom a see-a-doctor-by date or a
  // start date: every date it uses is theirs.
  symptomWatch: {
    kind: 'symptomWatch',
    // A doctor's visit is not work to be put off for a trip, and the day the
    // person set for it does not move because vacation mode is on.
    pausedOnVacation: false,
    enabledKey: 'symptomTasks',
    label: 'Symptom reminders',
    onHint: 'A symptom with a see-a-doctor-by date gets a task that day and the day before, and a check-in every 3 days until then',
    offHint: 'Symptoms add no tasks',
    icon: 'medkit-outline',
    // Its source id names a symptom and a part, not a row anything could be
    // written back to.
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Health',
  },
  recordmendations: {
    kind: 'recordmendations',
    // Listening is a want, not work, but an album waiting on a trip is not
    // owed: it stands down, and the first read after the trip picks up.
    pausedOnVacation: true,
    enabledKey: 'recordmendationsTasks',
    label: 'Recordmendations',
    onHint: 'Adds a task to listen to the album that arrives each day, and one when a pick is yours to line up',
    offHint: 'Recordmendations adds no tasks',
    icon: 'disc-outline',
    // Its source id names a day and a group, not a row.
    sourced: false,
    notice: false,
    kitchen: false,
    categorized: true,
    defaultCategory: 'Personal',
  },
};

/** The registry in the order Settings lists it. */
export const GENERATED_KIND_LIST: readonly GeneratedKindSpec[] =
  GENERATED_KINDS.map(k => GENERATED_KIND_SPECS[k]);

/**
 * The generators Settings would list right now — the whole registry, less the
 * kitchen's when the area is switched off.
 *
 * The one place that answer is written. Settings' section renders from it and
 * the index row's summary counts it, so the group's "4 of 12 on" can't disagree
 * with the rows behind it.
 */
export function listedGeneratedKinds(kitchenEnabled: boolean): readonly GeneratedKindSpec[] {
  return GENERATED_KIND_LIST.filter(spec => kitchenEnabled || !spec.kitchen);
}

/**
 * How many of the generators on offer are switched on, and how many there are.
 *
 * Takes the flags rather than reaching for the settings store, so this module
 * stays pure — it is imported by `settingsIndex.ts`, which Jest loads without
 * `expo-sqlite`.
 */
export function generatedTaskCounts(
  flags: Record<GeneratedEnabledKey, boolean>,
  kitchenEnabled: boolean,
): { on: number; total: number } {
  const listed = listedGeneratedKinds(kitchenEnabled);
  return {
    on: listed.filter(spec => flags[spec.enabledKey]).length,
    total: listed.length,
  };
}

/**
 * Whether a piece of the Automations screen matches what was typed in its
 * search field. Every word has to appear somewhere in the text (case blind),
 * so "meal task" finds Meal tasks and "weather sunscreen" needs both. A blank
 * query matches everything.
 */
export function matchesAutomationQuery(query: string, ...texts: string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = texts.join(' ').toLowerCase();
  return words.every(w => haystack.includes(w));
}

/**
 * The Automations screen's subtitle, from `generatedTaskCounts`.
 *
 * A count rather than a list of names: two dozen generators won't fit on a
 * line, and "how much of this is the app writing for me" is the question the
 * screen exists to answer. The total shrinks with the kitchen exactly as the
 * rows under it do, since both come off the same listing.
 */
export function describeGeneratedCounts({ on, total }: { on: number; total: number }): string {
  return on === 0 ? `None on. ${total} available` : `${on} of ${total} on`;
}

/**
 * The three-input opt-out, written once instead of three times.
 *
 * Every sourced generator answers "should this source have a task" the same
 * way, and each used to say so in its own header:
 *
 * 1. **An explicit per-source answer always wins**, in both directions. `true`
 *    spawns a task with the setting off ("I do want reminding about this one"),
 *    `false` suppresses it with the setting on — and `false` is what *deleting
 *    the task* records, which is why an explicit no has to outrank the setting
 *    rather than be re-decided on the next reconcile. A staple bought every
 *    week can be told once and stays told.
 * 2. **Otherwise the global setting decides**, and
 * 3. **only for a source that qualifies** — recipe-backed, carrying a use-by
 *    date, close enough to going off. That predicate is the part that genuinely
 *    differs per generator, so it arrives as a boolean the caller computed.
 *
 * `explicit` is a tri-state and `undefined` counts as `null`: rows that predate
 * a generator's column read back as undefined rather than null, and "the
 * setting decides" is the right answer for both.
 */
/**
 * The switches a generator's on/off answer depends on: its own key, plus the
 * two source reads that outrank one.
 */
export type GeneratedEnabledFlags =
  Record<GeneratedEnabledKey, boolean>
  & { healthReadEnabled: boolean; healthWriteEnabled: boolean; calendarReadEnabled: boolean; writingEnabled: boolean };

/**
 * The generators whose pass refuses to run while "Read my calendar" is off,
 * and so whose switch must read off with it (`generatorSwitchedOn`) and say
 * why when tapped (Settings' `blockedBy`). One list for both because the two
 * were hand-written apart, and eventTask was missing from each.
 * `generatedTasks.test.ts` reads `useTaskStore.ts` and fails if a pass gains
 * or loses that refusal without this list following.
 */
export const CALENDAR_READ_KINDS: readonly GeneratedKind[] = ['calendarReview', 'eventDetails', 'eventTask', 'onCallSwap', 'travel', 'wakeUp'];

/**
 * The generators that ask for something written in the Writing area, and so
 * stand down while its switch (`writingEnabled`, Feature areas) is off: a
 * reminder to open a screen the menu no longer offers. `checkJournalTasks`
 * refuses to run for them, and their switches read off and say why.
 */
export const WRITING_KINDS: readonly GeneratedKind[] = ['journalLog', 'dreamLog'];

/**
 * What a generator needs turned on before its own switch can mean anything,
 * or null for the rest, which need nothing: the read `generatorSwitchedOn`
 * refuses to show it on without. `entryId` is that setting's own row.
 * Settings' Automations rows and a screen's gear sheet both ask, so the two
 * name the same prerequisite.
 */
export function generatorBlockedBy(
  kind: GeneratedKind,
  flags: GeneratedEnabledFlags,
): { setting: string; entryId: string } | null {
  if (kind === 'health' && !flags.healthReadEnabled) {
    return { setting: 'Read Apple Health', entryId: 'healthRead' };
  }
  if (CALENDAR_READ_KINDS.includes(kind) && !flags.calendarReadEnabled) {
    return { setting: 'Read my calendar', entryId: 'calendarRead' };
  }
  if (WRITING_KINDS.includes(kind) && !flags.writingEnabled) {
    return { setting: 'Writing', entryId: 'writingEnabled' };
  }
  // The weigh-in needs both Health switches — see generatorSwitchedOn.
  if (kind === 'weighIn' && !flags.healthReadEnabled) {
    return { setting: 'Read Apple Health', entryId: 'healthRead' };
  }
  if (kind === 'weighIn' && !flags.healthWriteEnabled) {
    return { setting: 'Log to Health', entryId: 'healthWrite' };
  }
  if (kind === 'bloodPressureLog' && !flags.healthReadEnabled) {
    return { setting: 'Read Apple Health', entryId: 'healthRead' };
  }
  if (kind === 'bloodPressureLog' && !flags.healthWriteEnabled) {
    return { setting: 'Log to Health', entryId: 'healthWrite' };
  }
  return null;
}

/**
 * Whether this generator is switched on, counting the read it depends on.
 *
 * Five of them need the app to be allowed into a source before their own key
 * can mean anything, and a row reading "on" over a closed read lies about itself.
 * `health` had that second gate and `calendarReview` did not, in *both* places
 * this question was being answered independently (Settings' own row and
 * `useCategoryStore`) — so this is the one answer all of them ask, rather than
 * a third copy for the settings-search index to drift from as well.
 */
export function generatorSwitchedOn(kind: GeneratedKind, flags: GeneratedEnabledFlags): boolean {
  if (!flags[GENERATED_KIND_SPECS[kind].enabledKey]) return false;
  if (kind === 'health') return flags.healthReadEnabled;
  if (CALENDAR_READ_KINDS.includes(kind)) return flags.calendarReadEnabled;
  if (WRITING_KINDS.includes(kind)) return flags.writingEnabled;
  // Both Health switches, the same pair `checkWeighInTasks` refuses to run
  // without: the read to see whether a weight is already in, the write because
  // the weight is recorded there. With either off the row read "on" and the
  // task never came.
  if (kind === 'weighIn' || kind === 'bloodPressureLog') return flags.healthReadEnabled && flags.healthWriteEnabled;
  return true;
}

/**
 * The generator a delete can offer to turn off for this task, or null when
 * there is nothing to offer.
 *
 * Null for a task nobody generated, and for a generator that is already off or
 * has no working switch (`generatorSwitchedOn` is false while its Health or
 * calendar read is shut), since turning off something already off would say it
 * did something. A `notice` row is excluded as well: it has no delete to hang
 * the offer on, and its kind is the one thing it exists to say.
 */
export function stoppableGenerator(
  task: Pick<Task, 'generatedKind'>,
  flags: GeneratedEnabledFlags,
): GeneratedKindSpec | null {
  const kind = task.generatedKind;
  if (!kind) return null;
  const spec = GENERATED_KIND_SPECS[kind];
  if (!spec || spec.notice) return null;
  return generatorSwitchedOn(kind, flags) ? spec : null;
}

/**
 * Whether this generator should stand down right now — see
 * `GeneratedKindSpec.pausedOnVacation`.
 *
 * Pure and parameterised rather than reading the settings store, like
 * everything else in this module: the passes hold the store, this holds the
 * rule.
 */
export function generatorPausedForVacation(kind: GeneratedKind, vacationMode: boolean): boolean {
  return vacationMode && GENERATED_KIND_SPECS[kind].pausedOnVacation;
}

export function wantsGeneratedTask(
  explicit: boolean | null | undefined,
  enabled: boolean,
  qualifies: boolean
): boolean {
  if (explicit !== null && explicit !== undefined) return explicit;
  return enabled && qualifies;
}

/** A task generated by `kind` from `sourceId`, live or not. */
function isFrom(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>, kind: GeneratedKind, sourceId: string | null): boolean {
  return task.generatedKind === kind && task.generatedSourceId === sourceId;
}

/**
 * This source's live generated task, if it has one — the lookup all four
 * generators had their own copy of.
 *
 * "Live" is incomplete and unarchived, and both exclusions matter: a completed
 * task records something that was done, and turning a generator off is not a
 * claim it wasn't; archiving is this app's other explicit "I've dealt with
 * this" (see `archiveTask`). So a reconcile that no longer wants a task deletes
 * only what's still sitting there.
 */
export function liveGeneratedTask<T extends Pick<Task, 'generatedKind' | 'generatedSourceId' | 'completed' | 'archived'>>(
  tasks: readonly T[],
  kind: GeneratedKind,
  sourceId: string | null = null
): T | undefined {
  return tasks.find(t => isFrom(t, kind, sourceId) && !t.completed && !t.archived);
}

/**
 * Every live task of a kind, whatever source each came from.
 *
 * The peer of `liveGeneratedTask` for a generator that writes a *set* at once
 * rather than one task per source decided one at a time. The meal-plan nudge
 * is the only one: it lays down a task per day of the week it's asking about,
 * so "is last week's nudge still sitting there" can't be asked about any one
 * source id, and asking `liveGeneratedTask` would quietly match on
 * `sourceId === null` — true of no nudge task since the day keys arrived, and
 * so an answer of "no" every single week.
 *
 * Order follows `tasks`, which is the store's own order, so a caller that
 * renders or reconciles the set gets it the way the list already reads.
 */
export function liveGeneratedTasksOfKind<T extends Pick<Task, 'generatedKind' | 'completed' | 'archived'>>(
  tasks: readonly T[],
  kind: GeneratedKind
): T[] {
  return tasks.filter(t => t.generatedKind === kind && !t.completed && !t.archived);
}

/**
 * Whether this source has *any* task on record, live or finished.
 *
 * The wider question, and only the generators whose source is one planned meal
 * ask it (`blocksOnFinished`: mealShortfall, mealThaw, mealLogNudge, and the
 * meal slot reading it directly) — deliberately. A meal is one event, so a
 * completed task about Tuesday's chilli means the thing happened and a second
 * task for the same entry would be an invention. A grocery item and a
 * leftover are the opposite: a catalog row is bought again and again, and last
 * month's ticked-off "Use up spinach" says nothing about the bag bought this
 * afternoon. Reading the wide set there would mean a staple got exactly one
 * use-up task, ever.
 *
 * Which question a generator asks is therefore part of what the generator
 * *means*, not a detail to unify — see `blocksOnFinished` in
 * `reconcileGeneratedTask`.
 */
export function hasAnyGeneratedTask(
  tasks: readonly Pick<Task, 'generatedKind' | 'generatedSourceId'>[],
  kind: GeneratedKind,
  sourceId: string | null = null
): boolean {
  return tasks.some(t => isFrom(t, kind, sourceId));
}

/**
 * How many tasks — live or finished — this exact (kind, source) pair has
 * ever produced. The disambiguator `spawnSeed.generated` needs: two devices
 * independently creating "the same" generated task before they've synced
 * must compute the same id, but a source that's earned a task before and
 * earns another later (a staple bought again) must not collide with the
 * finished row already sitting in the Logbook. Counting what already exists
 * gives both devices the same next index without either having to have seen
 * the other's copy.
 */
export function generatedTaskCountOf(
  tasks: readonly Pick<Task, 'generatedKind' | 'generatedSourceId'>[],
  kind: GeneratedKind,
  sourceId: string | null = null
): number {
  return tasks.filter(t => isFrom(t, kind, sourceId)).length;
}

/**
 * The derived id for this source's next generated task: the index
 * `generatedTaskCountOf` gives, moved past any id this device has already
 * used, whether its row is still here or was deleted.
 *
 * The count alone drifts once the completed-task purge runs on one device
 * before its deletions reach the other. The device that purged counts fewer
 * rows, derives an index the other device spent long ago, and the two write
 * different ids for one task: a duplicate once they sync, and on the purging
 * device an id whose tombstone is still on record. Skipping ids that are
 * present or tombstoned lands both on the same index: the purged rows'
 * tombstones stand in for the rows on the one device, and the rows themselves
 * on the other. Once the tombstones are pruned, the rows have gone everywhere,
 * so reusing an index is a fresh row, not a collision.
 *
 * Not for a generator that reads a tombstone on its own index as "the person
 * deleted this, don't write it again" (`blocksOnDeleted`): skipping past it
 * would write the task again under the next index. Those generators' sources
 * are one-off (a day, an event), so the purge can't move their count.
 */
export function nextGeneratedTaskId(
  tasks: readonly Pick<Task, 'id' | 'generatedKind' | 'generatedSourceId'>[],
  kind: GeneratedKind,
  sourceId: string,
  wasDeleted: (id: string) => boolean,
): string {
  const ids = new Set<string>();
  for (const t of tasks) if (isFrom(t, kind, sourceId)) ids.add(t.id);
  let index = ids.size;
  let id = derivedId(spawnSeed.generated(kind, sourceId, index));
  while (ids.has(id) || wasDeleted(id)) {
    index += 1;
    id = derivedId(spawnSeed.generated(kind, sourceId, index));
  }
  return id;
}

/**
 * The later of a device-local "last offered" day key and the newest day a
 * synced row of this kind says it was offered.
 *
 * The marks behind a cadence (`pantryReviewLastDayKey`, `backfillLastDayKeys`,
 * `moodNudgeLastDayKey`) stay on the device, so a second device would start its
 * own count and raise its own offer. The rows themselves sync, live or
 * finished, and each one is evidence of a day the offer was made. `dayKeyOf`
 * says which day a row stands for, or null for one that says nothing (another
 * pool's, or a value that isn't a day key). Day keys sort as text.
 */
export function latestOfferedDayKey(
  local: string | null | undefined,
  tasks: readonly Task[],
  kind: GeneratedKind,
  dayKeyOf: (task: Task) => string | null
): string | null {
  let best = local && DAY_KEY.test(local) ? local : null;
  for (const t of tasks) {
    if (t.generatedKind !== kind) continue;
    const key = dayKeyOf(t);
    if (key !== null && DAY_KEY.test(key) && (best === null || key > best)) best = key;
  }
  return best;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The source row this task was generated from, but only if it came from the
 * generator asked about — null for every other task.
 *
 * The narrow read a caller wants when it's about to *act* on the source: the
 * cook-task/meal-plan loop reaches for the entry a completion should mark
 * cooked, and handing it a leftover's id because both live in the same column
 * now would be the failure the separate columns made impossible. Every read of
 * `generatedSourceId` that means one particular kind goes through this.
 */
export function generatedSourceOf(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'>,
  kind: GeneratedKind
): string | null {
  return task.generatedKind === kind ? task.generatedSourceId : null;
}

/**
 * The id of the task a person most recently completed for this generated
 * source, or null when there isn't one.
 *
 * Read by the use-up prompt to find the completion whose coins it takes back
 * when the answer is "threw it out": the task is the only thing that earned,
 * and the prompt only knows the item or leftover it was about. A miss and a
 * completion somebody else did earned nothing, so neither is a candidate.
 */
export function latestCompletedTaskIdFor(
  tasks: readonly Pick<Task, 'id' | 'generatedKind' | 'generatedSourceId' | 'completed' | 'completedAt' | 'missedAt' | 'doneByOtherAt'>[],
  kind: GeneratedKind,
  sourceId: string
): string | null {
  let best: { id: string; at: string } | null = null;
  for (const t of tasks) {
    if (!t.completed || t.missedAt || t.doneByOtherAt) continue;
    if (generatedSourceOf(t, kind) !== sourceId) continue;
    const at = t.completedAt ?? '';
    if (!best || at > best.at) best = { id: t.id, at };
  }
  return best ? best.id : null;
}

/**
 * The fields that mark a task as generated, for a draft.
 *
 * Spread into a draft rather than set field by field so a generator can't
 * accidentally stamp a kind without a source, or the reverse.
 *
 * **A kind that pauses on vacation also stamps `vacationPause: true`**, for
 * the same reason: every generator's draft goes through here, so none can
 * forget it. The pass-level gate only stops *new* rows, and several of these
 * write days ahead (a week of meal rows), so without the stamp a row written
 * before a trip sat on Today for the whole of it. With it the row hides while
 * vacation mode is on and comes back when it ends, the way any task set to
 * pause on vacation does, and the user can still switch it off on one row. A
 * kind that keeps running on vacation gets no key at all rather than `false`,
 * so a draft's own default is left alone. `mealPlanNudge` overrides it after
 * the spread when `mealPlanNudgeIgnoresVacation` is on, since those rows are
 * written during a trip on purpose.
 */
export function generatedBy(
  kind: GeneratedKind,
  sourceId: string | null = null
): { generatedKind: GeneratedKind; generatedSourceId: string | null; vacationPause?: true } {
  return GENERATED_KIND_SPECS[kind].pausedOnVacation
    ? { generatedKind: kind, generatedSourceId: sourceId, vacationPause: true }
    : { generatedKind: kind, generatedSourceId: sourceId };
}

/**
 * Whether this row is a notice rather than a task to manage — see
 * `GeneratedKindSpec.notice` for what that means and which kinds are one.
 *
 * A hand-made task answers false off the null check, which is nearly every
 * row this is asked about.
 */
export function isNoticeTask(task: Pick<Task, 'generatedKind'>): boolean {
  return task.generatedKind !== null && GENERATED_KIND_SPECS[task.generatedKind].notice;
}

/**
 * Whether the Calendar screen and the widget's calendar draw this task. The
 * WaniKani prompts are a to-do nudge with a fetched time, not a plan for the
 * day, so they stay on Today and out of the week grid and its counts.
 */
export function showsOnCalendar(task: Pick<Task, 'generatedKind'>): boolean {
  return task.generatedKind !== 'wanikani';
}

/**
 * Whether the pin control is offered on this row: every task that isn't a
 * notice, plus the notices that opt back in (`pinnableNotice`).
 */
export function canPinTask(task: Pick<Task, 'generatedKind'>): boolean {
  if (task.generatedKind === null) return true;
  const spec = GENERATED_KIND_SPECS[task.generatedKind];
  return !spec.notice || spec.pinnableNotice === true;
}

/**
 * The generators whose tasks come from a list of rules the user wrote. Their
 * Automations section is mostly that list, so a row about one opens at it
 * rather than at the on/off switch above it.
 */
const RULE_LIST_ENTRY_IDS: Partial<Record<GeneratedKind, string>> = {
  weather: 'weatherRules',
  screenTime: 'screenTimeRules',
  health: 'healthRules',
  eventTask: 'eventRules',
};

/**
 * The Settings entry a generated task's "where is this defined" button opens:
 * the generator's own row on the Automations screen, or its rule list for the
 * four that have one.
 *
 * `mealCook` is retired and folded into `mealSlot`, so it has no entry of its
 * own; rows written before the fold still carry it and open the meal tasks row.
 * `personDate` has none either, and opens the birthday row whose switch it shares.
 * Pure, so the test can check every kind in the registry resolves to a real
 * entry (`settingsEntryTarget`) and a new generator can't ship with a dead button.
 */
export function automationEntryIdFor(kind: GeneratedKind): string {
  if (kind === 'mealCook') return 'gen:mealSlot';
  // Shares the birthday row's switch, so it opens there.
  if (kind === 'personDate') return 'gen:birthday';
  return RULE_LIST_ENTRY_IDS[kind] ?? `gen:${kind}`;
}

/**
 * Whether `kind` draws from the shared "use up" daily cap (#1675).
 *
 * Grocery and leftover use-up tasks are two independent producers of what a
 * person reads as one kind of nag, so a cap on the pile has to count them
 * together — meal-slot tasks and the meal-plan nudge are exempt: a meal-slot
 * task is one per planned meal, which the user already chose by planning the meal,
 * and the nudge is a single weekly stack. Neither floods the way two
 * unrelated expiry clocks can.
 */
export function isUseUpKind(kind: GeneratedKind): boolean {
  return kind === 'groceryUseUp' || kind === 'leftoverUseUp';
}

/**
 * How many "Use up X" tasks — grocery and leftover together — are already
 * live: not completed, not archived. The number `reconcileGeneratedTask`'s
 * `useUpCap` is spent against.
 *
 * Deliberately not scoped to tasks due today: a use-up task's due date can sit
 * days out (a grocery item's lead time), and one bypassing the cap now only
 * to land on Today unopposed later would defeat the point. Counting every
 * live one bounds the whole backlog, not just what's visible this instant.
 */
export function liveUseUpTaskCount(
  tasks: readonly Pick<Task, 'generatedKind' | 'completed' | 'archived'>[]
): number {
  return tasks.filter(
    t => t.generatedKind !== null && isUseUpKind(t.generatedKind) && !t.completed && !t.archived
  ).length;
}
