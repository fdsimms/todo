import { format } from 'date-fns/format';
import type { MedicationLog } from '../types';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useMoodStore } from '../store/useMoodStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { clockTimeToken } from './clockTime';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { holdOnLog } from './foodHold';
import { plannedMealForLog } from './plannedMealForLog';
import { describeFoodAction, type FoodAction } from './searchFood';
import { dbGetFoodLogEntries } from '../db/database';
import { useHealthStore } from '../store/useHealthStore';
import { dayKeyOf, getCurrentDayStart, getLogicalDayKey } from './dateUtils';
import { effectiveWaterTargetMl } from './waterExerciseBoost';
import { confirmWithinLimit, recordDose, unrecordDose } from './doseRecording';
import { formatDose } from './medicationLog';
import { severityLabel } from './moodLog';
import { describeWater, waterEntryOf, waterHelping, waterTotalMl } from './waterLog';
import { resetToFoodLog, resetToMood } from '../navigation/navigationRef';
import type { DoseAction, GroceryAction, MoodAction, SearchAction, SymptomAction, WaterAction } from './searchActions';
import { runPantry } from './searchPantryRun';
import { topOf, type UndoHistoryActions, type UndoableAction } from './undoHistory';

/**
 * Running a search action (see `searchActions.ts`): the write, through the
 * same path the feature's own screen uses, and a way to take it back.
 *
 * A row that wrote something stays in the search results saying what it did,
 * with an Undo beside it, rather than closing the search: a mis-tap on a row
 * above the results is easy, and an undo that went away with the card would
 * leave a dose that was never taken in a health record, or milk on a list.
 */
export interface SearchActionReceipt {
  title: string;
  meta: string;
  undo: () => void;
  /**
   * A second, optional write the receipt offers beside Undo ("Add to grocery
   * list" after a pantry answer). Running it returns the receipt that replaces
   * this one, whose Undo takes back both.
   */
  followUp?: { label: string; accessibilityLabel: string; run: () => SearchActionReceipt };
}

/**
 * The row's own Undo for a write that also armed shake-to-undo: while that
 * entry is still the top of its store's history, undo through the history so
 * the shake doesn't offer the same step again; once something newer is on top,
 * take back just this write.
 */
function undoThrough(
  getStore: () => { undoStack: UndoableAction[] } & Pick<UndoHistoryActions, 'undoLastAction'>,
  entry: UndoableAction | null,
  direct: () => void,
): () => void {
  return () => {
    // Read when tapped: the history has moved on since the row was made.
    const store = getStore();
    if (entry && topOf(store.undoStack) === entry) store.undoLastAction();
    else direct();
  };
}

/** The store's water for one logical day, in ml. */
function waterOnDay(dayKey: string): { entryId: string | null; ml: number } {
  const entry = waterEntryOf(dbGetFoodLogEntries(dayKey, dayKey));
  return { entryId: entry?.id ?? null, ml: entry ? waterTotalMl([entry]) : 0 };
}

/**
 * Move the day's water row to `totalMl`, the way the food log's own stepper
 * commits: revise the row, create it on the day's first glass, delete it when
 * the total reaches nothing (`waterHelping`'s "absent, never a zero").
 */
function setWaterOnDay(dayKey: string, totalMl: number, at: Date): void {
  const { entryId } = waterOnDay(dayKey);
  const built = waterHelping(totalMl, at);
  const { addEntry, reviseEntry, removeEntry } = useFoodLogStore.getState();
  if (!built) {
    if (entryId) removeEntry(entryId);
    return;
  }
  if (entryId) {
    reviseEntry(entryId, built);
    return;
  }
  addEntry({
    ...built,
    grams: null,
    slot: null,
    recipeId: null,
    itemId: null,
    productId: null,
    mealPlanEntryId: null,
    at,
  });
}

/**
 * Adds `ml` of water to the logical day `at` falls on, through the same day
 * row the stepper commits to. For the Log Water Shortcut, whose glass may
 * have been asked for before midnight and reach the app after it.
 */
export function addWaterAt(ml: number, at: Date): void {
  const dayKey = getLogicalDayKey(at, useSettingsStore.getState().dayResetTime);
  setWaterOnDay(dayKey, waterOnDay(dayKey).ml + ml, at);
}

/** Today's water in ml, for the row's "so far" line. */
export function waterTodayMl(now: Date = new Date()): number {
  return waterOnDay(getLogicalDayKey(now, useSettingsStore.getState().dayResetTime)).ml;
}

/**
 * Today's water target in ml, or undefined when none is set. The same one the
 * Food log shows (exercise boost included), so the two never disagree.
 */
export function waterTargetTodayMl(): number | undefined {
  const settings = useSettingsStore.getState();
  const today = useHealthStore.getState().today;
  const exerciseMinutes = today?.dayKey === dayKeyOf(getCurrentDayStart()) ? today.exerciseMinutes ?? null : null;
  return effectiveWaterTargetMl(settings.nutritionTargets.waterMl, exerciseMinutes, settings.waterExerciseBoost);
}

async function runDose(action: DoseAction): Promise<SearchActionReceipt | null> {
  // Through `recordDose` like every other door a dose comes in by, so the
  // limit is asked about and a low supply offers a refill.
  if (!(await confirmWithinLimit(action.dose.name, new Date(), action.dose))) return null;
  const log: MedicationLog | null = recordDose(action.dose);
  if (!log) return null;
  const entry = topOf(useMedicationStore.getState().undoStack);
  return {
    title: `Recorded ${log.name}`,
    meta: [formatDose(log), format(new Date(log.takenAt), clockTimeToken(useSettingsStore.getState().use24HourTime))].filter(Boolean).join(' at '),
    undo: undoThrough(useMedicationStore.getState, entry, () => unrecordDose(log)),
  };
}

function runWater(action: WaterAction): SearchActionReceipt {
  const at = new Date();
  const dayKey = getLogicalDayKey(at, useSettingsStore.getState().dayResetTime);
  const total = waterOnDay(dayKey).ml + action.ml;
  setWaterOnDay(dayKey, total, at);
  const unit = useSettingsStore.getState().waterUnit;
  const target = waterTargetTodayMl();
  return {
    title: `Logged ${describeWater(action.ml, unit)} of water`,
    meta: target !== undefined && target > 0
      ? `${describeWater(total, unit)} of ${describeWater(target, unit)} today`
      : `${describeWater(total, unit)} today`,
    // Re-read rather than restoring the old total: the day's row may have
    // been stepped from somewhere else since, and an undo takes back only
    // what this tap added.
    undo: () => setWaterOnDay(dayKey, waterOnDay(dayKey).ml - action.ml, at),
  };
}

function runGrocery(action: GroceryAction): SearchActionReceipt | null {
  if (action.onList !== null) return null;
  const store = useGroceryStore.getState();
  const preexisting = new Set(store.items.map(i => i.id));
  // The list named explicitly: this isn't the grocery screen, and a caller
  // that isn't passes the list it means (see CLAUDE.md). The store's own
  // undo is off because this row carries its own.
  const item = store.addByName(action.raw, undefined, undefined, { registerUndo: false, listId: action.listId });
  return {
    title: `Added ${item.name} to ${action.listName}`,
    meta: item.quantity ?? '',
    // Deletes the row if this add created it and nothing has been recorded on
    // it since, otherwise takes it back off the list.
    undo: () => useGroceryStore.getState().undoForAdds([item.id], preexisting)(),
  };
}

function runSymptom(action: SymptomAction): SearchActionReceipt | null {
  // A row with no severity chosen isn't runnable (`isRunnable`); this is the backstop for Return.
  if (action.severity === null) return null;
  // Through `addLog` like the sheet's Save, so the day key is stamped under
  // `dayResetTime`. No mood level: this entry says only that the symptom happened.
  const log = useMoodStore.getState().addLog(
    null,
    [{ name: action.symptom, severity: action.severity, ...(action.rating ? { rating: action.rating } : {}) }],
    null,
    action.at ?? undefined,
  );
  if (!log) return null;
  useMoodStore.getState().registerLogUndo(log);
  const entry = topOf(useMoodStore.getState().undoStack);
  return {
    title: `Logged ${action.symptom}`,
    meta: `${action.rating ? `${action.rating} of 10` : severityLabel(action.severity)} at ${format(new Date(log.loggedAt), clockTimeToken(useSettingsStore.getState().use24HourTime))}`,
    undo: undoThrough(useMoodStore.getState, entry, () => useMoodStore.getState().removeLog(log.id)),
  };
}

/** Log a food or saved meal the way the add sheet does: held from Health like it, and linked to the planned meal. */
function runFood(action: FoodAction): SearchActionReceipt | null {
  const at = new Date();
  const hold = holdOnLog(true, useSettingsStore.getState().healthWriteEnabled);
  const { measurement, meal, slot, name } = action;
  const recipeId = measurement?.recipeId ?? null;
  const mealPlanEntryId = plannedMealForLog(at, { slot, recipeId, names: [name] });
  const title = `Logged ${name}`;
  // Everything the row said but what it is called, which the title has.
  const meta = describeFoodAction(action).meta.join(', ');
  const food = useFoodLogStore.getState();
  if (meal) {
    const added = useSavedMealsStore.getState().logMeal(meal, slot, at, {
      mealPlanEntryId, servings: action.servings, undoable: false, ...hold,
    });
    if (added.length === 0) return null;
    return {
      title,
      meta,
      undo: () => added.forEach(e => useFoodLogStore.getState().removeEntry(e.id, { undoable: false })),
    };
  }
  if (!measurement) return null;
  const added = food.addEntry({ ...measurement, slot, mealPlanEntryId, at, ...hold });
  if (!added) return null;
  const entry = topOf(useFoodLogStore.getState().undoStack);
  return {
    title,
    meta,
    undo: undoThrough(useFoodLogStore.getState, entry, () => useFoodLogStore.getState().removeEntry(added.id, { undoable: false })),
  };
}

/** Open the food log's add sheet, searching for what a food row named. */
export function openFoodAddFor(action: FoodAction): void {
  resetToFoodLog(true, true, action.sheetQuery);
}

/** Open the mood log, filled in with what the words named. */
export function openMoodLogFor(action: MoodAction): void {
  resetToMood(true, { mood: action.mood, symptom: action.symptom });
}

/**
 * Run an action that writes. Resolves null when nothing was written (a dose
 * the limit confirm was cancelled on, a grocery row that's already on the
 * list). A mood action opens a screen instead; use `openMoodLogFor`.
 */
export async function runSearchAction(action: SearchAction): Promise<SearchActionReceipt | null> {
  switch (action.kind) {
    case 'dose': return runDose(action);
    case 'water': return runWater(action);
    case 'symptom': return runSymptom(action);
    case 'grocery': return runGrocery(action);
    case 'pantry': return runPantry(action);
    case 'food': return runFood(action);
    case 'mood': return null;
  }
}
