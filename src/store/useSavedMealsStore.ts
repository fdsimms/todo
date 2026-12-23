import { create } from 'zustand';
import type { FoodLogEntry, MealSlot, SavedMeal, SavedMealItem } from '../types';
import { dbDeleteSavedMeal, dbGetSavedMeals, dbInsertSavedMeal, dbUpdateSavedMealItems, dbUpdateSavedMealName } from '../db/database';
import { generateId } from '../utils/id';
import { useFoodLogStore } from './useFoodLogStore';
import { keepUnchanged } from '../utils/structuralSharing';
import { currentSavedMeal, type SavedMealSources } from '../utils/savedMealFigures';
import { scaleSavedMeal } from '../utils/savedMealScale';
import { resolveChoices, type ChoicePicks } from '../utils/savedMealChoice';

/**
 * Saved meals — several food log entries bundled under a name so the whole
 * combination can be logged again in one tap. See `SavedMeal` in
 * `types/index.ts` for why this is its own lightweight shape rather than a
 * trimmed `Recipe`.
 *
 * A thin CRUD store, same reasoning `useTemplateCategoryStore` is thin for:
 * there is no window to page through and no branching logic of its own — it
 * reads the whole table once and writes straight through. `logMeal` is the
 * one action with any behavior, and what it does is call `useFoodLogStore`'s
 * own `addEntry` once per item, which is deliberate: a saved meal has no
 * write path of its own into the log, it just replays the ordinary one N
 * times.
 */
interface SavedMealsStore {
  meals: SavedMeal[];
  initialized: boolean;
  initialize: () => void;
  /** Bundles the given entries into a new saved meal — the bulk bar's "Save as meal". */
  addFromEntries: (name: string, entries: FoodLogEntry[]) => SavedMeal | null;
  /**
   * The same write `addFromEntries` makes, taking already-built items rather
   * than logged entries — for the one caller with no entries to bundle:
   * `demoSeed.ts`, building a saved meal straight from catalog panels the way
   * every other seeded row is built, without first writing (and then having
   * to account for) throwaway food log entries just to read their shape back.
   */
  addMeal: (name: string, items: SavedMealItem[]) => SavedMeal | null;
  removeMeal: (id: string) => void;
  /**
   * Replaces a saved meal's items with the ones just reviewed ("Save changes to
   * this meal"). Refuses an empty list rather than leaving a meal that logs
   * nothing, and returns whether it wrote.
   */
  replaceItems: (id: string, items: SavedMealItem[]) => boolean;
  /**
   * Renames a saved meal. Refuses a blank name (the same refusal `addMeal`
   * makes) and returns whether it wrote. Entries already logged from the meal
   * keep the name they were logged under (`FoodLogEntry.savedMealName`).
   */
  renameMeal: (id: string, name: string) => boolean;
  /**
   * Logs every item in a saved meal, at the given moment and meal slot.
   *
   * Each item becomes its own new `FoodLogEntry` — the same rows re-picking
   * each food one at a time would have produced, just without re-finding or
   * re-amounting any of them. **Each food is measured as it stands now**
   * (`currentSavedMeal`), so a panel corrected since the meal was saved is the
   * figure it logs, and only then multiplied by `servings` (`scaleSavedMeal`).
   * Skips whatever `addEntry` itself refuses (an item with no figures can't exist here, since `dbGetSavedMeals` already
   * dropped it on read, but the check costs nothing to keep in step with it).
   */
  logMeal: (
    meal: SavedMeal,
    slot: MealSlot | null,
    at: Date,
    /**
     * `taskId` stamps each entry with the task whose completion is logging it,
     * and `undoable: false` keeps the entries out of shake-to-undo, for that
     * caller: the completion already has the undo bar. `mealPlanEntryId` links
     * each entry to the planned meal it answers, for a caller that already
     * knows which one (`LogMealEntrySheet`). `servings` logs the meal that many
     * times over (a task's `logSavedMealServings`), multiplied after each
     * food's figures are brought up to date. `picks` answers the meal's
     * either/or foods (`savedMealChoice.ts`); a meal with one left unanswered
     * logs nothing and returns an empty list, never a default, so a caller
     * that can't ask checks `hasChoices` first and sends the person to the
     * review sheet. `holdFromHealth` holds each entry the way a food logged from
     * the add sheet is held; a task checked off leaves it out (see `holdOnLog`).
     */
    opts?: { taskId?: string; undoable?: boolean; mealPlanEntryId?: string | null; servings?: number; picks?: ChoicePicks; holdFromHealth?: boolean },
  ) => FoodLogEntry[];
}

export const useSavedMealsStore = create<SavedMealsStore>((set, get) => ({
  meals: [],
  initialized: false,

  initialize() {
    set(state => keepUnchanged(state, { meals: dbGetSavedMeals(), initialized: true }));
  },

  addFromEntries(name, entries) {
    if (entries.length === 0) return null;
    return get().addMeal(name, entries.map(e => ({
      label: e.label,
      recipeId: e.recipeId,
      itemId: e.itemId,
      productId: e.productId,
      quantity: e.quantity,
      grams: e.grams,
      nutrition: e.nutrition,
      // The panel the entry kept, so what the meal logs can be corrected the
      // way the entry could (#2914). Written only when there is one, which
      // leaves an ordinary item's stored JSON exactly as it was.
      ...(e.sourcePanel ? { sourcePanel: e.sourcePanel } : {}),
    })));
  },

  addMeal(name, items) {
    const trimmed = name.trim();
    // Same refusal addEntry itself makes for a blank label: a meal nobody
    // could tell apart from another blank one is worth nothing saved.
    if (!trimmed || items.length === 0) return null;

    const meal: SavedMeal = {
      id: generateId(),
      name: trimmed,
      items,
      createdAt: new Date().toISOString(),
    };
    dbInsertSavedMeal(meal);
    set(s => ({ meals: [meal, ...s.meals] }));
    return meal;
  },

  removeMeal(id) {
    dbDeleteSavedMeal(id);
    set(s => ({ meals: s.meals.filter(m => m.id !== id) }));
  },

  replaceItems(id, items) {
    if (items.length === 0 || !get().meals.some(m => m.id === id)) return false;
    dbUpdateSavedMealItems(id, items);
    set(s => ({ meals: s.meals.map(m => (m.id === id ? { ...m, items } : m)) }));
    return true;
  },

  renameMeal(id, name) {
    const trimmed = name.trim();
    if (!trimmed || !get().meals.some(m => m.id === id)) return false;
    dbUpdateSavedMealName(id, trimmed);
    set(s => ({ meals: s.meals.map(m => (m.id === id ? { ...m, name: trimmed } : m)) }));
    return true;
  },

  logMeal(saved, slot, at, opts) {
    const addEntry = useFoodLogStore.getState().addEntry;
    const resolved = resolveChoices(saved.items, opts?.picks ?? {});
    if (!resolved.ok) return [];
    const meal = scaleSavedMeal(currentSavedMeal({ ...saved, items: resolved.items }, savedMealSources(), at), opts?.servings ?? 1);
    const written: FoodLogEntry[] = [];
    for (const item of meal.items) {
      const entry = addEntry({
        taskId: opts?.taskId,
        mealPlanEntryId: opts?.mealPlanEntryId ?? null,
        savedMealId: meal.id,
        savedMealName: meal.name,
        holdFromHealth: opts?.holdFromHealth,
        label: item.label,
        quantity: item.quantity,
        grams: item.grams,
        nutrition: item.nutrition,
        // The same helping as the entry it was saved from, so the same panel
        // to correct it against. See `SavedMealItem.sourcePanel`.
        sourcePanel: item.sourcePanel ?? null,
        slot,
        recipeId: item.recipeId,
        itemId: item.itemId,
        productId: item.productId,
        at,
      }, opts?.undoable === false ? { undoable: false } : undefined);
      if (entry) written.push(entry);
    }
    return written;
  },
}));

/**
 * What a saved meal's foods are measured against, read from the stores as they
 * are now. `useCurrentSavedMeals` reads the same four lists for the sheets that
 * show a meal before it is logged, so the screen and the log read one answer.
 */
function savedMealSources(): SavedMealSources {
  // Required at the call, as the grocery store requires this one: both stores
  // are heavy, and a saved meal only needs them at the moment it is logged.
  const { useGroceryStore } = require('./useGroceryStore') as typeof import('./useGroceryStore');
  const { useRecipeStore } = require('./useRecipeStore') as typeof import('./useRecipeStore');
  const grocery = useGroceryStore.getState();
  return {
    items: grocery.items,
    products: grocery.itemProducts,
    itemSubs: grocery.itemSubs,
    recipes: useRecipeStore.getState().recipes,
  };
}
