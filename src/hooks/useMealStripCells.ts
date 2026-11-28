import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '../store/useSettingsStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useMealSkipStore } from '../store/useMealSkipStore';
import { describeProductOfItem } from '../utils/groceryProduct';
import { titleForEntry } from '../utils/mealPlan';
import { mealStripCells, mealStripSlots, type MealStripCell } from '../utils/mealStrip';
import type { FoodLogEntry, Recipe } from '../types';

/**
 * The day's meal strip cells, and the recipes by id they were titled from.
 * Shared by `MealStrip` (which draws them) and the glance strip's Meals chip
 * (which counts them), so the chip can't say 2 of 3 while the card says 1.
 *
 * `refreshKey` is Today's minute tick. The plan and the log are read through
 * functions that fall back to SQLite when the day is outside a screen's
 * window, which no subscription can see, so this is what keeps a write made
 * elsewhere from waiting for a remount.
 */
export function useMealStripCells(dayKey: string, refreshKey?: unknown): {
  cells: MealStripCell[];
  recipesById: Map<string, Recipe>;
} {
  const enabled = useSettingsStore(useShallow(s => s.mealSlotsEnabled));
  const planWindow = useMealPlanStore(s => s.entries);
  const logCount = useFoodLogStore(s => s.totalCount);
  const logWindow = useFoodLogStore(s => s.entries);
  const recipes = useRecipeStore(s => s.recipes);
  const itemProducts = useGroceryStore(s => s.itemProducts);
  const items = useGroceryStore(s => s.items);
  const skips = useMealSkipStore(s => s.skips);

  const recipesById = useMemo(() => new Map<string, Recipe>(recipes.map(r => [r.id, r])), [recipes]);
  const slots = useMemo(() => mealStripSlots(enabled), [enabled]);
  const cells = useMemo(() => {
    const planned = useMealPlanStore.getState().entriesForDayLive(dayKey);
    const logged = useFoodLogStore.getState().recentEntries(dayKey, dayKey);
    // A log entry from a product is labeled "item, product". The strip says
    // one or the other: the product when there is one, else the item.
    const logLabelOf = (e: FoodLogEntry) => {
      const product = e.productId ? itemProducts.find(p => p.id === e.productId) : null;
      const item = e.itemId ? items.find(i => i.id === e.itemId) : null;
      return (product && describeProductOfItem(product, item?.name)) || e.label;
    };
    const skipped = skips.filter(s => s.dayKey === dayKey).map(s => s.slot);
    return mealStripCells(slots, planned, logged, dayKey, e => titleForEntry(e, recipesById), logLabelOf, skipped);
    // The window and count deps aren't read here: they're the signal that a
    // read of the day would now come back different (see `refreshKey`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, dayKey, recipesById, itemProducts, items, skips, planWindow, logCount, logWindow, refreshKey]);

  return { cells, recipesById };
}
