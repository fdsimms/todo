import type { FoodLogEntry } from '../types';
import type { FoodLogDraft } from '../store/useFoodLogStore';
import { getLogicalDayKey } from './dateUtils';
import { heldUntilFor } from './foodHold';

/**
 * The same food at another moment, as a new occurrence: what Duplicate logs.
 * It keeps what the food is and drops what only the original was part of (its
 * planned meal, its saved meal, the task that wrote it).
 */
export function foodCopyDraft(entry: FoodLogEntry, at: Date): FoodLogDraft {
  return {
    label: entry.label,
    quantity: entry.quantity,
    grams: entry.grams,
    nutrition: entry.nutrition,
    // The same food, so the same panel to correct it against later.
    sourcePanel: entry.sourcePanel ?? null,
    slot: entry.slot,
    recipeId: entry.recipeId,
    itemId: entry.itemId,
    productId: entry.productId,
    mealPlanEntryId: null,
    itemPicks: entry.itemPicks,
    at,
  };
}

/**
 * The same entry re-dated: still the meal it was, only its moment was wrong.
 * So it also keeps its planned meal, the saved meal it came from, the task
 * whose completion wrote it (unticking that task takes the food back by it),
 * and a hold from Apple Health, whose wait starts over.
 */
export function foodMoveDraft(entry: FoodLogEntry, at: Date): FoodLogDraft {
  return {
    ...foodCopyDraft(entry, at),
    mealPlanEntryId: entry.mealPlanEntryId,
    savedMealId: entry.savedMealId,
    savedMealName: entry.savedMealName,
    taskId: entry.taskId,
    holdFromHealth: !!entry.healthHeldUntil,
  };
}

/**
 * A food log row from a draft, or null for one the log refuses.
 *
 * `useFoodLogStore.addEntry`'s core, lifted out so the MCP server can write an
 * entry without the store, which it cannot load: the store reaches Apple Health
 * and React Native. Same move `taskDraft.ts` and `taskCompletion.ts` made for
 * tasks, and for their reason: a second copy of these rules would drift from
 * the first the next time either changed. The store still owns what is not a
 * row (its windows, and the Health write, which only the device a meal was
 * logged on may make).
 *
 * `siblingsOn` reads a day's rows from SQLite rather than from a loaded window:
 * a meal logged onto a day the screen is not showing must still append to that
 * day's order, not tie with its first row.
 */
export function buildFoodLogEntry(
  draft: FoodLogDraft,
  siblingsOn: (dayKey: string) => readonly FoodLogEntry[],
  newId: () => string,
  now: Date = new Date(),
): FoodLogEntry | null {
  const label = draft.label.trim();
  // An entry with nothing to call it renders as a blank row on a day's list,
  // which is a thing eaten that nobody can identify. Refused rather than
  // stored, the same call addLog makes about an entry recording nothing.
  if (!label) return null;
  if (Object.keys(draft.nutrition.amounts).length === 0) return null;

  const at = draft.at ?? now;
  const dayKey = getLogicalDayKey(at);
  // Appended to the bottom of the day's one running order, same "max + 1"
  // rule Task.sortOrder and TaskGroup.sortOrder both stamp a new row with —
  // never 0, or a manual reorder would be re-shuffled by the next add.
  const daySiblings = siblingsOn(dayKey);
  const sortOrder = daySiblings.length ? Math.max(...daySiblings.map(e => e.sortOrder)) + 1 : 0;
  return {
    id: newId(),
    dayKey,
    atISO: at.toISOString(),
    slot: draft.slot ?? null,
    label,
    recipeId: draft.recipeId ?? null,
    itemId: draft.itemId ?? null,
    productId: draft.productId ?? null,
    mealPlanEntryId: draft.mealPlanEntryId ?? null,
    // Only when a dish used one of two "either one" items, for the same reason.
    ...(draft.itemPicks?.length ? { itemPicks: draft.itemPicks } : {}),
    // Only present when a task's completion wrote it, so an ordinary entry's
    // shape (and every test that compares one) is unchanged.
    ...(draft.taskId ? { taskId: draft.taskId } : {}),
    // Likewise only present for an entry a saved meal wrote.
    ...(draft.savedMealId ? { savedMealId: draft.savedMealId, savedMealName: draft.savedMealName ?? null } : {}),
    quantity: draft.quantity.trim(),
    grams: draft.grams,
    nutrition: draft.nutrition,
    sourcePanel: draft.sourcePanel ?? null,
    // Empty at insert. Only the store's Health write fills it, on the device
    // the meal was logged on.
    healthSampleIds: [],
    // Only present on an entry logged before it was eaten, so an ordinary
    // entry's shape is unchanged. See FoodLogEntry.healthHeldUntil.
    ...(draft.holdFromHealth ? { healthHeldUntil: heldUntilFor(now) } : {}),
    sortOrder,
    createdAt: now.toISOString(),
  };
}
