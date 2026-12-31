// Cook mode: mise en place, then the method one step at a time. One component
// of ~1,300 lines, so grep a landmark below rather than reading it start to
// finish:
//
//   ==== <name> ====        the section banners through the logic half
//   ScreenAwake              the keep-awake helper, just below the component
//   makeStyles               styles, at the bottom
//
// The design argument is in the doc comment on CookModeBody itself: nothing
// here writes to the recipe, and the whole screen is built around hands that
// are wet and a phone that's asleep.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { CheckPop } from '../components/CheckPop';
import { factLines } from '../utils/factLines';
import { FactLines } from '../components/FactLines';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BeatIcon } from '../components/BeatIcon';
import { useShallow } from 'zustand/react/shallow';
import type { Recipe, RecipeOverride } from '../types';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { recipeMap } from '../utils/recipeComponents';
import { useCookModeStore } from '../store/useCookModeStore';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useRecipeTimer } from '../hooks/useRecipeTimer';
import { useStepTimers } from '../hooks/useStepTimers';
import { useAiRoute } from '../hooks/useOnDeviceAi';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { askCookQuestion, describeAIError } from '../services/aiSuggestions';
import {
  COOK_QUESTION_MAX_LENGTH, cookQuestionContext, suggestedCookQuestions,
} from '../utils/cookQuestions';
import { DetailHeader } from '../components/DetailHeader';
import { EmptyState } from '../components/EmptyState';
import { ProgressBar } from '../components/ProgressBar';
import { RecipeTimerRow } from '../components/RecipeTimerRow';
import { NumberPadAccessory } from '../components/NumberPadAccessory';
import { StepTimerRow } from '../components/StepTimerRow';
import { RepeatTimerSheet } from '../components/RepeatTimerSheet';
import { StepText } from '../components/StepText';
import { InlineAction } from '../components/InlineAction';
import { RecipeChoiceChips } from '../components/RecipeChoiceChips';
import { RecipeScaleChips } from '../components/RecipeScaleChips';
import { CardSheet } from '../components/CardSheet';
import { SegmentedControl, type SegmentOption } from '../components/SegmentedControl';
import { useColors, useHeaderColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, lineHeight, listRow, radius, checkboxRadius, border, iconSize, interaction, type Colors } from '../theme';
import { fieldLabel, pageTitle, rowMeta, rowTitle, sectionHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { clearCookPosition, restingCookPosition, saveCookPosition } from '../utils/cookPosition';
import { clampStepIndex, cookNotesPanel, cookSteps, cookTextMetrics, describeStepPosition, hasMiseEnPlace, moveCook, type CookPlace, type CookTextSize } from '../utils/cookMode';
import {
  defaultRepeatRounds,
  formatStepDuration,
  repeatTimerExcerpt,
  stepDurationOffers,
  stepTimerExcerpt,
  type StepDuration,
} from '../utils/stepTimers';
import { recipeTimerResetPrompt, showsPrepRow, startCookingPlan } from '../utils/recipeTimer';
import {
  applyChoice, choiceGroupKey, flattenRecipeIngredients, recipeChoiceGroups, type ChoiceGroup, type FlatIngredient,
} from '../utils/recipeComponents';
import { ingredientHeadings } from '../utils/recipeSections';
import { blankFillOf, describeBlankRule, recipeBlanksIn } from '../utils/recipeBlanks';
import { getLogicalDayKey } from '../utils/dateUtils';
import { BlankPickerSheet } from '../components/BlankPickerSheet';
import { annotateSteps, stepIngredientLines } from '../utils/stepIngredients';
import { describeStandingSwap, standingSwapMap } from '../utils/standingSwaps';
import { onHandNameKeys } from '../utils/grocerySuggest';
import { formatScale, isUnscaled, scaleQuantity } from '../utils/recipeScale';
import { convertScaledQuantity, showContainerCount, STACKED_QTY_LENGTH } from '../utils/unitConvert';
import { ovenSetupsFor } from '../utils/ovenTemp';
import { ingredientWeightText, weightLookups as buildWeightLookups } from '../utils/lineWeight';
import { TextField } from '../components/TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { RotatingChevron } from '../components/RotatingChevron';
import { HoverTouchable } from '../components/HoverTouchable';


interface Props {
  recipe: Recipe;
  recipesById: ReadonlyMap<string, Recipe>;
  /**
   * The factor the recipe is being read at, handed over from the screen that
   * opened this. Display only, like everywhere else a factor travels: cook mode
   * writes nothing, and halving a recipe to cook for one tonight is still not
   * an edit to the recipe (see MealPlanEntry.recipeScale for where it does last).
   */
  scale: number;
  /**
   * Changes that factor from inside cook mode, owned by the screen like
   * `choices`. Without it the header chip is only a label.
   */
  onScaleChange?: (scale: number) => void;
  /**
   * The either/or picks this cooking is for — MealPlanEntry.recipeChoices'
   * shape, owned by the screen that opened this. Shared rather than copied in:
   * the moment "serrano or jalapeño" actually gets answered is usually this
   * one, standing at the counter, and the answer has to still be there on the
   * recipe screen afterwards (its cost, nutrition and food-log reads). Like
   * `scale`, never written onto the recipe.
   */
  choices: readonly string[];
  /**
   * The meal's one-off replacements (MealPlanEntry.recipeOverrides), shared in
   * the same way and read-only here: the mise en place and the method follow them.
   */
  overrides?: readonly RecipeOverride[];
  onChoicesChange: (choices: string[]) => void;
  /**
   * Where a blank's fill goes once it's picked here. Shared back the way
   * `choices` is and, like it, never written onto the recipe. Without it the
   * screen has no way to keep a pick, so it doesn't offer one.
   */
  onOverridesChange?: (overrides: RecipeOverride[]) => void;
  onClose: () => void;
  /**
   * The end screen's offer: the recipe screen's `cookRecipeNow`, which raises
   * the post-cook sheet (leftovers, what got used up). Only records the
   * request; the recipe screen acts once this page has finished leaving.
   */
  onLogCooked: () => void;
  /**
   * The end screen's second offer, the recipe screen's food-log prompt.
   * Omitted when the recipe's nutrition can't be worked out, and the offer
   * goes with it (the same gate the recipe screen's own entry point has).
   */
  onLogFood?: () => void;
}

const COOK_TEXT_SIZE_OPTIONS: SegmentOption<CookTextSize>[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
  { value: 'xlarge', label: 'Extra large' },
];

/**
 * Cook mode — the method one step at a time, with the screen kept awake and the
 * cook timer on screen throughout (#1695).
 *
 * The moment this exists for is the one with the worst ergonomics in the app:
 * hands wet, phone asleep, scrolling a blob of text to find where you were.
 * Every other kitchen surface here is built for *preparing* to cook — planning
 * a week, shopping for it, filing what came back. This is the twenty minutes of
 * actually doing it, and the whole design follows from that:
 *
 * - **`useKeepAwake` for as long as this is up, and no longer.** It's called
 *   from `ScreenAwake`, which is mounted with this page and nowhere else.
 * - **One step, big.** `font.xxl` with a generous line height, so it reads from
 *   across a counter. A long step scrolls; the timer and the controls don't move
 *   when it does, because reaching for Pause shouldn't need aiming.
 * - **The cook timer is the recipe's own**, through `useRecipeTimer` and the
 *   same `RecipeTimerRow` the recipe screen draws — not a second stopwatch that
 *   looks like it. Starting one here and logging it there is the same timer.
 * - **The time a step names is offered as a timer of its own** (see
 *   `parseStepDurations`). The chips sit under the sentence they were read out
 *   of, because that's what makes it obvious the app didn't invent a number;
 *   the countdowns they start sit in the footer with the cook timer, because
 *   pressing Next must not take a running timer off screen. Nothing starts one
 *   unasked — the parse exists to make an offer, and a wrong reading costs a
 *   chip nobody presses.
 * - **Nothing here writes to the recipe.** Position and the ingredient panel's
 *   fold are screen state, gone when the modal closes; finishing the last step
 *   logs nothing, because logging the cook time is the timer's own ✓ and an
 *   app that banked a time nobody confirmed would be inventing one. What it
 *   does instead is *offer*: Done on the last step opens an end screen with
 *   Log as cooked (the recipe screen's own `cookRecipeNow`, whose sheet asks
 *   rather than writes) and, where nutrition is known, the food log. Closing
 *   there straight away used to leave the cook on the recipe screen with the
 *   leftovers question behind an unlabelled header icon. A step timer is the one thing started here that outlives the sheet,
 *   and it is stored beside the recipe rather than on it — a countdown someone
 *   set for tonight's pan is not an edit to the dish, the same call `scale`
 *   makes.
 *
 * Quantities in the ingredient panel run through the active scale *and* the
 * `unitSystem` setting, in that order (exact multiplication, then the rounding
 * conversion) — a halved recipe has to read correctly mid-step, which is the
 * whole reason `Recipe.steps` is structured rather than a blob. The step text
 * is still the recipe's own words, but it now carries the same two facts inline
 * where the ingredient is named: what this cooking's amount comes to, and what
 * a standing swap means you're actually reaching for (`stepIngredients.ts`).
 * Nothing is parsed back *out* of the sentence — the amounts come from the
 * ingredient lines, and a step whose wording the matcher can't place silently
 * keeps its own words.
 */
function CookModeBody({
  recipe, recipesById, scale, onScaleChange, choices, overrides, onChoicesChange, onOverridesChange, onClose, onLogCooked, onLogFood,
}: Props) {
  // ==== store bindings and derived data: the method, the ingredients ====
  const colors = useColors();
  const onField = useHeaderColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  // The step view holds the question field, so it has to lift clear of the
  // keyboard — and `automaticallyAdjustKeyboardInsets` is never passed bare
  // here, for the reasons the hook's own doc comment gives.
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>();
  const unitSystem = useSettingsStore(s => s.unitSystem);
  const groceryItems = useGroceryStore(s => s.items);
  const itemProducts = useGroceryStore(s => s.itemProducts);
  // What each line weighs, where its food's portion table can say
  // (lineWeight.ts) — the same caption the recipe page puts beside a pill.
  const weightLookups = useMemo(
    () => buildWeightLookups(groceryItems, itemProducts),
    [groceryItems, itemProducts],
  );
  const itemSubs = useGroceryStore(s => s.itemSubs);

  // The page is mounted only while it is up, so these tick only then. Step
  // timers are scoped to this recipe, so a timer left running on another dish
  // stays on that dish's screen.
  const cookTimer = useRecipeTimer(recipe, 'Cook');
  const prepTimer = useRecipeTimer(recipe, 'Prep');
  const stepTimers = useStepTimers(recipe.id);

  const standingSwaps = useMemo(
    () => standingSwapMap(itemSubs, groceryItems),
    [itemSubs, groceryItems]
  );
  // Live, not persisted — see recipeComponents.ts's ChoiceResolution.onHand.
  const onHand = useMemo(
    () => onHandNameKeys(groceryItems, new Date(), itemProducts),
    [groceryItems, itemProducts]
  );
  const resolution = useMemo(
    () => ({ chosen: choices, ...(overrides?.length ? { overrides } : {}), onHand }),
    [choices, overrides, onHand]
  );

  // The method follows the picks too: "mash or roast" is a choice between two
  // components, and each brings its own steps. `clampStepIndex` below is what
  // keeps a position valid if a pick shortens the method under the cook.
  const steps = useMemo(
    () => cookSteps(recipe, recipesById, resolution),
    [recipe, recipesById, resolution]
  );
  const ingredients = useMemo(
    () => flattenRecipeIngredients(recipe, recipesById, resolution, standingSwaps),
    [recipe, recipesById, standingSwaps, resolution]
  );
  // Every either/or this cooking poses, answered here rather than beforehand:
  // the old shape made you pick on the recipe screen *before* opening cook
  // mode, and a cook who forgot had to back out, pick, and start again.
  // Mise en place shows them all, since that's where the gathering happens.
  const choiceGroups = useMemo(
    () => recipeChoiceGroups(recipe, recipesById, resolution),
    [recipe, recipesById, resolution]
  );
  // Mid-step, only the ingredient ones. Swapping the pepper halfway through
  // changes one line; swapping the mash for the roast potatoes swaps out a
  // whole dish's method under the step being read, which is a decision for the
  // mise en place screen (one Back from step 1) rather than for a fold in the
  // footer.
  const ingredientChoiceGroups = useMemo(
    () => choiceGroups.filter(group => group.kind === 'ingredient'),
    [choiceGroups]
  );
  const pick = (group: ChoiceGroup, optionId: string) => {
    animateLayout();
    onChoicesChange(applyChoice(choices, group, optionId));
  };
  // A checklist line only shows the option picked, so on its own "white rice"
  // reads as an ingredient nobody offered a choice about. This is the line's
  // own answer to that: the group it was picked from, or null for every line
  // that isn't one of a choice's options.
  const choiceLabels = useMemo(
    () => new Set(choiceGroups.map(group => group.label)),
    [choiceGroups]
  );
  const pickedFrom = (flat: FlatIngredient): string | null => {
    const label = flat.ingredient.choiceGroup;
    return label && choiceLabels.has(label) ? `Your pick from ${label}` : null;
  };
  // Which headings each line opens: the component's name where one starts, and
  // the recipe's own section label where one does. Both are inferred from the
  // flat list rather than stored on it — see ingredientHeadings.
  const headings = useMemo(() => ingredientHeadings(ingredients), [ingredients]);

  // ==== screen state: where the cook is, the ask panel, the ingredient fold ====
  // Whether there's anything to gather before the method starts. A recipe
  // with a method but no ingredient lines (rare, but the two are independent
  // fields) has nothing for a mise en place screen to show.
  // The recipe's blanks (RecipeBlank): a grain bowl's whole ingredient list can
  // be blanks. A filled one is already in `ingredients` as the lines picked for
  // it; this is where it gets filled, or filled differently.
  const blanks = useMemo(() => recipeBlanksIn(recipe, recipesById, resolution), [recipe, recipesById, resolution]);
  // The oven settings of every dish being cooked: a "Preheat oven" line to tick
  // off with the rest of the gathering. A recipe that only has a temperature
  // still has a mise en place worth opening.
  const ovenSetups = useMemo(
    () => ovenSetupsFor(recipe, recipesById, unitSystem, steps, resolution),
    [recipe, recipesById, unitSystem, steps, resolution]
  );
  const hasIngredients = hasMiseEnPlace({ ingredients: ingredients.length, blanks: blanks.length, ovenSetups: ovenSetups.length });
  const [fillingBlanks, setFillingBlanks] = useState(false);
  const [scaleOpen, setScaleOpen] = useState(false);
  const [textSizeOpen, setTextSizeOpen] = useState(false);
  const cookTextSize = useSettingsStore(s => s.cookTextSize);
  const setCookTextSize = useSettingsStore(s => s.setCookTextSize);
  // Cook mode has no planned meal, so the picker is handed a stand-in for this
  // cooking. Its day only orders "last time" and its id only has to be stable.
  const fillSubject = useMemo(
    () => ({
      id: `cook:${recipe.id}`,
      recipeId: recipe.id,
      date: getLogicalDayKey(new Date()),
      recipeOverrides: [...(overrides ?? [])],
      recipeChoices: [...choices],
    }),
    [recipe.id, overrides, choices],
  );

  // -1 is the mise en place screen, ahead of step 0 — screen state like the
  // step position itself, back at the start on every open unless a cook timer
  // is running (`restingCookPosition`).
  // Seeded with the real `hasIngredients`, so a recipe with something to gather
  // opens on the mise en place rather than step 1.
  const [rawIndex, setRawIndex] = useState(
    () => restingCookPosition(recipe.id, recipe.timerStartedAt !== null, hasIngredients, steps.map(s => s.id)).rawIndex,
  );
  // Past the last step: the end screen, which offers the post-cook sheet
  // rather than closing on the cook. Screen state like the position.
  const [finished, setFinished] = useState(
    () => restingCookPosition(recipe.id, recipe.timerStartedAt !== null, hasIngredients).finished,
  );
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  // Two separate marks per line, both screen state and nothing more: they
  // write nothing to the recipe, the pantry or the list (Log as cooked is where
  // that is offered). `gatheredLines` is the mise en place check, "it's out on
  // the counter"; `checkedLines` is the tray's, "I've used it". Setting
  // something out is not using it, so neither reads the other. Both are keyed by
  // node and line rather than index, so a pick that reshuffles the list doesn't
  // move a mark onto a different ingredient.
  const [checkedLines, setCheckedLines] = useState<ReadonlySet<string>>(
    () => new Set(restingCookPosition(recipe.id, recipe.timerStartedAt !== null, hasIngredients).checked),
  );
  const [gatheredLines, setGatheredLines] = useState<ReadonlySet<string>>(
    () => new Set(restingCookPosition(recipe.id, recipe.timerStartedAt !== null, hasIngredients).gathered),
  );
  const toggleIn = (set: typeof setCheckedLines) => (key: string) => {
    haptics.tap();
    set(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };
  const toggleLine = toggleIn(setCheckedLines);
  const toggleGathered = toggleIn(setGatheredLines);
  const gatheredCount = useMemo(
    () => ingredients.filter(flat => gatheredLines.has(`${flat.recipe.id}:${flat.ingredient.id}`)).length,
    [ingredients, gatheredLines],
  );
  const checkedCount = useMemo(
    () => ingredients.filter(flat => checkedLines.has(`${flat.recipe.id}:${flat.ingredient.id}`)).length,
    [ingredients, checkedLines],
  );
  // Folded like the ingredients and, like them, kept across steps: the notes are
  // about the whole cooking, so moving on mustn't close them under the cook.
  const [notesOpen, setNotesOpen] = useState(false);
  const notesPanel = useMemo(() => cookNotesPanel(recipe), [recipe]);
  // One question at a time, about the step on screen, and none of it outlives
  // that step: the answer is screen state like the position and the panel's
  // fold, and a step only gains a `note` when someone presses Keep. There is no
  // transcript on purpose — a scrolling log of turns is the shape this screen
  // was built to avoid, and the kept note is what a second cooking wants anyway.
  const [askOpen, setAskOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  // The method is read live off the store, so it can shrink underneath a cook
  // whose recipe is being edited on the screen behind this — clamping at read
  // time is what keeps a stale index off the end of it.
  const atMise = rawIndex === -1;
  const index = atMise ? -1 : clampStepIndex(rawIndex, steps.length);
  // A method edited down to nothing behind the end screen drops back to the
  // empty state rather than offering to log a method that isn't there.
  const atEnd = finished && steps.length > 0;
  const step = index >= 0 && !atEnd ? steps[index] : null;

  // ==== effects: remembering the place, clearing the ask panel per step ====
  // A cooking is one sitting, and handing someone step 6 of a dish they
  // started yesterday is worse than handing them the start, so the place is
  // kept only while a cook timer is running (cookPosition.ts): leaving the
  // page, or returning from the cooking Live Activity, lands on the step the
  // cook was on, with the lines they had checked. The page unmounts on every
  // exit, so what is kept is read back by the initial state above, not reset
  // on the way out.
  const cookRunning = recipe.timerStartedAt !== null;
  useEffect(() => {
    if (!cookRunning) clearCookPosition(recipe.id);
    else {
      const stepId = rawIndex >= 0 ? steps[rawIndex]?.id : undefined;
      saveCookPosition(recipe.id, {
        rawIndex, finished, ...(stepId ? { stepId } : {}),
        checked: [...checkedLines], gathered: [...gatheredLines],
      });
    }
  }, [cookRunning, recipe.id, rawIndex, finished, steps, checkedLines, gatheredLines]);

  // An answer belongs to the sentence it was given about, so moving off that
  // step takes it with it — including a half-typed question, which on the next
  // step would be a question about something else.
  const stepId = step?.id ?? null;
  // The step on screen right now, for an answer that comes back after the
  // cook has already moved on — see `ask`.
  const stepIdRef = useRef(stepId);
  stepIdRef.current = stepId;
  useEffect(() => {
    setAskOpen(false);
    setQuestion('');
    setAsking(false);
    setAnswer(null);
    setAskError(null);
  }, [stepId]);

  // ==== the "ask about this step" flow ====
  // Read off the step being shown, and only that one: parsing the whole method
  // up front would cost every open of the sheet a pass over text nobody is
  // looking at, and the offer is only ever made about the step on screen.
  const offers = useMemo(() => (step === null ? [] : stepDurationOffers(step)), [step]);

  // "Every 30 minutes" asks how many times before it starts: a count to read
  // the rings against, defaulted from the step's own other time (the 2½ hours
  // it is spread across) and changed here rather than guessed at. Held as the
  // offer itself, which is also what keeps the card's text while it fades out.
  const [repeatOffer, setRepeatOffer] = useState<StepDuration | null>(null);
  const repeatDefault = useMemo(
    () => (repeatOffer ? defaultRepeatRounds(offers, repeatOffer) : null),
    [repeatOffer, offers]
  );

  // One start for the chip under the sentence and the phrase inside it.
  const startOffer = useCallback((offer: StepDuration) => {
    if (step === null) return;
    if (offer.every) { setRepeatOffer(offer); return; }
    stepTimers.start({
      recipeId: recipe.id,
      recipeName: recipe.name,
      stepId: step.id,
      stepLabel: describeStepPosition(index, steps.length),
      // The words the row is known by in the footer, since "Step 2 of 12"
      // beside "Step 5 of 12" doesn't say which one is the rice.
      stepExcerpt: stepTimerExcerpt(step.text, offer.start),
      durationSeconds: offer.seconds,
    });
  }, [step, stepTimers, recipe.id, recipe.name, index, steps.length]);

  const startRepeating = useCallback((rounds: number) => {
    if (step === null || repeatOffer === null) return;
    stepTimers.start({
      recipeId: recipe.id,
      recipeName: recipe.name,
      stepId: step.id,
      stepLabel: describeStepPosition(index, steps.length),
      // The words before the interval ("add 1 cup hot water every 30
      // minutes"), where the usual excerpt is the start of the clause.
      stepExcerpt: repeatTimerExcerpt(step.text, repeatOffer),
      durationSeconds: repeatOffer.seconds,
      repeatTarget: rounds,
    });
  }, [step, repeatOffer, stepTimers, recipe.id, recipe.name, index, steps.length]);

  // The whole method at once, unlike the durations above: what a line's amount
  // *means* depends on whether the method spends it in one step or several, so
  // there is no reading one step's sentence on its own. Cheap enough to do on
  // open — it's a scan of the steps against this recipe's own ingredient names.
  const annotated = useMemo(
    () => annotateSteps(
      steps.map(s => ({ id: s.id, text: s.text, recipeId: s.recipe.id })),
      stepIngredientLines(ingredients, scale, unitSystem, weightLookups),
    ),
    [steps, ingredients, scale, unitSystem, weightLookups]
  );

  // Which engine would answer, so the entry point can't exist for a call that
  // would refuse — `routeForFeature` has no on-device arm for this one (a free
  // question over a whole ingredient list wants world knowledge and more window
  // than the on-device model has), so no key means no Ask button rather than a
  // button that apologises.
  const canAsk = useAiRoute('cookHelp') !== 'unavailable';
  const setStepNote = useRecipeStore(s => s.setStepNote);

  // Derived from the step's own words, with no round trip: typing a question
  // with wet hands is the thing worth saving, and paying a request to save a
  // request is not.
  const suggestions = useMemo(
    () => (step === null || !askOpen
      ? []
      : suggestedCookQuestions(step.text, ingredients.map(flat => flat.ingredient.name))),
    [step, askOpen, ingredients]
  );

  const ask = useCallback(async (text: string) => {
    const asked = text.trim();
    if (!asked || asking) return;
    const context = cookQuestionContext(recipe.name, steps, index, ingredients, scale, unitSystem);
    if (!context) return;
    haptics.tap();
    // The keyboard goes as the request does: the answer lands below the field
    // it was typed into, and a cook who has just asked is done typing.
    Keyboard.dismiss();
    setQuestion(asked);
    setAsking(true);
    setAskError(null);
    setAnswer(null);
    // The step reset above clears the panel when the cook moves on, but a
    // request already in flight outlived it: its answer landed on the next
    // step, under that step's own Keep button, and kept as a note there it
    // was filed against a sentence it wasn't about. A reply for a step that
    // is no longer on screen is dropped instead.
    const askedOn = stepId;
    const stillHere = () => stepIdRef.current === askedOn;
    try {
      const reply = await askCookQuestion(context, asked);
      if (!stillHere()) return;
      setAnswer(reply);
      haptics.success();
      // An answer arriving under a kept note, under the step, can land below
      // the fold with its own Keep button — which is the one control it came
      // with. Same delayed scroll the AI settings rows use, for the same
      // reason: the row has to be laid out before it can be scrolled to.
      setTimeout(() => keyboardScroll.ref.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {
      if (!stillHere()) return;
      setAskError(describeAIError(e));
      haptics.error();
    } finally {
      // The step reset already cleared `asking` for a step left behind, and
      // may since have started a request of its own on the new one.
      if (stillHere()) setAsking(false);
    }
  }, [asking, recipe.name, steps, index, ingredients, scale, unitSystem, keyboardScroll.ref, stepId]);

  // ==== navigation: mise en place, step to step, then the end screen ====
  const atLast = index >= 0 && index === steps.length - 1;

  // Where Next and Back lead is `moveCook`'s, shared with "next step" said to
  // Siri, which moves this page through `page` below.
  const place: CookPlace = { rawIndex: index, finished: atEnd };
  const placeAfter = (from: CookPlace, move: 'next' | 'back') => moveCook(from, move, { stepCount: steps.length, hasMise: hasIngredients });
  const goTo = (to: CookPlace) => {
    setRawIndex(to.rawIndex);
    setFinished(to.finished);
  };

  const beginCook = () => {
    // Starting the cook timer here (rather than leaving it to a second tap on
    // RecipeTimerRow) is the indicator that a cook is actually underway: the
    // elapsed stopwatch and progress bar start moving the moment mise en
    // place is left behind. Only when nothing's running or paused yet — a
    // cook who already started or logged the timer isn't reset by leaving
    // mise en place a second time (Back then Start Cooking again).
    // A running prep timer is paused first, so prep and cook never count the
    // same minutes (see startCookingPlan).
    const plan = startCookingPlan({ prepRunning: prepTimer.running, cookInProgress: cookTimer.inProgress });
    if (plan.pausePrep) prepTimer.onToggle();
    if (plan.startCook) cookTimer.onToggle();
  };

  const startCooking = () => {
    haptics.tap();
    beginCook();
    setRawIndex(0);
  };

  const goBack = () => {
    haptics.tap();
    goTo(placeAfter(place, 'back'));
  };

  // What Siri moves. Read through a ref, so a request that lands between two
  // renders starts from where the last one left the page.
  const page = useRef({ place, move: (_: 'next' | 'back'): CookPlace => place });
  page.current = {
    place,
    move: move => {
      const from = page.current.place;
      const to = placeAfter(from, move);
      if (from.rawIndex === -1 && to.rawIndex >= 0) beginCook();
      goTo(to);
      page.current.place = to;
      return to;
    },
  };
  useEffect(() => {
    const open = { recipeId: recipe.id, place: () => page.current.place, move: (move: 'next' | 'back') => page.current.move(move) };
    useCookModeStore.setState({ page: open });
    return () => useCookModeStore.setState(s => (s.page === open ? { page: null } : s));
  }, [recipe.id]);

  const close = () => {
    Keyboard.dismiss();
    onClose();
  };

  // Leaving the page keeps the cook timer running on purpose (stepping away
  // mid-cook is the ordinary case), so abandoning a cook is its own action:
  // it throws the timed cook away without logging it, then closes. Asks first
  // because what it discards is a time that was about to be logged. This
  // recipe's step timers go with it, since they belong to the same cook.
  const cookUnderway = cookTimer.inProgress || stepTimers.timers.length > 0;
  const cancelCook = () => {
    haptics.tap();
    const prompt = recipeTimerResetPrompt('Cook', { running: cookTimer.running, elapsedSeconds: cookTimer.elapsedAt(Date.now()) });
    const stepTimerIds = stepTimers.timers.map(t => t.id);
    const discard = () => {
      cookTimer.onReset();
      // Prep too: Start cooking paused it, and left banked it was picked up by
      // the next cooking's prep and logged as part of it.
      useRecipeStore.getState().resetPrepTimer(recipe.id);
      for (const id of stepTimerIds) useStepTimerStore.getState().remove(id);
      close();
    };
    if (!prompt && stepTimerIds.length === 0) { discard(); return; }
    const parts = [
      prompt?.message,
      stepTimerIds.length > 0 && `${stepTimerIds.length === 1 ? '1 step timer' : `${stepTimerIds.length} step timers`} will be cleared too.`,
      'Cancelling stops the timers without logging a cook time.',
    ].filter(Boolean);
    Alert.alert('Cancel this cook?', parts.join(' '), [
      { text: 'Keep cooking', style: 'cancel' },
      { text: 'Cancel cook', style: 'destructive', onPress: discard },
    ]);
  };

  const goNext = () => {
    // Finishing the whole method should read as more than one more step
    // done — same distinction TaskItem/TaskCheckbox draw for a chain's
    // last task, borrowed here for a recipe's last step.
    if (atLast) haptics.chainFinish();
    else haptics.tap();
    goTo(placeAfter(place, 'next'));
  };

  // Both offers leave cook mode *and* raise a sheet on the recipe screen
  // underneath, which waits for this page to finish leaving (`onLogCooked` and
  // `onLogFood` only record the request; see `useCookModeStore`).
  const logCooked = () => {
    haptics.success();
    onLogCooked();
    close();
  };
  const logFood = onLogFood && (() => {
    haptics.tap();
    onLogFood();
    close();
  });

  // ==== render. Everything below is JSX ====
  return (
    <>
      <ScreenAwake />
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <DetailHeader
          compact
          title={recipe.name}
          onBack={close}
          backAccessibilityLabel="Leave cook mode"
          actions={
            <View style={styles.headerActions}>
              <HoverTouchable
                onPress={() => setTextSizeOpen(true)}
                activeOpacity={interaction.activeOpacity}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Text size"
                accessibilityHint="Changes how big the step is drawn"
              >
                <BeatIcon name="textSize" size={iconSize.md} color={onField.text} />
              </HoverTouchable>
              {/* Only when it says something: at 1× the recipe is being read as
                  written, and a chip repeating that is chrome. When it isn't, this
                  is the one thing on screen explaining why the amounts in the panel
                  below aren't the recipe's own numbers.
                  Tappable when the screen lets the factor change from here, and
                  then always shown, since it is the only way to reach the picker. */}
              {(!isUnscaled(scale) || onScaleChange) && (
                <HoverTouchable
                  style={[styles.scaleChip, { backgroundColor: onField.accentSubtle }]}
                  disabled={!onScaleChange}
                  onPress={() => setScaleOpen(true)}
                  activeOpacity={interaction.activeOpacity}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Recipe scale ${formatScale(scale)}`}
                  accessibilityHint={onScaleChange ? 'Changes how much the recipe makes' : undefined}
                >
                  <Text style={[styles.scaleChipText, { color: onField.text }]}>{formatScale(scale)}</Text>
                </HoverTouchable>
              )}
              {/* Only once a cook is underway (the timer has time on it). */}
              {cookUnderway && (
                <HoverTouchable
                  onPress={cancelCook}
                  activeOpacity={interaction.activeOpacity}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel this cook"
                  accessibilityHint="Stops the timer without logging a cook time and closes cook mode"
                >
                  <BeatIcon name="trash" size={iconSize.md} color={onField.text} />
                </HoverTouchable>
              )}
            </View>
          }
        />

        {atMise ? (
          <ScrollView style={styles.stepScrollView} contentContainerStyle={styles.stepScroll}>
            <Text style={styles.miseTitle}>Mise en place</Text>
            {/* Where the recipe offers a choice, it's made here, as the
                ingredients are gathered — the list below follows the pick. */}
            {choiceGroups.length > 0 && (
              <View style={styles.choices}>
                {choiceGroups.map(group => (
                  <RecipeChoiceChips
                    key={choiceGroupKey(group.recipe.id, group.label)}
                    group={group}
                    activeOptionId={group.active.id}
                    onPick={optionId => pick(group, optionId)}
                  />
                ))}
              </View>
            )}
            {blanks.length > 0 && onOverridesChange && (
              <View style={styles.choices}>
                <View>
                  {blanks.map(({ blank }, position) => {
                    const fill = blankFillOf(overrides, blank.id).map(l => l.name).join(', ');
                    const details = fill ? [fill] : [blank.quantity, blank.options.join(', ')].filter(Boolean);
                    return (
                      <TouchableOpacity
                        key={blank.id}
                        style={[styles.miseRow, position === blanks.length - 1 && styles.miseRowLast]}
                        activeOpacity={interaction.activeOpacity}
                        onPress={() => { haptics.tap(); setFillingBlanks(true); }}
                        accessibilityRole="button"
                        accessibilityLabel={[blank.label, describeBlankRule(blank.max), ...details].join(', ')}
                        accessibilityHint="Picks the wild cards"
                      >
                        <View style={styles.miseRowText}>
                          <Text style={styles.miseName}>{blank.label}</Text>
                          <FactLines style={fill ? styles.miseSwap : styles.misePrep} numberOfLines={3} facts={details} />
                        </View>
                        <View style={styles.miseQtyPill}>
                          <Text style={styles.miseQtyText} numberOfLines={1}>
                            {fill ? 'Change' : describeBlankRule(blank.max)}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}
            {/* Over the checklist rather than under the title: it tells you what
                to do with the rows, and the choices above it are answered, not
                checked. */}
            <Text style={styles.miseSubtitle}>
              {steps.length > 0
                ? 'Check each one as you set it out, before you start cooking.'
                : 'Check each one as you set it out. This recipe has no steps yet, so add them in the recipe to read the method here.'}
              {gatheredCount > 0 ? ` ${gatheredCount} of ${ingredients.length} out.` : ''}
            </Text>
            {ovenSetups.length > 0 && (
              <View>
                {ovenSetups.map(oven => {
                  const lineKey = `oven:${oven.recipeId}`;
                  const lineOut = gatheredLines.has(lineKey);
                  // A component's temperature is named for its dish, and a
                  // converted one says what the recipe wrote.
                  const details = factLines([
                    oven.whole ? null : oven.recipeName,
                    oven.stepNumber !== null ? `At step ${oven.stepNumber}` : null,
                    oven.converted ? `Written as ${oven.written}` : null,
                  ]);
                  // An oven that comes on partway through is information here,
                  // not something to do while gathering: a clock in place of the
                  // checkbox, and the step itself carries the reminder.
                  if (oven.stepNumber !== null) {
                    return (
                      <View
                        key={lineKey}
                        style={styles.miseRow}
                        accessible
                        accessibilityLabel={`Preheat oven to ${oven.text} at step ${oven.stepNumber}`}
                      >
                        <View style={styles.ovenLaterIcon}>
                          <Ionicons name="time-outline" size={iconSize.md} color={colors.textSecondary} />
                        </View>
                        <View style={styles.miseRowText}>
                          <Text style={styles.miseName}>Preheat oven</Text>
                          <FactLines style={styles.misePrep} numberOfLines={2} facts={details} />
                        </View>
                        <View style={styles.miseQtyPill}>
                          <Text style={styles.miseQtyText} numberOfLines={1}>{oven.text}</Text>
                        </View>
                      </View>
                    );
                  }
                  return (
                    <TouchableOpacity
                      key={lineKey}
                      style={styles.miseRow}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => toggleGathered(lineKey)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: lineOut }}
                      accessibilityLabel={`Preheat oven to ${oven.text}${oven.whole ? '' : `, for ${oven.recipeName}`}`}
                    >
                      <CheckPop
                        checked={lineOut}
                        style={styles.lineBox}
                        checkedStyle={styles.lineBoxOut}
                      >
                        <Ionicons name="checkmark" size={iconSize.sm} color={colors.onAccent} />
                      </CheckPop>
                      <View style={styles.miseRowText}>
                        <Text style={styles.miseName}>Preheat oven</Text>
                        <FactLines style={styles.misePrep} numberOfLines={2} facts={details} />
                      </View>
                      <View style={styles.miseQtyPill}>
                        <Text style={styles.miseQtyText} numberOfLines={1}>{oven.text}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            <View>
              {ingredients.map((flat, position) => {
                // Same scale-then-convert pipeline the panel below runs, and
                // the same component grouping — this is that same list, just
                // read before the method rather than during it.
                const scaled = scaleQuantity(flat.ingredient.quantity, scale);
                const converted = convertScaledQuantity(scaled, unitSystem);
                const marked = scaled.scaled || converted.converted || !!flat.swappedFrom;
                const weight = ingredientWeightText(flat.ingredient, scaled.exact ?? scaled.text, weightLookups, unitSystem);
                // The same headings the mid-step panel draws (`headings`,
                // from `ingredientHeadings`): a component's name where one
                // starts and the recipe's own section label where one does.
                // This screen worked its own out and only ever had the first,
                // so "For the sauce" vanished from the one list meant for
                // gathering things by section.
                const heading = headings[position];
                const last = position === ingredients.length - 1;
                const lineKey = `${flat.recipe.id}:${flat.ingredient.id}`;
                const lineOut = gatheredLines.has(lineKey);
                const fromChoice = pickedFrom(flat);
                // A long amount would claim the row's width ahead of the name
                // ("water" broke into "wate" / "r"), so it drops under it, as in
                // the mid-step panel and on the recipe page.
                const stackQty = showContainerCount(converted.text).length > STACKED_QTY_LENGTH;
                const qtyGroup = !!converted.text && (
                  <View style={[styles.qtyGroup, stackQty && styles.qtyGroupStacked]}>
                    <View style={[styles.miseQtyPill, marked && styles.miseQtyPillMarked]}>
                      <Text
                        style={[styles.miseQtyText, marked && styles.miseQtyTextMarked]}
                        numberOfLines={1}
                      >
                        {showContainerCount(converted.text)}
                      </Text>
                    </View>
                    {!!weight && (
                      <Text style={styles.miseWeight} numberOfLines={1}>{weight}</Text>
                    )}
                  </View>
                );
                return (
                  <View key={lineKey}>
                    {!!heading.parentSection && <Text style={styles.miseHeading}>{heading.parentSection}</Text>}
                    {heading.resume && <Text style={styles.miseHeading}>{flat.recipe.name}</Text>}
                    {heading.dish && <Text style={styles.miseHeading}>{flat.recipe.name}</Text>}
                    {!!heading.section && <Text style={styles.miseHeading}>{heading.section}</Text>}
                    <TouchableOpacity
                      style={[styles.miseRow, last && styles.miseRowLast]}
                      activeOpacity={interaction.activeOpacity}
                      onPress={() => toggleGathered(lineKey)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: lineOut }}
                      accessibilityLabel={[flat.ingredient.name, fromChoice].filter(Boolean).join(', ')}
                    >
                      <CheckPop
                        checked={lineOut}
                        style={styles.lineBox}
                        checkedStyle={styles.lineBoxOut}
                      >
                        <Ionicons name="checkmark" size={iconSize.sm} color={colors.onAccent} />
                      </CheckPop>
                      <View style={styles.miseRowText}>
                        <Text style={styles.miseName}>{flat.ingredient.name}</Text>
                        {!!flat.swappedFrom && (
                          <Text style={styles.miseSwap} numberOfLines={1}>
                            {describeStandingSwap(flat.swappedFrom)}
                          </Text>
                        )}
                        {!!fromChoice && (
                          <Text style={styles.miseSwap} numberOfLines={1}>{fromChoice}</Text>
                        )}
                        {!!flat.ingredient.prep && (
                          <Text style={styles.misePrep}>{flat.ingredient.prep}</Text>
                        )}
                        {stackQty && qtyGroup}
                      </View>
                      {!stackQty && qtyGroup}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        ) : atEnd ? (
          <ScrollView style={styles.stepScrollView} contentContainerStyle={styles.stepScroll}>
            <Text style={styles.miseTitle}>All steps done</Text>
            <Text style={styles.miseSubtitle}>
              Log it as cooked to note any leftovers and check off the ingredients you used up.
              {logFood && recipe.vote === null ? ' Once you’ve eaten, add it to your food log to rate it.' : ''}
              {' '}Nothing is logged until you choose to.
            </Text>
            <View style={styles.endActions}>
              {logFood && (
                <InlineAction
                  icon="restaurant-outline"
                  label="Add to food log"
                  accessibilityLabel={`Add ${recipe.name} to the food log`}
                  onPress={logFood}
                />
              )}
              <InlineAction
                label="Close without logging"
                variant="neutral"
                surface="page"
                onPress={() => { haptics.tap(); close(); }}
              />
            </View>
          </ScrollView>
        ) : step === null ? (
          <EmptyState
            icon="book-outline"
            title="No method written down"
            subtitle="Add steps or write the method in the recipe’s notes to use cook mode."
          />
        ) : (
          <>
            <View style={styles.progress}>
              <Text style={styles.position}>{describeStepPosition(index, steps.length)}</Text>
              <ProgressBar progress={(index + 1) / steps.length} height={4} accessibilityLabel="Recipe steps" />
            </View>

            <ScrollView
              ref={keyboardScroll.ref}
              style={styles.stepScrollView}
              contentContainerStyle={styles.stepScroll}
              {...keyboardScroll.props}
            >
              {/* Whose step it is, and only when that isn't obvious. The walk
                  puts the root's steps first and each component's after, in
                  component order — the app has no way to know the mash wants
                  boiling before the steak is seared, so it says where the
                  boundary is rather than inventing a schedule across it. */}
              {!step.whole && (
                <View style={styles.attribution}>
                  <Ionicons name="layers-outline" size={iconSize.xs} color={colors.accent} />
                  <Text style={styles.attributionText} numberOfLines={1}>{step.recipe.name}</Text>
                </View>
              )}
              {/* The method heading this step opens, read out loud the same
                  way the recipe screen draws it as a caption above the row —
                  a cook working from this screen alone should still see
                  "For the sauce" land where the sauce steps start. */}
              {!!step.section && (
                <Text style={styles.sectionCaption}>{step.section}</Text>
              )}
              {/* The recipe's own sentence, with the amount this cooking needs
                  and any standing swap named where the ingredient is. The
                  ingredient panel below holds the same two facts, and folded
                  away it holds them where nobody mid-step is looking. */}
              <StepText
                text={step.text}
                segments={annotated.get(step.id)}
                style={[styles.stepText, cookTextMetrics(cookTextSize)]}
                durations={offers}
                onDurationPress={startOffer}
              />
              {/* Said out loud, because the split is the app's and not the
                  cook's: a recipe whose method lives in notes gets read as
                  steps here, and that has to be legible as a fallback rather
                  than as numbering someone wrote. */}
              {step.fromNotes && (
                <Text style={styles.fromNotes}>From this recipe’s notes</Text>
              )}
              {ovenSetups.filter(oven => oven.stepId === step.id).map(oven => (
                <View key={oven.recipeId} style={styles.ovenChip} accessible accessibilityLabel={`Preheat oven to ${oven.text}`}>
                  <Ionicons name="flame-outline" size={iconSize.sm} color={colors.accent} />
                  <Text style={styles.ovenChipText}>Preheat oven to {oven.text}</Text>
                </View>
              ))}

              {/* The offer, under the sentence it was read out of rather than
                  down in the footer: the number belongs to this step, and
                  attaching it to the text is what makes it obvious the app
                  didn't invent one. Starting it moves it to the footer, which
                  is the half that must not scroll away. */}
              {offers.length > 0 && (
                <View style={styles.offers}>
                  {offers.map(offer => (
                    <InlineAction
                      key={`${offer.start}:${offer.seconds}`}
                      icon={offer.every ? 'repeat' : 'timer-outline'}
                      label={offer.every
                        ? `Repeat every ${formatStepDuration(offer.seconds)}`
                        : `Set a ${formatStepDuration(offer.seconds)} timer`}
                      accessibilityLabel={offer.every
                        ? `Set a timer repeating every ${formatStepDuration(offer.seconds)} for ${describeStepPosition(index, steps.length)}`
                        : `Set a ${formatStepDuration(offer.seconds)} timer for ${describeStepPosition(index, steps.length)}`}
                      onPress={() => startOffer(offer)}
                    />
                  ))}
                </View>
              )}
              {offers.some(offer => offer.maxSeconds !== null) && (
                <Text style={styles.offersNote}>
                  Where the step gives a range, the timer runs for the shorter time.
                </Text>
              )}

              {/* A note kept on this step, shown without being asked for: not
                  having to ask again is the entire reason it was kept. */}
              {!!step.note && (
                <View style={styles.noteCard}>
                  <Ionicons name="bookmark" size={iconSize.xs} color={colors.purple} />
                  <Text style={styles.noteText}>{step.note}</Text>
                </View>
              )}

              {/* Asking sits under the sentence it's about, for the same reason
                  the timer chips do: the question is about this step, and the
                  answer is worthless next to a different one. It stays in this
                  scroll view rather than opening a sheet of its own, so a
                  running timer and the step controls never leave the screen to
                  make room for it. */}
              {canAsk && (
                <View style={styles.ask}>
                  {!askOpen ? (
                    <InlineAction
                      icon="help-circle-outline"
                      label="Ask about this step"
                      tint={colors.purpleText}
                      onPress={() => { haptics.tap(); animateLayout(); setAskOpen(true); }}
                    />
                  ) : (
                    <>
                      <TextField
                        style={styles.askInput}
                        value={question}
                        onChangeText={setQuestion}
                        placeholder="e.g. how do I know when it’s done?"
                        placeholderTextColor={colors.textTertiary}
                        maxLength={COOK_QUESTION_MAX_LENGTH}
                        returnKeyType="send"
                        autoFocus
                        editable={!asking}
                        onSubmitEditing={() => ask(question)}
                        accessibilityLabel="Your question about this step"
                      />
                      {!asking && answer === null && (
                        <View style={styles.askSuggestions}>
                          {suggestions.map(suggestion => (
                            <InlineAction
                              key={suggestion}
                              label={suggestion}
                              variant="neutral"
                              surface="page"
                              onPress={() => ask(suggestion)}
                            />
                          ))}
                        </View>
                      )}
                      {asking && (
                        <View style={styles.asking}>
                          <ActivityIndicator color={colors.purple} />
                          <Text style={styles.askingText}>Asking…</Text>
                        </View>
                      )}
                      {!!askError && <Text style={styles.askError}>{askError}</Text>}
                      {/* Gone once it's been kept: the note card above is now
                          holding the same words, and two copies of one answer
                          reads as two answers. */}
                      {!!answer && answer !== step.note && (
                        <View style={styles.answerCard}>
                          <Text style={styles.answerText}>{answer}</Text>
                          {/* A step read out of `notes` has no row to keep it
                              on — see CookStep.note. */}
                          {!step.fromNotes && (
                            <InlineAction
                              style={styles.keepNote}
                              icon="bookmark-outline"
                              label="Keep this note"
                              tint={colors.purpleText}
                              accessibilityLabel="Keep this answer as a note on this step"
                              onPress={() => {
                                haptics.success();
                                animateLayout();
                                setStepNote(step.recipe.id, step.id, answer);
                              }}
                            />
                          )}
                        </View>
                      )}
                    </>
                  )}
                </View>
              )}
            </ScrollView>
          </>
        )}

        <View style={[styles.tray, { paddingBottom: insets.bottom + spacing.sm }]}>
          {/* Hidden on the mise en place screen itself — that's this same list,
              already on screen in full, not folded behind a header to tap. */}
          {ingredients.length > 0 && !atMise && (
            <View style={styles.panel}>
              <TouchableOpacity
                style={styles.panelHeader}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); animateLayout(); setIngredientsOpen(v => !v); }}
                accessibilityRole="button"
                accessibilityState={{ expanded: ingredientsOpen }}
                accessibilityLabel={`Ingredients, ${ingredients.length}`}
                accessibilityHint="Shows the amounts this cook needs"
              >
                <Ionicons name="basket-outline" size={16} color={colors.accent} />
                <Text style={styles.panelHeaderText}>
                  Ingredients: {checkedCount > 0 ? `${ingredients.length - checkedCount} left` : ingredients.length}
                </Text>
                <RotatingChevron open={ingredientsOpen} size={12} color={colors.textTertiary} />
              </TouchableOpacity>
              {ingredientsOpen && (
                <ScrollView style={styles.panelList} nestedScrollEnabled>
                  {ingredientChoiceGroups.length > 0 && (
                    <View style={[styles.choices, styles.panelChoices]}>
                      {ingredientChoiceGroups.map(group => (
                        <RecipeChoiceChips
                          key={choiceGroupKey(group.recipe.id, group.label)}
                          group={group}
                          activeOptionId={group.active.id}
                          onPick={optionId => pick(group, optionId)}
                          surface="card"
                        />
                      ))}
                    </View>
                  )}
                  {ingredients.map((flat, position) => {
                    // Scaled first, then converted: the multiplication is exact
                    // and the conversion rounds, so rounding last is the only
                    // order that doesn't compound. Same pipeline the recipe
                    // screen's own row runs, and the swap is already applied —
                    // flattenRecipeIngredients took the rules on the way out.
                    const scaled = scaleQuantity(flat.ingredient.quantity, scale);
                    const converted = convertScaledQuantity(scaled, unitSystem);
                    const marked = scaled.scaled || converted.converted || !!flat.swappedFrom;
                    const weight = ingredientWeightText(flat.ingredient, scaled.exact ?? scaled.text, weightLookups, unitSystem);
                    const heading = headings[position];
                    // A hairline above a section the way the recipe screen
                    // draws one, except at the top of the list and except
                    // directly under a component's name: the name is already
                    // the boundary there, and a rule between the two would
                    // read as a separator rather than as a heading and the
                    // heading under it.
                    const rule = position > 0 && !heading.dish && !heading.parentSection && !heading.resume && !!heading.section;
                    const lineKey = `${flat.recipe.id}:${flat.ingredient.id}`;
                    const lineChecked = checkedLines.has(lineKey);
                    const fromChoice = pickedFrom(flat);
                    // A long amount would claim the row's width ahead of the name,
                    // so it drops under it, as on the recipe page.
                    const stackQty = showContainerCount(converted.text).length > STACKED_QTY_LENGTH;
                    const qtyGroup = !!converted.text && (
                      <View style={[styles.qtyGroup, stackQty ? styles.qtyGroupStacked : lineChecked && styles.lineChecked]}>
                        <View style={[styles.qtyPill, marked && styles.qtyPillMarked]}>
                          <Text style={[styles.qtyText, marked && styles.qtyTextMarked]} numberOfLines={1}>
                            {showContainerCount(converted.text)}
                          </Text>
                        </View>
                        {!!weight && (
                          <Text style={styles.qtyWeight} numberOfLines={1}>{weight}</Text>
                        )}
                      </View>
                    );
                    return (
                      <View key={lineKey}>
                        {rule && <View style={styles.panelDivider} />}
                        {!!heading.parentSection && (
                          <Text style={styles.panelHeading}>{heading.parentSection}</Text>
                        )}
                        {heading.resume && <Text style={styles.panelHeading}>{flat.recipe.name}</Text>}
                        {heading.dish && <Text style={styles.panelHeading}>{flat.recipe.name}</Text>}
                        {!!heading.section && (
                          <Text style={styles.panelHeading}>{heading.section}</Text>
                        )}
                        <TouchableOpacity
                          style={styles.panelRow}
                          activeOpacity={interaction.activeOpacity}
                          onPress={() => toggleLine(lineKey)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: lineChecked }}
                          accessibilityLabel={[flat.ingredient.name, fromChoice].filter(Boolean).join(', ')}
                        >
                          <CheckPop
                            checked={lineChecked}
                            style={styles.lineBox}
                            checkedStyle={styles.lineBoxChecked}
                          >
                            <Ionicons name="checkmark" size={iconSize.sm} color={colors.onDone} />
                          </CheckPop>
                          <View style={[styles.panelRowText, lineChecked && styles.lineChecked]}>
                            <Text style={[styles.panelName, lineChecked && styles.lineNameChecked]}>{flat.ingredient.name}</Text>
                            {!!flat.swappedFrom && (
                              <Text style={styles.panelSwap} numberOfLines={1}>
                                {describeStandingSwap(flat.swappedFrom)}
                              </Text>
                            )}
                            {!!fromChoice && (
                              <Text style={styles.panelSwap} numberOfLines={1}>{fromChoice}</Text>
                            )}
                            {!!flat.ingredient.prep && (
                              <Text style={styles.panelPrep}>{flat.ingredient.prep}</Text>
                            )}
                            {stackQty && qtyGroup}
                          </View>
                          {!stackQty && qtyGroup}
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          )}

          {/* The recipe's own notes ("double the garlic", "freezes well"),
              where the cook is looking. Hidden on mise en place for the same
              reason the ingredients are, and absent when the notes are being
              read as the method (see cookNotesPanel). */}
          {notesPanel && !atMise && (
            <View style={styles.panel}>
              <TouchableOpacity
                style={styles.panelHeader}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); animateLayout(); setNotesOpen(v => !v); }}
                accessibilityRole="button"
                accessibilityState={{ expanded: notesOpen }}
                accessibilityLabel="Recipe notes"
                accessibilityHint="Shows or hides the notes"
              >
                <Ionicons name="document-text-outline" size={16} color={colors.accent} />
                <Text style={styles.panelHeaderText} numberOfLines={1}>
                  {notesOpen ? 'Notes' : 'Notes: '}
                  {!notesOpen && <Text style={styles.notesPreview}>{notesPanel.preview}</Text>}
                </Text>
                <RotatingChevron open={notesOpen} size={12} color={colors.textTertiary} />
              </TouchableOpacity>
              {notesOpen && (
                <ScrollView style={styles.panelList} nestedScrollEnabled>
                  <Text style={styles.panelNotes}>{notesPanel.text}</Text>
                </ScrollView>
              )}
            </View>
          )}

          {/* One card for every timer, the way the recipe screen draws them:
              the step countdowns, then the recipe's own cook timer, which is
              not a second one (see useRecipeTimer). It sits under the step
              controls and never scrolls away, which is the "already there"
              half of this feature: starting, pausing and logging a cook
              shouldn't cost a trip back to the recipe. A step timer's own
              progress bar closes its row, so no divider follows it. */}
          <View style={styles.timerCard}>
            {stepTimers.timers.length > 0 && (
              // Capped rather than left to grow: the step text is what this
              // screen is for, and four pans on the go would otherwise push it
              // off the top. Three rows fit under the cap and a fourth scrolls,
              // the same answer the ingredient panel gives to a long list.
              // Every countdown started from a step is here, whichever step
              // it was started from, because the point of setting one is
              // walking away from the step: pressing Next must not take a
              // running timer off screen with it.
              <ScrollView style={styles.stepTimerStack} nestedScrollEnabled>
                {stepTimers.timers.map(timer => (
                  <StepTimerRow
                    key={timer.id}
                    timer={timer}
                    hideRecipeName
                    onToggle={() => stepTimers.toggle(timer)}
                    onAddTime={() => stepTimers.addTime(timer.id)}
                    onRestart={() => stepTimers.restart(timer.id)}
                    onNextRound={() => stepTimers.startNextRound(timer.id)}
                    onRemove={() => stepTimers.remove(timer.id)}
                    onSetRepeatTarget={target => stepTimers.setRepeatTarget(timer.id, target)}
                  />
                ))}
              </ScrollView>
            )}
            {/* Prep shares the card on mise en place, where prep happens, and
                on a step only while one is running or paused: most cooks never
                time it, so it costs them no footer space. */}
            {showsPrepRow(atMise, prepTimer.inProgress) && (
              <>
                <RecipeTimerRow verb="Prep" {...prepTimer} />
                <View style={styles.timerDivider} />
              </>
            )}
            <RecipeTimerRow verb="Cook" {...cookTimer} />
          </View>

          {atMise ? (
            // No steps means nothing to start: the screen is the whole sheet, and
            // the cook timer above is still there to run.
            steps.length > 0 && <View style={styles.controls}>
              <TouchableOpacity
                style={styles.controlPrimary}
                activeOpacity={interaction.activeOpacity}
                onPress={startCooking}
                accessibilityRole="button"
                accessibilityLabel="Start cooking"
              >
                <Text style={styles.controlPrimaryText}>Start cooking</Text>
                <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.onAccent} />
              </TouchableOpacity>
            </View>
          ) : atEnd ? (
            <View style={styles.controls}>
              <TouchableOpacity
                style={styles.control}
                activeOpacity={interaction.activeOpacity}
                onPress={goBack}
                accessibilityRole="button"
                accessibilityLabel="Back to the last step"
              >
                <Ionicons name="chevron-back" size={iconSize.sm} color={colors.accent} />
                <Text style={styles.controlText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.controlPrimary}
                activeOpacity={interaction.activeOpacity}
                onPress={logCooked}
                accessibilityRole="button"
                accessibilityLabel={`Log ${recipe.name} as cooked`}
                accessibilityHint="Asks about any leftovers and the ingredients you used up"
              >
                <Ionicons name="flame-outline" size={iconSize.sm} color={colors.onAccent} />
                <Text style={styles.controlPrimaryText}>Log as cooked</Text>
              </TouchableOpacity>
            </View>
          ) : step !== null && (
            <View style={styles.controls}>
              <TouchableOpacity
                style={[styles.control, index === 0 && !hasIngredients && styles.controlOff]}
                activeOpacity={interaction.activeOpacity}
                onPress={goBack}
                disabled={index === 0 && !hasIngredients}
                accessibilityRole="button"
                accessibilityLabel={index === 0 && hasIngredients ? 'Back to mise en place' : 'Previous step'}
              >
                <Ionicons name="chevron-back" size={iconSize.sm} color={colors.accent} />
                <Text style={styles.controlText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.controlPrimary}
                activeOpacity={interaction.activeOpacity}
                onPress={goNext}
                accessibilityRole="button"
                accessibilityLabel={atLast ? 'Finish the last step' : 'Next step'}
              >
                <Text style={styles.controlPrimaryText}>{atLast ? BUTTON_LABEL.done : 'Next'}</Text>
                <Ionicons
                  name={atLast ? 'checkmark' : 'chevron-forward'}
                  size={iconSize.sm}
                  color={colors.onAccent}
                />
              </TouchableOpacity>
            </View>
          )}
        </View>
        {/* For the cook timer's "or log a time" field. The recipe screen
            underneath mounts one too; only the newest renders (see
            NumberPadAccessory). */}
        <NumberPadAccessory />
      </View>
      {!!onOverridesChange && (
        <BlankPickerSheet
          visible={fillingBlanks}
          entry={fillSubject}
          recipe={recipe}
          recipesById={recipesById}
          onSave={next => onOverridesChange(next)}
          onClose={() => setFillingBlanks(false)}
        />
      )}
      {/* Quantities in the panel and the step text follow the new factor at
          once, since they read `scale` from the store. */}
      <RepeatTimerSheet
        visible={repeatOffer !== null}
        onClose={() => setRepeatOffer(null)}
        name="CookRepeatTimer"
        heading={repeatOffer ? `Every ${formatStepDuration(repeatOffer.seconds)}` : ''}
        hint={repeatDefault?.basis
          ? `${repeatDefault.rounds} comes from the ${repeatDefault.basis.text} in this step.`
          : 'This step names no other time, so this is a starting point.'}
        value={repeatDefault?.rounds ?? 1}
        confirmLabel="Start"
        onConfirm={startRepeating}
      />
      <CardSheet visible={textSizeOpen} onClose={() => setTextSizeOpen(false)} name="CookTextSize" cardStyle={{ padding: spacing.md }}>
        <SegmentedControl
          options={COOK_TEXT_SIZE_OPTIONS}
          value={cookTextSize}
          onChange={setCookTextSize}
          label="Text size"
        />
      </CardSheet>
      {onScaleChange && (
        <CardSheet visible={scaleOpen} onClose={() => setScaleOpen(false)} name="CookScale" cardStyle={{ padding: spacing.md }}>
          <RecipeScaleChips
            value={scale}
            onChange={onScaleChange}
            baseServings={recipe.servings}
            baseServingsMax={recipe.servingsMax}
            surface="card"
          />
        </CardSheet>
      )}
    </>
  );
}

/**
 * Cook mode as a page: a root-stack card over the recipe screen (`CookMode`,
 * opened by `useCookModeStore.open`). The recipe screen owns the scale and the
 * either/or picks and keeps its own copy in step with the store's while this is
 * up, so a pick made at the counter is still the pick back on the recipe. The
 * two offers on the end screen are recorded as requests and answered by the
 * recipe screen once this page has left. See `docs/arch/recipes.md`, "Cook mode".
 */
export function CookModeScreen() {
  const route = useRoute<RouteProp<{ CookMode: { recipeId: string } }, 'CookMode'>>();
  const recipeId = route.params.recipeId;
  const recipes = useRecipeStore(s => s.recipes);
  const recipesById = useMemo(() => recipeMap(recipes), [recipes]);
  const recipe = recipesById.get(recipeId) ?? null;
  const setup = useCookModeStore(s => (s.setup?.recipeId === recipeId ? s.setup : null));
  // Gone with the page, so the recipe screen stops mirroring it and saving its
  // setup (see `useCookModeLink`).
  useEffect(() => () => useCookModeStore.setState({ setup: null }), []);
  // The recipe was deleted (on another device, say) while this was up.
  useEffect(() => {
    if (!recipe) useCookModeStore.getState().close();
  }, [recipe]);
  if (!recipe || !setup) return null;
  const store = useCookModeStore.getState();
  return (
    <CookModeBody
      recipe={recipe}
      recipesById={recipesById}
      scale={setup.scale}
      onScaleChange={scale => store.update({ scale })}
      choices={setup.choices}
      overrides={setup.overrides}
      onChoicesChange={choices => store.update({ choices })}
      onOverridesChange={overrides => store.update({ overrides })}
      onClose={store.close}
      onLogCooked={() => store.requestAfterClose(recipeId, 'cooked')}
      onLogFood={setup.canLogFood ? () => store.requestAfterClose(recipeId, 'food') : undefined}
    />
  );
}

/**
 * Holds the screen awake for exactly as long as it's mounted, which is as long
 * as the page is up.
 */
function ScreenAwake() {
  useKeepAwake();
  return null;
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  keepNote: { alignSelf: 'flex-end' },
  // Two rows of StepTimerRow (about 89pt each since its controls went to
  // 44pt and its step excerpt got a line of its own) and the controls of a
  // third, so that row is still usable and the stack visibly scrolls. Past
  // that is a scroll rather than more height, so the tray can't grow without
  // bound and push the step text off the screen it exists for.
  stepTimerStack: {
    maxHeight: 236,
    flexGrow: 0,
  },
  offers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  offersNote: {
    color: colors.textTertiary,
    fontSize: font.xs,
    marginTop: spacing.sm,
  },
  // Margin on both sides: the offers above it have their own top margin and the
  // step text below has none, so a block landing between them has to clear both.
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  noteText: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    lineHeight: lineHeight.md,
  },
  ask: {
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginTop: spacing.lg,
    marginBottom: spacing.md,
  },
  // No `lineHeight` on a TextInput — see CLAUDE.md; `minHeight` is what keeps
  // the field from resizing between empty and typed.
  askInput: {
    alignSelf: 'stretch',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 44,
    color: colors.text,
    fontSize: font.md,
  },
  askSuggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  asking: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  askingText: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  askError: {
    color: colors.redText,
    fontSize: font.sm,
    lineHeight: lineHeight.sm,
  },
  answerCard: {
    alignSelf: 'stretch',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  // A size up from the note and the error: this is the thing someone stopped
  // cooking to read, even though the step above it stays the bigger text.
  answerText: {
    color: colors.text,
    fontSize: font.lg,
    lineHeight: lineHeight.lg,
  },
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
  },
  scaleChip: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  scaleChipText: {
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  progress: {
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  position: { ...fieldLabel(colors) },
  stepScrollView: {
    flex: 1,
  },
  stepScroll: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  attribution: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  attributionText: {
    color: colors.accent,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  // The one thing on screen worth reading from a step back, so it takes the
  // largest size in the app and a line height to match.
  stepText: {
    color: colors.text,
    fontSize: font.xxl,
    lineHeight: 38,
    fontWeight: fontWeight.regular,
  },
  fromNotes: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
  // Same section-header treatment as every other list in the app — see the
  // note on section headers in CLAUDE.md's design system section.
  sectionCaption: { ...sectionHead(colors) },
  // Everything below the step, pinned: the panel, the timer and the controls
  // stay put while a long step scrolls above them.
  tray: {
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
    backgroundColor: colors.bg,
  },
  panel: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  panelHeaderText: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  // Capped so the panel can't push the timer and the controls off the bottom of
  // a small screen — the two things a cook needs with their hands full.
  panelList: {
    maxHeight: 220,
    marginTop: spacing.sm,
  },
  notesPreview: {
    color: colors.textTertiary,
    fontWeight: fontWeight.regular,
  },
  panelNotes: {
    color: colors.text,
    fontSize: font.md,
    lineHeight: lineHeight.md,
  },
  panelDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginTop: spacing.sm,
  },
  panelHeading: {
    ...sectionHead(colors),
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  panelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xsm,
  },
  panelRowText: {
    flex: 1,
  },
  panelName: {
    color: colors.text,
    fontSize: font.md,
  },
  panelSwap: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
    marginTop: spacing.xxs,
  },
  panelPrep: {
    color: colors.textTertiary,
    fontSize: font.xs,
    marginTop: spacing.xxs,
  },
  qtyPill: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  qtyPillMarked: { backgroundColor: colors.accentTint + '26' },
  qtyText: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  qtyTextMarked: { color: colors.accent, fontWeight: fontWeight.medium },
  // The line's weight beside its pill (lineWeight.ts), same treatment as the
  // recipe page's.
  qtyGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  qtyGroupStacked: { alignSelf: 'flex-start', marginTop: spacing.xsm },
  // The check beside each ingredient line, on mise en place and in the panel.
  // Same box and gold as a checked grocery row; the line it belongs to dims.
  lineBox: {
    width: listRow.checkbox,
    height: listRow.checkbox,
    borderRadius: checkboxRadius(listRow.checkbox),
    borderCurve: 'continuous',
    borderWidth: border.lg,
    borderColor: colors.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineBoxChecked: { backgroundColor: colors.done, borderColor: colors.doneEdge },
  // Mise en place's check is accent rather than the gold of done, and the line
  // stays at full strength: it is out on the counter, not finished with.
  lineBoxOut: { backgroundColor: colors.accent, borderColor: colors.accent },
  lineChecked: { opacity: 0.5 },
  lineNameChecked: { textDecorationLine: 'line-through' },
  qtyWeight: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  // The mise en place screen: the same ingredient list the tray's collapsed
  // panel shows mid-step, but this is the one place it's the main event —
  // bigger type, one row per line with a divider, meant to be read from
  // across the counter while gathering rather than glanced at one-handed.
  miseTitle: {
    ...pageTitle(colors),
    marginBottom: spacing.xs,
  },
  miseSubtitle: {
    color: colors.textSecondary,
    fontSize: font.md,
    lineHeight: lineHeight.md,
    marginBottom: spacing.xs,
  },
  // The end screen's quieter offers, under its explanation. The primary one
  // (Log as cooked) is the footer button, where Next was.
  endActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'flex-end',
    marginTop: spacing.xs,
  },
  // One block per either/or, above the list it changes. The mise en place
  // subtitle already leaves `spacing.lg` above; this leaves the same below.
  choices: {
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  // Inside the ingredient panel the list follows directly, so a smaller gap.
  panelChoices: {
    marginBottom: spacing.sm,
  },
  ovenLaterIcon: {
    width: listRow.checkbox,
    height: listRow.checkbox,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The reminder on the step an oven comes on at. Accent text like the
  // attribution line above the step, on a tertiary chip so it reads as a thing
  // to do rather than a caption.
  ovenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xsm,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xsm,
    marginTop: spacing.md,
  },
  ovenChipText: {
    color: colors.accent,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
  miseHeading: {
    ...sectionHead(colors),
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  miseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: listRow.gap,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  miseRowLast: { borderBottomWidth: 0 },
  miseRowText: { flex: 1, minWidth: 0 },
  miseName: { ...rowTitle(colors) },
  miseSwap: { ...rowMeta(colors), color: colors.accentText, fontWeight: fontWeight.medium },
  misePrep: { ...rowMeta(colors) },
  miseQtyPill: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  miseQtyPillMarked: { backgroundColor: colors.accentTint + '26' },
  miseQtyText: {
    color: colors.textSecondary,
    fontSize: font.md,
    fontWeight: fontWeight.medium,
  },
  miseQtyTextMarked: { color: colors.accent },
  miseWeight: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  timerCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  timerDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  // Deliberately taller than the app's other buttons: this is the one control
  // aimed at with wet hands and half an eye.
  control: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingVertical: 18,
    paddingHorizontal: spacing.lg,
  },
  controlOff: { opacity: 0.4 },
  controlText: {
    color: colors.accent,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
  controlPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
    paddingVertical: 18,
  },
  controlPrimaryText: {
    color: colors.onAccent,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
});
