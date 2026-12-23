// One recipe: ingredients, sections, prep tasks, method, cook mode. A single
// component of ~1,420 lines with two top-level symbols, so grep a landmark
// rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// Composition, sections, scaling and unit conversion are all written up in
// docs/arch/recipes.md; read that before changing how a line is resolved.
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  
  ActivityIndicator,
  Alert,
  Linking,
  StyleSheet,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { factLines } from '../utils/factLines';
import { FactLines } from '../components/FactLines';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import { useMeasuredTextWidth } from '../hooks/useMeasuredTextWidth';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ThumbIcon } from '../components/ThumbIcon';
import { useShallow } from 'zustand/react/shallow';
import type { ComponentPlacement, RecipeBlank, RecipeIngredient, RecipeOverride, RecipePrepTask, RecipeStep, RecipeVote } from '../types';
import { GROCERY_NAME_MAX_LENGTH, RECIPE_CHOICE_GROUP_MAX_LENGTH, RECIPE_SECTION_MAX_LENGTH, RECIPE_VOTE_LABELS, RECIPE_STEP_NOTE_MAX_LENGTH, TITLE_MAX_LENGTH } from '../types';
import { useRecipeStore } from '../store/useRecipeStore';
import { useScreenFooterStore } from '../store/useScreenFooterStore';
import { useSyncStore } from '../store/useSyncStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { sameMealPlanEntries, useMealPlanStore } from '../store/useMealPlanStore';
import { useFocusRefreshedRead } from '../hooks/useFocusRefreshedRead';
import { useRowSelection } from '../hooks/useRowSelection';
import { DetailHeader } from '../components/DetailHeader';
import { EmptyState } from '../components/EmptyState';
import { InlineAction } from '../components/InlineAction';
import { StepTimerRow } from '../components/StepTimerRow';
import { StepText } from '../components/StepText';
import { CountStepper } from '../components/CountStepper';
import { PressableScale } from '../components/PressableScale';
import { SortableList, type SortableRenderItem } from '../components/SortableList';
import { SwipeableRow } from '../components/SwipeableRow';
import { SwipeActionButtons } from '../components/SwipeActionButtons';
import { SelectionDot } from '../components/SelectionDot';
import { PaintSelectionProvider, PaintSelectionRow } from '../components/PaintSelection';
import { IngredientCatalogMatchSheet } from '../components/IngredientCatalogMatchSheet';
import { RecipeNutritionSheet } from '../components/RecipeNutritionSheet';
import {
  catalogMatchSummary,
  matchIngredientsToCatalog,
} from '../utils/ingredientCatalogMatch';
import { onHandStandInsNote } from '../utils/recipeLineOnHand';
import { varietyIndex } from '../utils/itemVarieties';
import { onHandNameKeys } from '../utils/grocerySuggest';
import { ListBulkBar } from '../components/ListBulkBar';
import { RecipeEditor } from '../components/RecipeEditor';
import { RecipeIngredientSheet } from '../components/RecipeIngredientSheet';
import { PrepTaskSheet } from '../components/PrepTaskSheet';
import { RecipeToListSheet } from '../components/RecipeToListSheet';
import { PlanMealSheet } from '../components/PlanMealSheet';
import { RecipeExtractSheet } from '../components/RecipeExtractSheet';
import { RecipeComponentPicker } from '../components/RecipeComponentPicker';
import { ComponentChoiceSheet } from '../components/ComponentChoiceSheet';
import { usePlanMeal } from '../hooks/usePlanMeal';
import type { RecipeSetup } from '../utils/cookRecipeNow';
import { useRecipeTimer } from '../hooks/useRecipeTimer';
import { useStepTimers } from '../hooks/useStepTimers';
import { useAiRoute } from '../hooks/useOnDeviceAi';
import { RecipeTimerRow } from '../components/RecipeTimerRow';
import { RecipeTabBar, type RecipeTab } from '../components/RecipeTabBar';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from '../components/NumberPadAccessory';
import { useCookModeStore, type CookModeSetup } from '../store/useCookModeStore';
import { useCookModeLink } from '../hooks/useCookModeLink';
import { savedCookSetup, saveCookSetup } from '../utils/cookPosition';
import { runAfterTransition } from '../utils/afterPaint';
import { cookSteps, stepsFromNotes } from '../utils/cookMode';
import { MAX_STEP_TIMER_SECONDS, formatStepDuration, parseStepDurations, stepDurationOffers } from '../utils/stepTimers';
import { featureHidden, featureShown } from '../utils/simpleMode';
import { blankFillOf, describeBlankRule, recipeBlanksIn } from '../utils/recipeBlanks';
import { blankSuggestions } from '../utils/blankPicker';
import { kitchenInventory } from '../utils/kitchenInventory';
import { BlankEditorSheet } from '../components/BlankEditorSheet';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, lineHeight, radius, iconSize, interaction, flattenOverlay, type Colors } from '../theme';
import { useTextScale } from '../hooks/useTextScale';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { afterSheetsDismissed } from '../utils/sheetModal';
import { pickRecipeImage, recipeImageOnDevice, resolveRecipeImagePath, type RecipePhotoSource } from '../utils/recipePhoto';
import {
  blockedIngredientNote,
  recipeFacts, recipeRowFacts,
  duplicateIngredientIn,
  ingredientsFromText,
  makeIngredient,
  splitIngredientAnd,
  totalMinutes,
} from '../utils/recipeUtils';
import { amountUsedCounts } from '../utils/componentShares';
import { buildIngredientSections, buildIngredientsText, buildRecipeShareText, servingsLineFor, unscaledNoteFor } from '../utils/shareText';
import { PrintIngredientsSheet } from '../components/PrintIngredientsSheet';
import { allSectionsOf, sectionsFromMergedOrder, type SectionListEntry } from '../utils/recipeSections';
import { PillGroup } from '../components/PillGroup';
import { formatScale, normalizeScale, scaleQuantity } from '../utils/recipeScale';
import { convertScaledQuantity, showContainerCount, STACKED_QTY_LENGTH } from '../utils/unitConvert';
import { ingredientWeightText, weightLookups as buildWeightLookups } from '../utils/lineWeight';
import { RecipeScaleChips } from '../components/RecipeScaleChips';
import { RecipeChoiceChips } from '../components/RecipeChoiceChips';
import { tagColor } from '../utils/tagColor';
import { formatDuration } from '../utils/effort';
import {
  applyChoice,
  choiceGroupKey,
  componentPlacement,
  flattenRecipeIngredients,
  ingredientLayout,
  optionalCounts,
  recipeAlternativeCaptions,
  choiceOptionsShownTogether,
  describeOverrides,
  recipeChoiceGroups,
  stepOptionNames,
  stepVisible,
  recipeMap,
  resolveComponents,
  type ChoiceGroup,
  type ResolvedComponent,
} from '../utils/recipeComponents';
import { applyStandingSwap, describeStandingSwap, standingSwapMap } from '../utils/standingSwaps';
import { annotateSteps, stepIngredientLines, type StepSegment } from '../utils/stepIngredients';
import { recipeCostFacts, estimateRecipeCost } from '../utils/recipeCost';
import { clampCookedWeight, describeCookedWeight } from '../utils/mealLog';
import { CookwareWeighIn } from '../components/CookwareWeighIn';
import { useWeighIn } from '../hooks/useWeighIn';
import { plannedEntryForRecipe } from '../utils/foodLog';
import {
  describeNutritionCoverage,
  describeRecipeNutritionRange,
  readRecipeNutrition,
  recipeNutrition,
} from '../utils/recipeNutrition';
import { fatCooking } from '../utils/panOil';
import { formatOffsetLabel } from '../utils/templateUtils';
import { groceryNameKey, splitAlternativeNames, splitGroceryLines } from '../utils/groceryParse';
import { dayKeyOf, getCurrentDayStart, getLogicalToday } from '../utils/dateUtils';
import { plannedMealLabel } from '../utils/recipePlanned';
import { openExternalUrl } from '../utils/openExternalUrl';
import { shareContent } from '../utils/shareContent';
import { resetToMealPlan, navigateToTab } from '../navigation/navigationRef';
import { TextField } from '../components/TextField';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton, SCROLL_TO_TOP_SIZE } from '../components/ScrollToTopButton';
import { SectionComposer } from '../components/SectionComposer';
import { useActionMenu } from '../hooks/useActionMenu';
import type { ActionMenuAction } from '../components/ActionMenu';
import { FadeInImage } from '../components/FadeInImage';
import { RotatingChevron } from '../components/RotatingChevron';
import { HelpText } from '../components/HelpText';
import { BUTTON_LABEL } from '../copy/shared';
import { LazySheet } from '../components/LazySheet';
import { NameSheet, type NameRequest } from '../components/NameSheet';
import { choiceGroupRenameTaken } from '../utils/nameTaken';
import { HoverTouchable } from '../components/HoverTouchable';

type RootStackParamList = {
  /**
   * `choices` seeds the either/or picks when the screen is opened from a
   * planned meal (MealPlanEntry.recipeChoices), so cooking the Tuesday mash
   * reads as the mash rather than the recipe's default. `scale` does the
   * same for MealPlanEntry.recipeScale. Seed only: nothing picked here is
   * written back to the entry. `overrides` does the same for the meal's one-off
   * replacements (MealPlanEntry.recipeOverrides).
   */
  RecipeDetail: { recipeId: string; choices?: string[]; overrides?: RecipeOverride[]; scale?: number; openCookMode?: number; openDetails?: number; draft?: boolean; returnTo?: string; fromName?: string };
};

/** What opens a recipe: the route's params, and what a pane is handed in place of a push. */
export type RecipeDetailParams = RootStackParamList['RecipeDetail'];

/** One row of the merged list the ingredients SortableList drags over — see mergedIngredientRows. */
type MergedIngredientRow =
  | { kind: 'ingredient'; id: string; ingredient: RecipeIngredient }
  | { kind: 'component'; id: string; resolved: ResolvedComponent }
  | { kind: 'heading'; id: string; name: string; empty: boolean };

/** The same merged shape, one field over — see mergedStepRows. */
type MergedStepRow =
  | { kind: 'step'; id: string; step: RecipeStep; number: number }
  | { kind: 'heading'; id: string; name: string; empty: boolean };

export function RecipeDetailScreen() {
  const actionMenu = useActionMenu();
  // ==== store bindings and layout insets ====
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'RecipeDetail'>>();
  const { recipeId } = route.params;
  // Opened from Backfill, the back chevron returns there rather than to the
  // Recipes tab `resetToRecipeDetail` switched to on the way in.
  const returnTo = route.params.returnTo;
  const handleBack = () => {
    if (returnTo) navigateToTab(returnTo);
    else navigation.goBack();
  };
  const colors = useColors();
  const textScaleFactor = useTextScale();
  const styles = useMemo(() => makeStyles(colors, textScaleFactor), [colors, textScaleFactor]);

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  const recipe = recipes.find(r => r.id === recipeId);
  // The book this recipe is filed under, for the link under the summary.
  const cookbook = useRecipeStore(s => (recipe?.cookbookId ? s.cookbookById(recipe.cookbookId) : undefined));
  // When it's next on the meal plan. Read past Meal plan's loaded week (see
  // upcomingMealsForRecipe), and re-read when the plan changes or the screen
  // comes back into focus, since planning it from Meal plan happens elsewhere.
  const mealPlanEntries = useMealPlanStore(s => s.entries);
  // A focus re-reads and re-renders only on a difference. A stamp bumped on
  // every focus rendered this whole screen twice as it was pushed (a focus
  // effect fires on mount) and read the plan from the database twice.
  const plannedMeals = useFocusRefreshedRead(
    () => useMealPlanStore.getState().upcomingMealsForRecipe(recipeId),
    [recipeId, mealPlanEntries],
    sameMealPlanEntries,
  );
  const addIngredient = useRecipeStore(s => s.addIngredient);
  const updateIngredient = useRecipeStore(s => s.updateIngredient);
  const renameChoiceGroup = useRecipeStore(s => s.renameChoiceGroup);
  const addIngredientsFromText = useRecipeStore(s => s.addIngredientsFromText);
  const removeIngredient = useRecipeStore(s => s.removeIngredient);
  const reorderIngredients = useRecipeStore(s => s.reorderIngredients);
  const bulkRemoveIngredients = useRecipeStore(s => s.bulkRemoveIngredients);
  const bulkSetIngredientAisle = useRecipeStore(s => s.bulkSetIngredientAisle);
  const addEmptySection = useRecipeStore(s => s.addEmptySection);
  const removeEmptySection = useRecipeStore(s => s.removeEmptySection);
  const setVote = useRecipeStore(s => s.setVote);
  const setCookedWeight = useRecipeStore(s => s.setCookedWeight);
  const addPrepTask = useRecipeStore(s => s.addPrepTask);
  const removePrepTask = useRecipeStore(s => s.removePrepTask);
  const addStep = useRecipeStore(s => s.addStep);
  const updateStep = useRecipeStore(s => s.updateStep);
  const setRecipeNotes = useRecipeStore(s => s.setNotes);
  const removeStep = useRecipeStore(s => s.removeStep);
  const reorderSteps = useRecipeStore(s => s.reorderSteps);
  const addEmptyStepSection = useRecipeStore(s => s.addEmptyStepSection);
  const removeEmptyStepSection = useRecipeStore(s => s.removeEmptyStepSection);
  const setStepTimerSeconds = useRecipeStore(s => s.setStepTimerSeconds);
  const setStepNote = useRecipeStore(s => s.setStepNote);
  const setStepOnlyWhen = useRecipeStore(s => s.setStepOnlyWhen);
  const setImage = useRecipeStore(s => s.setImage);
  const addComponent = useRecipeStore(s => s.addComponent);
  const removeComponent = useRecipeStore(s => s.removeComponent);
  // The route rather than the bare key, so turning Recipe import off in
  // Settings takes the sparkle away instead of leaving it to apologise.
  const recipeImportRoute = useAiRoute('recipeExtraction');
  const unitSystem = useSettingsStore(s => s.unitSystem);
  const currencySymbol = useSettingsStore(s => s.currencySymbol);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const aisleOrder = useGroceryStore(useShallow(s => s.aisleOrder));
  const addAisle = useGroceryStore(s => s.addAisle);
  const groceryItems = useGroceryStore(useShallow(s => s.items));
  // For the nutrition line only: a scanned box's own panel beats the generic
  // catalog row's, and `nutritionFor` is where that precedence lives.
  const itemProducts = useGroceryStore(useShallow(s => s.itemProducts));
  const itemSubs = useGroceryStore(useShallow(s => s.itemSubs));
  const setPendingMealLog = useFoodLogStore(s => s.setPendingMealLog);

  // The user's standing swaps — "always use oat milk for milk" (#1571). Shown
  // here as well as on the shopping read, because a cook reading the recipe
  // needs to know which line they'll actually be cooking with. Display only:
  // the row still edits, reorders and removes the recipe's own line, and
  // nothing here writes a swapped name back.
  const standingSwaps = useMemo(
    () => standingSwapMap(itemSubs, groceryItems),
    [itemSubs, groceryItems]
  );

  const recipesById = useMemo(() => recipeMap(recipes), [recipes]);
  const components = useMemo(
    () => (recipe ? resolveComponents(recipe, recipesById) : []),
    [recipe, recipesById]
  );
  const blanks = recipe?.blanks ?? [];
  const nonFoodAisles = useGroceryStore(s => s.nonFoodAisles);
  // What the kitchen has, for the suggestions under each blank. Only worked out
  // for a recipe that has blanks, since most don't.
  const blankKitchen = useMemo(
    () => (blanks.length > 0 ? kitchenInventory(groceryItems, [], new Date(), itemProducts) : []),
    [blanks.length, groceryItems, itemProducts],
  );
  const showBlankAction = featureShown('recipeComposition', simpleMode, blanks.length > 0);
  // ==== the resolved recipe: components, counts, cost, the scaled lines ====
  // The two lookups each row's weight caption and the shared text read
  // (lineWeight.ts), built once per catalog change rather than once per row.
  const weightLookups = useMemo(
    () => buildWeightLookups(groceryItems, itemProducts),
    [groceryItems, itemProducts],
  );

  // What the grocery add is actually going to offer — the recipe's own lines
  // plus every component's, which is the number the footer button gates on.
  const shoppableCount = useMemo(
    () => (recipe ? flattenRecipeIngredients(recipe, recipesById).length : 0),
    [recipe, recipesById]
  );
  // How much of the recipe you're reading it for. Screen state, deliberately
  // written nowhere: halving a recipe to cook for one tonight is not an edit to
  // the recipe, and the lasting form of the same fact lives on the meal that
  // was planned (MealPlanEntry.recipeScale). It does travel into the add-to-list
  // sheet, which is the one place the number turns into something bought.
  // Seeded from a planned meal's own scale when one opened this, and reset
  // with the picks below when the route params change.
  const [scale, setScale] = useState(() => route.params.scale ?? 1);

  // Which tab of the page is showing. Session-only: a recipe always opens on
  // its ingredients, the thing most visits are for.
  const [tab, setTab] = useState<RecipeTab>('ingredients');
  // The recipe's notes sit above the list on the two tabs that are the method.
  const showsNotes = tab === 'steps' || tab === 'ingredients';

  // Which alternative the cost and nutrition estimates below are for, when the
  // recipe poses an either/or — "sourdough" and "baguette" don't share a
  // nutrient profile, so silently pricing and totting up whichever option
  // happens to be listed first was giving one dish's figures for a page that
  // might mean the other. Screen state, held exactly like `scale` above and
  // for the same reason: which one you're reading this recipe for isn't an
  // edit to the recipe, and the lasting form of a real pick lives on
  // MealPlanEntry.recipeChoices. Starts empty, which is every group on its
  // default — same contract RecipeToListSheet's own `choices` keeps.
  //
  // Seeded from the route when a planned meal opened this (see the param's
  // doc comment), and reseeded whenever the params change — a same-route
  // navigate to another recipe swaps them in place, and one recipe's picks
  // are meaningless ids on the next. Shared with cook mode rather than copied
  // into it, so a pick made at the stove is the one the cost, nutrition and
  // "Log to food log" read afterwards.
  const [choices, setChoices] = useState<string[]>(() => route.params.choices ?? []);
  // The meal's one-off replacements, seeded and reseeded exactly like the picks
  // and, like them, never edited or written back from this screen.
  const [overrides, setOverrides] = useState<RecipeOverride[]>(() => route.params.overrides ?? []);
  const [choicesSeed, setChoicesSeed] = useState(route.params);
  if (choicesSeed !== route.params) {
    setChoicesSeed(route.params);
    setChoices(route.params.choices ?? []);
    setOverrides(route.params.overrides ?? []);
    setScale(route.params.scale ?? 1);
  }
  // Live, not persisted — see recipeComponents.ts's ChoiceResolution.onHand.
  const choiceResolution = useMemo(
    () => ({
      chosen: choices,
      ...(overrides.length > 0 ? { overrides } : {}),
      onHand: onHandNameKeys(groceryItems, new Date(), itemProducts),
    }),
    [choices, overrides, groceryItems, itemProducts]
  );
  // What cook mode would have to read out — this recipe's steps and every
  // component's, or the notes blob a recipe predating Recipe.steps still keeps
  // its method in. Read under the picks above: a step tied to an option
  // (RecipeStep.onlyWhen) is only there for the cooking that picks it.
  const cookableCount = useMemo(
    () => (recipe ? cookSteps(recipe, recipesById, choiceResolution).length : 0),
    [recipe, recipesById, choiceResolution]
  );
  // Cook is offered whenever there is a method or ingredients to gather. A
  // recipe with no steps still has a mise en place screen worth opening, and
  // a recipe saved before steps existed shouldn't lose the button for it.
  const cookModeAvailable = cookableCount > 0 || shoppableCount > 0;
  const overrideLines = useMemo(
    () => (recipe ? describeOverrides(recipe, recipesById, overrides) : []),
    [recipe, recipesById, overrides]
  );
  const choiceGroups = useMemo(
    () => (recipe ? recipeChoiceGroups(recipe, recipesById, choiceResolution) : []),
    [recipe, recipesById, choiceResolution]
  );

  // Renames a group of this recipe's own ingredient lines from its heading above
  // the chips. Only an all-ingredient group: a side dish's label lives on the
  // component row, which `renameChoiceGroup` doesn't touch.
  //
  // A name sheet rather than a native prompt, so a label this recipe already
  // uses is said under the field while it is typed instead of in a second alert
  // after the text is gone. The check is the rule `renameChoiceGroup` refuses on.
  const [namingGroup, setNamingGroup] = useState<NameRequest | null>(null);
  const promptRenameGroup = (group: ChoiceGroup) => {
    haptics.tap();
    setNamingGroup({
      title: 'Group name',
      initial: group.label,
      placeholder: 'Group name',
      hint: 'Shown above the choices. Renames it for every ingredient in the group.',
      maxLength: RECIPE_CHOICE_GROUP_MAX_LENGTH,
      refusal: typed => (
        choiceGroupRenameTaken(group.recipe, group.label, typed) ? 'Another group in this recipe already has that name.' : null
      ),
      onSave: typed => {
        if (renameChoiceGroup(group.recipe.id, group.label, typed)) { haptics.success(); return; }
        // Taken since the sheet opened, or the group was removed meanwhile.
        haptics.error();
        Alert.alert('Couldn’t rename the group', 'It may have been changed on another screen. Open it again and try once more.');
      },
    });
  };

  // What each step's own sentence is worth: the amount this reading of the
  // recipe needs, and any standing swap, named where the ingredient is
  // (`stepIngredients.ts`). The whole method at once rather than per row,
  // because an amount the method spends across several steps has to say so at
  // every one of them, which isn't knowable from one sentence.
  //
  // Only the recipe's own steps are rendered here, but the flattened list is
  // what's handed over: the matcher scopes a step to the lines of the recipe it
  // is written on, so a component's potatoes can't lend their amount to the
  // meal's own method.
  const annotatedSteps = useMemo(
    () => (recipe
      ? annotateSteps(
        recipe.steps.map(s => ({ id: s.id, text: s.text, recipeId: recipe.id })),
        stepIngredientLines(
          flattenRecipeIngredients(recipe, recipesById, choiceResolution, standingSwaps),
          scale,
          unitSystem,
          weightLookups,
        ),
      )
      : new Map<string, StepSegment[]>()),
    [recipe, recipesById, choiceResolution, standingSwaps, scale, unitSystem, weightLookups]
  );

  // Only lines that *have* a quantity can fail to scale; a line with none was
  // never going to say a number either way.
  const unscaledNote = useMemo(
    () => (recipe ? unscaledNoteFor(recipe, recipesById, scale) : null),
    [recipe, recipesById, scale],
  );

  // Priced through the same flattening the shopping read uses (components,
  // standing swaps, this much of the recipe) — null while too little of it is
  // priced to say anything (see recipeCost.ts). Reads the same choice picked
  // above, so a doubled dinner and a swapped ingredient both show up here the
  // same way the nutrition estimate right below it does.
  const costEstimate = useMemo(
    () => (recipe
      ? estimateRecipeCost(recipe, groceryItems, recipesById, choiceResolution, scale, standingSwaps)
      : null),
    [recipe, groceryItems, recipesById, choiceResolution, scale, standingSwaps]
  );
  const costLines = useMemo(
    () => recipeCostFacts(costEstimate, currencySymbol, new Date()),
    [costEstimate, currencySymbol]
  );

  const weightLine = useMemo(
    () => (recipe ? describeCookedWeight(recipe.cookedWeightG, recipe.servings, scale) : null),
    [recipe, scale]
  );
  // A blank this view hasn't filled (RecipeBlank) adds whatever is picked for
  // it, which no figure can know yet, so the total says it is the rest of the dish.
  const hasOpenBlank = useMemo(
    () => (recipe
      ? recipeBlanksIn(recipe, recipesById, choiceResolution).some(({ blank }) => blankFillOf(overrides, blank.id).length === 0)
      : false),
    [recipe, recipesById, overrides, choiceResolution]
  );

  // The same flattening again, with grams in place of prices. One reading
  // rather than three calls, so the summary line, the coverage count and the
  // list of what's missing are all describing the same lines (see
  // readRecipeNutrition). Same resolution as the cost estimate above, so the
  // two never disagree about which alternative this page is currently for.
  const nutritionReading = useMemo(
    () => (recipe
      ? readRecipeNutrition(recipe, groceryItems, itemProducts, recipesById, choiceResolution, scale, standingSwaps)
      : null),
    [recipe, groceryItems, itemProducts, recipesById, choiceResolution, scale, standingSwaps]
  );
  // The figures where there are enough of them, and the bare coverage where
  // there aren't. It used to render nothing in the second case, on the
  // reasoning that there was nowhere to send someone and a dead end reads
  // worse than silence — which was true until the sheet below existed. Now
  // the case with no total is exactly the case someone would want to act on,
  // so it says so rather than saying nothing.
  // The same reading with every optional line counted, for the top of the
  // range; only when the page has an optional line the view hasn't picked.
  const withOptionalNutrition = useMemo(() => {
    if (!recipe) return null;
    const flat = flattenRecipeIngredients(recipe, recipesById, choiceResolution, standingSwaps);
    if (!flat.some(f => !optionalCounts(f.ingredient, choiceResolution))) return null;
    return recipeNutrition(recipe, groceryItems, itemProducts, recipesById, { ...choiceResolution, withOptional: true }, scale, standingSwaps);
  }, [recipe, recipesById, choiceResolution, groceryItems, itemProducts, scale, standingSwaps]);
  const nutritionLine = useMemo(
    () => {
      if (!nutritionReading) return null;
      const total = describeRecipeNutritionRange(nutritionReading.nutrition, withOptionalNutrition);
      if (total) return hasOpenBlank ? `${total}, plus what you pick` : total;
      return describeNutritionCoverage(nutritionReading.gaps);
    },
    [nutritionReading, withOptionalNutrition, hasOpenBlank]
  );
  // Shown when there is something to say or something to do. A dish whose
  // every line is unmatched has neither: the total can't be built and no gap
  // here is fillable, and the catalog row directly below is already the next
  // step. Two rows saying "nothing is linked yet" is one too many.
  const showNutritionRow =
    !!nutritionLine
    && (!!nutritionReading?.nutrition || (nutritionReading?.gaps.fillable.length ?? 0) > 0);

  // ==== local state (drafts, the sheets this screen opens) ====
  const [draft, setDraft] = useState('');
  // What the add field says when a line it was given is already in the recipe
  // (blockedIngredientNote), until the draft is next edited or submitted.
  const [addNote, setAddNote] = useState<string | null>(null);
  // What new ingredients are filed under, until changed or cleared — the add
  // field's own equivalent of RecipeIngredientSheet's Section field, and its
  // picker works the same way (SectionComposer's menu, same onCreate): it used to be
  // free text, on the theory that a picker would be empty exactly when
  // someone first needed it, but the grid's own "New section" reveal field
  // fills that gap without letting a typo mint a heading nothing else can
  // find. Re-filing a row that already exists is the sheet's job, or a drag.
  const [sectionDraft, setSectionDraft] = useState('');
  const [pickingImage, setPickingImage] = useState(false);
  // Whether the photo's file is here to draw (#2704). A synced recipe carries
  // its photo's path before the photo itself arrives, and a path to nothing
  // draws an empty box with no error. Re-checked when a sync brings photos in,
  // which can happen with no change to this recipe's row at all.
  const recipeImagesVersion = useSyncStore(s => s.recipeImagesVersion);
  const photoOnDevice = useMemo(
    () => recipeImageOnDevice(recipe?.imagePath),
    // recipeImagesVersion isn't read inside: it is only the re-check trigger.
    [recipe?.imagePath, recipeImagesVersion]
  );
  const draftInputRef = useRef<TextInput>(null);
  const [prepDraft, setPrepDraft] = useState('');
  // One field does both jobs — add and edit — rather than a second sheet like
  // PrepTaskSheet: a step is a single field, so a whole extra component would
  // outweigh what it's editing. editingStepId null means the field is
  // building a new step; set, it's replacing that step's text on submit.
  const [stepDraft, setStepDraftState] = useState('');
  // The newest text, written the moment the field reports it. A tap on Add reads
  // this rather than `stepDraft`, because this screen is big enough that the
  // render carrying a paste can land after the tap, and a button disabled (or a
  // handler closed over) the old, empty draft does nothing.
  const stepDraftRef = useRef('');
  const setStepDraft = (text: string) => {
    stepDraftRef.current = text;
    setStepDraftState(text);
  };
  // Same picker-over-existing-headings convention as sectionDraft above, for
  // RecipeStep.section instead of RecipeIngredient.section.
  const [stepSectionDraft, setStepSectionDraft] = useState('');
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  // The note for the step being edited, held as a draft rather than written on
  // every keystroke: the length stepper beside it writes straight through
  // because a press is one discrete value, and typed prose is not.
  const [noteDraft, setNoteDraft] = useState('');
  // The recipe's own notes, edited in place on the Steps tab. A separate draft
  // from `noteDraft` above, which belongs to one step.
  const [recipeNotesDraft, setRecipeNotesDraft] = useState<string | null>(null);
  const stepInputRef = useRef<TextInput>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  /**
   * `openDetails` (route.params) is how a recipe just created from a bare name
   * arrives: straight into "Recipe details", since servings, tags, times,
   * source and notes are only edited there and a new recipe has none of them
   * yet (#1754). A stamp compared against the last one handled, the same
   * handoff `openCookMode` uses below, so it opens once rather than on every
   * render. Imported and invented recipes don't pass it: they arrive filled in.
   */
  const openDetailsStamp = route.params.openDetails;
  // True only for the first open of a recipe made from "New recipe" (see
  // RecipeEditor's `draft`); the next open edits it like any other.
  const [editingDraft, setEditingDraft] = useState(false);
  const [handledDetailsStamp, setHandledDetailsStamp] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (openDetailsStamp === undefined || openDetailsStamp === handledDetailsStamp) return;
    setHandledDetailsStamp(openDetailsStamp);
    setEditingDraft(route.params.draft === true);
    setEditorVisible(true);
  }, [openDetailsStamp, handledDetailsStamp, route.params.draft]);
  const [editingIngredient, setEditingIngredient] = useState<RecipeIngredient | null>(null);
  const [editingPrepTask, setEditingPrepTask] = useState<RecipePrepTask | null>(null);
  const [addToListVisible, setAddToListVisible] = useState(false);
  const [planVisible, setPlanVisible] = useState(false);
  // Set only by the post-shop "plan this" offer below, whose scale and picks
  // are the ones shopped for in that sheet. The footer's own Plan button plans
  // what this page is set to. Cleared on every close, confirmed or cancelled,
  // so a later Plan never inherits an earlier shop's.
  const [shoppedSetup, setShoppedSetup] = useState<Pick<RecipeSetup, 'scale' | 'choices'> | null>(null);
  const { planRecipe, offerPrepTasks, earliestUnplannedSlotToday, cookRecipeNow } = usePlanMeal();
  const [extractVisible, setExtractVisible] = useState(false);
  // Cook mode is a page over this screen (`CookModeScreen`). It reads and
  // changes the scale and picks held here through `useCookModeStore`;
  // `useCookModeLink` keeps this screen's copy in step and answers the offers
  // its end screen leaves (the callbacks run after the page has gone).
  const { cooking: cookModeVisible } = useCookModeLink({
    recipeId: route.params.recipeId,
    onSetup: setup => {
      setScale(setup.scale);
      setChoices(setup.choices);
      setOverrides(setup.overrides);
    },
    onCooked: () => { if (recipe) cookRecipeNow(recipe, { scale, choices, overrides }); },
    onFood: () => handleLogToFoodLog(),
  });
  const openCookMode = (setup?: Partial<CookModeSetup>) => useCookModeStore.getState().open({
    recipeId: route.params.recipeId,
    scale, choices, overrides,
    canLogFood: !!nutritionReading?.nutrition,
    ...setup,
  });
  /**
   * `openCookMode` (route.params) is CookingBar's
   * way back in — resetToRecipeDetail's second param, the
   * same stamped-and-compare handoff resetToGroceries's openFinish uses. A
   * request that arrives before `cookModeAvailable`/`simpleMode` are known to
   * allow the button at all is answered the same way the button itself
   * would be: nothing opens, and the stamp is still marked handled so it
   * doesn't fire again on the next render once those are known.
   */
  const openCookModeStamp = route.params.openCookMode;
  const [handledCookModeStamp, setHandledCookModeStamp] = useState<number | undefined>(undefined);
  // The page opens once the navigation that brought us here has settled: a
  // push issued while this screen's own push is still in flight is dropped.
  const [cookModeOpenPending, setCookModeOpenPending] = useState<Partial<CookModeSetup> | null>(null);
  useEffect(() => {
    if (!cookModeOpenPending) return;
    const handle = runAfterTransition(() => {
      setCookModeOpenPending(null);
      openCookMode(cookModeOpenPending);
    });
    return () => handle.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cookModeOpenPending]);
  useEffect(() => {
    if (openCookModeStamp === undefined || openCookModeStamp === handledCookModeStamp) return;
    setHandledCookModeStamp(openCookModeStamp);
    // CookingBar navigates with no scale, picks or replacements, and the
    // params change reseeded all three to their defaults. A request that names
    // none of them is a return to a cooking underway, so put back what it was
    // for. A planned meal's link names its own and keeps them.
    const saved = route.params.scale === undefined && route.params.choices === undefined
      && route.params.overrides === undefined ? savedCookSetup(route.params.recipeId) : null;
    if (saved) {
      setScale(saved.scale);
      setChoices(saved.choices);
      setOverrides(saved.overrides);
    }
    // The setup is named here rather than read from state: the reseed above has
    // been asked for but not yet committed, so state still holds the old values.
    if (cookModeAvailable && !featureHidden('cookMode', simpleMode)) {
      setCookModeOpenPending(saved ?? {
        scale: route.params.scale ?? 1,
        choices: route.params.choices ?? [],
        overrides: route.params.overrides ?? [],
      });
    }
  }, [openCookModeStamp, handledCookModeStamp, cookModeAvailable, simpleMode, route.params]);
  // Remembered only while cook mode is up, so the reseed above can't overwrite
  // it with the defaults before the return reads it back.
  useEffect(() => {
    if (cookModeVisible) saveCookSetup(route.params.recipeId, { scale, choices, overrides });
  }, [cookModeVisible, scale, choices, overrides, route.params.recipeId]);
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  // The footer is in the layout rather than floating, so the scroll-to-top
  // button (placed for a Fab) has to clear it by its measured height, which
  // moves with text size and the safe-area inset.
  const [footerHeight, setFooterHeight] = useState(0);
  const [componentPickerVisible, setComponentPickerVisible] = useState(false);
  // The blank being edited, 'new' for one being added, null while the sheet is closed.
  const [editingBlank, setEditingBlank] = useState<string | null>(null);
  const [choiceComponent, setChoiceComponent] = useState<ResolvedComponent | null>(null);
  // The catalog-match review sheet, and what it's scoped to: null means the
  // whole recipe (opened from the summary row), a list of ids means the lines
  // one paste just added (opened from its banner).
  const [matchSheetOpen, setMatchSheetOpen] = useState(false);
  const [matchScopeIds, setMatchScopeIds] = useState<readonly string[] | null>(null);
  const [nutritionSheetOpen, setNutritionSheetOpen] = useState(false);
  // Cooked weight's inline field, right here rather than only in Edit — same
  // collapse-to-value-until-tapped RecipeEditor's own field uses, just living
  // on the page it's a caption of. Draft holds the as-written grams
  // (recipe.cookedWeightG), never the scaled weightLine text below.
  const [cookedWeightOpen, setCookedWeightOpen] = useState(false);
  const [cookedWeightDraft, setCookedWeightDraft] = useState('');
  const weighIn = useWeighIn();
  const cookedWeightWidth = useMeasuredTextWidth();
  // The banner a multi-line paste leaves behind, or null once dismissed or
  // acted on. Session-only and deliberately not persisted: it reports on one
  // paste that just happened, and a banner still sitting there tomorrow would
  // be reporting on an edit nobody remembers making.
  const [pasteResult, setPasteResult] =
    useState<{ addedIds: string[]; added: number; unresolved: number } | null>(null);
  // Turns the list's own scroll off while a row is being dragged. Without it
  // the drag is silently dead — see the note on SortableList.onDragStateChange.
  const [dragging, setDragging] = useState(false);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>();
  // Bulk-selecting ingredients — same plain useRowSelection every non-task list
  // in the app reuses (Templates, Grocery), plus the ingredient-specific "Move
  // to Aisle" / delete actions below. Entered by swiping a row, same entry
  // point Grocery and the task lists use (#1378) — the row's own long press is
  // still free for reorder, since SortableList's responder stays inert until
  // `drag()` is actually called and doesn't compete with the swipe gesture.
  // A drag down the column of selection dots paints a run of lines (#2944's
  // treatment), through the PaintSelectionProvider around the scroll view.
  const {
    selectionMode,
    selectedIds,
    enterSelectionMode,
    toggleSelection,
    exitSelection,
    selectAll,
    deselectAll,
    painting,
    paintProps,
  } = useRowSelection();
  // The footer is unmounted while selecting, so it contributes nothing then.
  const scrollTop = useListScrollToTop(keyboardScroll, { footerHeight: selectionMode ? 0 : footerHeight });
  // The floating cook bar reads it to rest above the footer; zero while the footer is hidden, or
  // while another screen is on top of this one.
  const reportScreenFooter = useScreenFooterStore(s => s.report);
  const screenFocused = useIsFocused();
  useEffect(() => {
    if (!screenFocused) return;
    reportScreenFooter(selectionMode ? 0 : footerHeight);
    return () => reportScreenFooter(0);
  }, [screenFocused, selectionMode, footerHeight, reportScreenFooter]);

  // Both timers, wired up — the clock, the derivation and the store calls all
  // live in the hook now, because cook mode (#1695) keeps the cook timer on
  // screen too and a second copy of this is how the two would come to disagree
  // about what "running" means. Called above the "the row is gone" guard
  // below, which is why the hook tolerates an undefined recipe.
  const prepTimer = useRecipeTimer(recipe, 'Prep');
  const cookTimer = useRecipeTimer(recipe, 'Cook');
  // Takes an undefined recipe id for the same reason the two above take an
  // undefined recipe: this is called above the screen's own "the row is gone"
  // guard.
  const stepTimers = useStepTimers(recipe?.id);

  // Every hook below also has to run above the "row is gone" guard further
  // down, for the same reason the two timers and stepTimers above do: React
  // requires the same hooks in the same order on every render, and the guard
  // returns early on a render where recipe is undefined. Each one falls back
  // to an empty/default value when recipe is undefined, same as
  // components/shoppableCount/costEstimate above.

  // The ingredients alone, as the plain lines another app's paste box wants
  // — built here rather than at press time so the copy and share actions can
  // both gate themselves on it being non-empty (see shareText.ts).
  const ingredientsText = useMemo(
    () => (recipe ? buildIngredientsText(recipe, recipesById, { scale, unitSystem, weights: weightLookups }) : ''),
    [recipe, recipesById, scale, unitSystem, weightLookups]
  );

  const { copy: copyIngredients } = useCopyToClipboard();

  // The ingredients as the printable page's sections, through the same scale
  // and units the screen shows. Mounted on first use: an unopened sheet would
  // otherwise re-render with every change to this screen.
  const [printVisible, setPrintVisible] = useState(false);
  const [printMounted, setPrintMounted] = useState(false);
  const printRecipe = useMemo(
    () => (printMounted && recipe
      ? {
          name: recipe.name,
          servingsLine: servingsLineFor(recipe, scale),
          sections: buildIngredientSections(recipe, recipesById, { scale, unitSystem, weights: weightLookups }),
          unscaledNote: unscaledNoteFor(recipe, recipesById, scale),
        }
      : null),
    [printMounted, recipe, recipesById, scale, unitSystem, weightLookups]
  );

  // The ingredients list, plus one marker per heading it has — populated ones
  // where a row's section first differs from the row before it, and every
  // declared-but-empty one (Recipe.emptySections) trailing at the end. This is
  // what SortableList actually drags over: a heading is a row in this list,
  // not a caption inferred from a row's own label, which is what makes an
  // empty heading a real drop target and not just static text. See
  // sectionsFromMergedOrder for how a drag commit turns back into
  // per-ingredient `section` values.
  const mergedIngredientRows = useMemo(() => {
    const rows: MergedIngredientRow[] = [];
    if (!recipe) return rows;
    const resolvedById = new Map(components.map(r => [r.component.id, r]));
    let prevSection: string | null = null;
    for (const item of ingredientLayout(recipe)) {
      if (item.kind === 'component') {
        const resolved = resolvedById.get(item.component.id);
        if (!resolved) continue;
        // An unplaced part carries on under whatever heading is open, which is
        // where it is drawn (after the last line), so it opens no heading.
        const placement = componentPlacement(item.component);
        const section: string | null = placement ? placement.section : prevSection;
        if (section && section !== prevSection) {
          rows.push({ kind: 'heading', id: `heading:${section}`, name: section, empty: false });
        }
        if (section) prevSection = section;
        rows.push({ kind: 'component', id: item.component.id, resolved });
        continue;
      }
      const ing = item.ingredient;
      if (ing.section && ing.section !== prevSection) {
        rows.push({ kind: 'heading', id: `heading:${ing.section}`, name: ing.section, empty: false });
      }
      rows.push({ kind: 'ingredient', id: ing.id, ingredient: ing });
      prevSection = ing.section;
    }
    for (const name of recipe?.emptySections ?? []) {
      rows.push({ kind: 'heading', id: `heading:${name}`, name, empty: true });
    }
    return rows;
  }, [recipe, components]);

  // The row currently under the drag, by id — set from SortableList's
  // onHoverChange so an empty heading can light up as a live drop target the
  // same way row-shifting already signals a target among populated ones. Only
  // empty headings read it (see renderHeadingRow): a populated one already
  // gets that feedback for free from the rows around it visibly opening a gap.
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);

  // Every heading this recipe already has, real or declared — what "New
  // section" checks the typed name against so it can't redeclare one that
  // already exists.
  const allSections = useMemo(
    () => allSectionsOf(
      [
        ...(recipe?.ingredients ?? []),
        // A heading a placed part is under counts, or "New section" would
        // redeclare it and the picker would not offer it.
        ...(recipe?.components ?? []).map(c => ({ id: c.id, section: componentPlacement(c)?.section ?? null })),
      ],
      recipe?.emptySections ?? [],
    ),
    [recipe]
  );

  // The method, plus one marker per heading — the same merge ingredients get
  // above, for RecipeStep.section/Recipe.emptyStepSections instead. `number`
  // is stamped here rather than read off SortableList's own displayIndex,
  // because a heading occupies a slot in the merged list too: "Step 3" has to
  // count steps only, skipping the headings between them.
  const mergedStepRows = useMemo(() => {
    const rows: MergedStepRow[] = [];
    let prevSection: string | null = null;
    let number = 0;
    for (const step of recipe?.steps ?? []) {
      const section = step.section ?? null;
      if (section && section !== prevSection) {
        rows.push({ kind: 'heading', id: `heading:${section}`, name: section, empty: false });
      }
      number += 1;
      rows.push({ kind: 'step', id: step.id, step, number });
      prevSection = section;
    }
    for (const name of recipe?.emptyStepSections ?? []) {
      rows.push({ kind: 'heading', id: `heading:${name}`, name, empty: true });
    }
    return rows;
  }, [recipe]);

  const [hoveredStepRowId, setHoveredStepRowId] = useState<string | null>(null);

  const allStepSections = useMemo(
    () => allSectionsOf(
      (recipe?.steps ?? []).map(s => ({ id: s.id, section: s.section ?? null })),
      recipe?.emptyStepSections ?? []
    ),
    [recipe]
  );

  // The same display-only treatment for choice groups: the *first* row of each
  // group opens a heading, and is also the group's default (see
  // RecipeComponent.choiceGroup), so one pass over stored order answers both.
  // Unlike the ingredient sections above, a group's options need not be
  // adjacent — the heading opens at the first one and the rest keep their
  // places, because the list order is what the recipe reads like and reordering
  // it here would be editing the recipe to draw it.
  const choiceHeadersOf = (rows: readonly { id: string; choiceGroup: string | null }[]) => {
    const headers = new Map<string, string>();
    const defaults = new Set<string>();
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row.choiceGroup || seen.has(row.choiceGroup)) continue;
      seen.add(row.choiceGroup);
      headers.set(row.id, row.choiceGroup);
      defaults.add(row.id);
    }
    return { headers, defaults };
  };

  // Every label an ingredient carries — what makes a group "mixed" (see the
  // cross-type groups note in recipeComponents.ts). A component sharing one of
  // these is drawn right after that group's last ingredient (ingredientLayout)
  // instead of getting a header of its own.
  const ingredientChoiceLabels = useMemo(
    () => new Set((recipe?.ingredients ?? []).filter(i => i.choiceGroup).map(i => i.choiceGroup as string)),
    [recipe],
  );
  const ingredientGroups = useMemo(() => choiceHeadersOf(recipe?.ingredients ?? []), [recipe]);
  // A component's own header is suppressed for a label the ingredients already
  // claim — the ingredient row draws the shared "Choose one" header once (it
  // always sorts first, see resolveGroupWinners), and the paired component
  // renders folded in beneath it with just its "or corn tortillas" caption,
  // the same treatment any non-first option of a group already gets.
  const componentGroups = useMemo(() => {
    const raw = choiceHeadersOf(recipe?.components ?? []);
    for (const [id, label] of raw.headers) {
      if (ingredientChoiceLabels.has(label)) { raw.headers.delete(id); raw.defaults.delete(id); }
    }
    return raw;
  }, [recipe, ingredientChoiceLabels]);


  // The header above only opens at a group's *first* option, so on its own every
  // other option reads as an ordinary line — and a list you read as ordinary is
  // a list you buy all of. Each option carries its own "or manchego" instead.
  // One shared map across both lists (recipeAlternativeCaptions, not
  // alternativeCaptions called twice) so a label crossing them gets one
  // consistent caption on each side rather than each list only ever seeing
  // its own options.
  //
  // A group drawn as one unbroken run needs neither its "Choose one" header nor
  // those captions: a thin "or" between the options says it, and the bar down
  // the edge says they go together. A group split up by another row or a
  // heading keeps the header and the captions, since there nothing else says
  // what a line is an alternative to.
  const choiceRuns = useMemo(() => {
    const asGroupable = mergedIngredientRows.map(row =>
      row.kind === 'ingredient' ? { id: row.id, choiceGroup: row.ingredient.choiceGroup }
        : row.kind === 'component' ? { id: row.id, choiceGroup: row.resolved.component.choiceGroup }
        : { id: row.id, choiceGroup: null });
    const together = choiceOptionsShownTogether(asGroupable);
    // The options of a together group after its first: each opens with the "or".
    const orBefore = new Set<string>();
    asGroupable.forEach((row, i) => {
      if (together.has(row.id) && asGroupable[i - 1]?.choiceGroup === row.choiceGroup) orBefore.add(row.id);
    });
    // The last option of a together group: the bar stops there, so the row after
    // it needs air of its own rather than starting flush against the bar's end.
    const endsRun = new Set<string>();
    asGroupable.forEach((row, i) => {
      if (together.has(row.id) && asGroupable[i + 1]?.choiceGroup !== row.choiceGroup) endsRun.add(row.id);
    });
    return { together, orBefore, endsRun };
  }, [mergedIngredientRows]);
  const alternativeNotesById = useMemo(() => {
    if (!recipe) return new Map<string, string>();
    const notes = recipeAlternativeCaptions(recipe, recipesById);
    for (const id of choiceRuns.together) notes.delete(id);
    return notes;
  }, [recipe, recipesById, choiceRuns]);

  // Lines the app can see wanting to be two — "corn tortillas or flour
  // tortillas" — so the row can say so. Without this the suggestion existed
  // only inside RecipeIngredientSheet, which is to say only for someone who
  // already suspected it was there.
  //
  // A row already filed under a choice group is skipped: it sits under a
  // "choose one" header, so nudging it to become a choice reads as the app
  // not having noticed what the user just did. Which is also why this and the
  // "or manchego" caption above can never appear on the same row — one names
  // a choice that exists, the other offers to make one.
  const splittableCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ing of recipe?.ingredients ?? []) {
      if (ing.choiceGroup) continue;
      const parts = splitAlternativeNames(ing.name);
      if (parts) counts.set(ing.id, parts.length);
    }
    return counts;
  }, [recipe]);

  // Lines that are two things on one line, "salt and pepper". The sibling of
  // the either/or offer above and kept off the same rows (a line with an "or"
  // belongs to that one), and it is withheld when a part is already a line
  // elsewhere in the recipe, since accepting would be refused: an offer that
  // can't be taken is worse than none.
  const andSplitCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const ingredients = recipe?.ingredients ?? [];
    for (const ing of ingredients) {
      if (ing.choiceGroup || splitAlternativeNames(ing.name)) continue;
      const parts = splitIngredientAnd(ing);
      if (!parts) continue;
      const taken = new Set(ingredients.filter(o => o.id !== ing.id).map(o => o.nameKey));
      if (parts.some(part => taken.has(groceryNameKey(part.name)))) continue;
      counts.set(ing.id, parts.length);
    }
    return counts;
  }, [recipe]);

  // What each line resolves to in the grocery catalog — see
  // ingredientCatalogMatch.ts. `nameKey` has always been that bridge, but
  // nothing on this screen ever said whether a line had crossed it, so a line
  // one character or one leading word off read exactly like a line naming
  // something genuinely new.
  //
  // Keyed on the ingredients and the catalog together, because either moving
  // changes the answer: renaming a line relinks it, and so does the catalog
  // gaining the row it was looking for.
  const catalogMatches = useMemo(
    () => {
      const now = new Date();
      const ingredients = recipe?.ingredients ?? [];
      const matches = matchIngredientsToCatalog(ingredients.map(i => i.name), groceryItems, now);
      return new Map(ingredients.map((ing, i) => [ing.id, matches[i]]));
    },
    [recipe, groceryItems],
  );
  // What you already have that could stand in for a line, by ingredient id.
  // Built once per catalog change rather than per row: it indexes every
  // declared variety, which a per-row call would repeat.
  const standInNotes = useMemo(() => {
    const now = new Date();
    const index = varietyIndex(groceryItems);
    const notes = new Map<string, string>();
    for (const [id, match] of catalogMatches) {
      if (match.kind !== 'linked' || !match.item) continue;
      const note = onHandStandInsNote(match.item, groceryItems, itemSubs, itemProducts, now, index);
      if (note) notes.set(id, note);
    }
    return notes;
  }, [catalogMatches, groceryItems, itemSubs, itemProducts]);
  const catalogSummary = useMemo(
    () => catalogMatchSummary([...catalogMatches.values()]),
    [catalogMatches],
  );


  // The row can be gone while the screen is still mounted (deleted from the
  // editor), so this renders rather than crashing on the next read.
  if (!recipe) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <DetailHeader title="Recipe" onBack={handleBack} />
        <EmptyState
          icon="restaurant-outline"
          title="This recipe is gone"
          subtitle="It was deleted from another screen"
        />
      </View>
    );
  }

  const totalTimeMinutes = totalMinutes(recipe);

  const submitDraft = () => {
    const text = draft;
    if (!text.trim()) return;
    animateLayout();
    const section = sectionDraft.trim() || null;
    // A multi-line paste is the common way a recipe arrives, so one field
    // handles both — splitGroceryLines tells them apart.
    const isPaste = splitGroceryLines(text).length > 1;
    const before = new Set(recipe.ingredients.map(i => i.id));
    // The rows that will refuse a line, read before the write with the same
    // test the store's merge applies (ingredientDedupeKey), so the field can
    // name them. A refused add used to empty the field and buzz, which read
    // as the line having gone in somewhere (#2917).
    const candidates = isPaste
      ? ingredientsFromText(text, section)
      : [makeIngredient(text, section)].filter((i): i is NonNullable<typeof i> => i !== null);
    const blocked = candidates
      .map(candidate => duplicateIngredientIn(recipe.ingredients, candidate))
      .filter((row): row is NonNullable<typeof row> => row !== null);
    const added = isPaste
      ? addIngredientsFromText(recipe.id, text, section)
      : (addIngredient(recipe.id, text, section) ? 1 : 0);
    // Nothing went in: keep what was typed, so a second heading or a changed
    // prep is one edit away rather than a retype.
    if (added > 0) setDraft('');
    setAddNote(blockedIngredientNote(blocked, added));
    if (added > 0) haptics.tap();
    else haptics.warning();
    // Only a paste gets the banner. Adding one line at a time already shows
    // its own answer — the row appears with its badge (or without one) right
    // where you're looking — so a banner there would narrate what is already
    // on screen. A paste is the case where six rows land at once, several
    // scrolls of them, and nothing says which the app could place.
    //
    // Read back from the store rather than from `recipe`, which is this
    // render's closure and predates the write by a line.
    if (isPaste && added > 0) {
      const after = useRecipeStore.getState().recipes.find(r => r.id === recipe.id)?.ingredients ?? [];
      const addedIds = after.filter(i => !before.has(i.id)).map(i => i.id);
      const now = new Date();
      const unresolved = matchIngredientsToCatalog(
        after.filter(i => !before.has(i.id)).map(i => i.name), groceryItems, now
      ).filter(m => m.kind !== 'linked').length;
      animateLayout();
      setPasteResult(unresolved > 0 ? { addedIds, added, unresolved } : null);
    }
    // Keep the keyboard up so adding several ingredients in a row doesn't
    // need a re-tap of the field each time — see the chain-step add input
    // in TaskEditor for the same pattern. The short delay lets the field's
    // own submit-triggered blur settle before we pull focus back.
    setTimeout(() => {
      draftInputRef.current?.focus();
    }, 50);
  };

  // ==== actions: add to list, share, plan, edit an ingredient ====
  // Cooked weight commits as it's typed (on blur), the way the step timer/note
  // fields below do; the Save button just commits and closes the row. setCookedWeight does the clamping
  // (see clampCookedWeight), so a stray non-numeric draft just clears it.
  const openCookedWeight = () => {
    haptics.tap();
    animateLayout();
    setCookedWeightDraft(recipe.cookedWeightG === null ? '' : String(recipe.cookedWeightG));
    weighIn.clear();
    setCookedWeightOpen(true);
  };

  const commitCookedWeight = () => {
    const trimmed = cookedWeightDraft.trim();
    if (weighIn.picked.length > 0) {
      // What the scale read, pot and all. A reading lighter than the pot is
      // left in the field with its reason showing rather than saved.
      const net = trimmed ? weighIn.convert(trimmed) : null;
      if (!net || !net.ok) return;
      setCookedWeight(recipe.id, net.grams);
      setCookedWeightDraft(String(net.grams));
      weighIn.clear();
      return;
    }
    const kept = clampCookedWeight(trimmed ? Number(trimmed.replace(',', '.')) : null);
    setCookedWeight(recipe.id, kept);
    // The row stays open after a blur, so it shows what the store kept (rounded,
    // held to its range, or cleared) rather than what was typed.
    setCookedWeightDraft(kept === null ? '' : String(kept));
  };

  // Save is the same commit as leaving the row. It is off only for a scale
  // reading lighter than the cookware picked, whose reason is showing instead.
  const weightNet = weighIn.picked.length > 0 && cookedWeightDraft.trim() ? weighIn.convert(cookedWeightDraft.trim()) : null;
  const weightSaveable = weighIn.picked.length === 0 || (weightNet !== null && weightNet.ok);

  const closeCookedWeight = () => {
    commitCookedWeight();
    animateLayout();
    setCookedWeightOpen(false);
    weighIn.clear();
  };

  const addToList = () => {
    if (shoppableCount === 0) return;
    haptics.tap();
    setAddToListVisible(true);
  };

  // The bridge from an ad-hoc shop to the one place a scale actually lasts.
  // `scale` above is deliberately screen state — reopening this recipe later
  // starts over at 1× — so a half-batch shopped for here and cooked from a
  // fresh visit has nothing telling Cook Mode it was ever anything but
  // as-written. Planning the meal is the existing, already-round-tripping fix
  // (MealPlanEntry.recipeScale), so this just opens the same day/slot picker
  // the footer's own "Plan" button does, with the scale and picks just shopped
  // for riding along into whichever night gets picked. Only worth offering at all
  // when the shop wasn't as-written — 1× already matches Cook Mode's own
  // default, and PlanMealSheet's own "any day" chips are the same picker
  // either way, not a narrower "tonight only" shortcut.
  const offerPlanForScaledShop = (shoppedScale: number, shoppedChoices: string[]) => {
    if (shoppedScale === 1) return;
    setShoppedSetup({ scale: shoppedScale, choices: shoppedChoices });
    setPlanVisible(true);
  };
  const planSetup: RecipeSetup = { scale, choices, overrides, ...shoppedSetup };

  const confirmRemoveComponent = (resolved: ResolvedComponent) => {
    animateLayout();
    removeComponent(recipe.id, resolved.component.id);
    haptics.tap();
  };

  const confirmRemove = (ingredient: RecipeIngredient) => {
    animateLayout();
    removeIngredient(recipe.id, ingredient.id);
    haptics.tap();
  };

  // No confirm alert, matching confirmRemove above: the UndoBar offers the rows
  // back (`offerRemovalUndo` in useRecipeStore).
  const handleBulkRemoveIngredients = () => {
    animateLayout();
    bulkRemoveIngredients(recipe.id, Array.from(selectedIds));
    haptics.tap();
    exitSelection();
  };

  const handleBulkSetAisle = (aisle: string | null) => {
    if (!aisle) return;
    animateLayout();
    bulkSetIngredientAisle(recipe.id, Array.from(selectedIds), aisle);
    exitSelection();
  };

  const submitPrepDraft = () => {
    if (!prepDraft.trim()) return;
    animateLayout();
    const added = addPrepTask(recipe.id, prepDraft);
    setPrepDraft('');
    if (added) haptics.tap();
    else haptics.warning();
  };

  const confirmRemovePrepTask = (prepTask: RecipePrepTask) => {
    animateLayout();
    removePrepTask(recipe.id, prepTask.id);
    haptics.tap();
  };

  // The "…" menu. Edit leads because that is what the button did before it
  // became a menu; the rest are the controls that used to sit in the header
  // and above the ingredients. Each is left out when it has nothing to act on.
  const handleMoreMenu = (e: GestureResponderEvent) => {
    haptics.tap();
    actionMenu.open({
      title: recipe.name,
      anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY },
      actions: [
        { key: 'edit', label: 'Edit recipe', icon: 'create-outline', onPress: () => setEditorVisible(true) },
        { key: 'share', label: 'Share recipe', icon: 'share-outline', onPress: handleShare },
        ...(ingredientsText
          ? [
              { key: 'copy', label: 'Copy ingredients', icon: 'copy-outline', onPress: () => copyIngredients(ingredientsText) } as const,
              { key: 'shareIngredients', label: 'Share ingredients only', icon: 'share-outline', onPress: handleShareIngredients } as const,
              { key: 'printIngredients', label: 'Print ingredients', icon: 'print-outline', onPress: () => { setPrintMounted(true); setPrintVisible(true); } } as const,
            ]
          : []),
        ...(recipe.sourceUrl
          ? [{ key: 'source', label: 'Open original recipe', icon: 'open-outline', onPress: handleOpenSourceUrl } as const]
          : []),
        ...(recipeImportRoute !== 'unavailable'
          ? [{ key: 'extract', label: 'Fill in from a pasted recipe', icon: 'sparkles-outline', onPress: () => setExtractVisible(true) } as const]
          : []),
      ],
    });
  };

  const handleShareIngredients = () => {
    if (!ingredientsText) return;
    haptics.tap();
    void shareContent({ message: ingredientsText });
  };

  // Renders through the same scale and unit system the screen is showing,
  // so what gets sent matches what's on screen rather than the recipe's raw
  // numbers — see shareText.ts. Backing out of the share sheet is not an
  // error; `shareContent` only speaks up when the sheet couldn't open.
  const handleShare = () => {
    haptics.tap();
    const message = buildRecipeShareText(recipe, recipesById, { scale, unitSystem, weights: weightLookups });
    void shareContent({ message });
  };

  // Raises the same "how much did you have" prompt a finished meal-plan
  // dinner does (LogMealPrompt, mounted globally) — reusing it rather than a
  // bespoke sheet is what gets the weight-vs-servings choice, the refusal
  // when nutrition can't be computed, and the actual food-log write for
  // free. There's no meal-plan entry behind this, so mealPlanEntryId is
  // null: nothing here is "cooked" or "missed", it's just a dish someone
  // wants logged from the page they're looking at.
  // "Made it" in the header. Log as cooked is the cooking half:
  // leftovers, pantry ticks and restock, the same post-cook sheet a planned
  // meal's "Mark cooked" raises (CookRecap, mounted globally), and it needs no
  // nutrition figures. Add to food log is gated on nutrition actually being
  // computable (the read showNutritionRow uses): without it LogMealPrompt
  // would open only to clear itself with nothing to show. Always a menu, even
  // with one option, because the menu is where each verb says what it will
  // ask, and Log as cooked moves `lastCookedAt`, which steers suggestions for
  // weeks: a stray tap on the header shouldn't be enough.
  const handleMadeIt = () => {
    haptics.tap();
    const canLogFood = !!nutritionReading?.nutrition;
    actionMenu.open({
      title: `Log ${recipe.name}`,
      // The rating comes with the food log, not with cooking, and only for a
      // recipe with none yet: see LogMealPrompt.
      message: canLogFood
        ? `Log as cooked asks about any leftovers and the ingredients you used up. Add to food log records what you ate${recipe.vote === null ? ' and asks how it was' : ''}.`
        : 'Log as cooked asks about any leftovers and the ingredients you used up.',
      actions: [
        { key: 'cooked', label: 'Log as cooked', icon: 'restaurant-outline', onPress: () => cookRecipeNow(recipe, { scale, choices, overrides }) },
        ...(canLogFood ? [{ key: 'food', label: 'Add to food log', icon: 'nutrition-outline', onPress: handleLogToFoodLog } as const] : []),
      ],
    });
  };

  // The header thumb. It used to toggle Loved only, so Liked it and Never again
  // could be set only from the log prompt and the editor. The menu offers
  // all four, and the icon below shows which one is set.
  const handleRate = () => {
    haptics.tap();
    const choose = (vote: RecipeVote | null) => () => setVote(recipe.id, vote);
    actionMenu.open({
      title: `Rate ${recipe.name}`,
      message: recipe.vote ? `Currently: ${RECIPE_VOTE_LABELS[recipe.vote]}.` : 'Whether you’d cook this again. Also used to sort the recipe box.',
      actions: [
        { key: 'loved', label: RECIPE_VOTE_LABELS.loved, icon: 'thumbs-up', onPress: choose('loved') },
        { key: 'liked', label: RECIPE_VOTE_LABELS.liked, icon: 'thumbs-up-outline', onPress: choose('liked') },
        { key: 'none', label: 'No opinion', icon: 'remove-circle-outline', onPress: choose(null) },
        { key: 'never', label: RECIPE_VOTE_LABELS.never, icon: 'thumbs-down-outline', onPress: choose('never') },
      ],
    });
  };

  const handleLogToFoodLog = () => {
    haptics.tap();
    const dayKey = dayKeyOf(getCurrentDayStart());
    // Today's planned entry for this dish, when there is exactly one nobody
    // has logged yet: its meal and its link, so the plan reads as logged and
    // the Eat step doesn't offer it again. Read when tapped rather than
    // subscribed to, since it only matters at this moment.
    const planned = plannedEntryForRecipe(
      useMealPlanStore.getState().entriesForDayLive(dayKey),
      useFoodLogStore.getState().recentEntries(dayKey, dayKey),
      recipe.id,
    );
    setPendingMealLog({
      label: recipe.name,
      slot: planned?.slot ?? null,
      dayKey,
      recipeId: recipe.id,
      mealPlanEntryId: planned?.id ?? null,
      scale,
      choices,
      overrides,
      grams: null,
      // Somebody tapped to log this, rather than the app offering it.
      asked: true,
    });
  };

  // Skip Linking.canOpenURL — recipe links are always http(s) (see the same
  // call in TaskItem's handleOpenLink).
  const handleOpenSourceUrl = async () => {
    if (!recipe.sourceUrl) return;
    haptics.tap();
    await openExternalUrl(recipe.sourceUrl, 'link');
  };

  // The step being edited, resolved live so its timer control reads the store
  // rather than a copy of it — the length is written through on every press,
  // the same way every other picker in this screen writes.
  const editingStep = editingStepId === null ? null : recipe.steps.find(s => s.id === editingStepId) ?? null;
  // The rows a step can be tied to: this recipe's own either/or options, in
  // list order, ingredient lines before component links (the order the
  // resolver tries them in).
  const stepOptionRows = [
    ...recipe.ingredients.filter(row => row.choiceGroup),
    ...recipe.components.filter(row => row.choiceGroup),
  ] as { id: string; name: string; choiceGroup: string }[];
  const editingStepParsed = editingStep === null ? null : parseStepDurations(editingStep.text)[0] ?? null;

  /** Writes the note draft onto the step being edited. No-ops when unchanged. */
  const commitStepNote = () => {
    if (editingStepId === null) return;
    setStepNote(recipe.id, editingStepId, noteDraft);
  };

  const submitStepDraft = () => {
    const draft = stepDraftRef.current;
    if (!draft.trim()) { haptics.warning(); return; }
    animateLayout();
    if (editingStepId) {
      updateStep(recipe.id, editingStepId, draft);
      // Before the id goes: Save closes the editor, and a note typed but not
      // yet blurred is part of what was being saved.
      commitStepNote();
      setEditingStepId(null);
      setNoteDraft('');
      haptics.tap();
    } else {
      // A pasted method becomes one step per line (or per paragraph), the way
      // the ingredient field already splits a pasted list: in one step it was
      // a single wall of text that cook mode then showed as one screen. Same
      // splitter cook mode uses for a recipe's notes, so its two rules (blank
      // lines win, and no line break means one step) hold here too. Editing
      // an existing step never splits: that is a correction to one step.
      const section = stepSectionDraft.trim() || null;
      const parts = stepsFromNotes(draft);
      const added = parts.length > 1
        ? parts.filter(part => addStep(recipe.id, part, section)).length
        : (addStep(recipe.id, draft, section) ? 1 : 0);
      if (added > 0) haptics.tap();
      else haptics.warning();
    }
    setStepDraft('');
  };

  const beginEditStep = (step: RecipeStep) => {
    haptics.tap();
    setEditingStepId(step.id);
    setStepDraft(step.text);
    setNoteDraft(step.note ?? '');
    stepInputRef.current?.focus();
  };

  const cancelEditStep = () => {
    haptics.tap();
    setEditingStepId(null);
    setStepDraft('');
    setNoteDraft('');
  };

  const confirmRemoveStep = (step: RecipeStep) => {
    animateLayout();
    // Editing the very step being deleted would otherwise leave the field
    // pointed at an id that no longer resolves.
    if (editingStepId === step.id) { setEditingStepId(null); setStepDraft(''); setNoteDraft(''); }
    removeStep(recipe.id, step.id);
    haptics.tap();
  };

  // iOS only prompts once, so a
  // second tap on either button needs an alert naming the permission or does
  // nothing visible.
  const pickImage = async (source: RecipePhotoSource) => {
    setPickingImage(true);
    try {
      // The menu this was chosen from is still leaving; the system picker
      // can't present until it has.
      await afterSheetsDismissed();
      const result = await pickRecipeImage(source);
      if (result.status === 'ok') {
        haptics.success();
        setImage(recipe.id, result.image.uri);
      } else if (result.status === 'denied') {
        const what = source === 'camera' ? 'the camera' : 'your photos';
        Alert.alert(
          `dundundun can’t reach ${what}`,
          result.canAskAgain
            ? `Allow access to ${what} to attach a photo to this recipe.`
            : `Turn on access to ${what} in Settings to attach a photo to this recipe.`,
          result.canAskAgain
            ? [{ text: 'OK' }]
            : [
                { text: 'Not now', style: 'cancel' },
                { text: 'Open Settings', onPress: () => Linking.openSettings() },
              ],
        );
      } else if (result.status === 'failed') {
        Alert.alert('Couldn’t attach photo', result.message);
      }
      // 'canceled' is a deliberate no-op — they changed their mind.
    } finally {
      setPickingImage(false);
    }
  };

  const openImagePicker = () => {
    if (pickingImage) return;
    haptics.tap();
    const actions: ActionMenuAction[] = [
      { key: 'camera', label: 'Take photo', icon: 'camera-outline', onPress: () => pickImage('camera') },
      { key: 'library', label: 'Choose from library', icon: 'images-outline', onPress: () => pickImage('library') },
      { key: 'paste', label: 'Paste image', icon: 'clipboard-outline', onPress: () => pickImage('clipboard') },
    ];
    if (recipe.imagePath) {
      actions.push({ key: 'remove', label: 'Remove photo', icon: 'trash-outline', destructive: true, onPress: () => setImage(recipe.id, null) });
    }
    actionMenu.open({ title: 'Recipe photo', actions });
  };
  // The row currently under the drag, by id — set from SortableList's
  // onHoverChange so an empty heading can light up as a live drop target the
  // same way row-shifting already signals a target among populated ones. Only
  // empty headings read it (see renderHeadingRow): a populated one already
  // gets that feedback for free from the rows around it visibly opening a gap.
  const handleIngredientHoverChange = (index: number | null) => {
    setHoveredRowId(index === null ? null : mergedIngredientRows[index]?.id ?? null);
  };

  // Same hover tracking, for the merged step list's own empty headings.
  const handleStepHoverChange = (index: number | null) => {
    setHoveredStepRowId(index === null ? null : mergedStepRows[index]?.id ?? null);
  };

  // Persisted on the ingredient itself (dismissedCatalogSuggestion /
  // dismissedSplitSuggestion), not session state — a "not now" here used to
  // reset the moment the screen unmounted, which made the pill feel
  // impossible to turn off (#2246). Keyed on what the pill was offering
  // rather than a boolean, so it clears itself the moment that offer changes
  // (a rename, a different catalog match) rather than hiding a pill that's
  // now suggesting something new.
  const dismissMatchPill = (ingredientId: string, suggestedName: string) => {
    haptics.tap();
    animateLayout();
    updateIngredient(recipe.id, ingredientId, { dismissedCatalogSuggestion: suggestedName });
  };
  const dismissSplitPill = (ingredientId: string, name: string) => {
    haptics.tap();
    animateLayout();
    updateIngredient(recipe.id, ingredientId, { dismissedSplitSuggestion: name });
  };

  const renderIngredient = (
    ingredient: RecipeIngredient,
    _index: number,
    drag: () => void,
    isDragging: boolean,
  ) => {
    const selected = selectedIds.has(ingredient.id);
    // Shared by the swipe and the iPhone Mirroring button.
    const swipeSelect = {
      onSelect: () => enterSelectionMode(ingredient.id),
      accessibilityLabel: `Select ${ingredient.name}`,
    };
    // Tinted only where the number on screen is genuinely not what the recipe
    // says, so the pills that did change are findable at a glance and the ones
    // rule 3 passed through are visibly untouched. A converted pill earns the
    // same tint for the same reason — scaled or converted, it's the app's
    // number rather than the recipe's.
    // Scaled first, then converted: the multiplication is exact and the
    // conversion rounds, so rounding last is the only order that doesn't
    // compound.
    //
    // The standing swap runs first, on the line as the recipe wrote it: its
    // ratio is stated per the recipe's own unit, so handing it an already
    // multiplied amount would convert something the recipe never said. What
    // the row then scales and converts is the swapped line — and everything
    // else about the row (edit, remove, reorder) still uses `ingredient`, the
    // recipe's own, which is what keeps the swap read-only.
    const swapped = applyStandingSwap(ingredient, standingSwaps);
    const line = swapped.ingredient;
    const swapNote = swapped.swappedFrom ? describeStandingSwap(swapped.swappedFrom) : null;
    // Only for a line the app is reading as written: a swapped line has
    // already been answered by the swap.
    const standInNote = swapNote ? null : standInNotes.get(ingredient.id) ?? null;
    const scaledResult = scaleQuantity(line.quantity, scale);
    const convertedResult = convertScaledQuantity(scaledResult, unitSystem);
    const scaledQuantity = showContainerCount(convertedResult.text);
    // What the line weighs, when its food's own portion table can say — for
    // cooking by the scale. Read off the scaled line before conversion, since
    // a converted amount is already rounded, and off the swapped line's name,
    // since that's the food actually going in.
    const weightText = ingredientWeightText(line, scaledResult.exact ?? scaledResult.text, weightLookups, unitSystem);
    const scaledHere = scaledResult.scaled
      || convertedResult.converted
      // A ratio'd swap is the app's number too — the same tint, for the same
      // reason a converted one earns it.
      || line.quantity !== ingredient.quantity;
    // A line can open both: the section it belongs to (now its own row in the
    // merged list, not rendered here — see renderHeadingRow), then the either/or
    // slot it fills within that section.
    const choiceHeader = ingredientGroups.headers.get(ingredient.id);
    const choiceGroup = ingredient.choiceGroup;
    const isChoiceDefault = ingredientGroups.defaults.has(ingredient.id);
    const alternativeNote = alternativeNotesById.get(ingredient.id);
    // Says why a pan-cooked oil adds less to the nutrition total than it is
    // written for, on the line itself (panOil.ts). Read off the line as written,
    // not the swapped one, since the toggle belongs to the recipe's own row.
    const fat = fatCooking(ingredient, recipe?.steps ?? []);
    const panNote = fat && fat.share < 1
      ? `${fat.method === 'deep' ? 'deep fried' : 'cooked in the pan'}, ${Math.round(fat.share * 100)}% counted`
      : null;
    // The raw detection, used for the mutual-exclusion check below regardless
    // of whether its own pill is currently dismissed — dismissing "split into
    // two" shouldn't hand the row over to a catalog suggestion it was never
    // going to show.
    const splittableInto = splittableCounts.get(ingredient.id);
    const splitInto = splittableInto && ingredient.dismissedSplitSuggestion !== ingredient.name
      ? splittableInto
      : undefined;
    // Only a line with something to act on gets a badge: an exact match is the
    // healthy common case and a line naming something genuinely new is the
    // other one, so marking either would put a glyph on most rows to say
    // "nothing to do here". The count above the list is where a well-matched
    // recipe says so instead.
    //
    // Suppressed while a split is offered, the same mutual exclusion the
    // split pill and the "or manchego" caption already keep: "this line wants
    // to be two" comes first, and each half gets matched on its own once it
    // is. Two competing offers on one row is a row nobody reads.
    const catalogMatch = catalogMatches.get(ingredient.id);
    const andSplittable = andSplitCounts.get(ingredient.id);
    const andInto = andSplittable && ingredient.dismissedSplitSuggestion !== ingredient.name
      ? andSplittable
      : undefined;
    const catalogSuggestion = !splittableInto && !andSplittable && catalogMatch?.kind === 'suggested'
      && catalogMatch.suggestedName !== ingredient.dismissedCatalogSuggestion
      ? catalogMatch
      : null;
    // A long amount ("1/2 cup (4 ounces or 115 grams)") would claim the row's
    // width ahead of the name and notes, so it drops under them instead.
    const stackQty = scaledQuantity.length > STACKED_QTY_LENGTH;
    const qtyGroup = !!scaledQuantity && (
    <View style={[styles.qtyGroup, stackQty && styles.qtyGroupStacked]}>
      <View style={[styles.qtyPill, scaledHere && styles.qtyPillScaled]}>
        <Text
          style={[styles.qtyText, scaledHere && styles.qtyTextScaled]}
          numberOfLines={1}
        >
          {scaledQuantity}
        </Text>
      </View>
      {/* Beside the pill rather than inside it: the pill is the
          recipe's amount (or the app's conversion of it), and this is
          a second measurement of the same thing. Only present when
          the food's own portion table can say it. */}
      {!!weightText && (
        <Text style={styles.qtyWeight} numberOfLines={1}>{weightText}</Text>
      )}
    </View>
    );
    return (
      <View style={choiceRuns.endsRun.has(ingredient.id) ? styles.choiceRunEnd : undefined}>
        {/* Its own treatment, deliberately not the section heading's. The two
            said entirely different things — "these belong to the frosting"
            versus "buy exactly one of these" — in identical uppercase grey,
            which is most of why a choice group read as another section that
            had somehow acquired a suffix. A tinted inline label with the same
            branch glyph the split suggestion uses reads as a rule about the
            rows under it. */}
        {choiceRuns.orBefore.has(ingredient.id) && (
          <View style={styles.choiceOr} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.choiceOrLine} />
            <Text style={styles.choiceOrText}>or</Text>
            <View style={styles.choiceOrLine} />
          </View>
        )}
        {!!choiceHeader && !choiceRuns.together.has(ingredient.id) && (
          <View style={styles.choiceHeader}>
            <Ionicons name="git-branch-outline" size={iconSize.xs} color={colors.accent} />
            <Text style={styles.choiceHeaderText} numberOfLines={1}>
              Choose one
            </Text>
          </View>
        )}
        {/* Same entry point Grocery and the task lists use: swipe left to enter
            bulk selection with this ingredient pre-selected. Stays mounted
            through the selectionMode toggle (enabled turns the gesture off
            without unmounting it — see SwipeableRow's own doc comment on why
            that matters) and coexists with the row's long-press-to-reorder
            drag, since SortableList's own responder stays inert until drag()
            is actually called. */}
        <SwipeableRow
          enabled={!selectionMode && !isDragging}
          selectAction={swipeSelect}
        >
        {/* Registered with the screen's PaintSelectionProvider so a drag down
            the column of dots picks up this line. Not SortableList's floating
            copy (`isDragging`), which would claim this line's id and evict it
            on unmount. */}
        <PaintSelectionRow rowId={isDragging ? null : ingredient.id}>
        <TouchableOpacity
          style={[
            styles.ingredient,
            isDragging && styles.ingredientDragging,
            selectionMode && selected && styles.ingredientSelected,
            // Every option of a group, not just the first: the header only
            // opens at the top of one, so without this the second and third
            // options read as ordinary lines you buy as well.
            !!choiceGroup && styles.ingredientChoice,
          ]}
          activeOpacity={interaction.activeOpacity}
          onPress={() => {
            if (selectionMode) { toggleSelection(ingredient.id); return; }
            haptics.tap();
            setEditingIngredient(ingredient);
          }}
          onLongPress={selectionMode ? undefined : drag}
          delayLongPress={interaction.delayLongPress}
          accessibilityRole={selectionMode ? 'checkbox' : 'button'}
          accessibilityState={selectionMode ? { checked: selected } : undefined}
          accessibilityLabel={
            [ingredient.section, line.name, swapNote, standInNote, scaledQuantity,
             weightText && `about ${weightText.slice(1)}`, ingredient.prep,
             ingredient.purpose && `for ${ingredient.purpose}`,
             ingredient.optional && 'optional',
             choiceGroup && (isChoiceDefault ? `usual choice for ${choiceGroup}` : `alternative for ${choiceGroup}`)]
              .filter(Boolean).join(', ')
          }
          accessibilityHint={selectionMode ? undefined : 'Opens it to edit. Long press to reorder.'}
        >
          {/* Selection is the SelectionDot at the row's other end, where the
              remove × was, the split every other selectable list makes
              (#2944). A check leading the line read as an ingredient ticked
              off, and pushed every name sideways. */}
          <View style={styles.ingredientText}>
            <Text style={styles.ingredientName}>{line.name}</Text>
            {/* Directly under the name it replaced, in the same tint the
                quantity pill uses when the number isn't the recipe's: a
                swapped line has to be legible as the app's substitution
                rather than as what the recipe says. */}
            {!!swapNote && (
              <Text style={styles.swapNote} numberOfLines={1}>{swapNote}</Text>
            )}
            {!!standInNote && (
              <Text style={styles.alternativeNote} numberOfLines={1}>{standInNote}</Text>
            )}
            {(!!ingredient.prep || !!ingredient.purpose || !!ingredient.optional || !!panNote) && (
              <FactLines
                style={styles.ingredientPrep}
                numberOfLines={3}
                facts={factLines([ingredient.prep, ingredient.purpose && `for ${ingredient.purpose}`, ingredient.optional && 'optional', panNote])}
              />
            )}
            {!!alternativeNote && (
              <Text style={styles.alternativeNote} numberOfLines={1}>{alternativeNote}</Text>
            )}
            {/* A signpost, not a second place to accept: it opens the same
                sheet the suggestion has always lived in — hence the ellipsis
                — so the split is confirmed against the actual parts in
                exactly one place, the way removing a component stays a
                Components-section action. Hidden while selecting, like the
                remove ×, since the row's press means something else then. */}
            {!!splitInto && !selectionMode && (
              <View style={styles.splitPill}>
                <PressableScale
                  style={styles.splitPillTap}
                  haptic
                  onPress={() => setEditingIngredient(ingredient)}
                  accessibilityLabel={`Split ${ingredient.name} into alternatives`}
                  accessibilityHint="Shows the suggested split"
                >
                  <Ionicons name="git-branch-outline" size={iconSize.xs} color={colors.accent} />
                  <Text style={styles.splitPillText}>Split into {splitInto}…</Text>
                </PressableScale>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => dismissSplitPill(ingredient.id, ingredient.name)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Dismiss the split suggestion for ${ingredient.name}`}
                  accessibilityHint="Leaves the line as it is"
                >
                  <Ionicons name="close" size={iconSize.xs} color={colors.textTertiary} />
                </HoverTouchable>
              </View>
            )}
            {/* The "and" form of the signpost above, and the same pill: it opens
                the sheet where the two lines are confirmed against their actual
                parts. Its own glyph, because these are two things to buy and
                the branch glyph says "pick one". */}
            {!!andInto && !splitInto && !selectionMode && (
              <View style={styles.splitPill}>
                <PressableScale
                  style={styles.splitPillTap}
                  haptic
                  onPress={() => setEditingIngredient(ingredient)}
                  accessibilityLabel={`Split ${ingredient.name} into ${andInto} lines`}
                  accessibilityHint="Shows the suggested split"
                >
                  <Ionicons name="copy-outline" size={iconSize.xs} color={colors.accent} />
                  <Text style={styles.splitPillText}>Split into {andInto} lines…</Text>
                </PressableScale>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => dismissSplitPill(ingredient.id, ingredient.name)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Dismiss the split suggestion for ${ingredient.name}`}
                  accessibilityHint="Leaves the line as it is"
                >
                  <Ionicons name="close" size={iconSize.xs} color={colors.textTertiary} />
                </HoverTouchable>
              </View>
            )}
            {/* The same signpost the split pill is, for the same reason: it
                names what it would link to, and opens the sheet where the
                link is confirmed rather than being a second place to accept.
                Naming the target is the whole point — an abstract glyph makes
                you tap to find out what it even found. */}
            {!!catalogSuggestion && !selectionMode && (
              <View style={styles.matchPill}>
                <PressableScale
                  style={styles.matchPillTap}
                  haptic
                  onPress={() => setEditingIngredient(ingredient)}
                  accessibilityLabel={
                    `Did you mean ${catalogSuggestion.suggestedName}? It’s in your grocery catalog.`
                  }
                  accessibilityHint="Shows the suggested match"
                >
                  <Ionicons name="basket-outline" size={iconSize.xs} color={colors.accent} />
                  <Text style={styles.matchPillText} numberOfLines={1}>
                    {catalogSuggestion.suggestedName}?
                  </Text>
                </PressableScale>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => {
                    if (catalogSuggestion.suggestedName) {
                      dismissMatchPill(ingredient.id, catalogSuggestion.suggestedName);
                    }
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={
                    `Dismiss the suggestion to link ${ingredient.name} to ${catalogSuggestion.suggestedName}`
                  }
                  accessibilityHint="Leaves the line as it is"
                >
                  <Ionicons name="close" size={iconSize.xs} color={colors.textTertiary} />
                </HoverTouchable>
              </View>
            )}
            {stackQty && qtyGroup}
          </View>
          {!stackQty && qtyGroup}
          {!selectionMode && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={() => confirmRemove(ingredient)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${ingredient.name}`}
            >
              <Ionicons name="close" size={iconSize.sm} color={colors.textTertiary} />
            </HoverTouchable>
          )}
          <SwipeActionButtons enabled={!selectionMode && !isDragging} selectAction={swipeSelect} />
          {/* In the slot the × gives up while selecting, so nothing moves
              aside for it. On every line, picked or not: the empty rings are
              what say selection is on. */}
          {selectionMode && (
            <SelectionDot selected={selected} onPress={() => toggleSelection(ingredient.id)} />
          )}
        </TouchableOpacity>
        </PaintSelectionRow>
        </SwipeableRow>
      </View>
    );
  };

  // A heading row in the merged list — populated (plain caption, matching
  // what used to render inline above an ingredient row) or declared-empty
  // (Recipe.emptySections: a real drop target, so it's a whole row rather than
  // a caption, with a hover-lit state and its own remove). Neither wires up
  // `drag`: a heading doesn't move by being picked up, only ingredients do.
  // ==== row renderers ====
  const renderHeadingRow = (row: Extract<MergedIngredientRow, { kind: 'heading' }>, isFirst: boolean) => {
    if (!row.empty) {
      return (
        <View style={styles.ingredientSectionHeaderWrap}>
          {!isFirst && <View style={styles.ingredientSectionDivider} />}
          <Text style={styles.ingredientSectionHeader}>{row.name}</Text>
        </View>
      );
    }
    const isTarget = hoveredRowId === row.id;
    return (
      <View style={[styles.emptySectionRow, isTarget && styles.emptySectionRowTarget]}>
        <TouchableOpacity
          style={styles.emptySectionBody}
          activeOpacity={interaction.activeOpacity}
          onPress={() => {
            haptics.tap();
            setSectionDraft(row.name);
            draftInputRef.current?.focus();
          }}
          accessibilityRole="button"
          accessibilityLabel={`${row.name}, no ingredients yet`}
          accessibilityHint="Starts adding ingredients under this heading, or drag an ingredient here"
        >
          <Text style={[styles.emptySectionTitle, isTarget && styles.emptySectionTitleTarget]}>
            {row.name}
          </Text>
          <Text style={[styles.emptySectionHint, isTarget && styles.emptySectionHintTarget]}>
            {isTarget ? 'Drop here' : 'Drag an ingredient here'}
          </Text>
        </TouchableOpacity>
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); animateLayout(); removeEmptySection(recipe.id, row.name); }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${row.name} heading`}
        >
          <Ionicons name="close" size={iconSize.sm} color={isTarget ? colors.accent : colors.textTertiary} />
        </HoverTouchable>
      </View>
    );
  };

  const renderMergedRow: SortableRenderItem<MergedIngredientRow> = (row, displayIndex, drag, isDragging) => {
    if (row.kind === 'heading') return renderHeadingRow(row, displayIndex === 0);
    if (row.kind === 'component') return renderComponent(row.resolved, true, { drag, isDragging });
    return renderIngredient(row.ingredient, displayIndex, drag, isDragging);
  };

  // A drag commit hands back the whole merged order; sectionsFromMergedOrder
  // is the one-pass walk that turns "which heading marker precedes this row"
  // into per-ingredient sections, and reorderIngredients applies both the new
  // order and those sections in a single write.
  const handleMergedReorder = (rows: MergedIngredientRow[]) => {
    const entries: SectionListEntry[] = rows.map(row =>
      row.kind === 'heading' ? { kind: 'heading', name: row.name } : { kind: 'row', id: row.id }
    );
    const sectionById = sectionsFromMergedOrder(entries);
    const ids = rows.filter((r): r is Extract<MergedIngredientRow, { kind: 'ingredient' }> => r.kind === 'ingredient')
      .map(r => r.id);
    // Each part is anchored to the next ingredient below it (null when none
    // is), so it stays put when ingredients are added or moved later. Walked
    // from the bottom so "the next ingredient" is just the last one seen.
    const placements = new Map<string, ComponentPlacement>();
    let below: string | null = null;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i];
      if (row.kind === 'ingredient') below = row.id;
      else if (row.kind === 'component') {
        placements.set(row.id, { before: below, section: sectionById.get(row.id) ?? null });
      }
    }
    const order = rows.filter(r => r.kind === 'component').map(r => r.id);
    reorderIngredients(recipe.id, ids, sectionById, { order, placements });
  };

  // A component row opens the recipe it points at, so the shared part is one
  // tap from the dish that uses it — editing it there is the whole feature.
  // A link whose recipe is gone can't be opened, only removed.
  //
  // `marker` renders the same row as it appears inside the Ingredients card
  // (see below) rather than in its own Components section: a leading badge
  // instead of no icon, and no remove-× — removing a component stays a
  // Components-section-only action, so there's exactly one place to do it,
  // even though there are now two places to *see* it.
  //
  // `row` is passed only where the part is a row of the ingredient list, which
  // is the one place its long press means drag. Everywhere else (the Components
  // section, a part drawn with its choice group) long press stays what it was:
  // the either/or sheet.
  const renderComponent = (
    resolved: ResolvedComponent,
    marker = false,
    row?: { drag: () => void; isDragging: boolean },
  ) => {
    const target = resolved.recipe;
    const label = resolved.name || 'Deleted recipe';
    const groupHeader = componentGroups.headers.get(resolved.component.id);
    const group = resolved.component.choiceGroup;
    const isDefault = componentGroups.defaults.has(resolved.component.id);
    const alternativeNote = alternativeNotesById.get(resolved.component.id);
    const amountUsed = resolved.component.amountUsed;
    const componentFacts = [
      ...(target ? recipeRowFacts(target, null, { recipesById }) : ['No longer in your recipes']),
      ...(amountUsed ? [`Uses ${amountUsed}${amountUsedCounts(amountUsed, target) ? '' : ' (whole batch counted)'}`] : []),
    ];
    return (
      <View
        key={resolved.component.id}
        style={choiceRuns.endsRun.has(resolved.component.id) ? styles.choiceRunEnd : undefined}
      >
        {choiceRuns.orBefore.has(resolved.component.id) && (
          <View style={styles.choiceOr} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.choiceOrLine} />
            <Text style={styles.choiceOrText}>or</Text>
            <View style={styles.choiceOrLine} />
          </View>
        )}
        {!!groupHeader && !choiceRuns.together.has(resolved.component.id) && (
          <View style={styles.choiceHeader}>
            <Ionicons name="git-branch-outline" size={iconSize.xs} color={colors.accent} />
            <Text style={styles.choiceHeaderText} numberOfLines={1}>
              Choose one
            </Text>
          </View>
        )}
        <TouchableOpacity
          style={[styles.ingredient, !!group && styles.ingredientChoice, row?.isDragging && styles.ingredientDragging]}
          activeOpacity={target ? interaction.activeOpacity : 1}
          disabled={!target && !row}
          onPress={() => {
            if (!target) return;
            haptics.tap();
            // Pushed rather than navigated: a same-route navigate swapped this
            // screen's params in place, so the component opened at whatever
            // scroll offset the parent was at, and Back skipped the parent
            // for the library. A pushed copy starts at the top and Back (the
            // chevron or the edge swipe) returns to the parent recipe exactly
            // where it was left.
            //
            // At the scale this page is showing, since a component scales with
            // the dish around it everywhere else (the list, the cost, the
            // nutrition): opened at 1× from a doubled dish, its amounts were
            // half of what the cooking in front of the person needed.
            (navigation as any).push('RecipeDetail', { recipeId: target.id, scale, fromName: recipe.name });
          }}
          // Long press is free on these rows (unlike an ingredient's, which
          // drags) and is where making this an either/or lives. In the
          // ingredient list it drags like an ingredient instead, and the
          // either/or sheet is one long press away in the Components section.
          onLongPress={row
            ? (selectionMode ? undefined : row.drag)
            : () => { haptics.impactMedium(); setChoiceComponent(resolved); }}
          delayLongPress={interaction.delayLongPress}
          accessibilityRole="button"
          accessibilityLabel={
            [
              marker ? 'Component' : null,
              label,
              group ? (isDefault ? `usual choice for ${group}` : `alternative for ${group}`) : null,
              ...componentFacts,
            ].filter(Boolean).join(', ')
          }
          accessibilityHint={
            row
              ? (target ? 'Opens this recipe. Long press to reorder.' : 'Long press to reorder.')
              : target
                ? 'Opens this recipe. Long press to make it an alternative.'
                : 'Long press to make it an alternative.'
          }
        >
          {marker && (
            <View style={styles.componentMarker}>
              <Ionicons name="restaurant-outline" size={12} color={colors.accent} />
            </View>
          )}
          <View style={styles.ingredientText}>
            <Text style={[styles.ingredientName, !target && styles.componentBrokenName]} numberOfLines={1}>
              {label}
            </Text>
            <FactLines style={styles.componentMeta} facts={componentFacts} />
            {!!alternativeNote && (
              <Text style={styles.alternativeNote} numberOfLines={1}>{alternativeNote}</Text>
            )}
          </View>
          {!!target && <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />}
          {!marker && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={() => confirmRemoveComponent(resolved)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${label} from this recipe`}
            >
              <Ionicons name="close" size={iconSize.sm} color={colors.textTertiary} />
            </HoverTouchable>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  // A blank reads as what it asks for; opened from a planned meal, its second
  // line is what that meal filled it with.
  const renderBlank = (blank: RecipeBlank) => {
    const fill = blankFillOf(overrides, blank.id).map(l => l.name).join(', ');
    // Unfilled, the amount and the suggestions sit on their own lines, and a
    // suggestion the kitchen has is marked, so the row answers "do I have any".
    const suggestions = fill ? [] : blankSuggestions(blank, groceryItems, blankKitchen, nonFoodAisles);
    const inKitchen = suggestions.filter(s => s.inKitchen).map(s => s.name);
    return (
      <TouchableOpacity
        key={blank.id}
        style={styles.ingredient}
        activeOpacity={interaction.activeOpacity}
        onPress={() => { haptics.tap(); setEditingBlank(blank.id); }}
        accessibilityRole="button"
        accessibilityLabel={[
          blank.label,
          describeBlankRule(blank.max),
          fill || blank.quantity,
          !fill && suggestions.length > 0 ? suggestions.map(s => s.name).join(', ') : '',
          inKitchen.length > 0 ? `In your kitchen: ${inKitchen.join(', ')}` : '',
        ].filter(Boolean).join(', ')}
        accessibilityHint="Opens it to edit"
      >
        {/* componentMarker's badge, like a used recipe in the same card: the
            row is not an ingredient line, and the badge is what says so. */}
        <View style={styles.componentMarker}>
          <Ionicons name="shapes-outline" size={12} color={colors.accent} />
        </View>
        <View style={styles.ingredientText}>
          <Text style={styles.ingredientName}>{blank.label}</Text>
          {!!(fill || blank.quantity) && <Text style={styles.blankDetail}>{fill || blank.quantity}</Text>}
          {suggestions.length > 0 && (
            <Text style={styles.blankSuggestions}>
              {suggestions.map((s, i) => (
                <Text key={s.name} style={s.inKitchen ? styles.blankHave : undefined}>
                  {i > 0 ? ', ' : ''}
                  {s.inKitchen && <Text style={styles.blankHaveDot}>{'\u25CF '}</Text>}
                  {s.name}
                  {!!s.caption && <Text style={styles.blankDetail}>{` (${s.caption})`}</Text>}
                </Text>
              ))}
            </Text>
          )}
        </View>
        <View style={styles.qtyPill}>
          <Text style={styles.qtyText} numberOfLines={1}>{describeBlankRule(blank.max)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  // No drag-to-reorder here — unlike ingredients, prep tasks don't read as a
  // list with a meaningful order (each just names its own day).
  const renderPrepTask = (prepTask: RecipePrepTask) => (
    <TouchableOpacity
      key={prepTask.id}
      style={styles.ingredient}
      activeOpacity={interaction.activeOpacity}
      onPress={() => { haptics.tap(); setEditingPrepTask(prepTask); }}
      accessibilityRole="button"
      accessibilityLabel={`${prepTask.title}, ${formatOffsetLabel(prepTask.offsetDays)}`}
      accessibilityHint="Opens it to edit"
    >
      <View style={styles.ingredientText}>
        <Text style={styles.ingredientName}>{prepTask.title}</Text>
      </View>
      <View style={styles.qtyPill}>
        <Text style={styles.qtyText} numberOfLines={1}>{formatOffsetLabel(prepTask.offsetDays)}</Text>
      </View>
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={() => confirmRemovePrepTask(prepTask)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${prepTask.title}`}
      >
        <Ionicons name="close" size={iconSize.sm} color={colors.textTertiary} />
      </HoverTouchable>
    </TouchableOpacity>
  );

  // Numbered by position rather than a stored index — the order lives in the
  // array, same as ingredients and components; a stored number would be a
  // second thing a reorder has to keep in step with the list.
  // The first duration only: the row is a one-line caption, and a step naming
  // three of them is answered by opening cook mode, which offers all three.
  const stepTimerLabel = (step: RecipeStep): string | null => {
    const [offer] = stepDurationOffers(step);
    return offer ? formatStepDuration(offer.seconds) : null;
  };

  // `isActive` is SortableList's floating drag copy, which paints no background
  // of its own: without the opaque fill the lifted step was see-through, same
  // as the ingredient rows' `isDragging` above.
  //
  // `stepNumber` is `mergedStepRows`' own count, not a position within
  // whatever list is actually being dragged over — a heading between two
  // steps occupies a slot in that list too, and "Step 3" has to skip it.
  const renderStep = (step: RecipeStep, stepNumber: number, drag: () => void, isActive?: boolean) => {
    // A step tied to an option (RecipeStep.onlyWhen) stays on screen so it can
    // still be edited, and says which option it is for. It dims when that
    // option isn't the one being read for, which is the same call cook mode
    // makes by leaving it out.
    const onlyWith = recipe ? stepOptionNames(step, recipe, recipesById) : [];
    const offPick = !!recipe && !stepVisible(step, recipe, choiceResolution);
    return (
    <View
      key={step.id}
      style={[
        styles.ingredient,
        editingStepId === step.id && styles.stepEditing,
        isActive && styles.ingredientDragging,
        offPick && editingStepId !== step.id && styles.stepOffPick,
      ]}
    >
      <Text style={styles.stepNumber}>{stepNumber}</Text>
      <TouchableOpacity
        style={styles.ingredientText}
        activeOpacity={interaction.activeOpacity}
        onPress={() => beginEditStep(step)}
        accessibilityRole="button"
        accessibilityLabel={step.text}
        accessibilityHint="Opens it to edit"
      >
        {/* The recipe's own sentence, with the amounts and swaps it implies
            marked in it — the same treatment and the same rule cook mode
            reads by, so the method says one thing in both places. */}
        <StepText
          text={step.text}
          segments={annotatedSteps.get(step.id)}
          style={styles.ingredientName}
        />
        {/* What cook mode will offer for this step, said on the row so the
            reading is visible before anyone is standing at a stove — and so a
            step the parse gets nothing out of is obvious while it's still
            being written. */}
        {stepTimerLabel(step) !== null && (
          <Text style={styles.stepTimerNote}>Timer: {stepTimerLabel(step)}</Text>
        )}
        {onlyWith.length > 0 && (
          <Text style={styles.stepTimerNote}>Only with {onlyWith.join(' or ')}</Text>
        )}
        {/* A note kept from cook mode, on the row rather than hidden behind a
            tap: it's the answer to a question this step raised, which is worth
            reading while the method is being read. Removing it is in the
            open-for-editing block below, same division as the timer length. */}
        {!!step.note && <Text style={styles.stepNote}>{step.note}</Text>}
      </TouchableOpacity>
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onLongPress={drag}
        delayLongPress={interaction.delayLongPress}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Reorder step ${stepNumber}`}
      >
        <Ionicons name="reorder-three" size={iconSize.sm} color={colors.textTertiary} />
      </HoverTouchable>
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={() => confirmRemoveStep(step)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Remove step ${stepNumber}`}
      >
        <Ionicons name="close" size={iconSize.sm} color={colors.textTertiary} />
      </HoverTouchable>
    </View>
    );
  };

  // Same heading row as the ingredients grid's renderHeadingRow — a populated
  // caption or a declared-empty drop target — reused verbatim except for what
  // an empty one hands the tap: the step draft's section picker rather than
  // the ingredient one's, and removeEmptyStepSection rather than
  // removeEmptySection.
  const renderStepHeadingRow = (row: Extract<MergedStepRow, { kind: 'heading' }>, isFirst: boolean) => {
    if (!row.empty) {
      return (
        <View style={styles.ingredientSectionHeaderWrap}>
          {!isFirst && <View style={styles.ingredientSectionDivider} />}
          <Text style={styles.ingredientSectionHeader}>{row.name}</Text>
        </View>
      );
    }
    const isTarget = hoveredStepRowId === row.id;
    return (
      <View style={[styles.emptySectionRow, isTarget && styles.emptySectionRowTarget]}>
        <TouchableOpacity
          style={styles.emptySectionBody}
          activeOpacity={interaction.activeOpacity}
          onPress={() => {
            haptics.tap();
            setStepSectionDraft(row.name);
            stepInputRef.current?.focus();
          }}
          accessibilityRole="button"
          accessibilityLabel={`${row.name}, no steps yet`}
          accessibilityHint="Starts adding steps under this heading, or drag a step here"
        >
          <Text style={[styles.emptySectionTitle, isTarget && styles.emptySectionTitleTarget]}>
            {row.name}
          </Text>
          <Text style={[styles.emptySectionHint, isTarget && styles.emptySectionHintTarget]}>
            {isTarget ? 'Drop here' : 'Drag a step here'}
          </Text>
        </TouchableOpacity>
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); animateLayout(); removeEmptyStepSection(recipe.id, row.name); }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${row.name} heading`}
        >
          <Ionicons name="close" size={iconSize.sm} color={isTarget ? colors.accent : colors.textTertiary} />
        </HoverTouchable>
      </View>
    );
  };

  const renderMergedStepRow: SortableRenderItem<MergedStepRow> = (row, displayIndex, drag, isDragging) =>
    row.kind === 'heading'
      ? renderStepHeadingRow(row, displayIndex === 0)
      : renderStep(row.step, row.number, drag, isDragging);

  // Same one-write reorder as handleMergedReorder, for steps instead of
  // ingredients.
  const handleMergedStepReorder = (rows: MergedStepRow[]) => {
    const entries: SectionListEntry[] = rows.map(row =>
      row.kind === 'heading' ? { kind: 'heading', name: row.name } : { kind: 'row', id: row.id }
    );
    const sectionById = sectionsFromMergedOrder(entries);
    const ids = rows.filter((r): r is Extract<MergedStepRow, { kind: 'step' }> => r.kind === 'step')
      .map(r => r.id);
    reorderSteps(recipe.id, ids, sectionById);
  };

  // ==== render. Everything below is JSX ====
  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <DetailHeader
        title={recipe.name}
        onBack={handleBack}
        actions={
          <View style={styles.headerActions}>
            {!selectionMode && (
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                onPress={handleRate}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={recipe.vote ? `Rating: ${RECIPE_VOTE_LABELS[recipe.vote]}. Change rating` : 'Rate this recipe'}
              >
                <ThumbIcon
                  filled={recipe.vote === 'loved'}
                  down={recipe.vote === 'never'}
                  size={iconSize.md}
                  color={recipe.vote ? colors.orangeText : colors.textSecondary}
                />
              </TouchableOpacity>
            )}
            {/* Both ways of recording a cooking, behind one labelled control
                (see handleMadeIt). They were a flame and a plate glyph in a
                row of seven, with nothing on screen to say which was which. */}
            {!selectionMode && (
              <InlineAction
                icon="flame-outline"
                label="Made it"
                accessibilityLabel={`Log ${recipe.name} as cooked or to the food log`}
                onPress={handleMadeIt}
              />
            )}
            {/* Everything else the header used to carry (share, the original,
                the paste fill, copying the ingredients) lives in this menu, so
                the title keeps its row. */}
            {!selectionMode && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={handleMoreMenu}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="More actions for this recipe"
              >
                <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.textSecondary} />
              </HoverTouchable>
            )}
          </View>
        }
      />

      {/* Only on a recipe pushed from another one (a component, an overlap
          pick): the chevron above says Back, this says to whom. */}
      {!!route.params.fromName && !selectionMode && (
        <TouchableOpacity
          style={styles.fromStrip}
          activeOpacity={interaction.activeOpacity}
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${route.params.fromName}`}
        >
          <Ionicons name="chevron-back" size={iconSize.xs} color={colors.accentText} />
          <Text style={styles.fromStripText} numberOfLines={1}>
            Back to {route.params.fromName}
          </Text>
        </TouchableOpacity>
      )}

      <RecipeTabBar
        value={tab}
        onChange={setTab}
        timerActive={
          prepTimer.inProgress || cookTimer.inProgress || stepTimers.timers.length > 0
        }
      />

      {/* Around the whole scroll view, since the ingredient card is one block
          inside it: while selecting, a drag started on the trailing edge
          paints rather than scrolls, the trade every selectable list makes. */}
      <PaintSelectionProvider {...paintProps}>
      <ScrollView
        ref={scrollTop.ref}
        // Same while a paint gesture owns the touch: iOS has to be told
        // directly (see PaintSelectionProvider).
        scrollEnabled={!dragging && !painting}
        // The footer bar covers most of the button's rise; selecting hides it.
        contentContainerStyle={[styles.scroll, { paddingBottom: selectionMode ? scrollTop.clearance : spacing.md + SCROLL_TO_TOP_SIZE }]}
        keyboardShouldPersistTaps="handled"
        {...keyboardScroll.props}
        {...scrollTop.listProps}
      >
        {/* A short banner of the Details photo on the other three tabs. A tap
            opens Details, where changing, adding and the missing-photo note
            live. */}
        {tab !== 'details' && recipe.imagePath && photoOnDevice && (
          <TouchableOpacity
            style={styles.photoBanner}
            activeOpacity={interaction.activeOpacity}
            onPress={() => setTab('details')}
            accessibilityRole="button"
            accessibilityLabel="Recipe photo"
            accessibilityHint="Opens the Details tab."
          >
            <FadeInImage
              source={{ uri: resolveRecipeImagePath(recipe.imagePath) ?? undefined }}
              style={styles.heroImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
          </TouchableOpacity>
        )}
        {tab === 'details' && (
        <>
        {recipe.imagePath && photoOnDevice ? (
          <TouchableOpacity
            style={styles.hero}
            activeOpacity={interaction.activeOpacity}
            onPress={openImagePicker}
            disabled={pickingImage}
            accessibilityRole="button"
            accessibilityLabel="Change recipe photo"
          >
            <FadeInImage
              source={{ uri: resolveRecipeImagePath(recipe.imagePath) ?? undefined }}
              style={styles.heroImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
          </TouchableOpacity>
        ) : recipe.imagePath && !pickingImage ? (
          // The recipe has a photo and this device hasn't got it (#2704):
          // taken on another device and not synced here yet, or lost from this
          // install. Said, rather than drawn as the blank hero it used to be,
          // and shorter than a photo so it doesn't read as one failing to load.
          // Tapping still offers everything the photo hero does.
          <TouchableOpacity
            style={styles.heroMissing}
            activeOpacity={interaction.activeOpacity}
            onPress={openImagePicker}
            accessibilityRole="button"
            accessibilityLabel="Recipe photo isn’t on this device"
            accessibilityHint="Replaces or removes it."
          >
            <Ionicons name="image-outline" size={iconSize.md} color={colors.textTertiary} />
            <Text style={styles.heroMissingTitle}>Photo isn’t on this device</Text>
            <Text style={styles.heroMissingText}>It comes over when the device that took it syncs.</Text>
          </TouchableOpacity>
        ) : pickingImage ? (
          <View style={styles.heroEmptyRow}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          // A small pill, not the full-width hero a photo gets once there is
          // one — a photo is optional, and the big empty box this used to be
          // read as the app expecting one. Same treatment "Add a component"
          // gets further down this screen.
          <InlineAction
            icon="camera-outline"
            label="Add a photo"
            variant="neutral"
            surface="page"
            onPress={openImagePicker}
            style={styles.addPhoto}
          />
        )}

        <View>
          <FactLines style={styles.summary} numberOfLines={2} facts={recipeFacts(recipe, null, { recipesById })} />
        </View>
        {/* The book's own page, a tap away: its index, and the other recipes
            filed under it. */}
        {cookbook && (
          <TouchableOpacity
            style={styles.cookbookLink}
            onPress={() => { haptics.tap(); (navigation as any).navigate('CookbookDetail', { cookbookId: cookbook.id }); }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityLabel={`Open the cookbook ${cookbook.title}`}
          >
            <Ionicons name="library-outline" size={iconSize.sm} color={colors.accent} />
            <Text style={styles.cookbookLinkText} numberOfLines={1}>In {cookbook.title}</Text>
            <Ionicons name="chevron-forward" size={iconSize.xs} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
        {/* When it's next on the plan, each opening Meal plan on that day.
            Wrapping chips rather than a sentence, for the reason the tags
            below are chips. */}
        {plannedMeals.length > 0 && (
          <View style={styles.plannedRow}>
            <Text style={styles.plannedLabel}>Planned</Text>
            {plannedMeals.map(entry => (
              <HoverTouchable
                key={entry.id}
                style={styles.plannedChip}
                onPress={() => { haptics.tap(); resetToMealPlan(entry.date); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Planned for ${plannedMealLabel(entry, dayKeyOf(getLogicalToday()))}, open the meal plan`}
              >
                <Ionicons name="restaurant-outline" size={iconSize.xs} color={colors.accent} />
                <Text style={styles.plannedChipText}>{plannedMealLabel(entry, dayKeyOf(getLogicalToday()))}</Text>
              </HoverTouchable>
            ))}
          </View>
        )}
        {/* Chips rather than another clause in the summary line above: tags are
            the cook's own words and there can be several, so they'd swamp a
            sentence whose other parts are all single facts. Not tappable —
            filtering by one is the recipe box's job, and a tap here that
            navigated back to it would take the recipe off screen. */}
        {recipe.tags.length > 0 && (
          <View style={styles.tagRow}>
            {recipe.tags.map(tag => (
              <View key={tag} style={[styles.tagChip, { backgroundColor: tagColor(tag) + '33' }]}>
                <Text style={[styles.tagChipText, { color: tagColor(tag) }]}>{tag}</Text>
              </View>
            ))}
          </View>
        )}
        </>
        )}
        {/* Notes show whether or not the recipe has steps: with none they are the
            method, and with steps they are the cook's own tips ("double the
            garlic"), which cook mode shows in its Notes panel too. They are
            not the method once steps exist, so nothing here repeats them. */}
        {showsNotes && recipeNotesDraft === null && !!recipe.notes.trim() && (
          <Text style={styles.notes} selectable>{recipe.notes}</Text>
        )}
        {/* The same field Recipe details edits, reachable from the page that shows
            it. Saved on Save, not per keystroke: unlike a step's note this is
            free prose, and Cancel has to be able to put it back. */}
        {showsNotes && recipeNotesDraft === null && (
          <View style={styles.notesActionRow}>
            <InlineAction
              label={recipe.notes.trim() ? 'Edit note' : 'Add a note'}
              icon={recipe.notes.trim() ? 'create-outline' : 'add'}
              variant={recipe.notes.trim() ? 'neutral' : 'accent'}
              surface="page"
              onPress={() => setRecipeNotesDraft(recipe.notes)}
            />
          </View>
        )}
        {showsNotes && recipeNotesDraft !== null && (
          <View>
            <View style={styles.notesEditCard}>
              <TextField
                style={styles.notesEditInput}
                value={recipeNotesDraft}
                onChangeText={setRecipeNotesDraft}
                placeholder="e.g. double the garlic, or rest the dough longer in summer"
                placeholderTextColor={colors.textTertiary}
                multiline
                autoFocus
                textAlignVertical="top"
                accessibilityLabel="Recipe notes"
              />
            </View>
            <View style={styles.notesActionRow}>
              <InlineAction
                label={BUTTON_LABEL.cancel}
                variant="neutral"
                surface="page"
                onPress={() => setRecipeNotesDraft(null)}
              />
              <InlineAction
                label={BUTTON_LABEL.save}
                onPress={() => {
                  setRecipeNotes(recipe.id, recipeNotesDraft);
                  setRecipeNotesDraft(null);
                }}
              />
            </View>
          </View>
        )}

        {tab === 'timers' && (
        <>
        {totalTimeMinutes != null && (
          <Text style={styles.totalTimeSummary}>Total time {formatDuration(totalTimeMinutes)}</Text>
        )}
        {/* One card holding both, where each used to be a card of its own —
            see RecipeTimerRow. Two stopwatches are one subject, and stacked as
            two separate cards they read as two of the recipe's facts. */}
        <View style={styles.timerCard}>
          <RecipeTimerRow verb="Prep" {...prepTimer} />
          <View style={styles.timerDivider} />
          <RecipeTimerRow verb="Cook" {...cookTimer} />
          {/* Any step timer still counting down, on the same card as the two
              clocks it's running alongside. Cook mode is where these are
              started, and closing it is the ordinary thing to do while one
              runs — so this is where a cook who came back to the recipe finds
              them, rather than having to reopen cook mode to pause a pan. */}
          {stepTimers.timers.map(timer => (
            <React.Fragment key={timer.id}>
              <View style={styles.timerDivider} />
              <StepTimerRow
                timer={timer}
                hideRecipeName
                onToggle={() => stepTimers.toggle(timer)}
                onAddTime={() => stepTimers.addTime(timer.id)}
                onRestart={() => stepTimers.restart(timer.id)}
                onNextRound={() => stepTimers.startNextRound(timer.id)}
                onRemove={() => stepTimers.remove(timer.id)}
                onSetRepeatTarget={target => stepTimers.setRepeatTarget(timer.id, target)}
              />
            </React.Fragment>
          ))}
        </View>
        </>
        )}
        {tab === 'ingredients' && (
        <>
        {/* Above the list rather than up by the summary: it's the quantities
            below that visibly change, and a control that far from what it
            changes reads as another fact about the recipe. Gated the same as
            the empty hint below — a purely composed recipe (no lines of its
            own, all components) still has quantities to scale once its parts
            are flattened out at shopping time. */}
        {(recipe.ingredients.length > 0 || components.length > 0)
          && !featureHidden('recipeScaling', simpleMode) && (
          <RecipeScaleChips
            value={scale}
            onChange={setScale}
            baseServings={recipe.servings}
            baseServingsMax={recipe.servingsMax}
            style={styles.scaleRow}
          />
        )}
        {/* Which alternative the cost and nutrition figures below are for —
            same reasoning as the scale chips right above: what it changes is
            visibly below it, not up by the summary. Yogurt and nonfat yogurt
            don't share a nutrient profile, so this is what lets the estimate
            answer for the one you're actually making instead of always the
            recipe's own default. */}
        {choiceGroups.length > 0 && (
          <View style={styles.choiceRow}>
            {choiceGroups.map(group => {
              const key = choiceGroupKey(group.recipe.id, group.label);
              return (
                <RecipeChoiceChips
                  key={key}
                  group={group}
                  activeOptionId={group.active.id}
                  onPick={optionId => {
                    animateLayout();
                    setChoices(prev => applyChoice(prev, group, optionId));
                  }}
                  onRename={group.kind === 'ingredient' ? () => promptRenameGroup(group) : undefined}
                />
              );
            })}
          </View>
        )}
        {/* This meal's one-off replacements, said once above the figures they
            change. Plain sentences, not controls: they are set on the meal. */}
        {overrideLines.length > 0 && (
          <View style={styles.overrideBox}>
            <Text style={styles.overrideTitle}>For this meal</Text>
            {overrideLines.map(line => (
              <Text key={line} style={styles.overrideLine}>{line}</Text>
            ))}
          </View>
        )}
        </>
        )}
        {tab === 'details' && (
        <>
        {/* Live off the same scale chips above — a doubled dinner reads as a
            doubled cost. Renders nothing rather than a guess while too few
            lines are priced to say (see recipeCost.ts's coverage floor). */}
        {costLines.length > 0 && (
          <View>
            <FactLines style={styles.summary} numberOfLines={2} facts={costLines} />
          </View>
        )}
        {/* What the finished dish weighs (see Recipe.cookedWeightG). It sits
            with the cost and nutrition captions because it is the third thing
            measured about the dish rather than written in it, and it carries
            no "≈": this one came off a scale. weightLine is scaled with the
            chips like the cost above, but the row stays tappable whether or
            not a weight is set yet — RecipeEditor keeps the same field, but
            asking here is the point: no need to leave the page for it. */}
        {!selectionMode && (
          <TouchableOpacity
            style={styles.matchSummaryRow}
            activeOpacity={interaction.activeOpacity}
            onPress={cookedWeightOpen ? closeCookedWeight : openCookedWeight}
            accessibilityRole="button"
            accessibilityLabel={weightLine ?? 'Set cooked weight'}
            accessibilityHint="How much the whole finished dish weighs"
          >
            <Ionicons name="scale-outline" size={iconSize.sm} color={colors.textSecondary} />
            <Text style={styles.matchSummaryText}>{weightLine ?? 'Set cooked weight'}</Text>
            <RotatingChevron open={cookedWeightOpen} closed="forward" size={14} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
        {cookedWeightOpen && (
          <View style={styles.weightCard}>
          <View style={styles.weightEditRow}>
            {/* Invisible twin of the input below, measured so the input can be
                sized to hug what's typed rather than stretching the row and
                stranding the unit label far past a short number. */}
            <Text
              style={[styles.weightEditInput, styles.weightEditMirror]}
              onLayout={cookedWeightWidth.onLayout}
            >
              {cookedWeightDraft || 'e.g. 1450'}
            </Text>
            <TextField
              style={[styles.weightEditInput, { width: cookedWeightWidth.width || undefined }]}
              value={cookedWeightDraft}
              onChangeText={setCookedWeightDraft}
              // A reading typed before its pot is picked would be saved as the
              // dish; with cookware to pick, leaving the row saves it instead.
              onBlur={weighIn.hasCookware ? undefined : commitCookedWeight}
              onSubmitEditing={closeCookedWeight}
              keyboardType="decimal-pad"
              inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
              placeholder="e.g. 1450"
              placeholderTextColor={colors.textTertiary}
              maxLength={6}
              returnKeyType="done"
              autoFocus
              accessibilityLabel={weighIn.picked.length > 0 ? 'Weight on the scale in grams' : 'Cooked weight in grams'}
              selectTextOnFocus
            />
            <Text style={styles.weightEditUnit}>g</Text>
            <View style={styles.weightEditSpacer} />
            <TouchableOpacity
              style={[styles.weightSave, !weightSaveable && styles.weightSaveOff]}
              activeOpacity={interaction.activeOpacity}
              disabled={!weightSaveable}
              onPress={() => { haptics.success(); closeCookedWeight(); }}
              accessibilityRole="button"
              accessibilityLabel="Save cooked weight"
              accessibilityState={{ disabled: !weightSaveable }}
            >
              <Text style={styles.weightSaveText}>{BUTTON_LABEL.save}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.weighInWrap}>
            <CookwareWeighIn weighIn={weighIn} scaleText={cookedWeightDraft} surface="card" />
          </View>
          <HelpText style={styles.weightHint}>
            The weight of the whole dish, as entered. A plate of it is logged from
            what your plate weighs, not from servings.
          </HelpText>
          </View>
        )}
        {/* The one summary here that opens onto something. Its coverage clause
            names how many ingredients were left out, which was a number with
            nowhere to go until the sheet behind it existed — so it takes the
            same row shape as the catalog line below rather than staying the
            plain caption the cost estimate is, which has nothing to offer. */}
        {showNutritionRow && !selectionMode && (
          <TouchableOpacity
            style={styles.matchSummaryRow}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setNutritionSheetOpen(true); }}
            accessibilityRole="button"
            accessibilityLabel={nutritionLine ?? 'Nutrition'}
            accessibilityHint="Opens the full panel to fill in the ingredients it couldn’t count"
          >
            <Ionicons name="nutrition-outline" size={iconSize.sm} color={colors.textSecondary} />
            <Text style={styles.matchSummaryText}>{nutritionLine}</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
          </TouchableOpacity>
        )}

        {/* Where a well-matched recipe says so. The per-row badge is reserved
            for lines with something to act on, so without this line a recipe
            whose every ingredient resolves looks identical to one the app has
            never been able to place — which is the confusion the whole feature
            started from. Doubles as the way into the review sheet, so the
            batch pass needs no menu item of its own. */}
        {catalogSummary.total > 0 && !selectionMode && (
          <TouchableOpacity
            style={styles.matchSummaryRow}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setMatchScopeIds(null); setMatchSheetOpen(true); }}
            accessibilityRole="button"
            accessibilityLabel={
              `${catalogSummary.linked} of ${catalogSummary.total} ingredients are in your grocery catalog`
            }
            accessibilityHint="Shows the ones that aren’t"
          >
            <Ionicons name="basket-outline" size={iconSize.sm} color={colors.textSecondary} />
            <Text style={styles.matchSummaryText}>
              {catalogSummary.linked} of {catalogSummary.total} in your grocery catalog
            </Text>
            <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
        </>
        )}
        {tab === 'ingredients' && (
        <>
        {mergedIngredientRows.length === 0 && components.length === 0 && blanks.length === 0 ? (
          <HelpText style={styles.hint}>
            Type one ingredient at a time, or paste a whole list. “2 lb chicken thighs”
            saves the quantity separately from the name.
          </HelpText>
        ) : (
          <View style={styles.card}>
            {mergedIngredientRows.length > 0 && (
              <SortableList
                data={mergedIngredientRows}
                onReorder={handleMergedReorder}
                onDragStateChange={setDragging}
                onHoverChange={handleIngredientHoverChange}
                renderItem={renderMergedRow}
              />
            )}
            {/* A recipe's blanks (RecipeBlank) are part of what it's made of,
                so they sit in this card rather than a section of their own:
                down the page, a grain bowl read as a recipe for olive oil. After
                the lines, under their own heading, because that's where a meal's
                fills land in cook mode and on the list (flattenRecipeIngredients),
                and the heading keeps them out of the last section above. Not in
                the drag: a blank isn't an ingredient line. */}
            {blanks.length > 0 && (
              <View style={mergedIngredientRows.length > 0 ? styles.ingredientSectionHeaderWrap : styles.blankHeaderFirst}>
                {mergedIngredientRows.length > 0 && <View style={styles.ingredientSectionDivider} />}
                <Text style={styles.ingredientSectionHeader}>Wild cards</Text>
                {blanks.map(renderBlank)}
              </View>
            )}
          </View>
        )}

        {/* Rule 3 made visible: "a pinch" doubled is still "a pinch", and a cook
            reading a doubled list deserves to know which lines the app didn't do
            the arithmetic for rather than assuming it did. */}
        {!!unscaledNote && <Text style={styles.scaleNote}>{unscaledNote}</Text>}

        {/* Sits down here by the field that produced it rather than up at the
            top of the screen: the add field is the last thing on this screen,
            so after a paste that's where you're looking and a banner above the
            list would land off-screen. Accent-tinted, not the warning yellow —
            a pasted ingredient the app can't place is the ordinary case, not a
            problem to clear. */}
        {!!pasteResult && !selectionMode && (
          <View style={styles.pasteBanner}>
            <View style={styles.pasteBannerBody}>
              <Text style={styles.pasteBannerTitle}>
                {pasteResult.added} {pasteResult.added === 1 ? 'ingredient' : 'ingredients'} added
              </Text>
              <Text style={styles.pasteBannerDetail}>
                {pasteResult.unresolved}{' '}
                {pasteResult.unresolved === 1 ? "isn’t" : "aren’t"} in your grocery catalog.
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                setMatchScopeIds(pasteResult.addedIds);
                setMatchSheetOpen(true);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Review the ingredients that aren’t in your grocery catalog"
            >
              <Text style={styles.pasteBannerAction}>Review</Text>
            </TouchableOpacity>
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); animateLayout(); setPasteResult(null); }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Dismiss the pasted ingredients"
            >
              <Ionicons name="close" size={iconSize.sm} color={colors.textTertiary} />
            </HoverTouchable>
          </View>
        )}

        {/* Which heading newly-typed ingredients below file under — a picker
            over headings this recipe already has, not a field you type a new
            one into. That used to be free text, on the theory that a picker
            would be empty exactly when it's first needed; the grid's own
            "New section" reveal field (onCreate) removed that problem, so
            typing a heading here is deliberate and validated instead of a
            typo that mints one nothing else matches. Always shown, even with
            no sections yet, since this is now the only way to declare one —
            including a heading with nothing filed under it yet
            (Recipe.emptySections), if the field's blurred before an
            ingredient names it. Rows already on the list are moved between
            headings by dragging them, which is what the hint below says. */}
        {/* Only once there's a heading to drag under. Sections are a label on a
            flat list, so the order *is* the grouping — this is the one place
            that's worth saying out loud, since nothing about a row suggests
            dragging it changes which heading it sits below. */}
        {allSections.length > 0 && (
          <Text style={[styles.inputHint, styles.sectionPickerWrap]}>
            Drag an ingredient under a heading to move it there.
          </Text>
        )}

        <SectionComposer
          name="IngredientSectionComposer"
          sections={allSections}
          value={sectionDraft}
          onChange={setSectionDraft}
          onCreate={name => addEmptySection(recipe.id, name)}
          maxLength={RECIPE_SECTION_MAX_LENGTH}
          actions={(
            <InlineAction
              label="Add"
              icon="add"
              onPress={submitDraft}
              disabled={!draft.trim()}
            />
          )}
        >
          <TextField
            ref={draftInputRef}
            style={styles.composerInput}
            value={draft}
            onChangeText={text => { setDraft(text); if (addNote) setAddNote(null); }}
            onSubmitEditing={submitDraft}
            placeholder="Add an ingredient"
            placeholderTextColor={colors.textTertiary}
            maxLength={GROCERY_NAME_MAX_LENGTH * 4}
            multiline
            // Multiline so a pasted recipe keeps its lines, but Return adds
            // the line and stays put for the next one. Left to its default,
            // a multiline field's Return types a newline and never submits.
            submitBehavior="submit"
            returnKeyType="done"
            autoCapitalize="none"
            accessibilityLabel="Add an ingredient"
          />
        </SectionComposer>
        {!!addNote && (
          <Text style={styles.addNote} accessibilityLiveRegion="polite">{addNote}</Text>
        )}
        <Text style={styles.inputHint}>
          Quantity and unit go first, e.g. “2 cups flour”. Add a comma for prep, e.g.
          “garlic, minced”
        </Text>

        {/* Adding a blank sits at the end of what the recipe is made of: a
            blank is one more thing the dish is made of. Hidden in simplified
            mode with components, its sibling, unless the recipe already has
            one. */}
        {showBlankAction && (
          <View style={[styles.addRow, styles.addRowWrap]}>
            <InlineAction
              label="Add a wild card"
              icon="add"
              variant="neutral"
              surface="page"
              onPress={() => { haptics.tap(); setEditingBlank('new'); }}
              accessibilityLabel="Add a wild card, a kind of food you choose each time you plan the recipe"
            />
          </View>
        )}
        {/* Only while there are none: the button's label doesn't say what a
            wild card is, and once one is on the page its own card does. */}
        {showBlankAction && blanks.length === 0 && (
          <HelpText style={styles.inputHint}>
            Use a wild card for a part of the dish that changes, like the grain
            in a grain bowl. You choose what goes in it each time you plan the
            recipe.
          </HelpText>
        )}
        </>
        )}
        {tab === 'steps' && (
        <>
        {mergedStepRows.length === 0 ? (
          <HelpText style={styles.hint}>
            Write the method as steps, and it stays legible when the recipe is
            scaled or shown in a different unit. The notes field still works
            if you’d rather leave it as one block.
          </HelpText>
        ) : (
          <View style={styles.card}>
            <SortableList
              data={mergedStepRows}
              onReorder={handleMergedStepReorder}
              onDragStateChange={setDragging}
              onHoverChange={handleStepHoverChange}
              renderItem={renderMergedStepRow}
            />
          </View>
        )}

        {allStepSections.length > 0 && (
          <Text style={[styles.inputHint, styles.sectionPickerWrap]}>
            Drag a step under a heading to move it there.
          </Text>
        )}

        {/* Which heading new steps below file under: same composer as the
            ingredients one above, for RecipeStep.section. */}
        <SectionComposer
          name="StepSectionComposer"
          sections={allStepSections}
          value={stepSectionDraft}
          onChange={setStepSectionDraft}
          onCreate={name => addEmptyStepSection(recipe.id, name)}
          maxLength={RECIPE_SECTION_MAX_LENGTH}
          actions={(
            <>
              {editingStepId && (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={cancelEditStep}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel editing this step"
                >
                  <Ionicons name="close-circle-outline" size={iconSize.md} color={colors.textTertiary} />
                </HoverTouchable>
              )}
              <InlineAction
                label={editingStepId ? BUTTON_LABEL.save : 'Add'}
                icon={editingStepId ? 'checkmark' : 'add'}
                onPress={submitStepDraft}
                // Dimmed, not disabled: a disabled button ignores the tap that
                // arrives before the render carrying a paste has landed.
                style={!stepDraft.trim() ? styles.actionDim : undefined}
              />
            </>
          )}
        >
          <TextField
            ref={stepInputRef}
            style={[styles.composerInput, styles.stepComposerInput]}
            value={stepDraft}
            onChangeText={setStepDraft}
            onSubmitEditing={submitStepDraft}
            placeholder={editingStepId ? 'Edit this step' : 'Add a step'}
            placeholderTextColor={colors.textTertiary}
            multiline
            // Adding keeps the keyboard up for the next step; saving an edit
            // is the end of that edit, so it lets go.
            submitBehavior={editingStepId ? 'blurAndSubmit' : 'submit'}
            returnKeyType="done"
            accessibilityLabel={editingStepId ? 'Edit step' : 'Add a step'}
          />
        </SectionComposer>

        {/* Only while a step is open for editing. Cook mode reads the length out
            of the sentence for nearly every step, so a control asking for it
            again on every row would be a second copy of a number that's already
            written down — this is here for the step that doesn't give one, and
            the step whose wording the reading gets wrong. */}
        {editingStep !== null && (
          <>
            <View style={styles.stepTimerEditRow}>
              <Text style={styles.stepTimerEditLabel}>Timer length</Text>
              <CountStepper
                value={editingStep.timerSeconds != null ? Math.max(1, Math.round(editingStep.timerSeconds / 60)) : null}
                onChange={next => setStepTimerSeconds(recipe.id, editingStep.id, next === null ? null : next * 60)}
                min={1}
                max={MAX_STEP_TIMER_SECONDS / 60}
                allowNull
                emptyLabel={editingStepParsed ? `${formatStepDuration(editingStepParsed.seconds)} from the text` : 'None'}
                format={n => formatStepDuration(n * 60)}
                label="step timer length"
                describeValue={n => (n === null
                  ? (editingStepParsed ? 'Read from the step text' : 'No timer')
                  : `${n} minutes`)}
              />
            </View>
            <Text style={styles.inputHint}>
              Cook mode shows a timer for the time written in the step. Set a length here to
              use it instead.
            </Text>
            {/* Written here or kept from an answer in cook mode, and an
                ordinary note either way. Cook mode's Keep is the commoner
                writer, but a note that could *only* arrive that way would be
                unwritable without an API key, and this is the field it is
                already showing. Committed on blur rather than per keystroke. */}
            <View style={styles.stepNoteEditRow}>
              <Text style={styles.stepNoteEditLabel}>Note</Text>
              <TextField
                style={styles.stepNoteInput}
                value={noteDraft}
                onChangeText={setNoteDraft}
                onBlur={commitStepNote}
                placeholder="e.g. dry the chicken first, or the pan steams it"
                placeholderTextColor={colors.textTertiary}
                maxLength={RECIPE_STEP_NOTE_MAX_LENGTH}
                multiline
                accessibilityLabel="Note on this step"
              />
              {!!editingStep.note && (
                <InlineAction
                  label="Remove note"
                  icon="trash-outline"
                  variant="neutral"
                  onPress={() => {
                    haptics.tap();
                    setNoteDraft('');
                    setStepNote(recipe.id, editingStep.id, null);
                  }}
                />
              )}
            </View>
            <Text style={styles.inputHint}>
              Shown under the step in cook mode. Keeping an answer there writes one too.
            </Text>
            {/* Only on a recipe that poses an either/or at all: with no option
                to name, the row would be a control with nothing to pick. */}
            {stepOptionRows.length > 0 && (
              <>
                <View style={styles.stepNoteEditRow}>
                  <Text style={styles.stepNoteEditLabel}>Only with</Text>
                  <PillGroup
                    noun="option"
                    surface="card"
                    options={stepOptionRows.map(row => {
                      const picked = (editingStep.onlyWhen ?? []).includes(row.id);
                      return {
                        key: row.id,
                        label: row.name,
                        suffix: `(${row.choiceGroup})`,
                        selected: picked,
                        onPress: () => {
                          haptics.tap();
                          const current = editingStep.onlyWhen ?? [];
                          setStepOnlyWhen(
                            recipe.id,
                            editingStep.id,
                            picked ? current.filter(id => id !== row.id) : [...current, row.id],
                          );
                        },
                      };
                    })}
                  />
                </View>
                <Text style={styles.inputHint}>
                  Shows this step only when one of the selected options is the one being cooked.
                  With none selected, the step always shows.
                </Text>
              </>
            )}
          </>
        )}
        </>
        )}
        {tab === 'ingredients' && (
        <>
        {/* The whole section goes in simplified mode, unless this recipe already
            uses components — a composed recipe that couldn't show its parts
            would be missing half its ingredients with nothing to say why. */}
        {featureShown('recipeComposition', simpleMode, components.length > 0) && (
        <>
        <Text style={styles.sectionLabel}>Components</Text>

        {components.length === 0 ? (
          <HelpText style={styles.hint}>
            Use another recipe as part of this one, like mashed potatoes with both
            the steak and the salmon. Its ingredients and prep tasks come along, and editing
            it updates every meal that uses it. Long press a component to make it an
            either/or alternative.
          </HelpText>
        ) : (
          <View style={styles.card}>
            {components.map(resolved => renderComponent(resolved))}
          </View>
        )}

        <View style={styles.addRow}>
          <InlineAction
            label="Add a component"
            icon="add"
            onPress={() => { haptics.tap(); setComponentPickerVisible(true); }}
          />
        </View>
        </>
        )}
        </>
        )}
        {tab === 'steps' && (
        <>
        <Text style={styles.sectionLabel}>Prep tasks</Text>

        {recipe.prepTasks.length === 0 ? (
          <HelpText style={styles.hint}>
            Add a prep task for anything that needs doing ahead of the meal, like “Marinate the
            chicken” a day before. It becomes a task once this recipe is
            planned for a date.
          </HelpText>
        ) : (
          <View style={styles.card}>
            {recipe.prepTasks.map(renderPrepTask)}
          </View>
        )}

        <View style={styles.addRow}>
          <TextField
            style={styles.addInput}
            value={prepDraft}
            onChangeText={setPrepDraft}
            onSubmitEditing={submitPrepDraft}
            placeholder="Add a prep task"
            placeholderTextColor={colors.textTertiary}
            maxLength={TITLE_MAX_LENGTH}
            // Stays focused so a run of prep tasks is typed one after another.
            blurOnSubmit={false}
            returnKeyType="done"
            accessibilityLabel="Add a prep task"
          />
          <InlineAction
            label="Add"
            icon="add"
            onPress={submitPrepDraft}
            disabled={!prepDraft.trim()}
          />
        </View>
        </>
        )}
        {/* Clears the floating bulk bar, which takes the footer's place while
            selecting — see below. */}
        {selectionMode && (
          <View style={{ height: insets.bottom + spacing.sm + bulkBarHeight + spacing.sm }} />
        )}
      </ScrollView>
      </PaintSelectionProvider>

      {/* Hidden while selecting: the bulk bar floats where it does, and adding
          to the list isn't something you're doing mid-selection anyway. */}
      {!selectionMode && (
        <View
          style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}
          onLayout={e => setFooterHeight(e.nativeEvent.layout.height)}
        >
          {/* Planning and shopping are peers here — the two things you do
              having decided to cook something — so they share the footer rather
              than one of them going up into an already-crowded header. Plan is
              the quieter of the two: the list is what this screen has always
              been for, and shopping is the step that can't be undone by a tap.
              Cook mode joined them as the third verb (#1695), for the same
              reason and in the same place: it's the one that happens *now*, so
              it leads. Its label is a word where the others are two, which is
              what keeps three buttons on a 390pt line. */}
          {cookModeAvailable && !featureHidden('cookMode', simpleMode) && (
            <TouchableOpacity
              style={styles.secondary}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); openCookMode(); }}
              accessibilityRole="button"
              accessibilityLabel={`Read ${recipe.name} one step at a time`}
            >
              <Ionicons name="list-outline" size={iconSize.sm} color={colors.accent} />
              <Text style={styles.secondaryText}>Cook</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.secondary}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setPlanVisible(true); }}
            accessibilityRole="button"
            accessibilityLabel={`Plan ${recipe.name} onto a day`}
          >
            <Ionicons name="calendar-outline" size={iconSize.sm} color={colors.accent} />
            <Text style={styles.secondaryText}>Plan</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primary, shoppableCount === 0 && styles.primaryOff]}
            activeOpacity={interaction.activeOpacity}
            onPress={addToList}
            disabled={shoppableCount === 0}
            accessibilityRole="button"
            accessibilityLabel="Add ingredients to the grocery list"
          >
            <Ionicons name="cart-outline" size={iconSize.sm} color={colors.onAccent} />
            {/* "Add to list" rather than the "Add ingredients to list" this said
                until Cook joined the row: three buttons don't fit a 390pt line
                at the longer label, and the cart glyph beside it already says
                which list. The accessibility label keeps the full sentence. */}
            <Text style={styles.primaryText}>Add to list</Text>
          </TouchableOpacity>
        </View>
      )}

      {selectionMode && (
        <ListBulkBar
          selectedCount={selectedIds.size}
          totalCount={recipe.ingredients.length}
          category={{
            title: 'Move to aisle',
            noun: 'an aisle',
            options: aisleOrder,
            onSet: handleBulkSetAisle,
            onCreate: name => addAisle(name),
            allowNone: false,
          }}
          actions={[
            { key: 'delete', icon: 'trash', label: BUTTON_LABEL.delete, tone: 'destructive', onPress: handleBulkRemoveIngredients },
          ]}
          onSelectAll={() => selectAll(recipe.ingredients.map(i => i.id))}
          onDeselectAll={deselectAll}
          onCancel={exitSelection}
          bottomInset={insets.bottom}
          onHeightChange={setBulkBarHeight}
        />
      )}

      <LazySheet open={editorVisible}>
        <RecipeEditor
          visible={editorVisible}
          recipe={recipe}
          draft={editingDraft}
          onClose={() => { setEditorVisible(false); setEditingDraft(false); }}
          onDeleted={() => { setEditorVisible(false); setEditingDraft(false); navigation.goBack(); }}
        />
      </LazySheet>

      <LazySheet open={editingIngredient !== null}>
        <RecipeIngredientSheet
          visible={editingIngredient !== null}
          recipeId={recipe.id}
          ingredient={editingIngredient}
          onClose={() => setEditingIngredient(null)}
        />
      </LazySheet>

      <LazySheet open={matchSheetOpen}>
        <IngredientCatalogMatchSheet
          visible={matchSheetOpen}
          recipeId={recipe.id}
          scopeIds={matchScopeIds}
          onClose={() => setMatchSheetOpen(false)}
          onEditIngredient={ingredient => {
            // Closes itself first: two Modals presented from one parent is the
            // second one asking a presenter that's already presenting, so the
            // ingredient sheet opens as this one leaves rather than on top of it.
            setMatchSheetOpen(false);
            setEditingIngredient(ingredient);
          }}
        />
      </LazySheet>

      {!!nutritionReading && (
        <RecipeNutritionSheet
          visible={nutritionSheetOpen}
          reading={nutritionReading}
          recipeId={recipe.id}
          recipeName={recipe.name}
          servings={recipe.servings === null ? null : recipe.servings * normalizeScale(scale)}
          onClose={() => setNutritionSheetOpen(false)}
        />
      )}

      <LazySheet open={editingPrepTask !== null}>
        <PrepTaskSheet
          visible={editingPrepTask !== null}
          recipeId={recipe.id}
          prepTask={editingPrepTask}
          onClose={() => setEditingPrepTask(null)}
        />
      </LazySheet>

      <LazySheet open={planVisible}>
        <PlanMealSheet
          visible={planVisible}
          title={planSetup.scale !== 1 ? `${recipe.name} (${formatScale(planSetup.scale)})` : recipe.name}
          defaultSlot={earliestUnplannedSlotToday()}
          onPlan={(dateKey, slot) => planRecipe(recipe, dateKey, slot, planSetup)}
          // After the dismissal, never before — see PlanMealSheet.onPlanned.
          onPlanned={offerPrepTasks}
          onClose={() => { setPlanVisible(false); setShoppedSetup(null); }}
        />
      </LazySheet>

      <NameSheet request={namingGroup} onClose={() => setNamingGroup(null)} />

      <LazySheet open={addToListVisible}>
        <RecipeToListSheet
          visible={addToListVisible}
          recipe={recipe}
          recipesById={recipesById}
          initialScale={scale}
          initialChoices={choices}
          initialOverrides={overrides}
          onAdded={offerPlanForScaledShop}
          onClose={() => setAddToListVisible(false)}
        />
      </LazySheet>

      <LazySheet open={extractVisible}>
        <RecipeExtractSheet
          visible={extractVisible}
          recipe={recipe}
          onClose={() => setExtractVisible(false)}
        />
      </LazySheet>

      {printRecipe && (
        <PrintIngredientsSheet
          visible={printVisible}
          recipe={printRecipe}
          onClose={() => setPrintVisible(false)}
        />
      )}

      <LazySheet open={choiceComponent !== null}>
        <ComponentChoiceSheet
          visible={choiceComponent !== null}
          recipe={recipe}
          component={choiceComponent}
          onClose={() => setChoiceComponent(null)}
        />
      </LazySheet>

      <LazySheet open={editingBlank !== null}>
        <BlankEditorSheet
          visible={editingBlank !== null}
          recipeId={recipe.id}
          blankId={editingBlank === 'new' ? null : editingBlank}
          onClose={() => setEditingBlank(null)}
        />
      </LazySheet>

      <LazySheet open={componentPickerVisible}>
        <RecipeComponentPicker
          visible={componentPickerVisible}
          recipe={recipe}
          onClose={() => setComponentPickerVisible(false)}
          onSelect={component => {
            animateLayout();
            // The picker already disabled everything addComponent would refuse,
            // so a false here means the library moved under the sheet — nothing
            // to explain, and nothing added.
            addComponent(recipe.id, component.id);
          }}
        />
      </LazySheet>

      {/* For the "or log a time" field on the prep and cook timer rows, which
          ask for this bar by nativeID and until now had nothing on this screen
          answering. Cook mode mounts its own for its copy of the row; both
          being mounted at once is fine (see NumberPadAccessory). */}
      <NumberPadAccessory />
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {actionMenu.element}
    </View>
  );
}

const makeStyles = (colors: Colors, textScaleFactor = 1) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  scroll: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  hero: {
    height: 180,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bgSecondary,
  },
  photoBanner: {
    height: 96,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bgSecondary,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroMissing: {
    minHeight: 96,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.smd,
  },
  heroMissingTitle: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
    textAlign: 'center',
  },
  // textSecondary rather than the dimmer tertiary: this says why the photo
  // isn't here, which is information, not an aside (EmptyNote's reasoning).
  heroMissingText: {
    color: colors.textSecondary,
    fontSize: font.xs,
    textAlign: 'center',
  },
  // Matches InlineAction's own minHeight, so the "Add a photo" pill doesn't
  // jump in height for the moment it's swapped for a spinner mid-pick.
  heroEmptyRow: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  // alignSelf keeps it the width of its label — stretched to the column it
  // would read as a banner rather than a pill (same fix as splitPill below).
  addPhoto: {
    alignSelf: 'flex-start',
  },
  summary: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  // Same tag chip as TaskEditor's and the recipe editor's, minus the remove
  // affordance — these are a read of the recipe, edited from the editor sheet.
  cookbookLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xsm,
    marginTop: spacing.sm,
  },
  cookbookLinkText: {
    color: colors.accent,
    fontSize: font.md,
    flexShrink: 1,
  },
  plannedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xsm,
    marginTop: spacing.sm,
  },
  plannedLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginRight: spacing.xxs,
  },
  plannedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
  },
  plannedChipText: {
    color: colors.accent,
    fontSize: font.sm,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  tagChipText: {
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  notes: {
    color: colors.text,
    fontSize: font.md,
    lineHeight: font.md * 1.4,
  },
  notesActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  notesEditCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.controlBorder,
    paddingHorizontal: spacing.smd,
  },
  notesEditInput: {
    color: colors.text,
    fontSize: font.md,
    paddingVertical: spacing.smd,
    minHeight: 96,
  },
  totalTimeSummary: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.md,
    // The hint or card under a label carries no top margin, so the label owns
    // the gap on both sides.
    marginBottom: spacing.sm,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: font.sm,
    lineHeight: font.sm * 1.4,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  // Both timers, one card. The card owns the padding and the rows own their
  // own vertical rhythm, so the two sit as a pair rather than as two facts.
  timerCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  timerDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  // A component heading ("For the cake") inside the ingredients card — same
  // uppercase treatment as sectionLabel, just scoped to sit above a run of
  // rows rather than the whole list. The wrapper carries the top breathing
  // room so it applies whether or not the divider below it renders.
  ingredientSectionHeaderWrap: {
    paddingTop: spacing.sm,
  },
  // The blanks' heading when nothing sits above it in the card: no divider to
  // follow, so the card's own edge needs the row's top padding instead.
  blankHeaderFirst: {
    paddingTop: spacing.smd,
  },
  // Marks the break between two sections' rows — skipped for a heading that
  // opens the card, where there's no prior section to divide from and a
  // hairline right under the card's top edge would just look stray.
  ingredientSectionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  ingredientSectionHeader: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  // A declared-but-empty heading (Recipe.emptySections). Dashed and inset,
  // unlike an ordinary row, so it reads as a slot rather than a line of the
  // recipe — the same signal an empty state elsewhere in the app gives with a
  // dashed outline, here doing double duty as "this is a real drop target,"
  // not just "there's nothing here yet".
  emptySectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
    marginHorizontal: spacing.sm,
    marginVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.separator,
  },
  // The live drop-target state, set from SortableList's onHoverChange while a
  // dragged ingredient sits over this heading — the same feedback a populated
  // heading gets for free from its neighbours visibly opening a gap, made
  // explicit here since an empty heading has no neighbours of its own to move.
  emptySectionRowTarget: {
    backgroundColor: colors.accentSubtle,
    borderColor: colors.accent,
  },
  emptySectionBody: {
    flex: 1,
    gap: 1,
  },
  // Same treatment as ingredientSectionHeader, minus the padding that style
  // bakes in for sitting directly in the card — this one nests inside
  // emptySectionBody instead.
  emptySectionTitle: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  emptySectionTitleTarget: {
    color: colors.accent,
  },
  emptySectionHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    fontStyle: 'italic',
  },
  emptySectionHintTarget: {
    color: colors.accent,
    fontStyle: 'normal',
    fontWeight: fontWeight.semibold,
  },
  ingredient: {
    flexDirection: 'row',
    // flex-start, not center: the name wraps instead of truncating (see
    // ingredientName), and centering would drift the qty pill and remove
    // button downward as a wrapped name grows past two lines.
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  ingredientDragging: {
    backgroundColor: colors.bgTertiary,
  },
  ingredientSelected: {
    // Flattened rather than a plain translucent tint: the row now sits inside
    // a SwipeableRow, whose still-closing panel would otherwise bleed through
    // for the width of the close animation — see the design-system note on
    // opaque selected-row backgrounds.
    backgroundColor: flattenOverlay(colors.accent + '1A', colors.bgSecondary),
  },
  // The row currently loaded into the add/edit field below — same tint
  // `ingredientSelected` uses, so "this is the one you're changing" reads the
  // same way selection already does on this screen.
  stepEditing: {
    // Flattened so it stays opaque when the step is dragged mid-edit.
    backgroundColor: flattenOverlay(colors.accent + '1A', colors.bgSecondary),
  },
  // Fixed width so a run of 1–20 doesn't shift the text beside it as the
  // digit count grows; right-aligned so the numbers themselves stay flush
  // against the text they number.
  stepTimerNote: {
    color: colors.textTertiary,
    fontSize: font.xs,
    marginTop: spacing.xxs,
  },
  // `textSecondary` rather than the tertiary the timer line uses: this is a
  // sentence to read, where that is a label saying what a parse found.
  // A step for an option that isn't the one being read for (RecipeStep.onlyWhen).
  // Dimmed rather than hidden so it can still be found and edited; opacity on
  // the row because the row is a plain View, not a swipeable or drag overlay.
  stepOffPick: {
    opacity: 0.5,
  },
  stepNote: {
    color: colors.textSecondary,
    fontSize: font.sm,
    lineHeight: lineHeight.sm,
    marginTop: spacing.xs,
  },
  stepNoteEditRow: {
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  stepNoteEditLabel: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  // No `lineHeight` on a TextInput — see CLAUDE.md; `minHeight` holds the box
  // open so the row doesn't resize between an empty note and a typed one.
  stepNoteInput: {
    alignSelf: 'stretch',
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    minHeight: 60,
    color: colors.text,
    fontSize: font.sm,
  },
  stepTimerEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  stepTimerEditLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  stepNumber: {
    width: Math.round(20 * textScaleFactor),
    textAlign: 'right',
    color: colors.textTertiary,
    fontSize: font.md,
    fontVariant: ['tabular-nums'],
  },
  // Sits at the row's top edge rather than centered, matching the row's own
  // flex-start alignment — see the note on `ingredient` above.
  ingredientText: {
    flex: 1,
    gap: 1,
  },
  ingredientName: {
    color: colors.text,
    fontSize: font.md,
  },
  blankDetail: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  // The recipe's suggestions: dim, with the ones the kitchen has lifted to the
  // text colour behind a green dot.
  blankSuggestions: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
  blankHave: { color: colors.text },
  blankHaveDot: { color: colors.greenText },
  ingredientPrep: {
    color: colors.textTertiary,
    fontSize: font.xs,
    fontStyle: 'italic',
  },
  // Upright and a step brighter than the prep line above it, which is tertiary
  // italic: prep is a note about this line, "or manchego" is a fact about what
  // you're allowed to leave in the shop.
  alternativeNote: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
    marginTop: spacing.xxs,
  },
  // Accent, matching the tint a scaled or converted quantity pill takes: both
  // mean "the app's words, not the recipe's". Brighter than `alternativeNote`
  // beneath it on purpose — an alternative is something the recipe offers, a
  // swap is something the app did.
  swapNote: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
    marginTop: spacing.xxs,
  },
  fromStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  fromStripText: {
    flexShrink: 1,
    color: colors.accentText,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  choiceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingLeft: spacing.md - 2,
    paddingRight: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    // Same rule down the same edge as ingredientChoice below: the header
    // names the group the border is drawn for, so the rule belongs to it too,
    // not just to the rows underneath.
    borderLeftWidth: 2,
    borderLeftColor: colors.accent,
  },
  // The "or" between two options of a group drawn together. The same bar as the
  // rows either side, so it reads as part of the one block; the rules and the
  // word are tertiary because it is a joint, not a row.
  choiceOr: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.md - 2,
    paddingRight: spacing.md,
    borderLeftWidth: 2,
    borderLeftColor: colors.accent,
    // Each row either side already pads itself by spacing.smd, so the joint
    // between two options sat a row's padding away from both. Pull the rows
    // in so the divider hugs the text it separates.
    marginVertical: -spacing.xsm,
  },
  choiceOrLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.bgQuaternary,
  },
  choiceOrText: {
    color: colors.textTertiary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
  choiceHeaderText: {
    flex: 1,
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
  },
  // A rule down the leading edge, not a fill: a brighter card surface is what
  // this app uses for pressed and dragged (see TaskGroupHeader's note), so
  // tinting these rows would read as three rows stuck in a selected state.
  // The rule says "these go together" without claiming anything else.
  ingredientChoice: {
    borderLeftWidth: 2,
    borderLeftColor: colors.accent,
    // The bar's own width comes out of the padding, so a grouped line's text
    // lines up with the ungrouped lines above and below it.
    paddingLeft: spacing.md - 2,
  },
  choiceRunEnd: { marginBottom: spacing.sm },
  // Tinted pill rather than a line of accent text, because it is a control and
  // controls in this app get a shape (see the InlineAction note in CLAUDE.md).
  // alignSelf keeps it the width of its label — stretched to the row it would
  // read as a banner across the ingredient rather than a chip hanging off it.
  // The dismiss × sits in the same pill, past a gap, rather than as a
  // separate control next to it — a "not now" for an offer belongs on the
  // offer itself. The tap area (icon + label) carries its own gap and no
  // background of its own; the pill's fill and radius live on the container
  // so the whole shape reads as one chip even though it now has two targets.
  splitPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.sm,
    paddingVertical: spacing.xxs,
    paddingLeft: spacing.xs + 2,
    paddingRight: spacing.xs,
    marginTop: spacing.xs,
  },
  splitPillTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  splitPillText: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  // Deliberately identical to splitPill: the two are the same kind of thing —
  // an offer the row makes, confirmed in the sheet it opens — and giving the
  // second one its own treatment would say they differ in some way they don't.
  // They can never appear on the same row (see catalogSuggestion), so there is
  // nothing to tell apart at a glance.
  matchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.sm,
    paddingVertical: spacing.xxs,
    paddingLeft: spacing.xs + 2,
    paddingRight: spacing.xs,
    marginTop: spacing.xs,
  },
  matchPillTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  matchPillText: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
    // Capped so a long catalog name can't push the quantity pill off a narrow
    // row; the sheet it opens shows the name in full.
    maxWidth: 180,
  },
  // The count above the ingredients list. Reads as a quiet caption rather than
  // a card, because it sits between the cost line and the list itself and a
  // third card there would make the list look like it starts twice.
  matchSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  matchSummaryText: {
    flex: 1,
    fontSize: font.sm,
    color: colors.textSecondary,
  },
  // The cooked-weight row's own inline field, open only while cookedWeightOpen
  // is true — same shape CookRecapSheet's weight row uses.
  weightCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  weighInWrap: { marginTop: spacing.smd },
  weightHint: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.smd },
  weightEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  weightEditSpacer: { flex: 1 },
  weightSave: {
    backgroundColor: colors.accentFill,
    borderRadius: radius.full,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  weightSaveOff: { opacity: 0.4 },
  weightSaveText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
  weightEditInput: {
    color: colors.text,
    fontSize: font.md,
    paddingVertical: spacing.xs,
  },
  // Off-screen and unbounded, so it always reports the full rendered width of
  // whatever it's holding rather than wrapping like the visible input would.
  weightEditMirror: {
    position: 'absolute',
    opacity: 0,
    paddingHorizontal: 0,
  },
  weightEditUnit: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  pasteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.accentSubtle,
    borderRadius: radius.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  pasteBannerBody: { flex: 1, gap: spacing.xxs },
  pasteBannerTitle: { fontSize: font.sm, fontWeight: fontWeight.medium, color: colors.text },
  pasteBannerDetail: { fontSize: font.xs, color: colors.textSecondary },
  pasteBannerAction: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.accent },
  componentBrokenName: {
    color: colors.textTertiary,
  },
  // The badge that marks a component row where it's embedded in the
  // Ingredients card — same restaurant-outline glyph RecipeComponentPicker
  // uses for "this represents a recipe", shrunk to sit inline in a row this
  // dense. Sits at the row's top edge like the ingredient row's own controls,
  // for the same flex-start reason.
  componentMarker: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ingredientPrep's twin without the italic: a component's subtitle is a
  // summary of another recipe, not a prep clause on this one.
  componentMeta: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
  qtyPill: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  // A tint rather than the filled accent the chips use: every quantity in the
  // list is scaled at once, and a column of solid accent pills would read as a
  // column of buttons.
  qtyPillScaled: { backgroundColor: colors.accent + '26' },
  qtyText: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  qtyTextScaled: { color: colors.accent, fontWeight: fontWeight.medium },
  qtyGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  qtyGroupStacked: { alignSelf: 'flex-start', marginTop: spacing.xsm },
  qtyWeight: {
    color: colors.textSecondary,
    fontSize: font.xxs,
  },
  scaleRow: { marginTop: spacing.xs, marginBottom: spacing.sm },
  choiceRow: { gap: spacing.sm, marginBottom: spacing.sm },
  // A planned meal's one-off replacements (MealPlanEntry.recipeOverrides): a
  // card of plain sentences. Margin on both sides, since the rows around it
  // carry none of their own.
  overrideBox: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  overrideTitle: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  overrideLine: {
    color: colors.text,
    fontSize: font.sm,
    lineHeight: lineHeight.sm,
  },
  scaleNote: {
    color: colors.textTertiary,
    fontSize: font.xs,
    marginTop: spacing.xs,
  },
  // Space above the drag hint that sits over a SectionComposer.
  sectionPickerWrap: {
    marginTop: spacing.md,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  addRowWrap: { flexWrap: 'wrap' },
  inputHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    marginTop: spacing.xs,
  },
  // textSecondary rather than the hint's grey: it says why the line didn't go
  // in and what to do instead, which is information rather than an aside.
  addNote: {
    color: colors.textSecondary,
    fontSize: font.xs,
    marginTop: spacing.xs,
  },
  // The add field inside a SectionComposer: the card is its surface.
  composerInput: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
    color: colors.text,
    fontSize: font.md,
    minHeight: 44,
    maxHeight: 140,
  },
  actionDim: { opacity: 0.4 },
  // A step is a sentence or a paragraph, not a one-line ingredient, so its
  // field opens at about three lines and grows further before it scrolls.
  stepComposerInput: {
    minHeight: 88,
    maxHeight: 220,
    textAlignVertical: 'top',
  },
  addInput: {
    flex: 1,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.text,
    fontSize: font.md,
    minHeight: 40,
    maxHeight: 140,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.separator,
    backgroundColor: colors.bg,
  },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
  },
  secondaryText: {
    color: colors.accent,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
  primary: {
    // Takes the rest of the row beside Plan.
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
    paddingVertical: 14,
  },
  primaryOff: {
    opacity: 0.4,
  },
  primaryText: {
    color: colors.onAccent,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
});
