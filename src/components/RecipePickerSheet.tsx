import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Animated,
  PanResponder,
  Keyboard,
  Platform,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { FactLines } from './FactLines';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ThumbIcon } from './ThumbIcon';
import { useShallow } from 'zustand/react/shallow';
import { SafeBlurView } from './SafeBlurView';
import { EmptyState } from './EmptyState';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, animation, interaction, sheetBottomInset, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { SegmentedControl } from './SegmentedControl';
import { mealPickerShelves, pickerSavedMeals } from '../utils/mealPicker';
import { useRecipeStore } from '../store/useRecipeStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { useCurrentSavedMeals } from '../hooks/useCurrentSavedMeals';
import { savedMealCalories } from '../utils/foodLog';
import { rankRecipes, recipeRowFacts, cleanRecipeName, sharedRecipeNameKeys } from '../utils/recipeUtils';
import { recipeMap } from '../utils/recipeComponents';
import { slotLabel } from '../utils/mealPlan';
import { leftoverFacts, liveFreshnessOf, liveLeftovers, mealTitleForLeftover } from '../utils/leftovers';
// The colour ladder lives with the card that established it rather than in
// utils/leftovers, which is deliberately store- and theme-free so jest's node
// env can reach it without loading a renderer.
import { freshnessColor } from './LeftoversCard';
import { SheetScrim } from './SheetScrim';
import { MEAL_SLOTS, RECIPE_NAME_MAX_LENGTH, type Leftover, type MealPlanEntry, type MealSlot } from '../types';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { useFilterField } from '../hooks/useFilterField';
import { FieldClearButton } from './FieldClearButton';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayDock } from '../utils/frameWidth';
import { POOL_DAY_KEY } from '../utils/weekPool';
import { TextField } from './TextField';

export interface MealPick {
  /**
   * The day key this pick is for, handed back rather than left for `onPlan`
   * to re-read off whatever screen state opened the sheet — the same
   * self-contained-callback shape `MealPlanEntry`'s own fields get everywhere
   * else. Matters most on `onPlanned`'s batch: by the time that fires, the
   * caller's own "which day is being planned" state has already been cleared
   * by `onClose`.
   */
  date: string;
  slot: MealSlot;
  recipeId: string | null;
  /** Set when the plan is a tracked leftover. Null for a recipe or free text. */
  leftoverId: string | null;
  title: string;
}

interface Props {
  visible: boolean;
  /** The day being planned, as a `YYYY-MM-DD` key — handed back on every MealPick. */
  dayKey: string;
  /** "Tue Aug 5" — names the day being planned, so the sheet doesn't need the calendar. */
  dayLabel: string;
  /**
   * The slot to open on absent a `forceSlot` or a remembered `lastPickedSlot`
   * — the earliest of the day's meals with nothing planned yet (see
   * `earliestUnplannedSlot`), computed by the caller (`MealPlanScreen`) from
   * `dayKey`'s own entries.
   */
  defaultSlot: MealSlot;
  /**
   * A slot the *caller* has already established, which beats both the session's
   * remembered slot and `defaultSlot`.
   *
   * The distinction `defaultSlot` alone can't draw: it is still a guess — an
   * educated one now, but a day can have more than one slot open and this
   * doesn't know which the user is here for — and `lastPickedSlot` rightly
   * overrides a guess. A meal task's link is not a guess — "Choose lunch"
   * named the slot before the sheet opened, and re-tapping the Lunch chip
   * because the last thing planned was a dinner is exactly the re-answering
   * the row exists to save. Omit it everywhere the user is picking a slot as
   * much as a meal (the + on a day).
   */
  forceSlot?: MealSlot | null;
  /** Writes the pick immediately. Returns null if the store refused it (a title that cleans to nothing). */
  onPlan: (pick: MealPick) => MealPlanEntry | null;
  /**
   * Fires once, after the sheet has fully dismissed, carrying every entry
   * picked this session (omitted if none were). Deferred the same way
   * `PlanMealSheet.onPlanned` defers its own single entry — planning can
   * raise the "Add prep tasks?" alert, and a native alert presented from
   * underneath a `Modal` that's still on screen is the "already presenting"
   * case that cost this sheet its offer the first time (see `pick`).
   * Generalized to a batch because, unlike that sheet, this one supports
   * picking more than once before closing — see `planned` below.
   */
  onPlanned?: (entries: MealPlanEntry[]) => void;
  /** Undoes a pick made this session — tapping a row a second time. */
  onUnplan: (id: string) => void;
  onClose: () => void;
  /**
   * The week around `dayKey`, offered as chips so the next night can be
   * planned without closing: Wednesday's dinner, then Thursday's. Omit for a
   * picker about one day only (a meal task's "Choose dinner"). A chip keyed
   * `POOL_DAY_KEY` means "this week, no day yet" and hides the slot chips.
   */
  weekDays?: { key: string; label: string; short: string }[];
}

/** Enough to scan without virtualizing; the search field reaches the rest. */
const MAX_ROWS = 30;

/**
 * The slot the last pick used, remembered for as long as the app is running.
 *
 * `defaultSlot` seeds the first open of a session and each pick moves this
 * on — it used to be the only thing this sheet ever remembered, which meant
 * someone who plans lunches re-tapped the same chip on every single open,
 * forever (#1368), because the default back then was a flat "dinner"
 * regardless of the day.
 *
 * Deliberately module state rather than a setting: it's a guess about what
 * you're doing right now, not a preference about how the app should behave,
 * and it should not survive a relaunch into next week's planning session.
 */
let lastPickedSlot: MealSlot | null = null;

/** Kept clear above the lifted sheet so its title never slides under the status bar. */
const TOP_INSET = 72;

/**
 * Puts something on a night: a recipe from the box, a tracked leftover out of
 * the fridge, or whatever the user types.
 *
 * **The free-text half is not a fallback.** "Leftovers" and "out" are real
 * answers, so the typed name is offered as its own row at the top of the list
 * rather than hidden behind a mode switch — an entry made that way holds its
 * place on the week and counts toward the header's total exactly like a
 * recipe-backed one does (see MealPlanEntry.recipeId).
 *
 * **Picking a leftover does not use it up.** A big pot feeds two dinners, so
 * planning against one leaves it in the fridge — "was that the last of it?"
 * is asked later, when the meal is actually marked cooked (see
 * MealPlanScreen's markCooked), not here before it's been eaten. See
 * Leftover.finishedAt.
 *
 * **A pick doesn't close the sheet any more (#1384).** "Chicken and a salad"
 * is a real dinner — `MealPlanEntry.sortOrder` has no `UNIQUE(date, slot)` on
 * purpose — so the sheet stays open after each pick, the hint above the chips
 * becomes a running confirmation, and the card at the bottom relabels itself
 * from "Cancel" to "Done" once there's something to be done with. Closing is
 * still the only moment `onPlanned` fires, batched over everything picked
 * this session, for the same reason a single pick used to close before
 * calling back at all: planning can raise the "Add prep tasks?" alert, and
 * that can't be presented while this Modal is still up.
 */
export function RecipePickerSheet({ visible, dayKey, dayLabel, defaultSlot, forceSlot = null, onPlan, onPlanned, onUnplan, onClose, weekDays }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { height: windowHeight } = useWindowDimensions();

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // Recipes another recipe shares a name with lead their subtitle with the book.
  const sharedNames = useMemo(() => sharedRecipeNameKeys(recipes), [recipes]);
  const libraryById = useMemo(() => recipeMap(recipes), [recipes]);
  const leftovers = useLeftoverStore(useShallow(s => s.leftovers));
  const savedMeals = useCurrentSavedMeals(useSavedMealsStore(useShallow(s => s.meals)));
  const { query, clear: clearQuery, props: filterField, inputRef: searchInputRef } = useFilterField();
  const [slot, setSlot] = useState<MealSlot>(defaultSlot);
  // The day being planned now, which the week's chips move; opens on `dayKey`.
  const [day, setDay] = useState(dayKey);
  const shownDayLabel = weekDays?.find(d => d.key === day)?.label ?? dayLabel;
  /** Every entry picked so far this session, in the order they landed. */
  const [planned, setPlanned] = useState<MealPlanEntry[]>([]);

  const typed = cleanRecipeName(query);

  // What's already been picked for the *current* slot this session, so a row
  // can say "you already added this" instead of just silently stacking a
  // second entry when a tap that landed doesn't look like it did anything.
  // Keyed by slot: switching the chip to plan the same dish for a different
  // meal is a real, deliberate second pick, not the accidental repeat this
  // is guarding against.
  const pickedThisSlot = useMemo(() => {
    const keys = new Map<string, string>();
    for (const entry of planned) {
      if (entry.slot !== slot || entry.date !== day) continue;
      const key = entry.recipeId ? `r:${entry.recipeId}` : entry.leftoverId ? `l:${entry.leftoverId}` : `t:${entry.title.toLowerCase()}`;
      keys.set(key, entry.id);
    }
    return keys;
  }, [planned, slot, day]);

  // Matched on a plain substring rather than through rankRecipes: the fridge
  // holds a handful of rows the user put there this week, so there is nothing
  // for a ranker to disambiguate, and a fuzzy match would put a leftover under
  // a query that was clearly reaching for a recipe.
  const fridge = useMemo(() => {
    const live = liveLeftovers(leftovers);
    const q = query.trim().toLowerCase();
    return q ? live.filter(l => l.title.toLowerCase().includes(q)) : live;
  }, [leftovers, query]);
  // Food-log saved meals, offered as named meals: planning one writes its name
  // only, with no recipe behind it, so nothing reaches the grocery list.
  const savedShown = useMemo(() => pickerSavedMeals(savedMeals, query), [savedMeals, query]);
  // With nothing typed, the box is shelved: Up Next, then loved recipes gone
  // quiet, then the rest (mealPickerShelves). A search is one ranked list.
  const shelves = useMemo(
    () => (query.trim() ? null : mealPickerShelves(recipes, new Date(), MAX_ROWS)),
    [query, recipes],
  );
  const matches = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed && shelves) return [...shelves.upNext, ...shelves.lovedResting, ...shelves.rest];
    return rankRecipes(trimmed, recipes).slice(0, MAX_ROWS);
  }, [query, recipes, shelves]);
  // Where each shelf starts in `matches`, for its caption.
  const shelfCaptions = useMemo(() => {
    const captions = new Map<number, string>();
    if (!shelves) return captions;
    const { upNext, lovedResting, rest } = shelves;
    if (upNext.length > 0) captions.set(0, 'Up next');
    if (lovedResting.length > 0) captions.set(upNext.length, 'Loved, not cooked lately');
    if (rest.length > 0 && (upNext.length > 0 || lovedResting.length > 0)) {
      captions.set(upNext.length + lovedResting.length, 'All recipes');
    }
    return captions;
  }, [shelves]);

  // The typed line only earns a row when it isn't just the name of a recipe
  // already offered above it — two rows planning the same dinner, one of them
  // silently losing the link to its ingredients, is the confusing version.
  const showFreeText =
    !!typed
    && !matches.some(r => r.name.toLowerCase() === typed.toLowerCase())
    && !savedShown.some(m => m.name.toLowerCase() === typed.toLowerCase());

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;
  const keyboardOffset = useRef(new Animated.Value(0)).current;
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Read at the moment the sheet opens, not as an effect dependency:
  // `defaultSlot` is now computed from live meal-plan entries (the earliest
  // still-unplanned one), which change every time a pick lands — including
  // this sheet's own picks, mid multi-pick session. Putting it in the effect
  // below would re-run on every one of those, wiping `planned` and losing
  // every entry picked before the last one from the batch `onPlanned` fires.
  const defaultSlotRef = useRef(defaultSlot);
  defaultSlotRef.current = defaultSlot;
  const dayKeyRef = useRef(dayKey);
  dayKeyRef.current = dayKey;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, e => {
      const height = e.endCoordinates?.height ?? 0;
      setKeyboardHeight(height);
      Animated.spring(keyboardOffset, {
        toValue: -height, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      Animated.spring(keyboardOffset, {
        toValue: 0, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    clearQuery();
    setSlot(forceSlot ?? lastPickedSlot ?? defaultSlotRef.current);
    setDay(dayKeyRef.current);
    setPlanned([]);
    keyboardOffset.setValue(0);
    setKeyboardHeight(0);
    sheet.show();
    // Same fix as QuickSearchModal's own field: the sheet stays mounted
    // across opens, so nothing else focuses this one.
    searchInputRef.current?.focus();
  }, [visible, forceSlot]);

  const dismiss = () => {
    Keyboard.dismiss();
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
      // Deferred to here rather than fired as each pick lands — see onPlanned
      // on the props, and `pick`/`pickLeftover` below.
      if (planned.length > 0) onPlanned?.(planned);
    });
  };

  // The responder is built once, so it calls the latest `dismiss` through a
  // ref: its own first-render copy saw `planned` as empty forever, and a swipe
  // down skipped the prep-task offer every other way out makes.
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) dismissRef.current();
        else sheet.restore();
      },
    })
  ).current;

  // `slot` is read at tap time rather than captured, so the chips can be changed
  // after a search has been typed without the pick going to the old one.
  //
  // A pick no longer closes the sheet — it writes in place and joins `planned`,
  // so a second dish for the same dinner is another tap rather than a reopen
  // (#1384). The query clears so the list is back to browsing for whatever's
  // next. `onPlan` can still refuse (a title that cleans to nothing), in which
  // case there's nothing to show and nothing to add to the batch.
  //
  // The prep-task offer this used to fire inline is why picks close the sheet
  // at all elsewhere in the app — presenting it from underneath a live `Modal`
  // is the "already presenting" case. It's deferred to `dismiss` now instead,
  // batched over everything picked this session — see `onPlanned` on the props.
  const pick = (recipeId: string | null, title: string) => {
    haptics.success();
    lastPickedSlot = slot;
    const entry = onPlan({ date: day, slot, recipeId, leftoverId: null, title });
    if (!entry) return;
    setPlanned(prev => [...prev, entry]);
    clearQuery();
  };

  /**
   * Un-picks a row picked earlier this session — the second tap on a row
   * already showing its checkmark. Without this, that tap fell straight
   * through to `pick`/`pickLeftover` and silently planned the same dish a
   * second time, since neither ever checked `pickedThisSlot` before writing;
   * tapping a row that looks selected is a request to take it back, not to
   * double it. `onUnplan` is `removeEntry`, which already owns dropping the
   * entry's cook task and calendar event, so this only has to drop it out of
   * `planned` too.
   */
  const unpick = (entryId: string) => {
    haptics.tap();
    onUnplan(entryId);
    setPlanned(prev => prev.filter(e => e.id !== entryId));
  };

  /**
   * Plans a tracked leftover onto the night, and *only* that — the container
   * stays in the fridge with its clock running. "Was that the last of it?"
   * is asked later, when the meal is actually marked cooked — see
   * MealPlanScreen's markCooked — not here, before it's even been eaten.
   *
   * The title is captured at plan time (mealTitleForLeftover) rather than
   * resolving it live like a recipe name does — it's the leftover's own title,
   * not the recipe's.
   *
   * `recipeId` stays null even when the leftover knows which recipe made it —
   * the two backings are mutually exclusive on purpose. Carrying both would
   * hand titleForEntry a recipe to resolve, and the live recipe name winning
   * is exactly what would replace the leftover's own title on the row.
   */
  const pickLeftover = (leftover: Leftover) => {
    haptics.success();
    lastPickedSlot = slot;
    // Writes in place and joins `planned`, same as `pick` above.
    const entry = onPlan({
      date: day,
      slot,
      recipeId: null,
      leftoverId: leftover.id,
      title: mealTitleForLeftover(leftover),
    });
    if (!entry) return;
    setPlanned(prev => [...prev, entry]);
    clearQuery();
  };

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={dismiss}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={dismiss} />

      <Animated.View
        onLayout={sheet.onCardLayout}
        style={[
          styles.sheetOuter,
          { maxHeight: windowHeight - keyboardHeight - TOP_INSET },
          { transform: [{ translateY: Animated.add(translateY, keyboardOffset) }] },
        ]}
      >
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          {/* Still no "Done" beside the title — the bottom card below the list
              carries that job now, and only once there's something to be done
              about (see the card's own label). A text field with nothing next
              to it reading "commit what I typed" was the misleading half
              (#1378); a picked dish is a different, unambiguous thing to
              confirm. */}
          <View style={styles.sheetHeaderRow}>
            <Text style={styles.sheetTitle}>Plan {shownDayLabel}</Text>
          </View>
          <Text style={styles.sheetHint}>
            {planned.length > 0
              ? `${planned[planned.length - 1].title} added. Pick another, or tap Done.`
              : 'Pick a recipe or type what you’re having. “Leftovers” works too.'}
          </Text>

          {!!weekDays && weekDays.length > 1 && (
            <View style={styles.segment}>
              <SegmentedControl
                options={weekDays.map(d => ({ value: d.key, label: d.short, accessibilityLabel: d.label }))}
                value={day}
                onChange={setDay}
              />
            </View>
          )}
          {/* A meal with no day has no slot either. */}
          {day !== POOL_DAY_KEY && (
          <View style={styles.segment}>
            <SegmentedControl
              options={MEAL_SLOTS.map(s => ({ value: s, label: slotLabel(s) }))}
              value={slot}
              onChange={setSlot}
            />
          </View>
          )}

          <View style={styles.searchWrap}>
            <Ionicons name="search" size={15} color={colors.textTertiary} />
            <TextField
              style={styles.searchInput}
              {...filterField}
              placeholder="Search recipes, or type a meal"
              placeholderTextColor={colors.textTertiary}
              autoCorrect={false}
              maxLength={RECIPE_NAME_MAX_LENGTH}
              returnKeyType="done"
              onSubmitEditing={() => { if (typed) pick(null, typed); }}
              accessibilityLabel="Search recipes, or type a meal"
            />
            <FieldClearButton query={query} onClear={clearQuery} />
          </View>

          <ScrollView style={styles.list} bounces={false} keyboardShouldPersistTaps="handled">
            {showFreeText && (
              <TouchableOpacity
                style={styles.row}
                onPress={() => pick(null, typed)}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Plan ${typed}`}
              >
                <View style={[styles.rowIcon, { backgroundColor: colors.bgTertiary }]}>
                  <Ionicons name="create-outline" size={16} color={colors.textSecondary} />
                </View>
                <View style={styles.rowInfo}>
                  <Text style={styles.rowName} numberOfLines={1}>{typed}</Text>
                  <Text style={styles.rowHint}>Name only, no recipe</Text>
                </View>
                <Ionicons name="add" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}

            {/* Above the recipes on purpose: what's already cooked and going off
                is the answer the user should reach for first, and it's the only
                one with a deadline attached. */}
            {fridge.length > 0 && (
              <>
                {showFreeText && <View style={styles.inlineSep} />}
                <Text style={styles.listSection}>In the fridge</Text>
                {fridge.map((leftover, idx) => {
                  // liveFreshnessOf, same as the fridge card's rows: a frozen
                  // container has no live day to be urgent about.
                  const live = liveFreshnessOf(leftover);
                  const tint = live ? freshnessColor(live, colors) : colors.textTertiary;
                  const pickedId = pickedThisSlot.get(`l:${leftover.id}`);
                  return (
                    <React.Fragment key={leftover.id}>
                      {idx > 0 && <View style={styles.inlineSep} />}
                      <TouchableOpacity
                        style={[styles.row, pickedId && styles.rowPicked]}
                        onPress={() => (pickedId ? unpick(pickedId) : pickLeftover(leftover))}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityState={{ selected: !!pickedId }}
                        accessibilityLabel={pickedId
                          ? `Remove ${leftover.title} from ${slotLabel(slot)}`
                          : `Plan ${leftover.title}. ${leftoverFacts(leftover).join(', ')}`}
                      >
                        <View style={[styles.rowIcon, { backgroundColor: colors.bgTertiary }]}>
                          <Ionicons name="snow-outline" size={16} color={tint} />
                        </View>
                        <View style={styles.rowInfo}>
                          <Text style={styles.rowName} numberOfLines={1}>{leftover.title}</Text>
                          <FactLines style={[styles.rowHint, { color: tint }]} facts={leftoverFacts(leftover)} />
                        </View>
                        {pickedId
                          ? <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
                          : <Ionicons name="add" size={16} color={colors.textTertiary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </>
            )}

            {/* Below the fridge, above the recipes: a saved meal is a thing the
                person already eats, but it has no recipe behind it, so it sits
                apart from the box. Planned by name, the same as a typed meal. */}
            {savedShown.length > 0 && (
              <>
                {showFreeText && fridge.length === 0 && <View style={styles.inlineSep} />}
                <Text style={styles.listSection}>Saved meals</Text>
                {savedShown.map((meal, idx) => {
                  const pickedId = pickedThisSlot.get(`t:${meal.name.toLowerCase()}`);
                  const calories = savedMealCalories(meal.items);
                  const facts = [
                    `${meal.items.length} ${meal.items.length === 1 ? 'item' : 'items'}`,
                    ...(calories !== null ? [`${calories} cal`] : []),
                  ];
                  return (
                    <React.Fragment key={meal.id}>
                      {idx > 0 && <View style={styles.inlineSep} />}
                      <TouchableOpacity
                        style={[styles.row, pickedId && styles.rowPicked]}
                        onPress={() => (pickedId ? unpick(pickedId) : pick(null, meal.name))}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityState={{ selected: !!pickedId }}
                        accessibilityLabel={pickedId
                          ? `Remove ${meal.name} from ${slotLabel(slot)}`
                          : `Plan ${meal.name}. Saved meal, ${facts.join(', ')}`}
                      >
                        <View style={[styles.rowIcon, { backgroundColor: colors.bgTertiary }]}>
                          <Ionicons name="nutrition-outline" size={16} color={colors.textSecondary} />
                        </View>
                        <View style={styles.rowInfo}>
                          <Text style={styles.rowName} numberOfLines={1}>{meal.name}</Text>
                          <FactLines style={styles.rowHint} facts={facts} />
                        </View>
                        {pickedId
                          ? <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
                          : <Ionicons name="add" size={16} color={colors.textTertiary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </>
            )}
            {matches.length > 0 && !shelfCaptions.has(0) && (fridge.length > 0 || savedShown.length > 0) && (
              <Text style={styles.listSection}>Recipes</Text>
            )}

            {matches.length === 0 && !showFreeText && fridge.length === 0 && savedShown.length === 0 ? (
              <View style={styles.emptyWrap}>
                <EmptyState
                  icon="restaurant-outline"
                  title={query.trim() ? 'No matches' : 'No recipes yet'}
                  subtitle={query.trim()
                    ? 'Nothing in your recipe box is called that.'
                    : 'Type what you’re having. You don’t need a recipe.'}
                />
              </View>
            ) : (
              matches.map((recipe, idx) => {
                const pickedId = pickedThisSlot.get(`r:${recipe.id}`);
                const caption = shelfCaptions.get(idx);
                return (
                  <React.Fragment key={recipe.id}>
                    {caption && <Text style={styles.listSection}>{caption}</Text>}
                    {/* The "Recipes" caption already separates this run from the
                        fridge above it, so the first row only takes a rule when
                        it's butting straight up against the free-text one. */}
                    {!caption && (idx > 0 || (showFreeText && fridge.length === 0 && savedShown.length === 0)) && <View style={styles.inlineSep} />}
                    <TouchableOpacity
                      style={[styles.row, pickedId && styles.rowPicked]}
                      onPress={() => (pickedId ? unpick(pickedId) : pick(recipe.id, recipe.name))}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !!pickedId }}
                      accessibilityLabel={pickedId
                        ? `Remove ${recipe.name} from ${slotLabel(slot)}`
                        : `Plan ${recipe.name}. ${recipeRowFacts(recipe, null, { sharedName: sharedNames.has(recipe.nameKey), recipesById: libraryById }).join(', ')}`}
                    >
                      <View style={[styles.rowIcon, { backgroundColor: colors.accentSubtle }]}>
                        <Ionicons name="restaurant-outline" size={16} color={colors.accent} />
                      </View>
                      <View style={styles.rowInfo}>
                        <Text style={styles.rowName} numberOfLines={1}>{recipe.name}</Text>
                        <FactLines style={styles.rowHint} facts={recipeRowFacts(recipe, null, { sharedName: sharedNames.has(recipe.nameKey), recipesById: libraryById })} />
                      </View>
                      {pickedId
                        ? <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
                        : recipe.vote === 'loved' && <ThumbIcon size={13} color={colors.orangeText} />}
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })
            )}
            {/* The browse list is capped, so it says so rather than reading as
                the whole box. */}
            {!!shelves && shelves.total > matches.length && (
              <Text style={styles.moreNote}>
                Showing {matches.length} of {shelves.total} recipes. Search for more.
              </Text>
            )}
          </ScrollView>
        </View>

        {/* "Cancel" until something's actually been planned, "Done" once it
            has — closing no longer un-plans a pick, so calling that Cancel
            past the first one would be a promise the tap doesn't keep. */}
        <TouchableOpacity style={styles.cancelCard} onPress={dismiss} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
          <Text style={styles.cancelLabel}>{planned.length > 0 ? BUTTON_LABEL.done : BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bgQuaternary,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.sm,
    flexShrink: 1,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
  sheetHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xxs,
    paddingBottom: spacing.sm,
  },
  segment: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    paddingVertical: 8,
  },
  list: {
    maxHeight: 320,
    flexShrink: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  rowPicked: {
    opacity: 0.6,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowInfo: { flex: 1, gap: spacing.xxs },
  rowName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
  rowHint: { color: colors.textTertiary, fontSize: font.xs },
  inlineSep: {
    height: border.hairline,
    backgroundColor: colors.separator,
    marginLeft: spacing.md + 32 + spacing.md,
  },
  moreNote: {
    fontSize: font.xs,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.smd,
  },
  listSection: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  // EmptyState brings its own centring, icon circle and type — this only has
  // to keep it off the sheet's edges and give it a tall enough box to centre
  // in. The ScrollView above is shrink-wrapped (`maxHeight` only, no
  // `flex: 1`), so it sizes to its content rather than stretching to fill
  // the sheet — a fixed `minHeight` here is what gives EmptyState's own
  // `flex: 1` something to grow into instead of collapsing to the top.
  emptyWrap: {
    minHeight: 240,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  cancelCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingVertical: 18,
    alignItems: 'center',
  },
  cancelLabel: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
});
