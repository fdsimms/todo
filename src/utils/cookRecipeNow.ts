import { useMealPlanStore, type MealPlanDraft } from '../store/useMealPlanStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { RecipeOverride } from '../types';
import { cookEntryForRecipe, earliestUnplannedSlot } from './mealPlan';
import { dayKeyOf, getLogicalToday } from './dateUtils';
import { slotForHour } from './mealLog';
import { isUnscaled } from './recipeScale';

/** What a recipe's page is set to: how much of it, which alternatives, and what replaces what. */
export interface RecipeSetup {
  scale: number;
  choices: readonly string[];
  overrides: readonly RecipeOverride[];
}

/**
 * The page's setup as the fields of a planned meal, with only the parts the
 * person changed. A page opens as written with nothing picked, so those values
 * are "didn't say" rather than an answer: written onto a meal they would undo
 * the household's usual scale, or a scale and picks the plan already holds.
 */
export function recipeSetupDraft(
  setup: RecipeSetup | undefined,
): Pick<MealPlanDraft, 'recipeScale' | 'recipeChoices' | 'recipeOverrides'> {
  if (!setup) return {};
  return {
    ...(isUnscaled(setup.scale) ? {} : { recipeScale: setup.scale }),
    ...(setup.choices.length > 0 ? { recipeChoices: [...setup.choices] } : {}),
    ...(setup.overrides.length > 0 ? { recipeOverrides: [...setup.overrides] } : {}),
  };
}

/**
 * Logs a recipe as cooked from somewhere with no meal-plan entry to hang the
 * post-cook sheet off: the recipe library, and a cook timer's Done on the Lock
 * Screen. Plans it onto today first (when today has no unlogged entry for it),
 * so `finishCookForRecipe` finds a row to pair and `CookRecap` opens with its
 * leftovers question. Without that row the cooking only moved the recipe's
 * counters and nothing asked.
 *
 * **Into the meal the clock says it is**, when that meal is one the person
 * plans (`slotForHour`), and only otherwise into the earliest unplanned slot:
 * earliest-unplanned alone filed a dinner cooked at 7 PM as that morning's
 * breakfast.
 *
 * `setup` is the recipe page's own scale and picks, which the meal has to carry:
 * the post-cook sheet divides the weighed dish by the meal's scale and opens the
 * pantry items its picks used, so a double batch logged as a single one saved
 * twice the weight per serving. The Lock Screen has no page, so it passes none.
 */
export function cookRecipeNow(recipeId: string, setup?: RecipeSetup): void {
  const meals = useMealPlanStore.getState();
  const recipe = useRecipeStore.getState().recipes.find(r => r.id === recipeId);
  const dayKey = dayKeyOf(getLogicalToday());
  const todayEntries = meals.entriesForDayLive(dayKey);
  const planned = cookEntryForRecipe(todayEntries, recipeId, dayKey);
  const { recipeScale, recipeChoices, recipeOverrides } = recipeSetupDraft(setup);
  if (planned) {
    if (recipeScale !== undefined) meals.setRecipeScale(planned.id, recipeScale);
    if (recipeChoices) meals.setRecipeChoices(planned.id, recipeChoices);
    if (recipeOverrides) meals.setRecipeOverrides(planned.id, recipeOverrides);
  } else if (recipe) {
    const slots = useSettingsStore.getState().mealSlotsEnabled;
    // The real clock, not a logical one: this is the time of eating.
    const byClock = slotForHour(new Date().getHours());
    meals.planMeal({
      date: dayKey,
      slot: slots.includes(byClock) ? byClock : earliestUnplannedSlot(todayEntries, dayKey, slots),
      recipeId,
      title: recipe.name,
      recipeScale,
      recipeChoices,
      recipeOverrides,
    });
  }
  meals.finishCookForRecipe(recipeId);
}
