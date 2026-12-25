import { create } from 'zustand';
import type { Category, SectionColor, TimeOfDay } from '../types';
import {
  dbGetAllCategories,
  dbInsertCategory,
  dbInsertCategoryRow,
  dbUpdateCategory,
  dbDeleteCategory,
  dbRenameCategory,
  dbSetCategoryHideOnVacation,
  dbSetCategoryExcludeFromSuggestions,
  dbSetCategoryExcludeFromNewTasksBanner,
  dbSetCategorySlotIn,
  dbSetCategoryBackfillDismissedFields,
  dbSetCategoryMark,
  dbSetCategoryDefaultTimeSegments,
  dbReorderCategories,
  dbSetCategoryColor,
  dbGetSetting,
} from '../db/database';
import type { BeatIconName } from '../utils/beatIcon';
import { firstEmoji } from '../utils/emojiInput';
import { categoryColorOf } from '../utils/sectionColor';
import { useSettingsStore } from './useSettingsStore';
import { categoryRenameTaken } from '../utils/nameTaken';
import { GENERATED_KINDS, GENERATED_KIND_LIST, GENERATED_KIND_SPECS, generatorSwitchedOn, type GeneratedKind } from '../utils/generatedTasks';
import { keepUnchanged } from '../utils/structuralSharing';

interface CategoryStore {
  categories: Category[];
  initialized: boolean;
  initialize: () => void;
  addCategory: (name: string) => Category;
  deleteCategory: (name: string) => void;
  // Undo lives in useTaskStore since deleting a category also touches tasks
  // and stacks; this is the low-level row restore it calls once it's undone
  // those side effects.
  restoreCategory: (category: Category) => void;
  renameCategory: (name: string, newName: string) => boolean;
  setCategorySchedule: (name: string, scheduleDays: number[], scheduleStart: string, scheduleEnd: string) => void;
  removeCategorySchedule: (name: string) => void;
  setCategoryHideOnVacation: (name: string, hide: boolean) => void;
  setCategoryExcludeFromSuggestions: (name: string, exclude: boolean) => void;
  setCategoryExcludeFromNewTasksBanner: (name: string, exclude: boolean) => void;
  // Read by the slot-in pass on every run, so this covers the tasks already
  // in the category (see src/utils/slotIn.ts).
  setCategorySlotIn: (name: string, slotIn: boolean) => void;
  // Persists the deduped array the Backfill screen (categoryBackfill.ts's
  // dismissCategoryBackfillField) computes — same split as
  // dismissBackfillField/updateTask on the task side.
  setCategoryBackfillDismissedFields: (name: string, fields: string[]) => void;
  // A category is marked with an emoji or an icon, never both: setting one clears
  // the other, and clearing one (null) leaves the other alone.
  setCategoryEmoji: (name: string, emoji: string | null) => void;
  setCategoryIcon: (name: string, icon: BeatIconName | null) => void;
  setCategoryColor: (name: string, color: SectionColor) => void;
  // Only what *new* tasks in this category start with. Retroactively moving
  // the tasks that already exist is a separate, explicit act — see
  // useTaskStore.setCategoryTimeSegments.
  setCategoryDefaultTimeSegments: (name: string, segments: TimeOfDay[]) => void;
  getCategoryByName: (name: string) => Category | null;
  reorderCategories: (orderedNames: string[]) => void;
}

export const useCategoryStore = create<CategoryStore>((set, get) => ({
  categories: [],
  initialized: false,

  initialize() {
    const categories = dbGetAllCategories();
    set(state => keepUnchanged(state, { categories, initialized: true }));
  },

  addCategory(name) {
    const existing = get().categories.find(c => c.name === name);
    if (existing) return existing;
    const category = dbInsertCategory(name);
    set(s => ({ categories: [...s.categories, category] }));
    return category;
  },

  deleteCategory(name) {
    dbDeleteCategory(name);
    set(s => ({ categories: s.categories.filter(c => c.name !== name) }));
  },

  restoreCategory(category) {
    dbInsertCategoryRow(category);
    set(s => ({ categories: [...s.categories, category] }));
  },

  renameCategory(name, newName) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === name) return false;
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return false;
    if (categoryRenameTaken(get().categories.map(c => c.name), name, trimmed)) return false;
    dbRenameCategory(cat.id, name, trimmed);
    set(s => ({
      categories: s.categories.map(c => (c.id === cat.id ? { ...c, name: trimmed } : c)),
    }));
    return true;
  },

  setCategorySchedule(name, scheduleDays, scheduleStart, scheduleEnd) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbUpdateCategory(cat.id, { scheduleDays, scheduleStart, scheduleEnd });
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, scheduleDays, scheduleStart, scheduleEnd } : c
      ),
    }));
  },

  removeCategorySchedule(name) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbUpdateCategory(cat.id, { scheduleDays: null, scheduleStart: null, scheduleEnd: null });
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, scheduleDays: null, scheduleStart: null, scheduleEnd: null } : c
      ),
    }));
  },

  setCategoryHideOnVacation(name, hide) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategoryHideOnVacation(cat.id, hide);
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, hideOnVacation: hide } : c
      ),
    }));
  },

  setCategoryExcludeFromSuggestions(name, exclude) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategoryExcludeFromSuggestions(cat.id, exclude);
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, excludeFromSuggestions: exclude } : c
      ),
    }));
  },

  setCategoryExcludeFromNewTasksBanner(name, exclude) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategoryExcludeFromNewTasksBanner(cat.id, exclude);
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, excludeFromNewTasksBanner: exclude } : c
      ),
    }));
  },

  setCategorySlotIn(name, slotIn) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategorySlotIn(cat.id, slotIn);
    set(s => ({
      categories: s.categories.map(c => (c.name === name ? { ...c, slotIn } : c)),
    }));
  },

  setCategoryBackfillDismissedFields(name, fields) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategoryBackfillDismissedFields(cat.id, fields);
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, backfillDismissedFields: fields } : c
      ),
    }));
  },

  setCategoryEmoji(name, emoji) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    // One emoji, always — every write lands here, so clamping at this one point
    // is what keeps a two-emoji category from existing at all. See emojiInput.ts
    // for why "one emoji" can't be expressed as a string length.
    const single = firstEmoji(emoji) || null;
    const icon = single ? null : cat.icon ?? null;
    dbSetCategoryMark(cat.id, single, icon);
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, emoji: single, icon } : c
      ),
    }));
  },

  setCategoryIcon(name, icon) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    const emoji = icon ? null : cat.emoji;
    dbSetCategoryMark(cat.id, emoji, icon);
    set(s => ({
      categories: s.categories.map(c => (c.name === name ? { ...c, emoji, icon } : c)),
    }));
  },

  setCategoryColor(name, color) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategoryColor(cat.id, color);
    set(s => ({
      categories: s.categories.map(c => (c.name === name ? { ...c, color } : c)),
    }));
  },

  setCategoryDefaultTimeSegments(name, segments) {
    const cat = get().categories.find(c => c.name === name);
    if (!cat) return;
    dbSetCategoryDefaultTimeSegments(cat.id, segments);
    set(s => ({
      categories: s.categories.map(c =>
        c.name === name ? { ...c, defaultTimeSegments: segments } : c
      ),
    }));
  },

  getCategoryByName(name) {
    return get().categories.find(c => c.name === name) ?? null;
  },

  reorderCategories(orderedNames) {
    // Names not yet backed by a category row (e.g. a legacy task category
    // that predates the registry) are registered on the fly so they get a
    // stable id/sortOrder like everything else.
    const ensured = orderedNames.map(name => get().getCategoryByName(name) ?? get().addCategory(name));
    // The color goes down with the new place, since an unpicked one comes from the
    // old place and would otherwise change under the user (`categoryColorOf`).
    const updates = ensured.map((c, index) => ({ id: c.id, sortOrder: index + 1, color: categoryColorOf(c) }));
    dbReorderCategories(updates);
    set(s => ({
      categories: s.categories.map(c => {
        const u = updates.find(x => x.id === c.id);
        return u ? { ...c, sortOrder: u.sortOrder, color: u.color } : c;
      }),
    }));
  },
}));

/** What the events category is called until the user renames it. */
export const CALENDAR_EVENTS_CATEGORY = 'Calendar Events';

/**
 * Give something the app files into a category one to file into (#1571).
 *
 * The shared half of `ensureCalendarEventCategory` and
 * `ensureGeneratedTaskCategory`: create a real category — a row in the same
 * table as every other, renameable, reorderable, deletable — and point the
 * setting at it, rather than teaching the list about a synthetic section only
 * one feature can use. Everything that makes filing worth having (its place in
 * the order, collapsing it, focusing it) is then the category feature working
 * normally.
 *
 * **An empty stored row is a deliberate "nowhere" and is left alone**, which is
 * the whole reason startup can't just fill in any blank it finds: deleting the
 * category clears the setting, and a startup pass that couldn't tell that from
 * "never answered" would put it back every launch, with no way for the user to
 * say no. An *absent* row is the only unanswered state, so that's the one that
 * gets filled in — and it's also what makes this safe on an install that has
 * been running for a year with the generator on: it has never answered either,
 * so it gets the same default a fresh install does, applying to the tasks
 * written from here on and never to the ones already filed.
 */
function ensureCategoryFor(
  settingKey: string,
  name: string,
  current: string | null,
  assign: (category: string) => void,
  force: boolean,
): void {
  if (current) return;
  if (!force && dbGetSetting(settingKey) !== null) return;
  useCategoryStore.getState().addCategory(name);
  assign(name);
}

/**
 * Make sure the day's events have a section to land in.
 *
 * Called from two places for two reasons: turning the read on (`force`, so the
 * section appears with the events rather than a launch later), and app startup,
 * which is how an install that already had the read on gets one without a
 * migration step of its own.
 */
export function ensureCalendarEventCategory(opts: { force?: boolean } = {}): void {
  const settings = useSettingsStore.getState();
  if (!settings.calendarReadEnabled) return;
  ensureCategoryFor(
    'calendarEventCategory',
    CALENDAR_EVENTS_CATEGORY,
    settings.calendarEventCategory,
    settings.setCalendarEventCategory,
    !!opts.force,
  );
}

/**
 * Each generator's category setting, as a pair this module can read and
 * write. Returns null for a kind whose spec has `categorized: false` — see
 * `GeneratedKindSpec.categorized`; every kind currently has one.
 */
function generatedCategorySetting(kind: GeneratedKind): {
  key: string;
  current: string | null;
  assign: (category: string | null) => void;
} | null {
  const s = useSettingsStore.getState();
  switch (kind) {
    // Shared arm: mealSlot is the fold of mealCook and kept its settings keys.
    case 'mealSlot':
    case 'mealCook':
      return { key: 'mealCookTaskCategory', current: s.mealCookTaskCategory, assign: s.setMealCookTaskCategory };
    case 'groceryUseUp':
      return { key: 'groceryUseUpTaskCategory', current: s.groceryUseUpTaskCategory, assign: s.setGroceryUseUpTaskCategory };
    case 'leftoverUseUp':
      return { key: 'leftoverUseUpTaskCategory', current: s.leftoverUseUpTaskCategory, assign: s.setLeftoverUseUpTaskCategory };
    case 'mealPlanNudge':
      return { key: 'mealPlanNudgeTaskCategory', current: s.mealPlanNudgeTaskCategory, assign: s.setMealPlanNudgeTaskCategory };
    case 'projectReview':
      return { key: 'projectReviewTaskCategory', current: s.projectReviewTaskCategory, assign: s.setProjectReviewTaskCategory };
    case 'pantryCheck':
      return { key: 'pantryCheckTaskCategory', current: s.pantryCheckTaskCategory, assign: s.setPantryCheckTaskCategory };
    case 'pantryReview':
      return { key: 'pantryReviewTaskCategory', current: s.pantryReviewTaskCategory, assign: s.setPantryReviewTaskCategory };
    case 'mealShortfall':
      return { key: 'mealShortfallTaskCategory', current: s.mealShortfallTaskCategory, assign: s.setMealShortfallTaskCategory };
    case 'mealThaw':
      return { key: 'mealThawTaskCategory', current: s.mealThawTaskCategory, assign: s.setMealThawTaskCategory };
    case 'mealLogNudge':
      return { key: 'mealLogNudgeTaskCategory', current: s.mealLogNudgeTaskCategory, assign: s.setMealLogNudgeTaskCategory };
    case 'supplyReorder':
      return { key: 'supplyReorderTaskCategory', current: s.supplyReorderTaskCategory, assign: s.setSupplyReorderTaskCategory };
    case 'calendarReview':
      return { key: 'calendarReviewTaskCategory', current: s.calendarReviewTaskCategory, assign: s.setCalendarReviewTaskCategory };
    case 'onCallSwap':
      return { key: 'onCallSwapTaskCategory', current: s.onCallSwapTaskCategory, assign: s.setOnCallSwapTaskCategory };
    case 'eventDetails':
      return { key: 'eventDetailsTaskCategory', current: s.eventDetailsTaskCategory, assign: s.setEventDetailsTaskCategory };
    case 'birthday':
    case 'personDate':
      return { key: 'birthdayTaskCategory', current: s.birthdayTaskCategory, assign: s.setBirthdayTaskCategory };
    case 'birthdayGift':
      return { key: 'birthdayGiftTaskCategory', current: s.birthdayGiftTaskCategory, assign: s.setBirthdayGiftTaskCategory };
    case 'reachOut':
      return { key: 'reachOutTaskCategory', current: s.reachOutTaskCategory, assign: s.setReachOutTaskCategory };
    case 'waitingFollowUp':
      return { key: 'waitingFollowUpTaskCategory', current: s.waitingFollowUpTaskCategory, assign: s.setWaitingFollowUpTaskCategory };
    case 'weather':
      return { key: 'weatherTaskCategory', current: s.weatherTaskCategory, assign: s.setWeatherTaskCategory };
    case 'eventTask':
      return { key: 'eventTaskCategory', current: s.eventTaskCategory, assign: s.setEventTaskCategory };
    case 'travel':
      return { key: 'travelTaskCategory', current: s.travelTaskCategory, assign: s.setTravelTaskCategory };
    case 'wakeUp':
      return { key: 'wakeUpTaskCategory', current: s.wakeUpTaskCategory, assign: s.setWakeUpTaskCategory };
    case 'screenTime':
      return { key: 'screenTimeTaskCategory', current: s.screenTimeTaskCategory, assign: s.setScreenTimeTaskCategory };
    case 'blockOffer':
      return { key: 'blockOfferTaskCategory', current: s.blockOfferTaskCategory, assign: s.setBlockOfferTaskCategory };
    case 'health':
      return { key: 'healthTaskCategory', current: s.healthTaskCategory, assign: s.setHealthTaskCategory };
    case 'moodLog':
      return { key: 'moodLogTaskCategory', current: s.moodLogTaskCategory, assign: s.setMoodLogTaskCategory };
    case 'journalLog':
      return { key: 'journalLogTaskCategory', current: s.journalLogTaskCategory, assign: s.setJournalLogTaskCategory };
    case 'dreamLog':
      return { key: 'dreamLogTaskCategory', current: s.dreamLogTaskCategory, assign: s.setDreamLogTaskCategory };
    case 'symptomWatch':
      return { key: 'symptomTaskCategory', current: s.symptomTaskCategory, assign: s.setSymptomTaskCategory };
    case 'wanikani':
      return { key: 'wanikaniTaskCategory', current: s.wanikaniTaskCategory, assign: s.setWanikaniTaskCategory };
    case 'franki':
      return { key: 'frankiTaskCategory', current: s.frankiTaskCategory, assign: s.setFrankiTaskCategory };
    case 'recordmendations':
      return { key: 'recordmendationsTaskCategory', current: s.recordmendationsTaskCategory, assign: s.setRecordmendationsTaskCategory };
    case 'moodNudge':
      return { key: 'moodNudgeTaskCategory', current: s.moodNudgeTaskCategory, assign: s.setMoodNudgeTaskCategory };
    case 'backfill':
      return { key: 'backfillTaskCategory', current: s.backfillTaskCategory, assign: s.setBackfillTaskCategory };
    case 'weekendNudge':
      return { key: 'weekendNudgeTaskCategory', current: s.weekendNudgeTaskCategory, assign: s.setWeekendNudgeTaskCategory };
    case 'weighIn':
      return { key: 'weighInTaskCategory', current: s.weighInTaskCategory, assign: s.setWeighInTaskCategory };
    case 'bloodPressureLog':
      return { key: 'bloodPressureTaskCategory', current: s.bloodPressureTaskCategory, assign: s.setBloodPressureTaskCategory };
    case 'waterShortfall':
      return { key: 'waterShortfallTaskCategory', current: s.waterShortfallTaskCategory, assign: s.setWaterShortfallTaskCategory };
    case 'snackNudge':
      return { key: 'snackNudgeTaskCategory', current: s.snackNudgeTaskCategory, assign: s.setSnackNudgeTaskCategory };
    case 'produceFloor':
      return { key: 'produceFloorTaskCategory', current: s.produceFloorTaskCategory, assign: s.setProduceFloorTaskCategory };
    case 'produceNudge':
      return { key: 'produceNudgeTaskCategory', current: s.produceNudgeTaskCategory, assign: s.setProduceNudgeTaskCategory };
    case 'limitWarning':
      return { key: 'limitWarningTaskCategory', current: s.limitWarningTaskCategory, assign: s.setLimitWarningTaskCategory };
    case 'goalTarget':
      return { key: 'goalTargetTaskCategory', current: s.goalTargetTaskCategory, assign: s.setGoalTargetTaskCategory };
    case 'bookEvent':
      return { key: 'bookEventTaskCategory', current: s.bookEventTaskCategory, assign: s.setBookEventTaskCategory };
  }
}

/**
 * Points every generator's category setting at `to` where it named `from`, so
 * a rename doesn't leave the next generated task filed under a name nothing has
 * any more. Walks the same per-kind switch the ensure pass uses, which is what
 * keeps this from being a second list to forget a new generator in. mealSlot
 * and mealCook share a key, so assigning twice is harmless.
 */
export function renameGeneratedCategorySettings(from: string, to: string): void {
  for (const kind of GENERATED_KINDS) {
    const setting = generatedCategorySetting(kind);
    if (setting && setting.current === from) setting.assign(to);
  }
}

/**
 * The category a generator files under right now, by name, or null for none.
 * The read half of `setGeneratedCategory`, for the MCP server's automation list.
 */
export function getGeneratedCategory(kind: GeneratedKind): string | null {
  return generatedCategorySetting(kind)?.current ?? null;
}

/**
 * Point one generator's "File them under" setting at a category, or at nothing
 * (null). Writes the same stored value the Settings row does, so it counts as
 * an answer: `ensureCategoryFor` leaves an answered setting alone at startup.
 */
export function setGeneratedCategory(kind: GeneratedKind, category: string | null): void {
  generatedCategorySetting(kind)?.assign(category);
}

/**
 * Re-point every generator whose category setting names `from` at `to` (null
 * for none), and report which kinds that was. Called when a category is
 * deleted, so no setting is left naming a category that no longer exists: the
 * next generated task would file under that name, and `allCategories()` would
 * resurrect it as a section nobody made. Walks the same per-kind switch as the
 * rename above, which is what keeps this from being a second list.
 */
export function clearGeneratedCategorySettings(from: string, to: string | null): GeneratedKind[] {
  const cleared: GeneratedKind[] = [];
  for (const kind of GENERATED_KINDS) {
    const setting = generatedCategorySetting(kind);
    if (setting && setting.current === from) {
      setting.assign(to);
      cleared.push(kind);
    }
  }
  return cleared;
}

/** Whether this generator is currently switched on. */
function generatorEnabled(kind: GeneratedKind): boolean {
  // One answer, shared with Settings' own row and the settings-search index —
  // see generatorSwitchedOn. This used to be a switch per kind here and a
  // second switch per kind there, which is how calendarReview came to be
  // missing its read gate in both while health had it in both.
  return generatorSwitchedOn(kind, useSettingsStore.getState());
}

/**
 * Give a generator's tasks a category to file under.
 *
 * The same move `ensureCalendarEventCategory` makes, for the six kinds that
 * write tasks: a generator left at its shipped default filed *nothing*, and an
 * uncategorized task renders in the loose block above every section — so the
 * tasks the app writes unasked ended up at the very top of Today, which is the
 * position this whole change exists to give back to real work.
 *
 * Two pairs of them name the same category, which is why this reads the
 * registry rather than taking a name: see `GeneratedKindSpec.defaultCategory`.
 */
export function ensureGeneratedTaskCategory(kind: GeneratedKind, opts: { force?: boolean } = {}): void {
  if (!generatorEnabled(kind)) return;
  const setting = generatedCategorySetting(kind);
  if (!setting) return;
  const { key, current, assign } = setting;
  ensureCategoryFor(key, GENERATED_KIND_SPECS[kind].defaultCategory, current, assign, !!opts.force);
}

/** Every generator that's on, at startup. Idempotent, like the calendar's. */
export function ensureGeneratedTaskCategories(): void {
  GENERATED_KIND_LIST.forEach(spec => ensureGeneratedTaskCategory(spec.kind));
}
