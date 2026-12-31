import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { flattenOverlay, font, fontWeight, iconSize, interaction, lineHeight, radius, sectionCard, spacing, type Colors } from '../theme';
import { fieldLabel, rowMeta, rowTitle } from '../theme/textStyles';
import { MEAL_SLOTS, MEAL_SLOT_LABELS, type FoodLogEntry, type MealSlot, type SavedMeal } from '../types';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { sameMealPlanEntries, useMealPlanStore } from '../store/useMealPlanStore';
import { useFocusRefreshedRead } from '../hooks/useFocusRefreshedRead';
import { useRouteArrival } from '../hooks/useRouteArrival';
import {
  plannedMealProgress,
  plannedSlotDish,
  describePlannedSlot,
  unloggedPlannedSlots,
  type SlotCoverage,
} from '../utils/mealLogCoverage';
import { useSavedMealsStore } from '../store/useSavedMealsStore';
import { useCurrentSavedMeals } from '../hooks/useCurrentSavedMeals';
import { dayKeyOf, dayKeyToDate, formatTimeOfDay, getCurrentDayStart, getLogicalDayKey, getLogicalToday } from '../utils/dateUtils';
import { plannedMealForLog } from '../utils/plannedMealForLog';
import { slotForHour } from '../utils/mealLog';
import {
  describeFoodLogEntry,
  describeNutrientCoverage,
  foodLogEntryEdit,
  foodLogSections,
  foodLogTotals,
  logInstantFor,
  resolveFoodLogDrop,
  savedMealRuns,
  type SavedMealRun,
  wholeEstimate,
  type FoodLogListItem,
} from '../utils/foodLog';
import {
  describeWater,
  describeWaterDay,
  isWaterEntry,
  waterEntryOf,
  waterEntryQuantity,
  waterHelping,
  waterInUnit,
  waterRange,
  waterToMl,
  waterTotalMl,
  type WaterUnit,
} from '../utils/waterLog';
import { NUTRIENT_LABEL } from '../utils/foodNutrition';
import { AnimatedCollapsible } from '../components/AnimatedCollapsible';
import {
  DAILY_PRODUCE_SERVINGS,
  dailyProduceProgress,
  dayProduce,
  formatServings,
} from '../utils/produceServings';
import { recipeProduceResolver } from '../utils/recipeProduce';
import { standingSwapMap } from '../utils/standingSwaps';
import {
  describeAgainstTarget,
  describeLimit,
  isActiveLimit,
  limitStatus,
  targetProgress,
  targetStatus,
  type LimitStatus,
  type TargetStatus,
} from '../utils/nutritionTargets';
import { effectiveWaterTargetMl, waterExerciseBoostApplies } from '../utils/waterExerciseBoost';
import { activeEnergyBoostKcal } from '../utils/activeEnergyBoost';
import { useSettingsStore } from '../store/useSettingsStore';
import { holdOnLog } from '../utils/foodHold';
import { describeAlcoholGrams, describeDrinks } from '../utils/alcohol';
import { useHealthStore } from '../store/useHealthStore';
import { NUTRIENT_KEYS, type NutrientKey } from '../types';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { featureHidden } from '../utils/simpleMode';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { CatalogLinkSheet } from '../components/CatalogLinkSheet';
import { EstimateAmountSheet } from '../components/EstimateAmountSheet';
import { ScanToLogFlow } from '../components/ScanToLogFlow';
import { ScanLookupSheet } from '../components/ScanLookupSheet';
import type { LabelSubject } from '../components/LabelSubjectSheet';
import { useAiRoute } from '../hooks/useOnDeviceAi';
import { EmptyNote } from '../components/EmptyNote';
import { InkButton } from '../components/InkButton';
import { SectionHeading } from '../components/SectionHeading';
import { SectionCardRow } from '../components/SectionCard';
import { MIDDLE_ROW, cardEdgesByKey, rowEdges } from '../utils/sectionCards';
import { mealTypeColorOf } from '../utils/sectionColor';
import { HubPills } from '../components/HubPills';
import { TipHost } from '../components/TipHost';
import { InlineAction } from '../components/InlineAction';
import { UnloggedDayCard } from '../components/UnloggedDayCard';
import { ScreenHeader, type ScreenHeaderAction } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { FoodLogEntrySheet, type FoodLogEntrySheetHandle } from '../components/FoodLogEntrySheet';
import { SavedMealsSheet } from '../components/SavedMealsSheet';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { SavedMealReviewSheet } from '../components/SavedMealReviewSheet';
import { PendingEstimatesCard } from '../components/PendingEstimatesCard';
import { ProductRatingOffer } from '../components/ProductRatingOffer';
import type { PendingEstimate } from '../utils/estimateQueue';
import { NutrientContributorsSheet } from '../components/NutrientContributorsSheet';
import { ProduceContributorsSheet } from '../components/ProduceContributorsSheet';
import { NutritionTargetsSheet } from '../components/NutritionTargetsSheet';
import { CsvExportSheet } from '../components/CsvExportSheet';
import { foodLogExportCsv, foodLogExportFileName, foodLogExportSummary } from '../utils/foodLogExport';
import { WhenPicker } from '../components/WhenPicker';
import { CalendarPicker } from '../components/CalendarPicker';
import { ReorderableList } from '../components/ReorderableList';
import type { DragScroller, DropZone, FabDropIntent } from '../utils/fabDrop';
import {
  FabDropZone,
  FabDropZoneProvider,
  useFabIntentChannel,
  useFabIntentSelector,
  type FabDropZonesHandle,
  type FabIntentChannel,
} from '../components/FabDropZones';
import { SwipeableRow } from '../components/SwipeableRow';
import { SwipeActionButtons } from '../components/SwipeActionButtons';
import { SelectionDot } from '../components/SelectionDot';
import { PaintSelectionProvider, usePaintSelectionRow } from '../components/PaintSelection';
import { ListBulkBar } from '../components/ListBulkBar';
import { CountStepper } from '../components/CountStepper';
import { Fab, type FabDragHandlers, useFloatBottom, useFabClearance } from '../components/Fab';
import { useRowSelection } from '../hooks/useRowSelection';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { LazySheet } from '../components/LazySheet';
import { FastingCard } from '../components/FastingCard';
import { FastSheet } from '../components/FastSheet';
import { FastHistorySheet } from '../components/FastHistorySheet';
import { useFastStore } from '../store/useFastStore';
import { activeFast, lastMealLoggedAt, showsFastingCard } from '../utils/fasting';
import type { Fast } from '../types';
import { ActionMenu, type ActionMenuAction, type ActionMenuChoice } from '../components/ActionMenu';
import { NameSheet, type NameRequest } from '../components/NameSheet';
import type { CardAnchor } from '../components/CardSheet';
import { resetToMealPlan } from '../navigation/navigationRef';
import { ProgressBar } from '../components/ProgressBar';
import { BUTTON_LABEL } from '../copy/shared';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { HoverTouchable } from '../components/HoverTouchable';
import { FactRow } from '../components/FactLines';

/**
 * How long the Food log can be away before an arrival lands back on today.
 * Long enough to check a recipe or the meal plan mid-entry, short enough that
 * opening it later in the day starts from today rather than a day left behind.
 */
const FOOD_LOG_KEEP_PLACE_MS = 10 * 60 * 1000;

/**
 * A day of eating, read back.
 *
 * **One day at a time, not a week.** A food diary is answered by "what did I
 * eat today", and a week of entries is several dozen rows that no total can
 * usefully sit above. The arrows move by a logical day, so the boundary the
 * screen steps across is the same one the entries were stamped under.
 *
 * **Every figure says what it covers.** A day where three entries state fibre
 * and four do not has a fibre total that speaks for three entries, and the
 * count beside it is what stops the number reading as the day's fibre. That is
 * `foodLogTotals`' rule showing up on screen, and it is the whole reason the
 * totals carry a per-nutrient count rather than one number for the day.
 *
 * **Nothing is graded.** No daily-value percentages, no colours, no "good day".
 * Those need an RDA the app has never asked for, and `cookingStats.ts`'s rule
 * holds here: counts, never a score.
 *
 * **A barcode is the third way in**, beside the picker and a finished meal. It
 * answers what a thing is and nothing about how much of it was eaten, so the
 * scan hands over to an amount question rather than logging anything itself.
 * The whole of it is `ScanToLogFlow`, mounted here and by `LogMealEntrySheet`
 * — the header's scan button and the picker sheet's both open the same one.
 *
 * **The day is one draggable list, same shape Today's category sections use.**
 * A meal header and its entries are all one flat `FoodLogListItem[]` handed
 * to `ReorderableList` (`listItems` below), so a drag can carry an entry
 * across a meal boundary in the same
 * gesture that reorders it — `resolveFoodLogDrop` is `resolveDrop`
 * (`taskGrouping.ts`) with tasks and categories swapped for entries and meal
 * slots. Bulk selection is the same `useRowSelection` + swipe-to-select +
 * `ListBulkBar` contract every other selectable list in the app uses; drag
 * and selection share the row's long press the way Templates/Projects/People
 * all resolve it, so dragging is off for the duration of a selection.
 */

/**
 * How long a run of water presses has to settle before it is written down.
 *
 * Longer than the stepper's own fastest repeat (40ms, see `holdRepeatDelay`),
 * so a held key commits once rather than once per step.
 */
const WATER_COMMIT_MS = 600;

/**
 * A chosen day, at an entry's own time of day — so re-dating or duplicating
 * a breakfast still lands as a breakfast rather than at noon.
 */
function atTimeOf(entry: FoodLogEntry, day: Date): Date {
  const source = new Date(entry.atISO);
  const at = new Date(day);
  at.setHours(source.getHours(), source.getMinutes(), source.getSeconds(), source.getMilliseconds());
  // A time before the day reset (a 12:40 AM snack under a 3 AM reset) sits in
  // the small hours at the *end* of the chosen day, so it rolls onto the next
  // calendar date — the rule `onLogicalDay` applies to every HH:MM. Set on the
  // chosen date itself, it keyed under the day before the one picked.
  if (getLogicalDayKey(at) !== dayKeyOf(day)) at.setDate(at.getDate() + 1);
  return at;
}

export function FoodLogScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('FoodLog', 'Food log settings');
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const cardColors = useCardColors();
  const cardStyles = useMemo(() => makeCardStyles(cardColors), [cardColors]);
  const tabBarHeight = useBottomTabBarHeight();
  const floatBottom = useFloatBottom();
  const fabClearance = useFabClearance();
  const route = useRoute<{
    key: string;
    name: string;
    params?: {
      openAdd?: number;
      /** With `openAdd`: what the add sheet opens searching for (a food row in search). */
      addQuery?: string;
      /**
       * Jump straight to one entry — the meal plan's "View in Food Log"
       * action, pointing back at whichever row `matchMealPlanEntry` or
       * `offerMealLog` linked to that planned meal. `nonce` is the same
       * stamped-timestamp idiom `openAdd` uses, so opening a second entry
       * from the plan while this screen is already up still fires.
       */
      openEntry?: { dayKey: string; entryId: string; nonce: number };
    };
  }>();

  const entries = useFoodLogStore(useShallow(s => s.entries));
  const totalCount = useFoodLogStore(s => s.totalCount);
  const entriesSince = useFoodLogStore(s => s.entriesSince);
  const loadRange = useFoodLogStore(s => s.loadRange);
  const recentEntries = useFoodLogStore(s => s.recentEntries);
  const removeEntry = useFoodLogStore(s => s.removeEntry);
  const updateEntry = useFoodLogStore(s => s.updateEntry);
  const confirmHeldEntry = useFoodLogStore(s => s.confirmHeldEntry);
  const reviseEntry = useFoodLogStore(s => s.reviseEntry);
  // Only the water card writes through this one; every other entry on this
  // screen is created by a sheet that holds its own binding.
  const addEntry = useFoodLogStore(s => s.addEntry);
  const removeEntries = useFoodLogStore(s => s.removeEntries);
  const moveEntries = useFoodLogStore(s => s.moveEntries);
  const moveEntry = useFoodLogStore(s => s.moveEntry);
  const duplicateEntry = useFoodLogStore(s => s.duplicateEntry);
  const reorderEntries = useFoodLogStore(s => s.reorderEntries);
  const savedMeals = useCurrentSavedMeals(useSavedMealsStore(useShallow(s => s.meals)));
  const addSavedMealFromEntries = useSavedMealsStore(s => s.addFromEntries);
  const removeSavedMeal = useSavedMealsStore(s => s.removeMeal);
  const logSavedMeal = useSavedMealsStore(s => s.logMeal);
  const replaceSavedMealItems = useSavedMealsStore(s => s.replaceItems);
  const renameSavedMeal = useSavedMealsStore(s => s.renameMeal);
  const nutritionTargets = useSettingsStore(useShallow(s => s.nutritionTargets));
  const foodLogPinnedNutrients = useSettingsStore(useShallow(s => s.foodLogPinnedNutrients));
  const nutritionLimits = useSettingsStore(useShallow(s => s.nutritionLimits));
  const limitWarnPercent = useSettingsStore(s => s.limitWarnPercent);
  const waterUnit = useSettingsStore(s => s.waterUnit);
  const standardDrinkGrams = useSettingsStore(s => s.standardDrinkGrams);
  const setWaterUnit = useSettingsStore(s => s.setWaterUnit);
  const waterExerciseBoost = useSettingsStore(useShallow(s => s.waterExerciseBoost));
  // Both scan entry points (the header action and the entry sheet's Scan
  // button) go in simplified mode, the gate GroceryScreen and KitchenScreen
  // already put on theirs.
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const scanShown = !featureHidden('barcodeScanning', simpleMode);
  // Only a reading for the logical today counts. `today` is a snapshot that
  // outlives the day reset until the next refresh, so read raw, the first
  // minutes of a new day boosted its targets from yesterday's workout — the
  // day-key check HealthSettings and Today already make.
  const exerciseMinutesToday = useHealthStore(s =>
    (s.today?.dayKey === dayKeyOf(getCurrentDayStart()) ? s.today.exerciseMinutes ?? null : null));
  const activeEnergyBoost = useSettingsStore(useShallow(s => s.activeEnergyBoost));
  const activeEnergyToday = useHealthStore(s =>
    (s.today?.dayKey === dayKeyOf(getCurrentDayStart()) ? s.today.activeEnergyKcal ?? null : null));
  // Only for the catalog picker below; the scan flow keeps its own reads.
  const items = useGroceryStore(useShallow(s => s.items));
  const itemProducts = useGroceryStore(useShallow(s => s.itemProducts));
  const itemSubs = useGroceryStore(useShallow(s => s.itemSubs));
  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // Gated so the button can't exist for a call that would refuse — the pairing
  // rule `aiRouting.ts` states. This feature has no on-device engine, so the
  // route is 'claude' or 'unavailable' and nothing renders for the second.
  const estimateRoute = useAiRoute('nutritionEstimate');
  // Searching a food database by name needs lookups on and a FoodData Central
  // key, the same pair the entry sheet's own search checks. Read here only to
  // decide whether the empty state may name the search as a way in.
  const canSearchFoods = useSettingsStore(s => s.productLookupEnabled && !!s.fdcApiKey);
  const entriesForDayLive = useMealPlanStore(s => s.entriesForDayLive);
  const offerMealLog = useFoodLogStore(s => s.offerMealLog);
  // A count rather than the array, so planning a meal re-reads the day without
  // this screen re-rendering every time the Meal Plan screen pages a week.
  const mealPlanCount = useMealPlanStore(s => s.entries.length);

  const [dayKey, setDayKey] = useState(() => dayKeyOf(getCurrentDayStart()));
  const [addingSlot, setAddingSlot] = useState<MealSlot | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  /**
   * A queued meal opened from the Waiting to be logged card to be refined. It
   * rides the add sheet, which is already the one place an estimate is made,
   * with the meal's own slot and moment in place of the day being viewed.
   */
  const [reviewing, setReviewing] = useState<PendingEstimate | null>(null);
  const reviewingAt = useMemo(() => (reviewing ? new Date(reviewing.atISO) : null), [reviewing]);
  const [scanOpen, setScanOpen] = useState(false);
  // Look up a barcode: reads a product and saves nothing unless asked. Its own
  // sheet, not the log's scan, so it never opens the add sheet or asks an amount.
  const [lookupOpen, setLookupOpen] = useState(false);
  // A barcode the add sheet's camera already read, handed to the scanner as its first row.
  const [scanCode, setScanCode] = useState<string | null>(null);
  // The food whose nutrition label is being photographed from the picker.
  const [label, setLabel] = useState<LabelSubject | null>(null);
  // The add sheet, so a log made from a sheet raised over it (scan, saved
  // meal) can apply "Add another" to it.
  const addSheetRef = useRef<FoodLogEntrySheetHandle>(null);
  /**
   * After a log made from a sheet raised over the add sheet: the add sheet
   * stays open for the next food when "Add another" is on, and closes
   * otherwise. Every label is reported so the burst count reflects each food.
   */
  const keepAddSheetOrClose = (labels: string[]) => {
    const kept = labels.map(label => addSheetRef.current?.keepOpenAfterLog(label) ?? false);
    if (!kept.some(Boolean)) setAddOpen(false);
  };
  // The saved meals list raised from the add sheet's button, and the same list
  // opened straight from the header with no add sheet under it. Two instances
  // because a sheet can only be presented from a sheet that is itself showing.
  const [savedMealsOpen, setSavedMealsOpen] = useState(false);
  const [browseMealsOpen, setBrowseMealsOpen] = useState(false);
  // The saved meal opened for changes. Kept as an id so the sheet reads the
  // store's current copy after "Save changes to this meal" rewrites it.
  const [reviewMealId, setReviewMealId] = useState<string | null>(null);
  // Which sheet the review is raised from. It has to be rendered inside that
  // one's Modal (the sibling Modal rule), so each host renders its own and only
  // the named one is visible.
  const [reviewHost, setReviewHost] = useState<'addList' | 'search' | 'browse'>('addList');
  const openReview = (id: string, host: 'addList' | 'search' | 'browse') => {
    setReviewHost(host);
    setReviewMealId(id);
  };
  const reviewMeal = savedMeals.find(m => m.id === reviewMealId) ?? null;
  const shownReviewMeal = useSheetSubject(reviewMeal);
  /**
   * The entry whose catalog row is being chosen, or null.
   *
   * An entry's `itemId` is set once, by whichever path logged it, and until now
   * could never be corrected: a scan that read the wrong row, or a food found
   * in a database before the catalog had it, left the entry pointing at the
   * wrong thing or at nothing, and deleting and re-logging was the only way
   * back. This is only ever provenance — see `FoodLogPatch` — so nothing about
   * the meal's own figures moves with it.
   */
  const [linkingEntry, setLinkingEntry] = useState<FoodLogEntry | null>(null);
  /** The entry whose "…" menu is open, and the touch it opened from. */
  const [menuEntry, setMenuEntry] = useState<FoodLogEntry | null>(null);
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<CardAnchor | null>(null);
  // The "…" on a saved meal's caption: acts on every food in it.
  const [runMenu, setRunMenu] = useState<{ run: SavedMealRun; anchor: CardAnchor | null } | null>(null);
  // The planned-meal row whose menu is open, by slot (the card's own key).
  const [plannedMenu, setPlannedMenu] = useState<{ slot: MealSlot; anchor: CardAnchor } | null>(null);
  /**
   * The entry being corrected, which reopens the add sheet on it rather than
   * on an empty form. Null the rest of the time.
   */
  const [editingEntry, setEditingEntry] = useState<FoodLogEntry | null>(null);
  /** The entry whose day is being corrected, opening the "Re-date" picker on it. */
  const [redatingEntry, setRedatingEntry] = useState<FoodLogEntry | null>(null);
  const [retimingEntry, setRetimingEntry] = useState<FoodLogEntry | null>(null);
  /** The entry being copied onto another day, opening the "Duplicate to" picker on it. */
  // One entry from its row's menu, or the bulk bar's whole selection.
  const [duplicating, setDuplicating] = useState<FoodLogEntry[] | null>(null);
  /**
   * The estimated entry whose amount is being changed, opening "Change
   * amount" on it. See `estimateAmountPatch` for why an estimate gets this and
   * not the editor.
   */
  const [amountEntry, setAmountEntry] = useState<FoodLogEntry | null>(null);
  // Plain useRowSelection, same as Templates/Projects/People: there is
  // nothing recurrence- or meal-plan-aware to reuse useTaskSelection's delete
  // flow for, only a confirm.
  const {
    selectionMode, selectedIds, enterSelectionMode, toggleSelection,
    exitSelection, selectAll, deselectAll, painting, paintProps,
  } = useRowSelection();
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  // Which nutrient rows are on screen. Collapsed by default: calories and
  // protein answer the question most days, and ten rows above the meals would
  // push the day itself below the fold.
  const [allNutrients, setAllNutrients] = useState(false);
  // Which nutrient's contributors are open in the breakdown sheet, or null
  // while it's closed.
  const [contributorsKey, setContributorsKey] = useState<NutrientKey | null>(null);
  const [produceOpen, setProduceOpen] = useState(false);
  // The day picker, opened from the date in the header. The arrows step one
  // day; reaching a day last month through them alone was twenty-odd taps.
  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  // Daily targets, which drive the bars on this card and used to be reachable
  // only from Settings, Kitchen — a page away from the only figures they mean
  // anything against.
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const todayKey = dayKeyOf(getCurrentDayStart());
  const isToday = dayKey === todayKey;
  const dayUnlogged = useFoodLogStore(s => s.unloggedDays.has(dayKey));
  const setDayUnlogged = useFoodLogStore(s => s.setDayUnlogged);
  const dayHasEntries = useFoodLogStore(s => s.entries.some(e => e.dayKey === dayKey));
  const dayDate = dayKeyToDate(dayKey);
  // The instant a new entry is stamped with. Today logs at the real moment;
  // another day logs at midday — see `logInstantFor`, which the after-meal
  // prompt and the planned meal's search sheet share. Worked out every render
  // rather than memoized on the day: the screen stays mounted for hours, and a
  // memo would stamp this evening's dinner with the moment the day was opened.
  const loggingAt = logInstantFor(dayKey, todayKey);

  // Which meal to open the entry sheet on when nothing else picked one for it
  // (the FAB, the empty state, Meal plan's "Log food"). A guess rather than a
  // write — see slotForHour's own doc comment — so it only saves the extra tap
  // to the slot chip a person would otherwise make themselves.
  const guessedSlot = useMemo(() => slotForHour(loggingAt.getHours()), [loggingAt]);

  const foodScrollControl = useRef<DragScroller | null>(null);
  const arrivedBefore = useRef(false);
  // A layout effect, so the read lands before the frame is drawn. The store
  // holds the day that was current when the app launched, and the app often
  // lives across midnight: read after paint, the first visit of a new day
  // drew the empty-day layout (its note and the cards in a plain scroll) and
  // swapped it for the list a frame later, remounting every card and
  // restarting every bar's sweep. The same happened on each step to another
  // day.
  useLayoutEffect(() => {
    loadRange(dayKey, dayKey);
  }, [dayKey, loadRange]);

  // The stamped-param handoff `resetToMood`/`resetToWeight` use for the same
  // job: a caller that wants the add sheet open on arrival (Meal plan's
  // "Log food" header action) stamps a fresh timestamp so a second tap opens
  // it again rather than reading as no change.
  // Handled during render (useRouteArrival), not in an effect, so the sheet
  // opens with the navigation instead of a beat after the screen draws.
  const [arrivedQuery, setArrivedQuery] = useState<string | undefined>(undefined);
  useRouteArrival(route.params?.openAdd, () => {
    setArrivedQuery(route.params?.addQuery);
    setAddingSlot(guessedSlot);
    setAddOpen(true);
  });

  const [handledOpenEntry, setHandledOpenEntry] = useState<number | undefined>(undefined);
  useEffect(() => {
    const openEntry = route.params?.openEntry;
    if (!openEntry || openEntry.nonce === handledOpenEntry) return;
    setHandledOpenEntry(openEntry.nonce);
    setDayKey(openEntry.dayKey);
    const found = recentEntries(openEntry.dayKey, openEntry.dayKey).find(e => e.id === openEntry.entryId);
    if (found) setEditingEntry(found);
  }, [route.params?.openEntry, handledOpenEntry, recentEntries]);

  // The screen is a hidden tab and stays mounted for the life of the session,
  // so stepping to another day and then leaving without stepping back would
  // otherwise leave it stranded there on the next visit, and so would leaving
  // on today and coming back after midnight. A stale arrival lands on today,
  // at the top: one after the logical day has turned, or after
  // FOOD_LOG_KEEP_PLACE_MS away. A quick trip to another tab (checking a
  // recipe while filling in yesterday) comes back to the day and the scroll
  // position it left. The one caller that names a specific day to open
  // (`openEntry`, e.g. Meal plan's "View in food log") is still pending its own
  // effect above the first time an arrival sees it, and wins either way.
  //
  // Read through a ref so neither caller below re-runs when `handledOpenEntry`
  // changes. As a focus-effect dependency it did: handling an `openEntry`
  // re-fired the focus effect, which found the request handled and put the
  // day straight back to today.
  const landOnToday = () => {
    const pendingEntry = route.params?.openEntry;
    if (pendingEntry && pendingEntry.nonce !== handledOpenEntry) return;
    setDayKey(dayKeyOf(getCurrentDayStart()));
  };
  const landOnTodayRef = useRef(landOnToday);
  landOnTodayRef.current = landOnToday;
  // When and on which logical day the screen was last left, and whether the
  // arrival under way is stale. Decided once per arrival, by whichever of the
  // two effects below runs first, and cleared on the way out.
  const leftAt = useRef<{ at: number; todayKey: string } | null>(null);
  const arrivalStale = useRef<boolean | null>(null);
  const decideArrival = () => {
    if (arrivalStale.current === null) {
      const left = leftAt.current;
      arrivalStale.current = left === null
        || Date.now() - left.at > FOOD_LOG_KEEP_PLACE_MS
        || left.todayKey !== dayKeyOf(getCurrentDayStart());
    }
    return arrivalStale.current;
  };
  const decideArrivalRef = useRef(decideArrival);
  decideArrivalRef.current = decideArrival;
  // The moment a place left behind goes stale, the screen resets itself while
  // it is still hidden: back to today, at the top. Deciding only on the way
  // back in drew one frame of the old scroll offset first, since a frozen tab
  // runs nothing until it is already on screen. A plain timer rather than an
  // effect for the same reason: freezing tears effects down, and this has to
  // outlive the freeze. Cleared on the next arrival. A screen that unmounts
  // with one pending gets a harmless no-op, since the scroll control is gone.
  const staleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetWhileAway = () => {
    landOnTodayRef.current();
    if (arrivedBefore.current) foodScrollControl.current?.scrollToOffset(0);
  };
  const resetWhileAwayRef = useRef(resetWhileAway);
  resetWhileAwayRef.current = resetWhileAway;
  // Before the arrival's first frame is drawn. A blurred tab is frozen in an
  // Activity, which re-creates the hidden subtree's effects when it shows it
  // again, so this runs on every arrival from another tab as well as on mount.
  // The focus effect below runs only after that frame, which is a frame of the
  // day left behind (yesterday, after midnight) before today replaced it.
  // The scroll back to the top belongs here too, not only in the focus effect:
  // the list keeps the offset it was left at while hidden, and the timer that
  // resets it while away is held back while the app is in the background, so a
  // return from the widget after a while drew one frame scrolled down and then
  // jumped, which read as the page sliding in from above the screen. Not on the
  // first arrival: a list that hasn't laid out yet is already at the top.
  useLayoutEffect(() => {
    if (!decideArrivalRef.current()) return;
    landOnTodayRef.current();
    if (arrivedBefore.current) foodScrollControl.current?.scrollToOffset(0);
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (staleTimer.current !== null) {
        clearTimeout(staleTimer.current);
        staleTimer.current = null;
      }
      // Again here for an arrival that wasn't frozen (a sheet was still up as
      // the tab was left, see `shouldFreezeTab`). A no-op otherwise.
      const stale = decideArrivalRef.current();
      if (stale) landOnTodayRef.current();
      // A stale arrival lands at the top. The list keeps the offset it was
      // left at while the tab is blurred, and today can be shorter than the
      // day it was left on. Not on the first arrival: a list that has just
      // mounted is already at the top.
      if (stale && arrivedBefore.current) foodScrollControl.current?.scrollToOffset(0);
      arrivedBefore.current = true;
      return () => {
        const now = Date.now();
        leftAt.current = { at: now, todayKey: dayKeyOf(getCurrentDayStart()) };
        arrivalStale.current = null;
        // Whichever comes first: the keep-place window running out, or the
        // logical day turning over.
        const untilNextDay = addDays(getCurrentDayStart(), 1).getTime() - now;
        staleTimer.current = setTimeout(() => {
          staleTimer.current = null;
          resetWhileAwayRef.current();
        }, Math.max(0, Math.min(FOOD_LOG_KEEP_PLACE_MS, untilNextDay)));
      };
    }, []),
  );

  const dayEntries = useMemo(() => entries.filter(e => e.dayKey === dayKey), [entries, dayKey]);
  /**
   * What the meal plan says this day was meant to be, and which of those meals
   * the log has nothing for.
   *
   * The other half of the join `mealLogCoverage.ts` describes: the meal plan
   * now shows which of its meals were logged, and this shows which of the
   * day's planned meals still aren't. Read live rather than out of the meal
   * plan store's loaded window, which follows whichever week the Meal Plan
   * screen last had open and is routinely not this day — `entriesForDayLive`
   * exists to make exactly that call.
   *
   * `mealPlanCount` is in the deps as the same kind of cheap change signal the
   * Meal Plan screen reads the food log through: planning a meal elsewhere
   * moves it, and a day key alone would leave this stale until the day
   * changed. The re-read on focus covers what it can't: a meal planned into
   * a week the meal plan store wasn't holding, which coming back to this
   * screen is exactly when that would show (see useFocusRefreshedRead).
   */
  const dayPlan = useFocusRefreshedRead(
    () => entriesForDayLive(dayKey),
    [dayKey, entriesForDayLive, mealPlanCount],
    sameMealPlanEntries,
  );
  const plannedOpen = useMemo(
    () => unloggedPlannedSlots(dayPlan, dayEntries, dayKey),
    [dayPlan, dayEntries, dayKey],
  );
  const plannedProgress = useMemo(
    () => plannedMealProgress(dayPlan, dayEntries, dayKey),
    [dayPlan, dayEntries, dayKey],
  );

  const sections = useMemo(() => foodLogSections(dayEntries), [dayEntries]);
  // Keyed once rather than searched per header row: `renderItem` ran a `find`
  // over the sections for every header it drew.
  const sectionBySlot = useMemo(
    () => new Map(sections.map(s => [s.slot, s])),
    [sections],
  );
  const totals = useMemo(() => foodLogTotals(dayEntries), [dayEntries]);
  const swaps = useMemo(() => standingSwapMap(itemSubs, items), [itemSubs, items]);
  const produceResolver = useMemo(
    () => recipeProduceResolver(recipes, items, itemProducts, swaps),
    [recipes, items, itemProducts, swaps],
  );
  const produce = useMemo(() => dayProduce(dayEntries, produceResolver), [dayEntries, produceResolver]);

  // The flat row list ReorderableList actually drags — a header opens each
  // section's entries, same shape `CategoryListItem` gives Today's own
  // sections. Only 'entry' rows are ever handed a drag handle (see renderItem
  // below); the header rides along as a fixed landmark a drop is resolved
  // against.
  const listItems = useMemo<FoodLogListItem[]>(() => {
    const out: FoodLogListItem[] = [];
    for (const section of sections) {
      out.push({ type: 'header', slot: section.slot });
      for (const entry of section.entries) out.push({ type: 'entry', entry });
    }
    return out;
  }, [sections]);

  // The saved-meal runs, read off the list as it stands so a row dragged out
  // of one ends it. See `savedMealRuns`.
  const runByEntryId = useMemo(() => savedMealRuns(listItems), [listItems]);

  // Every row doubles as a target for the add button being dragged in: a
  // meal's header or any of its entries means "log into that meal". The key is
  // the list's own, so a zone and its row can't disagree about identity.
  const dropTargetsByKey = useMemo(() => {
    const map = new Map<string, { zone: DropZone; slot: MealSlot | null }>();
    for (const item of listItems) {
      const key = foodListItemKey(item);
      const slot = item.type === 'header' ? item.slot : item.entry.slot;
      map.set(key, {
        zone: item.type === 'header'
          ? { kind: 'header', key, category: null }
          : { kind: 'task', key, category: null },
        slot,
      });
    }
    return map;
  }, [listItems]);

  const edges = useMemo(
    () => cardEdgesByKey(listItems, foodListItemKey, item => (item.type === 'header' ? 'heading' : 'row')),
    [listItems],
  );

  const dropZonesRef = useRef<FabDropZonesHandle>(null);
  const fabIntentChannel = useFabIntentChannel();
  const fabDrag: FabDragHandlers = {
    onStart: () => {
      dropZonesRef.current?.begin();
    },
    onMove: (pageY, home) => dropZonesRef.current?.moveTo(pageY, home),
    onEnd: (pageY, home) => {
      const intent = dropZonesRef.current?.end(pageY, home) ?? { kind: 'plain' as const };
      if (intent.kind === 'cancel') {
        haptics.tap();
        return;
      }
      const target = intent.kind === 'insert' ? dropTargetsByKey.get(intent.anchorKey) : undefined;
      setAddingSlot(target ? target.slot : guessedSlot);
      setAddOpen(true);
    },
    onCancel: () => {
      dropZonesRef.current?.cancel();
    },
  };

  // "Breakfast"/"Lunch"/… for the bulk bar's Move panel — its no-value chip
  // (`allowNone`, labelled "Other" here) already covers the unslotted section, so it's
  // not repeated here. The reverse lookup turns a tapped chip back into a
  // MealSlot.
  const mealSlotOptions = useMemo(() => MEAL_SLOTS.map(s => MEAL_SLOT_LABELS[s]), []);
  const mealSlotLabelToSlot = useMemo(
    () => new Map(MEAL_SLOTS.map(s => [MEAL_SLOT_LABELS[s], s])),
    []
  );

  const step = useCallback((days: number) => {
    haptics.tap();
    exitSelection();
    setDayKey(k => {
      const next = dayKeyOf(addDays(dayKeyToDate(k), days));
      // A food log entry records what was eaten, which a future day has no
      // answer for yet — same reasoning MoodLogSheet's allowFuture={false}
      // rests on. The next-day chevron is already disabled on today, this is
      // the belt to that pair of braces.
      return next > todayKey ? todayKey : next;
    });
  }, [exitSelection, todayKey]);


  // The store raises an undo bar, so these don't ask first.
  const handleDelete = useCallback((id: string, label: string) => {
    confirmDelete({
      title: `Forget ${label}?`,
      message: 'This removes it from the day’s totals.',
      confirmLabel: 'Forget',
      undoable: true,
      onConfirm: () => {
        haptics.warning();
        animateLayout();
        removeEntry(id);
      },
    });
  }, [removeEntry]);

  /**
   * The one correction an entry with no panel behind it can take.
   *
   * It changes the row's own words and the name its Health sample carries, and
   * measures nothing, so none of the refusals `foodLogEntryEdit` makes apply to
   * it. Through `reviseEntry` rather than `updateEntry` for exactly that second
   * half: the label is part of what Health was told.
   */
  const handleRename = useCallback((entry: FoodLogEntry) => {
    // A blank keeps Save off and a no-op closes (NameSheet), the same call
    // the app's other renames make: the old name is still there and correct.
    setNaming({
      title: 'Rename entry',
      initial: entry.label,
      placeholder: 'What this was',
      hint: 'What this was. The figures stay the same.',
      refusal: () => null,
      onSave: trimmed => {
        reviseEntry(entry.id, { label: trimmed });
        haptics.success();
      },
    });
  }, [reviseEntry]);

  /**
   * Fixes an entry logged against the wrong day — pending on the day it's
   * confirmed for, via `redatingEntry` and the `WhenPicker` mounted below.
   */
  const handleRedate = useCallback((entry: FoodLogEntry, date: Date) => {
    haptics.tap();
    exitSelection();
    moveEntry(entry.id, atTimeOf(entry, date));
  }, [moveEntry, exitSelection]);

  /**
   * Changes the time an entry was eaten, on its own day or another one. Goes
   * through `moveEntry` like a re-date, so Health is rewritten and undo works.
   * A time that hasn't happened yet is refused with the reason, since the log
   * only holds what was eaten.
   */
  const handleRetime = useCallback((entry: FoodLogEntry, at: Date) => {
    if (at.getTime() > Date.now()) {
      haptics.warning();
      Alert.alert('That time hasn\u2019t happened yet', 'Pick a time that has already passed.');
      return;
    }
    haptics.tap();
    exitSelection();
    moveEntry(entry.id, at);
  }, [moveEntry, exitSelection]);

  /**
   * Copies entries onto another day, leaving the originals where they are.
   * Several at once is "the same breakfast as yesterday": select it on
   * yesterday and duplicate it to today, rather than one row at a time, and
   * each keeps its own time. One entry copied onto today is a second helping
   * eaten now, so it is logged at the current time instead of repeating the
   * original's (two rows at 2:08 PM); Change time covers any other case.
   */
  const handleDuplicate = useCallback((list: readonly FoodLogEntry[], date: Date) => {
    haptics.success();
    exitSelection();
    const eatenNow = list.length === 1 && dayKeyOf(date) === getLogicalDayKey(new Date());
    for (const entry of list) duplicateEntry(entry.id, eatenNow ? new Date() : atTimeOf(entry, date));
  }, [duplicateEntry, exitSelection]);

  const handleBulkDuplicate = () => {
    const picked = dayEntries.filter(e => selectedIds.has(e.id));
    if (picked.length > 0) setDuplicating(picked);
  };

  /**
   * The menu's first item, without the menu: Edit where the entry can be
   * re-measured, Change amount for a described meal, Rename otherwise. The
   * expanded row offers it directly, since a correction is the usual reason
   * to open one and the menu put it a tap further away.
   */
  const handleEditEntry = useCallback((entry: FoodLogEntry) => {
    if (foodLogEntryEdit(entry)) setEditingEntry(entry);
    else if (wholeEstimate(entry)) setAmountEntry(entry);
    else handleRename(entry);
  }, [handleRename]);

  // The "…" on a row is a real menu, not a synonym for delete: an accidental
  // tap must not open a destructive confirm with nothing to say what's about
  // to happen. Move reuses the same slot list the bulk bar's own panel does.
  const handleOpenMenu = useCallback((entry: FoodLogEntry, anchor?: CardAnchor) => {
    setMenuAnchor(anchor ?? null);
    setMenuEntry(entry);
  }, []);

  const handleOpenRunMenu = useCallback((run: SavedMealRun, anchor?: CardAnchor) => {
    setRunMenu({ run, anchor: anchor ?? null });
  }, []);

  const runMenuActions = useMemo<ActionMenuAction[]>(() => {
    const run = runMenu?.run;
    if (!run) return [];
    const first = entries.find(e => e.id === run.entryIds[0]);
    const moveChoices: ActionMenuChoice[] = MEAL_SLOTS
      .filter(s => s !== (first?.slot ?? null))
      .map(s => ({
        key: s,
        label: MEAL_SLOT_LABELS[s],
        onPress: () => { animateLayout(); moveEntries(run.entryIds, s); },
      }));
    if (first && first.slot !== null) {
      moveChoices.push({ key: 'other', label: 'Other', onPress: () => { animateLayout(); moveEntries(run.entryIds, null); } });
    }
    return [
      { key: 'move', label: 'Move to meal', icon: 'swap-vertical-outline', choices: moveChoices },
      {
        key: 'forget',
        label: 'Forget all',
        icon: 'trash-outline',
        destructive: true,
        onPress: () => confirmDelete({
          title: `Forget ${run.name}?`,
          message: `This removes all ${run.count} foods from the day’s totals.`,
          confirmLabel: 'Forget',
          undoable: true,
          onConfirm: () => {
            haptics.warning();
            animateLayout();
            removeEntries(run.entryIds);
          },
        }),
      },
    ];
  }, [runMenu, entries, moveEntries, removeEntries]);

  const menuActions = useMemo<ActionMenuAction[]>(() => {
    const entry = menuEntry;
    if (!entry) return [];
    const moveChoices: ActionMenuChoice[] = MEAL_SLOTS
      .filter(s => s !== entry.slot)
      .map(s => ({
        key: s,
        label: MEAL_SLOT_LABELS[s],
        onPress: () => { animateLayout(); moveEntries([entry.id], s); },
      }));
    if (entry.slot !== null) {
      moveChoices.push({ key: 'other', label: 'Other', onPress: () => { animateLayout(); moveEntries([entry.id], null); } });
    }
    return [
      // Edit reopens the sheet and re-measures, which needs a panel to measure
      // against; `foodLogEntryEdit` is where that rule lives rather than here.
      // An entry without one still gets its words back, since renaming is the
      // one correction that claims nothing about how much was eaten.
      ...(entry.healthHeldUntil
        ? [{ key: 'confirm', label: 'Confirm eaten', icon: 'checkmark-circle-outline', onPress: () => confirmHeldEntry(entry.id) } as const]
        : []),
      foodLogEntryEdit(entry)
        ? { key: 'edit', label: 'Edit', icon: 'create-outline', onPress: () => setEditingEntry(entry) }
        : { key: 'rename', label: 'Rename', icon: 'pencil-outline', onPress: () => handleRename(entry) },
      // A described meal has no panel for Edit to re-measure against, but
      // more or less of what the model stated needs none. See
      // `estimateAmountPatch`.
      ...(wholeEstimate(entry)
        ? [{ key: 'amount', label: 'Change amount…', icon: 'options-outline', onPress: () => setAmountEntry(entry) } as const]
        : []),
      { key: 'move', label: 'Move to meal', icon: 'swap-vertical-outline', choices: moveChoices },
      {
        key: 'link',
        label: entry.itemId ? 'Link to a different grocery item' : 'Link to a grocery item',
        icon: 'link-outline',
        onPress: () => setLinkingEntry(entry),
      },
      ...(entry.itemId
        ? [{
          key: 'unlink',
          label: 'Remove the grocery item link',
          icon: 'unlink-outline',
          onPress: () => {
            // The box goes with the row: a product is one of an item's boxes,
            // so an entry pointing at a box and not at the item is a pointer
            // with nothing above it.
            updateEntry(entry.id, { itemId: null, productId: null });
          },
        } as const]
        : []),
      {
        // For "I just ran out": a linked entry re-lists its own catalog row
        // (keeping its aisle, brand and store), and an unlinked one goes on by
        // name like a typed add. The store registers the undo either way.
        key: 'relist',
        label: 'Add to grocery list',
        icon: 'cart-outline',
        onPress: () => {
          const { items: catalog, addExisting, addByName } = useGroceryStore.getState();
          if (entry.itemId && catalog.some(i => i.id === entry.itemId)) addExisting(entry.itemId);
          else addByName(entry.label);
          haptics.success();
        },
      },
      { key: 'redate', label: 'Re-date…', icon: 'calendar-outline', onPress: () => setRedatingEntry(entry) },
      ...(isWaterEntry(entry)
        ? []
        : [{ key: 'retime', label: 'Change time…', icon: 'time-outline', onPress: () => setRetimingEntry(entry) } as const]),
      { key: 'duplicate', label: 'Duplicate to…', icon: 'copy-outline', onPress: () => setDuplicating([entry]) },
      { key: 'forget', label: 'Forget', icon: 'trash-outline', destructive: true, onPress: () => handleDelete(entry.id, entry.label) },
    ];
  }, [menuEntry, moveEntries, updateEntry, handleDelete, handleRename, confirmHeldEntry]);

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    const count = ids.length;
    confirmDelete({
      title: `Forget ${count} ${count === 1 ? 'entry' : 'entries'}?`,
      message: 'This removes them from the day’s totals.',
      confirmLabel: 'Forget',
      undoable: true,
      onConfirm: () => {
        haptics.warning();
        animateLayout();
        removeEntries(ids);
        exitSelection();
      },
    });
  };

  const handleBulkMove = (label: string | null) => {
    animateLayout();
    moveEntries(Array.from(selectedIds), label === null ? null : mealSlotLabelToSlot.get(label) ?? null);
    haptics.tap();
    exitSelection();
  };

  /**
   * Bundles the selected entries into a saved meal — a shortcut to log the
   * same combination again, not a change to anything already logged. The
   * selection is left as it is on Cancel and cleared only once a name is
   * actually given, the same rule every other rename here follows (see
   * `handleRename`).
   */
  const handleBulkSaveMeal = () => {
    const ids = new Set(selectedIds);
    const selected = dayEntries.filter(e => ids.has(e.id));
    setNaming({
      title: 'Save as meal',
      initial: '',
      placeholder: 'e.g. Weekday breakfast',
      hint: 'Name this combination so you can log it again in one tap.',
      refusal: () => null,
      onSave: name => {
        addSavedMealFromEntries(name, selected);
        haptics.success();
        exitSelection();
      },
    });
  };

  // ==== the day's water ====
  /**
   * The row the stepper walks, and the figure the card reports.
   *
   * They are deliberately two numbers. The stepper owns one entry (see
   * `isWaterEntry`), while the day's water is every entry that stated any —
   * a bottle picked out of the catalog counts toward the target and must not
   * be folded into the row a press rewrites.
   */
  const waterEntry = useMemo(() => waterEntryOf(dayEntries), [dayEntries]);
  const storedWaterMl = waterEntry?.nutrition.amounts.waterMl ?? null;
  const dayWaterMl = useMemo(() => waterTotalMl(dayEntries), [dayEntries]);

  /**
   * What a run of presses is heading for, before it is written down.
   *
   * A held stepper key walks a step every 40ms at full speed, and committing
   * each one would fire a retract and a write at HealthKit per step, each
   * retracting ids the previous write had not finished stamping back. So the
   * card renders the pending figure and `commitWater` lands it once the presses
   * stop. 600ms is comfortably longer than the fastest repeat.
   *
   * The pending value carries its own row and day rather than reading them back
   * at commit time, so a flush triggered by leaving the screen, or by stepping
   * to another day mid-run, writes what was pressed onto the day it was pressed
   * on.
   */
  const [pendingWaterMl, setPendingWaterMl] = useState<number | null>(null);
  const pendingWater = useRef<{ ml: number; entryId: string | null; at: Date } | null>(null);
  const waterTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitWater = useCallback(() => {
    if (waterTimer.current !== null) { clearTimeout(waterTimer.current); waterTimer.current = null; }
    const pending = pendingWater.current;
    pendingWater.current = null;
    setPendingWaterMl(null);
    if (!pending) return;

    const built = waterHelping(pending.ml);
    // Null means the stepper was walked back to nothing. The row goes rather
    // than storing a zero: "drank none" and "did not log" are one absence
    // everywhere else in this tree, and deleting is also what retracts the
    // sample Health is holding.
    if (!built) {
      if (pending.entryId) removeEntry(pending.entryId);
      return;
    }
    if (pending.entryId) reviseEntry(pending.entryId, built);
    else {
      addEntry({
        ...built,
        grams: null,
        slot: null,
        recipeId: null,
        itemId: null,
        productId: null,
        mealPlanEntryId: null,
        at: pending.at,
      });
    }
  }, [addEntry, reviseEntry, removeEntry]);

  const handleWaterChange = (next: number | null) => {
    // The stepper walks whole units of whatever is picked; millilitres is what
    // is stored, so the conversion happens here and nowhere downstream.
    const ml = waterToMl(next, waterUnit);
    setPendingWaterMl(ml);
    pendingWater.current = { ml, entryId: waterEntry?.id ?? null, at: loggingAt };
    if (waterTimer.current !== null) clearTimeout(waterTimer.current);
    waterTimer.current = setTimeout(commitWater, WATER_COMMIT_MS);
  };

  // Leaving the screen mid-run still writes what was pressed. Unmount only:
  // stepping to another day doesn't need one, since the pending value carries
  // the day it belongs to and the timer lands it there regardless.
  useEffect(() => () => { commitWater(); }, [commitWater]);

  // What the card shows while a run settles. The stepper reads its own row and
  // the line under it reads the day, so a pending press has to move both or the
  // figure against the target lags a second behind the number being pressed.
  const shownWaterMl = pendingWaterMl !== null
    ? (pendingWaterMl > 0 ? pendingWaterMl : null)
    : storedWaterMl;
  const shownDayWaterMl = dayWaterMl - (storedWaterMl ?? 0) + (shownWaterMl ?? 0);
  // Only applies while looking at today — exercise minutes are a live reading
  // about today specifically, and history.ts carries no per-day exercise
  // figure to judge a past day's target against (see waterExerciseBoost.ts).
  const effectiveWaterTarget = isToday
    ? effectiveWaterTargetMl(nutritionTargets.waterMl, exerciseMinutesToday, waterExerciseBoost)
    : nutritionTargets.waterMl;
  const waterBoostApplied = isToday && waterExerciseBoostApplies(exerciseMinutesToday, waterExerciseBoost);
  const appliedWaterBoostMl = waterBoostApplied ? waterExerciseBoost?.boostMl ?? null : null;

  // Today only, for the same two reasons the water boost is: the reading is
  // about today specifically, and nothing here carries a past day's active
  // energy to judge that day's target against. Zero on every other day, and on
  // a day nothing was recorded, so the target below reads exactly as it did
  // before this feature existed — see activeEnergyBoost.ts.
  const appliedActiveEnergyKcal = isToday
    ? activeEnergyBoostKcal(activeEnergyToday, activeEnergyBoost)
    : 0;
  // The whole map, not just calories, because the totals card reads its target
  // for each nutrient out of one object. Identity is preserved when there is no
  // boost, so nothing downstream re-renders on a day this does not apply to.
  const effectiveTargets = useMemo(
    () => (appliedActiveEnergyKcal === 0 || nutritionTargets.calorieKcal === undefined
      ? nutritionTargets
      : {
        ...nutritionTargets,
        calorieKcal: nutritionTargets.calorieKcal + appliedActiveEnergyKcal,
      }),
    [nutritionTargets, appliedActiveEnergyKcal],
  );
  const waterTargets = useMemo(
    () => (effectiveWaterTarget === nutritionTargets.waterMl
      ? nutritionTargets
      : { ...nutritionTargets, waterMl: effectiveWaterTarget }),
    [nutritionTargets, effectiveWaterTarget],
  );
  const waterLine = describeWaterDay(shownDayWaterMl, shownWaterMl, effectiveWaterTarget, waterUnit);
  const waterBounds = waterRange(waterUnit);

  const handleReorder = (reordered: FoodLogListItem[]) => {
    const resolved = resolveFoodLogDrop(reordered);
    reorderEntries(resolved.map(e => ({ id: e.id, slot: e.slot, sortOrder: e.sortOrder })));
  };

  // Extra bottom padding so the last rows aren't hidden behind the floating
  // bar — same arithmetic every other bulk-selecting list uses.
  const selectionListPadding = tabBarHeight + spacing.sm + bulkBarHeight + spacing.sm;

  // Every nutrient the day actually stated, plus any the person set a target
  // for — a target is something to aim at for the whole day, so it belongs
  // on the card before anything is logged against it, not only after.
  // shownKeys is what the card leads with: foodLogPinnedNutrients, chosen in
  // the Nutrition sheet (defaults to calories and protein).
  //
  // Water is dropped here because the card below it says the same figure
  // against the same target and can be pressed. Left in, it read twice on
  // every day anybody drank anything, once as a row nothing could act on.
  const availableKeys = NUTRIENT_KEYS.filter(
    k => k !== 'waterMl' && (totals.total[k] !== undefined || effectiveTargets[k] !== undefined),
  );
  const shownKeys = allNutrients
    ? availableKeys
    : availableKeys.filter(k => foodLogPinnedNutrients.includes(k));

  /**
   * The day's planned meals with nothing logged against them, and a tap that
   * raises the meal's own offer to log it.
   *
   * **The same offer ticking the meal's "Eat" step raises** — `offerMealLog`
   * in the food log store, which is where it moved to when this became its
   * second caller. So a planned recipe gets the prompt that can measure it and
   * anything else gets the search sheet prefilled with the meal's name, and
   * either way the entry it writes carries `mealPlanEntryId` for free. Writing
   * a second, plainer path in from here would have been a third way to log a
   * planned meal that recorded less than the two that already existed.
   *
   * **Unlike the unattended offer, this ignores `mealLogPrompt`** — see the
   * store action's own note. That switch stops the app interrupting; it was
   * never meant to answer somebody tapping the thing.
   *
   * The whole row is the button, with a chevron as its only trailing element,
   * rather than a name beside a "Log" pill: the name is data-derived and would
   * lose the row to a fixed-width sibling (CLAUDE.md's rule about exactly
   * that), and a row that opens something is the shape the rest of the app
   * already uses for it.
   *
   * **A tap opens a small menu rather than the log sheet.** Going straight to
   * logging presumed that tapping a planned meal meant "I ate this"; the menu
   * makes logging one of the choices. `handleLogPlanned` is that choice.
   */
  const handleLogPlanned = useCallback(
    (coverage: SlotCoverage) => {
      const planned = coverage.planned[0];
      if (!planned) return;
      haptics.tap();
      offerMealLog(planned, { asked: true });
    },
    [offerMealLog],
  );

  const plannedMenuCoverage = useMemo(
    () => plannedOpen.find(c => c.slot === plannedMenu?.slot) ?? null,
    [plannedOpen, plannedMenu],
  );

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [optionsAnchor, setOptionsAnchor] = useState<CardAnchor | null>(null);
  // totalCount rather than this day's entries for Export: it reaches across
  // the whole history, the condition the mood and medication screens carry.
  // ==== Fasting ====
  // The card shows while a fast runs or on the day one ended
  // (showsFastingCard), so it costs nothing on screen for somebody who never
  // fasts; starting one is in the options menu.
  const fasts = useFastStore(s => s.fasts);
  const endFast = useFastStore(s => s.endFast);
  const [fastSheetOpen, setFastSheetOpen] = useState(false);
  // Kept while the sheet fades out, so it doesn't flip to "Start a fast" on the way down.
  const [fastEditing, setFastEditing] = useState<Fast | null>(null);
  const [lastMealAt, setLastMealAt] = useState<Date | null>(null);
  const fastRunning = activeFast(fasts) !== null;
  const anyFastEnded = fasts.some(f => f.endedAt !== null);
  const [fastHistoryOpen, setFastHistoryOpen] = useState(false);
  const openFastSheet = useCallback((fast: Fast | null) => {
    const now = new Date();
    if (!fast) {
      // Read from the database rather than the visible range: last night's
      // dinner is on a day this screen may not have loaded.
      const since = dayKeyOf(new Date(now.getTime() - 3 * 86_400_000));
      setLastMealAt(lastMealLoggedAt(useFoodLogStore.getState().entriesSince(since), now, isWaterEntry));
    }
    setFastEditing(fast);
    setFastSheetOpen(true);
  }, []);

  const optionsActions = useMemo<ActionMenuAction[]>(() => [
    ...(fastRunning ? [] : [{ key: 'fast', label: 'Start a fast', icon: 'timer-outline', onPress: () => openFastSheet(null) } as ActionMenuAction]),
    ...(anyFastEnded ? [{ key: 'pastFasts', label: 'Past fasts', icon: 'time-outline', onPress: () => setFastHistoryOpen(true) } as ActionMenuAction] : []),
    { key: 'saved', label: 'Saved meals', icon: 'bookmark-outline', onPress: () => setBrowseMealsOpen(true) },
    ...(scanShown ? [{ key: 'lookup', label: 'Look up a barcode', icon: 'barcode-outline', onPress: () => setLookupOpen(true) } as ActionMenuAction] : []),
    { key: 'targets', label: 'Nutrition settings', icon: 'flag-outline', onPress: () => setTargetsOpen(true) },
    ...(dayHasEntries || dayUnlogged
      ? [{
        key: 'unlogged',
        label: dayUnlogged ? 'Count this day again' : 'Didn’t log everything',
        icon: dayUnlogged ? 'checkmark-circle-outline' : 'remove-circle-outline',
        onPress: () => { animateLayout(); setDayUnlogged(dayKey, !dayUnlogged); },
      } as ActionMenuAction]
      : []),
    ...(totalCount > 0
      ? [{ key: 'export', label: 'Export food log', icon: 'share-outline', onPress: () => setExportOpen(true) } as ActionMenuAction]
      : []),
  ], [totalCount, fastRunning, anyFastEnded, openFastSheet, scanShown, dayKey, dayUnlogged, dayHasEntries, setDayUnlogged]);

  const plannedMenuActions = useMemo<ActionMenuAction[]>(() => {
    const coverage = plannedMenuCoverage;
    if (!coverage) return [];
    return [
      { key: 'log', label: 'Log this meal', icon: 'create-outline', onPress: () => handleLogPlanned(coverage) },
      { key: 'plan', label: 'Open in meal plan', icon: 'restaurant-outline', onPress: () => resetToMealPlan(dayKey) },
    ];
  }, [plannedMenuCoverage, handleLogPlanned, dayKey]);

  /**
   * "Planned for today" — the meals the plan has an answer for and the log
   * doesn't, plus how much of the day's plan is dealt with.
   *
   * Rendered in both branches below (inside the list's header on a day with
   * entries, above the empty state on a day without), because the day with
   * nothing logged is the one this most exists for and that is exactly the day
   * the list isn't drawn at all.
   */
  const plannedCard = plannedOpen.length === 0 ? null : (
    <View>
      <SectionHeading
        title={isToday ? 'Planned today' : 'Planned that day'}
        tone={isToday ? 'gold' : 'gray'}
        count={plannedProgress ? `${plannedProgress.done} of ${plannedProgress.total}` : undefined}
        accessibilityLabel={plannedProgress
          ? `${isToday ? 'Planned today' : 'Planned that day'}, ${plannedProgress.done} of ${plannedProgress.total} logged`
          : undefined}
      />
      {plannedOpen.map((coverage, index) => (
        <SectionCardRow key={coverage.slot} {...rowEdges(index, plannedOpen.length, true)} lineInset={spacing.md}>
        <View style={cardStyles.plannedRow}>
          <TouchableOpacity
            style={cardStyles.plannedMeal}
            activeOpacity={interaction.activeOpacity}
            onPress={e => {
              haptics.tap();
              setPlannedMenu({ slot: coverage.slot, anchor: { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } });
            }}
            accessibilityRole="button"
            accessibilityLabel={describePlannedSlot(coverage)}
            accessibilityHint="Shows options: log this planned meal or open it in the meal plan."
          >
            <Text style={cardStyles.plannedSlot}>{MEAL_SLOT_LABELS[coverage.slot]}</Text>
            <Text style={cardStyles.plannedDish} numberOfLines={2}>{plannedSlotDish(coverage)}</Text>
          </TouchableOpacity>
          <InkButton
            label="Log"
            variant="outline"
            onPress={() => { haptics.tap(); handleLogPlanned(coverage); }}
            accessibilityLabel={`Log ${plannedSlotDish(coverage)}`}
          />
        </View>
        </SectionCardRow>
      ))}
    </View>
  );

  /**
   * Water is its own card because it is the one figure on this
   * screen you add to rather than read. It had a unit, a target
   * range, a targets-sheet row and a parser arm and no way at all
   * to log a glass, so the bar sat at zero all day (#2515).
   *
   * A stepper rather than a row of glass-size pills, which is
   * `CountStepper`'s own argument: pills have to pick a size and a
   * ceiling for everyone, and half a bottle is then unsayable. −
   * at the floor clears the day, which is the undo.
   *
   * Rendered in both branches below, like `plannedCard`: a day with nothing
   * logged yet is exactly the day somebody opens this to add a first glass,
   * and the list (whose header this used to live in) isn't drawn on it.
   */
  const fastingCard = isToday && showsFastingCard(fasts, getCurrentDayStart()) ? (
    <FastingCard
      fasts={fasts}
      onStart={() => openFastSheet(null)}
      onEdit={openFastSheet}
      onHistory={() => setFastHistoryOpen(true)}
      onEnd={() => { haptics.success(); endFast(); }}
    />
  ) : null;

  const unloggedCard = dayUnlogged ? (
    <UnloggedDayCard onUndo={() => { animateLayout(); setDayUnlogged(dayKey, false); }} />
  ) : null;

  const waterCard = (
    <View>
      <SectionHeading title="Water" tone="teal" />
      <SectionCardRow first={false} last line={false}>
      <View style={cardStyles.block}>
      <View style={cardStyles.waterRow}>
        <View style={cardStyles.waterUnits}>
        {/* Two pills rather than a `SegmentedControl`: a unit beside
            a stepper is one of the cases that component's own doc
            comment lists as deliberately staying pills. */}
        {(['ml', 'flOz'] as const).map(u => (
          <TouchableOpacity
            key={u}
            style={[cardStyles.waterUnit, waterUnit === u && cardStyles.waterUnitOn]}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); commitWater(); setWaterUnit(u); }}
            accessibilityRole="button"
            accessibilityState={{ selected: waterUnit === u }}
            accessibilityLabel={u === 'ml' ? 'Show water in milliliters' : 'Show water in fluid ounces'}
          >
            <Text style={[cardStyles.waterUnitText, waterUnit === u && cardStyles.waterUnitTextOn]}>
              {u === 'ml' ? 'ml' : 'fl oz'}
            </Text>
          </TouchableOpacity>
        ))}
        </View>
        <CountStepper
          value={waterInUnit(shownWaterMl, waterUnit)}
          onChange={handleWaterChange}
          min={waterBounds.min}
          max={waterBounds.max}
          step={waterBounds.step}
          allowNull
          emptyLabel="None"
          format={n => describeWater(waterToMl(n, waterUnit), waterUnit)}
          label="Water"
          describeValue={n => (n === null
            ? 'No water logged'
            : describeWater(waterToMl(n, waterUnit), waterUnit))}
        />
      </View>
      {/* Written by `describeWaterDay` rather than
          `describeAgainstTarget`, so both halves come out in the same
          shape the stepper above uses — see its note. It withholds on
          a day with no water, and when the stepper has already said
          the figure. */}
      {waterLine !== null && <Text style={cardStyles.waterTarget}>{waterLine}</Text>}
      {appliedWaterBoostMl !== null && (
        <Text style={cardStyles.waterTarget}>
          +{describeWater(appliedWaterBoostMl, waterUnit)} for {exerciseMinutesToday} min of exercise today
        </Text>
      )}
      {effectiveWaterTarget !== undefined && shownDayWaterMl > 0 && (
        <ProgressBar
          progress={targetProgress('waterMl', shownDayWaterMl, waterTargets)}
          height={4}
          trackColor={cardColors.separator}
          color={targetStatusColor(targetStatus('waterMl', shownDayWaterMl, waterTargets), cardColors)}
          decorative
        />
      )}
      </View>
      </SectionCardRow>
    </View>
  );

  // A nutrient's day total as its totals row words it, target included, so the
  // contributors sheet can head its list with the same figure it was opened on.
  const totalText = (key: NutrientKey): string =>
    key === 'alcoholG' && effectiveTargets.alcoholG === undefined
      ? describeDrinks(totals.total[key] as number, standardDrinkGrams)
      : describeAgainstTarget(key, totals.total[key], effectiveTargets)
      ?? `${Math.round(totals.total[key] as number).toLocaleString()}${NUTRIENT_LABEL[key].unit === 'cal' ? '' : NUTRIENT_LABEL[key].unit}`;


  // Shown whenever there's something to say — a stated nutrient or a target
  // for one — regardless of whether the day has any entries yet. Withheld
  // (in favor of the note or nothing below) only when there's neither, same
  // as it always was for a day of unlinked entries.
  const totalsCard = availableKeys.length === 0 ? (
    dayEntries.length > 0 && !dayEntries.every(isWaterEntry) ? (
      // availableKeys is empty whenever every one of the day's entries was
      // logged with no nutrition and no target is set — a card with nothing
      // in it read as a rendering glitch rather than a state. A day holding
      // only the water row says nothing here, since the water card is its
      // total.
      <View style={styles.totalsEmptyNote}>
        <EmptyNote icon="stats-chart-outline">
          {`None of ${isToday ? "today’s" : "this day’s"} entries have nutrition yet. Link one to a food with nutrition to see totals here.`}
        </EmptyNote>
      </View>
    ) : null
  ) : (
    <View>
      <SectionHeading title="Nutrition" tone="rose" />
      <SectionCardRow first={false} last line={false}>
      <View style={cardStyles.block}>
      {shownKeys.map(key => (
        // The whole block is the button (label row, bar and the notes under
        // it), so a tap anywhere on the nutrient opens its contributors.
        <TouchableOpacity
          key={key}
          style={cardStyles.totalBlock}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); setContributorsKey(key); }}
          accessibilityRole="button"
          accessibilityLabel={`See which entries contributed to ${NUTRIENT_LABEL[key].label.toLowerCase()}`}
        >
        <View style={cardStyles.totalRow}>
          <View style={cardStyles.totalLabelCol}>
            <Text style={cardStyles.totalLabel}>{NUTRIENT_LABEL[key].label}</Text>
          </View>
          <View style={cardStyles.totalRight}>
            {/* The target, when there is one, and nothing suggested
                when there isn't — see nutritionTargets.ts. Reported
                flat beside the figure rather than as a percentage or
                a verdict: counts, never a score.

                `describeAgainstTarget` writes both halves rather than
                this file writing one and that module the other: the
                hand-rolled pair here rounded the total with
                `Math.round` and the target with `toLocaleString`, so
                a heavy day read "1840 of 2,000 cal" — two number
                formats on one line. */}
            <AnimatedNumber text={totalText(key)} style={cardStyles.totalValue} />
          </View>
        </View>
        {/* Colored by distance from the target, never by direction:
            whether being over a target is good or bad is not knowable
            (somebody tracking protein wants to reach it, somebody
            tracking sodium wants to stay under it), so `under` and
            `over` get different but equally neutral colors and only
            `met` — landing on the number chosen — gets green. See
            `targetStatus`. The exception is a target the person
            marked Stay under: they told the app the direction, so
            it reads through `limitStatus` and goes red past it. */}
        {effectiveTargets[key] !== undefined && (
          <ProgressBar
            progress={targetProgress(key, totals.total[key], effectiveTargets)}
            height={4}
            trackColor={cardColors.separator}
            color={isActiveLimit(key, effectiveTargets, nutritionLimits)
              ? limitStatusColor(limitStatus(key, totals.total[key], effectiveTargets, limitWarnPercent), cardColors)
              : targetStatusColor(targetStatus(key, totals.total[key], effectiveTargets), cardColors)}
            decorative
          />
        )}
        {describeNutrientCoverage(dayEntries, key) !== null && (
          <Text style={cardStyles.coverageNote}>{describeNutrientCoverage(dayEntries, key)}</Text>
        )}
        {/* Only the overage is said: "288mg left" repeated what the
            figure and bar above already show, but "5.6g over" is the
            warning, so it stays. */}
        {isActiveLimit(key, effectiveTargets, nutritionLimits)
          && limitStatus(key, totals.total[key], effectiveTargets, limitWarnPercent) === 'over' && (
          <Text style={[cardStyles.limitNote, cardStyles.limitNoteOver]}>
            {describeLimit(key, totals.total[key], effectiveTargets)}
          </Text>
        )}
        {/* Said out loud rather than folded silently into the figure
            above: a target that moved is one the person should be
            able to account for, which is the same reason
            `WeightGoalSheet` prints its arithmetic beside its answer.
            The reading is quoted too, so a figure that looks wrong
            can be traced to the number it came from rather than to
            this app. */}
        {key === 'alcoholG' && (totals.total[key] ?? 0) > 0 && (
          <Text style={cardStyles.boostNote}>{describeAlcoholGrams(totals.total[key] as number)}</Text>
        )}
        {key === 'calorieKcal' && appliedActiveEnergyKcal > 0 && (
          <Text style={cardStyles.boostNote}>
            +{appliedActiveEnergyKcal.toLocaleString()} cal from{' '}
            {Math.round(activeEnergyToday as number).toLocaleString()} active calories in
            Apple Health
          </Text>
        )}
        </TouchableOpacity>
      ))}
      {/* Withheld when expanding would add nothing. The list is
          filtered to nutrients the day actually stated or has a target
          for, so on a day of calories-and-protein-only entries the
          toggle used to sit there doing visibly nothing when tapped. */}
      {(allNutrients || availableKeys.length > shownKeys.length) && (
        <InlineAction
          label={allNutrients ? 'Show less' : 'Show every nutrient'}
          variant="neutral"
          onPress={() => { haptics.tap(); animateLayout(); setAllNutrients(v => !v); }}
        />
      )}
      </View>
      </SectionCardRow>
    </View>
  );

  // Counts, with one neutral bar toward the fixed "5 a day" figure. Still no
  // status colour and no met state, nothing that reads as a result
  // (`produceServings.ts`). Withheld on a day with nothing to say so an
  // empty day does not carry a row of zeros.
  const produceCard = produce.vegetable > 0 || produce.fruit > 0 || produce.unmeasured > 0 ? (
    <View>
      <SectionHeading title="Vegetables and fruit" tone="green" />
      <SectionCardRow first={false} last line={false}>
      <View style={cardStyles.block}>
      {(['vegetable', 'fruit'] as const).map(kind => {
        const label = kind === 'vegetable' ? 'Vegetables' : 'Fruit';
        return (
          <TouchableOpacity
            key={kind}
            style={cardStyles.totalRow}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setProduceOpen(true); }}
            accessibilityRole="button"
            accessibilityLabel="See which entries counted as vegetables and fruit"
          >
            <Text style={cardStyles.totalLabel}>{label}</Text>
            <Text style={cardStyles.totalValue}>{`about ${formatServings(produce[kind])}`}</Text>
          </TouchableOpacity>
        );
      })}
      {/* One neutral bar for the combined "5 a day". Same accent as the other
          bars and no status colour: it shows how far along the day is, and
          nothing changes when it fills. */}
      <TouchableOpacity
        style={cardStyles.totalBlock}
        activeOpacity={interaction.activeOpacity}
        onPress={() => { haptics.tap(); setProduceOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel="See which entries counted as vegetables and fruit"
      >
        <View style={cardStyles.totalRow}>
          <Text style={cardStyles.totalLabel}>{`${DAILY_PRODUCE_SERVINGS} a day`}</Text>
          <Text style={cardStyles.waterTarget}>
            {`about ${formatServings(produce.vegetable + produce.fruit)} of ${DAILY_PRODUCE_SERVINGS}`}
          </Text>
        </View>
        <ProgressBar
          progress={dailyProduceProgress(produce.vegetable, produce.fruit)}
          height={4}
          trackColor={cardColors.separator}
          accessibilityLabel={`Vegetables and fruit, about ${formatServings(produce.vegetable + produce.fruit)} of ${DAILY_PRODUCE_SERVINGS} servings`}
        />
      </TouchableOpacity>
      <Text style={cardStyles.boostNote}>
        {produce.unmeasured > 0
          ? `Servings of 80 g. ${produce.unmeasured === 1 ? '1 entry' : `${produce.unmeasured} entries`} could not be fully measured, so the count may be low.`
          : 'Servings of 80 g, estimated from food names and weights.'}
      </Text>
      </View>
      </SectionCardRow>
    </View>
  ) : null;

  /**
   * Logs a saved meal on the day in view, linked to the planned dish it is named
   * for, if any. `hold` is the review sheet's switch, and true for a one-tap log.
   */
  const logMealHere = (meal: SavedMeal, slot: MealSlot | null, hold: boolean) => {
    logSavedMeal(meal, slot, loggingAt, {
      mealPlanEntryId: plannedMealForLog(loggingAt, { slot, recipeId: null, names: [meal.name] }),
      ...holdOnLog(hold, useSettingsStore.getState().healthWriteEnabled),
    });
  };

  /**
   * The review of the saved meal in `reviewMealId`, for one host. Only the host
   * the review was raised from shows it, and it renders inside that host's
   * Modal. `onLogged` is what the host does once the meal is written.
   */
  const renderSavedMealReview = ({ host, slot, onLogged }: {
    host: 'addList' | 'search' | 'browse';
    slot: MealSlot | null;
    onLogged: (label: string) => void;
  }) => shownReviewMeal && (
    <SavedMealReviewSheet
      visible={reviewMeal !== null && reviewHost === host}
      meal={shownReviewMeal}
      slot={slot}
      at={loggingAt}
      onLog={(items, chosenSlot, hold) => {
        logMealHere({ ...shownReviewMeal, items }, chosenSlot, hold);
        setReviewMealId(null);
        onLogged(shownReviewMeal.name);
      }}
      onSaveChanges={items => replaceSavedMealItems(shownReviewMeal.id, items)}
      onRenameMeal={name => renameSavedMeal(shownReviewMeal.id, name)}
      onClose={() => setReviewMealId(null)}
    />
  );

  /** The saved meals list for one host, with the review nested inside it. */
  const renderSavedMealsList = ({ visible, host, slot, onClose, onLogged }: {
    visible: boolean;
    host: 'addList' | 'browse';
    slot: MealSlot | null;
    onClose: () => void;
    onLogged: (label: string) => void;
  }) => (
    <SavedMealsSheet
      visible={visible}
      meals={savedMeals}
      onLog={meal => {
        logMealHere(meal, slot, true);
        onLogged(meal.name);
      }}
      onDelete={meal => removeSavedMeal(meal.id)}
      onReview={meal => openReview(meal.id, host)}
      onClose={onClose}
      // Inside the saved meals sheet's own Modal for the same reason that one
      // is inside the add sheet's.
      overlays={renderSavedMealReview({
        host,
        slot,
        onLogged: label => { onLogged(label); },
      })}
    />
  );

  return (
    // Never a `SafeAreaView`: its inset arrives after the first frame is drawn, so the
    // whole page opened under the status bar and dropped into place.
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Food log"
        overline={format(dayDate, 'EEEE, MMMM d')}
        subtitleRolls
        subtitle={
          dayEntries.length === 0
            ? undefined
            : `${dayEntries.length} ${dayEntries.length === 1 ? 'entry' : 'entries'}`
        }
        // Hidden while selecting, same as every other bulk-selecting list —
        // the bar below takes over the bottom of the screen and these three
        // aren't things you're doing mid-selection anyway.
        actions={withScreenSettings(selectionMode ? undefined : [
          // sparkles means "calls api.anthropic.com, needs a key" app-wide —
          // see the note in GroceryCatalogSheet on why a local heuristic uses
          // color-wand instead.
          // Both of these render inside FoodLogEntrySheet's own Modal (see the
          // note on `overlays` at its call site below), so they need that
          // sheet's Modal presented too, or they have no view controller to
          // present from and silently do nothing.
          ...(estimateRoute !== 'unavailable' ? [{
            icon: 'sparkles',
            // The add sheet estimates inline: type what you ate, then Estimate.
            onPress: () => { haptics.tap(); setAddingSlot(guessedSlot); setAddOpen(true); },
            accessibilityLabel: 'Estimate a meal from a description',
          } satisfies ScreenHeaderAction] : []),
          ...(scanShown ? [{
            icon: 'scan',
            onPress: () => { haptics.tap(); setAddingSlot(guessedSlot); setAddOpen(true); setScanOpen(true); },
            accessibilityLabel: 'Scan a barcode to log',
          } satisfies ScreenHeaderAction] : []),
          // Saved meals, nutrition settings and export live in one menu: three
          // rarely-used icons beside the two logging shortcuts crowded the title.
          {
            icon: 'dots',
            onPress: (e: GestureResponderEvent) => {
              haptics.tap();
              setOptionsAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
              setOptionsOpen(true);
            },
            accessibilityLabel: 'Food log options',
          } satisfies ScreenHeaderAction,
          // Plain logging moved to the FAB below, same as every other
          // primary-add list screen — selecting is reached by swiping a row.
        ], screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <PageColors>
      <HubPills hub="kitchen" active="FoodLog" />
      <TipHost screen="foodLog" />

      <View style={styles.dayNav}>
        <HoverTouchable
          style={styles.dayNavButton}
          activeOpacity={interaction.activeOpacity}
          onPress={() => step(-1)}
          accessibilityRole="button"
          accessibilityLabel="Previous day"
        >
          <Ionicons name="chevron-back" size={iconSize.sm} color={colors.text} />
        </HoverTouchable>
        {/* The date itself, not "Back to today" — that text said which of two
            states you were in but never which day you were actually looking
            at, so reading it meant checking the header instead. This is
            always the answer to "what day is this", at a glance. */}
        <TouchableOpacity
          style={styles.dayNavCenter}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); setDayPickerOpen(true); }}
          accessibilityRole="button"
          accessibilityLabel={isToday ? 'Today. Pick a day' : `${format(dayDate, 'EEEE, MMMM d')}. Pick a day`}
        >
          <Text style={styles.dayNavDateText}>
            {isToday ? 'Today' : format(dayDate, 'EEE, MMM d')}
          </Text>
          {!isToday && (
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              hitSlop={{ top: 4, bottom: 8, left: 8, right: 8 }}
              onPress={() => { haptics.tap(); exitSelection(); setDayKey(todayKey); }}
              accessibilityRole="button"
              accessibilityLabel="Back to today"
            >
              <Text style={styles.dayNavBackText}>Back to today</Text>
            </TouchableOpacity>
          )}
        </TouchableOpacity>
        <HoverTouchable
          style={styles.dayNavButton}
          activeOpacity={interaction.activeOpacity}
          onPress={() => step(1)}
          disabled={isToday}
          accessibilityRole="button"
          accessibilityLabel="Next day"
          accessibilityState={{ disabled: isToday }}
        >
          <Ionicons name="chevron-forward" size={iconSize.sm} color={isToday ? colors.textTertiary : colors.text} />
        </HoverTouchable>
      </View>

      <ProductRatingOffer />

      {dayEntries.length === 0 ? (
        // Scrolls, because the cards above can take more than the screen: with
        // a tip showing, a planned meal and every nutrient open, a plain View
        // left the empty state centered in negative space, drawn over the
        // water card with its button under the tab bar. `flexGrow` keeps it
        // centered in what's left whenever there is room.
        <ScrollView refreshControl={pullSearch.refreshControl} style={styles.emptyScroll} contentContainerStyle={styles.emptyScrollContent}>
          <View>
            {/* An empty day used to show only the cards around the log, so
                a first visit had nothing saying where food goes. */}
            <View style={styles.totalsEmptyNote}>
              <EmptyNote icon="restaurant-outline">
                {`Nothing logged ${isToday ? 'today' : 'on this day'} yet. Tap + to add what you ate.`}
              </EmptyNote>
            </View>
            <PendingEstimatesCard onRefine={setReviewing} />
            {unloggedCard}
            {fastingCard}
            {plannedCard}
            {totalsCard}
            {produceCard}
            {waterCard}
          </View>
        </ScrollView>
      ) : (
        <PaintSelectionProvider {...paintProps}>
          <FabDropZoneProvider
            ref={dropZonesRef}
            onIntentChange={fabIntentChannel.publish}
            scroller={foodScrollControl}
          >
          <ReorderableList
            refreshControl={pullSearch.refreshControl}
            data={listItems}
            keyExtractor={foodListItemKey}
            scrollToTop={{ bottom: floatBottom }}
            scrollControlRef={foodScrollControl}
            // A paint gesture owns the touch for its duration, same reason
            // every other selectable list turns scrolling off for one, and
            // the add button's drag scrolls the list itself instead.
            scrollEnabled={!painting}
            contentContainerStyle={styles.scrollContent}
            placeholderStyle={styles.dropSlot}
            onReorder={handleReorder}
            ListHeaderComponent={
              <>
              <PendingEstimatesCard onRefine={setReviewing} />
              {unloggedCard}
              {fastingCard}
              {plannedCard}
              {totalsCard}
              {produceCard}
              {waterCard}
              </>
            }
            ListFooterComponent={
              <View style={{ height: selectionMode ? selectionListPadding : tabBarHeight + fabClearance }} />
            }
            renderItem={({ item, drag, isActive }) => {
              const zone = isActive ? null : dropTargetsByKey.get(foodListItemKey(item))?.zone ?? null;
              if (item.type === 'header') {
                const section = sectionBySlot.get(item.slot);
                const slotLabel = item.slot ? MEAL_SLOT_LABELS[item.slot] : 'Other';
                const tone = mealTypeColorOf(item.slot) ?? 'gray';
                return (
                  <FabDropZone zone={zone}>
                  <SectionHeading
                    title={slotLabel}
                    tone={tone}
                    count={section && section.totals.total.calorieKcal !== undefined
                      ? `${Math.round(section.totals.total.calorieKcal)} cal`
                      : undefined}
                    right={
                      <HoverTouchable
                        style={styles.sectionAdd}
                        onPress={() => { haptics.tap(); setAddingSlot(item.slot); setAddOpen(true); }}
                        activeOpacity={interaction.activeOpacity}
                        hitSlop={{ top: 6, bottom: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel={`Add to ${slotLabel}`}
                      >
                        <Ionicons name="add-circle" size={iconSize.lg} color={colors.sections[tone].ink} />
                      </HoverTouchable>
                    }
                  />
                  </FabDropZone>
                );
              }
              return (
                <FabDropZone zone={zone}>
                <SectionCardRow {...(edges.get(foodListItemKey(item)) ?? MIDDLE_ROW)} lifted={isActive} lineInset={spacing.md}>
                <FoodLogRow
                  entry={item.entry}
                  run={runByEntryId.get(item.entry.id)}
                  isActive={isActive}
                  selectionMode={selectionMode}
                  selected={selectedIds.has(item.entry.id)}
                  drag={selectionMode ? undefined : drag}
                  styles={cardStyles}
                  colors={cardColors}
                  waterUnit={waterUnit}
                  onToggleSelect={toggleSelection}
                  onSwipeSelect={enterSelectionMode}
                  onOpenMenu={handleOpenMenu}
                  onOpenRunMenu={handleOpenRunMenu}
                  onEdit={handleEditEntry}
                  onConfirmHeld={confirmHeldEntry}
                />
                </SectionCardRow>
                </FabDropZone>
              );
            }}
          />
          </FabDropZoneProvider>
        </PaintSelectionProvider>
      )}

      </PageColors>

      {/* The bulk bar sits where the FAB does, and logging a new entry isn't
          something you're doing mid-selection anyway. */}
      {!selectionMode && (
        <LogFoodFabWithDropLabel
          channel={fabIntentChannel}
          slotByKey={dropTargetsByKey}
          onPress={() => { setAddingSlot(guessedSlot); setAddOpen(true); }}
          accessibilityLabel="Log something you ate"
          drag={fabDrag}
          dragHint="Drop on a meal to log it there. Drop on the button to cancel."
        />
      )}

      {selectionMode && (
        <ListBulkBar
          selectedCount={selectedIds.size}
          totalCount={dayEntries.length}
          category={{
            title: 'Move to meal',
            noun: 'a meal',
            options: mealSlotOptions,
            noneLabel: 'Other',
            onSet: handleBulkMove,
          }}
          actions={[
            { key: 'duplicate', icon: 'copy', label: 'Duplicate', onPress: handleBulkDuplicate },
            { key: 'saveMeal', icon: 'bookmark', label: 'Save as meal', onPress: handleBulkSaveMeal },
            { key: 'delete', icon: 'trash', label: BUTTON_LABEL.delete, tone: 'destructive', onPress: handleBulkDelete },
          ]}
          onSelectAll={() => selectAll(dayEntries.map(e => e.id))}
          onDeselectAll={deselectAll}
          onCancel={exitSelection}
          bottomInset={tabBarHeight}
          onHeightChange={setBulkBarHeight}
        />
      )}

      {/* Warm: adding food is what this screen is for, and the sheet is
          large enough that building it on the first tap was a visible wait. */}
      <LazySheet open={addOpen || reviewing !== null} warm>
        <FoodLogEntrySheet
          ref={addSheetRef}
          visible={addOpen || reviewing !== null}
          slot={reviewing ? reviewing.slot : addingSlot}
          at={reviewingAt ?? loggingAt}
          initialQuery={reviewing?.description ?? arrivedQuery}
          mealPlanEntryId={reviewing?.mealPlanEntryId}
          reviewing={reviewing}
          allowBurst={reviewing === null}
          onClose={() => { setAddOpen(false); setReviewing(null); setArrivedQuery(undefined); }}
          canEstimate={estimateRoute !== 'unavailable'}
          onScan={scanShown ? code => { setScanCode(code ?? null); setScanOpen(true); } : undefined}
          onPhotographLabel={scanShown ? setLabel : undefined}
          onSavedMeal={() => setSavedMealsOpen(true)}
          savedMeals={savedMeals}
          onPickSavedMeal={meal => openReview(meal.id, 'search')}
          onLogSavedMeal={(meal, slot) => {
            // The meal the sheet has chosen, which can differ from the one it opened on.
            logMealHere(meal, slot, true);
            keepAddSheetOrClose([meal.name]);
          }}
          // Inside that sheet's own Modal, not beside it: as siblings these
          // presented from the root view controller, which was already
          // presenting the sheet, so iOS refused and Scan/Describe/Saved meals
          // silently did nothing and wedged the screen. See `overlays`' own note
          // on `FoodLogEntrySheet`. The sheet stays visible underneath, so
          // cancelling any of them returns to it with the query still typed.
          // Each files under the meal chosen on the sheet, not the one it opened on.
          overlays={chosenSlot => (
            <>
              <ScanToLogFlow
                visible={scanOpen}
                slot={chosenSlot}
                at={loggingAt}
                label={label}
                initialCode={scanCode}
                onLabelClose={() => setLabel(null)}
                onClose={() => { setScanOpen(false); setScanCode(null); }}
                // Closes the "What did you eat?" sheet underneath too, only once
                // a scan actually logs something — cancelling leaves it open,
                // same as backing out of its own database search does.
                onLogged={labels => keepAddSheetOrClose(labels)}
              />
              {renderSavedMealsList({
                visible: savedMealsOpen,
                host: 'addList',
                slot: chosenSlot,
                onClose: () => { setSavedMealsOpen(false); setReviewMealId(null); },
                onLogged: label => { setSavedMealsOpen(false); keepAddSheetOrClose([label]); },
              })}
              {renderSavedMealReview({
                host: 'search',
                slot: chosenSlot,
                onLogged: label => keepAddSheetOrClose([label]),
              })}
            </>
          )}
        />
      </LazySheet>
      {/* The saved meals list opened from the header, with no add sheet under it. */}
      <LazySheet open={browseMealsOpen}>
        {renderSavedMealsList({
          visible: browseMealsOpen,
          host: 'browse',
          slot: guessedSlot,
          onClose: () => { setBrowseMealsOpen(false); setReviewMealId(null); },
          onLogged: () => setBrowseMealsOpen(false),
        })}
      </LazySheet>
      {/* The same sheet, reopened on an entry rather than on an empty form. A
          second mount rather than a flag on the one above, so an add halfway
          through and a correction can't share a set of fields. It offers
          neither Describe nor Scan: both are ways of answering "what did you
          eat" from scratch, and this already has that answer. */}
      <LazySheet open={editingEntry !== null}>
        <FoodLogEntrySheet
          visible={editingEntry !== null}
          editing={editingEntry}
          slot={editingEntry?.slot ?? null}
          at={loggingAt}
          onClose={() => setEditingEntry(null)}
        />
      </LazySheet>
      {/* Provenance only: the entry's own figures are a snapshot of what was
          eaten and must not follow the pointer. See `FoodLogPatch`. */}
      <ActionMenu
        visible={optionsOpen}
        title="Food log"
        actions={optionsActions}
        anchor={optionsAnchor}
        onClose={() => setOptionsOpen(false)}
      />
      <LazySheet open={lookupOpen}>
        <ScanLookupSheet visible={lookupOpen} onClose={() => setLookupOpen(false)} />
      </LazySheet>
      <LazySheet open={fastSheetOpen}>
        <FastSheet
          visible={fastSheetOpen}
          fast={fastEditing}
          lastMealAt={lastMealAt}
          onClose={() => setFastSheetOpen(false)}
        />
      </LazySheet>
      <LazySheet open={fastHistoryOpen}>
        <FastHistorySheet
          visible={fastHistoryOpen}
          // One sheet at a time: the list closes as the editor opens, which
          // SheetModal sequences (see "Two sibling Modals" in CLAUDE.md).
          onEdit={fast => { setFastHistoryOpen(false); openFastSheet(fast); }}
          onClose={() => setFastHistoryOpen(false)}
        />
      </LazySheet>
      <ActionMenu
        visible={plannedMenuCoverage !== null}
        title={plannedMenuCoverage ? describePlannedSlot(plannedMenuCoverage) : ''}
        actions={plannedMenuActions}
        anchor={plannedMenu?.anchor ?? null}
        onClose={() => setPlannedMenu(null)}
      />
      <ActionMenu
        visible={menuEntry !== null}
        title={menuEntry?.label ?? ''}
        actions={menuActions}
        anchor={menuAnchor}
        onClose={() => setMenuEntry(null)}
      />
      <NameSheet request={naming} onClose={() => setNaming(null)} />
      <ActionMenu
        visible={runMenu !== null}
        title={runMenu?.run.name ?? ''}
        actions={runMenuActions}
        anchor={runMenu?.anchor ?? null}
        onClose={() => setRunMenu(null)}
      />
      <LazySheet open={linkingEntry !== null}>
        <CatalogLinkSheet
          visible={linkingEntry !== null}
          subject={linkingEntry?.label ?? ''}
          items={items}
          products={itemProducts}
          initialQuery={linkingEntry?.label ?? ''}
          currentItemId={linkingEntry?.itemId ?? null}
          currentProductId={linkingEntry?.productId ?? null}
          onClose={() => setLinkingEntry(null)}
          onPick={(item, product) => {
            // Both, together. The sheet has just asked each question in turn, so
            // a box left over from the previous item can't survive here — and
            // where the item has no boxes at all, `product` is null, which is the
            // same answer the old single-step pick wrote.
            if (linkingEntry) {
              updateEntry(linkingEntry.id, { itemId: item.id, productId: product?.id ?? null });
            }
            setLinkingEntry(null);
          }}
        />
      </LazySheet>
      {/* Through reviseEntry, since the figures change and Health holds them:
          the old samples come out and the new amount goes in. */}
      <LazySheet open={amountEntry !== null}>
        <EstimateAmountSheet
          visible={amountEntry !== null}
          entry={amountEntry}
          onSave={patch => {
            if (amountEntry) reviseEntry(amountEntry.id, patch);
          }}
          onClose={() => setAmountEntry(null)}
        />
      </LazySheet>
      <LazySheet open={contributorsKey !== null}>
        <NutrientContributorsSheet
          visible={contributorsKey !== null}
          nutrientKey={contributorsKey}
          entries={dayEntries}
          total={contributorsKey && totals.total[contributorsKey] !== undefined ? totalText(contributorsKey) : null}
          // Closes this sheet and opens the editor in one commit. They are
          // siblings, and `SheetModal` holds the open until the close has landed.
          onEdit={entry => { setContributorsKey(null); setEditingEntry(entry); }}
          onClose={() => setContributorsKey(null)}
        />
      </LazySheet>
      <LazySheet open={produceOpen}>
        <ProduceContributorsSheet
          visible={produceOpen}
          entries={dayEntries}
          recipeGrams={produceResolver}
          total={`about ${formatServings(produce.vegetable)} vegetable, about ${formatServings(produce.fruit)} fruit`}
          onEdit={entry => { setProduceOpen(false); setEditingEntry(entry); }}
          onClose={() => setProduceOpen(false)}
        />
      </LazySheet>
      <LazySheet open={targetsOpen}>
        <NutritionTargetsSheet
          visible={targetsOpen}
          onClose={() => setTargetsOpen(false)}
        />
      </LazySheet>
      <LazySheet open={exportOpen}>
        <CsvExportSheet
          visible={exportOpen}
          onClose={() => setExportOpen(false)}
          hint={'A spreadsheet of your entries: day, time, meal, what you '
            + 'ate and how much, where the figures came from, and each nutrient. A figure that '
            + 'was never recorded is left blank.'}
          dialogTitle="Share your food log"
          select={entriesSince}
          toCsv={foodLogExportCsv}
          fileName={foodLogExportFileName}
          summary={foodLogExportSummary}
        />
      </LazySheet>
      {/* The app's own date picker, as CLAUDE.md's note on it says to reach for
          any time a feature asks "what date?". Time of day and Suggest are off:
          this picks which day to read, not a task's schedule. allowFuture is
          off too — a food log entry records what was eaten, which a day that
          hasn't happened yet has no answer for, same reasoning
          MoodLogSheet's own allowFuture={false} rests on. */}
      <LazySheet open={dayPickerOpen}>
        <WhenPicker
          visible={dayPickerOpen}
          value={dayDate}
          title="Which day"
          showTimeOfDay={false}
          showSuggest={false}
          allowFuture={false}
          onConfirm={date => {
            setDayPickerOpen(false);
            if (!date) return;
            haptics.tap();
            exitSelection();
            setDayKey(dayKeyOf(date));
          }}
          onCancel={() => setDayPickerOpen(false)}
        />
      </LazySheet>
      {/* Re-dating an entry moves it rather than editing it in place — see
          `moveEntry`'s own doc comment for why. Seeded on the entry's current
          day, same as the header's own picker seeds on the day on screen. */}
      <LazySheet open={redatingEntry !== null}>
        <WhenPicker
          visible={redatingEntry !== null}
          value={redatingEntry ? dayKeyToDate(redatingEntry.dayKey) : new Date()}
          title="Re-date entry"
          showTimeOfDay={false}
          showSuggest={false}
          allowFuture={false}
          onConfirm={date => {
            const entry = redatingEntry;
            setRedatingEntry(null);
            if (!date || !entry) return;
            handleRedate(entry, date);
          }}
          onCancel={() => setRedatingEntry(null)}
        />
      </LazySheet>
      <LazySheet open={retimingEntry !== null}>
        <CalendarPicker
          visible={retimingEntry !== null}
          value={retimingEntry ? new Date(retimingEntry.atISO) : null}
          mode="datetime"
          title="Change time"
          onConfirm={at => {
            const entry = retimingEntry;
            setRetimingEntry(null);
            if (entry) handleRetime(entry, at);
          }}
          onCancel={() => setRetimingEntry(null)}
        />
      </LazySheet>
      <LazySheet open={duplicating !== null}>
        <WhenPicker
          visible={duplicating !== null}
          value={getLogicalToday()}
          title={duplicating && duplicating.length > 1 ? `Duplicate ${duplicating.length} entries to` : 'Duplicate to'}
          showTimeOfDay={false}
          showSuggest={false}
          allowFuture={false}
          onConfirm={date => {
            const list = duplicating;
            setDuplicating(null);
            if (!date || !list) return;
            handleDuplicate(list, date);
          }}
          onCancel={() => setDuplicating(null)}
        />
      </LazySheet>
      {pullSearch.sheet}
    </View>
  );
}

/**
 * The bar's fill color for a target status. Blue and orange rather than
 * green/red for `under`/`over` — see `targetStatus`'s own doc comment: the
 * app doesn't know whether over or under is the direction someone wants, so
 * neither reads as good or bad. `met` is green because that's not a value
 * judgement about the nutrient, only that the day landed on the number the
 * person chose to aim at.
 */
function targetStatusColor(status: TargetStatus, colors: Colors): string {
  if (status === 'met') return colors.green;
  if (status === 'over') return colors.orange;
  return colors.accent;
}

/**
 * The bar's fill for a nutrient the person marked Stay under: the usual accent
 * while there's room, orange once the day is close (`limitWarnPercent`), red
 * past it. Theirs to have asked for, unlike `targetStatusColor`'s neutrality.
 */
function limitStatusColor(status: LimitStatus, colors: Colors): string {
  if (status === 'over') return colors.red;
  if (status === 'near') return colors.orange;
  return colors.accent;
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.page },
    dayNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    dayNavButton: { padding: spacing.sm },
    dayNavCenter: { alignItems: 'center', paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
    dayNavDateText: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
    dayNavBackText: { color: colors.accent, fontSize: font.xs, marginTop: spacing.xxs },
    scrollContent: { flexGrow: 1 },
    // The card is the only one on screen when the day is empty, so it needs the
    // side gutter the list's own contentContainerStyle would otherwise give it.
    emptyScroll: { flex: 1 },
    emptyScrollContent: { flexGrow: 1 },
    totalsEmptyNote: { marginHorizontal: sectionCard.inset, marginTop: sectionCard.gap },
    sectionAdd: { height: sectionCard.headLine, justifyContent: 'center' },
    dropSlot: {
      marginHorizontal: sectionCard.inset,
      borderWidth: spacing.xs,
      borderColor: colors.card,
      backgroundColor: colors.bgTertiary,
    },
  });
}

/** What is inside a section's card, from `useCardColors`. */
function makeCardStyles(colors: Colors) {
  return StyleSheet.create({
    block: { paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.sm, gap: spacing.smd },
    plannedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.smd,
      paddingVertical: 9,
      paddingHorizontal: spacing.md,
    },
    plannedMeal: { flex: 1, minWidth: 0 },
    plannedSlot: { ...rowMeta(colors) },
    plannedDish: { ...rowTitle(colors) },
    waterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    waterUnits: { flexDirection: 'row', gap: spacing.sm },
    waterUnit: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radius.full,
      backgroundColor: colors.bgTertiary,
    },
    // Neutral rather than accent-filled, which is what `TaskEditor`'s own water
    // unit pills already do: this picks how a number is shown, and an accent
    // fill would make it the loudest thing on a card whose point is the figure
    // and its bar.
    waterUnitOn: { backgroundColor: colors.bgQuaternary },
    waterUnitText: { color: colors.text, fontSize: font.xs, fontWeight: fontWeight.medium },
    waterUnitTextOn: { fontWeight: fontWeight.semibold },
    waterTarget: { ...rowMeta(colors) },
    boostNote: { ...rowMeta(colors) },
    limitNote: { ...rowMeta(colors) },
    coverageNote: { ...rowMeta(colors) },
    limitNoteOver: { color: colors.redText, fontWeight: fontWeight.semibold },
    totalBlock: { gap: spacing.xs },
    totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    totalLabelCol: { flexShrink: 1 },
    totalLabel: { color: colors.text, fontSize: font.md, lineHeight: lineHeight.md },
    totalRight: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
    totalValue: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
    // A saved meal's foods sit under its name, stepped in from it by a rule down
    // their side: what is one meal without a card around it. Each row carries
    // its own piece of the rule, so the list needs no row that spans several.
    runRule: { marginLeft: spacing.md, borderLeftWidth: 2, borderLeftColor: colors.separator },
    runCaption: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
      gap: spacing.sm,
    },
    runName: { flex: 1, color: colors.text, fontSize: font.md, lineHeight: lineHeight.md, fontWeight: fontWeight.bold },
    runCount: { ...rowMeta(colors) },
    // Holds the row's own background (and the selected/active overrides
    // below) so it spans both the tappable row and the nutrient panel that
    // can expand underneath it — one continuous card, not two.
    entryOuter: {
      backgroundColor: colors.bg,
    },
    entryRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    // Opaque, not `colors.accentSubtle` directly: this can be applied the
    // instant a swipe-select commits, while `SwipeableRow`'s own panel is
    // still open behind this row mid-close-animation. A translucent
    // background there lets the panel's solid color bleed through for the
    // whole close, then vanish abruptly when the panel finally snaps shut —
    // reading as a transparency glitch rather than the row settling into its
    // selected tint. Flattening it against the row's own resting background
    // keeps the same look in the normal (non-swiping) selected state.
    entryRowSelected: { backgroundColor: flattenOverlay(colors.accentSubtle, colors.bg) },
    entryRowActive: { backgroundColor: colors.bgTertiary },
    entryContent: {
      flex: 1,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.smd,
    },
    entryText: { gap: spacing.xxs },
    entryTitle: { ...rowTitle(colors) },
    entryMeta: { ...rowMeta(colors) },
    entryHeldRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xsm },
    entryHeldText: { color: colors.warningText, fontSize: font.sm },
    entryTime: { ...rowMeta(colors) },
    entryMenuButton: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
    entrySelectDot: { paddingHorizontal: spacing.md },
    entryNutrients: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
      gap: spacing.xxs,
    },
    entryNutrientRow: { flexDirection: 'row', justifyContent: 'space-between' },
    entryNutrientLabel: { color: colors.textSecondary, fontSize: font.sm },
    entryNutrientValue: { color: colors.text, fontSize: font.sm },
    entryBreakdown: { marginTop: spacing.smd, gap: spacing.xxs },
    entryBreakdownHeader: { ...fieldLabel(colors), marginBottom: spacing.xs },
    // A component's name can be long, so it takes the row and the figure stays short.
    entryBreakdownLabel: { flex: 1, marginRight: spacing.md },
    entryEdit: { alignSelf: 'flex-end', marginTop: spacing.smd },
  });
}

/**
 * One entry's row. Swipe left enters bulk selection (same contract every
 * other list in the app uses); long press drags it — across a meal boundary
 * as readily as within one — and is off for the duration of a selection, the
 * same trade Templates/Projects/People all make. The "…" button that takes
 * the checkbox's place outside selection mode is the one surviving way to
 * forget a single entry: deleting doesn't belong on a swipe (see
 * `SwipeableRow`'s own doc comment), and there's no per-entry editor to hang
 * it off, so the bulk bar is the only other route.
 *
 * Outside selection mode, a tap expands the row in place to list the
 * nutrients `entry.nutrition` actually states — the amounts eaten, not the
 * per-100g panel. `onLongPress={drag}` still starts a reorder drag either
 * way, so expanding never fights it.
 */
/** The list's own row key, which is also the key a drop zone registers under. */
function foodListItemKey(item: FoodLogListItem): string {
  return item.type === 'entry' ? `entry-${item.entry.id}` : `${item.type}-${item.slot ?? 'none'}`;
}

// The add button, naming the meal a release right now would log into. Its own
// component so the label changing mid-drag re-renders the button and nothing
// else (see `useFabIntentSelector`).
function LogFoodFabWithDropLabel({
  channel,
  slotByKey,
  ...props
}: {
  channel: FabIntentChannel;
  slotByKey: Map<string, { slot: MealSlot | null }>;
} & Omit<React.ComponentProps<typeof Fab>, 'dragLabel'>) {
  const label = useFabIntentSelector(channel, (intent: FabDropIntent | null) => {
    if (intent === null) return null;
    if (intent.kind === 'cancel') return BUTTON_LABEL.cancel;
    const target = intent.kind === 'insert' ? slotByKey.get(intent.anchorKey) : undefined;
    if (!target) return 'Log food';
    return target.slot ? `Log to ${MEAL_SLOT_LABELS[target.slot]}` : 'Log with no meal';
  });
  return <Fab {...props} dragLabel={label} />;
}

const FoodLogRow = React.memo(function FoodLogRow({
  entry, run, isActive, selectionMode, selected, drag, styles, colors, waterUnit, onToggleSelect, onSwipeSelect, onOpenMenu, onOpenRunMenu, onEdit, onConfirmHeld,
}: {
  entry: FoodLogEntry;
  /** Set when the entry was logged as part of a saved meal. See `savedMealRuns`. */
  run?: SavedMealRun;
  isActive: boolean;
  selectionMode: boolean;
  selected: boolean;
  drag?: () => void;
  styles: ReturnType<typeof makeCardStyles>;
  colors: Colors;
  // A string from settings, so it keeps the memo stable: the day's water entry
  // reads in the unit its card above is stepped in (`waterEntryQuantity`).
  waterUnit: WaterUnit;
  // Each takes what it acts on rather than being closed over it, so the screen
  // can hand every row the same stable function and the memo above holds. An
  // inline arrow per row is a fresh identity per render and defeats it, which
  // is the same rule `renderTaskRow`'s `rowKey` exists for on Today.
  onToggleSelect: (entryId: string) => void;
  onSwipeSelect: (entryId: string) => void;
  onOpenMenu: (entry: FoodLogEntry, anchor?: CardAnchor) => void;
  onOpenRunMenu: (run: SavedMealRun, anchor?: CardAnchor) => void;
  onEdit: (entry: FoodLogEntry) => void;
  /** Takes the hold off an entry logged before it was eaten. See `healthHeldUntil`. */
  onConfirmHeld: (entryId: string) => void;
}) {
  const paintRef = usePaintSelectionRow(entry.id);
  const [expanded, setExpanded] = useState(false);
  // Bound once per row rather than per render of the list above it.
  const toggleSelect = () => onToggleSelect(entry.id);
  const toggleExpand = () => { haptics.tap(); setExpanded(e => !e); };
  const statedKeys = NUTRIENT_KEYS.filter(key => entry.nutrition.amounts[key] !== undefined);
  // An entry that stated nothing has no panel to expand, so its tap opens
  // the menu rather than buzzing and doing nothing visible.
  const canExpand = statedKeys.length > 0;
  const breakdown = entry.nutrition.breakdown ?? [];
  const openMenu = () => onOpenMenu(entry);
  const standardDrinkGrams = useSettingsStore(s => s.standardDrinkGrams);
  // Read from the settings so a change to 12/24-hour time redraws the row.
  const use24HourTime = useSettingsStore(s => s.use24HourTime);
  // The day's water is one row stepped up and down, so its time is only when
  // the first glass was written, not when anything was drunk.
  const timeText = isWaterEntry(entry) ? null : formatTimeOfDay(new Date(entry.atISO), use24HourTime);
  const meta = describeFoodLogEntry(entry, waterEntryQuantity(entry, waterUnit), standardDrinkGrams);
  // Shared by the swipe and the iPhone Mirroring button.
  const swipeSelect = { onSelect: () => onSwipeSelect(entry.id), accessibilityLabel: `Select ${entry.label}` };

  const rowBody = (
    <View
      ref={paintRef}
      style={[styles.entryOuter, selectionMode && selected && styles.entryRowSelected, isActive && styles.entryRowActive]}
    >
      <View style={styles.entryRow}>
        <TouchableOpacity
          style={styles.entryContent}
          activeOpacity={interaction.activeOpacity}
          // Outside selection mode the tap expands the nutrient panel below;
          // the touchable stays enabled either way so onLongPress still
          // starts a drag — a `disabled` row swallows every gesture, drag
          // included, not just the tap.
          onPress={selectionMode ? toggleSelect : canExpand ? toggleExpand : openMenu}
          onLongPress={drag}
          delayLongPress={interaction.delayLongPress}
          accessibilityRole={selectionMode ? 'checkbox' : undefined}
          accessibilityState={selectionMode ? { checked: selected } : canExpand ? { expanded } : undefined}
          accessibilityLabel={`${entry.label}. ${meta.join(', ')}${timeText ? `. ${timeText}` : ''}`}
          accessibilityHint={selectionMode ? undefined : !canExpand ? 'Shows options' : (expanded ? 'Hides nutrients' : 'Shows nutrients')}
        >
          <View style={styles.entryText}>
            <Text style={styles.entryTitle}>{entry.label}</Text>
            <FactRow style={styles.entryMeta} facts={meta} />
            {!!entry.healthHeldUntil && (
              <View style={styles.entryHeldRow}>
                <Text style={styles.entryHeldText}>Not in Apple Health yet</Text>
                <InlineAction
                  label="Confirm"
                  variant="accent"
                  onPress={() => onConfirmHeld(entry.id)}
                  accessibilityLabel={`Confirm ${entry.label} as eaten and send it to Apple Health`}
                />
              </View>
            )}
          </View>
        </TouchableOpacity>
        {timeText !== null && <Text style={styles.entryTime}>{timeText}</Text>}
        {selectionMode ? (
          <View style={styles.entrySelectDot}>
            <SelectionDot selected={selected} onPress={toggleSelect} />
          </View>
        ) : (
          <HoverTouchable
            activeOpacity={interaction.activeOpacity}
            style={styles.entryMenuButton}
            onPress={e => onOpenMenu(entry, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`More options for ${entry.label}`}
          >
            <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textTertiary} />
          </HoverTouchable>
        )}
        <SwipeActionButtons enabled={!selectionMode} selectAction={swipeSelect} />
      </View>
      {canExpand && (
        // Lazy: a day's rows each carry a closed panel of ten-odd lines, and
        // building them all on arrival was most of what the list cost to draw.
        <AnimatedCollapsible expanded={expanded} lazy>
          <View style={styles.entryNutrients}>
            {statedKeys.map(key => (
              <View key={key} style={styles.entryNutrientRow}>
                <Text style={styles.entryNutrientLabel}>{NUTRIENT_LABEL[key].label}</Text>
                <Text style={styles.entryNutrientValue}>
                  {Math.round(entry.nutrition.amounts[key] as number).toLocaleString()}
                  {NUTRIENT_LABEL[key].unit === 'cal' ? '' : NUTRIENT_LABEL[key].unit}
                </Text>
              </View>
            ))}
            {breakdown.length > 0 && (
              <View style={styles.entryBreakdown} accessibilityLabel="Made of">
                <Text style={styles.entryBreakdownHeader}>Made of</Text>
                {breakdown.map((line, index) => {
                  const kcal = line.amounts.calorieKcal;
                  return (
                    <View key={`${index}-${line.label}`} style={styles.entryNutrientRow}>
                      <Text style={[styles.entryNutrientLabel, styles.entryBreakdownLabel]}>{line.label}</Text>
                      {kcal !== undefined && (
                        <Text style={styles.entryNutrientValue}>{Math.round(kcal).toLocaleString()} cal</Text>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
            <InlineAction
              label="Edit"
              icon="create-outline"
              variant="neutral"
              surface="card"
              onPress={() => onEdit(entry)}
              accessibilityLabel={`Edit ${entry.label}`}
              style={styles.entryEdit}
            />
          </View>
        </AnimatedCollapsible>
      )}
    </View>
  );
  const swipeable = (
    <SwipeableRow
      enabled={!selectionMode}
      selectAction={swipeSelect}
    >
      {rowBody}
    </SwipeableRow>
  );
  // A dragged row floats on its own: it is leaving the meal it was logged with.
  if (!run || isActive) return swipeable;
  return (
    <View>
      {run.position === 'first' && (
        <View style={styles.runCaption} accessibilityLabel={`${run.name}, ${run.count} foods`}>
          <Text style={styles.runName} numberOfLines={1}>{run.name}</Text>
          <Text style={styles.runCount}>{run.count} foods</Text>
          {!selectionMode && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={e => onOpenRunMenu(run, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={`More options for ${run.name}`}
            >
              <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textTertiary} />
            </HoverTouchable>
          )}
        </View>
      )}
      <View style={styles.runRule}>{swipeable}</View>
    </View>
  );
});
