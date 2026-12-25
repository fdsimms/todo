import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { subDays } from 'date-fns/subDays';
import { useColors } from '../theme/ThemeContext';
import { NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { EXTERNAL_NUTRIENT_KEYS, type FoodLogEntry, type FoodNutrition, type MealSlot, type NutrientKey } from '../types';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { usePendingEstimateStore } from '../store/usePendingEstimateStore';
import { MAX_PENDING_ESTIMATES, isQueueableFailure, type PendingEstimate } from '../utils/estimateQueue';
import { useRecipeStore } from '../store/useRecipeStore';
import { describeAIError, estimateMealNutrition } from '../services/aiSuggestions';
import type { RecipePhoto } from '../utils/recipePhoto';
import { FadeInImage } from './FadeInImage';
import {
  ESTIMATE_AMOUNT_MAX_LENGTH,
  ESTIMATE_DESCRIPTION_MAX_LENGTH,
  MAX_CONTEXT_FOODS,
  describeEstimate,
  estimateToPanel,
  refineDescription,
  type EstimateContextFood,
  type NutritionEstimate,
} from '../utils/nutritionEstimate';
import {
  RECALL_LIMIT,
  RECALL_MIN_QUERY,
  catalogRecallFoods,
  describeCatalogRecall,
  describeRecall,
  describedGrams,
  descriptionClauses,
  measuresByWeight,
  rankRecallCandidates,
  recallAmountAsk,
  recallFoods,
  recallMeasuringPanel,
  recallWeight,
  recalledHelping,
  describedEstimateFactor,
  estimateWholeGrams,
  type RecallAmountAsk,
  type RecallChange,
  type RecalledCatalogFood,
  type RecalledFood,
  type RecalledHelping,
} from '../utils/foodRecall';
import { creditedKeys, foodLogRecency, rankByRecency } from '../utils/foodLogRecents';
import { COUNT_PLACES, MAX_ESTIMATE_MULTIPLE, describeEstimateCount, estimateCountNoun, savedMealAmounts, savedMealsMatching, scalePanelToAmount, wholeEstimate } from '../utils/foodLog';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { useCurrentSavedMeals } from '../hooks/useCurrentSavedMeals';
import { formatQuantityAmount } from '../utils/quantity';
import { UNANSWERED } from '../utils/itemEither';
import { perServing, recipeNutrition } from '../utils/recipeNutrition';
import { standingSwapMap } from '../utils/standingSwaps';
import { packageHelping } from '../utils/scanPortion';
import { useGroceryStore } from '../store/useGroceryStore';
import { NUTRIENT_LABEL } from '../utils/foodNutrition';
import { dayKeyOf, getCurrentDayStart } from '../utils/dateUtils';
import { groceryNameKey } from '../utils/groceryParse';
import { haptics } from '../utils/haptics';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CountStepper } from './CountStepper';
import { LimitImpactLines } from './LimitImpactLines';
import { useLimitImpact } from '../hooks/useLimitImpact';
import { ESTIMATE_AMOUNT_OPTIONS, UNIT_OPTIONS, amountRefusal, amountText, factorFromTyped, type AmountUnit } from './EstimateAmountSheet';
import { InlineAction } from './InlineAction';
import { GhostText, Skeleton } from './Skeleton';
import { HoldFromHealthRow } from './HoldFromHealthRow';
import { useSettingsStore } from '../store/useSettingsStore';
import { holdOnLog } from '../utils/foodHold';
import { PressableScale } from './PressableScale';
import { SegmentedControl } from './SegmentedControl';
import { MealPickerRow } from './MealPickerRow';
import { TextField } from './TextField';
import { CookwareWeighIn } from './CookwareWeighIn';
import { useWeighIn } from '../hooks/useWeighIn';
import { plainGramsReading } from '../utils/cookware';
import { BUTTON_LABEL } from '../copy/shared';
import { RotatingChevron } from './RotatingChevron';
import { animateLayout } from '../utils/layoutAnimation';
import { HoverTouchable } from './HoverTouchable';

/**
 * "Cheeseburger and fries at Five Guys", read into figures to confirm.
 *
 * **The estimate is a proposal until somebody taps Log.** Nothing is written
 * before that, which is the rule the whole feature rests on rather than a
 * nicety: `docs/arch/health-data.md` licenses a dietary figure on it having
 * been entered by a person, and an estimate stored unconfirmed breaks exactly
 * that argument. The figures are on screen, itemised, before the tap. Same
 * call `sharedRecipeLinks` makes about a page waiting to be imported rather
 * than importing itself.
 *
 * **What the estimate claims is said in words beside it.** A chain's published
 * figures and a guess at a pub burger are different claims, and rendering a
 * bare number for both would present the second as the first. That sentence is
 * `describeEstimate`, which is a pure function so the rule that it never
 * advises is checkable rather than merely intended.
 *
 * **It offers what has already been eaten before it estimates anything.** If
 * the description names something in the food log or the recipe box, that is
 * real data the user already owns and it beats a guess. The offer is a row,
 * not a substitution: they may have eaten out and named the dish the same
 * thing.
 *
 * The food log half of that is the one with teeth, and `foodRecall.ts` sets out
 * why: a panel logged from a barcode or a database carries a source, and
 * describing the same food to the model records it again as an estimate, which
 * is permanent and which `sourceMix` then counts as a guess for ever. Handing
 * the stored panel straight back is the only path here that does not weaken
 * what is already known. A catalog row with figures filed on it is offered on
 * the same card and for the same reason, one serving at a time, since
 * `ItemProduct` holds no pack size for a whole-package option to divide.
 *
 * **What is left over is composition, and that is what the model gets the
 * records for.** "Half my chili recipe with rice" names nothing the log holds
 * whole, so no row can answer it, and the figures for the parts are sitting
 * right here. They go to `estimateMealNutrition` as context and come back as
 * `basis: 'own'`, which is a claim about where the numbers came from rather
 * than about how good they are: the result is still marked `estimated`,
 * because a composition the app did not compute is a guess however good its
 * inputs. `EstimateBasis` argues that at length.
 *
 * **Questions are asked, then skippable.** One or two, only where the answer
 * moves the figures a lot, and skipping simply leaves them out of the re-ask.
 * That is deliberately unlike `templateQuestions`, where every question has a
 * fallback answer because it fills a blank that must have a value; these only
 * narrow a re-ask, so unanswered is a meaningful state rather than a third one
 * for every reader to handle.
 *
 * **It is a panel inside the food log's own sheet, not a sheet of its own.**
 * The description is whatever is in that sheet's search field, so a food that
 * came up empty in the search is estimated from the words already typed, with
 * no second field and no second sheet to open and dismiss. The host mounts it
 * when its Estimate button is tapped and unmounts it on ×, which is what resets
 * it. × needs no confirm, since it is the one deliberate way out; the host's own
 * Cancel counts an open panel as unsaved work and asks first.
 */

// Map of this file (one component holding most of it; `grep -n '// ===='` is
// the table of contents):
//   state          the estimate on screen, the staged row (the description
//                  is the host's search field, passed in)
//   offers         past entries, catalog rows and recipes the text names
//   estimate       asking the model, refining with answers, the Log button
//   staged rows    a past entry's amount step (a weight, or an estimate's
//                  count or multiple), what it would log, and its one-tap +
//   save           keeping the estimate as a saved meal
//   render         the offer list (a staged row's amount step is
//                  `renderAmountStep`), the estimate row, the result card
// Below the component: PendingRecallCard, KcalFigure, NutrientLine, styles.

/**
 * A recall row staged for confirmation, before its amount is settled.
 *
 * `clause` is the piece of the typed description that produced this offer —
 * see `descriptionClauses` — and is what `logStaged` strikes from the field
 * on a successful log, rather than discarding the rest of a multi-food
 * description outright.
 */
type PendingRecallLog =
  | { kind: 'recall'; food: RecalledFood; clause: string }
  | { kind: 'catalog'; food: RecalledCatalogFood; clause: string };

/**
 * What a staged row's amount step holds, whichever question it asks (see
 * `askFor`): the weight field's text and the recorded weight it opened on, or
 * an estimate's count or multiple. Only the one its question reads is used.
 */
interface StagedAmount {
  weight: string;
  baseline: number | null;
  count: number | null;
  factor: number | null;
  /**
   * What was typed into a multiple's own amount field, or null while the field
   * shows the chosen share. Typed text outranks `factor` until a share is picked.
   */
  typed: string | null;
  unit: AmountUnit;
  /**
   * A multi-part estimate's amount, part by part: the multiple of each part it
   * opened on, and what was typed for each (null while the field shows the
   * multiple). Only the `parts` question reads these.
   */
  partBase: number[];
  partTyped: (string | null)[];
}

/** What logging a staged row writes, beside where and when it lands. */
type StagedWrite = RecalledHelping;

interface Props {
  /**
   * What was eaten, in words: the host sheet's search field. Read live, so
   * editing the field after an estimate brings the Estimate row back for the
   * new text (see `showEstimateRow`).
   */
  description: string;
  /**
   * Rewrites the host's field. Called when a "you've had this before" row logs
   * its own clause and the rest of the description is left to log.
   */
  onDescriptionChange: (text: string) => void;
  /** Which meal it lands in, chosen by the section the add was started from. */
  slot: MealSlot | null;
  /** The logical day being logged, so a backdated estimate lands where it is shown. */
  at: Date;
  /**
   * The planned meal this estimate is logging, carried onto whatever gets
   * saved, same field the host sheet's own `mealPlanEntryId` writes. Omitted
   * (or null) for every other caller.
   */
  mealPlanEntryId?: string | null;
  /**
   * The host's "Hold from Apple Health" switch, drawn here once there is an
   * estimate to log. It is the host's so one setting covers whichever way this
   * food ends up logged, and the host turns it back on for the next one.
   */
  holdFromHealth: boolean;
  onHoldChange: (hold: boolean) => void;
  /** Offered instead of estimating, when the description names one. See the note above. */
  onPickRecipe: (recipeId: string) => void;
  /**
   * After a successful Log, with the label of what was logged. The host decides
   * what follows: close, or with "Add another" on, reset for the next food.
   */
  onLogged: (label: string) => void;
  /**
   * After the described meal was saved for later because the request could not
   * be made (`usePendingEstimateStore`). Nothing was logged, so the host closes
   * or resets without the "added" bookkeeping `onLogged` carries.
   */
  onQueued: () => void;
  /**
   * A queued meal being refined (`PendingEstimatesCard`'s Refine). The panel
   * opens on its saved estimate, questions included, instead of asking again,
   * and a successful Log removes the queued row. It is the same panel, so an
   * answer or a typed amount re-asks the model exactly as it does for a fresh
   * estimate, which needs the connection the queue was waiting for.
   *
   * Save for later is not offered while this is set: the meal is already
   * queued, and a refinement that fails keeps the estimate on screen with its
   * Log button, so nothing is lost.
   */
  reviewing?: PendingEstimate | null;
  /** The × in the panel's own header. */
  onDismiss: () => void;
  /**
   * A photo of the plate ("Photograph your meal"). Sent with every ask, re-asks
   * included, and enough to ask with when nothing is typed. Save for later is
   * not offered with one: the queue keeps a description, and quietly keeping
   * the words without the photo would be a different meal.
   */
  photo?: RecipePhoto | null;
  /**
   * When given, the host draws the Log button (pinned, so a tall estimate can't
   * push it off screen) and this panel doesn't. Called with what to draw while
   * there is an estimate to log, and with null when there isn't or the panel
   * goes away. `run` is stable; it always logs what the panel shows now.
   */
  onLogAction?: (action: EstimateLogAction | null) => void;
}

/** What a host needs to draw the panel's Log button itself. */
export interface EstimateLogAction {
  label: string;
  accessibilityLabel: string;
  loading: boolean;
  run: () => void;
}

export function EstimatePanel({ description: rawDescription, onDescriptionChange, slot, at, mealPlanEntryId, holdFromHealth, onHoldChange, onPickRecipe, onLogged, onQueued, reviewing = null, onDismiss, onLogAction, photo = null }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const addEntry = useFoodLogStore(s => s.addEntry);
  const healthWriteEnabled = useSettingsStore(s => s.healthWriteEnabled);
  const hold = holdOnLog(holdFromHealth, healthWriteEnabled);
  const recentEntries = useFoodLogStore(s => s.recentEntries);
  const recipes = useRecipeStore(s => s.recipes);
  const savedMeals = useCurrentSavedMeals(useSavedMealsStore(s => s.meals));
  // Every recipe, so a composed dish counts its components — see the same
  // map in FoodLogEntrySheet.
  const recipesById = useMemo(() => new Map(recipes.map(r => [r.id, r])), [recipes]);
  const items = useGroceryStore(s => s.items);
  const itemProducts = useGroceryStore(s => s.itemProducts);
  // Standing swaps ("always use oat milk for milk"), so a recipe's figures here
  // are the ones its page shows and the ones it logs with. See standingSwaps.ts.
  const itemSubs = useGroceryStore(s => s.itemSubs);
  const swaps = useMemo(() => standingSwapMap(itemSubs, items), [itemSubs, items]);
  const addSavedMeal = useSavedMealsStore(s => s.addMeal);

  // ==== state ====
  // Capped where the old field capped it, since that is what the request accepts.
  const description = rawDescription.slice(0, ESTIMATE_DESCRIPTION_MAX_LENGTH);
  const [estimate, setEstimate] = useState<NutritionEstimate | null>(reviewing?.estimate ?? null);
  // What the chips show, and what the figures were last asked with. They differ
  // while someone is still choosing; the Update button is what brings them level.
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [appliedAnswers, setAppliedAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * The text of the first ask that just failed for a reason waiting can fix, or
   * null. Set only alongside `error`, and only for a fresh ask: a failed
   * refinement keeps the estimate it was refining, with its Log button, so
   * there is nothing to save, and saving its text would fold the answers in a
   * second time when the meal is refined later.
   */
  const [queueableText, setQueueableText] = useState<string | null>(null);
  const [chosenSlot, setChosenSlot] = useState<MealSlot | null>(slot);
  // Whether this estimate was just saved as a meal, so the button can turn into
  // a confirmation instead of offering to save the same thing twice. Reset
  // whenever the estimate itself changes, since a re-estimate or a fresh
  // description holds other figures.
  const [savedAsMeal, setSavedAsMeal] = useState(false);
  /**
   * The "you already have figures for this" row a person tapped, staged for
   * confirmation rather than logged on the tap itself — see the note above
   * `openPending` for why a tap used to log outright and no longer does.
   */
  const [pendingLog, setPendingLog] = useState<PendingRecallLog | null>(null);
  /**
   * The staged row's amount step, editable before it's logged, with what it
   * opened on so `stagedWrite` can tell an untouched amount from a changed
   * one and reuse the stored panel verbatim for the first.
   */
  const [pendingAmount, setPendingAmount] = useState<StagedAmount | null>(null);
  /** Why the staged row's last Log didn't log, shown in its card (#2914). */
  const [pendingError, setPendingError] = useState<string | null>(null);
  /**
   * The description the current estimate was asked about, before any answers
   * were folded into it. A refinement re-asks from this rather than from the
   * field, so an answer tapped after the field was edited still refines the
   * meal on screen; and the field differing from it is what brings the
   * estimate row back, to ask about the new text.
   */
  const [estimatedFor, setEstimatedFor] = useState<string | null>(reviewing?.estimate ? reviewing.description : null);
  /**
   * The questions the first estimate asked, held apart from the estimate
   * itself. A re-ask with an answer folded in may come back asking fewer (or
   * none), and the other questions leaving the screen the moment one is
   * answered would strand them unanswerable.
   */
  const [questions, setQuestions] = useState<NutritionEstimate['questions']>(reviewing?.estimate?.questions ?? []);
  /** Whether the full nutrient list and the per-ingredient split are open. */
  const [detailsOpen, setDetailsOpen] = useState(false);
  /**
   * The amount the person typed over the model's own guess ("200 g"), which
   * every re-ask carries, so answering a question afterward keeps it. Empty
   * means the model's assumption stands.
   */
  const [amount, setAmount] = useState('');
  /** The amount field's draft while it is open, or null while it is closed. */
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  /**
   * Cookware the typed amount was weighed in, for the "Based on" edit and for a
   * staged row's weight field. Two instances, because the two can be open at
   * once and a pick in one must not change the other. Each is cleared when its
   * field closes, since a pot belongs to the weighing it was picked for.
   */
  const amountWeighIn = useWeighIn('plate');
  const stagedWeighIn = useWeighIn('plate');
  /** Cookware for a weight typed into the description itself ("White rice 744g"); see `typedWeight`. */
  const descriptionWeighIn = useWeighIn('plate');
  /**
   * What has been eaten lately, taken once when the sheet opens.
   *
   * A snapshot rather than a subscription, the call `FoodLogEntrySheet` makes
   * for its own ranking: nothing happening underneath should reorder the offers
   * under the finger picking one, and the only thing that could is a write that
   * closes this sheet anyway. Ninety days for the reason given there, that a
   * fortnight answers "what do you eat" badly for anything weekly.
   */
  const [history] = useState<FoodLogEntry[]>(() => {
    const today = getCurrentDayStart();
    return recentEntries(dayKeyOf(subDays(today, 90)), dayKeyOf(today));
  });


  // ==== offers: what has been eaten or filed before ====
  // Real data the user already owns beats a guess, so every offer is made
  // before the request rather than after it comes back.

  // Matched per clause of the description (see `descriptionClauses`), not
  // over the whole string: "31 g baguette, 25g peach jam" is two foods, and
  // matching the whole thing as one query can surface a food that's only in
  // one of them while leaving no way to say which weight belongs to it.
  const recalled = useMemo(() => {
    const seen = new Set<string>();
    const out: { food: RecalledFood; clause: string }[] = [];
    for (const clause of descriptionClauses(description)) {
      for (const food of recallFoods(history, clause)) {
        if (seen.has(food.key)) continue;
        seen.add(food.key);
        out.push({ food, clause });
        if (out.length >= RECALL_LIMIT) return out;
      }
    }
    return out;
  }, [history, description]);

  /**
   * Catalog rows with figures on them, arranged by what has actually been
   * eaten before the description is matched against them.
   *
   * `rankByRecency` first and `rankRecallCandidates` second, which is the order
   * that matters: the match decides *whether* a row is offered and recency
   * decides which of two equally-named ones leads, so a pot eaten weekly
   * outranks a duplicate nobody has touched.
   */
  const catalogCandidates = useMemo(
    () => catalogRecallFoods(items, itemProducts),
    [items, itemProducts],
  );
  const recency = useMemo(() => foodLogRecency(history), [history]);
  const catalogMatches = useMemo(() => {
    // Anything already offered as something eaten is not offered again as
    // something owned: the entry knows the helping actually taken, where this
    // only knows what one serving of it is.
    const offered = new Set(recalled.flatMap(r => creditedKeys(r.food)));
    const open = catalogCandidates.filter(food => !offered.has(food.key));
    const ranked = rankByRecency(open, recency);
    const seen = new Set<string>();
    const out: { food: RecalledCatalogFood; clause: string }[] = [];
    for (const clause of descriptionClauses(description)) {
      for (const food of rankRecallCandidates(ranked, clause, 2)) {
        if (seen.has(food.key)) continue;
        seen.add(food.key);
        out.push({ food, clause });
        if (out.length >= 2) return out;
      }
    }
    return out;
  }, [catalogCandidates, recalled, recency, description]);

  /**
   * Recipes the description names, minus any already offered as something
   * eaten.
   *
   * A recipe logged last week appears on both lists otherwise, saying the same
   * name twice for two different actions. The recall wins that: it knows the
   * helping actually eaten, where the recipe row still has to go and ask for
   * one.
   *
   * Matched over the whole description rather than per clause: a recipe row
   * opens the picker instead of logging outright (its own accessibility label
   * already says the rest of the field is left out), so there's no weight to
   * misattribute and no in-place log to scope to one clause.
   */
  const matches = useMemo(() => {
    const key = groceryNameKey(description);
    if (key.length < RECALL_MIN_QUERY) return [];
    const offered = new Set(recalled.map(r => r.food.recipeId).filter(Boolean));
    return recipes
      .filter(r => !offered.has(r.id))
      .map(recipe => ({ recipe, weight: recallWeight(groceryNameKey(recipe.name), key) }))
      .filter(scored => scored.weight > 0)
      .sort((a, b) => b.weight - a.weight || a.recipe.name.localeCompare(b.recipe.name))
      .slice(0, 3)
      .map(scored => scored.recipe);
  }, [description, recipes, recalled]);

  /**
   * One helping of a catalog row, scaled off its own panel.
   *
   * Through `packageHelping` rather than read raw, because a panel filed per
   * 100g states figures for 100g and the row offers a serving. It carries the
   * panel's `source` through unchanged, which is as true of the helping as of
   * the packet.
   */
  const helpingOf = (food: RecalledCatalogFood) =>
    packageHelping(food.nutrition, food.choice.servings, food.choice.label, at);

  /**
   * The user's own figures, handed to the model for the meal that is not any
   * one of them.
   *
   * Everything offered as a row above is offered here too, plus the matched
   * recipes' per-serving figures, which have no row of their own because a
   * recipe row still has to go and ask for a helping. A description naming one
   * of these outright never needs the model at all; this is for "half my chili
   * with rice", where every part is known and the whole is not.
   */
  const context = useMemo<EstimateContextFood[]>(() => {
    const out: EstimateContextFood[] = [];
    for (const { food } of recalled) {
      out.push({ label: food.label, quantity: food.quantity, amounts: food.nutrition.amounts });
    }
    for (const { food } of catalogMatches) {
      const helping = helpingOf(food);
      if (helping) out.push({ label: food.label, quantity: food.choice.label, amounts: helping.amounts });
    }
    // A saved meal has no row here (the host sheet offers its own), but its
    // summed figures are exactly what "half my usual breakfast" needs.
    for (const meal of savedMealsMatching(savedMeals, description).slice(0, 2)) {
      const amounts = savedMealAmounts(meal.items);
      if (Object.keys(amounts).length > 0) out.push({ label: meal.name, quantity: '1 saved meal', amounts });
    }
    for (const recipe of matches) {
      const serving = perServing(recipeNutrition(recipe, items, itemProducts, recipesById, UNANSWERED, 1, swaps));
      if (serving) out.push({ label: recipe.name, quantity: '1 serving', amounts: serving });
    }
    return out.slice(0, MAX_CONTEXT_FOODS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recalled, catalogMatches, matches, savedMeals, description, items, itemProducts, at, swaps]);

  // ==== estimate: asking, refining, logging ====
  /**
   * Which request is the current one. Bumped by each new ask and when the
   * panel closes, so an answer is kept only if nothing has happened since it
   * was sent: a request answered after × has nowhere to land.
   */
  const runTokenRef = useRef(0);
  useEffect(() => () => { runTokenRef.current += 1; }, []);

  /**
   * Resolves to whether the request came back with an estimate, or null when
   * its answer was dropped because the session it belonged to has ended.
   */
  const run = async (text: string, fresh: boolean): Promise<boolean | null> => {
    const token = ++runTokenRef.current;
    setLoading(true);
    setError(null);
    setQueueableText(null);
    setSavedAsMeal(false);
    try {
      const result = await estimateMealNutrition(text, context, photo ?? undefined);
      if (token !== runTokenRef.current) return null;
      setEstimate(result);
      if (fresh) setQuestions(result.questions);
      return true;
    } catch (e) {
      if (token !== runTokenRef.current) return null;
      // A failed first ask has nothing to keep. A failed refinement does: the
      // estimate it was refining is still a real answer, with its Log button
      // and its questions, so it stays and the error is added under it rather
      // than the whole card going blank over one bad request.
      if (fresh) setEstimate(null);
      setError(describeAIError(e));
      setQueueableText(fresh && !photo && isQueueableFailure(e) ? text : null);
      return false;
    } finally {
      if (token === runTokenRef.current) setLoading(false);
    }
  };

  const handleEstimate = () => {
    if ((!description.trim() && !photo) || loading) return;
    haptics.tap();
    Keyboard.dismiss();
    setAnswers({});
    setAppliedAnswers({});
    setQuestions([]);
    setDetailsOpen(false);
    setAmount('');
    setAmountDraft(null);
    amountWeighIn.clear();
    setEstimatedFor(description);
    run(description, true);
  };

  // The host's Estimate button is the tap that asks for one, so with nothing
  // already logged to offer first there is no second tap to wait for. With
  // offers, they come first and the Estimate row is the way past them, which
  // is the "real data beats a guess" rule above.
  useEffect(() => {
    // A queued meal opens on the estimate it already has.
    if (reviewing?.estimate) return;
    if (recalled.length === 0 && catalogMatches.length === 0 && matches.length === 0) handleEstimate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-asked rather than adjusted here: the model knows what a large changes
  // about a portion and this sheet does not, and scaling a published figure by
  // a guessed multiplier would turn a real number into an invented one.
  //
  // A chip only stages its answer, and one Update button re-asks with all of
  // them, so a person with two questions pays for one request rather than two.
  // Clearing the last answer re-asks the plain description, not the stale
  // refinement.
  /** What a re-ask sends: the description with the typed amount and answers folded in. */
  const refinedText = (base: string, nextAnswers: Record<string, string>, nextAmount: string) =>
    refineDescription(
      base,
      questions.map(q => ({ prompt: q.prompt, answer: nextAnswers[q.prompt] ?? '' })),
      nextAmount,
    );

  const handleAnswer = (prompt: string, option: string) => {
    if (estimatedFor == null || loading) return;
    haptics.tap();
    setAnswers(current => ({ ...current, [prompt]: current[prompt] === option ? '' : option }));
  };

  /** Whether any chip differs from what the current figures were asked with. */
  const answersPending = questions.some(q => (answers[q.prompt] ?? '') !== (appliedAnswers[q.prompt] ?? ''));

  const handleUpdate = () => {
    if (estimatedFor == null || loading || !answersPending) return;
    haptics.tap();
    const next = answers;
    void run(refinedText(estimatedFor, next, amount), false).then(ok => {
      // Only a request that came back moves the figures, so a failure leaves
      // the chips staged and the button there to try again. A dropped answer
      // (null) belongs to a session that is already gone.
      if (ok === true) setAppliedAnswers(next);
    });
  };

  // The typed amount is re-asked like an answer is, for the same reason: the
  // model knows what 200 g of this is and this sheet does not. A failed ask
  // puts the old amount back so the row never names an amount the figures
  // don't reflect.
  const handleAmountSubmit = () => {
    if (estimatedFor == null || loading || amountDraft == null) return;
    let next = amountDraft.trim();
    // With cookware picked the field holds the scale's reading: the model is
    // asked about the food alone. A reading at or under the cookware stays in
    // the field and the picker says why, so nothing is sent.
    if (amountWeighIn.picked.length > 0) {
      const net = amountWeighIn.convert(plainGramsReading(next) ?? '');
      if (!net?.ok) return;
      next = `${net.grams} g`;
    }
    if (next === amount) { setAmountDraft(null); amountWeighIn.clear(); return; }
    haptics.tap();
    Keyboard.dismiss();
    const previous = amount;
    setAmount(next);
    setAmountDraft(null);
    amountWeighIn.clear();
    // Asked with the answers the figures already reflect, so staged chips stay
    // staged for the Update button rather than being folded in unannounced.
    void run(refinedText(estimatedFor, appliedAnswers, next), false).then(ok => {
      if (ok === false) setAmount(previous);
    });
  };

  /**
   * Keeps the meal that could not be estimated, to be asked about when there is
   * a connection and confirmed from the Food log screen. Writes nothing to the
   * log: see `utils/estimateQueue.ts`.
   */
  const handleSaveForLater = () => {
    if (queueableText == null) return;
    const result = usePendingEstimateStore.getState().enqueue({
      description: queueableText,
      slot: chosenSlot,
      at,
      mealPlanEntryId: mealPlanEntryId ?? null,
      context,
    });
    if (result === 'full') {
      haptics.error();
      setError(`You already have ${MAX_PENDING_ESTIMATES} meals waiting. Log or remove some on the Food log screen first.`);
      setQueueableText(null);
      return;
    }
    haptics.success();
    Keyboard.dismiss();
    onQueued();
  };

  const handleLog = () => {
    if (!estimate) return;
    const nutrition = estimateToPanel(estimate, at);
    if (!nutrition) { haptics.error(); return; }
    const written = addEntry({
      label: estimate.label,
      quantity: estimate.quantity,
      // No weight: a gram figure for a described meal would be one more
      // invented number with nothing to check it against.
      grams: null,
      nutrition,
      slot: chosenSlot,
      at,
      mealPlanEntryId: mealPlanEntryId ?? null,
      ...hold,
    });
    if (!written) { haptics.error(); return; }
    // The queued row this was refined from is answered by the entry just
    // written, so it leaves the queue with it rather than offering to log twice.
    if (reviewing) usePendingEstimateStore.getState().discard(reviewing.id);
    haptics.success();
    Keyboard.dismiss();
    onLogged(estimate.label);
  };

  // The host's pinned Log button calls through a ref, so what it logs is always
  // the latest render's estimate and meal while the action it holds stays put.
  const handleLogRef = useRef(handleLog);
  handleLogRef.current = handleLog;
  const hasEstimate = !!estimate;
  const logCal = estimate?.amounts.calorieKcal;
  const logLabel = logCal !== undefined ? `Log ${Math.round(logCal).toLocaleString()} cal` : 'Log';
  const logA11y = logCal !== undefined ? `Log ${Math.round(logCal)} calories` : 'Log this meal';
  useEffect(() => {
    if (!onLogAction) return;
    onLogAction(hasEstimate
      ? { label: logLabel, accessibilityLabel: logA11y, loading, run: () => handleLogRef.current() }
      : null);
  }, [onLogAction, hasEstimate, logLabel, logA11y, loading]);
  useEffect(() => () => onLogAction?.(null), [onLogAction]);

  // ==== staged rows: the amount step and the one-tap + ====
  /**
   * The row's measuring panel (`measuringPanel`) scaled to the weight this
   * row's own clause names, when it names one — "25g" against a food last
   * logged at 30g scales every stated key by 25/30, the same arithmetic a
   * portion sheet already trusts.
   *
   * Read off `staged.clause`, not the whole description: a second food named
   * alongside this one can carry its own weight ("31 g baguette, 25g peach
   * jam"), and a search over the whole field would find whichever number
   * comes first rather than the one next to this food. Null for the ordinary
   * case (no weight named in this clause, or one this food's panel can't
   * answer — a serving count with no `servingGrams`, say), which is what lets
   * every caller fall back to the recorded amount unchanged.
   */
  const scaledWeight = (staged: PendingRecallLog) => {
    const grams = describedGrams(staged.clause);
    return grams ? scalePanelToAmount(measuringPanel(staged), grams, null, at) : null;
  };

  /** The confirm step's weight field, read as a positive number of grams. */
  const parseWeightGrams = (text: string): number | null => {
    const n = Number(text.trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  /**
   * What a staged row's amount is measured against: a catalog row's own
   * panel, or for something eaten before the panel `recallMeasuringPanel`
   * picks, which is the database panel an unfiled food kept when it kept one.
   * `stagedWrite` measures off the same one, so the default weight and the
   * figure on the row are the ones that land.
   */
  const measuringPanel = (staged: PendingRecallLog) =>
    staged.kind === 'recall' ? recallMeasuringPanel(staged.food) : staged.food.nutrition;

  /**
   * Which question a staged row's amount step asks (#2914): a count in its
   * own unit or a multiple of the whole for an estimate, grams for anything
   * that can be weighed, and no field at all for a food that can't, since a
   * field whose value is ignored is worse than none. A catalog row is weighed
   * against its own panel when that panel can be. See `recallAmountAsk`.
   */
  /** The stated weight of the whole an estimate describes, when it has one. */
  const wholeGramsOf = (staged: PendingRecallLog): number | null => {
    return staged.kind === 'recall' ? estimateWholeGrams(staged.food) : null;
  };

  const askFor = (staged: PendingRecallLog): RecallAmountAsk => {
    if (staged.kind === 'recall') return recallAmountAsk(staged.food);
    return measuresByWeight(staged.food.nutrition) ? { kind: 'weight' } : { kind: 'none' };
  };

  /**
   * The amount a staged row opens with: the weight a "205g" already typed into
   * this food's own part of the description implies (`scaledWeight`), or the recorded one otherwise, and for an
   * estimate the count or multiple it was last logged at. `baseline` is the
   * recorded weight, kept so `stagedWrite` can tell an untouched weight from
   * an edited one; a count or multiple is compared with the ask's own
   * `opensAt` the same way.
   */
  const stagedDefaults = (staged: PendingRecallLog): StagedAmount => {
    const ask = askFor(staged);
    const scaled = ask.kind === 'weight' ? scaledWeight(staged) : null;
    const baseline = staged.kind === 'recall'
      ? staged.food.grams
      : helpingOf(staged.food)?.servingGrams ?? null;
    const weight = scaled?.grams != null ? String(scaled.grams) : (baseline != null ? String(baseline) : '');
    // A weight typed with an estimate ("29g hummus") opens the amount in the
    // estimate's own terms, the same way it does for a food weighed in grams.
    const described = staged.kind === 'recall' && (ask.kind === 'count' || ask.kind === 'multiple')
      ? describedEstimateFactor(staged.food, staged.clause)
      : null;
    const typedGrams = described !== null ? describedGrams(staged.clause)?.replace(/g$/, '') ?? null : null;
    return {
      weight,
      baseline,
      count: ask.kind === 'count'
        ? described !== null ? Math.round(ask.count.count * described * 100) / 100 : ask.opensAt ?? ask.count.count
        : null,
      factor: ask.kind === 'multiple' ? ask.opensAt : null,
      typed: ask.kind === 'multiple' ? typedGrams : null,
      unit: wholeGramsOf(staged) ? 'grams' : 'percent',
      partBase: ask.kind === 'parts' ? ask.opensAt : [],
      partTyped: ask.kind === 'parts' ? ask.parts.map(() => null) : [],
    };
  };

  /**
   * What a staged row logs at `amount`, or why it can't, in the words the card
   * shows. Everything that logs or shows a figure reads this: the row's
   * calories and its + at the amount the step opens with, the card's preview
   * and Log at whatever was chosen. So the figure on the row is the figure
   * that lands, and nothing logs a helping other than the one on screen.
   *
   * **An amount left as it opened logs the stored panel verbatim**, which is
   * the point: its `source` is the claim it was recorded under, and
   * re-describing the same food to the model would replace that with
   * `estimated`, permanently. A new weight is measured (`scalePanelToAmount`
   * keeps the source), and a new count or multiple of an estimate is taken of
   * its whole (`recalledHelping`), so changing the amount doesn't cost the
   * claim either. Comparing against what it opened with rather than scaling
   * unconditionally keeps an untouched amount byte-identical to the entry it
   * came from.
   *
   * **A weight that can't be used is said, never swapped for the recorded
   * helping.** That swap was the report (#2914): 110 typed into the field for
   * an estimate of "2 slices" logged the whole previous helping, with the
   * field still reading 110. Estimates are asked for a count or a multiple now
   * and never for grams, a food that can't be weighed shows no field, and
   * what's left (a field emptied, or a figure that isn't a weight) gets a line
   * in the card instead of a log.
   */
  const stagedWrite = (staged: PendingRecallLog, amount: StagedAmount): StagedWrite | { error: string } => {
    const ask = askFor(staged);
    let change: RecallChange | null = null;
    if (ask.kind === 'count') {
      if (amount.count !== null && amount.count !== ask.opensAt) change = { factor: amount.count / ask.count.count };
    } else if (ask.kind === 'multiple') {
      let factor = amount.factor;
      if (amount.typed !== null) {
        factor = factorFromTyped(amount.typed, amount.unit, wholeGramsOf(staged));
        // A typed amount that isn't usable is said, never swapped for a share.
        if (factor === null) return { error: amountRefusal(amount.unit, wholeGramsOf(staged)) };
      }
      if (factor !== null && factor !== ask.opensAt) change = { factor };
    } else if (ask.kind === 'parts') {
      // Each part is read in its own unit; one that isn't an amount is said,
      // never swapped for the multiple it opened on.
      const factors: number[] = [];
      for (let i = 0; i < ask.parts.length; i++) {
        const typed = amount.partTyped[i];
        const unit: AmountUnit = ask.parts[i].grams ? 'grams' : 'percent';
        const factor = typed == null ? amount.partBase[i] : factorFromTyped(typed, unit, ask.parts[i].grams, true);
        if (factor === null) return { error: `${ask.parts[i].label}: ${amountRefusal(unit, ask.parts[i].grams, true)}` };
        factors.push(factor);
      }
      if (factors.every(f => f === 0)) return { error: 'At least one part needs an amount above 0.' };
      if (factors.some((f, i) => f !== amount.partBase[i])) change = { factors };
    } else if (ask.kind === 'weight') {
      const text = amount.weight.trim();
      const reading = parseWeightGrams(text);
      if (reading === null && (text || amount.baseline !== null)) return { error: 'Enter a weight in grams.' };
      // With cookware picked the field is the scale's reading, and the food is
      // what is left once it comes off. A reading at or under the cookware is
      // refused in words rather than logged as a tiny helping.
      // Only the open card has a pick: every other row's figure (its +) is the
      // recorded amount and never has cookware taken off.
      const weighed = reading === null ? null : staged === pendingLog ? stagedWeighIn.convert(text) : { ok: true as const, grams: reading };
      if (weighed && !weighed.ok) return { error: weighed.reason };
      const grams = weighed ? weighed.grams : null;
      if (grams !== null && grams !== amount.baseline) change = { grams };
    }

    const unmeasured = { error: 'That amount can’t be measured for this food, so nothing was logged.' };
    if (staged.kind === 'recall') return recalledHelping(staged.food, change, at) ?? unmeasured;

    const food = staged.food;
    if (change && 'grams' in change) {
      const scaled = scalePanelToAmount(food.nutrition, `${change.grams}g`, null, at);
      if (!scaled) return unmeasured;
      return {
        quantity: scaled.grams != null ? `${scaled.grams}g` : food.choice.label,
        grams: scaled.grams,
        nutrition: scaled.nutrition,
        sourcePanel: null,
      };
    }
    const nutrition = helpingOf(food);
    if (!nutrition) return unmeasured;
    return { quantity: food.choice.label, grams: nutrition.servingGrams, nutrition, sourcePanel: null };
  };

  /**
   * The calories the row's + would log, for the row to show beside it. The
   * same write `logStaged` makes at the default amount, so the number on the
   * row is the number that lands in the day.
   */
  const stagedKcal = (staged: PendingRecallLog): number | undefined => {
    const write = stagedWrite(staged, stagedDefaults(staged));
    return 'error' in write ? undefined : write.nutrition.amounts.calorieKcal;
  };

  /**
   * Opens a "you've had this before" row into its amount step. Tapping the row
   * used to log it outright, at whatever weight it carried, with nothing on
   * screen saying so. The row's own + button is the one-tap log now, and the
   * "Change amount" button under the name is the way into this step; a bare
   * name tap was found unguessable.
   */
  const openPending = (staged: PendingRecallLog) => {
    haptics.tap();
    setPendingLog(staged);
    stagedWeighIn.clear();
    setPendingAmount(stagedDefaults(staged));
    setPendingError(null);
  };

  const cancelPending = () => {
    haptics.tap();
    Keyboard.dismiss();
    setPendingLog(null);
    setPendingAmount(null);
    setPendingError(null);
    stagedWeighIn.clear();
  };

  /** One field of the open amount step changed, which also clears a stale error. */
  const editPending = (patch: Partial<StagedAmount>) => {
    setPendingAmount(current => current && { ...current, ...patch });
    setPendingError(null);
  };

  /**
   * Logs a staged row at `amount`, through `stagedWrite`. Returns the reason
   * when it couldn't, for the card to show.
   *
   * Something eaten before carries the panel it kept (#2914): without it, a
   * database food nobody filed came back as an entry that could only be
   * renamed, and an estimate at a new count keeps the whole it was taken of so
   * it can be changed again. `mealPlanEntryId` is dropped for the reason
   * `duplicateEntry` drops it (this is a fresh eating, not the planned meal
   * again) unless the caller named one.
   *
   * The section this was opened from decides the meal; with no section, a
   * recalled food's own last-eaten meal stands, rather than it landing under
   * no meal at all.
   */
  const logStaged = (staged: PendingRecallLog, amount: StagedAmount): string | null => {
    const write = stagedWrite(staged, amount);
    if ('error' in write) { haptics.error(); return write.error; }

    const { food } = staged;
    const written = staged.kind === 'recall'
      ? addEntry({
        label: food.label,
        quantity: write.quantity,
        grams: write.grams,
        nutrition: write.nutrition,
        sourcePanel: write.sourcePanel,
        slot: chosenSlot ?? staged.food.slot,
        recipeId: staged.food.recipeId,
        itemId: staged.food.itemId,
        productId: staged.food.productId,
        mealPlanEntryId: mealPlanEntryId ?? null,
        at,
        ...hold,
      })
      : addEntry({
        label: food.label,
        quantity: write.quantity,
        grams: write.grams,
        nutrition: write.nutrition,
        slot: chosenSlot,
        itemId: staged.food.itemId,
        productId: staged.food.productId,
        mealPlanEntryId: mealPlanEntryId ?? null,
        at,
        ...hold,
      });
    if (!written) { haptics.error(); return 'Couldn’t log this. Try again.'; }

    haptics.success();
    Keyboard.dismiss();
    setPendingLog(null);
    setPendingAmount(null);
    setPendingError(null);
    stagedWeighIn.clear();

    // Logging this row is logging its own clause, not the whole field: "31 g
    // baguette, 25g peach jam" still has a baguette in it once the jam is
    // written. Strike just the clause that was logged and keep the sheet open
    // on what's left, rather than closing over an unlogged food with nothing
    // said about it. Only the first match is removed, in case two identical
    // clauses were typed. The now-stale estimate state (if any exists) is
    // cleared too, since it was asked about the fuller description.
    let struck = false;
    const remaining = descriptionClauses(description)
      .filter(clause => {
        if (!struck && clause === staged.clause) { struck = true; return false; }
        return true;
      })
      .join(', ');
    if (remaining.trim()) {
      onDescriptionChange(remaining);
      setEstimate(null);
      setEstimatedFor(null);
      setQuestions([]);
      setAnswers({});
      setError(null);
      setSavedAsMeal(false);
      return null;
    }

    onLogged(staged.food.label);
    return null;
  };

  const confirmPending = () => {
    if (!pendingLog || !pendingAmount) return;
    setPendingError(logStaged(pendingLog, pendingAmount));
  };

  /**
   * The row's + button: logs it at the amount the amount step would open with.
   * Should that ever fail, the step opens with the reason rather than the tap
   * doing nothing.
   */
  const quickLog = (staged: PendingRecallLog) => {
    const failed = logStaged(staged, stagedDefaults(staged));
    if (failed) {
      openPending(staged);
      setPendingError(failed);
    }
  };

  // ==== save as meal ====
  // Keeps the estimate as a saved meal of one food, with its figures, so the
  // same thing can be logged again without describing it or asking again. It
  // used to be filed as a recipe made of the words it was described with, which
  // dropped every figure: logging it again came back with no calories.
  const handleSaveMeal = () => {
    if (!estimate) return;
    const nutrition = estimateToPanel(estimate, at);
    const meal = nutrition && addSavedMeal(estimate.label, [{
      label: estimate.label,
      quantity: estimate.quantity,
      grams: null,
      nutrition,
      recipeId: null,
      itemId: null,
      productId: null,
    }]);
    if (!meal) { haptics.error(); return; }
    setSavedAsMeal(true);
    haptics.success();
  };

  // ==== render ====
  const shown = estimate ? EXTERNAL_NUTRIENT_KEYS.filter(k => estimate.amounts[k] !== undefined) : [];
  const kcal = estimate?.amounts.calorieKcal;
  const macros = estimate ? MACRO_KEYS.filter(k => estimate.amounts[k] !== undefined) : [];
  // Everything stated beyond the headline number and the tiles, for the one
  // line that says the rest exists (and that the unstated rest is unknown).
  const otherStated = shown.filter(k => k !== 'calorieKcal' && !MACRO_KEYS.includes(k)).length;
  // What logging this estimate would do to a Stay under limit.
  const limitImpacts = useLimitImpact(estimate?.amounts, at);

  const staged: PendingRecallLog[] = [
    ...recalled.map(r => ({ kind: 'recall' as const, food: r.food, clause: r.clause })),
    ...catalogMatches.map(r => ({ kind: 'catalog' as const, food: r.food, clause: r.clause })),
  ];
  const hasOffers = staged.length > 0 || matches.length > 0;
  const trimmed = description.trim();
  // The estimate row stays while there is nothing estimated yet, and comes back
  // once the field says something other than what the estimate on screen was
  // asked about.
  const showEstimateRow = !!trimmed && (!estimate || trimmed !== estimatedFor?.trim());
  // Foods you've logged are the answer on screen, with the estimate as the way
  // out of them; once there is an estimate it is the answer and leads.
  const offersFirst = hasOffers && !estimate;

  /**
   * The one gram weight typed into the description, or null when there is none
   * or more than one. With two ("31 g baguette, 25g peach jam") there is no
   * telling which food the pot was under, so no cookware is offered and each
   * is read as typed.
   *
   * **A pick rewrites the figure in the field rather than being applied
   * silently**: "Use 744 g" puts the net weight where the reading was, so the
   * recall rows, the estimate and the queue all read the same words the person
   * can see, and a reading at or under the cookware can't be logged by accident.
   */
  const typedWeight = useMemo(() => {
    const found = [...description.matchAll(/(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/gi)];
    return found.length === 1 ? { text: found[0][0], grams: found[0][1], at: found[0].index ?? 0 } : null;
  }, [description]);
  const hasTypedWeight = typedWeight !== null;
  useEffect(() => {
    if (!hasTypedWeight) descriptionWeighIn.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasTypedWeight]);
  const typedNet = typedWeight && descriptionWeighIn.picked.length > 0 ? descriptionWeighIn.convert(typedWeight.grams) : null;
  const applyTypedNet = () => {
    if (!typedWeight || !typedNet?.ok) return;
    haptics.tap();
    onDescriptionChange(
      `${description.slice(0, typedWeight.at)}${typedNet.grams} g${description.slice(typedWeight.at + typedWeight.text.length)}`,
    );
    descriptionWeighIn.clear();
  };

  /**
   * The open card's amount step, in whichever question `askFor` says the row
   * is asked: a weight, a count in the estimate's own unit, a multiple of the
   * whole, or none at all.
   */
  const renderAmountStep = (row: PendingRecallLog, ask: RecallAmountAsk, amount: StagedAmount) => {
    const { food } = row;
    switch (ask.kind) {
      case 'weight':
        return (
          <View>
            <Text style={styles.confirmCaption}>How much</Text>
            <View style={styles.confirmInputRow}>
              <TextField
                style={styles.confirmInput}
                value={amount.weight}
                onChangeText={text => editPending({ weight: text })}
                keyboardType="decimal-pad"
                inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                selectTextOnFocus
                placeholder="Amount"
                placeholderTextColor={colors.textTertiary}
                accessibilityLabel={`Amount to log for ${food.label}, in grams`}
              />
              <Text style={styles.confirmSuffix}>g</Text>
            </View>
            <View style={styles.amountWeighIn}>
              <CookwareWeighIn weighIn={stagedWeighIn} scaleText={amount.weight} surface="card" noun="plate" />
            </View>
          </View>
        );
      case 'count': {
        const count = amount.count ?? ask.count.count;
        return (
          <View>
            <Text style={styles.confirmCaption}>How much</Text>
            <View style={styles.confirmWeightRow}>
            <Text style={styles.confirmWeightLabel}>Amount to log</Text>
            <CountStepper
              value={count}
              onChange={next => { if (next !== null) editPending({ count: next }); }}
              min={Math.min(1, ask.count.count)}
              max={ask.count.count * MAX_ESTIMATE_MULTIPLE}
              places={COUNT_PLACES}
              format={n => formatQuantityAmount(n, ask.count.decimal)}
              label={`Amount of ${food.label} to log`}
              describeValue={n => describeEstimateCount(ask.count, n ?? ask.count.count)}
              style={styles.confirmStepper}
            />
            <Text style={styles.confirmWeightUnit}>{estimateCountNoun(ask.count, count)}</Text>
            </View>
          </View>
        );
      }
      case 'parts': {
        const write = stagedWrite(row, amount);
        const lines = 'error' in write ? null : write.nutrition.breakdown;
        return (
          <View>
            <Text style={styles.confirmCaption}>How much of each</Text>
            {ask.parts.map((part, i) => {
              const unit: AmountUnit = part.grams ? 'grams' : 'percent';
              const typed = amount.partTyped[i];
              const text = typed ?? amountText(amount.partBase[i] ?? 1, unit, part.grams);
              const bad = typed != null && typed.trim() !== '' && factorFromTyped(typed, unit, part.grams, true) === null;
              const line = lines?.[i]?.amounts.calorieKcal;
              return (
                <View key={`${i}-${part.label}`} style={i > 0 ? styles.confirmPartGap : undefined}>
                  <Text style={styles.confirmPartLabel}>
                    {line !== undefined ? `${part.label}, ${Math.round(line).toLocaleString()} cal` : part.label}
                  </Text>
                  <View style={styles.confirmInputRow}>
                    <TextField
                      style={styles.confirmInput}
                      value={text}
                      onChangeText={next => editPending({
                        partTyped: amount.partTyped.map((v, j) => (j === i ? next : v)),
                      })}
                      keyboardType="decimal-pad"
                      inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                      selectTextOnFocus
                      placeholder="Amount"
                      placeholderTextColor={colors.textTertiary}
                      accessibilityLabel={`Amount of ${part.label} to log, in ${unit === 'grams' ? 'grams' : 'percent of the part shown'}`}
                    />
                    <Text style={styles.confirmSuffix}>{unit === 'grams' ? 'g' : '%'}</Text>
                  </View>
                  {bad && <Text style={[styles.error, styles.confirmErrorGap]}>{amountRefusal(unit, part.grams, true)}</Text>}
                </View>
              );
            })}
          </View>
        );
      }
      case 'multiple': {
        const wholeGrams = wholeGramsOf(row);
        const fieldText = amount.typed ?? (amount.factor === null ? '' : amountText(amount.factor, amount.unit, wholeGrams));
        const typedBad = amount.typed !== null && amount.typed.trim() !== ''
          && factorFromTyped(amount.typed, amount.unit, wholeGrams) === null;
        if (wholeGrams) {
          // Same shape as the food log's amount step: a number with its unit
          // beside it, and the units as chips underneath.
          return (
            <View>
              <Text style={styles.confirmCaption}>How much</Text>
              <View style={styles.confirmInputRow}>
                <TextField
                  style={styles.confirmInput}
                  value={fieldText}
                  onChangeText={text => editPending({ typed: text })}
                  keyboardType="decimal-pad"
                  inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                  selectTextOnFocus
                  placeholder="Amount"
                  placeholderTextColor={colors.textTertiary}
                  accessibilityLabel={`Amount of ${food.label} to log, in ${amount.unit === 'grams' ? 'grams' : 'percent of the amount shown'}`}
                />
                <Text style={styles.confirmSuffix}>{amount.unit === 'grams' ? 'g' : '%'}</Text>
              </View>
              <View style={styles.confirmChips}>
                {UNIT_OPTIONS.map(option => {
                  const on = amount.unit === option.value;
                  return (
                    <HoverTouchable
                      key={option.value}
                      style={[styles.confirmChip, on && styles.confirmChipOn]}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => {
                        haptics.tap();
                        editPending({
                          unit: option.value,
                          // Keep the amount shown, restated in the new unit.
                          factor: amount.typed === null ? amount.factor : factorFromTyped(amount.typed, amount.unit, wholeGrams),
                          typed: null,
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={option.accessibilityLabel}
                    >
                      <Text style={[styles.confirmChipText, on && styles.confirmChipTextOn]}>
                        {option.value === 'grams' ? 'g' : '% of last'}
                      </Text>
                    </HoverTouchable>
                  );
                })}
              </View>
              {typedBad && <Text style={[styles.error, styles.confirmErrorGap]}>{amountRefusal(amount.unit, wholeGrams)}</Text>}
            </View>
          );
        }
        // With no weight to speak in, the shares and a percent are all there is.
        return (
          <View style={styles.confirmMultiple}>
            <Text style={styles.confirmCaption}>How much</Text>
            {/* On a card of its own colour, so the track reads as a track rather
                than as the card it sits in. */}
            <View style={styles.confirmTrackCard}>
              <SegmentedControl
                options={ESTIMATE_AMOUNT_OPTIONS}
                value={amount.typed === null ? amount.factor : null}
                onChange={factor => editPending({ factor, typed: null })}
                columns={3}
                label={`Amount of ${food.label} to log`}
              />
            </View>
            <View style={styles.confirmInputRow}>
              <TextField
                style={styles.confirmInput}
                value={fieldText}
                onChangeText={text => editPending({ typed: text })}
                keyboardType="decimal-pad"
                inputAccessoryViewID={Platform.OS === 'ios' ? NUMBER_PAD_ACCESSORY_ID : undefined}
                selectTextOnFocus
                placeholder="Or enter a percent"
                placeholderTextColor={colors.textTertiary}
                accessibilityLabel={`Amount of ${food.label} to log, in percent of the amount shown`}
              />
              <Text style={styles.confirmSuffix}>%</Text>
            </View>
            {typedBad && <Text style={styles.error}>{amountRefusal(amount.unit, wholeGrams)}</Text>}
          </View>
        );
      }
      case 'none':
        return null;
    }
  };

  const renderStagedRow = (row: PendingRecallLog, index: number) => {
    const { food } = row;
    const meta = row.kind === 'recall' ? describeRecall(row.food) : describeCatalogRecall(row.food);
    if (pendingLog?.kind === row.kind && pendingLog.food.key === food.key && pendingAmount) {
      const ask = askFor(row);
      const write = stagedWrite(row, pendingAmount);
      const preview = 'error' in write ? null : write;
      const kcal = preview?.nutrition.amounts.calorieKcal;
      return (
        <PendingRecallCard
          key={`${row.kind}-${food.key}`}
          styles={styles}
          label={food.label}
          meta={meta}
          amount={renderAmountStep(row, ask, pendingAmount)}
          preview={preview && (
            ask.kind === 'none'
              // Nothing to change, so the line says why rather than showing a
              // field that would be ignored.
              ? `Logs ${preview.quantity}. Its figures can’t be measured at another weight.`
              : `${kcal !== undefined ? `${Math.round(kcal).toLocaleString()} cal` : 'No calories stated'}, ${preview.quantity}`
          )}
          error={pendingError}
          onCancel={cancelPending}
          onConfirm={confirmPending}
        />
      );
    }
    const rowKcal = stagedKcal(row);
    // What the + writes, stated in the row's title: "last as 1 teaspoon" alone
    // read as the amount typed in the field, which the + only uses when the food
    // has a weight to measure it against. A typed weight it can't use is said.
    const rowWrite = stagedWrite(row, stagedDefaults(row));
    const rowAsk = askFor(row);
    const typedWeight = describedGrams(row.clause);
    const typedApplied = rowAsk.kind === 'weight'
      ? scaledWeight(row) !== null
      : rowAsk.kind === 'none' ? false : describedEstimateFactor((row as Extract<PendingRecallLog, { kind: 'recall' }>).food, row.clause) !== null;
    const rowTitle = 'error' in rowWrite ? food.label : `${rowWrite.quantity} ${food.label}`;
    const unusedWeightNote = !('error' in rowWrite) && typedWeight && !typedApplied
      ? `Not ${typedWeight.replace(/g$/, ' g')}: this food has no recorded weight to measure it against. Use Estimate below to log it by weight.`
      : null;
    return (
      // The whole card logs, like the +. It is not itself an accessibility
      // element, so VoiceOver still reaches Change amount and the + inside it.
      <TouchableOpacity
        key={`${row.kind}-${food.key}`}
        style={[styles.offerRow, styles.offerRowTop, index > 0 && styles.offerDivider]}
        activeOpacity={interaction.activeOpacity}
        onPress={() => quickLog(row)}
        accessible={false}
      >
        <View style={styles.offerMain}>
          <Text style={styles.offerName}>{rowTitle}</Text>
          <Text style={styles.offerMeta}>{meta}</Text>
          {unusedWeightNote && <Text style={styles.offerMeta}>{unusedWeightNote}</Text>}
          {/* On its own line under the name, so the name keeps the row's width. */}
          <InlineAction
            label="Change amount"
            variant="neutral"
            onPress={() => openPending(row)}
            accessibilityLabel={`Change the amount of ${food.label} before logging. ${meta}`}
            style={styles.offerChange}
          />
        </View>
        {rowKcal !== undefined && <KcalFigure styles={styles} kcal={rowKcal} />}
        <PressableScale
          style={styles.offerAdd}
          hitSlop={6}
          onPress={() => quickLog(row)}
          accessibilityLabel={'error' in rowWrite ? `Log ${food.label}, same amount as before` : `Log ${rowTitle}`}
        >
          <Ionicons name="add" size={iconSize.md} color={colors.accent} />
        </PressableScale>
      </TouchableOpacity>
    );
  };

  /**
   * The way out of the foods above it. Over a list it is that card's last row,
   * so the list and its escape read as one thing; alone it is a card of its own.
   */
  const renderEstimateRow = (inList: boolean) => (
    <TouchableOpacity
      style={[
        inList ? [styles.offerRow, styles.offerDivider] : styles.estimateRow,
        loading && styles.actionOff,
      ]}
      activeOpacity={interaction.activeOpacity}
      disabled={loading}
      onPress={handleEstimate}
      accessibilityRole="button"
      accessibilityLabel={`Estimate the nutrition of ${trimmed}`}
    >
      <View style={styles.estimateIcon}>
        {loading
          ? <ActivityIndicator size="small" color={colors.accent} />
          : <Ionicons name="sparkles" size={iconSize.sm} color={colors.accent} />}
      </View>
      <View style={styles.offerMain}>
        <Text style={styles.estimateTitle} numberOfLines={1}>
          {`Estimate “${trimmed}”`}
        </Text>
        <Text style={styles.offerMeta}>
          {inList
            ? 'Something new? Name the place too for a closer estimate.'
            : 'Name the place too for a closer estimate.'}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
    </TouchableOpacity>
  );

  return (
    <View style={styles.root}>
      {/* One header for the panel. Over a list of foods you've logged it is
          that list's own label, so the strip doesn't announce "Estimate" above
          rows that aren't one; the close button rides the same line either way. */}
      <View style={styles.panelHead}>
        {!offersFirst && <Ionicons name="sparkles" size={iconSize.sm} color={colors.accentText} />}
        <Text style={offersFirst ? [styles.label, styles.panelLabel] : styles.panelTitle}>
          {offersFirst ? 'You’ve had this before' : 'Estimate'}
        </Text>
        <HoverTouchable
          style={styles.panelClose}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); onDismiss(); }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close the estimate"
        >
          <Ionicons name="close" size={iconSize.sm} color={colors.textSecondary} />
        </HoverTouchable>
      </View>

      {typedWeight && !loading && (
        <View style={styles.descriptionWeighIn}>
          <CookwareWeighIn weighIn={descriptionWeighIn} scaleText={typedWeight.grams} surface="page" noun="plate" />
          {typedNet?.ok && (
            <InlineAction
              label={`Use ${typedNet.grams} g`}
              onPress={applyTypedNet}
              style={styles.descriptionWeighInApply}
              accessibilityLabel={`Replace ${typedWeight.text} with ${typedNet.grams} g in what you typed`}
            />
          )}
        </View>
      )}

          {hasOffers && !estimate && (
            <>
              <View style={styles.offerList}>
                {staged.map(renderStagedRow)}
                {/* A recipe is logged in servings, a question this sheet
                    doesn't ask, so its row opens the picker rather than
                    logging, and a chevron says so where the others have +. */}
                {matches.map((recipe, index) => {
                  const serving = perServing(recipeNutrition(recipe, items, itemProducts, recipesById, UNANSWERED, 1, swaps));
                  return (
                    <TouchableOpacity
                      key={recipe.id}
                      style={[styles.offerRow, (staged.length > 0 || index > 0) && styles.offerDivider]}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => { haptics.tap(); Keyboard.dismiss(); onPickRecipe(recipe.id); }}
                      accessibilityRole="button"
                      accessibilityLabel={`Log ${recipe.name}, a recipe, in servings. Anything else typed above is left out.`}
                    >
                      <View style={styles.offerMain}>
                        <Text style={styles.offerName}>{recipe.name}</Text>
                        <Text style={styles.offerMeta}>Recipe, per serving</Text>
                      </View>
                      {serving?.calorieKcal !== undefined && <KcalFigure styles={styles} kcal={serving.calorieKcal} />}
                      <View style={styles.offerAdd}>
                        <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.accent} />
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {showEstimateRow && renderEstimateRow(true)}
              </View>
            </>
          )}

          {showEstimateRow && !offersFirst && renderEstimateRow(false)}

          {!!photo && (
            <View style={styles.photoRow}>
              <FadeInImage
                source={{ uri: photo.sourceUri }}
                style={styles.photoThumb}
                accessibilityLabel="Your photo of the meal"
              />
              <View style={styles.offerMain}>
                <Text style={styles.offerName}>Your photo</Text>
                <Text style={styles.offerMeta}>
                  {loading && !estimate
                    ? 'Reading what’s on the plate…'
                    : 'Type anything it can’t show, like a sauce or what’s inside, then estimate again.'}
                </Text>
                {!loading && !!error && !estimate && !trimmed && (
                  <InlineAction label="Try again" onPress={handleEstimate} style={styles.estimateRetry} />
                )}
              </View>
              {loading && !estimate && <ActivityIndicator size="small" color={colors.accent} />}
            </View>
          )}

          {!trimmed && !estimate && !photo && (
            <Text style={styles.listHint}>
              Type what you ate. Foods you’ve logged before show up here, and new ones
              can be estimated.
            </Text>
          )}

          {!!error && <Text style={styles.error}>{error}</Text>}
          {queueableText != null && !loading && !reviewing && (
            <View style={styles.queueRow}>
              <InlineAction
                style={styles.queueButton}
                label="Save for later"
                icon="time-outline"
                onPress={handleSaveForLater}
                accessibilityLabel="Save this meal to estimate later"
              />
              <Text style={styles.queueHint}>
                It is estimated when you are back online. Nothing is logged until you confirm it on the Food log screen.
              </Text>
            </View>
          )}

          {(estimate || loading) && <MealPickerRow value={chosenSlot} onChange={setChosenSlot} />}

          {loading && !estimate && (
            <Skeleton label="Estimating" style={styles.card}>
              <View style={styles.resultHead}>
                <GhostText style={styles.cardTitle}>Chicken burrito bowl</GhostText>
                <Text style={styles.estimateTag}>Estimate</Text>
              </View>
              <GhostText style={styles.quantity}>Based on 1 bowl (450 g)</GhostText>
              <View style={styles.ghostKcal}>
                <GhostText style={styles.bigKcal}>640</GhostText>
                <Text style={styles.bigKcalUnit}> cal</Text>
              </View>
              <View style={styles.macros}>
                {MACRO_KEYS.map(key => (
                  <View key={key} style={styles.macro}>
                    <GhostText style={styles.macroValue}>38g</GhostText>
                    <Text style={styles.macroLabel}>{MACRO_LABEL[key]}</Text>
                  </View>
                ))}
              </View>
              <GhostText style={styles.claim}>An estimate from what you typed, not a</GhostText>
              <GhostText style={styles.claim}>measurement.</GhostText>
            </Skeleton>
          )}

          {estimate && (
            <View style={[styles.card, loading && styles.cardBusy]}>
              <View style={styles.resultHead}>
                <Text style={styles.cardTitle}>{estimate.label}</Text>
                <Text style={styles.estimateTag}>Estimate</Text>
              </View>
              {/* The amount these figures assume, said outright and open to
                  change: a description like "tofu" leaves the portion to the
                  model, and the figures are only as right as that guess. */}
              {amountDraft == null ? (
                <TouchableOpacity
                  style={styles.amountRow}
                  activeOpacity={interaction.activeOpacity}
                  disabled={loading}
                  onPress={() => { haptics.tap(); setAmountDraft(amount); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Based on ${estimate.quantity}. Change the amount`}
                >
                  <Text style={styles.quantity}>Based on {estimate.quantity}</Text>
                  <Ionicons name="create-outline" size={iconSize.sm} color={colors.accent} />
                </TouchableOpacity>
              ) : (
                <View>
                <View style={styles.amountRow}>
                  <TextField
                    style={styles.amountInput}
                    value={amountDraft}
                    onChangeText={setAmountDraft}
                    placeholder="e.g. 200 g, half a block"
                    placeholderTextColor={colors.textTertiary}
                    maxLength={ESTIMATE_AMOUNT_MAX_LENGTH}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={handleAmountSubmit}
                    accessibilityLabel="How much you had"
                  />
                  <InlineAction
                    label={amountDraft.trim() ? 'Update' : 'Reset'}
                    onPress={handleAmountSubmit}
                    accessibilityLabel={amountDraft.trim() ? 'Update the estimate for this amount' : 'Go back to the estimated amount'}
                  />
                </View>
                {/* Shown only for a plain gram weight: a pot comes off a
                    weight and off nothing else ("about 4 cups"). A pick made
                    for a weight stays picked until the field closes. */}
                {(plainGramsReading(amountDraft) !== null || amountWeighIn.picked.length > 0) && (
                  <View style={styles.amountWeighIn}>
                    <CookwareWeighIn
                      weighIn={amountWeighIn}
                      scaleText={plainGramsReading(amountDraft) ?? ''}
                      surface="card"
                      noun="plate"
                    />
                  </View>
                )}
                </View>
              )}
              {kcal !== undefined && (
                <Text style={styles.bigKcal}>
                  {Math.round(kcal).toLocaleString()}
                  <Text style={styles.bigKcalUnit}> cal</Text>
                </Text>
              )}
              {macros.length > 0 && (
                <View style={styles.macros}>
                  {macros.map(key => (
                    <View key={key} style={styles.macro}>
                      <Text style={styles.macroValue}>{Math.round(estimate.amounts[key] as number)}g</Text>
                      <Text style={styles.macroLabel}>{MACRO_LABEL[key]}</Text>
                    </View>
                  ))}
                </View>
              )}
              {/* What the figures claim, stated rather than implied. */}
              <Text style={styles.claim}>{describeEstimate(estimate, { fromPhoto: !!photo })}</Text>
              <LimitImpactLines impacts={limitImpacts} style={styles.limitImpacts} />

              <TouchableOpacity
                style={styles.disclosure}
                activeOpacity={interaction.activeOpacity}
                // Opening the list is asking to read it, and with the field
                // still focused the keyboard would sit over everything it adds.
                onPress={() => { haptics.tap(); if (!detailsOpen) Keyboard.dismiss(); animateLayout(); setDetailsOpen(o => !o); }}
                accessibilityRole="button"
                accessibilityState={{ expanded: detailsOpen }}
                accessibilityLabel="All nutrients and ingredients"
              >
                <Text style={styles.disclosureText}>
                  {otherStated > 0 ? `All nutrients (${otherStated} more)` : 'All nutrients'}
                  {estimate.breakdown.length > 0 ? ' and ingredients' : ''}
                </Text>
                <RotatingChevron open={detailsOpen} size={iconSize.sm} color={colors.textSecondary} />
              </TouchableOpacity>

              {detailsOpen && (
                <View style={styles.details}>
                  {shown.map(key => (
                    <NutrientLine key={key} styles={styles} nutrient={key} amount={estimate.amounts[key] as number} />
                  ))}
                  {/* Absent stays absent: a nutrient the model said nothing about
                      simply has no row, rather than a row reading zero. */}
                  <Text style={styles.hint}>
                    {shown.length === EXTERNAL_NUTRIENT_KEYS.length
                      ? 'Every nutrient stated.'
                      : `${shown.length} of ${EXTERNAL_NUTRIENT_KEYS.length} nutrients stated. The rest are unknown.`}
                  </Text>
                  {/* The same total, split into pieces small enough to check
                      against what you'd guess yourself rather than taken whole. */}
                  {estimate.breakdown.map((item, index) => (
                    <View key={`${item.label}-${index}`} style={styles.ingredient}>
                      <Text style={styles.ingredientLabel}>{item.label}</Text>
                      {EXTERNAL_NUTRIENT_KEYS.filter(k => item.amounts[k] !== undefined).map(key => (
                        <NutrientLine key={key} styles={styles} nutrient={key} amount={item.amounts[key] as number} />
                      ))}
                    </View>
                  ))}
                </View>
              )}

              {savedAsMeal ? (
                <Text style={styles.hint}>Saved. Next time, find it under Log a saved meal.</Text>
              ) : (
                <InlineAction
                  style={styles.cardEnd}
                  label="Save as meal"
                  onPress={handleSaveMeal}
                  variant="neutral"
                  accessibilityLabel="Save this as a meal you can log again"
                />
              )}
            </View>
          )}

          {estimate && questions.length > 0 && (
            <View style={styles.card}>
              {questions.map(q => (
                <View key={q.prompt} style={styles.question}>
                  <Text style={styles.questionPrompt}>{q.prompt}</Text>
                  <View style={styles.options}>
                    {q.options.map(option => {
                      const on = answers[q.prompt] === option;
                      return (
                        <TouchableOpacity
                          key={option}
                          style={[styles.option, on && styles.optionOn, loading && styles.actionOff]}
                          activeOpacity={interaction.activeOpacity}
                          disabled={loading}
                          // Tapping the chosen one again clears it, so an
                          // answer given by accident is one tap to take back.
                          // Nothing is asked until Update.
                          onPress={() => handleAnswer(q.prompt, option)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on, disabled: loading }}
                          accessibilityLabel={`${q.prompt} ${option}`}
                        >
                          <Text style={[styles.optionText, on && styles.optionTextOn]}>{option}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
              {answersPending && (
                <InlineAction
                  style={styles.cardEnd}
                  label="Update estimate"
                  busy={loading}
                  onPress={handleUpdate}
                  accessibilityLabel="Update the estimate with your answers"
                />
              )}
              <Text style={styles.hint}>
                {loading
                  ? 'Updating the estimate…'
                  : answersPending
                    ? 'Answer as many as you like, then update.'
                    : 'Answering updates the figures. Skipping is fine.'}
              </Text>
            </View>
          )}

        {estimate && <HoldFromHealthRow card value={holdFromHealth} onChange={onHoldChange} />}

        {estimate && !onLogAction && (
          <View>
            <HoverTouchable
              style={[styles.action, loading && styles.actionOff]}
              activeOpacity={interaction.activeOpacity}
              disabled={loading}
              onPress={handleLog}
              accessibilityRole="button"
              accessibilityLabel={kcal !== undefined ? `Log ${Math.round(kcal)} calories` : 'Log this meal'}
            >
              <Text style={styles.actionText}>
                {kcal !== undefined ? `Log ${Math.round(kcal).toLocaleString()} cal` : 'Log'}
              </Text>
            </HoverTouchable>
          </View>
        )}
    </View>
  );
}

/** The three tiles under the headline calories, in label order. */
const MACRO_KEYS: readonly NutrientKey[] = ['proteinG', 'carbsG', 'fatG'];
const MACRO_LABEL: Partial<Record<NutrientKey, string>> = { proteinG: 'Protein', carbsG: 'Carbs', fatG: 'Fat' };

function KcalFigure({ styles, kcal }: { styles: ReturnType<typeof makeStyles>; kcal: number }) {
  return (
    <View style={styles.kcal}>
      <Text style={styles.kcalValue}>{Math.round(kcal).toLocaleString()}</Text>
      <Text style={styles.kcalUnit}>cal</Text>
    </View>
  );
}

function NutrientLine({ styles, nutrient, amount }: { styles: ReturnType<typeof makeStyles>; nutrient: NutrientKey; amount: number }) {
  const { label, unit } = NUTRIENT_LABEL[nutrient];
  return (
    <View style={styles.figure}>
      <Text style={styles.figureLabel}>{label}</Text>
      <Text style={styles.figureValue}>
        {Math.round(amount).toLocaleString()}
        {unit === 'cal' ? ' cal' : unit}
      </Text>
    </View>
  );
}

interface PendingRecallCardProps {
  styles: ReturnType<typeof makeStyles>;
  label: string;
  meta: string;
  /** The amount step itself, or null for a food with nothing to change. */
  amount: React.ReactNode;
  /** What Log would write, in words, or null while the amount can't be used. */
  preview: string | null;
  /** Why the last Log didn't log, until the amount is changed again. */
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * The "you already have figures for this" row, expanded into a confirm step
 * once tapped — see `openPending`/`stagedWrite`'s doc comments for why a tap
 * no longer logs outright and what each amount step asks. Shared between the
 * recalled-entry and catalog-row lists, which differ only in what `meta`,
 * `label` and the amount step say.
 */
function PendingRecallCard({ styles, label, meta, amount, preview, error, onCancel, onConfirm }: PendingRecallCardProps) {
  return (
    <View style={styles.confirmCard}>
      <Text style={styles.offerName}>{label}</Text>
      <Text style={styles.offerMeta}>{meta}</Text>
      {amount}
      {!!preview && <Text style={styles.confirmPreview}>{preview}</Text>}
      {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <View style={styles.confirmActions}>
        <InlineAction label={BUTTON_LABEL.cancel} onPress={onCancel} variant="neutral" accessibilityLabel={`Cancel logging ${label}`} />
        <InlineAction label="Log" onPress={onConfirm} variant="accent" accessibilityLabel={`Log ${label}`} />
      </View>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    cardEnd: { alignSelf: 'flex-end', marginTop: spacing.xs },
    root: { gap: spacing.md },
    panelHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
    panelTitle: {
    flex: 1,
    color: colors.accentText,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
    panelLabel: { flex: 1 },
    panelClose: { padding: spacing.xxs },
    label: { ...fieldLabel(colors) },
    labelSpaced: { marginTop: spacing.md },
    hint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18 },
    card: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    cardTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
    quantity: { color: colors.textSecondary, fontSize: font.sm, flexShrink: 1 },
    amountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
    amountWeighIn: { marginTop: spacing.sm },
    descriptionWeighIn: { marginBottom: spacing.md },
    descriptionWeighInApply: { alignSelf: 'flex-end', marginTop: spacing.smd },
    amountInput: {
      flex: 1,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      color: colors.text,
      fontSize: font.sm,
    },
    claim: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18 },
    limitImpacts: { marginTop: spacing.sm },
    figure: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    figureLabel: { color: colors.text, fontSize: font.sm },
    figureValue: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    ingredient: { gap: spacing.xxs },
    ingredientLabel: { ...fieldLabel(colors), marginTop: spacing.xs },
    question: { gap: spacing.sm },
    questionPrompt: { color: colors.text, fontSize: font.sm },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    option: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.full,
      backgroundColor: colors.bgTertiary,
    },
    optionOn: { backgroundColor: colors.accentFill },
    optionText: { color: colors.text, fontSize: font.sm },
    optionTextOn: { color: colors.onAccent, fontWeight: fontWeight.medium },
    action: {
      backgroundColor: colors.accentFill,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    actionOff: { opacity: interaction.activeOpacity * 0.6 },
    actionText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
    // One card: a choice inside the panel, not a list of its own.
    offerList: { backgroundColor: colors.bgSecondary, borderRadius: radius.lg, overflow: 'hidden' },
    offerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.smd,
      paddingLeft: spacing.md,
      paddingRight: spacing.smd,
      paddingVertical: spacing.smd,
    },
    // Between rows only, so the card's last row doesn't draw a line along
    // its rounded bottom edge.
    offerDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
    offerMain: { flex: 1, minWidth: 0, gap: spacing.xxs },
    offerName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    // The figure and the + line up with the name, since the row can be three
    // lines tall and centered they floated beside its middle.
    offerRowTop: { alignItems: 'flex-start' },
    offerMeta: { color: colors.textSecondary, fontSize: font.xs },
    offerChange: { alignSelf: 'flex-start', marginTop: spacing.xsm },
    estimateRetry: { alignSelf: 'flex-end', marginTop: spacing.smd },
    offerAdd: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      backgroundColor: colors.accentSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kcal: { alignItems: 'flex-end' },
    kcalValue: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
    kcalUnit: { color: colors.textSecondary, fontSize: font.xxs },
    listHint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18, paddingHorizontal: spacing.xs },
    estimateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.smd,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.smd,
    },
    estimateIcon: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      backgroundColor: colors.accentSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    estimateTitle: { color: colors.accent, fontSize: font.md, fontWeight: fontWeight.medium },
    photoRow: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.smd,
      backgroundColor: colors.bgSecondary, borderRadius: radius.md, padding: spacing.smd,
    },
    photoThumb: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.bgTertiary },
    cardBusy: { opacity: 0.5 },
    resultHead: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
    estimateTag: { color: colors.textSecondary, fontSize: font.xs },
    bigKcal: { color: colors.text, fontSize: 34, fontWeight: fontWeight.bold },
    ghostKcal: { flexDirection: 'row', alignItems: 'baseline' },
    bigKcalUnit: { color: colors.textSecondary, fontSize: font.md, fontWeight: fontWeight.medium },
    macros: { flexDirection: 'row', gap: spacing.sm },
    macro: {
      flex: 1,
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.smd,
      paddingVertical: spacing.sm,
    },
    macroValue: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
    macroLabel: { color: colors.textSecondary, fontSize: font.xxs },
    disclosure: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.xs,
    },
    disclosureText: { color: colors.textSecondary, fontSize: font.sm },
    details: { gap: spacing.xs },
    // The recall row's confirm step, in place of the plain row while it's
    // staged — same tint as the row it replaces, with room for the weight
    // field and the Cancel/Log pair.
    confirmCard: {
      backgroundColor: colors.bgTertiary,
      margin: spacing.sm,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: spacing.sm,
    },
    confirmWeightRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    confirmWeightLabel: { color: colors.text, fontSize: font.sm, flex: 1 },
    confirmWeightInput: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      color: colors.text,
      fontSize: font.sm,
      minWidth: 64,
      textAlign: 'right',
    },
    confirmWeightUnit: { color: colors.textSecondary, fontSize: font.sm },
    // The stepper's own pill is bgTertiary, the card's colour, so it takes the
    // field colour the weight input already uses to read as a control.
    confirmStepper: { backgroundColor: colors.bgSecondary },
    confirmMultiple: { gap: spacing.smd },
    confirmMultipleLabel: { color: colors.text, fontSize: font.sm },
    confirmTrackCard: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, padding: spacing.xs },
    confirmCaption: { ...fieldLabel(colors), marginBottom: spacing.xs },
    // The food log's amount field: a number with its unit beside it.
    confirmInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
    },
    confirmInput: { flex: 1, paddingVertical: spacing.sm, color: colors.text, fontSize: font.md },
    confirmSuffix: { color: colors.textSecondary, fontSize: font.md, marginLeft: spacing.xs },
    confirmChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
    confirmChip: {
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.bgSecondary,
    },
    confirmChipOn: { backgroundColor: colors.accentFill },
    confirmChipText: { color: colors.text, fontSize: font.sm },
    confirmChipTextOn: { color: colors.onAccent, fontWeight: fontWeight.medium },
    confirmErrorGap: { marginTop: spacing.sm },
    confirmPartLabel: { color: colors.text, fontSize: font.sm, marginBottom: spacing.xs },
    confirmPartGap: { marginTop: spacing.md },
    confirmPreview: { color: colors.textSecondary, fontSize: font.sm },
    confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
    error: { color: colors.redText, fontSize: font.sm, lineHeight: 18 },
    queueRow: { gap: spacing.xsm, alignItems: 'flex-start', marginTop: spacing.xsm },
    queueButton: { alignSelf: 'flex-end', marginTop: spacing.xsm },
    queueHint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18 },
  });
}
