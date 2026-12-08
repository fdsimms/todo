import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useSheetSubject } from '../hooks/useSheetSubject';
import {
  classifyPlanned,
  consumedRows,
  plannedIngredientsForRecipe,
  restockRows,
} from '../utils/mealPlanGroceries';
import { leftoverKeepDaysFor, leftoverPartsFor } from '../utils/leftovers';
import { addLeftoverOptOut, removeLeftoverOptOut, isLeftoverOptedOut } from '../utils/leftoverOptOut';
import { asWrittenCookedWeight } from '../utils/mealLog';
import { recipeNutrition } from '../utils/recipeNutrition';
import { standingSwapMap } from '../utils/standingSwaps';
import { onHandNameKeys } from '../utils/grocerySuggest';
import { CookRecapSheet } from './CookRecapSheet';
import { LeftoverSheet } from './LeftoverSheet';

/**
 * The post-cook sheet and everything it needs, reading its whole subject from
 * `useMealPlanStore.cookRecap`.
 *
 * **Self-contained so it can be rendered from more than one screen with one
 * line**, which is the point of it: a meal is marked cooked from the plan and
 * from the "Make X" task on Today, and none of what the sheet asks about should
 * depend on which. That's also what let the leftovers question stop being the
 * task list's alone — it used to be a banner raised only by `setCookedPaired`,
 * because the plan already had the row on a meal's own sheet and the task list
 * had nothing.
 *
 * **Every list is recomputed live, never snapshotted at cook time.** The rows,
 * the restock count, the leftover parts and the keep-for window are all read
 * off the recipe as it now stands — same call the banners this replaced made,
 * and the same payoff: ticking things off in the sheet takes them out of
 * `consumedRows`, so the section empties as it's answered rather than sitting
 * there restating what was already said.
 *
 * **It declines to open when there is nothing to ask.** A cooking with no
 * pantry lines to name, nothing to buy and a dish already weighed has no sheet
 * (the leftovers question alone never opens it) — the recap is cleared
 * instead, which is the "hidden rather than hedged" call the banners made by
 * rendering null at 0.
 */
export function CookRecap() {
  const recap = useMealPlanStore(s => s.cookRecap);
  // The sheet closes through `visible` rather than by leaving the tree, so it
  // still needs the cooking it is about for the commit it spends fading out.
  // Everything the sheet *draws* reads this; the live recap still decides
  // whether it is open, and still drives the clear below. See useSheetSubject.
  const shownRecap = useSheetSubject(recap);
  const clearCookRecap = useMealPlanStore(s => s.clearCookRecap);
  const recipes = useRecipeStore(useShallow(s => s.recipes));
  const setCookedWeight = useRecipeStore(s => s.setCookedWeight);
  const items = useGroceryStore(useShallow(s => s.items));
  const itemProducts = useGroceryStore(useShallow(s => s.itemProducts));
  const itemSubs = useGroceryStore(useShallow(s => s.itemSubs));
  const logLeftover = useLeftoverStore(s => s.logLeftover);
  const allLeftovers = useLeftoverStore(useShallow(s => s.leftovers));
  // Ranked behind the one other thing a tick can raise — see `waiting` below.
  const pendingFinishLeftoverId = useLeftoverStore(s => s.pendingFinishLeftoverId);
  const cookRecapEnabled = useSettingsStore(s => s.cookRecapEnabled);
  const restockOfferEnabled = useSettingsStore(s => s.restockOfferEnabled);
  const leftoverPromptOptOuts = useSettingsStore(s => s.leftoverPromptOptOuts);
  const setLeftoverPromptOptOuts = useSettingsStore(s => s.setLeftoverPromptOptOuts);

  const [leftoverVisible, setLeftoverVisible] = useState(false);
  // "Don't ask again" was just pressed on this sheet: the row stays, as a note
  // with an Undo, rather than vanishing with nothing to say it was heard.
  const [mutedHere, setMutedHere] = useState(false);

  const recipesById = useMemo(() => new Map(recipes.map(r => [r.id, r])), [recipes]);
  // What the cook actually cooked with — see standingSwaps.ts.
  const swaps = useMemo(() => standingSwapMap(itemSubs, items), [itemSubs, items]);

  // Resolve-or-shrug, like every other cross-row pointer here: a recipe deleted
  // between cooking it and answering leaves a meal that can still have left
  // something in the fridge, and nothing else to say.
  const recipe = shownRecap?.recipeId ? recipesById.get(shownRecap.recipeId) ?? null : null;

  const classified = useMemo(() => {
    if (!shownRecap || !recipe) return [];
    // Live, not persisted — matches cookedConsumption's own resolution, so
    // the recap names what was actually consumed (see ChoiceResolution.onHand).
    return classifyPlanned(
      plannedIngredientsForRecipe(
        recipe, recipesById, { chosen: shownRecap.choices, overrides: shownRecap.overrides, itemPicks: shownRecap.itemPicks, onHand: onHandNameKeys(items, new Date(), itemProducts) }, shownRecap.scale, swaps
      ).filter(line => !line.undecidedItem),
      items,
      new Date(),
      [],
      null,
      itemProducts
    );
  }, [shownRecap, recipe, recipesById, items, itemProducts, swaps]);

  const rows = useMemo(() => consumedRows(classified), [classified]);

  /**
   * Whether to ask what the finished dish weighed.
   *
   * Once per recipe, and only where the answer would be used: a meal with no
   * recipe has nowhere to keep it, a recipe that already has one is being
   * asked something it has answered, and a dish whose nutrition rollup
   * declines has no figures for a weight to divide — the weight is only ever a
   * fraction applied to those figures, so without them it measures nothing.
   * See Recipe.cookedWeightG.
   */
  const askCookedWeight = useMemo(() => {
    if (!recipe || recipe.cookedWeightG !== null) return false;
    // With the standing swaps, the same read the after-meal prompt measures
    // the weight against: a dish whose figures exist only once "oat milk for
    // milk" is applied still has something for a weight to divide.
    return recipeNutrition(recipe, items, itemProducts, recipesById, { chosen: shownRecap?.choices ?? [], overrides: shownRecap?.overrides, itemPicks: shownRecap?.itemPicks ?? [] }, 1, swaps) !== null;
  }, [recipe, items, itemProducts, recipesById, shownRecap, swaps]);

  const restockList = useMemo(
    () => (restockOfferEnabled ? restockRows(classified) : []),
    [classified, restockOfferEnabled]
  );

  const seed = useMemo(() => {
    if (!shownRecap) return null;
    return {
      title: shownRecap.title,
      recipeId: shownRecap.recipeId,
      sourceEntryId: shownRecap.entryId,
      // Under this cooking's own choices, so a night the roast potatoes won
      // never offers to log leftover mash — the mash was never made.
      parts: leftoverPartsFor(shownRecap.title, recipe ?? undefined, recipesById, { chosen: shownRecap.choices, overrides: shownRecap.overrides }),
      // What the dish itself says it keeps for, so the usual log is still one
      // tap for a recipe that lasts a week rather than a stepper to correct
      // every time. A free-text meal has no recipe to ask and falls back.
      keepDays: leftoverKeepDaysFor(recipe ?? undefined),
    };
  }, [shownRecap, recipe, recipesById]);

  // "Don't ask again" is by recipe, or by title for a meal with no recipe. It
  // reads the live list, so pressing it takes the row off the open sheet.
  const askLeftovers =
    !!shownRecap?.canLogLeftovers &&
    (mutedHere || !isLeftoverOptedOut(leftoverPromptOptOuts, shownRecap.recipeId, shownRecap.title));
  // Read off the saved rows, so it survives the sheet closing and reopening.
  const loggedLeftovers = useMemo(
    () => (shownRecap ? allLeftovers.filter(l => l.sourceEntryId === shownRecap.entryId).map(l => l.title) : []),
    [allLeftovers, shownRecap]
  );
  // The fridge question rides along when the sheet opens for something else,
  // but never opens it alone: nobody has put the food away yet when they tick
  // the meal. Leftovers are logged from the meal's own sheet or the fridge.
  const hasSomethingToAsk = askCookedWeight || rows.length > 0 || restockList.length > 0;

  /**
   * Held back while the one other thing a tick can raise is up.
   *
   * Ticking a leftover-backed meal off completes its task, and `completeTask`
   * asks whether that was the last of the container (`FinishLeftoverPrompt`, an
   * Alert). Both come off the same tap, and a page sheet sliding up under an
   * alert is the stacking the old banners were ranked to avoid. This waits
   * instead: answering the alert clears the pending id and the sheet arrives.
   */
  const waiting = !!pendingFinishLeftoverId;

  const close = () => {
    setLeftoverVisible(false);
    setMutedHere(false);
    clearCookRecap();
  };

  // A cooking that turns out to have nothing to ask about is cleared rather
  // than merely rendered as nothing: the recap is what says the moment is still
  // open, and one left set with an empty sheet behind it would be a tap that
  // swallowed itself. Same for the setting being off.
  //
  // Not while the leftover sheet this one opened is up, though — the sheet
  // it's nested inside (see CookRecapSheet's `children`) would go down with
  // it. Adding restock items closes the section itself (the row disappears
  // once the store reclassifies it), so if that was the only thing left open,
  // this fires and clears the recap — same as any other section emptying out.
  useEffect(() => {
    if (recap && !leftoverVisible && (!cookRecapEnabled || !hasSomethingToAsk)) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recap, cookRecapEnabled, hasSomethingToAsk, leftoverVisible]);

  // Live: what the sheet is *for* right now. A recap that has been cleared,
  // or is ranked behind the leftover alert, closes the sheet rather than
  // taking it out of the tree while it is still on screen.
  const open = !!recap && cookRecapEnabled && !waiting && hasSomethingToAsk;
  if (!shownRecap) return null;

  return (
    <CookRecapSheet
      // Keyed to the cooking, so a second one arriving can't inherit the
      // first's ticks. The sheet's own reset runs on `visible` going true,
      // which covers the one case this sheet reopens under the same key —
      // coming back from the leftover alert it was ranked behind — and the key
      // covers the case that reset can't see, a different cooking entirely.
      key={shownRecap.entryId}
      visible={open}
      title={shownRecap.title}
      onLogLeftovers={askLeftovers ? () => setLeftoverVisible(true) : undefined}
      loggedLeftovers={loggedLeftovers}
      onNeverAskLeftovers={
        askLeftovers
          ? () => {
              setLeftoverPromptOptOuts(addLeftoverOptOut(leftoverPromptOptOuts, shownRecap.recipeId, shownRecap.title));
              setMutedHere(true);
            }
          : undefined
      }
      leftoversMuted={mutedHere}
      onUndoNeverAskLeftovers={() => {
        setLeftoverPromptOptOuts(removeLeftoverOptOut(leftoverPromptOptOuts, shownRecap.recipeId, shownRecap.title));
        setMutedHere(false);
      }}
      cookedWeight={
        askCookedWeight && recipe
          // Divided by this cooking's scale on the way in, because what goes on
          // the recipe is what the recipe makes as written — a doubled Sunday
          // weighs twice that. `cookedDishGrams` multiplies it back out at
          // every later reading.
          ? { onSet: grams => setCookedWeight(recipe.id, asWrittenCookedWeight(grams, shownRecap.scale)) }
          : undefined
      }
      rows={rows}
      restockRows={restockList}
      onClose={close}
    >
      {seed && (
        <LeftoverSheet
          visible={leftoverVisible}
          leftover={null}
          seed={seed}
          onLog={(picks, storedAt, keepDays, weightG) => picks.forEach(pick => logLeftover({
            title: pick.title,
            storedAt,
            keepDays,
            frozen: pick.frozen,
            recipeId: pick.recipeId,
            // Set only where the sheet wrote one container, which is the only
            // case it asks for a weight in.
            weightG,
            // The one thing the sheet can't have changed: every container here
            // came out of that cooking, whichever part of it it is.
            sourceEntryId: shownRecap.entryId,
          }))}
          // Never called: this only ever logs new containers. The rows it writes
          // are edited from the fridge, where the whole of that half already is.
          onRename={() => {}}
          onSetStoredAt={() => {}}
          onSetKeepDays={() => {}}
          onSetWeight={() => {}}
          onFinish={() => {}}
          onSetFrozen={() => {}}
          onSplit={() => {}}
          onReopen={() => {}}
          onDelete={() => {}}
          // Back to the recap rather than out of both: the fridge is one of
          // three questions, and logging a container is not an answer to the
          // other two.
          onClose={() => setLeftoverVisible(false)}
        />
      )}
    </CookRecapSheet>
  );
}
