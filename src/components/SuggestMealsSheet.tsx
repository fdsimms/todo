import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSheetOpening } from '../hooks/useSheetOpening';
import { FactLines } from './FactLines';
import {
  Keyboard,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { useShallow } from 'zustand/react/shallow';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import type { Leftover, Recipe, RecipeMealType } from '../types';
import { RECIPE_MEAL_TYPES, RECIPE_MEAL_TYPE_LABELS } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, lineHeight, border, iconSize, interaction, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import { dayKeyOf } from '../utils/dateUtils';
import { describeLastCooked, pantryCoverageFacts, recipeFacts, recipeRowFacts, recipeInBook, sharedRecipeNameKeys, recipeNameKey, type PantryCoverage } from '../utils/recipeUtils';
import { flattenRecipeIngredients, recipeMap, type FlatIngredient } from '../utils/recipeComponents';
import { ingredientHeadings } from '../utils/recipeSections';
import { describeStandingSwap, standingSwapMap } from '../utils/standingSwaps';
import { onHandNameKeys } from '../utils/grocerySuggest';
import { leftoverFacts, isPlannedPastKeepUntil, liveFreshnessOf } from '../utils/leftovers';
import { convertQuantity, showContainerCount, STACKED_QTY_LENGTH } from '../utils/unitConvert';
import {
  assignPickDays, mergeMealSuggestions, mealIdeaRecipeDraft,
  type MealIdea, type MealSuggestion,
} from '../utils/mealIdeas';
import { suggestMealIdeas, draftMealRecipe, describeAIError } from '../services/aiSuggestions';
import { useRecipeStore } from '../store/useRecipeStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { freshnessColor } from './LeftoversCard';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetHeader } from './SheetHeader';
import { InlineAction } from './InlineAction';
import { Skeleton } from './Skeleton';
import { GhostIdeaRows } from './SkeletonRows';
import { EmptyState } from './EmptyState';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { haptics } from '../utils/haptics';
import { confirmDiscard } from '../utils/confirmDiscard';
import { TextField } from './TextField';
import { useActionMenu } from '../hooks/useActionMenu';
import { BUTTON_LABEL } from '../copy/shared';
import { FieldLabel } from './FieldLabel';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';
import { HoverTouchable } from './HoverTouchable';

/** What a catalog list reads as before the sheet has ever been opened (see `useGroceryWhileOpen`). */
const NO_ROWS: never[] = [];

const IDEA_TAG = 'AI idea with no recipe yet';

/**
 * A row Save can commit, in the order the days are handed out. The two the
 * sheet ranks (`MealSuggestion`) plus the fridge, which sits outside that union
 * on purpose: `mergeMealSuggestions` exists to keep an AI idea from displacing
 * an owned recipe, and a container isn't in that argument at all — it's a meal
 * that already exists, and it leads every list it appears in.
 */
type PickableSuggestion =
  | MealSuggestion
  | { kind: 'leftover'; key: string; leftover: Leftover };

interface Props {
  visible: boolean;
  /** Already ranked by suggestRecipesForEmptyNight — this sheet doesn't re-sort. */
  recipes: Recipe[];
  /**
   * Recipes made often and made recently (rankRecipeSuggestions) — the
   * comfort-food counterpart to `recipes` above, rendered in its own "Cook
   * again" group rather than merged into the pantry ranking, since the two
   * rank by opposite signals (this one rewards a recent cook, `recipes`
   * discounts one). The caller dedupes against `recipes` before handing it
   * over, so a recipe qualifying for both isn't shown twice.
   */
  cookAgainRecipes?: Recipe[];
  /**
   * Groups shown above Cook again, each under its own title: the recipes
   * bookmarked Up Next, and loved ones not cooked lately (`mealPickerShelves`).
   * The caller dedupes them against the other two lists.
   */
  leadingGroups?: { title: string; recipes: Recipe[] }[];
  /**
   * The containers in the fridge this sheet may put on a night — already
   * narrowed and ordered by `suggestableLeftovers`, so this sheet no more
   * re-sorts them than it re-sorts `recipes`.
   *
   * They render above everything else and are assigned the earliest open
   * nights, which is the whole point: a dinner that already exists and is
   * counting down beats one that has to be cooked. See the fridge note on the
   * component below.
   */
  leftovers?: readonly Leftover[];
  /**
   * The visible half of #1103's pantry signal — a recipe missing from this
   * map (rather than present with `total: 0`) just renders with no badge, so
   * a caller that hasn't computed it yet degrades to the pre-#1103 row.
   */
  pantryByRecipeId?: ReadonlyMap<string, PantryCoverage>;
  /**
   * The nights an acceptance may land on, in the order they should be filled —
   * `daysWithoutMeal(entries, days, 'dinner')` at the moment the sheet opened.
   *
   * Deliberately not "the week": Save lands each pick on the next day in this
   * list without consulting the plan, so a list holding nights that are
   * already spoken for would quietly double-book them. Captured at open by
   * the caller, so a pick can't renumber the rest mid-flow.
   */
  openDays: Date[];
  /**
   * #1063's gate, decided by the caller: `!!anthropicApiKey`. False (the
   * default) and this sheet is exactly the offline one it was before — no
   * generate affordance, no network call, no mention of AI anywhere.
   */
  aiIdeasEnabled?: boolean;
  /** Meals already on the week, so the model isn't asked to invent one of them again. */
  plannedTitles?: readonly string[];
  /** What's been cooked lately (see recentlyCookedTitles) — same "don't suggest that again" job. */
  recentTitles?: readonly string[];
  /**
   * "Spinach — Use by today" for what's about to go bad in the kitchen, most
   * urgent first (`mealIdeas.expiringItemHints` off `useUpEntries`), passed
   * to the AI generator as inspiration — never a requirement, see
   * `suggestMealIdeas`'s own doc. Has no effect on the offline ranking above,
   * which already answers "what can I make from the catalog" on its own terms.
   */
  expiringItemHints?: readonly string[];
  /** Empty dinners to fill; clamped into the MIN/MAX idea band by clampIdeaCount. */
  slotsToFill?: number;
  onPlan: (recipe: Recipe, dateKey: string) => void;
  /**
   * Puts a container on a night — the same `planMeal({ leftoverId, title })`
   * write the fridge card's own plan action and its drag-onto-a-day make, so
   * the entry this creates is indistinguishable from one made either of those
   * ways. Omit it and the fridge section isn't rendered at all.
   */
  onPlanLeftover?: (leftover: Leftover, dateKey: string) => void;
  onClose: () => void;
}

const NO_GROUPS: { title: string; recipes: Recipe[] }[] = [];

/**
 * "What can I make from what I've got" for the nights still free — offline,
 * ranked by scoreRecipeAgainstCatalog (catalog coverage, nudged by how
 * recently the recipe itself was last cooked — #1103), no API key involved.
 *
 * **The list it opens with is the list it keeps.** The caller captures both the
 * ranking and `openDays` at open time, because planning a suggestion changes
 * the week this sheet was derived from — a live-derived list re-ranked (or,
 * as it once did, emptied) itself under the finger that had just tapped it,
 * which took the row's own "Planned for Thursday" confirmation with it.
 *
 * **Tapping a row selects it, it doesn't plan it.** A tap toggles the row's
 * pick state (and a picked row can be tapped again to drop it) — nothing
 * touches the week until "Save" is pressed. That's deliberate: a suggestion
 * list is for browsing, and a single tap silently rewriting the week gave the
 * user no room to change their mind mid-scroll. Each pick shows the night it
 * would land on, the next open one in list order unless the user chose
 * another by tapping it (`assignPickDays`), and Save lands each there.
 *
 * **A meal-type filter narrows the list, it never hides anything by default.**
 * Every recipe (dinners, sides, condiments, desserts, …) is shown regardless
 * of `Recipe.mealType` until the user taps a category chip — this sheet fills
 * whatever's empty on the plan, and plenty of real plans want a side or a
 * condiment alongside (or instead of) a dinner. AI ideas have no `mealType`
 * of their own (they're always full dinner concepts), so narrowing to a
 * specific category hides the "NEW IDEAS" section rather than showing
 * ideas that don't belong to it.
 *
 * **The fridge is read before the recipe box.** Live leftovers lead the sheet,
 * in their own group, and a picked one takes the earliest open night. The sheet
 * spent a long time answering "what could I cook this week" alone, which meant
 * a fridge holding two containers and a week holding four empty nights got four
 * proposals to cook and no mention of the two dinners already sitting there.
 * Which containers, and in what order, is `suggestableLeftovers`' call, not
 * this sheet's — including that a container the week already points at isn't
 * offered again here.
 *
 * Since #1063 it has a second, optional half: **AI-invented** meal ideas, for
 * when the offline ranking has little or nothing to offer. The two never mix
 * and never compete —
 *
 * - The ranked recipes are computed and rendered exactly as before, whether or
 *   not a key is configured. `mergeMealSuggestions` puts every one of them
 *   ahead of every idea and drops an idea whose name collides with one, so an
 *   invention can't displace, reorder or hide a recipe the user actually owns.
 *   That's the settled call from #1041, restated in #1063.
 * - Generation is behind `aiIdeasEnabled` (`useAiRoute('mealIdeas')` at the call
 *   site) *and* behind an explicit tap. Opening this sheet never spends a
 *   request; the offline list is what it opens with.
 * - An idea is visibly not a recipe: dashed border, a sparkles glyph, an "AI
 *   idea" tag and no pantry/cook-history signals, because it has none. The
 *   user has to be able to tell which is which before accepting.
 *
 * Picking an *idea* and pressing Save does one extra step per idea: a call
 * that drafts a full recipe — shopping list, method, any advance prep — and
 * saves it as a real `Recipe` (`addRecipe`, `addStructuredIngredients`,
 * `setNotes`, `setSource`, `addStep`, `addPrepTask`) before landing it on a
 * day — so the meal enters the recipe box already stocked with everything but
 * a time estimate, which is deliberately left for the cook to fill in once
 * they've actually made it once (see `draftMealRecipe`'s own comment on why),
 * and is rankable, cookable and shoppable from then on, rather than being a
 * one-off free-text entry that has to be invented again next month. Every
 * recipe this creates is stamped `source: 'AI generated'`
 * (`AI_INVENTED_RECIPE_SOURCE`) so its byline says so wherever attribution is
 * shown. A draft that fails (a flaky request, a name that didn't survive
 * cleaning) leaves that idea picked with an error under it and doesn't spend
 * a day on it — everything else picked alongside it still saves, and the row
 * is retried the next time Save is pressed.
 */
export function SuggestMealsSheet({
  visible, recipes, cookAgainRecipes = [], leadingGroups = NO_GROUPS, leftovers = [], pantryByRecipeId, openDays,
  aiIdeasEnabled = false, plannedTitles, recentTitles, expiringItemHints = [], slotsToFill,
  onPlan, onPlanLeftover, onClose,
}: Props) {
  const actionMenu = useActionMenu();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  const navigation = useNavigation<any>();

  const aisleOrder = useGroceryWhileOpen(visible, s => s.aisleOrder, NO_ROWS);
  // The preview reads like the recipe screen does, standing swaps included —
  // it sits beside a pantry-coverage line that already counts them, and a
  // preview listing milk under "5/7 likely on hand" would be the app
  // disagreeing with itself on one row.
  const groceryItems = useGroceryWhileOpen(visible, s => s.items, NO_ROWS);
  const itemSubs = useGroceryWhileOpen(visible, s => s.itemSubs, NO_ROWS);
  const itemProducts = useGroceryWhileOpen(visible, s => s.itemProducts, NO_ROWS);
  const standingSwaps = useMemo(
    () => standingSwapMap(itemSubs, groceryItems),
    [itemSubs, groceryItems]
  );
  const allRecipes = useRecipeStore(useShallow(s => s.recipes));
  // Recipes another recipe shares a name with lead their subtitle with the book.
  const sharedNames = useMemo(() => sharedRecipeNameKeys(allRecipes), [allRecipes]);
  const addRecipe = useRecipeStore(s => s.addRecipe);
  const addStructuredIngredients = useRecipeStore(s => s.addStructuredIngredients);
  const setNotes = useRecipeStore(s => s.setNotes);
  const setSource = useRecipeStore(s => s.setSource);
  const addStep = useRecipeStore(s => s.addStep);
  const addPrepTask = useRecipeStore(s => s.addPrepTask);
  const updatePrepTask = useRecipeStore(s => s.updatePrepTask);
  const unitSystem = useSettingsStore(s => s.unitSystem);
  const recipesById = useMemo(() => recipeMap(allRecipes), [allRecipes]);

  // ==== picks, and the days they'd land on ====

  const [filter, setFilter] = useState<RecipeMealType | 'all'>('all');
  /** A recipe being previewed — read-only, doesn't touch `selected`. */
  const [previewRecipe, setPreviewRecipe] = useState<Recipe | null>(null);

  /** Picked but not yet saved — toggled by tapping a row, cleared by Save/close. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Successfully saved this session — the day it landed on, keyed the same as `selected`. */
  const [landedOn, setLandedOn] = useState<Map<string, Date>>(new Map());
  /** A night a pick was given by hand, as a day key; see `assignPickDays`. */
  const [chosenDays, setChosenDays] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);
  /** Which idea Save is drafting right now, for its row's spinner. */
  const [savingKey, setSavingKey] = useState<string | null>(null);
  /** Per-row failures from the last Save, keyed the same as `selected`. */
  const [saveErrors, setSaveErrors] = useState<Map<string, string>>(new Map());

  // Ideas live only as long as the sheet does: they're a proposal, not data.
  const [ideas, setIdeas] = useState<MealIdea[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [hints, setHints] = useState('');

  useEffect(() => {
    if (visible) return;
    setFilter('all');
    setPreviewRecipe(null);
    setSelected(new Set());
    setLandedOn(new Map());
    setChosenDays(new Map());
    setSaving(false);
    setSavingKey(null);
    setSaveErrors(new Map());
    setIdeas([]);
    setGenerating(false);
    setGenerateError(null);
    setHints('');
  }, [visible]);
  // Which opening a request belongs to, read after an await (see `generate`).
  // Open alone let a batch asked for before a Cancel land in the next opening
  // (often another week's, sized and deduped for the week it was asked about),
  // and its `finally` lowered that opening's own spinner.
  const openings = useSheetOpening(visible);
  // The picks as they stand when a batch lands, not as they stood when it was
  // asked for: idea rows stay tappable while one is being written, and a pick
  // made in between was dropped from the list while `selected` still named it.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const availableMealTypes = useMemo(
    () => RECIPE_MEAL_TYPES.filter(type =>
      recipes.some(r => r.mealType === type) || cookAgainRecipes.some(r => r.mealType === type)
      || leadingGroups.some(g => g.recipes.some(r => r.mealType === type))),
    [recipes, cookAgainRecipes, leadingGroups],
  );

  const filteredRecipes = useMemo(
    () => (filter === 'all' ? recipes : recipes.filter(r => r.mealType === filter)),
    [recipes, filter],
  );
  const filteredLeading = useMemo(
    () => leadingGroups
      .map(g => ({ ...g, recipes: filter === 'all' ? g.recipes : g.recipes.filter(r => r.mealType === filter) }))
      .filter(g => g.recipes.length > 0),
    [leadingGroups, filter],
  );
  const filteredCookAgain = useMemo(
    () => (filter === 'all' ? cookAgainRecipes : cookAgainRecipes.filter(r => r.mealType === filter)),
    [cookAgainRecipes, filter],
  );
  // Ideas carry no mealType of their own — narrowing to a category has
  // nothing to match them against, so they drop out rather than showing up
  // in every category.
  const filteredIdeas = filter === 'all' ? ideas : [];
  // A container has no mealType either, and for a more basic reason than an
  // idea does: it's a portion of something already cooked, not a dish in the
  // box with a kind on it. Same treatment — a category filter hides the fridge
  // rather than guessing which category last night's chilli belongs to.
  const fridge = useMemo(
    () => (onPlanLeftover ? leftovers : []),
    [onPlanLeftover, leftovers],
  );
  const filteredLeftovers = filter === 'all' ? fridge : [];

  const suggestions = useMemo(
    () => mergeMealSuggestions(filteredRecipes, filteredIdeas),
    [filteredRecipes, filteredIdeas],
  );
  // Unfiltered, and in the same top-to-bottom order the sheet renders
  // (Cook again, then the pantry ranking, then ideas), so a pick made under
  // one category keeps its place — and its day assignment — if the filter
  // changes before Save is pressed.
  const allSuggestions = useMemo<PickableSuggestion[]>(
    () => [
      ...fridge.map(leftover => ({ kind: 'leftover' as const, key: `leftover:${leftover.id}`, leftover })),
      ...leadingGroups.flatMap(g => g.recipes.map(recipe => ({ kind: 'recipe' as const, key: `recipe:${recipe.id}`, recipe }))),
      ...cookAgainRecipes.map(recipe => ({ kind: 'recipe' as const, key: `recipe:${recipe.id}`, recipe })),
      ...mergeMealSuggestions(recipes, ideas),
    ],
    [fridge, leadingGroups, cookAgainRecipes, recipes, ideas],
  );

  const noOpenNights = openDays.length === 0;
  const capacityFull = landedOn.size + selected.size >= openDays.length;

  /**
   * The day each current pick would land on if Save were pressed now: the
   * night it was given by hand, or else the next one free in list order.
   */
  const dayByKey = useMemo(() => {
    const byDayKey = new Map(openDays.map(day => [dayKeyOf(day), day]));
    const taken = new Set([...landedOn.values()].map(dayKeyOf));
    const picked = allSuggestions.filter(s => selected.has(s.key)).map(s => s.key);
    const assigned = assignPickDays(picked, [...byDayKey.keys()], taken, chosenDays);
    const map = new Map<string, Date>();
    for (const [key, dayKey] of assigned) {
      const day = byDayKey.get(dayKey);
      if (day) map.set(key, day);
    }
    return map;
  }, [allSuggestions, selected, openDays, landedOn, chosenDays]);

  /** Asks which open night a pick goes on. */
  const chooseDay = (key: string, name: string) => {
    if (saving) return;
    haptics.tap();
    const taken = new Set([...landedOn.values()].map(dayKeyOf));
    const current = dayByKey.get(key);
    actionMenu.open({
      title: `Which night for ${name}?`,
      actions: openDays
        .filter(day => !taken.has(dayKeyOf(day)))
        .map(day => ({
          key: dayKeyOf(day),
          label: `${format(day, 'EEEE')}${current && dayKeyOf(current) === dayKeyOf(day) ? ' (current)' : ''}`,
          onPress: () => setChosenDays(prev => new Map(prev).set(key, dayKeyOf(day))),
        })),
    });
  };

  /**
   * "Selected for Tuesday", tappable to choose another night. Rendered in
   * place of the plain caption only while a pick is selected and unsaved.
   */
  const renderPickedDay = (key: string, name: string, day: Date) => (
    <TouchableOpacity
      style={styles.pickedDay}
      onPress={() => chooseDay(key, name)}
      activeOpacity={interaction.activeOpacity}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${name} is selected for ${format(day, 'EEEE')}. Choose another night`}
    >
      <Text style={[styles.meta, styles.pickedDayText]} numberOfLines={1}>
        {`Selected for ${format(day, 'EEEE')}`}
      </Text>
      <Ionicons name="chevron-down" size={iconSize.xs} color={colors.accentText} />
    </TouchableOpacity>
  );

  const toggleSelect = (key: string) => {
    if (saving || landedOn.has(key)) return;
    haptics.tap();
    setSelected(prev => {
      if (prev.has(key)) {
        const next = new Set(prev);
        next.delete(key);
        return next;
      }
      if (landedOn.size + prev.size >= openDays.length) return prev;
      return new Set(prev).add(key);
    });
    setSaveErrors(prev => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  };

  // ==== the AI half: generating, dismissing, drafting a real recipe ====

  const generate = useCallback(async () => {
    const opening = openings.begin();
    setGenerating(true);
    setGenerateError(null);
    // Ideas already picked stay, whatever the new batch holds. A pick names
    // its idea by id (`selected`), so swapping the list out wholesale left a
    // pick pointing at an idea that no longer existed: Save counted it,
    // "Save (1)", and then planned nothing.
    const keepPicked = (prev: MealIdea[]) => prev.filter(i => selectedRef.current.has(`idea:${i.id}`));
    try {
      const result = await suggestMealIdeas(
        [...(plannedTitles ?? [])],
        [...(recentTitles ?? [])],
        slotsToFill ?? openDays.length,
        hints,
        [...expiringItemHints],
      );
      // The service dedupes against the context it was given; the recipe box
      // is the other half of "new". A dish the user already owns isn't an
      // idea — if it fits this week the offline ranking above should be the
      // one offering it, with its real ingredients behind it. Keyed the way
      // the box itself is (`recipeNameKey`), so a near-spelling of a saved
      // recipe is held back rather than offered and then refused at Save.
      // Closed while the ideas were being written (Cancel, or a swipe down):
      // the reset on close already cleared the list, and a batch landing
      // after it was the next opening's first screen.
      if (!openings.isCurrent(opening)) return;
      const owned = new Set(allRecipes.map(r => r.nameKey));
      const fresh = result.filter(i => !owned.has(recipeNameKey(i.title)));
      setIdeas(prev => {
        const kept = keepPicked(prev);
        const keptKeys = new Set(kept.map(i => recipeNameKey(i.title)));
        return [...kept, ...fresh.filter(i => !keptKeys.has(recipeNameKey(i.title)))];
      });
    } catch (e) {
      if (!openings.isCurrent(opening)) return;
      setIdeas(keepPicked);
      setGenerateError(describeAIError(e));
    } finally {
      // The reset on close already lowered it, and the next opening may have
      // a request of its own under way.
      if (openings.isCurrent(opening)) setGenerating(false);
    }
  }, [plannedTitles, recentTitles, expiringItemHints, allRecipes, slotsToFill, openDays.length, hints]);

  const dismissIdea = (idea: MealIdea) => {
    haptics.tap();
    const key = `idea:${idea.id}`;
    setIdeas(prev => prev.filter(i => i.id !== idea.id));
    setSelected(prev => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setSaveErrors(prev => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  };

  /**
   * Drafts an idea's shopping list and saves it as a real recipe. Doesn't
   * plan it — Save does that once this resolves, so a failure here never
   * leaves a planned entry pointing at nothing.
   */
  const saveIdeaAsRecipe = useCallback(async (idea: MealIdea): Promise<Recipe> => {
    // Already in the box: plan that one rather than paying for a draft the
    // box will refuse. A drafted recipe is filed under no book, so that's the
    // only place a clash can be.
    const owned = recipeInBook(allRecipes, idea.title, null);
    if (owned) return owned;
    const drafted = await draftMealRecipe(idea.title, [...aisleOrder], null);
    const draft = mealIdeaRecipeDraft(idea, drafted.ingredients, drafted);
    if (!draft.name) throw new Error('IDEA_NAME_EMPTY');
    // addRecipe refuses a name already filed under no book; land on the
    // existing recipe rather than telling the user no, as it is: the draft is
    // for a new recipe, and appending its ingredients, steps and notes onto
    // the one already saved would rewrite it.
    const recipe = addRecipe(draft.name);
    if (!recipe) {
      const existing = recipeInBook(allRecipes, draft.name, null);
      if (!existing) throw new Error('IDEA_SAVE_FAILED');
      return existing;
    }
    if (draft.ingredients.length > 0) addStructuredIngredients(recipe.id, draft.ingredients);
    if (draft.notes) setNotes(recipe.id, draft.notes);
    setSource(recipe.id, draft.source);
    draft.steps.forEach(step => addStep(recipe.id, step));
    draft.prepTasks.forEach(task => {
      const added = addPrepTask(recipe.id, task.title);
      if (added && task.offsetDays !== added.offsetDays) {
        updatePrepTask(recipe.id, added.id, { offsetDays: task.offsetDays });
      }
    });
    return recipe;
  }, [
    aisleOrder, addRecipe, allRecipes, addStructuredIngredients,
    setNotes, setSource, addStep, addPrepTask, updatePrepTask,
  ]);

  /**
   * Commits every current pick: containers and recipes plan straight away,
   * ideas draft and save first. Each lands on the day `dayByKey` was already
   * showing for it. A failed idea keeps
   * its pick (so Save can be pressed again to retry) and doesn't consume a
   * day; the sheet only closes once nothing is left failing.
   */
  // ==== committing ====

  const handleSave = async () => {
    if (selected.size === 0) { Keyboard.dismiss(); onClose(); return; }
    setSaving(true);
    const toSave = allSuggestions.filter(s => selected.has(s.key));
    const errors = new Map<string, string>();
    const newlyLanded = new Map<string, Date>();
    for (const item of toSave) {
      const day = dayByKey.get(item.key);
      if (!day) continue;
      if (item.kind === 'leftover') {
        // Guarded rather than asserted: the rows only exist when the callback
        // does (see `fridge`), so this is the type narrowing, not a fallback.
        onPlanLeftover?.(item.leftover, dayKeyOf(day));
        newlyLanded.set(item.key, day);
      } else if (item.kind === 'recipe') {
        onPlan(item.recipe, dayKeyOf(day));
        newlyLanded.set(item.key, day);
      } else {
        setSavingKey(item.key);
        try {
          const recipe = await saveIdeaAsRecipe(item.idea);
          onPlan(recipe, dayKeyOf(day));
          newlyLanded.set(item.key, day);
        } catch (e) {
          const message = e instanceof Error && e.message === 'IDEA_NAME_EMPTY'
            ? 'The meal name was empty. Try again.'
            : e instanceof Error && e.message === 'IDEA_SAVE_FAILED'
              ? 'Couldn’t save to your recipe box. Try again.'
              : describeAIError(e);
          errors.set(item.key, message);
        }
      }
    }
    setSavingKey(null);
    setSaving(false);
    if (newlyLanded.size > 0) setLandedOn(prev => new Map([...prev, ...newlyLanded]));
    if (errors.size > 0) {
      // Something didn't save and the sheet is staying open to say so, which
      // is a failure however many of the others landed.
      haptics.error();
      setSaveErrors(errors);
      setSelected(new Set(errors.keys()));
    } else {
      haptics.success();
      Keyboard.dismiss();
      onClose();
    }
  };

  // Grouped by the recipe each line is actually written on — the root's own
  // lines first, then each component's under its own name — same convention
  // flattenRecipeIngredients' callers use elsewhere (RecipeToListSheet,
  // AddMealsToListSheet). Resolved to the defaults: a preview isn't a shop, so
  // there's nothing to pick an alternative for.
  //
  // Within a group, a line carries the section heading it opens, if any — the
  // recipe's own headings, from the same walk cook mode and the share text
  // read (ingredientHeadings). The walk runs over the flat list rather than
  // per group because it is the one that knows a recipe boundary resets the
  // section vocabulary, which is exactly where these groups are cut.
  // ==== the ingredient preview ====

  const previewGroups = useMemo(() => {
    if (!previewRecipe) return [];
    // Live, not persisted — see recipeComponents.ts's ChoiceResolution.onHand.
    const onHand = onHandNameKeys(groceryItems, new Date(), itemProducts);
    const flat = flattenRecipeIngredients(previewRecipe, recipesById, { onHand }, standingSwaps);
    const headings = ingredientHeadings(flat);
    const groups: { recipe: Recipe; items: { flat: FlatIngredient; section: string | null }[] }[] = [];
    flat.forEach((item, index) => {
      let group = groups.find(g => g.recipe.id === item.recipe.id);
      if (!group) { group = { recipe: item.recipe, items: [] }; groups.push(group); }
      group.items.push({ flat: item, section: headings[index].section });
    });
    return groups;
  }, [previewRecipe, recipesById, standingSwaps, groceryItems, itemProducts]);

  const openPreview = (recipe: Recipe) => { haptics.tap(); setPreviewRecipe(recipe); };

  /**
   * The preview only shows ingredients — for anything else (notes, steps,
   * cook history) the real recipe box is the answer, and there was no way to
   * get there from a suggestion short of dismissing this sheet, remembering
   * the name, and finding it again in Recipes. Closes both modals: an RN
   * `Modal` renders above the navigator, so the destination screen can't show
   * through it, same reasoning as `FocusSessionSheet`'s own cross-navigation.
   * That does mean any other picks made this session are lost — acceptable
   * for a "go look at this recipe" action, not for a silent side effect.
   */
  const openInRecipeBox = (recipe: Recipe) => {
    haptics.tap();
    setPreviewRecipe(null);
    Keyboard.dismiss();
    onClose();
    navigation.navigate('RecipeDetail', { recipeId: recipe.id });
  };

  // ==== rows ====

  /**
   * A container in the fridge, drawn the way the fridge card draws one: a
   * freshness dot and a tinted caption, so the same chilli reads the same on
   * both surfaces. No preview button — a leftover has no ingredient list to
   * open, and no pantry or cook-history signals for the same reason.
   *
   * The one thing this row says that the card doesn't is when a pick would
   * land *after* the day the container should have been eaten by
   * (`isPlannedPastKeepUntil`, the same call `LeftoverDragCard` makes over a
   * day it's hovering). It informs and never refuses, exactly as it does
   * there: a portion may be going in the freezer, or the keep-for was a guess.
   */
  const renderLeftoverRow = (leftover: Leftover) => {
    const key = `leftover:${leftover.id}`;
    const landedDay = landedOn.get(key);
    const isSelected = selected.has(key);
    const previewDay = dayByKey.get(key);
    const day = landedDay ?? (isSelected ? previewDay : undefined);
    const late = !!day && isPlannedPastKeepUntil(leftover, dayKeyOf(day));
    // liveFreshnessOf, not freshnessOf: a frozen container's day is suspended,
    // so tinting from it would glow red about food in no danger at all — the
    // same call, and the same reason, as the fridge card's own rows.
    const freshness = liveFreshnessOf(leftover);
    const tint = late
      ? colors.red
      : freshness ? freshnessColor(freshness, colors) : colors.textTertiary;
    // The dot always carries the freshness; the caption only carries it while
    // it *is* the freshness caption. Once a pick turns it into "will land on
    // Tuesday" the sentence has stopped being about the clock, and an orange
    // one there reads as a warning about a day that's perfectly fine. Late is
    // the exception, because then the day is exactly what's wrong with it.
    const captionTint = late ? colors.redText : day ? colors.textTertiary : tint;
    const facts = landedDay
      ? [`Planned for ${format(landedDay, 'EEEE')}`, ...(late ? ['Past its use-by'] : [])]
      : leftoverFacts(leftover);
    const disabled = saving || !!landedDay || (!isSelected && capacityFull);
    return (
      <TouchableOpacity
        style={[styles.row, !!landedDay && styles.rowDone, isSelected && !landedDay && styles.rowSelected]}
        activeOpacity={interaction.activeOpacity}
        onPress={() => toggleSelect(key)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled, selected: isSelected }}
        accessibilityLabel={landedDay
          ? `${leftover.title}, planned for ${format(landedDay, 'EEEE')}`
          : `${isSelected ? 'Deselect' : 'Select'} ${leftover.title}, from the fridge. ${leftoverFacts(leftover).join(', ')}`}
      >
        {/* The dot carries the freshness on its own, so the caption is never
            the only thing saying it — same pairing the fridge card makes. */}
        <View style={[styles.dot, { backgroundColor: tint }]} />
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={1}>{leftover.title}</Text>
          {isSelected && !landedDay && previewDay
            ? (
              <>
                {renderPickedDay(key, leftover.title, previewDay)}
                {late && <Text style={[styles.meta, { color: captionTint }]}>Past its use-by</Text>}
              </>
            )
            : <FactLines style={[styles.meta, { color: captionTint }]} facts={facts} />}
        </View>
        <Ionicons
          name={landedDay || isSelected ? 'checkmark-circle' : 'add-circle-outline'}
          size={iconSize.md}
          color={landedDay ? colors.green : isSelected ? colors.accent : disabled ? colors.textTertiary : colors.accent}
        />
      </TouchableOpacity>
    );
  };

  const renderRecipeRow = (recipe: Recipe) => {
    const key = `recipe:${recipe.id}`;
    const landedDay = landedOn.get(key);
    const isSelected = selected.has(key);
    const previewDay = dayByKey.get(key);
    const coverage = pantryByRecipeId?.get(recipe.id);
    const pantryLabels = coverage ? pantryCoverageFacts(coverage) : [];
    const pantryKnown = !!coverage && coverage.catalogMatches > 0;
    const cookHistory = describeLastCooked(recipe);
    const signalsLabel = [cookHistory, ...pantryLabels].filter(Boolean).join('. ');
    // Unpickable once every night has a pick, rather than a tap that quietly
    // does nothing — the caption above the list says why.
    const disabled = saving || !!landedDay || (!isSelected && capacityFull);
    return (
      <TouchableOpacity
        style={[styles.row, !!landedDay && styles.rowDone, isSelected && !landedDay && styles.rowSelected]}
        activeOpacity={interaction.activeOpacity}
        onPress={() => toggleSelect(key)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled, selected: isSelected }}
        accessibilityLabel={landedDay
          ? `${recipe.name}, planned for ${format(landedDay, 'EEEE')}`
          : `${isSelected ? 'Deselect' : 'Select'} ${recipe.name}. ${recipeRowFacts(recipe, null, { sharedName: sharedNames.has(recipe.nameKey), recipesById }).join(', ')}${signalsLabel ? `. ${signalsLabel}` : ''}`}
      >
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={1}>{recipe.name}</Text>
          {isSelected && !landedDay && previewDay ? renderPickedDay(key, recipe.name, previewDay) : (
            <FactLines
              style={styles.meta}
              facts={landedDay
                ? [`Planned for ${format(landedDay, 'EEEE')}`]
                : recipeRowFacts(recipe, null, { sharedName: sharedNames.has(recipe.nameKey), recipesById })}
            />
          )}
          {!landedDay && (pantryLabels.length > 0 || cookHistory) && (
            <View style={styles.signalRow}>
              {pantryLabels.map(pantryLabel => (
                <View key={pantryLabel} style={[styles.pantryBadge, pantryKnown ? styles.pantryBadgeKnown : styles.pantryBadgeUnknown]}>
                  <Text
                    style={[styles.pantryBadgeText, pantryKnown ? styles.pantryBadgeTextKnown : styles.pantryBadgeTextUnknown]}
                    numberOfLines={1}
                  >
                    {pantryLabel}
                  </Text>
                </View>
              ))}
              {cookHistory ? (
                <Text style={styles.cookHistory} numberOfLines={1}>{cookHistory}</Text>
              ) : null}
            </View>
          )}
        </View>
        <View style={styles.rowActions}>
          <HoverTouchable
            onPress={() => openPreview(recipe)}
            activeOpacity={interaction.activeOpacity}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`See ingredients for ${recipe.name}`}
          >
            <Ionicons name="information-circle-outline" size={iconSize.md} color={colors.textTertiary} />
          </HoverTouchable>
          <Ionicons
            name={landedDay || isSelected ? 'checkmark-circle' : 'add-circle-outline'}
            size={iconSize.md}
            color={landedDay ? colors.green : isSelected ? colors.accent : disabled ? colors.textTertiary : colors.accent}
          />
        </View>
      </TouchableOpacity>
    );
  };

  const renderIdeaRow = (idea: MealIdea) => {
    const key = `idea:${idea.id}`;
    const landedDay = landedOn.get(key);
    const isSelected = selected.has(key);
    const previewDay = dayByKey.get(key);
    const isSavingRow = saving && savingKey === key;
    const error = saveErrors.get(key) ?? null;
    const disabled = saving || !!landedDay || (!isSelected && capacityFull);
    return (
      <TouchableOpacity
        style={[styles.row, styles.ideaRow, !!landedDay && styles.rowDone, isSelected && !landedDay && styles.rowSelected]}
        activeOpacity={interaction.activeOpacity}
        onPress={() => toggleSelect(key)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled, selected: isSelected }}
        accessibilityLabel={landedDay
          ? `${idea.title}, planned for ${format(landedDay, 'EEEE')}`
          : `${isSelected ? 'Deselect' : 'Select'} ${idea.title}. Saves it to your recipe box on Save`}
      >
        <View style={styles.body}>
          <View style={styles.ideaTitleRow}>
            <Ionicons name="sparkles" size={iconSize.xs} color={colors.purple} />
            <Text style={styles.name} numberOfLines={1}>{idea.title}</Text>
          </View>
          {isSelected && !landedDay && previewDay
            ? (
              <>
                {renderPickedDay(key, idea.title, previewDay)}
                <Text style={styles.meta}>Saves to your recipe box</Text>
              </>
            )
            : (
              <Text style={styles.meta} numberOfLines={2}>
                {landedDay
                  ? `Planned for ${format(landedDay, 'EEEE')}\nSaved to your recipe box`
                  : (idea.blurb || 'A new idea. Saving adds it to your recipe box.')}
              </Text>
            )}
          {!landedDay && (
            <View style={styles.signalRow}>
              <View style={styles.ideaTag}>
                <Text style={styles.ideaTagText}>{IDEA_TAG}</Text>
              </View>
            </View>
          )}
          {!!error && <Text style={styles.ideaError}>{error}</Text>}
        </View>
        {landedDay ? (
          <Ionicons name="checkmark-circle" size={iconSize.md} color={colors.green} />
        ) : isSavingRow ? (
          <ActivityIndicator color={colors.purple} />
        ) : (
          <View style={styles.ideaActions}>
            <HoverTouchable
              onPress={() => dismissIdea(idea)}
              activeOpacity={interaction.activeOpacity}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel={`Dismiss ${idea.title}`}
              hitSlop={8}
            >
              <Ionicons name="close-circle-outline" size={iconSize.md} color={colors.textTertiary} />
            </HoverTouchable>
            <Ionicons
              name={isSelected ? 'checkmark-circle' : 'add-circle-outline'}
              size={iconSize.md}
              color={isSelected ? colors.purple : disabled ? colors.textTertiary : colors.purple}
            />
          </View>
        )}
      </TouchableOpacity>
    );
  };

  // The generation half of the sheet: the ask, the wait, the failure, and the
  // regenerate — all of it below the offline list, and none of it rendered at
  // all without a key or while a category filter is narrowing the list.
  const renderIdeaSection = () => {
    if (!aiIdeasEnabled || filter !== 'all') return null;
    return (
      <View style={styles.ideaSection}>
        <Text style={styles.sectionHeader}>New ideas</Text>
        {/* Stays up while the request is in flight — with no offline matches
            this section is the whole screen, and a spinner alone in it says
            nothing about what's being waited for. */}
        {ideas.length === 0 && !generateError && (
          <Text style={styles.sectionHint}>
            {recipes.length === 0
              ? 'Nothing in your recipe box fits this week, but Claude can suggest meals. Picks are saved as recipes when you Save.'
              : 'Claude can suggest meals you haven’t made before. Picks are saved as recipes when you Save.'}
          </Text>
        )}

        {!generating && (
          <>
            <FieldLabel>Preferences</FieldLabel>
            <TextField
              style={styles.hintInput}
              value={hints}
              onChangeText={setHints}
              placeholder="e.g. quick, vegetarian"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="done"
              onSubmitEditing={() => { if (!generating) generate(); }}
              accessibilityLabel="What kind of meals to suggest"
            />
          </>
        )}

        {generating ? (
          <View style={styles.generating}>
            <ActivityIndicator color={colors.purple} />
            <Text style={styles.generatingText}>Thinking up meals…</Text>
          </View>
        ) : generateError ? (
          <View style={styles.generateError}>
            <Text style={styles.generateErrorText}>{generateError}</Text>
            <InlineAction
              style={styles.generateRetry}
              label="Try again"
              icon="refresh"
              variant="neutral"
              surface="page"
              onPress={() => { haptics.tap(); generate(); }}
              accessibilityLabel="Try generating meal ideas again"
            />
          </View>
        ) : (
          <View style={styles.ideaCta}>
            <InlineAction
              label={ideas.length > 0 ? 'More ideas' : 'Invent meals'}
              icon={ideas.length > 0 ? 'refresh' : 'sparkles-outline'}
              tint={colors.purpleText}
              onPress={() => { haptics.tap(); generate(); }}
              accessibilityLabel={ideas.length > 0
                ? 'Generate more meal ideas'
                : 'Invent new meal ideas with Claude'}
            />
          </View>
        )}
      </View>
    );
  };

  // ==== render ====

  const nothingAtAll = filter === 'all' && recipes.length === 0 && cookAgainRecipes.length === 0
    && leadingGroups.every(g => g.recipes.length === 0)
    && fridge.length === 0 && ideas.length === 0 && !aiIdeasEnabled;
  // The fridge isn't counted here: a category filter hides it (see
  // filteredLeftovers), so a fridge full of containers is no reason to tell
  // someone their Breakfast filter matched something.
  const nothingForFilter = filter !== 'all'
    && filteredRecipes.length === 0 && filteredCookAgain.length === 0 && filteredIdeas.length === 0;

  // Picks, a typed hint, and a generated batch of ideas are all local until
  // Save — a swipe-down would otherwise drop any of them with no dialog.
  const handleCancel = () => {
    // Mid-save the Cancel button is disabled, but a swipe down reaches this
    // too, and closing then left the loop above planning into a closed sheet.
    if (saving) return;
    const dirty = selected.size > 0 || hints.trim() !== '' || ideas.length > 0;
    if (!dirty) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); });
  };

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title="Suggest meals"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} disabled={saving} minWidth={72} />}
          right={
            <SheetHeaderButton
              label={selected.size > 0 ? `Save (${selected.size})` : BUTTON_LABEL.save}
              role="confirm"
              onPress={handleSave}
              busy={saving}
              minWidth={72}
              accessibilityLabel={selected.size > 0 ? `Save ${selected.size} selected meals` : BUTTON_LABEL.save}
            />
          }
        />

        {availableMealTypes.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            {(['all', ...availableMealTypes] as const).map(type => {
              const active = filter === type;
              const label = type === 'all' ? 'All' : RECIPE_MEAL_TYPE_LABELS[type];
              return (
                <HoverTouchable
                  key={type}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setFilter(type); }}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter by ${label}`}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
                </HoverTouchable>
              );
            })}
          </ScrollView>
        )}

        {nothingAtAll ? (
          <View style={styles.centered}>
            <EmptyState
              icon="restaurant-outline"
              title="Nothing to suggest"
              subtitle="None of your recipes share enough with what’s in your grocery catalog yet."
            />
          </View>
        ) : nothingForFilter ? (
          <View style={styles.centered}>
            <EmptyState
              icon="restaurant-outline"
              title="Nothing in this category"
              subtitle={`No ${RECIPE_MEAL_TYPE_LABELS[filter as RecipeMealType].toLowerCase()} recipes match your catalog yet. Try All.`}
            />
          </View>
        ) : (
          <ScrollView
            ref={keyboardScroll.ref}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            {...keyboardScroll.props}
          >
            {/* The fridge leads, above the recipes and above the intro line
                that explains them: a container is a dinner that already exists
                and is the only one with a clock on it, so it's read before
                anything that would have to be cooked. Same order the screen
                behind this sheet puts LeftoversCard in, and for the same
                reason. */}
            {filteredLeftovers.length > 0 && (
              <View style={styles.fridgeSection}>
                <Text style={[styles.sectionHeader, styles.fridgeHeader]}>In the fridge</Text>
                {filteredLeftovers.map(leftover => (
                  <React.Fragment key={`leftover:${leftover.id}`}>{renderLeftoverRow(leftover)}</React.Fragment>
                ))}
              </View>
            )}
            {filteredLeading.map(group => (
              <View key={group.title} style={styles.cookAgainSection}>
                <Text style={[styles.sectionHeader, styles.cookAgainHeader]}>{group.title}</Text>
                {group.recipes.map(recipe => (
                  <React.Fragment key={`lead:${recipe.id}`}>{renderRecipeRow(recipe)}</React.Fragment>
                ))}
              </View>
            ))}
            {/* Recipes made often and made recently — kept separate from the
                pantry ranking below rather than merged into it, since the two
                rank by opposite signals (see cookAgainRecipes' own doc). */}
            {filteredCookAgain.length > 0 && (
              <View style={styles.cookAgainSection}>
                <Text style={[styles.sectionHeader, styles.cookAgainHeader]}>Cook again</Text>
                {filteredCookAgain.map(recipe => (
                  <React.Fragment key={`again:${recipe.id}`}>{renderRecipeRow(recipe)}</React.Fragment>
                ))}
              </View>
            )}
            {noOpenNights ? (
              <Text style={styles.intro}>There’s no open night left this week.</Text>
            ) : capacityFull ? (
              // Says why the rows have gone quiet. Reachable two ways: every
              // open night already has a pick, or a partial Save landed the
              // rest and left only a failed pick behind.
              <Text style={styles.intro}>
                Every open night has a pick now. Deselect one to swap it, or Save to add them.
              </Text>
            ) : filteredRecipes.length > 0 && (
              <Text style={styles.intro}>
                Made from what’s already in your grocery catalog. Tap to pick, then Save to plan them.
              </Text>
            )}
            {suggestions.map((item: MealSuggestion) => (
              <React.Fragment key={item.key}>
                {item.kind === 'recipe' ? renderRecipeRow(item.recipe) : renderIdeaRow(item.idea)}
              </React.Fragment>
            ))}
            {/* Where the ideas will land, above the section that asked for them. */}
            {generating && ideas.length === 0 && filter === 'all' && (
              <Skeleton label="Thinking up meals"><GhostIdeaRows rowStyles={styles} tag={IDEA_TAG} /></Skeleton>
            )}
            {renderIdeaSection()}
          </ScrollView>
        )}

        {/* Nested inside this sheet's own Modal, not a sibling — a sibling
            Modal would ask the screen behind this one to present a second
            sheet while this one is already up (same reasoning as
            GroceryItemSheet inside GroceryCatalogSheet, see CLAUDE.md). */}
        <SheetModal
          visible={!!previewRecipe}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setPreviewRecipe(null)}
        >
          {previewRecipe && (
            <View style={styles.root}>
              <SheetHeader
                title={previewRecipe.name}
                left={<SheetHeaderButton label="Close" role="cancel" onPress={() => setPreviewRecipe(null)} minWidth={72} />}
                right={
                  <SheetHeaderButton
                    label={selected.has(`recipe:${previewRecipe.id}`) ? 'Selected' : 'Select'}
                    role="confirm"
                    onPress={() => {
                      const key = `recipe:${previewRecipe.id}`;
                      if (!selected.has(key)) toggleSelect(key);
                      setPreviewRecipe(null);
                    }}
                    disabled={saving || !!landedOn.get(`recipe:${previewRecipe.id}`)
                      || (!selected.has(`recipe:${previewRecipe.id}`) && capacityFull)}
                    minWidth={72}
                  />
                }
              />
              <ScrollView contentContainerStyle={styles.previewList}>
                <FactLines style={styles.previewMeta} numberOfLines={2} facts={recipeFacts(previewRecipe, null, { recipesById })} />
                <View style={styles.previewLinkRow}>
                  <InlineAction
                    label="View full recipe"
                    icon="book-outline"
                    onPress={() => openInRecipeBox(previewRecipe)}
                    accessibilityLabel={`Open ${previewRecipe.name} in your recipe box`}
                  />
                </View>
                {!!previewRecipe.notes && <Text style={styles.previewNotes}>{previewRecipe.notes}</Text>}
                {previewGroups.length === 0 ? (
                  <Text style={styles.previewNotes}>This recipe has no ingredients yet.</Text>
                ) : previewGroups.map(group => (
                  <View key={group.recipe.id} style={styles.previewGroup}>
                    {group.recipe.id !== previewRecipe.id && (
                      <Text style={styles.sectionHeader}>From {group.recipe.name}</Text>
                    )}
                    {group.items.map(({ flat: { ingredient, swappedFrom }, section }) => {
                      const quantity = showContainerCount(convertQuantity(ingredient.quantity, unitSystem).text);
                      const stackQty = quantity.length > STACKED_QTY_LENGTH;
                      return (
                        <View key={ingredient.id}>
                          {!!section && (
                            <Text style={[styles.sectionHeader, styles.previewSectionHeader]}>
                              {section}
                            </Text>
                          )}
                          <View style={styles.previewIngredientRow}>
                            <View style={styles.previewIngredientText}>
                            <Text style={styles.previewIngredientName}>
                              {ingredient.name}{ingredient.prep ? `, ${ingredient.prep}` : ''}
                              {/* A swapped line always says what the recipe
                                  wrote. Inline here rather than on its own line:
                                  these rows are a compact preview, and the name
                                  is already carrying its prep clause. */}
                              {!!swappedFrom && (
                                <Text style={styles.previewSwap}>{` (${describeStandingSwap(swappedFrom)})`}</Text>
                              )}
                            </Text>
                            {/* A long amount would claim the row's width ahead of
                                the name, so it drops under it, as on the recipe page. */}
                            {stackQty && (
                              <Text style={[styles.previewIngredientQty, styles.previewIngredientQtyStacked]}>{quantity}</Text>
                            )}
                            </View>
                            {!!quantity && !stackQty && (
                              <Text style={styles.previewIngredientQty} numberOfLines={1}>{quantity}</Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </SheetModal>
      </View>
      {actionMenu.element}
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  // Accent, the same tint every other surface marks a swapped line with.
  previewSwap: { color: colors.accent },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  filterChip: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.bgSecondary,
  },
  filterChipActive: { backgroundColor: colors.accentFill },
  filterChipText: { fontSize: font.sm, lineHeight: lineHeight.sm, fontWeight: fontWeight.medium, color: colors.textSecondary },
  filterChipTextActive: { color: colors.onAccent },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  intro: {
    color: colors.textTertiary,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  list: { paddingBottom: spacing.xl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.bg,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
  },
  rowDone: { opacity: 0.6 },
  // A picked-but-not-saved row, distinct from rowDone: still fully
  // interactive (tapping it again drops the pick), just visibly chosen.
  rowSelected: { backgroundColor: `${colors.accent}14` },
  body: { flex: 1, gap: spacing.xxs },
  name: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
  meta: { fontSize: font.xs, color: colors.textTertiary, lineHeight: lineHeight.xs },
  // Accent, because it's a control: the night a pick lands on, tap to change.
  pickedDay: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, alignSelf: 'flex-start' },
  pickedDayText: { color: colors.accentText, flexShrink: 1 },
  signalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xxs },
  pantryBadge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  // Green tint once there's real purchase history behind the number — the
  // same "known and good news" treatment probablyHave gets everywhere else
  // in the grocery flow. Neutral (no color claim) when there's nothing to
  // judge from yet, so an untracked recipe doesn't read as "0% on hand".
  pantryBadgeKnown: { backgroundColor: `${colors.green}26` },
  pantryBadgeUnknown: { backgroundColor: colors.bgTertiary },
  pantryBadgeText: { fontSize: font.xs, fontWeight: fontWeight.medium },
  pantryBadgeTextKnown: { color: colors.greenText },
  pantryBadgeTextUnknown: { color: colors.textTertiary },
  cookHistory: { fontSize: font.xs, color: colors.textTertiary, flexShrink: 1 },

  // An idea is deliberately a *different object* from a recipe row, not a
  // recipe row with a badge: a dashed purple edge on the same card, which
  // reads as "provisional" at a glance and can't be mistaken for one of the
  // user's own recipes while scrolling past.
  ideaRow: {
    borderWidth: border.sm,
    borderStyle: 'dashed',
    borderColor: `${colors.purple}66`,
  },
  ideaTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  ideaTag: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    backgroundColor: `${colors.purple}26`,
  },
  ideaTagText: { fontSize: font.xs, fontWeight: fontWeight.medium, color: colors.purpleText },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ideaActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ideaError: { fontSize: font.xs, color: colors.redText, marginTop: spacing.xs },

  ideaSection: { marginTop: spacing.lg, paddingHorizontal: spacing.md, gap: spacing.sm },
  cookAgainSection: { paddingTop: spacing.md, gap: spacing.xxs },
  cookAgainHeader: { paddingHorizontal: spacing.md, marginBottom: spacing.xs },
  fridgeSection: { paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.xxs },
  fridgeHeader: { paddingHorizontal: spacing.md, marginBottom: spacing.xs },
  // The same 8pt dot the fridge card uses, so one container reads the same on
  // both surfaces.
  dot: { width: 8, height: 8, borderRadius: 4 },
  sectionHeader: { ...sheetHead(colors) },
  sectionHint: { fontSize: font.sm, color: colors.textTertiary, lineHeight: lineHeight.sm },
  // No lineHeight on a TextInput — see CLAUDE.md; minHeight is what keeps the
  // box from resizing.
  hintInput: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 40,
    color: colors.text,
    fontSize: font.md,
  },
  ideaCta: { alignItems: 'flex-start' },
  generating: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  generatingText: { fontSize: font.sm, color: colors.textSecondary },
  generateError: { gap: spacing.sm, alignItems: 'flex-start' },
  generateRetry: { alignSelf: 'flex-end', marginTop: spacing.xs },
  generateErrorText: { fontSize: font.sm, color: colors.redText, lineHeight: lineHeight.sm },

  previewList: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  previewMeta: { fontSize: font.sm, color: colors.textTertiary, lineHeight: lineHeight.sm },
  // alignItems:'flex-start' so the pill sizes to its label instead of
  // stretching to the ScrollView's full width, same as ideaCta above.
  previewLinkRow: { alignItems: 'flex-end' },
  previewNotes: { fontSize: font.sm, color: colors.textSecondary, lineHeight: lineHeight.sm },
  previewGroup: { gap: spacing.xs },
  // Clear of the row above it; the rows' own hairlines already separate them,
  // so the heading needs the gap rather than a rule of its own.
  previewSectionHeader: { marginTop: spacing.md, marginBottom: spacing.xs },
  previewIngredientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.xsm,
    borderBottomWidth: border.hairline,
    borderBottomColor: colors.separator,
  },
  previewIngredientText: { flex: 1 },
  previewIngredientName: { fontSize: font.md, color: colors.text },
  previewIngredientQty: { fontSize: font.sm, color: colors.textTertiary },
  previewIngredientQtyStacked: { marginTop: spacing.xxs },
});
