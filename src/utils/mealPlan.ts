import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { subDays } from 'date-fns/subDays';
import { isSameDay } from 'date-fns/isSameDay';
import { isSameWeek } from 'date-fns/isSameWeek';
import type { MealPlanEntry, MealSlot, Recipe } from '../types';
import { MEAL_SLOTS, MEAL_SLOT_LABELS, MEAL_PLAN_RETENTION_DAYS } from '../types';
import { cleanRecipeName, recipeByName, recipeNameKey } from './recipeUtils';
import { dayKeyOf, dayKeyToDate } from './dateUtils';
import type { WeekStart } from '../store/useSettingsStore';
import type { MealPlanDraft } from '../store/useMealPlanStore';
import { householdScale, isUnscaled, normalizeScale, rescaleForRecipe } from './recipeScale';

/**
 * Everything decidable about a week plan, kept store-free and node-testable —
 * same discipline recipeUtils and groceryParse follow, and the same reason:
 * jest here runs in the `node` env with no renderer, so logic left inside a
 * screen ships untested.
 *
 * The one thing this module does *not* do is arithmetic on ingredients — that
 * belongs to the "add the week to my list" increment, which needs its own
 * quantity rules.
 */

/** Where a slot sits in the day. The index in MEAL_SLOTS *is* the order. */
export function slotRank(slot: MealSlot): number {
  const i = MEAL_SLOTS.indexOf(slot);
  // An unknown slot sorts last rather than first: a row the reader doesn't
  // understand must not push breakfast down the day.
  return i === -1 ? MEAL_SLOTS.length : i;
}

export function slotLabel(slot: MealSlot): string {
  return MEAL_SLOT_LABELS[slot] ?? 'Meal';
}

/**
 * `2026-08-22#lunch` — one meal of one day, as a string a Set or a Map can key on.
 *
 * The app now asks "which meal is this" of two different tables: a meal-slot
 * task's `generatedSourceId` (`mealSlotSourceId`) and the food log's coverage
 * of the plan (`loggedMealSlotKeys`). One format for the pair rather than two
 * that happen to match, so a lookup across them can't quietly miss.
 *
 * `#` rather than `:` because a day key already contains `-` and a slot
 * contains neither, so the pair splits back apart unambiguously — see
 * `parseMealSlotSource`, which is the half that does the splitting.
 */
export function mealSlotKey(dayKey: string, slot: MealSlot): string {
  return `${dayKey}#${slot}`;
}
/**
 * Reading order for a set of entries: by day, then down the day, then by the
 * order within one meal.
 *
 * `createdAt` is the last tiebreak so two entries that landed on the same
 * sortOrder (a restored backup, a race between two writes) still have a stable
 * order rather than swapping places between renders.
 */
export function sortMealEntries(entries: readonly MealPlanEntry[]): MealPlanEntry[] {
  return [...entries].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      slotRank(a.slot) - slotRank(b.slot) ||
      a.sortOrder - b.sortOrder ||
      a.createdAt.localeCompare(b.createdAt)
  );
}

/** One day's entries, in reading order. */
export function entriesForDay(
  entries: readonly MealPlanEntry[],
  dayKey: string
): MealPlanEntry[] {
  return sortMealEntries(entries.filter(e => e.date === dayKey));
}

/**
 * The planned meal a just-finished cooking should be ticked off against, or
 * null when the day's plan holds nothing matching.
 *
 * Which day counts is the caller's to decide and is deliberately not read here
 * — a cook timer stopped at 1 a.m. belongs to the evening it was started in,
 * so the key handed in is `dayKeyOf(getLogicalToday())` rather than a calendar
 * date the clock has already turned over.
 *
 * Between the rows of that day it takes the same recipe, not already cooked,
 * earliest slot first: a dish planned for both lunch and dinner ticks lunch
 * off first rather than whichever row happened to be written first. An entry
 * that names the dish only by `title` is never matched — the identity being
 * claimed is the recipe's, and a free-text meal that reads the same is a
 * coincidence of spelling.
 */
export function cookEntryForRecipe(
  entries: readonly MealPlanEntry[],
  recipeId: string,
  dayKey: string
): MealPlanEntry | null {
  const candidates = entries.filter(
    e => e.date === dayKey && e.recipeId === recipeId && !e.cookedAt
  );
  return sortMealEntries(candidates)[0] ?? null;
}

/**
 * The earliest of `enabledSlots` (in day order) with nothing planned yet for
 * this day — what a picker opened cold, with no slot named by whatever
 * opened it (see RecipePickerSheet's `forceSlot`), should default to.
 *
 * Falls back to `dinner` when every enabled slot already has something in
 * it, or none is enabled: there's no unplanned slot left to point at, and
 * dinner is what a week plan is mostly about (see RecipePickerSheet's
 * `lastPickedSlot` comment, which makes the same call for its own fallback).
 */
export function earliestUnplannedSlot(
  entries: readonly Pick<MealPlanEntry, 'date' | 'slot'>[],
  dayKey: string,
  enabledSlots: readonly MealSlot[]
): MealSlot {
  const planned = new Set(entries.filter(e => e.date === dayKey).map(e => e.slot));
  const ordered = MEAL_SLOTS.filter(s => enabledSlots.includes(s));
  return ordered.find(s => !planned.has(s)) ?? 'dinner';
}

/** One (day, slot)'s entries, in reading order. Several is normal — see MealPlanEntry.sortOrder. */
export function entriesForSlot(
  entries: readonly MealPlanEntry[],
  dayKey: string,
  slot: MealSlot
): MealPlanEntry[] {
  return sortMealEntries(entries.filter(e => e.date === dayKey && e.slot === slot));
}

/**
 * The sortOrder a new entry should take to land at the end of its slot.
 *
 * Scoped to the (date, slot) rather than to the whole plan, because that's the
 * only place the number is ever compared — a dinner and a breakfast on the same
 * day are ordered by slotRank long before sortOrder is consulted.
 */
export function nextSortOrder(
  entries: readonly MealPlanEntry[],
  dayKey: string,
  slot: MealSlot
): number {
  return entries
    .filter(e => e.date === dayKey && e.slot === slot)
    .reduce((max, e) => Math.max(max, e.sortOrder), 0) + 1;
}

/**
 * `count` days starting today — the nights a "plan this" picker offers when it
 * is reached from somewhere that has no week on screen (a recipe).
 *
 * Deliberately a rolling window rather than `buildWeekDays`. The meal plan's
 * own chip rows show the calendar week because that is what the screen behind
 * them is showing, and moving a meal is a fact about that week. A recipe has no
 * such context, and a calendar week reached on a Friday is five days of past
 * with two of future — the useful answer from a recipe is "the next week of
 * dinners", which is what this returns.
 */
export function upcomingDays(from: Date = new Date(), count = 7): Date[] {
  const start = new Date(from);
  start.setHours(12, 0, 0, 0);
  return Array.from({ length: Math.max(0, count) }, (_, i) => addDays(start, i));
}

/**
 * The days out of `days` with nothing planned in `slot` yet.
 *
 * Two jobs, and they have to be the same answer or the second one goes wrong:
 * it gates the "Suggest meals" shelf (a week with no free dinner has nothing
 * to suggest *into*), and it is the set of days that shelf may actually plan
 * onto. `SuggestMealsSheet` lands each acceptance on the next day it was
 * given, in order, with no knowledge of the plan — so handing it the whole
 * week would drop a second dinner onto a night that already had one.
 *
 * Scoped to a slot rather than to the day as a whole: a day holding only a
 * planned breakfast still wants a dinner suggestion, and "two things on one
 * dinner" being legal (see MealPlanEntry.sortOrder) is about the user saying
 * so deliberately, not about a suggestion shelf filling a slot twice.
 */
export function daysWithoutMeal(
  entries: readonly MealPlanEntry[],
  days: readonly Date[],
  slot: MealSlot
): Date[] {
  const taken = new Set(entries.filter(e => e.slot === slot).map(e => e.date));
  return days.filter(d => !taken.has(dayKeyOf(d)));
}

/** The day key `days` after `dayKey` — negative counts back. */
export function shiftDayKey(dayKey: string, days: number): string {
  return dayKeyOf(addDays(dayKeyToDate(dayKey), days));
}

/**
 * Everything a copied entry carries; the store adds the id, the stamp and a
 * null `calendarEventId` (and `calendarEventExternalId`, the server's name for
 * the same event).
 *
 * `calendarEventId` is omitted rather than carried for the same reason
 * `duplicateTask` clears a task's: a copy is a new meal on a new day and
 * needs its own event, and two rows pointing at one device event means
 * whichever reconciles last rewrites the other's night.
 */
export type MealCopyDraft = Omit<MealPlanEntry, 'id' | 'createdAt' | 'calendarEventId' | 'calendarEventExternalId'>;

/**
 * What copying a week forward actually carries, shifted by `days`.
 *
 * Three rules, each about what a copy *is*:
 *
 * - **`cookedAt` is dropped.** A copy is a plan, not a record. Carrying it
 *   would claim next Tuesday's dinner has already been eaten, and — worse —
 *   would let the row's cooked toggle un-tick a cooking that really happened
 *   on a different night.
 * - **A meal eating a tracked leftover is skipped entirely**, rather than
 *   copied as free text. A container is one physical thing that was in the
 *   fridge that week; it isn't there now, so "Leftover chilli" copied into
 *   next week claims a dinner that container can't actually supply. The
 *   night comes back empty, which is the honest answer.
 * - **`recipeChoices` and `recipeScale` carry.** They're facts about how you
 *   cook the dish — the roast potatoes, the double batch — and repeating the
 *   week is repeating those too. This is the whole reason a copy beats
 *   re-planning by hand.
 * - **`recipeOverrides` do not carry.** A one-off replacement ("store-bought
 *   fish this time") is about that cooking, so a repeated week starts from the
 *   recipe as written. This is the one place a pick and an override part ways.
 * - **`cookTask` carries**, for the same reason and unlike `cookedAt`: it says
 *   whether *this meal* is one you want reminding about, which is a fact about
 *   how you cook the dish rather than a record of a night that happened. A
 *   week copied forward re-spawns the cook tasks, which is the point.
 * - **`shopTask` carries** on the same reading — "don't warn me about this
 *   one, I buy it fresh on the day" is a fact about the dish, and a copied week
 *   that dropped it would ask again about every meal already answered.
 * - **`logMeal` carries** for the third time on that reading: whether a dish
 *   is one you want counted is a fact about the dish, so a copied week that
 *   dropped it would start asking again about a meal already answered.
 *
 * `sortOrder` carries as well, so two things on one dinner keep their order
 * relative to each other.
 */
export function weekCopyDrafts(
  entries: readonly MealPlanEntry[],
  days: number
): MealCopyDraft[] {
  return entries.flatMap(e => {
    const draft = mealCopyDraft(e, shiftDayKey(e.date, days));
    return draft ? [draft] : [];
  });
}

/**
 * A copy's drafts with the days already gone taken out, when the copy lands
 * on the week in progress. Copying last week into this one on a Thursday
 * otherwise filled Monday to Wednesday with meals nobody was going to cook,
 * uncooked and asking to be logged. A week that is entirely past keeps every
 * day: copying into one is filling in a record on purpose, and that week's
 * own offer is the only way to reach it.
 *
 * `skipped` is how many meals were left out, for the undo bar to say so.
 */
export function withoutPastDays<T extends { date: string }>(
  drafts: readonly T[],
  todayKey: string,
  targetEndKey: string,
): { kept: T[]; skipped: number } {
  if (targetEndKey < todayKey) return { kept: [...drafts], skipped: 0 };
  const kept = drafts.filter(d => d.date >= todayKey);
  return { kept, skipped: drafts.length - kept.length };
}

/** "Copied 4 meals", plus ", 3 on days already past left out" when some were. */
export function copiedLabel(copied: string, skipped: number): string {
  if (skipped === 0) return copied;
  return `${copied}, ${skipped} on ${skipped === 1 ? 'a day' : 'days'} already past left out`;
}

/**
 * One entry copied onto `date`, carrying exactly what `weekCopyDrafts` carries
 * (that doc comment is the rule; this is the one place it's written), or null
 * for a meal eating a tracked leftover, for the reason given there.
 *
 * Shared with the one-meal copy (#2913), `copyEntryTo`, so "the same lunch
 * Monday to Friday" and "last week again" can't come to disagree about
 * whether a copy keeps the double batch or the meal task answer.
 * `sortOrder` is the source's: a week copy keeps two dinners in their order,
 * and a one-meal copy has its own renumbered by the store where it lands.
 */
export function mealCopyDraft(entry: MealPlanEntry, date: string): MealCopyDraft | null {
  if (entry.leftoverId) return null;
  return {
    date,
    slot: entry.slot,
    recipeId: entry.recipeId,
    title: entry.title,
    sortOrder: entry.sortOrder,
    cookedAt: null,
    leftoverId: null,
    recipeChoices: [...entry.recipeChoices],
    recipeOverrides: [],
    recipeScale: entry.recipeScale,
    cookTask: entry.cookTask,
    shopTask: entry.shopTask,
    logMeal: entry.logMeal,
  };
}

/**
 * The days in `entries` that already have `entry`'s meal in its slot: the
 * entry's own day, and any day holding a copy of it (#2913). What the meal
 * sheet's "Also on" chips show as done, so a second tap on Wednesday can't
 * put two of the same lunch there.
 *
 * "The same meal" is the same recipe, or for a typed meal the same title under
 * `recipeNameKey` (a typed meal has nothing else to be the same by). A leftover
 * night is only ever its own day: a container isn't copied (see
 * `weekCopyDrafts`), so no other night can be holding it this way.
 */
export function daysWithMeal(
  entries: readonly MealPlanEntry[],
  entry: MealPlanEntry
): Set<string> {
  const days = new Set<string>([entry.date]);
  if (entry.leftoverId) return days;
  const key = entry.recipeId ? null : recipeNameKey(entry.title);
  for (const other of entries) {
    if (other.slot !== entry.slot || other.leftoverId) continue;
    const same = entry.recipeId
      ? other.recipeId === entry.recipeId
      : !other.recipeId && recipeNameKey(other.title) === key;
    if (same) days.add(other.date);
  }
  return days;
}

const SLOT_PLURALS: Record<MealSlot, string> = {
  breakfast: 'breakfasts',
  lunch: 'lunches',
  dinner: 'dinners',
  snack: 'snacks',
};

/** "lunches": a slot counted, for "Copy lunches from Sep 21 – 27" and its undo. */
export function slotPlural(slot: MealSlot): string {
  return SLOT_PLURALS[slot] ?? 'meals';
}

/**
 * The slots a week could take from `source` one at a time (#2913), in day
 * order: those with nothing at all in `target`, and something in `source`
 * that a copy would carry.
 *
 * **Offered only into a slot that is empty for the whole week**, which is the
 * whole-week offer's own rule applied to a narrower unit. That offer is made
 * only into an empty week because it copies every slot, and a week with
 * anything in it would ask "does Tuesday's dinner replace the one there, or
 * sit beside it?" This copies one slot, so the question is only avoided if
 * that slot has nothing in it: a week with its dinners planned and no lunches
 * yet takes last week's lunches with nothing to merge. A week with one lunch
 * planned is being worked on, lunch-wise, and isn't offered them.
 *
 * "Something a copy would carry" is `weekCopyDrafts`' rule: a slot whose only
 * meals were leftover nights has nothing to copy, so it isn't offered.
 */
export function slotsToCopy(
  source: readonly MealPlanEntry[],
  target: readonly MealPlanEntry[]
): MealSlot[] {
  const taken = new Set(target.map(e => e.slot));
  const copyable = new Set(source.filter(e => !e.leftoverId).map(e => e.slot));
  return MEAL_SLOTS.filter(slot => !taken.has(slot) && copyable.has(slot));
}

/**
 * One slot of a week copied forward by `days`: `weekCopyDrafts` over just that
 * slot's meals, so a slot copy and a week copy carry exactly the same things
 * (and a leftover night is dropped from both).
 */
export function slotCopyDrafts(
  source: readonly MealPlanEntry[],
  slot: MealSlot,
  days: number
): MealCopyDraft[] {
  return weekCopyDrafts(source.filter(e => e.slot === slot), days);
}

/** Where one entry lands in a bulk move — see resolveBulkMoveTargets. */
export interface BulkMoveTarget {
  id: string;
  date: string;
  slot: MealSlot;
}

/**
 * Resolves the destination of every entry in a bulk move, for
 * useMealPlanStore.bulkMoveEntries.
 *
 * Same per-entry fallback as moveEntry — an omitted `date` or `slot` keeps
 * that entry's own value, so "move to Thursday" run against a mixed-slot
 * selection changes only the day. An entry landing exactly where it already
 * is drops out of the result, the same no-op moveEntry itself already
 * refuses, rather than round-tripping a write that changes nothing.
 *
 * Stops short of assigning sortOrder: two selected entries can resolve to
 * the same (date, slot) destination (two dinners both moved to Thursday), and
 * ordering them against each other and against what the destination already
 * holds needs the live table, which is store, not util, territory.
 */
export function resolveBulkMoveTargets(
  entries: readonly MealPlanEntry[],
  ids: readonly string[],
  to: { date?: string; slot?: MealSlot }
): BulkMoveTarget[] {
  if (to.date === undefined && to.slot === undefined) return [];
  const idSet = new Set(ids);
  const targets: BulkMoveTarget[] = [];
  for (const entry of entries) {
    if (!idSet.has(entry.id)) continue;
    const date = to.date ?? entry.date;
    const slot = to.slot ?? entry.slot;
    if (date === entry.date && slot === entry.slot) continue;
    targets.push({ id: entry.id, date, slot });
  }
  return targets;
}

/**
 * Trims a typed meal name for storage. Empty means "not a name" and the caller
 * refuses it.
 *
 * Shares cleanRecipeName rather than forking a near-identical one: a free-text
 * meal *is* a dish name typed somewhere else, and the two would drift the first
 * time either cap moved.
 */
export function cleanMealTitle(raw: string): string {
  return cleanRecipeName(raw);
}

/**
 * What an entry's row says.
 *
 * The live recipe's own name wins while it resolves, so renaming a recipe
 * follows through onto the plan. `title` is the captured fallback for when it
 * stops resolving — a deleted recipe leaves last Tuesday reading exactly as it
 * did, which is the whole point of there being no cascade. Same shape as
 * TemplateItem.refTemplateName.
 */
export function titleForEntry(
  entry: MealPlanEntry,
  recipesById: ReadonlyMap<string, Recipe>
): string {
  if (entry.recipeId) {
    const recipe = recipesById.get(entry.recipeId);
    if (recipe) return recipe.name;
  }
  return entry.title;
}

/**
 * The recipe a typed meal is already named after, or null (#2929).
 *
 * `recipeByName`, so "is there one called this?" can't answer differently
 * from "could one be made called this?": a typed meal is saved as a recipe
 * under no book, and the recipe this returns when several books share the
 * name is the one filed under no book, which is exactly the one `addRecipe`
 * would refuse a second copy of. When the only matches are two books' recipes
 * it returns null rather than picking one, and saving the meal makes a new
 * recipe of its own.
 */
export function recipeNamedLike<R extends Pick<Recipe, 'nameKey' | 'cookbookId'>>(
  title: string,
  recipes: readonly R[]
): R | null {
  return recipeByName(recipes, title);
}

/**
 * Whether this entry names a recipe that has since been deleted — the state in
 * which `titleForEntry` above falls back to the captured `title`, and in which
 * the meal behaves as the typed meal that title already is.
 *
 * `library` is the recipe store's own state, and **a list that hasn't loaded
 * says nothing about any recipe**: read as "every recipe is gone", one failed
 * load would turn every "Make X" on Today into "Eat X" and let a rename clear
 * pointers to recipes that are still there. So it answers false until
 * `initialized`, and a reader acts on a missing recipe only once it's sure.
 */
export function recipeIsGone(
  entry: Pick<MealPlanEntry, 'recipeId'>,
  library: { initialized: boolean; recipes: readonly Pick<Recipe, 'id'>[] }
): boolean {
  if (!entry.recipeId || !library.initialized) return false;
  const { recipeId } = entry;
  return !library.recipes.some(r => r.id === recipeId);
}

/**
 * An entry's title as read somewhere the snowflake on its plan row can't be
 * seen — the shared calendar event, the week pasted into Messages.
 *
 * A leftover is planned under its dish's own name (`mealTitleForLeftover`),
 * so without this Wednesday's container of Monday's stir-fry reads as
 * cooking stir-fry again, to exactly the people who'd defrost the chicken for
 * it. A suffix rather than "Leftover …" in front, because the front would
 * mean lowercasing a name the user typed ("Grandma's chili"), and a title
 * that already says so is left alone so the demo seed's hand-written
 * "Leftover chicken stir-fry" doesn't come out saying it twice.
 */
export function mealTitleOffPlan(entry: Pick<MealPlanEntry, 'leftoverId'>, title: string): string {
  if (!entry.leftoverId || /\bleftovers?\b/i.test(title)) return title;
  return `${title} (leftovers)`;
}

/** Index for titleForEntry — built once per render rather than per row. */
export function recipeIndex(recipes: readonly Recipe[]): Map<string, Recipe> {
  return new Map(recipes.map(r => [r.id, r]));
}

/**
 * The inclusive day-key range a set of days covers, for a range-scoped read.
 *
 * Takes the min and max rather than the first and last: the caller passes
 * whatever buildWeekDays handed back, and a range read that quietly depends on
 * that array being sorted would break the day something reorders it.
 */
export function dayKeyRange(days: readonly Date[]): { startKey: string; endKey: string } | null {
  if (days.length === 0) return null;
  const keys = days.map(dayKeyOf).sort();
  return { startKey: keys[0], endKey: keys[keys.length - 1] };
}

/** Whether a day key falls inside an inclusive range. Keys sort lexically. */
export function isKeyInRange(key: string, startKey: string, endKey: string): boolean {
  return key >= startKey && key <= endKey;
}

/**
 * Today's planned meals, for TodayScreen's inline section (#1133) —
 * `useMealPlanStore.entries` is range-scoped (see the store's own doc
 * comment), so a bare filter on `entries` would silently read "nothing
 * planned" for a today that was simply never loaded, as happens on a cold
 * app start before the user has ever opened Meal plan this session.
 *
 * Returns `null` when today isn't known to be covered by the loaded window —
 * `rangeStart`/`rangeEnd` null (nothing loaded yet) or today outside them
 * (the user paged Meal plan to a different week and left it there) — so the
 * caller can tell "definitely nothing planned" (`[]`) apart from "no idea"
 * (`null`) and render neither an empty state nor a false one for the latter.
 * Deliberately never loads the range itself: `entries` is a single shared
 * window and Today calling loadRange would clobber whatever week
 * MealPlanScreen currently has on screen the next time it's visited without
 * remounting (see AppNavigator's `enableScreens(false)` note in CLAUDE.md —
 * hidden tabs stay mounted, they don't reload on refocus).
 */
export function selectTodayMealEntries(
  entries: readonly MealPlanEntry[],
  rangeStart: string | null,
  rangeEnd: string | null,
  todayKey: string
): MealPlanEntry[] | null {
  if (!rangeStart || !rangeEnd || !isKeyInRange(todayKey, rangeStart, rangeEnd)) return null;
  return entriesForDay(entries, todayKey);
}

/**
 * What's left to eat today — the strip's contents (#1402).
 *
 * **The strip empties as the day is eaten, and the full block deliberately
 * doesn't.** They're answering different questions: the block is the day's
 * plan, where a cooked meal keeps its place and wears a tick because seeing
 * what you've had is half of what a plan is for. The strip is one line of
 * remaining type sitting above the task list, and a line that still reads
 * "Quest protein shake" at nine at night is stale — it's spending the screen's
 * scarcest row on a decision already made. So this filters, and once the last
 * meal is ticked the strip renders nothing at all and the list starts at the
 * top of the screen.
 *
 * Cooked-ness is the filter rather than the clock, deliberately: the app can't
 * know when you ate, only that you said you had, and a time-based rule would
 * hide a dinner nobody has cooked yet at some hour it picked for them.
 */
export function uncookedEntries(entries: readonly MealPlanEntry[]): MealPlanEntry[] {
  return entries.filter(e => !e.cookedAt);
}

/**
 * The header's overline — "Aug 3 – 9", or "Jul 28 – Aug 3" across a month
 * boundary, or "Dec 29 – Jan 4, 2027" across a year one.
 *
 * The year appears only when the week straddles one, because that's the only
 * time it tells the reader something they can't already see from the rest of
 * the screen.
 *
 * **Which end drops the repeated month is decided by the date order, not by
 * taste.** Day-first ("3 – 9 Aug") had to elide on the *first* date, because
 * the month trails; month-first has to elide on the *second*, because the
 * month leads. Flipping the format without moving the elision produces
 * "Aug 3 – Aug 9", which is the repetition this exists to remove.
 */
export function describeWeekRange(days: readonly Date[]): string {
  if (days.length === 0) return '';
  const sorted = [...days].sort((a, b) => +a - +b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const sameYear = first.getFullYear() === last.getFullYear();
  const start = format(first, 'MMM d');
  const end = format(
    last,
    !sameYear ? 'MMM d, yyyy' : first.getMonth() === last.getMonth() ? 'd' : 'MMM d'
  );
  return `${start}–${end}`;
}

/**
 * The header's summary — "6 meals planned", counting entries rather than days.
 *
 * An entry with no recipe counts exactly as much as one with: "leftovers" is a
 * plan, and a count that quietly ignored it would be telling the user their
 * week is emptier than it is.
 */
export function describeWeekPlan(entries: readonly MealPlanEntry[]): string {
  const n = entries.length;
  if (n === 0) return 'Nothing planned yet';
  return `${n} ${n === 1 ? 'meal' : 'meals'} planned`;
}

/**
 * "4 of 7 dinners": how many of the week's nights have a dinner, for the
 * header beside the meal count. A count of meals can't say whether the week
 * is covered (six meals can be six dinners or three lunches and three
 * snacks), and dinner is the slot a week is usually planned around. Null
 * while no dinner is planned at all, since "0 of 7 dinners" on a week of
 * lunches reads as a complaint about a slot the user isn't planning.
 */
export function describeDinnerCoverage(
  entries: readonly MealPlanEntry[],
  dayKeys: readonly string[],
): string | null {
  const inWeek = new Set(dayKeys);
  const nights = new Set(entries.filter(e => e.slot === 'dinner' && inWeek.has(e.date)).map(e => e.date));
  if (nights.size === 0) return null;
  return `${nights.size} of ${dayKeys.length} dinners`;
}

/**
 * The day key before which an entry is old enough to purge.
 *
 * Anchored to the calendar day rather than to a clock instant — the rows it
 * judges carry no time at all — so it takes the same set of entries whenever in
 * the day the app happens to be opened.
 */
export function mealPlanPurgeCutoffKey(
  now: Date = new Date(),
  days: number = MEAL_PLAN_RETENTION_DAYS
): string {
  return dayKeyOf(subDays(now, days));
}

/**
 * "Added today", "Added yesterday", "Added Sunday", "Added Aug 3" — the week
 * header's stamp line.
 *
 * **"Added", not "Added to list".** It shares a one-line subtitle with the
 * week's own count ("6 meals planned", "Added yesterday"), and the longer
 * wording is what pushed that line to two — on the one screen in the app whose
 * header is already carrying the most controls. What was added, and to what,
 * is not in doubt standing on the meal plan next to a button that says "Add
 * week to list"; the day it happened is the only part that isn't already on
 * screen.
 *
 * Deliberately its own ladder rather than a reuse of dateUtils'
 * formatScheduledDate/formatDeadlineDate family: those are written for a date
 * that can be in the *future* relative to today (a task due date), so their
 * "Nd ago" branch fires for anything more than one day in the past and never
 * falls through to a weekday name. `addedAt` is a stamp about something that
 * already happened — always today or earlier — so a weekday name is the
 * right answer all the way back to the start of the week, same as this app's
 * other read of a *past* instant, TaskItem's completed-row timestamp.
 *
 * `now` and `weekStartsOn` are parameters rather than reads of the settings
 * store, matching buildWeekDays/weekdayHeaders — this module stays store-free
 * so jest can reach it without a renderer.
 */
export function describeAddedToList(
  addedAt: string,
  now: Date = new Date(),
  weekStartsOn: WeekStart = 0
): string {
  const d = new Date(addedAt);
  if (isSameDay(d, now)) return 'Added today';
  if (isSameDay(d, subDays(now, 1))) return 'Added yesterday';
  if (isSameWeek(d, now, { weekStartsOn })) return `Added ${format(d, 'EEEE')}`;
  return `Added ${format(d, d.getFullYear() === now.getFullYear() ? 'MMM d' : 'MMM d, yyyy')}`;
}

/** What `buildMealPlanEntry` needs that isn't in the draft. */
export interface MealPlanEntryContext {
  id: string;
  /** The title already through `cleanMealTitle`, which the caller checks for blank first. */
  title: string;
  /** The recipe the draft names, if any, for its servings. */
  recipe?: Pick<Recipe, 'servings' | 'servingsMax'>;
  /** What's already planned on the draft's day, so this lands at the end of its slot. */
  sameDay: readonly MealPlanEntry[];
  householdServings: number;
  now: string;
}

/**
 * The row planning a meal writes, shared by the meal plan store and the MCP
 * server so the two can't build it differently. Device work (the slot's task,
 * the calendar event, undo) stays with the store.
 */
export function buildMealPlanEntry(draft: MealPlanDraft, ctx: MealPlanEntryContext): MealPlanEntry {
  return {
    id: ctx.id,
    date: draft.date,
    slot: draft.slot,
    recipeId: draft.recipeId ?? null,
    title: ctx.title,
    // Ordered against SQLite's answer for that slot rather than against
    // `entries`, so planning into a day outside the loaded window still lands
    // at the end of it instead of colliding on 1.
    sortOrder: nextSortOrder(ctx.sameDay, draft.date, draft.slot),
    createdAt: ctx.now,
    cookedAt: null,
    // Planning against a leftover deliberately does *not* close it out — see
    // Leftover.finishedAt. Nothing here touches the leftover store at all;
    // the "was that the last of it?" offer is the picker's, and it's an
    // offer.
    leftoverId: draft.leftoverId ?? null,
    // Nothing picked yet, which resolves to every choice group's default —
    // planning a meal must never be gated on answering "mash or roast?", the
    // same call MealPlanEntry.recipeId makes about naming a recipe at all.
    // Unless it was planned from the recipe's page with something picked there.
    recipeChoices: draft.recipeChoices ?? [],
    recipeOverrides: draft.recipeOverrides ?? [],
    // As written, for the same reason: how much of it you're making is a
    // question a plan is allowed not to have answered. Unless the person has
    // answered it once for every meal (#2910): "Usually cooking for 4" starts
    // a recipe that serves 2 at 2x, through householdScale, which stays as
    // written whenever the recipe states no servings or already covers them.
    // A leftover or a typed meal has no recipe and no servings to scale.
    recipeScale: draft.recipeScale !== undefined
      ? normalizeScale(draft.recipeScale)
      : householdScale(
        ctx.householdServings,
        ctx.recipe?.servings,
        ctx.recipe?.servingsMax,
      ),
    // Unanswered, so the setting decides — see MealPlanEntry.cookTask. The
    // picker can pass an explicit answer, which is how "add a cook task" is
    // said at plan time.
    cookTask: draft.cookTask ?? null,
    // Unanswered too, so mealShortfallTasks decides — see
    // MealPlanEntry.shopTask.
    shopTask: draft.shopTask ?? null,
    // Unanswered too, so mealLogPrompt decides — see MealPlanEntry.logMeal.
    logMeal: draft.logMeal ?? null,
    // Nothing on the device yet. reconcileMealEvent below writes the id
    // back if a calendar is picked.
    calendarEventId: null,
  };
}

/**
 * A planned meal given something else to be: a recipe, or a typed title with
 * no recipe. The row the meal plan store's `bulkReplaceItem` writes for each
 * meal, lifted out so the MCP server's `update_meal` swaps a meal the same way.
 * `title` is already cleaned.
 *
 * The choices, overrides and any leftover go, since they were answers about the old dish.
 * The scale keeps the head count rather than the multiplier: the same recipe
 * keeps its factor (converting through its own servings would only round a 1.5x
 * of 3 to a different number); an as-written night names no head count, so the
 * new recipe starts where planning it would have (#2910), the household size
 * when one is set; otherwise the old factor is carried through both recipes'
 * servings. `cookTask` is kept, so an explicit per-meal answer is not quietly
 * undone by changing what is cooked.
 */
export function replacedMealEntry(
  entry: MealPlanEntry,
  replacement: { recipeId: string | null; title: string },
  recipesById: ReadonlyMap<string, Recipe>,
  householdServings: number,
): MealPlanEntry {
  const toRecipe = replacement.recipeId ? recipesById.get(replacement.recipeId) : undefined;
  const toServings = toRecipe?.servings ?? null;
  return {
    ...entry,
    recipeId: replacement.recipeId,
    title: replacement.title,
    recipeChoices: [],
    recipeOverrides: [],
    itemPicks: [],
    leftoverId: null,
    recipeScale: entry.recipeId === replacement.recipeId && entry.recipeId
      ? entry.recipeScale
      : isUnscaled(entry.recipeScale)
        ? householdScale(householdServings, toServings, toRecipe?.servingsMax)
        : entry.recipeId
          ? rescaleForRecipe(entry.recipeScale, recipesById.get(entry.recipeId)?.servings, toServings)
          : entry.recipeScale,
  };
}
