import { create } from 'zustand';
import { mealStripOn } from '../utils/mealStrip';
import type { ItemPick, MealPlanEntry, MealSlot, Recipe, RecipeOverride, Task, WeekPoolEntry } from '../types';
import {
  dbGetMealPlanEntries,
  dbGetMealPlanEntriesForRecipe,
  dbGetMealPlanEntry,
  dbInsertMealPlanEntry,
  dbUpdateMealPlanEntry,
  dbUpdateMealCalendarLink,
  dbFillMealCalendarExternalIds,
  dbDeleteMealPlanEntry,
  dbPurgeOldMealPlanEntries,
  dbGetAllWeekPoolEntries,
  dbInsertWeekPoolEntry,
  dbUpdateWeekPoolEntry,
  dbDeleteWeekPoolEntry,
  dbPurgeOldWeekPoolEntries,
  dbGetMealPlanAddedToList,
  dbSetMealPlanAddedToList,
  dbTransaction,
} from '../db/database';
// useTaskStore imports this module back (its initialize() fans out to every
// store), so these two form an import cycle. It's inert: neither module touches
// the other while it's being evaluated — every reference below is inside an
// action body, by which time both have finished loading. Same shape as
// useGroceryStore reaching into useRecipeStore.
import { offerMealLog, useTaskStore } from './useTaskStore';
import { useSettingsStore } from './useSettingsStore';
import { useRecipeStore } from './useRecipeStore';
import { useGroceryStore } from './useGroceryStore';
import { generatedTaskCountOf, hasAnyGeneratedTask, liveGeneratedTask, liveGeneratedTasksOfKind } from '../utils/generatedTasks';
import { derivedId, spawnSeed } from '../utils/syncIds';
import { ensureGeneratedTaskCategory } from './useCategoryStore';
import { deleteGeneratedTaskQuietly, dropGeneratedTask, markGeneratedReady } from './generatedTaskSync';
import { mealEventsAfterSync, syncMealEvent, mealEventLink, deleteMealEvent } from '../utils/mealCalendarSync';
import type { ApplyReport } from '../utils/syncMerge';
import { getCalendarPermission } from '../utils/calendarSync';
import { filledExternalId } from '../utils/calendarEventLink';
import {
  cookOpenedIds,
  cookedConsumption,
  mealCreditIds,
  openedAtForCook,
  rowsLeftBehind,
  type LeftBehindRow,
} from '../utils/mealPlanGroceries';
import { generateId } from '../utils/id';
import { householdScale, normalizeScale, rescaleForRecipe } from '../utils/recipeScale';
import { mealCookCounts, type CookingWindow, type MealCookCounts } from '../utils/cookingStats';
import { totalMinutes } from '../utils/recipeUtils';
import {
  cleanMealTitle,
  cookEntryForRecipe,
  daysWithMeal,
  entriesForDay,
  entriesForSlot,
  isKeyInRange,
  mealCopyDraft,
  mealPlanPurgeCutoffKey,
  nextSortOrder,
  recipeIndex,
  recipeIsGone,
  recipeNamedLike,
  replacedMealEntry,
  resolveBulkMoveTargets,
  shiftDayKey,
  slotCopyDrafts,
  slotLabel,
  slotPlural,
  slotsToCopy,
  sortMealEntries,
  titleForEntry,
  weekCopyDrafts,
  withoutPastDays,
  copiedLabel,
  type MealCopyDraft,
  buildMealPlanEntry,
} from '../utils/mealPlan';
import { countPlannedSlots } from '../utils/mealPlanNudge';
import { mealSlotDrift, mealSlotSourceId, mealSlotTaskDraft, parseMealSlotSource, slotEntryForTask } from '../utils/mealSlotTasks';
import { dayKeyOf, dayKeyToDate, getLogicalToday } from '../utils/dateUtils';
import { upcomingRecipeMeals } from '../utils/recipePlanned';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';

import {
  UndoableAction,
  UndoHistoryActions,
  undoHistoryActions,
  withReplay,
} from '../utils/undoHistory';
import { keepUnchanged } from '../utils/structuralSharing';
import { withBatchedActions } from '../utils/storeBatch';

export interface MealPlanDraft {
  date: string;
  slot: MealSlot;
  /** Null for a free-text meal — a first-class answer, not a skipped step. */
  recipeId?: string | null;
  /** Set when the plan is "eat the chilli that's in the fridge". Null otherwise. */
  leftoverId?: string | null;
  title: string;
  /**
   * An explicit answer to "does this one get a Cook task?", for the callers
   * that have one at plan time. Omitted (or null) leaves it to the setting —
   * see MealPlanEntry.cookTask.
   */
  cookTask?: boolean | null;
  /**
   * The same, for "does this one get a Shop task?" — see
   * MealPlanEntry.shopTask. Omitted (or null) leaves it to the setting.
   */
  shopTask?: boolean | null;
  /**
   * The same, for "does finishing this one offer to log it?" — see
   * MealPlanEntry.logMeal. Omitted (or null) leaves it to the setting.
   */
  logMeal?: boolean | null;
  /**
   * What the recipe's own page was set to when the meal was planned or cooked
   * from it. Omitted starts the meal where planning does: the household's
   * scale, every choice on its default, no replacements. On the draft rather
   * than set afterwards, because the setters below can only be aimed at an
   * entry once there is one, and the first write is what syncs.
   */
  recipeScale?: number;
  recipeChoices?: string[];
  recipeOverrides?: RecipeOverride[];
}

/**
 * The week plan.
 *
 * **Range-scoped, not wholesale**, which is the one structural thing to get
 * right here. `entries` holds exactly the day-key window last asked for and
 * nothing else — a write outside that window goes to SQLite and is deliberately
 * *not* patched into memory, because "everything the screen is showing" is the
 * only invariant this array has.
 *
 * Two reasons it isn't the whole table. `enableScreens(false)` makes
 * `freezeOnBlur` inert app-wide (see CLAUDE.md), so a blurred MealPlanScreen
 * stays mounted and re-renders on every store change — the smaller the thing it
 * selects, the less that costs. And these are per-event rows: the table grows
 * for as long as the user plans meals, bounded only by the 180-day purge, so
 * "load it all into memory" gets slowly worse in a way a task list doesn't.
 *
 * Thin on purpose — the logic lives in utils/mealPlan where jest can reach it.
 */
/**
 * The meal just marked cooked, and everything the post-cook sheet needs to ask
 * its questions about it: what it left in the fridge, and what it used up. How it
 * was is asked when the meal is logged as eaten (`LogMealPrompt`).
 *
 * **One subject for them all, because they are one moment.** Cooking used to
 * raise up to three separate asks — a native "How was it?" alert, the used-up
 * banner, and the restock banner ranked behind it — each with its own state and
 * its own dismissal, arriving one after another off a single tap. They are the
 * same tap and they are now one sheet (`CookRecapSheet`), so this carries the
 * union of what they each used to hold.
 *
 * Most of it is carried by value rather than resolved from the entry, because
 * the entry is not the subject: the questions are about the cooking, and they
 * survive that night's row being edited or deleted out from under them. The one
 * exception is `entryId`, which becomes `Leftover.sourceEntryId` — resolve-or-
 * shrug, so a deleted row costs the pointer and nothing else.
 */
export interface CookRecap {
  entryId: string;
  /** The meal's name as it was cooked, which is what a leftover container gets called. */
  title: string;
  /**
   * Whether the fridge question is worth putting at all — see `cookRecapFor`
   * for the two meals it refuses. False leaves the sheet's leftovers section
   * out entirely rather than showing a row that can't be answered.
   */
  canLogLeftovers: boolean;
  /** Null for a free-text meal ("leftovers", "eating out") — see `CookRecapSheet`. */
  recipeId: string | null;
  /** The recipe's own name at the time it was cooked; null alongside `recipeId`. */
  recipeName: string | null;
  choices: string[];
  /** The meal's one-off replacements, carried with its picks (`MealPlanEntry.recipeOverrides`). */
  overrides: RecipeOverride[];
  /** Which of two "either one" items the cooking used (`MealPlanEntry.itemPicks`). */
  itemPicks: ItemPick[];
  scale: number;
}

interface MealPlanStore extends UndoHistoryActions {
  /**
   * Exactly the loaded window, in reading order. Never a superset. It is
   * whichever week Meal Plan last opened, so a reader on any other screen asks
   * `entriesForDayLive` instead: filtering this for a day outside the window
   * reads as "nothing planned".
   */
  entries: MealPlanEntry[];
  /**
   * Meals chosen for a week with no day yet (`WeekPoolEntry`), every week at
   * once. Wholesale rather than range-scoped like `entries`: a pool is a
   * handful of rows a week and the purge horizon bounds it.
   */
  pool: WeekPoolEntry[];
  /** The inclusive day-key window `entries` covers; null before the first load. */
  rangeStart: string | null;
  rangeEnd: string | null;
  initialized: boolean;

  /** The most recent undoable meal-plan mutation — see useShakeToUndo. */
  /** The top of `undoStack`, mirrored. See useTaskStore's own note. */
  lastAction: UndoableAction | null;
  undoStack: UndoableAction[];
  redoStack: UndoableAction[];

  /**
   * The meal just marked cooked — the subject of the post-cook sheet
   * (`CookRecapSheet`), and the whole of the state behind it.
   *
   * **It lives in the store rather than on the meal plan screen.** A meal can
   * be ticked off from Today as readily as from the plan (`setCookedPaired`),
   * and cooking is the only moment this app learns anything was *consumed* or
   * that a fridge just gained a container. A moment that important shouldn't
   * depend on which screen the tap happened to land on, so the sheet is
   * self-contained (`CookRecap`) and both screens mount it in one line.
   *
   * **Set for every cooking, not only the ones with something to say.** The old
   * used-up offer was gated on having at least one line to name, because a
   * banner that renders nothing is indistinguishable from one nobody dismissed.
   * A sheet has no such problem: each of its sections is gated on its own
   * subject, so a repeat cook of a rated dish with a full pantry opens on the
   * leftovers question alone. `CookRecap` (the component) is what declines to
   * open at all when every section is empty.
   *
   * Set only where a *person* said they cooked one meal — `setCooked`, and so
   * `setCookedPaired` through it. Deliberately **not** `bulkSetCooked`:
   * marking last week's five dinners cooked on a Sunday is bookkeeping, and
   * asking about each of them would be asking someone to recall five kitchens.
   * Un-cooking retracts it, since the tap it was about is undone.
   *
   * Session-only: it's about a tap you just made, so there is nothing for it to
   * mean on the next launch.
   */
  cookRecap: CookRecap | null;
  /**
   * Dismissed by hand (Skip, or the sheet closing), or declined by `CookRecap`
   * when the cooking turns out to have nothing worth asking about. Both are
   * "there is nothing left to ask about that tap".
   */
  clearCookRecap: () => void;

  /**
   * Reloads whatever window is currently loaded. Rides useTaskStore.initialize's
   * fan-out for the same reason groceries and recipes do: enterDemoMode,
   * exitDemoMode and restore-from-backup all reload by calling that after
   * swapping the database file, and a store initialized outside it would keep
   * showing rows from the previous database.
   */
  initialize: () => void;

  /** Loads an inclusive day-key window, replacing whatever was loaded before. */
  loadRange: (startKey: string, endKey: string) => void;

  /**
   * A day's entries, read through the loaded window first and SQLite when the
   * day falls outside it — the same fallback `slotEntry` (internal, below)
   * already used for one slot at a time, exposed here for callers asking
   * about a day that isn't necessarily the one Meal Plan currently has open.
   * `PlanMealSheet`'s smart slot default is the one: it opens from a recipe
   * or the fridge, screens with no week of their own that might have loaded
   * it already.
   */
  entriesForDayLive: (dayKey: string) => MealPlanEntry[];

  /**
   * Every entry across an inclusive day-key range, read the same way: from the
   * loaded window when it holds the whole range, from SQLite otherwise. Never
   * replaces the window, which is Meal Plan's own. The Calendar's grid is the
   * caller, asking about six weeks at once.
   */
  entriesInRangeLive: (startKey: string, endKey: string) => MealPlanEntry[];

  /**
   * One recipe's planned meals from today on, soonest first (see
   * upcomingRecipeMeals). Read straight from SQLite like the two above, since
   * a recipe planned for next month is outside any window Meal Plan loaded.
   */
  upcomingMealsForRecipe: (recipeId: string) => MealPlanEntry[];

  /**
   * One entry by id, read through the loaded window and SQLite when it isn't
   * there — `resolveEntry` (internal, below), exposed for the one caller
   * outside this store with the same cross-screen shape: a meal task's recipe
   * link (`deepLinks`, #2931), tapped on Today with no week loaded, which
   * opens the recipe on the meal's own scale and picks.
   */
  entryById: (id: string) => MealPlanEntry | null;

  /**
   * How many of each day's three meals are planned, keyed by day key — what the
   * weekly nudge's per-day tasks show as "2/3 planned" (#1585). A day with no
   * key here is one nothing has asked about, and its row shows no counter at
   * all rather than a 0 it can't stand behind.
   *
   * **Deliberately outside the window contract**, and the second piece of state
   * in this store that is (`addedToListAt` is the other). `entries` is a single
   * shared window that MealPlanScreen owns; a nudge task sits on *Today*, in a
   * week that screen usually hasn't loaded and often can't — the tasks fire on
   * a Sunday for the week after, which is never the week on screen. Reading the
   * window for them would report 0/3 across a fully planned week, and 0/3 is
   * exactly the state the row is meant to draw attention to. Calling loadRange
   * to fix that is the thing `selectTodayMealEntries` documents at length as
   * not doing: it would clobber whichever week Meal plan has open, on a hidden
   * tab that stays mounted and never reloads (see `enableScreens(false)`).
   *
   * So it's a separate, tiny read — seven integers, no rows retained — and it's
   * a snapshot rather than a subscription, refreshed by `refreshPlannedSlotCounts`.
   */
  plannedSlotCounts: Record<string, number>;

  /**
   * Recounts the given days from SQLite, replacing the map wholesale.
   *
   * Callers pass exactly the days they want counted (the live nudge tasks'), so
   * the map never grows past what something is rendering, and days that stop
   * being asked about fall out on the next call rather than accumulating for
   * the life of the install.
   *
   * **Pull, not push.** Every one of this store's ~15 mutators would otherwise
   * need a line to keep this in step — the "four call sites and still missed
   * one" shape that the stack's `completedAt` stamp was deleted for. Nothing
   * writes it on the way past; the reader refreshes when it's about to be seen
   * (see `useMealPlanNudgeProgress`), which also covers the writes this store
   * never sees at all: a restored backup, a demo swap, another device's sync.
   *
   * Returns without a `set` when the counts are unchanged, so the refresh can
   * be wired to something that fires often without re-rendering every nudge row
   * each time an unrelated meal moves.
   */
  refreshPlannedSlotCounts: (dayKeys: readonly string[]) => void;

  /**
   * What the last month of the plan says about cooking — the meal half of the
   * Stats screen's cooking section (#1367). Null until something has asked,
   * which is a third answer and renders no section rather than a row of zeroes,
   * the same call `plannedSlotCounts` makes about an absent count.
   *
   * **Deliberately outside the window contract**, for the same reason and by
   * the same mechanism as `plannedSlotCounts` above: Stats is a hidden tab
   * asking about a rolling 30 days, which is never the week MealPlanScreen has
   * open, and `loadRange`ing to fetch it would clobber that screen's window on
   * a tab that stays mounted and never reloads (`enableScreens(false)`).
   *
   * Counts, not rows — the read is a month of entries but nothing keeps them,
   * so this stays four integers however much someone plans.
   */
  cookingCounts: MealCookCounts | null;

  /**
   * Recounts `cookingCounts` from SQLite over the given window.
   *
   * **Pull, not push**, like the refresh above it: the reader calls this when
   * the section is about to be seen, so none of this store's ~15 mutators needs
   * a line to keep it in step, and the writes this store never sees at all (a
   * restored backup, a demo swap) are covered for free.
   *
   * Returns without a `set` when nothing moved, so wiring it to a screen focus
   * doesn't re-render on every visit.
   */
  refreshCookingCounts: (window: CookingWindow) => void;

  /**
   * Every meal ever marked cooked that hasn't been purged — the meal half of
   * the Logbook's cooking lens (#1779). Null until something has asked, the
   * same third answer `cookingCounts` and `plannedSlotCounts` keep.
   *
   * **Deliberately outside the window contract**, third and last of the reads
   * that are, and for the identical reason: the Logbook is a hidden tab asking
   * about the whole retention horizon, which is never the week MealPlanScreen
   * has open, and `loadRange`ing to fetch it would clobber that screen's window
   * on a tab that stays mounted and never reloads (`enableScreens(false)`).
   *
   * Rows, where `cookingCounts` keeps four integers — a per-row history has
   * nothing to reduce to. What bounds it is the filter rather than the range:
   * the read spans 180 days of plan and only the *cooked* rows are kept, so
   * this holds as many meals as the user has actually cooked, not as many as
   * they have planned.
   */
  cookHistory: MealPlanEntry[] | null;

  /**
   * Re-reads `cookHistory` over an inclusive day-key window.
   *
   * **Pull, not push**, like the two refreshes above it, and returning without
   * a `set` when nothing moved so wiring it to a screen focus doesn't re-render
   * the list on every visit.
   */
  refreshCookHistory: (startKey: string, endKey: string) => void;

  /** Null when the title is empty and no recipe was named. */
  planMeal: (draft: MealPlanDraft) => MealPlanEntry | null;

  /** Moves an entry to another day and/or slot, re-ordering it to the end of where it lands. */
  moveEntry: (id: string, to: { date?: string; slot?: MealSlot }) => void;

  removeEntry: (id: string) => void;

  /**
   * Rewrites a free-text entry's title in place. Refuses a blank result (same
   * rule as planMeal) and is a no-op on a recipe-backed entry — that title
   * comes from the recipe, and renaming it here would just be overwritten the
   * next time titleForEntry resolves the recipe again.
   *
   * **An entry whose recipe was deleted renames like free text**, since that's
   * how it reads everywhere (titleForEntry falls back to `title`). The rename
   * clears the dead `recipeId` with its `recipeChoices` and `recipeScale`: the
   * meal is something else now, and leaving the pointer would have a recipe
   * restored by sync rename it straight back.
   */
  renameEntry: (id: string, title: string) => void;

  /**
   * Records which alternative this meal is having, as the whole list of chosen
   * component link ids — see MealPlanEntry.recipeChoices. Replaces rather
   * than merges, because the caller builds the new list with
   * applyChoice, which is where the one-answer-per-group rule lives.
   *
   * Allowed on an already-cooked entry: the pick is a note about the meal, and
   * correcting Tuesday to say it was actually roast potatoes is a fair edit —
   * unlike markCooked, nothing downstream counts it.
   */
  setRecipeChoices: (id: string, recipeChoices: string[]) => void;

  /**
   * Replaces this meal's one-off replacements wholesale — see
   * MealPlanEntry.recipeOverrides. Like `setRecipeChoices` it is a note about the
   * meal, allowed on a cooked one, and builds nothing itself: the caller passes
   * the whole new list. An empty list restores the recipe as written.
   */
  setRecipeOverrides: (id: string, recipeOverrides: RecipeOverride[]) => void;
  /**
   * Which of two "either one" items went into this cooking
   * (`MealPlanEntry.itemPicks`). Writes the whole list, like the two setters
   * above, and is a note about one cooking rather than a plan change.
   */
  setItemPicks: (id: string, itemPicks: ItemPick[]) => void;

  /**
   * Records that this meal is being cooked at some multiple of the recipe —
   * see MealPlanEntry.recipeScale. Clamped through normalizeScale, so a caller
   * passing 0 sets as-written rather than nothing.
   *
   * Allowed on an already-cooked entry for the same reason setRecipeChoices is:
   * it's a note about the meal, and nothing downstream counts it.
   */
  setRecipeScale: (id: string, scale: number) => void;

  /**
   * Stamps or clears cookedAt. Idempotent per entry — an entry already in the
   * target state isn't written again, which is what keeps the recipe's
   * cookCount (bumped separately by the caller via useRecipeStore.markCooked)
   * to one bump per cooking.
   *
   * **Reversible, as the bulk form always was.** It used to be one-way here
   * and two-way in the bulk bar, so the only way back from a mis-tap on a row
   * was to enter selection mode, select that one meal, and use "Uncook"
   * (#1361). Registering no undo made it worse: a shake after the mis-tap
   * offered some unrelated earlier action instead.
   *
   * Registers no `lastAction` of its own — the caller does, because marking a
   * meal cooked is two writes (this and the recipe's counters) and only the
   * caller knows they were one action. See MealPlanScreen's setCooked.
   */
  setCooked: (id: string, cooked: boolean) => void;

  /**
   * Says whether this meal gets a "Make X" task, or hands the decision back to
   * the `mealCookTasks` setting with `null` (#1402).
   *
   * Writes the flag and then reconciles, so the task appears or disappears on
   * the same tap. The one caller that passes `false` without the user having
   * touched a toggle is `useTaskStore.deleteTask` — deleting the task *is* the
   * user saying no to it, and recording that is what stops the next edit to
   * this meal reconciling it straight back.
   */
  setCookTask: (id: string, value: boolean | null) => void;
  /**
   * Says whether this meal gets a "Shop for X" task, or hands the decision
   * back to the `mealShortfallTasks` setting with `null`.
   *
   * The peer of `setCookTask` above, and the same one caller passes `false`
   * without a toggle having been touched — `useTaskStore.deleteTask`, where
   * deleting the row *is* the user saying no to it.
   *
   * **Writes the flag and stops there, where setCookTask goes on to
   * reconcile.** A shortfall task is never created by a plan change: it is
   * raised by `checkMealShortfallTasks` when the meal comes into range and the
   * kitchen is short, and creating one here would hand back the row the user
   * just swiped away the moment they edited the meal. Turning it back on is
   * answered by the next sweep, which is seconds away on any foreground.
   */
  setShopTask: (id: string, value: boolean | null) => void;
  /**
   * Says whether this meal gets a "Take X out of the freezer" task, or hands
   * the decision back to the `mealThawTasks` setting with `null` (#2926).
   * `setShopTask`'s twin, for the same caller and with the same "write the flag
   * and stop" reasoning: `checkMealThawTasks` owns creating one.
   */
  setThawTask: (id: string, value: boolean | null) => void;
  /**
   * Says whether finishing this meal offers to log what was eaten, or hands
   * the decision back to the `mealLogPrompt` setting with `null`.
   *
   * **Writes the flag and stops there**, like `setShopTask` and unlike
   * `setCookTask`: there is no task to reconcile into existence. What this
   * gates is an offer made at the moment a meal is finished, so the next
   * finish reads whatever this last wrote and nothing has to be created or
   * torn down in between.
   */
  setLogMeal: (id: string, value: boolean | null) => void;

  /**
   * "Cooked" as a single user action: stamps `cookedAt` **and** bumps the
   * recipe's counters, returning an undo that reverses both — the same pairing,
   * and the same asymmetry about counters, that MealPlanScreen's own `setCooked`
   * composes by hand (see its doc comment: undo restores `lastCookedAt`, a
   * plain un-tick never does). It lives here rather than in a screen because the
   * pairing is a fact about meals, and it *returns* the undo rather than
   * registering one because the caller knows what the user actually did and owns
   * the label — see `setLastAction`.
   *
   * Three callers, none of them the meal plan: `useTaskStore.completeTask`,
   * for the "Make X" task ticked off on Today (#1402), Today's own meal row
   * for a meal that never got one (a leftover, a takeaway, a dinner typed by
   * hand — see `mealContextRows`), and `finishCookForRecipe` just below. It was
   * `setCookedFromTask` while the task was the only way in; the pairing was
   * never about tasks.
   *
   * Resolves the entry through SQLite when it isn't in the loaded window,
   * which is the normal case: ticking a meal off on Today says nothing about
   * which week Meal plan happens to have open, and on a cold start it has none.
   *
   * Returns null when there was nothing to do — no such entry, or it already
   * says what's being asked — so the caller stores no undo for a no-op.
   */
  setCookedPaired: (id: string, cooked: boolean) => (() => void) | null;

  /**
   * Records that a dish was cooked, knowing only the recipe — what Done on a
   * cook timer's Live Activity means (see `openInAppUrl` in utils/deepLinks.ts).
   *
   * The timer's own ✓ banks the elapsed minutes and stops there, which is right
   * for a stopwatch and was wrong for a button labelled Done: a cook that has
   * finished is a cooking, and this app records one in two places at once (the
   * planned meal's `cookedAt`, the recipe's `cookCount`/`lastCookedAt`). So this
   * is the recipe-shaped door onto the same pairing `setCookedPaired` is the
   * entry-shaped door onto.
   *
   * **Today's plan is preferred, and the recipe's own counters are the
   * fallback.** A dish that was on the plan should tick its row off and raise
   * the post-cook sheet — the fridge and the used-up ingredients
   * are questions about the cooking, not about the tap's origin. A dish cooked
   * off-plan has no row and so no sheet (`CookRecap` is built around an entry
   * id), but the cooking still happened, so the counters still move.
   *
   * Which day it looks at is the *logical* today, not the calendar one: a cook
   * stopped at 1 a.m. under a 02:00 `dayResetTime` belongs to the evening it
   * was started in, and dating it forward would leave last night's dinner
   * untouched and match nothing.
   *
   * Registers its own undo rather than returning one, unlike `setCookedPaired`:
   * there is no screen behind this to know better, and a Done pressed by
   * accident on a Lock Screen is exactly the tap worth being able to take back
   * — `lastCookedAt` steers the suggestion ranking for weeks afterwards.
   */
  finishCookForRecipe: (recipeId: string) => void;

  /**
   * The bulk-selection actions (#1110) — mirrors of planMeal/moveEntry/
   * removeEntry/markCooked for a whole selection at once, kept thin the same
   * way those are: the resolution logic that can be tested without a
   * database lives in utils/mealPlan (resolveBulkMoveTargets), this just
   * writes it through.
   *
   * `bulkMoveEntries`, `bulkReplaceItem` and `bulkSetCooked` now register
   * `lastAction` and are offered by shake-to-undo, same as the single-entry
   * actions above. `bulkDeleteEntries` does too, as one destructive entry
   * for the batch, so the bulk bar's Remove runs without a confirm the way
   * removing one meal from its sheet always has.
   */

  /**
   * Deletes every named entry. Confirmation and copy live in the screen, same
   * as removeEntry's single-row delete.
   *
   * **Clears `lastAction` rather than merely declining to set one.** Not
   * offering an undo only holds if there isn't one left lying around: the
   * queue survives for UNDO_ACTION_MAX_AGE_MS, so a delete performed shortly
   * after any other meal-plan action would leave *that* action armed, and a
   * shake right after "This can't be undone" would offer to undo something
   * else entirely — restoring a meal the user never asked about while every
   * deletion stayed gone. Declining the slot means emptying it.
   */
  bulkDeleteEntries: (ids: string[]) => void;

  /**
   * Moves every named entry to another day and/or slot in one go — the bulk
   * form of moveEntry. Entries destined for the same (date, slot) (two
   * selected dinners both sent to Thursday) are ordered against each other as
   * well as against what's already there, so a batch move never collides the
   * way N sequential single moves could.
   */
  bulkMoveEntries: (ids: string[], to: { date?: string; slot?: MealSlot }) => void;

  /**
   * Swaps the recipe/title on every named entry — e.g. bulk-replacing a
   * recipe that's been renamed or retired across every planned occurrence of
   * it. `recipeChoices` is always reset to `[]` (a different recipe's choice
   * groups don't carry over — same as a fresh planMeal) and `leftoverId` is
   * always cleared (the entry is now backed by a recipe or a plain title, not
   * a tracked container — the same mutually-exclusive-backing rule planMeal
   * keeps). `cookedAt` is left untouched: relabelling what a past night was
   * doesn't un-cook it.
   *
   * `recipeScale` survives too, which is the deliberate asymmetry with
   * `recipeChoices`: a choice group belongs to the recipe that defined it and
   * can't survive a swap, but "I'm feeding eight on Sunday" is a fact about the
   * night and stays true whichever dish lands on it. **What survives is the
   * servings, not the multiplier** (`rescaleForRecipe`): the same factor means
   * a different amount of food for a different recipe, so 2× a pasta that
   * serves 2 becomes 1× a soup that serves 4 rather than eight servings of it.
   * Where either recipe states no servings there is no head count to carry and
   * the factor is kept as it was. A meal that was never scaled carries none
   * either, so the new recipe starts where `planMeal` would start it: at the
   * household size when one is set (`householdScale`, #2910), as written
   * otherwise.
   */
  bulkReplaceItem: (ids: string[], replacement: { recipeId: string | null; title: string }) => void;

  /**
   * Makes a typed meal a recipe (#2929): points it at the recipe named after
   * it, creating that recipe, name only, when the box has none. Returns the
   * recipe and whether it was just made, or null when the entry isn't a typed
   * meal (a live recipe already is one, and a leftover night is the
   * container's) or the name can't be a recipe.
   *
   * A recipe already called that (`recipeNamedLike`) is the answer rather
   * than a refusal: "Tacos" planned before the Tacos recipe existed was always
   * going to mean that one. When only cookbooks hold the name, and more than
   * one of them, nothing says which was meant, so a new recipe under no book
   * is made instead.
   *
   * The pointer is written through `bulkReplaceItem`, so it keeps what that
   * keeps and registers its undo. **Undo takes the meal back to typed text and
   * leaves the recipe in the box**: by the time anybody shakes, it may have
   * ingredients in it, and nothing here created them.
   */
  saveEntryAsRecipe: (id: string) => { recipe: Recipe; created: boolean } | null;

  /**
   * Bulk-toggles cookedAt across the selection — unlike the single-row
   * markCooked, this direction is reversible on purpose (the issue this
   * shipped for asks for "mark cooked / uncooked" explicitly), but it still
   * only ever writes the entry's own cookedAt. It never touches a recipe's
   * cookCount either way: bumping it for entries newly marked cooked is the
   * screen's job (mirroring the single-row markCooked flow, which calls
   * useRecipeStore.markCooked itself), and marking uncooked never decrements
   * it — cookCount is a counter that only goes up, same as everywhere else it
   * appears in this app.
   */
  bulkSetCooked: (ids: string[], cooked: boolean) => void;

  /**
   * The tail of `useRecipeStore.renameRecipe`: rewrites the captured `title` of
   * every entry planned from this recipe, and with it the two replicas built
   * off that title, the slot's task on Today ("Make X") and the shared calendar
   * event ("Dinner: X").
   *
   * The plan never needed this, since titleForEntry reads the recipe's live
   * name, which is how it went unnoticed: the calendar, the task and a copied
   * week all read `title`, and kept the old name for good. Every date is
   * rewritten, cooked nights included, because the plan row of a past night
   * already shows the new name; it's the dish that was renamed, not what was
   * eaten. Registers no undo, like the rename it finishes.
   */
  retitleRecipeEntries: (recipeId: string, name: string) => void;

  /**
   * The tail of `useRecipeStore.deleteRecipe`/`bulkDeleteRecipes`: brings the
   * Today task of every meal planned from these recipes back in line.
   *
   * The entries keep pointing at the deleted recipe on purpose (see
   * MealPlanEntry.recipeId), and their slot tasks now read that as a typed meal
   * (slotEntryForTask), but a task only changes when something reconciles it,
   * and nothing about the plan changed. Without this, Thursday's row kept
   * saying "Make Chili" and linking to a recipe that was gone.
   */
  reconcileRecipeSlots: (recipeIds: readonly string[]) => void;

  /**
   * When "Add week to list" was last used for a given week, keyed by the
   * week's start day key. A stamp, not a lock — adding twice because you
   * forgot the mushrooms is a real action, so nothing here ever blocks a
   * repeat add. Loaded wholesale (it's a small settings-JSON map, not a
   * per-event table) and kept in step by stampAddedToList/purgeOldEntries.
   */
  addedToListAt: Record<string, string>;
  /** Stamps `weekStartKey` with now, for the week header's "Added to list on X" line. */
  stampAddedToList: (weekStartKey: string) => void;

  /**
   * Copies a whole week onto another one, shifting every entry by the gap
   * between the two week starts. Returns how many rows were written.
   *
   * Reads the source out of SQLite rather than out of `entries`: the week
   * being copied *from* is by definition not the one on screen, so it is
   * never the loaded window. What carries and what doesn't is
   * `weekCopyDrafts`' call, not this one's.
   *
   * One `lastAction` for the whole copy, removing every row it wrote — the
   * same "one action, one undo" the bulk methods keep. A copy that had to be
   * undone seven times would be worse than no undo at all.
   */
  copyWeek: (fromStartKey: string, toStartKey: string) => number;

  /**
   * The slots `copySlotFromWeek` would take from one week into another, in day
   * order (#2913): each one empty for the whole target week, with something
   * copyable in the source. `slotsToCopy` is the rule, and says why it differs
   * from the whole-week offer's. Both weeks are read out of SQLite, for
   * `copyWeek`'s reason: the source is never the loaded window.
   */
  slotsToCopyFrom: (fromStartKey: string, toStartKey: string) => MealSlot[];

  /**
   * Copies one slot of a week onto another (#2913): last week's lunches into a
   * week whose dinners are already planned, which the whole-week copy can't do
   * because it's only offered into an empty week. Carries what a week copy
   * carries (`slotCopyDrafts`), leftover nights excluded. Returns how many rows
   * were written.
   *
   * **Writes nothing unless the slot is still empty for the whole target
   * week**, checked here rather than trusted to the offer, since that emptiness
   * is the only thing standing between this and the merge question the offer
   * exists to avoid (see `slotsToCopy`).
   *
   * One `lastAction` for the whole copy, `copyWeek`'s "one action, one undo".
   */
  copySlotFromWeek: (fromStartKey: string, toStartKey: string, slot: MealSlot) => number;

  /**
   * Puts one planned meal on other days too, in the same slot (#2913): the
   * same lunch Monday to Friday without a picker session per day. Each copy
   * carries what a week copy carries (`mealCopyDraft`) and lands at the end of
   * whatever that day's slot already holds, alongside it rather than instead
   * of it, which is what planning it there by hand would do too. Returns how
   * many were written.
   *
   * Skips the meal's own day, and a leftover night altogether: one container
   * can't supply several dinners, the reason a week copy drops it. **Also
   * skips a day that already has this meal in this slot** (`daysWithMeal`,
   * read from SQLite for that day). The Also on chips show that by not taking
   * the tap, but "Another date…" is a calendar that reaches any day, so the
   * refusal has to live here; a caller learns of it from the count.
   *
   * One `lastAction` for the whole call, removing every row it wrote, the
   * "one action, one undo" `copyWeek` keeps.
   */
  copyEntryTo: (id: string, dates: string[]) => number;

  /**
   * The grocery rows only these meals put on the list, asked once they've
   * been removed or given a different recipe (#2912), for the screen to offer
   * to take off. Writes nothing in either store: the offer is the screen's,
   * and taking the rows off is the grocery store's `takeOffLists`.
   *
   * `gone` is the meals as they were before the change. One that was already
   * cooked is past its shopping and adds nothing. **A recipe still planned on
   * an uncooked night from today on keeps its rows**, the component recipes of
   * one included (`mealCreditIds`): that is read from SQLite rather than
   * `entries`, since the other nights wanting the same salsa are rarely all in
   * the week on screen. The rest of the rule, which rows are only the meal's
   * shopping, is `rowsLeftBehind`'s.
   */
  listRowsLeftBy: (gone: readonly MealPlanEntry[]) => LeftBehindRow[];

  /**
   * The start of the most recent week at or before `beforeStartKey` that has
   * anything planned in it, looking back at most `maxWeeksBack` weeks — or
   * null if they're all empty.
   *
   * Searches rather than assuming "last week", because a week that was itself
   * empty is nothing to copy: someone who plans fortnightly, or who is coming
   * back after a holiday, would otherwise be offered a copy of nothing. The
   * caller names whatever this finds (see describeWeekRange), so the offer
   * always says which week it means rather than saying "last week" and being
   * wrong.
   */
  findPlannedWeekBefore: (beforeStartKey: string, maxWeeksBack: number) => string | null;

  /** Enforces the 180-day horizon. Returns how many rows went. */
  purgeOldEntries: () => number;

  /** Re-reads the pool from SQLite (after a sync or a restore). */
  refreshPool: () => void;
  /** Chooses a meal for the week starting `weekStart`, with no day or slot yet. */
  addToPool: (weekStart: string, meal: { recipeId?: string | null; title: string }) => WeekPoolEntry | null;
  removeFromPool: (id: string) => void;
  /**
   * Puts a pool meal on a day and slot: the pool row goes and a planned meal
   * takes its place, as one undo step. Null when the row is gone.
   */
  placePoolEntry: (id: string, to: { date: string; slot: MealSlot }) => MealPlanEntry | null;
  /**
   * The other direction: takes a planned meal off its day and back into the
   * pool of the week starting `weekStart`. Refuses a meal already cooked, a
   * leftover, and one with picks or a scale the pool row can't carry, so
   * nothing the person answered is dropped quietly. Returns whether it moved.
   */
  sendToPool: (entryId: string, weekStart: string) => boolean;
  /** Moves what is left in one week's pool to another's. Returns how many moved. */
  carryPoolOver: (fromWeekStart: string, toWeekStart: string) => number;

  /**
   * Brings this device's meal calendar events in line with what a sync just
   * applied (#2950): the event of each changed meal that holds one is
   * rewritten through the same reconcile a local edit runs, and the event of
   * each meal another device removed is deleted. Which meals, and why a meal
   * with no event of this device's is left alone, is `mealEventsAfterSync`'s
   * call; this does the device writes, fire-and-forget like every other meal
   * event reconcile.
   *
   * Called after the stores reload from the sync (`registerSyncReload`), so
   * the rows it reads and any link it writes back are the synced ones.
   */
  reconcileSyncedEvents: (applied: Pick<ApplyReport, 'mealEntryIds' | 'removedMealEvents'>) => void;
  /**
   * Fills in the calendar server id beside each meal's event id that `found`
   * names and the meal has none for yet, across the whole plan in the database
   * and in the loaded window in memory, without restamping the rows for sync
   * (`dbFillTaskCalendarExternalIds` says why). The meal half of the one-time
   * launch backfill (`backfillCalendarExternalIds`).
   */
  fillCalendarExternalIds: (found: Readonly<Record<string, string>>) => void;
}

/**
 * Whether a re-read of meal plan rows came back with exactly the rows already
 * held. Compared on whole contents, since screens draw nearly every field; a
 * row built in memory with its keys in another order merely reads as changed,
 * which costs the re-render this exists to skip and nothing worse.
 */
export function sameMealPlanEntries(held: readonly MealPlanEntry[], read: readonly MealPlanEntry[]): boolean {
  if (held.length !== read.length) return false;
  return held.every((e, i) => e === read[i] || JSON.stringify(e) === JSON.stringify(read[i]));
}

// Marking a meal cooked writes its row and then, through the stores it
// touches, the recipe's timers and cook count, the pantry, the cook task, the
// day's coins and the leftovers: five to ten commits and as many
// notifications of this store's own. Each is one commit, and tells this
// store's subscribers once.
const ONE_COMMIT_ACTIONS = ['setCooked', 'setCookedPaired'] as const;

export const useMealPlanStore = create<MealPlanStore>((set, get, api) => withBatchedActions(api, ONE_COMMIT_ACTIONS, {
  entries: [],
  pool: [],
  rangeStart: null,
  rangeEnd: null,
  addedToListAt: {},
  plannedSlotCounts: {},
  cookingCounts: null,
  cookHistory: null,
  initialized: false,
  lastAction: null,
  undoStack: [],
  redoStack: [],
  ...undoHistoryActions(set, get),
  cookRecap: null,

  clearCookRecap() {
    set({ cookRecap: null });
  },

  initialize() {
    const addedToListAt = dbGetMealPlanAddedToList();
    const { rangeStart, rangeEnd } = get();
    // cookingCounts and cookHistory go back to "nobody has looked" rather than
    // being re-read here: this runs on every database swap (demo, restore), and
    // either one carried across describes a database that no longer exists.
    // Both readers refresh on focus, so the cost of clearing them is one render
    // with no section rather than one render of the wrong rows.
    if (rangeStart && rangeEnd) {
      set(state => keepUnchanged(state, {
        entries: sortMealEntries(dbGetMealPlanEntries(rangeStart, rangeEnd)),
        addedToListAt,
        cookingCounts: null,
        cookHistory: null,
        pool: dbGetAllWeekPoolEntries(),
        initialized: true,
      }));
      return;
    }
    // Nothing has asked for a window yet, so there is nothing to hold. The
    // screen loads its own on mount.
    set(state => keepUnchanged(state, {
      entries: [],
      addedToListAt,
      cookingCounts: null,
      cookHistory: null,
      pool: dbGetAllWeekPoolEntries(),
      initialized: true,
    }));
  },

  loadRange(startKey, endKey) {
    const entries = sortMealEntries(dbGetMealPlanEntries(startKey, endKey));
    const s = get();
    // The meal plan calls this on every return to it, and the read allocates
    // fresh rows each time, so handing those over unchecked re-rendered the
    // whole week and recomputed everything keyed on it (coverage, cost,
    // suggestions) when nothing had changed.
    const pool = dbGetAllWeekPoolEntries();
    const poolSame = JSON.stringify(pool) === JSON.stringify(s.pool);
    if (s.rangeStart === startKey && s.rangeEnd === endKey && sameMealPlanEntries(s.entries, entries) && poolSame) return;
    set({ entries, pool: poolSame ? s.pool : pool, rangeStart: startKey, rangeEnd: endKey });
  },

  entriesForDayLive(dayKey) {
    const { entries, rangeStart, rangeEnd } = get();
    const source = rangeStart && rangeEnd && isKeyInRange(dayKey, rangeStart, rangeEnd)
      ? entries
      : dbGetMealPlanEntries(dayKey, dayKey);
    return entriesForDay(source, dayKey);
  },

  upcomingMealsForRecipe(recipeId) {
    return upcomingRecipeMeals(dbGetMealPlanEntriesForRecipe(recipeId), dayKeyOf(getLogicalToday()));
  },

  entriesInRangeLive(startKey, endKey) {
    const { entries, rangeStart, rangeEnd } = get();
    if (rangeStart && rangeEnd && isKeyInRange(startKey, rangeStart, rangeEnd) && isKeyInRange(endKey, rangeStart, rangeEnd)) {
      return entries.filter(e => isKeyInRange(e.date, startKey, endKey));
    }
    return sortMealEntries(dbGetMealPlanEntries(startKey, endKey));
  },

  entryById(id) {
    return resolveEntry(get, id);
  },

  refreshPlannedSlotCounts(dayKeys) {
    const current = get().plannedSlotCounts;
    if (dayKeys.length === 0) {
      // Nothing is asking any more — the last nudge task was completed or the
      // generator turned off. Drop the map rather than leaving the final week's
      // counts behind for whatever renders next.
      if (Object.keys(current).length > 0) set({ plannedSlotCounts: {} });
      return;
    }

    // One range read over the whole span rather than a query per day: the keys
    // are a week, and `date` is what the table is indexed on.
    const sorted = [...dayKeys].sort();
    const rows = dbGetMealPlanEntries(sorted[0], sorted[sorted.length - 1]);

    const slots = useSettingsStore.getState().mealPlanNudgeSlots;
    const next: Record<string, number> = {};
    for (const dayKey of dayKeys) next[dayKey] = countPlannedSlots(rows, dayKey, slots);

    const keys = Object.keys(next);
    const unchanged =
      keys.length === Object.keys(current).length &&
      keys.every(key => current[key] === next[key]);
    if (unchanged) return;

    set({ plannedSlotCounts: next });
  },

  refreshCookingCounts(window) {
    const next = mealCookCounts(
      dbGetMealPlanEntries(window.startKey, window.endKey),
      window
    );
    const current = get().cookingCounts;
    const unchanged =
      current !== null &&
      current.days === next.days &&
      current.daysCooked === next.daysCooked &&
      current.planned === next.planned &&
      current.plannedCooked === next.plannedCooked;
    if (unchanged) return;

    set({ cookingCounts: next });
  },

  refreshCookHistory(startKey, endKey) {
    const next = dbGetMealPlanEntries(startKey, endKey).filter(entry => entry.cookedAt !== null);
    const current = get().cookHistory;
    // Compared on what a row is built from rather than by identity: the read
    // allocates fresh objects every time, so anything shallower than this would
    // never match and anything deeper would compare fields no row draws.
    const unchanged =
      current !== null &&
      current.length === next.length &&
      current.every((entry, i) => {
        const other = next[i];
        return (
          entry.id === other.id &&
          entry.date === other.date &&
          entry.slot === other.slot &&
          entry.title === other.title &&
          entry.recipeId === other.recipeId &&
          entry.cookedAt === other.cookedAt
        );
      });
    if (unchanged) return;

    set({ cookHistory: next });
  },

  planMeal(draft) {
    const title = cleanMealTitle(draft.title);
    if (!title) return null;
    const recipe = draft.recipeId
      ? useRecipeStore.getState().recipes.find(r => r.id === draft.recipeId)
      : undefined;

    const entry = buildMealPlanEntry(draft, {
      id: generateId(),
      title,
      recipe,
      sameDay: dbGetMealPlanEntries(draft.date, draft.date),
      householdServings: useSettingsStore.getState().householdServings,
      now: new Date().toISOString(),
    });

    dbInsertMealPlanEntry(entry);
    patchInRange(set, get, entry);
    reconcileMealSlot(get, entry);
    createExtraMealSlotTask(get, entry);
    reconcileMealEvent(entry);
    // Planning a recipe answers its Up Next bookmark: it's on the week now, and
    // left bookmarked it sat at the top of Recipes as something still to plan.
    // The undo puts the bookmark back where it was.
    const unbookmarked = recipe?.upNext ? recipe : null;
    if (unbookmarked) useRecipeStore.getState().setUpNext(unbookmarked.id, false);
    get().setLastAction({
      label: `Planned “${entry.title}”`,
      undo: () => {
        if (unbookmarked) useRecipeStore.getState().setUpNext(unbookmarked.id, true, unbookmarked.upNextOrder);
        dropCookTask(entry.id);
        dropMealEvent(entry.id);
        dbDeleteMealPlanEntry(entry.id);
        set(s => ({ entries: s.entries.filter(e => e.id !== entry.id) }));
        // After the delete, never before: the slot's task reads the slot as it
        // now stands, and an emptied slot is what turns "Make Chili" back into
        // "Choose dinner". Same ordering everywhere a meal is removed below.
        reconcileMealSlot(get, entry);
      },
    });
    return entry;
  },

  moveEntry(id, to) {
    const entry = get().entries.find(e => e.id === id);
    if (!entry) return;
    const date = to.date ?? entry.date;
    const slot = to.slot ?? entry.slot;
    if (date === entry.date && slot === entry.slot) return;

    const moved: MealPlanEntry = {
      ...entry,
      date,
      slot,
      sortOrder: nextSortOrder(dbGetMealPlanEntries(date, date), date, slot),
    };
    dbUpdateMealPlanEntry(moved);
    set(s => ({ entries: sortMealEntries(s.entries.filter(e => e.id !== id)) }));
    patchInRange(set, get, moved);
    // Moving the meal moves its cook task: the day and the slot are two of the
    // three fields the entry owns on it. The calendar event carries both too —
    // the day it sits on and the slot in its title.
    reconcileMealSlot(get, moved);
    // And the slot it vacated — a move is two slots changing, and only one of
    // them is the one being moved to. Without this, dragging dinner to Friday
    // leaves Thursday's row still saying "Make Chili" for a meal that isn't
    // there any more. A no-op when the move stayed inside one slot.
    reconcileMealSlot(get, entry);
    reconcileMealEvent(moved);
    get().setLastAction({
      label: `Moved “${entry.title}”`,
      redo: () => get().moveEntry(id, to),
      undo: () => {
        dbUpdateMealPlanEntry(entry);
        set(s => ({ entries: sortMealEntries(s.entries.filter(e => e.id !== id)) }));
        patchInRange(set, get, entry);
        reconcileMealSlot(get, entry);
        reconcileMealSlot(get, moved);
        reconcileMealEvent(entry);
      },
    });
  },

  removeEntry(id) {
    // Through SQLite like the setters below: Today's meal picker takes a meal
    // back off a day the plan screen never loaded.
    const entry = resolveEntry(get, id);
    // Before the row goes: the meal is the only thing that knows this task was
    // its. A cook task already completed is left alone — it's history now, the
    // same call deleteGroup makes about a stack's past occurrences.
    dropCookTask(id);
    dropMealEvent(id);
    dbDeleteMealPlanEntry(id);
    set(s => ({ entries: s.entries.filter(e => e.id !== id) }));
    if (entry) reconcileMealSlot(get, entry);
    if (entry) {
      get().setLastAction({
        label: `Removed “${entry.title}”`,
        destructive: true,
        redo: () => get().removeEntry(id),
        undo: () => {
          dbInsertMealPlanEntry(entry);
          patchInRange(set, get, entry);
          reconcileMealSlot(get, entry);
          reconcileMealEvent(entry);
        },
      });
    }
  },

  renameEntry(id, title) {
    const entry = get().entries.find(e => e.id === id);
    // A backed entry's title says what it's backed by — a recipe's live name, or
    // the leftover-and-its-age captured at plan time — so neither is
    // independently editable here. Free text is the only thing this renames,
    // and a meal whose recipe was deleted is free text in all but the pointer.
    if (!entry || entry.leftoverId) return;
    const dangling = recipeIsGone(entry, useRecipeStore.getState());
    if (entry.recipeId && !dangling) return;
    const cleaned = cleanMealTitle(title);
    if (!cleaned || cleaned === entry.title) return;
    // Renaming it says it's a different meal now, so the dead pointer goes and
    // takes the two facts about cooking that recipe with it: its choice picks,
    // and a scale nothing could change any more (Scale is only offered for a
    // recipe that resolves), which would otherwise sit on "Tacos" as "2×" for
    // good. A recipe that came back by sync afterwards isn't this meal.
    const renamed: MealPlanEntry = dangling
      ? { ...entry, title: cleaned, recipeId: null, recipeChoices: [], recipeOverrides: [], itemPicks: [], recipeScale: 1 }
      : { ...entry, title: cleaned };
    dbUpdateMealPlanEntry(renamed);
    set(s => ({ entries: s.entries.map(e => e.id === id ? renamed : e) }));
    reconcileMealSlot(get, renamed);
    reconcileMealEvent(renamed);
    // The only single-entry mutation here that used to write without one.
    get().setLastAction({
      label: `Renamed “${entry.title}”`,
      undo: () => {
        dbUpdateMealPlanEntry(entry);
        set(s => ({ entries: s.entries.map(e => e.id === id ? entry : e) }));
        reconcileMealSlot(get, entry);
        reconcileMealEvent(entry);
      },
    });
  },

  // These four resolve through SQLite, since the recipe page and Today's log
  // prompt can set up a meal on a day the plan screen never loaded.
  setRecipeChoices(id, recipeChoices) {
    const entry = resolveEntry(get, id);
    if (!entry) return;
    const chosen: MealPlanEntry = { ...entry, recipeChoices };
    dbUpdateMealPlanEntry(chosen);
    set(s => ({ entries: s.entries.map(e => e.id === id ? chosen : e) }));
  },

  setRecipeOverrides(id, recipeOverrides) {
    const entry = resolveEntry(get, id);
    if (!entry) return;
    const next: MealPlanEntry = { ...entry, recipeOverrides };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
  },

  setItemPicks(id, itemPicks) {
    const entry = resolveEntry(get, id);
    if (!entry) return;
    const next: MealPlanEntry = { ...entry, itemPicks };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
  },

  setRecipeScale(id, scale) {
    const entry = resolveEntry(get, id);
    if (!entry) return;
    const next = normalizeScale(scale);
    if (next === normalizeScale(entry.recipeScale)) return;
    const scaled: MealPlanEntry = { ...entry, recipeScale: next };
    dbUpdateMealPlanEntry(scaled);
    set(s => ({ entries: s.entries.map(e => e.id === id ? scaled : e) }));
  },

  setCooked(id, cooked) {
    // Resolved through SQLite when it isn't in the loaded window. The `.map`
    // below is then a no-op, which is exactly right: an entry outside the
    // window has no business being added to `entries` (see patchInRange), and
    // the next loadRange reads the written row.
    const entry = resolveEntry(get, id);
    if (!entry || !!entry.cookedAt === cooked) return;
    const next: MealPlanEntry = { ...entry, cookedAt: cooked ? new Date().toISOString() : null };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
    // Set in both directions: a cooking raises the recap, and un-ticking
    // retracts whatever the last one raised, so a stale sheet for last night's
    // dinner can't outlive the meal it was about.
    //
    // Written before `markConsumedOpened` below because the opening doesn't
    // change what the sheet will find: `probablyHaveReason` reads assertions,
    // the freezer and purchase history, and `openedAt` is none of the three, so
    // the sheet recomputing its rows live still lands on the same set.
    set({ cookRecap: cooked ? cookRecapFor(next) : null });
    // Ticking the meal is finishing the cook, so its timers end with it (see
    // finishCookForRecipe). Un-ticking never restarts one.
    if (cooked && next.recipeId) {
      useRecipeStore.getState().stopCookTimer(next.recipeId);
      useRecipeStore.getState().stopPrepTimer(next.recipeId);
    }
    if (cooked) markConsumedOpened(next);
    // Ticking the meal ticks its task, and un-ticking un-ticks it. The
    // ping-pong this would otherwise cause is broken by the guard above plus
    // the one in completeTask: whichever side moves first has already written
    // its own state by the time the other calls back, so the callee returns
    // early. Don't remove either guard.
    syncCookTaskCompletion(next, cooked);
    // With the meal strip on there is no task to tick, so the meal's coins are
    // paid (or, un-ticked, taken back) here instead. A no-op with it off.
    useTaskStore.getState().syncMealStripCoins(next.date, true);
    // Eating a leftover-backed meal is what empties the container, so ask
    // whether that was the last of it. Here rather than only in completeTask,
    // which used to be the one place it was asked: a meal marked cooked with no
    // task behind it (the meal plan's toggle, Today's meal row, the meal strip)
    // never asked. completeTask asking as well sets the same id, a no-op.
    if (cooked && next.leftoverId) {
      // Lazily, like reconcileLeftoverUseUp below: the leftover store imports this one.
      const { useLeftoverStore } = require('./useLeftoverStore') as typeof import('./useLeftoverStore');
      useLeftoverStore.getState().askFinishLeftover(next.leftoverId);
    }
    // The task's own completion raises the log offer when there was a task to
    // complete; this covers the meal that had none. Raising it twice for one
    // that did writes the same pending offer twice, which is a no-op.
    //
    // Not for a recipe: marking it cooked says the pan is off the heat, not
    // that anyone has eaten, and the offer arrived with nothing to log yet.
    // The Eat step and the meal's own "Log" button ask when the plate is
    // there. A meal with no recipe (a snack, takeout) is cooked and eaten in
    // one tap, so it still asks.
    if (cooked && !next.recipeId) offerMealLog(next);
  },

  setCookTask(id, value) {
    const entry = resolveEntry(get, id);
    if (!entry || entry.cookTask === value) return;
    const next: MealPlanEntry = { ...entry, cookTask: value };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
    // The one path that may create a meal task outside the daily pass, and the
    // exception proves the rule: every other caller of reconcileMealSlot is a
    // *plan* change, where creating on demand would hand back the row the user
    // swiped away. This is the user asking for the row in as many words, from
    // the meal's own sheet. So an explicit per-meal "yes" beats the day's set
    // of meals in both directions, exactly as the cook task's own tri-state
    // beat the global setting — a lunch you cook once a month can have a task
    // without lunch being a meal you want asked about every day.
    if (value === true) createMealSlotTask(get, next);
    reconcileMealSlot(get, next);
  },

  setShopTask(id, value) {
    const entry = resolveEntry(get, id);
    if (!entry || entry.shopTask === value) return;
    const next: MealPlanEntry = { ...entry, shopTask: value };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
    // No reconcile and no create — see the interface note. The generator's own
    // sweep owns both directions here, and a `false` written by a delete has
    // already taken the row away by the time this runs.
  },

  setThawTask(id, value) {
    const entry = resolveEntry(get, id);
    if (!entry || (entry.thawTask ?? null) === value) return;
    const next: MealPlanEntry = { ...entry, thawTask: value };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
    // No reconcile and no create, for setShopTask's reason.
  },

  setLogMeal(id, value) {
    const entry = resolveEntry(get, id);
    if (!entry || entry.logMeal === value) return;
    const next: MealPlanEntry = { ...entry, logMeal: value };
    dbUpdateMealPlanEntry(next);
    set(s => ({ entries: s.entries.map(e => e.id === id ? next : e) }));
    // Nothing to reconcile: this gates an offer made at finish time rather
    // than a row on a list, so there is no task to create or tear down.
  },

  setCookedPaired(id, cooked) {
    const entry = resolveEntry(get, id);
    if (!entry || !!entry.cookedAt === cooked) return null;

    get().setCooked(id, cooked);

    // Only a cooking bumps the recipe, exactly as MealPlanScreen's setCooked
    // has it — un-ticking is "not cooked now", and cookCount only ever rises.
    const recipe = cooked && entry.recipeId
      ? useRecipeStore.getState().recipes.find(r => r.id === entry.recipeId)
      : undefined;
    const before = recipe ? useRecipeStore.getState().markCooked(recipe.id) : null;

    // Nothing to raise here: `setCooked` above already put the recap up, and
    // it carries the leftovers question that used to be this path's alone.
    return () => {
      get().setCooked(id, !cooked);
      if (recipe && before) useRecipeStore.getState().restoreCookStats(recipe.id, before);
    };
  },

  finishCookForRecipe(recipeId) {
    // A cooking that is finished ends its timer: CookingBar and the Live
    // Activity all read "timer running" as "still cooking", so a run
    // left going kept announcing a dish that was already on the table. A no-op
    // when nothing is running or banked, and the Live Activity's Done already
    // stops it first (deepLinks), so the elapsed run is banked exactly once.
    // Snapshotted first, so undoing "Cooked X" puts a still-running cook back
    // rather than leaving the timer stopped and its minutes logged.
    const timers = useRecipeStore.getState().cookTimerSnapshot(recipeId);
    const restoreTimers = () => { if (timers) useRecipeStore.getState().restoreCookTimers(recipeId, timers); };
    useRecipeStore.getState().stopCookTimer(recipeId);
    // The prep timer too, which Start cooking paused rather than stopped: its
    // time belongs to this cooking, and left banked the next one resumed it.
    useRecipeStore.getState().stopPrepTimer(recipeId);
    const dayKey = dayKeyOf(getLogicalToday());
    // Read straight from SQLite rather than from `entries`, which holds only
    // whatever window the plan screen last asked for and is empty until someone
    // opens it. A cook timer started from the recipe library must not miss the
    // meal it was planned as just because that screen was never visited.
    const entry = cookEntryForRecipe(dbGetMealPlanEntries(dayKey, dayKey), recipeId, dayKey);
    const recipes = useRecipeStore.getState().recipes;

    if (entry) {
      const undo = get().setCookedPaired(entry.id, true);
      // Non-null by construction — cookEntryForRecipe only returns rows that
      // aren't cooked yet — but the pairing owns that rule, not this.
      if (undo) {
        get().setLastAction({
          label: `Cooked “${titleForEntry(entry, recipeIndex(recipes))}”`,
          redo: () => get().finishCookForRecipe(recipeId),
          undo: () => { undo(); restoreTimers(); },
        });
      }
      return;
    }

    // Nothing on today's plan, so there is no row to tick and no post-cook
    // sheet to raise (see CookRecap, which is built around an entry id). The
    // cooking still happened, so the recipe's own counters still move.
    const recipe = recipes.find(r => r.id === recipeId);
    if (!recipe) return;
    const before = useRecipeStore.getState().markCooked(recipeId);
    if (!before) return;
    get().setLastAction({
      label: `Cooked “${recipe.name}”`,
      redo: () => get().finishCookForRecipe(recipeId),
      undo: () => { useRecipeStore.getState().restoreCookStats(recipeId, before); restoreTimers(); },
    });
  },

  bulkDeleteEntries(ids) {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    // Captured before the rows go — the slot each meal occupied is the only
    // thing that says which meal tasks now have nothing behind them.
    const removed = ids
      .map(id => get().entries.find(e => e.id === id) ?? dbGetMealPlanEntry(id))
      .filter((e): e is MealPlanEntry => !!e);
    const vacated = removed.map(e => ({ date: e.date, slot: e.slot }));
    ids.forEach(dropCookTask);
    ids.forEach(dropMealEvent);
    ids.forEach(id => dbDeleteMealPlanEntry(id));
    set(s => ({ entries: s.entries.filter(e => !idSet.has(e.id)) }));
    // After the delete, never before: reconcileMealSlot reads the slot's
    // current contents off this same `entries` array, and a reconcile run
    // before the filter above still sees the just-removed meal as planned —
    // so the live task never reverts to "Choose dinner". Same ordering
    // removeEntry and copyWeek's undo already keep; this was the one path
    // that had it backwards.
    vacated.forEach(e => reconcileMealSlot(get, e));
    if (removed.length === 0) return;
    // One entry for the batch, putting each meal back the way removeEntry's
    // own undo does.
    get().setLastAction({
      label: removed.length === 1
        ? `Removed “${removed[0].title}”`
        : `Removed ${removed.length} meals`,
      destructive: true,
      redo: () => get().bulkDeleteEntries(removed.map(e => e.id)),
      undo: () => {
        for (const entry of removed) {
          dbInsertMealPlanEntry(entry);
          patchInRange(set, get, entry);
        }
        for (const entry of removed) {
          reconcileMealSlot(get, entry);
          reconcileMealEvent(entry);
        }
      },
    });
  },

  bulkMoveEntries(ids, to) {
    const targets = resolveBulkMoveTargets(get().entries, ids, to);
    if (targets.length === 0) return;
    const byId = new Map(get().entries.map(e => [e.id, e]));
    // Captured before any row is touched, so undo restores each entry's own
    // original date/slot/sortOrder rather than one shared destination.
    const originals = targets.map(({ id }) => byId.get(id)!);

    // Entries landing in the same (date, slot) this batch are numbered against
    // each other, not just against what's already on the table — read once per
    // destination and incremented locally, the same "land at the end" rule
    // nextSortOrder gives a single move.
    const destBase = new Map<string, number>();
    const moved: MealPlanEntry[] = targets.map(({ id, date, slot }) => {
      const entry = byId.get(id)!;
      const key = `${date}|${slot}`;
      const sortOrder = destBase.has(key)
        ? destBase.get(key)!
        : nextSortOrder(dbGetMealPlanEntries(date, date), date, slot);
      destBase.set(key, sortOrder + 1);
      return { ...entry, date, slot, sortOrder };
    });

    moved.forEach(dbUpdateMealPlanEntry);
    const movedIds = new Set(moved.map(e => e.id));
    set(s => ({ entries: sortMealEntries(s.entries.filter(e => !movedIds.has(e.id))) }));
    moved.forEach(entry => patchInRange(set, get, entry));
    moved.forEach(e => reconcileMealSlot(get, e));
    // The slots they came from, for moveEntry's reason one row at a time.
    originals.forEach(e => reconcileMealSlot(get, e));
    moved.forEach(e => reconcileMealEvent(e));

    get().setLastAction({
      label: `${moved.length} meal${moved.length === 1 ? '' : 's'} moved`,
      redo: () => get().bulkMoveEntries(ids, to),
      undo: () => {
        originals.forEach(dbUpdateMealPlanEntry);
        set(s => ({ entries: sortMealEntries(s.entries.filter(e => !movedIds.has(e.id))) }));
        originals.forEach(entry => patchInRange(set, get, entry));
        originals.forEach(e => reconcileMealSlot(get, e));
        moved.forEach(e => reconcileMealSlot(get, e));
        originals.forEach(e => reconcileMealEvent(e));
      },
    });
  },

  bulkReplaceItem(ids, replacement) {
    const title = cleanMealTitle(replacement.title);
    if (!title || ids.length === 0) return;
    const idSet = new Set(ids);
    const toUpdate = get().entries.filter(e => idSet.has(e.id));
    if (toUpdate.length === 0) return;

    const recipesById = recipeIndex(useRecipeStore.getState().recipes);
    const household = useSettingsStore.getState().householdServings;
    const updated = toUpdate.map(e => replacedMealEntry(e, { recipeId: replacement.recipeId, title }, recipesById, household));
    updated.forEach(dbUpdateMealPlanEntry);
    const byId = new Map(updated.map(e => [e.id, e]));
    set(s => ({ entries: s.entries.map(e => byId.get(e.id) ?? e) }));
    // Retitles the cook tasks, and can create or remove them outright: swapping
    // a free-text night for a recipe is exactly the change that makes a meal
    // qualify. `cookTask` is deliberately kept by the replace (see the note on
    // the servings surviving a swap for the same reason), so an explicit
    // per-meal answer isn't quietly undone by changing what's cooked.
    updated.forEach(e => reconcileMealSlot(get, e));
    // The replacement names no leftover, so the one each meal used to eat has
    // to be asked about from the original: it isn't planned any more, and its
    // use-up task may need to come back (#2932).
    toUpdate.forEach(e => reconcileSlotLeftovers(get, e));
    updated.forEach(e => reconcileMealEvent(e));

    get().setLastAction({
      label: `${updated.length} meal${updated.length === 1 ? '' : 's'} replaced`,
      undo: () => {
        toUpdate.forEach(dbUpdateMealPlanEntry);
        const originalById = new Map(toUpdate.map(e => [e.id, e]));
        set(s => ({ entries: s.entries.map(e => originalById.get(e.id) ?? e) }));
        toUpdate.forEach(e => reconcileMealSlot(get, e));
        toUpdate.forEach(e => reconcileMealEvent(e));
      },
    });
  },

  saveEntryAsRecipe(id) {
    const entry = get().entries.find(e => e.id === id);
    if (!entry || entry.leftoverId) return null;
    const library = useRecipeStore.getState();
    // Only a typed meal, which a meal whose recipe was deleted is (see
    // renameEntry): one whose recipe still resolves has nothing to save.
    if (entry.recipeId && !recipeIsGone(entry, library)) return null;
    const existing = recipeNamedLike(entry.title, library.recipes);
    const recipe = existing ?? library.addRecipe(entry.title);
    if (!recipe) return null;
    get().bulkReplaceItem([id], { recipeId: recipe.id, title: recipe.name });
    return { recipe, created: !existing };
  },

  retitleRecipeEntries(recipeId, name) {
    const title = cleanMealTitle(name);
    if (!title) return;
    // The pool names recipes too, and reads the same title the plan does.
    const stalePool = get().pool.filter(e => e.recipeId === recipeId && e.title !== title);
    if (stalePool.length > 0) {
      stalePool.forEach(e => dbUpdateWeekPoolEntry(e.id, { title }));
      const ids = new Set(stalePool.map(e => e.id));
      set(s => ({ pool: s.pool.map(e => (ids.has(e.id) ? { ...e, title } : e)) }));
    }
    // A leftover carrying a recipe id would be a row that somehow holds both
    // backings (see MealPlanEntry.leftoverId); its title is the container's,
    // captured with its age, and isn't the recipe's to rewrite.
    const stale = dbGetMealPlanEntriesForRecipe(recipeId).filter(e => !e.leftoverId && e.title !== title);
    if (stale.length === 0) return;
    const retitled = stale.map((e): MealPlanEntry => ({ ...e, title }));
    retitled.forEach(e => dbUpdateMealPlanEntry(e));
    const byId = new Map(retitled.map(e => [e.id, e]));
    set(s => ({ entries: s.entries.map(e => byId.get(e.id) ?? e) }));
    retitled.forEach(e => reconcileMealSlot(get, e));
    retitled.forEach(e => reconcileMealEvent(e));
  },

  reconcileRecipeSlots(recipeIds) {
    for (const recipeId of new Set(recipeIds)) {
      // reconcileMealSlot returns straight away for a slot with no live task,
      // which is every past night, so reaching the whole history costs little.
      dbGetMealPlanEntriesForRecipe(recipeId).forEach(e => reconcileMealSlot(get, e));
    }
  },

  bulkSetCooked(ids, cooked) {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const cookedAt = cooked ? new Date().toISOString() : null;
    // Idempotent per entry, same as markCooked: an entry already at the
    // target state isn't written again.
    const toUpdate = get().entries.filter(e => idSet.has(e.id) && !!e.cookedAt !== cooked);
    if (toUpdate.length === 0) return;

    const updated = toUpdate.map((e): MealPlanEntry => ({ ...e, cookedAt }));
    updated.forEach(dbUpdateMealPlanEntry);
    const byId = new Map(updated.map(e => [e.id, e]));
    set(s => ({ entries: s.entries.map(e => byId.get(e.id) ?? e) }));
    updated.forEach(e => syncCookTaskCompletion(e, cooked));
    // As setCooked: with the meal strip on, the meals' coins move here.
    const days = new Set(updated.map(e => e.date));
    days.forEach(day => useTaskStore.getState().syncMealStripCoins(day, true));

    // Restores each entry's own original cookedAt, not just the opposite of
    // `cooked` — same reasoning as bulkMoveEntries' `originals`. Never touches
    // recipe cookCount either direction, matching bulkSetCooked itself.
    get().setLastAction({
      label: cooked
        ? `${toUpdate.length} meal${toUpdate.length === 1 ? '' : 's'} marked cooked`
        : `${toUpdate.length} meal${toUpdate.length === 1 ? '' : 's'} marked not cooked`,
      redo: () => get().bulkSetCooked(ids, cooked),
      undo: () => {
        toUpdate.forEach(dbUpdateMealPlanEntry);
        const originalById = new Map(toUpdate.map(e => [e.id, e]));
        set(s => ({ entries: s.entries.map(e => originalById.get(e.id) ?? e) }));
        toUpdate.forEach(e => syncCookTaskCompletion(e, !!e.cookedAt));
        days.forEach(day => useTaskStore.getState().syncMealStripCoins(day, true));
      },
    });
  },

  stampAddedToList(weekStartKey) {
    const next = { ...get().addedToListAt, [weekStartKey]: new Date().toISOString() };
    dbSetMealPlanAddedToList(next);
    set({ addedToListAt: next });
  },

  copyWeek(fromStartKey, toStartKey) {
    const source = dbGetMealPlanEntries(fromStartKey, shiftDayKey(fromStartKey, 6));
    const shift = differenceInCalendarDays(dayKeyToDate(toStartKey), dayKeyToDate(fromStartKey));
    const { kept, skipped } = withoutPastDays(
      weekCopyDrafts(source, shift), dayKeyOf(getLogicalToday()), shiftDayKey(toStartKey, 6),
    );
    if (kept.length === 0) return 0;

    const created = kept.map(copyRow);
    return writeCopies(
      set, get, created,
      copiedLabel(`Copied ${created.length} meal${created.length === 1 ? '' : 's'}`, skipped),
    );
  },

  slotsToCopyFrom(fromStartKey, toStartKey) {
    return slotsToCopy(
      dbGetMealPlanEntries(fromStartKey, shiftDayKey(fromStartKey, 6)),
      dbGetMealPlanEntries(toStartKey, shiftDayKey(toStartKey, 6)),
    );
  },

  copySlotFromWeek(fromStartKey, toStartKey, slot) {
    const source = dbGetMealPlanEntries(fromStartKey, shiftDayKey(fromStartKey, 6));
    const target = dbGetMealPlanEntries(toStartKey, shiftDayKey(toStartKey, 6));
    if (!slotsToCopy(source, target).includes(slot)) return 0;
    const shift = differenceInCalendarDays(dayKeyToDate(toStartKey), dayKeyToDate(fromStartKey));
    // The source's sortOrder carries, as in a week copy: the slot is empty
    // all week on this side, so there's nothing for it to land among.
    const { kept, skipped } = withoutPastDays(
      slotCopyDrafts(source, slot, shift), dayKeyOf(getLogicalToday()), shiftDayKey(toStartKey, 6),
    );
    const created = kept.map(copyRow);
    const n = created.length;
    return writeCopies(
      set, get, created,
      copiedLabel(`Copied ${n} ${n === 1 ? slotLabel(slot).toLowerCase() : slotPlural(slot)}`, skipped),
    );
  },

  copyEntryTo(id, dates) {
    // Window-scoped like every read here but the cook-task link's (see
    // resolveEntry): the meal being copied is one somebody has open.
    const source = get().entries.find(e => e.id === id);
    if (!source) return 0;
    const targets = [...new Set(dates)].filter(date => date !== source.date);
    const drafts = targets.flatMap(date => {
      const day = dbGetMealPlanEntries(date, date);
      if (daysWithMeal(day, source).has(date)) return [];
      const draft = mealCopyDraft(source, date);
      // At the end of what that day's slot already has, as planMeal places a
      // meal; the source's own position means nothing on another day.
      return draft ? [{ ...draft, sortOrder: nextSortOrder(day, date, draft.slot) }] : [];
    });
    if (drafts.length === 0) return 0;

    const created = drafts.map(copyRow);
    return writeCopies(
      set, get, created,
      `Copied “${source.title}” to ${created.length} day${created.length === 1 ? '' : 's'}`,
    );
  },

  listRowsLeftBy(gone) {
    const recipesById = recipeIndex(useRecipeStore.getState().recipes);
    const goneRecipeIds = new Set<string>();
    for (const e of gone) {
      if (e.cookedAt || !e.recipeId) continue;
      for (const id of mealCreditIds(e.recipeId, recipesById)) goneRecipeIds.add(id);
    }
    if (goneRecipeIds.size === 0) return [];

    const todayKey = dayKeyOf(getLogicalToday());
    const neededRecipeIds = new Set<string>();
    for (const e of dbGetMealPlanEntries(todayKey, shiftDayKey(todayKey, STILL_PLANNED_HORIZON_DAYS))) {
      if (e.cookedAt || !e.recipeId) continue;
      for (const id of mealCreditIds(e.recipeId, recipesById)) neededRecipeIds.add(id);
    }
    const { items, listEntries } = useGroceryStore.getState();
    return rowsLeftBehind({ goneRecipeIds, neededRecipeIds, items, listEntries });
  },

  findPlannedWeekBefore(beforeStartKey, maxWeeksBack) {
    for (let back = 1; back <= maxWeeksBack; back += 1) {
      const start = shiftDayKey(beforeStartKey, -7 * back);
      if (dbGetMealPlanEntries(start, shiftDayKey(start, 6)).length > 0) return start;
    }
    return null;
  },

  refreshPool() {
    set({ pool: dbGetAllWeekPoolEntries() });
  },

  addToPool(weekStart, meal) {
    const title = cleanMealTitle(meal.title);
    if (!title) return null;
    const recipeId = meal.recipeId ?? null;
    const sameWeek = get().pool.filter(e => e.weekStart === weekStart);
    const entry: WeekPoolEntry = {
      id: generateId(),
      weekStart,
      recipeId,
      title,
      sortOrder: sameWeek.reduce((m, e) => Math.max(m, e.sortOrder), 0) + 1,
      createdAt: new Date().toISOString(),
    };
    dbInsertWeekPoolEntry(entry);
    set(s => ({ pool: [...s.pool, entry] }));
    // Choosing a recipe for the week answers its Up Next bookmark, as planning
    // it on a day does (see planMeal).
    const recipe = recipeId ? useRecipeStore.getState().recipes.find(r => r.id === recipeId) : undefined;
    const unbookmarked = recipe?.upNext ? recipe : null;
    if (unbookmarked) useRecipeStore.getState().setUpNext(unbookmarked.id, false);
    get().setLastAction({
      label: `Added “${entry.title}” to the week`,
      redo: () => { get().addToPool(weekStart, meal); },
      undo: () => {
        if (unbookmarked) useRecipeStore.getState().setUpNext(unbookmarked.id, true, unbookmarked.upNextOrder);
        dbDeleteWeekPoolEntry(entry.id);
        set(s => ({ pool: s.pool.filter(e => e.id !== entry.id) }));
      },
    });
    return entry;
  },

  removeFromPool(id) {
    const entry = get().pool.find(e => e.id === id);
    if (!entry) return;
    dbDeleteWeekPoolEntry(id);
    set(s => ({ pool: s.pool.filter(e => e.id !== id) }));
    get().setLastAction({
      label: `Removed “${entry.title}”`,
      destructive: true,
      redo: () => get().removeFromPool(id),
      undo: () => {
        dbInsertWeekPoolEntry(entry);
        set(s => ({ pool: [...s.pool, entry] }));
      },
    });
  },

  placePoolEntry(id, to) {
    const row = get().pool.find(e => e.id === id);
    if (!row) return null;
    // planMeal's own undo entry is suppressed so the placement is one step:
    // taking it back must also put the pool row back.
    let planned: MealPlanEntry | null = null;
    withReplay(() => {
      planned = get().planMeal({
        date: to.date,
        slot: to.slot,
        recipeId: row.recipeId,
        title: row.title,
      });
    });
    if (!planned) return null;
    const placed: MealPlanEntry = planned;
    dbDeleteWeekPoolEntry(id);
    set(s => ({ pool: s.pool.filter(e => e.id !== id) }));
    get().setLastAction({
      label: `Planned “${row.title}”`,
      redo: () => { get().placePoolEntry(id, to); },
      undo: () => {
        dropCookTask(placed.id);
        dropMealEvent(placed.id);
        dbDeleteMealPlanEntry(placed.id);
        set(s => ({ entries: s.entries.filter(e => e.id !== placed.id) }));
        reconcileMealSlot(get, placed);
        dbInsertWeekPoolEntry(row);
        set(s => ({ pool: [...s.pool, row] }));
      },
    });
    return placed;
  },

  sendToPool(entryId, weekStart) {
    const entry = get().entries.find(e => e.id === entryId) ?? dbGetMealPlanEntry(entryId);
    if (!entry || entry.cookedAt || entry.leftoverId) return false;
    const answered = (entry.recipeChoices?.length ?? 0) > 0
      || (entry.recipeOverrides?.length ?? 0) > 0
      || (entry.itemPicks?.length ?? 0) > 0;
    if (answered) return false;
    dropCookTask(entry.id);
    dropMealEvent(entry.id);
    dbDeleteMealPlanEntry(entry.id);
    set(s => ({ entries: s.entries.filter(e => e.id !== entry.id) }));
    reconcileMealSlot(get, entry);
    const sameWeek = get().pool.filter(e => e.weekStart === weekStart);
    const row: WeekPoolEntry = {
      id: generateId(),
      weekStart,
      recipeId: entry.recipeId,
      title: entry.title,
      sortOrder: sameWeek.reduce((m, e) => Math.max(m, e.sortOrder), 0) + 1,
      createdAt: new Date().toISOString(),
    };
    dbInsertWeekPoolEntry(row);
    set(s => ({ pool: [...s.pool, row] }));
    get().setLastAction({
      label: `Took “${entry.title}” off its day`,
      undo: () => {
        dbDeleteWeekPoolEntry(row.id);
        set(s => ({ pool: s.pool.filter(e => e.id !== row.id) }));
        dbInsertMealPlanEntry(entry);
        patchInRange(set, get, entry);
        reconcileMealSlot(get, entry);
        reconcileMealEvent(entry);
      },
    });
    return true;
  },

  carryPoolOver(fromWeekStart, toWeekStart) {
    if (fromWeekStart === toWeekStart) return 0;
    const moving = get().pool.filter(e => e.weekStart === fromWeekStart);
    if (moving.length === 0) return 0;
    const base = get().pool
      .filter(e => e.weekStart === toWeekStart)
      .reduce((m, e) => Math.max(m, e.sortOrder), 0);
    const moved = moving.map((e, i) => ({ ...e, weekStart: toWeekStart, sortOrder: base + i + 1 }));
    moved.forEach(e => dbUpdateWeekPoolEntry(e.id, { weekStart: e.weekStart, sortOrder: e.sortOrder }));
    const ids = new Set(moving.map(e => e.id));
    set(s => ({ pool: [...s.pool.filter(e => !ids.has(e.id)), ...moved] }));
    get().setLastAction({
      label: `${moved.length} meal${moved.length === 1 ? '' : 's'} moved to next week`,
      redo: () => { get().carryPoolOver(fromWeekStart, toWeekStart); },
      undo: () => {
        moving.forEach(e => dbUpdateWeekPoolEntry(e.id, { weekStart: e.weekStart, sortOrder: e.sortOrder }));
        set(s => ({ pool: [...s.pool.filter(e => !ids.has(e.id)), ...moving] }));
      },
    });
    return moved.length;
  },

  purgeOldEntries() {
    const cutoff = mealPlanPurgeCutoffKey();
    const removed = dbPurgeOldMealPlanEntries(cutoff);
    if (dbPurgeOldWeekPoolEntries(cutoff) > 0) set({ pool: dbGetAllWeekPoolEntries() });
    if (removed > 0) {
      // The loaded window can overlap the horizon (someone paging back through
      // spring), so memory has to follow the delete rather than wait for the
      // next load.
      set(s => ({ entries: s.entries.filter(e => e.date >= cutoff) }));
    }

    // Bounds the stamp map the same way the prune bounds entries — nothing
    // else ever removes a key from it, so without this it would grow for as
    // long as the user keeps adding weeks to their list.
    const stamps = get().addedToListAt;
    const trimmed = Object.fromEntries(Object.entries(stamps).filter(([key]) => key >= cutoff));
    if (Object.keys(trimmed).length !== Object.keys(stamps).length) {
      dbSetMealPlanAddedToList(trimmed);
      set({ addedToListAt: trimmed });
    }

    return removed;
  },

  fillCalendarExternalIds(found) {
    const written = new Set(dbFillMealCalendarExternalIds(found));
    if (written.size === 0) return;
    set(s => ({
      entries: s.entries.map(e => (written.has(e.id)
        ? { ...e, calendarEventExternalId: filledExternalId(e.calendarEventId, e.calendarEventExternalId, found) }
        : e)),
    }));
  },

  reconcileSyncedEvents(applied) {
    const plan = mealEventsAfterSync(applied, id => resolveEntry(get, id));
    if (plan.reconcile.length === 0 && plan.remove.length === 0) return;
    // Only with calendar access. Without it (revoked, or EventKit out of
    // reach) `syncMealEvent`'s fallback deletes nothing, creates nothing and
    // returns an empty link, and writing that over the stored one orphans an
    // event this device can no longer name. A local edit has the same
    // exposure, but this runs unasked, in the background, over every meal
    // another device touched.
    // Skipped, the links stay as they are, and the meal's next reconcile once
    // access is back puts its event right.
    void getCalendarPermission()
      .then(permission => {
        if (permission !== 'granted') return;
        // Re-read after the await: the row may have moved on, or gone. The
        // link each reconcile writes back lands on a row another device
        // edited and this one didn't, so it keeps the row's sync stamp
        // (`keepStamp`): restamped, the row would read as this device's edit
        // of a moment ago and win the next merge over the peer's.
        for (const entry of plan.reconcile) {
          const current = resolveEntry(get, entry.id);
          if (current) reconcileMealEvent(current, { keepStamp: true });
        }
        for (const link of plan.remove) void deleteMealEvent(link);
      })
      .catch(() => {});
  },
}, dbTransaction));

/**
 * How far ahead a planned night still counts as wanting its recipe's shopping,
 * for `listRowsLeftBy`. A year: far enough that no real plan reaches past it,
 * and a bound rather than an open end because the query takes one.
 */
const STILL_PLANNED_HORIZON_DAYS = 366;

type SetState = (fn: (s: { entries: MealPlanEntry[] }) => { entries: MealPlanEntry[] }) => void;

/** A copy's draft made into a row: its own id and stamp, and its own event. */
function copyRow(draft: MealCopyDraft): MealPlanEntry {
  return {
    ...draft,
    id: generateId(),
    createdAt: new Date().toISOString(),
    // Its own event, never the source's. See MealCopyDraft.
    calendarEventId: null,
    calendarEventExternalId: null,
  };
}

/**
 * The shared tail of the three copies (`copyWeek`, `copySlotFromWeek`,
 * `copyEntryTo`): writes the rows, brings each night's task and event in
 * line, and registers the one undo that takes every row back off. Returns how
 * many were written.
 */
function writeCopies(
  set: SetState,
  get: () => MealPlanStore,
  created: MealPlanEntry[],
  label: string
): number {
  if (created.length === 0) return 0;
  created.forEach(dbInsertMealPlanEntry);
  created.forEach(entry => patchInRange(set, get, entry));
  created.forEach(e => reconcileMealSlot(get, e));
  created.forEach(e => createExtraMealSlotTask(get, e));
  created.forEach(e => reconcileMealEvent(e));

  const ids = new Set(created.map(e => e.id));
  get().setLastAction({
    label,
    undo: () => {
      created.forEach(e => dropCookTask(e.id));
      created.forEach(e => dropMealEvent(e.id));
      created.forEach(e => dbDeleteMealPlanEntry(e.id));
      set(s => ({ entries: s.entries.filter(e => !ids.has(e.id)) }));
      created.forEach(e => reconcileMealSlot(get, e));
    },
  });
  return created.length;
}

/**
 * Adds a written row to `entries` only when its day falls inside the loaded
 * window — the invariant that makes this store range-scoped rather than a
 * partial copy of the table that grows every time you plan something offscreen.
 */
function patchInRange(
  set: SetState,
  get: () => MealPlanStore,
  entry: MealPlanEntry
): void {
  const { rangeStart, rangeEnd } = get();
  if (!rangeStart || !rangeEnd || !isKeyInRange(entry.date, rangeStart, rangeEnd)) {
    // Outside the window nothing is added, but subscribers still need to hear
    // about the write: Today's meal strip reads its day through
    // `entriesForDayLive` (SQLite) and re-reads only when `entries` changes, so
    // a silent return left a meal planned for today showing "Choose" until the
    // next minute tick. A new array with the same rows is that signal.
    set(s => ({ entries: [...s.entries] }));
    return;
  }
  set(s => ({ entries: sortMealEntries([...s.entries, entry]) }));
}

/**
 * One entry by id, from the loaded window if it's there and from SQLite if it
 * isn't.
 *
 * Every other read in this store is deliberately window-scoped, and stays that
 * way. This exists for the cook-task link (and its public face `entryById`,
 * the recipe link on a meal task) alone, which is inherently cross-screen: a task ticked off on Today knows its entry's id and nothing
 * about which week Meal plan has open — usually none at all, since the store
 * only loads a range once that screen has been visited.
 */
function resolveEntry(get: () => MealPlanStore, id: string): MealPlanEntry | null {
  return get().entries.find(e => e.id === id) ?? dbGetMealPlanEntry(id);
}

/**
 * Everything the post-cook sheet needs, snapshotted at the tick.
 *
 * **Only the facts about *this* cooking are captured; every list is read live
 * by the sheet.** The recipe's ingredients, its leftover parts and its keep-for
 * window all come from the recipe as it now stands, the same call
 * `cookedConsumption`'s rows make — a recipe edited between the tick and the
 * tap should be read as it is, not as it was. What can't be re-derived is what
 * this particular cooking was: which side of each either/or got made, how much
 * of it, and what the meal was called at the time.
 *
 * `canLogLeftovers` carries the two refusals the leftovers offer used to make
 * on its own. One meal already *is* leftovers (`leftoverId`): eating a tub of
 * chilli is what closes that container out, not what fills a new one, which is
 * why the entry sheet swaps its "Log leftovers" row for "Finished the
 * leftovers" on exactly this test. And a meal with no name at all has nothing
 * to call a container — the store refuses a blank title anyway, so the row
 * would be a question leading to a button that can't be pressed.
 */
function cookRecapFor(entry: MealPlanEntry): CookRecap {
  const recipes = useRecipeStore.getState().recipes;
  const recipe = entry.recipeId ? recipes.find(r => r.id === entry.recipeId) : undefined;
  const title = titleForEntry(entry, recipeIndex(recipes));
  return {
    entryId: entry.id,
    title,
    canLogLeftovers: !entry.leftoverId && !!title.trim(),
    // Null rather than the id when the recipe has since been deleted:
    // resolve-or-shrug at the point the pointer is captured, so the sheet's own
    // sections don't each have to repeat the lookup that failed.
    recipeId: recipe ? recipe.id : null,
    recipeName: recipe ? recipe.name : null,
    choices: [...entry.recipeChoices],
    overrides: [...entry.recipeOverrides],
    itemPicks: [...(entry.itemPicks ?? [])],
    scale: normalizeScale(entry.recipeScale),
  };
}

/**
 * Records that a cooking opened the things it was made of.
 *
 * **This is the one claim a cooking is allowed to make on its own**, and the
 * line it stops at is the one `CookRecapSheet` guards: how much of anything
 * is left is a question about real-world amounts that only the person can
 * answer, so consumption is still asked and never inferred. That a packet got
 * *opened*, though, follows from the cooking itself — you cannot cook with a
 * sealed jar — and it was the state the app had no way to hear about unless
 * someone went and toggled it on the item's own sheet, one row at a time.
 *
 * It writes over the same set the sheet asks about (`consumedRows`), so the
 * restraint there carries: only lines the app already claims you have, never a
 * staple, never something it has no catalog row for. A row that turns out to
 * have been finished rather than merely opened is marked out by the sheet and
 * leaves the pantry, which outranks anything said here.
 *
 * **Not retracted by un-cooking, deliberately.** The store cannot tell an undo
 * from an "I haven't cooked this after all", and the same cooking's other
 * write — what `markOutOfMany` marked out from the sheet — isn't retracted
 * either. Resealing is one tap on the item's own sheet.
 */
function markConsumedOpened(entry: MealPlanEntry): void {
  const { items, itemSubs, itemProducts, markOpenedMany } = useGroceryStore.getState();
  const now = new Date();
  const rows = cookedConsumption(entry, useRecipeStore.getState().recipes, items, itemSubs, now, itemProducts);
  markOpenedMany(cookOpenedIds(rows, items), openedAtForCook(entry, dayKeyOf(getLogicalToday()), now));
}

// ─── Meal tasks (#1402, folded into slots) ──────────────────────────────────
//
// The meal plan is the master and the task is the replica; these helpers are
// every write that crosses the line. The projection rules themselves — what a
// slot's task says, which fields the slot owns, when the chain may be rewritten
// — are in utils/mealSlotTasks so jest can reach them.
//
// **Creation is not here.** A meal task belongs to a day and a slot rather than
// to a meal, so the row exists before the meal does and is written once a day
// by useTaskStore.checkMealSlotTasks. What crosses the line here is the update:
// planning dinner rewrites the row from "Choose dinner" to "Make Chili", and
// clearing the slot rewrites it back. The one exception is setCookTask(true),
// which is the user asking for the row in as many words.

/** This meal's live legacy cook task, if it still has one. */
function liveCookTaskFor(entryId: string): Task | undefined {
  return liveGeneratedTask(useTaskStore.getState().tasks, 'mealCook', entryId);
}

/** The recipe's prep + cook time, for the Cook step of a slot's chain — read live, like `useUpOfferFor`. */
function recipeMinutesFor(recipeId: string | null): number | null {
  if (!recipeId) return null;
  const recipe = recipeIndex(useRecipeStore.getState().recipes).get(recipeId);
  return recipe ? totalMinutes(recipe) : null;
}

/** The live meal task for a day and a slot, if there is one. */
function liveMealSlotTask(dayKey: string, slot: MealSlot): Task | undefined {
  return liveGeneratedTask(useTaskStore.getState().tasks, 'mealSlot', mealSlotSourceId(dayKey, slot));
}

/**
 * The source id of the task a dish is covered by: its own for a second or later
 * dish in the slot, the slot's for the first. Read from SQLite for the same
 * reason `slotEntry` is, since a meal can be marked cooked from a week the
 * screen has never loaded.
 */
function mealSlotSourceIdFor(entry: Pick<MealPlanEntry, 'id' | 'date' | 'slot'>): string {
  const first = entriesForSlot(dbGetMealPlanEntries(entry.date, entry.date), entry.date, entry.slot)[0];
  return mealSlotSourceId(entry.date, entry.slot, first && first.id !== entry.id ? entry.id : null);
}

/** The live meal task covering this dish, if there is one. */
function liveMealSlotTaskFor(entry: Pick<MealPlanEntry, 'id' | 'date' | 'slot'>): Task | undefined {
  return liveGeneratedTask(useTaskStore.getState().tasks, 'mealSlot', mealSlotSourceIdFor(entry));
}

/**
 * What is currently in a slot — `entriesForDayLive`'s read-through, narrowed
 * to one slot.
 *
 * The two-step fallback matters here for the same reason it does there:
 * `entries` is the one week the Meal Plan screen has open, and a reconcile
 * can be triggered from well outside it (a bulk move landing next month, an
 * undo after the week was paged away). Reading only the store would report
 * those slots as empty and rewrite a perfectly good task back to "Choose
 * lunch"; reading only SQLite would go to disk for a day already in hand on
 * every mutation.
 */
function slotEntry(get: () => MealPlanStore, dayKey: string, slot: MealSlot): MealPlanEntry | null {
  return entriesForSlot(get().entriesForDayLive(dayKey), dayKey, slot)[0] ?? null;
}

/**
 * Writes a meal task for this meal's slot, if there isn't one and the generator
 * is on at all.
 *
 * Only `setCookTask(true)` reaches this — see the note there on why creation is
 * otherwise `checkMealSlotTasks`' alone. Deliberately not gated on
 * `mealSlotsEnabled`: the slot set says which meals to *ask* about daily, and
 * this is a meal saying it wants a task regardless.
 */
function createMealSlotTask(get: () => MealPlanStore, entry: MealPlanEntry): void {
  if (!useSettingsStore.getState().mealCookTasks) return;
  // The meal strip writes no meal tasks, this one included: the pass would
  // only drop it again at the next foreground (see checkMealSlotTasks).
  if (mealStripOn(useSettingsStore.getState())) return;
  const sourceId = mealSlotSourceId(entry.date, entry.slot);
  const { tasks, addTask } = useTaskStore.getState();
  if (hasAnyGeneratedTask(tasks, 'mealSlot', sourceId)) return;
  ensureGeneratedTaskCategory('mealSlot');
  const planned = slotEntryForTask(entry, useRecipeStore.getState());
  addTask(
    // Re-read after ensureGeneratedTaskCategory, which may have just filled it.
    mealSlotTaskDraft(
      entry.date, entry.slot, planned, useSettingsStore.getState().mealCookTaskCategory,
      recipeMinutesFor(planned?.recipeId ?? null), useSettingsStore.getState().mealSlotStepEstimates
    ),
    derivedId(spawnSeed.generated('mealSlot', sourceId, generatedTaskCountOf(tasks, 'mealSlot', sourceId))),
    { skipCategoryDefault: true, skipTitleRules: true },
  );
}

/**
 * Writes a task for a second (or later) dish planned into a slot that already
 * has its own meal task, so two recipes for dinner are two things to make
 * rather than one "Make X" for whichever came first.
 *
 * Called only where an entry is *created* (planning, copying) and by the daily
 * pass, never from a reconcile: like the slot's own task, creating on every
 * plan change would hand back a row the user swiped away. A slot with no task
 * at all (its generator off, or the user deleted it) gets no extra either,
 * since the slot has already been answered "no".
 */
function createExtraMealSlotTask(get: () => MealPlanStore, entry: MealPlanEntry): void {
  if (!useSettingsStore.getState().mealCookTasks) return;
  if (entry.cookTask === false || entry.cookedAt) return;
  const inSlot = entriesForSlot(get().entriesForDayLive(entry.date), entry.date, entry.slot);
  const at = inSlot.findIndex(e => e.id === entry.id);
  if (at < 1) return;
  const { tasks, addTask } = useTaskStore.getState();
  if (!hasAnyGeneratedTask(tasks, 'mealSlot', mealSlotSourceId(entry.date, entry.slot))) return;
  const sourceId = mealSlotSourceId(entry.date, entry.slot, entry.id);
  if (hasAnyGeneratedTask(tasks, 'mealSlot', sourceId)) return;
  const planned = slotEntryForTask(entry, useRecipeStore.getState());
  addTask(
    mealSlotTaskDraft(
      entry.date, entry.slot, planned, useSettingsStore.getState().mealCookTaskCategory,
      recipeMinutesFor(planned?.recipeId ?? null), useSettingsStore.getState().mealSlotStepEstimates, entry.id
    ),
    derivedId(spawnSeed.generated('mealSlot', sourceId, generatedTaskCountOf(tasks, 'mealSlot', sourceId))),
    { skipCategoryDefault: true, skipTitleRules: true },
  );
}

/**
 * Brings a slot's meal task into line with what the slot now holds.
 *
 * **It never creates one**, which is the difference from the cook-task
 * reconcile it replaces and the reason it doesn't go through
 * `reconcileGeneratedTask`. Creation belongs to `checkMealSlotTasks`, which
 * fires once per logical day — and that once-a-day firing *is* this
 * generator's opt-out (see its doc comment), so a reconcile that created on
 * demand would hand back the lunch task the user swiped away the moment they
 * planned lunch from the meal plan screen instead.
 *
 * So this is the update half only: planning dinner rewrites the row you're
 * looking at from "Choose dinner" into "Make Chili", and clearing the slot
 * again rewrites it back.
 *
 * **A cooked meal is left alone**, the same gate the cook task had: the night
 * has happened, and re-titling the task at that point edits history.
 *
 * Then the use-up tasks of any leftover the change concerns — see
 * `reconcileSlotLeftovers`. The task half is `reconcileMealSlotTask`.
 */
function reconcileMealSlot(
  get: () => MealPlanStore,
  entry: Pick<MealPlanEntry, 'date' | 'slot'> & Partial<Pick<MealPlanEntry, 'leftoverId'>>
): void {
  reconcileMealSlotTask(get, entry);
  reconcileSlotLeftovers(get, entry);
}

/**
 * The leftovers a slot change concerns, their use-up tasks brought into line
 * (#2932): a leftover planned into a meal whose task already says "Eat Chili"
 * has no "Use up Chili" beside it, and moving or clearing that meal gives it
 * back. The rule is `leftoverTasks.plannedMealRowFor`; this is only which
 * leftovers to ask it about.
 *
 * Both halves of a change, the same reason `moveEntry` reconciles both slots:
 * the entry handed in (planned, moved, or just removed, so no longer in the
 * slot) and whatever the slot holds now. Every caller hands in a whole entry,
 * which is where `leftoverId` comes from; the type only says what's read.
 *
 * Runs after the slot's own task, whose presence is half of the rule.
 * Cooking isn't a caller: `setCooked` doesn't reconcile the slot, and a
 * container with some left after the meal is picked up by the next sweep
 * (`reconcileAllLeftoverTasks`, on every foreground) rather than asked about
 * while the "was that the last of it?" prompt is still open.
 */
function reconcileSlotLeftovers(
  get: () => MealPlanStore,
  entry: Pick<MealPlanEntry, 'date' | 'slot'> & Partial<Pick<MealPlanEntry, 'leftoverId'>>
): void {
  const ids = new Set<string>();
  if (entry.leftoverId) ids.add(entry.leftoverId);
  for (const e of entriesForSlot(get().entriesForDayLive(entry.date), entry.date, entry.slot)) {
    if (e.leftoverId) ids.add(e.leftoverId);
  }
  if (ids.size === 0) return;
  // Required lazily, the way useRecipeStore reaches this store: the leftover
  // store reaches the food log and through it the Health bridge at import, and
  // only a slot holding a leftover needs it.
  const { useLeftoverStore } = require('./useLeftoverStore') as typeof import('./useLeftoverStore');
  const { reconcileLeftoverUseUpTask } = useLeftoverStore.getState();
  ids.forEach(id => reconcileLeftoverUseUpTask(id));
}

function reconcileMealSlotTask(get: () => MealPlanStore, entry: Pick<MealPlanEntry, 'date' | 'slot'>): void {
  reconcilePrimaryMealSlotTask(get, entry);
  reconcileExtraMealSlotTasks(get, entry);
}

/**
 * The tasks of a slot's second and later dishes, brought into line with the
 * slot. One whose dish has left the extras (removed, or moved up to first,
 * where the slot's own task now reads it) is dropped, and the rest are
 * rewritten the way the slot's own task is. Never creates; see
 * `createExtraMealSlotTask`.
 */
function reconcileExtraMealSlotTasks(get: () => MealPlanStore, entry: Pick<MealPlanEntry, 'date' | 'slot'>): void {
  const { date: dayKey, slot } = entry;
  const extras = entriesForSlot(get().entriesForDayLive(dayKey), dayKey, slot).slice(1);
  for (const task of liveGeneratedTasksOfKind(useTaskStore.getState().tasks, 'mealSlot')) {
    const source = parseMealSlotSource(task.generatedSourceId);
    if (!source?.entryId || source.dayKey !== dayKey || source.slot !== slot) continue;
    const dish = extras.find(e => e.id === source.entryId);
    if (!dish || dish.cookTask === false) {
      deleteGeneratedTaskQuietly(task.id);
      continue;
    }
    if (dish.cookedAt) continue;
    const planned = slotEntryForTask(dish, useRecipeStore.getState());
    const updates = mealSlotDrift(
      task, dayKey, slot, planned, recipeMinutesFor(planned?.recipeId ?? null),
      useSettingsStore.getState().mealSlotStepEstimates
    );
    if (updates) useTaskStore.getState().updateTask(task.id, updates, { skipPostponeCount: true });
  }
}

function reconcilePrimaryMealSlotTask(get: () => MealPlanStore, entry: Pick<MealPlanEntry, 'date' | 'slot'>): void {
  const { date: dayKey, slot } = entry;
  const live = liveMealSlotTask(dayKey, slot);
  if (!live) return;

  const current = slotEntry(get, dayKey, slot);
  if (current?.cookedAt) return;
  // The per-meal "no" survives the fold — MealPlanEntry.cookTask is still how
  // one meal says it doesn't want a task, and it's the only thing a slot task
  // inherits from the cook task it replaces. The quiet delete writes no opt-out,
  // because this is the app tidying up after the answer, not the user giving
  // one: deleteTask would write `false` back onto a row that already says it.
  if (current?.cookTask === false) {
    deleteGeneratedTaskQuietly(live.id);
    return;
  }

  // A meal whose recipe was deleted reads as the typed meal it now is — see
  // slotEntryForTask. Its minutes come off the same copy, so a gone recipe has
  // none to lend the step it no longer has.
  const planned = slotEntryForTask(current, useRecipeStore.getState());
  const updates = mealSlotDrift(
    live, dayKey, slot, planned, recipeMinutesFor(planned?.recipeId ?? null),
    useSettingsStore.getState().mealSlotStepEstimates
  );
  // skipPostponeCount for reconcileGeneratedTask's reason: this row's date is
  // the slot's date, and dragging Tuesday's dinner to Friday is not the user
  // ducking anything.
  if (updates) useTaskStore.getState().updateTask(live.id, updates, { skipPostponeCount: true });
}

/**
 * Drops this meal's cook task because the meal itself is going.
 *
 * Deliberately not `reconcileMealSlot` with the flag off: that records an
 * opt-out, which is meaningless for a row about to stop existing, and it would
 * also skip the delete entirely for an entry that had already been cooked.
 * Completed cook tasks stay either way — deleting a meal must not erase the
 * Logbook, the same rule deleteGroup keeps for a stack's history.
 */
function dropCookTask(entryId: string): void {
  dropGeneratedTask('mealCook', entryId);
}

/**
 * Ticks this meal's cook task off, or back on, to match the meal.
 *
 * The other half of the loop-breaking pair described on `setCooked`: both
 * `completeTask` and `uncompleteTask` return early when the task is already in
 * the state being asked for, so the call back into this store is a no-op.
 */
function syncCookTaskCompletion(entry: MealPlanEntry, cooked: boolean): void {
  const { tasks, updateTask, uncompleteTask } = useTaskStore.getState();
  const entryId = entry.id;
  if (cooked) {
    // The meal happened, which is what these tasks ask for, so they read ready
    // and the person ticks them. Nothing is completed here: ticking is what
    // earns the coins, and it spawns each chain step after this one already
    // marked (see completeTask).
    const live = liveCookTaskFor(entryId);
    if (live) markGeneratedReady(live);
    const step = liveMealSlotTaskFor(entry);
    if (step) markGeneratedReady(step);
    return;
  }
  // Marked not cooked again: whatever was ready because of it no longer is.
  for (const t of [liveCookTaskFor(entryId), liveMealSlotTaskFor(entry)]) {
    if (t?.generatedReadyAt) updateTask(t.id, { generatedReadyAt: null }, { skipPostponeCount: true });
  }
  // Un-ticking only ever reaches the step that ended the chain — the one whose
  // completion marked the meal cooked in the first place (see completesMealSlot
  // in useTaskStore). The earlier steps stay done, because they were.
  const doneSlot = tasks.find(
    t => t.generatedKind === 'mealSlot'
      && t.generatedSourceId === mealSlotSourceIdFor(entry)
      && t.completed && !t.archived
  );
  if (doneSlot) uncompleteTask(doneSlot.id);
  // Deliberately not liveGeneratedTask: this one wants the *completed* task, to
  // untick it. Archived rows stay excluded — see liveGeneratedTask's note.
  const done = tasks.find(
    t => t.generatedKind === 'mealCook' && t.generatedSourceId === entryId
      && t.completed && !t.archived
  );
  if (done) uncompleteTask(done.id);
}

// ─── Calendar events (#1494) ────────────────────────────────────────────────
//
// The third replica of the same master, and the plumbing half of it: the rules
// for what a meal's event says, and whether it should have one at all, are in
// utils/mealCalendarSync so jest can reach them without a native module.

/**
 * Brings this meal's device calendar event in line with the meal,
 * fire-and-forget — the same shape as `reconcileDeadlineEvent` in
 * useTaskStore, and for the same reason: the write is async and best-effort,
 * so nothing here awaits it and a failure is retried on the next reconcile
 * rather than surfaced.
 *
 * The two guards are what keep it cheap: most reconciles hand back the link
 * the entry already has and write nothing, and an entry deleted while the
 * device write was in flight is left alone rather than resurrected in SQLite.
 * The link is both ids, the device's and the calendar server's (#2950), so a
 * meal whose server id was read for the first time is written back too.
 *
 * `keepStamp` is passed by the one caller that runs unattended over rows this
 * device didn't edit, `reconcileSyncedEvents`: the link columns are device-
 * local and never sent, so writing them through the ordinary row update would
 * only restamp a row another device edited as this device's edit of a moment
 * ago, and the next merge would put this device's stale copy over the peer's.
 * `dbUpdateMealCalendarLink` writes the link and puts the stamp back. Every
 * other call follows a real local edit (a move, a retitle, a copy) on a row
 * that genuinely changed here and was stamped for it, so the link rides the
 * whole-row write as before.
 */
function reconcileMealEvent(entry: MealPlanEntry, write?: { keepStamp?: boolean }): void {
  syncMealEvent(entry)
    .then(link => {
      if (
        link.eventId === entry.calendarEventId &&
        link.externalId === (entry.calendarEventExternalId ?? null)
      ) return;
      const current = resolveEntry(useMealPlanStore.getState, entry.id);
      if (!current) return;
      const updated = { ...current, calendarEventId: link.eventId, calendarEventExternalId: link.externalId };
      if (write?.keepStamp) {
        dbUpdateMealCalendarLink(entry.id, { calendarEventId: link.eventId, calendarEventExternalId: link.externalId });
      } else {
        dbUpdateMealPlanEntry(updated);
      }
      useMealPlanStore.setState(s => ({
        entries: s.entries.map(e => (e.id === entry.id ? updated : e)),
      }));
    })
    .catch(() => {});
}

/**
 * Deletes this meal's event because the meal itself is going.
 *
 * Deliberately not `reconcileMealEvent` on a copy with the calendar unset:
 * the row is about to stop existing, so there is nothing left to write the
 * cleared id back onto, and nothing will ever revisit it to notice a dangling
 * event. Same call `deleteTask` makes about a task's own calendar event.
 *
 * **Takes an id and re-resolves the row, rather than trusting a caller's
 * copy.** `reconcileMealEvent` writes the id back asynchronously, so an entry
 * captured in an undo closure — every caller here is one — is very likely to
 * predate the write and carry a null where the event id now is. Reading it
 * back at call time is what stops that leaking the event permanently. Must
 * still be called *before* the row is deleted, same as `dropCookTask`.
 */
function dropMealEvent(entryId: string): void {
  const current = resolveEntry(useMealPlanStore.getState, entryId);
  // By its server id when the local one names nothing here (#2950).
  if (current?.calendarEventId) void deleteMealEvent(mealEventLink(current));
}
